import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rule, FAULT, REASON, N_IN, N_OUT, encodeFacts, factsFromIndex, encodeRuling, decodeRuling, type Facts } from '../src/warranty.ts';
import { buildWarrantyCircuit } from '../src/warranty-circuit.ts';
import { load, evalPacked } from '../src/netlist.ts';
import { compileNandOnly } from '../src/fast-eval.ts';

const base: Facts = { daysSinceStart: 10, warrantyDays: 90, fault: FAULT.screen, liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false, faultListedAtSale: false };
const r = (over: Partial<Facts>) => rule({ ...base, ...over });

// ---- reference function: spec §5 cases ----
test('covered when nothing excludes it', () => assert.deepEqual(r({}), { covered: true, reason: REASON.covered }));
test('day limit is covered, day limit+1 is not', () => {
  assert.equal(r({ daysSinceStart: 90 }).covered, true);
  assert.deepEqual(r({ daysSinceStart: 91 }), { covered: false, reason: REASON.expired });
});
test('day 0 covered; zero-length warranty covers day 0 only', () => {
  assert.equal(r({ daysSinceStart: 0 }).covered, true);
  assert.equal(r({ daysSinceStart: 0, warrantyDays: 0 }).covered, true);
  assert.equal(r({ daysSinceStart: 1, warrantyDays: 0 }).reason, REASON.expired);
});
test('254-day warranty: day 254 covered, clamped day 255 expired', () => {
  assert.equal(r({ warrantyDays: 254, daysSinceStart: 254 }).covered, true);
  assert.equal(r({ warrantyDays: 254, daysSinceStart: 255 }).reason, REASON.expired);
});
test('length 255 behaves as 254', () => {
  for (let d = 0; d <= 255; d++) assert.deepEqual(r({ warrantyDays: 255, daysSinceStart: d }), r({ warrantyDays: 254, daysSinceStart: d }));
});
test('each exclusion alone gives its reason', () => {
  assert.equal(r({ faultListedAtSale: true }).reason, REASON.preExisting);
  assert.equal(r({ liquidDamage: true }).reason, REASON.liquid);
  assert.equal(r({ newPhysicalDamage: true }).reason, REASON.physicalDamage);
  assert.equal(r({ openedElsewhere: true }).reason, REASON.openedElsewhere);
  assert.equal(r({ fault: FAULT.other }).reason, REASON.faultTypeNotCovered);
});
test('every fault type except other is covered', () => {
  for (const f of [FAULT.screen, FAULT.battery, FAULT.board, FAULT.camera, FAULT.audio, FAULT.port, FAULT.input]) assert.equal(r({ fault: f }).covered, true);
});
test('priority: expired, pre-existing, liquid, physical, opened, type', () => {
  const all: Partial<Facts> = { daysSinceStart: 200, faultListedAtSale: true, liquidDamage: true, newPhysicalDamage: true, openedElsewhere: true, fault: FAULT.other };
  assert.equal(r(all).reason, REASON.expired);
  assert.equal(r({ ...all, daysSinceStart: 1 }).reason, REASON.preExisting);
  assert.equal(r({ ...all, daysSinceStart: 1, faultListedAtSale: false }).reason, REASON.liquid);
  assert.equal(r({ ...all, daysSinceStart: 1, faultListedAtSale: false, liquidDamage: false }).reason, REASON.physicalDamage);
  assert.equal(r({ ...all, daysSinceStart: 1, faultListedAtSale: false, liquidDamage: false, newPhysicalDamage: false }).reason, REASON.openedElsewhere);
  assert.equal(r({ ...all, daysSinceStart: 1, faultListedAtSale: false, liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false }).reason, REASON.faultTypeNotCovered);
});
test('covered iff reason is 0', () => {
  for (let x = 0; x < 1 << N_IN; x += 9973) {
    const v = rule(factsFromIndex(x));
    assert.equal(v.covered, v.reason === REASON.covered);
  }
});
test('rejects out-of-range facts', () => {
  assert.throws(() => r({ daysSinceStart: 256 }), RangeError);
  assert.throws(() => r({ warrantyDays: -1 }), RangeError);
  assert.throws(() => r({ daysSinceStart: 1.5 }), RangeError);
});
test('encodeFacts / factsFromIndex round-trip', () => {
  for (let x = 0; x < 1 << N_IN; x += 7919) {
    const e = encodeFacts(factsFromIndex(x));
    assert.equal(e[0]! | (e[1]! << 8) | (e[2]! << 16), x);
  }
});

// ---- netlist ----
const C = buildWarrantyCircuit();
const circuit = load(C.netlist, C.nIn, C.nOut);

test('netlist is well-formed TAP-02, combinational, NAND only', () => {
  assert.equal(C.nIn, N_IN);
  assert.equal(C.nOut, N_OUT);
  assert.equal(circuit.nState, 0);
  assert.equal(circuit.nGates, C.gates);
  assert.ok(circuit.elements.every((e) => e.op === 0));
});

test('exhaustive: netlist equals reference on all 2^23 inputs', () => {
  const run = compileNandOnly(C.netlist, C.nIn, C.nOut);
  const words = new Int32Array(N_IN);
  let checked = 0;
  for (let block = 0; block < 1 << N_IN; block += 32) {
    for (let i = 0; i < N_IN; i++) {
      let w = 0;
      for (let j = 0; j < 32; j++) w |= (((block + j) >> i) & 1) << j;
      words[i] = w;
    }
    const out = run(words);
    for (let j = 0; j < 32; j++) {
      const x = block + j;
      let got = 0;
      for (let k = 0; k < N_OUT; k++) got |= ((out[k]! >>> j) & 1) << k;
      const want = encodeRuling(rule(factsFromIndex(x)));
      if (got !== want) assert.fail(`input ${x} (${JSON.stringify(factsFromIndex(x))}): circuit ${got} reference ${want}`);
      checked++;
    }
  }
  assert.equal(checked, 1 << N_IN);
});

test('fast evaluator agrees with the TAP-02 evaluator (sampled)', () => {
  const run = compileNandOnly(C.netlist, C.nIn, C.nOut);
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
  for (let t = 0; t < 4000; t++) {
    const x = rnd() & ((1 << N_IN) - 1);
    const words = new Int32Array(N_IN).map((_, i) => ((x >> i) & 1 ? -1 : 0));
    const out = run(words);
    let fast = 0;
    for (let k = 0; k < N_OUT; k++) fast |= (out[k]! & 1) << k;
    const slow = evalPacked(circuit, encodeFacts(factsFromIndex(x)))[0]!;
    assert.equal(fast, slow);
    assert.deepEqual(decodeRuling(slow), rule(factsFromIndex(x)));
  }
});
