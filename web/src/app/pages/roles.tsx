import { useEffect, useState } from 'react';
import { passesFor, type PassView } from '../../chain/client.ts';
import { CONFIG } from '../../config.ts';
import { Reveal } from '../ui.tsx';
import { STATE_TEXT, day } from '../passview.tsx';
import { savedLink } from './shop.tsx';
import { useWallet } from '../wallet.tsx';

function Mine({ as, eyebrow, title, empty, note }: { as: 'owner' | 'repairer'; eyebrow: string; title: string; empty: string; note: string }) {
  const { wallet } = useWallet();
  const [list, setList] = useState<PassView[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!wallet || !CONFIG.ready) return;
    setList(null);
    passesFor(wallet.address, as).then(setList).catch((e) => setErr(e.message));
  }, [wallet?.address, as]);
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">{eyebrow}</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">{title}</h1></Reveal>
      <Reveal index={2} className="panel">
        {err && <div className="notice" role="alert">{err}</div>}
        {!list ? <p className="muted">{err ? '' : 'Loading…'}</p> : list.length === 0 ? <p className="muted">{empty}</p> : (
          <ul className="a-list">
            {list.map((p) => (
              <li key={p.id}>
                <a href={savedLink(p.id) ?? `/p/${p.id}`}><b>Pass {p.id}</b></a>
                <span>{STATE_TEXT[p.state]}</span>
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

export const BuyerHome = () => <Mine as="owner" eyebrow="Buyer" title="Your gadgets" empty="You have not accepted a pass with this wallet yet. Scan the QR code the shop gave you." note="Filing a claim from the app is the next piece of work and is not built yet." />;
export const RepairerHome = () => <Mine as="repairer" eyebrow="Repairer" title="Passes you are named on" empty="No pass names this wallet as a repairer." note="Reviewing and submitting findings from the app is the next piece of work and is not built yet." />;
