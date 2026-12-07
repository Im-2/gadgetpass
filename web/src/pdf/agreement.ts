// The signed-agreement document, as a list of drawing operations. The same list is used to draw the PDF and, later,
// to check an uploaded PDF: the text a PDF should contain is regenerated from the terms and the chain, and compared
// with the text that is actually in the file. No browser-only imports here, so it runs under `node --test`.
import { CHECKLISTS, CLAIM_STEPS, COVERED_FAULTS, EXCLUSIONS, STATE_LABEL, faultsAtSale, termsHash, base64url, parseCanonical, depositUnits, formatUsdc, type Terms } from '../terms/terms.ts';
import type { Hex } from 'viem';
import { claimOneLine, type ClaimLike } from '../claims/words.ts';

export interface AgreementData {
  passId: number;
  terms: Terms;
  fingerprint: Hex; // keccak-256 of the canonical terms, equal to conditionHash on-chain
  chainId: number;
  contract: string;
  processor: string;
  circuitId: number;
  shop: string;
  buyer: string;
  startedAt: number; // unix seconds
  coverageEnd: number; // unix seconds, first instant a claim is out of time
  agreedAt: number; // unix seconds, block time of the acceptance
  txHash: Hex;
  verifyUrl: string;
  /** Present when this copy is for a new owner who received the pass by resale. `agreedAt` and `txHash` are then the hand-over's. */
  resale?: { from: string; history: ClaimLike[] };
}

export type Style = 'brand' | 'title' | 'sub' | 'h2' | 'body' | 'small' | 'mono' | 'foot';
export type Op =
  | { k: 'text'; style: Style; s: string }
  | { k: 'kv'; label: string; lines: string[] }
  | { k: 'bullet'; lines: string[]; mark?: string }
  | { k: 'section'; s: string }
  | { k: 'gap'; mm: number }
  | { k: 'qr'; url: string }
  | { k: 'box'; on: boolean };

/** PDF text is limited to plain ASCII (the built-in font). */
export function ascii(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]/g, '?');
}

export function wrap(s: string, width: number): string[] {
  const out: string[] = [];
  for (const para of ascii(s).split('\n')) {
    let line = '';
    for (let word of para.split(' ')) {
      while (word.length > width) {
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!line) line = word;
      else if ((line + ' ' + word).length <= width) line += ' ' + word;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out.length ? out : [''];
}

export function utc(ts: number): string {
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

export const FOOTER = 'A record of the agreed terms. Not a legal warranty or insurance.';
export const CHAIN_NAME = (id: number) => (id === 196 ? 'X Layer (chain 196)' : `Chain ${id}`);

export function buildAgreement(d: AgreementData): Op[] {
  const t = d.terms;
  const list = CHECKLISTS[t.type];
  const ops: Op[] = [];
  const kv = (label: string, value: string, w = 62) => ops.push({ k: 'kv', label: ascii(label), lines: wrap(value, w) });
  const section = (s: string) => ops.push({ k: 'section', s: ascii(s) });
  const bullets = (items: string[], w = 82) => items.forEach((i) => ops.push({ k: 'bullet', lines: wrap(i, w) }));

  ops.push({ k: 'text', style: 'brand', s: 'GADGETPASS' });
  ops.push({ k: 'text', style: 'title', s: d.resale ? 'Agreement of terms (passed on to a new owner)' : 'Agreement of terms' });
  ops.push({ k: 'text', style: 'sub', s: ascii(`Pass number ${d.passId}`) });
  ops.push({ k: 'text', style: 'small', s: ascii(`${d.resale ? 'Passed on' : 'Agreed'} on ${utc(d.agreedAt)}`) });

  section('Parties');
  kv('Shop', t.shopName || 'Not given');
  kv("Shop's digital ID", d.shop);
  kv(d.resale ? "New owner's digital ID" : "Buyer's digital ID", d.buyer);
  if (d.resale) {
    kv('Passed on by', d.resale.from);
    ops.push({ k: 'text', style: 'h2', s: 'History of this pass before the hand-over' });
    if (d.resale.history.length) d.resale.history.forEach((c) => wrap(claimOneLine(c), 88).forEach((l) => ops.push({ k: 'text', style: 'body', s: l })));
    else ops.push({ k: 'text', style: 'body', s: 'No claims had been filed.' });
    ops.push({ k: 'text', style: 'body', s: 'The remaining warranty goes with the pass. The warranty does not restart.' });
  }

  section('Gadget');
  kv('Type', t.type.charAt(0).toUpperCase() + t.type.slice(1));
  kv('Brand and model', `${t.brand} ${t.model}`);
  kv('Storage', t.storage || 'Not given');
  kv('Serial number', `Ends in ${t.serialLast4 || 'n/a'} (the full number is not recorded)`);
  kv('Price', `${t.priceAmount} ${t.priceCurrency}`);

  section('Condition at sale');
  list.forEach((it, i) => kv(it.label, STATE_LABEL[t.items[i]!]));
  const known = faultsAtSale(t);
  ops.push({ k: 'text', style: 'h2', s: 'Faults already present at sale' });
  if (known.length) bullets(known); else ops.push({ k: 'text', style: 'body', s: 'None listed.' });
  if (t.notes) { ops.push({ k: 'text', style: 'h2', s: 'Notes from the shop' }); wrap(t.notes, 88).forEach((s) => ops.push({ k: 'text', style: 'body', s })); }
  if (t.photos.length) kv('Photo fingerprints', t.photos.join(' '), 44);

  section('Warranty');
  kv('Starts', utc(d.startedAt));
  kv('Claims can be filed until', utc(d.coverageEnd));
  kv('Length', `${t.warrantyDays} days`);
  kv("Shop's deposit", `${formatUsdc(depositUnits(t.depositUsdc))} USDC`);
  kv('How the deposit works', 'The shop has set aside this money to pay valid claims. The buyer pays nothing extra. If the shop keeps its promise, it can take its deposit back 30 days after the warranty ends. If a claim is judged valid and the shop does not get the gadget repaired in time, the buyer is paid from the deposit.', 62);
  kv('Repair period', `${t.repairDays} days after a claim is ruled covered`);
  kv('Response period', `${t.responseDays} days`);
  ops.push({ k: 'text', style: 'h2', s: 'Covered fault types' });
  bullets(COVERED_FAULTS);
  ops.push({ k: 'text', style: 'h2', s: 'Not covered' });
  bullets(EXCLUSIONS);

  section('Who checks a fault');
  wrap(`If something goes wrong, take the gadget to ${t.primaryLabel || 'the first-choice repairer'}. They inspect it and report what they find: the type of fault, whether there is liquid or physical damage, and whether it was opened elsewhere. The warranty rules then decide Covered or Not covered. The shop can't overrule it, and neither can the buyer.`, 88).forEach((s) => ops.push({ k: 'text', style: 'body', s: ascii(s) }));
  kv('Primary repairer', t.primaryLabel || 'Not named');
  kv('Primary digital ID', t.primaryRepairer, 44);
  kv('Backup repairer', t.backupLabel || 'Not named');
  kv('Backup digital ID', t.backupRepairer, 44);

  section('If something fails');
  CLAIM_STEPS.forEach((s, i) => ops.push({ k: 'bullet', lines: wrap(s, 80), mark: `${i + 1}.` }));

  section('Technical details');
  ops.push({ k: 'box', on: true });
  kv('Terms fingerprint', d.fingerprint, 36);
  kv('Contract', d.contract, 44);
  kv('Network', CHAIN_NAME(d.chainId));
  kv('Rule (processor)', d.processor, 44);
  kv('Rule (circuit ID)', String(d.circuitId));
  kv(d.resale ? 'Hand-over transaction' : 'Acceptance transaction', d.txHash, 36);
  ops.push({ k: 'text', style: 'small', s: 'Check this agreement on the verify page:' });
  ops.push({ k: 'text', style: 'mono', s: d.verifyUrl.length > 78 ? d.verifyUrl.slice(0, 78) : d.verifyUrl });
  ops.push({ k: 'qr', url: d.verifyUrl });
  ops.push({ k: 'box', on: false });
  ops.push({ k: 'text', style: 'foot', s: FOOTER });
  return ops;
}

/** The text drawn for one line of a bullet: the marker on the first line, matching spaces after it. */
export const bulletLine = (mark: string, i: number, l: string) => (i === 0 ? `${mark} ${l}` : `${' '.repeat(mark.length)} ${l}`);

/** Every string the document draws, in order. */
export function strings(ops: Op[]): string[] {
  return ops.flatMap((o) => (o.k === 'text' ? [o.s] : o.k === 'section' ? [o.s] : o.k === 'kv' ? [o.label, ...o.lines] : o.k === 'bullet' ? o.lines.map((l, i) => bulletLine(o.mark ?? '-', i, l)) : []));
}

// ----- the verification keywords carried inside the PDF

export function keywordsFor(d: AgreementData, encodedTerms: string): string {
  return `gp1;pass=${d.passId};tx=${d.txHash};terms=${encodedTerms}`;
}
export function parseKeywords(k: string): { pass: number; tx: Hex; terms: string } | null {
  const m = /gp1;pass=(\d+);tx=(0x[0-9a-fA-F]{64});terms=([A-Za-z0-9_-]+)/.exec(k);
  return m ? { pass: Number(m[1]), tx: m[2] as Hex, terms: m[3]! } : null;
}

// ----- reading text back out of a PDF made by this app (uncompressed streams, built-in font)

const unescapePdf = (s: string) => s.replace(/\\([\\()])/g, '$1');
export function pdfStrings(bytes: Uint8Array): string[] {
  const text = new TextDecoder('latin1').decode(bytes);
  return [...text.matchAll(/\(((?:[^()\\]|\\.)*)\)\s*Tj/g)].map((m) => unescapePdf(m[1]!));
}
export function pdfKeywords(bytes: Uint8Array): string | null {
  const text = new TextDecoder('latin1').decode(bytes);
  const m = /\/Keywords\s*\(((?:[^()\\]|\\.)*)\)/.exec(text);
  return m ? unescapePdf(m[1]!) : null;
}

// ----- verification against the chain

export interface ChainPass {
  shop: string; owner: string; conditionHash: Hex; deposit: bigint; startedAt: number; warrantyDays: number;
  primaryRepairer: string; backupRepairer: string; processor: string; circuitId: number; responsePeriod: number; repairPeriod: number;
  coverageEnd: number;
}
export interface ChainReader {
  chainId: number;
  contract: string;
  getPass(passId: number): Promise<ChainPass>;
  /** The acceptance in this transaction: which pass, who accepted, when (block time). Null if the tx is not an acceptance by this contract. */
  getAcceptance(tx: Hex): Promise<{ passId: number; owner: string; timestamp: number } | null>;
  /** The hand-over to a new owner in this transaction: which pass, from whom, to whom, when. Null if the tx is not one by this contract. */
  getTransfer(tx: Hex): Promise<{ passId: number; from: string; to: string; timestamp: number } | null>;
  /** Every claim on the pass, oldest first. */
  getClaims(passId: number): Promise<ClaimLike[]>;
  verifyUrl(passId: number, fingerprint: Hex): string;
}

export interface Check { ok: boolean; label: string; detail?: string }
export interface Verdict { ok: boolean; checks: Check[]; passId?: number }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function verifyAgreement(bytes: Uint8Array, chain: ChainReader): Promise<Verdict> {
  const checks: Check[] = [];
  const fail = (label: string, detail?: string): Verdict => { checks.push({ ok: false, label, detail }); return { ok: false, checks }; };
  const pass = (label: string, detail?: string) => checks.push({ ok: true, label, detail });

  const kw = pdfKeywords(bytes);
  const k = kw ? parseKeywords(kw) : null;
  if (!k) return fail('The file carries the agreement data', 'This does not look like a GadgetPass agreement.');
  pass('The file carries the agreement data');

  let terms: Terms;
  try { terms = parseCanonical(await inflateTerms(k.terms)); } catch { return fail('The embedded terms can be read', 'They are damaged.'); }
  const fingerprint = termsHash(terms);

  let cp: ChainPass;
  try { cp = await chain.getPass(k.pass); } catch { return fail('The pass exists in the permanent record', `Pass ${k.pass} was not found.`); }
  pass('The pass exists in the permanent record', `Pass ${k.pass}`);

  if (!same(cp.conditionHash, fingerprint)) return fail('The terms match the fingerprint recorded for this pass', 'The terms in this file are not the terms the shop set.');
  pass('The terms match the fingerprint recorded for this pass', fingerprint);

  const consistent =
    same(terms.shopWallet, cp.shop) && same(terms.contract, chain.contract) && terms.chainId === chain.chainId &&
    terms.warrantyDays === cp.warrantyDays && depositUnits(terms.depositUsdc) === cp.deposit &&
    same(terms.primaryRepairer, cp.primaryRepairer) && same(terms.backupRepairer, cp.backupRepairer) &&
    same(terms.processor, cp.processor) && terms.circuitId === cp.circuitId &&
    terms.responseDays * 86400 === cp.responsePeriod && terms.repairDays * 86400 === cp.repairPeriod;
  if (!consistent) return fail('The terms agree with the pass record', 'Shop, deposit, warranty length, repairers or rule differ.');
  pass('The terms agree with the pass record');

  const acc = await chain.getAcceptance(k.tx);
  const tr = acc ? null : await chain.getTransfer(k.tx);
  if (acc ? acc.passId !== k.pass : !tr || tr.passId !== k.pass) return fail('The acceptance or hand-over record is for this pass', 'That record does not belong to this pass.');
  pass('The acceptance or hand-over record is for this pass', k.tx);
  // Claims filed by the time of a hand-over are all finished by then (a hand-over cannot happen during a claim), so their text cannot change later.
  const history = tr ? (await chain.getClaims(k.pass)).filter((c) => c.filedAt <= tr.timestamp) : [];

  const data: AgreementData = {
    passId: k.pass, terms, fingerprint, chainId: chain.chainId, contract: chain.contract, processor: cp.processor, circuitId: cp.circuitId,
    shop: cp.shop, buyer: acc ? acc.owner : tr!.to, startedAt: cp.startedAt, coverageEnd: cp.coverageEnd, agreedAt: acc ? acc.timestamp : tr!.timestamp, txHash: k.tx,
    verifyUrl: chain.verifyUrl(k.pass, fingerprint),
    ...(tr ? { resale: { from: tr.from, history } } : {}),
  };
  const expected = strings(buildAgreement(data));
  const actual = pdfStrings(bytes);
  if (expected.length !== actual.length) return fail('The text of the document is unchanged', `The file has ${actual.length} text items; ${expected.length} were expected.`);
  const firstDiff = expected.findIndex((s, i) => s !== actual[i]);
  if (firstDiff >= 0) return fail('The text of the document is unchanged', `Changed text: "${actual[firstDiff]}" (expected "${expected[firstDiff]}").`);
  pass('The text of the document is unchanged', `${actual.length} text items checked`);
  return { ok: true, checks, passId: k.pass };
}

async function inflateTerms(encoded: string): Promise<string> {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(base64url.dec(encoded) as BufferSource).catch(() => {});
  w.close().catch(() => {});
  return new TextDecoder().decode(await new Response(ds.readable).arrayBuffer());
}

