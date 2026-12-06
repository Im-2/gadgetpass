// Exercises the connect flow with MOCK EIP-6963 wallets (no real wallet extension is available here). The mock signs by asking the local fork
// (anvil) to send as the buyer address ("impersonation"), so it only works against the local fork.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const PUBLIC_BASE = process.env.PUBLIC_BASE; // optional: a public (no test wallet) build
const OUT = 'C:/Users/hp/GadgetPass/web/shots/wallet';
fs.mkdirSync(OUT, { recursive: true });
const cfg = JSON.parse(fs.readFileSync('C:/Users/hp/GadgetPass/web/src/deployments/local.json', 'utf8'));
const BUYER = cfg.wallets[1], OTHER = cfg.wallets[3];
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });

const MOCK = (buyer) => `(() => {
  const RPC = ${JSON.stringify(cfg.rpc)}, BUYER = ${JSON.stringify(buyer)};
  const saved = JSON.parse(localStorage.getItem('mockwallet') || '{}'); // a real wallet keeps its permission and network across page loads
  const state = window.__mock = { chainId: saved.chainId || '0x1', rejectConnect: false, rejectTx: false, knownChain: !!saved.knownChain, connected: !!saved.connected, account: BUYER, listeners: {} };
  const persist = () => localStorage.setItem('mockwallet', JSON.stringify({ chainId: state.chainId, knownChain: state.knownChain, connected: state.connected }));
  const rpc = async (method, params) => { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); const j = await r.json(); if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code }); return j.result; };
  const emit = (e, v) => (state.listeners[e] || []).forEach((f) => f(v));
  state.emit = emit;
  const make = (name, rdns, uuid) => {
    const provider = {
      async request({ method, params }) {
        if (method === 'eth_requestAccounts') { if (state.rejectConnect) throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); state.connected = true; persist(); return [state.account]; }
        if (method === 'eth_accounts') return state.connected ? [state.account] : [];
        if (method === 'eth_chainId') return state.chainId;
        if (method === 'wallet_switchEthereumChain') { if (!state.knownChain) throw Object.assign(new Error('Unrecognized chain ID'), { code: 4902 }); state.chainId = params[0].chainId; persist(); emit('chainChanged', state.chainId); return null; }
        if (method === 'wallet_addEthereumChain') { state.added = params[0]; state.knownChain = true; state.chainId = params[0].chainId; persist(); emit('chainChanged', state.chainId); return null; }
        if (method === 'eth_sendTransaction') { if (state.rejectTx) throw Object.assign(new Error('User denied transaction signature.'), { code: 4001 }); await rpc('anvil_impersonateAccount', [params[0].from]); return rpc('eth_sendTransaction', params); }
        return rpc(method, params || []);
      },
      on(e, f) { (state.listeners[e] ||= []).push(f); },
      removeListener(e, f) { state.listeners[e] = (state.listeners[e] || []).filter((x) => x !== f); },
    };
    const icon = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="8" fill="' + (name.includes('OKX') ? '#111' : '#f6851b') + '"/></svg>');
    const info = { uuid, name, icon, rdns };
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce); announce();
  };
  make('Mock MetaMask', 'io.metamask.mock', '11111111-1111-4111-8111-111111111111');
  make('Mock OKX Wallet', 'com.okex.mock', '22222222-2222-4222-8222-222222222222');
})();`;

const newPage = async (w, h, opts = {}) => { const c = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true, ...(opts.ua ? { userAgent: opts.ua, isMobile: true, hasTouch: true } : {}) }); const p = await c.newPage(); p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', e.message); }); if (opts.mock) await p.addInitScript(MOCK(BUYER)); return { c, p }; };

// 1. make two passes with the test shop wallet (fork build): one to accept with the mock wallet, one for the no-wallet phone checks
const makePass = async (model) => {
  const shopCtx = await newPage(1440, 900); const s = shopCtx.p;
  await s.goto(BASE + '/app.html#/shop/new'); await s.waitForTimeout(1200);
  await s.getByTestId('connect-button').click(); await s.getByTestId('wallet-test-shop').click(); await s.waitForTimeout(600);
  await s.getByLabel('Brand', { exact: true }).fill('Acme'); await s.getByLabel('Model', { exact: true }).fill(model);
  await s.getByLabel('Serial number or IMEI').fill('1234567890');
  await s.getByRole('button', { name: /Create pass and set aside the deposit/ }).click();
  await s.getByTestId('open-pass').waitFor({ timeout: 90000 });
  const l = await s.getByTestId('open-pass').getAttribute('href');
  ok(true, `pass created with the test shop wallet (${model})`); await shopCtx.c.close();
  return l;
};
const link = await makePass('W1');
const link2 = await makePass('W2');

for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  // 2. modal lists wallets, rejection, wrong network, switch/add, tx rejection, success
  const { c, p } = await newPage(w, h, { mock: true });
  await p.goto(link); await p.getByText('Accept and sign').first().waitFor({ timeout: 30000 }); await p.waitForTimeout(900);
  ok((await p.getByText('Accept and sign').count()) > 0 && (await p.getByText('match the fingerprint').count()) > 0, `${tag}: terms readable with no wallet connected`);
  await p.getByTestId('connect-to-accept').click(); await p.waitForTimeout(500);
  const names = await p.locator('.wopt span:not(.wopt__ph)').allTextContents();
  ok(names.includes('Mock MetaMask') && names.includes('Mock OKX Wallet'), `${tag}: modal lists detected wallets by name (${names.join(', ')})`);
  ok((await p.locator('.wopt img').count()) === 2, `${tag}: modal shows each wallet's icon`);
  await p.screenshot({ path: `${OUT}/${tag}-connect-modal.png` });
  await p.evaluate(() => (window.__mock.rejectConnect = true));
  await p.getByTestId('wallet-io.metamask.mock').click(); await p.waitForTimeout(500);
  ok(/Connection cancelled/.test(await p.getByTestId('connect-error').innerText()), `${tag}: rejected connection -> plain message`);
  await p.evaluate(() => (window.__mock.rejectConnect = false));
  await p.getByTestId('wallet-io.metamask.mock').click(); await p.waitForTimeout(800);
  ok((await p.getByText('Connected: Mock MetaMask').count()) === 1, `${tag}: connected`);
  ok((await p.getByTestId('wrong-network-pass').count()) === 1, `${tag}: wrong network is detected`);
  ok(await p.getByRole('button', { name: /Accept and sign/ }).evaluate((b) => b.getAttribute('aria-disabled') === 'true'), `${tag}: accept is disabled on the wrong network`);
  await p.screenshot({ path: `${OUT}/${tag}-wrong-network.png`, fullPage: false });
  await p.getByTestId('wrong-network-pass').getByRole('button', { name: 'Switch to X Layer' }).click(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => window.__mock.added?.chainId === '0xc4'), `${tag}: unknown network -> wallet_addEthereumChain was used (chain 196)`);
  ok((await p.getByTestId('wrong-network-pass').count()) === 0, `${tag}: network fixed`);
  await p.evaluate(() => (window.__mock.rejectTx = true));
  await p.getByRole('button', { name: /Accept and sign/ }).click(); await p.waitForTimeout(1200);
  ok(/You cancelled in your wallet/.test(await p.locator('main').innerText()), `${tag}: rejected transaction -> plain message`);
  // account and network switches inside the wallet
  await p.evaluate((o) => { window.__mock.account = o; window.__mock.emit('accountsChanged', [o]); }, OTHER); await p.waitForTimeout(400);
  ok((await p.getByText('Connected: Mock MetaMask').innerText()).toLowerCase().includes(OTHER.slice(2, 6).toLowerCase()), `${tag}: account switch inside the wallet is followed`);
  await p.evaluate((o) => { window.__mock.account = o; window.__mock.emit('accountsChanged', [o]); }, BUYER);
  await p.evaluate(() => { window.__mock.chainId = '0x1'; window.__mock.emit('chainChanged', '0x1'); }); await p.waitForTimeout(400);
  ok((await p.getByTestId('wrong-network-pass').count()) === 1, `${tag}: network switch inside the wallet is followed`);
  await p.evaluate(() => { window.__mock.chainId = '0xc4'; localStorage.setItem('mockwallet', JSON.stringify({ chainId: '0xc4', knownChain: true, connected: true })); window.__mock.emit('chainChanged', '0xc4'); window.__mock.rejectTx = false; }); await p.waitForTimeout(400);
  // session memory: reload -> reconnects without a popup
  await p.reload(); await p.waitForTimeout(1800);
  ok((await p.getByText('Connected: Mock MetaMask').count()) === 1, `${tag}: last-used wallet is remembered for the session (silent reconnect)`);
  const dl = p.waitForEvent('download', { timeout: 60000 });
  await p.getByRole('button', { name: /Accept and sign/ }).click(); await dl;
  ok(true, `${tag}: accepted with the injected wallet and the PDF downloaded`);
  await c.close();
  if (tag === 'desktop') break; // the acceptance is one-time; phone checks below use no wallet
}

// 2b. phone width: the modal
{
  const { c, p } = await newPage(390, 844, { mock: true });
  await p.goto(link2); await p.getByText('Accept and sign').first().waitFor({ timeout: 30000 }); await p.waitForTimeout(900);
  await p.getByTestId('connect-to-accept').click(); await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/phone-connect-modal.png` });
  ok((await p.locator('.wopt').count()) >= 2, 'phone: modal lists the detected wallets');
  await p.getByTestId('wallet-io.metamask.mock').click(); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/phone-wrong-network.png` });
  ok((await p.getByTestId('wrong-network-pass').count()) === 1, 'phone: wrong network shown');
  await c.close();
}

// 3. header: connected address, disconnect (use a second pass-less page: the app header)
{
  const { c, p } = await newPage(1440, 900, { mock: true });
  await p.goto(BASE + '/app.html#/shop'); await p.waitForTimeout(1000);
  await p.getByTestId('connect-button').click(); await p.getByTestId('wallet-com.okex.mock').click(); await p.waitForTimeout(800);
  const chip = await p.getByTestId('wallet').innerText();
  ok(/Mock OKX Wallet/.test(chip) && /0x[0-9a-f]{4}…[0-9a-f]{4}/i.test(chip), `app header shows the wallet name and shortened address (${chip.replace(/\s+/g, ' ')})`);
  ok((await p.getByTestId('wrong-network').count()) === 1, 'app header shows the wrong-network bar');
  await p.screenshot({ path: `${OUT}/desktop-header-wrong-network.png`, clip: { x: 0, y: 0, width: 1440, height: 200 } });
  await p.getByTestId('disconnect').click(); await p.waitForTimeout(400);
  ok((await p.getByTestId('connect-button').count()) === 1, 'disconnect returns to "Connect wallet"');
  await p.reload(); await p.waitForTimeout(1500);
  ok((await p.getByTestId('connect-button').count()) === 1, 'after disconnect, a reload does not reconnect');
  await c.close();
}

// 4. phone without any wallet: explanation and official deep links; desktop without wallet: install links
{
  const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
  const { c, p } = await newPage(390, 844, { ua: UA });
  await p.goto(link2); await p.getByText('Accept and sign').first().waitFor({ timeout: 30000 }); await p.waitForTimeout(1500);
  ok((await p.getByTestId('phone-no-wallet').count()) === 1, 'phone with no wallet: explanation shown');
  const okx = await p.getByTestId('open-in-okx').getAttribute('href'), mm = await p.getByTestId('open-in-metamask').getAttribute('href');
  ok(okx.startsWith('https://web3.okx.com/download?deeplink=') && decodeURIComponent(okx).includes('okx://wallet/dapp/url?dappUrl='), 'OKX deep link has the documented shape');
  ok(mm.startsWith('https://link.metamask.io/dapp/') && mm.includes('app.html#/p/'), 'MetaMask deep link has the documented shape and keeps the pass address');
  ok((await p.getByText('match the fingerprint').count()) > 0, 'phone with no wallet can still read and check the terms');
  await p.locator('[data-testid=phone-no-wallet]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${OUT}/phone-no-wallet.png` });
  await c.close();
  const d = await newPage(1440, 900); await d.p.goto(BASE + '/app.html#/shop'); await d.p.waitForTimeout(1000);
  await d.p.getByTestId('connect-button').click(); await d.p.waitForTimeout(1200);
  ok((await d.p.getByTestId('no-wallets').count()) === 1 && (await d.p.getByRole('link', { name: 'Get MetaMask' }).count()) === 1 && (await d.p.getByRole('link', { name: 'Get OKX Wallet' }).count()) === 1, 'no wallet found: message with MetaMask and OKX install links');
  await d.p.screenshot({ path: `${OUT}/desktop-modal-no-wallet.png` }); await d.c.close();
}

// 5. public build: no test wallet option
if (PUBLIC_BASE) {
  const { c, p } = await newPage(1440, 900, { mock: true });
  await p.goto(PUBLIC_BASE + '/app.html#/shop'); await p.waitForTimeout(1000);
  await p.getByTestId('connect-button').click(); await p.waitForTimeout(600);
  ok((await p.locator('[data-testid^="wallet-test-"]').count()) === 0 && (await p.getByText('Test wallet').count()) === 0, 'public build: modal has no Test wallet option');
  ok((await p.locator('.wopt').count()) === 2, 'public build: only the detected wallets are listed');
  await c.close();
}
await browser.close();
console.log(fails ? 'FAILED ' + fails : 'ALL PASSED');
