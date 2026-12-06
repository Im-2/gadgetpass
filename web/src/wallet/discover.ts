// EIP-6963 wallet discovery: every installed wallet announces itself with a name, an icon and a provider.
// Runs entirely in the browser; no network request is made.
import { useSyncExternalStore } from 'react';

export interface Eip1193 {
  request(a: { method: string; params?: unknown[] | object }): Promise<unknown>;
  on?(event: string, fn: (...a: never[]) => void): void;
  removeListener?(event: string, fn: (...a: never[]) => void): void;
}
export interface DiscoveredWallet { uuid: string; name: string; icon: string; rdns: string; provider: Eip1193 }

let wallets: DiscoveredWallet[] = [];
let settled = false;
let started = false;
const listeners = new Set<() => void>();
const emit = () => { snapshot = { wallets, settled }; listeners.forEach((l) => l()); };
let snapshot = { wallets, settled };

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('eip6963:announceProvider', ((e: CustomEvent<{ info: Omit<DiscoveredWallet, 'provider'>; provider: Eip1193 }>) => {
    const { info, provider } = e.detail ?? ({} as never);
    if (!info?.uuid || !provider || wallets.some((w) => w.uuid === info.uuid)) return;
    wallets = [...wallets, { ...info, provider }];
    emit();
  }) as EventListener);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  // Wallets announce within a moment. After that, a lone legacy window.ethereum (an old wallet that does not announce) is listed too.
  setTimeout(() => {
    const legacy = (window as unknown as { ethereum?: Eip1193 }).ethereum;
    if (legacy && wallets.length === 0) wallets = [{ uuid: 'legacy', name: 'Browser wallet', icon: '', rdns: 'legacy', provider: legacy }];
    settled = true;
    emit();
  }, 600);
}

export function useDiscoveredWallets() {
  return useSyncExternalStore(
    (cb) => { start(); listeners.add(cb); return () => listeners.delete(cb); },
    () => snapshot,
    () => snapshot,
  );
}
/** Start discovering as early as possible (before the modal is opened), so a silent reconnect can find the wallet. */
export const startDiscovery = start;
