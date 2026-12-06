// TAP-02 (Draft, updated 2026-10-04): circuit netlist format and evaluation semantics.
// Source: https://github.com/TapeOutProtocol/TAPs/blob/527477e/TAPs/TAP-02.md
// Implements §2 (records), §3 (well-formedness), §4 (one beat) and §5 (bit packing).
// REF is decoded but only evaluated if a resolver is given; GadgetPass circuits use NAND only.

export const OP_NAND = 0x00;
export const OP_LATCH = 0x01;
export const OP_REF = 0x02;

const MAX_SIGNALS = 1 << 24;
const MAX_PINS = 1 << 16;
const MAX_GATES = 2 ** 32 - 1;

export class IllFormed extends Error {}

export type Element =
  | { op: typeof OP_NAND; ins: [number, number]; firstOut: number; nOut: 1 }
  | { op: typeof OP_LATCH; ins: [number]; firstOut: number; nOut: 1 }
  | { op: typeof OP_REF; ins: number[]; cpu: string; id: bigint; firstOut: number; nOut: number };

export interface Circuit {
  nIn: number;
  nOut: number;
  elements: Element[];
  nSignals: number;
  nState: number;
  nGates: number;
  stateBase: number[];
  subs: Map<string, Circuit>;
}

export type Resolver = (cpu: string, id: bigint) => Circuit | null;

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error('bad hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array): string {
  return '0x' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** §2: decode records. Throws IllFormed on an unknown opcode or truncated record (§3 condition 1). */
export function decode(data: Uint8Array, nIn: number): Element[] {
  let p = 0;
  let next = 2 + nIn;
  const els: Element[] = [];
  const take = (k: number): Uint8Array => {
    if (p + k > data.length) throw new IllFormed(`truncated record at byte ${p}`);
    const b = data.subarray(p, p + k);
    p += k;
    return b;
  };
  const u24 = (): number => {
    const b = take(3);
    return (b[0]! << 16) | (b[1]! << 8) | b[2]!;
  };
  while (p < data.length) {
    const at = p;
    const op = take(1)[0]!;
    let e: Element;
    if (op === OP_NAND) {
      const a = u24();
      const b = u24();
      e = { op: OP_NAND, ins: [a, b], firstOut: next, nOut: 1 };
    } else if (op === OP_LATCH) {
      e = { op: OP_LATCH, ins: [u24()], firstOut: next, nOut: 1 };
    } else if (op === OP_REF) {
      const cpu = bytesToHex(take(20));
      const idBytes = take(8);
      let id = 0n;
      for (const x of idBytes) id = (id << 8n) | BigInt(x);
      const ni = take(1)[0]!;
      const no = take(1)[0]!;
      const ins: number[] = [];
      for (let i = 0; i < ni; i++) ins.push(u24());
      e = { op: OP_REF, ins, cpu, id, firstOut: next, nOut: no };
    } else {
      throw new IllFormed(`unknown opcode 0x${op.toString(16).padStart(2, '0')} at byte ${at}`);
    }
    next += e.nOut;
    els.push(e);
  }
  return els;
}

/** §2: encode records back to bytes. */
export function encode(els: readonly Element[]): Uint8Array {
  const out: number[] = [];
  const u24 = (v: number) => out.push((v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
  for (const e of els) {
    out.push(e.op);
    if (e.op === OP_REF) {
      out.push(...hexToBytes(e.cpu));
      for (let s = 56n; s >= 0n; s -= 8n) out.push(Number((e.id >> s) & 0xffn));
      out.push(e.ins.length, e.nOut);
    }
    for (const s of e.ins) u24(s);
  }
  return Uint8Array.from(out);
}

/** §3: decode and check well-formedness. */
export function load(data: Uint8Array, nIn: number, nOut: number, resolve?: Resolver): Circuit {
  const elements = decode(data, nIn);
  const nSignals = 2 + nIn + elements.reduce((s, e) => s + e.nOut, 0);
  if (nSignals > MAX_SIGNALS) throw new IllFormed('more than 2^24 signals');
  if (!(nIn >= 0 && nIn <= MAX_PINS && nOut >= 1 && nOut <= MAX_PINS)) throw new IllFormed('nIn/nOut out of range');
  if (nSignals - 2 - nIn < nOut) throw new IllFormed('too few signals for outputs');
  const c: Circuit = { nIn, nOut, elements, nSignals, nState: 0, nGates: 0, stateBase: [], subs: new Map() };
  for (const e of elements) {
    for (const s of e.ins) {
      const limit = e.op === OP_LATCH ? nSignals : e.firstOut;
      if (s >= limit) throw new IllFormed(`signal ${s} referenced by element at ${e.firstOut} is not available`);
    }
    c.stateBase.push(c.nState);
    if (e.op === OP_LATCH) c.nState += 1;
    else if (e.op === OP_REF) {
      const sub = resolve?.(e.cpu, e.id) ?? null;
      if (!resolve) throw new IllFormed('REF without a resolver');
      if (!sub) throw new IllFormed('REF target is not a circuit of a registered processor');
      if (sub.nIn !== e.ins.length || sub.nOut !== e.nOut) throw new IllFormed('REF arity does not match the target circuit');
      if (sub.nState > MAX_SIGNALS) throw new IllFormed('REF size');
      c.subs.set(refKey(e.cpu, e.id), sub);
      c.nState += sub.nState;
      c.nGates += sub.nGates;
    }
  }
  c.nGates += elements.filter((e) => e.op !== OP_REF).length;
  if (c.nState > MAX_SIGNALS || c.nGates > MAX_GATES) throw new IllFormed('size overflow');
  return c;
}

const refKey = (cpu: string, id: bigint) => `${cpu.toLowerCase()}#${id}`;

/** §4: one beat. Returns [newState, outputs] as bit arrays. */
export function beat(c: Circuit, state: readonly number[], inputs: readonly number[]): [number[], number[]] {
  if (state.length !== c.nState || inputs.length !== c.nIn) throw new Error('state/input length mismatch');
  const s: number[] = [0, 1, ...inputs];
  const newState = [...state];
  c.elements.forEach((e, k) => {
    const base = c.stateBase[k]!;
    if (e.op === OP_NAND) s.push(1 - (s[e.ins[0]]! & s[e.ins[1]]!));
    else if (e.op === OP_LATCH) s.push(state[base]!);
    else {
      const sub = c.subs.get(refKey(e.cpu, e.id))!;
      const [ns, outs] = beat(sub, state.slice(base, base + sub.nState), e.ins.map((i) => s[i]!));
      newState.splice(base, sub.nState, ...ns);
      s.push(...outs);
    }
  });
  c.elements.forEach((e, k) => {
    if (e.op === OP_LATCH) newState[c.stateBase[k]!] = s[e.ins[0]]!;
  });
  return [newState, s.slice(s.length - c.nOut)];
}

/** §5: LSB-first packing, exactly ceil(n/8) bytes. */
export function pack(bits: readonly number[]): Uint8Array {
  const out = new Uint8Array((bits.length + 7) >> 3);
  bits.forEach((v, i) => {
    if (v) out[i >> 3]! |= 1 << (i & 7);
  });
  return out;
}

/** §5: lenient unpacking, as the contracts read inputs and state. */
export function unpack(data: Uint8Array, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(i >> 3 < data.length ? (data[i >> 3]! >> (i & 7)) & 1 : 0);
  return out;
}

/** Convenience: evaluate a combinational circuit on packed input bytes; returns packed output bytes. */
export function evalPacked(c: Circuit, input: Uint8Array): Uint8Array {
  if (c.nState !== 0) throw new Error('has latch: use step');
  return pack(beat(c, [], unpack(input, c.nIn))[1]);
}
