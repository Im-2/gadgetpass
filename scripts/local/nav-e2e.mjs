import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:4173';
const OUT = 'C:/Users/hp/GadgetPass/web/shots/nav';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const fresh = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage(); p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', e.message); }); return { c, p }; };
const hash = (p) => new URL(p.url()).hash;
const inView = (p, sel) => p.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  const phone = tag === 'phone';
  const land = async (p) => { await p.goto(BASE + '/'); await p.waitForTimeout(1500); };
  const openMenu = async (p) => { if (phone && (await p.locator('.nav__toggle').getAttribute('aria-expanded')) !== 'true') { await p.locator('.nav__toggle').click(); await p.waitForTimeout(400); } };
  const link = (p, name) => (phone ? p.locator('#nav-menu') : p.locator('.nav__links')).getByRole('link', { name, exact: true });
  let { c, p } = await fresh(w, h); await land(p);
  await p.screenshot({ path: `${OUT}/${tag}-01-header-and-hero.png` });
  if (phone) { await openMenu(p); await p.screenshot({ path: `${OUT}/${tag}-02-mobile-menu-open.png`, clip: { x: 0, y: 0, width: w, height: 400 } }); }
  // every landing link: scrolls to a real section, or opens the app start
  const hrefs = await p.$$eval('a[href]', (as) => as.map((a) => ({ text: a.textContent.trim().replace(/\s+/g, ' '), href: a.getAttribute('href') })));
  fs.writeFileSync(`${OUT}/${tag}-landing-links.json`, JSON.stringify(hrefs, null, 1));
  for (const l of hrefs) {
    const okHref = l.href === './' || l.href === 'app.html#/' || l.href === '#main' || (l.href.startsWith('#') && (await p.locator(l.href).count()) === 1);
    ok(okHref, `${tag}: landing link "${l.text}" -> ${l.href}`);
  }
  ok(!hrefs.some((l) => /#\/(shop|buyer|verify|repairer)/.test(l.href) || /^(for shops|verify|i'm a shop|i bought|check a pass)/i.test(l.text)), `${tag}: no landing link repeats something inside the app`);
  ok(hrefs.filter((l) => l.href === 'app.html#/').length >= 3, `${tag}: Open app appears in header, hero, banner and footer`);
  // scroll links
  for (const [name, id] of [['Problem', 'problem'], ['How it works', 'how-it-works'], ['Why a chain', 'chain'], ['FAQ', 'faq']]) {
    await land(p); await openMenu(p); await link(p, name).click(); await p.waitForTimeout(1000);
    ok(await inView(p, '#' + id), `${tag}: header "${name}" scrolls to #${id}`);
  }
  await land(p); await p.locator('.hero__more').click(); await p.waitForTimeout(1000); ok(await inView(p, '#how-it-works'), `${tag}: hero "See how it works" scrolls`);
  await land(p); await p.locator('.footer').getByRole('link', { name: 'About' }).click(); await p.waitForTimeout(900); ok(await inView(p, '#problem'), `${tag}: footer About scrolls`);
  await c.close();
  // Open app from each place -> start screen
  for (const [where, sel] of [['header', '.nav__action'], ['hero', '.hero__actions .pill'], ['banner', '.banner .pill'], ['footer', '.footer a[href="app.html#/"]']]) {
    ({ c, p } = await fresh(w, h)); await land(p);
    await p.locator(sel).click(); await p.getByText('Who are you today?').waitFor({ timeout: 8000 });
    ok(true, `${tag}: Open app (${where}) -> start screen`);
    if (where === 'header') {
      await p.waitForTimeout(1200); await p.screenshot({ path: `${OUT}/${tag}-03-app-start-screen.png`, fullPage: true });
      await p.getByRole('link', { name: 'Check a pass' }).last().click(); await p.waitForTimeout(800);
      ok(hash(p).startsWith('#/verify') && (await p.getByText('Check an agreement').count()) > 0, `${tag}: start screen "Check a pass" opens verify`);
      await p.goto(BASE + '/app.html#/'); await p.getByRole('button', { name: 'Continue as shop' }).click(); await p.waitForTimeout(800);
      ok(hash(p) === '#/shop', `${tag}: choose Shop`);
      await p.reload(); await p.goto(BASE + '/app.html#/'); await p.waitForTimeout(1000); ok(hash(p) === '#/shop', `${tag}: role remembered`);
      await p.locator('.appbar .nav__brand').click(); await p.waitForTimeout(900); ok((await p.locator('.hero__title').count()) === 1, `${tag}: app wordmark goes back to the landing page`);
    }
    await c.close();
  }
}
await browser.close();
console.log(fails ? 'FAILED ' + fails : 'ALL PASSED');
