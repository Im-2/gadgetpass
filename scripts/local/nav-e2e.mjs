import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const OUT = 'C:/Users/hp/GadgetPass/web/shots/nav';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const fresh = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage(); p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', e.message); }); return { c, p }; };
const hash = (p) => new URL(p.url()).hash;
const inv = [];
for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  const phone = tag === 'phone';
  const openMenu = async (p) => { if (phone && (await p.locator('.nav__toggle').getAttribute('aria-expanded')) !== 'true') { await p.locator('.nav__toggle').click(); await p.waitForTimeout(400); } };
  const link = (p, name) => (phone ? p.locator('#nav-menu') : p.locator('.nav__links')).getByRole('link', { name, exact: true });
  const land = async (p) => { await p.goto(BASE + '/'); await p.waitForTimeout(1500); };

  // header + menu
  let { c, p } = await fresh(w, h); await land(p);
  await p.screenshot({ path: `${OUT}/${tag}-01-landing-header.png`, clip: { x: 0, y: 0, width: w, height: phone ? 140 : 140 } });
  if (phone) { await openMenu(p); await p.screenshot({ path: `${OUT}/${tag}-02-mobile-menu-open.png`, clip: { x: 0, y: 0, width: w, height: 420 } }); }
  // landing inventory
  inv.push(...(await p.$$eval('a[href]', (as) => as.map((a) => ({ page: 'landing', text: a.textContent.trim().replace(/\s+/g, ' '), href: a.getAttribute('href') })))));
  inv.push(...(await p.$$eval('.soon', (as) => as.map((a) => ({ page: 'landing', text: a.textContent.trim(), href: '(coming soon, not a link)' })))));
  // in-page scroll links
  await openMenu(p); await link(p, 'How it works').click(); await p.waitForTimeout(900);
  ok(await p.locator('#how-it-works').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), `${tag}: How it works scrolls to the section`);
  await openMenu(p); await link(p, 'FAQ').click(); await p.waitForTimeout(900);
  ok(await p.locator('#faq').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), `${tag}: FAQ scrolls to the section`);
  // For shops, Verify
  await land(p); await openMenu(p); await link(p, 'For shops').click(); await p.waitForTimeout(800);
  ok(/app\.html$/.test(new URL(p.url()).pathname) && hash(p) === '#/shop', `${tag}: header "For shops" opens the shop area (${hash(p)})`);
  await p.screenshot({ path: `${OUT}/${tag}-05-shop-area-from-header.png` });
  await land(p); await openMenu(p); await link(p, 'Verify').click(); await p.waitForTimeout(800);
  ok(hash(p).startsWith('#/verify') && (await p.getByText('Check an agreement').count()) > 0, `${tag}: header "Verify" opens verify`);
  await c.close();

  // Open app -> start screen -> remembered
  ({ c, p } = await fresh(w, h)); await land(p);
  await p.locator('.nav__action').click(); await p.getByText('Who are you today?').waitFor(); await p.waitForTimeout(1200);
  ok(true, `${tag}: Open app shows the start screen`);
  await p.screenshot({ path: `${OUT}/${tag}-03-app-start-screen.png`, fullPage: true });
  inv.push(...(await p.$$eval('a[href], button', (as) => as.map((a) => ({ page: 'app start', text: a.textContent.trim().replace(/\s+/g, ' '), href: a.getAttribute('href') ?? '(button)' })))));
  await p.getByRole('button', { name: 'Continue as buyer' }).click(); await p.waitForTimeout(900);
  ok(hash(p) === '#/buyer', `${tag}: choosing Buyer opens the buyer page`);
  await p.screenshot({ path: `${OUT}/${tag}-04-buyer-page.png`, fullPage: true });
  inv.push(...(await p.$$eval('a[href], button', (as) => as.map((a) => ({ page: 'app buyer', text: a.textContent.trim().replace(/\s+/g, ' '), href: a.getAttribute('href') ?? '(button)' })))));
  await p.goto(BASE + '/app.html#/'); await p.reload(); await p.waitForTimeout(1200);
  ok(hash(p) === '#/buyer', `${tag}: role is remembered next time (${hash(p)})`);
  await p.getByLabel('Shop', { exact: true }).check({ force: true }); await p.waitForTimeout(700);
  ok(hash(p) === '#/shop', `${tag}: header role switcher changes role`);
  inv.push(...(await p.$$eval('a[href], button', (as) => as.map((a) => ({ page: 'app shop', text: a.textContent.trim().replace(/\s+/g, ' '), href: a.getAttribute('href') ?? '(button)' })))));
  await p.locator('.appbar .nav__brand').click(); await p.waitForTimeout(1000);
  ok(new URL(p.url()).pathname.endsWith('/') || new URL(p.url()).pathname.endsWith('index.html'), `${tag}: app wordmark goes back to the landing page`);
  ok((await p.locator('.hero__title').count()) === 1, `${tag}: landing page is shown`);
  // buyer open a pass by number
  await p.goto(BASE + '/app.html#/buyer'); await p.waitForTimeout(800);
  await p.getByLabel('Pass number or link').fill('1'); await p.getByRole('button', { name: 'Open', exact: true }).click(); await p.waitForTimeout(1500);
  ok(hash(p) === '#/p/1', `${tag}: buyer can open a pass by number`);
  inv.push(...(await p.$$eval('a[href], button', (as) => as.map((a) => ({ page: 'public pass', text: a.textContent.trim().replace(/\s+/g, ' '), href: a.getAttribute('href') ?? '(button)' })))));
  await p.screenshot({ path: `${OUT}/${tag}-06-public-pass-header.png`, clip: { x: 0, y: 0, width: w, height: 120 } });
  await p.getByRole('link', { name: 'What is GadgetPass?' }).click(); await p.waitForTimeout(800);
  ok((await p.locator('.hero__title').count()) === 1, `${tag}: public pass page links back to the landing page`);
  await c.close();

  // hero buttons
  for (const [name, expect] of [["I'm a shop", '#/shop'], ['I bought a gadget', '#/buyer'], ['Check a pass', '#/verify']]) {
    ({ c, p } = await fresh(w, h)); await land(p);
    await p.locator('.hero__actions').getByRole('link', { name }).click(); await p.waitForTimeout(800);
    ok(hash(p).startsWith(expect), `${tag}: hero "${name}" -> ${hash(p)}`);
    await c.close();
  }
  ({ c, p } = await fresh(w, h)); await land(p);
  await p.screenshot({ path: `${OUT}/${tag}-07-hero-buttons.png` });
  await p.locator('.banner .pill').click(); await p.waitForTimeout(800); ok(hash(p).startsWith('#/verify'), `${tag}: banner button -> verify`);
  for (const [name, expect] of [['For shops', '#/shop'], ['Verify', '#/verify']]) {
    await land(p); await p.locator('.footer').getByRole('link', { name, exact: true }).click(); await p.waitForTimeout(700);
    ok(hash(p).startsWith(expect), `${tag}: footer "${name}" -> ${hash(p)}`);
  }
  await land(p); await p.locator('.footer').getByRole('link', { name: 'About' }).click(); await p.waitForTimeout(700); ok(hash(p) === '#problem', `${tag}: footer About scrolls`);
  await c.close();
  // verify page header on phone has the same menu
  ({ c, p } = await fresh(w, h)); await p.goto(BASE + '/app.html#/verify'); await p.waitForTimeout(1000);
  if (phone) { await p.getByRole('button', { name: 'Open menu' }).click(); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${tag}-08-verify-page-menu.png`, clip: { x: 0, y: 0, width: w, height: 420 } }); }
  await c.close();
}
fs.writeFileSync(OUT + '/links.json', JSON.stringify(inv, null, 1));
await browser.close();
console.log(fails ? 'FAILED ' + fails : 'ALL PASSED');
