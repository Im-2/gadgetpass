import { Pill, Reveal } from '../ui.tsx';
import type { Role } from '../../chain/client.ts';

const CHOICES: { role: Role; title: string; text: string }[] = [
  { role: 'shop', title: 'Shop', text: 'I sell used gadgets. I want to give each one a warranty the buyer can check.' },
  { role: 'buyer', title: 'Buyer', text: 'I bought, or I am about to buy, a used gadget. I want to read its terms and keep the proof.' },
  { role: 'repairer', title: 'Repairer', text: 'A shop named me to inspect faults. I want to see the passes I am named on.' },
];

/** First screen of the app when no role has been chosen yet. The choice is remembered; the header switcher changes it. */
export function RoleChoice({ onPick }: { onPick: (r: Role) => void }) {
  return (
    <div className="wrap screen">
      <Reveal index={0}><p className="screen__eyebrow">Open app</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">Who are you today?</h1></Reveal>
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
