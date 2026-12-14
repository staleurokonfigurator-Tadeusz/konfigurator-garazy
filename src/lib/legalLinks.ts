/**
 * Polityka prywatności i polityka cookies są podstronami WordPressa (ta sama domena co sklep),
 * a nie stronami aplikacji na Vercelu. Domenę bierzemy ze strony, która osadza konfigurator.
 */
export const DEFAULT_SITE_ORIGIN = 'https://konfigurator.staleuro.pl';

let siteOrigin = DEFAULT_SITE_ORIGIN;

/** Ustawia domenę WordPressa (wywoływane po odczytaniu store_url / init_data). */
export function setLegalSiteOrigin(url?: string | null) {
  try {
    if (!url) return;
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') siteOrigin = parsed.origin;
  } catch { /* Zostaje domena domyślna. */ }
}

export function legalUrls() {
  return {
    privacy: `${siteOrigin}/polityka-prywatnosci/`,
    cookies: `${siteOrigin}/polityka-cookies/`,
  };
}
