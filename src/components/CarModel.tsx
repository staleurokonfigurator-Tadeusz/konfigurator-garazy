"use client";

import { useEffect, useMemo } from 'react';
import type { GarageConfig } from '@/types';
import { getAssemblyLayout } from '@/lib/garageAssembly';
import { getCarportLayout } from '@/lib/garageExtras';
import { CAR_SPECS, type CarType } from '@/lib/garagePresets';
import { buildCarGeometry, createCarMaterials, createContactShadow, type MaterialKey } from '@/lib/carBuilder';

/**
 * Realistyczne auto budowane proceduralnie (src/lib/carBuilder.ts) – bez
 * pobierania plików. Geometria i materiały są wspólne dla wszystkich aut
 * danego typu w scenie. Nie należy do grupy eksportowanej do AR.
 */
const noRaycast = () => null;

function useCarAssets(type: CarType) {
  const assets = useMemo(() => {
    const geometries = buildCarGeometry(type);
    const materials = createCarMaterials(type);
    const shadow = createContactShadow(type);
    const meshes = (Object.keys(geometries) as MaterialKey[])
      .filter(key => geometries[key])
      .map(key => ({ key, geometry: geometries[key]!, material: materials[key] }));
    return { meshes, materials, shadow, geometries };
  }, [type]);
  useEffect(() => () => {
    assets.meshes.forEach(mesh => mesh.geometry.dispose());
    Object.values(assets.materials).forEach(material => material.dispose());
    assets.shadow.geometry.dispose(); assets.shadow.material.dispose(); assets.shadow.texture.dispose();
  }, [assets]);
  return assets;
}

function Car({ assets, position }: { assets: ReturnType<typeof useCarAssets>; position: [number, number, number] }) {
  // Przód auta (lokalne +x) skierowany w głąb garażu (świat −z).
  return <group position={position} rotation={[0, Math.PI / 2, 0]}>
    {assets.meshes.map(({ key, geometry, material }) => <mesh key={key} geometry={geometry} material={material} castShadow={key !== 'plate'} receiveShadow={key === 'paint' || key === 'plastic'} raycast={noRaycast} />)}
    <mesh geometry={assets.shadow.geometry} material={assets.shadow.material} raycast={noRaycast} renderOrder={-1} />
  </group>;
}

/** Auta za każdą bramą na froncie oraz w wiatach o szerokości od 250 cm. */
export default function GarageCars({ config, type }: { config: GarageConfig; type: CarType }) {
  const spec = CAR_SPECS[type];
  const assets = useCarAssets(type);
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
  return <group name="carPreview">{cars.map((position, index) => <Car key={index} assets={assets} position={position} />)}</group>;
}
