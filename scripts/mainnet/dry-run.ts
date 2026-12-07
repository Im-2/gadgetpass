// FORK DRY RUN of the key flows against the contract deployed by `deploy-mainnet.ts` on a local fork of X Layer, with the REAL processor,
// the REAL Circle USDC and circuit #26. Refuses to run on anything but a local fork. Prints gas per call and per wallet.
// Usage:  RPC=http://127.0.0.1:8546 node scripts/mainnet/dry-run.ts
import { createWalletClient, http, keccak256, toHex, encodeAbiParameters, pad, parseAbi, type Hex, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pub, test, IS_FORK, RPC, chain, ROOT, USDC, PROCESSOR, CIRCUIT_ID, okb, realGasPrice } from './common.ts';

if (!IS_FORK) throw new Error('dry-run only runs on a local fork');
const cfg = JSON.parse(readFileSync(path.join(ROOT, 'web/src/deployments/mainnet.json'), 'utf8'));
const GP: Address = cfg.gadgetPass;
const abi = JSON.parse(readFileSync(path.join(ROOT, 'web/src/chain/gadgetpass.abi.json'), 'utf8'));
const erc20 = parseAbi(['function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)']);
const NAMES = ['shop', 'buyer', 'repairer', 'repairer2', 'buyer2'] as const;
const acct = Object.fromEntries(NAMES.map((n, i) => [n, privateKeyToAccount(keccak256(toHex(`gadgetpass-local-test-wallet-${i + 1}`)))])) as Record<(typeof NAMES)[number], ReturnType<typeof privateKeyToAccount>>;
const wc = Object.fromEntries(NAMES.map((n) => [n, createWalletClient({ account: acct[n], chain, transport: http(RPC) })])) as unknown as Record<(typeof NAMES)[number], ReturnType<typeof createWalletClient>>;
const gasBy: Record<string, bigint> = Object.fromEntries(NAMES.map((n) => [n, 0n])); gasBy.anyone = 0n;
const rows: { call: string; by: string; gas: bigint }[] = [];
const DEP = 50_000_000n;

// fund test wallets (fork only): gas money and USDC, found by balance slot
const slotFor = (a: Address, i: number) => keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, BigInt(i)]));
for (const n of NAMES) { await test!.setBalance({ address: acct[n].address, value: 10n ** 18n }); await test!.setStorageAt({ address: USDC, index: slotFor(acct[n].address, 9), value: pad(toHex(1_000_000_000n)) }); }
if ((await pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [acct.shop.address] })) !== 1_000_000_000n) throw new Error('USDC slot guess failed');

async function tx(who: (typeof NAMES)[number], label: string, to: Address, a: unknown, fn: string, args: unknown[]) {
  const hash = await wc[who].writeContract({ account: acct[who], chain, address: to, abi: a as never, functionName: fn as never, args: args as never });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(label + ' failed');
  gasBy[who] += r.gasUsed; rows.push({ call: label, by: who, gas: r.gasUsed }); return r;
}
const bal = (a: Address) => pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [a] });
const warp = async (s: number) => { await test!.increaseTime({ seconds: s }); await test!.mine({ blocks: 1 }); };
let serial = 1;
async function newPass(extra: Record<string, unknown> = {}) {
  await tx('shop', 'USDC approve (deposit)', USDC, erc20, 'approve', [GP, DEP]);
  const r = await tx('shop', 'createPass', GP, abi, 'createPass', [{ designatedBuyer: '0x0000000000000000000000000000000000000000', primaryRepairer: acct.repairer.address, backupRepairer: acct.repairer2.address, processor: PROCESSOR, circuitId: BigInt(CIRCUIT_ID), serialCommitment: keccak256(toHex('dry-' + serial++)), conditionHash: keccak256(toHex('terms-' + serial)), deposit: DEP, responsePeriod: 3 * 86400, repairPeriod: 7 * 86400, warrantyDays: 90, category: 0, ...extra }]);
  const id = BigInt(r.logs.find((l) => l.address.toLowerCase() === GP.toLowerCase() && l.topics.length === 3)!.topics[1]!);
  await tx('shop', 'fund', GP, abi, 'fund', [id]);
  await tx('buyer', 'accept', GP, abi, 'accept', [id]);
  return id;
}
const pass = (id: bigint) => pub.readContract({ address: GP, abi, functionName: 'getPass', args: [id] }) as Promise<{ state: number; owner: Address; startedAt: bigint }>;
const claim = (id: bigint, n = 1n) => pub.readContract({ address: GP, abi, functionName: 'getClaim', args: [id, n] }) as Promise<{ state: number; reasonCode: number; repairDeadline: bigint }>;
const expect = (ok: boolean, what: string) => { console.log((ok ? 'PASS ' : 'FAIL ') + what); if (!ok) process.exitCode = 1; };
const finding = (o: Partial<{ faultType: number; liquidDamage: boolean; newPhysicalDamage: boolean; openedElsewhere: boolean; faultListedAtSale: boolean }> = {}) => ({ faultType: 1, liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false, faultListedAtSale: false, ...o });

// A: sale, fault, claim, finding (real circuit), covered, repair not done in time, payout to the buyer
const b0 = await bal(acct.buyer.address);
let id = await newPass(); expect((await pass(id)).state === 2, 'A: pass Active after sale');
await tx('buyer', 'fileClaim', GP, abi, 'fileClaim', [id, 1, keccak256(toHex('desc')), keccak256(toHex('photos'))]);
await tx('repairer', 'submitFinding (real circuit #26)', GP, abi, 'submitFinding', [id, finding(), keccak256(toHex('finding-a'))]);
let c = await claim(id); expect(c.state === 2 && c.reasonCode === 0, 'A: ruled Covered, reason 0 by the real circuit');
await warp(8 * 86400); await tx('buyer2', 'settle (anyone calls it)', GP, abi, 'settle', [id]); gasBy.anyone += 0n;
expect((await bal(acct.buyer.address)) - b0 === DEP, 'A: buyer received the 50 USDC deposit'); expect((await pass(id)).state === 4, 'A: pass Closed');
// B: Not covered (liquid), then deposit back to shop after warranty + 30 days
id = await newPass(); await tx('buyer', 'fileClaim', GP, abi, 'fileClaim', [id, 1, keccak256(toHex('d')), keccak256(toHex('p'))]);
await tx('repairer', 'submitFinding (not covered)', GP, abi, 'submitFinding', [id, finding({ liquidDamage: true }), keccak256(toHex('finding-b'))]);
c = await claim(id); expect(c.state === 3 && c.reasonCode === 3, 'B: Not covered, reason 3 Liquid damage');
const s0 = await bal(acct.shop.address); await warp(125 * 86400); await tx('shop', 'withdrawDeposit', GP, abi, 'withdrawDeposit', [id]);
expect((await bal(acct.shop.address)) - s0 === DEP, 'B: shop took the deposit back after warranty + 30 days');
// C: no response: the buyer is paid, claim and pass close
id = await newPass(); const b1 = await bal(acct.buyer.address); await tx('buyer', 'fileClaim', GP, abi, 'fileClaim', [id, 1, keccak256(toHex('d')), keccak256(toHex('p'))]);
await warp(6 * 86400 + 5); await tx('buyer2', 'markUnassessed (no response, pays buyer)', GP, abi, 'markUnassessed', [id]);
expect((await bal(acct.buyer.address)) - b1 === DEP && (await pass(id)).state === 4 && (await claim(id)).state === 6, 'C: no response: buyer paid 50 USDC, claim Unassessed, pass Closed');
// D: repairer attests the repair (one attestation is enough)
id = await newPass(); await tx('buyer', 'fileClaim', GP, abi, 'fileClaim', [id, 1, keccak256(toHex('d')), keccak256(toHex('p'))]);
await tx('repairer', 'submitFinding (covered)', GP, abi, 'submitFinding', [id, finding(), keccak256(toHex('finding-d'))]);
await tx('repairer', 'attestRepair', GP, abi, 'attestRepair', [id]);
expect((await claim(id)).state === 4 && (await pass(id)).state === 2, 'D: repaired on the repairer attestation, pass back to Active');
// E: owner confirms a repair, then resale: offer and accept the transfer
id = await newPass(); await tx('buyer', 'fileClaim', GP, abi, 'fileClaim', [id, 1, keccak256(toHex('d')), keccak256(toHex('p'))]);
await tx('repairer2', 'submitFinding (backup repairer, covered)', GP, abi, 'submitFinding', [id, finding(), keccak256(toHex('finding-e'))].map((x) => x) as unknown[]).catch(async () => { await warp(3 * 86400 + 5); await tx('repairer2', 'submitFinding (backup repairer, covered)', GP, abi, 'submitFinding', [id, finding(), keccak256(toHex('finding-e'))]); });
await tx('buyer', 'confirmRepair (owner)', GP, abi, 'confirmRepair', [id]);
expect((await claim(id)).state === 4, 'E: repaired on the owner confirmation');
await tx('buyer', 'offerTransfer', GP, abi, 'offerTransfer', [id, acct.buyer2.address]); await tx('buyer2', 'acceptTransfer', GP, abi, 'acceptTransfer', [id]);
expect((await pass(id)).owner.toLowerCase() === acct.buyer2.address.toLowerCase(), 'E: pass handed to the new owner');
// F: cancelPending (a pass nobody accepted)
await tx('shop', 'USDC approve (deposit)', USDC, erc20, 'approve', [GP, DEP]);
const r = await tx('shop', 'createPass', GP, abi, 'createPass', [{ designatedBuyer: acct.buyer.address, primaryRepairer: acct.repairer.address, backupRepairer: acct.repairer2.address, processor: PROCESSOR, circuitId: BigInt(CIRCUIT_ID), serialCommitment: keccak256(toHex('dry-x')), conditionHash: keccak256(toHex('terms-x')), deposit: DEP, responsePeriod: 86400, repairPeriod: 86400, warrantyDays: 30, category: 1 }]);
const idF = BigInt(r.logs.find((l) => l.address.toLowerCase() === GP.toLowerCase() && l.topics.length === 3)!.topics[1]!);
await tx('shop', 'fund', GP, abi, 'fund', [idF]); await tx('shop', 'cancelPending', GP, abi, 'cancelPending', [idF]);

const price = await realGasPrice();
const byCall = new Map<string, { n: number; gas: bigint }>();
for (const r of rows) { const e = byCall.get(r.call) ?? { n: 0, gas: 0n }; e.n++; e.gas = e.gas > r.gas ? e.gas : r.gas; byCall.set(r.call, e); }
console.log('\nGas per call (largest seen), at the real price of ' + Number(price) / 1e9 + ' gwei');
for (const [k, v] of byCall) console.log(`  ${k.padEnd(42)} ${String(v.gas).padStart(8)} gas  ${okb(v.gas * price)} OKB  (x${v.n})`);
console.log('\nGas by wallet over this whole run (A to F), real price');
for (const n of [...NAMES]) console.log(`  ${n.padEnd(10)} ${String(gasBy[n]).padStart(9)} gas  ${okb(gasBy[n]! * price)} OKB`);
