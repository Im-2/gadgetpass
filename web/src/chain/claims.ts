// Claims, rulings, payouts and resale: reading them from the chain and sending the contract's existing functions.
// Nothing here changes the contract. Every function used is one the deployed contract already has.
import { decodeFunctionData, getAddress, keccak256, parseAbi, toHex, zeroHash, type Address, type Hex, type WalletClient } from 'viem';
import { CONFIG } from '../config.ts';
import { gpAbi as abi, publicClient, readAllPasses, readPass, type PassView } from './client.ts';
import { eventsAt, eventsForward, eventsRecent } from './logs.ts';
import { store } from '../app/store.ts';
import { ClaimState, findingByte, type ClaimLike, type Finding, type ShopRecord } from '../claims/words.ts';

const cfg = () => { if (!CONFIG.ready) throw new Error('No network is configured.'); return CONFIG; };
export const ZERO = '0x0000000000000000000000000000000000000000';

/** The network's own clock (latest block time). Deadlines are decided by this, not by the browser's clock. */
export async function chainNow(): Promise<number> {
  return Number((await publicClient().getBlock()).timestamp);
}

export interface ClaimView extends ClaimLike { descriptionHash: Hex; photosHash: Hex; findingHash: Hex }

const toClaim = (n: number, c: Record<string, unknown>): ClaimView => ({
  no: n, state: Number(c.state) as ClaimState, eligible: c.eligible as boolean, daysAtFiling: Number(c.daysAtFiling), claimedFault: Number(c.claimedFault), findingFault: Number(c.findingFault),
  reasonCode: Number(c.reasonCode), assessor: c.assessor as string, filedAt: Number(c.filedAt), findingAt: Number(c.findingAt), repairDeadline: Number(c.repairDeadline),
  descriptionHash: c.descriptionHash as Hex, photosHash: c.photosHash as Hex, findingHash: c.findingHash as Hex,
});

export async function readClaims(id: number, count: number): Promise<ClaimView[]> {
  return (await readClaimsMany([{ id, claimCount: count }]))[0]!;
}

/** The claims of several passes in a few batched state reads (Multicall3). */
export async function readClaimsMany(passes: { id: number; claimCount: number }[]): Promise<ClaimView[][]> {
  const calls = passes.flatMap((p) => Array.from({ length: p.claimCount }, (_, i) => ({ address: cfg().contract, abi, functionName: 'getClaim', args: [BigInt(p.id), BigInt(i + 1)] })));
  const rs = calls.length ? ((await publicClient().multicall({ allowFailure: false, batchSize: 16_384, contracts: calls as never })) as unknown as Record<string, unknown>[]) : [];
  let k = 0;
  return passes.map((p) => Array.from({ length: p.claimCount }, (_, i) => toClaim(i + 1, rs[k++]!)));
}

const blockTime = async (n: bigint) => Number((await publicClient().getBlock({ blockNumber: n })).timestamp);

export interface Ruling { tx: Hex; by: string; at: number; /** What the repairer reported. Null when the contract ruled by itself (claim filed too late) or the transaction could not be read. */ finding: Finding | null }

/** How a claim was decided: the transaction that carried the ruling, who sent it and the exact answers the rule was given. Public to anyone. */
export async function readRuling(id: number, claimNo: number): Promise<Ruling | null> {
  const claim = toClaim(claimNo, (await publicClient().readContract({ address: cfg().contract, abi, functionName: 'getClaim', args: [BigInt(id), BigInt(claimNo)] })) as Record<string, unknown>);
  // the ruling happened at findingAt (a late claim is ruled by the contract when it is filed, and findingAt is set then too)
  const [l] = await eventsAt('ClaimRuled', { passId: BigInt(id), claimNo: BigInt(claimNo) }, claim.findingAt);
  if (!l) return null;
  const at = await blockTime(l.blockNumber);
  const assessor = String(l.args.assessor);
  if (assessor.toLowerCase() === ZERO) return { tx: l.transactionHash, by: ZERO, at, finding: null };
  let finding: Finding | null = null;
  try {
    const t = await publicClient().getTransaction({ hash: l.transactionHash });
    const d = decodeFunctionData({ abi, data: t.input });
    if (d.functionName === 'submitFinding') {
      const f = (d.args as unknown as [bigint, { faultType: number; liquidDamage: boolean; newPhysicalDamage: boolean; openedElsewhere: boolean; faultListedAtSale: boolean }])[1];
      finding = { faultType: Number(f.faultType), liquidDamage: f.liquidDamage, newPhysicalDamage: f.newPhysicalDamage, openedElsewhere: f.openedElsewhere, faultListedAtSale: f.faultListedAtSale };
    }
  } catch { /* leave null: shown as "the answers could not be read" */ }
  return { tx: l.transactionHash, by: assessor, at, finding };
}

/** The payment record. The contract does not store when the payout happened, only that it can happen after a known time, so this looks forward from that time in a few windows and gives up quietly (the payment itself is read from state and is always shown). */
export async function readPayoutTx(id: number, claimNo: number): Promise<Hex | null> {
  const pass = await readPass(id);
  const claim = (await readClaims(id, claimNo))[claimNo - 1]!;
  const notBefore = claim.state === ClaimState.Unassessed ? claim.filedAt + 2 * pass.responsePeriod : claim.repairDeadline;
  const [l] = await eventsForward('ClaimPaidOut', { passId: BigInt(id), claimNo: BigInt(claimNo) }, notBefore);
  return l?.transactionHash ?? null;
}

const evalAbi = parseAbi(['function eval(uint256 circuitId, bytes input) view returns (bytes)']);
/** Re-run the published rule on the same answers. Read-only: nothing is sent and nothing is paid. */
export async function rerunCircuit(processor: string, circuitId: number, finding: Finding): Promise<{ covered: boolean; code: number; output: Hex }> {
  const out = (await publicClient().readContract({ address: processor as Address, abi: evalAbi, functionName: 'eval', args: [BigInt(circuitId), toHex(findingByte(finding), { size: 1 })] })) as Hex;
  const b = parseInt(out.slice(2, 4), 16);
  return { covered: (b & 1) === 1, code: b >> 1, output: out };
}

export interface OwnerStep { kind: 'accepted' | 'transferred' | 'now'; to: string; from?: string; at?: number; tx?: Hex }

const TRANSFER_TOPIC = keccak256(toHex('TransferAccepted(uint256,address,address)'));
const savedTransfers = (): Record<string, Hex> => { try { return JSON.parse(store.get('gp.transfers') || '{}'); } catch { return {}; } };
/** Remembered on this device when the new owner accepts, so their own copy can be rebuilt later without searching the chain. */
export const rememberTransfer = (id: number, tx: Hex) => store.set('gp.transfers', JSON.stringify({ ...savedTransfers(), [id]: tx }));

/** A hand-over read from its own transaction (one receipt read). */
export async function transferFromTx(id: number, tx: Hex): Promise<OwnerStep | null> {
  const r = await publicClient().getTransactionReceipt({ hash: tx }).catch(() => null);
  const log = r?.logs.find((l) => l.address.toLowerCase() === cfg().contract.toLowerCase() && l.topics[0] === TRANSFER_TOPIC && BigInt(l.topics[1]!) === BigInt(id));
  if (!r || r.status !== 'success' || !log) return null;
  return { kind: 'transferred', from: getAddress('0x' + log.topics[2]!.slice(26)), to: getAddress('0x' + log.topics[3]!.slice(26)), at: await blockTime(r.blockNumber), tx };
}

/** The latest hand-over: from the saved transaction on this device, else from the last few minutes of the chain. Null when neither finds it. */
export async function findLatestTransfer(id: number, owner: string): Promise<OwnerStep | null> {
  const saved = savedTransfers()[id];
  if (saved) { const t = await transferFromTx(id, saved); if (t && t.to.toLowerCase() === owner.toLowerCase()) return t; }
  const [l] = (await eventsRecent('TransferAccepted', { passId: BigInt(id) })).reverse();
  return l ? { kind: 'transferred', from: String(l.args.from), to: String(l.args.to), at: await blockTime(l.blockNumber), tx: l.transactionHash } : null;
}

/** Who has owned the pass, oldest first. The first owner comes from the acceptance (found by time), the current owner from state.
 *  Hand-overs are only listed when their record can be found without a long scan; otherwise the current owner is shown without a date. */
export async function readOwners(pass: PassView, acceptance: { tx: Hex; owner: string; timestamp: number } | null): Promise<OwnerStep[]> {
  const steps: OwnerStep[] = [];
  if (acceptance) steps.push({ kind: 'accepted', to: acceptance.owner, at: acceptance.timestamp, tx: acceptance.tx });
  if (!acceptance || acceptance.owner.toLowerCase() !== pass.owner.toLowerCase()) {
    steps.push((await findLatestTransfer(pass.id, pass.owner)) ?? { kind: 'now', to: pass.owner });
  }
  return steps;
}

/** A shop's public counts, read from contract state: its passes and their claims. Plain numbers, no rating. */
export async function shopRecord(shop: string): Promise<ShopRecord> {
  const mine = (await readAllPasses()).filter((p) => p.shop.toLowerCase() === shop.toLowerCase());
  const all = (await readClaimsMany(mine)).flat();
  const sold = mine.filter((p) => p.accepted && p.funded).length;
  const covered = all.filter((c) => c.state === ClaimState.Covered || c.state === ClaimState.Repaired || c.state === ClaimState.PaidOut).length;
  return { sold, claims: all.length, covered, notCovered: all.filter((c) => c.state === ClaimState.NotCovered).length, noResponse: all.filter((c) => c.state === ClaimState.Unassessed).length, open: all.filter((c) => c.state === ClaimState.Filed).length };
}

// ------------------------------------------------------------------ actions

const call = async (w: WalletClient, functionName: string, args: unknown[]): Promise<Hex> => {
  const h = await w.writeContract({ account: w.account!, chain: w.chain, address: cfg().contract, abi, functionName, args } as never);
  const r = await publicClient().waitForTransactionReceipt({ hash: h });
  if (r.status !== 'success') throw new Error('The network rejected this step.');
  return h;
};

/** A short description stays on the device; only its fingerprint is recorded. Empty text records no fingerprint. */
const hashText = (t: string): Hex => (t.trim() ? keccak256(toHex(t.trim())) : zeroHash);
export const fileClaim = (w: WalletClient, id: number, faultType: number, description: string) => call(w, 'fileClaim', [BigInt(id), faultType, hashText(description), zeroHash]);

/** The repairer's report goes in as the five answers; the fingerprint covers the pass, the claim and the answers. */
export const submitFinding = (w: WalletClient, id: number, claimNo: number, f: Finding) =>
  call(w, 'submitFinding', [BigInt(id), f, keccak256(toHex(JSON.stringify({ pass: id, claim: claimNo, ...f })))]);

export const confirmRepairAsOwner = (w: WalletClient, id: number) => call(w, 'confirmRepair', [BigInt(id)]);
export const attestRepair = (w: WalletClient, id: number) => call(w, 'attestRepair', [BigInt(id)]);
export const settleClaim = (w: WalletClient, id: number) => call(w, 'settle', [BigInt(id)]);
export const markUnassessed = (w: WalletClient, id: number) => call(w, 'markUnassessed', [BigInt(id)]);
export const offerTransfer = (w: WalletClient, id: number, to: string) => call(w, 'offerTransfer', [BigInt(id), to]);
export const acceptTransfer = async (w: WalletClient, id: number) => { const h = await call(w, 'acceptTransfer', [BigInt(id)]); rememberTransfer(id, h); return h; };
export const withdrawDeposit = (w: WalletClient, id: number) => call(w, 'withdrawDeposit', [BigInt(id)]);

export async function passAndClaims(id: number): Promise<{ pass: PassView; claims: ClaimView[]; now: number }> {
  const pass = await readPass(id);
  return { pass, claims: await readClaims(id, pass.claimCount), now: await chainNow() };
}
