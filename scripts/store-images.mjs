// Store images in store/: three 1280x800 screenshots and the 440x280 promo tile,
// made from the real popup and options page of dist/chrome (run `pnpm build` first).
//   node scripts/store-images.mjs [lang]    (default en)
import puppeteer from 'puppeteer';
import { readFileSync } from 'node:fs';

const lang = process.argv[2] ?? 'en';
const out = new URL('../store/', import.meta.url).pathname;
const icon = 'data:image/png;base64,' + readFileSync(new URL('../static/icons/128.png', import.meta.url)).toString('base64');
const browser = await puppeteer.launch({
  headless: true,
  pipe: true,
  enableExtensions: [new URL('../dist/chrome', import.meta.url).pathname],
  // --lang alone doesn't change the UI language on macOS.
  args: [`--lang=${lang}`, '-AppleLanguages', `(${lang})`],
});
const worker = await browser.waitForTarget((t) => t.type() === 'service_worker');
const id = new URL(worker.url()).host;
const dark = [{ name: 'prefers-color-scheme', value: 'dark' }];

const page = await browser.newPage();
await page.emulateMediaFeatures(dark);
await page.goto(`chrome-extension://${id}/options.html`);
await page.evaluate(async () =>
  chrome.storage.local.set({
    destinations: [
      { id: 'A', name: 'Screenshots (Cloudflare R2)', preset: 'cloudflareR2', endpoint: 'https://x.r2.cloudflarestorage.com', region: 'auto', bucket: 'shots', publicBaseURL: 'https://files.example.com', objectPathTemplate: '{short}.{ext}', forcePathStyle: false },
      { id: 'B', name: 'Docs (Amazon S3)', preset: 'amazonS3', endpoint: 'https://s3.us-east-1.amazonaws.com', region: 'us-east-1', bucket: 'docs', publicBaseURL: 'https://docs.example.com', objectPathTemplate: '{short}.{ext}', forcePathStyle: false },
    ],
    defaultDestinationId: 'A',
    recent: [
      { url: 'https://files.example.com/2026/11/aB3xK9q.png', filename: 'Screenshot 2026-11-26 at 14.30.12.png', destination: 'Screenshots', at: 3 },
      { url: 'https://files.example.com/2026/11/Q7mZp2L.jpg', filename: 'team-photo.jpg', destination: 'Screenshots', at: 2 },
      { url: 'https://docs.example.com/2026/11/k9VwX4e.pdf', filename: 'release-notes.pdf', destination: 'Docs', at: 1 },
    ],
  }),
);

const popup = await browser.newPage();
await popup.emulateMediaFeatures(dark);
await popup.setViewport({ width: 340, height: 430, deviceScaleFactor: 2 });
await popup.goto(`chrome-extension://${id}/popup.html`);
await new Promise((r) => setTimeout(r, 400));
const popupShot = 'data:image/png;base64,' + (await popup.screenshot({ encoding: 'base64' }));

await page.setViewport({ width: 1280, height: 800 });
await page.reload();
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${out}screenshot-2-options.png` });

const scene = (html) =>
  `<!doctype html><html><body style="margin:0;width:1280px;height:800px;font-family:-apple-system,system-ui,sans-serif;background:linear-gradient(135deg,#0b1020,#16233f);color:#fff;overflow:hidden">${html}</body></html>`;
const stage = await browser.newPage();
await stage.setViewport({ width: 1280, height: 800 });
await stage.setContent(
  scene(`
  <div style="position:absolute;left:72px;top:150px;width:560px">
    <img src="${icon}" width="72" height="72" style="border-radius:16px">
    <h1 style="font-size:52px;line-height:1.05;margin:28px 0 18px;letter-spacing:-1px">Your images.<br>Your bucket.<br>Your link.</h1>
    <p style="font-size:21px;line-height:1.5;color:#b9c3d8;margin:0">Right-click an image, capture the page or drop files. They go to your own S3, Cloudflare R2 or Backblaze B2 bucket, and the link is copied.</p>
  </div>
  <img src="${popupShot}" style="position:absolute;right:110px;top:110px;width:400px;border-radius:14px;box-shadow:0 30px 80px rgba(0,0,0,.55);border:1px solid #2a2e36">`),
);
await stage.screenshot({ path: `${out}screenshot-1-popup.png` });
await stage.setContent(
  scene(`
  <div style="position:absolute;left:72px;top:170px;width:520px">
    <h1 style="font-size:46px;line-height:1.1;margin:0 0 18px;letter-spacing:-1px">Right-click any image</h1>
    <p style="font-size:21px;line-height:1.5;color:#b9c3d8;margin:0">Upload Image with Aktar sends it straight to your bucket. No image host, no account, no server in between.</p>
  </div>
  <div style="position:absolute;right:120px;top:150px;width:460px;height:320px;border-radius:14px;background:linear-gradient(135deg,#f6b26b,#e06666 55%,#8e7cc3);box-shadow:0 30px 80px rgba(0,0,0,.45)"></div>
  <div style="position:absolute;right:70px;top:330px;width:300px;background:#22252b;border:1px solid #3a3f48;border-radius:10px;padding:6px 0;font-size:15px;box-shadow:0 20px 50px rgba(0,0,0,.5)">
    <div style="padding:8px 16px;color:#cfd5df">Open image in new tab</div>
    <div style="padding:8px 16px;color:#cfd5df">Save image as…</div>
    <div style="padding:8px 16px;color:#cfd5df">Copy image</div>
    <div style="height:1px;background:#3a3f48;margin:6px 0"></div>
    <div style="padding:8px 16px;background:#2f5fd6;color:#fff;display:flex;gap:10px;align-items:center"><img src="${icon}" width="18" height="18" style="border-radius:4px">Upload Image with Aktar</div>
  </div>`),
);
await stage.screenshot({ path: `${out}screenshot-3-context-menu.png` });
await stage.setViewport({ width: 440, height: 280 });
await stage.setContent(
  `<!doctype html><html><body style="margin:0;width:440px;height:280px;font-family:-apple-system,system-ui,sans-serif;background:linear-gradient(135deg,#0b1020,#1d3a7a);color:#fff;display:flex;align-items:center;gap:22px;padding:0 34px;box-sizing:border-box"><img src="${icon}" width="92" height="92" style="border-radius:20px"><div><div style="font-size:34px;font-weight:700;letter-spacing:-.5px">Aktar</div><div style="font-size:17px;line-height:1.4;color:#c9d3ea;margin-top:6px">Upload to your own<br>S3, R2 or B2 bucket</div></div></body></html>`,
);
await stage.screenshot({ path: `${out}promo-440x280.png` });
await browser.close();
