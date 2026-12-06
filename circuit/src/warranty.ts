// GadgetPass warranty rule, version 1: the TypeScript reference function (spec §5).
// This is the source of truth the netlist is tested against. It is written from the spec, not from the circuit.

/** Fault types, 3 bits. "board" means mainboard or logic board; "input" covers keyboard, trackpad and touch. */
export const FAULT = {
  screen: 0,
  battery: 1,
  board: 2,
  camera: 3,
  audio: 4,
  port: 5,
  input: 6,
  other: 7,
} as const;
export type FaultType = (typeof FAULT)[keyof typeof FAULT];

/** Reason codes, 3 bits. Numbered in exclusion priority order (spec §5): expired, pre-existing, liquid, physical, opened, type. */
export const REASON = {
  covered: 0,
  expired: 1,
  preExisting: 2,
  liquid: 3,
  physicalDamage: 4,
  openedElsewhere: 5,
  faultTypeNotCovered: 6,
} as const;
export type Reason = (typeof REASON)[keyof typeof REASON];

export const REASON_TEXT: Record<Reason, string> = {
  0: 'Covered',
  1: 'Not covered: the warranty had expired when the claim was filed',
  2: 'Not covered: this fault was listed at sale',
  3: 'Not covered: liquid damage',
  4: 'Not covered: new physical damage',
  5: 'Not covered: opened by someone other than a named repairer',
  6: 'Not covered: this fault type is not covered',
};

export const MAX_DAYS = 255; // days since start are clamped to this by the contract
export const MAX_WARRANTY_DAYS = 254; // warranty length is capped at this by the contract

export interface Facts {
  /** Whole days from warranty start to claim filing, clamped to 0..255 by the caller. */
  daysSinceStart: number;
  /** Warranty length in days, 0..254 (the contract rejects more). */
  warrantyDays: number;
  fault: FaultType;
  liquidDamage: boolean;
  newPhysicalDamage: boolean;
  openedElsewhere: boolean;
  faultListedAtSale: boolean;
}

export interface Ruling {
  covered: boolean;
  reason: Reason;
}

const isByte = (n: number) => Number.isInteger(n) && n >= 0 && n <= 255;

/**
 * The rule. Day `warrantyDays` is covered; day `warrantyDays + 1` is not.
 * Day 255 means "255 or more" (clamped), so it is always expired, which also makes a length of 255 behave as 254.
 * Version 1 covers every fault type except "other".
 */
export function rule(f: Facts): Ruling {
  if (!isByte(f.daysSinceStart) || !isByte(f.warrantyDays)) throw new RangeError('days must be integers 0..255');
  if (!Number.isInteger(f.fault) || f.fault < 0 || f.fault > 7) throw new RangeError('fault must be 0..7');
  const limit = Math.min(f.warrantyDays, MAX_WARRANTY_DAYS);
  const notCovered = (reason: Reason): Ruling => ({ covered: false, reason });
  if (f.daysSinceStart > limit) return notCovered(REASON.expired);
  if (f.faultListedAtSale) return notCovered(REASON.preExisting);
  if (f.liquidDamage) return notCovered(REASON.liquid);
  if (f.newPhysicalDamage) return notCovered(REASON.physicalDamage);
  if (f.openedElsewhere) return notCovered(REASON.openedElsewhere);
  if (f.fault === FAULT.other) return notCovered(REASON.faultTypeNotCovered);
  return { covered: true, reason: REASON.covered };
}

// ---- Circuit I/O layout (TAP-02 §5 packing: bit i is bit i%8 of byte i/8, LSB first) ----
// input bits  0..7  daysSinceStart (LSB first)      -> byte 0
// input bits  8..15 warrantyDays   (LSB first)      -> byte 1
// input bits 16..18 fault          (LSB first)      -> byte 2 bits 0..2
// input bit  19     liquidDamage                     -> byte 2 bit 3
// input bit  20     newPhysicalDamage                -> byte 2 bit 4
// input bit  21     openedElsewhere                  -> byte 2 bit 5
// input bit  22     faultListedAtSale                -> byte 2 bit 6
// output bit 0      covered
// output bits 1..3  reason (LSB first)               -> byte 0 = covered | reason << 1
export const N_IN = 23;
export const N_OUT = 4;

export function encodeFacts(f: Facts): Uint8Array {
  return Uint8Array.from([
    f.daysSinceStart,
    f.warrantyDays,
    f.fault | (+f.liquidDamage << 3) | (+f.newPhysicalDamage << 4) | (+f.openedElsewhere << 5) | (+f.faultListedAtSale << 6),
  ]);
}

/** Inverse of encodeFacts for any 23-bit input index (bit 23 and up ignored). */
export function factsFromIndex(x: number): Facts {
  return {
    daysSinceStart: x & 0xff,
    warrantyDays: (x >> 8) & 0xff,
    fault: ((x >> 16) & 7) as FaultType,
    liquidDamage: ((x >> 19) & 1) === 1,
    newPhysicalDamage: ((x >> 20) & 1) === 1,
    openedElsewhere: ((x >> 21) & 1) === 1,
    faultListedAtSale: ((x >> 22) & 1) === 1,
  };
}

export function encodeRuling(r: Ruling): number {
  return (+r.covered) | (r.reason << 1);
}

export function decodeRuling(outByte: number): Ruling {
  return { covered: (outByte & 1) === 1, reason: ((outByte >> 1) & 7) as Reason };
}
