// Bit-parallel evaluator for NAND-only combinational netlists: 32 input vectors per pass.
// Used only to make the exhaustive 2^23 test fast; it is itself cross-checked against the TAP-02 evaluator.
import { decode, OP_NAND } from './netlist.ts';

export function compileNandOnly(netlist: Uint8Array, nIn: number, nOut: number) {
  const els = decode(netlist, nIn);
  if (els.some((e) => e.op !== OP_NAND)) throw new Error('NAND-only netlists');
  const a = Int32Array.from(els.map((e) => e.ins[0]));
  const b = Int32Array.from(els.map((e) => e.ins[1]!));
  const nSig = 2 + nIn + els.length;
  const s = new Int32Array(nSig);
  /** inputs[i] holds input bit i for 32 vectors (lane j = vector j). Returns nOut words. */
  return (inputs: Int32Array): Int32Array => {
    s[0] = 0;
    s[1] = -1;
    s.set(inputs, 2);
    for (let k = 0, o = 2 + nIn; k < a.length; k++, o++) s[o] = ~(s[a[k]!]! & s[b[k]!]!);
    return s.slice(nSig - nOut);
  };
}
