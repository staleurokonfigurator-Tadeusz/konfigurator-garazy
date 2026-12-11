import { getThreePerformanceProfile } from './threePerformance';

// Dekory drewnopodobne są utrzymywane razem z aplikacją (bez CORS i zależności
// od mediów WordPressa). Telefony dostają lżejsze wersje 512 px.
const lowPower = () => getThreePerformanceProfile().lowPower;
export const GOLDEN_OAK_TEXTURE = lowPower() ? '/textures/zloty-dab-v4-mobile.webp' : '/textures/zloty-dab-v4.webp';
export const DARK_WALNUT_TEXTURE = lowPower() ? '/textures/ciemny-orzech-v4-mobile.webp' : '/textures/ciemny-orzech-v4.webp';
export const WINCHESTER_TEXTURE = lowPower() ? '/textures/winchester-jasny-v1-mobile.webp' : '/textures/winchester-jasny-v1.webp';
export const WOOD_NORMAL_TEXTURE = '/textures/drewno-normal-light-v3.webp';

/**
 * Kolor „Winchester jasny” – dodawany do listy kolorów, jeśli WordPress go jeszcze nie ma.
 * Typ „Drewnopodobne” i cena 0 zł: dopłata jak za pozostałe dekory drewnopodobne (z cennika).
 */
export const WINCHESTER_COLOR = { id: 'winchester-jasny', label: 'Winchester jasny', type: 'Drewnopodobne', hex: '#ffffff', price: 0, texture: '/textures/winchester-jasny-v1.webp' };

export function withBuiltInColors<T extends { id?: string | number; label?: string }>(colors: T[] = []): (T | typeof WINCHESTER_COLOR)[] {
  const has = colors.some(color => /winchester/i.test(`${color.id || ''} ${color.label || ''}`));
  return has ? colors : [...colors, WINCHESTER_COLOR];
}

type WoodColor = { id?: string | number; label?: string; type?: string; texture?: string };

export function isWoodColor(color?: WoodColor | null) {
  if (!color) return false;
  const signature = `${color.id || ''} ${color.label || ''} ${color.type || ''}`.toLocaleLowerCase('pl-PL');
  return Boolean(color.texture) || /drewn|wood|d[aą]b|oak|orzech|walnut/.test(signature);
}

/** Lokalny dekor dla koloru drewnopodobnego, a dla nieznanych dekorów adres z WordPressa. */
export function localWoodTexture(color?: WoodColor | null) {
  if (!color) return '';
  const signature = `${color.id || ''} ${color.label || ''}`.toLocaleLowerCase('pl-PL');
  if (/winchester/.test(signature)) return WINCHESTER_TEXTURE;
  if (/orzech|walnut/.test(signature)) return DARK_WALNUT_TEXTURE;
  if (/z[lł]ot|golden|d[aą]b|oak/.test(signature)) return GOLDEN_OAK_TEXTURE;
  return color.texture || (isWoodColor(color) ? GOLDEN_OAK_TEXTURE : '');
}
