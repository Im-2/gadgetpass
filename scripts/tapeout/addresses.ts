// X Layer mainnet (chain 196) TapeOut addresses. Sources are recorded in docs/tapeout-notes.md.
// TAP-10 Deployments (TAPs 527477e and PR #88) and TapeKit kernel/src/config.js; each confirmed on-chain read-only.
import type { Hex } from 'viem';

export const XLAYER = {
  chainId: 196,
  rpc: 'https://rpc.xlayer.tech',
  factory: '0x1f09DAeFA827f02CBb40967cc91b259763760761' as Hex,
  circuitBeacon: '0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C' as Hex,
  circuitImplementation: '0x977f217887E085D298Cb3819cDAD5A0ee35F29B2' as Hex,
  containerOpener: '0x536adD8F30f03b69f6fbF29d425A816A0dC50106' as Hex,
  siteRegistry: '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6' as Hex,
  domainBinding: '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9' as Hex,
  tapeSendHub: '0xe61A9C7213a6Aa616C246a2B569e555B417b25ee' as Hex,
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11' as Hex,
} as const;
