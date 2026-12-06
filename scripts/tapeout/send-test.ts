// Sends the two-transaction one-gate tapeout test on X Layer processor #180.
//   node --env-file=.env scripts/tapeout/send-test.ts --dry-run   (checks + simulation only, sends nothing)
//   node --env-file=.env scripts/tapeout/send-test.ts             (sends, only after every check passes)
// The private key is read from the environment and never printed.
import { createPublicClient, createWalletClient, http, parseAbi, encodeFunctionData, formatEther, keccak256, encodeAbiParameters, pad, toHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { xLayer } from 'viem/chains';
import { XLAYER } from './addresses.ts';

const DRY = process.argv.includes('--dry-run');
const PROCESSOR_NUMBER = 180n;
const EXPECTED_CPU = '0x7335a50819d44402e3D5E00239bBB80A13E7308F';
const EXPECTED_TRANSISTORS = '0xe45D5a9B01582204f597eB0BE44d6e0a335CA6db';
const ONE_GATE = { netlist: '0x00000002000003' as Hex, nIn: 2, nOut: 1 };
const NAND_ID = 0n;
const BAL_SLOT_BASE = '0x88be536d5240c274a3b1d3a1be54482fd9caa294f08c62a7cde569f49a3c4500' as Hex; // found by simulate-tapeout.ts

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
  'function nextId() view returns (uint256)',
  'function balanceOf(address,uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
  'function mint(uint256 id, uint256 amount) payable',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256)',
  'function eval(uint256, bytes) view returns (bytes)',
]);
const log = (...a: unknown[]) => console.log(...a);
const fail = (m: string): never => { throw new Error('ABORT: ' + m); };

// ---- checks ----
const chainId = Number(await pub.request({ method: 'eth_chainId' }));
if (chainId !== 196) fail(`chain id is ${chainId}, expected 196`);
log('chain id 196 ✓  sender', account.address);

const cpu = await pub.readContract({ address: XLAYER.factory, abi, functionName: 'cpuAt', args: [PROCESSOR_NUMBER] });
if (cpu.toLowerCase() !== EXPECTED_CPU.toLowerCase()) fail(`processor #180 is ${cpu}, expected ${EXPECTED_CPU}`);
const tr = await pub.readContract({ address: cpu, abi, functionName: 'transistors' });
if (tr.toLowerCase() !== EXPECTED_TRANSISTORS.toLowerCase()) fail(`transistors is ${tr}`);
const fee = await pub.readContract({ address: cpu, abi, functionName: 'TAPEOUT_FEE' });
const perNand = (await pub.readContract({ address: tr, abi, functionName: 'mintPrice' })) + (await pub.readContract({ address: tr, abi, functionName: 'protocolFee' }));
if (fee !== 1_300_000_000_000_000n) fail(`tapeout fee changed: ${formatEther(fee)} OKB`);
if (perNand !== 660_000_000_000_000n) fail(`NAND price changed: ${formatEther(perNand)} OKB`);
log(`processor #180 ${cpu} ✓  fee ${formatEther(fee)} OKB ✓  NAND ${formatEther(perNand)} OKB ✓`);

const gasPrice = await pub.getGasPrice();
const balance = await pub.getBalance({ address: account.address });
const nandHeld = await pub.readContract({ address: tr, abi, functionName: 'balanceOf', args: [account.address, NAND_ID] });
const needMint = nandHeld >= 1n ? 0n : perNand;
const gasBudget = 400_000n * gasPrice * 3n; // generous headroom over ~323k estimated
const required = needMint + fee + gasBudget;
log(`gas price ${gasPrice} wei; balance ${formatEther(balance)} OKB; required ≤ ${formatEther(required)} OKB; NAND held ${nandHeld}`);

// ---- simulate both transactions from this wallet ----
const mintData = encodeFunctionData({ abi, functionName: 'mint', args: [NAND_ID, 1n] });
const tapeData = encodeFunctionData({ abi, functionName: 'tapeout', args: [ONE_GATE.netlist, ONE_GATE.nIn, ONE_GATE.nOut] });
const balSlot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [account.address, keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes32' }], [NAND_ID, BAL_SLOT_BASE]))]));
const fund = DRY && balance < required ? { [account.address]: { balance: toHex(required * 2n) } } : {};
const sim = async (label: string, to: Hex, data: Hex, value: bigint, extra: Record<string, unknown> = {}) => {
  const tx = { from: account.address, to, data, value: toHex(value) };
  try {
    await pub.request({ method: 'eth_call', params: [tx, 'latest', { ...fund, ...extra }] as never });
    const gas = BigInt((await pub.request({ method: 'eth_estimateGas', params: [tx, 'latest', { ...fund, ...extra }] as never })) as Hex);
    log(`simulate ${label}: ok, gas ${gas}`);
    return gas;
  } catch (e) {
    return fail(`simulation of ${label} failed: ${String((e as { details?: string }).details ?? (e as Error).message).slice(0, 200)}`);
  }
};
if (needMint) await sim('mint 1 NAND', tr, mintData, perNand);
await sim('tapeout one-gate', cpu, tapeData, fee, nandHeld >= 1n ? {} : { [tr]: { stateDiff: { [balSlot]: pad(toHex(1)) } } });
if (Object.keys(fund).length) log('(dry run: balance was overridden for simulation; wallet not yet funded)');
if (DRY) { log('DRY RUN: nothing sent.'); process.exit(0); }
if (balance < required) fail(`balance ${formatEther(balance)} OKB is below ${formatEther(required)} OKB`);

// ---- send ----
const spent: bigint[] = [];
if (needMint) {
  const h1 = await wallet.sendTransaction({ to: tr, data: mintData, value: perNand });
  log('tx1 mint sent', h1);
  const r1 = await pub.waitForTransactionReceipt({ hash: h1 });
  if (r1.status !== 'success') fail('tx1 reverted');
  spent.push(perNand + r1.gasUsed * r1.effectiveGasPrice);
  log(`tx1 confirmed in block ${r1.blockNumber}, gas ${r1.gasUsed}`);
  const held = await pub.readContract({ address: tr, abi, functionName: 'balanceOf', args: [account.address, NAND_ID], blockNumber: r1.blockNumber });
  if (held < 1n) fail('NAND balance not credited');
}
await sim('tapeout one-gate (after mint, no override)', cpu, tapeData, fee);
const idBefore = await pub.readContract({ address: cpu, abi, functionName: 'nextId' });
const h2 = await wallet.sendTransaction({ to: cpu, data: tapeData, value: fee });
log('tx2 tapeout sent', h2);
const r2 = await pub.waitForTransactionReceipt({ hash: h2 });
if (r2.status !== 'success') fail('tx2 reverted');
spent.push(fee + r2.gasUsed * r2.effectiveGasPrice);
log(`tx2 confirmed in block ${r2.blockNumber}, gas ${r2.gasUsed}`);

// ---- verify the result on chain ----
// The circuit id comes from the receipt (ERC-721 Transfer from 0x0 to us), never from nextId read before sending:
// anyone can tape out on this processor in between (this happened on 2026-12-06: nextId said 24, ours was 25).
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const minted = r2.logs.filter((l) => l.address.toLowerCase() === cpu.toLowerCase() && l.topics[0] === TRANSFER && l.topics.length === 4
  && BigInt(l.topics[1]!) === 0n && ('0x' + l.topics[2]!.slice(26)).toLowerCase() === account.address.toLowerCase());
if (minted.length !== 1) fail(`expected exactly one mint to us in the receipt, found ${minted.length}`);
const id = BigInt(minted[0]!.topics[3]!);
void idBefore;
const owner = await pub.readContract({ address: cpu, abi, functionName: 'ownerOf', args: [id], blockNumber: r2.blockNumber });
const table: string[] = [];
for (const x of ['0x00', '0x01', '0x02', '0x03'] as Hex[]) table.push(await pub.readContract({ address: cpu, abi, functionName: 'eval', args: [id, x], blockNumber: r2.blockNumber }));
log(JSON.stringify({ processor: 180, cpu, circuitId: id.toString(), name: `${id}.2.180.tape`, owner, ownerIsUs: owner.toLowerCase() === account.address.toLowerCase(),
  truthTable: table, isNand: table.join() === '0x01,0x01,0x01,0x00', totalSpentOKB: formatEther(spent.reduce((a, b) => a + b, 0n)), balanceAfterOKB: formatEther(await pub.getBalance({ address: account.address })) }, null, 2));
