import { getThreePerformanceProfile } from './threePerformance';

// Dekory drewnopodobne są utrzymywane razem z aplikacją (bez CORS i zależności
// od mediów WordPressa). Telefony dostają lżejsze wersje 512 px.
const lowPower = () => getThreePerformanceProfile().lowPower;
export const GOLDEN_OAK_TEXTURE = lowPower() ? '/textures/zloty-dab-v4-mobile.webp' : '/textures/zloty-dab-v4.webp';
export const DARK_WALNUT_TEXTURE = lowPower() ? '/textures/ciemny-orzech-v4-mobile.webp' : '/textures/ciemny-orzech-v4.webp';
export const WOOD_NORMAL_TEXTURE = '/textures/drewno-normal-light-v3.webp';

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
  if (/orzech|walnut/.test(signature)) return DARK_WALNUT_TEXTURE;
  if (/z[lł]ot|golden|d[aą]b|oak/.test(signature)) return GOLDEN_OAK_TEXTURE;
  return color.texture || (isWoodColor(color) ? GOLDEN_OAK_TEXTURE : '');
}
