// Warranty rule, version 2 (candidate): the contract checks expiry, the circuit decides the exclusions.
//
//   contract:  days = min(255, floor((filedAt - start) / 1 day)); limit = min(warrantyDays, 254)
//              if days > limit -> Not covered, reason "expired"          (no circuit call)
//              else            -> ruling = circuit(fault, liquid, physical, opened, listedAtSale)
//
// The result is identical to v1 (warranty.ts `rule`) for every input; only the reason numbering differs,
// because the codes were chosen to minimise gates. Codes are a lookup table in the contract and app.
import { rule, type Facts, type Ruling, REASON } from './warranty.ts';

export type ReasonName = keyof typeof REASON;

/** v2 reason codes. 0 = covered; EXPIRED is assigned by the contract and never produced by the circuit. */
export const V2_CODES = {
  covered: 0,
  expired: 4,
  preExisting: 7,
  liquid: 3,
  physicalDamage: 6,
  openedElsewhere: 1,
  faultTypeNotCovered: 2,
} as const satisfies Record<ReasonName, number>;

export const V2_N_IN = 7;
export const V2_N_OUT = 4;

/** Netlist chosen for v2 (TAP-02 NAND records). Set from circuit/tools/exact_synth.py or the builder search. */
export const V2_NETLIST =
  '0x0000000200000400000005000005000000030000090000000600000a000000080000080000000a00000d0000000e00000e0000000700000c0000000f0000100000000300000b0000000c0000110000000c0000120000001300001400000013000015000000160000160000000f0000100000000f0000150000000c00000d';

const nameOf = (code: number): ReasonName => (Object.keys(REASON) as ReasonName[]).find((k) => REASON[k] === code)!;

/** Circuit input byte: fault | liquid<<3 | physical<<4 | opened<<5 | listedAtSale<<6 (same as byte 2 of v1). */
export function encodeExclusions(f: Facts): Uint8Array {
  return Uint8Array.from([f.fault | (+f.liquidDamage << 3) | (+f.newPhysicalDamage << 4) | (+f.openedElsewhere << 5) | (+f.faultListedAtSale << 6)]);
}

/** What the v2 circuit must output for this input byte: covered | code << 1. */
export function expectedCircuitOutput(inputByte: number): number {
  const f: Facts = {
    daysSinceStart: 0, warrantyDays: 0, fault: (inputByte & 7) as Facts['fault'],
    liquidDamage: !!(inputByte & 8), newPhysicalDamage: !!(inputByte & 16), openedElsewhere: !!(inputByte & 32), faultListedAtSale: !!(inputByte & 64),
  };
  const r = rule(f); // day 0 of a 0-day warranty is covered, so only exclusions can apply
  return (+r.covered) | (V2_CODES[nameOf(r.reason)] << 1);
}

/** The whole v2 decision as the contract + circuit perform it, given a circuit evaluator. */
export function rulingV2(f: Facts, evalCircuit: (input: Uint8Array) => number): { covered: boolean; reason: ReasonName } {
  const days = Math.min(255, f.daysSinceStart);
  const limit = Math.min(f.warrantyDays, 254);
  if (days > limit) return { covered: false, reason: 'expired' };
  const out = evalCircuit(encodeExclusions(f));
  const code = (out >> 1) & 7;
  const reason = (Object.keys(V2_CODES) as ReasonName[]).find((k) => V2_CODES[k] === code);
  if (!reason || reason === 'expired') throw new Error(`circuit produced invalid code ${code}`);
  return { covered: (out & 1) === 1, reason };
}

export function v1AsNames(r: Ruling): { covered: boolean; reason: ReasonName } {
  return { covered: r.covered, reason: nameOf(r.reason) };
}
