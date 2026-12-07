import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { passesFor, type PassView } from '../../chain/client.ts';
import { CONFIG } from '../../config.ts';
import { Pill, Reveal } from '../ui.tsx';
import { navigate } from '../router.tsx';
import { STATE_TEXT, day } from '../passview.tsx';
import { savedLink } from './shop.tsx';
import { NeedWallet } from '../NeedWallet.tsx';
import { useWallet } from '../wallet.tsx';
import { useClaimInfo } from '../claims.tsx';

function Mine({ as, eyebrow, title, empty, note, extra }: { as: 'owner' | 'repairer'; eyebrow: string; title: string; empty: string; note: string; extra?: ReactNode }) {
  const { wallet } = useWallet();
  const [list, setList] = useState<PassView[] | null>(null);
  const [err, setErr] = useState('');
  const info = useClaimInfo(list, wallet?.address);
  useEffect(() => {
    if (!wallet || !CONFIG.ready) return;
    setList(null);
    passesFor(wallet.address, as).then(setList).catch((e) => setErr(e.message));
  }, [wallet?.address, as]);
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">{eyebrow}</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">{title}</h1></Reveal>
      {extra}
      {!wallet && <NeedWallet why="Your passes are found by your wallet. Connect it to see them." />}
      <Reveal index={3} className="panel">
        {err && <div className="notice" role="alert">{err}</div>}
        {!list ? <p className="muted">{err ? '' : 'Loading…'}</p> : list.length === 0 ? <p className="muted">{empty}</p> : (
          <ul className="a-list">
            {[...list].sort((x, y) => Number(info[y.id]?.needsMe ?? false) - Number(info[x.id]?.needsMe ?? false)).map((p) => (
              <li key={p.id} data-testid={`row-${p.id}`}>
                <a href={savedLink(p.id) ?? `#/p/${p.id}`}><b>Pass {p.id}</b></a>
                <span>{STATE_TEXT[p.state]}</span>
                {info[p.id] && <span data-testid={`row-claim-${p.id}`}>{info[p.id]!.needsMe && <b className="tag tag--chain">Needs you</b>} {info[p.id]!.headline}</span>}
                <span className="muted">{p.startedAt ? `until ${day(p.coverageEnd - 1)}` : 'not started'}</span>
              </li>
            ))}
          </ul>
        )}
      </Reveal>
      <Reveal index={3} className="notice">{note}</Reveal>
    </div>
  );
}

/** Open a pass by number or by pasting its link. (Scanning with a phone's camera app opens the same link.) */
function OpenPass() {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  const go = (e: FormEvent) => {
    e.preventDefault();
    const t = v.trim();
    const link = t.match(/#(\/p\/\d+(?:\?.*)?)$/);
    if (link) return navigate(link[1]!);
    if (/^\d+$/.test(t) && Number(t) > 0) return navigate(`/p/${t}`);
    setErr('Enter the pass number (for example 12) or paste the full link from the QR code.');
  };
  return (
    <Reveal index={2} className="panel">
      <h2 className="a-h">Open a pass</h2>
      <p>Scan the QR code on the receipt with your phone's camera: it opens the pass page. Or enter the pass number, or paste the link, here.</p>
      <form onSubmit={go} className="fields" style={{ gridTemplateColumns: '1fr' }}>
        <label className="field">Pass number or link<input value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} placeholder="12" required /></label>
        {err && <div className="notice" role="alert">{err}</div>}
        <div><Pill type="submit">Open</Pill></div>
      </form>
      <p className="muted">A pass number alone shows only the basic facts. The full terms are inside the link the shop gives you.</p>
    </Reveal>
  );
}

export const BuyerHome = () => <Mine extra={<OpenPass />} as="owner" eyebrow="Buyer" title="Your gadgets" empty="You have not accepted a pass with this wallet yet. Scan the QR code the shop gave you." note="To report a fault, open the pass from this list and use Report a fault. To hand the pass to a new owner, use Hand this pass to a new owner on the same page." />;
export const RepairerHome = () => <Mine as="repairer" eyebrow="Repairer" title="Passes you are named on" empty="No pass names this wallet as a repairer." note="Passes marked Needs you are waiting for your report. Open one to inspect the gadget and send your findings. If you have the pass link, open it so the faults listed at sale are shown." />;
