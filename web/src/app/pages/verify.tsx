import { useEffect, useState, type FormEvent } from 'react';
import { CONFIG } from '../../config.ts';
import { PassState, chainReader, readPass, type PassView } from '../../chain/client.ts';
import { verifyAgreement, type Verdict } from '../../pdf/agreement.ts';
import { Pill, Reveal } from '../ui.tsx';
import { parseHash } from '../router.tsx';
import { STATE_TEXT, day } from '../passview.tsx';
import { short } from '../wallet.tsx';

type Fp = { ok: boolean; text: string };

export function Verify() {
  const q = parseHash().query;
  const [num, setNum] = useState(q.get('pass') ?? '');
  const [fp, setFp] = useState(q.get('fp') ?? '');
  const [fpResult, setFpResult] = useState<Fp | null>(null);
  const [pass, setPass] = useState<PassView | null>(null);
  const [verdict, setVerdict] = useState<(Verdict & { file: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const check = async (n: string, f: string) => {
    setErr(''); setFpResult(null); setPass(null);
    if (!CONFIG.ready) return setErr('No network is set up on this copy of the app.');
    const id = Number(n);
    if (!Number.isInteger(id) || id < 1) return setErr('Enter the pass number as a whole number, for example 12.');
    try {
      const p = await readPass(id);
      if (p.state === PassState.None) return setErr(`Pass ${id} does not exist on this network.`);
      setPass(p);
      if (f.trim()) {
        const ok = p.conditionHash.toLowerCase() === f.trim().toLowerCase();
        setFpResult({ ok, text: ok ? 'The fingerprint matches the terms the shop set for this pass.' : 'The fingerprint does not match. These are not the terms locked for this pass.' });
      }
    } catch (e) { setErr(`Could not read from the network: ${(e as Error).message}`); }
  };
  useEffect(() => { if (q.get('pass')) void check(q.get('pass')!, q.get('fp') ?? ''); /* eslint-disable-next-line */ }, []);

  const onSubmit = (e: FormEvent) => { e.preventDefault(); void check(num, fp); };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setVerdict(null); setErr('');
    try {
      if (!CONFIG.ready) throw new Error('No network is set up on this copy of the app.');
      const v = await verifyAgreement(new Uint8Array(await file.arrayBuffer()), chainReader());
      setVerdict({ ...v, file: file.name });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Verify a gadget</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Proof that stays<br />with the gadget.</h1></Reveal>
      <Reveal index={2}><p className="screen__lead">Look up a pass by its number, or check that an agreement you were given is genuine.</p></Reveal>

      <Reveal index={3} className="panel">
        <h2 className="a-h">Look up a pass</h2>
        <form onSubmit={onSubmit} className="fields" style={{ gridTemplateColumns: '1fr' }}>
          <label className="field">Pass number<input value={num} onChange={(e) => setNum(e.target.value)} inputMode="numeric" placeholder="For example 12" required /></label>
          <label className="field">Fingerprint (optional, from the agreement)<input value={fp} onChange={(e) => setFp(e.target.value)} placeholder="0x…" spellCheck={false} /></label>
          <div><Pill type="submit">Check</Pill></div>
        </form>
        {err && <div className="notice" role="alert">{err}</div>}
        {fpResult && <div className={fpResult.ok ? 'notice notice--ok' : 'warn'} role="status" data-testid="fp-result"><b>{fpResult.ok ? 'Match.' : 'No match.'}</b> {fpResult.text}</div>}
        {pass && (
          <dl className="pv__list" data-testid="pass-facts">
            <div className="pv__row"><dt>Pass</dt><dd>{pass.id}</dd></div>
            <div className="pv__row"><dt>Status</dt><dd>{STATE_TEXT[pass.state]}</dd></div>
            <div className="pv__row"><dt>Shop's digital ID</dt><dd><code>{short(pass.shop)}</code></dd></div>
            <div className="pv__row"><dt>Warranty</dt><dd>{pass.warrantyDays} days{pass.startedAt ? `, until ${day(pass.coverageEnd - 1)}` : ', not started'}</dd></div>
            <div className="pv__row"><dt>Deposit</dt><dd>{Number(pass.deposit) / 1e6} USDC</dd></div>
            <div className="pv__row"><dt>Terms fingerprint</dt><dd><code>{short(pass.conditionHash)}</code></dd></div>
          </dl>
        )}
        <p className="muted">The full terms (condition, faults, coverage) are in the pass link or QR code the shop gave out; this page only reads the basic facts recorded permanently for the pass.</p>
      </Reveal>

      <Reveal index={4} className="panel">
        <h2 className="a-h">Check an agreement</h2>
        <p>Upload the PDF you were given. It is read on this device, never uploaded. We rebuild what it should say from the permanent record and compare it, word for word.</p>
        <label className="field">Agreement file (PDF)<input type="file" accept="application/pdf,.pdf" onChange={(e) => onFile(e.target.files?.[0])} data-testid="agreement-file" /></label>
        {busy && <p role="status">Checking…</p>}
        {verdict && (
          <div className={verdict.ok ? 'notice notice--ok' : 'warn'} role="status" data-testid="verdict">
            <b>{verdict.ok ? 'This agreement is genuine and unchanged.' : 'Do not trust this agreement.'}</b>
            <ul className="a-checklist">{verdict.checks.map((c) => <li key={c.label} className={c.ok ? 'is-ok' : 'is-bad'}><span aria-hidden="true">{c.ok ? '✓' : '✕'}</span> {c.label}{c.detail ? <span className="muted"> {c.detail}</span> : null}</li>)}</ul>
          </div>
        )}
      </Reveal>
    </div>
  );
}
