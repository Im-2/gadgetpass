// Checks a built folder before it is published. Read-only.
// Usage: node scripts/mainnet/scan-build.ts [web/dist-mainnet]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { keccak256, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ROOT, siteFiles } from './common.ts';

const dir = path.resolve(ROOT, process.argv[2] ?? 'web/dist-mainnet');
const files = siteFiles(dir); // also checks: known content type for every file, plain ASCII names
const cfg = JSON.parse(readFileSync(path.join(ROOT, 'web/src/deployments/mainnet.json'), 'utf8'));
const text = (f: { bytes: Buffer }) => f.bytes.toString('utf8');
const forbidden = ['gadgetpass-local-test-wallet', 'test wallet', 'Test wallet', 'VITE_LOCAL_FORK', 'testWallet', '127.0.0.1', 'localhost', 'PRIVATE_KEY', 'DEPLOYER'];
const hits: string[] = [];
for (const f of files) for (const s of forbidden) if (text(f).includes(s)) hits.push(`${f.path}: ${s}`);
// the contract address and the node are baked in
const js = files.filter((f) => f.path.endsWith('.js'));
const has = (s: string) => js.some((f) => text(f).includes(s));
// the five local test-wallet addresses (derived the same way as the fork build) must not appear anywhere
const testAddrs = [1, 2, 3, 4, 5].map((i) => privateKeyToAccount(keccak256(toHex(`gadgetpass-local-test-wallet-${i}`))).address.toLowerCase());
for (const f of files) for (const a of testAddrs) if (text(f).toLowerCase().includes(a)) hits.push(`${f.path}: test wallet address ${a}`);
// HTML and CSS: off-chain references (TapeKit SPEC section 8 static scan)
const ext = files.filter((f) => /\.(html|css)$/.test(f.path)).flatMap((f) => (text(f).match(/(?:src|href|action|poster)=["'](?:https?:)?\/\/[^"']+|url\(\s*["']?(?:https?:)?\/\/[^)]+|@import\s+["']?(?:https?:)?\/\/[^;]+/g) ?? []).map((m) => `${f.path}: ${m}`));
const report = {
  folder: dir, files: files.length, totalBytes: files.reduce((n, f) => n + f.bytes.length, 0), chunks24KB: files.reduce((n, f) => n + f.chunks, 0),
  contractAddressBakedIn: has(cfg.gadgetPass), nodeBakedIn: has(cfg.rpc), usdcBakedIn: has(cfg.usdc), processorBakedIn: has(cfg.processor),
  isDryRunFile: !!cfg.dryRun, testWalletOrLocalHits: hits, testWalletAddressesChecked: testAddrs.length,
  offChainReferencesInHtmlCss: ext,
};
console.log(JSON.stringify(report, null, 2));
const ok = report.contractAddressBakedIn && report.nodeBakedIn && !hits.length && !cfg.dryRun;
console.log(ok ? '\nOK to publish (the off-chain references above, if any, only cost the "100% on-chain" badge).' : '\nNOT OK' + (cfg.dryRun ? ' (mainnet.json is from a fork dry run)' : ''));
process.exit(ok ? 0 : 1);
