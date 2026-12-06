import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:4174';
const OUT = process.env.OUT || 'C:/Users/hp/GadgetPass/web/shots/pages';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const origin = new URL(BASE).origin;
for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  const c = await browser.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage();
  const bad = [], off = [], errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  p.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
  p.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) off.push(r.url()); });
  await p.goto(BASE + '/'); await p.waitForTimeout(1500);
  await p.locator('footer').scrollIntoViewIfNeeded(); await p.waitForTimeout(1200);
  await p.locator('footer').screenshot({ path: `${OUT}/${tag}-footer-landing.png` });
  const links = await p.$$eval('footer a', (as) => as.map((a) => [a.textContent.trim(), a.getAttribute('href'), a.target]));
  console.log(tag, JSON.stringify(links));
  const names = links.map((l) => l[0].replace(/ \(opens.*/, ''));
  ok(['Docs', 'Privacy', 'X', 'GitHub'].every((n) => names.includes(n)), `${tag}: footer has Docs, Privacy, X, GitHub`);
  ok(!(await p.locator('footer').innerText()).match(/Contact|Terms|Instagram|YouTube|placeholder|@/i), `${tag}: no Contact/Terms/placeholder socials/email`);
  for (const [name, route, h1] of [['docs', '/docs', 'How GadgetPass works'], ['privacy', '/privacy', 'Privacy']]) {
    await p.goto(BASE + '/'); await p.locator('footer').getByRole('link', { name: new RegExp('^' + (name === 'docs' ? 'Docs' : 'Privacy')) }).click(); await p.waitForTimeout(1200);
    ok(new URL(p.url()).hash === '#' + route, `${tag}: footer ${name} -> ${route}`);
    ok(await p.locator('h1').innerText() === h1, `${tag}: ${name} h1`);
    await p.screenshot({ path: `${OUT}/${tag}-${name}-top.png` });
    // contents links scroll
    const first = await p.locator('.prose__toc button').nth(3).innerText();
    await p.locator('.prose__toc button').nth(3).click(); await p.waitForTimeout(900);
    const y = await p.locator('.prose__sec h2').nth(3).evaluate((e) => e.getBoundingClientRect().top);
    ok(y < 250 && y > -10, `${tag}: ${name} contents link "${first}" scrolls to its section (top ${Math.round(y)})`);
    ok(new URL(p.url()).hash === '#' + route, `${tag}: ${name} hash route unchanged after contents click`);
    await p.screenshot({ path: `${OUT}/${tag}-${name}-section.png` });
    await p.screenshot({ path: `${OUT}/${tag}-${name}-full.png`, fullPage: true });
    const wide = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    ok(!wide, `${tag}: ${name} no horizontal page scroll`);
    await p.locator('footer').scrollIntoViewIfNeeded(); await p.waitForTimeout(500);
    await p.locator('footer').screenshot({ path: `${OUT}/${tag}-footer-${name}.png` });
  }
  // app pages
  for (const r of ['/', '/shop', '/buyer', '/repairer', '/verify', '/p/1', '/shop/new']) {
    await p.goto(BASE + '/app.html#' + r); await p.reload(); await p.waitForTimeout(900);
    const txt = await p.locator('main').innerText(); const live = /not live yet|Who are you today/i.test(txt);
    const connect = await p.getByRole('button', { name: /Connect wallet/ }).count();
    ok(live && connect === 0, `${tag}: app ${r} says not live, no Connect wallet`);
    if (r === '/') await p.screenshot({ path: `${OUT}/${tag}-app-start.png` });
    if (r === '/shop') await p.screenshot({ path: `${OUT}/${tag}-app-shop.png` });
  }
  console.log(tag, 'off-origin requests:', JSON.stringify(off), '| 4xx/5xx:', JSON.stringify(bad), '| errors:', JSON.stringify(errs));
  ok(off.length === 0 && bad.length === 0 && errs.length === 0, `${tag}: no off-origin requests, no HTTP errors, no console errors`);
  await c.close();
}
await browser.close(); console.log(fails ? `FAILED ${fails}` : 'ALL PASS'); process.exit(fails ? 1 : 0);
