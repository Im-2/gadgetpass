// The full terms of one pass, kept off-chain. Its keccak-256 fingerprint is the `conditionHash` stored on-chain
// when the pass is created (an existing field of the contract: no contract change).
// The terms travel inside the pass link (the QR code), compressed, so no server or storage is needed.
//
// Everything here is plain TypeScript with no browser-only imports, so it also runs under `node --test`.
import { keccak256, toBytes, isAddress, getAddress } from 'viem';

export type GadgetType = 'phone' | 'laptop' | 'tablet';
export type ItemState = 'good' | 'faulty' | 'na';

export const GADGET_TYPES: { value: GadgetType; label: string }[] = [
  { value: 'phone', label: 'Phone' },
  { value: 'laptop', label: 'Laptop' },
  { value: 'tablet', label: 'Tablet' },
];

type Item = { key: string; label: string };
const COMMON: Item[] = [
  { key: 'screen', label: 'Screen' },
  { key: 'body', label: 'Body and frame' },
  { key: 'battery', label: 'Battery health' },
  { key: 'cameras', label: 'Cameras' },
  { key: 'speakers', label: 'Speakers' },
  { key: 'mic', label: 'Microphone' },
  { key: 'ports', label: 'Ports' },
  { key: 'buttons', label: 'Buttons' },
  { key: 'biometrics', label: 'Fingerprint or face unlock' },
];
/** Checklist per gadget type (from the product spec). Order is part of the format: the condition is stored as one letter per item. */
export const CHECKLISTS: Record<GadgetType, Item[]> = {
  phone: [...COMMON, { key: 'network', label: 'Network and SIM' }, { key: 'charging', label: 'Charging port' }],
  laptop: [...COMMON, { key: 'keyboard', label: 'Keyboard' }, { key: 'trackpad', label: 'Trackpad' }, { key: 'hinges', label: 'Hinges' }, { key: 'charger', label: 'Charger' }, { key: 'memory', label: 'RAM and storage as sold' }],
  tablet: [...COMMON, { key: 'touch', label: 'Touch response' }, { key: 'stylus', label: 'Stylus support' }, { key: 'cellular', label: 'Cellular, if fitted' }],
};
export const STATE_LABEL: Record<ItemState, string> = { good: 'Good', faulty: 'Faulty', na: 'Not applicable' };
const STATE_CODE: Record<ItemState, string> = { good: 'g', faulty: 'f', na: 'n' };
const CODE_STATE: Record<string, ItemState> = { g: 'good', f: 'faulty', n: 'na' };

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'NGN'] as const;

export interface Terms {
  chainId: number;
  contract: string; // GadgetPass contract the pass lives in
  shopWallet: string;
  shopName: string; // trading name only, optional
  type: GadgetType;
  brand: string;
  model: string;
  storage: string;
  serialLast4: string; // only the last four characters. The full serial is never published.
  priceAmount: string;
  priceCurrency: string;
  items: ItemState[]; // same order as CHECKLISTS[type]
  faults: string[]; // extra faults already present at sale (faulty checklist items are listed automatically)
  notes: string;
  photos: string[]; // SHA-256 fingerprints (base64url) of photos the shop took. The photos themselves are not stored.
  warrantyDays: number;
  depositUsdc: string; // decimal string, e.g. "50" or "12.5"
  responseDays: number;
  repairDays: number;
  primaryRepairer: string;
  backupRepairer: string;
  primaryLabel: string;
  backupLabel: string;
  processor: string;
  circuitId: number;
}

const clean = (s: string, max: number) => s.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max);

/** Canonical JSON: fixed key order, short keys, normalised text. This exact string is what gets hashed. */
export function canonicalize(t: Terms): string {
  const a = [
    1, // format version
    t.chainId,
    t.contract.toLowerCase(),
    t.shopWallet.toLowerCase(),
    clean(t.shopName, 60),
    t.type,
    clean(t.brand, 40),
    clean(t.model, 60),
    clean(t.storage, 20),
    clean(t.serialLast4, 4),
    clean(t.priceAmount, 14),
    clean(t.priceCurrency, 3),
    t.items.map((s) => STATE_CODE[s]).join(''),
    t.faults.map((f) => clean(f, 120)).filter(Boolean).slice(0, 12),
    clean(t.notes, 600),
    t.photos.slice(0, 3),
    t.warrantyDays,
    clean(t.depositUsdc, 16),
    t.responseDays,
    t.repairDays,
    t.primaryRepairer.toLowerCase(),
    t.backupRepairer.toLowerCase(),
    clean(t.primaryLabel, 40),
    clean(t.backupLabel, 40),
    t.processor.toLowerCase(),
    t.circuitId,
  ];
  return JSON.stringify(a);
}

/** The fingerprint stored on-chain as `conditionHash`. */
export function termsHash(t: Terms): `0x${string}` {
  return keccak256(toBytes(canonicalize(t)));
}

export class BadTerms extends Error {}

/** Parse and strictly validate the compact form. Anything unexpected is rejected, never rendered. */
export function parseCanonical(json: string): Terms {
  let a: unknown;
  try { a = JSON.parse(json); } catch { throw new BadTerms('not valid terms'); }
  if (!Array.isArray(a) || a.length !== 26 || a[0] !== 1) throw new BadTerms('unknown terms format');
  const s = (i: number, max: number) => { const v = a[i]; if (typeof v !== 'string' || v.length > max) throw new BadTerms('bad field ' + i); return v; };
  const n = (i: number, min: number, max: number) => { const v = a[i]; if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new BadTerms('bad number ' + i); return v; };
  const addr = (i: number) => { const v = s(i, 42); if (!isAddress(v, { strict: false })) throw new BadTerms('bad address ' + i); return getAddress(v); };
  const type = s(5, 10) as GadgetType;
  if (!(type in CHECKLISTS)) throw new BadTerms('bad gadget type');
  const codes = s(12, 40);
  if (codes.length !== CHECKLISTS[type].length || /[^gfn]/.test(codes)) throw new BadTerms('bad condition list');
  const faults = a[13]; const photos = a[15];
  if (!Array.isArray(faults) || faults.length > 12 || faults.some((f) => typeof f !== 'string' || f.length > 120)) throw new BadTerms('bad faults');
  if (!Array.isArray(photos) || photos.length > 3 || photos.some((p) => typeof p !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(p))) throw new BadTerms('bad photos');
  const t: Terms = {
    chainId: n(1, 1, 2 ** 31),
    contract: addr(2),
    shopWallet: addr(3),
    shopName: s(4, 60),
    type,
    brand: s(6, 40),
    model: s(7, 60),
    storage: s(8, 20),
    serialLast4: s(9, 4),
    priceAmount: s(10, 14),
    priceCurrency: s(11, 3),
    items: [...codes].map((c) => CODE_STATE[c]!),
    faults: faults as string[],
    notes: s(14, 600),
    photos: photos as string[],
    warrantyDays: n(16, 1, 254),
    depositUsdc: s(17, 16),
    responseDays: n(18, 1, 30),
    repairDays: n(19, 1, 30),
    primaryRepairer: addr(20),
    backupRepairer: addr(21),
    primaryLabel: s(22, 40),
    backupLabel: s(23, 40),
    processor: addr(24),
    circuitId: n(25, 0, 2 ** 31),
  };
  if (!/^\d+(\.\d{1,6})?$/.test(t.depositUsdc)) throw new BadTerms('bad deposit');
  return t;
}

// ----- compression into the link (deflate-raw, then base64url). CompressionStream exists in browsers and Node 18+.

const b64u = {
  enc: (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};
export const base64url = b64u;

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const w = stream.writable.getWriter();
  w.write(data as BufferSource).catch(() => {});
  w.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encodeTerms(t: Terms): Promise<string> {
  return b64u.enc(await pipe(toBytes(canonicalize(t)), new CompressionStream('deflate-raw')));
}

export async function decodeTerms(encoded: string): Promise<Terms> {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length > 8000) throw new BadTerms('the terms in this link are damaged');
  let bytes: Uint8Array;
  try { bytes = await pipe(b64u.dec(encoded), new DecompressionStream('deflate-raw')); } catch { throw new BadTerms('the terms in this link are damaged'); }
  if (bytes.length > 20000) throw new BadTerms('the terms in this link are too large');
  return parseCanonical(new TextDecoder().decode(bytes));
}

/** Deposit as USDC base units (6 decimals). */
export function depositUnits(depositUsdc: string): bigint {
  const [w, f = ''] = depositUsdc.split('.');
  return BigInt(w!) * 1_000_000n + BigInt((f + '000000').slice(0, 6));
}

export function formatUsdc(units: bigint): string {
  const w = units / 1_000_000n;
  const f = (units % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return f ? `${w}.${f}` : `${w}`;
}

export function faultsAtSale(t: Terms): string[] {
  const list = CHECKLISTS[t.type];
  const fromChecklist = t.items.flatMap((s, i) => (s === 'faulty' ? [`${list[i]!.label}: faulty at sale`] : []));
  return [...fromChecklist, ...t.faults];
}

// ----- plain-words text that every screen and the PDF share

export const COVERED_FAULTS = ['Screen', 'Battery', 'Main board', 'Camera', 'Audio (speaker or microphone)', 'Charging or other port', 'Buttons and input'];
export const EXCLUSIONS = [
  'Faults already listed as present at sale',
  'Liquid damage',
  'New physical damage (drops, cracks, bends)',
  'The gadget was opened or repaired somewhere else',
  'Any other fault type not in the covered list',
  'Claims filed after the warranty has ended',
];
export const CLAIM_STEPS = [
  'The owner files a claim: the fault type and a short description.',
  'A named repairer inspects the gadget and submits a finding.',
  'A published rule answers Covered or Not covered, and gives the reason.',
  'If it is covered, the shop has the repair period to fix it. The owner or a repairer confirms the repair.',
  'If the repair is not done in time, anyone can trigger the payout and the deposit goes to the owner.',
  'If neither repairer responds, the claim is marked unassessed and the deposit stays until the warranty ends plus a 30-day grace period, then returns to the shop.',
];
