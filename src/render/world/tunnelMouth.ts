import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import { clamp, Rng, smoothstep } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { RIVER_TUNNEL, SOURCES, type Source } from '../../world/riverTunnel';
import { caveDark } from '../ink/forestSnow';
import { column as columnAt, hash as hashAt, noise as noiseAt, tones, toneRock } from './rockShape';

// WHERE THE SUMMER WOOD's BROOK COMES OUT OF THE ROCK. The heightfield under it is a slot open to the sky, closed by boxes
// (`src/world/riverTunnel.ts`). Here the valley side round the mouth and the high bank south of the water are drawn anew, in the ground's
// own wash: columns, beds and cracks, moss and wet stone at the waterline, and in them the opening. As high as he can touch, the skin
// stays within a hand's breadth of the solid; over that it breaks up as it likes. Behind the opening a throat loses its light.
// All three sources are drawn by this one hand, in the summer mouth's own coordinates (`Source.at` lays them on the map); each has its own rock
// (`salt`), its own ground and what its season brings: ferns and roots, fallen maple leaves, or snow and ice.
type P3 = readonly [number, number, number];
export const tunnelRoof = (s: Solid) => s.tag === RIVER_TUNNEL.tag;
const OUT = 0.12, IN = 0.13, TOUCH = 5.8;
interface Look { salt: number; area: { x0: number; x1: number; z0: number; z1: number }; fade: readonly [number, number]; /** the highest floor he stands on beside it */ floor: (z: number) => number; /** he may stand anywhere on it */ walked: boolean; moss: number; /** how much of the wash's ferny clefts */ scarp: number; /** the opening's upper edge: how ragged, how much lower on one side, how far it sags in the middle, how high it is on the whole */ arch: readonly [number, number, number, number]; own: (x: number, z: number, z0: number, z1: number) => boolean; grass: string }
const LOOKS: Record<Source['name'], Look> = {
  summer: { salt: 0, area: { x0: 60, x1: 78, z0: 110, z1: 146 }, fade: [5, 13], floor: (z) => 24.7 + 4.7 * (1 - smoothstep(122, 127, z)), walked: false, moss: 1, scarp: 200, arch: [1, 0.24, 0, 1], own: (x, z, z0, z1) => x >= 72 || z === z0 || z >= z1, grass: '#b6bba1' },
  autumn: { salt: 17, area: { x0: 62, x1: 78, z0: 116, z1: 126 }, fade: [0.1, 0.1], floor: () => 50, walked: true, moss: 0.45, scarp: 120, arch: [1.25, 0.34, 0.26, 0.8], own: (x, z, z0, z1) => x >= 64 && (z === z0 || z === z1 - 2), grass: '#c2a878' },
  winter: { salt: 41, area: { x0: 64, x1: 78, z0: 110, z1: 138 }, fade: [5, 11], floor: () => 66.7, walked: false, moss: 0, scarp: 0, arch: [1.9, 0.2, 0.08, 0.94], own: (x) => x >= 72, grass: '#b9bec2' },
};

export interface Mouth { hill: T.Mesh; kit: T.BufferGeometry; film: T.Mesh; at: T.Vector3 }
/** One mouth a step. */
export function* tunnelMouths(level: Level, wash: T.ShaderMaterial, floor: T.BufferGeometry): Generator<Mouth, void, void> {
  if (!level.solids.some(tunnelRoof)) return;
  for (const S of SOURCES) {
    const mouth = tunnelMouth(level, wash, floor, S);
    if (mouth) yield mouth;
  }
}

function tunnelMouth(map: Level, wash: T.ShaderMaterial, floor: T.BufferGeometry, R: Source): Mouth | null {
  // the map seen from this source: everything below reads and writes the summer mouth's coordinates
  const { x: cx0, m, z: cz0 } = R.at, L = LOOKS[R.name], AREA = L.area, { salt } = L;
  const X = (x: number) => cx0 + m * (x - 72), Z = (z: number) => cz0 + (z - 121), ux = (x: number) => 72 + m * (x - cx0), uz = (z: number) => z - cz0 + 121;
  const noise = (x: number, y: number, z: number) => noiseAt(x + salt, y, z + 1.7 * salt), hash = (a: number, b: number, c = 0) => hashAt(a + salt, b, c), column = (x: number, z: number, size: number) => columnAt(x + 3 * salt, z + salt, size);
  const ground = new Heightfield(map.terrain), hf = { height: (x: number, z: number) => ground.height(X(x), Z(z)) };
  const brook = map.rivers.find((q) => Math.hypot(ux(q.points[0].x) - R.points[0][0], uz(q.points[0].y) - R.points[0][1]) < 0.1);
  if (!brook) return null;
  const river = { points: brook.points.map((q) => ({ x: ux(q.x), y: uz(q.y) })), surfaceY: brook.surfaceY };
  const level = { solids: map.solids.filter(({ box: { min, max } }) => Math.hypot((min.x + max.x) / 2 - X(72), (min.z + max.z) / 2 - Z(121)) < 60).map((q) => { const { min, max } = q.box; return { ...q, box: { min: { x: Math.min(ux(min.x), ux(max.x)), y: min.y, z: uz(min.z) }, max: { x: Math.max(ux(min.x), ux(max.x)), y: max.y, z: uz(max.z) } } }; }) };
  /** toward both ends the skin settles back onto the plain ground */
  const ease = (z: number) => smoothstep(AREA.z0, AREA.z0 + L.fade[0], z) * (1 - smoothstep(AREA.z1 - L.fade[1], AREA.z1 - Math.min(1, L.fade[1] / 2), z));
  const r = new Rng(5297 + salt), top0 = river.surfaceY[1];
  const water = (x: number) => { const p = river.points, i = Math.max(1, p.findIndex((q) => q.x <= x)), f = clamp((x - p[i].x) / (p[i - 1].x - p[i].x), 0, 1); return river.surfaceY[i] + f * (river.surfaceY[i - 1] - river.surfaceY[i]); };
  const [z0, z1] = [R.dug.rows[0] - 2, R.dug.rows[1] + 2];
  /** the ground, and over it the ledges that close the slot: what he can touch. Each upright face leans by a hand's breadth; over the mouth's own
   * front no ledge runs straight: its face and its lip wander, by no more than a leap from the high bank can tell */
  const vert = (x: number, z: number) => hf.height(x, z), LEAN = 0.13;
  const ledges = (x: number, z: number) => {
    if (z < R.roofZ[0] || z > R.roofZ[1]) return -99;
    let y = top0 - 0.6;
    // (the hillside goes on over it: an upright front, a lip that is not quite straight, and the slope)
    if (R.grade) { const [f, top] = R.roof[0]; const sunk = R.slump ? R.slump.by * (1 - smoothstep(R.slump.z - 0.7, R.slump.z + 0.7, z)) * clamp(1 - (x - f) / (R.slump.to - f), 0, 1) : 0; return y + (top - sunk + R.grade * Math.max(-0.05, x - f - 0.2) + 0.05 * noise(z * 1.1, 2, x * 0.6) - y) * clamp((x - f + LEAN) / (2 * LEAN), 0, 1); }
    R.roof.forEach(([f, top], k) => {
      const [sway, drop, lean] = k === 0 ? [0, 0.2, LEAN] : k < 4 ? [0.1, 0.24, 0.1] : [0.34, 0.6, 0.22];
      const at = f + sway * clamp(1.8 * noise(z * 1.1 + 13 * k, k, 4), -1, 1), next = R.roof[k + 1]?.[0] ?? R.roofEnd;
      // (the lip hangs a little lower than the ledge behind it, like broken rock with earth on it)
      const lip = top + drop * clamp(1.6 * noise(z * 0.8 + 29 * k, k, 9) - 0.25, -1, 0.8) + 0.12 * clamp((x - at) / (next - at), 0, 1);
      y += (lip - y) * clamp((x - at + lean) / (2 * lean), 0, 1);
    });
    return y;
  };
  const base = (x: number, z: number) => Math.max(hf.height(x, z), x > 72 ? ledges(x, z) : -99);
  const slot = (x: number, z: number) => x > 72 && x < AREA.x1 && z > z0 && z < z1;
  const face = (y: number, z: number) => { let a = 71.9, b = 78; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (base(m, z) < y) a = m; else b = m; } return (a + b) / 2; };

  // --- the opening, seen from the water: wide and low on the south side under a hanging shoulder, high in the north, no two edges alike
  const foot = top0 - 0.7, spring = top0 + 1.6, crown = top0 + R.high + 0.1;
  const half = (y: number) => 1.2 + 0.2 * clamp(y - top0, 0, 3.4);
  const bite = (q: number) => 0.2 * Math.sin(3.7 * q + 0.2 + 0.31 * salt) + 0.13 * Math.sin(8.3 * q + 2.4 + salt) + 0.09 * Math.sin(19 * q + 1 + 2 * salt);
  const N = 34, ring = Array.from({ length: N + 1 }, (_, i): [number, number] => {
    const q = i / N, a = Math.PI * q, side = Math.cos(a), up = Math.max(0, (Math.sin(a) - 0.34) / 0.66);
    const y = up <= 0 ? foot + (spring - foot) * (Math.sin(a) / 0.34) : spring + (crown - spring) * Math.pow(up, 0.8) * Math.min(1.04, (1 + L.arch[0] * bite(q * 2.4)) * (L.arch[3] - L.arch[1] * side) - L.arch[2] * Math.exp(-(((q - 0.44) / 0.12) ** 2)));
    return [R.z - Math.sign(side) * half(y) * Math.sqrt(Math.max(0, 1 - up * up)) * (0.97 + bite(q * 2.4 + 0.3) * 0.45 * L.arch[0]), y];
  });
  const poly = [...ring, [ring[N][0], foot - 1], [ring[0][0], foot - 1]] as [number, number][];
  const inside = (z: number, y: number) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (poly[i][1] > y !== poly[j][1] > y && z < ((poly[j][0] - poly[i][0]) * (y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
  const heart = spring - 0.2, toRim = (z: number, y: number): [number, number] => {
    const d = Math.atan2(y - heart, z - R.z); let lo = 0, hi = 6;
    for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (inside(R.z + m * Math.cos(d), heart + m * Math.sin(d))) lo = m; else hi = m; }
    return [R.z + lo * Math.cos(d), Math.max(foot, heart + lo * Math.sin(d))];
  };

  // --- the skin: every steep cell of the ground here
  const solid = level.solids.filter((s) => s.tag !== 'trunk' && !tunnelRoof(s) && s.shape !== 'cylinder').map((s) => s.box);
  const steep = (x: number, z: number) => { const h = [vert(x, z), vert(x + 2, z), vert(x, z + 2), vert(x + 2, z + 2)]; return Math.max(...h) - Math.min(...h) > 2.1 && !solid.some(({ min, max }) => max.x > x && min.x < x + 2 && max.z > z && min.z < z + 2); };
  const mine = new Set<string>();
  for (let x = AREA.x0; x < AREA.x1; x += 2) for (let z = AREA.z0; z < AREA.z1; z += 2) if (slot(x + 1, z + 1) || (steep(x, z) && L.own(x, z, z0, z1))) mine.add(`${x},${z}`);
  const has = (x: number, z: number) => mine.has(`${Math.floor(x / 2) * 2},${Math.floor(z / 2) * 2}`);
  const cuts = (from: number, to: number, rise: (a: number) => number, least: (a: number) => number) => { const out: number[] = []; for (let a = from; a < to; a += 2) { const n = clamp(Math.ceil(rise(a) / 0.62), least(a), 17); for (let k = 0; k < n; k++) out.push(a + (2 * k) / n); } return [...out, to]; };
  const most = (list: number[]) => Math.max(0, ...list), across = (v: number) => Array.from({ length: (AREA.z1 - AREA.z0) / 2 }, (_, k) => AREA.z0 + 2 * k).filter((z) => mine.has(`${v},${z}`));
  const along = (v: number) => Array.from({ length: (AREA.x1 - AREA.x0) / 2 }, (_, k) => AREA.x0 + 2 * k).filter((x) => mine.has(`${x},${v}`));
  const xs = cuts(AREA.x0, AREA.x1, (x) => (x > 73 ? 2.4 : x < 72 ? 3.4 : most(across(x).flatMap((z) => [Math.abs(vert(x + 2, z) - vert(x, z))]).concat(x === 72 ? 9 : 0))), () => 3);
  // (the mouth's front is all but upright: it takes its rows from many columns close together; the ledges over it from a few each)
  const fine = R.roof.flatMap(([f], k) => (k && R.grade ? [] : k ? [-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24] : Array.from({ length: 23 }, (_, q) => -LEAN + (q * 2 * LEAN) / 22)).map((d) => f + d));
  for (let i = xs.length - 1; i >= 0; i--) if (xs[i] % 2 && fine.some((x) => Math.abs(x - xs[i]) < 0.05)) xs.splice(i, 1);
  if (R.grade) fine.push(77.4, 77.48, 77.56, 77.64, 77.72, 77.8, 77.88, 77.95); // (where the new slope runs into the old one: any coarser and the seam shows teeth)
  xs.push(...fine);
  xs.sort((a, b) => a - b);
  const zs = cuts(AREA.z0, AREA.z1, (z) => most(along(z).filter((x) => x < 72).flatMap((x) => [Math.abs(vert(x, z + 2) - vert(x, z)), Math.abs(vert(x + 2, z + 2) - vert(x + 2, z))])), (z) => (z >= z0 && z < z1 ? 9 : 5));
  const roots = level.solids.filter((s) => s.tag === 'trunk').map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 })).filter((q) => q.x > 58 && q.x < 80 && q.z > AREA.z0 - 2 && q.z < AREA.z1 + 2);
  const e = 1e-4, border = (x: number, z: number) => !(has(x - e, z - e) && has(x + e, z - e) && has(x - e, z + e) && has(x + e, z + e));
  const pos: number[] = [], tone: [number, number, number, number][] = [], paint: number[] = [], holes: boolean[] = [], ids = new Map<number, number>(), index: number[] = [];
  const slope = (x: number, z: number) => { const d = 0.9, gx = base(clamp(x + d, 60, 78), z) - base(clamp(x - d, 60, 78), z), gz = base(x, clamp(z + d, AREA.z0, AREA.z1)) - base(x, clamp(z - d, AREA.z0, AREA.z1)), l = Math.hypot(gx, gz) || 1; return [gx / l, gz / l] as const; };
  // (the slope's own paint, taken from the floor beside the cut, for the earth over the cave)
  const soil: { k: number; x: number; z: number }[] = [], fp = floor.attributes.position, names = ['color', 'paintMix', 'canopy', 'ice', 'damp'] as const;
  if (L.walked) for (let k = 0; k < fp.count; k++) { const x = ux(fp.getX(k)), z = uz(fp.getZ(k)); if (x > 72 && x < AREA.x1 + 4 && ((z > z0 - 5 && z <= z0) || (z >= z1 && z < z1 + 5))) soil.push({ k, x, z }); }
  const earthy: { id: number; from: number; much: number }[] = [];
  function vertex(i: number, j: number): number {
    const key = j * xs.length + i, seen = ids.get(key);
    if (seen !== undefined) return seen;
    let x = xs[i], z = zs[j];
    const edge = border(x, z), root = roots.reduce((d, q) => Math.min(d, Math.hypot(q.x - x, q.z - z)), 9);
    if (!edge) {
      // (the mesh's own rows must not show as courses: they wander up and down the wall)
      const wander = (v: number, w: number) => { const q = v / 2 - Math.floor(v / 2); return 4 * q * (1 - q) * (0.27 * noise(w * 0.55, 3, v * 0.1) + 0.1 * noise(w * 1.6, 8, v * 0.1)); }, u = x;
      const own = slot(x, z) ? 0 : 1; x += own * wander(x, z) + 0.7 * (hash(i, j, 11) - 0.5) * (xs[i + 1] - xs[i]); z += own * wander(z, u + 50) + 0.7 * (hash(i, j, 12) - 0.5) * (zs[j + 1] - zs[j]);
    }
    let y = base(x, z);
    const low = Math.min(...[-2, 0, 2].flatMap((a) => [-2, 0, 2].map((b) => hf.height(clamp(x + a, 58, 71.9), z + b)))), h = y - low, [nx, nz] = slope(x, z);
    const bx = x + 0.4 * noise(x * 0.5, y * 0.4, z * 0.5 + 9), bz = z + 0.4 * noise(x * 0.5 + 31, y * 0.4, z * 0.5), { a, b, edge: gap } = column(bx + 0.35 * y * (hash(3, 1) - 0.2), bz + 0.16 * y, 3.1), fine = column(bz + 40, 0.8 * y - 0.5 * bz, 1.5);
    const deep = hash(Math.min(a, b), Math.max(a, b), 5) > 0.4 ? 1 : 0.4, notch = Math.max(Math.max(0, 1 - gap / 0.42) * deep, 0.55 * Math.max(0, 1 - fine.edge / 0.2) * (hash(fine.a, fine.b) > 0.45 ? 1 : 0));
    const span = 1.3 + 2.6 * hash(a, 3), beds = smoothstep(-0.05, 0.5, noise(bz * 0.35 + 5, y * 0.3, bx * 0.35)), level0 = (y + (0.3 + 0.5 * (hash(a, 4) - 0.5)) * (bx + bz) + 0.5 * noise(bz * 0.8, y * 0.5, bx * 0.8 + 7)) / span + hash(a, 7), bed = level0 - Math.floor(level0), step = Math.floor(level0);
    const up = y - L.floor(z), free = L.walked ? 0 : smoothstep(TOUCH, TOUCH + 2.2, up); // (from the highest floor beside it: in summer the wood's, near the brook the high bank)
    let into = 0.24 * (hash(a, 2) - 0.45) + 0.24 * notch + 0.16 * (hash(a, step, 8) - 0.5) + 0.12 * beds * smoothstep(0.7, 1, bed) + 0.1 * (hash(fine.a, 6) - 0.5) + 0.2 * noise(bx * 1.3, y * 0.9, bz * 1.3);
    into = clamp(into, -OUT, IN) + free * (0.9 * notch + 0.7 * hash(a, 14) + 0.3 * hash(a, step, 9));
    // (it hollows toward the opening: beds step back under a brow)
    const [rz, ry] = toRim(z, y), mouth = x > 71.8 && x < 75 ? Math.hypot(z - rz, y - ry) * (inside(z, y) ? 0 : 1) : 9, near = 1 - smoothstep(0.2, 1.7, mouth);
    if (slot(x, z) && y > R.roof[0][1] - 1.2 && free < 0.5) into *= 0.4;
    into = into * (1 - near) + near * clamp(IN - 0.05 - 0.15 * smoothstep(0.35, 0.5, (mouth * 1.9) % 1), -OUT, IN);
    const cut = !edge && x > 71.95 && x < 74.6 && inside(z, y);
    if (cut) { [z, y] = toRim(z, y); x = face(y, z) + IN - 0.09; }
    else if (!edge) { const k = into * ease(z) * smoothstep(0.5, 1.4, root); x += nx * k; z += nz * k; }
    const wet = (1 - smoothstep(0.1, 0.75, y - top0 - 0.25 * noise(x * 2, 1, z * 2))) * (x > 64 && Math.abs(z - R.z) < 4 ? 1 : 0), under = beds * smoothstep(0.7, 0.96, bed), over = beds * (1 - smoothstep(0, 0.16, bed)), brow = x > 71.8 && x < 75 ? 1 - smoothstep(0.1, 2.6, mouth) : 0;
    const light = 0.05 + 0.42 * (hash(a, 10) - 0.5) + 0.16 * (hash(a, step, 12) - 0.5) + 0.2 * (hash(fine.a, 9) - 0.5) + 0.16 * over - 0.26 * under - 0.75 * Math.pow(notch, 0.7) - 0.75 * brow * brow - 0.5 * wet;
    const moss = clamp(smoothstep(0.02, 0.5, noise(x * 0.7 + 3, y * 0.8, z * 0.7)) * (1 - smoothstep(1.2, 4.5, h)) + 0.55 * over * (1 - smoothstep(3, 6, h)) + 0.5 * wet, 0, 0.85) * L.moss;
    // (where he walks over it, earth lies on the steps, as on the slope beside them)
    const earth = L.walked && !cut && x > 72 && z > z0 && z < z1 ? smoothstep(R.roof[0][0] + 0.12, R.roof[0][0] + 0.3, x) : 0, green = Math.max(moss, earth);
    const id = pos.length / 3;
    if (earth > 0 && soil.length) earthy.push({ id, from: soil.reduce((m, q) => (Math.hypot(q.x - x, q.z - z) < Math.hypot(m.x - x, m.z - z) ? q : m)).k, much: earth });
    pos.push(x, y, z); holes.push(cut); tone.push([clamp(light, -0.9, 0.6), edge ? 0 : ease(z) * smoothstep(0, 0.4, h) * (1 - 0.9 * earth), -nx, -nz]); paint.push(0, 255 * green, 255 * (1 - green), edge ? 0 : L.scarp * ease(z) * (1 - earth));
    ids.set(key, id);
    return id;
  }
  const drops = new Map<number, number>(), hem = (k: number) => { let id = drops.get(k); if (id === undefined) { id = pos.length / 3; pos.push(pos[3 * k], pos[3 * k + 1] - 0.25, pos[3 * k + 2]); tone.push(tone[k]); holes.push(false); paint.push(...paint.slice(4 * k, 4 * k + 4)); drops.set(k, id); } return id; };
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    const mx = (xs[i] + xs[i + 1]) / 2, mz = (zs[j] + zs[j + 1]) / 2, wx = xs[i + 1] - xs[i], wz = zs[j + 1] - zs[j];
    if (!has(mx, mz)) continue;
    const [a, b, c, d] = [vertex(i, j), vertex(i, j + 1), vertex(i + 1, j + 1), vertex(i + 1, j)];
    if (holes[a] && holes[b] && holes[c] && holes[d]) continue;
    if (hash(i, j, 13) > 0.5) index.push(a, b, d, b, c, d); else index.push(a, b, c, a, c, d);
    for (const [out, p, q] of [[!has(mx - wx, mz), a, b], [!has(mx, mz + wz), b, c], [!has(mx + wx, mz), c, d], [!has(mx, mz - wz), d, a]] as const) if (out) index.push(p, hem(q), hem(p), p, q, hem(q));
  }
  // the stones in the water: low uneven domes on their solids, of the same rock
  R.boulders.forEach(([x, z, s, top], n) => {
    const at = (k: number, i: number) => first + (k ? 1 + (k - 1) * 17 + (i % 17) : 0), first = pos.length / 3, out = [0, 0.3, 0.55, 0.76, 0.91, 1.01, 1.06, 1.08], up = [1, 0.99, 0.95, 0.87, 0.71, 0.25, -0.25, -1.3];
    for (let k = 0; k < 8; k++) for (let i = 0; i < (k ? 17 : 1); i++) {
      const a = (i / 17) * 2 * Math.PI + n, cx = Math.cos(a), cz = Math.sin(a), lump = noise(cx * 1.4 * out[k] + 9 * n, up[k] * 1.5, cz * 1.4 * out[k]);
      const q = s * out[k] * (1 + 0.07 * lump), h = top * up[k] + 0.07 * (k < 6 ? lump : 0) + 0.06 * top * Math.cos(a - n * 2) * out[k];
      pos.push(x + q * cx, water(x) + h, z + q * cz); holes.push(false);
      tone.push([clamp(0.05 + 0.25 * lump - 0.7 * (1 - smoothstep(0.03, 0.2, h)), -0.9, 0.4), 0.6, -0.7, 0.3]);
      const moss = clamp(0.35 + 0.9 * noise(cx * out[k] + 4 * n, 2, cz * out[k]), 0, 0.7) * (1 - out[k] * 0.5) * L.moss; paint.push(0, 255 * moss, 255 * (1 - moss), 0);
    }
    for (let k = 0; k < 7; k++) for (let i = 0; i < 17; i++) { if (k) index.push(at(k, i), at(k, i + 1), at(k + 1, i)); index.push(at(k, i + 1), at(k + 1, i + 1), at(k + 1, i)); }
  });
  // (onto the map: a mirrored frame turns every triangle round)
  for (let k = 0; k < pos.length; k += 3) { pos[k] = X(pos[k]); pos[k + 2] = Z(pos[k + 2]); }
  if (m < 0) { for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]]; for (const q of tone) q[2] = -q[2]; }
  const g = new T.BufferGeometry(), count = pos.length / 3, colors = new Float32Array(3 * count), slate = new T.Color('#84919c'), grass = new T.Color(L.grass), c0 = new T.Color();
  for (let i = 0; i < count; i++) c0.copy(slate).lerp(grass, paint[4 * i + 1] / 255).toArray(colors, 3 * i);
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  g.setAttribute('color', new T.BufferAttribute(colors, 3)); g.setAttribute('paintMix', new T.BufferAttribute(Uint8Array.from(paint), 4, true)); g.setAttribute('mouthTone', tones(tone));
  g.setAttribute('canopy', new T.BufferAttribute(new Uint8Array(4 * count), 4, true)); g.setAttribute('ice', new T.BufferAttribute(new Uint8Array(2 * count), 2, true)); g.setAttribute('damp', new T.BufferAttribute(new Uint8Array(count), 1, true));
  for (const { id, from, much } of earthy) for (const name of names) { const a = g.attributes[name], b = floor.attributes[name]; if (b) for (let c = 0; c < a.itemSize; c++) a.setComponent(id, c, a.getComponent(id, c) * (1 - much) + b.getComponent(from, c) * much); }
  toneRock(wash);
  const hill = new T.Mesh(g, wash); hill.name = 'Brook · the rock it comes out of'; hill.receiveShadow = true;
  // those cells, and the slot's, leave the drawn floor
  const p = floor.attributes.position, was = floor.index!, keep: number[] = [];
  for (let i = 0; i < was.count; i += 3) {
    const [a, b, c] = [was.getX(i), was.getX(i + 1), was.getX(i + 2)], x = ux((p.getX(a) + p.getX(b) + p.getX(c)) / 3), z = uz((p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3);
    if (!(x > AREA.x0 && x < AREA.x1 && z > AREA.z0 && z < AREA.z1 && (has(x, z) || slot(x, z)))) keep.push(a, b, c);
  }
  floor.setIndex(keep);

  // --- the throat, the dark on the water, foam, roots and ferns: the welded kit
  const P: number[] = [], C: number[] = [], I: number[] = [], col = new T.Color();
  const put = ([x, y, z]: P3, c: T.Color) => { P.push(X(x), y, Z(z)); C.push(c.r, c.g, c.b); return P.length / 3 - 1; };
  const both = (...q: number[]) => { for (let k = 1; k + 1 < q.length; k++) I.push(q[0], q[k], q[k + 1], q[0], q[k + 1], q[k]); };
  const wet = new T.Color('#1f2824'), dry = new T.Color('#434b46'), night = new T.Color('#020303'), short = (AREA.x1 - 72) / 6, depth = [0, 0.3, 0.75, 1.4, 2.3, 3.8].map((d) => d * short);
  const lit = R.name === 'winter' ? 0.3 : 1; // (there it is drawn without light or haze, below: as dark as it looks elsewhere in the light)
  const rows = depth.map((d, k) => ring.map(([z, y], i) => {
    const f = k / 5, v = foot + (y - foot) * (1 - 0.1 * f) - (k ? 0.13 * hash(i >> 1, k, 3) * smoothstep(top0 + 1, top0 + 2, y) : 0);
    col.copy(v < top0 + 0.5 ? wet : dry).multiplyScalar(lit * (0.5 + 0.5 * hash(i >> 1, k, 4))).lerp(night, Math.min(1, Math.pow(f * 2, 0.6)));
    return put([Math.max(face(y, z) + IN - (salt && !k ? 0.12 : 0.02), 72.05) + d, v, R.z + (z - R.z) * (1 - 0.16 * f + (k ? 0.05 * (hash(i >> 1, k, 5) - 0.5) : 0))], col);
  }));
  const collar = ring.map(([z, y]) => { const a = Math.atan2(y - spring, z - R.z), v = z + 1.3 * Math.cos(a), h = Math.max(foot - 0.4, y + 0.9 * Math.sin(a)); return put([Math.max(face(h, v), 72) + 0.24, h, v], night); });
  for (let i = 0; i < N; i++) both(collar[i], collar[i + 1], rows[1][i + 1], rows[1][i]);
  if (salt) {
    const flange = ring.map(([z, y]) => { const a = Math.atan2(y - spring, z - R.z), v = z + 0.55 * Math.cos(a), h = Math.max(foot - 0.3, y + 0.4 * Math.sin(a)); return put([Math.max(face(h, v), 72) + IN + 0.02, h, v], night); });
    for (let i = 0; i < N; i++) both(flange[i], flange[i + 1], rows[0][i + 1], rows[0][i]);
  }
  for (let k = 1; k < 6; k++) for (let i = 0; i < N; i++) both(rows[k - 1][i], rows[k - 1][i + 1], rows[k][i + 1], rows[k][i]);
  const back = put([72 + 5 * short, top0 + 1, R.z], night); for (let i = 0; i < N; i++) both(rows[5][i], rows[5][i + 1], back); both(rows[5][N], rows[5][0], back);
  // (THE WINTER FOREST's snow haze would grey the cave out from afar: its inside takes none, so the mouth stays dark and the icicles stand out against it)
  let throat: T.Mesh | null = null;
  if (R.name === 'winter') {
    both(put([73.5, water(73.5) + 0.03, R.z - 2.1], night), put([73.5, water(73.5) + 0.03, R.z + 2.1], night), put([77, water(77) + 0.03, R.z + 2.1], night), put([77, water(77) + 0.03, R.z - 2.1], night));
    const q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(P.splice(0), 3)); q.setAttribute('color', new T.Float32BufferAttribute(C.splice(0), 3)); q.setIndex(I.splice(0));
    const dark = new T.MeshBasicMaterial({ vertexColors: true, fog: false });
    dark.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n  gl_FragColor.a=${caveDark};`); };
    dark.customProgramCacheKey = () => 'cave-dark';
    throat = new T.Mesh(q, dark); throat.name = 'Brook · the dark of its cave';
  }
  // (on the water, in a film that writes no depth, so that no ink line runs round it: the cave's dark, deeper with every metre, and white
  // where the brook leaves the rock and breaks on a stone)
  const F: number[] = [], A: number[] = [], J: number[] = [], foam = new T.Color('#e9f2f4');
  const spot = (x: number, up: number, z: number, c: T.Color, a: number) => { F.push(X(x), water(x) + up, Z(z)); A.push(c.r, c.g, c.b, a); return F.length / 3 - 1; };
  const dark = [[71, 0], [71.8, 0.3], [72.4, 0.68], [73, 0.92], [73.6, 0.985], [74.3, 1], [72 + 5.3 * short, 1]].map(([x, a]) => [-2.1, 2.1].map((z) => spot(x, 0.025, R.z + z, night, a)));
  for (let k = 1; k < dark.length; k++) J.push(dark[k - 1][0], dark[k - 1][1], dark[k][1], dark[k - 1][0], dark[k][1], dark[k][0]);
  for (let k = 0; k < 34; k++) {
    // a streak drawn out by the current, thin at both ends
    const x = 72.6 - 5 * r.next() ** 1.6, z = R.z + r.range(-1.2, 1.2), long = r.range(0.5, 1.5), wide = r.range(0.02, 0.055), a = r.range(0.35, 0.75), bend = r.range(-0.1, 0.1); let last: number[] | null = null;
    for (let q = 0; q <= 6; q++) { const f = q / 6, w = wide * Math.sin(Math.PI * f) * r.range(0.6, 1.3), v = z + bend * f * f + 0.03 * Math.sin(5 * f + k), u = x - long * f; const now = [spot(u, 0.035, v - w - 0.02, foam, 0), spot(u, 0.035, v, foam, a * Math.sin(Math.PI * f)), spot(u, 0.035, v + w + 0.02, foam, 0)]; if (last) for (const b of [0, 1]) J.push(last[b], last[b + 1], now[b + 1], last[b], now[b + 1], now[b]); last = now; }
  }
  R.boulders.forEach(([x, z, s], n) => {
    const rim = Array.from({ length: 25 }, (_, k) => { const a = ((k % 24) / 24) * 2 * Math.PI, c = Math.cos(a), d = Math.sin(a), up = 0.55 + 0.45 * c, o = 0.12 + 0.2 * Math.max(0, noise(c * 2 + n * 5, 1, d * 2)) + 0.08 * up; return [spot(x + s * 0.95 * c, 0.03, z + s * 0.95 * d, foam, 0.9 * up), spot(x + (s * 1.08 + 0.35 * o) * c, 0.03, z + (s * 1.08 + 0.35 * o) * d, foam, 0.7 * up), spot(x + (s * 1.08 + o) * c, 0.03, z + (s * 1.08 + o) * d, foam, 0)]; });
    for (let k = 0; k < 24; k++) for (const b of [0, 1]) J.push(rim[k][b], rim[k][b + 1], rim[k + 1][b + 1], rim[k][b], rim[k + 1][b + 1], rim[k + 1][b]);
  });
  // (roots over the opening and down the bank)
  const root = (x: number, y: number, z: number, long: number, thick: number) => {
    let last: number[] | null = null; const lean = r.range(-0.16, 0.16), tint = new T.Color(r.pick(['#241d18', '#2c241d', '#1f1d19']));
    for (let k = 0; k <= 5; k++) { const f = k / 5, u = x - 0.07 - 0.05 * Math.sin(3 * f), w = z + lean * f * f * long + 0.05 * Math.sin(6 * f + x), q = thick * (1 - 0.8 * f), v = y - long * f; const now = [put([u, v, w - q], tint), put([u - q, v, w], tint), put([u, v, w + q], tint)]; if (last) for (const [a, b] of [[0, 1], [1, 2]]) both(last[a], last[b], now[b], now[a]); last = now; }
  };
  if (R.name !== 'winter') for (const i of [9, 12, 14, 17, 20, 22, 25]) { const [z, y] = ring[i], up = r.range(0.25, 0.8), v = z + r.range(-0.15, 0.15); root(face(y + up, v) - 0.03, y + up, v, up + r.range(0.3, 1.15), r.range(0.022, 0.05)); }
  // (ferns: arching blades that hang from a ledge)
  const fern = (x: number, y: number, z: number, nx: number, nz: number, size: number) => {
    for (let k = 0; k < 11; k++) {
      const a = Math.atan2(nz, nx) + r.range(-1.25, 1.25), long = size * r.range(0.6, 1.1), wide = 0.055 * size * r.range(0.8, 1.4), dx = Math.cos(a), dz = Math.sin(a), tint = new T.Color(r.pick(R.name === 'autumn' ? ['#7a5a26', '#93692a', '#5f6b2e', '#a8752c'] : ['#3f6a2c', '#54803a', '#6c9a45', '#2f5230']));
      let last: number[] | null = null;
      for (let q = 0; q <= 4; q++) { const f = q / 4, o = long * 0.75 * f, v = y + long * (0.55 * f - 1.15 * f * f), w = wide * (1 - f) * (q ? 1 : 0.4); const now = [put([x + dx * o - dz * w, v, z + dz * o + dx * w], tint), put([x + dx * o + dz * w, v, z + dz * o - dx * w], tint)]; if (last) both(last[0], last[1], now[1], now[0]); last = now; }
    }
  };
  if (R.name === 'summer') {
    for (const i of [7, 11, 16, 19, 23, 27]) { const [z, y] = ring[i], up = r.range(0.2, 0.55); fern(face(y + up, z) - 0.02, y + up, z + r.range(-0.2, 0.2), -1, 0, r.range(0.45, 0.8)); }
    for (let x = 62.4; x < 72; x += r.range(0.7, 1.5)) { const top = r.chance(0.6), z = top ? z0 + 0.12 : z0 + r.range(0.5, 1.5), y = base(x, z); if (y < top0 + 0.9 || roots.some((q) => Math.hypot(q.x - x, q.z - z) < 0.6)) continue; fern(x, y, z + 0.05, 0, 1, r.range(0.45, 0.85)); if (top && r.chance(0.45)) { const l = r.range(0.5, 1.4); root(x + 0.2, y + 0.05, z + 0.12, Math.min(l, y - top0 - 0.4), 0.03); } }
    for (let x = 60.2; x < 72; x += r.range(0.07, 0.2)) { const z = z0 + r.range(-0.3, 0.12), y = base(x, z); if (y > top0 + 0.8) fern(x, y + r.range(-0.03, 0.06), z, r.range(-0.7, 0.7), 1, r.range(0.22, 0.62) * (0.7 + 0.5 * Math.abs(noise(x * 0.8, 1, 2)))); }
    R.roof.slice(0, 4).forEach(([f], k) => { for (let z = R.roofZ[0] + 0.2; z < R.roofZ[1]; z += r.range(0.12, 0.5)) if (noise(z * 0.9, k * 5, 2) > -0.15) fern(f + r.range(0.1, 0.26), base(f + 0.26, z) - 0.02, z, -1, r.range(-0.4, 0.4), r.range(0.2, 0.55)); });
  }
  /** the rock's upper edge along the cut's two banks and the ledges: [x, y, z], places something lies on or hangs from */
  const lips: P3[] = [];
  if (R.name !== 'summer') {
    for (let x = R.name === 'autumn' ? 65 : 72.6; x < 72.3; x += 0.09) for (const z of [z0 - 0.05, z1 + 0.05]) lips.push([x, base(x, z), z]);
    for (const [f] of R.grade ? R.roof.slice(0, 1) : R.roof) for (let z = R.roofZ[0] + 0.1; z < R.roofZ[1]; z += 0.07) lips.push([f + 0.2, base(f + 0.2, z), z]);
  }
  if (R.name === 'autumn') {
    // fallen maple leaves: five points, a little curled; thick on the ledges and the banks, single ones on the stones and afloat
    const leaf = (x: number, y: number, z: number, size: number, flat: number) => {
      const turn = r.range(0, 6.28), tint = new T.Color(r.pick(['#c8391b', '#dd5a1e', '#e8842a', '#a92a17', '#d9a035'])), lx = r.range(-flat, flat), lz = r.range(-flat, flat), at = (a: number, q: number) => { const u = q * Math.cos(a + turn), v = q * Math.sin(a + turn); return put([x + u, y + 0.012 + lx * u + lz * v + 0.25 * q * q / size, z + v], tint); };
      const mid = at(0, 0), rim = Array.from({ length: 10 }, (_, k) => at((k / 10) * 2 * Math.PI, size * (k % 2 ? 0.42 : k === 4 || k === 6 ? 0.8 : 1)));
      rim.forEach((q, k) => both(mid, q, rim[(k + 1) % 10]));
    };
    // THE BROW: the slope's earth hangs over the cut's edge, uneven, lowest left of the middle, torn at the hem; old roots run out of it across the mouth
    const earthA = new T.Color('#231e1a'), earthB = new T.Color('#0f0d0c'); let hung: number[] | null = null;
    for (let z = R.roofZ[0] + 0.05, k = 0; z <= R.roofZ[1]; z += 0.075, k++) {
      const x = R.roof[0][0], y = base(x + 0.3, z), drop = clamp(0.24 + 0.6 * noise(z * 0.85, 3, 1) + 0.5 * Math.exp(-(((z - 120.1) / 0.55) ** 2)) + 0.13 * (hash(k, 3, 31) - 0.5) + 0.12 * noise(z * 3.3, 1, 7), 0.06, 1.05), out = 0.07 + 0.05 * noise(z * 2.1, 6, 2);
      const now = [put([x + 0.42, y + 0.05, z], earthA), put([x - LEAN - out * 0.4, y - 0.03 + 0.05 * noise(z * 2.7, 2, 5), z], earthA), put([x - LEAN - out, y - 0.12 - 0.45 * drop, z], col.copy(earthA).lerp(earthB, 0.45)), put([x - LEAN - out * 0.5, y - 0.1 - drop, z], earthB)];
      if (hung) for (let c = 0; c < 3; c++) both(hung[c], hung[c + 1], now[c + 1], now[c]); hung = now;
      if (r.chance(0.62)) fern(x - LEAN + r.range(-0.03, 0.3), y - r.range(-0.03, 0.1), z, -1, r.range(-0.9, 0.9), r.range(0.18, 0.4) + 0.4 * Math.max(0, noise(z * 1.4, 4, 9)));
      if (r.chance(0.22)) root(x - LEAN - out, y - 0.08 - drop, z, r.range(0.12, 0.55), r.range(0.008, 0.02));
    }
    const limb = (path: readonly P3[], thick: number, bark: string) => {
      const line = new T.CatmullRomCurve3(path.map(([a, b, c]) => new T.Vector3(a, b, c))), a = new T.Color(bark), n = 26; let last: number[] | null = null;
      for (let k = 0; k <= n; k++) { const f = k / n, q = line.getPoint(f), w = thick * (1 - 0.62 * f) * (0.88 + 0.24 * hash(k, 5, 33)), now = Array.from({ length: 6 }, (_, c) => { const t = (c / 6) * 2 * Math.PI; return put([q.x + w * Math.cos(t), q.y + w * Math.sin(t), q.z + 0.25 * w * Math.sin(t)], col.copy(a).multiplyScalar(0.62 + 0.38 * Math.sin(t) + 0.2 * hash(k, c, 34))); }); if (last) for (let c = 0; c < 6; c++) both(last[c], last[(c + 1) % 6], now[(c + 1) % 6], now[c]); last = now; }
    };
    const fx = R.roof[0][0] - LEAN;
    limb([[fx + 0.1, crown + 0.75, 118.9], [fx - 0.14, crown + 0.3, 119.5], [fx - 0.24, crown - 0.28, 120.3], [fx - 0.27, crown - 0.5, 121.2], [fx - 0.2, crown - 0.62, 122.1], [fx - 0.05, crown - 1.15, 122.8], [fx + 0.05, spring - 0.6, 123.05]], 0.1, '#1f1b18');
    limb([[fx + 0.1, crown + 0.85, 122.9], [fx - 0.13, crown + 0.35, 122.4], [fx - 0.21, crown - 0.15, 121.75], [fx - 0.17, crown - 0.75, 121.35], [fx - 0.1, crown - 1.15, 121.3]], 0.065, '#1a1715');
    for (const [x, , z] of lips) if (r.chance(0.6)) { const u = x + r.range(-0.1, 1.6) * r.next(), v = z + r.range(-0.35, 0.35); leaf(u, base(u, v), v, r.range(0.07, 0.13), 0.3); }
    for (let k = 0; k < 240; k++) { const x = r.range(63, 71.5), side = r.chance(0.5) ? -1 : 1, z = 121 + side * r.range(1.6, 5.2), y = base(x, z); if (y > water(x) + 0.05) leaf(x, y, z, r.range(0.07, 0.13), 0.25); }
    for (let k = 0; k < 46; k++) { const x = 72.6 - 11 * r.next(), z = 121 + r.range(-1.25, 1.25) * (0.6 + 0.4 * r.next()); leaf(x, water(x) + 0.02, z, r.range(0.07, 0.12), 0.04); }
    for (const [x, z, s, top] of R.boulders) for (let k = 0; k < 5; k++) { const a = r.range(0, 6.28), q = s * 0.55 * r.next(); leaf(x + q * Math.cos(a), water(x) + top * 0.97, z + q * Math.sin(a), r.range(0.07, 0.11), 0.2); }
    for (const [x, , z] of lips) if (x < 72 && r.chance(0.05)) fern(x, base(x, z), z, 0, z < 121 ? 1 : -1, r.range(0.25, 0.5));
  }
  if (R.name === 'winter') {
    // icicles under the brow and the lower ledges, in groups, no two alike; snow lying on every ledge and stone
    const ice = new T.Color('#a9cfe2'), tip = new T.Color('#eaf6fb'), snow = new T.Color('#eef3f7'), shade = new T.Color('#b9cad8');
    const icicle = (x: number, y: number, z: number, long: number, thick: number) => {
      let last: number[] | null = null; const lean = r.range(-0.03, 0.03);
      for (let k = 0; k <= 4; k++) { const f = k / 4, q = thick * (1 - f) * (k ? r.range(0.75, 1.1) : 1.25), v = y - long * f, w = z + lean * f; col.copy(ice).lerp(tip, f); const now = [0, 1, 2, 3].map((c) => put([x + q * Math.cos((c * Math.PI) / 2), v, w + q * Math.sin((c * Math.PI) / 2)], col)); if (last) for (let c = 0; c < 4; c++) both(last[c], last[(c + 1) % 4], now[(c + 1) % 4], now[c]); last = now; }
    };
    for (let q = 8; q < N - 7; q += 0.3) { const i = Math.floor(q), f = q - i, z = ring[i][0] + f * (ring[i + 1][0] - ring[i][0]), y = ring[i][1] + f * (ring[i + 1][1] - ring[i][1]), group = Math.max(0, noise(z * 2.1, 5, 1)); if (r.chance(0.35 + 0.6 * group)) icicle(face(y + 0.1, z) + 0.02, y + 0.14, z, r.range(0.12, 0.35) + 0.95 * group * r.next(), r.range(0.018, 0.045)); }
    R.roof.slice(0, 4).forEach(([f], k) => { for (let z = R.roofZ[0] + 0.15; z < R.roofZ[1]; z += r.range(0.07, 0.2)) { const group = noise(z * 1.3, 9 * k, 2); if (group > 0) { const y = base(f + 0.25, z) - 0.06; icicle(face(y - 0.1, z) - 0.05, y, z, r.range(0.1, 0.3) + 0.8 * group * r.next(), r.range(0.015, 0.04)); } } });
    // (a drift: a low lumpy ridge along the lip, never higher than a hand)
    R.roof.slice(0, 5).forEach(([f], k) => {
      let last: number[] | null = null; const next = R.roof[k + 1]?.[0] ?? R.roofEnd, deep = Math.min(0.5, next - f - 0.1);
      for (let z = R.roofZ[0]; z <= R.roofZ[1]; z += 0.16) {
        const lie = 0.07 + 0.06 * noise(z * 1.7, k, 3), x = f - 0.02 + 0.06 * noise(z * 2.3, k, 8), y = (u: number) => base(u, z);
        const now = [put([x - 0.1, y(x + 0.2) - 0.05, z], shade), put([x - 0.06, y(x + 0.2) + lie * 0.7, z], snow), put([x + deep * 0.4, y(x + deep * 0.4) + lie, z], snow), put([x + deep, y(x + deep) + 0.02, z], snow)];
        if (last) for (let c = 0; c < 3; c++) both(last[c], last[c + 1], now[c + 1], now[c]); last = now;
      }
    });
    for (const [x, z, s, top] of R.boulders) {
      const mid = put([x, water(x) + top + 0.09, z], snow), a0 = r.range(0, 6), ringAt = (q: number, h: number, c: T.Color) => Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * 6.283 + a0, w = q * (1 + 0.12 * noise(Math.cos(a) * 2, x, Math.sin(a) * 2)); return put([x + s * w * Math.cos(a), water(x) + h, z + s * w * Math.sin(a)], c); });
      const in1 = ringAt(0.45, top + 0.07, snow), in2 = ringAt(0.78, top * 0.82, shade); for (let k = 0; k < 12; k++) { const n = (k + 1) % 12; both(mid, in1[k], in1[n]); both(in1[k], in2[k], in2[n], in1[n]); }
    }
  }
  const kit = new T.BufferGeometry();
  kit.setAttribute('position', new T.Float32BufferAttribute(P, 3)); kit.setAttribute('color', new T.Float32BufferAttribute(C, 3)); kit.setIndex(I);
  const sheet = new T.BufferGeometry(); sheet.setAttribute('position', new T.Float32BufferAttribute(F, 3)); sheet.setAttribute('color', new T.Float32BufferAttribute(A, 4)); sheet.setIndex(J);
  const film = new T.Mesh(sheet, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, fog: !throat,
    // (the picture's alpha is the ink pass's own pressure of the pen: left as it is)
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor })); film.name = 'Brook · foam and dark at its mouth'; film.renderOrder = 2;
  if (throat) film.add(throat);
  return { hill, kit, film, at: new T.Vector3(X(R.mouth), top0, Z(R.z)) };
}
