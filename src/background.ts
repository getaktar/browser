import { copyText } from './clipboard.ts';
import { CAPTURE_INTERVAL_MS, placeScreen, planFullPage } from './core/fullPage.ts';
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
const MENU_FULL_PAGE = 'aktar-capture-full-page';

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
    chrome.contextMenus.create({ id: MENU_FULL_PAGE, title: t('Capture Full Page with Aktar'), contexts: ['page', 'frame', 'selection'] });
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

async function finish(work: Promise<Uploaded & { note?: string }>, what: string): Promise<Uploaded | null> {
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
      uploaded.note ? `${uploaded.url}\n${uploaded.note}` : uploaded.url,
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

// MARK: Full-page capture

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Runs `func` in the tab's top frame (the extension's own isolated world, so its globals stay between calls). */
async function inPage<A extends unknown[], R>(tabId: number, func: (...args: A) => R | Promise<R>, ...args: A): Promise<Awaited<R>> {
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, func, args } as unknown as chrome.scripting.ScriptInjection<A, R>);
  return result?.result as Awaited<R>;
}

interface PageState {
  scrollBehavior: string;
  x: number;
  y: number;
  hidden: { el: HTMLElement; value: string; priority: string }[];
}

/** Notes where the page is and turns off smooth scrolling. Returns its size in CSS pixels. */
function preparePage(): { viewportHeight: number; pageHeight: number } {
  const root = document.documentElement;
  const state: PageState = { scrollBehavior: root.style.scrollBehavior, x: scrollX, y: scrollY, hidden: [] };
  (globalThis as unknown as { aktarFullPage: PageState }).aktarFullPage = state;
  root.style.scrollBehavior = 'auto';
  const pageHeight = Math.max(root.scrollHeight, document.body?.scrollHeight ?? 0);
  return { viewportHeight: innerHeight, pageHeight };
}

/** Scrolls to `y` and waits for two frames, so lazy content and sticky headers settle. Returns where it really scrolled. */
async function scrollPage(y: number): Promise<number> {
  scrollTo(0, y);
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return scrollY;
}

/** Hides fixed and sticky elements after the first screen, so a header doesn't repeat down the picture. */
function hideFixed(): void {
  const state = (globalThis as unknown as { aktarFullPage?: PageState }).aktarFullPage;
  if (!state) return;
  for (const el of document.body?.querySelectorAll<HTMLElement>('*') ?? []) {
    const position = getComputedStyle(el).position;
    if (position !== 'fixed' && position !== 'sticky') continue;
    state.hidden.push({ el, value: el.style.getPropertyValue('visibility'), priority: el.style.getPropertyPriority('visibility') });
    el.style.setProperty('visibility', 'hidden', 'important');
  }
}

function restorePage(): void {
  const state = (globalThis as unknown as { aktarFullPage?: PageState }).aktarFullPage;
  if (!state) return;
  for (const { el, value, priority } of state.hidden) {
    if (value) el.style.setProperty('visibility', value, priority);
    else el.style.removeProperty('visibility');
  }
  scrollTo(state.x, state.y);
  document.documentElement.style.scrollBehavior = state.scrollBehavior;
  delete (globalThis as unknown as { aktarFullPage?: PageState }).aktarFullPage;
}

async function screenBitmap(windowId: number): Promise<ImageBitmap> {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

/** Scrolls the tab one screen at a time and draws the screens into one PNG. */
async function fullPagePicture(tab: chrome.tabs.Tab): Promise<{ data: Uint8Array; cut: boolean; height: number }> {
  if (tab.id === undefined) throw new Error(t('Aktar can’t capture this tab.'));
  const tabId = tab.id;
  const windowId = tab.windowId;
  let size: { viewportHeight: number; pageHeight: number };
  try {
    size = await inPage(tabId, preparePage);
  } catch {
    // Browser pages (settings, the web store) can't be scripted: they can only be captured as they are.
    throw new Error(t('This page doesn’t allow a full-page capture. Capture the visible area instead.'));
  }
  try {
    let lastCapture = 0;
    const capture = async () => {
      await sleep(Math.max(0, lastCapture + CAPTURE_INTERVAL_MS - Date.now()));
      lastCapture = Date.now();
      return screenBitmap(windowId);
    };
    await inPage(tabId, scrollPage, 0);
    const first = await capture();
    const scale = first.height / size.viewportHeight;
    const plan = planFullPage({ ...size, scale });
    const pictureHeight = Math.round(plan.height * scale);
    const canvas = new OffscreenCanvas(first.width, pictureHeight);
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('Aktar can’t capture this tab.'));
    const draw = (bitmap: ImageBitmap, scrolledTo: number) => {
      const place = placeScreen(scrolledTo, bitmap.height, scale, pictureHeight);
      if (place) context.drawImage(bitmap, 0, 0, bitmap.width, place.height, 0, place.y, bitmap.width, place.height);
      bitmap.close();
    };
    draw(first, 0);
    if (plan.stops.length > 1) await inPage(tabId, hideFixed);
    for (const stop of plan.stops.slice(1)) {
      const scrolledTo = await inPage(tabId, scrollPage, stop);
      draw(await capture(), scrolledTo);
    }
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return { data: new Uint8Array(await blob.arrayBuffer()), cut: plan.cut, height: pictureHeight };
  } finally {
    await inPage(tabId, restorePage).catch(() => undefined);
  }
}

async function captureFullPage(tab: chrome.tabs.Tab | undefined): Promise<void> {
  const name = screenshotName();
  await finish(
    (async () => {
      const target = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
      if (!target) throw new Error(t('Aktar can’t capture this tab.'));
      const picture = await fullPagePicture(target);
      const uploaded = await upload(picture.data, name);
      return picture.cut ? { ...uploaded, note: t('The page is longer than one picture can be, so it ends after {0} pixels.', picture.height) } : uploaded;
    })(),
    name,
  );
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_IMAGE && info.srcUrl) void uploadResource(info.srcUrl, tab, info.frameId);
  else if (info.menuItemId === MENU_LINK && info.linkUrl) void uploadResource(info.linkUrl, tab, info.frameId);
  else if (info.menuItemId === MENU_CAPTURE) void captureVisible(tab?.windowId);
  else if (info.menuItemId === MENU_FULL_PAGE) void captureFullPage(tab);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'capture-visible') void captureVisible(tab?.windowId);
  else if (command === 'capture-full-page') void captureFullPage(tab);
});

// MARK: Messages from the popup

chrome.runtime.onMessage.addListener((message: { type?: string; windowId?: number; tabId?: number }, _sender, reply) => {
  if (message.type === 'capture') {
    void captureVisible(message.windowId).then(() => reply(true));
    return true;
  }
  if (message.type === 'capture-full-page') {
    void (async () => {
      const tab = message.tabId === undefined ? undefined : await chrome.tabs.get(message.tabId);
      await captureFullPage(tab);
      reply(true);
    })();
    return true;
  }
  return false;
});

// Opens the options page once, right after the extension is installed, to add a destination.
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== 'install') return;
  if (!(await store.defaultDestination())) await chrome.runtime.openOptionsPage();
});
