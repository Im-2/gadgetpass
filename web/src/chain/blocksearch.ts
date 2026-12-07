// Finding a block from a time, without any log query. Pure: the caller supplies how to read a block's time.

/** The first block number whose time is at or after `target`, given blocks `lo` (time tLo) and `hi` (time tHi) with tLo < target <= tHi.
 *  Alternates an interpolation guess with a plain halving, so it takes a handful of reads on a steady chain and at most about twice log2(range) on any chain. */
export async function bisectBlock(target: number, lo: bigint, tLo: number, hi: bigint, tHi: number, timeOf: (n: bigint) => Promise<number>): Promise<bigint> {
  for (let i = 0; hi - lo > 1n && i < 120; i++) {
    let g = i % 2 === 0 && tHi > tLo ? lo + BigInt(Math.floor(Number(hi - lo) * ((target - tLo) / (tHi - tLo)))) : (lo + hi) / 2n;
    if (g <= lo) g = lo + 1n;
    if (g >= hi) g = hi - 1n;
    const t = await timeOf(g);
    if (t < target) { lo = g; tLo = t; } else { hi = g; tHi = t; }
  }
  return hi;
}
