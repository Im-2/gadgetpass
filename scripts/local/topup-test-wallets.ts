// Refills the throwaway test wallets of the local fork with 1,000 USDC each (they run out after many test runs).
// Local fork only: it writes storage on the anvil node at 127.0.0.1:8545.
import { readFileSync } from 'node:fs';
import { createTestClient, http, keccak256, encodeAbiParameters, pad, toHex } from 'viem';
const cfg = JSON.parse(readFileSync(new URL('../../web/src/deployments/local.json', import.meta.url), 'utf8'));
const test = createTestClient({ mode: 'anvil', transport: http(cfg.rpc) });
for (const a of cfg.wallets as `0x${string}`[]) {
  const slot = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [a, BigInt(cfg.usdcBalanceSlot)]));
  await test.setStorageAt({ address: cfg.usdc, index: slot, value: pad(toHex(1_000_000_000n)) });
}
console.log('topped up', cfg.wallets.length, 'test wallets');
