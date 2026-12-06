// A guard for free-text fields. It looks for things that look like a phone number or an email address, so the shop can be warned
// that the text goes into the pass link and the PDF. It never changes the text, and it is a hint, not a promise: it cannot
// recognise a name or an address.

export type Hit = { kind: 'phone' | 'email'; text: string };

const EMAIL = /[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+/g;
// A run that starts and ends with a digit and may have spaces, dashes, dots or brackets inside. It counts as a phone number
// when it holds 7 or more digits, so "0801 234 5678", "+234 801-234-5678" and "08012345678" are all caught.
const DIGIT_RUN = /\d(?:[\d\s().-]*\d)?/g;

export function findPersonal(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of text.matchAll(EMAIL)) hits.push({ kind: 'email', text: m[0] });
  const noEmails = text.replace(EMAIL, ' ');
  for (const m of noEmails.matchAll(DIGIT_RUN)) {
    if ((m[0].match(/\d/g) ?? []).length >= 7) hits.push({ kind: 'phone', text: m[0].trim() });
  }
  return hits;
}

export type Field = { id: string; label: string; value: string };
export type Flag = { id: string; label: string; hits: Hit[] };

export function flagFields(fields: Field[]): Flag[] {
  return fields.map((f) => ({ id: f.id, label: f.label, hits: findPersonal(f.value) })).filter((f) => f.hits.length > 0);
}

/** Changes whenever any flagged text changes, so a confirmation only covers the text the shop actually saw. */
export const flagSignature = (flags: Flag[]): string => flags.map((f) => `${f.id}:${f.hits.map((h) => h.text).join('|')}`).join('\n');
