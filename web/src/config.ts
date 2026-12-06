// Where the app points. Today that is only the local fork (a private copy of X Layer on this computer).
// The file is written by scripts/local/deploy-local.ts and is not committed. No mainnet address exists yet.
const found = import.meta.glob('./deployments/local.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const local = Object.values(found)[0] as
  | { chainId: number; rpc: string; gadgetPass: string; usdc: string; processor: string; circuitId: number; deployBlock: number; wallets: string[] }
  | undefined;

export const CONFIG = local
  ? {
      ready: true as const,
      networkName: 'Local test copy of X Layer',
      isLocal: true,
      chainId: local.chainId,
      rpc: local.rpc,
      contract: local.gadgetPass as `0x${string}`,
      usdc: local.usdc as `0x${string}`,
      processor: local.processor as `0x${string}`,
      circuitId: local.circuitId,
      fromBlock: BigInt(local.deployBlock),
    }
  : ({ ready: false as const } as const);

/** True only in the local-fork build (`vite --mode fork` / `npm run build:local`). The public and DeWEB builds are false, so test wallets are not in them. */
export const LOCAL_FORK = import.meta.env.VITE_LOCAL_FORK === '1';

export type ReadyConfig = Extract<typeof CONFIG, { ready: true }>;
