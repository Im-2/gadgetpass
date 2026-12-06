import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const OUT = 'C:/Users/hp/GadgetPass/web/shots/app';
const log = (ok, m) => console.log((ok ? 'PASS ' : 'FAIL ') + m);
let fails = 0; const check = (ok, m) => { if (!ok) fails++; log(ok, m); };
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const mk = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true }); const p = await c.newPage(); p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', e.message); }); p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); }); return { c, p }; };
const shot = (p, n, full = true) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full });
const settle = (p) => p.waitForTimeout(1200);
const connectTest = async (p, who) => { await p.getByTestId('connect-button').first().click().catch(async () => { await p.getByTestId('connect-to-accept').click(); }); await p.getByTestId(`wallet-test-${who}`).click(); await p.waitForTimeout(600); };

for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  const first = tag === 'desktop';
  const shop = await mk(w, h);
  const s = shop.p;
  await s.goto(BASE + '/app.html#/shop'); await settle(s);
  await shot(s, `${tag}-01-shop-dashboard-empty-or-list`);
  await s.goto(BASE + '/app.html#/shop/new'); await settle(s);
  await shot(s, `${tag}-02-register-top`, false);
  await connectTest(s, 'shop');
  await s.getByLabel('Brand', { exact: true }).fill('Acme');
  await s.getByLabel('Model', { exact: true }).fill('P1 Pro');
  await s.getByLabel('Storage').fill('256 GB');
  await s.getByLabel('Serial number or IMEI').fill('356938035643809');
  await s.getByLabel('Price', { exact: true }).fill('450');
  await s.getByLabel('Shop name (optional, shown publicly)').fill('Corner Phones');
  await s.locator('input[name="c-speakers"]').nth(1).check({ force: true });
  await s.locator('input[name="c-biometrics"]').nth(2).check({ force: true });
  await s.getByLabel('Add a fault').fill('Small scratch on the back');
  await s.getByRole('button', { name: 'Add', exact: true }).click();
  await s.getByLabel('Notes (optional)').fill('Battery at 82 percent. Screen protector fitted.');
  fs.writeFileSync('C:/Users/hp/AppData/Local/Temp/p1.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
  await s.getByLabel('Photos (optional, up to 3)').setInputFiles('C:/Users/hp/AppData/Local/Temp/p1.png');
  await settle(s);
  await shot(s, `${tag}-03-register-filled`);
  await s.locator('fieldset', { has: s.getByText('Warranty and deposit') }).screenshot({ path: `${OUT}/${tag}-wording-shop-form-repairers.png` });
  const create = s.getByRole('button', { name: /Create pass and set aside the deposit/ });
  await create.click();
  await s.getByTestId('open-pass').waitFor({ timeout: 90000 });
  await settle(s);
  check(true, `${tag}: pass created, QR page shown`);
  await shot(s, `${tag}-04-pass-created-qr`);
  const link = await s.getByTestId('open-pass').getAttribute('href');
  const id = Number(link.match(/#\/p\/(\d+)/)[1]);
  console.log('link length', link.length, 'pass', id);
  await s.goto(BASE + '/app.html#/shop'); await settle(s);
  await s.getByText(`Pass ${id}`).first().waitFor();
  await shot(s, `${tag}-05-shop-dashboard`);

  // buyer
  const buyer = await mk(w, h); const b = buyer.p;
  await b.goto(link); await b.getByText('Accept and sign').first().waitFor({ timeout: 30000 }); await settle(b);
  check(await b.getByText('recorded permanently for this pass').count() > 0, `${tag}: terms match the on-chain fingerprint`);
  await shot(b, `${tag}-06-buyer-scan-page`);
  await b.locator('.pv__block', { has: b.getByRole('heading', { name: 'Warranty' }) }).screenshot({ path: `${OUT}/${tag}-wording-warranty-card.png` });
  await b.locator('.pv__block', { has: b.getByRole('heading', { name: 'Who checks a fault' }) }).screenshot({ path: `${OUT}/${tag}-wording-who-checks-a-fault.png` });
  await b.getByTestId('connect-to-accept').click(); await b.screenshot({ path: `${OUT}/${tag}-wallet-modal.png` }); await b.getByTestId('wallet-test-buyer').click();
  await settle(b);
  await shot(b, `${tag}-07-buyer-connected`, false);
  const dl = b.waitForEvent('download', { timeout: 40000 }).catch(async (e) => { console.log('NO DOWNLOAD. page says:', (await b.locator('main').innerText()).slice(-700)); throw e; });
  await b.getByRole('button', { name: 'Accept and sign' }).last().click();
  const d = await dl; const pdfPath = `${OUT}/${tag}-agreement-${id}.pdf`; await d.saveAs(pdfPath);
  check(fs.statSync(pdfPath).size > 5000, `${tag}: agreement PDF downloaded (${fs.statSync(pdfPath).size} bytes)`);
  await b.getByText('Accepted by').waitFor(); await settle(b);
  await shot(b, `${tag}-08-buyer-accepted`);

  // verify page: genuine
  const v = await mk(w, h); const vp = v.p;
  await vp.goto(BASE + '/app.html#/verify'); await settle(vp);
  await shot(vp, `${tag}-09-verify-empty`);
  await vp.getByTestId('agreement-file').setInputFiles(pdfPath);
  await vp.getByTestId('verdict').waitFor({ timeout: 30000 });
  const okText = await vp.getByTestId('verdict').innerText();
  check(/genuine and unchanged/.test(okText), `${tag}: genuine PDF verifies`);
  await settle(vp); await shot(vp, `${tag}-10-verify-genuine`);
  // tampered
  const raw = fs.readFileSync(pdfPath, 'latin1');
  check(raw.includes('50 USDC'), 'PDF contains the deposit text');
  const tam = `${OUT}/${tag}-agreement-${id}-TAMPERED.pdf`;
  fs.writeFileSync(tam, Buffer.from(raw.replace('50 USDC', '90 USDC'), 'latin1'));
  await vp.getByTestId('agreement-file').setInputFiles(tam);
  await vp.waitForFunction(() => /Do not trust/.test(document.querySelector('[data-testid=verdict]')?.textContent || ''), null, { timeout: 30000 });
  check(true, `${tag}: tampered PDF is rejected`);
  await settle(vp); await shot(vp, `${tag}-11-verify-tampered`);
  // fingerprint check by number
  await vp.getByLabel('Pass number').fill(String(id));
  const T = await import('file:///C:/Users/hp/GadgetPass/web/src/terms/terms.ts');
  const fp = T.termsHash(await T.decodeTerms(link.split('?t=')[1]));
  await vp.getByLabel(/Fingerprint/).fill(fp);
  await vp.getByRole('button', { name: 'Check' }).click();
  await vp.getByTestId('fp-result').waitFor();
  check(/Match\./.test(await vp.getByTestId('fp-result').innerText()), `${tag}: fingerprint check matches`);
  await vp.getByLabel(/Fingerprint/).fill(fp.slice(0, -2) + (fp.endsWith('00') ? '11' : '00'));
  await vp.getByRole('button', { name: 'Check' }).click();
  await vp.waitForFunction(() => /No match/.test(document.querySelector('[data-testid=fp-result]')?.textContent || ''));
  check(true, `${tag}: wrong fingerprint is rejected`);

  // tampered link (second pass is not needed: change the terms in the link of the accepted pass)
  const bad = await mk(w, h); const bp = bad.p;
  const mangled = link.replace(/\?t=(.)/, (m, c) => '?t=' + (c === 'A' ? 'B' : 'A'));
  await bp.goto(mangled); await settle(bp);
  const txt = await bp.locator('main').innerText();
  check(/damaged|do not match|missing/i.test(txt), `${tag}: mangled link shows a warning`);
  await shot(bp, `${tag}-12-tampered-link`, false);
  // link without terms
  await bp.goto(BASE + '/app.html#/p/' + id); await settle(bp);
  check(/full terms are missing/i.test(await bp.locator('main').innerText()), `${tag}: link without terms shows a warning`);
  for (const x of [shop, buyer, v, bad]) await x.c.close();
  if (!first) break;
}
await browser.close();
console.log(fails ? `FAILED: ${fails}` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
