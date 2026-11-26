import { t } from './core/i18n.ts';
import { normalizeBaseURL } from './core/publicUrl.ts';
import { formatTransferCodeInput, openTransfer, TransferError, type TransferPayload } from './core/transfer.ts';
import {
  deriveR2Endpoint,
  errorMessage,
  PROVIDER_PRESETS,
  presetDefaultForcePathStyle,
  presetDefaultRegion,
  presetDisplayName,
  type DestinationConfig,
  type ProviderPreset,
} from './core/types.ts';
import { setupL10n, translatePage } from './l10n.ts';
import { originsFor } from './permissions.ts';
import * as store from './store.ts';
import { testConnection, upload } from './uploads.ts';

setupL10n();
translatePage(t);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ALL_SITES = ['https://*/*'];

function say(id: string, text: string, kind: '' | 'ok' | 'error' = ''): void {
  const el = $(id);
  el.className = `status ${kind}`;
  el.textContent = text;
}

function transferMessage(error: unknown): string {
  if (!(error instanceof TransferError)) return errorMessage(error);
  switch (error.kind) {
    case 'notAktar':
      return t('This isn’t an Aktar transfer link.');
    case 'newerVersion':
      return t('This link is from a newer Aktar. Update the extension and try again.');
    case 'wrongCode':
      return t('That code doesn’t open this link. Check it on the other device.');
    case 'expired':
      return t('This link has expired. Share the destination again on the other device.');
  }
}

function linkItem(name: string, url: string): HTMLLIElement {
  const li = document.createElement('li');
  const text = document.createElement('div');
  text.className = 'grow';
  const title = document.createElement('div');
  title.textContent = name;
  const link = document.createElement('a');
  link.className = 'url';
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = url;
  link.style.display = 'block';
  text.append(title, link);
  const copy = document.createElement('button');
  copy.textContent = t('Copy');
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(url);
    copy.textContent = t('Copied');
  });
  li.append(text, copy);
  return li;
}

// MARK: Destinations

async function renderDestinations(): Promise<void> {
  const all = await store.destinations();
  const chosen = await store.defaultDestination();
  const list = $('destinations');
  if (all.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = t('No destinations yet. Add one below.');
    list.replaceChildren(li);
    ($<HTMLDetailsElement>('transfer-box')).open = true;
    return;
  }
  list.replaceChildren(
    ...all.map((d) => {
      const li = document.createElement('li');
      const text = document.createElement('div');
      text.className = 'grow';
      const name = document.createElement('div');
      name.textContent = d.id === chosen?.id ? `${d.name} · ${t('uploads go here')}` : d.name;
      const where = document.createElement('div');
      where.className = 'url';
      where.textContent = `${presetDisplayName(d.preset)} · ${d.publicBaseURL}`;
      text.append(name, where);
      li.append(text);
      if (d.id !== chosen?.id) {
        const use = document.createElement('button');
        use.textContent = t('Use');
        use.addEventListener('click', async () => {
          await store.setDefault(d.id);
          await renderDestinations();
        });
        li.append(use);
      }
      const remove = document.createElement('button');
      remove.className = 'danger';
      remove.textContent = t('Remove');
      remove.addEventListener('click', async () => {
        if (!confirm(t('Remove “{0}” from this browser? Its keys are deleted here. Nothing in the bucket changes.', d.name))) return;
        await store.removeDestination(d.id);
        await renderDestinations();
      });
      li.append(remove);
      return li;
    }),
  );
}

async function added(destination: DestinationConfig): Promise<void> {
  await store.setDefault(destination.id);
  say('destination-status', t('“{0}” is added, and uploads go there now.', destination.name), 'ok');
  await renderDestinations();
}

// Transfer: the link is opened first, then a second click asks for access to its hosts (permission requests need a click).
let opened: TransferPayload | null = null;

$('transfer-code').addEventListener('input', (event) => {
  const input = event.target as HTMLInputElement;
  input.value = formatTransferCodeInput(input.value);
});

$('transfer-open').addEventListener('click', async () => {
  opened = null;
  $('transfer-confirm').classList.add('hidden');
  try {
    opened = await openTransfer($<HTMLTextAreaElement>('transfer-link').value, $<HTMLInputElement>('transfer-code').value);
    $('transfer-summary').textContent = t('“{0}” ({1}). Aktar needs access to {2}.', opened.destination.name, opened.destination.bucket, originsFor(opened.destination).map((o) => o.replace('/*', '')).join(', '));
    $('transfer-confirm').classList.remove('hidden');
    say('destination-status', '');
  } catch (error) {
    say('destination-status', transferMessage(error), 'error');
  }
});

$('transfer-allow').addEventListener('click', async () => {
  if (!opened) return;
  const payload = opened;
  const allowed = await chrome.permissions.request({ origins: originsFor(payload.destination) });
  if (!allowed) {
    say('destination-status', t('Aktar can’t upload without access to the bucket’s address.'), 'error');
    return;
  }
  await store.saveDestination(payload.destination, payload.credentials);
  opened = null;
  $('transfer-confirm').classList.add('hidden');
  $<HTMLTextAreaElement>('transfer-link').value = '';
  $<HTMLInputElement>('transfer-code').value = '';
  await added(payload.destination);
});

// Manual

const preset = $<HTMLSelectElement>('m-preset');
preset.replaceChildren(...PROVIDER_PRESETS.map((p) => new Option(presetDisplayName(p), p)));
function presetChanged(): void {
  const value = preset.value as ProviderPreset;
  $('m-account-row').classList.toggle('hidden', value !== 'cloudflareR2');
  $('m-endpoint-row').classList.toggle('hidden', value === 'cloudflareR2');
  $('m-region-row').classList.toggle('hidden', value === 'cloudflareR2');
  $<HTMLInputElement>('m-region').value = presetDefaultRegion(value);
}
preset.addEventListener('change', presetChanged);
presetChanged();

function manualDestination(): DestinationConfig | string {
  const value = preset.value as ProviderPreset;
  const field = (id: string) => $<HTMLInputElement>(id).value.trim();
  const account = field('m-account');
  if (value === 'cloudflareR2' && !/^[0-9a-f]{32}$/i.test(account)) return t('The account ID is 32 hexadecimal characters.');
  const endpoint = value === 'cloudflareR2' ? deriveR2Endpoint(account) : field('m-endpoint').replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(endpoint)) return t('The endpoint starts with https://');
  const bucket = field('m-bucket');
  if (!bucket) return t('Enter the bucket’s name.');
  const publicURL = field('m-public');
  if (!/^https?:\/\/[^\s/]+/i.test(publicURL)) return t('The public URL starts with https://');
  if (!field('m-key') || !field('m-secret')) return t('Enter both keys.');
  return {
    id: crypto.randomUUID().toUpperCase(),
    name: `${presetDisplayName(value)} · ${bucket}`,
    preset: value,
    accountID: value === 'cloudflareR2' ? account : null,
    endpoint,
    region: value === 'cloudflareR2' ? 'auto' : field('m-region') || presetDefaultRegion(value),
    bucket,
    publicBaseURL: normalizeBaseURL(publicURL),
    objectPathTemplate: '{year}/{month}/{short}.{ext}',
    forcePathStyle: presetDefaultForcePathStyle(value),
  };
}

$('manual-save').addEventListener('click', async () => {
  const destination = manualDestination();
  if (typeof destination === 'string') {
    say('destination-status', destination, 'error');
    return;
  }
  // Asked first, while this is still the click.
  const allowed = await chrome.permissions.request({ origins: originsFor(destination) });
  if (!allowed) {
    say('destination-status', t('Aktar can’t upload without access to the bucket’s address.'), 'error');
    return;
  }
  const keys = { accessKeyId: $<HTMLInputElement>('m-key').value, secretAccessKey: $<HTMLInputElement>('m-secret').value };
  say('destination-status', t('Checking the bucket…'));
  try {
    const result = await testConnection(destination, keys);
    if (!result.writable) {
      say('destination-status', t('Connected, but this key cannot upload files.'), 'error');
      return;
    }
    await store.saveDestination(destination, keys);
    for (const id of ['m-account', 'm-endpoint', 'm-bucket', 'm-public', 'm-key', 'm-secret']) $<HTMLInputElement>(id).value = '';
    await added(destination);
    if (result.publicLink && result.publicLink.kind !== 'reachable') {
      say('destination-status', t('Added. Uploads work, but a test file couldn’t be opened from the public URL, so links may not open for others.'), 'error');
    }
  } catch (error) {
    say('destination-status', errorMessage(error), 'error');
  }
});

// MARK: Any site

async function renderAllSites(): Promise<void> {
  const has = await chrome.permissions.contains({ origins: ALL_SITES });
  const button = $('all-sites');
  button.textContent = has ? t('Ask for Each Site Again') : t('Allow All Sites');
  button.onclick = async () => {
    if (has) await chrome.permissions.remove({ origins: ALL_SITES });
    else await chrome.permissions.request({ origins: ALL_SITES });
    await renderAllSites();
  };
}

// MARK: Upload

async function uploadFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  const results = $('upload-results');
  const links: string[] = [];
  for (const [index, file] of files.entries()) {
    say('upload-status', files.length === 1 ? t('Uploading {0}…', file.name) : t('Uploading {0} of {1}: {2}…', index + 1, files.length, file.name));
    try {
      const name = file.name || `Pasted ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.')}.png`;
      const uploaded = await upload(new Uint8Array(await file.arrayBuffer()), name);
      links.push(uploaded.url);
      results.prepend(linkItem(uploaded.filename, uploaded.url));
    } catch (error) {
      say('upload-status', t('Couldn’t upload {0}: {1}', file.name, errorMessage(error)), 'error');
      return;
    }
  }
  try {
    await navigator.clipboard.writeText(links.join('\n'));
    say('upload-status', links.length === 1 ? t('Uploaded. The link is on the clipboard.') : t('Uploaded. The links are on the clipboard.'), 'ok');
  } catch {
    say('upload-status', t('Uploaded.'), 'ok');
  }
  await renderRecent();
}

const drop = $('drop');
drop.addEventListener('dragover', (event) => {
  event.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  drop.classList.remove('over');
  void uploadFiles([...(event.dataTransfer?.files ?? [])]);
});
$('pick').addEventListener('click', () => $<HTMLInputElement>('files').click());
$('files').addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement;
  void uploadFiles([...(input.files ?? [])]).then(() => (input.value = ''));
});
document.addEventListener('paste', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length > 0) {
    event.preventDefault();
    void uploadFiles(files);
  }
});

// MARK: Recent

async function renderRecent(): Promise<void> {
  const recent = await store.recent();
  const list = $('recent');
  if (recent.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = t('Nothing uploaded yet.');
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(...recent.map((r) => linkItem(r.filename, r.url)));
}

void renderDestinations();
void renderAllSites();
void renderRecent();
if (location.hash === '#upload') $('drop').scrollIntoView();
