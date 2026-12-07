// Scripted end-to-end run on the local fork: sale, fault, claim, inspection, ruling, payout; a Not covered case with a resale; a no-response case.
// Needs: anvil on 127.0.0.1:8545 with the contract deployed, the fork build served on 4173, `playwright-core`.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const V = 'C:/Users/hp/GadgetPass/web/node_modules/viem';
const { keccak256, toHex, encodeFunctionData } = await import(pathToFileURL(`${V}/_esm/index.js`).href);
const { privateKeyToAccount } = await import(pathToFileURL(`${V}/_esm/accounts/index.js`).href);
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const OUT = process.env.OUT || 'C:/Users/hp/GadgetPass/web/shots/claims';
const CASES = process.env.CASES || 'ABCD';
const ONLY = process.env.ONLY; // 'desktop' or 'phone'
const RPC = 'http://127.0.0.1:8545';
const USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061';
const addr = (i) => privateKeyToAccount(keccak256(toHex(`gadgetpass-local-test-wallet-${i}`))).address;
const WALLET = { shop: addr(1), buyer: addr(2), repairer: addr(3), repairer2: addr(4), buyer2: addr(5) };
fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const rpc = async (method, params = []) => (await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;
const warp = async (sec) => { await rpc('evm_increaseTime', [sec]); await rpc('evm_mine'); };
const usdc = async (a) => BigInt(await rpc('eth_call', [{ to: USDC, data: '0x70a08231' + a.slice(2).toLowerCase().padStart(64, '0') }, 'latest']));
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });

for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  if (ONLY && ONLY !== tag) continue;
  const ctxs = [];
  const who = async (name) => { const c = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true }); ctxs.push(c); const p = await c.newPage(); p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', name, e.message); }); return p; };
  const shot = (p, n) => p.screenshot({ path: `${OUT}/${tag}-${n}.png`, fullPage: true });
  const settle = (p, ms = 1200) => p.waitForTimeout(ms);
  const connect = async (p, id) => {
    let found = false;
    for (const t of ['connect-activity', 'connect-to-accept', 'connect-button']) { const b = p.getByTestId(t).first(); if (await b.count()) { await b.click(); found = true; break; } }
    if (!found) return; // already connected in this browser session
    await p.getByTestId(`wallet-test-${id}`).click(); await p.waitForTimeout(800);
  };
  const headline = (p) => p.getByTestId('claim-headline').first();
  const waitHeadline = async (p, re, t = 90000) => { try { await p.waitForFunction((src) => { const e = document.querySelector('[data-testid=claim-headline]'); return !!e && new RegExp(src).test(e.textContent); }, re.source, { timeout: t }); } catch (e) { console.log('HEADLINE WAS:', await p.locator('[data-testid=claim-headline]').first().innerText().catch(() => '(none)'), '| page:', (await p.locator('main').innerText()).slice(0, 400)); throw e; } };
  const record = async (p) => { await p.waitForFunction(() => [...document.querySelectorAll('[data-testid^=rec-]')].length >= 5 && [...document.querySelectorAll('[data-testid^=rec-]')].every((e) => /^\d+$/.test(e.textContent.trim())), null, { timeout: 30000 }); const o = {}; for (const k of ['sold', 'claims', 'covered', 'notcovered', 'noresponse']) o[k] = Number(await p.getByTestId(`rec-${k}`).first().innerText()); return o; };

  async function makePass(label) {
    const s = await who('shop'); await s.goto(BASE + '/app.html#/shop/new'); await settle(s); await connect(s, 'shop');
    await s.getByLabel('Brand', { exact: true }).fill('Acme'); await s.getByLabel('Model', { exact: true }).fill(`P1 ${label}`);
    await s.getByLabel('Storage').fill('256 GB'); await s.getByLabel('Serial number or IMEI').fill('356938035643809'); await s.getByLabel('Price', { exact: true }).fill('450');
    await s.getByLabel('Shop name (optional, shown publicly)').fill('Corner Phones');
    await s.getByLabel('Add a fault').fill('Small scratch on the back'); await s.getByRole('button', { name: 'Add', exact: true }).click();
    await s.getByLabel('Notes (optional)').fill('Battery at 82 percent.'); await settle(s, 400);
    await s.getByRole('button', { name: /Create pass and set aside the deposit/ }).click();
    await s.getByTestId('open-pass').waitFor({ timeout: 150000 });
    const link = await s.getByTestId('open-pass').getAttribute('href'); const id = Number(link.match(/#\/p\/(\d+)/)[1]);
    return { s, link, id };
  }
  async function accept(link) {
    const b = await who('buyer'); await b.goto(link); await settle(b); await connect(b, 'buyer');
    const dl = b.waitForEvent('download', { timeout: 120000 });
    await b.getByRole('button', { name: /Accept and sign/ }).click(); await dl; await settle(b, 2500);
    return b;
  }
  async function report(b, fault, text) {
    await b.getByTestId('claim-fault').selectOption(String(fault)); await b.getByTestId('claim-description').fill(text);
    await b.getByRole('button', { name: 'Report this fault' }).click(); await waitHeadline(b, /Waiting for the repairer/); await settle(b, 600);
  }
  async function inspect(r, id, link, ans, n) {
    await r.goto(BASE + '/app.html#/repairer'); await settle(r); await connect(r, 'repairer'); await settle(r, 2500);
    const row = r.getByTestId(`row-claim-${id}`); await row.waitFor({ timeout: 60000 });
    ok((await row.innerText()).includes('Needs you'), `${tag}: repairer inbox marks pass ${id} as needing them`);
    if (n === 'A') await shot(r, 'A-04-repairer-inbox');
    await r.getByTestId(`row-${id}`).getByRole('link').first().click(); await r.getByTestId('inspection-form').waitFor({ timeout: 60000 }); await settle(r, 800);
    ok(await r.getByTestId('paste-link').count() === 1, `${tag}: without the pass link, the form asks for it (faults listed at sale)`);
    if (n === 'A') await shot(r, 'A-05-inspection-needs-link');
    await r.getByTestId('paste-link').fill(link); await r.getByRole('button', { name: 'Load list' }).click(); await settle(r, 600);
    ok((await r.getByTestId('inspection-form').innerText()).includes('Small scratch on the back'), `${tag}: faults listed at sale are shown next to the question`);
    await r.getByTestId('find-fault').selectOption(String(ans.fault));
    for (const [k, v] of Object.entries(ans.yes)) await r.getByTestId(`find-${k}-${v ? 'yes' : 'no'}`).check({ force: true });
    if (n === 'A') await shot(r, 'A-06-inspection-filled');
    await r.getByRole('button', { name: 'Send my findings' }).click();
    await r.getByTestId('decision').first().waitFor({ timeout: 120000 }); await settle(r, 800);
  }
  const noYes = { liquidDamage: false, newPhysicalDamage: false, openedElsewhere: false, faultListedAtSale: false };

  // ---------------------------------------------------------------- A: covered, then payout
  console.log(`\n=== ${tag} A: sale, fault, claim, inspection, ruling, payout`);
  if (CASES.includes('A')) { const { s, link, id } = await makePass('A'); await shot(s, 'A-01-shop-created');
    const b = await accept(link); await shot(b, 'A-02-buyer-accepted-pass-page');
    const before = await record(b);
    ok(await b.getByRole('heading', { name: 'Report a fault' }).count() === 1, `${tag}: owner sees "Report a fault" while Active`);
    await report(b, 0, 'The screen flickers and goes black.');
    ok(/until .* UTC/.test(await b.getByTestId('claim-detail').first().innerText()), `${tag}: status after filing shows the deadline`);
    ok(await b.getByRole('heading', { name: 'Report a fault' }).count() === 1 && await b.getByTestId('report-unavailable').count() === 1, `${tag}: Report a fault is unavailable while a claim is open`);
    await shot(b, 'A-03-buyer-waiting-for-repairer');
    const afterFile = await record(b); ok(afterFile.claims === before.claims + 1, `${tag}: shop record: claims +1`);
    const r = await who('repairer'); await inspect(r, id, link, { fault: 0, yes: noYes }, 'A');
    ok(/Covered/.test(await r.getByTestId('ruling-verdict').innerText()), `${tag}: ruling is Covered`);
    await r.getByTestId('check-ruling').click(); await r.getByTestId('check-result').waitFor(); ok((await r.getByTestId('check-result').innerText()).includes('Same result'), `${tag}: "Check this ruling" re-runs the circuit and matches`);
    await shot(r, 'A-07-ruling-covered-with-check');
    await b.reload(); await settle(b, 2500); await waitHeadline(b, /Covered: the shop must repair it/); await shot(b, 'A-08-buyer-sees-ruling-covered');
    const pub = await who('public'); await pub.goto(link); await settle(pub, 2500);
    ok((await pub.getByTestId('decision').first().innerText()).includes('Covered'), `${tag}: anyone (no wallet) can see how it was decided`);
    const bal0 = await usdc(WALLET.buyer);
    await warp(8 * 86400); await b.reload(); await settle(b, 2500); await waitHeadline(b, /repair time is over/); await shot(b, 'A-09-repair-time-over');
    await b.getByRole('button', { name: 'Pay out the deposit' }).click(); await b.getByTestId('paid-out').waitFor({ timeout: 120000 }); await settle(b, 800);
    ok((await usdc(WALLET.buyer)) - bal0 === 50_000_000n, `${tag}: buyer received the 50 USDC deposit`);
    ok(/Paid out/.test(await headline(b).innerText()), `${tag}: status says Paid out`);
    await shot(b, 'A-10-paid-out');
    const rec = await record(b); ok(rec.covered === before.covered + 1, `${tag}: shop record: covered +1`);
  }

  // ---------------------------------------------------------------- B: not covered, then resale
  console.log(`\n=== ${tag} B: Not covered (liquid damage), then resale`);
  if (CASES.includes('B')) { const { link, id } = await makePass('B'); const b = await accept(link);
    const before = await record(b);
    await report(b, 1, 'Battery dies in an hour.');
    const r = await who('repairer'); await inspect(r, id, link, { fault: 1, yes: { ...noYes, liquidDamage: true } }, 'B');
    ok(/Not covered/.test(await r.getByTestId('ruling-verdict').innerText()) && (await r.getByTestId('decision').first().innerText()).includes('Liquid damage'), `${tag}: ruling is Not covered, reason Liquid damage`);
    await r.getByTestId('check-ruling').click(); await r.getByTestId('check-result').waitFor(); ok((await r.getByTestId('check-result').innerText()).includes('matches the recorded ruling'), `${tag}: check matches for Not covered too`);
    await shot(r, 'B-01-ruling-not-covered-with-check');
    await b.reload(); await settle(b, 2500); await waitHeadline(b, /Not covered: claim closed/);
    ok(/deposit stays set aside/.test(await b.getByTestId('claim-detail').first().innerText()), `${tag}: Not covered says the deposit stays set aside, claim closed`);
    await shot(b, 'B-02-buyer-sees-not-covered');
    const rec = await record(b); ok(rec.notcovered === before.notcovered + 1, `${tag}: shop record: not covered +1 (${JSON.stringify(before)} -> ${JSON.stringify(rec)})`);
    // resale
    await b.getByTestId('transfer-to').fill(WALLET.buyer2); await b.getByRole('button', { name: 'Offer the pass' }).click(); await b.getByTestId('offer-pending').waitFor({ timeout: 90000 }); await shot(b, 'B-03-owner-offered-pass');
    const n = await who('newowner'); await n.goto(link); await settle(n); await connect(n, 'buyer2'); await n.getByTestId('offer-for-me').waitFor({ timeout: 60000 });
    const hist = await n.getByTestId('history').innerText();
    ok(/Ruling: Not covered \(Liquid damage\)/.test(hist) && /Accepted by/.test(hist), `${tag}: new owner sees the claims history and owners in plain words before accepting`);
    ok(/days are left|day is left/.test(await n.getByTestId('offer-for-me').innerText().then((t) => t.replace(/\s+/g, ' ')).catch(() => '')) || (await n.getByTestId('offer-for-me').innerText()).includes('left'), `${tag}: remaining warranty goes with the pass`);
    await shot(n, 'B-04-new-owner-sees-offer-and-history');
    const dl = n.waitForEvent('download', { timeout: 120000 });
    await n.getByRole('button', { name: 'Accept this pass' }).click(); const d = await dl; const file = `${OUT}/${tag}-new-owner-agreement.pdf`; await d.saveAs(file); await settle(n, 2500);
    ok(await n.getByTestId('download-new-owner').count() === 1, `${tag}: new owner gets their own copy of the agreement`);
    ok(await n.getByRole('heading', { name: 'Report a fault' }).count() === 1, `${tag}: new owner can report a fault`);
    await shot(n, 'B-05-new-owner-after-accept');
    const v = await who('verify'); await v.goto(BASE + '/app.html#/verify'); await settle(v); await v.getByTestId('agreement-file').setInputFiles(file); await v.getByTestId('verdict').waitFor({ timeout: 60000 });
    ok((await v.getByTestId('verdict').innerText()).includes('genuine and unchanged'), `${tag}: the new owner's PDF verifies as genuine`);
    await shot(v, 'B-06-new-owner-agreement-verified');
    const text = fs.readFileSync(file, 'latin1'); ok(/passed on to a new owner/.test(text) && /Liquid damage/.test(text), `${tag}: the PDF names the hand-over and the history`);
  }

  // ---------------------------------------------------------------- C: no response, deposit not stuck
  console.log(`\n=== ${tag} C: no response`);
  if (CASES.includes('C')) { const { s, link, id } = await makePass('C'); const b = await accept(link);
    const before = await record(b);
    await report(b, 2, 'Phone will not switch on.');
    await warp(7 * 86400); await b.reload(); await settle(b, 2500); await waitHeadline(b, /Nobody reported in time/);
    ok(/Anyone can record that nobody responded/.test(await b.getByTestId('claim-1').innerText()), `${tag}: overdue claim explains what happens next`);
    await shot(b, 'C-01-nobody-reported-in-time');
    await b.getByRole('button', { name: 'Record that nobody responded' }).click(); await waitHeadline(b, /No response: claim closed/); await settle(b, 600);
    const d = await b.getByTestId('claim-detail').first().innerText(); ok(/stays set aside/.test(d) && /report the fault again/.test(d), `${tag}: closed-as-no-response text: warranty runs, can report again, deposit set aside`);
    await shot(b, 'C-02-no-response-closed');
    ok(await b.getByRole('heading', { name: 'Report a fault' }).count() === 1 && await b.getByTestId('claim-fault').count() === 1, `${tag}: buyer can report again after no response`);
    const rec = await record(b); ok(rec.noresponse === before.noresponse + 1, `${tag}: shop record: no response +1 (${JSON.stringify(before)} -> ${JSON.stringify(rec)})`);
    // shop side: deposit becomes available 30 days after the warranty ends
    await s.goto(link); await settle(s); await connect(s, 'shop'); await settle(s, 2500);
    ok(await s.getByTestId('shop-deposit-wait').count() === 1, `${tag}: shop is told when the deposit can be taken back`);
    await shot(s, 'C-03-shop-deposit-waiting');
    const sb = await usdc(WALLET.shop);
    await warp(125 * 86400); await s.reload(); await settle(s, 2500);
    await s.getByRole('button', { name: 'Take the deposit back' }).click(); await s.getByRole('button', { name: 'Take the deposit back' }).waitFor({ state: 'detached', timeout: 120000 }); await s.getByText('Closed', { exact: true }).first().waitFor({ timeout: 60000 }); await settle(s, 800);
    ok((await usdc(WALLET.shop)) - sb === 50_000_000n, `${tag}: shop took its 50 USDC deposit back after warranty + 30 days`);
    await shot(s, 'C-04-shop-took-deposit-back');
  }
  // ---------------------------------------------------------------- D: the shop's public counts
  { const p = await who('record'); await p.goto(BASE + '/app.html#/shop'); await settle(p); await connect(p, 'shop'); await settle(p, 3000);
    const rec = await record(p); console.log(tag, 'shop record now', JSON.stringify(rec)); await shot(p, 'D-01-shop-dashboard-record'); }
  for (const c of ctxs) await c.close();
}
await browser.close(); console.log(fails ? `FAILED ${fails}` : 'ALL PASS'); process.exit(fails ? 1 : 0);
