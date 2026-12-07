// Reading events when the public node allows at most 100 blocks per eth_getLogs query (X Layer: rpc.xlayer.tech, dRPC, thirdweb all do).
// Rules: never scan from the deploy block. Find the one block an event happened in from a time the contract already stores
// (startedAt, findingAt, ...), then ask for a few dozen blocks around it. Anything else is cut into windows of WINDOW blocks and capped.
import type { Hex } from 'viem';
import { CONFIG } from '../config.ts';
import { gpAbi as abi, publicClient } from './client.ts';
import { bisectBlock } from './blocksearch.ts';

/** Blocks per query. The node's limit is 100; this stays well under it. */
export const WINDOW = 90n;
export type Logged = { transactionHash: Hex; blockNumber: bigint; args: Record<string, unknown> };

const cfg = () => { if (!CONFIG.ready) throw new Error('No network is configured.'); return CONFIG; };
const tsCache = new Map<bigint, number>();
async function tsOf(n: bigint): Promise<number> {
  const hit = tsCache.get(n); if (hit !== undefined) return hit;
  const t = Number((await publicClient().getBlock({ blockNumber: n })).timestamp);
  tsCache.set(n, t); return t;
}

/** The first block whose time is at or after `target` (seconds). Interpolates, then bisects: a handful of getBlock calls, no log queries. Null if the chain has not reached that time. */
export async function blockAtOrAfter(target: number): Promise<bigint | null> {
  const latest = await publicClient().getBlock();
  const hi = latest.number, tHi = Number(latest.timestamp);
  if (target > tHi) return null;
  const lo = cfg().fromBlock, tLo = await tsOf(lo);
  if (target <= tLo) return lo;
  return bisectBlock(target, lo, tLo, hi, tHi, tsOf);
}

/** One query, one window. Callers keep (to - from) under the node's limit. */
async function window(eventName: string, args: Record<string, unknown>, from: bigint, to: bigint): Promise<Logged[]> {
  const head = await publicClient().getBlockNumber(); // some nodes refuse a range that ends after their newest block
  if (to > head) to = head;
  if (from > to) return [];
  return (await publicClient().getContractEvents({ address: cfg().contract, abi, eventName, args, fromBlock: from, toBlock: to } as never)) as unknown as Logged[];
}

/** Events that happened at a time the contract recorded: around the block found for that time. One query of 50 blocks. */
export async function eventsAt(eventName: string, args: Record<string, unknown>, at: number): Promise<Logged[]> {
  if (!at) return [];
  const b = await blockAtOrAfter(at);
  if (b === null) return [];
  return window(eventName, args, b, b + 49n);
}

/** Events that happened some time at or after a known lower-bound time. Walks forward in windows, at most `maxWindows`; stops at the first hit. */
export async function eventsForward(eventName: string, args: Record<string, unknown>, notBefore: number, maxWindows = 8): Promise<Logged[]> {
  const start = await blockAtOrAfter(notBefore);
  if (start === null) return [];
  const head = (await publicClient().getBlock()).number;
  for (let w = 0; w < maxWindows; w += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, maxWindows - w) }, (_, k) => {
      const from = start + BigInt(w + k) * (WINDOW + 1n);
      return from > head ? Promise.resolve([] as Logged[]) : window(eventName, args, from, from + WINDOW);
    }));
    const hit = batch.flat(); if (hit.length) return hit;
    if (start + BigInt(w + 4) * (WINDOW + 1n) > head) break;
  }
  return [];
}

/** The most recent events, looking back from the newest block in windows, at most `maxWindows`. For "did this just happen" only. */
export async function eventsRecent(eventName: string, args: Record<string, unknown>, maxWindows = 12): Promise<Logged[]> {
  const head = (await publicClient().getBlock()).number;
  const floor = cfg().fromBlock;
  for (let w = 0; w < maxWindows; w += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, maxWindows - w) }, (_, k) => {
      const to = head - BigInt(w + k) * (WINDOW + 1n);
      return to < floor ? Promise.resolve([] as Logged[]) : window(eventName, args, to - WINDOW < floor ? floor : to - WINDOW, to);
    }));
    const hit = batch.flat(); if (hit.length) return hit;
  }
  return [];
}
