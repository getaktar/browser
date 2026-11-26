import { setTranslator } from './core/i18n.ts';
import tr from '../l10n/tr.json' with { type: 'json' };

const TABLES: Record<string, Record<string, string>> = { tr };

/** English strings are the keys; the browser's UI language picks the table. */
export function setupL10n(language: string = chrome.i18n.getUILanguage()): void {
  const table = TABLES[language.toLowerCase().split('-')[0]] ?? {};
  setTranslator((key, ...args) => {
    const text = table[key] ?? key;
    return args.length === 0 ? text : text.replace(/\{(\d+)\}/g, (m, i: string) => (args[Number(i)] === undefined ? m : String(args[Number(i)])));
  });
}

/** Fills elements with `data-t="English text"` (and `data-t-placeholder`, `data-t-title`). */
export function translatePage(t: (key: string) => string): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.dataset.t ?? '');
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-t-placeholder]')) el.placeholder = t(el.dataset.tPlaceholder ?? '');
  for (const el of document.querySelectorAll<HTMLElement>('[data-t-title]')) el.title = t(el.dataset.tTitle ?? '');
}
