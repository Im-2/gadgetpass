// READ-ONLY test against the real X Layer public node: the block search finds the right block from a time in a few reads,
// and a 50-block log query around it is accepted by the node (the node refuses more than 100 blocks).
import { createPublicClient, http } from 'viem';
import { bisectBlock } from '../../web/src/chain/blocksearch.ts';
const rpc = 'https://rpc.xlayer.tech';
const c = createPublicClient({ transport: http(rpc) });
const head = await c.getBlockNumber();
let reads = 0;
const timeOf = async (n: bigint) => { reads++; return Number((await c.getBlock({ blockNumber: n })).timestamp); };
const USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061';
for (const ago of [150n, 5_000n, 300_000n, 2_000_000n]) {
  const x = head - ago;
  const tx = await timeOf(x); const prev = await timeOf(x - 1n);
  const expected = prev < tx ? x : null; // block x is the first with that time only if the block before is earlier
  const lo = head - 3_000_000n; reads = 0;
  const b = await bisectBlock(tx, lo, await timeOf(lo), head, await timeOf(head), timeOf);
  const found = reads;
  const logs = await c.getLogs({ address: USDC, fromBlock: b, toBlock: b + 49n > head ? head : b + 49n });
  console.log(`ago ${ago}: target block ${x}, found ${b}${expected === null ? ' (shares its second with the block before)' : expected === b ? ' EXACT' : ' DIFFERENT'}; ${found} block reads; 50-block log query ok, ${logs.length} USDC logs`);
  if (expected !== null && expected !== b) process.exitCode = 1;
}
let refused = false;
try { await c.getLogs({ address: USDC, fromBlock: head - 500n, toBlock: head }); } catch { refused = true; }
console.log('a 500-block query is refused by the node:', refused);
