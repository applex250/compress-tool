/* E2E：驱动系统 Chrome 无头浏览器，走真实文件选择与压缩流程 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const exe = existsSync(chrome) ? chrome : edge;

const shots = path.join(root, 'test', 'shots');
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });

const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + String(e)));

await page.goto('http://localhost:5173/');
await page.waitForLoadState('domcontentloaded');
await page.waitForSelector('.dropzone', { timeout: 10000 });

const results = {};

async function runTab({ key, tabSel, prefix, files }) {
  await page.click(tabSel);
  await page.setInputFiles(`#${prefix}-input`, files.map((f) => path.join(root, 'test-assets', f)));
  await page.waitForSelector(`#${prefix}-list .file-card`, { timeout: 15000 });
  await page.waitForTimeout(2000); // 等 describe()（时长/缩略图）完成

  const before = await page.$$eval(`#${prefix}-list .f-meta`, (els) => els.map((e) => e.textContent.trim()));
  await page.click(`#${prefix}-start`);

  await page.waitForFunction((p) => {
    const cards = document.querySelectorAll(`#${p}-list .file-card`);
    if (!cards.length) return false;
    return [...cards].every((c) => {
      const bar = c.querySelector('.f-bar');
      return bar && (bar.classList.contains('done') || bar.classList.contains('err'));
    });
  }, prefix, { timeout: 180000, polling: 250 });

  const after = await page.$$eval(`#${prefix}-list .file-card`, (els) => els.map((e) => {
    const bar = e.querySelector('.f-bar');
    return {
      name: e.querySelector('.f-name')?.textContent,
      meta: e.querySelector('.f-meta')?.textContent.trim(),
      state: bar?.classList.contains('done') ? 'done' : bar?.classList.contains('err') ? 'error' : 'other',
      hasDownload: !!e.querySelector('.f-btn:not(.stop)'),
    };
  }));
  const summary = await page.$eval(`#${prefix}-summary`, (e) => e.textContent.trim());
  await page.screenshot({ path: path.join(shots, `${key}.png`), fullPage: true });
  results[key] = { before, after, summary };
}

await runTab({ key: 'video', tabSel: '#tab-video', prefix: 'v', files: ['test-video.mp4'] });
await runTab({ key: 'image', tabSel: '#tab-image', prefix: 'i', files: ['test-image.png', 'test-photo.jpg'] });
await runTab({ key: 'audio', tabSel: '#tab-audio', prefix: 'a', files: ['test-audio.wav'] });

/* 真实大文件用例（可选）：REAL_VIDEO=path node test/e2e.mjs */
if (process.env.REAL_VIDEO) {
  const realFile = process.env.REAL_VIDEO;
  const prefix = 'v';
  await page.click('#tab-video');
  await page.setInputFiles(`#${prefix}-input`, realFile);
  await page.waitForSelector(`#${prefix}-list .file-card`, { timeout: 30000 });
  await page.waitForTimeout(3000);
  const before = await page.$$eval(`#${prefix}-list .f-meta`, (els) => els.map((e) => e.textContent.trim()));
  const t0 = Date.now();
  await page.click(`#${prefix}-start`);
  await page.waitForFunction((p) => {
    const cards = document.querySelectorAll(`#${p}-list .file-card`);
    if (!cards.length) return false;
    return [...cards].every((c) => {
      const bar = c.querySelector('.f-bar');
      return bar && (bar.classList.contains('done') || bar.classList.contains('err'));
    });
  }, prefix, { timeout: 600000, polling: 500 });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const after = await page.$$eval(`#${prefix}-list .file-card`, (els) => els.map((e) => ({
    name: e.querySelector('.f-name')?.textContent,
    meta: e.querySelector('.f-meta')?.textContent.trim(),
    state: e.querySelector('.f-bar')?.classList.contains('done') ? 'done' : 'error',
  })));
  results.realVideo = { before, after, seconds: secs };
}

console.log(JSON.stringify({ results, errors }, null, 2));
await browser.close();
