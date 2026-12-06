import { useEffect, useRef, type ReactNode } from 'react';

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

export function Nav({ current }: { current?: 'verify' | 'shop' }) {
  return (
    <header className="nav is-stuck">
      <div className="nav__glass" aria-hidden="true" />
      <div className="wrap nav__inner">
        <a className="nav__brand" href="/" aria-label="GadgetPass, home">GadgetPass</a>
        <nav aria-label="Main" style={{ display: 'contents' }}>
          <ul className="nav__links">
            <li><a href="/#how-it-works">How it works</a></li>
            <li><a href="/#gadgets">Gadgets</a></li>
            <li><a href="/#warranty">Warranty</a></li>
            <li><a href="/app/shop" aria-current={current === 'shop' ? 'page' : undefined}>Shops</a></li>
            <li><a href="/#faq">Support</a></li>
          </ul>
        </nav>
        <a className="pill pill--small nav__action" href="/verify" aria-current={current === 'verify' ? 'page' : undefined}>
          Verify
          <Arrow />
        </a>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer__inner">
        <ul className="footer__links" aria-label="Footer">
          <li><a href="/#problem">About</a></li>
          <li><span className="soon" title="Coming soon">Docs</span></li>
          <li><span className="soon" title="Coming soon">Contact</span></li>
        </ul>
        <div className="footer__mid">
          <p className="footer__note">GadgetPass is in development. It runs on a private test copy of the network only: nothing here is real money.</p>
        </div>
        <ul className="footer__links" aria-label="Legal">
          <li><span className="soon" title="Coming soon">Privacy</span></li>
          <li><span className="soon" title="Coming soon">Terms</span></li>
        </ul>
      </div>
    </footer>
  );
}
