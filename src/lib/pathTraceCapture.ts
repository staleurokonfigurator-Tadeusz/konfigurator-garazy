import * as THREE from 'three';

/**
 * Fotorealistyczne ujęcia (path tracing) dla przycisku „Przygotuj wizualizację”.
 * Ta sama scena co podgląd, ale światło liczone fizycznie: niebo jako źródło
 * światła, słońce z miękkimi przejściami, światło odbite od ziemi i ścian.
 * Biblioteka ładuje się dopiero przy pierwszym użyciu (konfigurator zostaje lekki).
 */
export interface PathTraceSession {
  camera: THREE.PerspectiveCamera;
  /** Renderuje ujęcie z bieżącej kamery sesji; po zakończeniu obraz jest na płótnie WebGL. */
  render(budgetMs: number, maxSamples: number, onProgress?: (fraction: number) => void): Promise<number>;
  dispose(): void;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x: number, y: number) { let v = 0, amp = 0.5; for (let i = 0; i < 4; i++) { v += amp * noise(x, y); x *= 2.03; y *= 2.03; amp *= 0.5; } return v; }

export async function createPathTraceSession(gl: THREE.WebGLRenderer, scene: THREE.Scene): Promise<PathTraceSession> {
  const { WebGLPathTracer, ProceduralEquirectTexture } = await import('three-gpu-pathtracer');

  // Elementy tylko dla podglądu (kopuła nieba, „miękki” cień kontaktowy) – w path tracingu
  // zastępuje je prawdziwe niebo i prawdziwe cienie.
  const hidden: THREE.Object3D[] = [];
  scene.traverse(object => { if (object.userData?.rasterOnly && object.visible) { object.visible = false; hidden.push(object); } });

  // Obejście ograniczenia biblioteki: bryły z kilkoma materiałami rozbijamy na czas
  // renderu na części z jednym materiałem (inaczej materiały kolejnych obiektów się przesuwają).
  const splits: { original: THREE.Mesh; parts: THREE.Mesh[] }[] = [];
  const multi: THREE.Mesh[] = [];
  scene.traverseVisible(object => { const mesh = object as THREE.Mesh; if (mesh.isMesh && Array.isArray(mesh.material)) multi.push(mesh); });
  multi.forEach(mesh => {
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const materials = mesh.material as THREE.Material[];
    const parent = mesh.parent;
    if (!parent) return;
    const indexAttr = geometry.index;
    const total = indexAttr ? indexAttr.count : geometry.attributes.position.count;
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: total, materialIndex: 0 }];
    const parts = groups.map(group => {
      const part = new THREE.BufferGeometry();
      Object.entries(geometry.attributes).forEach(([name, attribute]) => part.setAttribute(name, attribute));
      const count = Math.min(group.count, total - group.start);
      const indices = new Uint32Array(count);
      for (let k = 0; k < count; k++) indices[k] = indexAttr ? indexAttr.getX(group.start + k) : group.start + k;
      part.setIndex(new THREE.BufferAttribute(indices, 1));
      const partMesh = new THREE.Mesh(part, materials[group.materialIndex ?? 0] || materials[0]);
      partMesh.position.copy(mesh.position); partMesh.quaternion.copy(mesh.quaternion); partMesh.scale.copy(mesh.scale);
      partMesh.castShadow = mesh.castShadow; partMesh.receiveShadow = mesh.receiveShadow;
      parent.add(partMesh);
      return partMesh;
    });
    mesh.visible = false;
    splits.push({ original: mesh, parts });
  });

  // Kolory wierzchołków (np. cieniowanie dachu) bywają w formacie RGB, a biblioteka scala je
  // z domyślnymi RGBA – dane się rozjeżdżają i dach wychodzi czarny. Na czas renderu: RGBA.
  const colorAttributes = new Map<THREE.BufferGeometry, THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  scene.traverseVisible(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const color = geometry.getAttribute('color');
    if (!color || color.itemSize !== 3 || colorAttributes.has(geometry)) return;
    const rgba = new Float32Array(color.count * 4);
    for (let k = 0; k < color.count; k++) { rgba[k * 4] = color.getX(k); rgba[k * 4 + 1] = color.getY(k); rgba[k * 4 + 2] = color.getZ(k); rgba[k * 4 + 3] = 1; }
    colorAttributes.set(geometry, color);
    geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  });

  const previous = { background: scene.background, environment: scene.environment, environmentIntensity: scene.environmentIntensity, backgroundIntensity: scene.backgroundIntensity };

  // Niebo: gradient jak w podglądzie + delikatne chmury; poniżej horyzontu ziemia.
  const sky = new ProceduralEquirectTexture(1024, 512);
  const zenith = new THREE.Color('#8fb6dc'), horizon = new THREE.Color('#e4ebf1'), ground = new THREE.Color('#5b6644'), cloud = new THREE.Color('#f7f8fa');
  const direction = new THREE.Vector3();
  sky.generationCallback = (polar: THREE.Spherical, _uv: THREE.Vector2, _coord: THREE.Vector2, color: THREE.Color) => {
    direction.setFromSpherical(polar);
    const y = direction.y;
    if (y >= 0) {
      color.lerpColors(horizon, zenith, Math.pow(y, 0.55));
      const u = direction.x / (y + 0.12) * 1.3, v = direction.z / (y + 0.12) * 1.3;
      const amount = smooth(0.52, 0.78, fbm(u + 3.7, v + 1.3)) * smooth(0.02, 0.25, y) * 0.8;
      color.lerp(cloud, amount);
    } else {
      color.lerpColors(horizon, ground, Math.min(1, -y * 8));
    }
  };
  sky.update();
  scene.background = sky;
  scene.environment = sky;
  // Niebo oświetla scenę słabiej niż je widać – bez tego obraz był prześwietlony.
  scene.environmentIntensity = 0.45;
  scene.backgroundIntensity = 1;

  const tracer = new WebGLPathTracer(gl);
  tracer.tiles.set(2, 2);
  tracer.minSamples = 1;
  tracer.fadeDuration = 0;
  tracer.renderDelay = 0;
  tracer.rasterizeScene = false;
  tracer.dynamicLowRes = false;
  tracer.bounces = 4;
  tracer.filterGlossyFactor = 0.5;
  tracer.renderScale = 1;
  tracer.synchronizeRenderSize = true;

  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1500);
  let prepared = false;

  return {
    camera,
    async render(budgetMs, maxSamples, onProgress) {
      if (!prepared) {
        tracer.setScene(scene, camera);
        prepared = true;
        // Rozgrzewka: pierwsza próbka kompiluje shader (kilka sekund) – nie liczymy jej do czasu ujęcia.
        const warmup = performance.now();
        while (tracer.samples < 1 && performance.now() - warmup < 60000) {
          tracer.renderSample();
          await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
        }
      }
      else tracer.updateCamera();
      tracer.reset();
      const started = performance.now();
      let lastYield = started;
      while (tracer.samples < maxSamples && performance.now() - started < budgetMs) {
        tracer.renderSample();
        const now = performance.now();
        if (now - lastYield > 60) {
          onProgress?.(Math.min(1, Math.max((now - started) / budgetMs, tracer.samples / maxSamples)));
          // Oddech dla przeglądarki – pasek postępu i brak „zawieszenia” strony.
          await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
          lastYield = performance.now();
        }
      }
      // Ostatnia próbka w tym samym zadaniu – na płótnie jest gotowy obraz do skopiowania.
      tracer.renderSample();
      return tracer.samples;
    },
    dispose() {
      tracer.dispose();
      sky.dispose();
      scene.background = previous.background;
      scene.environment = previous.environment;
      scene.environmentIntensity = previous.environmentIntensity;
      scene.backgroundIntensity = previous.backgroundIntensity;
      hidden.forEach(object => { object.visible = true; });
      colorAttributes.forEach((attribute, geometry) => geometry.setAttribute('color', attribute));
      splits.forEach(({ original, parts }) => {
        parts.forEach(part => { part.removeFromParent(); part.geometry.dispose(); });
        original.visible = true;
      });
    },
  };
}
