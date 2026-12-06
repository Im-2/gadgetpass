import { Pill, Reveal } from '../ui.tsx';
import type { Role } from '../../chain/client.ts';
import { CONFIG } from '../../config.ts';

const CHOICES: { role: Role; title: string; text: string }[] = [
  { role: 'shop', title: 'Shop', text: 'I sell used gadgets. I want to give each one a warranty the buyer can check.' },
  { role: 'buyer', title: 'Buyer', text: 'I bought, or I am about to buy, a used gadget. I want to read its terms and keep the proof.' },
  { role: 'repairer', title: 'Repairer', text: 'A shop named me to inspect faults. I want to see the passes I am named on.' },
];

/** First screen of the app when no role has been chosen yet. The choice is remembered; the header switcher changes it. */
/** Shown on every app page of a build that has no network set up (today: the public copy). */
export function NotLive({ what }: { what?: string }) {
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">{what ?? 'Open app'}</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">The app is not live yet</h1></Reveal>
      <Reveal index={2} className="notice" >
        GadgetPass is not on the main network yet, so nothing can be recorded or checked here, and no wallet can be connected. The full flow has so far been run only in a demo, on a private test copy of the network. Nothing on this page is real money.
      </Reveal>
      <Reveal index={3}>
        <p className="screen__lead">You can read how it will work in the <a href="#/docs">Docs</a>, see what it does with your data in <a href="#/privacy">Privacy</a>, or go back to the <a href="./">home page</a>.</p>
      </Reveal>
    </div>
  );
}

export function RoleChoice({ onPick }: { onPick: (r: Role) => void }) {
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Open app</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Who are you today?</h1></Reveal>
      {!CONFIG.ready && <Reveal index={2} className="notice">The app is not live yet. It works only in the demo, so these choices lead to a short explanation, not to wallet actions.</Reveal>}
      <Reveal index={2}><p className="screen__lead">Pick one. We will remember it, and you can change it any time from the top of the page.</p></Reveal>
      <div className="start">
        {CHOICES.map((c, i) => (
          <Reveal key={c.role} index={3 + i} className="start__card">
            <h2>{c.title}</h2>
            <p>{c.text}</p>
            <div><Pill onClick={() => onPick(c.role)}>Continue as {c.title.toLowerCase()}</Pill></div>
          </Reveal>
        ))}
      </div>
      <Reveal index={6} className="start__check">
        <div>
          <h2>Just checking a gadget?</h2>
          <p>Look up a pass or check that an agreement is genuine. No role needed.</p>
        </div>
        <Pill href="#/verify">Check a pass</Pill>
      </Reveal>
    </div>
  );
}
