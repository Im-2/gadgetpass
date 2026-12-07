import { useEffect, useRef, type ReactNode } from 'react';
import { LIVE } from '../config.ts';

const Arrow = () => (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <path d="M2.5 9.5 9.5 2.5M3.5 2.5h6v6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Pill({ children, href, small, disabled, onClick, type }: { children: ReactNode; href?: string; small?: boolean; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit' }) {
  const cls = `pill${small ? ' pill--small' : ''}`;
  if (href) {
    return (
      <a className={cls} href={href}>
        {children}
        <Arrow />
      </a>
    );
  }
  return (
    <button className={cls} type={type ?? 'button'} aria-disabled={disabled || undefined} onClick={disabled ? undefined : onClick}>
      {children}
      <Arrow />
    </button>
  );
}

/** Eases its content in with the same shared transition as the landing page. Used for page, card and result states. */
export function Reveal({ children, as: Tag = 'div', index = 0, className }: { children: ReactNode; as?: 'div' | 'section' | 'article'; index?: number; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return void el.classList.add('is-in');
    const id = requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-in')));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <Tag ref={ref as never} className={className} data-reveal="up" style={{ ['--i' as string]: index }}>
      {children}
    </Tag>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer__inner">
        <ul className="footer__links" aria-label="Footer">
          <li><a href="./#problem">About</a></li>
          <li><a href="app.html#/">Open app</a></li>
        </ul>
        <div className="footer__mid">
          <p className="footer__note">{LIVE ? 'GadgetPass is in development and has not been audited. It runs on X Layer with real USDC: use small amounts.' : 'GadgetPass is in development. The app is not live yet and works only in the demo: nothing here is real money.'}</p>
        </div>
        <ul className="footer__links" aria-label="More">
          <li><a href="app.html#/docs">Docs</a></li>
          <li><a href="app.html#/privacy">Privacy</a></li>
          <li><a href="https://x.com/Nuelcrypt" target="_blank" rel="noopener noreferrer">X<span className="sr-only"> (opens in a new tab)</span></a></li>
          <li><a href="https://github.com/Im-2/gadgetpass" target="_blank" rel="noopener noreferrer">GitHub<span className="sr-only"> (opens in a new tab)</span></a></li>
        </ul>
      </div>
    </footer>
  );
}
