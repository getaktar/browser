/**
 * Copies text from the service worker. Chrome's worker has no clipboard,
 * so it goes through an offscreen document; Firefox's background page has
 * one (with the clipboardWrite permission).
 */
export async function copyText(text: string): Promise<void> {
  const offscreen = (chrome as unknown as { offscreen?: typeof chrome.offscreen }).offscreen;
  if (!offscreen) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const url = chrome.runtime.getURL('offscreen.html');
  const existing = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [url] });
  if (existing.length === 0) {
    await offscreen.createDocument({ url: 'offscreen.html', reasons: [chrome.offscreen.Reason.CLIPBOARD], justification: 'Copy the link of an upload to the clipboard.' });
  }
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'copy', text });
}
