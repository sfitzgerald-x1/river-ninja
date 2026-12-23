// THE CURTAIN BEFORE THE DUGOUT, SEEN (the user: "The entrance should be thickly covered in bamboo to hide it"): from the trail to the dead end D5
// and from its clearing he sees only canes, never the gap in the rock or the bay behind it. Judged on the canes really planted, as the shader
// draws their shafts at rest, without their leaves: those only help.
// THE GROUND is World Terrain's. This test cuts the gap and the bay into a copy of the finished ground, unless they are cut already.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { DUGOUT } from '../../world/dugoutOn';
import { longForm } from '../../world/journey/mode';
import { huntFloor, plantFloor, restLean, snowFloor, TRAIL_HALF } from './forestFloor';
import { WalkingPaths } from './paths';

const T = 900_000;
const SEEDS = longForm() ? [1, 2, 3] : [1];
const TRAIL = 'forest-trail-J13-D5';
/** the dead end's middle, and the curtain's record, written out again */
const D5 = { x: -37, z: 650 };
const RECORD = { id: 1, box: { min: { x: -47.5, y: 60, z: 643 }, max: { x: -36.5, y: 75, z: 655 } }, perM2: 6.5 };
const inCurtain = (x: number, z: number) => x >= RECORD.box.min.x && x <= RECORD.box.max.x && z >= RECORD.box.min.z && z <= RECORD.box.max.z;
/** (a hair of tolerance: a root is a 32-bit number, and an eye on the rim stands in the clearing) */
const inClearing = (r: number, x: number, z: number, grow = 1e-4) => Math.hypot(x - D5.x, z - D5.z) <= r + grow;
/** how far (x, z) lies from the stretch between two points of a path */
function segment(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }): number {
  const [ex, ez] = [b.x - a.x, b.z - a.z];
  const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
}
/** how wide D5's clearing is on this level */
function rimOf(level: Level): number {
  const c = level.hunts?.flatMap((h) => h.clearings ?? []).find((q) => Math.hypot(q.pos.x - D5.x, q.pos.z - D5.z) < 0.5);
  if (!c) throw new Error('no clearing at D5 on this level');
  return c.radius;
}

/** THE TARGETS: the gap's mouth in the plane x -48, a grid of `step` m: z 646.2 … 649.8, 0.2 … 5.0 m over the floor */
const MOUTH = { x: -48, z0: 646.2, up0: 0.2, step: 0.2, cols: 19, rows: 25 };
/** ONLY REPORTED, nothing is asked of them: the notch goes on up to the sky (the same grid from 5.2 m), and he can jump in the clearing (Movement's
 *  measured double jump, 3.8 m, over his eyes) */
const ALSO = { notch: 5.2, jump: 1.6 + 3.8 };
const targetZ = (c: number) => MOUTH.z0 + c * MOUTH.step;
const targetUp = (r: number) => MOUTH.up0 + r * MOUTH.step;
/** WHAT MAY STAY OPEN for one eye: this share of its lines, and no patch wider than 2 targets (0.4 m) or higher than 5 (1.0 m) */
const LIMIT = { share: 0.03, cols: 2, rows: 5 };

/** no axis leans further than 1.1 m from its root and no shaft is thicker than 0.115 m: a root further from a line than this cannot close it */
const REACH = 1.25;

type Eye = { x: number; y: number; z: number; what: string };
type Patch = { size: number; c0: number; c1: number; r0: number; r1: number };
type View = { eye: Eye; share: number; patch: Patch | null; tooLarge: boolean };
type Cane = { x: number; y: number; z: number; h: number; radius: number; u: number; v: number };

function switched<R>(on: boolean, f: () => R): R {
  const was = DUGOUT.on;
  DUGOUT.on = on;
  try {
    return f();
  } finally {
    DUGOUT.on = was;
  }
}

/** the same level with the bay (x -70 … -54, z 642 … 654) and the gap (to x -44, z 646 … 650) as low as the ground before the gap; the level
 *  itself where they are that low already: then the real ground is judged */
function cut(L: Level): Level {
  const ground = new Heightfield(L.terrain);
  const y = ground.height(-43, 653);
  if ([-49, -51, -53, -58, -63].every((x) => ground.height(x, 648) < y + 0.5)) return L;
  const t = { ...L.terrain, heights: [...L.terrain.heights] };
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const [x, z] = [t.originX + c * t.cellSize, t.originZ + r * t.cellSize];
      if ((x >= -70 && x <= -54 && z >= 642 && z <= 654) || (x > -54 && x <= -44 && z >= 646 && z <= 650)) t.heights[r * t.cols + c] = y;
    }
  return { ...L, terrain: t };
}

/** the canes as the forest's renderer plants them: x, y, z, r for each */
function planted(level: Level): Float32Array {
  const hunt = huntFloor(level)!;
  const paths = new WalkingPaths(level.paths, level.solids, snowFloor(level, hunt));
  return plantFloor(level, hunt, new Heightfield(level.terrain), paths).roots;
}

/** the roots `keep` says yes to, whole canes */
function rootsWhere(roots: Float32Array, keep: (x: number, z: number) => boolean): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < roots.length; i += 4) if (keep(roots[i], roots[i + 2])) out.push(roots[i], roots[i + 1], roots[i + 2], roots[i + 3]);
  return new Float32Array(out);
}

/** where he can stand and look: on the trail, round and across D5's clearing, and the chase camera behind him on the trail */
function eyesOf(level: Level, ground: Heightfield): Eye[] {
  const eyes: Eye[] = [];
  const R = rimOf(level);
  const add = (x: number, z: number, up: number, what: string) => {
    // (in the thick of the curtain he has found it)
    if (inCurtain(x, z) && !inClearing(R, x, z)) return;
    eyes.push({ x, y: ground.height(x, z) + up, z, what });
  };
  const stand = (x: number, z: number, what: string) => {
    for (const up of [1.2, 1.6, 2.2]) add(x, z, up, what);
  };
  const trail = level.paths?.find((p) => p.id === TRAIL);
  if (!trail || trail.points.length < 2) throw new Error(`no trail ${TRAIL} on this level`);
  // (walked toward D5, whichever end the record begins at)
  const off = (p: { x: number; z: number }) => Math.hypot(p.x - D5.x, p.z - D5.z);
  const way = off(trail.points[0]) > off(trail.points[trail.points.length - 1]) ? trail.points : [...trail.points].reverse();
  way.forEach((p, i) => {
    stand(p.x, p.z, 'trail');
    const a = way[Math.max(0, i - 1)];
    const b = way[Math.min(way.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    add(p.x - ((b.x - a.x) / len) * 3.5, p.z - ((b.z - a.z) / len) * 3.5, 2.4, 'chase camera');
  });
  // (16 places round the rim, 1.2 to 1.6 m apart)
  for (let k = 0; k < 16; k++) {
    const [x, z] = [D5.x + R * Math.cos((k * Math.PI) / 8), D5.z + R * Math.sin((k * Math.PI) / 8)];
    stand(x, z, 'rim');
  }
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (Math.hypot(i, j) * 1.5 < R - 0.5) stand(D5.x + i * 1.5, D5.z + j * 1.5, 'clearing');
  return eyes;
}

/** each cane's shape, once: the shader's height, its lowest, and its radius at the root */
function canesOf(roots: Float32Array): Cane[] {
  const canes: Cane[] = [];
  for (let i = 0; i < roots.length; i += 4) {
    const r = roots[i + 3];
    const { x: u, z: v } = restLean(r);
    const k = r * 17.3;
    canes.push({ x: roots[i], y: roots[i + 1], z: roots[i + 2], h: 0.74 * (6.6 + 5.8 * (k - Math.floor(k))), radius: 0.054 + 0.061 * r, u, v });
  }
  return canes;
}

/** Does the line from `eye` by (dx, dy, dz) pass through this shaft? Its axis bows with the height and the line climbs, so where they are nearest
 *  on the plan is found in rounds: the axis at the line's height, the line's nearest place to it, the height there. */
function hits(c: Cane, eye: Eye, dx: number, dy: number, dz: number): boolean {
  const len2 = dx * dx + dz * dz;
  let s = Math.min(1, Math.max(0, ((c.x - eye.x) * dx + (c.z - eye.z) * dz) / len2));
  let ax = c.x;
  let az = c.z;
  let f = 0;
  for (let round = 0; round < 3; round++) {
    const t = Math.min(1, Math.max(0, (eye.y + s * dy - c.y) / c.h));
    f = t >= 0.32 ? t : (0.32 * (t * c.h + 1.3)) / (0.32 * c.h + 1.3);
    ax = c.x + f * c.u;
    az = c.z + f * c.v;
    s = Math.min(1, Math.max(0, ((ax - eye.x) * dx + (az - eye.z) * dz) / len2));
  }
  // (it tapers as it leans: straight from its lowest ring, 1.3 m under the ground, to a third of its height, like the shader's spans)
  const up = eye.y + s * dy - c.y;
  if (up < 0 || up > c.h) return false;
  return Math.hypot(eye.x + s * dx - ax, eye.z + s * dz - az) <= c.radius * (1 - 0.42 * f);
}

/** the open patch that matters most: one past the limits before one within them, then the one of more targets */
function worstPatch(open: Uint8Array): Patch | null {
  const { cols, rows } = MOUTH;
  const seen = new Uint8Array(open.length);
  let worst: Patch | null = null;
  for (let i = 0; i < open.length; i++) {
    if (!open[i] || seen[i]) continue;
    const p: Patch = { size: 0, c0: cols, c1: -1, r0: rows, r1: -1 };
    const todo = [i];
    seen[i] = 1;
    while (todo.length) {
      const k = todo.pop()!;
      const c = k % cols;
      const r = (k - c) / cols;
      p.size++;
      p.c0 = Math.min(p.c0, c);
      p.c1 = Math.max(p.c1, c);
      p.r0 = Math.min(p.r0, r);
      p.r1 = Math.max(p.r1, r);
      for (const [a, b] of [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]]) {
        const n = b * cols + a;
        if (a < 0 || a >= cols || b < 0 || b >= rows || !open[n] || seen[n]) continue;
        seen[n] = 1;
        todo.push(n);
      }
    }
    if (!worst || Number(tooLarge(p)) - Number(tooLarge(worst)) > 0 || (tooLarge(p) === tooLarge(worst) && p.size > worst.size)) worst = p;
  }
  return worst;
}
const tooLarge = (p: Patch) => p.c1 - p.c0 + 1 > LIMIT.cols || p.r1 - p.r0 + 1 > LIMIT.rows;

/** Does the line pass through this round rock? (the boulders before the gap: no cane stands in one, but it hides what is behind it) */
function hidden(b: Box3, eye: Eye, dx: number, dy: number, dz: number): boolean {
  const [x, z, r] = [(b.min.x + b.max.x) / 2 - eye.x, (b.min.z + b.max.z) / 2 - eye.z, (b.max.x - b.min.x) / 2];
  const len2 = dx * dx + dz * dz;
  const mid = (x * dx + z * dz) / len2;
  const half2 = (r * r - (x - mid * dx) ** 2 - (z - mid * dz) ** 2) / len2;
  if (half2 <= 0) return false;
  const [s0, s1] = [Math.max(0, mid - Math.sqrt(half2)), Math.min(1, mid + Math.sqrt(half2))];
  if (s0 >= s1) return false;
  const [y0, y1] = [eye.y + s0 * dy, eye.y + s1 * dy];
  return Math.min(y0, y1) < b.max.y && Math.max(y0, y1) > b.min.y;
}

/** what each eye sees of the mouth through these canes and past these boulders; `up0`: the grid's lowest target over the floor */
function look(eyes: Eye[], ground: Heightfield, roots: Float32Array, rocks: Box3[], up0 = MOUTH.up0): View[] {
  const floor = ground.height(MOUTH.x, 648);
  const zEnd = targetZ(MOUTH.cols - 1);
  // (only the canes in the box round all eyes and the mouth can matter: the forest has thousands more)
  const x0 = Math.min(MOUTH.x, ...eyes.map((e) => e.x)) - REACH;
  const x1 = Math.max(MOUTH.x, ...eyes.map((e) => e.x)) + REACH;
  const z0 = Math.min(MOUTH.z0, ...eyes.map((e) => e.z)) - REACH;
  const z1 = Math.max(zEnd, ...eyes.map((e) => e.z)) + REACH;
  const canes = canesOf(rootsWhere(roots, (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1));
  return eyes.map((eye) => {
    const open = new Uint8Array(MOUTH.cols * MOUTH.rows);
    let count = 0;
    for (let c = 0; c < MOUTH.cols; c++) {
      // all lines to one column of targets run over the same line on the plan: its canes and its ground are looked up once
      const dx = MOUTH.x - eye.x;
      const dz = targetZ(c) - eye.z;
      const len2 = dx * dx + dz * dz;
      const near = canes.filter((q) => {
        const s = Math.min(1, Math.max(0, ((q.x - eye.x) * dx + (q.z - eye.z) * dz) / len2));
        return Math.hypot(eye.x + s * dx - q.x, eye.z + s * dz - q.z) <= REACH;
      });
      const n = Math.ceil(Math.sqrt(len2) / 0.25);
      const under = Array.from({ length: n - 1 }, (_, k) => ground.height(eye.x + (dx * (k + 1)) / n, eye.z + (dz * (k + 1)) / n));
      for (let r = 0; r < MOUTH.rows; r++) {
        const dy = floor + up0 + r * MOUTH.step - eye.y;
        if (under.some((g, k) => g > eye.y + (dy * (k + 1)) / n)) continue;
        if (near.some((q) => hits(q, eye, dx, dy, dz)) || rocks.some((b) => hidden(b, eye, dx, dy, dz))) continue;
        open[r * MOUTH.cols + c] = 1;
        count++;
      }
    }
    const patch = worstPatch(open);
    return { eye, share: count / open.length, patch, tooLarge: !!patch && tooLarge(patch) };
  });
}

const breaks = (v: View) => v.share > LIMIT.share || v.tooLarge;
const pct = (share: number) => `${(share * 100).toFixed(1)} %`;
const mean = (views: View[]) => views.reduce((s, v) => s + v.share, 0) / views.length;
const most = (views: View[]) => Math.max(...views.map((v) => v.share));
function told({ eye, share, patch: p }: View): string {
  const at = `${eye.what} (${eye.x.toFixed(1)}, ${eye.y.toFixed(1)}, ${eye.z.toFixed(1)}): ${pct(share)} open`;
  if (!p) return at;
  return `${at}, largest patch z ${targetZ(p.c0).toFixed(1)} … ${targetZ(p.c1).toFixed(1)}, ${targetUp(p.r0).toFixed(1)} … ${targetUp(p.r1).toFixed(1)} m over the floor (${p.size} targets)`;
}

type Scene = { level: Level; ground: Heightfield; rocks: Box3[]; eyes: Eye[]; withRecord: Float32Array; without: Float32Array };
const scenes = new Map<number, Scene>();
/** one level a seed, shared by the rows: the curtain's canes and the forest's own on the same ground */
function sceneOf(seed: number): Scene {
  let s = scenes.get(seed);
  if (!s) {
    const level = switched(true, () => buildJourney(seed));
    const C = cut(level);
    const ground = new Heightfield(C.terrain);
    const rocks = C.solids.filter((q) => q.shape === 'cylinder' && q.tag === 'outcrop' && inCurtain((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2)).map((q) => q.box);
    s = { level, ground, rocks, eyes: eyesOf(C, ground), withRecord: planted(C), without: planted({ ...C, canePatches: undefined }) };
    scenes.set(seed, s);
  }
  return s;
}

describe('the bamboo curtain hides the way into the dugout behind D5', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: the record is there with the switch on, and only then`, () => {
      const off = switched(false, () => buildJourney(seed));
      expect(off.canePatches, 'switched off').toBeUndefined();
      expect('canePatches' in off, 'switched off, the field itself is absent').toBe(false);
      expect(sceneOf(seed).level.canePatches?.filter((q) => q.id === RECORD.id), 'switched on').toEqual([RECORD]);
    }, T);

    it(`seed ${seed}: nothing shows through`, () => {
      const { eyes, ground, rocks, withRecord } = sceneOf(seed);
      const views = look(eyes, ground, withRecord, rocks);
      const notch = look(eyes, ground, withRecord, rocks, ALSO.notch);
      const jumps = look(eyes.filter((e) => e.what !== 'trail' && e.what !== 'chase camera').map((e) => ({ ...e, y: ground.height(e.x, e.z) + ALSO.jump, what: 'jump' })), ground, withRecord, rocks);
      console.log(`DUGOUT VIEW seed ${seed}, only reported: the notch ${ALSO.notch} m up and more, worst ${pct(most(notch))}, mean ${pct(mean(notch))}; in a double jump the mouth, worst ${pct(most(jumps))}, mean ${pct(mean(jumps))}`);
      console.log(`DUGOUT VIEW seed ${seed}: ${views.length} eyes, ${rocks.length} boulders, the worst sees ${pct(most(views))} of the mouth, the mean ${pct(mean(views))}`);
      const bad = views.filter(breaks);
      // (those past a limit first: a small share can still hold one patch too large)
      const worst = [...views].sort((a, b) => Number(breaks(b)) - Number(breaks(a)) || b.share - a.share).slice(0, 10);
      expect(bad.length, `${bad.length} of ${views.length} eyes see the gap; the ten worst:\n${worst.map(told).join('\n')}\n`).toBe(0);
    }, T);

    it(`seed ${seed}: the test can fail: the forest's own canes leak, and without any the mouth is open`, () => {
      const { eyes, ground, rocks, withRecord, without } = sceneOf(seed);
      const thin = look(eyes, ground, without, rocks);
      const leaks = thin.filter(breaks).length;
      // (on the real ground the spur alone hides the mouth from the clearing's west rim: so all eyes are asked, not that rim)
      const bare = look(eyes, ground, rootsWhere(withRecord, (x, z) => !inCurtain(x, z)), []);
      const see = bare.filter(breaks).length;
      console.log(`DUGOUT VIEW seed ${seed}: without the record ${leaks} of ${thin.length} eyes see the gap (worst ${pct(most(thin))}, mean ${pct(mean(thin))}); with no cane in the curtain's box ${see} (worst ${pct(most(bare))}, mean ${pct(mean(bare))})`);
      expect(leaks, 'eyes that see the gap through the forest\'s own canes').toBeGreaterThan(thin.length / 2);
      expect(see, 'eyes that see it with no cane in the box').toBeGreaterThan(bare.length / 2);
      expect(mean(bare), 'the mean share with no cane in the box, against the forest\'s own canes').toBeGreaterThan(mean(thin));
    }, T);

    it(`seed ${seed}: no other cane moves, and every further one stands in the curtain`, () => {
      const { level, withRecord, without } = sceneOf(seed);
      const R = rimOf(level);
      // (he must be able to turn round at the dead end: the trail's end stays as free as its clearing)
      const trail = level.paths!.find((p) => p.id === TRAIL)!.points;
      const half = level.hunts!.find((h) => h.trails.includes(TRAIL))!.trailHalf ?? TRAIL_HALF;
      const offTrail = (x: number, z: number) => Math.min(...trail.slice(1).map((b, i) => segment(x, z, trail[i], b)));
      let nearest = Infinity;
      expect(withRecord.length, 'the record adds canes').toBeGreaterThan(without.length);
      // (by hand: a diff of two lists of thousands of numbers tells nobody anything)
      const moved = without.findIndex((v, i) => !Object.is(v, withRecord[i]));
      const cane = moved - (moved % 4);
      expect(moved, `the first cane that differs is number ${cane / 4}: ${[...without.slice(cane, cane + 4)]} became ${[...withRecord.slice(cane, cane + 4)]}`).toBe(-1);
      const { min, max } = RECORD.box;
      const astray: string[] = [];
      for (let i = without.length; i < withRecord.length; i += 4) {
        const [x, y, z] = withRecord.subarray(i, i + 3);
        const off = offTrail(x, z);
        nearest = Math.min(nearest, off);
        if (!inCurtain(x, z) || y < min.y || y > max.y || inClearing(R, x, z, -1e-4) || off < half - 1e-3) astray.push(`(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
      }
      console.log(`DUGOUT VIEW seed ${seed}: ${(withRecord.length - without.length) / 4} further canes, the nearest ${nearest.toFixed(2)} m from the middle of the trail`);
      expect(astray, 'further canes outside the box, in D5\'s clearing or on the trail').toEqual([]);
    }, T);
  }
});
