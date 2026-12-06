// The warranty rule (warranty.ts) as a NAND netlist. I/O layout is documented in warranty.ts.
import { NandBuilder, type Sig } from './builder.ts';
import { N_IN, N_OUT } from './warranty.ts';

export const CIRCUIT_NAME = 'gadgetpass-warranty-v1';

export function buildWarrantyCircuit() {
  const b = new NandBuilder(N_IN);
  const days = Array.from({ length: 8 }, (_, i) => b.input(i));
  const len = Array.from({ length: 8 }, (_, i) => b.input(8 + i));
  const fault = [b.input(16), b.input(17), b.input(18)];
  const liquid = b.input(19);
  const physical = b.input(20);
  const opened = b.input(21);
  const listed = b.input(22);

  // days > len, rippled from the LSB: gt_i = (d_i != l_i) ? d_i : gt_{i-1}
  let gt: Sig = b.ZERO;
  for (let i = 0; i < 8; i++) {
    const diff = b.xor(days[i]!, len[i]!);
    gt = b.mux(diff, days[i]!, gt);
  }
  // day 255 is "255 or more", always expired (this also caps the length at 254)
  let all1: Sig = b.ONE;
  for (const d of days) all1 = b.and(all1, d);
  const expired = b.or(gt, all1);

  const typeOther = b.and(b.and(fault[0]!, fault[1]!), fault[2]!);

  // exclusions in priority order; first true wins
  const excl: Sig[] = [expired, listed, liquid, physical, opened, typeOther];
  const hit: Sig[] = [];
  let none: Sig = b.ONE;
  for (const e of excl) {
    hit.push(b.and(none, e));
    none = b.andNot(none, e);
  }
  const covered = none;
  // reason code k+1 for exclusion k: 1 expired, 2 pre-existing, 3 liquid, 4 physical, 5 opened, 6 type
  const reasonBit = (bit: number) => {
    let acc: Sig = b.ZERO;
    hit.forEach((h, k) => {
      if (((k + 1) >> bit) & 1) acc = b.or(acc, h);
    });
    return acc;
  };
  const out = b.build([covered, reasonBit(0), reasonBit(1), reasonBit(2)]);
  if (out.nOut !== N_OUT) throw new Error('output count');
  return out;
}
