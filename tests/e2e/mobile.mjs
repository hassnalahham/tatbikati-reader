// Phone-size visual check (390×844, touch). Starts its own Vite server on 1422.
// Usage: node tests/e2e/mobile.mjs  → screenshots in tests/e2e/out-mobile
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = resolve('tests/e2e/out-mobile');
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'vite.config.ts', server: { port: 1422, strictPort: true }, logLevel: 'error' });
await server.listen();
const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await puppeteer.launch({ executablePath, headless: true });
const errors = [];
const shot = (name) => browser.pages().then(() => page.screenshot({ path: join(out, `${name}.png`) }));
let page;
try {
  page = await browser.newPage();
  await page.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36' });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('http://localhost:1422/');
  await page.waitForSelector('.empty h1');
  await new Promise((r) => setTimeout(r, 400));
  await shot('1-start');
  await page.goto('http://localhost:1422/?open=/tests/fixtures/sample.pdf');
  await page.waitForSelector('.page canvas', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 800));
  await shot('2-document');
  await page.keyboard.press('r'); // shape tool → options sheet
  await new Promise((r) => setTimeout(r, 300));
  await shot('3-tool-sheet');
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.keyboard.press('s'); // signature dialog
  await page.waitForSelector('.dialog');
  await new Promise((r) => setTimeout(r, 300));
  await shot('4-dialog');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  console.log('horizontal page overflow:', overflow);
} finally {
  await browser.close();
  await server.close();
}
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors');
console.log('screens in', out);
