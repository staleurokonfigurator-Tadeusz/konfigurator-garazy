import type { GarageConfig } from '@/types';

/**
 * Konfiguracja w linku: JSON → deflate → base64url. Typowy garaż mieści się
 * w ~500–900 znakach, więc link i kod QR pozostają czytelne.
 */
const SHARE_PREFIX = 'g1.';

const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (value: string) => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const output = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

export async function encodeShareConfig(config: GarageConfig): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(config));
  if (typeof CompressionStream === 'undefined') return 'j1.' + toBase64Url(json);
  return SHARE_PREFIX + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeShareConfig(code: string): Promise<GarageConfig | null> {
  try {
    const value = code.trim();
    let bytes: Uint8Array;
    if (value.startsWith(SHARE_PREFIX)) bytes = await pipe(fromBase64Url(value.slice(SHARE_PREFIX.length)), new DecompressionStream('deflate-raw'));
    else if (value.startsWith('j1.')) bytes = fromBase64Url(value.slice(3));
    else return null;
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object' && Array.isArray(parsed.elements) && Number(parsed.width) > 0 ? parsed as GarageConfig : null;
  } catch {
    return null;
  }
}

/** Link do strony konfiguratora w WordPressie; wtyczka przekazuje `projekt` do aplikacji. */
export function buildShareUrl(pageUrl: string, productType: string, code: string) {
  const url = new URL(pageUrl);
  url.search = '';
  url.hash = '';
  url.searchParams.set('type', productType || 'garage');
  url.searchParams.set('projekt', code);
  return url.toString();
}
