import type { GarageConfig, ProductType } from '@/types';
import type { OfferCustomer } from '@/lib/offerPdf';

export const WORDPRESS_MESSAGE_VERSION = 2;

export interface CheckoutMessage {
  action: 'konfigurator_checkout';
  version: typeof WORDPRESS_MESSAGE_VERSION;
  config: GarageConfig;
  estimatedPrice: number;
  price: number;
  thumbnail: string;
  /** Województwo montażu wybrane przez klienta. */
  region?: string;
}

export interface WordPressOfferResult {
  id: number;
  offerNumber: string;
  verifiedPrice: number;
  priceSource?: 'catalogue' | 'manual';
  publicUrl: string;
}

const parseAllowedOrigins = () =>
  (process.env.NEXT_PUBLIC_WORDPRESS_ORIGINS || 'https://konfigurator.staleuro.pl')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);

export function getTrustedParentOrigin(storeUrl?: string): string | null {
  try {
    if (!storeUrl) return null;
    const url = new URL(storeUrl);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null;

    const configuredOrigins = parseAllowedOrigins();
    if (configuredOrigins.length > 0 && !configuredOrigins.includes(url.origin)) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

export function postCheckoutToWordPress(message: CheckoutMessage, targetOrigin: string) {
  if (window.parent === window) {
    throw new Error('Konfigurator nie jest osadzony w WordPressie.');
  }

  window.parent.postMessage(message, targetOrigin);
}

export function createOfferInWordPress(input: {
  productType?: ProductType;
  config: GarageConfig;
  customer: OfferCustomer;
  estimatedPrice: number;
  storeUrl?: string;
  arModel: Blob;
  useManualPrice?: boolean;
  manualPrice?: number;
}): Promise<WordPressOfferResult> {
  const targetOrigin = getTrustedParentOrigin(input.storeUrl);
  if (!targetOrigin || window.parent === window) {
    return Promise.reject(new Error('Panel ofert musi być otwarty z uwierzytelnionej strony WordPress.'));
  }

  const requestId = crypto.randomUUID();

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      window.removeEventListener('message', handleResponse);
      reject(new Error('WordPress nie odpowiedział na żądanie utworzenia oferty.'));
    }, 20_000);

    const handleResponse = (event: MessageEvent) => {
      if (event.origin !== targetOrigin || event.source !== window.parent) return;
      if (event.data?.action !== 'konfigurator_offer_created' || event.data?.requestId !== requestId) return;

      window.clearTimeout(timeout);
      window.removeEventListener('message', handleResponse);

      if (!event.data.ok) {
        reject(new Error(event.data.message || 'WordPress odrzucił zapis oferty.'));
        return;
      }

      const offer = event.data.offer as WordPressOfferResult;
      if (!offer || !Number.isFinite(Number(offer.verifiedPrice)) || !offer.offerNumber) {
        reject(new Error('WordPress zwrócił nieprawidłową odpowiedź oferty.'));
        return;
      }

      resolve({
        id: Number(offer.id),
        offerNumber: String(offer.offerNumber),
        verifiedPrice: Number(offer.verifiedPrice),
        priceSource: offer.priceSource === 'manual' ? 'manual' : 'catalogue',
        publicUrl: String(offer.publicUrl || ''),
      });
    };

    window.addEventListener('message', handleResponse);
    window.parent.postMessage({
      action: 'konfigurator_create_offer',
      version: WORDPRESS_MESSAGE_VERSION,
      requestId,
      productType: input.productType || input.config.productType || 'garage',
      config: input.config,
      customer: input.customer,
      estimatedPrice: input.estimatedPrice,
      useManualPrice: input.useManualPrice === true,
      manualPrice: input.useManualPrice ? input.manualPrice : undefined,
      arModel: input.arModel,
    }, targetOrigin);
  });
}


/**
 * Zapytanie o wycenę: konfigurator (w ramce) przekazuje dane do strony WordPress,
 * a ta wysyła e-mail przez wp_mail (wtyczka: garage_quote_request). Bez dodatkowych kont i haseł.
 * Poza WordPressem (np. podgląd na Vercelu) używamy zapasowego /api/quote.
 */
export async function sendQuoteRequest(input: { payload: string; config: string; pdf?: Blob; companyPdf?: Blob; image?: Blob; storeUrl?: string }): Promise<{ ok: boolean; message?: string }> {
  const targetOrigin = getTrustedParentOrigin(input.storeUrl);
  if (targetOrigin && window.parent !== window) {
    const requestId = crypto.randomUUID();
    return new Promise(resolve => {
      const timeout = window.setTimeout(() => {
        window.removeEventListener('message', handle);
        resolve({ ok: false, message: 'Serwer nie odpowiedział. Spróbuj ponownie za chwilę lub zadzwoń do nas.' });
      }, 90_000);
      const handle = (event: MessageEvent) => {
        if (event.origin !== targetOrigin || event.source !== window.parent) return;
        if (event.data?.action !== 'konfigurator_quote_result' || event.data?.requestId !== requestId) return;
        window.clearTimeout(timeout);
        window.removeEventListener('message', handle);
        resolve({ ok: Boolean(event.data.ok), message: typeof event.data.message === 'string' ? event.data.message : undefined });
      };
      window.addEventListener('message', handle);
      window.parent.postMessage({
        action: 'konfigurator_quote_request', version: WORDPRESS_MESSAGE_VERSION, requestId,
        payload: input.payload, config: input.config, pdf: input.pdf, companyPdf: input.companyPdf, image: input.image,
      }, targetOrigin);
    });
  }
  const form = new FormData();
  form.append('payload', input.payload);
  form.append('config', input.config);
  if (input.pdf) form.append('pdf', input.pdf, 'wizualizacja.pdf');
  if (input.companyPdf) form.append('pdf_company', input.companyPdf, 'zapytanie-dla-firmy.pdf');
  if (input.image) form.append('image', input.image, 'podglad.jpg');
  const response = await fetch('/api/quote', { method: 'POST', body: form });
  const result = await response.json().catch(() => ({}));
  return { ok: response.ok && Boolean(result.ok), message: result.message };
}

/**
 * Odległość montażu od zakładu (liczy serwer WordPress, jak w e-mailu) – do PDF dla firmy.
 * Gdy konfigurator nie jest osadzony albo serwer nie odpowie, zwraca null (PDF pokaże „w e-mailu”).
 */
export async function requestInstallDistance(input: { postalCode: string; city: string; storeUrl?: string }, timeoutMs = 12_000): Promise<string | null> {
  const targetOrigin = getTrustedParentOrigin(input.storeUrl);
  if (!targetOrigin || window.parent === window) return null;
  const requestId = crypto.randomUUID();
  return new Promise(resolve => {
    const timeout = window.setTimeout(() => { window.removeEventListener('message', handle); resolve(null); }, timeoutMs);
    const handle = (event: MessageEvent) => {
      if (event.origin !== targetOrigin || event.source !== window.parent) return;
      if (event.data?.action !== 'konfigurator_distance_result' || event.data?.requestId !== requestId) return;
      window.clearTimeout(timeout);
      window.removeEventListener('message', handle);
      resolve(event.data.ok && typeof event.data.label === 'string' ? event.data.label : null);
    };
    window.addEventListener('message', handle);
    window.parent.postMessage({ action: 'konfigurator_distance_request', version: WORDPRESS_MESSAGE_VERSION, requestId, postalCode: input.postalCode, city: input.city }, targetOrigin);
  });
}

/** Numer zapytania widoczny w PDF, mailu i panelu, np. Z-261216-7K3Q. */
export function createQuoteNumber(date = new Date()) {
  const parts = new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', year: '2-digit', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value || '00';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const random = Array.from(crypto.getRandomValues(new Uint8Array(4)), value => alphabet[value % alphabet.length]).join('');
  return `Z-${get('year')}${get('month')}${get('day')}-${random}`;
}
