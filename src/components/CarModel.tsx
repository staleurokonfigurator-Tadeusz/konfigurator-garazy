"use client";

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { GarageConfig } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';
import { CAR_SPECS, type CarType } from '@/lib/garagePresets';

/**
 * Nowoczesna sylwetka auta budowana proceduralnie (bez plików, ~2 tys. trójkątów).
 * Nadwozie do linii okien + przyciemniona kabina z „pływającym” dachem,
 * łuki nadkoli, felgi, listwy LED z przodu i z tyłu, lusterka.
 * Nie należy do grupy eksportowanej do AR.
 */
type Pt = [number, number];

function profileShape(start: Pt, path: (shape: THREE.Shape) => void) {
  const shape = new THREE.Shape();
  shape.moveTo(start[0], start[1]);
  path(shape);
  shape.closePath();
  return shape;
}

/** Największe x obrysu na danej wysokości (przód) lub najmniejsze (tył). */
function edgeX(shape: THREE.Shape, y: number, side: 'front' | 'rear') {
  const points = shape.getPoints(24);
  let best = side === 'front' ? -Infinity : Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;
    const x = a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y);
    best = side === 'front' ? Math.max(best, x) : Math.min(best, x);
  }
  return best;
}

function useCarGeometry(type: CarType) {
  return useMemo(() => {
    const spec = CAR_SPECS[type];
    const L = spec.length / 100, W = spec.width / 100, H = spec.height / 100;
    const suv = type === 'suv';
    const R = suv ? 0.37 : 0.33;               // promień koła
    const wheelX = suv ? [0.80, L - 0.92] : [0.78, L - 0.95];
    const archR = R + 0.06, sill = suv ? 0.36 : 0.26;
    const belt = suv ? 1.08 : 0.94;            // linia okien

    // Spód z łukami nadkoli – od przodu do tyłu.
    const underside = (shape: THREE.Shape) => {
      shape.lineTo(wheelX[1] + archR, sill);
      shape.absarc(wheelX[1], R, archR, Math.asin((sill - R) / archR), Math.PI - Math.asin((sill - R) / archR), false);
      shape.lineTo(wheelX[0] + archR, sill);
      shape.absarc(wheelX[0], R, archR, Math.asin((sill - R) / archR), Math.PI - Math.asin((sill - R) / archR), false);
      shape.lineTo(0.06, sill);
    };

    const body = suv
      ? profileShape([0.06, sill], s => {
          s.lineTo(0.02, 0.62); s.quadraticCurveTo(0, 1.02, 0.12, belt + 0.02);
          s.lineTo(3.45, belt + 0.01); s.quadraticCurveTo(4.2, belt - 0.02, 4.55, 0.98);
          s.quadraticCurveTo(L + 0.02, 0.92, L, 0.66); s.lineTo(L - 0.04, sill + 0.04);
          underside(s);
        })
      : profileShape([0.06, sill], s => {
          s.lineTo(0.02, 0.5); s.quadraticCurveTo(-0.02, 0.86, 0.22, 0.9);
          s.lineTo(0.95, belt); s.lineTo(3.3, belt + 0.01);
          s.quadraticCurveTo(4.05, 0.9, 4.45, 0.8); s.quadraticCurveTo(L + 0.02, 0.74, L, 0.52);
          s.lineTo(L - 0.04, sill + 0.04);
          underside(s);
        });
    const cabin = suv
      ? profileShape([0.1, belt - 0.02], s => {
          s.quadraticCurveTo(0.12, H - 0.08, 0.42, H - 0.06); s.lineTo(2.95, H - 0.04);
          s.quadraticCurveTo(3.25, H - 0.05, 3.6, belt - 0.02);
        })
      : profileShape([0.85, belt - 0.02], s => {
          s.quadraticCurveTo(1.35, H - 0.05, 1.95, H - 0.06); s.lineTo(2.65, H - 0.06);
          s.quadraticCurveTo(3.0, H - 0.08, 3.45, belt - 0.02);
        });

    const bevel = 0.05;
    const extrude = (shape: THREE.Shape, width: number, b: number) => {
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 10 });
      geometry.translate(-L / 2, 0, -(width - 2 * b) / 2);
      return geometry;
    };
    const bodyGeometry = extrude(body, W, bevel);
    const cabinGeometry = extrude(cabin, W - 0.2, 0.06);

    // Dach: cienka czarna płyta nad kabiną („pływający dach”).
    const roofStart = suv ? 0.55 : 1.85, roofEnd = suv ? 2.85 : 2.65;
    const roof = { pos: [(roofStart + roofEnd) / 2 - L / 2, H - 0.035, 0] as [number, number, number], size: [roofEnd - roofStart, 0.03, W - 0.3] as [number, number, number] };

    const tire = new THREE.CylinderGeometry(R, R, 0.24, 28); tire.rotateX(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(R * 0.66, R * 0.66, 0.03, 20); rim.rotateX(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(R * 0.16, R * 0.16, 0.035, 12); hub.rotateX(Math.PI / 2);
    const wheels: { pos: [number, number, number]; side: number }[] = [];
    for (const x of wheelX) for (const side of [-1, 1]) wheels.push({ pos: [x - L / 2, R, side * (W / 2 - 0.13)], side });

    // Listwy LED: przy krawędzi obrysu na danej wysokości (uwzględnia zaokrąglenie).
    const rearLightY = suv ? 0.96 : 0.78, frontLightY = suv ? 0.88 : 0.7;
    const rearX = edgeX(body, rearLightY, 'rear') - bevel - L / 2 - 0.005;
    const frontX = edgeX(body, frontLightY, 'front') + bevel - L / 2 + 0.005;
    const plateY = suv ? 0.62 : 0.5;
    const plateX = edgeX(body, plateY, 'rear') - bevel - L / 2 - 0.01;
    const details: { pos: [number, number, number]; size: [number, number, number]; color: string; emissive?: string; intensity?: number }[] = [
      { pos: [rearX, rearLightY, 0], size: [0.02, 0.045, W - 0.22], color: '#c4141e', emissive: '#d0101a', intensity: 0.55 },
      { pos: [frontX, frontLightY, 0], size: [0.02, 0.03, W - 0.3], color: '#ffffff', emissive: '#e8f1ff', intensity: 0.7 },
      { pos: [plateX, plateY, 0], size: [0.012, 0.11, 0.52], color: '#f4f4f0' },
      { pos: [edgeX(body, sill + 0.08, 'front') + bevel - L / 2 - 0.01, sill + 0.08, 0], size: [0.03, 0.1, W - 0.5], color: '#1d2025' },
    ];
    // Lusterka przy podstawie przedniej szyby.
    const mirrorX = (suv ? 3.4 : 3.25) - L / 2;
    const mirrors: [number, number, number][] = [[mirrorX, belt + 0.06, W / 2 + 0.06], [mirrorX, belt + 0.06, -(W / 2 + 0.06)]];

    return { bodyGeometry, cabinGeometry, roof, tire, rim, hub, wheels, details, mirrors };
  }, [type]);
}

const CAR_PAINT: Record<CarType, string> = { sedan: '#b8c0c9', suv: '#e7e8e6' };

function Car({ type, position }: { type: CarType; position: [number, number, number] }) {
  const { bodyGeometry, cabinGeometry, roof, tire, rim, hub, wheels, details, mirrors } = useCarGeometry(type);
  useEffect(() => () => { [bodyGeometry, cabinGeometry, tire, rim, hub].forEach(g => g.dispose()); }, [bodyGeometry, cabinGeometry, tire, rim, hub]);
  const paint = CAR_PAINT[type];
  // Przód auta (lokalne +x) skierowany w głąb garażu (świat −z).
  return <group position={position} rotation={[0, Math.PI / 2, 0]} raycast={() => null}>
    <mesh geometry={bodyGeometry} castShadow receiveShadow>
      <meshStandardMaterial color={paint} metalness={0.55} roughness={0.28} />
    </mesh>
    <mesh geometry={cabinGeometry} castShadow>
      <meshStandardMaterial color="#0f141b" metalness={0.5} roughness={0.08} />
    </mesh>
    <mesh position={roof.pos}><boxGeometry args={roof.size} /><meshStandardMaterial color="#14171c" metalness={0.4} roughness={0.3} /></mesh>
    {details.map((detail, index) => <mesh key={`d${index}`} position={detail.pos}>
      <boxGeometry args={detail.size} />
      <meshStandardMaterial color={detail.color} emissive={detail.emissive || '#000000'} emissiveIntensity={detail.intensity ?? 1} roughness={0.35} />
    </mesh>)}
    {mirrors.map((pos, index) => <mesh key={`m${index}`} position={pos}>
      <boxGeometry args={[0.16, 0.09, 0.12]} />
      <meshStandardMaterial color="#14171c" roughness={0.35} />
    </mesh>)}
    {wheels.map(({ pos, side }, index) => <group key={index} position={pos}>
      <mesh geometry={tire} castShadow><meshStandardMaterial color="#17181a" roughness={0.9} /></mesh>
      <mesh geometry={rim} position={[0, 0, side * 0.11]}><meshStandardMaterial color="#9aa1a8" metalness={0.85} roughness={0.25} /></mesh>
      <mesh geometry={hub} position={[0, 0, side * 0.125]}><meshStandardMaterial color="#2a2d31" metalness={0.6} roughness={0.4} /></mesh>
    </group>)}
  </group>;
}

/** Auta za każdą bramą na froncie oraz w wiatach o szerokości od 250 cm. */
export default function GarageCars({ config, type }: { config: GarageConfig; type: CarType }) {
  const spec = CAR_SPECS[type];
  const layout = getAssemblyLayout(config);
  const cars: [number, number, number][] = [];
  const L = spec.length / 100;
  const units = [
    { unit: layout.first, x: layout.firstX, z: layout.firstZ },
    ...(layout.second ? [{ unit: layout.second, x: layout.secondX, z: layout.secondZ }] : []),
  ];
  units.forEach(({ unit, x, z }) => {
    const front = (z + unit.length / 2) / 100;
    // Tył auta 30 cm za bramą: jeśli garaż jest za krótki, auto wystaje – widać problem.
    const carZ = front - 0.3 - L / 2;
    const gates = unit.elements.filter(el => el.type === 'gate' && el.wall === 'front');
    if (gates.length) gates.forEach(gate => cars.push([(x + gate.x) / 100, 0, carZ]));
    else cars.push([x / 100, 0, carZ]);
    const sides = getCarportLayout(unit);
    if (sides.left >= 250) cars.push([(x - unit.width / 2 - sides.left / 2) / 100, 0, front - 0.4 - L / 2]);
    if (sides.right >= 250) cars.push([(x + unit.width / 2 + sides.right / 2) / 100, 0, front - 0.4 - L / 2]);
  });
  if (layout.second && config.assembly?.middleType !== 'recess' && layout.gap >= 250) {
    cars.push([layout.middleX / 100, 0, layout.length / 200 - 0.4 - L / 2]);
  }
  return <group name="carPreview">{cars.map((position, index) => <Car key={index} type={type} position={position} />)}</group>;
}
