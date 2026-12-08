// Browser smoke test against the Vite dev server using the system's Edge/Chrome (no download).
// Usage: npm run dev   (in another terminal)   then   node tests/e2e/smoke.mjs [outDir]
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';

const out = resolve(process.argv[2] ?? 'tests/e2e/out');
mkdirSync(out, { recursive: true });
const candidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const executablePath = candidates.find(existsSync);
const browser = await puppeteer.launch({ executablePath, headless: true, defaultViewport: { width: 1280, height: 800 } });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: out });

const step = (s) => console.log('•', s);
const shot = (n) => page.screenshot({ path: join(out, `${n}.png`) });

await page.goto('http://localhost:1420/?open=/tests/fixtures/sample.pdf');
await page.waitForSelector('.page canvas', { timeout: 20000 });
await page.waitForSelector('.textLayer span', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 500));
step(`opened: ${await page.$$eval('.page', (p) => p.length)} pages, ${await page.$$eval('.thumb', (t) => t.length)} thumbs`);
await shot('1-open');

const box = await (await page.$('.page canvas')).boundingBox();

// Add text
await page.keyboard.press('t');
await page.mouse.click(box.x + 120, box.y + 300);
await page.keyboard.type('Héllo Folio ñ');
await page.keyboard.press('Escape');
const texts = await page.$$eval('.overlay .textbox', (els) => els.map((e) => e.textContent));
step(`text boxes: ${JSON.stringify(texts)}`);

// Rectangle
await page.keyboard.press('r');
await page.mouse.move(box.x + 300, box.y + 400);
await page.mouse.down();
await page.mouse.move(box.x + 450, box.y + 480, { steps: 5 });
await page.mouse.up();
// Draw
await page.keyboard.press('d');
await page.mouse.move(box.x + 100, box.y + 500);
await page.mouse.down();
for (let i = 0; i < 20; i++) await page.mouse.move(box.x + 100 + i * 8, box.y + 500 + Math.sin(i / 2) * 20);
await page.mouse.up();
// Check stamp
await page.evaluate(() => 0);
await page.keyboard.press('Escape');
await page.keyboard.press('v');
step(`objects on page: ${await page.$$eval('.overlay .obj', (o) => o.length)}`);
step(`status: ${await page.$eval('.statusbar', (e) => e.textContent)}`);

// Undo / redo
await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
const afterUndo = await page.$$eval('.overlay .obj', (o) => o.length);
await page.keyboard.down('Control'); await page.keyboard.press('y'); await page.keyboard.up('Control');
step(`undo → ${afterUndo} objects, redo → ${await page.$$eval('.overlay .obj', (o) => o.length)}`);

// Select & move the text box
const tb = await (await page.$('.overlay .textbox')).boundingBox();
await page.mouse.move(tb.x + 5, tb.y + 5);
await page.mouse.down();
await page.mouse.move(tb.x + 60, tb.y + 45, { steps: 5 });
await page.mouse.up();
const tb2 = await (await page.$('.overlay .textbox')).boundingBox();
step(`moved text box by ${Math.round(tb2.x - tb.x)},${Math.round(tb2.y - tb.y)}; handles: ${await page.$$eval('.handle', (h) => h.length)}; props: ${await page.$eval('.props h3', (h) => h.textContent).catch(() => 'none')}`);
await shot('2-edits');

// Find
await page.keyboard.down('Control'); await page.keyboard.press('f'); await page.keyboard.up('Control');
await page.keyboard.type('lazy dog');
await new Promise((r) => setTimeout(r, 1500));
step(`find: ${await page.$eval('.findbar .count', (e) => e.textContent)}; hits drawn: ${await page.$$eval('.search-hit', (h) => h.length)}`);
await shot('3-find');
await page.keyboard.press('Escape');

// Zoom
await page.keyboard.down('Control'); await page.keyboard.press('1'); await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 400));
step(`zoom: ${await page.$eval('.zoom-input', (e) => e.value)}`);

// Rotate current page & save (browser mode downloads the file)
await page.click('.page', { offset: { x: 50, y: 50 } }).catch(() => {});
await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 4000));
const pdfs = readdirSync(out).filter((f) => f.endsWith('.pdf'));
step(`downloaded: ${pdfs.join(', ') || 'none'}`);
if (pdfs.length) {
  const saved = await PDFDocument.load(readFileSync(join(out, pdfs[0])));
  step(`saved PDF re-opens with pdf-lib: ${saved.getPageCount()} pages`);
}
step(`objects after save (baked in): ${await page.$$eval('.overlay .obj', (o) => o.length)}`);
await page.waitForSelector('.page canvas', { timeout: 10000 });
await new Promise((r) => setTimeout(r, 800));
await page.waitForSelector('.textLayer span', { timeout: 10000 });
await new Promise((r) => setTimeout(r, 800));
const layerText = await page.$eval('.textLayer', (e) => e.textContent);
step(`saved text extractable by pdf.js: ${layerText.includes('Héllo Folio ñ') ? 'YES' : 'NO'}`);
step(`app fits viewport: ${await page.evaluate(() => document.querySelector('.app').scrollWidth <= innerWidth)}`);
await shot('4-saved');

console.log(errors.length ? `console errors:\n  ${errors.join('\n  ')}` : 'no console errors');
await browser.close();
