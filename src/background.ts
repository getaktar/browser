import { copyText } from './clipboard.ts';
import { t } from './core/i18n.ts';
import { errorMessage } from './core/types.ts';
import { setupL10n } from './l10n.ts';
import { originPattern } from './permissions.ts';
import * as store from './store.ts';
import { nameFromURL, screenshotName, upload, type Uploaded } from './uploads.ts';

setupL10n();

const MENU_IMAGE = 'aktar-image';
const MENU_LINK = 'aktar-link';
const MENU_CAPTURE = 'aktar-capture';

/** Hosts the extension may read from, kept in memory so a click can decide without waiting (and keep its user gesture). */
let granted = new Set<string>();
async function refreshGranted(): Promise<void> {
  const all = await chrome.permissions.getAll();
  granted = new Set(all.origins ?? []);
}
void refreshGranted();
chrome.permissions.onAdded.addListener(() => void refreshGranted());
chrome.permissions.onRemoved.addListener(() => void refreshGranted());

function hasAccess(pattern: string): boolean {
  if (granted.has(pattern) || granted.has('<all_urls>')) return true;
  const scheme = pattern.split('://')[0];
  return granted.has(`${scheme}://*/*`) || granted.has('*://*/*');
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_IMAGE, title: t('Upload Image with Aktar'), contexts: ['image'] });
    chrome.contextMenus.create({ id: MENU_LINK, title: t('Upload Linked File with Aktar'), contexts: ['link'] });
    chrome.contextMenus.create({ id: MENU_CAPTURE, title: t('Capture Visible Area with Aktar'), contexts: ['page', 'frame', 'selection'] });
  });
});

// MARK: Notifications

const notificationLinks = new Map<string, string>();

function notify(title: string, message: string, url?: string): void {
  const id = `aktar-${Date.now()}`;
  if (url) notificationLinks.set(id, url);
  void chrome.notifications.create(id, { type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title, message });
}

chrome.notifications.onClicked.addListener((id) => {
  const url = notificationLinks.get(id);
  if (url) void chrome.tabs.create({ url });
  void chrome.notifications.clear(id);
});

async function finish(work: Promise<Uploaded>, what: string): Promise<Uploaded | null> {
  try {
    const uploaded = await work;
    let copied = true;
    try {
      await copyText(uploaded.url);
    } catch {
      copied = false;
    }
    notify(
      copied ? t('{0} is uploaded. The link is on the clipboard.', uploaded.filename) : t('{0} is uploaded.', uploaded.filename),
      uploaded.url,
      uploaded.url,
    );
    return uploaded;
  } catch (error) {
    notify(t('Couldn’t upload {0}', what), errorMessage(error));
    return null;
  }
}

// MARK: Reading what was clicked

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Fetched by the page itself (its cookies, same origin or CORS), for images the extension has no access to. */
async function fetchInPage(tabId: number, frameId: number | undefined, url: string): Promise<{ data: Uint8Array; type: string | null }> {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: frameId === undefined ? undefined : [frameId] },
    func: async (src: string) => {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = new Uint8Array(await response.arrayBuffer());
      let binary = '';
      for (let i = 0; i < buffer.length; i += 0x8000) binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
      return { base64: btoa(binary), type: response.headers.get('content-type') };
    },
    args: [url],
  });
  const value = result?.result as { base64: string; type: string | null } | undefined;
  if (!value) throw new Error(t('The page didn’t let Aktar read this file.'));
  return { data: base64ToBytes(value.base64), type: value.type };
}

async function fetchHere(url: string): Promise<{ data: Uint8Array; type: string | null }> {
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { data: new Uint8Array(await response.arrayBuffer()), type: response.headers.get('content-type') };
}

/**
 * The bytes behind an image or a link. With access to its host (or a data:
 * URL) the extension fetches it; otherwise it asks once for that host (the
 * click is the user gesture), and if that's declined, the page fetches it.
 */
async function readResource(url: string, tabId: number | undefined, frameId: number | undefined): Promise<{ data: Uint8Array; type: string | null }> {
  if (url.startsWith('data:')) return fetchHere(url);
  const pattern = originPattern(url);
  if (pattern && hasAccess(pattern)) return fetchHere(url);
  // Asked before anything is awaited, so it still counts as the click.
  const asked = pattern ? chrome.permissions.request({ origins: [pattern] }).catch(() => false) : Promise.resolve(false);
  if (await asked) return fetchHere(url);
  if (tabId === undefined) throw new Error(t('Aktar has no access to this site.'));
  return fetchInPage(tabId, frameId, url);
}

async function uploadResource(url: string, tab: chrome.tabs.Tab | undefined, frameId: number | undefined): Promise<void> {
  const name = nameFromURL(url, null);
  await finish(
    (async () => {
      const { data, type } = await readResource(url, tab?.id, frameId);
      return upload(data, nameFromURL(url, type));
    })(),
    name,
  );
}

// MARK: Capture

async function captureVisible(windowId: number | undefined): Promise<void> {
  const name = screenshotName();
  await finish(
    (async () => {
      const dataUrl = await chrome.tabs.captureVisibleTab(windowId ?? chrome.windows.WINDOW_ID_CURRENT, { format: 'png' });
      const data = base64ToBytes(dataUrl.slice(dataUrl.indexOf(',') + 1));
      return upload(data, name);
    })(),
    name,
  );
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_IMAGE && info.srcUrl) void uploadResource(info.srcUrl, tab, info.frameId);
  else if (info.menuItemId === MENU_LINK && info.linkUrl) void uploadResource(info.linkUrl, tab, info.frameId);
  else if (info.menuItemId === MENU_CAPTURE) void captureVisible(tab?.windowId);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'capture-visible') void captureVisible(tab?.windowId);
});

// MARK: Messages from the popup

chrome.runtime.onMessage.addListener((message: { type?: string; windowId?: number }, _sender, reply) => {
  if (message.type === 'capture') {
    void captureVisible(message.windowId).then(() => reply(true));
    return true;
  }
  return false;
});

// Opens the options page once, right after the extension is installed, to add a destination.
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== 'install') return;
  if (!(await store.defaultDestination())) await chrome.runtime.openOptionsPage();
});
