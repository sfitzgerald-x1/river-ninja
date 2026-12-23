// @ts-nocheck
// PROOF ONLY, never merged: does the Bandit King, and does a bandit, follow the player into the moat (src/world/banditMoat.ts), fight there and get out again?
// The second half of `zzMoat.test.ts`: the REAL journey, seeds 1 to 3, every place in WORLD coordinates. Prefix of every line: [moat2]
//   in      the player walks from dry ground into the water and stands there: does WHO come into reach?
//   fight   15 s more: his attacks and his hits
//   out     the player walks out and on for 12 m: does WHO come out after him?
//   pushed  WHO set down in the water, told of a player on the road, and unaware: how long until he is out, and how long he idles
//   trench  the player runs along the south trench, WHO 6 m behind him
// Only the moat itself is asserted. Everything else is printed: SUM lines and GROUND TO CHANGE at the end.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON, hasBanditMoat } from '../../world/banditMoat';
import { BANDIT_KING, MOVE } from '../shared/tuning';
import { BANDIT_AI } from './bandit';
import { KING_AI } from './king';
import { checkBodies, setupReal, spawn } from './kingkit';

const LONG = 14_400_000;
const SEEDS = [1, 2, 3];
const WHOS = ['King', 'bandit'];
/** m/s, the brief's: on dry ground, in water */
const DRY_SPEED = 5, WET_SPEED = 5.1;
const STAND_S = 15, FIGHT_S = 15, AFTER_S = 20, PUSHED_S = 60, WARM_MAX_S = 15;
/** m under the surface from which a body counts as standing in water */
const WET = 0.05;
/** m of height within which he counts as in reach */
const REACH_DY = 1.2;
const IDLE_MOVE = 0.3, IDLE_LIMIT = 5;
const STUCK_MOVE = 0.5, STUCK_S = 3, STUCK_FAR = 4;
const OUT_DRY = 12;
const PLAYER = BODY_SIZE.player;
const BODY = { King: { radius: BANDIT_KING.radius, height: BANDIT_KING.height }, bandit: BODY_SIZE.ninja };
const REACH = { King: KING_AI.flurryStart, bandit: BANDIT_AI.swingStart };
const BANDIT_ID = 9500, BANDIT_GROUP = 950;
/** the real post of the stair-foot watch, on the road */
const ROAD_POST = [-22, -110.3];
const ROAD_FAR = [-2, -108];

const f1 = (n) => n.toFixed(1), f2 = (n) => n.toFixed(2);
const W = (p) => `(${f1(p.x)}, ${f2(p.y)}, ${f1(p.z)})`;
const WXZ = (p) => `(${f1(p.x)}, ${f1(p.z)})`;
const say = (row, text) => console.log(`[moat2] ${row}: ${text}`);
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const err = (e) =>
  String(e?.message ?? e).split('\n')[0] + (e instanceof TypeError || e instanceof ReferenceError ? ` | ${String(e.stack).split('\n').slice(1, 4).map((l) => l.trim()).join(' < ')}` : '');
/** lets the worker answer vitest and send its lines between two pieces of work */
const breathe = () => new Promise((r) => setTimeout(r, 0));
const steps = (s) => Math.round(s / FIXED_DT);
/** z up is north, x up is east */
const compass = (x, z) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][((Math.round(Math.atan2(x, z) / (Math.PI / 4)) % 8) + 8) % 8];

// ------------------------------------------------------------------------------------------------ the ground
/** how far (m) a body with its feet at `p` stands under the surface (0: dry) */
const under = (ph, p) => {
  const q = ph.waterAt(p.x, p.z);
  return q ? Math.max(0, q.surfaceY - p.y) : 0;
};
/** is he still in the moat? His feet under the surface, or his middle over water with his feet close above it: the King is wide enough to stand on both
 *  sides of a narrow strip at once, and that is not out (a bridge or the culvert's fronts, 2.6 m over the water, are) */
const inWater = (ph, p) => {
  const q = ph.waterAt(p.x, p.z);
  return !!q && (q.surfaceY - p.y > WET || (q.depth > WET && p.y - q.surfaceY < 0.6));
};
const CORNERS = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
/** body `b` on the ground at x/z: the highest of the terrain and of the solids' tops not over `from` under his footprint (never a deck over him) */
function feet(ph, x, z, b, from = ph.terrainHeight(x, z) + MOVE.stepHeight) {
  let ground = -Infinity, y = -Infinity;
  for (const [i, j] of CORNERS) {
    ground = Math.max(ground, ph.terrainHeight(x + i * b.radius * 0.9, z + j * b.radius * 0.9));
    const g = ph.groundHeight(x + i * b.radius, z + j * b.radius, from);
    if (g.solid) y = Math.max(y, g.y);
  }
  return { x, z, y: Math.max(ground, y) + 0.001, solid: y > ground + 0.005 };
}
const freeAt = (ph, p, b) => ph.isFree(bodyBox({ pos: { x: p.x, y: p.y + 0.02, z: p.z }, radius: b.radius, height: b.height }));
/** the place itself, or the nearest one round it (within `max` m) with room for the body where `ok` holds; null: none */
function freeSpot(ph, [x, z], b, ok = () => true, max = 4) {
  for (let d = 0; d <= max + 1e-9; d += 0.25)
    for (let k = 0; k < (d ? 24 : 1); k++) {
      const q = feet(ph, x + Math.sin((k * Math.PI) / 12) * d, z + Math.cos((k * Math.PI) / 12) * d, b);
      if (freeAt(ph, q, b) && ok(q)) return { ...q, aside: d };
    }
  return null;
}
const isDry = (ph) => (q) => under(ph, q) <= WET;
/** m from x/z to the nearest water, up to 14 */
function waterDist(ph, q) {
  for (let d = 0; d <= 14; d += 0.5)
    for (let k = 0; k < 32; k++) {
      const x = q.x + Math.sin((k * Math.PI) / 16) * d, z = q.z + Math.cos((k * Math.PI) / 16) * d;
      if ((ph.waterAt(x, z)?.depth ?? 0) > WET) return d;
    }
  return Infinity;
}

// ------------------------------------------------------------------------------------------------ the ways he is carried
const SLOPE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** one short step on foot from `n`, up or down: where he stands then, or null (too steep, no room) */
function onFoot(ph, n, x, z, b) {
  const q = feet(ph, x, z, b, n.y + MOVE.stepHeight + 0.05);
  const d = Math.hypot(x - n.x, z - n.z) * SLOPE + 0.03;
  if (Math.abs(q.y - n.y) > (q.solid || n.solid ? Math.max(d, MOVE.stepHeight + 0.02) : d)) return null;
  return freeAt(ph, q, b) ? q : null;
}
/** the straight line on foot from `a` (with its height) to x/z: where he arrives, or null */
function straight(ph, a, x, z, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(x - a.x, z - a.z) / 0.25));
  let q = a;
  for (let i = 1; i <= n && q; i++) q = onFoot(ph, q, a.x + ((x - a.x) * i) / n, a.z + ((z - a.z) * i) / n, b);
  return q;
}
/** the shortest way on foot over half metres from `a` to the first place where `goal` holds, over places where `may` holds; null: none */
function flood(ph, a, b, goal, may, guess = () => 0) {
  const heap = [], best = new Map([['0,0', 0]]), done = new Set();
  const push = (e) => {
    let i = heap.push(e) - 1;
    while (i > 0 && heap[(i - 1) >> 1].f > e.f) {
      heap[i] = heap[(i - 1) >> 1];
      i = (i - 1) >> 1;
    }
    heap[i] = e;
  };
  const pop = () => {
    const top = heap[0], e = heap.pop();
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++;
        if (heap[c].f >= e.f) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = e;
    }
    return top;
  };
  push({ f: guess(a.x, a.z), g: 0, i: 0, j: 0, q: a, back: null });
  while (heap.length && done.size < 20_000) {
    const e = pop(), k = `${e.i},${e.j}`;
    if (done.has(k)) continue;
    done.add(k);
    if (goal(e.q, e.g)) {
      const out = [];
      for (let n = e; n; n = n.back) out.unshift(n.q);
      return out;
    }
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const i = e.i + di, j = e.j + dj, key = `${i},${j}`;
        const g = e.g + 0.5 * Math.hypot(di, dj);
        if (done.has(key) || g >= (best.get(key) ?? Infinity)) continue;
        const x = a.x + i * 0.5, z = a.z + j * 0.5;
        if (!may(x, z)) continue;
        const q = onFoot(ph, e.q, x, z, b);
        if (!q) continue;
        best.set(key, g);
        push({ f: g + guess(x, z), g, i, j, q, back: e });
      }
  }
  return null;
}
/** the player's way on foot from `start` through the points: straight where he can walk so, else round what is in the way; what he cannot walk is told */
function route(ph, start, points) {
  const pts = [start], faults = [];
  for (const [x, z] of points) {
    const a = pts[pts.length - 1];
    if (Math.hypot(x - a.x, z - a.z) < 0.05) continue;
    const there = straight(ph, a, x, z, PLAYER);
    if (there) {
      pts.push(there);
      continue;
    }
    const x0 = Math.min(a.x, x) - 10, x1 = Math.max(a.x, x) + 10, z0 = Math.min(a.z, z) - 10, z1 = Math.max(a.z, z) + 10;
    const far = (px, pz) => Math.hypot(px - x, pz - z);
    const way = flood(ph, a, PLAYER, (q) => far(q.x, q.z) < 0.4, (px, pz) => px >= x0 && px <= x1 && pz >= z0 && pz <= z1, far);
    if (way) pts.push(...way.slice(1));
    else {
      faults.push(`no way on foot from ${WXZ(a)} to (${x}, ${z}), carried straight`);
      pts.push(feet(ph, x, z, PLAYER));
    }
  }
  return { pts, faults };
}
/** the line through the points */
function lineOf(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distXZ(pts[i - 1], pts[i]));
  const length = cum[cum.length - 1];
  const at = (s0) => {
    const s = Math.max(0, Math.min(length, s0));
    let i = 0;
    while (i < pts.length - 2 && cum[i + 1] < s) i++;
    const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)], l = distXZ(a, b) || 1, t = Math.min(1, (s - cum[i]) / l);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ux: (b.x - a.x) / l, uz: (b.z - a.z) / l };
  };
  return { length, at };
}
/** the way out: ends 12 m after its last water, lengthened over dry ground if it is shorter */
function on12(ph, r) {
  const wetAt = (q) => (ph.waterAt(q.x, q.z)?.depth ?? 0) > WET;
  const half = (pts) => {
    const l = lineOf(pts), n = Math.max(1, Math.ceil(l.length / 0.25));
    return Array.from({ length: n + 1 }, (_, i) => l.at((l.length * i) / n));
  };
  let pts = half(r.pts);
  const lastWet = pts.reduce((m, q, i) => (wetAt(q) ? i : m), -1);
  if (lastWet === pts.length - 1) return { pts: r.pts, faults: [...r.faults, 'the way out ends in the water'] };
  let run = 0, i = lastWet + 1;
  while (i < pts.length - 1 && run < OUT_DRY) run += distXZ(pts[i], pts[++i]);
  if (run >= OUT_DRY - 0.3) return { pts: pts.slice(0, i + 1), faults: r.faults };
  const end = r.pts[r.pts.length - 1];
  const more = flood(ph, end, PLAYER, (_, g) => g >= OUT_DRY - run, (x, z) => !wetAt({ x, z }));
  return more ? { pts: [...r.pts, ...more.slice(1)], faults: r.faults } : { pts: r.pts, faults: [...r.faults, `only ${f1(run)} m of dry ground after the water`] };
}

// ------------------------------------------------------------------------------------------------ the places and the ways to them
/** from the causeway: along the road to the corner, down the west bank */
const TO_WEST = [[-2, -112], [-16, -111], [-30, -110.5], [-35.5, -113], [-36, -126], [-28.2, -129]];
const TO_SOUTH = [[-28.2, -141], [-28.2, -160], [-27.5, -164.3], [-23, -165]];
/** beside the causeway, in the water west of it, toward the ramp at x -19 */
const WEST_ARM = [[-10, -115.5], [-12, -115.2], [-15, -115.1], [-17.8, -115.8]];
const RAMP = [[-19, -111.5], [-31, -110.3]];
const WEST_SIDE = [[-9, -114.3], [-7, -113.5]];
const EAST_SIDE = [[3, -113.4], [5.3, -114]];
const back = (a) => [...a].reverse();
/** `to`: the ways from the start; `outs`: the ways out, [name, points] (a word: that end of the trench, `trenchOut`) */
const PLACES = [
  { name: 'west', at: [-28, -140], from: 'west', king: TO_WEST, bandit: [], outs: [['outer side', [[-36, -140]]]] },
  { name: 'north arm -19', at: [-19, -115.5], from: 'north', king: [[-2, -112], [-16, -111], [-19, -111.5]], bandit: [[-16, -111], [-19, -111.5]], outs: [['outer side', RAMP], ['causeway', [...back(WEST_ARM), ...WEST_SIDE, [-2, -113], [10, -110.5]]]] },
  // (the eastern arm has no way up of its own on its outer side: its outer way is the causeway's side and the road eastward)
  { name: 'north arm 12', at: [12, -115], from: 'north', king: [[-2, -113.3], ...EAST_SIDE, [6.3, -115.4], [8, -115.2]], bandit: [[-2, -113.3], ...EAST_SIDE, [6.3, -115.4], [8, -115.2]], outs: [['outer side', [[8, -115.2], [6.3, -115.4], ...back(EAST_SIDE), [4, -111], [15, -110]]], ['causeway', [[8, -115.2], [6.3, -115.4], ...back(EAST_SIDE), [-2, -113], [-14, -110.5]]]] },
  { name: 'causeway -9', at: [-9, -115.5], from: 'north', king: [[-2, -113.3], ...back(WEST_SIDE)], bandit: [[-2, -113.3], ...back(WEST_SIDE)], outs: [['outer side', [...WEST_ARM, [-19, -115], ...RAMP]], ['causeway', [...WEST_SIDE, [-2, -113], [10, -110.5]]]] },
  { name: 'causeway 5', at: [5, -115.5], from: 'north', king: [[-2, -113.3], ...EAST_SIDE], bandit: [[-2, -113.3], ...EAST_SIDE], outs: [['outer side', [...back(EAST_SIDE), [4, -111], [15, -110]]], ['causeway', [...back(EAST_SIDE), [-2, -113], [-14, -110.5]]]] },
  { name: 'south trench -10', at: [-10, -165], from: 'west', king: [...TO_WEST, ...TO_SOUTH], bandit: TO_SOUTH, outs: [['west end', 'west']] },
  { name: 'south trench 0', at: [0, -165], from: 'west', king: [...TO_WEST, ...TO_SOUTH], bandit: TO_SOUTH, outs: [['east end', 'east']] },
  // the resting place in the middle of the wider south arm (rest: x -12 to -8, z -172): dry, rock behind it and on both sides, no way on
  { name: 'south rest', dry: true, at: [-10, -171.5], from: 'west', king: [...TO_WEST, ...TO_SOUTH, [-12, -166], [-10, -168]], bandit: [...TO_SOUTH, [-12, -166], [-10, -168]], outs: [['west end', [[-10, -168], [-14, -166], [-23, -165], [-26.5, -164.8], [-28.2, -162], [-34, -160]]]] },
  // the dry, sloping strip about 1.1 m wide west of it, rock behind: is the player safe there? (World Terrain) Enough if WHO reaches him from the water
  { name: 'south strip', dry: true, at: [-20, -169.7], from: 'west', king: [...TO_WEST, ...TO_SOUTH, [-20, -166.5]], bandit: [...TO_SOUTH, [-20, -166.5]], outs: [['west end', [[-20, -166.5], [-23, -165], [-26.5, -164.8], [-28.2, -162], [-34, -160]]]] },
  // the mouth in the south-east, over the shallow gravel (World Terrain, b159ae48): in the water, the bank swings back in a curve behind it
  { name: 'mouth gravel', at: [20, -167], from: 'west', king: [...TO_WEST, ...TO_SOUTH, [0, -165], [10, -166]], bandit: [...TO_SOUTH, [0, -165], [10, -166]], outs: [['east end', 'east']] },
  // the edge of the old pool in the north-east (World Terrain, b596af62): the bed runs down from 0.7 to 1.14 m at (14, -112.25), past what they wade; the player stands in the pool
  { name: 'old pool', at: [14, -110], from: 'north', king: [[-2, -113.3], ...EAST_SIDE, [6.3, -115.4], [8, -115.2], [10, -115], [13.5, -113.5]], bandit: [[-2, -113.3], ...EAST_SIDE, [6.3, -115.4], [8, -115.2], [10, -115], [13.5, -113.5]], outs: [['back by the arm', [[13.5, -113.5], [10, -115], [8, -115.2], [6.3, -115.4], ...back(EAST_SIDE), [4, -111], [15, -110]]]] },
  // … and just before the edge, where he still wades
  { name: 'old pool, its edge', at: [13, -113.5], from: 'north', king: [[-2, -113.3], ...EAST_SIDE, [6.3, -115.4], [8, -115.2], [10, -115]], bandit: [[-2, -113.3], ...EAST_SIDE, [6.3, -115.4], [8, -115.2], [10, -115]], outs: [['back by the arm', [[10, -115], [8, -115.2], [6.3, -115.4], ...back(EAST_SIDE), [4, -111], [15, -110]]]] },
];
const WEST_END = [[-23, -165], [-26.5, -164.8], [-28.2, -162], [-34, -160]];
/** the way out of the south trench by an end */
function trenchOut(ph, start, end) {
  if (end === 'west') return route(ph, start, WEST_END);
  // from x 8 on he walks up somewhere: the nearest dry place south of the water there; never by the narrow ledge under the rock
  const way = flood(ph, start, PLAYER, (q) => q.x >= 8.5 && q.z < -167 && under(ph, q) <= WET, (x, z) => x >= start.x - 2 && x <= 24 && z >= -180 && z <= -162 && !(z < -166.6 && x < 8));
  return way ? { pts: way, faults: [] } : { pts: [start, feet(ph, 8, -165, PLAYER), feet(ph, 10, -168, PLAYER)], faults: ['no way on foot up at the east end, carried straight to (10, -168)'] };
}

// ------------------------------------------------------------------------------------------------ the levels
const bases = new Map();
/** one seed's journey with the moat, built once. Its enemies are taken out and kept beside it. Every scene plays in a structuredClone: the level is plain
 *  data (`fortBenchLevel` clones the same journey), and what the world keeps beside a level by its identity is read by nobody in a fight. */
function base(seed) {
  let B = bases.get(seed);
  if (B) {
    if (B.error) throw B.error;
    return B;
  }
  const was = BANDIT_MOAT_ON.on;
  BANDIT_MOAT_ON.on = true;
  try {
    const level = buildJourney(seed);
    const all = level.spawns.enemies, king = all.find((e) => e.boss === 'banditKing');
    if (!king) throw new Error('no King in this journey');
    // (as on the bench: his group and his fort's archers; the watch on the stairs carries the fort's id too, but is no part of his fight)
    const spawns = structuredClone(all.filter((e) => e.groupId === king.groupId || (e.fortId === king.fortId && e.class === 'archer')));
    level.spawns.enemies = [];
    B = { seed, level, spawns, ph: new PhysicsWorld(level), geo: new Map() };
  } catch (error) {
    B = { error };
  } finally {
    BANDIT_MOAT_ON.on = was;
  }
  bases.set(seed, B);
  if (B.error) throw B.error;
  return B;
}
const once = (B, key, make) => {
  if (!B.geo.has(key)) B.geo.set(key, make());
  return B.geo.get(key);
};
/** the nearest free place where he stands IN the water: a body stands on the highest ground under its corners, and the King (1.6 m wide) stands dry in a
 *  strip 2.3 m wide. 0.2 m under at least; if there is none, just wet */
const wetSpot = (B, at, b) => freeSpot(B.ph, at, b, (q) => under(B.ph, q) > 0.2) ?? freeSpot(B.ph, at, b, (q) => under(B.ph, q) > WET);

/** where both start and the player's way to the place */
function inPlan(B, who, place) {
  return once(B, `in ${who} ${place.name}`, () => {
    const ph = B.ph, b = BODY[who], notes = [];
    const spot = place.dry ? feet(B.ph, place.at[0], place.at[1], PLAYER) : wetSpot(B, place.at, PLAYER);
    if (!spot) throw new Error(`no free place in the water within 4 m of (${place.at})`);
    // the King: his court before the north breach. The bandit: the road before the causeway, the one stretch of road 6 m and more from the water; or the west bank
    const wants = who === 'King' ? [[-2, -124]] : place.from === 'north' ? [[-2, -110], [-2, -109]] : [[-39, -140], [-39, -134], [-38.5, -128], [-38, -119.5]];
    const range = (q) => isDry(ph)(q) && waterDist(ph, q) >= 6 && waterDist(ph, q) <= 10;
    let start = null, way = null, spare = null;
    for (const want of wants) {
      const s = freeSpot(ph, want, PLAYER, range, 2);
      if (!s) continue;
      const r = route(ph, s, [...place[who === 'King' ? 'king' : 'bandit'], [spot.x, spot.z]]);
      spare ??= { s, r };
      if (r.faults.length) continue;
      start = s;
      way = r;
      break;
    }
    if (!start && spare) {
      start = spare.s;
      way = spare.r;
    }
    if (!start) {
      start = freeSpot(ph, wants[wants.length - 1], PLAYER, isDry(ph)) ?? feet(ph, ...wants[wants.length - 1], PLAYER);
      way = route(ph, start, [...place[who === 'King' ? 'king' : 'bandit'], [spot.x, spot.z]]);
      notes.push('THE START IS NOT 6 TO 10 M FROM THE WATER');
    }
    // WHO about 8 m behind him: straight behind, else the nearest direction from which he can walk straight to him
    const ahead = lineOf(way.pts).at(5), fwd = Math.atan2(ahead.x - start.x, ahead.z - start.z);
    let his = null;
    for (const d of [8, 7, 9])
      for (const a of [0, 20, -20, 40, -40, 60, -60, 90, -90, 120, -120]) {
        if (his) break;
        const y = fwd + Math.PI + (a * Math.PI) / 180;
        const q = feet(ph, start.x + Math.sin(y) * d, start.z + Math.cos(y) * d, b);
        if (freeAt(ph, q, b) && isDry(ph)(q) && straight(ph, q, start.x, start.z, b)) his = q;
      }
    if (!his) {
      const y = fwd + Math.PI;
      his = freeSpot(ph, [start.x + Math.sin(y) * 8, start.z + Math.cos(y) * 8], b, isDry(ph));
      notes.push('NO PLACE 7 TO 9 M BEHIND FROM WHICH HE WALKS STRAIGHT TO THE PLAYER');
    }
    if (!his) throw new Error(`no dry, free start for him near ${WXZ(start)}`);
    const text = `start: player ${W(start)}, ${f1(waterDist(ph, start))} m from the water; ${who} ${W(his)}, ${f1(distXZ(his, start))} m from him; way ${f1(lineOf(way.pts).length)} m to ${W(spot)}${spot.aside ? `, ${f2(spot.aside)} m aside` : ''}${[...notes, ...way.faults].map((n) => ` | ${n}`).join('')}`;
    return { spot, start, way: way.pts, his, text };
  });
}
function outPlan(B, place, start, [name, points]) {
  return once(B, `out ${place.name} ${name}`, () => on12(B.ph, typeof points === 'string' ? trenchOut(B.ph, start, points) : route(B.ph, start, points)));
}

// ------------------------------------------------------------------------------------------------ what is measured on a body
/** every stay of 3 s and more within 0.5 m, wanting to move, more than 4 m from the player: once each */
const grounds = [];
class Stuck {
  from = null;
  since = 0;
  idle = 0;
  told = false;
  sum = { x: 0, z: 0 };
  last = null;
  best = { s: 0 };
  update(ph, a, p, t, note) {
    const wish = a.wish ?? { x: 0, z: 0 };
    const wishes = Math.hypot(wish.x, wish.z) > 0.05;
    this.idle = wishes || Math.hypot(a.vel.x, a.vel.z) > 0.05 ? 0 : this.idle + FIXED_DT;
    // (a wish of nothing for a moment, between two routes, does not end it)
    if (!a.alive() || distXZ(a.pos, p.pos) <= STUCK_FAR || this.idle > 0.25) {
      this.from = null;
      return;
    }
    if (!this.from || distXZ(this.from, a.pos) >= STUCK_MOVE) {
      this.from = { ...a.pos };
      this.since = t;
      this.told = false;
      this.sum = { x: 0, z: 0 };
      this.last = null;
    }
    if (wishes) {
      const l = Math.hypot(wish.x, wish.z);
      this.last = { x: wish.x / l, z: wish.z / l };
      this.sum.x += this.last.x;
      this.sum.z += this.last.z;
    }
    const s = t - this.since;
    if (s > this.best.s) this.best = { s, at: { ...a.pos }, t };
    if (s < STUCK_S || this.told || !this.last) return;
    this.told = true;
    // the direction he wanted: the middle of his wishes; where they cancelled out (to and fro), the last one
    const l = Math.hypot(this.sum.x, this.sum.z);
    const u = l > 20 ? { x: this.sum.x / l, z: this.sum.z / l } : this.last;
    grounds.push({ ...note, at: { ...a.pos }, u, rise: [0.5, 1, 1.5].map((d) => ph.terrainHeight(a.pos.x + u.x * d, a.pos.z + u.z * d) - a.pos.y), wet: inWater(ph, a.pos) });
  }
}
const stuckText = (b) => (b.s > 0 ? `${f1(b.s)} s until ${f1(b.t)} s at ${W(b.at)}` : '0 s');
/** the longest time a body moved less than 0.3 m while it was in the water */
class Idle {
  from = null;
  since = 0;
  best = { s: 0 };
  update(ph, a, t) {
    if (!inWater(ph, a.pos)) {
      this.from = null;
      return;
    }
    if (!this.from || distXZ(this.from, a.pos) >= IDLE_MOVE) {
      this.from = { ...a.pos };
      this.since = t;
    }
    if (t - this.since > this.best.s) this.best = { s: t - this.since, at: { ...a.pos }, t };
  }
}

// ------------------------------------------------------------------------------------------------ one world
/** WHO in a fresh copy of the level, the player far off at the journey's start; `post`: where the bandit belongs */
function world(B, who, post, note) {
  const lv = structuredClone(B.level), far = { ...lv.spawns.player };
  const spawns = who === 'King' ? structuredClone(B.spawns) : [spawn(BANDIT_ID, { x: post.x, y: post.y, z: post.z }, 0, { groupId: BANDIT_GROUP })];
  const w = setupReal(spawns, { ...far }, lv, 0, { henchmen: true, check: false });
  const ph = w.sim.physics, p = w.player;
  const a = who === 'King' ? w.king() : w.enemies[0];
  if (!a) throw new Error(`no ${who} in the level`);
  // THE CARRIED PLAYER: the real one, put on his place before and after his own update, so that whoever acts after him sees him exactly there
  const put = { pos: { ...far }, ground: far.y, vx: 0, vz: 0, yaw: 0 };
  const real = p.update.bind(p);
  const pin = () => {
    Object.assign(p.pos, put.pos);
    Object.assign(p.vel, { x: put.vx, y: 0, z: put.vz });
  };
  p.update = (ctx) => {
    p.health.hp = p.health.max;
    pin();
    real(ctx);
    pin();
  };
  const men = new Set(), stuck = new Map(), idle = new Idle();
  const S = { w, ph, p, a, put, who, track: [], states: {}, no: 0, inside: null, insideN: 0, count: null, stuck, idle, watch: false, reached: false, n: 0 };
  S.fresh = () => (S.count = { attacks: {}, hits: 0, kinds: {}, men: 0, others: 0 });
  S.fresh();
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== p.id) return;
    if (e.attackerId === a.id) {
      S.count.hits++;
      S.count.kinds[e.kind] = (S.count.kinds[e.kind] ?? 0) + 1;
    } else if (men.has(e.attackerId)) S.count.men++;
    else S.count.others++;
  });
  w.sim.events.on('enemyTelegraph', (e) => {
    // (a flurry's second and third cut are told as well: they are no attacks of their own)
    if (e.enemyId !== a.id || (who === 'King' && a.currentState() === 'retell')) return;
    S.count.attacks[e.kind] = (S.count.attacks[e.kind] ?? 0) + 1;
  });
  S.doing = () => {
    if (who === 'King') return a.currentState();
    const d = a.debug();
    return `${d.awareness}/${d.action}${d.holding ? '/holding' : ''}`;
  };
  S.reach = () => a.alive() && distXZ(a.pos, p.pos) <= REACH[who] && Math.abs(a.pos.y - p.pos.y) <= REACH_DY;
  S.men = () => (who === 'King' ? a.henchmenList() : []);
  S.step = () => {
    w.step(scriptedInput([], [], [], put.yaw));
    for (const m of S.men()) men.add(m.id);
    const t = w.sim.time;
    if (S.watch) {
      for (const q of [a, ...S.men()]) {
        if (!stuck.has(q.id)) stuck.set(q.id, new Stuck());
        stuck.get(q.id).update(ph, q, p, t, { ...note, body: q === a ? who : "King's man" });
      }
      idle.update(ph, a, t);
      const d = S.doing();
      S.states[d] = (S.states[d] ?? 0) + FIXED_DT;
      if (who === 'King' && a.cannotReach()) S.no += FIXED_DT;
      if (S.n % 120 === 0) S.track.push(`${f1(t - S.t0)} s ${W(a.pos)}${inWater(ph, a.pos) ? ' wet' : ''} ${d}`);
      S.n++;
    }
    if (++S.all % 30 === 0)
      try {
        checkBodies(w.sim);
      } catch (e) {
        S.insideN++;
        S.inside ??= `${f1(t)} s ${err(e)}`;
      }
  };
  S.all = 0;
  /** begins to measure */
  S.start = () => {
    S.watch = true;
    S.t0 = w.sim.time;
  };
  S.part = () => {
    S.track = [];
    S.states = {};
    S.no = 0;
    S.n = 0;
    S.t0 = w.sim.time;
  };
  /** the player set down at a place */
  S.stand = (q) => {
    const g = feet(ph, q.x, q.z, PLAYER, q.y + 0.1), water = ph.waterAt(q.x, q.z);
    put.ground = g.y;
    put.pos = { x: q.x, y: water && water.surfaceY - g.y > MOVE.shallowDepth ? water.surfaceY - MOVE.swimFloat : g.y, z: q.z };
    put.vx = put.vz = 0;
  };
  /** the player carried along a line, `each` after every step (true: stop); his speed is the one of the ground he is on */
  S.walk = (pts, each = () => false) => {
    const line = lineOf(pts);
    for (let s = 0; s < line.length - 1e-6; ) {
      const v = under(ph, { ...put.pos, y: put.ground }) > WET ? WET_SPEED : DRY_SPEED;
      s = Math.min(line.length, s + v * FIXED_DT);
      const n = line.at(s);
      S.stand({ x: n.x, y: put.ground + MOVE.stepHeight, z: n.z });
      Object.assign(put, { vx: n.ux * v, vz: n.uz * v, yaw: Math.atan2(n.ux, n.uz) });
      S.step();
      if (each()) break;
    }
    put.vx = put.vz = 0;
  };
  /** WHO set down at a place, facing `at` */
  S.set = (q, at) => {
    Object.assign(a.pos, { x: q.x, y: q.y, z: q.z });
    Object.assign(a.vel, { x: 0, y: 0, z: 0 });
    a.yaw = a.wantYaw = Math.atan2(at.x - q.x, at.z - q.z);
  };
  S.tell = () => a.notice(w.ctx(), { ...p.pos }, 'boss');
  // the King's grids are warm when the player comes, as in the game; a bandit gets his first steps
  if (who === 'King') while (w.sim.time < WARM_MAX_S && !a.warmed) S.step();
  else for (let i = 0; i < 30; i++) S.step();
  S.warm = who === 'King' && !a.warmed ? ' | HIS GRIDS ARE NOT WARM' : '';
  return S;
}
const list = (o, unit = '') => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${unit ? f1(v) + unit : v}`).join(', ') || 'none';
const endText = (S) => `ends at ${W(S.a.pos)}, ${f1(distXZ(S.a.pos, S.p.pos))} m from the player, ${f2(under(S.ph, S.a.pos))} m under water, ${S.a.alive() ? S.doing() : 'DEAD'}${S.who === 'King' ? `, unreachable ${f1(S.no)} s` : ''}`;
const menText = (S) => (S.who === 'King' ? ` | men: ${S.men().filter((m) => m.alive()).map((m) => `${WXZ(m.pos)} ${f1(distXZ(m.pos, S.p.pos))} m off`).join('; ') || 'none'}` : '');
const insideText = (S) => (S.inside ? ` | bodies inside something in ${S.insideN} looks, first ${S.inside}` : '');
const lost = (S) => (S ? ` at ${f1(S.w.sim.time)} s, ${S.who} at ${W(S.a.pos)}, the player at ${W(S.p.pos)}` : '');

// ------------------------------------------------------------------------------------------------ the scenes
/** what the sums are made of: { who, scene, place, seed, ok, t, … } */
const rows = [];
const fail = (tag, base, scene, e, S) => {
  rows.push({ ...base, scene, ok: false, error: true });
  say(scene, `${tag}: ERROR${lost(S)}: ${err(e)}`);
};

/** scenes 1 to 3 at a place, once for each way out; the first two are the same in each run and told once */
function follow(B, who, place) {
  place.outs.forEach((out, k) => {
    const tag = `seed ${B.seed} ${who} ${place.name}`, mark = { who, place: place.name, seed: B.seed };
    let S = null, plan = null, scene = 'in';
    const note = { ...mark, scene: 'in' };
    try {
      plan = inPlan(B, who, place);
      S = world(B, who, plan.his, note);
      const { ph, a, p } = S;
      S.stand(plan.start);
      S.set(plan.his, plan.start);
      S.step();
      S.tell();
      // (what the first run told already must not count twice in GROUND TO CHANGE)
      const had = grounds.length;
      S.start();
      let near = Infinity;
      S.walk(plan.way, () => void (near = Math.min(near, distXZ(a.pos, p.pos))));
      const arrived = S.w.sim.time;
      let reached = S.reach() ? 0 : null;
      for (let i = 0; i < steps(STAND_S) && reached === null; i++) {
        S.step();
        if (S.reach()) reached = S.w.sim.time - arrived;
      }
      const inTrack = S.track.join(' > ');
      if (!k) {
        rows.push({ ...mark, scene: 'in', ok: reached !== null, t: reached });
        say('in', `${tag}: ${reached === null ? `NEVER in reach in ${STAND_S} s` : `in reach ${f1(reached)} s after the player stood there`} (walk ${f1(arrived - S.t0)} s, nearest on it ${f1(near)} m) | ${plan.text} | ${endText(S)}${menText(S)} | did ${list(S.states, ' s')} | track ${inTrack}${S.warm}`);
      }

      scene = note.scene = 'fight';
      S.part();
      S.fresh();
      let close = 0;
      for (let i = 0; i < steps(FIGHT_S); i++) {
        S.step();
        if (S.reach()) close += FIXED_DT;
      }
      const c = S.count, attacks = Object.values(c.attacks).reduce((s, v) => s + v, 0);
      if (!k) {
        rows.push({ ...mark, scene: 'fight', ok: c.hits > 0, attacks, hits: c.hits });
        say('fight', `${tag}: ${attacks} attacks (${list(c.attacks)}), ${c.hits} hits of his (${list(c.kinds)})${who === 'King' ? `, his men's ${c.men}, others' ${c.others}` : ''} in ${FIGHT_S} s, in reach ${f1(close)} s | the player ${f2(under(ph, p.pos))} m under water at ${W(p.pos)} | ${endText(S)} | did ${list(S.states, ' s')}`);
      } else grounds.length = had;

      scene = note.scene = 'out';
      S.part();
      S.fresh();
      const way = outPlan(B, place, plan.spot, out), from = W(a.pos), wetFirst = inWater(ph, a.pos);
      let playerOut = null, leftAt = null, left = null, wet = wetFirst, wasWet = wetFirst, again = null;
      const see = () => {
        const t = S.w.sim.time - S.t0;
        if (under(ph, { ...p.pos, y: S.put.ground }) > WET) playerOut = null;
        else playerOut ??= t;
        const now = inWater(ph, a.pos);
        if (now) {
          wasWet = true;
          left = null;
        } else if (wet) {
          left = t;
          leftAt = { ...a.pos };
        }
        wet = now;
        if (again === null && playerOut !== null && !now && S.reach()) again = t;
        return false;
      };
      S.walk(way.pts, see);
      const stop = S.w.sim.time - S.t0;
      for (let i = 0; i < steps(AFTER_S) && again === null; i++) {
        S.step();
        see();
      }
      const since = playerOut ?? 0;
      rows.push({ ...mark, scene: `out, ${out[0]}`, ok: again !== null, t: again === null ? null : Math.max(0, again - since) });
      const longest = S.stuck.get(a.id)?.best ?? { s: 0 };
      say(
        'out',
        `${tag}, ${out[0]}: ${again === null ? `NEVER in reach again within ${AFTER_S} s after the player stopped` : `in reach again on dry ground ${f1(again - since)} s after the player left the water`} | he ${!wasWet ? 'was never in the water' : left === null ? 'is STILL IN THE WATER' : `left the water at ${W(leftAt)}, ${f1(left - since)} s after the player`} (from ${from}) | the player's way ${f1(stop)} s to ${W(p.pos)}${way.faults.map((n) => ` | ${n}`).join('')} | ${endText(S)}${menText(S)} | longest stuck in the whole run ${stuckText(longest)} | track ${S.track.join(' > ')}${insideText(S)}`,
      );
    } catch (e) {
      // (what comes after the fault was not played either: it counts as an error in the sums)
      const names = ['in', 'fight', 'out'];
      for (const n of names.slice(names.indexOf(scene))) {
        if (n !== 'out' && k) continue;
        if (n === scene) fail(`${tag}, ${out[0]}`, mark, n === 'out' ? `out, ${out[0]}` : n, e, S);
        else rows.push({ ...mark, scene: n === 'out' ? `out, ${out[0]}` : n, ok: false, error: true });
      }
      if (scene !== 'out' && k) say(scene, `${tag}, ${out[0]} (second run): ERROR${lost(S)}: ${err(e)}`);
    }
  });
}

/** scene 4: set down in the water, told of the player on the road, or unaware */
function pushed(B, who, place, told) {
  const scene = told ? 'pushed, told' : 'pushed, unaware', tag = `seed ${B.seed} ${who} ${place.name}`, mark = { who, place: place.name, seed: B.seed };
  let S = null;
  try {
    const spot = once(B, `wet ${who} ${place.name}`, () => wetSpot(B, place.at, BODY[who]));
    if (!spot) throw new Error(`no free place in the water within 4 m of (${place.at}) for him`);
    const post = once(B, 'post', () => freeSpot(B.ph, ROAD_POST, BODY.bandit, isDry(B.ph)));
    S = world(B, who, post, { ...mark, scene });
    const { ph, a, p } = S;
    let road = null;
    if (told) {
      road = once(B, 'road', () => freeSpot(B.ph, ROAD_FAR, PLAYER, isDry(B.ph)));
      S.stand(road);
    }
    const home = who === 'King' ? { x: 4, z: -134 } : post;
    S.set(spot, road ?? home);
    S.step();
    if (told) S.tell();
    S.start();
    let dry = 0, out = null, at = null;
    for (let i = 0; i < steps(PUSHED_S) && dry < 1 - 1e-9; i++) {
      // (told of: a bandit who does not see him hears where he is twice a second; the King knows)
      if (told && who === 'bandit' && i % 30 === 0 && !a.seen) S.tell();
      S.step();
      if (inWater(ph, a.pos)) {
        dry = 0;
        out = null;
        continue;
      }
      if (out === null) {
        out = S.w.sim.time - S.t0;
        at = { ...a.pos };
      }
      dry += FIXED_DT;
    }
    const ok = dry >= 1 - 1e-6, idle = S.idle.best, long = S.stuck.get(a.id)?.best ?? { s: 0 };
    rows.push({ ...mark, scene, ok, t: ok ? out : null, idle: idle.s });
    say(
      scene,
      `${tag}: ${ok ? `out after ${f1(out)} s at ${W(at)}` : `NOT OUT in ${PUSHED_S} s`} | IDLE in the water at most ${f1(idle.s)} s${idle.at ? ` at ${W(idle.at)}` : ''}${idle.s > IDLE_LIMIT ? ` OVER ${IDLE_LIMIT} S` : ''} | stuck at most ${stuckText(long)} | set down at ${W(spot)}${spot.aside ? `, ${f2(spot.aside)} m aside` : ''}, ${f2(under(B.ph, spot))} m under water${told ? `, the player at ${W(p.pos)}` : `, home at ${WXZ(home)}`} | ${endText(S)} | did ${list(S.states, ' s')} | track ${S.track.join(' > ')}${S.warm}${insideText(S)}`,
    );
  } catch (e) {
    fail(tag, mark, scene, e, S);
  }
}

/** scene 5: along the south trench and out at its west end */
function trench(B, who) {
  const scene = 'trench', tag = `seed ${B.seed} ${who}`, mark = { who, place: 'south trench', seed: B.seed };
  let S = null;
  try {
    const plan = once(B, `trench ${who}`, () => {
      const start = wetSpot(B, [4, -165], PLAYER), his = wetSpot(B, [10, -165], BODY[who]);
      if (!start || !his) throw new Error('no free start in the trench');
      const way = on12(B.ph, route(B.ph, start, [[-10, -165], ...WEST_END]));
      return { start, his, way };
    });
    const post = once(B, 'post', () => freeSpot(B.ph, ROAD_POST, BODY.bandit, isDry(B.ph)));
    S = world(B, who, post, { ...mark, scene });
    const { ph, a, p } = S;
    S.stand(plan.start);
    S.set(plan.his, plan.start);
    S.step();
    S.tell();
    S.start();
    let wet = true, left = null, leftAt = null, playerOut = null, again = null, farthest = 0;
    const see = () => {
      const t = S.w.sim.time - S.t0, now = inWater(ph, a.pos);
      if (under(ph, { ...p.pos, y: S.put.ground }) > WET) playerOut = null;
      else playerOut ??= t;
      if (now) left = null;
      else if (wet) {
        left = t;
        leftAt = { ...a.pos };
      }
      wet = now;
      farthest = Math.max(farthest, distXZ(a.pos, p.pos));
      if (again === null && playerOut !== null && !now && S.reach()) again = t;
      return false;
    };
    S.walk(plan.way.pts, see);
    for (let i = 0; i < steps(AFTER_S) && again === null; i++) {
      S.step();
      see();
    }
    const long = S.stuck.get(a.id)?.best ?? { s: 0 }, since = playerOut ?? 0;
    rows.push({ ...mark, scene, ok: again !== null, t: again === null ? null : Math.max(0, again - since), idle: S.idle.best.s });
    say(
      scene,
      `${tag}: ${again === null ? `NEVER in reach on dry ground within ${AFTER_S} s after the player stopped` : `in reach on dry ground ${f1(again - since)} s after the player left the water`} | he ${left === null ? 'is STILL IN THE WATER' : `left the water at ${W(leftAt)}, ${f1(left - since)} s after the player`} | farthest behind ${f1(farthest)} m | LONGEST STUCK ${stuckText(long)}, idle in the water ${f1(S.idle.best.s)} s | start: player ${W(plan.start)}, he ${W(plan.his)}${plan.way.faults.map((n) => ` | ${n}`).join('')} | ${endText(S)}${menText(S)} | did ${list(S.states, ' s')} | track ${S.track.join(' > ')}${S.warm}${insideText(S)}`,
    );
  } catch (e) {
    fail(tag, mark, scene, e, S);
  }
}

// ------------------------------------------------------------------------------------------------ the run
describe('the moat round the Bandit King: into it, in it, out of it (proof)', () => {
  it('the moat is there, dug and filled, in every seed', { timeout: LONG }, async () => {
    const wrong = [];
    for (const seed of SEEDS) {
      try {
        const { level, ph, spawns } = base(seed);
        // (x to 14 only: the river in the east is there without the moat)
        let wet = 0, all = 0, deepest = 0;
        for (let x = -34; x <= 14; x++)
          for (let z = -170; z <= -112; z++) {
            const d = ph.waterAt(x, z)?.depth ?? 0;
            all++;
            if (d > WET) wet++;
            deepest = Math.max(deepest, d);
          }
        const seg = (r) => Math.max(0, r.points.length - 1), still = level.rivers.filter((r) => r.flow === 0);
        const dryPlaces = PLACES.filter((q) => !((ph.waterAt(...q.at)?.depth ?? 0) > WET)).map((q) => q.name);
        const dug = hasBanditMoat(level.terrain);
        say('check', `seed ${seed}: dug ${dug} | ${wet} of ${all} points (each metre, x -34 to 14, z -170 to -112) in water, deepest ${f2(deepest)} m | rivers ${level.rivers.length}, segments ${level.rivers.reduce((s, r) => s + seg(r), 0)}, of them still water ${still.length} with ${still.reduce((s, r) => s + seg(r), 0)} | places without water at their exact point: ${dryPlaces.join(', ') || 'none'} | the King's spawns ${spawns.map((e) => `${e.id} ${e.boss ?? e.class}`).join(', ')}`);
        say('pool', `seed ${seed}: depth ${[[10, -115], [12, -114.5], [13, -113.5], [13.5, -113], [14, -112.25], [14.5, -112], [14, -111], [14, -110], [15, -110], [17, -110]].map(([x, z]) => `(${x}, ${z}) ${f2(ph.waterAt(x, z)?.depth ?? 0)}`).join(', ')} m`);
        if (!dug || !wet) wrong.push(`seed ${seed}: dug ${dug}, ${wet} points in water`);
      } catch (e) {
        wrong.push(`seed ${seed}: ${err(e)}`);
        say('check', `seed ${seed}: ERROR ${err(e)}`);
      }
      await breathe();
    }
    expect(wrong).toEqual([]);
  });

  for (const seed of SEEDS)
    for (const who of WHOS)
      it(`seed ${seed}, ${who}`, { timeout: LONG }, async () => {
        let B = null;
        try {
          B = base(seed);
        } catch (e) {
          say('check', `seed ${seed} ${who}: NOT PLAYED, no level: ${err(e)}`);
          return;
        }
        for (const place of PLACES) {
          follow(B, who, place);
          await breathe();
          if (!place.dry) for (const told of [true, false]) {
            pushed(B, who, place, told);
            await breathe();
          }
        }
        trench(B, who);
        await breathe();
      });

  it('sums', { timeout: LONG }, () => {
    const keys = [...new Set(rows.map((r) => `${r.who}|${r.scene}|${r.place}`))].sort();
    for (const key of keys) {
      const [who, scene, place] = key.split('|');
      const R = rows.filter((r) => r.who === who && r.scene === scene && r.place === place);
      const errors = R.filter((r) => r.error).length, good = R.filter((r) => r.ok), t = good.map((r) => r.t).filter((v) => typeof v === 'number');
      const idle = R.map((r) => r.idle).filter((v) => typeof v === 'number');
      const what =
        scene === 'fight'
          ? `hit the player in ${good.length} of ${R.length} | attacks ${R.map((r) => r.attacks ?? '-').join(', ')} | hits ${R.map((r) => r.hits ?? '-').join(', ')}`
          : `worked in ${good.length} of ${R.length}${t.length ? ` | median ${f1(med(t))} s, longest ${f1(Math.max(...t))} s` : ''}`;
      say('SUM', `${who}, ${scene}, ${place}: ${what}${idle.length ? ` | longest idle in the water ${f1(Math.max(...idle))} s${Math.max(...idle) > IDLE_LIMIT ? ` OVER ${IDLE_LIMIT} S` : ''}` : ''}${errors ? ` | ERRORS ${errors}` : ''}`);
    }
    // the same metre, the same body, the same of eight directions: one spot
    const spots = new Map();
    for (const g of grounds) {
      const key = `${g.body}|${Math.round(g.at.x)}|${Math.round(g.at.z)}|${compass(g.u.x, g.u.z)}`;
      if (!spots.has(key)) spots.set(key, []);
      spots.get(key).push(g);
    }
    const sorted = [...spots.values()].sort((a, b) => b.length - a.length);
    say('GROUND TO CHANGE', `${sorted.length} spots, ${grounds.length} stays of ${STUCK_S} s and more within ${STUCK_MOVE} m (x up is east, z up is north; the rise is the terrain's, over his feet)`);
    for (const G of sorted) {
      const g = G[0], rise = [0, 1, 2].map((i) => med(G.map((q) => q.rise[i])));
      say('GROUND TO CHANGE', `${W(g.at)}${g.wet ? ' in water' : ' dry'}: ${G.length} times, ${g.body}, wanted ${compass(g.u.x, g.u.z)} (${f2(g.u.x)}, ${f2(g.u.z)}) | rise ahead 0.5 m ${f2(rise[0])}, 1.0 m ${f2(rise[1])}, 1.5 m ${f2(rise[2])} | in ${[...new Set(G.map((q) => `${q.scene} ${q.place} seed ${q.seed}`))].slice(0, 6).join('; ')}`);
    }
  });
});
