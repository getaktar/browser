import type { DestinationConfig } from './core/types.ts';
import { parseEndpoint } from './s3/endpoint.ts';

/** A match pattern for every path on a URL's host (ports aren't part of match patterns). */
export function originPattern(url: string): string | null {
  const endpoint = parseEndpoint(url);
  if (!endpoint || (endpoint.scheme !== 'https' && endpoint.scheme !== 'http')) return null;
  return `${endpoint.scheme}://${endpoint.host.replace(/:\d+$/, '')}/*`;
}

/**
 * The hosts a destination needs: its storage endpoint (with the bucket as a
 * subdomain unless it's path style) and its public URL, to check links.
 * The extension asks for exactly these when a destination is added, never
 * for every site.
 */
export function originsFor(destination: Pick<DestinationConfig, 'endpoint' | 'bucket' | 'forcePathStyle' | 'publicBaseURL'>): string[] {
  const out = new Set<string>();
  const endpoint = parseEndpoint(destination.endpoint);
  if (endpoint && (endpoint.scheme === 'https' || endpoint.scheme === 'http')) {
    const host = endpoint.host.replace(/:\d+$/, '');
    out.add(destination.forcePathStyle ? `${endpoint.scheme}://${host}/*` : `${endpoint.scheme}://${destination.bucket}.${host}/*`);
  }
  const publicOrigin = originPattern(destination.publicBaseURL);
  if (publicOrigin) out.add(publicOrigin);
  return [...out];
}
