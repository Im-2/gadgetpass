// Tapes out the v2 warranty circuit (18 NAND gates, expiry in the contract) on X Layer processor #180.
//   node --env-file=.env scripts/tapeout/send-warranty-v2.ts --dry-run   checks + simulation only, sends nothing
//   node --env-file=.env scripts/tapeout/send-warranty-v2.ts             sends, only if every check passes
// Rules: abort if the tapeout fee or NAND price changed, or if total cost would exceed MAX_TOTAL_OKB.
// The circuit id comes from the receipt. A sent transaction is never retried. The private key is never printed.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbi, encodeFunctionData, formatEther, keccak256, encodeAbiParameters, pad, toHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { xLayer } from 'viem/chains';
import { XLAYER } from './addresses.ts';
import { hexToBytes, load } from '../../circuit/src/netlist.ts';
import { V2_NETLIST, V2_N_IN, V2_N_OUT, expectedCircuitOutput } from '../../circuit/src/exclusions.ts';

const DRY = process.argv.includes('--dry-run');
const PROCESSOR_NUMBER = 180n;
const EXPECTED_CPU = '0x7335a50819d44402e3D5E00239bBB80A13E7308F';
const EXPECTED_TRANSISTORS = '0xe45D5a9B01582204f597eB0BE44d6e0a335CA6db';
const EXPECTED_FEE = 1_300_000_000_000_000n; // 0.0013 OKB
const EXPECTED_NAND_PRICE = 660_000_000_000_000n; // 0.00066 OKB
const MAX_TOTAL_OKB = 13_500_000_000_000_000n; // 0.0135 OKB
const NETLIST_SHA256 = '18fe9e6f8d88a1e7bc2725e1c8edf887d0748ab6d377f500310507d8bfca4b2b';
const GATES = 18n;
const NAND_ID = 0n;
const BAL_SLOT_BASE = '0x88be536d5240c274a3b1d3a1be54482fd9caa294f08c62a7cde569f49a3c4500' as Hex;

const log = (...a: unknown[]) => console.log(...a);
const fail = (m: string): never => { throw new Error('ABORT: ' + m); };

// ---- the netlist is pinned: this script tapes out only this one ----
const netlistBytes = hexToBytes(V2_NETLIST);
const sha = createHash('sha256').update(netlistBytes).digest('hex');
const circuit = load(netlistBytes, V2_N_IN, V2_N_OUT);
if (sha !== NETLIST_SHA256 || netlistBytes.length !== 126 || circuit.nGates !== Number(GATES) || circuit.nState !== 0 || V2_N_IN !== 7 || V2_N_OUT !== 4) fail('netlist is not the approved v2 netlist');
log(`netlist ok: ${netlistBytes.length} bytes, ${circuit.nGates} gates, ${V2_N_IN} in / ${V2_N_OUT} out, sha256 ${sha.slice(0, 12)}…`);

const pk = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error('DEPLOYER_PRIVATE_KEY missing or malformed in .env');
const account = privateKeyToAccount(pk);
const transport = http(XLAYER.rpc, { timeout: 60_000 });
const pub = createPublicClient({ chain: xLayer, transport });
const wallet = createWalletClient({ chain: xLayer, transport, account });
const abi = parseAbi([
  'function cpuAt(uint256) view returns (address)',
  'function transistors() view returns (address)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function balanceOf(address,uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
  'function netlist(uint256) view returns (bytes)',
  'function circuitInfo(uint256) view returns (uint32,uint32,uint32,uint32)',
  'function mint(uint256 id, uint256 amount) payable',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256)',
  'function eval(uint256, bytes) view returns (bytes)',
]);

// ---- checks ----
const chainId = Number(await pub.request({ method: 'eth_chainId' }));
if (chainId !== 196) fail(`chain id is ${chainId}, expected 196`);
const cpu = await pub.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [PROCESSOR_NUMBER] });
if (cpu.toLowerCase() !== EXPECTED_CPU.toLowerCase()) fail(`processor #180 is ${cpu}`);
const tr = await pub.readContract({ address: cpu, abi, functionName: 'transistors' });
if (tr.toLowerCase() !== EXPECTED_TRANSISTORS.toLowerCase()) fail(`transistors contract is ${tr}`);
const fee = await pub.readContract({ address: cpu, abi, functionName: 'TAPEOUT_FEE' });
const nandPrice = (await pub.readContract({ address: tr, abi, functionName: 'mintPrice' })) + (await pub.readContract({ address: tr, abi, functionName: 'protocolFee' }));
if (fee !== EXPECTED_FEE) fail(`tapeout fee changed: ${formatEther(fee)} OKB (expected 0.0013)`);
if (nandPrice !== EXPECTED_NAND_PRICE) fail(`NAND price changed: ${formatEther(nandPrice)} OKB (expected 0.00066)`);
log(`chain 196 ✓  processor #180 ${cpu} ✓  fee ${formatEther(fee)} ✓  NAND ${formatEther(nandPrice)} ✓  sender ${account.address}`);

const gasPrice = await pub.getGasPrice();
const balance = await pub.getBalance({ address: account.address });
const held = await pub.readContract({ address: tr, abi, functionName: 'balanceOf', args: [account.address, NAND_ID] });
const toMint = held >= GATES ? 0n : GATES - held;
const mintValue = toMint * nandPrice;

const mintData = encodeFunctionData({ abi, functionName: 'mint', args: [NAND_ID, toMint] });
const tapeData = encodeFunctionData({ abi, functionName: 'tapeout', args: [V2_NETLIST as Hex, V2_N_IN, V2_N_OUT] });
const balSlot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [account.address, keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes32' }], [NAND_ID, BAL_SLOT_BASE]))]));
const sim = async (label: string, to: Hex, data: Hex, value: bigint, extra: Record<string, unknown> = {}) => {
  const tx = { from: account.address, to, data, value: toHex(value) };
  try {
    await pub.request({ method: 'eth_call', params: [tx, 'latest', extra] as never });
    const gas = BigInt((await pub.request({ method: 'eth_estimateGas', params: [tx, 'latest', extra] as never })) as Hex);
    log(`simulate ${label}: ok, gas ${gas}`);
    return gas;
  } catch (e) {
    return fail(`simulation of ${label} failed: ${String((e as { details?: string }).details ?? (e as Error).message).slice(0, 200)}`);
  }
};
const fundOv = DRY && balance < 2n * 10n ** 16n ? { [account.address]: { balance: toHex(2n * 10n ** 16n) } } : {};
const gasMint = toMint > 0n ? await sim(`mint ${toMint} NAND`, tr, mintData, mintValue, fundOv) : 0n;
const gasTape = await sim('tapeout v2 warranty', cpu, tapeData, fee, { ...fundOv, ...(held >= GATES ? {} : { [tr]: { stateDiff: { [balSlot]: pad(toHex(GATES)) } } }) });

// cost: value sent + gas at the current price with a 25% allowance on the estimates
const gasCost = ((gasMint + gasTape) * gasPrice * 125n) / 100n;
const totalCost = mintValue + fee + gasCost;
log(`balance ${formatEther(balance)} OKB; to mint ${toMint}; value ${formatEther(mintValue + fee)} + gas ≤ ${formatEther(gasCost)} = total ≤ ${formatEther(totalCost)} OKB (cap ${formatEther(MAX_TOTAL_OKB)})`);
if (totalCost > MAX_TOTAL_OKB) fail(`total cost ${formatEther(totalCost)} OKB exceeds the cap ${formatEther(MAX_TOTAL_OKB)}`);
if (!DRY && balance < totalCost) fail(`balance ${formatEther(balance)} OKB is below ${formatEther(totalCost)} OKB`);
if (DRY) { log(`DRY RUN: nothing sent.${Object.keys(fundOv).length ? ' (balance overridden for simulation)' : ''}`); process.exit(0); }

// ---- send: each transaction once, never retried ----
const spentParts: bigint[] = [];
const hashes: Record<string, Hex> = {};
let blockTape = 0n;
try {
  if (toMint > 0n) {
    const h1 = await wallet.sendTransaction({ to: tr, data: mintData, value: mintValue, gas: (gasMint * 130n) / 100n });
    hashes.mint = h1;
    log('tx1 mint sent', h1);
    const r1 = await pub.waitForTransactionReceipt({ hash: h1 });
    if (r1.status !== 'success') fail('tx1 reverted');
    spentParts.push(mintValue + r1.gasUsed * r1.effectiveGasPrice);
    log(`tx1 confirmed in block ${r1.blockNumber}, gas ${r1.gasUsed}`);
    const nand = await pub.readContract({ address: tr, abi, functionName: 'balanceOf', args: [account.address, NAND_ID], blockNumber: r1.blockNumber });
    if (nand < GATES) fail(`NAND balance ${nand} after mint, expected at least ${GATES}`);
  }
  await sim('tapeout v2 warranty (after mint, no override)', cpu, tapeData, fee);
  const h2 = await wallet.sendTransaction({ to: cpu, data: tapeData, value: fee, gas: (gasTape * 130n) / 100n });
  hashes.tapeout = h2;
  log('tx2 tapeout sent', h2);
  const r2 = await pub.waitForTransactionReceipt({ hash: h2 });
  if (r2.status !== 'success') fail('tx2 reverted');
  spentParts.push(fee + r2.gasUsed * r2.effectiveGasPrice);
  blockTape = r2.blockNumber;
  log(`tx2 confirmed in block ${r2.blockNumber}, gas ${r2.gasUsed}`);

  // circuit id from the receipt: the single ERC-721 mint to us
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const minted = r2.logs.filter((l) => l.address.toLowerCase() === cpu.toLowerCase() && l.topics[0] === TRANSFER && l.topics.length === 4
    && BigInt(l.topics[1]!) === 0n && ('0x' + l.topics[2]!.slice(26)).toLowerCase() === account.address.toLowerCase());
  if (minted.length !== 1) fail(`expected exactly one mint to us in the receipt, found ${minted.length}`);
  const id = BigInt(minted[0]!.topics[3]!);

  // ---- verify on chain at the tapeout block ----
  const owner = await pub.readContract({ address: cpu, abi, functionName: 'ownerOf', args: [id], blockNumber: blockTape });
  const onChainNetlist = await pub.readContract({ address: cpu, abi, functionName: 'netlist', args: [id], blockNumber: blockTape });
  const info = await pub.readContract({ address: cpu, abi, functionName: 'circuitInfo', args: [id], blockNumber: blockTape });
  let mismatches = 0;
  const bad: string[] = [];
  for (let x = 0; x < 128; x++) {
    const input = toHex(x, { size: 1 });
    const out = await pub.readContract({ address: cpu, abi, functionName: 'eval', args: [id, input], blockNumber: blockTape });
    if (Number(BigInt(out)) !== expectedCircuitOutput(x)) { mismatches++; bad.push(`${x}:${out}`); }
  }
  const totalSpent = spentParts.reduce((a, b) => a + b, 0n);
  const result = {
    chainId: 196, processorNumber: 180, processor: cpu, circuitId: id.toString(), name: `${id}.2.180.tape`,
    mintTx: hashes.mint ?? null, tapeoutTx: hashes.tapeout, tapeoutBlock: blockTape.toString(), owner,
    ownerIsUs: owner.toLowerCase() === account.address.toLowerCase(), netlistMatches: onChainNetlist.toLowerCase() === V2_NETLIST.toLowerCase(),
    info: { nIn: info[0], nOut: info[1], nState: info[2], gates: info[3] }, evalChecks: 128, mismatches, firstMismatches: bad.slice(0, 5),
    totalSpentOKB: formatEther(totalSpent), balanceAfterOKB: formatEther(await pub.getBalance({ address: account.address })), netlistSha256: sha,
  };
  mkdirSync(new URL('../../circuit/out/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../../circuit/out/warranty-v2-tapeout.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
  log(JSON.stringify(result, null, 2));
  if (!result.ownerIsUs || !result.netlistMatches || mismatches !== 0 || info[0] !== 7 || info[1] !== 4 || info[3] !== 18) {
    log('VERIFICATION FAILED: see the result above. Stopping. Nothing was retried.');
    process.exit(2);
  }
  log('VERIFIED: owner is our wallet, netlist matches, 128/128 on-chain evals match the reference.');
} catch (e) {
  log(String((e as Error).message));
  log('STOPPED. Transactions sent so far:', JSON.stringify(hashes), 'Nothing was retried.');
  process.exit(1);
}
