import { useEffect, useRef } from 'react';
import { LOCAL_FORK } from '../config.ts';
import { useDiscoveredWallets } from '../wallet/discover.ts';
import { INSTALL } from '../wallet/links.ts';
import { useWallet } from './wallet.tsx';

const TEST = [
  { id: 'shop', label: 'Shop' },
  { id: 'buyer', label: 'Buyer' },
  { id: 'repairer', label: 'Repairer (first choice)' },
  { id: 'repairer2', label: 'Repairer (back-up)' },
  { id: 'buyer2', label: 'New owner (resale)' },
];

/** One dialog listing every wallet this browser has (EIP-6963), plus the local test wallets in the fork build only. */
export function ConnectModal() {
  const { modalOpen, closeModal, connectBrowser, connectTest, connecting, error } = useWallet();
  const { wallets, settled } = useDiscoveredWallets();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!modalOpen) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button, a')?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
        if (!f.length) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('keydown', k); prev?.focus(); };
  }, [modalOpen, closeModal]);
  if (!modalOpen) return null;
  return (
    <div className="modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
      <div className="modal__card" role="dialog" aria-modal="true" aria-labelledby="cm-title" ref={ref}>
        <header className="modal__head">
          <h2 id="cm-title">Connect a wallet</h2>
          <button type="button" className="modal__close" onClick={closeModal} aria-label="Close">×</button>
        </header>
        <p className="muted">A wallet is an app that proves who you are. GadgetPass never sees your keys and never asks for them.</p>
        {wallets.length > 0 ? (
          <ul className="wlist" aria-label="Wallets found in this browser">
            {wallets.map((w) => (
              <li key={w.uuid}>
                <button type="button" className="wopt" disabled={connecting} data-testid={`wallet-${w.rdns}`} onClick={() => connectBrowser(w)}>
                  {w.icon ? <img src={w.icon} alt="" width={32} height={32} /> : <span className="wopt__ph" aria-hidden="true" />}
                  <span>{w.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : settled ? (
          <div className="notice" data-testid="no-wallets">
            <b>No wallet found in this browser.</b> Install one, then reload this page.
            <div className="a-actions" style={{ marginTop: 10 }}>
              <a className="pill pill--small" href={INSTALL.metamask} target="_blank" rel="noopener noreferrer">Get MetaMask</a>
              <a className="pill pill--small" href={INSTALL.okx} target="_blank" rel="noopener noreferrer">Get OKX Wallet</a>
            </div>
          </div>
        ) : <p className="muted" role="status">Looking for wallets…</p>}
        {LOCAL_FORK && (
          <>
            <h3 className="a-h2">Local test copy only (mock)</h3>
            <p className="muted">These sign with throwaway wallets on this computer's test copy. They are not in the public build. A real wallet would use the real network, so use these here.</p>
            <ul className="wlist">
              {TEST.map((t) => (
                <li key={t.id}><button type="button" className="wopt" disabled={connecting} data-testid={`wallet-test-${t.id}`} onClick={() => connectTest(t.id)}><span className="wopt__ph" aria-hidden="true" /><span>Test wallet · {t.label}</span></button></li>
              ))}
            </ul>
          </>
        )}
        {error && <div className="notice" role="alert" data-testid="connect-error">{error}</div>}
        <p className="muted modal__fine">Phone wallets via WalletConnect are not available yet.</p>
      </div>
    </div>
  );
}
