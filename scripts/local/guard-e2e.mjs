import { chromium } from 'playwright-core';
const BASE = process.env.BASE || 'http://127.0.0.1:4173'; const OUT = 'C:/Users/hp/GadgetPass/web/shots/guard';
import fs from 'node:fs'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
for (const [tag, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => { fails++; console.log('PAGEERROR', e.message); });
  await p.goto(BASE + '/app.html#/shop/new'); await p.waitForTimeout(1200);
  await p.getByTestId('connect-button').first().click(); await p.getByTestId('wallet-test-shop').click(); await p.waitForTimeout(600);
  await p.getByLabel('Brand', { exact: true }).fill('Acme'); await p.getByLabel('Model', { exact: true }).fill('P1');
  await p.getByLabel('Serial number or IMEI').fill('356938035640001'); await p.getByLabel('Price', { exact: true }).fill('450');
  const notes = 'Call Ada on 0801 234 5678 or ada@example.com'; await p.getByLabel('Notes (optional)').fill(notes);
  await p.getByLabel('Name shown for them').first().fill('Fix It Ltd');
  await p.waitForTimeout(400);
  ok(await p.locator('#f-notes').locator('xpath=..').getByRole('status').count() === 1, `${tag}: inline warning under Notes`);
  ok((await p.locator('#f-notes').locator('xpath=..').getByRole('status').innerText()).includes('pass link and the PDF'), `${tag}: warning says link and PDF`);
  const create = p.getByRole('button', { name: /Create pass and set aside the deposit/ });
  await create.click(); await p.waitForTimeout(1500);
  ok(await p.getByTestId('personal-guard').isVisible(), `${tag}: Create shows the guard`);
  ok(await p.getByTestId('open-pass').count() === 0, `${tag}: no pass created yet`);
  ok((await p.getByTestId('personal-guard').innerText()).includes('0801 234 5678') && (await p.getByTestId('personal-guard').innerText()).includes('ada@example.com'), `${tag}: guard quotes the phone number and email`);
  ok(await p.locator('#f-notes').inputValue() === notes, `${tag}: text not changed`);
  await p.getByTestId('personal-guard').screenshot({ path: `${OUT}/${tag}-guard.png` });
  await p.getByTestId('guard-edit').click(); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.activeElement?.id) === 'f-notes', `${tag}: Edit moves focus to the Notes field`);
  // editing the text away removes the guard
  await p.getByLabel('Notes (optional)').fill('Battery at 82 percent.'); await p.waitForTimeout(300);
  ok(await p.getByTestId('personal-guard').count() === 0, `${tag}: guard clears once the text is edited`);
  // an email in a repairer label is caught, and so is a phone in the shop name
  await p.getByLabel('Name shown for them').first().fill('Fix It, 08012345678'); await p.getByLabel('Shop name (optional, shown publicly)').fill('Corner Phones'); await p.waitForTimeout(300);
  await create.click(); await p.waitForTimeout(800);
  ok(await p.getByTestId('personal-guard').isVisible(), `${tag}: phone in a repairer name is caught`);
  // confirm: guard goes, still not created until Create is pressed again
  await p.getByTestId('guard-confirm').click(); await p.waitForTimeout(300);
  ok(await p.getByTestId('guard-kept').isVisible() && await p.getByTestId('open-pass').count() === 0, `${tag}: confirming does not create by itself`);
  // changing the flagged text asks again
  await p.getByLabel('Name shown for them').first().fill('Fix It, 08012345679'); await p.waitForTimeout(300);
  ok(await p.getByTestId('guard-kept').count() === 0, `${tag}: a changed flagged text needs a new confirmation`);
  await create.click(); await p.waitForTimeout(500); ok(await p.getByTestId('personal-guard').isVisible(), `${tag}: asks again for the new text`);
  await p.getByTestId('guard-confirm').click(); await p.waitForTimeout(200);
  await create.click(); await p.getByTestId('open-pass').waitFor({ timeout: 150000 });
  const link = await p.getByTestId('open-pass').getAttribute('href'); ok(!!link, `${tag}: pass created after confirmation`);
  // clean text creates straight away
}
{
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(BASE + '/app.html#/shop/new'); await p.waitForTimeout(1200);
  await p.getByTestId('connect-button').first().click(); await p.getByTestId('wallet-test-shop').click(); await p.waitForTimeout(600);
  await p.getByLabel('Brand', { exact: true }).fill('Acme'); await p.getByLabel('Model', { exact: true }).fill('P1');
  await p.getByLabel('Serial number or IMEI').fill('356938035640002'); await p.getByLabel('Price', { exact: true }).fill('450');
  await p.getByLabel('Notes (optional)').fill('Battery at 82 percent. 2024 model.');
  await p.getByRole('button', { name: /Create pass and set aside the deposit/ }).click();
  await p.getByTestId('open-pass').waitFor({ timeout: 150000 }); ok(await p.getByTestId('personal-guard').count() === 0, 'clean text: created with no guard');
}
await browser.close(); console.log(fails ? 'FAILED ' + fails : 'ALL PASS');
