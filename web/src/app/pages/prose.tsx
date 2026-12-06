import type { ReactNode } from 'react';
import { Reveal } from '../ui.tsx';

export type Section = { id: string; title: string; body: ReactNode };

/** Page links use the "#" for routing, so contents links scroll in code instead of using fragments. */
function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

/** A long reading page: title, short intro, contents, numbered sections. */
export function Prose({ eyebrow, title, lead, sections }: { eyebrow: string; title: string; lead: ReactNode; sections: Section[] }) {
  return (
    <div className="wrap screen prose">
      <Reveal index={0}><p className="screen__eyebrow">{eyebrow}</p></Reveal>
      <Reveal index={1}><h1 className="screen__title">{title}</h1></Reveal>
      <Reveal index={2}><div className="screen__lead">{lead}</div></Reveal>
      <Reveal index={3}>
        <nav className="prose__toc" aria-label="On this page">
          <ol>
            {sections.map((s) => (
              <li key={s.id}><button type="button" className="linkbtn" onClick={() => jump(s.id)}>{s.title}</button></li>
            ))}
          </ol>
        </nav>
      </Reveal>
      {sections.map((s) => (
        <Reveal key={s.id} as="section" index={4} className="prose__sec">
          <h2 id={s.id} tabIndex={-1}>{s.title}</h2>
          {s.body}
        </Reveal>
      ))}
    </div>
  );
}
