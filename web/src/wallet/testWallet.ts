// Local-fork test wallets. Imported only when VITE_LOCAL_FORK=1 (see config.ts), so the public build contains none of this.
// The keys are derived from a fixed public text, hold no real money, and exist only on the local copy. Nothing asks for or stores a private key.
import { createWalletClient, http, keccak256, toHex, type WalletClient, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { CONFIG } from '../config.ts';
import { chainDef } from '../chain/client.ts';

export const TEST_WALLETS = [
  { id: 'shop', label: 'Shop', index: 1 },
  { id: 'buyer', label: 'Buyer', index: 2 },
  { id: 'repairer', label: 'Repairer (first choice)', index: 3 },
  { id: 'repairer2', label: 'Repairer (back-up)', index: 4 },
  { id: 'buyer2', label: 'New owner (resale)', index: 5 },
] as const;
export type TestWalletId = (typeof TEST_WALLETS)[number]['id'];

const account = (i: number) => privateKeyToAccount(keccak256(toHex(`gadgetpass-local-test-wallet-${i}`)));
export const testAddress = (id: TestWalletId): Address => account(TEST_WALLETS.find((w) => w.id === id)!.index).address;
export function testClient(id: TestWalletId): WalletClient {
  if (!CONFIG.ready || !CONFIG.isLocal) throw new Error('Test wallets only work on the local copy.');
  return createWalletClient({ account: account(TEST_WALLETS.find((w) => w.id === id)!.index), chain: chainDef(CONFIG), transport: http(CONFIG.rpc) });
}
