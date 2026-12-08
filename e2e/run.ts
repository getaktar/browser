/**
 * The Chrome build in a real Chrome for Testing (puppeteer), uploading to a
 * throwaway MinIO. Run with `pnpm test:e2e`; needs the `minio` binary and
 * `npx puppeteer browsers install chrome` once.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as httpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import puppeteer from 'puppeteer';

import { EMPTY_PAYLOAD_HASH, signRequest } from '../src/s3/sigv4.ts';
import { CODE, FULL } from '../test/transferVectors.ts';

const keys = { accessKeyId: 'minioadmin', secretAccessKey: 'minioadmin' };

function freePort(): Promise<number> {
  return new Promise((done) => {
    const server = createServer();
    server.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      server.close(() => done(port));
    });
  });
}

async function s3(method: string, endpoint: string, path: string): Promise<Response> {
  const url = new URL(path, endpoint);
  const headers = signRequest({ method, host: url.host, path: url.pathname, query: [], headers: {}, payloadHash: EMPTY_PAYLOAD_HASH }, keys, 'us-east-1');
  return fetch(url, { method, headers });
}

async function check(name: string, run: () => Promise<void>): Promise<void> {
  await run();
  console.log(`ok - ${name}`);
}

const root = resolve(import.meta.dirname, '..');
const dataDir = mkdtempSync(join(tmpdir(), 'aktar-browser-minio-'));
const port = await freePort();
const minio = spawn('minio', ['server', dataDir, '--address', `127.0.0.1:${port}`, '--console-address', `127.0.0.1:${await freePort()}`, '--quiet'], {
  env: { ...process.env, MINIO_ROOT_USER: keys.accessKeyId, MINIO_ROOT_PASSWORD: keys.secretAccessKey },
  stdio: 'ignore',
});
const endpoint = `http://127.0.0.1:${port}`;
// A page to capture and an image to right-click, on another origin than MinIO.
const site = httpServer((request, response) => {
  if (request.url === '/pixel.png') {
    response.writeHead(200, { 'Content-Type': 'image/png' });
    response.end(Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000030101000a2db4350000000049454e44ae426082', 'hex'));
    return;
  }
  if (request.url === '/long') {
    // A page three screens and a half tall, with a fixed header that must show only once.
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><title>Long</title><body style="margin:0"><header style="position:fixed;top:0;height:40px;width:100%;background:#f00"></header><div style="height:2800px;background:linear-gradient(#00f,#0f0)"></div></body>');
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><title>Page</title><h1 style="font:48px sans-serif">Aktar e2e</h1><img src="/pixel.png">');
});
site.listen(0, '127.0.0.1');
await once(site, 'listening');
const siteURL = `http://127.0.0.1:${(site.address() as { port: number }).port}/`;

let failed = false;
// The assertions read English text: --lang sets it on Windows and Linux, AppleLanguages on a Mac set to another language.
const english = ['--lang=en-US', ...(process.platform === 'darwin' ? ['-AppleLanguages', '(en-US)'] : [])];
const browser = await puppeteer.launch({ headless: true, pipe: true, enableExtensions: [join(root, '.e2e', 'chrome')], args: ['--no-first-run', ...english] });
try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${endpoint}/minio/health/live`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok((await s3('PUT', endpoint, '/e2e')).ok, 'bucket created');

  const worker = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'));
  const extensionId = new URL(worker.url()).host;
  const options = await browser.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);

  await check('the options page opens with no destination', async () => {
    await options.waitForSelector('#destinations li');
    assert.match(await options.$eval('#destinations', (el) => el.textContent ?? ''), /No destinations yet/);
  });

  await check('a transfer link opens with its code', async () => {
    await options.$eval('#transfer-link', (el, v) => ((el as HTMLTextAreaElement).value = v), FULL);
    await options.type('#transfer-code', CODE);
    await options.click('#transfer-open');
    await options.waitForSelector('#transfer-confirm:not(.hidden)');
    assert.match(await options.$eval('#transfer-summary', (el) => el.textContent ?? ''), /Screenshots/);
  });

  // The MinIO destination goes straight into storage: adding one by hand needs a permission prompt nobody can click here.
  await options.evaluate(
    async (destination, credentials) => {
      await chrome.storage.local.set({ destinations: [destination], [`credentials:${destination.id}`]: credentials, defaultDestinationId: destination.id });
    },
    { id: '11111111-2222-3333-4444-555555555555', name: 'E2E MinIO', preset: 'minIO', endpoint, region: 'us-east-1', bucket: 'e2e', publicBaseURL: `${endpoint}/e2e`, objectPathTemplate: 'browser/{filename}-{short}.{ext}', forcePathStyle: true },
    keys,
  );
  await options.reload();

  await check('files picked on the options page upload and get links', async () => {
    const file = join(dataDir, '..', `aktar-e2e-${port}.txt`);
    writeFileSync(file, 'Çağrı was here\n');
    const input = await options.$('#files');
    await (input as unknown as { uploadFile(path: string): Promise<void> }).uploadFile(file);
    await options.waitForSelector('#upload-results li a', { timeout: 15000 });
    const link = await options.$eval('#upload-results li a', (el) => (el as HTMLAnchorElement).href);
    assert.match(link, new RegExp(`^${endpoint}/e2e/browser/aktar-e2e-${port}-[0-9A-Za-z]{7}\\.txt$`));
    const key = new URL(link).pathname;
    const head = await s3('HEAD', endpoint, key);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-type'), 'text/plain; charset=utf-8');
    rmSync(file);
  });

  await check('capturing a tab uploads a PNG and copies its link', async () => {
    const page = await browser.newPage();
    await page.goto(siteURL);
    await page.bringToFront();
    const windowId = await options.evaluate(async (url) => (await chrome.tabs.query({ url })).at(0)?.windowId, siteURL);
    await options.evaluate((id) => chrome.runtime.sendMessage({ type: 'capture', windowId: id }), windowId);
    const recent = await options.waitForFunction(
      async () => {
        const list = ((await chrome.storage.local.get('recent')).recent ?? []) as { url: string; filename: string }[];
        return list.find((r) => r.filename.startsWith('Screenshot')) ?? false;
      },
      { timeout: 15000, polling: 250 },
    );
    const shot = (await recent.jsonValue()) as { url: string };
    const head = await s3('HEAD', endpoint, new URL(shot.url).pathname);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-type'), 'image/png');
    await page.close();
  });

  await check('capturing a full page uploads one tall PNG', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 800, height: 800, deviceScaleFactor: 1 });
    await page.goto(`${siteURL}long`);
    await page.bringToFront();
    const tabId = await options.evaluate(async (url) => (await chrome.tabs.query({ url })).at(0)?.id, `${siteURL}long`);
    const before = ((await options.evaluate(async () => (await chrome.storage.local.get('recent')).recent ?? [])) as unknown[]).length;
    await options.evaluate((id) => chrome.runtime.sendMessage({ type: 'capture-full-page', tabId: id }), tabId);
    const recent = await options.waitForFunction(
      async (count) => {
        const list = ((await chrome.storage.local.get('recent')).recent ?? []) as { url: string }[];
        return list.length > count ? list[0] : false;
      },
      { timeout: 20000, polling: 250 },
      before,
    );
    const shot = (await recent.jsonValue()) as { url: string };
    const response = await s3('GET', endpoint, new URL(shot.url).pathname);
    assert.equal(response.status, 200);
    const png = new Uint8Array(await response.arrayBuffer());
    const view = new DataView(png.buffer);
    // IHDR: width at byte 16, height at byte 20.
    assert.equal(view.getUint32(20), 2800, 'the picture is as tall as the page');
    // The fixed red header is at the top only: further down, the page's own colours show.
    const reds = await options.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      return [10, 820, 1620, 2790].map((y) => {
        const [r, g, b] = context.getImageData(5, y, 1, 1).data;
        return r > 200 && g < 50 && b < 50;
      });
    }, Buffer.from(png).toString('base64'));
    assert.deepEqual(reds, [true, false, false, false], 'the fixed header shows once');
    assert.equal(await page.evaluate(() => scrollY), 0, 'the page scrolls back');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('header')!).visibility), 'visible', 'the header shows again');
    await page.close();
  });
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await browser.close();
  site.close();
  const exited = once(minio, 'exit');
  minio.kill();
  await exited;
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
