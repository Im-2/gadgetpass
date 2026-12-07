// Shared by the mainnet scripts. Two ways to run:
//  - REAL (default): RPC https://rpc.xlayer.tech, the throwaway wallet's key from the git-ignored .env (DEPLOYER_PRIVATE_KEY).
//  - FORK DRY RUN: RPC is a local anvil fork of X Layer (http://127.0.0.1:PORT). No key is read: the wallet is impersonated.
// Every script is read-only unless it is given --send. Nothing here ever sends without --send.
import { createPublicClient, createTestClient, createWalletClient, http, parseAbi, formatEther, getAddress, type Hex, type Address, type PublicClient, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { XLAYER } from '../tapeout/addresses.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
export const DEPLOYER: Address = getAddress('0x0a3284655Db134132C15ecd00776949295Dae08a');
export const PROCESSOR: Address = getAddress('0x7335a50819d44402e3D5E00239bBB80A13E7308F');
export const PROCESSOR_NUMBER = 180;
export const CIRCUIT_ID = 26;
export const USDC: Address = getAddress('0xB6CEceAB302E2E4948951eE7843FC24E92933061');
export const SITE_NAME = `${CIRCUIT_ID}.2.${PROCESSOR_NUMBER}.tape`;
export const GATEWAY_HOST = `${CIRCUIT_ID}-2-${PROCESSOR_NUMBER}.tapekit.org`;

export const RPC = process.env.RPC ?? XLAYER.rpc;
export const IS_FORK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(RPC);
if (!IS_FORK && RPC !== XLAYER.rpc) throw new Error('refusing an unknown RPC: ' + RPC);

export const chain = { id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
export const pub = createPublicClient({ chain, transport: http(RPC) }) as PublicClient;
/** The real mainnet gas price (read-only), used to price everything, also in a fork dry run (the fork's own base fee is not real). */
export const realGasPrice = () => createPublicClient({ chain, transport: http(XLAYER.rpc) }).getGasPrice();
export const test = IS_FORK ? createTestClient({ chain, mode: 'anvil', transport: http(RPC) }) : null;

export const abi = parseAbi([
  'function FEE() view returns (uint256)', 'function accountOf(address,uint256) view returns (address)', 'function isOpened(address,uint256) view returns (bool)',
  'function open(address,uint256) payable returns (address)',
  'function ownerOf(uint256) view returns (address)',
  'function monthlyFee() view returns (uint256)', 'function isContainerLive(address) view returns (bool)', 'function containerPaidUntil(address) view returns (uint40)',
  'function bind(string,address,uint256) payable',
  'function putFile(address container,string path,string contentType,bytes32 sha256Hash,bytes data)',
  'function appendChunk(address container,string path,uint256 expectIndex,bytes data)',
  'function fileInfo(address container,string path) view returns (uint32 size,string contentType,bytes32 sha256Hash,uint40 updatedAt,uint256 chunkCount)',
  'function readRange(address container,string path,uint256 offset,uint256 len) view returns (bytes)',
  'function pathCount(address container) view returns (uint256)',
]);

/** The wallet that sends. Real run: key from .env. Fork run: the throwaway address, impersonated (no key read). */
export async function wallet(): Promise<{ client: WalletClient; address: Address }> {
  await assertChain();
  // Fork only: FORK_TEST_KEY makes the fork run sign locally with a throwaway key, the same code path as the real run (impersonation skips signing).
  if (IS_FORK && process.env.FORK_TEST_KEY) {
    const account = privateKeyToAccount(process.env.FORK_TEST_KEY as Hex);
    return { client: createWalletClient({ account, chain, transport: http(RPC) }), address: account.address };
  }
  if (IS_FORK) {
    await test!.impersonateAccount({ address: DEPLOYER });
    return { client: createWalletClient({ account: DEPLOYER, chain, transport: http(RPC) }), address: DEPLOYER };
  }
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* handled below */ }
  const key = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
  if (!key) throw new Error('DEPLOYER_PRIVATE_KEY is not set in .env');
  const account = privateKeyToAccount(key);
  if (account.address !== DEPLOYER) throw new Error(`the key in .env is for ${account.address}, not the throwaway wallet ${DEPLOYER}`);
  return { client: createWalletClient({ account, chain, transport: http(RPC) }), address: account.address };
}

export async function assertChain() { if ((await pub.getChainId()) !== 196) throw new Error('RPC is not chain 196'); }

export const sha256 = (b: Uint8Array | Buffer): Hex => ('0x' + createHash('sha256').update(b).digest('hex')) as Hex;
export const CHUNK = 24000;
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', txt: 'text/plain; charset=utf-8', webmanifest: 'application/manifest+json', map: 'application/json' };
export interface SiteFile { path: string; contentType: string; bytes: Buffer; hash: Hex; chunks: number }
export function siteFiles(dir: string): SiteFile[] {
  const out: SiteFile[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const rel = path.relative(dir, f).split(path.sep).join('/'); const ext = rel.split('.').pop()!.toLowerCase(); const t = TYPES[ext]; if (!t) throw new Error('no content type known for ' + rel); if (!/^[\x21-\x7e]+$/.test(rel) || rel !== rel.normalize('NFC')) throw new Error('file name is not plain ASCII: ' + rel); const bytes = readFileSync(f); out.push({ path: rel, contentType: t, bytes, hash: sha256(bytes), chunks: Math.max(1, Math.ceil(bytes.length / CHUNK)) }); } } };
  walk(dir);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
export const okb = (wei: bigint) => formatEther(wei);
export const sizeOf = (p: string) => statSync(p).size;
export function arg(name: string) { return process.argv.includes(name); }
