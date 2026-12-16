"use client";

import { useMemo, useRef, useState, useEffect, useLayoutEffect } from 'react';
import { GarageConfig, WallFace, SheetProfile, type ColorOption, type GarageElement } from '@/types';
import * as THREE from 'three';
import WallGeometry from './WallGeometry';
import { createRoofSheetGeometry } from '@/lib/roofSheetGeometry';
import { getThreePerformanceProfile } from '@/lib/threePerformance';
import { useFrame, useThree } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import { getFrontCanopy, sharedRoofHeightAt, type SharedRoofProfile } from '@/lib/garageAssembly';
import PirPanelJoints from './PirPanelJoints';
import { getCarportSides, getCarportSettings, getCarportLayout, getCarportSlatColorIds, getCarportSlatCount, getGateColor, isCarportInsertSlat, type CarportSide } from '@/lib/garageExtras';
import { isPirGarage } from '@/lib/garageMaterial';
import { getSheetAppearance } from '@/lib/surfaceAppearance';
import { createSheetProfileMaps, fitSheetProfileMaps, sheetReliefStrength, type SheetProfileMaps } from '@/lib/sheetProfileTextures';
import { GOLDEN_OAK_TEXTURE, DARK_WALNUT_TEXTURE, WINCHESTER_TEXTURE, WOOD_NORMAL_TEXTURE } from '@/lib/woodTextures';

function getColorAppearance(isWood: boolean, colorId: string | undefined, colors: { id: string; type?: string }[]) {
  return getSheetAppearance(isWood, colors.find(color => String(color.id) === colorId)?.type || '');
}

interface GarageModelProps {
  config: GarageConfig;
  roofOnly?: boolean;
  hideRoof?: boolean;
  recessWallsOnly?: boolean;
  sharedRoof?: SharedRoofProfile;
  worldX?: number;
  colors?: ColorOption[];
  /** Otwiera wszystkie bramy (przycisk „Otwórz bramy”, podgląd auta). */
  gatesOpen?: boolean;
}

const PROFILE_TYPES: SheetProfile[] = ['pionowe-t7', 'poziome-t7', 'pionowe-t14', 'poziome-t14', 'pionowe-t17', 'poziome-t17', 'pionowe-rabek'];
const LOCAL_WOOD_TEXTURES = new Set([GOLDEN_OAK_TEXTURE, DARK_WALNUT_TEXTURE]);

type ProfileOpening = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type RoofSlopeAxis = 'x' | 'z';

function createRoofTileReliefGeometry(width: number, depth: number, slopeAxis: RoofSlopeAxis, maxSegments = 64) {
  const widthSegments = Math.min(maxSegments, Math.max(16, Math.round(width / 0.07)));
  const depthSegments = Math.min(maxSegments, Math.max(16, Math.round(depth / 0.07)));
  const geometry = new THREE.PlaneGeometry(width, depth, widthSegments, depthSegments);
  geometry.rotateX(-Math.PI / 2);

  const positions = geometry.attributes.position as THREE.BufferAttribute;
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index);
    const z = positions.getZ(index);
    const alongSlope = slopeAxis === 'x' ? x : z;
    const acrossSlope = slopeAxis === 'x' ? z : x;

    // Wyraźny profil fali biegnący od kalenicy do okapu oraz poprzeczny
    // uskok każdego rzędu dachówki. To rzeczywista geometria, nie płaski obraz.
    const channelPhase = (acrossSlope / 0.36) * Math.PI * 2;
    const channel = Math.pow((Math.cos(channelPhase) + 1) / 2, 7) * 0.045;
    const tileWave = (Math.sin(channelPhase * 2) + 1) * 0.004;
    const rowPeriod = 0.34;
    const rowPhase = ((alongSlope % rowPeriod) + rowPeriod) % rowPeriod;
    const rowLip = rowPhase < 0.055 ? (1 - rowPhase / 0.055) * 0.028 : 0;
    positions.setY(index, channel + tileWave + rowLip);
  }

  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function RoofTileRelief({
  width,
  depth,
  slopeAxis,
  position,
  color,
  texture,
  normalTexture,
}: {
  width: number;
  depth: number;
  slopeAxis: RoofSlopeAxis;
  position: [number, number, number];
  color: string;
  texture: THREE.Texture;
  normalTexture?: THREE.Texture;
}) {
  const maxSegments = useMemo(() => getThreePerformanceProfile().lowPower ? 32 : 64, []);
  const geometry = useMemo(() => createRoofTileReliefGeometry(width, depth, slopeAxis, maxSegments), [width, depth, slopeAxis, maxSegments]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh position={position} geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial
        key={`roof-tile-${color}-${texture.uuid}`}
        map={texture}
        normalMap={normalTexture}
        normalScale={normalTexture ? new THREE.Vector2(0.14, 0.14) : undefined}
        color={color}
        roughness={normalTexture ? 0.6 : 0.42}
        metalness={normalTexture ? 0.08 : 0.38}
        envMapIntensity={0.95}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function RoofSheetRelief({ width, depth, slopeAxis, position, color, texture, isWood, appearance }: {
  width: number; depth: number; slopeAxis: RoofSlopeAxis; position: [number, number, number];
  color: string; texture?: THREE.Texture; isWood: boolean; appearance: ReturnType<typeof getSheetAppearance>;
}) {
  const geometry = useMemo(() => createRoofSheetGeometry(width, depth, slopeAxis), [width, depth, slopeAxis]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={position} castShadow>
    <meshStandardMaterial color={isWood ? '#ffffff' : color} map={texture} vertexColors {...appearance} side={THREE.DoubleSide} />
  </mesh>;
}

function resolveColor(colorId: string | undefined, colors: ColorOption[] = []): { hex: string; isWood: boolean; textureUrl: string } {
  const normalizedId = String(colorId || '');
  if (!normalizedId) return { hex: '#d4d4d4', isWood: false, textureUrl: '' };
  if (normalizedId.startsWith('#')) return { hex: normalizedId, isWood: false, textureUrl: '' };
  const found = (colors || []).find(c => String(c.id) === normalizedId);
  if (!found) return { hex: '#d4d4d4', isWood: false, textureUrl: '' };

  const hasTexture = Boolean(found.texture && found.texture.trim() !== '');
  const isWoodType = found.type ? found.type.toLowerCase().includes('drewn') : false;
  const colorSignature = `${found.id || ''} ${found.label || ''}`.toLocaleLowerCase('pl-PL');
  let textureUrl = found.texture || '';

  // Najpopularniejsze dekory są utrzymywane razem z aplikacją. Dzięki temu
  // model, eksport GLB i PDF nie zależą od CORS ani od chwilowej dostępności
  // zewnętrznego hostingu mediów WordPressa.
  if (/winchester/.test(colorSignature)) {
    textureUrl = WINCHESTER_TEXTURE;
  } else if (normalizedId === 'zloty-dab' || /z[lł]ot|golden|d[aą]b|oak/.test(colorSignature)) {
    textureUrl = GOLDEN_OAK_TEXTURE;
  } else if (normalizedId === 'ciemny-orzech' || /orzech|walnut/.test(colorSignature)) {
    textureUrl = DARK_WALNUT_TEXTURE;
  }

  return { hex: found.hex || '#d4d4d4', isWood: hasTexture || isWoodType || Boolean(textureUrl), textureUrl };
}

const PANEL_COUNT = 5;

interface GateSheetMaps {
  fit(profile: SheetProfile, width: number, height: number): ReturnType<typeof fitSheetProfileMaps>;
  fitDecor(texture: THREE.Texture | undefined, width: number, height: number): THREE.Texture | undefined;
}
interface GateProps {
  el: GarageElement;
  woodColor: THREE.Texture;
  woodNormal: THREE.Texture;
  woodColorHoriz: THREE.Texture;
  woodNormalHoriz: THREE.Texture;
  profileTextures: GateSheetMaps;
  config: GarageConfig;
  colors: ColorOption[];
  loadedTextures: Record<string, THREE.Texture>;
}

// Mini komponent rysujący drzwi bezpośrednio na skrzydle bramy
const DoorInGate = ({ xOffset, yOffset, thick, gateMatComponent }: { xOffset: number, yOffset: number, thick: number, gateMatComponent: React.ReactNode }) => (
  <group position={[xOffset, yOffset, 0]}>
    <mesh><boxGeometry args={[0.9, 1.9, thick + 0.012]} /><meshStandardMaterial color="#222" roughness={0.8} /></mesh>
    <mesh position={[0,0,0]}><boxGeometry args={[0.84, 1.84, thick + 0.015]} />{gateMatComponent}</mesh>
    <group position={[-0.35, 0, thick/2 + 0.025]}>
      <mesh><sphereGeometry args={[0.025, 16, 16]} /><meshStandardMaterial color="#111" metalness={0.8} roughness={0.5} /></mesh>
    </group>
  </group>
);

function SectionalGate({ el, woodColor, woodColorHoriz, profileTextures, config, colors, loadedTextures }: GateProps) {
  const groupRef = useRef<THREE.Group>(null);
  const progress = useRef(el.isOpen ? 1 : 0);
  const elW = (el.width || 0) * 0.01; const elH = (el.height || 0) * 0.01; const thick = 0.05;
  // Panele ok. 40–50 cm jak w prawdziwej bramie segmentowej (200 cm → 5 paneli).
  const panelCount = Math.max(PANEL_COUNT - 1, Math.round(elH / 0.4));
  const panelH = elH / panelCount;

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    const target = el.isOpen ? 1 : 0;
    progress.current += (target - progress.current) * Math.min(1, delta * 3.0);
    if (Math.abs(target - progress.current) > 0.001) state.invalidate();
    const p = progress.current;
    const panels = groupRef.current.children;
    for (let i = 0; i < panelCount; i++) {
      const panel = panels[i] as THREE.Group;
      if (!panel) continue;
      const startY = i * panelH + panelH / 2;
      const totalTravel = elH + 0.1; 
      const currentS = startY + p * totalTravel;
      const maxY = elH - panelH / 2;
      if (currentS <= maxY + 0.005) { panel.position.set(0, currentS, 0); panel.rotation.x = 0; } 
      else { const overflow = currentS - maxY; panel.position.set(0, maxY, -overflow); panel.rotation.x = -Math.PI / 2; panel.position.y = elH - thick / 2; }
    }
  });

  const gateColorId = getGateColor(config, el);
  const { hex: gateHex, isWood, textureUrl } = resolveColor(gateColorId, colors);
  const gateProfile = ((el.profile || config?.gateProfile) || 'poziome-t14') as SheetProfile;
  const isHorizontal = gateProfile.startsWith('poziome');
  const baseWoodColor = textureUrl && loadedTextures[textureUrl] ? loadedTextures[textureUrl] : woodColor;
  const baseWoodColorHoriz = textureUrl && loadedTextures[`${textureUrl}_horiz`] ? loadedTextures[`${textureUrl}_horiz`] : woodColorHoriz;
  const activeColorMap = isWood ? (isHorizontal ? baseWoodColorHoriz : baseWoodColor) : undefined;
  const profileMap = profileTextures.fit(gateProfile, elW - 0.02, panelH);
  const panelColorMap = profileTextures.fitDecor(activeColorMap, elW - 0.02, panelH);

  return (
    <group ref={groupRef} position={[(el.x || 0) * 0.01, (el.y || 0) * 0.01, 0]}>
      {Array.from({ length: panelCount }, (_, i) => (
        <group key={i} position={[0, i * panelH + panelH / 2, 0]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[elW - 0.02, panelH - 0.005, thick]} />
            <meshStandardMaterial key={`sectional-${gateColorId}-${gateProfile}`} map={panelColorMap} normalMap={profileMap.normal} aoMap={profileMap.ao} {...sheetReliefStrength(isWood)} color={isWood ? '#ffffff' : gateHex} {...getColorAppearance(isWood, gateColorId, colors)} />
          </mesh>
          {/* Szczelina między panelami bramy segmentowej. */}
          <mesh position={[0, panelH / 2 - 0.002, thick / 2 + 0.001]}><boxGeometry args={[elW - 0.03, 0.006, 0.004]} /><meshStandardMaterial color="#1c1c1c" roughness={0.9} /></mesh>
        </group>
      ))}
    </group>
  );
}

function AnimatedGate({ el, woodColor, woodNormal, woodColorHoriz, woodNormalHoriz, profileTextures, config, colors, loadedTextures }: GateProps) {
  const ref = useRef<THREE.Group>(null);
  const elW = (el.width || 0) * 0.01; const elH = (el.height || 0) * 0.01; const thick = 0.05;
  const animState = useRef({ progress: el.isOpen ? 1 : 0 });

  useFrame((state, delta) => {
    if (!ref.current) return;
    const target = el.isOpen ? 1 : 0;
    animState.current.progress += (target - animState.current.progress) * Math.min(1, delta * 2.5);
    if (Math.abs(target - animState.current.progress) > 0.001) state.invalidate();
    const phase = animState.current.progress;
    if (el.gateType === 'up-and-over') { const pivot = ref.current.children[0]; if (pivot) pivot.rotation.x = -phase * (Math.PI / 2); } 
    else if (el.gateType === 'swing') { const leftDoor  = ref.current.children[0]; const rightDoor = ref.current.children[1]; if (leftDoor) leftDoor.rotation.y = -phase * (Math.PI / 2); if (rightDoor) rightDoor.rotation.y = phase * (Math.PI / 2); }
  });

  if (el.gateType === 'sectional') return <SectionalGate el={el} woodColor={woodColor} woodNormal={woodNormal} woodColorHoriz={woodColorHoriz} woodNormalHoriz={woodNormalHoriz} profileTextures={profileTextures} config={config} colors={colors} loadedTextures={loadedTextures} />;

  const gateColorId = getGateColor(config, el);
  const { hex: gateHex, isWood, textureUrl } = resolveColor(gateColorId, colors);
  const gateProfile = ((el.profile || config?.gateProfile) || 'poziome-t14') as SheetProfile;
  const isHorizontal = gateProfile.startsWith('poziome');
  const baseWoodColor = textureUrl && loadedTextures[textureUrl] ? loadedTextures[textureUrl] : woodColor;
  const baseWoodColorHoriz = textureUrl && loadedTextures[`${textureUrl}_horiz`] ? loadedTextures[`${textureUrl}_horiz`] : woodColorHoriz;
  const activeColorMap = isWood ? (isHorizontal ? baseWoodColorHoriz : baseWoodColor) : undefined;
  const profileMap = profileTextures.fit(gateProfile, el.gateType === 'swing' ? elW / 2 : elW, elH);
  const leafColorMap = profileTextures.fitDecor(activeColorMap, el.gateType === 'swing' ? elW / 2 : elW, elH);

  const gateMatComponent = <meshStandardMaterial key={`gate-${gateColorId}-${gateProfile}`} map={leafColorMap} normalMap={profileMap.normal} aoMap={profileMap.ao} {...sheetReliefStrength(isWood)} color={isWood ? '#ffffff' : gateHex} {...getColorAppearance(isWood, gateColorId, colors)} />;
  const isLeftHinged = el.hingeSide === 'left';
  const handleXOffset = isLeftHinged ? (elW / 2 - 0.1) : -(elW / 2 - 0.1);

  if (el.gateType === 'swing') {
    return (
      <group ref={ref} position={[(el.x || 0) * 0.01, (el.y || 0) * 0.01, 0]}>
        <group position={[-elW / 2, 0, 0]}>
          <mesh position={[elW / 4, elH / 2, 0]} castShadow receiveShadow><boxGeometry args={[elW / 2 - 0.01, elH - 0.02, thick]} />{gateMatComponent}</mesh>
          <group position={[elW / 2 - 0.1, elH / 2, thick / 2 + 0.025]}><mesh><sphereGeometry args={[0.028, 16, 16]} /><meshStandardMaterial color="#333" roughness={0.5} metalness={0.8} /></mesh><mesh position={[0, -0.05, 0]}><cylinderGeometry args={[0.012, 0.012, 0.1, 8]} /><meshStandardMaterial color="#333" roughness={0.5} /></mesh></group>
        </group>
        <group position={[elW / 2, 0, 0]}>
          <mesh position={[-elW / 4, elH / 2, 0]} castShadow receiveShadow><boxGeometry args={[elW / 2 - 0.01, elH - 0.02, thick]} />{gateMatComponent}</mesh>
          <group position={[-elW / 2 + 0.1, elH / 2, thick / 2 + 0.025]}><mesh><sphereGeometry args={[0.028, 16, 16]} /><meshStandardMaterial color="#333" roughness={0.5} metalness={0.8} /></mesh><mesh position={[0, -0.05, 0]}><cylinderGeometry args={[0.012, 0.012, 0.1, 8]} /><meshStandardMaterial color="#333" roughness={0.5} /></mesh></group>
          {el.hasDoor && <DoorInGate xOffset={-elW / 4} yOffset={0.95} thick={thick} gateMatComponent={gateMatComponent} />}
        </group>
      </group>
    );
  }
  
  return (
    <group ref={ref} position={[(el.x || 0) * 0.01, (el.y || 0) * 0.01, 0]}>
      <group position={[0, elH, 0]}>
        <mesh position={[0, -elH / 2, 0]} castShadow receiveShadow><boxGeometry args={[elW - 0.02, elH - 0.02, thick]} />{gateMatComponent}</mesh>
        <group position={[handleXOffset, -elH + 0.25, thick / 2 + 0.025]}><mesh><sphereGeometry args={[0.028, 16, 16]} /><meshStandardMaterial color="#333" roughness={0.5} metalness={0.8} /></mesh><mesh position={[0, -0.05, 0]}><cylinderGeometry args={[0.012, 0.012, 0.1, 8]} /><meshStandardMaterial color="#333" roughness={0.5} /></mesh></group>
        {el.hasDoor && <DoorInGate xOffset={elW / 4} yOffset={-elH + 0.95} thick={thick} gateMatComponent={gateMatComponent} />}
      </group>
    </group>
  );
}

export default function GarageModel({ config, colors = [], roofOnly = false, hideRoof = false, recessWallsOnly = false, sharedRoof, worldX = 0, gatesOpen = false }: GarageModelProps) {
  const w = (config.width || 300) * 0.01;
  const l = (config.length || 500) * 0.01;
  const h = (config.height || 210) * 0.01;
  const isPir = isPirGarage(config);
  // Representative panel thickness in the preview; external dimensions stay unchanged.
  const t = isPir ? 0.10 : 0.05;
  const slopeH = 0.4;
  const roofContactOverlap = 0.005;
  const materialRoot = useRef<THREE.Group>(null);
  const shaderSignatures = useRef(new WeakMap<THREE.Material, string>());
  const invalidate = useThree(state => state.invalidate); 

  const hasCarport = config.hasCarport || false;
  const carportLayout = getCarportLayout(config);
  const minX = -w/2 - carportLayout.left/100;
  const maxX = w/2 + carportLayout.right/100;
  const totalW = maxX - minX;
  const centerX = (minX + maxX) / 2; 
  const gableCenterX = sharedRoof ? ((sharedRoof.minX+sharedRoof.maxX)/2-worldX)/100 : centerX;

  const [woodNormalSource, premiumWoodSource, walnutWoodSource, roofTileSource] = useTexture([
    WOOD_NORMAL_TEXTURE,
    GOLDEN_OAK_TEXTURE,
    DARK_WALNUT_TEXTURE,
    '/textures/blachodachowka-light-v3.webp',
  ]);
  const [loadedTextures, setLoadedTextures] = useState<Record<string, THREE.Texture>>({});

  // Własne kolory bram i lameli – odświeżenie materiałów po ich zmianie.
  const extraColorKey = JSON.stringify([(config.elements || []).map(el => el.color || ''), getCarportSlatColorIds(config)]);
  useEffect(() => {
    const urlsToLoad = Array.from(new Set([
      resolveColor(config.wallColor, colors).textureUrl,
      resolveColor(config.roofColor, colors).textureUrl,
      resolveColor(config.gateColor, colors).textureUrl,
      resolveColor(config.doorColor, colors).textureUrl,
      resolveColor(config.windowColor, colors).textureUrl,
      resolveColor(config.cornerFlashingColor, colors).textureUrl,
      resolveColor(config.roofFlashingColor, colors).textureUrl,
      resolveColor(config.gutterColor, colors).textureUrl,
      resolveColor(config.carportBaseColor || '#333333', colors).textureUrl,
      resolveColor(getCarportSettings(config,'left').postColor, colors).textureUrl,
      resolveColor(getCarportSettings(config,'right').postColor, colors).textureUrl,
      resolveColor(config.carportInsertColor || config.gateColor, colors).textureUrl,
      ...(config.elements || []).filter(el => el.type === 'gate' && el.color).map(el => resolveColor(el.color, colors).textureUrl),
      ...getCarportSlatColorIds(config).map(id => resolveColor(id, colors).textureUrl),
    ].filter(url => url !== '' && !LOCAL_WOOD_TEXTURES.has(url))));

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    urlsToLoad.forEach(url => {
      if (!loadedTextures[url]) {
        loader.load(url, (tex) => {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.repeat.set(0.65, 0.65);
          tex.anisotropy = 2;

          const horizTex = tex.clone();
          horizTex.rotation = Math.PI / 2;
          horizTex.center.set(0.5, 0.5);
          horizTex.wrapS = horizTex.wrapT = THREE.RepeatWrapping;
          horizTex.needsUpdate = true;
          setLoadedTextures(prev => ({ ...prev, [url]: tex, [`${url}_horiz`]: horizTex }));
        });
      }
    });
  }, [config, colors, loadedTextures]);

  const showGutters = isPir || config.gutters || (config.extraOptions || []).some(id => id.toLowerCase().includes('rynn'));
  const showCornerFlashings = (config.extraOptions || []).includes('cornerFlashings');
  const showRoofFlashings = (config.extraOptions || []).includes('roofFlashings');
  const isRoofTile = !isPir && (config.extraOptions || []).includes('roofTile');

  const { woodColor, woodColorHoriz, walnutColor, walnutColorHoriz, woodNormal, woodNormalHoriz, roofTileTexture } = useMemo(() => {
    const prepareClone = (source: THREE.Texture, rotate = false, repeat = 0.65) => {
      const texture = source.clone();
      texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
      texture.repeat.set(repeat, repeat);
      texture.center.set(0.5, 0.5);
      texture.rotation = rotate ? Math.PI / 2 : 0;
      texture.anisotropy = 2;
      texture.needsUpdate = true;
      return texture;
    };

    const verticalColor = prepareClone(premiumWoodSource, true);
    verticalColor.colorSpace = THREE.SRGBColorSpace;
    const horizontalColor = prepareClone(premiumWoodSource, false);
    horizontalColor.colorSpace = THREE.SRGBColorSpace;
    const verticalWalnut = prepareClone(walnutWoodSource, true);
    verticalWalnut.colorSpace = THREE.SRGBColorSpace;
    const horizontalWalnut = prepareClone(walnutWoodSource, false);
    horizontalWalnut.colorSpace = THREE.SRGBColorSpace;
    const verticalNormal = prepareClone(woodNormalSource, true, 0.65);
    verticalNormal.colorSpace = THREE.NoColorSpace;
    const horizontalNormal = prepareClone(woodNormalSource, false, 0.65);
    horizontalNormal.colorSpace = THREE.NoColorSpace;
    const roofTile = roofTileSource.clone();
    roofTile.wrapS = roofTile.wrapT = THREE.MirroredRepeatWrapping;
    roofTile.repeat.set(3.2, 4.2);
    roofTile.colorSpace = THREE.SRGBColorSpace;
    roofTile.anisotropy = 2;
    roofTile.needsUpdate = true;

    return {
      woodColor: verticalColor,
      woodColorHoriz: horizontalColor,
      walnutColor: verticalWalnut,
      walnutColorHoriz: horizontalWalnut,
      woodNormal: verticalNormal,
      woodNormalHoriz: horizontalNormal,
      roofTileTexture: roofTile,
    };
  }, [premiumWoodSource, walnutWoodSource, woodNormalSource, roofTileSource]);

  const materialTextures = useMemo<Record<string, THREE.Texture>>(() => ({
    ...loadedTextures,
    [GOLDEN_OAK_TEXTURE]: woodColor,
    [`${GOLDEN_OAK_TEXTURE}_horiz`]: woodColorHoriz,
    [DARK_WALNUT_TEXTURE]: walnutColor,
    [`${DARK_WALNUT_TEXTURE}_horiz`]: walnutColorHoriz,
  }), [loadedTextures, woodColor, woodColorHoriz, walnutColor, walnutColorHoriz]);

  // Demand rendering needs a frame after material maps and shader flags change.
  useLayoutEffect(() => {
    materialRoot.current?.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        if (!(material instanceof THREE.MeshStandardMaterial)) return;
        const signature = [!!material.map, !!material.normalMap, !!material.bumpMap, material.side, material.transparent].join(':');
        const previous = shaderSignatures.current.get(material);
        if (previous !== undefined && previous !== signature) material.needsUpdate = true;
        shaderSignatures.current.set(material, signature);
      });
    });
    invalidate();
  }, [config.wallColor, config.roofColor, config.gateColor, config.doorColor, config.windowColor, config.cornerFlashingColor, config.roofFlashingColor, config.gutterColor, config.carportBaseColor, config.carportInsertColor, config.carportLeft?.postColor, config.carportRight?.postColor, extraColorKey, materialTextures, colors, invalidate]);

  useEffect(() => () => {
    woodColor.dispose();
    woodColorHoriz.dispose();
    walnutColor.dispose();
    walnutColorHoriz.dispose();
    woodNormal.dispose();
    woodNormalHoriz.dispose();
    roofTileTexture.dispose();
  }, [woodColor, woodColorHoriz, walnutColor, walnutColorHoriz, woodNormal, woodNormalHoriz, roofTileTexture]);

  // Profil blachy jako mapa normalnych + okluzji (zamiast setek żeber z geometrii):
  // naturalne cieniowanie fal, brak migotania i dużo mniej trójkątów na telefonie.
  const sheetMaps = useMemo(() => {
    const anisotropy = getThreePerformanceProfile().lowPower ? 2 : 6;
    const base = Object.fromEntries(PROFILE_TYPES.map(profile => [profile, createSheetProfileMaps(profile, anisotropy)])) as Record<SheetProfile, SheetProfileMaps>;
    const cache = new Map<string, ReturnType<typeof fitSheetProfileMaps>>();
    const decorCache = new Map<string, THREE.Texture>();
    return {
      base,
      /** Dekor w skali rzeczywistej na powierzchni o UV 0..1 (skrzydło bramy, drzwi). */
      fitDecor(texture: THREE.Texture | undefined, width: number, height: number) {
        if (!texture) return undefined;
        const key = `${texture.uuid}|${width.toFixed(3)}|${height.toFixed(3)}`;
        let fitted = decorCache.get(key);
        if (!fitted) {
          fitted = texture.clone();
          fitted.repeat.set(texture.repeat.x * width, texture.repeat.y * height);
          fitted.needsUpdate = true;
          decorCache.set(key, fitted);
        }
        return fitted;
      },
      fit(profile: SheetProfile, width: number, height: number) {
        const key = `${profile}|${width.toFixed(3)}|${height.toFixed(3)}`;
        let maps = cache.get(key);
        if (!maps) { maps = fitSheetProfileMaps(base[profile] || base['pionowe-t7'], width, height); cache.set(key, maps); }
        return maps;
      },
      dispose() {
        cache.forEach(maps => { maps.normal.dispose(); maps.ao.dispose(); });
        decorCache.forEach(texture => texture.dispose());
        Object.values(base).forEach(maps => { maps.normal.dispose(); maps.ao.dispose(); });
      },
    };
  }, []);
  useEffect(() => () => sheetMaps.dispose(), [sheetMaps]);
  const profileTextures = sheetMaps;

  const rt = String(config.roofType || '').toLowerCase();
  const isDualFrontBack = rt === 'dual-slope-front-back' || rt.includes('dwuspad-przod-tyl');
  const isDualLeftRight = (rt.includes('dual') || rt.includes('dwuspad')) && !isDualFrontBack;
  const isFront = rt.includes('front') || rt.includes('przód');
  const isBack = rt.includes('back') || rt.includes('tył');
  const isLeft = rt.includes('left') || rt.includes('lewo');
  const isRight = rt.includes('right') || rt.includes('prawo');

  const getH = (x: number, z: number) => {
    if (sharedRoof) return sharedRoofHeightAt(sharedRoof,worldX+x*100)/100;
    if (isDualLeftRight) return h + slopeH * (1 - Math.abs(x - centerX) / (totalW / 2));
    if (isDualFrontBack) return h + slopeH * (1 - Math.abs(z) / (l / 2));
    if (isFront) return h + slopeH * (0.5 - z/l);
    if (isBack) return h + slopeH * (0.5 + z/l);
    if (isLeft) return h + slopeH * ((x - minX) / totalW); 
    if (isRight) return h + slopeH * (1 - (x - minX) / totalW);
    return h;
  };

  const createGarageFrontShape = () => {
    const s = new THREE.Shape();
    s.moveTo(-w/2, 0); s.lineTo(w/2, 0); s.lineTo(w/2, getH(w/2, l/2));
    if (isDualLeftRight && gableCenterX > -w/2 && gableCenterX < w/2) s.lineTo(gableCenterX, getH(gableCenterX, l/2));
    s.lineTo(-w/2, getH(-w/2, l/2));
    s.closePath(); return s;
  };

  const createGarageBackShape = () => {
    const s = new THREE.Shape();
    s.moveTo(-w/2, 0); s.lineTo(w/2, 0); s.lineTo(w/2, getH(-w/2, -l/2)); 
    if (isDualLeftRight && gableCenterX > -w/2 && gableCenterX < w/2) s.lineTo(-gableCenterX, getH(gableCenterX, -l/2));
    s.lineTo(-w/2, getH(w/2, -l/2)); 
    s.closePath(); return s;
  };

  const createGarageSideShape = (isRightSide: boolean) => {
    const s = new THREE.Shape();
    const wallX = isRightSide ? w/2 : -w/2;
    s.moveTo(0, 0); s.lineTo(l, 0);
    s.lineTo(l, getH(wallX, -l/2));
    if (isDualFrontBack) s.lineTo(l / 2, getH(wallX, 0));
    s.lineTo(0, getH(wallX, l/2));
    s.closePath(); return s;
  };

  const wallExtrude = { depth: t, bevelEnabled: false };

  const renderWallGeometry = (wall: WallFace, shape: THREE.Shape, isSide = false, isLeftWall = false) => {
    const openings = (config.elements || []).filter(element => element.wall === wall).map(element => ({
      x: isSide ? ((l - 2*t) / 2 + (isLeftWall ? -1 : 1) * (element.x || 0) / 100) : (element.x || 0) / 100,
      y: (element.y || 0) / 100 + (element.height || 0) / 200,
      width: (element.width || 0) / 100,
      height: (element.height || 0) / 100,
    }));
    return <WallGeometry outlineKey={JSON.stringify(shape.getPoints().map(point => [point.x, point.y]))}
      openingsKey={JSON.stringify(openings)} depth={t} />;
  };

  const getProfileOpenings = (wall: WallFace, isSide = false, isLeftWall = false): ProfileOpening[] => {
    return (config.elements || []).filter(e => e.wall === wall).map((el) => {
      let xShape = (el.x || 0) * 0.01;
      if (isSide) {
        xShape = isLeftWall
          ? ((l - 2 * t) / 2 - (el.x || 0) * 0.01)
          : ((l - 2 * t) / 2 + (el.x || 0) * 0.01);
      }

      return {
        x: isSide ? xShape - l / 2 : xShape,
        y: (el.y || 0) * 0.01 + ((el.height || 0) * 0.01) / 2 - h / 2,
        width: (el.width || 0) * 0.01,
        height: (el.height || 0) * 0.01,
      };
    });
  };

  const renderWallRelief = (
    wall: WallFace,
    pos: [number, number, number],
    rotY: number,
    isSide = false,
    isLeftWall = false,
    shapeOverride?: THREE.Shape,
  ) => {
    if (isPir && shapeOverride) return null;
    if (!isPir) return null; // fale blachy daje mapa normalnych materiału ściany
    const surfaceZ = isLeftWall ? -0.002 : t + 0.002;

    return (
      <group position={pos} rotation={[0, rotY, 0]}>
        <PirPanelJoints
          width={isSide ? l : w} height={h}
          openings={getProfileOpenings(wall, isSide, isLeftWall)}
          position={[isSide ? l / 2 : 0, h / 2, surfaceZ]}
          color={wallHex}
          direction="horizontal"
        />
      </group>
    );
  };

  // Ościeżnica wokół otworu: wyraźnie oddziela bramę/drzwi od ściany, także w rzucie 2D.
  const renderOpeningFrame = (key: string, colorId: string | undefined, xPos: number, elY: number, elW: number, elH: number, withSill: boolean) => {
    const { hex, isWood, textureUrl } = resolveColor(colorId, colors);
    const frameColor = isWood ? '#9c9c9c' : `#${new THREE.Color(hex).multiplyScalar(0.62).getHexString()}`;
    const map = isWood && textureUrl ? materialTextures[textureUrl] : undefined;
    const f = 0.045, depth = t + 0.03;
    const pieces: Array<[number, number, number, number]> = [
      [0, elH / 2 + f / 2, elW + 2 * f, f],
      [-(elW / 2 + f / 2), 0, f, elH],
      [elW / 2 + f / 2, 0, f, elH],
    ];
    if (withSill) pieces.push([0, -elH / 2 - f / 2, elW + 2 * f, f]);
    return <group key={`frame-${key}`} position={[xPos, elY + elH / 2, t / 2]}>
      {pieces.map(([x, y, pw, ph], index) => <mesh key={index} position={[x, y, 0]} castShadow receiveShadow>
        <boxGeometry args={[pw, ph, depth]} />
        <meshStandardMaterial color={frameColor} map={map} roughness={0.55} metalness={isWood ? 0.02 : 0.25} />
      </mesh>)}
    </group>;
  };

  const renderElements = (wall: WallFace, pos: [number, number, number], rotY: number, isSide = false, isLeftWall = false) => {
    return (
      <group position={pos} rotation={[0, rotY, 0]}>
        {(config.elements || []).filter(e => e.wall === wall && e.type !== 'skylight').map((el) => {
          const elW = (el.width || 0) * 0.01; const elH = (el.height || 0) * 0.01; const elY = (el.y || 0) * 0.01;
          let xPos = (el.x || 0) * 0.01;
          if (isSide) xPos = isLeftWall ? ((l - 2*t) / 2 - (el.x || 0) * 0.01) : ((l - 2*t) / 2 + (el.x || 0) * 0.01);
          const colorId = el.type === 'gate' ? getGateColor(config, el) : el.type === 'door' ? config.doorColor : config.windowColor;
          return renderOpeningFrame(el.id, colorId, xPos, elY, elW, elH, el.type !== 'gate' && el.type !== 'door');
        })}
        {(config.elements || []).filter(e => e.wall === wall).map((el) => {
          const elW = (el.width || 0) * 0.01; const elH = (el.height || 0) * 0.01; const elY = (el.y || 0) * 0.01;
          let xPos = (el.x || 0) * 0.01;
          if (isSide) xPos = isLeftWall ? ((l - 2*t) / 2 - (el.x || 0) * 0.01) : ((l - 2*t) / 2 + (el.x || 0) * 0.01);

          if (el.type === 'window' || el.type === 'pvc-window') {
            const { hex: windowHex, isWood: isWinWood, textureUrl: winTexUrl } = resolveColor(config.windowColor, colors);
            const winTex = isWinWood && winTexUrl && materialTextures[winTexUrl] ? materialTextures[winTexUrl] : undefined;
            const fc = isWinWood ? '#ffffff' : (windowHex && windowHex !== '#d4d4d4' ? windowHex : '#333');
            
            return (
              <group key={el.id} position={[xPos, elY + elH / 2, t / 2]}>
                <mesh castShadow receiveShadow><boxGeometry args={[elW - 0.06, elH - 0.06, t - 0.02]} /><meshStandardMaterial color="#1a2a3a" opacity={0.55} transparent roughness={0.05} metalness={0.95} envMapIntensity={2.5} /></mesh>
                <mesh><boxGeometry args={[elW, 0.04, t + 0.02]} /><meshStandardMaterial color={fc} map={winTex} roughness={0.3} metalness={0.6} /></mesh>
                <mesh><boxGeometry args={[0.04, elH, t + 0.02]} /><meshStandardMaterial color={fc} map={winTex} roughness={0.3} metalness={0.6} /></mesh>
              </group>
            );
          } else if (el.type === 'skylight') {
            return <group key={el.id} position={[xPos, elY + elH / 2, t / 2]}><mesh castShadow={false}><boxGeometry args={[elW, elH, 0.01]} /><meshStandardMaterial color="#e0f7fa" opacity={0.4} transparent roughness={0.05} metalness={0.6} side={THREE.DoubleSide} /></mesh></group>;
          } else if (el.type === 'gate') {
            return <AnimatedGate key={el.id} el={{ ...el, x: xPos * 100, isOpen: el.isOpen || gatesOpen }} woodColor={woodColor} woodNormal={woodNormal} woodColorHoriz={woodColorHoriz} woodNormalHoriz={woodNormalHoriz} profileTextures={profileTextures} config={config} colors={colors} loadedTextures={materialTextures} />;
          } else {
            const { hex: doorHex, isWood: isDoorWood, textureUrl: doorTexUrl } = resolveColor(config.doorColor, colors);
            const isHorizontal = config.doorProfile?.startsWith('poziome');
            const baseDoorWood = doorTexUrl && materialTextures[doorTexUrl] ? materialTextures[doorTexUrl] : woodColor;
            const baseDoorWoodHoriz = doorTexUrl && materialTextures[`${doorTexUrl}_horiz`] ? materialTextures[`${doorTexUrl}_horiz`] : woodColorHoriz;
            const activeColorMap = isDoorWood ? (isHorizontal ? baseDoorWoodHoriz : baseDoorWood) : undefined;
            const doorProfileMap = sheetMaps.fit((config.doorProfile || 'poziome-t14') as SheetProfile, elW, elH);
            const doorColorMap = sheetMaps.fitDecor(activeColorMap, elW, elH);
            const isLeftHinged = el.hingeSide === 'left';
            const handleXOffset = isLeftHinged ? (elW / 2 - 0.1) : -(elW / 2 - 0.1);
            const hingeXOffset = isLeftHinged ? -(elW / 2 - 0.02) : (elW / 2 - 0.02);

            return (
              <group key={el.id} position={[xPos, elY + elH / 2, t / 2]}>
                <mesh castShadow receiveShadow><boxGeometry args={[elW - 0.02, elH - 0.02, t + 0.01]} /><meshStandardMaterial key={`door-${config.doorColor}-${config.doorProfile}`} map={doorColorMap} normalMap={doorProfileMap.normal} aoMap={doorProfileMap.ao} {...sheetReliefStrength(isDoorWood)} color={isDoorWood ? '#ffffff' : doorHex} {...getColorAppearance(isDoorWood, config.doorColor, colors)} /></mesh>
                <group position={[handleXOffset, 0, t / 2 + 0.025]}><mesh><sphereGeometry args={[0.028, 16, 16]} /><meshStandardMaterial color="#333" roughness={0.5} metalness={0.8} /></mesh><mesh position={[0, -0.05, 0]}><cylinderGeometry args={[0.012, 0.012, 0.1, 8]} /><meshStandardMaterial color="#333" roughness={0.5} /></mesh></group>
                <mesh position={[hingeXOffset, elH / 3, t / 2 + 0.01]}><boxGeometry args={[0.02, 0.08, 0.02]} /><meshStandardMaterial color="#333" /></mesh>
                <mesh position={[hingeXOffset, -elH / 3, t / 2 + 0.01]}><boxGeometry args={[0.02, 0.08, 0.02]} /><meshStandardMaterial color="#333" /></mesh>
              </group>
            );
          }
        })}
      </group>
    );
  };

  const renderRoof = () => {
    const { hex: gutterHex, isWood: isGutterWood, textureUrl: gutterTexUrl } = resolveColor(config.gutterColor, colors);
    const gutterMatProps = { color: isGutterWood ? '#ffffff' : gutterHex, map: isGutterWood && gutterTexUrl && materialTextures[gutterTexUrl] ? materialTextures[gutterTexUrl] : undefined, roughness: 0.6, metalness: 0.5 };
    
    const oX = 0.15; const oZ = 0.15; 
    const projection = getFrontCanopy(config) / 100;
    const rL = l + (oZ * 2) + projection; const rW = totalW + (oX * 2); 

    const { hex: roofHex, isWood: isRoofWood, textureUrl: roofTexUrl } = resolveColor(config.roofColor, colors);
    const { hex: fasciaHex, isWood: isFasciaWood, textureUrl: fasciaTexUrl } = resolveColor(config.roofFlashingColor, colors);
    
    const baseRoofWood = roofTexUrl && materialTextures[roofTexUrl] ? materialTextures[roofTexUrl] : woodColor;
    const baseFasciaWood = fasciaTexUrl && materialTextures[fasciaTexUrl] ? materialTextures[fasciaTexUrl] : undefined;

    const roofTexToUse = isRoofWood ? baseRoofWood : undefined;
    const roofReliefTexture = isRoofWood ? baseRoofWood : roofTileTexture;

    const renderFasciaMat = (attachName: string) => !showRoofFlashings && !isPir ? renderMainRoofMat(attachName) : <meshStandardMaterial attach={attachName} color={isPir && !showRoofFlashings ? '#e8d8ad' : (isFasciaWood ? '#ffffff' : fasciaHex)} map={isFasciaWood && baseFasciaWood && (!isPir || showRoofFlashings) ? baseFasciaWood : undefined} roughness={0.8} metalness={isPir && !showRoofFlashings ? 0 : 0.2} visible={isPir || !!showRoofFlashings} side={THREE.DoubleSide} />;
    const renderSheet = (width: number, depth: number, slopeAxis: RoofSlopeAxis, position: [number,number,number]) => !isRoofTile && <RoofSheetRelief
      width={width} depth={depth} slopeAxis={slopeAxis} position={position} color={roofHex} texture={roofTexToUse}
      isWood={isRoofWood} appearance={getColorAppearance(isRoofWood, config.roofColor, colors)} />;
    const renderMainRoofMat = (attachName: string) => <meshStandardMaterial key={`${attachName}-roof-${config.roofColor}-${config.roofProfile}-${isRoofTile}-${isPir}`} attach={attachName} color={isRoofWood ? '#ffffff' : roofHex} map={isRoofTile ? undefined : roofTexToUse} normalMap={isRoofWood && !isRoofTile ? woodNormal : undefined} normalScale={isRoofWood && !isRoofTile ? new THREE.Vector2(0.14, 0.14) : undefined} {...getColorAppearance(isRoofWood, config.roofColor, colors)} side={THREE.DoubleSide} />;

    const gutterR = 0.035; const pipeR = 0.025;
    
    const renderGutterPipe = (length: number, rot: [number, number, number], posGutter: [number, number, number], posPipe: [number, number, number], pipeHeight: number) => (
      <group>
        <mesh position={posGutter} rotation={rot} castShadow><cylinderGeometry args={[gutterR, gutterR, length, 16]} /><meshStandardMaterial {...gutterMatProps} /></mesh>
        <mesh position={[posPipe[0], posPipe[1] + pipeHeight/2, posPipe[2]]} castShadow><cylinderGeometry args={[pipeR, pipeR, pipeHeight, 16]} /><meshStandardMaterial {...gutterMatProps} /></mesh>
      </group>
    );

    if (isDualLeftRight) {
      const roofTheta = Math.atan2(slopeH, totalW/2);
      const overlap = 0.08; 
      const paneLen = (totalW/2 + oX) / Math.cos(roofTheta) + overlap;
      const liftY = (t/2) / Math.cos(roofTheta); 
      const ridgeY = h + slopeH + liftY - roofContactOverlap; 
      const eavesY = h + liftY - Math.tan(roofTheta)*oX;

      return (
        <group position={[centerX, ridgeY, projection/2]}>
          <group rotation={[0, 0, roofTheta]}>
            <mesh position={[-(paneLen/2 - overlap/2), 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[paneLen, t, rL]} />
              {renderFasciaMat("material-0")}{renderFasciaMat("material-1")}{renderMainRoofMat("material-2")}{renderMainRoofMat("material-3")}{renderFasciaMat("material-4")}{renderFasciaMat("material-5")}
            </mesh>
            {isPir && <PirPanelJoints width={paneLen} height={rL} position={[-(paneLen/2 - overlap/2), t/2 + 0.011, 0]} rotation={[-Math.PI / 2, 0, 0]} color={roofHex} />}
            {renderSheet(paneLen, rL, "x", [-(paneLen/2 - overlap/2), t/2 + 0.002, 0])}
            {isRoofTile && <RoofTileRelief width={paneLen} depth={rL} slopeAxis="x" position={[-(paneLen/2 - overlap/2), t/2 + 0.002, 0]} color={isRoofWood ? '#ffffff' : roofHex} texture={roofReliefTexture} normalTexture={isRoofWood ? woodNormal : undefined} />}
          </group>
          <group rotation={[0, 0, -roofTheta]}>
            <mesh position={[(paneLen/2 - overlap/2), 0, 0]} castShadow receiveShadow>
              <boxGeometry args={[paneLen, t, rL]} />
              {renderFasciaMat("material-0")}{renderFasciaMat("material-1")}{renderMainRoofMat("material-2")}{renderMainRoofMat("material-3")}{renderFasciaMat("material-4")}{renderFasciaMat("material-5")}
            </mesh>
            {isPir && <PirPanelJoints width={paneLen} height={rL} position={[(paneLen/2 - overlap/2), t/2 + 0.011, 0]} rotation={[-Math.PI / 2, 0, 0]} color={roofHex} />}
            {renderSheet(paneLen, rL, "x", [(paneLen/2 - overlap/2), t/2 + 0.002, 0])}
            {isRoofTile && <RoofTileRelief width={paneLen} depth={rL} slopeAxis="x" position={[(paneLen/2 - overlap/2), t/2 + 0.002, 0]} color={isRoofWood ? '#ffffff' : roofHex} texture={roofReliefTexture} normalTexture={isRoofWood ? woodNormal : undefined} />}
          </group>
          {showGutters && (
            <>
              {renderGutterPipe(rL, [Math.PI/2, 0, 0], [-totalW/2 - oX, eavesY - ridgeY - 0.01, 0], [-totalW/2 - oX + 0.035, -ridgeY, -l/2 - oZ + 0.05 - projection/2], eavesY)}
              {renderGutterPipe(rL, [Math.PI/2, 0, 0], [ totalW/2 + oX, eavesY - ridgeY - 0.01, 0], [ totalW/2 + oX - 0.035, -ridgeY, -l/2 - oZ + 0.05 - projection/2], eavesY)}
            </>
          )}
        </group>
      );
    }

    if (isDualFrontBack) {
      const roofTheta = Math.atan2(slopeH, l / 2);
      const overlap = 0.08;
      const paneLen = (l / 2 + oZ) / Math.cos(roofTheta) + overlap;
      const frontPaneLen = (l / 2 + oZ + projection) / Math.cos(roofTheta) + overlap;
      const liftY = (t / 2) / Math.cos(roofTheta);
      const ridgeY = h + slopeH + liftY - roofContactOverlap;
      const eavesY = h + liftY - Math.tan(roofTheta) * oZ;

      return (
        <group position={[centerX, ridgeY, 0]}>
          <group rotation={[roofTheta, 0, 0]}>
            <mesh position={[0, 0, frontPaneLen / 2 - overlap / 2]} castShadow receiveShadow>
              <boxGeometry args={[rW, t, frontPaneLen]} />
              {renderFasciaMat("material-0")}{renderFasciaMat("material-1")}{renderMainRoofMat("material-2")}{renderMainRoofMat("material-3")}{renderFasciaMat("material-4")}{renderFasciaMat("material-5")}
            </mesh>
            {isPir && <PirPanelJoints width={rW} height={frontPaneLen} position={[0, t / 2 + 0.011, frontPaneLen / 2 - overlap / 2]} rotation={[-Math.PI / 2, 0, 0]} color={roofHex} />}
            {renderSheet(rW, frontPaneLen, "z", [0, t / 2 + 0.002, frontPaneLen / 2 - overlap / 2])}
            {isRoofTile && <RoofTileRelief width={rW} depth={frontPaneLen} slopeAxis="z" position={[0, t / 2 + 0.002, frontPaneLen / 2 - overlap / 2]} color={isRoofWood ? '#ffffff' : roofHex} texture={roofReliefTexture} normalTexture={isRoofWood ? woodNormal : undefined} />}
          </group>
          <group rotation={[-roofTheta, 0, 0]}>
            <mesh position={[0, 0, -(paneLen / 2 - overlap / 2)]} castShadow receiveShadow>
              <boxGeometry args={[rW, t, paneLen]} />
              {renderFasciaMat("material-0")}{renderFasciaMat("material-1")}{renderMainRoofMat("material-2")}{renderMainRoofMat("material-3")}{renderFasciaMat("material-4")}{renderFasciaMat("material-5")}
            </mesh>
            {isPir && <PirPanelJoints width={rW} height={paneLen} position={[0, t / 2 + 0.011, -(paneLen / 2 - overlap / 2)]} rotation={[-Math.PI / 2, 0, 0]} color={roofHex} />}
            {renderSheet(rW, paneLen, "z", [0, t / 2 + 0.002, -(paneLen / 2 - overlap / 2)])}
            {isRoofTile && <RoofTileRelief width={rW} depth={paneLen} slopeAxis="z" position={[0, t / 2 + 0.002, -(paneLen / 2 - overlap / 2)]} color={isRoofWood ? '#ffffff' : roofHex} texture={roofReliefTexture} normalTexture={isRoofWood ? woodNormal : undefined} />}
          </group>
          {showGutters && (
            <>
              {renderGutterPipe(rW, [0, 0, Math.PI / 2], [0, eavesY - Math.tan(roofTheta)*projection - ridgeY - 0.01, l / 2 + oZ + projection], [totalW / 2 + oX - 0.05, -ridgeY, l / 2 + oZ + projection - 0.035], eavesY - Math.tan(roofTheta)*projection)}
              {renderGutterPipe(rW, [0, 0, Math.PI / 2], [0, eavesY - ridgeY - 0.01, -l / 2 - oZ], [totalW / 2 + oX - 0.05, -ridgeY, -l / 2 - oZ + 0.035], eavesY)}
            </>
          )}
        </group>
      );
    }

    let roofRotX = 0, roofRotZ = 0; let gutterSystem = null;
    let paneLenX = rW, paneLenZ = rL; let liftY = 0; let eavesY = h;

    if (isFront) {
      roofRotX = Math.atan2(slopeH, l); liftY = (t/2)/Math.cos(roofRotX); eavesY = h + liftY - Math.tan(roofRotX)*(oZ + projection);
      paneLenZ = (l + oZ*2 + projection) / Math.cos(roofRotX);
      gutterSystem = renderGutterPipe(rW, [0, 0, Math.PI/2], [0, eavesY - 0.01, l/2 + oZ + projection], [totalW/2 + oX - 0.05, 0, l/2 + oZ + projection - 0.035], eavesY);
    } else if (isBack) {
      roofRotX = -Math.atan2(slopeH, l); liftY = (t/2)/Math.cos(Math.abs(roofRotX)); eavesY = h + liftY - Math.tan(Math.abs(roofRotX))*oZ;
      paneLenZ = (l + oZ*2 + projection) / Math.cos(Math.abs(roofRotX));
      gutterSystem = renderGutterPipe(rW, [0, 0, Math.PI/2], [0, eavesY - 0.01, -l/2 - oZ], [totalW/2 + oX - 0.05, 0, -l/2 - oZ + 0.035], eavesY);
    } else if (isLeft) {
      roofRotZ = Math.atan2(slopeH, totalW); liftY = (t/2)/Math.cos(roofRotZ); eavesY = h + liftY - Math.tan(roofRotZ)*oX;
      paneLenX = (totalW + oX*2) / Math.cos(roofRotZ);
      gutterSystem = renderGutterPipe(rL, [Math.PI/2, Math.PI, 0], [-totalW/2 - oX, eavesY - 0.01, 0], [-totalW/2 - oX + 0.035, 0, -l/2 - oZ + 0.05 - projection/2], eavesY);
    } else if (isRight) {
      roofRotZ = -Math.atan2(slopeH, totalW); liftY = (t/2)/Math.cos(Math.abs(roofRotZ)); eavesY = h + liftY - Math.tan(Math.abs(roofRotZ))*oX;
      paneLenX = (totalW + oX*2) / Math.cos(Math.abs(roofRotZ));
      gutterSystem = renderGutterPipe(rL, [Math.PI/2, 0, 0], [totalW/2 + oX, eavesY - 0.01, 0], [totalW/2 + oX - 0.035, 0, -l/2 - oZ + 0.05 - projection/2], eavesY);
    }

    const ridgeZ = isFront ? -l/2 - oZ : (isBack ? l/2 + oZ + projection : projection/2);
    const ridgeX = isLeft ? maxX + oX : (isRight ? minX - oX : centerX);
    const ridgeY = getH(ridgeX, ridgeZ) + liftY - roofContactOverlap;

    const zShift = isFront ? paneLenZ/2 : (isBack ? -paneLenZ/2 : 0);
    const xShift = isLeft ? -paneLenX/2 : (isRight ? paneLenX/2 : 0);

    return (
      <group>
        <group position={[ridgeX, ridgeY, ridgeZ]} rotation={[roofRotX, 0, roofRotZ]}>
          <mesh position={[xShift, 0, zShift]} castShadow receiveShadow>
            <boxGeometry args={[paneLenX, t, paneLenZ]} />
            {renderFasciaMat("material-0")}{renderFasciaMat("material-1")}{renderMainRoofMat("material-2")}{renderMainRoofMat("material-3")}{renderFasciaMat("material-4")}{renderFasciaMat("material-5")}
          </mesh>
          {isPir && <PirPanelJoints width={paneLenX} height={paneLenZ} position={[xShift, t/2 + 0.011, zShift]} rotation={[-Math.PI / 2, 0, 0]} color={roofHex} />}
          {renderSheet(paneLenX, paneLenZ, isFront || isBack ? 'z' : 'x', [xShift, t/2 + 0.002, zShift])}
          {isRoofTile && <RoofTileRelief width={paneLenX} depth={paneLenZ} slopeAxis={isFront || isBack ? 'z' : 'x'} position={[xShift, t/2 + 0.002, zShift]} color={isRoofWood ? '#ffffff' : roofHex} texture={roofReliefTexture} normalTexture={isRoofWood ? woodNormal : undefined} />}
        </group>
        {showGutters && <group position={[centerX, 0, isLeft || isRight ? projection/2 : 0]}>{gutterSystem}</group>}
      </group>
    );
  };

  const { hex: wallHex, isWood: isWallWood, textureUrl: wallTexUrl } = resolveColor(config?.wallColor, colors);
  const isWallHorizontal = config?.wallProfile?.startsWith('poziome');
  const baseWallWood = wallTexUrl && materialTextures[wallTexUrl] ? materialTextures[wallTexUrl] : woodColor;
  const baseWallWoodHoriz = wallTexUrl && materialTextures[`${wallTexUrl}_horiz`] ? materialTextures[`${wallTexUrl}_horiz`] : woodColorHoriz;
  const activeWallColorMap = isWallWood ? (isWallHorizontal ? baseWallWoodHoriz : baseWallWood) : undefined;
  // UV ścian są w metrach, więc moduł 1×1 m daje dokładny rozstaw fal.
  const wallProfileMap = sheetMaps.fit((config.wallProfile || 'poziome-t14') as SheetProfile, 1, 1);
  
  const wallMaterialComponent = <meshStandardMaterial key={`wall-${config.wallColor}-${config.wallProfile}-${isPir}`} map={activeWallColorMap} normalMap={isPir ? undefined : wallProfileMap.normal} aoMap={isPir ? undefined : wallProfileMap.ao} {...sheetReliefStrength(isWallWood)} color={isWallWood ? '#ffffff' : wallHex} {...getColorAppearance(isWallWood, config.wallColor, colors)} side={THREE.DoubleSide} />;

  const carportMaterialKey = JSON.stringify({
    left: getCarportSettings(config, 'left').postColor,
    right: getCarportSettings(config, 'right').postColor,
    insert: config.carportInsertColor || config.gateColor,
  });
  const carportPaletteKey = JSON.stringify(colors);
  const { carportBaseMaterials, carportInsertMaterial } = useMemo(() => {
    const palette = JSON.parse(carportPaletteKey);
    const settings = JSON.parse(carportMaterialKey);
    const makeBaseMaterial = (color: string) => {
      const result = resolveColor(color, palette);
      const texture = result.isWood ? (materialTextures[result.textureUrl] || woodColor) : null;
      return new THREE.MeshStandardMaterial({color:result.isWood ? '#ffffff' : result.hex, ...getColorAppearance(result.isWood, color, palette), ...(texture ? {map:texture} : {})});
    };
    const result = resolveColor(settings.insert, palette);
    const texture = result.isWood ? (materialTextures[result.textureUrl + '_horiz'] || woodColorHoriz) : null;
    return {
      carportBaseMaterials: { left:makeBaseMaterial(settings.left), right:makeBaseMaterial(settings.right) },
      carportInsertMaterial: new THREE.MeshStandardMaterial({color:result.isWood ? '#ffffff' : result.hex, ...getColorAppearance(result.isWood, settings.insert, palette),
        ...(texture ? {map:texture,normalMap:woodNormalHoriz,normalScale:new THREE.Vector2(0.14,0.14)} : {})}),
    };
  }, [carportMaterialKey, carportPaletteKey, materialTextures, woodColor, woodColorHoriz, woodNormalHoriz]);
  useEffect(() => () => {
    carportBaseMaterials.left.dispose(); carportBaseMaterials.right.dispose(); carportInsertMaterial.dispose();
  }, [carportBaseMaterials, carportInsertMaterial]);

  // Materiały lameli w kolorach wybranych osobno (jak wstawka: poziome usłojenie dla drewna).
  const slatColorKey = JSON.stringify(Array.from(new Set(getCarportSlatColorIds(config))).sort());
  const slatMaterials = useMemo(() => {
    const palette = JSON.parse(carportPaletteKey);
    const map = new Map<string, THREE.MeshStandardMaterial>();
    (JSON.parse(slatColorKey) as string[]).forEach(colorId => {
      const result = resolveColor(colorId, palette);
      const texture = result.isWood ? (materialTextures[result.textureUrl + '_horiz'] || woodColorHoriz) : null;
      map.set(colorId, new THREE.MeshStandardMaterial({ color: result.isWood ? '#ffffff' : result.hex, ...getColorAppearance(result.isWood, colorId, palette),
        ...(texture ? { map: texture, normalMap: woodNormalHoriz, normalScale: new THREE.Vector2(0.14, 0.14) } : {}) }));
    });
    return map;
  }, [slatColorKey, carportPaletteKey, materialTextures, woodColorHoriz, woodNormalHoriz]);
  useEffect(() => () => { slatMaterials.forEach(material => material.dispose()); }, [slatMaterials]);

  const renderCarport = (cSide: CarportSide) => {
    const settings = getCarportSettings(config,cSide);
    const cw = settings.width / 100;
    if (!hasCarport || cw === 0) return null;

    const pillars = []; const pSize = 0.08;
    pillars.push([cSide === 'right' ? maxX - pSize/2 : minX + pSize/2, h/2, l/2 - pSize/2]); 
    pillars.push([cSide === 'right' ? maxX - pSize/2 : minX + pSize/2, h/2, -l/2 + pSize/2]); 
    pillars.push([cSide === 'right' ? w/2 + pSize/2 : -w/2 - pSize/2, h/2, l/2 - pSize/2]); 
    pillars.push([cSide === 'right' ? w/2 + pSize/2 : -w/2 - pSize/2, h/2, -l/2 + pSize/2]); 

    const slatH = 0.12; const slatGap = 0.04; const step = slatH + slatGap;
    const numSlats = getCarportSlatCount(config);
    const slats = [];
    // Lamela: kolor wybrany osobno albo domyślny (ściany / środkowa wstawka).
    const slatMaterial = (face: 'front' | 'back' | 'side', index: number) => {
      const custom = settings.slatColors[face]?.[index];
      if (custom && slatMaterials.get(custom)) return <primitive object={slatMaterials.get(custom)!} attach="material" />;
      return isCarportInsertSlat(index, numSlats) ? <primitive object={carportInsertMaterial} attach="material" /> : wallMaterialComponent;
    };

    for (let i = 0; i < numSlats; i++) {
      const y = i * step + slatH/2 + 0.05;

      if (settings.walls.side) {
        const x = cSide === 'right' ? maxX - pSize/2 : minX + pSize/2;
        slats.push(
          <mesh key={`side-${i}`} position={[x, y, 0]} castShadow>
            <boxGeometry args={[0.02, slatH, l - pSize*2]} />
            {slatMaterial('side', i)}
          </mesh>
        );
      }
      if (settings.walls.front) {
        const x = cSide === 'right' ? w/2 + cw/2 : -w/2 - cw/2;
        slats.push(
          <mesh key={`front-${i}`} position={[x, y, l/2 - pSize/2]} castShadow>
            <boxGeometry args={[cw - pSize*2, slatH, 0.02]} />
            {slatMaterial('front', i)}
          </mesh>
        );
      }
      if (settings.walls.back) {
        const x = cSide === 'right' ? w/2 + cw/2 : -w/2 - cw/2;
        slats.push(
          <mesh key={`back-${i}`} position={[x, y, -l/2 + pSize/2]} castShadow>
            <boxGeometry args={[cw - pSize*2, slatH, 0.02]} />
            {slatMaterial('back', i)}
          </mesh>
        );
      }
    }

    const sF = new THREE.Shape();
    if (cSide === 'right') { sF.moveTo(w/2, h); sF.lineTo(maxX, h); sF.lineTo(maxX, getH(maxX, l/2)); if (isDualLeftRight && gableCenterX > w/2 && gableCenterX < maxX) sF.lineTo(gableCenterX, getH(gableCenterX, l/2)); sF.lineTo(w/2, getH(w/2, l/2)); }
    else { sF.moveTo(minX, h); sF.lineTo(-w/2, h); sF.lineTo(-w/2, getH(-w/2, l/2)); if (isDualLeftRight && gableCenterX > minX && gableCenterX < -w/2) sF.lineTo(gableCenterX, getH(gableCenterX, l/2)); sF.lineTo(minX, getH(minX, l/2)); }
    sF.closePath();

    const sB = new THREE.Shape();
    if (cSide === 'right') { sB.moveTo(w/2, h); sB.lineTo(maxX, h); sB.lineTo(maxX, getH(maxX, -l/2)); if (isDualLeftRight && gableCenterX > w/2 && gableCenterX < maxX) sB.lineTo(gableCenterX, getH(gableCenterX, -l/2)); sB.lineTo(w/2, getH(w/2, -l/2)); }
    else { sB.moveTo(minX, h); sB.lineTo(-w/2, h); sB.lineTo(-w/2, getH(-w/2, -l/2)); if (isDualLeftRight && gableCenterX > minX && gableCenterX < -w/2) sB.lineTo(gableCenterX, getH(gableCenterX, -l/2)); sB.lineTo(minX, getH(minX, -l/2)); }
    sB.closePath();

    const sS = new THREE.Shape();
    sS.moveTo(0, h); sS.lineTo(l, h);
    if (cSide === 'right') { sS.lineTo(l, getH(maxX, -l/2)); if (isDualFrontBack) sS.lineTo(l / 2, getH(maxX, 0)); sS.lineTo(0, getH(maxX, l/2)); }
    else { sS.lineTo(l, getH(minX, -l/2)); if (isDualFrontBack) sS.lineTo(l / 2, getH(minX, 0)); sS.lineTo(0, getH(minX, l/2)); }
    sS.closePath();

    return (
      <group>
        {pillars.map((pos, idx) => <mesh key={`p-${idx}`} position={pos as [number,number,number]} material={carportBaseMaterials[cSide]} castShadow><boxGeometry args={[pSize, h, pSize]} /></mesh>)}
        {slats}
        <mesh position={[0, 0, l/2 - t]} castShadow><extrudeGeometry args={[sF, wallExtrude]} />{wallMaterialComponent}</mesh>
        <mesh position={[0, 0, -l/2]} castShadow><extrudeGeometry args={[sB, wallExtrude]} />{wallMaterialComponent}</mesh>
        <mesh position={[cSide === 'right' ? maxX - t : minX, 0, l/2 - t]} rotation={[0, Math.PI/2, 0]} castShadow><extrudeGeometry args={[sS, wallExtrude]} />{wallMaterialComponent}</mesh>
      </group>
    );
  };

  const renderCornerTrim = (xPos: number, zPos: number, hTrim: number) => {
    const { hex, isWood, textureUrl } = resolveColor(config?.cornerFlashingColor, colors);
    return <mesh position={[xPos, hTrim / 2, zPos]} castShadow><boxGeometry args={[t + 0.01, hTrim + 0.01, t + 0.01]} /><meshStandardMaterial color={isWood ? '#ffffff' : hex} map={isWood && textureUrl && materialTextures[textureUrl] ? materialTextures[textureUrl] : undefined} roughness={0.6} metalness={0.4} /></mesh>;
  };

  if (roofOnly) return <group ref={materialRoot} name="carportRoofGroup">{renderRoof()}</group>;
  const projection = getFrontCanopy(config)/100;
  const renderCanopySide = (right: boolean) => {
    const wallX = right ? w/2 : -w/2;
    const points = [[-projection-t,0],[0,0],[0,getH(wallX,l/2)],[-projection-t,getH(wallX,l/2+projection)]];
    return <group key={String(right)} position={[right ? w/2-t : -w/2,0,l/2-t]} rotation={[0,Math.PI/2,0]}>
      <mesh castShadow receiveShadow><WallGeometry outlineKey={JSON.stringify(points)} openingsKey="[]" depth={t}/>{wallMaterialComponent}</mesh>
      {projection > 1 && <mesh position={[-projection-t+1,getH(wallX,l/2+projection-1)/2,right ? t+0.002 : -0.002]}><boxGeometry args={[0.008,getH(wallX,l/2+projection-1)-0.01,0.003]}/><meshStandardMaterial color={wallHex} roughness={0.8}/></mesh>}
    </group>;
  };
  const createRecessHeaderShape = () => {
    const s=new THREE.Shape(), bottom=Math.min(h,getH(-w/2,l/2),getH(w/2,l/2))-0.1;
    s.moveTo(-w/2,bottom);s.lineTo(w/2,bottom);s.lineTo(w/2,getH(w/2,l/2));
    if(isDualLeftRight && gableCenterX>-w/2 && gableCenterX<w/2)s.lineTo(gableCenterX,getH(gableCenterX,l/2));
    s.lineTo(-w/2,getH(-w/2,l/2));s.closePath();return s;
  };
  if (recessWallsOnly) return <group ref={materialRoot} name="middleRecessWalls">
    <mesh position={[0,0,l/2-t]} castShadow receiveShadow>{renderWallGeometry('front',createRecessHeaderShape())}{wallMaterialComponent}</mesh>
    {renderWallRelief('front',[0,0,l/2-t],0,false,false,createRecessHeaderShape())}
    <mesh position={[0,0,-l/2+t]} rotation={[0,Math.PI,0]} castShadow receiveShadow>{renderWallGeometry('back',createGarageBackShape())}{wallMaterialComponent}</mesh>
    {renderWallRelief('back',[0,0,-l/2+t],Math.PI)}
    {showCornerFlashings && <>{renderCornerTrim(-w/2+t/2,-l/2+t/2,getH(-w/2,-l/2))}{renderCornerTrim(w/2-t/2,-l/2+t/2,getH(w/2,-l/2))}</>}
  </group>;
  return (
    <>
      
      <group ref={materialRoot} name="garageUnitGroup">
        {showCornerFlashings && (
          <>
            {renderCornerTrim(-w/2 + t/2, l/2 - t/2, getH(-w/2, l/2))}
            {renderCornerTrim(w/2 - t/2, l/2 - t/2, getH(w/2, l/2))}
            {renderCornerTrim(-w/2 + t/2, -l/2 + t/2, getH(-w/2, -l/2))}
            {renderCornerTrim(w/2 - t/2, -l/2 + t/2, getH(w/2, -l/2))}
          </>
        )}

        <group>
          <mesh position={[0, 0, l / 2 - t]} castShadow receiveShadow>{renderWallGeometry('front', createGarageFrontShape())}{wallMaterialComponent}</mesh>
          {renderWallRelief('front', [0, 0, l / 2 - t], 0)}
          {renderElements('front', [0, 0, l / 2 - t], 0)}

          <mesh position={[0, 0, -l / 2 + t]} rotation={[0, Math.PI, 0]} castShadow receiveShadow>{renderWallGeometry('back', createGarageBackShape())}{wallMaterialComponent}</mesh>
          {renderWallRelief('back', [0, 0, -l / 2 + t], Math.PI)}
          {renderElements('back', [0, 0, -l / 2 + t], Math.PI)}

          <mesh position={[-w / 2, 0, l / 2 - t]} rotation={[0, Math.PI / 2, 0]} castShadow receiveShadow>{renderWallGeometry('left', createGarageSideShape(false), true, true)}{wallMaterialComponent}</mesh>
          {renderWallRelief('left', [-w / 2, 0, l / 2 - t], Math.PI / 2, true, true)}
          {renderElements('left', [-w / 2, 0, l / 2 - t], Math.PI / 2, true, true)}

          <mesh position={[w / 2 - t, 0, l / 2 - t]} rotation={[0, Math.PI / 2, 0]} castShadow receiveShadow>{renderWallGeometry('right', createGarageSideShape(true), true, false)}{wallMaterialComponent}</mesh>
          {renderWallRelief('right', [w / 2 - t, 0, l / 2 - t], Math.PI / 2, true, false)}
          {renderElements('right', [w / 2 - t, 0, l / 2 - t], Math.PI / 2, true, false)}

          {!hideRoof && renderRoof()}
          {projection > 0 && config.frontCanopyWalls !== false && [renderCanopySide(false),renderCanopySide(true)]}
        </group>

        {getCarportSides(config).map(side => <group key={side}>{renderCarport(side)}</group>)}
      </group>
    </>
  );
}

