"use client";

import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import type { GarageConfig, GarageElement, WallFace } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';
import { PREVIEW_ROOF_RISE_CM } from '@/lib/roofDimensions';
import { DimLine, type PlanView, type V3, type ViewMode } from './ViewerKit';

export const ELEMENT_NAMES: Record<GarageElement['type'], string> = {
  gate: 'Brama', door: 'Drzwi', window: 'Okno', 'pvc-window': 'Okno PCV', skylight: 'Świetlik',
};
const WALL_NORMALS: Record<WallFace, V3> = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0] };

/** Etykieta otworu widoczna tylko wtedy, gdy ściana jest zwrócona do kamery. */
function OpeningLabel({ position, wall, fixedVisible, children }: { position: V3; wall: WallFace; fixedVisible?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const world = useRef(new THREE.Vector3());
  const normal = WALL_NORMALS[wall];
  useFrame(({ camera }) => {
    if (!ref.current) return;
    if (fixedVisible !== undefined) {
      const fixed = fixedVisible ? 'block' : 'none';
      if (ref.current.style.display !== fixed) ref.current.style.display = fixed;
      return;
    }
    world.current.set(...position);
    const toCamera = camera instanceof THREE.OrthographicCamera
      ? camera.getWorldDirection(new THREE.Vector3()).negate()
      : camera.position.clone().sub(world.current);
    const visible = toCamera.x * normal[0] + toCamera.y * normal[1] + toCamera.z * normal[2] > 0.05;
    const display = visible ? 'block' : 'none';
    if (ref.current.style.display !== display) ref.current.style.display = display;
  });
  return <Html position={position} center zIndexRange={[35, 0]} style={{ pointerEvents: 'none' }}>
    <div ref={ref} style={{ display: fixedVisible === false ? 'none' : undefined }} className="whitespace-nowrap rounded-md border border-white/50 bg-[var(--theme,#ea580c)] px-1.5 py-0.5 text-center text-[10px] font-black leading-tight text-white shadow-md md:text-[11px]">{children}</div>
  </Html>;
}

/** Środek otworu w układzie garażu (metry), zgodnie z GarageModel. */
export function elementCenter(config: GarageConfig, el: GarageElement): V3 {
  const w = config.width / 100, l = config.length / 100, x = el.x / 100;
  const y = (el.y + el.height / 2) / 100, out = 0.06;
  switch (el.wall) {
    case 'front': return [x, y, l / 2 + out];
    case 'back': return [-x, y, -l / 2 - out];
    case 'left': return [-w / 2 - out, y, x];
    case 'right': return [w / 2 + out, y, -x];
  }
}

/** Niebieski obrys otworu (brama, drzwi, okno) na płaszczyźnie ściany. */
export function openingOutline(config: GarageConfig, el: GarageElement): V3[] {
  const [cx, cy, cz] = elementCenter(config, el);
  const hw = el.width / 200, hh = el.height / 200;
  const alongX = el.wall === 'front' || el.wall === 'back';
  const p = (a: number, b: number): V3 => alongX ? [cx + a, cy + b, cz] : [cx, cy + b, cz + a];
  return [p(-hw, -hh), p(hw, -hh), p(hw, hh), p(-hw, hh), p(-hw, -hh)];
}

const WALL_TANGENTS: Record<WallFace, V3> = { front: [1, 0, 0], back: [-1, 0, 0], left: [0, 0, 1], right: [0, 0, -1] };

/** Punkt na ścianie: s – położenie wzdłuż ściany (cm, od środka), y – wysokość (cm), out – odsunięcie od ściany (m). */
function wallPoint(config: GarageConfig, wall: WallFace, s: number, y: number, out = 0.02): V3 {
  const w = config.width / 100, l = config.length / 100;
  switch (wall) {
    case 'front': return [s / 100, y / 100, l / 2 + out];
    case 'back': return [-s / 100, y / 100, -l / 2 - out];
    case 'left': return [-w / 2 - out, y / 100, s / 100];
    case 'right': return [w / 2 + out, y / 100, -s / 100];
  }
}

/**
 * Wymiary drugoplanowe: odsunięcia bram, drzwi i okien od narożników ściany i od siebie
 * (wzdłuż podstawy ściany) oraz wysokość od posadzki dla otworów nad ziemią.
 */
function OpeningOffsets({ config, wall, plan, chain = true }: { config: GarageConfig; wall: WallFace; plan: boolean; chain?: boolean }) {
  const length = wall === 'front' || wall === 'back' ? config.width : config.length;
  const openings = config.elements.filter(el => el.wall === wall && el.type !== 'skylight')
    .map(el => ({ el, from: el.x - el.width / 2, to: el.x + el.width / 2 }))
    .sort((a, b) => a.from - b.from);
  if (!openings.length) return null;
  const gaps: Array<{ from: number; to: number }> = [];
  let cursor = -length / 2;
  openings.forEach(opening => {
    if (opening.from > cursor + 0.5) gaps.push({ from: cursor, to: opening.from });
    cursor = Math.max(cursor, opening.to);
  });
  if (length / 2 > cursor + 0.5) gaps.push({ from: cursor, to: length / 2 });
  const normal = WALL_NORMALS[wall], tangent = WALL_TANGENTS[wall];
  const chainOffset: V3 = plan ? [0, -0.3, 0] : [normal[0] * 0.32, 0, normal[2] * 0.32];
  const sideOffset: V3 = [-tangent[0] * 0.14, 0, -tangent[2] * 0.14];
  return <group>
    {chain && gaps.map(gap => <DimLine key={`g-${wall}-${gap.from}`} a={wallPoint(config, wall, gap.from, 1)} b={wallPoint(config, wall, gap.to, 1)}
      offset={chainOffset} label={`${Math.round(gap.to - gap.from)}`} tone="muted" />)}
    {openings.filter(({ el }) => el.y > 1).map(({ el, from }) => <DimLine key={`y-${el.id}`} a={wallPoint(config, wall, from, 0)} b={wallPoint(config, wall, from, el.y)}
      offset={sideOffset} label={`${Math.round(el.y)}`} tone="muted" />)}
  </group>;
}

/** Odcinki wzdłuż frontu (cm, współrzędne świata): garaże, wiaty i przejazd. */
export function frontSegments(config: GarageConfig) {
  const layout = getAssemblyLayout(config);
  const units = [
    { unit: layout.first, x: layout.firstX },
    ...(layout.second ? [{ unit: layout.second, x: layout.secondX }] : []),
  ];
  const segments: Array<{ from: number; to: number; label: string; accent?: boolean }> = [];
  units.forEach(({ unit, x }, index) => {
    const sides = getCarportLayout(unit);
    const left = x - unit.width / 2, right = x + unit.width / 2;
    if (sides.left) segments.push({ from: left - sides.left, to: left, label: `wiata ${sides.left}` });
    segments.push({ from: left, to: right, label: `${unit.width}`, accent: true });
    if (sides.right) segments.push({ from: right, to: right + sides.right, label: `wiata ${sides.right}` });
    if (index === 0 && layout.second) {
      segments.push({ from: right, to: layout.secondX - layout.second.width / 2, label: `${config.assembly?.middleType === 'recess' ? 'wnęka' : 'wiata'} ${layout.gap}` });
    }
  });
  return segments.sort((a, b) => a.from - b.from);
}

/**
 * Wymiary garażu wynikające bezpośrednio z konfiguracji (cm): szerokości
 * garaży i wiat, długość, wysokość ściany do okapu, orientacyjny szczyt
 * oraz rozmiary wszystkich bram, drzwi i okien.
 */
export default function GarageDimensions({ config, mode, planView }: { config: GarageConfig; mode: ViewMode; planView: PlanView }) {
  const layout = getAssemblyLayout(config);
  const plan = mode === '2d';
  // Obrys otworów w kolorze marki ustawionym we wtyczce WordPress.
  const [themeColor] = useState(() => (typeof document !== 'undefined'
    && getComputedStyle(document.querySelector('.garage-configurator') || document.documentElement).getPropertyValue('--theme').trim()) || '#ea580c');
  // W 3D długość i szczyt pokazujemy po stronie widocznej z kamery.
  const [cameraOnRight, setCameraOnRight] = useState(false);
  const centerX = layout.centerX / 100;
  // Ściany zwrócone do kamery – tylko na nich pokazujemy odsunięcia otworów (bez bałaganu z tyłu).
  const [facing, setFacing] = useState('front');
  const centerZ = 0;
  useFrame(({ camera }) => {
    const right = camera.position.x > centerX;
    if (right !== cameraOnRight) setCameraOnRight(right);
    const halfW = layout.width / 200, halfL = layout.length / 200;
    const next = (['front', 'back', 'left', 'right'] as WallFace[]).filter(wall => {
      const n = WALL_NORMALS[wall];
      const cx = centerX + n[0] * halfW, cz = centerZ + n[2] * halfL;
      return (camera.position.x - cx) * n[0] + (camera.position.z - cz) * n[2] > 0.3;
    }).join(',');
    if (next !== facing) setFacing(next);
  });
  const facingWalls = useMemo(() => new Set(facing.split(',') as WallFace[]), [facing]);
  const units = [
    { unit: layout.first, x: layout.firstX, z: layout.firstZ },
    ...(layout.second ? [{ unit: layout.second, x: layout.secondX, z: layout.secondZ }] : []),
  ];

  const segments = frontSegments(config);

  const minX = (layout.centerX - layout.width / 2) / 100, maxX = (layout.centerX + layout.width / 2) / 100;
  const frontZ = layout.length / 200, backZ = -layout.length / 200;
  const wallH = Math.min(...units.map(u => u.unit.height)) / 100;
  const ridgeH = (layout.height + PREVIEW_ROOF_RISE_CM) / 100;
  const rightUnit = units[units.length - 1], leftUnit = units[0];
  const lengthOf = (u: typeof rightUnit) => u.unit.length / 100;

  const showFront = !plan || planView === 'front' || planView === 'top';
  const showBack = plan && planView === 'back';
  const showSide = !plan || planView === 'left' || planView === 'right' || planView === 'top';
  const sideIsLeft = plan ? planView === 'left' : !cameraOnRight;
  const showHeights = !plan || planView !== 'top';

  // W rzucie przodu/tyłu pierwszy rząd to położenie otworów, niżej szerokości.
  const facingWall: WallFace | null = plan && planView === 'front' ? 'front' : plan && planView === 'back' ? 'back' : null;
  const openingChains = facingWall ? units.flatMap(({ unit, x }) => {
    const openings = unit.elements.filter(el => el.wall === facingWall && el.type !== 'skylight')
      .map(el => { const cx = x + (facingWall === 'front' ? el.x : -el.x); return { from: cx - el.width / 2, to: cx + el.width / 2 }; })
      .sort((a, b) => a.from - b.from);
    if (!openings.length) return [];
    const result: Array<{ from: number; to: number; opening: boolean }> = [];
    let cursor = x - unit.width / 2;
    openings.forEach(opening => {
      if (opening.from > cursor + 0.5) result.push({ from: cursor, to: opening.from, opening: false });
      result.push({ ...opening, opening: true });
      cursor = opening.to;
    });
    if (x + unit.width / 2 > cursor + 0.5) result.push({ from: cursor, to: x + unit.width / 2, opening: false });
    return result;
  }) : [];
  const rows = openingChains.length ? 1 : 0;
  const below = (z: number): V3 => (plan && planView !== 'top' ? [0, -0.42 - rows * 0.5, 0] : [0, 0, z > 0 ? 0.7 : -0.7]);
  const belowFar = (z: number): V3 => (plan && planView !== 'top' ? [0, -0.95 - rows * 0.5, 0] : [0, 0, z > 0 ? 1.45 : -1.45]);
  const chain = (z: number) => <>
    {openingChains.map(part => <DimLine key={`o-${part.from}`} a={[part.from / 100, 0.01, z]} b={[part.to / 100, 0.01, z]} offset={[0, -0.42, 0]}
      label={`${Math.round(part.to - part.from)}`} tone={part.opening ? 'accent' : 'light'} />)}
    {segments.map(segment => <DimLine key={`${segment.from}-${z}`} a={[segment.from / 100, 0.01, z]} b={[segment.to / 100, 0.01, z]} offset={below(z)}
      label={`${segment.label} cm`} tone={segment.accent ? 'dark' : 'light'} />)}
    {segments.length > 1 && <DimLine a={[minX, 0.01, z]} b={[maxX, 0.01, z]} offset={belowFar(z)} label={`Razem ${layout.width} cm`} />}
  </>;

  const sideUnit = sideIsLeft ? leftUnit : rightUnit;
  const sideX = sideIsLeft ? minX : maxX;
  const sideFront = frontZ, sideBack = frontZ - lengthOf(sideUnit);
  const sideOffset: V3 = plan && planView !== 'top' ? [0, -0.42, 0] : [sideIsLeft ? -0.7 : 0.7, 0, 0];
  const projection = layout.frontProjection / 100;

  // Wysokości: w widoku bocznym przy krawędzi frontu, w pozostałych na lewym narożniku.
  const sideView = plan && (planView === 'left' || planView === 'right');
  const backView = plan && planView === 'back';
  // W 3D: długość po stronie kamery, wysokość i szczyt po przeciwnej – bez nakładania się opisów.
  const farX = cameraOnRight ? minX : maxX, farOut = cameraOnRight ? -0.7 : 0.7;
  const hCorner: V3 = sideView ? [sideX, 0, sideFront] : backView ? [maxX, 0, backZ] : plan ? [minX, 0, frontZ] : [farX, 0, frontZ];
  const hOffset: V3 = sideView ? [0, 0, 0.7] : backView ? [0.7, 0, 0] : plan ? [-0.7, 0, 0] : [farOut, 0, 0];
  const rCorner: V3 = sideView ? [sideX, 0, sideBack] : backView ? [minX, 0, backZ] : plan ? [maxX, 0, frontZ] : [farX, 0, backZ];
  const rOffset: V3 = sideView ? [0, 0, -0.7] : backView ? [-0.7, 0, 0] : plan ? [0.7, 0, 0] : [farOut, 0, 0];

  const groundLine = plan && planView !== 'top';
  const groundZ = planView === 'back' ? backZ - 0.01 : frontZ + 0.01;

  return <group name="dimensionOverlay">
    {showFront && chain(frontZ)}
    {showBack && chain(backZ)}
    {showSide && <>
      <DimLine a={[sideX, 0.01, sideFront]} b={[sideX, 0.01, sideBack]} offset={sideOffset} label={`Dł. ${sideUnit.unit.length} cm`} />
      {projection > 0 && <DimLine a={[sideX, 0.01, frontZ + projection]} b={[sideX, 0.01, frontZ]} offset={sideOffset} label={`daszek ${layout.frontProjection} cm`} tone="light" />}
    </>}
    {showHeights && <>
      <DimLine a={hCorner} b={[hCorner[0], wallH, hCorner[2]]} offset={hOffset} label={`H ${Math.round(wallH * 100)} cm`} />
      <DimLine a={rCorner} b={[rCorner[0], ridgeH, rCorner[2]]} offset={rOffset} label={`${config.roofType.startsWith('dual') ? 'szczyt' : 'wyższa ściana'} ≈ ${Math.round(ridgeH * 100)} cm`} tone="light" />
    </>}
    {groundLine && !sideView && <Line points={[[minX - 2.5, 0.002, groundZ], [maxX + 2.5, 0.002, groundZ]]} color="#6b7280" lineWidth={2} />}
    {groundLine && sideView && <Line points={[[sideX + (sideIsLeft ? -0.01 : 0.01), 0.002, frontZ + 2.5], [sideX + (sideIsLeft ? -0.01 : 0.01), 0.002, backZ - 2.5]]} color="#6b7280" lineWidth={2} />}
    {planView !== 'top' || !plan ? units.map(({ unit, x, z }) => <group key={`${x}`} position={[x / 100, 0, z / 100]}>
      {unit.elements.filter(el => el.type !== 'skylight').map(el => <Line key={`outline-${el.id}`} points={openingOutline(unit, el)} color={themeColor} lineWidth={2} transparent opacity={0.9} />)}
      {(['front', 'back', 'left', 'right'] as WallFace[]).filter(wall => plan ? wall === planView : facingWalls.has(wall)).map(wall =>
        // W rzucie przodu/tyłu odsunięcia w poziomie pokazuje już łańcuch wymiarów pod ścianą.
        <OpeningOffsets key={`off-${wall}`} config={unit} wall={wall} plan={plan} chain={!(plan && (wall === 'front' || wall === 'back'))} />)}
      {unit.elements.map(el => <OpeningLabel key={el.id} wall={el.wall} fixedVisible={plan ? el.wall === planView : undefined} position={elementCenter(unit, el)}>
        <span className="block text-[8px] font-bold uppercase opacity-80">{ELEMENT_NAMES[el.type] || 'Otwór'}</span>
        {el.width} × {el.height}
      </OpeningLabel>)}
    </group>) : null}
  </group>;
}
