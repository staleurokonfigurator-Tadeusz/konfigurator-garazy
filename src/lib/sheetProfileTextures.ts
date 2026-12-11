import * as THREE from 'three';
import type { SheetProfile } from '@/types';

/**
 * Przekrój blachy trapezowej (w metrach). Rozstawy odpowiadają geometrii dachu
 * i dotychczasowym wzorom T-7 / T-14 / T-17, żeby profile były rozpoznawalne.
 */
export function getSheetProfileSpec(profile: SheetProfile) {
  // Blacha na rąbek: szerokie, płaskie pola i wąski, wysoki rąbek co ok. 40 cm.
  if (profile.includes('rabek')) return { pitch: 0.4, crest: 0.012, base: 0.034, depth: 0.022 };
  if (profile.includes('t17')) return { pitch: 0.34, crest: 0.05, base: 0.13, depth: 0.017 };
  if (profile.includes('t14')) return { pitch: 0.22, crest: 0.04, base: 0.1, depth: 0.014 };
  return { pitch: 0.13, crest: 0.028, base: 0.064, depth: 0.007 };
}

const SAMPLES = 512;

/** Wysokość przekroju w punkcie u ∈ [0,1) jednego modułu (grzbiet na środku). */
function profileHeight(u: number, spec: ReturnType<typeof getSheetProfileSpec>) {
  const x = Math.abs(u - 0.5) * spec.pitch; // odległość od osi grzbietu [m]
  const crest = spec.crest / 2, base = spec.base / 2;
  if (x <= crest) return spec.depth;
  if (x >= base) return 0;
  // Zbocze z lekko zaokrąglonymi gięciami (smoothstep), jak w walcowanej blasze.
  const t = (x - crest) / (base - crest);
  return spec.depth * (1 - t * t * (3 - 2 * t));
}

export interface SheetProfileMaps { normal: THREE.DataTexture; ao: THREE.DataTexture; pitch: number; horizontal: boolean }

/**
 * Mapa normalnych i okluzji dla jednego modułu profilu. Tekstura ma 512 × 4 px
 * (lub 4 × 512 dla profilu poziomego), mipmapy i filtrowanie anizotropowe –
 * dzięki temu fale są ostre z bliska i nie migoczą z daleka.
 */
export function createSheetProfileMaps(profile: SheetProfile, anisotropy = 4): SheetProfileMaps {
  const spec = getSheetProfileSpec(profile);
  const horizontal = profile.startsWith('poziome');
  const heights = Array.from({ length: SAMPLES }, (_, i) => profileHeight((i + 0.5) / SAMPLES, spec));
  const step = spec.pitch / SAMPLES;
  const w = horizontal ? 4 : SAMPLES, h = horizontal ? SAMPLES : 4;
  const normal = new Uint8Array(w * h * 4), ao = new Uint8Array(w * h * 4);
  for (let i = 0; i < SAMPLES; i++) {
    const slope = (heights[(i + 1) % SAMPLES] - heights[(i - 1 + SAMPLES) % SAMPLES]) / (2 * step);
    const length = Math.hypot(slope, 1);
    const n = -slope / length, nz = 1 / length;
    // Doliny przy zboczach są nieco ciemniejsze (światło rozproszone).
    const occlusion = 0.84 + 0.16 * (heights[i] / spec.depth) + (Math.abs(slope) > 0.01 ? -0.04 : 0);
    for (let j = 0; j < 4; j++) {
      const o = (horizontal ? (i * w + j) : (j * w + i)) * 4;
      // Profil poziomy: u biegnie po osi V tekstury, więc nachylenie trafia do kanału G.
      normal[o] = Math.round(((horizontal ? 0 : n) * 0.5 + 0.5) * 255);
      normal[o + 1] = Math.round(((horizontal ? n : 0) * 0.5 + 0.5) * 255);
      normal[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[o + 3] = 255;
      ao[o] = ao[o + 1] = ao[o + 2] = Math.round(Math.min(1, occlusion) * 255);
      ao[o + 3] = 255;
    }
  }
  const make = (data: Uint8Array) => {
    const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  };
  return { normal: make(normal), ao: make(ao), pitch: spec.pitch, horizontal };
}

/**
 * Kopia map (bez ponownego wysyłania obrazu na GPU) dopasowana do powierzchni
 * o UV 0..1 i podanym rozmiarze w metrach, np. skrzydła bramy.
 */
export function fitSheetProfileMaps(maps: SheetProfileMaps, widthMeters: number, heightMeters: number) {
  const repeat = maps.horizontal ? [1, heightMeters / maps.pitch] : [widthMeters / maps.pitch, 1];
  const normal = maps.normal.clone(), ao = maps.ao.clone();
  normal.repeat.set(repeat[0], repeat[1]);
  ao.repeat.set(repeat[0], repeat[1]);
  return { normal, ao };
}

/**
 * Dekor drewnopodobny ma mocny rysunek słojów, który „zjada” delikatne
 * cieniowanie fal. Dla drewna przetłoczenia są więc wyraźniejsze.
 */
const WOOD_NORMAL_SCALE = new THREE.Vector2(2.1, 2.1);
const SHEET_NORMAL_SCALE = new THREE.Vector2(1, 1);
export function sheetReliefStrength(isWood: boolean) {
  return { normalScale: isWood ? WOOD_NORMAL_SCALE : SHEET_NORMAL_SCALE, aoMapIntensity: isWood ? 1.9 : 0.9 };
}
