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
  const { role, wallet, chainOk, openModal, disconnect, switchNetwork, error, clearError } = useWallet();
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
          <span className="net" title={CONFIG.ready ? `Chain ${CONFIG.chainId}` : ''}><i className={`dot dot--${CONFIG.ready ? 2 : 4}`} aria-hidden="true" />{CONFIG.ready ? CONFIG.networkName : 'Not live yet · demo only'}</span>
          {!CONFIG.ready ? null : wallet ? (
            <>
              <span className="walletchip" data-testid="wallet">{wallet.icon && <img src={wallet.icon} alt="" />}{wallet.name} <code>{short(wallet.address)}</code></span>
              <button type="button" className="linkbtn" data-testid="disconnect" onClick={disconnect}>Disconnect</button>
            </>
          ) : (
            <button type="button" className="pill pill--small" data-testid="connect-button" onClick={openModal}>Connect wallet</button>
          )}
        </div>
      </div>
      <nav className="wrap appbar__nav" aria-label="App">
        {NAV[role].map((n) => <Link key={n.to} to={n.to} aria-current={path === n.to ? 'page' : undefined}>{n.label}</Link>)}
        <a href="#/verify" className="appbar__out" aria-current={path === '/verify' ? 'page' : undefined}>Check a pass</a>
      </nav>
      {wallet && !chainOk && (
        <div className="netbar" role="alert" data-testid="wrong-network">
          <div className="wrap netbar__inner">
            <span>Your wallet is on a different network. GadgetPass runs on {CONFIG.ready ? CONFIG.networkName : 'X Layer'}.</span>
            <button type="button" className="pill pill--small" onClick={switchNetwork}>Switch to X Layer</button>
          </div>
        </div>
      )}
      {error && <div className="wrap"><div className="notice" role="alert">{error} <button type="button" className="linkbtn" onClick={clearError}>Dismiss</button></div></div>}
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
