import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

// Which network file this build is allowed to read. Chosen by build mode, never by what happens to be on disk:
//   (no mode flag)  public build  -> no network at all (app pages say "not live yet")
//   --mode fork     local test copy -> src/deployments/local.json (written by scripts/local/deploy-local.ts)
//   --mode mainnet  X Layer         -> src/deployments/mainnet.json (written by scripts/mainnet/deploy-mainnet.ts)
//   dev server      local test copy
const MAINNET = { chainId: 196, rpc: 'https://rpc.xlayer.tech', usdc: '0xB6CEceAB302E2E4948951eE7843FC24E92933061', processor: '0x7335a50819d44402e3D5E00239bBB80A13E7308F', circuitId: 26 };
function deploymentFile(mode: string, command: string): string {
  const dir = resolve(import.meta.dirname, 'src/deployments');
  const none = resolve(dir, 'none.json');
  if (mode === 'mainnet') {
    const f = resolve(dir, 'mainnet.json');
    if (!existsSync(f)) throw new Error('mainnet build: src/deployments/mainnet.json does not exist. Deploy the contract first (scripts/mainnet/deploy-mainnet.ts); it writes that file.');
    const d = JSON.parse(readFileSync(f, 'utf8'));
    const bad: string[] = [];
    for (const k of ['chainId', 'rpc', 'circuitId'] as const) if (d[k] !== MAINNET[k]) bad.push(`${k} is ${d[k]}, expected ${MAINNET[k]}`);
    for (const k of ['usdc', 'processor'] as const) if (String(d[k]).toLowerCase() !== MAINNET[k].toLowerCase()) bad.push(`${k} is ${d[k]}, expected ${MAINNET[k]}`);
    if (!/^0x[0-9a-fA-F]{40}$/.test(d.gadgetPass ?? '')) bad.push('gadgetPass is not an address');
    if (!Number.isInteger(d.deployBlock) || d.deployBlock < 1) bad.push('deployBlock is missing');
    if (d.dryRun && !process.env.ALLOW_DRY_RUN_BUILD) bad.push('mainnet.json comes from a fork dry run, not a real deployment (set ALLOW_DRY_RUN_BUILD=1 only to measure size)');
    if (d.wallets || d.usdcBalanceSlot) bad.push('this looks like the local test file (has test wallets)');
    if (bad.length) throw new Error('mainnet build refused: ' + bad.join('; '));
    return f;
  }
  if (mode === 'fork' || (command === 'serve' && mode === 'development')) { const f = resolve(dir, 'local.json'); return existsSync(f) ? f : none; }
  return none;
}

// A fully static site: two real files (index.html, app.html) and assets. No server routes or rewrites.
// App pages use hash routes (app.html#/shop). `base: './'` keeps every asset link relative, so the build works
// from any host or folder (DeWEB, a gateway sub-domain, Vercel).
export default defineConfig(({ mode, command }) => ({
  base: './',
  plugins: [react(), {
    name: 'mainnet-footer-note',
    transformIndexHtml(html) {
      return mode === 'mainnet' ? html.replace('GadgetPass is in development. The app is not live yet and works only in the demo: nothing here is real money.', 'GadgetPass is in development and has not been audited. It runs on X Layer with real USDC: use small amounts.') : html;
    },
  }],
  resolve: { alias: { 'deployment-config': deploymentFile(mode, command) } },
  server: { port: 5173, host: '127.0.0.1' },
  optimizeDeps: { include: ['jspdf', 'qrcode-generator', 'viem', 'viem/accounts'] },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app.html') } },
  },
}));
