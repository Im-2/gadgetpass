import { chromium } from 'playwright-core';
const BASE = 'https://gadgetpass.vercel.app'; const OUT = 'C:/Users/hp/GadgetPass/web/shots/vercel';
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h } })).newPage();
  await p.goto(BASE + '/'); await p.waitForTimeout(2000);
  await p.screenshot({ path: `${OUT}/${tag}-landing-hero.png` });
  ok(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Inter') && [...document.fonts].some((f) => f.status === 'loaded'); }), `${tag}: Inter font loaded`);
  // scroll animations: reveal elements below the fold start hidden, become visible after scrolling
  const total = await p.locator('[data-reveal]').count();
  const before = await p.locator('[data-reveal].is-in').count();
  for (let y = 0; y < 9000; y += 500) { await p.mouse.wheel(0, 500); await p.waitForTimeout(120); }
  await p.waitForTimeout(800);
  const after = await p.locator('[data-reveal].is-in').count();
  ok(after > before && after >= total * 0.8, `${tag}: scroll reveals ${before} -> ${after} of ${total}`);
  await p.waitForTimeout(1500);
  const imgs = await p.$$eval('img', (is) => is.map((i) => [i.currentSrc.split('/').pop(), i.complete && i.naturalWidth > 0]));
  console.log(tag, JSON.stringify(imgs.filter(i=>!i[1])));
  ok(imgs.length > 0 && imgs.every((i) => i[1]), `${tag}: ${imgs.length} images loaded`);
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(500);
  // FAQ
  const faq = p.locator('#faq details, #faq [aria-expanded], #faq summary, #faq button').first();
  if (await faq.count()) { await faq.scrollIntoViewIfNeeded(); await faq.click(); await p.waitForTimeout(600); ok(true, `${tag}: FAQ item clicked`); await p.locator('#faq').screenshot({ path: `${OUT}/${tag}-faq-open.png` }); } else ok(false, `${tag}: FAQ control found`);
  // header links
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  if (tag === 'phone') { await p.locator('.nav__toggle').click(); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${tag}-menu.png`, clip: { x: 0, y: 0, width: w, height: 420 } }); }
  const scope = tag === 'phone' ? p.locator('#nav-menu') : p.locator('.nav__links');
  const hrefs = await scope.locator('a').evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute('href')]));
  console.log(tag, 'header links', JSON.stringify(hrefs));
  for (const [t, href] of hrefs.filter((x) => x[1].startsWith('#'))) {
    if (tag === 'phone' && (await p.locator('.nav__toggle').getAttribute('aria-expanded')) !== 'true') await p.locator('.nav__toggle').click();
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
    await scope.getByRole('link', { name: t, exact: true }).click(); await p.waitForTimeout(1200);
    const top = await p.locator(href).evaluate((e) => e.getBoundingClientRect().top);
    ok(top > -50 && top < h * 0.6, `${tag}: header "${t}" scrolls to ${href} (top ${Math.round(top)})`);
  }
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  if (tag === 'phone' && (await p.locator('.nav__toggle').getAttribute('aria-expanded')) !== 'true') await p.locator('.nav__toggle').click();
  await p.locator('header a[href="app.html#/"]:visible').first().click(); await p.waitForTimeout(1500);
  ok(/app\.html#\//.test(p.url()) && /not live yet/i.test(await p.locator('main').innerText()), `${tag}: Open app -> app start screen, says not live (${p.url()})`);
  await p.screenshot({ path: `${OUT}/${tag}-start.png` });
  await p.getByRole('button', { name: /Continue as shop/ }).click(); await p.waitForTimeout(800);
  ok(/not live yet/i.test(await p.locator('main').innerText()) && !(await p.getByRole('button', { name: /connect/i }).count()), `${tag}: Continue as shop -> not live page, no wallet button`);
  await p.screenshot({ path: `${OUT}/${tag}-shop-notlive.png` });
  // X link target
  await p.goto(BASE + '/'); const x = p.locator('footer').getByRole('link', { name: /^X/ }); ok((await x.getAttribute('href')) === 'https://x.com/Nuelcrypt' && (await x.getAttribute('rel')).includes('noopener'), `${tag}: footer X link target`);
}
await b.close(); console.log(fails ? 'FAILED ' + fails : 'ALL PASS');
