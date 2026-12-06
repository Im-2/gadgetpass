import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createWalletClient, custom, getAddress, type Address, type WalletClient } from 'viem';
import { CONFIG, LOCAL_FORK } from '../config.ts';
import { chainDef, type Role } from '../chain/client.ts';
import { friendlyError } from '../wallet/errors.ts';
import { startDiscovery, useDiscoveredWallets, type DiscoveredWallet, type Eip1193 } from '../wallet/discover.ts';
import { store } from './store.ts';
import { ConnectModal } from './ConnectModal.tsx';

export interface Wallet { kind: 'test' | 'browser'; id: string; name: string; icon?: string; address: Address; client: WalletClient }

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

interface Ctx {
  hasChosenRole: boolean; role: Role; setRole(r: Role): void;
  wallet: Wallet | null; /** The chain id the wallet reports. Always the app's chain for test wallets. */ walletChainId: number | null;
  chainOk: boolean; connecting: boolean; error: string | null; clearError(): void;
  modalOpen: boolean; openModal(): void; closeModal(): void;
  connectBrowser(w: DiscoveredWallet): Promise<void>; connectTest(id: string): Promise<void>;
  disconnect(): void; switchNetwork(): Promise<void>;
}
const WalletCtx = createContext<Ctx | null>(null);
export const useWallet = () => useContext(WalletCtx)!;

const session = {
  get: () => { try { return sessionStorage.getItem('gp.wallet'); } catch { return null; } },
  set: (v: string | null) => { try { v === null ? sessionStorage.removeItem('gp.wallet') : sessionStorage.setItem('gp.wallet', v); } catch { /* storage refused: nothing to remember */ } },
};

const hexChain = (id: number) => '0x' + id.toString(16);
const parseChain = (v: unknown) => (typeof v === 'string' ? Number.parseInt(v, 16) : Number(v));

export function WalletProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState<Role | null>(() => (store.get('gp.role') as Role | null) || null);
  const role: Role = chosen ?? 'shop';
  const setRole = useCallback((r: Role) => { store.set('gp.role', r); setChosen(r); }, []);

  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const provRef = useRef<{ provider: Eip1193; off: () => void } | null>(null);
  const discovered = useDiscoveredWallets();

  const detach = () => { provRef.current?.off(); provRef.current = null; };
  const disconnect = useCallback(() => { detach(); setWallet(null); setWalletChainId(null); session.set(null); }, []);

  /** Connect an injected wallet. `silent` reuses an existing permission (eth_accounts) and never opens a wallet popup. */
  const connectBrowser = useCallback(async (w: DiscoveredWallet, silent = false) => {
    const cfg = CONFIG;
    if (!cfg.ready) return;
    setConnecting(true); setError(null);
    try {
      const accounts = (await w.provider.request({ method: silent ? 'eth_accounts' : 'eth_requestAccounts' })) as string[];
      if (!accounts?.length) { if (!silent) throw Object.assign(new Error('no accounts'), { code: 4001 }); return; }
      const chainId = parseChain(await w.provider.request({ method: 'eth_chainId' }));
      detach();
      const build = (addr: string): Wallet => ({
        kind: 'browser', id: w.rdns, name: w.name, icon: w.icon, address: getAddress(addr),
        client: createWalletClient({ account: getAddress(addr), chain: chainDef(cfg), transport: custom(w.provider) }),
      });
      setWallet(build(accounts[0]!)); setWalletChainId(chainId);
      const onAccounts = (...a: unknown[]) => { const list = a[0] as string[]; if (!list?.length) disconnect(); else setWallet(build(list[0]!)); };
      const onChain = (...a: unknown[]) => setWalletChainId(parseChain(a[0]));
      const onDisc = () => disconnect();
      w.provider.on?.('accountsChanged', onAccounts as never); w.provider.on?.('chainChanged', onChain as never); w.provider.on?.('disconnect', onDisc as never);
      provRef.current = { provider: w.provider, off: () => { w.provider.removeListener?.('accountsChanged', onAccounts as never); w.provider.removeListener?.('chainChanged', onChain as never); w.provider.removeListener?.('disconnect', onDisc as never); } };
      session.set(JSON.stringify({ kind: 'browser', id: w.rdns }));
      setModalOpen(false);
    } catch (e) { if (!silent) setError(friendlyError(e, 'connect')); } finally { setConnecting(false); }
  }, [disconnect]);

  const connectTest = useCallback(async (id: string) => {
    if (!LOCAL_FORK || !CONFIG.ready) return;
    setConnecting(true); setError(null);
    try {
      const m = await import('../wallet/testWallet.ts'); // only exists in the local-fork build
      const t = m.TEST_WALLETS.find((x) => x.id === id)!;
      detach();
      setWallet({ kind: 'test', id, name: `Test wallet · ${t.label}`, address: m.testAddress(t.id), client: m.testClient(t.id) });
      setWalletChainId(CONFIG.chainId);
      session.set(JSON.stringify({ kind: 'test', id }));
      setModalOpen(false);
    } catch (e) { setError(friendlyError(e, 'connect')); } finally { setConnecting(false); }
  }, []);

  // Remember the last-used wallet for this browser session, and reconnect quietly (no popup) when the page is reopened.
  useEffect(() => { startDiscovery(); }, []);
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    const saved = session.get();
    if (!saved) { restored.current = true; return; }
    const s = JSON.parse(saved) as { kind: string; id: string };
    if (s.kind === 'test') { restored.current = true; void connectTest(s.id); return; }
    const found = discovered.wallets.find((w) => w.rdns === s.id);
    if (found) { restored.current = true; void connectBrowser(found, true); }
    else if (discovered.settled) { restored.current = true; session.set(null); }
  }, [discovered, connectBrowser, connectTest]);
  useEffect(() => () => detach(), []);

  const switchNetwork = useCallback(async () => {
    const p = provRef.current?.provider;
    if (!p || !CONFIG.ready) return;
    setError(null);
    try {
      await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexChain(CONFIG.chainId) }] });
    } catch (e) {
      const code = (e as { code?: number }).code;
      if (code === 4902 || code === -32603 || /unrecognized|not added|unknown chain/i.test((e as Error).message ?? '')) {
        try {
          await p.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hexChain(CONFIG.chainId), chainName: CONFIG.networkName, nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: [CONFIG.rpc] }] });
        } catch (e2) { setError(friendlyError(e2, 'switch')); return; }
      } else { setError(friendlyError(e, 'switch')); return; }
    }
    try { setWalletChainId(parseChain(await p.request({ method: 'eth_chainId' }))); } catch { /* the chainChanged event will update it */ }
  }, []);

  const value = useMemo<Ctx>(() => ({
    hasChosenRole: chosen !== null, role, setRole, wallet, walletChainId,
    chainOk: !!wallet && (wallet.kind === 'test' || (CONFIG.ready && walletChainId === CONFIG.chainId)),
    connecting, error, clearError: () => setError(null), modalOpen, openModal: () => { setError(null); setModalOpen(true); }, closeModal: () => setModalOpen(false),
    connectBrowser: (w) => connectBrowser(w), connectTest, disconnect, switchNetwork,
  }), [chosen, role, setRole, wallet, walletChainId, connecting, error, modalOpen, connectBrowser, connectTest, disconnect, switchNetwork]);

  return <WalletCtx.Provider value={value}>{children}<ConnectModal /></WalletCtx.Provider>;
}
