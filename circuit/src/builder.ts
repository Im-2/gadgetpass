// A NAND-only netlist builder producing TAP-02 records (opcode 0x00 only, so the result is combinational).
// Structural hashing (the same NAND is never emitted twice) and constant folding keep the gate count down,
// because every gate costs a transistor at tape-out.
import { OP_NAND, encode, type Element } from './netlist.ts';

export type Sig = number; // TAP-02 signal index

export class NandBuilder {
  readonly nIn: number;
  readonly ZERO: Sig = 0;
  readonly ONE: Sig = 1;
  private gates: Array<[Sig, Sig]> = [];
  private memo = new Map<string, Sig>();

  constructor(nIn: number) {
    this.nIn = nIn;
  }

  input(i: number): Sig {
    if (i < 0 || i >= this.nIn) throw new RangeError('input index');
    return 2 + i;
  }

  nand(a: Sig, b: Sig): Sig {
    if (a > b) [a, b] = [b, a];
    if (a === this.ZERO) return this.ONE; // NAND(0, x) = 1
    if (a === this.ONE && b === this.ONE) return this.ZERO;
    const key = `${a},${b}`;
    const hit = this.memo.get(key);
    if (hit !== undefined) return hit;
    const out = 2 + this.nIn + this.gates.length;
    this.gates.push([a, b]);
    this.memo.set(key, out);
    return out;
  }

  not(a: Sig): Sig {
    if (a === this.ZERO) return this.ONE;
    if (a === this.ONE) return this.ZERO;
    // NOT(NAND(x, x)) folds back to x
    const g = this.gateOf(a);
    if (g && g[0] === g[1]) return g[0];
    return this.nand(a, a);
  }

  and(a: Sig, b: Sig): Sig {
    if (a === this.ONE) return b;
    if (b === this.ONE) return a;
    if (a === b) return a;
    return this.not(this.nand(a, b));
  }

  or(a: Sig, b: Sig): Sig {
    if (a === this.ZERO) return b;
    if (b === this.ZERO) return a;
    if (a === b) return a;
    return this.nand(this.not(a), this.not(b));
  }

  /** a AND NOT b */
  andNot(a: Sig, b: Sig): Sig {
    return this.and(a, this.not(b));
  }

  xor(a: Sig, b: Sig): Sig {
    const n = this.nand(a, b);
    return this.nand(this.nand(a, n), this.nand(b, n));
  }

  /** s ? x : y */
  mux(s: Sig, x: Sig, y: Sig): Sig {
    if (x === y) return x;
    return this.nand(this.nand(s, x), this.nand(this.not(s), y));
  }

  private gateOf(s: Sig): [Sig, Sig] | undefined {
    const k = s - 2 - this.nIn;
    return k >= 0 ? this.gates[k] : undefined;
  }

  /**
   * Finish: TAP-02 §4 takes the outputs as the LAST nOut signals, in order, and §3 forbids inputs or constants
   * as outputs. Each output gate that no other gate reads is moved to the end (free); an output gate that other
   * gates read is duplicated at the end (1 gate); an input or constant output is buffered (2 gates).
   * Gates unreachable from the outputs are dropped.
   */
  build(outputs: Sig[]): { netlist: Uint8Array; nIn: number; nOut: number; gates: number } {
    const base = 2 + this.nIn;
    const isGate = (s: Sig) => s >= base;
    // keep only gates reachable from the outputs
    const live = new Set<number>();
    const stack = outputs.filter(isGate).map((s) => s - base);
    while (stack.length) {
      const k = stack.pop()!;
      if (live.has(k)) continue;
      live.add(k);
      for (const s of this.gates[k]!) if (isGate(s)) stack.push(s - base);
    }
    const readers = new Map<number, number>();
    for (const k of live) for (const s of this.gates[k]!) if (isGate(s)) readers.set(s - base, (readers.get(s - base) ?? 0) + 1);
    const seen = new Set<number>();
    const movable = new Set<number>();
    for (const s of outputs) {
      if (isGate(s) && !readers.has(s - base) && !seen.has(s - base)) movable.add(s - base);
      if (isGate(s)) seen.add(s - base);
    }
    // body: live gates that are not moved, in original (topological) order
    const order: Array<[Sig, Sig] | { from: number }> = [];
    const newIndex = new Map<number, Sig>();
    const ref = (s: Sig): Sig => (isGate(s) ? newIndex.get(s - base)! : s);
    for (let k = 0; k < this.gates.length; k++) {
      if (!live.has(k) || movable.has(k)) continue;
      newIndex.set(k, base + order.length);
      order.push({ from: k });
    }
    const body: Array<[Sig, Sig]> = order.map((o) => {
      const [a, b] = this.gates[(o as { from: number }).from]!;
      return [ref(a), ref(b)];
    });
    // buffers for input/constant outputs: the first NOT of NOT(NOT(s)) goes into the body
    const invOf = new Map<Sig, Sig>();
    for (const s of outputs) {
      if (!isGate(s) && !invOf.has(s)) {
        invOf.set(s, base + body.length);
        body.push([s, s]);
      }
    }
    // tail: one record per output, in output order
    const tail: Array<[Sig, Sig]> = outputs.map((s) => {
      if (!isGate(s)) return [invOf.get(s)!, invOf.get(s)!];
      const [a, b] = this.gates[s - base]!;
      return [ref(a), ref(b)]; // moved, or duplicated if the original stays in the body
    });
    const all = [...body, ...tail];
    const els: Element[] = all.map(([a, b], k) => ({ op: OP_NAND, ins: [a, b], firstOut: base + k, nOut: 1 }));
    return { netlist: encode(els), nIn: this.nIn, nOut: outputs.length, gates: all.length };
  }
}
