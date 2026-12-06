import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Address, WalletClient } from 'viem';
import { CONFIG } from '../config.ts';
import { store } from './store.ts';
import { injectedWalletClient, testAccount, testWalletClient, TEST_WALLET_INDEX, type Role } from '../chain/client.ts';

export interface Wallet { kind: 'test' | 'browser'; address: Address; client: WalletClient }

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Connect a browser wallet (MetaMask and similar). Not tested here: this session has no browser wallet. */
export async function connectBrowserWallet(): Promise<Wallet> {
  const eth = (window as unknown as { ethereum?: { request(a: { method: string; params?: unknown[] }): Promise<unknown> } }).ethereum;
  if (!eth) throw new Error('No browser wallet was found in this browser.');
  const accts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  if (!CONFIG.ready) throw new Error('No network is configured.');
  const hex = '0x' + CONFIG.chainId.toString(16);
  try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] }); } catch {
    throw new Error(`Switch your wallet to the network "${CONFIG.networkName}" (chain ${CONFIG.chainId}) and try again.`);
  }
  const address = accts[0] as Address;
  return { kind: 'browser', address, client: injectedWalletClient(address) };
}

export function testWallet(key: keyof typeof TEST_WALLET_INDEX): Wallet {
  const i = TEST_WALLET_INDEX[key];
  return { kind: 'test', address: testAccount(i).address, client: testWalletClient(i) };
}

interface Ctx { hasChosenRole: boolean; role: Role; setRole(r: Role): void; wallet: Wallet | null; useBrowserWallet(): Promise<void>; useTestWallet(): void; error: string | null }
const WalletCtx = createContext<Ctx | null>(null);
export const useWallet = () => useContext(WalletCtx)!;

const roleKey: Record<Role, keyof typeof TEST_WALLET_INDEX> = { shop: 'shop', buyer: 'buyer', repairer: 'primaryRepairer' };

export function WalletProvider({ children }: { children: ReactNode }) {
  const [chosen, setChosen] = useState<Role | null>(() => (store.get('gp.role') as Role | null) || null);
  const role: Role = chosen ?? 'shop';
  const [browser, setBrowser] = useState<Wallet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canTest = CONFIG.ready && CONFIG.isLocal;
  const setRole = useCallback((r: Role) => { store.set('gp.role', r); setChosen(r); }, []);
  const wallet = useMemo<Wallet | null>(() => browser ?? (canTest ? testWallet(roleKey[role]) : null), [browser, canTest, role]);
  useEffect(() => {
    const eth = (window as unknown as { ethereum?: { on?(e: string, f: () => void): void } }).ethereum;
    eth?.on?.('accountsChanged', () => setBrowser(null));
  }, []);
  const value: Ctx = {
    hasChosenRole: chosen !== null, role, setRole, wallet, error,
    useBrowserWallet: async () => { try { setError(null); setBrowser(await connectBrowserWallet()); } catch (e) { setError((e as Error).message); } },
    useTestWallet: () => { setBrowser(null); setError(null); },
  };
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>;
}
