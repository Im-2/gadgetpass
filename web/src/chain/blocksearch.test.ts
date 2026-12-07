import test from 'node:test';
import assert from 'node:assert/strict';
import { bisectBlock } from './blocksearch.ts';

// a fake chain: block n has time t(n); block 0 at time 1000
const run = async (t: (n: number) => number, last: number, target: number) => {
  let reads = 0;
  const timeOf = async (n: bigint) => { reads++; return t(Number(n)); };
  const lo = 0n, hi = BigInt(last);
  const b = await bisectBlock(target, lo, t(0), hi, t(last), timeOf);
  return { b: Number(b), reads };
};
const firstAtOrAfter = (t: (n: number) => number, last: number, target: number) => { for (let n = 0; n <= last; n++) if (t(n) >= target) return n; return -1; };

test('steady 1 s blocks: exact block in few reads over 80 million blocks', async () => {
  const t = (n: number) => 1000 + n; const last = 80_000_000;
  for (const target of [1001, 1000 + 12_345_678, 1000 + 79_999_999, 1000 + last]) {
    const r = await run(t, last, target); assert.equal(r.b, target - 1000); assert.ok(r.reads <= 4, `reads ${r.reads}`);
  }
});
test('irregular and repeated times (several blocks share a second, long gaps)', async () => {
  const t = (n: number) => 1000 + Math.floor(n / 3) + (n > 5000 ? 90000 : 0) + (n > 9000 ? 400000 : 0); const last = 20000;
  for (const target of [1001, 1500, 1000 + 1666 + 90000, 1000 + 3000 + 90000 + 400000, t(last)]) {
    const r = await run(t, last, target); assert.equal(r.b, firstAtOrAfter(t, last, target), `target ${target}`); assert.ok(r.reads < 40);
  }
});
test('a fork-style clock jump in the middle', async () => {
  const t = (n: number) => 1000 + n + (n >= 700 ? 10_800_000 : 0); const last = 1000;
  const r = await run(t, last, 1000 + 650); assert.equal(r.b, 650);
  const r2 = await run(t, last, 1000 + 800 + 10_800_000); assert.equal(r2.b, 800);
});
