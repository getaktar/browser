// Builds dist/chrome (Chrome, Edge) and dist/firefox from the same code.
//   node build.mjs            development build of both
//   node build.mjs production minified, plus zips in dist/ for the stores
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';

const production = process.argv[2] === 'production';
// The end-to-end test's build: all hosts granted up front (no permission prompts to click), written to .e2e/.
const e2e = process.argv[2] === 'e2e';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

const base = {
  manifest_version: 3,
  name: '__MSG_name__',
  short_name: 'Aktar',
  description: '__MSG_description__',
  default_locale: 'en',
  version,
  homepage_url: 'https://getaktar.com',
  icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
  action: { default_popup: 'popup.html', default_title: 'Aktar', default_icon: { 16: 'icons/16.png', 32: 'icons/32.png' } },
  options_ui: { page: 'options.html', open_in_tab: true },
  // Only the hosts of the destinations the user adds (and image hosts they allow), asked for at that moment.
  optional_host_permissions: ['https://*/*', 'http://*/*'],
  commands: {
    'capture-visible': { suggested_key: { default: 'Alt+Shift+U' }, description: '__MSG_captureCommand__' },
    'capture-full-page': { suggested_key: { default: 'Alt+Shift+F' }, description: '__MSG_captureFullPageCommand__' },
  },
};

const targets = {
  chrome: {
    ...base,
    minimum_chrome_version: '116',
    background: { service_worker: 'background.js' },
    permissions: ['contextMenus', 'storage', 'activeTab', 'scripting', 'notifications', 'offscreen'],
  },
  firefox: {
    ...base,
    background: { scripts: ['background.js'] },
    permissions: ['contextMenus', 'storage', 'activeTab', 'scripting', 'notifications', 'clipboardWrite'],
    browser_specific_settings: {
      gecko: {
        id: 'browser@getaktar.com',
        strict_min_version: '128.0',
        // Nothing goes to Aktar or anyone else: files go only to the user's own bucket.
        data_collection_permissions: { required: ['none'] },
      },
    },
  },
};

for (const [name, manifest] of Object.entries(targets)) {
  if (e2e && name !== 'chrome') continue;
  if (e2e) manifest.host_permissions = ['<all_urls>'];
  const out = e2e ? `.e2e/${name}` : `dist/${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync('static', out, { recursive: true });
  if (name === 'firefox') {
    rmSync(`${out}/offscreen.html`);
  }
  await esbuild.build({
    entryPoints: { background: 'src/background.ts', popup: 'src/popup.ts', options: 'src/options.ts', ...(name === 'chrome' ? { offscreen: 'src/offscreen.ts' } : {}) },
    bundle: true,
    format: 'iife',
    target: name === 'chrome' ? 'chrome116' : 'firefox128',
    outdir: out,
    // Firefox's reviewers read the code, and minified code would need a separate source upload.
    minify: production && name === 'chrome',
    sourcemap: production ? false : 'inline',
    logLevel: 'warning',
  });
  writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  if (production) {
    const zip = `aktar-${name}-${version}.zip`;
    rmSync(`dist/${zip}`, { force: true });
    execFileSync('zip', ['-qr', `../${zip}`, '.'], { cwd: out });
    console.log(`dist/${zip}`);
  }
}
