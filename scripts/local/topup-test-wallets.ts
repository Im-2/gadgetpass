// Refills the throwaway test wallets of the local fork: 100 OKB for gas and 1,000 USDC each (they run out after many test runs).
// Local fork only: it writes storage on the anvil node at 127.0.0.1:8545. Wallets 1 to 5 use the same derivation as the app.
import { readFileSync } from 'node:fs';
import { createTestClient, http, keccak256, encodeAbiParameters, pad, toHex, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
const cfg = JSON.parse(readFileSync(new URL('../../web/src/deployments/local.json', import.meta.url), 'utf8'));
const test = createTestClient({ mode: 'anvil', transport: http(cfg.rpc) });
const wallets = [1, 2, 3, 4, 5].map((i) => privateKeyToAccount(keccak256(toHex(`gadgetpass-local-test-wallet-${i}`))).address);
for (const a of wallets) {
  await test.setBalance({ address: a, value: parseEther('100') });
  const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, BigInt(cfg.usdcBalanceSlot)]));
  await test.setStorageAt({ address: cfg.usdc, index: slot, value: pad(toHex(1_000_000_000n)) });
}
console.log('topped up', wallets.length, 'test wallets');
