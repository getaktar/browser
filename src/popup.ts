import { t } from './core/i18n.ts';
import { setupL10n, translatePage } from './l10n.ts';
import * as store from './store.ts';

setupL10n();
translatePage(t);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function render(): Promise<void> {
  const all = await store.destinations();
  const chosen = await store.defaultDestination();
  $('empty').classList.toggle('hidden', all.length > 0);
  $('ready').classList.toggle('hidden', all.length === 0);
  const select = $<HTMLSelectElement>('destination');
  select.replaceChildren(...all.map((d) => new Option(d.name, d.id, false, d.id === chosen?.id)));
  const list = $('recent');
  const recent = (await store.recent()).slice(0, 5);
  if (recent.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = t('Nothing uploaded yet.');
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(
    ...recent.map((r) => {
      const li = document.createElement('li');
      const text = document.createElement('div');
      text.className = 'grow';
      const name = document.createElement('div');
      name.textContent = r.filename;
      const url = document.createElement('div');
      url.className = 'url';
      url.textContent = r.url;
      text.append(name, url);
      const copy = document.createElement('button');
      copy.textContent = t('Copy');
      copy.addEventListener('click', async () => {
        await navigator.clipboard.writeText(r.url);
        copy.textContent = t('Copied');
      });
      li.append(text, copy);
      return li;
    }),
  );
}

$('destination').addEventListener('change', (event) => void store.setDefault((event.target as HTMLSelectElement).value));
$('options').addEventListener('click', (event) => {
  event.preventDefault();
  void chrome.runtime.openOptionsPage();
});
$('setup').addEventListener('click', () => void chrome.runtime.openOptionsPage());
$('upload').addEventListener('click', () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#upload') });
  window.close();
});
$('capture').addEventListener('click', async () => {
  const status = $('status');
  status.className = 'status';
  status.textContent = t('Uploading…');
  const current = await chrome.windows.getCurrent();
  // The service worker does the upload, so it finishes even after this popup closes.
  void chrome.runtime.sendMessage({ type: 'capture', windowId: current.id });
  window.close();
});

$('capture-full-page').addEventListener('click', async () => {
  const status = $('status');
  status.className = 'status';
  status.textContent = t('Uploading…');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // The service worker scrolls the tab and uploads; it keeps going after this popup closes.
  void chrome.runtime.sendMessage({ type: 'capture-full-page', tabId: tab?.id });
  window.close();
});

void render();
