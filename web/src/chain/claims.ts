// Claims, rulings, payouts and resale: reading them from the chain and sending the contract's existing functions.
// Nothing here changes the contract. Every function used is one the deployed contract already has.
import { decodeFunctionData, keccak256, parseAbi, toHex, zeroHash, type Address, type Hex, type WalletClient } from 'viem';
import { CONFIG } from '../config.ts';
import { gpAbi as abi, publicClient, readPass, type PassView } from './client.ts';
import { ClaimState, findingByte, type ClaimLike, type Finding, type ShopRecord } from '../claims/words.ts';

const cfg = () => { if (!CONFIG.ready) throw new Error('No network is configured.'); return CONFIG; };
export const ZERO = '0x0000000000000000000000000000000000000000';

/** The network's own clock (latest block time). Deadlines are decided by this, not by the browser's clock. */
export async function chainNow(): Promise<number> {
  return Number((await publicClient().getBlock()).timestamp);
}

export interface ClaimView extends ClaimLike { descriptionHash: Hex; photosHash: Hex; findingHash: Hex }

export async function readClaims(id: number, count: number): Promise<ClaimView[]> {
  const out: ClaimView[] = [];
  for (let n = 1; n <= count; n++) {
    const c = (await publicClient().readContract({ address: cfg().contract, abi, functionName: 'getClaim', args: [BigInt(id), BigInt(n)] })) as Record<string, unknown>;
    out.push({
      no: n, state: Number(c.state) as ClaimState, eligible: c.eligible as boolean, daysAtFiling: Number(c.daysAtFiling), claimedFault: Number(c.claimedFault), findingFault: Number(c.findingFault),
      reasonCode: Number(c.reasonCode), assessor: c.assessor as string, filedAt: Number(c.filedAt), findingAt: Number(c.findingAt), repairDeadline: Number(c.repairDeadline),
      descriptionHash: c.descriptionHash as Hex, photosHash: c.photosHash as Hex, findingHash: c.findingHash as Hex,
    });
  }
  return out;
}

const events = async (eventName: string, args: Record<string, unknown>) =>
  publicClient().getContractEvents({ address: cfg().contract, abi, eventName, args, fromBlock: cfg().fromBlock } as never) as Promise<{ transactionHash: Hex; blockNumber: bigint; args: Record<string, unknown> }[]>;

const blockTime = async (n: bigint) => Number((await publicClient().getBlock({ blockNumber: n })).timestamp);

export interface Ruling { tx: Hex; by: string; at: number; /** What the repairer reported. Null when the contract ruled by itself (claim filed too late) or the transaction could not be read. */ finding: Finding | null }

/** How a claim was decided: the transaction that carried the ruling, who sent it and the exact answers the rule was given. Public to anyone. */
export async function readRuling(id: number, claimNo: number): Promise<Ruling | null> {
  const [l] = await events('ClaimRuled', { passId: BigInt(id), claimNo: BigInt(claimNo) });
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

export async function readPayoutTx(id: number, claimNo: number): Promise<Hex | null> {
  const [l] = await events('ClaimPaidOut', { passId: BigInt(id), claimNo: BigInt(claimNo) });
  return l?.transactionHash ?? null;
}

const evalAbi = parseAbi(['function eval(uint256 circuitId, bytes input) view returns (bytes)']);
/** Re-run the published rule on the same answers. Read-only: nothing is sent and nothing is paid. */
export async function rerunCircuit(processor: string, circuitId: number, finding: Finding): Promise<{ covered: boolean; code: number; output: Hex }> {
  const out = (await publicClient().readContract({ address: processor as Address, abi: evalAbi, functionName: 'eval', args: [BigInt(circuitId), toHex(findingByte(finding), { size: 1 })] })) as Hex;
  const b = parseInt(out.slice(2, 4), 16);
  return { covered: (b & 1) === 1, code: b >> 1, output: out };
}

export interface OwnerStep { kind: 'accepted' | 'transferred'; to: string; from?: string; at: number; tx: Hex }
/** Who has owned the pass, oldest first. */
export async function readOwners(id: number): Promise<OwnerStep[]> {
  const steps: OwnerStep[] = [];
  const acc = await events('PassAccepted', { passId: BigInt(id) });
  for (const l of acc) steps.push({ kind: 'accepted', to: String(l.args.owner), at: await blockTime(l.blockNumber), tx: l.transactionHash });
  const tr = await events('TransferAccepted', { passId: BigInt(id) });
  for (const l of tr) steps.push({ kind: 'transferred', from: String(l.args.from), to: String(l.args.to), at: await blockTime(l.blockNumber), tx: l.transactionHash });
  return steps.sort((a, b) => a.at - b.at);
}

/** A shop's public counts, read from events alone. Plain numbers, no rating. */
export async function shopRecord(shop: string): Promise<ShopRecord> {
  const a = shop as Address;
  const [sold, filed, ruled, nobody] = await Promise.all([
    events('PassActivated', { shop: a }), events('ClaimFiled', { shop: a }), events('ClaimRuled', { shop: a }), events('ClaimUnassessed', { shop: a }),
  ]);
  const covered = ruled.filter((l) => l.args.covered === true).length;
  const notCovered = ruled.length - covered;
  return { sold: sold.length, claims: filed.length, covered, notCovered, noResponse: nobody.length, open: filed.length - ruled.length - nobody.length };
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
export const acceptTransfer = (w: WalletClient, id: number) => call(w, 'acceptTransfer', [BigInt(id)]);
export const withdrawDeposit = (w: WalletClient, id: number) => call(w, 'withdrawDeposit', [BigInt(id)]);

export async function passAndClaims(id: number): Promise<{ pass: PassView; claims: ClaimView[]; now: number }> {
  const pass = await readPass(id);
  return { pass, claims: await readClaims(id, pass.claimCount), now: await chainNow() };
}
