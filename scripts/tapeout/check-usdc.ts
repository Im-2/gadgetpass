// Read-only: verify the candidate stablecoin contract on X Layer (chain 196).
import { createPublicClient, http, parseAbi, getAddress, type Hex } from 'viem';
import { xLayer } from 'viem/chains';
const c = createPublicClient({ chain: xLayer, transport: http('https://rpc.xlayer.tech', { timeout: 60_000 }) });
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const abi = parseAbi(['function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)', 'function totalSupply() view returns (uint256)', 'function version() view returns (string)', 'function paused() view returns (bool)', 'function masterMinter() view returns (address)', 'function owner() view returns (address)', 'function blacklister() view returns (address)', 'function implementation() view returns (address)']);
for (const [label, a] of [['Circle native USDC (candidate)', '0xB6CEceAB302E2E4948951eE7843FC24E92933061'], ['bridged "USDC" per Circle blog', '0x74b7f16337b8972027f6196a17a631ac6de26d22'], ['USDT0 per usdt0.to', '0x779Ded0c9e1022225f8E0630b35a9b54bE713736']] as [string, Hex][]) {
  const rd = (f: string) => c.readContract({ address: a, abi, functionName: f as never }).catch(() => 'n/a');
  const code = await c.getCode({ address: a });
  const slot = await c.getStorageAt({ address: a, slot: IMPL_SLOT });
  console.log(label, getAddress(a), { codeBytes: code ? (code.length - 2) / 2 : 0, implSlot: slot && slot !== '0x' + '0'.repeat(64) ? '0x' + slot.slice(26) : 'none',
    name: await rd('name'), symbol: await rd('symbol'), decimals: await rd('decimals'), version: await rd('version'), paused: await rd('paused'), totalSupply: String(await rd('totalSupply')), masterMinter: await rd('masterMinter'), blacklister: await rd('blacklister') });
}
