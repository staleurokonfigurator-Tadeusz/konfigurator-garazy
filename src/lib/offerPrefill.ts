import type { OfferCustomer } from './offerPdf';

/**
 * Dane klienta do formularza oferty, gdy panel wycen otwiera ofertę z zapytania (parametr offer_customer z WordPressa).
 * Domyślna marka zależy od strony, na której działa konfigurator.
 */
let prefill: Partial<OfferCustomer> = {};
let defaultBrand: OfferCustomer['brand'] = 'gardhouse';

export function setOfferDefaults(siteUrl?: string | null) {
  try { if (siteUrl && /staleuro/i.test(new URL(siteUrl).hostname)) defaultBrand = 'staleuro'; }
  catch { /* zostaje domyślna marka */ }
}

/** Odczytuje base64(JSON) z parametru adresu; niepoprawne dane są ignorowane. */
export function setOfferPrefillFromParam(raw: string | null) {
  if (!raw) return;
  try {
    const data = JSON.parse(decodeURIComponent(escape(window.atob(raw)))) as Record<string, unknown>;
    const text = (key: string, max: number) => typeof data[key] === 'string' ? (data[key] as string).slice(0, max) : undefined;
    prefill = {
      brand: data.brand === 'staleuro' ? 'staleuro' : data.brand === 'gardhouse' ? 'gardhouse' : undefined,
      name: text('name', 120), email: text('email', 160), phone: text('phone', 40),
      address: text('address', 240), notes: text('notes', 1200),
    };
    Object.keys(prefill).forEach(key => prefill[key as keyof OfferCustomer] === undefined && delete prefill[key as keyof OfferCustomer]);
  } catch { prefill = {}; }
}

export function offerInitialCustomer(empty: OfferCustomer): OfferCustomer {
  return { ...empty, brand: defaultBrand, ...prefill };
}

export function hasOfferPrefill() {
  return Object.keys(prefill).length > 0;
}
