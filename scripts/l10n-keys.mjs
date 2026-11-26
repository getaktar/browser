// Lists every string passed to t() in src and every data-t text in static/*.html, for l10n/*.json.
// `node scripts/l10n-keys.mjs l10n/tr.json` lists the ones that file lacks.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

const keys = new Set();
for (const file of files(join(import.meta.dirname, '..', 'src'))) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(match[1].replace(/\\'/g, "'"));
  for (const match of text.matchAll(/plural\([^,]+,\s*'((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'/g)) {
    keys.add(match[1]);
    keys.add(match[2]);
  }
}
for (const name of readdirSync(join(import.meta.dirname, '..', 'static')).filter((f) => f.endsWith('.html'))) {
  const text = readFileSync(join(import.meta.dirname, '..', 'static', name), 'utf8');
  for (const match of text.matchAll(/data-t(?:-placeholder|-title)?="([^"]*)"/g)) keys.add(match[1]);
}
const bundle = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : null;
const missing = [...keys].filter((key) => !bundle || !(key in bundle));
console.log(JSON.stringify(missing, null, 2));
if (bundle && missing.length) process.exit(1);
