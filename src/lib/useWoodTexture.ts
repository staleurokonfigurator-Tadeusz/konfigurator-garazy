"use client";

import { useEffect, useState } from 'react';
import * as THREE from 'three';
import type { ColorOption } from '@/types';
import { isWoodColor, localWoodTexture } from './woodTextures';

/**
 * Dekor drewnopodobny dla wybranego koloru (null dla kolorów gładkich).
 * Przy szybkiej zmianie koloru starszy, później wczytany dekor nie nadpisuje nowszego,
 * a nieużywane tekstury są zwalniane z pamięci karty graficznej.
 */
export function useWoodTexture(color: ColorOption | undefined, repeat = 0.65): THREE.Texture | null {
  const url = color && isWoodColor(color) ? localWoodTexture(color) : '';
  const [loaded, setLoaded] = useState<{ url: string; texture: THREE.Texture } | null>(null);

  useEffect(() => {
    if (!url) return;
    let active = true;
    let texture: THREE.Texture | null = null;
    new THREE.TextureLoader().load(url, result => {
      texture = result;
      if (!active) { result.dispose(); return; }
      result.wrapS = result.wrapT = THREE.RepeatWrapping;
      result.colorSpace = THREE.SRGBColorSpace;
      result.repeat.set(repeat, repeat);
      setLoaded({ url, texture: result });
    });
    return () => { active = false; texture?.dispose(); };
  }, [url, repeat]);

  return loaded && loaded.url === url ? loaded.texture : null;
}
