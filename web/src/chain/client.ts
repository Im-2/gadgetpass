// Everything that talks to the chain: reads, the agreement checker's chain view, and the shop / buyer actions.
import type { Abi } from 'viem';
import { createPublicClient, createWalletClient, custom, http, keccak256, toHex, parseAbi, getAddress, type Hex, type Address, type PublicClient, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import abiJson from './gadgetpass.abi.json';
import { CONFIG, type ReadyConfig } from '../config.ts';
import { appUrl } from '../links.ts';
import { depositUnits, termsHash, type Terms, type GadgetType } from '../terms/terms.ts';
import type { ChainPass, ChainReader } from '../pdf/agreement.ts';

const abi = abiJson as unknown as Abi;
const ERC20 = parseAbi(['function approve(address,uint256) returns (bool)', 'function allowance(address,address) view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);

export type Role = 'shop' | 'buyer' | 'repairer';
export const ROLE_LABEL: Record<Role, string> = { shop: 'Shop', buyer: 'Buyer', repairer: 'Repairer' };
/** Throwaway wallets for the local copy only. Index 0 deployed the contract. The keys are public, derived from a fixed text, and hold no real money. */
export const TEST_WALLET_INDEX: Record<'shop' | 'buyer' | 'primaryRepairer' | 'backupRepairer', number> = { shop: 1, buyer: 2, primaryRepairer: 3, backupRepairer: 4 };
export const testAccount = (i: number) => privateKeyToAccount(keccak256(toHex(`gadgetpass-local-test-wallet-${i}`)));

export const chainDef = (c: ReadyConfig) => ({
  id: c.chainId,
  name: c.networkName,
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [c.rpc] } },
});

let pub: PublicClient | null = null;
export function publicClient(): PublicClient {
  if (!CONFIG.ready) throw new Error('No network is configured.');
  return (pub ??= createPublicClient({ chain: chainDef(CONFIG), transport: http(CONFIG.rpc) }) as PublicClient);
}

export function testWalletClient(index: number): WalletClient {
  if (!CONFIG.ready || !CONFIG.isLocal) throw new Error('Test wallets only work on the local copy.');
  return createWalletClient({ account: testAccount(index), chain: chainDef(CONFIG), transport: http(CONFIG.rpc) });
}

export function injectedWalletClient(account: Address): WalletClient {
  if (!CONFIG.ready) throw new Error('No network is configured.');
  const eth = (window as unknown as { ethereum?: { request: unknown } }).ethereum;
  if (!eth) throw new Error('No browser wallet found.');
  return createWalletClient({ account, chain: chainDef(CONFIG), transport: custom(eth as never) });
}

const c = () => {
  if (!CONFIG.ready) throw new Error('No network is configured.');
  return CONFIG;
};

export enum PassState { None, Pending, Active, ClaimOpen, Closed }
export interface PassView extends ChainPass {
  id: number; state: PassState; accepted: boolean; funded: boolean; category: number; conditionHash: Hex; serialCommitment: Hex; claimCount: number;
}

export async function readPass(id: number): Promise<PassView> {
  const p = (await publicClient().readContract({ address: c().contract, abi, functionName: 'getPass', args: [BigInt(id)] })) as Record<string, unknown>;
  const end = (await publicClient().readContract({ address: c().contract, abi, functionName: 'coverageEnd', args: [BigInt(id)] }).catch(() => 0n)) as bigint;
  return {
    id, state: Number(p.state), accepted: p.accepted as boolean, funded: p.funded as boolean, category: Number(p.category),
    shop: p.shop as string, owner: p.owner as string, conditionHash: p.conditionHash as Hex, serialCommitment: p.serialCommitment as Hex, deposit: p.deposit as bigint,
    startedAt: Number(p.startedAt), warrantyDays: Number(p.warrantyDays), primaryRepairer: p.primaryRepairer as string, backupRepairer: p.backupRepairer as string,
    processor: p.processor as string, circuitId: Number(p.circuitId), responsePeriod: Number(p.responsePeriod), repairPeriod: Number(p.repairPeriod),
    coverageEnd: Number(end), claimCount: Number(p.claimCount),
  };
}

export async function passCount(): Promise<number> {
  return Number(await publicClient().readContract({ address: c().contract, abi, functionName: 'passCount' }));
}

/** The acceptance event for a pass, with the transaction and block time. Null until the buyer has accepted. */
export async function findAcceptance(id: number): Promise<{ tx: Hex; owner: string; timestamp: number } | null> {
  const logs = await publicClient().getContractEvents({ address: c().contract, abi, eventName: 'PassAccepted', args: { passId: BigInt(id) }, fromBlock: c().fromBlock });
  const l = logs[0];
  if (!l || !l.transactionHash) return null;
  const b = await publicClient().getBlock({ blockNumber: l.blockNumber! });
  return { tx: l.transactionHash, owner: (l as unknown as { args: { owner: string } }).args.owner, timestamp: Number(b.timestamp) };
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
  verifyUrl: (id, fp) => appUrl(`/verify?pass=${id}&fp=${fp}`),
});
const ACCEPT_TOPIC = keccak256(toHex('PassAccepted(uint256,address)'));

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

/** A shop's passes and its record as plain counts, read from the contract's events. */
export async function shopSummary(shop: string): Promise<ShopSummary> {
  const cfg = c();
  const created = await publicClient().getContractEvents({ address: cfg.contract, abi, eventName: 'PassCreated', args: { shop: shop as Address }, fromBlock: cfg.fromBlock });
  const ids = created.map((l) => Number((l as unknown as { args: { passId: bigint } }).args.passId));
  const passes = await Promise.all(ids.map(readPass));
  const sold = passes.filter((p) => p.accepted && p.funded).length;
  const claims = passes.reduce((n, p) => n + p.claimCount, 0);
  const open = passes.filter((p) => p.state === PassState.ClaimOpen).length;
  const idSet = new Set(ids.map(BigInt));
  const ev = async (eventName: string) => (await publicClient().getContractEvents({ address: cfg.contract, abi, eventName, fromBlock: cfg.fromBlock } as never)).filter((l) => idSet.has((l as unknown as { args: { passId: bigint } }).args.passId)).length;
  const [paidOut, unassessed] = await Promise.all([ev('ClaimPaidOut'), ev('ClaimUnassessed')]);
  return { passes: passes.reverse(), sold, claims, open, paidOut, unassessed };
}

/** Passes where this wallet is the buyer, or a named repairer. */
export async function passesFor(addr: string, as: 'owner' | 'repairer'): Promise<PassView[]> {
  const total = await passCount();
  const all = await Promise.all(Array.from({ length: total }, (_, i) => readPass(i + 1)));
  const a = addr.toLowerCase();
  return all.filter((p) => (as === 'owner' ? p.owner.toLowerCase() === a : p.primaryRepairer.toLowerCase() === a || p.backupRepairer.toLowerCase() === a)).reverse();
}
