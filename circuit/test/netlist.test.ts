// Checks circuit/src/netlist.ts against the TAP-02 test vectors (assets/tap-02/vectors.json at TAPs commit 527477e,
// SHA-256 1a02f5cf991c130a22dc6cc6ee93d0f8fe0720afed081665fa8b8018aefd203b, CC0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { load, beat, pack, unpack, encode, decode, hexToBytes, bytesToHex, evalPacked, IllFormed, type Circuit } from '../src/netlist.ts';

const raw = readFileSync(new URL('./fixtures/tap-02-vectors.json', import.meta.url));
const V = JSON.parse(raw.toString('utf8'));

type Ref = { cpu: string; id: number; nIn: number; nOut: number; netlist: string };
const resolverFor = (refs: Ref[]) => {
  const cache = new Map<string, Circuit>();
  const r = (cpu: string, id: bigint): Circuit | null => {
    const ref = refs.find((x) => x.cpu.toLowerCase() === cpu.toLowerCase() && BigInt(x.id) === id);
    if (!ref) return null;
    const k = `${cpu}#${id}`;
    if (!cache.has(k)) cache.set(k, load(hexToBytes(ref.netlist), ref.nIn, ref.nOut, r));
    return cache.get(k)!;
  };
  return r;
};
const fromHex = (h: string) => hexToBytes(h);

test('fixture is the published TAP-02 vectors file', () => {
  assert.equal(createHash('sha256').update(raw).digest('hex'), '1a02f5cf991c130a22dc6cc6ee93d0f8fe0720afed081665fa8b8018aefd203b');
});

for (const v of V.valid) {
  test(`valid: ${v.name}`, () => {
    const bytes = hexToBytes(v.netlist);
    const c = load(bytes, v.nIn, v.nOut, resolverFor(v.refs ?? []));
    assert.equal(c.nState, v.nState);
    assert.equal(bytesToHex(encode(decode(bytes, v.nIn))), v.netlist.toLowerCase());
    if (v.truthTable) {
      for (const row of v.truthTable) assert.equal(bytesToHex(evalPacked(c, fromHex(row.inputs))).slice(2), row.outputs, `inputs ${row.inputs}`);
    }
    if (v.beats) {
      let state = new Array(c.nState).fill(0);
      for (const b of v.beats) {
        const [ns, out] = beat(c, state, unpack(fromHex(b.inputs), c.nIn));
        assert.equal(bytesToHex(pack(out)).slice(2), b.outputs);
        if (b.newState !== undefined) assert.equal(bytesToHex(pack(ns)).slice(2), b.newState);
        state = ns;
      }
    }
  });
}

for (const v of V.illFormed) {
  test(`ill-formed: ${v.name}`, () => {
    assert.throws(() => load(hexToBytes(v.netlist), v.nIn, v.nOut, resolverFor(v.refs ?? [])), IllFormed);
  });
}

test('packing edge cases', () => {
  const nand = V.valid.find((x: { name: string }) => x.name === V.packingEdgeCases.circuit);
  const c = load(hexToBytes(nand.netlist), nand.nIn, nand.nOut);
  for (const k of V.packingEdgeCases.cases) assert.equal(bytesToHex(evalPacked(c, fromHex(k.inputs))).slice(2), k.outputs, k.case);
});
