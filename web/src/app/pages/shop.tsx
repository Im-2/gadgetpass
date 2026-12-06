import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CHECKLISTS, CURRENCIES, GADGET_TYPES, STATE_LABEL, encodeTerms, depositUnits, type GadgetType, type ItemState, type Terms } from '../../terms/terms.ts';
import { CONFIG, LOCAL_FORK } from '../../config.ts';
import { PassState, createAndFund, shopSummary, type ShopSummary } from '../../chain/client.ts';
import { friendlyError } from '../../wallet/errors.ts';
import { NeedWallet } from '../NeedWallet.tsx';
import { qrSvg } from '../../qr.ts';
import { Pill, Reveal } from '../ui.tsx';
import { Link } from '../router.tsx';
import { appUrl } from '../../links.ts';
import { store } from '../store.ts';
import { flagFields, flagSignature } from '../../terms/personal.ts';
import { PassSheet, STATE_TEXT, day } from '../passview.tsx';
import { useWallet } from '../wallet.tsx';

const sha256b64u = async (f: File) => {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()));
  return btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const passLink = (id: number, encoded: string) => appUrl(`/p/${id}?t=${encoded}`);
export const saveLink = (id: number, link: string) => { const m = JSON.parse(store.get('gp.links') || '{}'); m[id] = link; store.set('gp.links', JSON.stringify(m)); };
export const savedLink = (id: number): string | undefined => JSON.parse(store.get('gp.links') || '{}')[id];

export function ShopHome() {
  const { wallet } = useWallet();
  const [s, setS] = useState<ShopSummary | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!wallet || !CONFIG.ready) return;
    setS(null);
    shopSummary(wallet.address).then(setS).catch((e) => setErr(String(e.message ?? e)));
  }, [wallet?.address]);
  const open = s?.passes.filter((p) => p.state === PassState.ClaimOpen) ?? [];
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Shop</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Your passes</h1></Reveal>
      <Reveal index={2}><div><Pill href="#/shop/new">Register a gadget</Pill></div></Reveal>
      {err && <div className="notice" role="alert">Could not read from the network: {err}</div>}
      {!wallet && <NeedWallet why="Your passes are found by your wallet. Connect it to see them." />}
      <Reveal index={3} className="panel">
        <h2 className="a-h">Your record</h2>
        <p className="muted">Plain counts, read from the permanent record. There is no score formula yet.</p>
        <dl className="counts">
          <div><dt>Gadgets sold with a pass</dt><dd>{s?.sold ?? '–'}</dd></div>
          <div><dt>Claims filed</dt><dd>{s?.claims ?? '–'}</dd></div>
          <div><dt>Claims open now</dt><dd>{s ? open.length : '–'}</dd></div>
          <div><dt>Claims paid out</dt><dd>{s?.paidOut ?? '–'}</dd></div>
          <div><dt>Claims nobody assessed</dt><dd>{s?.unassessed ?? '–'}</dd></div>
        </dl>
      </Reveal>
      <Reveal index={4} className="panel">
        <h2 className="a-h">Open claims</h2>
        {open.length === 0 ? <p className="muted">No open claims.</p> : (
          <ul className="a-list">{open.map((p) => <li key={p.id}><b>Pass {p.id}</b> <span className="muted">claim open. Handling claims in the app comes next; it is not built yet.</span></li>)}</ul>
        )}
      </Reveal>
      <Reveal index={5} className="panel">
        <h2 className="a-h">My passes</h2>
        {!s ? <p className="muted">{err ? '' : 'Loading…'}</p> : s.passes.length === 0 ? <p className="muted">You have not made a pass yet.</p> : (
          <ul className="a-list">
            {s.passes.map((p) => (
              <li key={p.id}>
                <Link to={`/shop/pass/${p.id}`}><b>Pass {p.id}</b></Link>
                <span>{STATE_TEXT[p.state]}</span>
                <span className="muted">{p.startedAt ? `warranty until ${day(p.coverageEnd - 1)}` : 'not accepted yet'}</span>
              </li>
            ))}
          </ul>
        )}
      </Reveal>
    </div>
  );
}

const blank = (): Terms => ({
  chainId: 0, contract: '', shopWallet: '', shopName: '', type: 'phone', brand: '', model: '', storage: '', serialLast4: '', priceAmount: '', priceCurrency: 'USD',
  items: CHECKLISTS.phone.map(() => 'good'), faults: [], notes: '', photos: [], warrantyDays: 90, depositUsdc: '50', responseDays: 3, repairDays: 7,
  primaryRepairer: '', backupRepairer: '', primaryLabel: '', backupLabel: '', processor: '', circuitId: 0,
});
const isAddr = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);

export function ShopNew() {
  const { wallet, chainOk } = useWallet();
  const local = LOCAL_FORK;
  const [t, setT] = useState<Terms>(blank);
  // Local-fork build only: pre-fill the two repairers with test wallets (mock). The public build never loads this.
  useEffect(() => {
    if (!LOCAL_FORK) return;
    void import('../../wallet/testWallet.ts').then((m) => setT((x) => (x.primaryRepairer ? x : { ...x, primaryRepairer: m.testAddress('repairer'), backupRepairer: m.testAddress('repairer2'), primaryLabel: 'Test repairer 1 (mock)', backupLabel: 'Test repairer 2 (mock)' })));
  }, []);
  const [serial, setSerial] = useState('');
  const [fault, setFault] = useState('');
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ id: number; link: string; secret: string } | null>(null);
  const set = <K extends keyof Terms>(k: K, v: Terms[K]) => setT((x) => ({ ...x, [k]: v }));
  const setType = (ty: GadgetType) => setT((x) => ({ ...x, type: ty, items: CHECKLISTS[ty].map(() => 'good') }));
  const last4 = serial.replace(/\s/g, '').slice(-4).toUpperCase();

  const full: Terms | null = useMemo(() => {
    if (!CONFIG.ready) return null;
    return { ...t, serialLast4: last4, chainId: CONFIG.chainId, contract: CONFIG.contract, shopWallet: wallet?.address ?? '0x0000000000000000000000000000000000000000', processor: CONFIG.processor, circuitId: CONFIG.circuitId };
  }, [t, wallet?.address, last4]);

  // Free text goes into the pass link and the PDF. Warn about phone numbers and email addresses, and make the shop confirm or edit.
  const flags = flagFields([
    { id: 'f-shopName', label: 'Shop name', value: t.shopName },
    { id: 'f-notes', label: 'Notes', value: t.notes },
    { id: 'f-primaryLabel', label: 'Name shown for the first-choice repairer', value: t.primaryLabel },
    { id: 'f-backupLabel', label: 'Name shown for the back-up repairer', value: t.backupLabel },
    ...t.faults.map((f, i) => ({ id: 'f-fault-list', label: `Listed fault ${i + 1}`, value: f })),
  ]);
  const sig = flagSignature(flags);
  const [ack, setAck] = useState('');
  const [guard, setGuard] = useState(false);
  const confirmed = flags.length === 0 || ack === sig;
  useEffect(() => { if (confirmed) setGuard(false); }, [confirmed]);
  const flagOf = (id: string) => flags.filter((f) => f.id === id);
  const WarnNote = ({ id }: { id: string }) => {
    const f = flagOf(id);
    return f.length ? <span className="hint hint--warn" role="status">This looks like a {[...new Set(f.flatMap((x) => x.hits.map((h) => (h.kind === 'email' ? 'an email address' : 'a phone number'))))].join(' and ')}. It will appear in the pass link and the PDF.</span> : null;
  };
  const editFlagged = () => { const el = document.getElementById(flags[0]!.id); el?.scrollIntoView({ block: 'center' }); (el as HTMLElement | null)?.focus?.(); };

  const problems: string[] = [];
  if (!t.brand.trim() || !t.model.trim()) problems.push('Add the brand and model.');
  if (serial.replace(/\s/g, '').length < 4) problems.push('Add the serial number or IMEI (at least 4 characters).');
  if (!(t.warrantyDays >= 1 && t.warrantyDays <= 254)) problems.push('Warranty length must be 1 to 254 days.');
  if (!/^\d+(\.\d{1,6})?$/.test(t.depositUsdc) || depositUnits(t.depositUsdc) === 0n) problems.push('Deposit must be more than zero.');
  if (!isAddr(t.primaryRepairer) || !isAddr(t.backupRepairer)) problems.push('Both repairers need a wallet address (their digital ID).');
  else if (t.primaryRepairer.toLowerCase() === t.backupRepairer.toLowerCase()) problems.push('The two repairers must be different.');
  else if (wallet && [t.primaryRepairer, t.backupRepairer].some((a) => a.toLowerCase() === wallet.address.toLowerCase())) problems.push('A repairer cannot be the shop itself.');

  const onPhotos = async (files: FileList | null) => {
    if (!files) return;
    const hs = await Promise.all([...files].slice(0, 3).map(sha256b64u));
    set('photos', hs);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!full || !wallet || problems.length) return;
    if (!confirmed) { setGuard(true); return; }
    if (!chainOk) return setErr('Your wallet is on a different network. Switch to X Layer first.');
    setErr('');
    try {
      const { passId, secret } = await createAndFund(wallet.client, full, serial, setStep);
      const link = passLink(passId, await encodeTerms(full));
      saveLink(passId, link);
      store.set(`gp.secret.${passId}`, secret);
      setDone({ id: passId, link, secret });
    } catch (x) {
      setErr(friendlyError(x, 'send'));
    } finally { setStep(''); }
  };

  if (!CONFIG.ready) return <div className="wrap screen"><div className="notice">No network is set up. Run the local setup first (see the README).</div></div>;
  if (done) return <PassCreated id={done.id} link={done.link} terms={full!} />;
  const list = CHECKLISTS[t.type];
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Shop</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Register a gadget</h1></Reveal>
      <Reveal index={2}><p className="screen__lead">Fill in what you are selling. Below the form you can see exactly what the buyer will see. Once the pass is created, these terms are locked.</p></Reveal>
      <div className="a-split">
        <form className="a-form" onSubmit={submit} noValidate>
          <fieldset className="panel"><legend className="a-h">The gadget</legend>
            <div className="fields">
              <label className="field">Type<select value={t.type} onChange={(e) => setType(e.target.value as GadgetType)}>{GADGET_TYPES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</select></label>
              <label className="field">Shop name (optional, shown publicly)<input id="f-shopName" value={t.shopName} maxLength={60} onChange={(e) => set('shopName', e.target.value)} placeholder="Trading name only" /><WarnNote id="f-shopName" /></label>
              <label className="field">Brand<input value={t.brand} maxLength={40} onChange={(e) => set('brand', e.target.value)} required /></label>
              <label className="field">Model<input value={t.model} maxLength={60} onChange={(e) => set('model', e.target.value)} required /></label>
              <label className="field">Storage<input value={t.storage} maxLength={20} onChange={(e) => set('storage', e.target.value)} placeholder="For example 256 GB" /></label>
              <label className="field">Serial number or IMEI<input value={serial} onChange={(e) => setSerial(e.target.value)} autoComplete="off" required /><span className="hint">Only the last four characters are ever shown.</span></label>
              <label className="field">Price<input value={t.priceAmount} inputMode="decimal" maxLength={14} onChange={(e) => set('priceAmount', e.target.value)} placeholder="450" /></label>
              <label className="field">Currency<select value={t.priceCurrency} onChange={(e) => set('priceCurrency', e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            </div>
          </fieldset>

          <fieldset className="panel"><legend className="a-h">Condition at sale</legend>
            <ul className="a-checks">
              {list.map((it, i) => (
                <li key={it.key}>
                  <span id={`c-${it.key}`}>{it.label}</span>
                  <div className="seg" role="radiogroup" aria-labelledby={`c-${it.key}`}>
                    {(['good', 'faulty', 'na'] as ItemState[]).map((s) => (
                      <label key={s} className={t.items[i] === s ? 'is-on' : ''}>
                        <input type="radio" name={`c-${it.key}`} checked={t.items[i] === s} onChange={() => set('items', t.items.map((x, j) => (j === i ? s : x)))} />{STATE_LABEL[s]}
                      </label>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <h3 className="a-h2">Faults already present at sale</h3>
            <p className="muted">Anything on this list is not covered later. Items marked Faulty above are added automatically.</p>
            <ul id="f-fault-list" tabIndex={-1} className="a-list">{t.faults.map((f, i) => (<li key={i}><span>{f}</span><button type="button" className="linkbtn" onClick={() => set('faults', t.faults.filter((_, j) => j !== i))}>Remove</button></li>))}</ul>
            <div className="a-add">
              <input value={fault} maxLength={120} onChange={(e) => setFault(e.target.value)} placeholder="For example: small scratch on the back" aria-label="Add a fault" />
              <button type="button" className="pill pill--small" onClick={() => { if (fault.trim() && t.faults.length < 12) { set('faults', [...t.faults, fault.trim()]); setFault(''); } }}>Add</button>
            </div>
            <label className="field">Notes (optional)<textarea id="f-notes" value={t.notes} maxLength={600} rows={3} onChange={(e) => set('notes', e.target.value)} /><span className="hint">Anyone with the pass link can read this, and it is printed in the agreement. Don't put names, phone numbers or addresses here.</span><WarnNote id="f-notes" /></label>
            <label className="field">Photos (optional, up to 3)<input type="file" accept="image/*" multiple onChange={(e) => onPhotos(e.target.files)} /><span className="hint">Only a fingerprint of each photo is recorded. The photos are not uploaded anywhere, so the buyer will not see them yet.</span></label>
          </fieldset>

          <fieldset className="panel"><legend className="a-h">Warranty and deposit</legend>
            <div className="fields">
              <label className="field">Warranty length (days, 1 to 254)<input type="number" min={1} max={254} value={t.warrantyDays} onChange={(e) => set('warrantyDays', Number(e.target.value))} /></label>
              <label className="field">Deposit (USDC)<input value={t.depositUsdc} inputMode="decimal" onChange={(e) => set('depositUsdc', e.target.value)} /></label>
              <label className="field">Repairer must respond within (days)<input type="number" min={1} max={30} value={t.responseDays} onChange={(e) => set('responseDays', Number(e.target.value))} /></label>
              <label className="field">Repair must be done within (days)<input type="number" min={1} max={30} value={t.repairDays} onChange={(e) => set('repairDays', Number(e.target.value))} /></label>
              <label className="field">First-choice repairer wallet<input value={t.primaryRepairer} onChange={(e) => set('primaryRepairer', e.target.value.trim())} placeholder="0x…" /></label>
              <label className="field">Name shown for them<input id="f-primaryLabel" value={t.primaryLabel} maxLength={40} onChange={(e) => set('primaryLabel', e.target.value)} /><span className="hint">A business name, not a person's name or phone number.</span><WarnNote id="f-primaryLabel" /></label>
              <label className="field">Back-up repairer wallet<input value={t.backupRepairer} onChange={(e) => set('backupRepairer', e.target.value.trim())} placeholder="0x…" /></label>
              <label className="field">Name shown for them<input id="f-backupLabel" value={t.backupLabel} maxLength={40} onChange={(e) => set('backupLabel', e.target.value)} /><span className="hint">A business name, not a person's name or phone number.</span><WarnNote id="f-backupLabel" /></label>
            </div>
            <h3 className="a-h2">Who checks a fault</h3>
            <p>Pick someone you trust to inspect faults. The buyer will see this name before accepting. Add a backup in case the first is unavailable.</p>
            {local && <p className="muted">The two repairers above are test wallets on the local copy. They are mock stand-ins, not real businesses.</p>}
          </fieldset>

          <div className="panel" aria-live="polite">
            {guard && !confirmed && (
              <div className="warn" role="alert" data-testid="personal-guard">
                <b>This text will be public to anyone with the pass link.</b>
                <span>It will appear in the pass link and in the PDF agreement, and it cannot be taken back once the pass is created. It looks like it contains a phone number or an email address:</span>
                <ul className="a-problems">{flags.map((f, i) => <li key={i}>{f.label}: “{f.hits.map((h) => h.text).join('”, “')}”</li>)}</ul>
                <div className="a-actions">
                  <button type="button" className="pill pill--small" data-testid="guard-edit" onClick={editFlagged}>Edit the text</button>
                  <button type="button" className="linkbtn" data-testid="guard-confirm" onClick={() => { setAck(sig); }}>Keep it as written</button>
                </div>
              </div>
            )}
            {flags.length > 0 && confirmed && <p className="notice" data-testid="guard-kept">You chose to keep text that looks like a phone number or an email address. It will be public in the pass link and the PDF. Change it any time before you create the pass.</p>}
            {problems.length > 0 && <ul className="a-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            {err && <div className="notice" role="alert">{err}</div>}
            {step ? <p>{step}…</p> : <div><Pill type="submit" disabled={problems.length > 0 || !wallet || !chainOk}>Create pass and set aside the deposit</Pill></div>}
            {!wallet && <NeedWallet why="Creating a pass is signed from your wallet. You can fill in the form first." />}
            <p className="muted">This uses {wallet?.kind === 'test' ? 'a test wallet on the local copy (mock money, nothing real)' : 'your connected wallet'}. You will set aside {t.depositUsdc || '0'} USDC as the shop's deposit.</p>
          </div>
        </form>
        <aside className="a-preview" aria-label="Preview of what the buyer sees">
          <p className="screen__eyebrow">Preview: what the buyer sees</p>
          {full && <PassSheet terms={full} preview />}
        </aside>
      </div>
    </div>
  );
}

function PassCreated({ id, link, terms }: { id: number; link: string; terms: Terms }) {
  const q = useMemo(() => qrSvg(link), [link]);
  const [copied, setCopied] = useState(false);
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Pass {id} created</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Ready to hand over.</h1></Reveal>
      <Reveal index={2}><p className="screen__lead">The shop's deposit of {terms.depositUsdc} USDC has been set aside. The buyer scans this code, reads the terms and accepts. The warranty starts when they do.</p></Reveal>
      <Reveal index={3} className="panel printable">
        <div className="a-qr" dangerouslySetInnerHTML={{ __html: q.svg }} />
        <p className="muted">{terms.brand} {terms.model} · Pass {id}</p>
        <p className="a-link" data-testid="pass-link">{link.split('#')[0]}<span className="muted">?t=… (the terms travel inside the link)</span></p>
        <div className="a-actions">
          <button className="pill" type="button" onClick={() => window.print()}>Print this page</button>
          <button className="pill" type="button" onClick={async () => { await navigator.clipboard?.writeText(link); setCopied(true); }}>{copied ? 'Copied' : 'Copy link'}</button>
          <a className="pill" href={link} data-testid="open-pass">Open the buyer page</a>
        </div>
      </Reveal>
      <Reveal index={4}><div><Link className="pill pill--small" to="/shop">Back to your passes</Link></div></Reveal>
    </div>
  );
}

/** Shop's view of one of its passes: the same page the buyer sees, plus the link and QR to hand over again. */
export function ShopPass({ id }: { id: number }) {
  const link = savedLink(id);
  const q = useMemo(() => (link ? qrSvg(link) : null), [link]);
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Pass {id}</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Hand-over link</h1></Reveal>
      {link && q ? (
        <Reveal index={2} className="panel printable">
          <div className="a-qr" dangerouslySetInnerHTML={{ __html: q.svg }} />
          <div className="a-actions"><button className="pill" type="button" onClick={() => window.print()}>Print this page</button><a className="pill" href={link}>Open the buyer page</a></div>
        </Reveal>
      ) : <div className="notice">The link for this pass is not saved in this browser. It was made on another browser or has been cleared. The pass itself is recorded permanently, but the terms live in the link, so keep a copy of each link.</div>}
      <div><Link className="pill pill--small" to="/shop">Back to your passes</Link></div>
    </div>
  );
}

