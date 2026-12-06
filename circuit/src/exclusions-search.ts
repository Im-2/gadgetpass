// Design-space search for the exclusions-only circuit: tries every assignment of reason codes and
// a few circuit structures, builds each with NandBuilder and reports the smallest. Exploratory tool.
// Usage: node circuit/src/exclusions-search.ts
import { NandBuilder, type Sig } from './builder.ts';

type Built = { gates: number; codes: number[]; form: string };
const EXCL = ['preExisting', 'liquid', 'physical', 'opened', 'typeOther'] as const;

function build(codes: number[], form: 'hits' | 'mux' | 'prefix'): number {
  const b = new NandBuilder(7);
  const [f0, f1, f2, L, P, O, S] = [0, 1, 2, 3, 4, 5, 6].map((i) => b.input(i)) as Sig[];
  const T = b.and(b.and(f0!, f1!), f2!);
  const ex: Sig[] = [S!, L!, P!, O!, T]; // priority order
  let covered: Sig;
  const bits: Sig[] = [];
  if (form === 'hits' || form === 'prefix') {
    const hit: Sig[] = [];
    let none: Sig = b.ONE;
    for (const e of ex) {
      hit.push(b.and(none, e));
      none = b.andNot(none, e);
    }
    covered = none;
    for (let bit = 0; bit < 3; bit++) {
      if (form === 'hits') {
        let acc: Sig = b.ZERO;
        hit.forEach((h, k) => { if ((codes[k]! >> bit) & 1) acc = b.or(acc, h); });
        bits.push(acc);
      } else {
        // walk from the lowest priority up: v = e_k ? bit(code_k) : v
        let v: Sig = b.ZERO;
        for (let k = ex.length - 1; k >= 0; k--) v = (codes[k]! >> bit) & 1 ? b.or(ex[k]!, v) : b.andNot(v, ex[k]!);
        bits.push(v);
      }
    }
  } else {
    let any: Sig = b.ZERO;
    for (const e of ex) any = b.or(any, e);
    covered = b.not(any);
    for (let bit = 0; bit < 3; bit++) {
      let v: Sig = b.ZERO;
      for (let k = ex.length - 1; k >= 0; k--) v = b.mux(ex[k]!, (codes[k]! >> bit) & 1 ? b.ONE : b.ZERO, v);
      bits.push(v);
    }
  }
  return b.build([covered, ...bits]).gates;
}

let best: Built | undefined;
const results: Built[] = [];
const perms = (pool: number[], k: number): number[][] => (k === 0 ? [[]] : pool.flatMap((x) => perms(pool.filter((y) => y !== x), k - 1).map((p) => [x, ...p])));
for (const codes of perms([1, 2, 3, 4, 5, 6, 7], 5)) {
  for (const form of ['hits', 'mux', 'prefix'] as const) {
    const g = build(codes, form);
    results.push({ gates: g, codes, form });
    if (!best || g < best.gates) best = { gates: g, codes, form };
  }
}
const v1codes = [2, 3, 4, 5, 6];
console.log('v1 reason codes', Object.fromEntries(EXCL.map((n, i) => [n, v1codes[i]])), 'gates:', ['hits', 'mux', 'prefix'].map((f) => `${f}=${build(v1codes, f as never)}`).join(' '));
console.log('best', best!.gates, 'gates, form', best!.form, Object.fromEntries(EXCL.map((n, i) => [n, best!.codes[i]])));
const hist = new Map<number, number>();
for (const r of results) hist.set(r.gates, (hist.get(r.gates) ?? 0) + 1);
console.log('distribution', [...hist].sort((a, b) => a[0] - b[0]).slice(0, 6));
console.log('all best', results.filter((r) => r.gates === best!.gates).slice(0, 12).map((r) => `${r.form}:${r.codes.join('')}`).join(' '));
