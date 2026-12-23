// A PROBE. IT JUDGES NOTHING: it prints a list, and its only expectations are that the search ran and found something to list.
// THE BARE-EARTH FACES the player might climb where he must not. The real player, running at a face of bare ground (terrain, not a
// solid), gets on top of it up to 5.05 m high (measured at 85 degrees); from 5.1 m up he never did. The reach closure lets him onto
// terrain at most 4 m up, so it does not see such a climb. This lists every face 4.5 to 7.0 m high between ground the closure reaches
// and ground it does not, with what lies behind it, so that each can be tried with the real player.
// The three stages, their starts, shut seals and powers are copied from `ascentOrder` (`../ascent/validate.ts`): change them together.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { box3, boxContainsXZ } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { beyondSeal, CLOSURE_OPTS, probesAtSeal, reachClosure, type CNode } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { bodyPasses, POWER_OF_FORT } from '../ascent/validate';

const SEEDS = [1, 2, 3];
/** the faces listed: how high (m), and how far apart in plan the foot and the top may be (m) */
const RISE = { min: 4.5, max: 7.0 };
const ACROSS = 5;
/** a solid's top nearer than this (m) to the straight line from foot to top is a hold: the face is not bare */
const TOP_NEAR = 0.5;
/** the ground between is looked at every so many metres */
const SAMPLE = 0.1;
/** a body's height (m): a solid whose underside is higher than this over the way up does not stand in it */
const BODY = 1.7;
/** touching feet: next to each other on the search's 1 m grid, and at most this much apart in height (m), as in `wayPatches` */
const FOOT_DY = 1.5;
/** a step on the ground behind: at most this much up or down (m) */
const STEP = 0.45;
const ROWS = 60;

type Span = [number, number];
const noSpan = (): Span => [Infinity, -Infinity];
const widen = (s: Span, v: number): void => { s[0] = Math.min(s[0], v); s[1] = Math.max(s[1], v); };
const show = (s: Span): string => `${s[0].toFixed(1)}…${s[1].toFixed(1)}`;
const at = (n: CNode): string => `(${n.x.toFixed(2)}, ${n.y.toFixed(2)}, ${n.z.toFixed(2)})`;
const say = (line: string): void => console.log(`FACE ${line}`);

/** One foot place L and one top place H, as indices of the closure's nodes. */
interface Face { l: number; h: number; rise: number; slope: number }
/** Unreached places joined by walking. `past`: it holds a place past the shut seal's line; `forts`: the forts it comes into. */
interface Ground { n: number; x: Span; y: Span; z: Span; past: boolean; forts: Set<number> }
/** 0: leads past the seal, 1: into a fort, 2: neither */
const rank = (g: { past: boolean; forts: Set<number> }): number => (g.past ? 0 : g.forts.size ? 1 : 2);
interface Row { rise: Span; slope: number; x: Span; z: Span; pairs: number; feet: number; low: Face; /** the lowest face that itself leads to the worst this row leads to */ worst: Face; behind: Ground }

/** The nearest point of a solid's top to (x, z), in plan: a cylinder's is a disc. */
function nearestOn(s: Solid, x: number, z: number): { x: number; z: number; d: number } {
  const b = s.box;
  let px: number, pz: number;
  if (s.shape === 'cylinder') {
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, r = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
    const d = Math.hypot(x - cx, z - cz), t = d > r ? r / d : 1;
    px = cx + (x - cx) * t;
    pz = cz + (z - cz) * t;
  } else {
    px = Math.max(b.min.x, Math.min(b.max.x, x));
    pz = Math.max(b.min.z, Math.min(b.max.z, z));
  }
  return { x: px, z: pz, d: Math.hypot(px - x, pz - z) };
}

/** The steepest ground (degrees) on the plan line from L to H. */
function steepest(ph: PhysicsWorld, L: CNode, H: CNode): number {
  const n = Math.max(1, Math.ceil(Math.hypot(H.x - L.x, H.z - L.z) / SAMPLE));
  let most = 0;
  for (let i = 0; i <= n; i++) most = Math.max(most, ph.terrain.slopeDeg(L.x + ((H.x - L.x) * i) / n, L.z + ((H.z - L.z) * i) / n));
  return most;
}

/** What keeps the way from L to H from being bare earth: a solid's top within TOP_NEAR of the straight line, or a solid standing in the
 *  way. What lies wholly under the ground is neither. */
function notBare(ph: PhysicsWorld, L: CNode, H: CNode): 'top' | 'standing' | null {
  const m = TOP_NEAR;
  const near = ph.querySolids(box3(Math.min(L.x, H.x) - m, -1e4, Math.min(L.z, H.z) - m, Math.max(L.x, H.x) + m, 1e4, Math.max(L.z, H.z) + m));
  if (!near.length) return null;
  const n = Math.max(1, Math.ceil(Math.hypot(H.x - L.x, H.z - L.z) / SAMPLE));
  for (let i = 0; i <= n; i++) {
    const x = L.x + ((H.x - L.x) * i) / n, y = L.y + ((H.y - L.y) * i) / n, z = L.z + ((H.z - L.z) * i) / n;
    const ground = ph.terrain.height(x, z);
    for (const s of near) {
      const p = nearestOn(s, x, z), top = s.box.max.y;
      // (he goes up over the ground, not along the straight line through it: what stands on the ground there is in his way)
      if (p.d < 1e-6 && top > ground + 0.02 && s.box.min.y < Math.max(ground, y) + BODY) return 'standing';
      if (Math.hypot(p.d, top - y) < TOP_NEAR && top > ph.terrain.height(p.x, p.z)) return 'top';
    }
  }
  return null;
}

/** One stage: prints its rows; returns how many rows there are and how many places the search reached. */
function probeStage(level: Level, seed: number, k: number): { rows: number; reached: number } {
  // THE SET-UP, as `ascentOrder` has it: the seals of the bosses already beaten stand open, this one and the later ones are shut; he starts
  // at the spawn or just past the last opened seal, and has the powers of the beaten bosses (only Phase changes the search)
  const sealed = level.forts.filter((f) => f.seal?.length);
  const seals = sealed.slice(k).flatMap((f) => f.seal!);
  const kit = sealed.slice(0, k).map((f) => POWER_OF_FORT[f.id]).filter(Boolean);
  const starts = k === 0 ? [level.spawns.player] : beyondSeal(sealed[k - 1].seal![sealed[k - 1].seal!.length - 1], level).slice(2, 12);
  const B = level.bounds;
  const dom = { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z };
  const was = CLOSURE_OPTS.phase;
  CLOSURE_OPTS.phase = kit.includes('phase') ? 'always' : 'never';
  let cl: ReturnType<typeof reachClosure>;
  try {
    cl = reachClosure(level, dom, starts.map((p) => ({ x: p.x, z: p.z, y: p.y })), seals);
  } finally {
    CLOSURE_OPTS.phase = was;
  }
  // THE SEAL's LINE: its far face, right across the level, on the side the road goes on
  const S = sealed[k].seal![sealed[k].seal!.length - 1];
  const following = sealed[k + 1]?.seal;
  const past = beyondSeal(S, level, following ? following[following.length - 1] : null);
  const c = { x: (S.min.x + S.max.x) / 2, z: (S.min.z + S.max.z) / 2 };
  const d = past.length ? { x: past[Math.min(3, past.length - 1)].x - c.x, z: past[Math.min(3, past.length - 1)].z - c.z } : { x: 0, z: 1 };
  const short = (n: { x: number; z: number }) => (Math.abs(d.x) > Math.abs(d.z) ? (d.x > 0 ? n.x <= S.max.x : n.x >= S.min.x) : d.z > 0 ? n.z <= S.max.z : n.z >= S.min.z);
  // the level with the shut seals standing in it
  const shut = new PhysicsWorld({ ...level, solids: [...level.solids, ...seals.map((box, i): Solid => ({ id: 97000 + i, box, material: 'wood', tag: 'seal' }))] });

  // the places by cell of the search's own 1 m grid
  const { nodes, reached } = cl;
  const nx = Math.ceil(dom.x1 - dom.x0), nz = Math.ceil(dom.z1 - dom.z0);
  const colOf = (n: CNode) => Math.floor(n.x - dom.x0), rowOf = (n: CNode) => Math.floor(n.z - dom.z0);
  const cells: number[][] = Array.from({ length: nx * nz }, () => []);
  nodes.forEach((n, i) => cells[rowOf(n) * nx + colOf(n)].push(i));
  const around = function* (i: number, r: number): Generator<number> {
    const cx = colOf(nodes[i]), cz = rowOf(nodes[i]);
    for (let z = Math.max(0, cz - r); z <= Math.min(nz - 1, cz + r); z++) for (let x = Math.max(0, cx - r); x <= Math.min(nx - 1, cx + r); x++) yield* cells[z * nx + x];
  };

  // THE FACES, by their foot
  const facesOf = new Map<number, Face[]>();
  const dropped = { top: 0, standing: 0 };
  let places = 0, pairs = 0;
  nodes.forEach((L, l) => {
    if (!reached[l]) return;
    places++;
    if (L.solid) return;
    for (const h of around(l, ACROSS)) {
      const H = nodes[h], rise = H.y - L.y;
      if (reached[h] || H.solid || rise < RISE.min || rise > RISE.max || Math.hypot(H.x - L.x, H.z - L.z) > ACROSS) continue;
      const slope = steepest(shut, L, H);
      if (slope <= MAX_WALK_SLOPE_DEG) continue;
      const why = notBare(shut, L, H);
      if (why) { dropped[why]++; continue; }
      const face = { l, h, rise, slope }, list = facesOf.get(l);
      if (list) list.push(face); else facesOf.set(l, [face]);
      pairs++;
    }
  });

  // THE GROUND BEHIND: unreached places joined by steps to a neighbouring place, his body free of every solid on the way. A step goes both
  // ways, so each stretch of ground is walked once and shared by every face that leads to it
  const groundOf = new Int32Array(nodes.length).fill(-1);
  const grounds: Ground[] = [];
  const walk = (from: number): number => {
    if (groundOf[from] >= 0) return groundOf[from];
    const id = grounds.length;
    const g: Ground = { n: 0, x: noSpan(), y: noSpan(), z: noSpan(), past: false, forts: new Set() };
    grounds.push(g);
    groundOf[from] = id;
    const queue = [from];
    while (queue.length) {
      const i = queue.pop()!, u = nodes[i];
      g.n++;
      widen(g.x, u.x); widen(g.y, u.y); widen(g.z, u.z);
      if (!short(u)) g.past = true;
      // (a metre's grace in height: a court's ground may lie a little under its fort's box)
      for (const f of level.forts) if (boxContainsXZ(f.bounds, u.x, u.z) && u.y >= f.bounds.min.y - 1 && u.y <= f.bounds.max.y + 1) g.forts.add(f.id);
      for (const j of around(i, 1)) {
        if (groundOf[j] >= 0 || reached[j] || Math.abs(nodes[j].y - u.y) > STEP || !bodyPasses(shut, u, nodes[j])) continue;
        groundOf[j] = id;
        queue.push(j);
      }
    }
    return id;
  };

  // THE ROWS: faces whose feet touch
  const rows: Row[] = [];
  const seen = new Set<number>();
  for (const first of facesOf.keys()) {
    if (seen.has(first)) continue;
    seen.add(first);
    const feet = [first];
    for (let q = 0; q < feet.length; q++) for (const j of around(feet[q], 1)) if (!seen.has(j) && facesOf.has(j) && Math.abs(nodes[j].y - nodes[feet[q]].y) <= FOOT_DY) (seen.add(j), feet.push(j));
    const faces = feet.flatMap((l) => facesOf.get(l)!);
    const x = noSpan(), z = noSpan(), rise = noSpan();
    for (const l of feet) { widen(x, nodes[l].x); widen(z, nodes[l].z); }
    const behind: Ground = { n: 0, x: noSpan(), y: noSpan(), z: noSpan(), past: false, forts: new Set() };
    const joined = new Set<number>();
    let slope = 0, low = faces[0], worst = faces[0];
    for (const f of faces) {
      widen(rise, f.rise);
      slope = Math.max(slope, f.slope);
      if (f.rise < low.rise) low = f;
      const id = walk(f.h), g = grounds[id];
      const by = rank(g) - rank(grounds[walk(worst.h)]);
      if (by < 0 || (by === 0 && f.rise < worst.rise)) worst = f;
      if (joined.has(id)) continue;
      joined.add(id);
      behind.n += g.n;
      for (const v of g.x) widen(behind.x, v);
      for (const v of g.y) widen(behind.y, v);
      for (const v of g.z) widen(behind.z, v);
      behind.past ||= g.past;
      for (const f2 of g.forts) behind.forts.add(f2);
    }
    rows.push({ rise, slope, x, z, pairs: faces.length, feet: feet.length, low, worst, behind });
  }
  rows.sort((a, b) => rank(a.behind) - rank(b.behind) || b.behind.n - a.behind.n || a.z[0] - b.z[0] || a.x[0] - b.x[0]);

  const stage = `seed ${seed}, tops ${CLOSURE_OPTS.slideTops}, area the whole level, stage ${k + 1} (${k === 0 ? 'the spawn' : `past seal ${k}`} to seal ${k + 1})`;
  say(`${stage}: ${places} of ${nodes.length} places reached, with ${kit.join(' and ') || 'no power'}; ${pairs} bare pairs in ${rows.length} rows; not bare: ${dropped.top} for a solid's top, ${dropped.standing} for a solid in the way`);
  if (!probesAtSeal(S, past)) say(`${stage}: WARNING, the road's points past seal ${k + 1} do not start at it: "past the seal" may be wrong here`);
  // (the ground's own rise is printed too: a place stands at the highest ground under his feet, up to 0.7 m off its middle)
  const pair = (f: Face): string => {
    const L = nodes[f.l], H = nodes[f.h];
    return `${at(L)} → ${at(H)}, up ${f.rise.toFixed(2)} m (the ground itself ${(shut.terrain.height(H.x, H.z) - shut.terrain.height(L.x, L.z)).toFixed(2)} m)`;
  };
  for (const r of rows.slice(0, ROWS)) {
    const g = r.behind;
    const leads = [g.past ? `PAST SEAL ${k + 1}` : '', g.forts.size ? `INTO FORT ${[...g.forts].sort((a, b) => a - b).join(' and ')}` : ''].filter(Boolean).join(' and ') || 'neither past the seal nor into a fort';
    // (the lowest face of a row may lead only to a shelf while another leads on: then that one is named too)
    const other = rank(grounds[groundOf[r.low.h]]) > rank(g) ? `; the lowest that itself leads there ${pair(r.worst)}` : '';
    say(`${stage}: rise ${r.rise[0].toFixed(2)}…${r.rise[1].toFixed(2)} m, steepest ${r.slope.toFixed(0)}°, foot x ${show(r.x)} z ${show(r.z)} (${r.feet} places, ${r.pairs} pairs); lowest ${pair(r.low)}${other}; behind: ${g.n} places, x ${show(g.x)} y ${show(g.y)} z ${show(g.z)}, ${leads}`);
  }
  if (rows.length > ROWS) say(`${stage}: and ${rows.length - ROWS} more rows`);
  return { rows: rows.length, reached: places };
}

describe('a probe: the bare-earth faces 4.5 to 7.0 m high at the edge of what the player reaches', () => {
  for (const seed of SEEDS) for (const slideTops of ['touch', 'stand'] as const)
    it(`seed ${seed}, slide-off tops ${slideTops}: listed for each of the three stages`, () => {
      const level = buildJourney(seed);
      expect(level.forts.filter((f) => f.seal?.length).length).toBe(3);
      const was = CLOSURE_OPTS.slideTops;
      CLOSURE_OPTS.slideTops = slideTops;
      let stages: { rows: number; reached: number }[];
      try { stages = [0, 1, 2].map((k) => probeStage(level, seed, k)); } finally { CLOSURE_OPTS.slideTops = was; }
      // THE CONTROL: the searches ran, and on seed 1 there is something to list
      for (const s of stages) expect(s.reached).toBeGreaterThan(1000);
      if (seed === 1) expect(stages.reduce((n, s) => n + s.rows, 0)).toBeGreaterThan(0);
    }, 7_200_000);
});
