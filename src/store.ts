import { PROVIDER_PRESETS, type DestinationConfig, type StorageCredentials } from './core/types.ts';

/**
 * What the extension keeps, all in `chrome.storage.local` on this device.
 * Nothing goes to `storage.sync`: keys must never leave the browser they
 * were added in, and destinations follow them.
 */
const DESTINATIONS = 'destinations';
const DEFAULT_ID = 'defaultDestinationId';
const RECENT = 'recent';
const RECENT_LIMIT = 30;
const credentialsKey = (id: string) => `credentials:${id.toUpperCase()}`;

export interface RecentUpload {
  url: string;
  filename: string;
  destination: string;
  at: number;
}

function isDestination(value: unknown): value is DestinationConfig {
  const d = value as Partial<DestinationConfig> | null;
  return (
    typeof d?.id === 'string' &&
    typeof d.name === 'string' &&
    (PROVIDER_PRESETS as readonly string[]).includes(d.preset as string) &&
    typeof d.endpoint === 'string' &&
    typeof d.bucket === 'string' &&
    typeof d.publicBaseURL === 'string'
  );
}

async function read<T>(key: string, fallback: T): Promise<T> {
  const value = (await chrome.storage.local.get(key))[key] as T | undefined;
  return value ?? fallback;
}

export async function destinations(): Promise<DestinationConfig[]> {
  const raw = await read<unknown[]>(DESTINATIONS, []);
  return Array.isArray(raw) ? raw.filter(isDestination) : [];
}

export async function defaultDestination(): Promise<DestinationConfig | undefined> {
  const all = await destinations();
  const id = await read<string | null>(DEFAULT_ID, null);
  return all.find((d) => d.id === id) ?? all[0];
}

export async function setDefault(id: string): Promise<void> {
  await chrome.storage.local.set({ [DEFAULT_ID]: id });
}

export async function saveDestination(destination: DestinationConfig, credentials: StorageCredentials): Promise<void> {
  const others = (await destinations()).filter((d) => d.id.toUpperCase() !== destination.id.toUpperCase());
  const value: StorageCredentials = { accessKeyId: credentials.accessKeyId.trim(), secretAccessKey: credentials.secretAccessKey.trim() };
  if (credentials.sessionToken) value.sessionToken = credentials.sessionToken.trim();
  await chrome.storage.local.set({ [DESTINATIONS]: [...others, destination], [credentialsKey(destination.id)]: value });
}

export async function removeDestination(id: string): Promise<void> {
  const rest = (await destinations()).filter((d) => d.id.toUpperCase() !== id.toUpperCase());
  await chrome.storage.local.set({ [DESTINATIONS]: rest });
  await chrome.storage.local.remove(credentialsKey(id));
}

export async function credentials(id: string): Promise<StorageCredentials | null> {
  const raw = await read<Partial<StorageCredentials> | null>(credentialsKey(id), null);
  if (!raw || typeof raw.accessKeyId !== 'string' || typeof raw.secretAccessKey !== 'string' || !raw.accessKeyId || !raw.secretAccessKey) return null;
  return { accessKeyId: raw.accessKeyId, secretAccessKey: raw.secretAccessKey, sessionToken: raw.sessionToken ?? null };
}

export async function recent(): Promise<RecentUpload[]> {
  const raw = await read<RecentUpload[]>(RECENT, []);
  return Array.isArray(raw) ? raw.filter((r) => typeof r?.url === 'string') : [];
}

export async function remember(upload: RecentUpload): Promise<void> {
  const list = (await recent()).filter((r) => r.url !== upload.url);
  list.unshift(upload);
  await chrome.storage.local.set({ [RECENT]: list.slice(0, RECENT_LIMIT) });
}
