// Forms + rotated page e2e check. Start `npm run dev` first, then: node tests/e2e/forms.mjs
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';

const out = resolve('tests/e2e/out-forms');
mkdirSync(out, { recursive: true });
const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await puppeteer.launch({ executablePath, headless: true, defaultViewport: { width: 1280, height: 800 } });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: out });
const started = Date.now();

await page.goto('http://localhost:1420/?open=/tests/fixtures/sample.pdf');
await page.waitForSelector('.form-layer input', { timeout: 20000 });
await page.click('.form-layer input');
await page.keyboard.type('Zoë Tester');
await page.click('.form-layer .check');
await page.select('.form-layer select', 'Japan');
console.log('form fields rendered:', await page.$$eval('.form-layer .field', (f) => f.length));

await page.click('body', { offset: { x: 5, y: 790 } });
await page.keyboard.press('PageDown');
await page.keyboard.press('PageDown');
await new Promise((r) => setTimeout(r, 1500));
const pages = await page.$$('.page');
const b = await pages[2].boundingBox();
const b4 = await pages[3].boundingBox();
console.log(`page 3 (/Rotate 90) is ${Math.round(b.width)}x${Math.round(b.height)}; page 4 (CropBox 400x550) is ${Math.round(b4.width)}x${Math.round(b4.height)}`);
await page.screenshot({ path: join(out, 'rotated.png') });

await page.keyboard.down('Control');
await page.keyboard.press('s');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 4000));
const f = readdirSync(out).filter((x) => x.endsWith('.pdf') && statSync(join(out, x)).mtimeMs > started)[0];
const doc = await PDFDocument.load(readFileSync(join(out, f)));
const form = doc.getForm();
console.log('saved name =', form.getTextField('applicant.name').getText(), '| agree =', form.getCheckBox('agree').isChecked(), '| country =', form.getDropdown('country').getSelected());
console.log('page 3 rotation in saved file =', doc.getPage(2).getRotation().angle);
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors');
await browser.close();
