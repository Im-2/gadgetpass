// Claim, ruling, payout, no-response and resale screens. They sit on the pass page, so one link (the QR code) leads to everything.
// Plain words throughout. Every action is a function the contract already has; nothing here needs a contract change.
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { getAddress, isAddress, type Hex } from 'viem';
import { decodeTerms, faultsAtSale, termsHash, type Terms } from '../terms/terms.ts';
import { PassState, type PassView } from '../chain/client.ts';
import {
  ZERO, chainNow, readClaims, attestRepair, acceptTransfer, confirmRepairAsOwner, fileClaim, markUnassessed, offerTransfer, readPayoutTx, readRuling, rerunCircuit, settleClaim, submitFinding, withdrawDeposit,
  type ClaimView, type OwnerStep, type Ruling,
} from '../chain/claims.ts';
import {
  ClaimState, FAULT_NAMES, GRACE, canReport, claimOneLine, claimStatus, faultName, fmtDate, reasonLabel, reasonPlain, yesNo, type Finding, type ShopRecord,
} from '../claims/words.ts';
import { friendlyError } from '../wallet/errors.ts';
import { Pill, Reveal } from './ui.tsx';
import { short, useWallet } from './wallet.tsx';
import { NeedWallet } from './NeedWallet.tsx';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Contract refusals in plain words. Anything else falls through to the shared wallet and network messages. */
function explain(e: unknown): string {
  const m = `${(e as { shortMessage?: string })?.shortMessage ?? ''} ${(e as Error)?.message ?? ''}`;
  const map: [RegExp, string][] = [
    [/NotYourTurn/, 'The back-up repairer can only report after the first-choice repairer’s time is up.'],
    [/WindowClosed/, 'The time to report on this claim has ended.'],
    [/TooEarly/, 'It is too early for that. The date it needs has not arrived yet.'],
    [/TooLate/, 'It is too late for that. The deadline has passed.'],
    [/NotRepairer/, 'Only the two repairers named on this pass can do that.'],
    [/NotOwner/, 'Only the current owner of this pass can do that.'],
    [/NotShop/, 'Only the shop can do that.'],
    [/NoOffer/, 'This wallet has not been offered the pass.'],
    [/RoleConflict/, 'That wallet already has another role on this pass (shop or repairer), so it cannot own it.'],
    [/WrongState/, 'The pass is not in a state where that can be done right now. Reload the page to see where it stands.'],
  ];
  for (const [re, text] of map) if (re.test(m)) return text;
  return friendlyError(e, 'send');
}

function useAction() {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const run = async (label: string, fn: () => Promise<unknown>, after: () => void | Promise<void>) => {
    setBusy(label); setErr('');
    try { await fn(); await after(); } catch (e) { setErr(explain(e)); } finally { setBusy(''); }
  };
  return { busy, err, run, clear: () => setErr('') };
}

const Err = ({ text }: { text: string }) => (text ? <div className="notice" role="alert">{text}</div> : null);

export interface ActivityProps {
  id: number;
  chain: PassView;
  terms: Terms | null;
  claims: ClaimView[];
  owners: OwnerStep[];
  record: ShopRecord | null;
  now: number;
  onChanged: () => Promise<void> | void;
}

// ------------------------------------------------------------------ the shop's public counts

export function ShopRecordPanel({ record, shop }: { record: ShopRecord | null; shop: string }) {
  return (
    <section className="panel" aria-label="The shop's record" data-testid="shop-record">
      <h2 className="a-h">The shop's record</h2>
      <p className="muted">Plain counts for the shop <code>{short(shop)}</code>, read from the permanent record. They are not a rating.</p>
      <dl className="counts">
        <div><dt>Gadgets sold with a pass</dt><dd data-testid="rec-sold">{record?.sold ?? '–'}</dd></div>
        <div><dt>Claims filed</dt><dd data-testid="rec-claims">{record?.claims ?? '–'}</dd></div>
        <div><dt>Covered</dt><dd data-testid="rec-covered">{record?.covered ?? '–'}</dd></div>
        <div><dt>Not covered</dt><dd data-testid="rec-notcovered">{record?.notCovered ?? '–'}</dd></div>
        <div><dt>No response</dt><dd data-testid="rec-noresponse">{record?.noResponse ?? '–'}</dd></div>
      </dl>
      <p className="muted">Not covered includes claims filed after the warranty ended. No response means neither repairer reported in time.{record && record.open > 0 ? ` ${record.open} claim${record.open > 1 ? 's are' : ' is'} still open and not counted in a result yet.` : ''}</p>
    </section>
  );
}

// ------------------------------------------------------------------ report a fault (owner)

function ReportFault({ id, chain, now, onChanged }: { id: number; chain: PassView; now: number; onChanged: ActivityProps['onChanged'] }) {
  const { wallet, chainOk } = useWallet();
  const [fault, setFault] = useState(0);
  const [text, setText] = useState('');
  const a = useAction();
  const can = canReport(chain.state === PassState.Active ? 'active' : 'other', now, chain);
  if (!wallet || !same(wallet.address, chain.owner)) return null;
  return (
    <Reveal index={0} className="panel" >
      <h2 className="a-h">Report a fault</h2>
      {!can.ok ? <p className="muted" data-testid="report-unavailable">{can.why}</p> : (
        <form className="a-form" onSubmit={(e: FormEvent) => { e.preventDefault(); void a.run('file', () => fileClaim(wallet.client, id, fault, text), onChanged); }}>
          <p>Something wrong with the gadget? Tell the repairer what kind of fault it is. Your warranty runs until {fmtDate(chain.coverageEnd - 1)}.</p>
          <label className="field">What kind of fault is it?
            <select value={fault} onChange={(e) => setFault(Number(e.target.value))} data-testid="claim-fault">{FAULT_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
          </label>
          <label className="field">Describe it (optional)
            <textarea rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} data-testid="claim-description" />
            <span className="hint">This stays on your device. Only a fingerprint of it is recorded, so show or tell the repairer yourself.</span>
          </label>
          <p className="muted">Reporting is recorded permanently and signed from your wallet. It starts the clock: the repairer has {Math.round(chain.responsePeriod / 86400)} days to inspect the gadget.</p>
          <Err text={a.err} />
          <div><Pill type="submit" disabled={!chainOk || !!a.busy}>{a.busy ? 'Waiting for your wallet…' : 'Report this fault'}</Pill></div>
        </form>
      )}
    </Reveal>
  );
}

// ------------------------------------------------------------------ inspection (repairer)

const QUESTIONS: { key: keyof Omit<Finding, 'faultType'>; text: string; help: string }[] = [
  { key: 'liquidDamage', text: 'Is there any liquid damage?', help: 'For example water inside, corrosion or a liquid indicator that has changed colour.' },
  { key: 'newPhysicalDamage', text: 'Is there any new physical damage?', help: 'A drop, a crack, a bend or a dent that was not there at the sale.' },
  { key: 'openedElsewhere', text: 'Was the gadget opened or repaired somewhere else?', help: 'Broken seals, non-original parts or signs of an earlier repair.' },
  { key: 'faultListedAtSale', text: 'Was this fault already listed when the gadget was sold?', help: 'Compare it with the list of faults at sale shown here.' },
];

function Inspection({ id, claim, chain, terms: given, onChanged }: { id: number; claim: ClaimView; chain: PassView; terms: Terms | null; onChanged: ActivityProps['onChanged'] }) {
  const { wallet, chainOk } = useWallet();
  const [terms, setTerms] = useState<Terms | null>(given);
  const [paste, setPaste] = useState('');
  const [pasteErr, setPasteErr] = useState('');
  const [f, setF] = useState<Finding>({ faultType: claim.claimedFault, liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false, faultListedAtSale: false });
  const a = useAction();
  useEffect(() => setTerms(given), [given]);
  const loadLink = async () => {
    setPasteErr('');
    const t = paste.match(/[?&]t=([A-Za-z0-9_-]+)/)?.[1];
    try {
      if (!t) throw new Error('no terms');
      const d = await decodeTerms(t);
      if (!same(termsHash(d), chain.conditionHash)) { setPasteErr('Those terms do not match this pass’s recorded fingerprint, so they were not used.'); return; }
      setTerms(d);
    } catch { setPasteErr('That does not look like this pass’s link. Paste the whole link from the QR code.'); }
  };
  const listed = terms ? faultsAtSale(terms) : null;
  if (!wallet) return <NeedWallet why="Reporting what you found is signed from your wallet." />;
  return (
    <form className="a-form" data-testid="inspection-form" onSubmit={(e) => { e.preventDefault(); void a.run('find', () => submitFinding(wallet.client, id, claim.no, f), onChanged); }}>
      <p>The owner reported: <b>{faultName(claim.claimedFault)}</b>. Inspect the gadget, then answer five questions. The published warranty rule decides Covered or Not covered from your answers, and neither the shop nor the buyer can change it.</p>
      <label className="field">1. What type of fault did you find?
        <select value={f.faultType} onChange={(e) => setF({ ...f, faultType: Number(e.target.value) })} data-testid="find-fault">{FAULT_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
      </label>
      {QUESTIONS.map((q, i) => (
        <fieldset key={q.key} className="q">
          <legend>{i + 2}. {q.text}</legend>
          <span className="hint">{q.help}</span>
          <div className="seg" role="radiogroup">
            {[false, true].map((v) => (
              <label key={String(v)} className={f[q.key] === v ? 'is-on' : ''}><input type="radio" name={q.key} checked={f[q.key] === v} onChange={() => setF({ ...f, [q.key]: v })} data-testid={`find-${q.key}-${v ? 'yes' : 'no'}`} />{v ? 'Yes' : 'No'}</label>
            ))}
          </div>
          {q.key === 'faultListedAtSale' && (
            <div className="listed">
              {listed ? (listed.length ? <><b>Listed at the sale:</b><ul className="pv__bullets">{listed.map((x) => <li key={x}>{x}</li>)}</ul></> : <p className="muted">The shop listed no faults at the sale.</p>)
                : (
                  <div>
                    <p className="warn-inline">The list of faults at sale is in the pass link, which this page was not opened with. Paste the full link (from the QR code) to see the list.</p>
                    <div className="a-add"><input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste the pass link" aria-label="Pass link" data-testid="paste-link" /><button type="button" className="pill pill--small" onClick={loadLink}>Load list</button></div>
                    {pasteErr && <p className="warn-inline" role="alert">{pasteErr}</p>}
                  </div>
                )}
            </div>
          )}
        </fieldset>
      ))}
      <p className="muted">Sending this is recorded permanently and signed from your wallet. It cannot be changed afterwards.</p>
      <Err text={a.err} />
      <div><Pill type="submit" disabled={!chainOk || !!a.busy}>{a.busy ? 'Waiting for your wallet…' : 'Send my findings'}</Pill></div>
    </form>
  );
}

// ------------------------------------------------------------------ how a claim was decided, and "Check this ruling"

function Decision({ id, claim, chain }: { id: number; claim: ClaimView; chain: PassView }) {
  const [r, setR] = useState<Ruling | null | undefined>(undefined);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void readRuling(id, claim.no).then(setR).catch(() => setR(null)); }, [id, claim.no, claim.state]);
  if (r === undefined) return <p className="muted">Reading how this was decided…</p>;
  if (!r) return null;
  const covered = claim.reasonCode === 0;
  const byContract = same(r.by, ZERO);
  const run = async () => {
    setBusy(true);
    try {
      const out = await rerunCircuit(chain.processor, chain.circuitId, r.finding!);
      const match = out.covered === covered && out.code === claim.reasonCode;
      setCheck({ ok: match, text: `The published rule (circuit ${chain.circuitId}) was run again on the same answers. It says: ${out.covered ? 'Covered' : 'Not covered'}, ${reasonLabel(out.code)}. ${match ? 'That matches the recorded ruling.' : 'That does NOT match the recorded ruling.'}` });
    } catch (e) { setCheck({ ok: false, text: `Could not run the rule: ${(e as Error).message}` }); } finally { setBusy(false); }
  };
  return (
    <div className="decision" data-testid="decision">
      <h4>How it was decided</h4>
      <p><b data-testid="ruling-verdict">{covered ? 'Covered' : 'Not covered'}</b>: {reasonLabel(claim.reasonCode)}. {reasonPlain(claim.reasonCode)}</p>
      {byContract ? (
        <p className="muted">The contract decided this itself from the dates. The claim was filed {claim.daysAtFiling >= 255 ? 'long' : `on day ${claim.daysAtFiling}`} after the warranty started, which is outside the {chain.warrantyDays}-day warranty. No repairer was asked and the rule was not needed.</p>
      ) : (
        <>
          <p className="muted">Reported by the repairer <code>{short(r.by)}</code> on {fmtDate(r.at)}. These are the exact answers the rule was given:</p>
          {r.finding ? (
            <dl className="pv__list" data-testid="finding-answers">
              <div className="pv__row"><dt>Type of fault found</dt><dd>{faultName(r.finding.faultType)}</dd></div>
              <div className="pv__row"><dt>Liquid damage</dt><dd>{yesNo(r.finding.liquidDamage)}</dd></div>
              <div className="pv__row"><dt>New physical damage</dt><dd>{yesNo(r.finding.newPhysicalDamage)}</dd></div>
              <div className="pv__row"><dt>Opened or repaired elsewhere</dt><dd>{yesNo(r.finding.openedElsewhere)}</dd></div>
              <div className="pv__row"><dt>Already listed at sale</dt><dd>{yesNo(r.finding.faultListedAtSale)}</dd></div>
            </dl>
          ) : <p className="muted">The answers could not be read from the record.</p>}
          {r.finding && <div><button type="button" className="pill pill--small" onClick={run} disabled={busy} data-testid="check-ruling">{busy ? 'Checking…' : 'Check this ruling'}</button></div>}
          {check && <div className={check.ok ? 'notice notice--ok' : 'warn'} role="status" data-testid="check-result"><b>{check.ok ? 'Same result.' : 'Different result.'}</b> {check.text}</div>}
        </>
      )}
      <p className="muted">Ruling record <code>{short(r.tx)}</code></p>
    </div>
  );
}

// ------------------------------------------------------------------ one claim

function Payout({ id, claim, chain }: { id: number; claim: ClaimView; chain: PassView }) {
  const [tx, setTx] = useState<Hex | null>(null);
  useEffect(() => { if (claim.state === ClaimState.PaidOut || claim.state === ClaimState.Unassessed) void readPayoutTx(id, claim.no).then(setTx).catch(() => {}); }, [id, claim.no, claim.state]);
  if (claim.state !== ClaimState.PaidOut && claim.state !== ClaimState.Unassessed) return null;
  const silent = claim.state === ClaimState.Unassessed;
  return <div className="notice notice--ok" data-testid="paid-out"><b>{silent ? 'Paid out, no ruling.' : 'Paid out.'}</b>{silent ? ' Nobody responded in time. ' : ' '}{Number(chain.deposit) / 1e6} USDC went from the shop's deposit to the owner <code>{short(chain.owner)}</code>.{tx ? <> Payment record <code>{short(tx)}</code>.</> : null}</div>;
}

function ClaimCard({ id, claim, chain, terms, now, onChanged }: { id: number; claim: ClaimView; chain: PassView; terms: Terms | null; now: number; onChanged: ActivityProps['onChanged'] }) {
  const { wallet, chainOk, openModal } = useWallet();
  const a = useAction();
  const st = claimStatus(claim, chain, now);
  const me = wallet?.address ?? '';
  const isOwner = !!wallet && same(me, chain.owner);
  const isPrimary = !!wallet && same(me, chain.primaryRepairer);
  const isBackup = !!wallet && same(me, chain.backupRepairer);
  const isRepairer = isPrimary || isBackup;
  const t1 = claim.filedAt + chain.responsePeriod;
  const ruled = claim.state === ClaimState.Covered || claim.state === ClaimState.NotCovered || claim.state === ClaimState.Repaired || claim.state === ClaimState.PaidOut;
  const send = (label: string, fn: () => Promise<unknown>) => a.run(label, fn, onChanged);
  const need = (why: string) => (wallet ? null : <p className="muted">{why} <button type="button" className="linkbtn" onClick={openModal}>Connect wallet</button></p>);
  return (
    <article className={`claim claim--${st.tone}`} data-testid={`claim-${claim.no}`}>
      <p className="screen__eyebrow">Claim {claim.no} · reported {faultName(claim.claimedFault)} · filed {fmtDate(claim.filedAt)}</p>
      <h3 data-testid="claim-headline">{st.headline}</h3>
      <p data-testid="claim-detail">{st.detail}</p>
      {ruled && <Decision id={id} claim={claim} chain={chain} />}
      {claim.state === ClaimState.NotCovered && claim.assessor.toLowerCase() === ZERO && <p className="muted">Nothing was asked of a repairer for this claim.</p>}
      <Payout id={id} claim={claim} chain={chain} />

      {st.actions.includes('inspect') && (
        <div className="claim__act">
          {isRepairer ? (
            isBackup && !isPrimary && now <= t1
              ? <p className="notice">You are the back-up repairer. You can report from {fmtDate(t1)}, if the first-choice repairer has not.</p>
              : <Inspection id={id} claim={claim} chain={chain} terms={terms} onChanged={onChanged} />
          ) : <p className="muted">Only the two repairers named on this pass can report on this claim.</p>}
        </div>
      )}
      {st.actions.includes('confirmRepair') && (isOwner || isRepairer) && (
        <div className="claim__act">
          <p>Once the shop has repaired the gadget, confirm it here. That closes the claim and the deposit stays with the pass.</p>
          <Err text={a.err} />
          <div><Pill disabled={!chainOk || !!a.busy} onClick={() => send('repair', () => (isOwner ? confirmRepairAsOwner(wallet!.client, id) : attestRepair(wallet!.client, id)))}>{a.busy ? 'Waiting for your wallet…' : 'The gadget has been repaired'}</Pill></div>
        </div>
      )}
      {st.actions.includes('payout') && (
        <div className="claim__act">
          <Err text={a.err} />
          {need('Anyone can send this payment. Connect a wallet to do it.')}
          {wallet && <div><Pill disabled={!chainOk || !!a.busy} onClick={() => send('payout', () => settleClaim(wallet.client, id))}>{a.busy ? 'Waiting for your wallet…' : 'Pay out the deposit'}</Pill></div>}
        </div>
      )}
      {st.actions.includes('noResponse') && (
        <div className="claim__act">
          <Err text={a.err} />
          <h4>What happens now</h4>
          <ul className="pv__bullets">
            <li>Neither repairer reported in time, so there is no ruling. Anyone can now send the payment.</li>
            <li>The deposit of {Number(chain.deposit) / 1e6} USDC is paid to the owner, and the claim and the pass are closed.</li>
            <li>Had a repairer reported in time, the published rule would have decided. Silence is paid because the owner should not lose out when nobody answers.</li>
          </ul>
          {need('Connect a wallet to send this payment.')}
          {wallet && <div><Pill disabled={!chainOk || !!a.busy} onClick={() => send('none', () => markUnassessed(wallet.client, id))}>{a.busy ? 'Waiting for your wallet…' : 'Pay the owner (nobody responded)'}</Pill></div>}
        </div>
      )}
    </article>
  );
}

// ------------------------------------------------------------------ resale

function History({ claims, owners, chain }: { claims: ClaimView[]; owners: OwnerStep[]; chain: PassView }) {
  return (
    <div data-testid="history">
      <h4>Claims so far</h4>
      {claims.length ? <ul className="pv__bullets">{claims.map((c) => <li key={c.no}>{claimOneLine(c)}</li>)}</ul> : <p className="muted">No claims have been filed.</p>}
      <h4>Owners so far</h4>
      <ul className="pv__bullets">{owners.map((o, i) => <li key={o.tx ?? `now${i}`}>{o.kind === 'accepted' ? `Accepted by ${short(o.to)}` : o.kind === 'transferred' ? `Passed from ${short(o.from!)} to ${short(o.to)}` : `Now owned by ${short(o.to)} (the date of the hand-over is not shown here)`}{o.at ? <> on {fmtDate(o.at)}</> : null}</li>)}</ul>
      <p className="muted">Deposit set aside: {Number(chain.deposit) / 1e6} USDC.</p>
    </div>
  );
}

export function Resale({ id, chain, claims, owners, now, onChanged, onAccepted }: ActivityProps & { onAccepted: () => Promise<void> | void }) {
  const { wallet, chainOk } = useWallet();
  const [to, setTo] = useState('');
  const a = useAction();
  if (!wallet) return null;
  const isOwner = same(wallet.address, chain.owner);
  const offered = chain.pendingOwner && !same(chain.pendingOwner, ZERO);
  const forMe = !!offered && same(wallet.address, chain.pendingOwner);
  const left = Math.max(0, Math.ceil((chain.coverageEnd - now) / 86400));
  if (forMe) {
    return (
      <Reveal index={0} className="panel" >
        <h2 className="a-h">This pass has been offered to you</h2>
        <p data-testid="offer-for-me">The current owner <code>{short(chain.owner)}</code> wants to hand you this pass. The warranty does not restart: <b>{left} day{left === 1 ? '' : 's'}</b> are left, until {fmtDate(chain.coverageEnd - 1)}. The shop's deposit of {Number(chain.deposit) / 1e6} USDC stays behind it. You pay nothing to the pass.</p>
        <p>Read the history below before you accept.</p>
        <History claims={claims} owners={owners} chain={chain} />
        <Err text={a.err} />
        <div><Pill disabled={!chainOk || !!a.busy || chain.state !== PassState.Active} onClick={() => a.run('accept', () => acceptTransfer(wallet.client, id), onAccepted)}>{a.busy ? 'Waiting for your wallet…' : 'Accept this pass'}</Pill></div>
        {chain.state !== PassState.Active && <p className="muted">A claim is open on this pass, so it cannot be handed over right now.</p>}
      </Reveal>
    );
  }
  if (!isOwner) return null;
  return (
    <Reveal index={0} className="panel" >
      <h2 className="a-h">Hand this pass to a new owner</h2>
      {offered ? (
        <>
          <p data-testid="offer-pending">You have offered this pass to <code>{short(chain.pendingOwner)}</code>. They need to open the pass link and accept. Until they do, it is still yours. Send them this page's link.</p>
          <Err text={a.err} />
          <div className="a-actions"><button type="button" className="pill pill--small" disabled={!!a.busy} onClick={() => a.run('withdraw', () => offerTransfer(wallet.client, id, ZERO), onChanged)}>Withdraw the offer</button></div>
        </>
      ) : chain.state !== PassState.Active ? (
        <p className="muted">A pass can only be handed over while the warranty is running and no claim is open.</p>
      ) : (
        <form className="a-form" onSubmit={(e) => { e.preventDefault(); if (isAddress(to, { strict: false })) void a.run('offer', () => offerTransfer(wallet.client, id, getAddress(to)), onChanged); }}>
          <p>Selling the gadget on? Hand the pass over. The {left} day{left === 1 ? '' : 's'} of warranty left go with it, and the new owner sees the full history before they accept. You will no longer be the owner.</p>
          <label className="field">The new owner's wallet address<input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" data-testid="transfer-to" /></label>
          <Err text={a.err} />
          <div><Pill type="submit" disabled={!chainOk || !!a.busy || !isAddress(to, { strict: false })}>{a.busy ? 'Waiting for your wallet…' : 'Offer the pass'}</Pill></div>
        </form>
      )}
    </Reveal>
  );
}

// ------------------------------------------------------------------ shop: take the deposit back

function ShopDeposit({ id, chain, now, onChanged }: { id: number; chain: PassView; now: number; onChanged: ActivityProps['onChanged'] }) {
  const { wallet, chainOk } = useWallet();
  const a = useAction();
  if (!wallet || !same(wallet.address, chain.shop) || chain.state === PassState.Closed || !chain.startedAt) return null;
  const from = chain.coverageEnd + GRACE;
  const ready = chain.state === PassState.Active && now >= from;
  return (
    <Reveal index={0} className="panel" >
      <h2 className="a-h">Your deposit</h2>
      {ready ? (
        <>
          <p>The warranty ended and the 30 days after it have passed. You can take your deposit of {Number(chain.deposit) / 1e6} USDC back.</p>
          <Err text={a.err} />
          <div><Pill disabled={!chainOk || !!a.busy} onClick={() => a.run('withdraw', () => withdrawDeposit(wallet.client, id), onChanged)}>{a.busy ? 'Waiting for your wallet…' : 'Take the deposit back'}</Pill></div>
        </>
      ) : (
        <p className="muted" data-testid="shop-deposit-wait">{chain.state === PassState.ClaimOpen ? 'A claim is open, so the deposit cannot be taken back yet.' : `You can take the deposit back from ${fmtDate(from)}, 30 days after the warranty ends, if no claim is open.`}</p>
      )}
    </Reveal>
  );
}

// ------------------------------------------------------------------ everything for a pass page

function WhoAmI({ chain }: { chain: PassView }) {
  const { wallet, openModal, disconnect } = useWallet();
  if (!wallet) {
    return (
      <Reveal index={0} className="panel">
        <h2 className="a-h">Owner, repairer or shop?</h2>
        <p>Connect your wallet to see what you can do with this pass: report a fault, inspect, hand the pass on or take the deposit back. You do not need a wallet just to read it.</p>
        <div><button type="button" className="pill" data-testid="connect-activity" onClick={openModal}>Connect wallet</button></div>
      </Reveal>
    );
  }
  const me = wallet.address;
  const role = same(me, chain.owner) ? 'the owner' : same(me, chain.shop) ? 'the shop' : same(me, chain.primaryRepairer) ? 'the first-choice repairer' : same(me, chain.backupRepairer) ? 'the back-up repairer' : chain.pendingOwner && same(me, chain.pendingOwner) ? 'offered this pass' : 'a visitor to this pass';
  return <p className="muted" data-testid="whoami">Connected as {role}: {wallet.name} <code>{short(me)}</code> <button type="button" className="linkbtn" onClick={disconnect}>Disconnect</button></p>;
}

export function Activity(p: ActivityProps & { onAccepted: () => Promise<void> | void }) {
  const { chain, claims, now } = p;
  const latest = claims[claims.length - 1];
  const open = chain.state === PassState.ClaimOpen;
  const list = useMemo(() => [...claims].reverse(), [claims]);
  if (!chain.accepted) return null;
  return (
    <>
      <WhoAmI chain={chain} />
      <Resale {...p} />
      <ReportFault id={p.id} chain={chain} now={now} onChanged={p.onChanged} />
      <ShopDeposit id={p.id} chain={chain} now={now} onChanged={p.onChanged} />
      <Reveal index={0} className="panel" >
        <h2 className="a-h">Claims</h2>
        {list.length === 0 ? <p className="muted" data-testid="no-claims">No claims have been filed on this pass.</p> : (
          <div className="claims">{list.map((c) => <ClaimCard key={c.no} id={p.id} claim={c} chain={chain} terms={p.terms} now={now} onChanged={p.onChanged} />)}</div>
        )}
        {open && latest && <p className="muted">A claim is open, so the pass cannot be handed over until it is settled.</p>}
      </Reveal>
    </>
  );
}

/** For lists: the latest claim on each pass and what it means right now, by the network's clock. */
export interface ClaimInfo { claim: ClaimView; headline: string; needsMe: boolean }
export function useClaimInfo(list: PassView[] | null, me: string | undefined): Record<number, ClaimInfo> {
  const [info, setInfo] = useState<Record<number, ClaimInfo>>({});
  useEffect(() => {
    if (!list || !me) return;
    let live = true;
    void (async () => {
      const now = await chainNow();
      const out: Record<number, ClaimInfo> = {};
      await Promise.all(list.filter((p) => p.claimCount > 0).map(async (p) => {
        const cs = await readClaims(p.id, p.claimCount);
        const claim = cs[cs.length - 1]!;
        const st = claimStatus(claim, p, now);
        const mine = same(me, p.owner);
        const primary = same(me, p.primaryRepairer);
        const backup = same(me, p.backupRepairer);
        const t1 = claim.filedAt + p.responsePeriod;
        const needsMe = (st.actions.includes('inspect') && (primary || (backup && now > t1))) || (st.actions.includes('confirmRepair') && (mine || primary || backup));
        out[p.id] = { claim, headline: st.headline, needsMe };
      }));
      if (live) setInfo(out);
    })().catch(() => {});
    return () => { live = false; };
  }, [list, me]);
  return info;
}

export type { ReactNode };
