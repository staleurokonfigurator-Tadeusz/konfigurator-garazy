/**
 * Widoczność cen dla klienta.
 *
 * Ceny są nadal liczone tak jak wcześniej (cennik i wzory się nie zmieniają) – ukrywamy tylko
 * ich wyświetlanie. Żeby klienci znów widzieli ceny i przycisk zakupu, wystarczy:
 *  - w ustawieniach wtyczki WordPress przekazać `features.showPrices = true`, albo
 *  - zmienić poniższą stałą DEFAULT_SHOW_PRICES na `true`.
 * W trybie ofert (panel handlowca) ceny są zawsze widoczne.
 */
export const DEFAULT_SHOW_PRICES = false;

export function pricesVisible(appData: unknown, isOfferMode = false) {
  if (isOfferMode) return true;
  const flag = (appData as { features?: { showPrices?: unknown } } | null | undefined)?.features?.showPrices;
  return typeof flag === 'boolean' ? flag : DEFAULT_SHOW_PRICES;
}
