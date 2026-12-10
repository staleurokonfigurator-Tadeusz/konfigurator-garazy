"use client";

import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { GarageConfig, GarageElement, WallFace } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { PREVIEW_ROOF_RISE_CM } from '@/lib/roofDimensions';
import { getThreePerformanceProfile } from '@/lib/threePerformance';
import { createPathTraceSession, type PathTraceSession } from '@/lib/pathTraceCapture';
import { ELEMENT_NAMES, elementCenter, frontSegments, openingOutline } from './GarageDimensions';

/**
 * Realistyczne ujęcia do dokumentu „Wizualizacja”: ta sama scena co podgląd
 * (oświetlenie, cienie, niebo, trawa), renderowana osobną kamerą w wysokiej
 * rozdzielczości, z wymiarami narysowanymi na obrazie (rzutowanie 3D → 2D).
 */
export type ShotId = 'hero' | 'rear' | 'front' | 'back' | 'left' | 'right' | 'top';
export interface VisualizationShot { id: ShotId; title: string; image: string; width: number; height: number }
export type VisualizationCaptureFn = (onProgress?: (done: number, total: number, realistic: boolean) => void) => Promise<VisualizationShot[]>;

type V3 = [number, number, number];
interface ShotDef { id: ShotId; title: string; dir: V3; fov: number; aspect: number; fill: [number, number]; up?: V3; budget: number }

const SHOTS: ShotDef[] = [
  { id: 'hero', title: 'Widok z przodu', dir: [1, 0.4, 1.35], fov: 30, aspect: 3 / 2, fill: [0.88, 0.82], budget: 14000 },
  { id: 'rear', title: 'Widok z tyłu', dir: [-1, 0.4, -1.35], fov: 30, aspect: 16 / 9, fill: [0.86, 0.8], budget: 9000 },
  { id: 'front', title: 'Elewacja frontowa', dir: [0, 0.16, 1], fov: 24, aspect: 16 / 9, fill: [0.72, 0.6], budget: 6000 },
  { id: 'back', title: 'Elewacja tylna', dir: [0, 0.16, -1], fov: 24, aspect: 16 / 9, fill: [0.72, 0.6], budget: 6000 },
  { id: 'left', title: 'Elewacja lewa', dir: [-1, 0.16, 0], fov: 24, aspect: 16 / 9, fill: [0.72, 0.6], budget: 6000 },
  { id: 'right', title: 'Elewacja prawa', dir: [1, 0.16, 0], fov: 24, aspect: 16 / 9, fill: [0.72, 0.6], budget: 6000 },
  { id: 'top', title: 'Widok z góry', dir: [0, 1, 0.001], fov: 30, aspect: 16 / 9, fill: [0.74, 0.7], up: [0, 0, -1], budget: 6000 },
];

const INK = '#1f2937';

/* ------------------------------------------------------------------ */
/* Geometria budynku                                                   */
/* ------------------------------------------------------------------ */

function buildingInfo(config: GarageConfig) {
  const layout = getAssemblyLayout(config);
  const units = [
    { unit: layout.first, x: layout.firstX, z: layout.firstZ },
    ...(layout.second ? [{ unit: layout.second, x: layout.secondX, z: layout.secondZ }] : []),
  ];
  const minX = (layout.centerX - layout.width / 2) / 100, maxX = (layout.centerX + layout.width / 2) / 100;
  const frontZ = layout.length / 200, backZ = -layout.length / 200;
  const projection = layout.frontProjection / 100;
  const wallH = Math.min(...units.map(u => u.unit.height)) / 100;
  const ridgeH = (layout.height + PREVIEW_ROOF_RISE_CM) / 100;
  const centerX = (minX + maxX) / 2;
  // Najwyższy punkt dachu (do wymiaru szczytu), zgodnie z podglądem dachu.
  const ridgeAt = (face: 'front' | 'back' | 'side', sideX: number): V3 => {
    switch (config.roofType) {
      case 'dual-slope': return [centerX, ridgeH, face === 'back' ? backZ : face === 'front' ? frontZ : 0];
      case 'dual-slope-front-back': return [face === 'side' ? sideX : centerX, ridgeH, 0];
      case 'slope-front': return [face === 'side' ? sideX : centerX, ridgeH, backZ];
      case 'slope-back': return [face === 'side' ? sideX : centerX, ridgeH, frontZ];
      case 'slope-left': return [maxX, ridgeH, face === 'back' ? backZ : face === 'front' ? frontZ : 0];
      case 'slope-right': return [minX, ridgeH, face === 'back' ? backZ : face === 'front' ? frontZ : 0];
      default: return [centerX, ridgeH, 0];
    }
  };
  const corners: V3[] = [];
  for (const x of [minX - 0.25, maxX + 0.25]) for (const y of [0, ridgeH + 0.1]) for (const z of [backZ - 0.25, frontZ + projection + 0.25]) corners.push([x, y, z]);
  return { layout, units, minX, maxX, frontZ, backZ, projection, wallH, ridgeH, ridgeAt, corners, dual: config.roofType.startsWith('dual') };
}

/** Odległość i środek kadru tak, by bryła wypełniała zadaną część obrazu. */
function fitCamera(camera: THREE.PerspectiveCamera, dir: THREE.Vector3, target: THREE.Vector3, corners: V3[], fill: [number, number], up: THREE.Vector3) {
  const v = new THREE.Vector3();
  const place = (distance: number, center: THREE.Vector3) => {
    camera.up.copy(up);
    camera.position.copy(center).addScaledVector(dir, distance);
    camera.lookAt(center);
    camera.updateMatrixWorld();
  };
  const extent = () => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    corners.forEach(c => { v.set(...c).project(camera); minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); });
    return { minX, maxX, minY, maxY };
  };
  const center = target.clone();
  for (let pass = 0; pass < 2; pass++) {
    let lo = 1, hi = 400;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      place(mid, center);
      const e = extent();
      const scale = Math.max((e.maxX - e.minX) / 2 / fill[0], (e.maxY - e.minY) / 2 / fill[1]);
      if (scale > 1) lo = mid; else hi = mid;
    }
    const distance = hi;
    place(distance, center);
    // Wyśrodkowanie: przesuwamy cel o środek rzutu bryły.
    const e = extent();
    const cx = (e.minX + e.maxX) / 2, cy = (e.minY + e.maxY) / 2;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const upward = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * distance, halfW = halfH * camera.aspect;
    center.addScaledVector(right, cx * halfW).addScaledVector(upward, cy * halfH);
    place(distance, center);
  }
}

/* ------------------------------------------------------------------ */
/* Rysowanie wymiarów na obrazie                                       */
/* ------------------------------------------------------------------ */

function createPainter(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, W: number, H: number, theme: string) {
  const s = W / 2000;
  const v = new THREE.Vector3();
  const project = (p: V3): [number, number] => { v.set(...p).project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]; };
  const font = (size: number, weight = 700) => `${weight} ${Math.round(size * s)}px Inter, "Segoe UI", Roboto, Arial, sans-serif`;

  const chip = (x: number, y: number, lines: string[], tone: 'dark' | 'light' | 'accent') => {
    ctx.save();
    const sizes = lines.length > 1 ? [24, 36] : [38];
    const widths = lines.map((line, i) => { ctx.font = font(sizes[i] ?? 38, i === lines.length - 1 ? 800 : 700); return ctx.measureText(line).width; });
    const padX = 16 * s, padY = 9 * s, gap = 4 * s;
    const heights = sizes.map(size => size * s);
    const w = Math.max(...widths) + padX * 2, h = heights.reduce((a, b) => a + b, 0) + gap * (lines.length - 1) + padY * 2;
    const left = x - w / 2, top = y - h / 2, r = 10 * s;
    ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 8 * s; ctx.shadowOffsetY = 2 * s;
    ctx.fillStyle = tone === 'accent' ? theme : tone === 'dark' ? INK : 'rgba(255,255,255,0.96)';
    ctx.beginPath(); ctx.roundRect(left, top, w, h, r); ctx.fill();
    ctx.shadowColor = 'transparent';
    if (tone === 'light') { ctx.strokeStyle = 'rgba(31,41,55,0.25)'; ctx.lineWidth = 1.5 * s; ctx.stroke(); }
    ctx.fillStyle = tone === 'light' ? INK : '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    let cursor = top + padY;
    lines.forEach((line, i) => {
      ctx.font = font(sizes[i] ?? 38, i === lines.length - 1 ? 800 : 700);
      ctx.globalAlpha = lines.length > 1 && i === 0 ? 0.85 : 1;
      ctx.fillText(line, x, cursor);
      cursor += heights[i] + gap;
    });
    ctx.restore();
  };

  const line = (a: [number, number], b: [number, number], width: number, color: string, dash?: number[]) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width * s; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash.map(d => d * s));
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); ctx.restore();
  };

  /** Linia wymiarowa odsunięta od krawędzi w kierunku `side` (w pikselach obrazu). */
  const dim = (a3: V3, b3: V3, side: 'down' | 'left' | 'right', offset: number, label: string, tone: 'dark' | 'light' = 'dark') => {
    const pa = project(a3), pb = project(b3);
    const o = offset * s;
    const shift = (p: [number, number]): [number, number] => side === 'down' ? [p[0], p[1] + o] : side === 'left' ? [p[0] - o, p[1]] : [p[0] + o, p[1]];
    const qa = shift(pa), qb = shift(pb);
    // Linie pomocnicze od krawędzi do linii wymiarowej (z małą przerwą).
    const gap = 6 * s, ext = 10 * s;
    const towards = (p: [number, number], q: [number, number]): [[number, number], [number, number]] => {
      const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
      return [[p[0] + dx / len * gap, p[1] + dy / len * gap], [q[0] + dx / len * ext, q[1] + dy / len * ext]];
    };
    [[pa, qa], [pb, qb]].forEach(([p, q]) => { const [from, to] = towards(p, q); line(from, to, 3, 'rgba(31,41,55,0.6)'); });
    line(qa, qb, 4.5, INK);
    // Ukośne znaczniki na końcach (jak na rysunku technicznym).
    const t = 12 * s;
    [qa, qb].forEach(q => line([q[0] - t, q[1] + t], [q[0] + t, q[1] - t], 5, INK));
    chip((qa[0] + qb[0]) / 2, (qa[1] + qb[1]) / 2, [label], tone);
  };

  /** Pozioma linia pomocnicza (np. od szczytu dachu do wymiaru wysokości). */
  const guide = (from3: V3, toX: number) => { const p = project(from3); line([p[0], p[1]], [toX, p[1]], 3, 'rgba(31,41,55,0.55)', [14, 10]); };

  const opening = (points: V3[], center: V3, el: GarageElement) => {
    ctx.save(); ctx.strokeStyle = theme; ctx.lineWidth = 5 * s; ctx.globalAlpha = 0.95;
    ctx.beginPath(); points.forEach((p, i) => { const [x, y] = project(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke(); ctx.restore();
    const [x, y] = project(center);
    chip(x, y, [(ELEMENT_NAMES[el.type] || 'Otwór').toUpperCase(), `${el.width} × ${el.height}`], 'accent');
  };

  return { project, dim, guide, opening, chip, s };
}

function annotate(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, W: number, H: number, config: GarageConfig, shot: ShotId, theme: string) {
  if (shot === 'hero' || shot === 'rear') return;
  const b = buildingInfo(config);
  const p = createPainter(ctx, camera, W, H, theme);
  const segments = frontSegments(config);
  const heightLabel = `H ${Math.round(b.wallH * 100)} cm`;
  const ridgeLabel = `${b.dual ? 'szczyt' : 'wyższa ściana'} ≈ ${Math.round(b.ridgeH * 100)} cm`;

  const widthChain = (z: number, gap = 90) => {
    segments.forEach(seg => p.dim([seg.from / 100, 0, z], [seg.to / 100, 0, z], 'down', gap, `${seg.label} cm`, seg.accent ? 'dark' : 'light'));
    if (segments.length > 1) p.dim([b.minX, 0, z], [b.maxX, 0, z], 'down', gap + 100, `Razem ${b.layout.width} cm`);
  };

  /** Wysokość H przy lewym brzegu kadru i szczyt przy prawym. */
  const heights = (leftBase: V3, rightBase: V3, ridgePoint: V3) => {
    const [lx] = p.project(leftBase), [rx] = p.project(rightBase);
    const [L, R] = lx <= rx ? [leftBase, rightBase] : [rightBase, leftBase];
    p.dim(L, [L[0], b.wallH, L[2]], 'left', 100, heightLabel);
    const rightX = p.project(R)[0] + 100 * p.s;
    p.guide(ridgePoint, rightX);
    p.dim(R, [R[0], b.ridgeH, R[2]], 'right', 100, ridgeLabel, 'light');
  };

  const openings = (wall: WallFace, unitFilter: (index: number, count: number) => boolean) => {
    b.units.forEach(({ unit, x, z }, index) => {
      if (!unitFilter(index, b.units.length)) return;
      const offset: V3 = [x / 100, 0, z / 100];
      const add = (q: V3): V3 => [q[0] + offset[0], q[1] + offset[1], q[2] + offset[2]];
      unit.elements.filter(el => el.wall === wall && el.type !== 'skylight').forEach(el => {
        p.opening(openingOutline(unit, el).map(add), add(elementCenter(unit, el)), el);
      });
    });
  };

  if (shot === 'front' || shot === 'back') {
    const z = shot === 'front' ? b.frontZ : b.backZ;
    widthChain(z);
    heights([b.minX, 0, z], [b.maxX, 0, z], b.ridgeAt(shot, 0));
    openings(shot, () => true);
  } else if (shot === 'left' || shot === 'right') {
    const unit = shot === 'left' ? b.units[0] : b.units[b.units.length - 1];
    const x = shot === 'left' ? b.minX : b.maxX;
    const front = b.frontZ, back = b.frontZ - unit.unit.length / 100;
    p.dim([x, 0, front], [x, 0, back], 'down', 90, `Dł. ${unit.unit.length} cm`);
    if (b.projection > 0) p.dim([x, 0, front + b.projection], [x, 0, front], 'down', 90, `daszek ${b.layout.frontProjection} cm`, 'light');
    heights([x, 0, front], [x, 0, back], b.ridgeAt('side', x));
    openings(shot, (index, count) => shot === 'left' ? index === 0 : index === count - 1);
  } else if (shot === 'top') {
    widthChain(b.frontZ + b.projection, 80);
    const unit = b.units[b.units.length - 1];
    p.dim([b.maxX, 0, b.frontZ], [b.maxX, 0, b.frontZ - unit.unit.length / 100], 'right', 100, `Dł. ${unit.unit.length} cm`);
  }
}

/* ------------------------------------------------------------------ */
/* Komponent w <Canvas>                                                */
/* ------------------------------------------------------------------ */

export default function VisualizationCapture({ config, register }: { config: GarageConfig; register: (capture: VisualizationCaptureFn | null) => void }) {
  const { gl, scene, invalidate } = useThree();
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  useEffect(() => {
    const capture: VisualizationCaptureFn = async (onProgress) => {
      const current = configRef.current;
      const info = buildingInfo(current);
      const theme = (getComputedStyle(document.querySelector('.garage-configurator') || document.documentElement).getPropertyValue('--theme').trim()) || '#e30613';
      const lowPower = getThreePerformanceProfile().lowPower;
      // Parametry testowe (tylko do sprawdzania działania): window.__vizTest = { width, budgetScale, fast }.
      const test = (window as unknown as { __vizTest?: { width?: number; budgetScale?: number; fast?: boolean } }).__vizTest;
      const width = test?.width || (lowPower ? 1600 : 2000);
      const prevSize = gl.getSize(new THREE.Vector2());
      const prevRatio = gl.getPixelRatio();
      const fog = scene.fog as THREE.Fog | null;
      const prevFog = fog ? [fog.near, fog.far] : null;
      const shots: VisualizationShot[] = [];
      const target = new THREE.Vector3((info.minX + info.maxX) / 2, info.ridgeH * 0.45, (info.backZ + info.frontZ + info.projection) / 2);
      // Fotorealizm (path tracing) na komputerach; na słabszych urządzeniach szybkie ujęcia.
      let session: PathTraceSession | null = null;
      try {
        if (fog) { fog.near = 500; fog.far = 2000; }
        // Fotorealizm wszędzie poza telefonami (tam szybkie ujęcia, by nie przegrzewać urządzenia).
        const phone = window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 820;
        if (!phone && !test?.fast) {
          gl.setPixelRatio(1);
          gl.setSize(width, Math.round(width / SHOTS[0].aspect), false);
          try { session = await createPathTraceSession(gl, scene); }
          catch (error) { console.warn('Path tracing niedostępny – szybkie ujęcia.', error); session = null; }
        }
        onProgress?.(0, SHOTS.length, Boolean(session));
        for (let index = 0; index < SHOTS.length; index++) {
          const def = SHOTS[index];
          const W = width, H = Math.round(width / def.aspect);
          gl.setPixelRatio(1);
          gl.setSize(W, H, false);
          const camera = session ? session.camera : new THREE.PerspectiveCamera(def.fov, W / H, 0.1, 1500);
          camera.fov = def.fov; camera.aspect = W / H; camera.near = 0.1; camera.far = 1500;
          camera.updateProjectionMatrix();
          fitCamera(camera, new THREE.Vector3(...def.dir).normalize(), target, info.corners, def.fill, new THREE.Vector3(...(def.up || [0, 1, 0])));
          camera.updateProjectionMatrix();
          if (session) {
            try {
              await session.render(def.budget * (test?.budgetScale || 1), 600, fraction => onProgress?.(index + fraction, SHOTS.length, true));
            } catch (error) {
              console.warn('Błąd path tracingu – przełączam na szybkie ujęcia.', error);
              session.dispose(); session = null;
              gl.render(scene, camera);
            }
          } else {
            gl.render(scene, camera);
          }
          const canvas = document.createElement('canvas');
          canvas.width = W; canvas.height = H;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(gl.domElement, 0, 0, W, H);
          annotate(ctx, camera, W, H, current, def.id, theme);
          shots.push({ id: def.id, title: def.title, image: canvas.toDataURL('image/jpeg', 0.88), width: W, height: H });
          onProgress?.(index + 1, SHOTS.length, Boolean(session));
          if (!session) await new Promise(resolve => setTimeout(resolve, 30));
        }
      } finally {
        session?.dispose();
        if (fog && prevFog) { fog.near = prevFog[0]; fog.far = prevFog[1]; }
        gl.setPixelRatio(prevRatio);
        gl.setSize(prevSize.x, prevSize.y, false);
        invalidate();
      }
      return shots;
    };
    register(capture);
    return () => register(null);
  }, [gl, scene, invalidate, register]);

  return null;
}
