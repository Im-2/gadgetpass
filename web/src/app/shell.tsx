import type { ReactNode } from 'react';
import { CONFIG } from '../config.ts';
import { ROLE_LABEL, type Role } from '../chain/client.ts';
import { Link } from './router.tsx';
import { short, useWallet } from './wallet.tsx';

const NAV: Record<Role, { to: string; label: string }[]> = {
  shop: [{ to: '/shop', label: 'My passes' }, { to: '/shop/new', label: 'Register a gadget' }],
  buyer: [{ to: '/buyer', label: 'My gadgets' }],
  repairer: [{ to: '/repairer', label: 'Passes' }],
};

/** Header for signed-in work: role switcher, wallet and network, and simple navigation for the chosen role. */
export function AppHeader({ path, onRole }: { path: string; onRole: (r: Role) => void }) {
  const { role, wallet, useBrowserWallet, useTestWallet, error } = useWallet();
  const hasBrowserWallet = typeof window !== 'undefined' && 'ethereum' in window;
  return (
    <header className="appbar">
      <div className="wrap appbar__inner">
        <a className="nav__brand" href="./" aria-label="GadgetPass, back to the home page">GadgetPass</a>
        <div className="seg seg--role" role="radiogroup" aria-label="Who are you acting as">
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <label key={r} className={role === r ? 'is-on' : ''}>
              <input type="radio" name="role" checked={role === r} onChange={() => onRole(r)} />{ROLE_LABEL[r]}
            </label>
          ))}
        </div>
        <div className="appbar__wallet">
          <span className="net" title={CONFIG.ready ? `Chain ${CONFIG.chainId}` : ''}><i className={`dot dot--${CONFIG.ready ? 2 : 4}`} aria-hidden="true" />{CONFIG.ready ? CONFIG.networkName : 'No network'}</span>
          {wallet ? <span className="walletchip" data-testid="wallet">{wallet.kind === 'test' ? 'Test wallet' : 'Wallet'} <code>{short(wallet.address)}</code></span> : <span className="walletchip">Not connected</span>}
          {hasBrowserWallet && (wallet?.kind === 'browser' ? <button type="button" className="linkbtn" onClick={useTestWallet}>Use test wallet</button> : <button type="button" className="linkbtn" onClick={useBrowserWallet}>Connect browser wallet</button>)}
        </div>
      </div>
      <nav className="wrap appbar__nav" aria-label="App">
        {NAV[role].map((n) => <Link key={n.to} to={n.to} aria-current={path === n.to ? 'page' : undefined}>{n.label}</Link>)}
        <a href="#/verify" className="appbar__out">Verify a gadget</a>
      </nav>
      {error && <div className="wrap"><div className="notice" role="alert">{error}</div></div>}
    </header>
  );
}

/** Minimal header for the public pass page (the QR target): wordmark only. */
export function PublicHeader() {
  return (
    <header className="appbar appbar--min">
      <div className="wrap appbar__inner"><a className="nav__brand" href="./" aria-label="GadgetPass, home">GadgetPass</a><a className="appbar__out" href="./">What is GadgetPass?</a></div>
    </header>
  );
}

export function MockBar({ children }: { children: ReactNode }) { return <p className="mockbar">{children}</p>; }
