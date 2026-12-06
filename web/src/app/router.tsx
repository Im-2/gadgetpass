// Hash routing: "app.html#/shop/new". Nothing here needs the host to know any route.
import { useEffect, useState, type AnchorHTMLAttributes } from 'react';

export function parseHash(): { path: string; query: URLSearchParams } {
  const h = location.hash.replace(/^#/, '');
  const i = h.indexOf('?');
  const raw = i < 0 ? h : h.slice(0, i);
  return { path: raw.replace(/\/$/, '') || '/', query: new URLSearchParams(i < 0 ? '' : h.slice(i + 1)) };
}

export function navigate(to: string) {
  location.hash = to;
}

export function usePath(): string {
  const [p, setP] = useState(() => parseHash().path);
  useEffect(() => {
    const f = () => { setP(parseHash().path); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return p;
}

/** A plain link to another app page. */
export function Link({ to, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={`#${to}`} {...rest} />;
}
