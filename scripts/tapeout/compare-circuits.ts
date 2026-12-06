// Read-only. Simulates taping out warranty v1 (110 gates) and v2 (exclusions only) on processor #180 and
// checks on-chain eval: v2 on all 128 inputs, v1 on boundary + random cases. Reports gates, gas and OKB.
// Usage: node scripts/tapeout/compare-circuits.ts
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createPublicClient, http, parseAbi, encodeFunctionData, decodeFunctionResult, formatEther, parseEther, toHex, type Hex, type Abi } from 'viem';
import { xLayer } from 'viem/chains';
import { XLAYER } from './addresses.ts';
import { bytesToHex, hexToBytes, load } from '../../circuit/src/netlist.ts';
import { buildWarrantyCircuit } from '../../circuit/src/warranty-circuit.ts';
import { rule, encodeFacts, encodeRuling, factsFromIndex } from '../../circuit/src/warranty.ts';
import { V2_NETLIST, V2_N_IN, V2_N_OUT, expectedCircuitOutput } from '../../circuit/src/exclusions.ts';

const client = createPublicClient({ chain: xLayer, transport: http(XLAYER.rpc, { timeout: 60_000 }) });
const abi = parseAbi(['function cpuAt(uint256) view returns (address)', 'function transistors() view returns (address)', 'function TAPEOUT_FEE() view returns (uint256)', 'function mintPrice() view returns (uint256)', 'function protocolFee() view returns (uint256)']);
const block = await client.getBlockNumber();
const gasPrice = await client.getGasPrice();
const cpu = await client.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [180n], blockNumber: block });
const tr = await client.readContract({ address: cpu, abi, functionName: 'transistors', blockNumber: block });
const fee = await client.readContract({ address: cpu, abi, functionName: 'TAPEOUT_FEE', blockNumber: block });
const perNand = (await client.readContract({ address: tr, abi, functionName: 'mintPrice', blockNumber: block })) + (await client.readContract({ address: tr, abi, functionName: 'protocolFee', blockNumber: block }));

const require = createRequire(import.meta.url);
const solc = require('solc');
const compiled = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'Sim.sol': { content: readFileSync(new URL('./Sim.sol', import.meta.url), 'utf8') } }, settings: { evmVersion: 'paris', viaIR: true, optimizer: { enabled: true, runs: 200 }, outputSelection: { '*': { Sim: ['abi', 'evm.deployedBytecode.object'] } } } })));
const simAbi = compiled.contracts['Sim.sol'].Sim.abi as Abi;
const simCode = ('0x' + compiled.contracts['Sim.sol'].Sim.evm.deployedBytecode.object) as Hex;
const SIM = '0x0000000000000000000000000000000000005151' as Hex;

async function run(netlist: Hex, nIn: number, nOut: number, gates: number, inputs: Hex[]) {
  const data = encodeFunctionData({ abi: simAbi, functionName: 'run', args: [cpu, tr, BigInt(gates), perNand * BigInt(gates), netlist, nIn, nOut, fee, inputs] });
  const raw = (await client.request({ method: 'eth_call', params: [{ to: SIM, data, gas: toHex(60_000_000n) }, toHex(block), { [SIM]: { code: simCode, balance: toHex(parseEther('10')) } }] as never })) as Hex;
  const [, outputs, gasMint, gasTapeout, gasEval] = decodeFunctionResult({ abi: simAbi, functionName: 'run', data: raw }) as [bigint, Hex[], bigint, bigint, bigint];
  return { outputs, gasMint, gasTapeout, gasEval };
}
const cost = (gates: number, gasMint: bigint, gasTapeout: bigint) => {
  const transistors = perNand * BigInt(gates);
  const gas = (gasMint + gasTapeout + 2n * 21_000n) * gasPrice; // two transactions from an EOA
  return { transistorsOKB: formatEther(transistors), tapeoutFeeOKB: formatEther(fee), gasOKB: formatEther(gas), totalOKB: formatEther(transistors + fee + gas) };
};

// v1
const W = buildWarrantyCircuit();
let s = 4242;
const v1Facts = [...Array(96)].map(() => factsFromIndex((s = (s * 1103515245 + 12345) & 0x7fffffff) & 0x7fffff));
for (const d of [0, 1, 89, 90, 91, 254, 255]) v1Facts.push({ ...factsFromIndex(0), daysSinceStart: d, warrantyDays: 90 });
const v1 = await run(bytesToHex(W.netlist) as Hex, W.nIn, W.nOut, W.gates, v1Facts.map((f) => bytesToHex(encodeFacts(f)) as Hex));
const v1Bad = v1Facts.filter((f, i) => Number(BigInt(v1.outputs[i]!)) !== encodeRuling(rule(f))).length;

// v2
const v2Gates = load(hexToBytes(V2_NETLIST), V2_N_IN, V2_N_OUT).nGates;
const v2Inputs = [...Array(128).keys()].map((x) => toHex(x, { size: 1 }));
const v2 = await run(V2_NETLIST as Hex, V2_N_IN, V2_N_OUT, v2Gates, v2Inputs);
const v2Bad = v2Inputs.filter((_, x) => Number(BigInt(v2.outputs[x]!)) !== expectedCircuitOutput(x)).length;

console.log(JSON.stringify({
  block: block.toString(), gasPriceWei: gasPrice.toString(), processor: { number: 180, cpu, transistors: tr }, perNandOKB: formatEther(perNand),
  v1: { gates: W.gates, netlistBytes: W.netlist.length, onChainEvalChecks: v1Facts.length, mismatches: v1Bad, gasMint: v1.gasMint.toString(), gasTapeout: v1.gasTapeout.toString(), gasEvalPerClaim: v1.gasEval.toString(), cost: cost(W.gates, v1.gasMint, v1.gasTapeout) },
  v2: { gates: v2Gates, netlistBytes: hexToBytes(V2_NETLIST).length, onChainEvalChecks: 128, mismatches: v2Bad, gasMint: v2.gasMint.toString(), gasTapeout: v2.gasTapeout.toString(), gasEvalPerClaim: v2.gasEval.toString(), cost: cost(v2Gates, v2.gasMint, v2.gasTapeout) },
}, null, 2));
