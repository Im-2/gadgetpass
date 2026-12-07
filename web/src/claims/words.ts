// Plain-words text for claims, findings and rulings, and the one place that decides what a claim's status means.
// Pure functions (no browser, no chain) so they run under `node --test`.
import reasons from './reason-codes-v2.json' with { type: 'json' };
import { COVERED_FAULTS } from '../terms/terms.ts';

/** Fault type numbers 0..7 are the circuit's input; the names match the covered list shown to buyers. */
export const FAULT_NAMES: string[] = [...COVERED_FAULTS, 'Something else (not on the covered list)'];
export const faultName = (n: number) => FAULT_NAMES[n] ?? `Type ${n}`;

export const REASON_LABELS = reasons.labels as Record<string, string>;
export const reasonLabel = (code: number) => REASON_LABELS[String(code)] ?? `Reason ${code}`;

/** A sentence for each reason, in the same words the Docs page uses. The short label comes from the reason-codes file. */
export const REASON_PLAIN: Record<number, string> = {
  0: 'The fault is on the covered list and none of the exclusions apply.',
  1: 'The repairer found the gadget had been opened or repaired somewhere else.',
  2: 'The fault is not one of the types the warranty covers.',
  3: 'The repairer found liquid damage.',
  4: 'The claim was filed after the last day of the warranty. The contract decided this from the dates; no repairer was involved.',
  6: 'The repairer found new physical damage, such as a drop, a crack or a bend.',
  7: 'This fault was already on the list of faults the buyer accepted at the sale.',
};
export const reasonPlain = (code: number) => REASON_PLAIN[code] ?? '';

export type Finding = { faultType: number; liquidDamage: boolean; newPhysicalDamage: boolean; openedElsewhere: boolean; faultListedAtSale: boolean };
/** The circuit's input byte. Same layout as the contract's encodeFinding. */
export const findingByte = (f: Finding): number =>
  f.faultType | (f.liquidDamage ? 8 : 0) | (f.newPhysicalDamage ? 16 : 0) | (f.openedElsewhere ? 32 : 0) | (f.faultListedAtSale ? 64 : 0);
export const yesNo = (b: boolean) => (b ? 'Yes' : 'No');

export const ClaimState = { None: 0, Filed: 1, Covered: 2, NotCovered: 3, Repaired: 4, PaidOut: 5, Unassessed: 6 } as const;
export type ClaimState = (typeof ClaimState)[keyof typeof ClaimState];
export const GRACE = 30 * 86400;

export interface ClaimLike {
  no: number; state: ClaimState; eligible: boolean; daysAtFiling: number; claimedFault: number; findingFault: number; reasonCode: number;
  assessor: string; filedAt: number; findingAt: number; repairDeadline: number;
}
export interface PassLike { responsePeriod: number; repairPeriod: number; startedAt: number; coverageEnd: number; deposit: bigint; warrantyDays: number }

export type Action = 'inspect' | 'confirmRepair' | 'payout' | 'noResponse';
export interface Status {
  tone: 'wait' | 'good' | 'closed' | 'warn';
  headline: string;
  detail: string;
  /** The date the status is waiting for, if any (unix seconds). */
  until?: number;
  /** What can be done now, and by whom: 'inspect' = named repairers; 'confirmRepair' = the owner or a repairer; 'payout' and 'noResponse' = anyone. */
  actions: Action[];
}

const usd = (d: bigint) => `${Number(d) / 1e6} USDC`;
export const fmtDate = (ts: number) => new Date(ts * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';

/** What to tell people about one claim, using the network's clock (`now`, unix seconds) and never the browser's. */
export function claimStatus(c: ClaimLike, p: PassLike, now: number): Status {
  const stillRunning = now < p.coverageEnd;
  const shopMay = p.coverageEnd + GRACE;
  switch (c.state) {
    case ClaimState.Filed: {
      const t1 = c.filedAt + p.responsePeriod;
      const t2 = c.filedAt + 2 * p.responsePeriod;
      if (now <= t1) return { tone: 'wait', headline: 'Waiting for the repairer', detail: `The first-choice repairer has until ${fmtDate(t1)} to inspect the gadget and report. If they do not, the back-up repairer can step in until ${fmtDate(t2)}.`, until: t1, actions: ['inspect'] };
      if (now <= t2) return { tone: 'wait', headline: 'Waiting for the repairer (back-up can now report)', detail: `The first-choice repairer has not reported. Either repairer can report until ${fmtDate(t2)}.`, until: t2, actions: ['inspect'] };
      return { tone: 'warn', headline: 'Nobody reported in time', detail: 'Neither repairer reported before the deadline. Anyone can now record that nobody responded. That closes this claim and nothing is stuck: see what happens next below.', actions: ['noResponse'] };
    }
    case ClaimState.Covered: {
      if (now <= c.repairDeadline) return { tone: 'good', headline: 'Covered: the shop must repair it', detail: `The shop has until ${fmtDate(c.repairDeadline)} to get the gadget repaired. When it is repaired, the owner or a repairer confirms it and the claim closes. If the repair is not confirmed by then, the deposit of ${usd(p.deposit)} is paid to the owner.`, until: c.repairDeadline, actions: ['confirmRepair'] };
      return { tone: 'good', headline: 'Covered: repair time is over', detail: `The repair was not confirmed in time, so the deposit of ${usd(p.deposit)} is due to the owner. Anyone can press "Pay out the deposit" to send it.`, actions: ['payout'] };
    }
    case ClaimState.NotCovered:
      return { tone: 'closed', headline: 'Not covered: claim closed', detail: `${reasonLabel(c.reasonCode)}. The deposit stays set aside under this pass${stillRunning ? `, and the warranty keeps running until ${fmtDate(p.coverageEnd)}` : ''}. The shop cannot take it back until ${fmtDate(shopMay)}.`, actions: [] };
    case ClaimState.Repaired:
      return { tone: 'closed', headline: 'Repaired: claim closed', detail: `The repair was confirmed. The warranty keeps running${stillRunning ? ` until ${fmtDate(p.coverageEnd)}` : ''} and the deposit stays set aside until ${fmtDate(shopMay)}.`, actions: [] };
    case ClaimState.PaidOut:
      return { tone: 'closed', headline: 'Paid out', detail: `The deposit of ${usd(p.deposit)} was paid to the owner. The pass is closed.`, actions: [] };
    case ClaimState.Unassessed:
      return { tone: 'closed', headline: 'No response: claim closed', detail: `Neither repairer reported in time, so this claim was closed without a ruling. ${stillRunning ? `Your warranty is still running until ${fmtDate(p.coverageEnd)}, so you can report the fault again. ` : ''}The deposit of ${usd(p.deposit)} stays set aside under the pass. The shop cannot take it back until ${fmtDate(shopMay)}.`, actions: [] };
    default:
      return { tone: 'closed', headline: 'Unknown', detail: '', actions: [] };
  }
}

/** One line for lists and the PDF. */
export function claimOneLine(c: ClaimLike): string {
  const base = `Claim ${c.no}: reported ${faultName(c.claimedFault)}`;
  switch (c.state) {
    case ClaimState.Filed: return `${base}. Waiting for a repairer.`;
    case ClaimState.Covered: return `${base}. Ruling: Covered. Waiting for the repair.`;
    case ClaimState.NotCovered: return `${base}. Ruling: Not covered (${reasonLabel(c.reasonCode)}).`;
    case ClaimState.Repaired: return `${base}. Ruling: Covered. Repaired.`;
    case ClaimState.PaidOut: return `${base}. Ruling: Covered. Deposit paid to the owner.`;
    case ClaimState.Unassessed: return `${base}. No ruling: nobody responded in time.`;
    default: return base;
  }
}

/** Can the owner report a fault now? Only while the pass is running (Active) and the warranty has not ended. */
export function canReport(passState: 'active' | 'other', now: number, p: PassLike): { ok: boolean; why: string } {
  if (passState !== 'active') return { ok: false, why: 'A fault can only be reported while the warranty is running and no other claim is open.' };
  if (p.startedAt === 0 || now >= p.coverageEnd) return { ok: false, why: 'The warranty has ended, so a new fault can no longer be reported.' };
  return { ok: true, why: '' };
}

/** The shop's counts from three lists of events. Plain counts, no rating. */
export interface ShopRecord { sold: number; claims: number; covered: number; notCovered: number; noResponse: number; open: number }
