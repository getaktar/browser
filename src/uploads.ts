import { t } from './core/i18n.ts';
import { DEFAULT_KEY_TEMPLATE } from './core/objectKey.ts';
import { StorageError, type DestinationConfig, type StorageCredentials } from './core/types.ts';
import { S3Client, type HttpClient } from './s3/client.ts';
import * as store from './store.ts';
import { uploadFile } from './upload/uploader.ts';

/**
 * S3 requests through the extension's own fetch. With host permission for
 * the bucket, extension pages and the service worker aren't bound by CORS,
 * so the bucket needs no CORS rules.
 */
export const fetchHttp: HttpClient = async (request) => {
  const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, credentials: 'omit', cache: 'no-store' });
  const arrayBuffer = await response.arrayBuffer();
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => (headers[key] = value));
  return { status: response.status, headers, text: new TextDecoder().decode(arrayBuffer), arrayBuffer };
};

export interface Uploaded {
  url: string;
  filename: string;
  destination: DestinationConfig;
}

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength && data.buffer instanceof ArrayBuffer ? data.buffer : (data.slice().buffer as ArrayBuffer);
}

/** Uploads to the chosen destination (or `destination`) and remembers the link. */
export async function upload(data: Uint8Array, filename: string, destination?: DestinationConfig): Promise<Uploaded> {
  const target = destination ?? (await store.defaultDestination());
  if (!target) throw new StorageError({ kind: 'unknown', message: t('Add a destination in Aktar’s options first.') });
  const keys = await store.credentials(target.id);
  if (!keys) throw new StorageError({ kind: 'credentialsMissing', destination: target.name });
  const outcome = await uploadFile({
    data: toArrayBuffer(data),
    filename,
    destination: target,
    client: new S3Client(target, keys, fetchHttp),
    template: target.objectPathTemplate || DEFAULT_KEY_TEMPLATE,
    workspace: { workspace: '', document: '', documentFolder: '' },
    removeLocation: true,
  });
  await store.remember({ url: outcome.url, filename: outcome.filename, destination: target.name, at: Date.now() });
  return { url: outcome.url, filename: outcome.filename, destination: target };
}

export function testConnection(destination: DestinationConfig, credentials: StorageCredentials) {
  return new S3Client(destination, credentials, fetchHttp).testConnection();
}

/** "Screenshot 2026-11-26 at 14.30.12.png", like the Aktar apps name captures. */
export function screenshotName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Screenshot ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} at ${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}.png`;
}

/** A file name for an image or file URL: its last path segment, or a dated one for data: and blob: URLs. */
export function nameFromURL(url: string, contentType: string | null, date: Date = new Date()): string {
  const extension = (() => {
    const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
    const map: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'application/pdf': 'pdf' };
    return map[type] ?? null;
  })();
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const last = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
      if (last) return /\.[a-z0-9]{1,5}$/i.test(last) || !extension ? last : `${last}.${extension}`;
    }
  } catch {
    // Not a URL we can read a name from.
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Image ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} at ${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}.${extension ?? 'png'}`;
}
