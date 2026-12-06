// Read-only. Simulates taping out circuits on X Layer with eth_call state overrides. Sends nothing, signs nothing.
// Usage: node scripts/tapeout/simulate-tapeout.ts [processorNumber]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  createPublicClient, http, parseAbi, encodeFunctionData, decodeFunctionResult, formatEther, parseEther,
  keccak256, encodeAbiParameters, pad, toHex, type Hex, type Abi,
} from 'viem';
import { xLayer } from 'viem/chains';
import { XLAYER } from './addresses.ts';
import { bytesToHex } from '../../circuit/src/netlist.ts';
import { buildWarrantyCircuit } from '../../circuit/src/warranty-circuit.ts';
import { rule, encodeFacts, encodeRuling, factsFromIndex, FAULT, type Facts } from '../../circuit/src/warranty.ts';

const client = createPublicClient({ chain: xLayer, transport: http(XLAYER.rpc, { timeout: 60_000 }) });
const abi = parseAbi([
  'function cpuCount() view returns (uint256)',
  'function cpuAt(uint256) view returns (address)',
  'function transistors() view returns (address)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function nextId() view returns (uint256)',
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function minted() view returns (uint256)',
  'function supplyCap() view returns (uint256)',
  'function creator() view returns (address)',
  'function cpuName() view returns (string)',
  'function balanceOf(address,uint256) view returns (uint256)',
  'function mint(uint256 id, uint256 amount) payable',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256)',
  'function eval(uint256, bytes) view returns (bytes)',
  'function protocolWallet() view returns (address)',
]);
const block = await client.getBlockNumber();
const rd = <T>(address: Hex, fn: string, args: unknown[] = []) =>
  client.readContract({ address, abi, functionName: fn as never, args: args as never, blockNumber: block }) as Promise<T>;

const EOA = '0x000000000000000000000000000000000000ca11' as Hex; // dummy sender, given 10 OKB by override only
const SIM = '0x0000000000000000000000000000000000005151' as Hex;
const ONE_GATE = { netlist: '0x00000002000003' as Hex, nIn: 2, nOut: 1 }; // NAND(in0, in1), TAP-02 vector "nand"

// ---- pick a processor: old-model (OKB-priced), mintPrice 0, supply left; prefer one created by the protocol wallet
const N = Number(await rd<bigint>(XLAYER.factory, 'cpuCount'));
const protocolWallet = await rd<Hex>(XLAYER.factory, 'protocolWallet');
type McResult = { status: 'success' | 'failure'; result?: unknown };
const mc = async (contracts: { address: Hex; functionName: string; args?: unknown[] }[]): Promise<McResult[]> =>
  (await client.multicall({ contracts: contracts.map((c) => ({ ...c, abi })) as never, allowFailure: true, blockNumber: block, multicallAddress: XLAYER.multicall3 })) as McResult[];
const cpus = (await mc([...Array(N).keys()].map((i) => ({ address: XLAYER.factory, functionName: 'cpuAt', args: [BigInt(i)] })))).map((r) => r.result as Hex);
const trs = (await mc(cpus.map((a) => ({ address: a, functionName: 'transistors' })))).map((r) => r.result as Hex);
const col = async (fn: string) => (await mc(trs.map((a) => ({ address: a, functionName: fn })))).map((r) => (r.status === 'success' ? r.result : undefined));
const [mp, pf, mi, cap, cr] = await Promise.all(['mintPrice', 'protocolFee', 'minted', 'supplyCap', 'creator'].map(col));
const need = BigInt(buildWarrantyCircuit().gates);
const candidates = [...Array(N).keys()].filter((i) => mp[i] === 0n && typeof pf[i] === 'bigint' && (pf[i] as bigint) >= 10n ** 12n && (cap[i] as bigint) - (mi[i] as bigint) >= need);
const argProc = process.argv[2] !== undefined ? Number(process.argv[2]) : undefined;
const proc = argProc ?? candidates.find((i) => (cr[i] as string)?.toLowerCase() === protocolWallet.toLowerCase()) ?? candidates[0]!;
const cpu = cpus[proc]!;
const tr = trs[proc]!;
const fee = await rd<bigint>(cpu, 'TAPEOUT_FEE');
const perNand = (mp[proc] as bigint) + (pf[proc] as bigint);

// ---- find the ERC-1155 balance slot by writing candidates through a state override and reading balanceOf
const slotCandidates = [...Array(16).keys()].map((i) => pad(toHex(i))).concat(['0x88be536d5240c274a3b1d3a1be54482fd9caa294f08c62a7cde569f49a3c4500']);
const balSlot = (b: Hex, who: Hex, nested: 'id-acct' | 'acct-id') =>
  nested === 'id-acct'
    ? keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [who, keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes32' }], [0n, b]))]))
    : keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes32' }], [0n, keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [who, b]))]));
let nandSlot: { base: Hex; nested: 'id-acct' | 'acct-id' } | undefined;
search: for (const base of slotCandidates as Hex[]) {
  for (const nested of ['id-acct', 'acct-id'] as const) {
    const data = encodeFunctionData({ abi, functionName: 'balanceOf', args: [EOA, 0n] });
    const r = await client.request({ method: 'eth_call', params: [{ to: tr, data }, toHex(block), { [tr]: { stateDiff: { [balSlot(base, EOA, nested)]: pad(toHex(7)) } } }] as never });
    if (BigInt(r as Hex) === 7n) { nandSlot = { base, nested }; break search; }
  }
}

// ---- 1. simulate the two real transactions separately, from a plain EOA
const gasPrice = await client.getGasPrice();
const ovBase = { [EOA]: { balance: toHex(parseEther('10')) } };
async function simTx(label: string, to: Hex, data: Hex, value: bigint, override: Record<string, unknown>) {
  const tx = { from: EOA, to, data, value: toHex(value) };
  try {
    await client.request({ method: 'eth_call', params: [tx, toHex(block), override] as never });
    const gas = BigInt((await client.request({ method: 'eth_estimateGas', params: [tx, toHex(block), override] as never })) as Hex);
    return { label, to, data, valueWei: value.toString(), value: formatEther(value), ok: true, gas: gas.toString(), gasCostOKB: formatEther(gas * gasPrice) };
  } catch (e) {
    return { label, to, data, valueWei: value.toString(), ok: false, error: String((e as { details?: string }).details ?? (e as Error).message).slice(0, 300) };
  }
}
const mintData = encodeFunctionData({ abi, functionName: 'mint', args: [0n, 1n] });
const tapeData = encodeFunctionData({ abi, functionName: 'tapeout', args: [ONE_GATE.netlist, ONE_GATE.nIn, ONE_GATE.nOut] });
const mintSim = await simTx('1. transistors.mint(NAND=0, 1)', tr, mintData, perNand, ovBase);
const ovWithNand = nandSlot ? { ...ovBase, [tr]: { stateDiff: { [balSlot(nandSlot.base, EOA, nandSlot.nested)]: pad(toHex(1)) } } } : ovBase;
const tapeSim = await simTx('2. cpu.tapeout(0x00000002000003, 2, 1)', cpu, tapeData, fee, ovWithNand);
// negative controls (TAP-02 §6: fee check first, then §3 checks, then burn)
const ctlWrongFee = await simTx('control: wrong fee', cpu, tapeData, fee - 1n, ovWithNand);
const ctlNoNand = await simTx('control: no NAND balance', cpu, tapeData, fee, ovBase);
const ctlBad = await simTx('control: ill-formed netlist', cpu, encodeFunctionData({ abi, functionName: 'tapeout', args: ['0x00000002000004', 2, 1] }), fee, ovWithNand);

// ---- 2. end-to-end in one call (mint -> tapeout -> eval) through the Sim helper, for the one-gate and warranty circuits
const require = createRequire(import.meta.url);
const solc = require('solc');
const src = readFileSync(new URL('./Sim.sol', import.meta.url), 'utf8');
const compiled = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'Sim.sol': { content: src } }, settings: { evmVersion: 'paris', optimizer: { enabled: true, runs: 200 }, viaIR: true, outputSelection: { '*': { Sim: ['abi', 'evm.deployedBytecode.object'] } } } })));
const simAbi = compiled.contracts['Sim.sol'].Sim.abi as Abi;
const simCode = ('0x' + compiled.contracts['Sim.sol'].Sim.evm.deployedBytecode.object) as Hex;

async function endToEnd(netlist: Hex, nIn: number, nOut: number, gates: bigint, inputs: Hex[]) {
  const data = encodeFunctionData({ abi: simAbi, functionName: 'run', args: [cpu, tr, gates, perNand * gates, netlist, nIn, nOut, fee, inputs] });
  const raw = (await client.request({ method: 'eth_call', params: [{ from: EOA, to: SIM, data, gas: toHex(30_000_000n) }, toHex(block), { [SIM]: { code: simCode, balance: toHex(parseEther('10')) } }] as never })) as Hex;
  const [id, outputs, gasMint, gasTapeout, gasEval] = decodeFunctionResult({ abi: simAbi, functionName: 'run', data: raw }) as [bigint, Hex[], bigint, bigint, bigint];
  return { id, outputs, gasMint, gasTapeout, gasEval };
}
const oneGate = await endToEnd(ONE_GATE.netlist, 2, 1, 1n, ['0x00', '0x01', '0x02', '0x03']);
const oneGateOk = oneGate.outputs.join() === ['0x01', '0x01', '0x01', '0x00'].join();

const W = buildWarrantyCircuit();
const base: Facts = { daysSinceStart: 10, warrantyDays: 90, fault: FAULT.screen, liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false, faultListedAtSale: false };
const cases: Facts[] = [
  base, { ...base, daysSinceStart: 90 }, { ...base, daysSinceStart: 91 }, { ...base, daysSinceStart: 0, warrantyDays: 0 }, { ...base, daysSinceStart: 1, warrantyDays: 0 },
  { ...base, daysSinceStart: 254, warrantyDays: 254 }, { ...base, daysSinceStart: 255, warrantyDays: 254 }, { ...base, daysSinceStart: 254, warrantyDays: 255 }, { ...base, daysSinceStart: 255, warrantyDays: 255 },
  { ...base, faultListedAtSale: true }, { ...base, liquidDamage: true }, { ...base, newPhysicalDamage: true }, { ...base, openedElsewhere: true }, { ...base, fault: FAULT.other },
  { ...base, fault: FAULT.input }, { ...base, fault: FAULT.board },
  { daysSinceStart: 200, warrantyDays: 30, fault: FAULT.other, liquidDamage: true, newPhysicalDamage: true, openedElsewhere: true, faultListedAtSale: true },
];
let s = 777;
for (let i = 0; i < 48; i++) cases.push(factsFromIndex((s = (s * 1103515245 + 12345) & 0x7fffffff) & 0x7fffff));
const wInputs = cases.map((f) => bytesToHex(encodeFacts(f)) as Hex);
const warranty = await endToEnd(bytesToHex(W.netlist) as Hex, W.nIn, W.nOut, BigInt(W.gates), wInputs);
const wMismatch = cases.filter((f, i) => Number(BigInt(warranty.outputs[i]!)) !== encodeRuling(rule(f)));

const report = {
  blockNumber: block.toString(), chainId: 196, rpc: XLAYER.rpc, gasPriceWei: gasPrice.toString(),
  processor: { number: proc, address: cpu, name: await rd<string>(tr, 'cpuName'), creator: cr[proc], transistors: tr, createdByProtocolWallet: (cr[proc] as string)?.toLowerCase() === protocolWallet.toLowerCase(), oldModelCandidates: candidates.length },
  prices: { tapeoutFeeOKB: formatEther(fee), mintPricePerNandOKB: formatEther(mp[proc] as bigint), protocolFeePerNandOKB: formatEther(pf[proc] as bigint) },
  nandBalanceSlot: nandSlot,
  oneGate: { txs: [mintSim, tapeSim], controls: [ctlWrongFee, ctlNoNand, ctlBad], endToEnd: { id: oneGate.id.toString(), truthTable: oneGate.outputs, matchesNand: oneGateOk, gasMint: oneGate.gasMint.toString(), gasTapeout: oneGate.gasTapeout.toString(), gasEval: oneGate.gasEval.toString() } },
  warrantyV1: { gates: W.gates, netlistBytes: W.netlist.length, cases: cases.length, mismatches: wMismatch.length, gasMint: warranty.gasMint.toString(), gasTapeout: warranty.gasTapeout.toString(), gasEval: warranty.gasEval.toString(),
    costOKB: { transistors: formatEther(perNand * BigInt(W.gates)), tapeoutFee: formatEther(fee), gasApprox: formatEther((warranty.gasMint + warranty.gasTapeout + 42_000n) * gasPrice) } },
};
console.log(JSON.stringify(report, null, 2));
