import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, evalPacked, hexToBytes } from '../src/netlist.ts';
import { V2_NETLIST, V2_N_IN, V2_N_OUT, V2_CODES, expectedCircuitOutput, rulingV2, v1AsNames } from '../src/exclusions.ts';
import { rule, factsFromIndex, N_IN } from '../src/warranty.ts';

const c = load(hexToBytes(V2_NETLIST), V2_N_IN, V2_N_OUT);
const evalByte = (input: Uint8Array) => evalPacked(c, input)[0]!;

test('v2 netlist is well-formed, combinational, NAND only', () => {
  assert.equal(c.nState, 0);
  assert.ok(c.elements.every((e) => e.op === 0));
});

test('v2 reason codes are distinct', () => {
  const codes = Object.values(V2_CODES);
  assert.equal(new Set(codes).size, codes.length);
});

test('v2 circuit: all 128 inputs give the expected output', () => {
  for (let x = 0; x < 1 << V2_N_IN; x++) assert.equal(evalByte(Uint8Array.of(x)), expectedCircuitOutput(x), `input ${x}`);
});

test('v2 circuit ignores the unused high bit (lenient packing)', () => {
  for (let x = 0; x < 128; x++) assert.equal(evalByte(Uint8Array.of(x | 0x80)), evalByte(Uint8Array.of(x)));
});

test('v2 (contract expiry + circuit) equals v1 on all 2^23 facts', () => {
  const cache = new Map<number, number>();
  const cached = (input: Uint8Array) => {
    const k = input[0]!;
    if (!cache.has(k)) cache.set(k, evalByte(input));
    return cache.get(k)!;
  };
  for (let x = 0; x < 1 << N_IN; x++) {
    const f = factsFromIndex(x);
    const a = rulingV2(f, cached);
    const b = v1AsNames(rule(f));
    if (a.covered !== b.covered || a.reason !== b.reason) assert.fail(`facts ${JSON.stringify(f)}: v2 ${JSON.stringify(a)} v1 ${JSON.stringify(b)}`);
  }
});

import { readFileSync } from 'node:fs';
test('V2_CODES equals the shared reason-code table (the Solidity tests check the same file)', () => {
  const table = JSON.parse(readFileSync(new URL('../reason-codes-v2.json', import.meta.url), 'utf8')) as { codes: Record<string, number> };
  assert.deepEqual({ ...V2_CODES }, table.codes);
});
