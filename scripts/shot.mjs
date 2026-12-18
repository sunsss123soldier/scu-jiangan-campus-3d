import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url)) + '/..';
const outDir = join(root, 'shots');
mkdirSync(outDir, { recursive: true });

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.URL || 'http://127.0.0.1:5173/';

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith('--'));
const full = process.env.FULL === '1';

let shots = [
  ['overview', 15.55],
  ['library', 15.55],
  ['teach1', 15.55],
  ['pavilion', 15.55],
  ['waterhall', 15.55],
  ['gjc', 16.6],
  ['admin', 17.2],
  ['longbridge', 17.5],
  ['qingchun', 18.32],
  ['gym', 20.5],
  ['hill', 15.55],
  ['eastgate', 15.55],
];
if (only.length) shots = shots.filter((s) => only.includes(s[0]));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage',
    '--no-sandbox',
    '--window-size=1600,1000',
  ],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
});

const page = await browser.newPage();
const problems = [];
page.on('console', async (msg) => {
  if (msg.type() === 'error' || msg.type() === 'warning') {
    const parts = [];
    for (const arg of msg.args()) {
      try { parts.push(await arg.evaluate((v) => (v && v.stack) ? v.stack : String(v))); } catch { parts.push('?'); }
    }
    console.log('[console]', msg.type(), msg.text().slice(0, 300), parts.join(' | ').slice(0, 1200));
  }
});
page.on('pageerror', (err) => {
  problems.push(String(err));
  console.log('[pageerror]', String(err).slice(0, 1200));
});
page.on('requestfailed', (req) => {
  console.log('[requestfailed]', req.url(), req.failure() && req.failure().errorText);
});

const t0 = Date.now();
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
try {
  await page.waitForFunction('window.__campus && window.__campus.ready === true', { timeout: 180000, polling: 250 });
} catch (e) {
  const dump = await page.evaluate(() => ({
    loader: document.querySelector('#loaderText') && document.querySelector('#loaderText').textContent,
    fatal: document.querySelector('#fatal') && document.querySelector('#fatal').textContent,
    campus: !!window.__campus,
    ready: window.__campus ? window.__campus.ready : null,
  }));
  console.log('WAIT FAILED', JSON.stringify(dump));
  await page.screenshot({ path: join(outDir, 'error.png') });
  await browser.close();
  process.exit(1);
}
console.log('ready in', ((Date.now() - t0) / 1000).toFixed(1), 's');

if (full) {
  await page.evaluate(() => window.__campus.hideUI());
}
for (const [id, hours] of shots) {
  const ok = await page.evaluate((sid, h) => window.__campus.snap(sid, h), id, hours);
  await new Promise((r) => setTimeout(r, 1200));
  const file = join(outDir, `${id}${full ? '-x' : ''}.png`);
  await page.screenshot({ path: file });
  console.log('shot', id, hours, ok ? 'ok' : 'MISS', '->', file);
}

const state = await page.evaluate(() => window.__campus.state());
console.log('state', JSON.stringify(state));

if (problems.length) console.log('PAGE ERRORS:', problems.length);
await browser.close();