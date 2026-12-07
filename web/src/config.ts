// Where the app points. Which file is read is decided by the build mode (see vite.config.ts), not by what is on disk:
//   public build -> none (the app pages say "not live yet"), fork build -> local.json (private test copy),
//   mainnet build -> mainnet.json (X Layer, written after the contract is deployed).
import deployment from 'deployment-config';

type Deployment = { deployTx?: string; chainId?: number; rpc?: string; gadgetPass?: string; usdc?: string; processor?: string; circuitId?: number; deployBlock?: number };
const d = deployment as Deployment;
const MAINNET = import.meta.env.MODE === 'mainnet';

export const CONFIG = d.gadgetPass && d.chainId && d.rpc
  ? {
      ready: true as const,
      networkName: MAINNET ? 'X Layer' : 'Local test copy of X Layer',
      isLocal: !MAINNET,
      chainId: d.chainId,
      rpc: d.rpc,
      contract: d.gadgetPass as `0x${string}`,
      usdc: d.usdc as `0x${string}`,
      processor: d.processor as `0x${string}`,
      circuitId: d.circuitId as number,
      fromBlock: BigInt(d.deployBlock ?? 0),
      deployBlock: d.deployBlock ?? 0,
      deployTx: d.deployTx ?? '',
    }
  : ({ ready: false as const } as const);

/** True only in the local-fork build (`vite --mode fork` / `npm run build:local`). The public and DeWEB builds are false, so test wallets are not in them. */
/** True only in the mainnet build: the contract is on X Layer and real money moves. */
export const LIVE = CONFIG.ready && !CONFIG.isLocal;

export const LOCAL_FORK = import.meta.env.VITE_LOCAL_FORK === '1';

export type ReadyConfig = Extract<typeof CONFIG, { ready: true }>;
