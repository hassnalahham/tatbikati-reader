// Visual check: renders key screens in both themes. Starts its own Vite server (port 1421) and
// stops it on exit, so it never collides with `npm run dev`.  Usage: node tests/e2e/screens.mjs
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = resolve('tests/e2e/out-screens');
mkdirSync(out, { recursive: true });
const server = await createServer({ configFile: 'vite.config.ts', server: { port: 1421, strictPort: true }, logLevel: 'error' });
await server.listen();
const executablePath = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const browser = await puppeteer.launch({ executablePath, headless: true, defaultViewport: { width: 1280, height: 800 } });
const errors = [];
try {
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.evaluateOnNewDocument((t) => localStorage.setItem('folio:settings', JSON.stringify({ theme: t })), theme);
    await page.goto('http://localhost:1421/');
    await page.waitForSelector('.empty h1');
    await new Promise((r) => setTimeout(r, 400));
    await page.screenshot({ path: join(out, `${theme}-1-start.png`) });

    await page.goto('http://localhost:1421/?open=/tests/fixtures/sample.pdf');
    await page.waitForSelector('.page canvas', { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 600));
    const box = await (await page.$('.page canvas')).boundingBox();
    await page.keyboard.press('r');
    await page.mouse.move(box.x + 300, box.y + 380);
    await page.mouse.down();
    await page.mouse.move(box.x + 470, box.y + 470, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('v');
    await page.mouse.click(box.x + 300, box.y + 420);
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: join(out, `${theme}-2-editing.png`) });

    await page.keyboard.press('s');
    await page.waitForSelector('.dialog');
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: join(out, `${theme}-3-dialog.png`) });
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors');
console.log('screens in', out);
