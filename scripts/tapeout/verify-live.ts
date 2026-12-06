// Read-only: decode live X Layer circuits with the TAP-02 rules and compare against on-chain eval/step.
// Usage: node scripts/tapeout/verify-live.ts [sampleProcessors=40] [inputsPerCircuit=16]
import { createPublicClient, http, parseAbi, type Hex } from 'viem';
import { xLayer } from 'viem/chains';
import { load, beat, pack, unpack, hexToBytes, bytesToHex, type Circuit } from '../../circuit/src/netlist.ts';
import { XLAYER } from './addresses.ts';

const client = createPublicClient({ chain: xLayer, transport: http(XLAYER.rpc, { timeout: 60_000 }) });
const abi = parseAbi([
  'function cpuCount() view returns (uint256)',
  'function cpuAt(uint256) view returns (address)',
  'function nextId() view returns (uint256)',
  'function circuitInfo(uint256) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)',
  'function netlist(uint256) view returns (bytes)',
  'function eval(uint256, bytes) view returns (bytes)',
  'function step(uint256, bytes, bytes) view returns (bytes, bytes)',
]);
const MC = XLAYER.multicall3;
const SAMPLE = Number(process.argv[2] ?? 40);
const PER = Number(process.argv[3] ?? 16);
const MAX_GATES = 20_000;

const blockNumber = await client.getBlockNumber();
const read = <T>(address: Hex, functionName: string, args: unknown[] = []) =>
  client.readContract({ address, abi, functionName: functionName as never, args: args as never, blockNumber }) as Promise<T>;

// deterministic PRNG so runs are reproducible
let seed = 0x9e3779b9;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const randBits = (n: number) => Array.from({ length: n }, () => (rnd() < 0.5 ? 0 : 1));

const cache = new Map<string, Circuit>();
async function fetchCircuit(cpu: Hex, id: bigint, depth = 0): Promise<Circuit> {
  const key = `${cpu.toLowerCase()}#${id}`;
  if (cache.has(key)) return cache.get(key)!;
  if (depth > 16) throw new Error('REF depth > 16');
  const [nIn, nOut] = await read<[number, number, number, number]>(cpu, 'circuitInfo', [id]);
  const nl = hexToBytes(await read<Hex>(cpu, 'netlist', [id]));
  // pre-fetch REF targets (decode once without resolver to find them)
  const refs: Array<[Hex, bigint]> = [];
  for (let p = 0; p < nl.length; ) {
    const op = nl[p]!;
    if (op === 0) p += 7;
    else if (op === 1) p += 4;
    else if (op === 2) {
      refs.push([bytesToHex(nl.subarray(p + 1, p + 21)) as Hex, BigInt(bytesToHex(nl.subarray(p + 21, p + 29)))]);
      p += 31 + 3 * nl[p + 29]!;
    } else break;
  }
  for (const [rc, ri] of refs) await fetchCircuit(rc, ri, depth + 1);
  const c = load(nl, nIn, nOut, (rc, ri) => cache.get(`${rc.toLowerCase()}#${ri}`) ?? null);
  cache.set(key, c);
  return c;
}

const n = Number(await read<bigint>(XLAYER.factory, 'cpuCount'));
const picks = new Set<number>([344, 1, 0, n - 1]);
while (picks.size < Math.min(SAMPLE, n)) picks.add(Math.floor(rnd() * n));

type Row = { proc: number; cpu: string; id: number; nIn: number; nOut: number; nState: number; gates: number; refs: number; checks: number; mismatches: number; note?: string };
const rows: Row[] = [];
for (const proc of [...picks].sort((a, b) => a - b)) {
  const cpu = await read<Hex>(XLAYER.factory, 'cpuAt', [BigInt(proc)]);
  const next = Number(await read<bigint>(cpu, 'nextId'));
  const ids = [1, 2, 3, next - 1].filter((x, i, a) => x >= 1 && x < next && a.indexOf(x) === i);
  for (const id of ids) {
    const [nIn, nOut, nState, gateCount] = await read<[number, number, number, number]>(cpu, 'circuitInfo', [BigInt(id)]);
    const row: Row = { proc, cpu, id, nIn, nOut, nState, gates: gateCount, refs: 0, checks: 0, mismatches: 0 };
    if (gateCount > MAX_GATES) { row.note = 'skipped: too many gates'; rows.push(row); continue; }
    let c: Circuit;
    try { c = await fetchCircuit(cpu, BigInt(id)); } catch (e) { row.note = 'decode failed: ' + (e as Error).message; rows.push(row); continue; }
    row.refs = c.elements.filter((e) => e.op === 2).length;
    if (c.nState !== nState || c.nGates !== gateCount) row.note = `circuitInfo mismatch: decoded nState ${c.nState} gates ${c.nGates}`;
    const cases = nIn <= 4 ? 1 << nIn : PER;
    for (let k = 0; k < cases; k++) {
      const ins = nIn <= 4 ? Array.from({ length: nIn }, (_, b) => (k >> b) & 1) : randBits(nIn);
      const st = randBits(c.nState);
      const inBytes = bytesToHex(pack(ins)) as Hex;
      let onChain: string, local: string;
      if (c.nState === 0) {
        onChain = await read<Hex>(cpu, 'eval', [BigInt(id), inBytes]);
        local = bytesToHex(pack(beat(c, [], ins)[1]));
      } else {
        const [ns, out] = await read<[Hex, Hex]>(cpu, 'step', [BigInt(id), bytesToHex(pack(st)), inBytes]);
        onChain = ns + '|' + out;
        const [lns, lout] = beat(c, st, ins);
        local = bytesToHex(pack(lns)) + '|' + bytesToHex(pack(lout));
      }
      row.checks++;
      if (onChain.toLowerCase() !== local.toLowerCase()) { row.mismatches++; row.note = `mismatch e.g. in=${inBytes} chain=${onChain} local=${local}`; }
    }
    rows.push(row);
  }
}

const tested = rows.filter((r) => r.checks > 0);
console.log(JSON.stringify({ chainId: 196, blockNumber: blockNumber.toString(), rpc: XLAYER.rpc, processorsSampled: picks.size, circuits: rows.length, circuitsCompared: tested.length,
  withLatch: tested.filter((r) => r.nState > 0).length, withRef: tested.filter((r) => r.refs > 0).length,
  checks: tested.reduce((s, r) => s + r.checks, 0), mismatches: tested.reduce((s, r) => s + r.mismatches, 0), unused: unpack.name }, null, 0));
for (const r of rows) console.log([r.proc, r.cpu, '#' + r.id, `in=${r.nIn}`, `out=${r.nOut}`, `state=${r.nState}`, `gates=${r.gates}`, `refs=${r.refs}`, `checks=${r.checks}`, `bad=${r.mismatches}`, r.note ?? ''].join(' '));
void MC;
