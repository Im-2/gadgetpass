import { useCallback, useEffect, useState } from 'react';
import type { Hex } from 'viem';
import { BadTerms, decodeTerms, depositUnits, termsHash, type Terms } from '../../terms/terms.ts';
import { CONFIG } from '../../config.ts';
import { PassState, acceptPass, acceptanceFromTx, findAcceptance, readPass, type PassView } from '../../chain/client.ts';
import { chainNow, readClaims, readOwners, shopRecord, type ClaimView, type OwnerStep } from '../../chain/claims.ts';
import type { ShopRecord } from '../../claims/words.ts';
import { Activity, ShopRecordPanel } from '../claims.tsx';
import type { AgreementData } from '../../pdf/agreement.ts';
import { Pill, Reveal } from '../ui.tsx';
import { parseHash } from '../router.tsx';
import { appUrl } from '../../links.ts';
import { store } from '../store.ts';
import { PassSheet, dayTime } from '../passview.tsx';
import { short, useWallet } from '../wallet.tsx';
import { useDiscoveredWallets } from '../../wallet/discover.ts';
import { friendlyError } from '../../wallet/errors.ts';
import { isPhone, metamaskMobileLink, okxMobileLink } from '../../wallet/links.ts';

type Load =
  | { s: 'loading' }
  | { s: 'error'; msg: string }
  | { s: 'ok'; chain: PassView; terms: Terms | null; termsError: string | null; match: boolean; consistent: boolean; claims: ClaimView[]; owners: OwnerStep[]; record: ShopRecord | null; now: number };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function PublicPass({ id }: { id: number }) {
  const [load, setLoad] = useState<Load>({ s: 'loading' });
  const [accepted, setAccepted] = useState<{ tx: Hex; owner: string; timestamp: number } | null>(null);
  const { wallet, chainOk, openModal, switchNetwork, disconnect } = useWallet();
  const found = useDiscoveredWallets();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [justAccepted, setJustAccepted] = useState(false);

  const refresh = useCallback(async (): Promise<Extract<Load, { s: 'ok' }> | null> => {
    if (!CONFIG.ready) { setLoad({ s: 'error', msg: 'No network is set up on this copy of the app.' }); return null; }
    try {
      const chain = await readPass(id);
      if (chain.state === PassState.None) { setLoad({ s: 'error', msg: `Pass ${id} does not exist on this network.` }); return null; }
      const frag = parseHash().query.get('t');
      let terms: Terms | null = null; let termsError: string | null = null;
      if (!frag) termsError = 'This link does not carry the full terms.';
      else { try { terms = await decodeTerms(frag); } catch (e) { termsError = e instanceof BadTerms ? e.message : 'The terms could not be read.'; } }
      const match = !!terms && same(termsHash(terms), chain.conditionHash);
      const consistent = !!terms && match && same(terms.shopWallet, chain.shop) && terms.warrantyDays === chain.warrantyDays && depositUnits(terms.depositUsdc) === chain.deposit &&
        same(terms.primaryRepairer, chain.primaryRepairer) && same(terms.backupRepairer, chain.backupRepairer) && same(terms.contract, CONFIG.contract) && terms.chainId === CONFIG.chainId;
      const acceptance = chain.accepted ? await findAcceptance(id, chain.startedAt).catch(() => null) : null;
      const [claims, owners, record, now] = await Promise.all([readClaims(id, chain.claimCount), chain.accepted ? readOwners(chain, acceptance).catch(() => []) : Promise.resolve([]), shopRecord(chain.shop).catch(() => null), chainNow()]);
      const ok = { s: 'ok' as const, chain, terms, termsError, match, consistent, claims, owners, record, now };
      setLoad(ok);
      if (chain.accepted) setAccepted(acceptance);
      return ok;
    } catch (e) { setLoad({ s: 'error', msg: `Could not read from the network: ${(e as Error).message}` }); return null; }
  }, [id]);
  useEffect(() => { void refresh(); }, [refresh]);

  const buildData = (l: Extract<Load, { s: 'ok' }>, a: NonNullable<typeof accepted>): AgreementData => ({
    passId: id, terms: l.terms!, fingerprint: l.chain.conditionHash, chainId: CONFIG.ready ? CONFIG.chainId : 0, contract: CONFIG.ready ? CONFIG.contract : '', processor: l.chain.processor, circuitId: l.chain.circuitId,
    shop: l.chain.shop, buyer: a.owner, startedAt: l.chain.startedAt, coverageEnd: l.chain.coverageEnd, agreedAt: a.timestamp, txHash: a.tx,
    verifyUrl: appUrl(`/verify?pass=${id}&fp=${l.chain.conditionHash}`),
  });

  /** A new owner's own copy: the hand-over transaction, the previous owner and the claims history up to that moment. */
  const resaleData = (l: Extract<Load, { s: 'ok' }>): AgreementData | null => {
    const t = [...l.owners].reverse().find((o) => o.kind === 'transferred');
    if (!t || !t.tx || !t.at || !l.terms) return null;
    const at = t.at;
    return { ...buildData(l, { tx: t.tx, owner: t.to, timestamp: at }), resale: { from: t.from!, history: l.claims.filter((c) => c.filedAt <= at) } };
  };

  const download = async (l: Extract<Load, { s: 'ok' }>, a: NonNullable<typeof accepted>, data?: AgreementData) => {
    setPdfBusy(true);
    try {
      const { renderAgreement } = await import('../../pdf/render.ts');
      const blob = await renderAgreement(data ?? buildData(l, a));
      const url = URL.createObjectURL(blob);
      const el = document.createElement('a'); el.href = url; el.download = `gadgetpass-agreement-${id}${data?.resale ? '-new-owner' : ''}.pdf`; document.body.append(el); el.click(); el.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally { setPdfBusy(false); }
  };

  const accept = async (l: Extract<Load, { s: 'ok' }>) => {
    if (!wallet) return;
    if (!chainOk) return setErr('Your wallet is on a different network. Switch to X Layer first.');
    setBusy(true); setErr('');
    try {
      const tx = await acceptPass(wallet.client, id);
      const a = await acceptanceFromTx(tx);
      if (!a) throw new Error('The acceptance was sent but could not be read back.');
      const link = location.href;
      const m = JSON.parse(store.get('gp.links') || '{}'); m[id] = link; store.set('gp.links', JSON.stringify(m));
      setAccepted(a); setJustAccepted(true);
      const next = (await refresh()) ?? l;
      await download(next, a);
    } catch (e) { setErr(friendlyError(e, 'send')); } finally { setBusy(false); }
  };

  if (load.s === 'loading') return <div className="wrap screen"><p className="muted" role="status">Reading pass {id} from the network…</p></div>;
  if (load.s === 'error') return <div className="wrap screen"><div className="notice" role="alert">{load.msg}</div></div>;
  const l = load;
  const myCopy = !!wallet && same(wallet.address, l.chain.owner) && !!accepted && !same(accepted.owner, l.chain.owner) ? resaleData(l) : null;
  const afterHandOver = async () => {
    if (wallet) { const m = JSON.parse(store.get('gp.links') || '{}'); m[id] = location.href; store.set('gp.links', JSON.stringify(m)); }
    const next = await refresh();
    const d = next ? resaleData(next) : null;
    if (next && d && accepted) await download(next, accepted, d);
  };
  const canAccept = l.chain.state === PassState.Pending && !l.chain.accepted && l.chain.funded && !!l.terms && l.consistent;

  return (
    <div className="wrap screen">
      {l.termsError && (
        <Reveal className="warn" index={0}><b>The full terms are missing.</b> {l.termsError} Only the basic facts recorded permanently for this pass are shown below. Ask the shop for the original QR code or link before accepting.</Reveal>
      )}
      {l.terms && !l.match && (
        <Reveal className="warn" index={0} ><b>Do not accept. These terms do not match the record.</b> The terms in this link have been changed or belong to a different pass. The fingerprint recorded permanently for this pass is different from the fingerprint of the terms shown here, so accepting is switched off.</Reveal>
      )}
      {l.terms && l.match && !l.consistent && (
        <Reveal className="warn" index={0}><b>Do not accept.</b> The terms agree with their fingerprint but not with the pass record (shop, deposit, length or repairers differ). Accepting is switched off.</Reveal>
      )}
      {l.terms && l.consistent && <Reveal className="notice" index={0}>The full terms in this link match the fingerprint recorded permanently for this pass. Nothing has been changed.</Reveal>}

      {l.terms ? <PassSheet terms={l.terms} chain={l.chain} id={id} /> : <ChainOnly chain={l.chain} id={id} />}

      <Reveal className="panel" index={1}>
        {accepted ? (
          <>
            <h2 className="a-h">Agreement</h2>
            {justAccepted && <p><b>Accepted.</b> Your agreement has been downloaded. If it did not start, use the button below.</p>}
            <p>Accepted by <code>{short(accepted.owner)}</code> on {dayTime(accepted.timestamp)}.</p>
            <p className="muted">Acceptance record <code>{short(accepted.tx)}</code></p>
            <div className="a-actions">
              {l.terms && l.consistent && <button className="pill" type="button" disabled={pdfBusy} onClick={() => download(l, accepted)}>{pdfBusy ? 'Preparing…' : 'Download the agreement (PDF)'}</button>}
              {myCopy && l.consistent && <button className="pill" type="button" data-testid="download-new-owner" disabled={pdfBusy} onClick={() => download(l, accepted, myCopy)}>{pdfBusy ? 'Preparing…' : 'Download your own copy (PDF)'}</button>}
              <a className="pill" href={`#/verify?pass=${id}&fp=${l.chain.conditionHash}`}>Check this agreement</a>
            </div>
          </>
        ) : (
          <>
            <h2 className="a-h">Accept and sign</h2>
            <p>Accepting is recorded permanently and signed from your digital wallet (an app that proves who you are). It starts the warranty. You put no money down: only the shop has paid a deposit. Your wallet may charge a small network fee. {canAccept ? '' : l.chain.funded ? '' : 'The shop has not locked the deposit yet.'}</p>
            {!wallet ? (
              found.settled && found.wallets.length === 0 && isPhone() ? (
                <div className="phonewallet" data-testid="phone-no-wallet">
                  <p><b>This browser has no wallet.</b> You can read everything above without one. To accept, open this page inside a wallet app that has a built-in browser:</p>
                  <div className="a-actions">
                    <a className="pill" href={okxMobileLink(location.href)} data-testid="open-in-okx">Open in OKX Wallet</a>
                    <a className="pill" href={metamaskMobileLink(location.href)} data-testid="open-in-metamask">Open in MetaMask</a>
                  </div>
                  <p className="muted">Don't have one yet? Install the app first, then scan the QR code again or tap the button.</p>
                </div>
              ) : (
                <div className="a-actions"><button className="pill" type="button" data-testid="connect-to-accept" onClick={openModal}>Connect wallet</button></div>
              )
            ) : (
              <>
                <p className="muted">Connected: {wallet.name} <code>{short(wallet.address)}</code> <button className="linkbtn" type="button" onClick={disconnect}>Disconnect</button></p>
                {!chainOk && <div className="notice" role="alert" data-testid="wrong-network-pass">Your wallet is on a different network. <button type="button" className="linkbtn" onClick={switchNetwork}>Switch to X Layer</button></div>}
                <div><Pill disabled={!canAccept || busy || !chainOk} onClick={() => accept(l)}>{busy ? 'Waiting for your wallet…' : 'Accept and sign'}</Pill></div>
              </>
            )}
            {err && <div className="notice" role="alert">{err}</div>}
          </>
        )}
      </Reveal>
      <Activity id={id} chain={l.chain} terms={l.terms} claims={l.claims} owners={l.owners} record={l.record} now={l.now} onChanged={async () => { await refresh(); }} onAccepted={afterHandOver} />
      <ShopRecordPanel record={l.record} shop={l.chain.shop} />
      <p className="muted a-fine">A record of the agreed terms. Not a legal warranty or insurance. Fingerprint <code>{short(l.chain.conditionHash)}</code>.</p>
    </div>
  );
}

function ChainOnly({ chain, id }: { chain: PassView; id: number }) {
  return (
    <section className="panel">
      <p className="screen__eyebrow">Pass {id}</p>
      <h2 className="a-h">What is recorded permanently</h2>
      <dl className="pv__list">
        <div className="pv__row"><dt>Shop's digital ID</dt><dd><code>{short(chain.shop)}</code></dd></div>
        <div className="pv__row"><dt>Warranty length</dt><dd>{chain.warrantyDays} days</dd></div>
        <div className="pv__row"><dt>Deposit</dt><dd>{(Number(chain.deposit) / 1e6).toString()} USDC</dd></div>
        <div className="pv__row"><dt>Status</dt><dd>{chain.accepted ? 'Accepted' : 'Waiting for the buyer'}</dd></div>
      </dl>
    </section>
  );
}
