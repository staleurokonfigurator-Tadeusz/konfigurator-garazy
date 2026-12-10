"use client";

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { GarageConfig } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';
import { CAR_SPECS, type CarType } from '@/lib/garagePresets';

/**
 * Sylwetka auta budowana proceduralnie (kilkaset trójkątów, bez plików).
 * Nie należy do grupy eksportowanej do AR.
 */
function useCarGeometry(type: CarType) {
  return useMemo(() => {
    const spec = CAR_SPECS[type];
    const L = spec.length / 100, W = spec.width / 100, H = spec.height / 100;
    const suv = type === 'suv';
    // Profil boczny: x – od tyłu (0) do przodu (L), y – od podłoża.
    const body = new THREE.Shape();
    const p = suv
      ? [[0.02, 0.42], [0, 0.95], [0.04 * L, H - 0.06], [0.68 * L, H], [0.80 * L, 1.06], [0.97 * L, 0.96], [L, 0.72], [L - 0.02, 0.42]]
      : [[0.02, 0.36], [0, 0.78], [0.07 * L, 0.88], [0.24 * L, 0.92], [0.33 * L, H - 0.03], [0.60 * L, H], [0.77 * L, 0.96], [0.97 * L, 0.82], [L, 0.62], [L - 0.02, 0.36]];
    body.moveTo(p[0][0], p[0][1]);
    p.slice(1).forEach(([x, y]) => body.lineTo(x, y));
    body.closePath();
    const bevel = 0.07;
    const bodyGeometry = new THREE.ExtrudeGeometry(body, { depth: W - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 4 });
    bodyGeometry.translate(-L / 2, 0, -(W - 2 * bevel) / 2);

    // Szyby: pas między linią okien a dachem, minimalnie szerszy od nadwozia.
    const glass = new THREE.Shape();
    const g = suv
      ? [[0.08 * L, 1.06], [0.10 * L, H - 0.1], [0.66 * L, H - 0.05], [0.78 * L, 1.08]]
      : [[0.31 * L, 0.96], [0.36 * L, H - 0.08], [0.59 * L, H - 0.05], [0.74 * L, 0.98]];
    glass.moveTo(g[0][0], g[0][1]);
    g.slice(1).forEach(([x, y]) => glass.lineTo(x, y));
    glass.closePath();
    const glassGeometry = new THREE.ExtrudeGeometry(glass, { depth: W + 0.004, bevelEnabled: false });
    glassGeometry.translate(-L / 2, 0, -(W + 0.004) / 2);

    const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 20);
    wheel.rotateX(Math.PI / 2);
    const wheels: [number, number, number][] = [];
    for (const x of [0.19 * L, 0.80 * L]) for (const z of [-1, 1]) wheels.push([x - L / 2, 0.33, z * (W / 2 - 0.1)]);
    // Detale tyłu i przodu: lampy, zderzaki, tablice – dzięki nim bryła od razu czyta się jako auto.
    const lightY = suv ? 0.84 : 0.7;
    const rear = -L / 2 - bevel * 0.8, front = L / 2 + bevel * 0.8; // bevel poszerza obrys
    const details: { pos: [number, number, number]; size: [number, number, number]; color: string; emissive?: string }[] = [
      { pos: [rear - 0.01, lightY, -(W / 2 - 0.24)], size: [0.04, 0.08, 0.34], color: '#b3121b', emissive: '#5c0207' },
      { pos: [rear - 0.01, lightY, W / 2 - 0.24], size: [0.04, 0.08, 0.34], color: '#b3121b', emissive: '#5c0207' },
      { pos: [rear + 0.01, suv ? 0.5 : 0.44, 0], size: [0.06, 0.15, W - 0.06], color: '#23262b' },
      { pos: [rear - 0.03, suv ? 0.62 : 0.56, 0], size: [0.012, 0.11, 0.52], color: '#f4f4f0' },
      { pos: [front + 0.01, suv ? 0.82 : 0.66, -(W / 2 - 0.26)], size: [0.04, 0.07, 0.3], color: '#f1f4f8', emissive: '#3a3f45' },
      { pos: [front + 0.01, suv ? 0.82 : 0.66, W / 2 - 0.26], size: [0.04, 0.07, 0.3], color: '#f1f4f8', emissive: '#3a3f45' },
      { pos: [front - 0.01, suv ? 0.5 : 0.42, 0], size: [0.06, 0.15, W - 0.06], color: '#23262b' },
    ];
    return { bodyGeometry, glassGeometry, wheel, wheels, details };
  }, [type]);
}

function Car({ type, position }: { type: CarType; position: [number, number, number] }) {
  const { bodyGeometry, glassGeometry, wheel, wheels, details } = useCarGeometry(type);
  useEffect(() => () => { bodyGeometry.dispose(); glassGeometry.dispose(); wheel.dispose(); }, [bodyGeometry, glassGeometry, wheel]);
  // Przód auta (lokalne +x) skierowany w głąb garażu (świat −z).
  return <group position={position} rotation={[0, Math.PI / 2, 0]} raycast={() => null}>
    <mesh geometry={bodyGeometry} castShadow receiveShadow>
      <meshStandardMaterial color="#aeb6bf" metalness={0.6} roughness={0.3} />
    </mesh>
    <mesh geometry={glassGeometry}>
      <meshStandardMaterial color="#141a22" metalness={0.3} roughness={0.08} />
    </mesh>
    {details.map((detail, index) => <mesh key={`d${index}`} position={detail.pos}>
      <boxGeometry args={detail.size} />
      <meshStandardMaterial color={detail.color} emissive={detail.emissive || '#000000'} roughness={0.4} />
    </mesh>)}
    {wheels.map((position, index) => <mesh key={index} geometry={wheel} position={position} castShadow>
      <meshStandardMaterial color="#1b1b1b" roughness={0.85} />
    </mesh>)}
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
