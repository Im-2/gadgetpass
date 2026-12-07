// Everything that talks to the chain: reads, the agreement checker's chain view, and the shop / buyer actions.
import type { Abi } from 'viem';
import { createPublicClient, http, keccak256, toHex, parseAbi, getAddress, type Hex, type Address, type PublicClient, type WalletClient } from 'viem';
import abiJson from './gadgetpass.abi.json';
import { CONFIG, type ReadyConfig } from '../config.ts';
import { appUrl } from '../links.ts';
import { depositUnits, termsHash, type Terms, type GadgetType } from '../terms/terms.ts';
import type { ChainPass, ChainReader } from '../pdf/agreement.ts';

const abi = abiJson as unknown as Abi;
export const gpAbi = abi;
const ERC20 = parseAbi(['function approve(address,uint256) returns (bool)', 'function allowance(address,address) view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);

export type Role = 'shop' | 'buyer' | 'repairer';
export const ROLE_LABEL: Record<Role, string> = { shop: 'Shop', buyer: 'Buyer', repairer: 'Repairer' };

export const chainDef = (c: ReadyConfig) => ({
  id: c.chainId,
  name: c.networkName,
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [c.rpc] } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' as Address } },
});

let pub: PublicClient | null = null;
export function publicClient(): PublicClient {
  if (!CONFIG.ready) throw new Error('No network is configured.');
  return (pub ??= createPublicClient({ chain: chainDef(CONFIG), transport: http(CONFIG.rpc) }) as PublicClient);
}

const c = () => {
  if (!CONFIG.ready) throw new Error('No network is configured.');
  return CONFIG;
};

export enum PassState { None, Pending, Active, ClaimOpen, Closed }
export interface PassView extends ChainPass {
  id: number; state: PassState; accepted: boolean; funded: boolean; category: number; conditionHash: Hex; serialCommitment: Hex; claimCount: number; pendingOwner: string;
}

function toPass(id: number, p: Record<string, unknown>): PassView {
  const startedAt = Number(p.startedAt), warrantyDays = Number(p.warrantyDays);
  return {
    id, state: Number(p.state), accepted: p.accepted as boolean, funded: p.funded as boolean, category: Number(p.category),
    shop: p.shop as string, owner: p.owner as string, conditionHash: p.conditionHash as Hex, serialCommitment: p.serialCommitment as Hex, deposit: p.deposit as bigint,
    startedAt, warrantyDays, primaryRepairer: p.primaryRepairer as string, backupRepairer: p.backupRepairer as string,
    processor: p.processor as string, circuitId: Number(p.circuitId), responsePeriod: Number(p.responsePeriod), repairPeriod: Number(p.repairPeriod),
    // same rule as the contract's coverageEnd(): the day it started plus the warranty days plus one
    coverageEnd: startedAt === 0 ? 0 : startedAt + (warrantyDays + 1) * 86400, claimCount: Number(p.claimCount), pendingOwner: p.pendingOwner as string,
  };
}

export async function readPass(id: number): Promise<PassView> {
  try {
    return toPass(id, (await publicClient().readContract({ address: c().contract, abi, functionName: 'getPass', args: [BigInt(id)] })) as Record<string, unknown>);
  } catch (e) {
    // the contract reverts (WrongState) for a pass number that was never created: show it as "does not exist", not as a network error
    if (/WrongState/.test(String((e as Error).message))) return toPass(id, { state: 0, accepted: false, funded: false, category: 0, shop: ZERO_ADDR, owner: ZERO_ADDR, conditionHash: '0x' + '0'.repeat(64), serialCommitment: '0x' + '0'.repeat(64), deposit: 0n, startedAt: 0, warrantyDays: 0, primaryRepairer: ZERO_ADDR, backupRepairer: ZERO_ADDR, processor: ZERO_ADDR, circuitId: 0, responsePeriod: 0, repairPeriod: 0, claimCount: 0, pendingOwner: ZERO_ADDR });
    throw e;
  }
}
const ZERO_ADDR = '0x0000000000000000000000000000000000000000';

/** Every pass, read from contract state in a few batched calls (Multicall3). No event scan. */
export async function readAllPasses(): Promise<PassView[]> {
  const total = Number(await publicClient().readContract({ address: c().contract, abi, functionName: 'passCount' }));
  if (!total) return [];
  const rs = await publicClient().multicall({ allowFailure: false, batchSize: 16_384, contracts: Array.from({ length: total }, (_, i) => ({ address: c().contract, abi, functionName: 'getPass', args: [BigInt(i + 1)] })) as never }) as unknown as Record<string, unknown>[];
  return rs.map((p, i) => toPass(i + 1, p));
}

export async function passCount(): Promise<number> {
  return Number(await publicClient().readContract({ address: c().contract, abi, functionName: 'passCount' }));
}

export interface Acceptance { tx: Hex; owner: string; timestamp: number }
/** The acceptance of a pass, from the transaction that did it (one receipt read). */
export async function acceptanceFromTx(tx: Hex): Promise<Acceptance | null> {
  const r = await publicClient().getTransactionReceipt({ hash: tx }).catch(() => null);
  const log = r?.logs.find((l) => l.address.toLowerCase() === c().contract.toLowerCase() && l.topics[0] === ACCEPT_TOPIC);
  if (!r || r.status !== 'success' || !log) return null;
  const b = await publicClient().getBlock({ blockNumber: r.blockNumber });
  return { tx, owner: getAddress('0x' + log.topics[2]!.slice(26)), timestamp: Number(b.timestamp) };
}

/** The acceptance of a pass found without a scan: the pass records when it started (the moment of acceptance once the deposit is in), so only the few blocks around that time are searched. Null if not found. */
export async function findAcceptance(id: number, startedAt: number): Promise<Acceptance | null> {
  const { eventsAt } = await import('./logs.ts');
  const l = (await eventsAt('PassAccepted', { passId: BigInt(id) }, startedAt))[0];
  if (!l || !l.transactionHash) return null;
  const b = await publicClient().getBlock({ blockNumber: l.blockNumber });
  return { tx: l.transactionHash, owner: String(l.args.owner), timestamp: Number(b.timestamp) };
}

export const chainReader = (): ChainReader => ({
  chainId: c().chainId,
  contract: c().contract,
  getPass: (id) => readPass(id),
  getAcceptance: async (tx) => {
    const r = await publicClient().getTransactionReceipt({ hash: tx }).catch(() => null);
    if (!r || r.status !== 'success') return null;
    const log = r.logs.find((l) => l.address.toLowerCase() === c().contract.toLowerCase() && l.topics[0] === ACCEPT_TOPIC);
    if (!log) return null;
    const b = await publicClient().getBlock({ blockNumber: r.blockNumber });
    return { passId: Number(BigInt(log.topics[1]!)), owner: getAddress('0x' + log.topics[2]!.slice(26)), timestamp: Number(b.timestamp) };
  },
  getTransfer: async (tx) => {
    const r = await publicClient().getTransactionReceipt({ hash: tx }).catch(() => null);
    if (!r || r.status !== 'success') return null;
    const log = r.logs.find((l) => l.address.toLowerCase() === c().contract.toLowerCase() && l.topics[0] === TRANSFER_TOPIC);
    if (!log) return null;
    const b = await publicClient().getBlock({ blockNumber: r.blockNumber });
    return { passId: Number(BigInt(log.topics[1]!)), from: getAddress('0x' + log.topics[2]!.slice(26)), to: getAddress('0x' + log.topics[3]!.slice(26)), timestamp: Number(b.timestamp) };
  },
  getClaims: async (id) => {
    const { readClaims } = await import('./claims.ts');
    return readClaims(id, (await readPass(id)).claimCount);
  },
  verifyUrl: (id, fp) => appUrl(`/verify?pass=${id}&fp=${fp}`),
});
const ACCEPT_TOPIC = keccak256(toHex('PassAccepted(uint256,address)'));
const TRANSFER_TOPIC = keccak256(toHex('TransferAccepted(uint256,address,address)'));

export async function usdcBalance(a: string): Promise<bigint> {
  return publicClient().readContract({ address: c().usdc, abi: ERC20, functionName: 'balanceOf', args: [a as Address] });
}

const categoryOf: Record<GadgetType, number> = { phone: 0, laptop: 1, tablet: 2 };

/** Shop: approve the deposit, create the pass, lock the deposit. Returns the new pass number. */
export async function createAndFund(w: WalletClient, t: Terms, serial: string, onStep: (s: string) => void): Promise<{ passId: number; secret: string }> {
  const cfg = c();
  const account = w.account!;
  const secret = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const deposit = depositUnits(t.depositUsdc);
  const send = async (fn: () => Promise<Hex>) => {
    const h = await fn();
    const r = await publicClient().waitForTransactionReceipt({ hash: h });
    if (r.status !== 'success') throw new Error('The network rejected a step.');
    return r;
  };
  onStep('Allowing the deposit to be set aside (step 1 of 3)');
  await send(() => w.writeContract({ account, chain: w.chain, address: cfg.usdc, abi: ERC20, functionName: 'approve', args: [cfg.contract, deposit] }));
  onStep('Creating the pass (step 2 of 3)');
  const r = await send(() =>
    w.writeContract({
      account, chain: w.chain, address: cfg.contract, abi, functionName: 'createPass',
      args: [{
        designatedBuyer: '0x0000000000000000000000000000000000000000', primaryRepairer: t.primaryRepairer, backupRepairer: t.backupRepairer, processor: t.processor,
        circuitId: BigInt(t.circuitId), serialCommitment: keccak256(toHex(serial.trim().toUpperCase() + ':' + secret)), conditionHash: termsHash(t), deposit,
        responsePeriod: t.responseDays * 86400, repairPeriod: t.repairDays * 86400, warrantyDays: t.warrantyDays, category: categoryOf[t.type],
      }],
    }),
  );
  const created = r.logs.find((l) => l.address.toLowerCase() === cfg.contract.toLowerCase() && l.topics.length === 3);
  const passId = Number(BigInt(created!.topics[1]!));
  onStep('Setting aside the deposit (step 3 of 3)');
  await send(() => w.writeContract({ account, chain: w.chain, address: cfg.contract, abi, functionName: 'fund', args: [BigInt(passId)] }));
  return { passId, secret };
}

export async function acceptPass(w: WalletClient, id: number): Promise<Hex> {
  const h = await w.writeContract({ account: w.account!, chain: w.chain, address: c().contract, abi, functionName: 'accept', args: [BigInt(id)] });
  const r = await publicClient().waitForTransactionReceipt({ hash: h });
  if (r.status !== 'success') throw new Error('The network rejected the acceptance.');
  return h;
}

export interface ShopSummary { passes: PassView[]; sold: number; claims: number; open: number; paidOut: number; unassessed: number }

/** A shop's passes and its record as plain counts, read from contract state (no event scan). */
export async function shopSummary(shop: string): Promise<ShopSummary> {
  const mine = (await readAllPasses()).filter((p) => p.shop.toLowerCase() === shop.toLowerCase());
  const { readClaimsMany } = await import('./claims.ts');
  const claimsOf = await readClaimsMany(mine);
  const sold = mine.filter((p) => p.accepted && p.funded).length;
  const claims = mine.reduce((n, p) => n + p.claimCount, 0);
  const open = mine.filter((p) => p.state === PassState.ClaimOpen).length;
  const all = claimsOf.flat();
  // a deposit paid to the owner: a covered claim settled, or no response
  const paidOut = all.filter((x) => x.state === 5 || x.state === 6).length;
  const unassessed = all.filter((x) => x.state === 6).length;
  return { passes: mine.reverse(), sold, claims, open, paidOut, unassessed };
}

/** Passes where this wallet is the buyer, or a named repairer. */
export async function passesFor(addr: string, as: 'owner' | 'repairer'): Promise<PassView[]> {
  const all = await readAllPasses();
  const a = addr.toLowerCase();
  return all.filter((p) => (as === 'owner' ? p.owner.toLowerCase() === a : p.primaryRepairer.toLowerCase() === a || p.backupRepairer.toLowerCase() === a)).reverse();
}
