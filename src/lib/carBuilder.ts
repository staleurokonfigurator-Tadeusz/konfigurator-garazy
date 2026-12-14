import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_SPECS, type CarType } from './garagePresets';

/**
 * Realistyczne auto budowane proceduralnie (bez pobierania plików).
 *
 * Nadwozie i kabina to powierzchnie „loftowane” z przekrojów – zaokrąglone
 * boki, przewężenie ku górze, wybrzuszona maska, nadkola. Światła, uszczelki
 * drzwi, słupki i listwy to łaty dopasowane do tej samej powierzchni,
 * więc idealnie przylegają. Elementy o tym samym materiale są scalane
 * (ok. 12 wywołań rysowania na auto, ~25 tys. trójkątów).
 *
 * Układ lokalny: x wzdłuż auta (przód = +x), y w górę, z w poprzek.
 */

type Curve = (s: number) => number;
type Pt = [number, number];

/** Monotoniczna interpolacja Hermite'a (bez przestrzeleń między punktami). */
export function smoothCurve(points: Pt[]): Curve {
  const n = points.length;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (s: number) => {
    if (s <= xs[0]) return ys[0];
    if (s >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (s > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (s - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

interface CarDesign {
  L: number; W: number;
  R: number; tireWidth: number;
  wheelS: [number, number];
  archR: number;
  bottom: Pt[]; top: Pt[]; halfWidth: Pt[];
  rearRound: number; frontRound: number;
  crown: number;
  ghStart: number; ghEnd: number; roof: Pt[];
  ghInsetBase: number; ghInsetTop: number;
  roofSpan: [number, number];
  aPillar: [number, number];
  bPillar: number;
  cPillar: [number, number];        // słup w kolorze nadwozia z tyłu
  quarterPillar?: number;           // czarny słupek przed tylną szybką boczną
  rearFrame?: [number, number];     // ramka tylnej szyby w kolorze nadwozia (SUV)
  roofRails?: [number, number];     // relingi dachowe (SUV)
  doorSeams: number[];
  handles: number[];
  tail: { y: [number, number]; depth: number };
  head: { drop: [number, number]; depth: number };
  plateY: number;
  cladding: number;                 // wysokość czarnej listwy nad dołem (SUV)
  mirrorS: number;
}

function design(type: CarType): CarDesign {
  const spec = CAR_SPECS[type];
  const L = spec.length / 100, W = spec.width / 100, H = spec.height / 100;
  if (type === 'suv') {
    const hw = W / 2;
    return {
      L, W, R: 0.37, tireWidth: 0.255, wheelS: [0.98, 3.83], archR: 0.43,
      bottom: [[0, 0.46], [0.35, 0.40], [L - 0.4, 0.38], [L, 0.45]],
      top: [[0, 1.02], [0.1, 1.11], [0.6, 1.13], [3.0, 1.12], [3.6, 1.08], [4.35, 1.03], [4.62, 0.97], [L, 0.86]],
      halfWidth: [[0, hw - 0.05], [0.5, hw - 0.01], [1.2, hw], [3.6, hw], [4.4, hw - 0.025], [L, hw - 0.07]],
      rearRound: 0.2, frontRound: 0.27, crown: 0.035,
      ghStart: 0.05, ghEnd: 3.08,
      roof: [[0.05, 1.1], [0.16, 1.42], [0.34, H - 0.03], [0.7, H], [2.25, H - 0.005], [2.5, H - 0.05], [2.8, 1.42], [3.08, 1.1]],
      ghInsetBase: 0.075, ghInsetTop: 0.23,
      roofSpan: [0.36, 2.46], aPillar: [2.36, 3.08], bPillar: 2.08, cPillar: [0.05, 0.42], quarterPillar: 0.98, rearFrame: [0.05, 0.37], roofRails: [0.45, 2.3],
      doorSeams: [3.03, 2.08, 1.2], handles: [2.38, 1.42],
      tail: { y: [0.98, 1.06], depth: 0.26 }, head: { drop: [0.1, 0.045], depth: 0.36 },
      plateY: 0.8, cladding: 0.13, mirrorS: 2.98,
    };
  }
  const hw = W / 2;
  return {
    L, W, R: 0.335, tireWidth: 0.235, wheelS: [0.98, 3.82], archR: 0.395,
    bottom: [[0, 0.37], [0.3, 0.3], [L - 0.35, 0.27], [L, 0.3]],
    top: [[0, 0.95], [0.12, 1.02], [0.85, 1.045], [3.0, 1.0], [3.6, 0.94], [4.3, 0.875], [4.58, 0.81], [L, 0.7]],
    halfWidth: [[0, hw - 0.05], [0.5, hw - 0.012], [1.1, hw], [3.6, hw], [4.4, hw - 0.025], [L, hw - 0.075]],
    rearRound: 0.2, frontRound: 0.3, crown: 0.03,
    ghStart: 1.0, ghEnd: 3.1,
    roof: [[1.0, 1.03], [1.22, 1.2], [1.48, 1.37], [1.74, H - 0.012], [2.22, H], [2.4, H - 0.02], [2.76, 1.26], [3.1, 1.0]],
    ghInsetBase: 0.065, ghInsetTop: 0.27,
    roofSpan: [1.7, 2.37], aPillar: [2.3, 3.1], bPillar: 2.08, cPillar: [1.0, 1.52],
    doorSeams: [3.05, 2.08, 1.36], handles: [2.4, 1.55],
    tail: { y: [0.86, 0.93], depth: 0.24 }, head: { drop: [0.085, 0.04], depth: 0.36 },
    plateY: 0.68, cladding: 0, mirrorS: 3.0,
  };
}

/* ---------------- powierzchnie ---------------- */

type SectionFn = (s: number, t: number) => THREE.Vector3;

interface Surface {
  point: SectionFn;
  sMin: number; sMax: number;
  sign?: number;
}

function rawNormal(surf: Surface, s: number, t: number) {
  const e = 1e-3;
  const ps = surf.point(Math.min(surf.sMax, s + e), t).sub(surf.point(Math.max(surf.sMin, s - e), t));
  const pt = surf.point(s, t + e).sub(surf.point(s, t - e));
  return new THREE.Vector3().crossVectors(pt, ps);
}

/** Normalna na zewnątrz: znak ustalony raz w środku dachu (t = 0.5 to zawsze góra). */
function normalAt(surf: Surface, s: number, t: number) {
  if (!surf.sign) surf.sign = rawNormal(surf, (surf.sMin + surf.sMax) / 2, 0.5).y >= 0 ? 1 : -1;
  const n = rawNormal(surf, s, t).multiplyScalar(surf.sign);
  if (n.lengthSq() < 1e-14) return new THREE.Vector3(0, 1, 0);
  return n.normalize();
}

let innerHalfLength = 1.5;
/** Punkt na wewnętrznej osi auta, względem którego „na zewnątrz” ma sens. */
function innerPoint(p: THREE.Vector3, center: THREE.Vector3) {
  return new THREE.Vector3(Math.max(-innerHalfLength, Math.min(innerHalfLength, p.x)), center.y, 0);
}

/** Odwraca całą siatkę, jeśli większość trójkątów patrzy do środka (zwrot w siatce jest spójny). */
function orientOutward(g: THREE.BufferGeometry, center = new THREE.Vector3(0, 0.75, 0)) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const idx = g.getIndex()!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
  let vote = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i)); b.fromBufferAttribute(pos, idx.getX(i + 1)); c.fromBufferAttribute(pos, idx.getX(i + 2));
    const n = new THREE.Vector3().subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b));
    m.copy(a).add(b).add(c).divideScalar(3);
    const d = m.clone().sub(innerPoint(m, center));
    vote += Math.sign(n.dot(d)) * n.length();
  }
  if (vote < 0) for (let i = 0; i < idx.count; i += 3) {
    const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t);
  }
  return g;
}

/** Siatka (s × t) na powierzchni, opcjonalnie odsunięta wzdłuż normalnej. */
function grid(surf: Surface, sList: number[], tRange: (s: number) => [number, number], tSteps: number, offset = 0, center = new THREE.Vector3(0, 0.75, 0)) {
  const pos: number[] = [], idx: number[] = [];
  for (const s of sList) {
    const [t0, t1] = tRange(s);
    for (let j = 0; j <= tSteps; j++) {
      const t = t0 + (t1 - t0) * j / tSteps;
      const p = surf.point(s, t);
      if (offset) p.addScaledVector(normalAt(surf, s, t), offset);
      pos.push(p.x, p.y, p.z);
    }
  }
  const row = tSteps + 1;
  for (let i = 0; i < sList.length - 1; i++) for (let j = 0; j < tSteps; j++) {
    const a = i * row + j, b = a + row;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return orientOutward(g, center);
}

function range(a: number, b: number, n: number) {
  return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
}

/** Szuka parametru t, przy którym bok (z>0 lub z<0) ma wysokość y. */
function tAtHeight(surf: Surface, s: number, y: number, tLo: number, tHi: number) {
  let lo = tLo, hi = tHi;
  const yLo = surf.point(s, lo).y, yHi = surf.point(s, hi).y;
  if (y <= Math.min(yLo, yHi)) return yLo < yHi ? tLo : tHi;
  if (y >= Math.max(yLo, yHi)) return yLo > yHi ? tLo : tHi;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    const ym = surf.point(s, mid).y;
    if ((ym < y) === (yLo < y)) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/* ---------------- budowa ---------------- */

export type MaterialKey = 'paint' | 'glass' | 'trim' | 'plastic' | 'chrome' | 'tail' | 'head' | 'plate' | 'tire' | 'rim' | 'dark' | 'amber';

export function buildCarGeometry(type: CarType): Record<MaterialKey, THREE.BufferGeometry | null> {
  const D = design(type);
  const { L } = D;
  const bottom = smoothCurve(D.bottom), top = smoothCurve(D.top), halfW0 = smoothCurve(D.halfWidth), roof = smoothCurve(D.roof);
  const X = (s: number) => s - L / 2;
  const R = D.R;
  innerHalfLength = L / 2 - 0.9;

  // Zaokrąglenie narożników w rzucie z góry.
  const halfW = (s: number) => {
    let w = halfW0(s);
    const r = s < L / 2 ? D.rearRound : D.frontRound, d = s < L / 2 ? s : L - s;
    if (d < r) w -= r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d)));
    return w;
  };
  // Dół z wycięciami nadkoli.
  const bot = (s: number) => {
    let y = bottom(s);
    for (const ws of D.wheelS) {
      const dx = s - ws;
      if (Math.abs(dx) < D.archR) y = Math.max(y, R + Math.sqrt(D.archR * D.archR - dx * dx));
    }
    return y;
  };

  // Przekrój nadwozia: superelipsa z przewężeniem ku górze i wybrzuszeniem maski.
  const body: Surface = {
    sMin: 0, sMax: L,
    point: (s, t) => {
      const yb = bottom(s), yt = top(s), hw = halfW(s), cut = bot(s);
      const yc = (yb + yt) / 2, hh = (yt - yb) / 2;
      const th = -Math.PI / 2 + 2 * Math.PI * t;
      const c = Math.cos(th), sn = Math.sin(th);
      const ex = 2 / 6.5;
      let z = hw * Math.sign(c) * Math.pow(Math.abs(c), ex);
      let y = yc + hh * Math.sign(sn) * Math.pow(Math.abs(sn), sn > 0 ? 2 / 4.2 : 2 / 5.5);
      const hn = (y - yc) / Math.max(hh, 1e-3);
      z *= 1 - 0.06 * Math.max(0, hn) ** 2 - 0.045 * Math.max(0, -hn) ** 3;
      if (sn > 0) y += D.crown * (1 - (z / hw) ** 2) * sn;
      // Nadkole: bok zostaje płaski aż do krawędzi łuku, niżej – sufit wnęki.
      if (y < cut) y = cut;
      return new THREE.Vector3(X(s), y, z);
    },
  };

  // Kabina: boki pochylone do środka, zaokrąglone narożniki dachu.
  const ghBase = (s: number) => top(s) - 0.035;
  const gh: Surface = {
    sMin: D.ghStart, sMax: D.ghEnd,
    point: (s, t) => {
      const yb = ghBase(s), yr = Math.max(roof(s), yb + 1e-3), hw = halfW(s);
      const wb = hw - D.ghInsetBase, wt = hw - D.ghInsetTop;
      const h = yr - yb, rc = Math.min(0.09, h * 0.45);
      const side = t < 0.5 ? 1 : -1, u = t < 0.5 ? t : 1 - t; // u: 0 dół boku → 0.5 środek dachu
      let z: number, y: number;
      if (u < 0.3) {          // bok
        const k = u / 0.3;
        z = wb + (wt - wb) * k; y = yb + (h - rc) * k;
      } else if (u < 0.38) {  // narożnik
        const a = (u - 0.3) / 0.08 * Math.PI / 2;
        z = wt - rc + rc * Math.cos(a); y = yr - rc + rc * Math.sin(a);
      } else {                // dach
        const k = (u - 0.38) / 0.12;
        z = (wt - rc) * (1 - k);
        y = yr + 0.025 * (1 - (z / Math.max(wt, 0.1)) ** 2) * Math.min(1, h / 0.2);
      }
      return new THREE.Vector3(X(s), y, side * z);
    },
  };

  const parts: Record<MaterialKey, THREE.BufferGeometry[]> = { paint: [], glass: [], trim: [], plastic: [], chrome: [], tail: [], head: [], plate: [], tire: [], rim: [], dark: [], amber: [] };

  // Stacje: rzadziej na środku, gęsto przy końcach i po łuku nadkoli.
  const stations = new Set<number>();
  for (let s = 0; s <= L; s += 0.06) stations.add(+s.toFixed(4));
  for (let s = 0; s <= D.rearRound + 0.04; s += 0.02) stations.add(+s.toFixed(4));
  for (let s = L - D.frontRound - 0.04; s <= L; s += 0.02) stations.add(+s.toFixed(4));
  for (const ws of D.wheelS) for (let k = 0; k <= 36; k++) {
    stations.add(+(ws + D.archR * Math.cos(Math.PI * k / 36)).toFixed(4));
    stations.add(+(ws + (D.archR + 0.006) * (k < 18 ? 1 : -1)).toFixed(4));
  }
  stations.add(L);
  const sBody = [...stations].filter(v => v >= 0 && v <= L).sort((a, b) => a - b).filter((v, i, arr) => i === 0 || v - arr[i - 1] > 0.002);
  const T = 44;
  parts.paint.push(grid(body, sBody, () => [0, 1], T));

  // Zaślepki przodu i tyłu (płaskie wieloboki z ostatniego przekroju).
  for (const s of [0, L]) {
    const ring: THREE.Vector3[] = range(0, 1, T).map(t => body.point(s, t));
    const cy = ring.reduce((a, p) => a + p.y, 0) / ring.length;
    const pos = [X(s), cy, 0, ...ring.flatMap(p => [p.x, p.y, p.z])];
    const idx: number[] = [];
    for (let j = 1; j <= T; j++) {
      if (s === 0) idx.push(0, j, j + 1); else idx.push(0, j + 1, j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    parts.paint.push(orientOutward(g));
  }

  // Kabina (szyby) i elementy na niej.
  const sGh = range(D.ghStart, D.ghEnd, 70);
  parts.glass.push(grid(gh, sGh, () => [0, 1], 40));
  const sub = (a: number, b: number, n = 24) => range(Math.max(a, D.ghStart), Math.min(b, D.ghEnd), n);
  // Dach w kolorze nadwozia.
  parts.paint.push(grid(gh, sub(D.roofSpan[0], D.roofSpan[1], 30), () => [0.33, 0.67], 16, 0.004));
  // Słupki A.
  for (const tr of [[0.255, 0.4], [0.6, 0.745]] as Pt[]) parts.paint.push(grid(gh, sub(D.aPillar[0], D.aPillar[1], 26), () => tr, 6, 0.004));
  // Ramka tylnej szyby (węższa szyba, grubsze słupki D).
  if (D.rearFrame) for (const tr of [[0.3, 0.425], [0.575, 0.7]] as Pt[]) parts.paint.push(grid(gh, sub(D.rearFrame[0], D.rearFrame[1], 16), () => tr, 8, 0.004));
  // Słup tylny w kolorze nadwozia.
  for (const tr of [[0, 0.39], [0.61, 1]] as Pt[]) parts.paint.push(grid(gh, sub(D.cPillar[0], D.cPillar[1], 22), () => tr, 12, 0.004));
  // Czarny słupek B (i ewentualnie przed szybką boczną).
  for (const sp of [D.bPillar, ...(D.quarterPillar ? [D.quarterPillar] : [])]) {
    const wdt = sp === D.bPillar ? 0.07 : 0.035;
    for (const tr of [[0, 0.33], [0.67, 1]] as Pt[]) parts.trim.push(grid(gh, sub(sp - wdt, sp + wdt, 3), () => tr, 10, 0.005));
  }
  // Listwa chromowana pod szybami bocznymi i czarna uszczelka nad nimi.
  for (const tr of [[0, 0.018], [0.982, 1]] as Pt[]) parts.chrome.push(grid(gh, sub(D.ghStart + 0.25, D.aPillar[1] - 0.1, 40), () => tr, 1, 0.006));
  for (const tr of [[0.29, 0.31], [0.69, 0.71]] as Pt[]) parts.trim.push(grid(gh, sub(D.cPillar[1], D.aPillar[0] + 0.1, 40), () => tr, 1, 0.005));

  // Łaty na nadwoziu po obu bokach według wysokości.
  const sideBand = (s0: number, s1: number, y0: (s: number) => number, y1: (s: number) => number, key: MaterialKey, offset = 0.004, ns = 24, nt = 6) => {
    const ss = range(Math.max(0, s0), Math.min(L, s1), ns);
    for (const side of [1, -1] as const) {
      const lo = side === 1 ? 0 : 0.5, hi = side === 1 ? 0.5 : 1;
      parts[key].push(grid(body, ss, s => {
        const a = tAtHeight(body, s, y0(s), lo, hi), b = tAtHeight(body, s, y1(s), lo, hi);
        return a < b ? [a, b] : [b, a];
      }, nt, offset));
    }
  };

  // Uszczelki drzwi.
  for (const sp of D.doorSeams) sideBand(sp - 0.004, sp + 0.004, s => bot(s) + 0.06, s => top(s) - 0.03, 'trim', 0.002, 1, 10);
  // Linia dolna drzwi.
  sideBand(D.doorSeams[2], D.doorSeams[0], s => bot(s) + 0.07, s => bot(s) + 0.077, 'trim', 0.002, 30, 1);
  // Klamki.
  for (const sp of D.handles) sideBand(sp - 0.09, sp + 0.09, s => top(s) - 0.11, s => top(s) - 0.085, 'chrome', 0.008, 4, 2);
  // Tylne lampy (zawinięte na bok) i przednie reflektory.
  sideBand(0, D.tail.depth, () => D.tail.y[0], () => D.tail.y[1], 'tail', 0.004, 18, 6);
  sideBand(L - D.head.depth, L, s => top(s) - D.head.drop[0], s => top(s) - D.head.drop[1], 'head', 0.004, 24, 6);
  sideBand(L - D.head.depth + 0.02, L - D.head.depth + 0.09, s => top(s) - D.head.drop[0] + 0.005, s => top(s) - D.head.drop[1] - 0.005, 'amber', 0.005, 3, 2);
  // Krawędź nadkoli.
  for (const ws of D.wheelS) {
    sideBand(ws - D.archR - 0.01, ws + D.archR + 0.01, s => bot(s) - 0.01, s => bot(s) + 0.001, 'plastic', 0.003, 48, 4);
    sideBand(ws - D.archR - 0.01, ws + D.archR + 0.01, s => bot(s) + 0.001, s => bot(s) + 0.035, 'plastic', 0.003, 48, 5);
  }
  // Dolne zderzaki / nakładki nadkoli.
  const clad = D.cladding || 0.075;
  if (D.cladding) sideBand(0, L, s => bot(s) + 0.003, s => bot(s) + clad, 'plastic', 0.004, 200, 8);
  else {
    sideBand(0, 0.45, s => bot(s) + 0.003, s => bot(s) + clad, 'plastic', 0.004, 18, 8);
    sideBand(L - 0.5, L, s => bot(s) + 0.003, s => bot(s) + clad, 'plastic', 0.004, 18, 8);
    // Próg między nadkolami.
    sideBand(D.wheelS[0] + D.archR, D.wheelS[1] - D.archR, s => bot(s) + 0.003, s => bot(s) + 0.045, 'plastic', 0.004, 12, 8);
  }

  // Tył i przód (płaszczyzny zaślepek).
  const faceHalfWidth = (s: number, y: number) => {
    let best = 0;
    for (let k = 0; k <= 200; k++) {
      const p = body.point(s, k / 400);
      if (Math.abs(p.y - y) < 0.02) best = Math.max(best, Math.abs(p.z));
    }
    return best;
  };
  const faceBox = (s: number, y0: number, y1: number, halfZ: number, key: MaterialKey, thick = 0.012, zc = 0) => {
    const g = new THREE.BoxGeometry(thick, y1 - y0, halfZ * 2);
    g.translate(X(s) + (s === 0 ? -thick / 2 + 0.003 : thick / 2 - 0.003), (y0 + y1) / 2, zc);
    parts[key].push(g);
  };
  const rearW = Math.min(faceHalfWidth(0, D.tail.y[0]), faceHalfWidth(0, D.tail.y[1]));
  faceBox(0, D.tail.y[0], D.tail.y[1], rearW, 'tail');
  faceBox(0, D.tail.y[0] + 0.02, D.tail.y[1] - 0.025, rearW - 0.03, 'trim', 0.014);
  faceBox(0, D.plateY, D.plateY + 0.115, 0.26, 'plate', 0.014);
  faceBox(0, D.plateY - 0.012, D.plateY + 0.127, 0.272, 'plastic', 0.01);
  const rb = bot(0);
  faceBox(0, rb + 0.005, rb + clad + 0.01, faceHalfWidth(0, rb + 0.05) - 0.01, 'plastic', 0.012);
  // Przód: atrapa, wlot dolny, listwa świetlna.
  const fb = bot(L), ft = top(L);
  const fh = ft - fb;
  faceBox(L, fb + fh * 0.32, fb + fh * 0.78, faceHalfWidth(L, fb + fh * 0.55) - 0.08, 'plastic', 0.012);
  faceBox(L, fb + fh * 0.36, fb + fh * 0.74, faceHalfWidth(L, fb + fh * 0.55) - 0.1, 'trim', 0.014);
  faceBox(L, fb + 0.005, fb + fh * 0.24, faceHalfWidth(L, fb + 0.06) - 0.06, 'plastic', 0.012);
  faceBox(L, ft - 0.06, ft - 0.035, faceHalfWidth(L, ft - 0.05) - 0.02, 'head', 0.012);

  // Relingi dachowe.
  if (D.roofRails) for (const side of [1, -1]) {
    const [r0, r1] = D.roofRails, n = 12;
    for (let k = 0; k < n; k++) {
      const a = r0 + (r1 - r0) * k / n, b = r0 + (r1 - r0) * (k + 1) / n;
      const pa = gh.point(a, side > 0 ? 0.36 : 0.64), pb = gh.point(b, side > 0 ? 0.36 : 0.64);
      const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const bar = new THREE.BoxGeometry(len + 0.01, 0.028, 0.03);
      bar.rotateZ(Math.atan2(pb.y - pa.y, pb.x - pa.x));
      bar.translate((pa.x + pb.x) / 2, (pa.y + pb.y) / 2 + 0.04, (pa.z + pb.z) / 2);
      parts.trim.push(bar);
    }
    for (const sp of [r0 + 0.03, (r0 + r1) / 2, r1 - 0.03]) {
      const p = gh.point(sp, side > 0 ? 0.36 : 0.64);
      const foot = new THREE.BoxGeometry(0.07, 0.05, 0.035); foot.translate(p.x, p.y + 0.02, p.z);
      parts.trim.push(foot);
    }
  }

  // Lusterka.
  for (const side of [1, -1]) {
    const s = D.mirrorS, y = top(s) + 0.1, z = side * (halfW(s) + 0.05);
    const shell = new THREE.SphereGeometry(1, 14, 10);
    shell.scale(0.11, 0.07, 0.085); shell.translate(X(s), y, z);
    parts.paint.push(shell);
    const arm = new THREE.BoxGeometry(0.1, 0.04, 0.09); arm.translate(X(s) + 0.02, y - 0.05, side * (halfW(s) - 0.005));
    parts.trim.push(arm);
    const lens = new THREE.CircleGeometry(1, 14); lens.scale(0.065, 0.05, 1); lens.rotateY(-Math.PI / 2); lens.translate(X(s) - 0.104, y, z);
    parts.glass.push(lens);
  }

  // Wnęki nadkoli (ciemne), żeby nie było widać wnętrza nadwozia.
  for (const ws of D.wheelS) {
    const liner = new THREE.CylinderGeometry(D.archR - 0.008, D.archR - 0.008, 2 * halfW(ws) - 0.03, 24, 1, true, -Math.PI / 2, Math.PI);
    liner.rotateX(-Math.PI / 2);
    liner.translate(X(ws), R, 0);
    parts.dark.push(liner);
  }

  // Koła: opona z zaokrąglonym barkiem, felga 5-ramienna, tarcza hamulca.
  const tw = D.tireWidth;
  const tireProfile: THREE.Vector2[] = [];
  const rimR = R * 0.68;
  const steps = 10;
  for (let i = 0; i <= steps; i++) {           // bok zewnętrzny → bieżnik → bok wewnętrzny
    const a = -Math.PI / 2 + Math.PI * i / steps;
    tireProfile.push(new THREE.Vector2(R - 0.045 + 0.045 * Math.cos(a), (tw / 2 - 0.02) * Math.sin(a) + 0.02 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a))));
  }
  const tireShape = [new THREE.Vector2(rimR, -tw / 2 + 0.015), new THREE.Vector2(R - 0.06, -tw / 2), ...tireProfile, new THREE.Vector2(R - 0.06, tw / 2), new THREE.Vector2(rimR, tw / 2 - 0.015)];
  const tireBase = new THREE.LatheGeometry(tireShape, 40);
  tireBase.rotateX(Math.PI / 2);
  // Felga: tarcza z 5 podwójnymi ramionami.
  const rimShape = new THREE.Shape();
  rimShape.absarc(0, 0, rimR, 0, Math.PI * 2, false);
  for (let k = 0; k < 5; k++) {
    const a0 = k * 2 * Math.PI / 5 + 0.2, a1 = a0 + 2 * Math.PI / 5 - 0.4;
    const hole = new THREE.Path();
    hole.absarc(0, 0, rimR * 0.86, a0, a1, false);
    hole.absarc(0, 0, rimR * 0.36, a1 - 0.05, a0 + 0.05, true);
    hole.closePath();
    rimShape.holes.push(hole);
  }
  const rimFace = new THREE.ExtrudeGeometry(rimShape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 1, curveSegments: 12 });
  const rimLip = new THREE.TorusGeometry(rimR - 0.008, 0.012, 6, 40);
  const barrel = new THREE.CylinderGeometry(rimR - 0.01, rimR - 0.01, tw - 0.03, 28, 1, true); barrel.rotateX(Math.PI / 2);
  const disc = new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.025, 28); disc.rotateX(Math.PI / 2);
  const caliper = new THREE.BoxGeometry(0.1, 0.16, 0.05);
  const hub = new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.2, 0.03, 16); hub.rotateX(Math.PI / 2);

  for (const ws of D.wheelS) for (const side of [1, -1]) {
    const zc = side * (D.W / 2 - 0.035 - tw / 2);
    const place = (g: THREE.BufferGeometry, dz: number, flip = false) => {
      const c = g.clone();
      if (flip && side < 0) c.rotateY(Math.PI);
      c.translate(X(ws), R, zc + side * dz);
      return c;
    };
    parts.tire.push(place(tireBase, 0));
    parts.rim.push(place(rimFace, tw / 2 - 0.05, true));
    parts.rim.push(place(rimLip, tw / 2 - 0.02));
    parts.dark.push(place(barrel, 0));
    parts.dark.push(place(disc, -0.01));
    const cal = caliper.clone(); cal.translate(X(ws) + (ws > L / 2 ? -1 : 1) * rimR * 0.55, R + 0.04, zc + side * 0.0);
    parts.trim.push(cal);
    parts.chrome.push(place(hub, tw / 2 - 0.02));
  }
  [tireBase, rimFace, rimLip, barrel, disc, caliper, hub].forEach(g => g.dispose());

  const out = {} as Record<MaterialKey, THREE.BufferGeometry | null>;
  for (const key of Object.keys(parts) as MaterialKey[]) {
    const list = parts[key];
    if (!list.length) { out[key] = null; continue; }
    const normalized = list.map(g => {
      const n = g.index ? g.toNonIndexed() : g;
      if (n !== g) g.dispose();
      for (const name of Object.keys(n.attributes)) if (name !== 'position') n.deleteAttribute(name);
      return n;
    });
    const merged = mergeGeometries(normalized, false);
    normalized.forEach(g => g.dispose());
    // Gładkie normalne z ponownym scaleniem wierzchołków.
    out[key] = smoothNormals(merged, key === 'paint' || key === 'glass' || key === 'tire' ? 50 : 35);
  }
  return out;
}

/** Normalne wygładzone tylko między ścianami o kącie poniżej progu (ostre krawędzie zostają). */
function smoothNormals(geometry: THREE.BufferGeometry, creaseDeg: number) {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  const faceNormals: THREE.Vector3[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    const n = new THREE.Vector3().subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b));
    faceNormals.push(n.lengthSq() > 0 ? n.normalize() : n.set(0, 1, 0));
  }
  const key = (i: number) => `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const k = key(i);
    const list = buckets.get(k);
    if (list) list.push(i); else buckets.set(k, [i]);
  }
  const cos = Math.cos(creaseDeg * Math.PI / 180);
  const normals = new Float32Array(count * 3);
  const acc = new THREE.Vector3();
  for (const list of buckets.values()) {
    for (const i of list) {
      const fi = faceNormals[(i / 3) | 0];
      acc.set(0, 0, 0);
      for (const j of list) {
        const fj = faceNormals[(j / 3) | 0];
        if (fi.dot(fj) >= cos) acc.add(fj);
      }
      acc.normalize();
      normals[i * 3] = acc.x; normals[i * 3 + 1] = acc.y; normals[i * 3 + 2] = acc.z;
    }
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geometry;
}

export const CAR_PAINT: Record<CarType, string> = { sedan: '#4a525c', suv: '#e9eae7' };

export function createCarMaterials(type: CarType): Record<MaterialKey, THREE.Material> {
  return {
    paint: new THREE.MeshPhysicalMaterial({ color: CAR_PAINT[type], metalness: type === 'suv' ? 0.15 : 0.6, roughness: type === 'suv' ? 0.32 : 0.36, clearcoat: 1, clearcoatRoughness: 0.06 }),
    glass: new THREE.MeshStandardMaterial({ color: '#0d1116', metalness: 0.9, roughness: 0.06 }),
    trim: new THREE.MeshStandardMaterial({ color: '#0e0f11', metalness: 0.3, roughness: 0.3 }),
    plastic: new THREE.MeshStandardMaterial({ color: '#1b1c1e', metalness: 0, roughness: 0.75 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d5d9de', metalness: 1, roughness: 0.15 }),
    tail: new THREE.MeshStandardMaterial({ color: '#7a0a10', emissive: '#c4101a', emissiveIntensity: 0.55, metalness: 0.3, roughness: 0.15 }),
    head: new THREE.MeshStandardMaterial({ color: '#e6ecf2', emissive: '#f2f7ff', emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.1 }),
    amber: new THREE.MeshStandardMaterial({ color: '#c77a14', emissive: '#b0600a', emissiveIntensity: 0.25, roughness: 0.2 }),
    plate: new THREE.MeshStandardMaterial({ color: '#f1f1ec', roughness: 0.5 }),
    tire: new THREE.MeshStandardMaterial({ color: '#1a1b1d', metalness: 0, roughness: 0.88, side: THREE.DoubleSide }),
    rim: new THREE.MeshStandardMaterial({ color: '#a7adb4', metalness: 0.9, roughness: 0.28, side: THREE.DoubleSide }),
    dark: new THREE.MeshStandardMaterial({ color: '#0b0b0c', metalness: 0.1, roughness: 0.9, side: THREE.DoubleSide }),
  };
}

/** Miękki cień kontaktowy pod autem (tekstura generowana w przeglądarce). */
export function createContactShadow(type: CarType) {
  const D = design(type);
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size * 2 - 1, v = (y + 0.5) / size * 2 - 1;
    const d = Math.max(Math.abs(u) ** 4 + Math.abs(v) ** 4, 0) ** 0.25;
    const a = Math.max(0, Math.min(1, (1 - d) / 0.35));
    const o = (y * size + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = 0;
    data[o + 3] = Math.round(255 * 0.55 * a * a);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(D.L + 0.25, D.W + 0.2);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0.006, 0);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  return { geometry, material, texture };
}
