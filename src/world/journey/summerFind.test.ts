// SUMMER's HIDDEN SHURIKEN (summerWood.ts `find`): it lies in its clearing at the end of the left path's side trail, under its own fixed
// id, dry and off the growth, seen from the path; nobody near it; and the real player runs in along the trail and out again, no jump, no
// shorter way. All of it twice: the find where it lies today, and in the deeper clearing of the gate keepers (`SUMMER_KEEPERS`). Every printed
// row starts with `FIND`.
import { afterEach, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Actor, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { findProblems } from '../../game/finds';
import { createPlayer } from '../../mechanics/player';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { DECOR_SIZE } from '../metrics';
import { applyLeg, idsAbove } from './apply';
import { SUMMER_KEEPERS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { LEFT_PATH, SUMMER_WOOD, SUMMER_WOOD_DENSE, summerSwitches } from './summerWood';

type XZ = readonly [number, number];
const quiet = SUMMER_WOOD.quiet as { on: boolean };
const quietWas = quiet.on;
const keep = SUMMER_KEEPERS as { on: boolean };
const keepWas = keep.on;
const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); quiet.on = quietWas; keep.on = keepWas; });

for (const keepers of [false, true]) {
const WITH = keepers ? ', the keepers on' : '';
const ID = SUMMER_WOOD.findId;
const TRAIL: readonly XZ[] = keepers ? SUMMER_KEEPERS.find : SUMMER_WOOD.find;
const [FX, FZ]: XZ = TRAIL[TRAIL.length - 1];
/** m: the clearing's radius, and the part of it measured for growth */
const CLEARING = 3;
const INNER = 2.5;
const SEEDS = keepers ? [1, 8] : [1, 2, 3];

function build(seed: number, four: boolean): Level {
  undo.push(summerSwitches(true));
  quiet.on = four;
  keep.on = keepers;
  return buildJourney(seed);
}
const levels = new Map<string, Level>();
/** each level is built once, whoever asks first; nobody writes to it */
const level = (seed: number, four: boolean): Level => {
  const key = `${seed} ${four}`;
  if (!levels.has(key)) levels.set(key, build(seed, four));
  return levels.get(key)!;
};
const ours = (l: Level) => (l.finds ?? []).filter((f) => f.id === ID);
const toFind = (x: number, z: number) => Math.hypot(x - FX, z - FZ);
const at = (v: number) => v.toFixed(1);

/** the trail every 0.5 m or closer: x, z and the metres from its mouth */
const STEPS: { x: number; z: number; d: number }[] = [];
let run = 0;
for (let k = 1; k < TRAIL.length; k++) {
  const [[ax, az], [bx, bz]] = [TRAIL[k - 1], TRAIL[k]];
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.ceil(len / 0.5);
  for (let i = k === 1 ? 0 : 1; i <= n; i++) STEPS.push({ x: ax + ((bx - ax) * i) / n, z: az + ((bz - az) * i) / n, d: run + (len * i) / n });
  run += len;
}
/** m from the mouth to the trail's second point */
const SECOND = Math.hypot(TRAIL[1][0] - TRAIL[0][0], TRAIL[1][1] - TRAIL[0][1]);
const offTrail = (x: number, z: number) => Math.min(...STEPS.map((p) => Math.hypot(p.x - x, p.z - z)));

/** on the plan: how far apart two solids stand, and the middle of the gap between them */
function gapOf(a: Solid, b: Solid): { gap: number; x: number; z: number } {
  const mid = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
  const near = (s: Solid, p: { x: number; z: number }) => {
    if (s.shape !== 'cylinder') return { x: Math.max(s.box.min.x, Math.min(s.box.max.x, p.x)), z: Math.max(s.box.min.z, Math.min(s.box.max.z, p.z)) };
    const [c, r] = [mid(s), (s.box.max.x - s.box.min.x) / 2];
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    return d <= r ? { ...p } : { x: c.x + ((p.x - c.x) * r) / d, z: c.z + ((p.z - c.z) * r) / d };
  };
  // (from one to the other and back: for two convex shapes the points settle on the nearest pair)
  let [p, q] = [mid(a), mid(b)];
  for (let k = 0; k < 40; k++) { q = near(b, p); p = near(a, q); }
  return { gap: Math.hypot(p.x - q.x, p.z - q.z), x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
}

/** the real player, alone in the level */
function alone(l: Level, from: XZ, to: XZ) {
  const mine = structuredClone(l);
  mine.spawns.enemies = [];
  const sim = new Sim(mine);
  const player: Actor = createPlayer({ spawn: { x: from[0], y: sim.physics.groundHeight(from[0], from[1], 60).y, z: from[1] }, yaw: Math.atan2(to[0] - from[0], to[1] - from[1]), autoRespawn: false });
  sim.add(player);
  const state = { failed: null as string | null };
  sim.events.on('playerDied', () => { state.failed ??= 'died'; });
  sim.events.on('playerReturned', (e) => { state.failed ??= `put back (${e.reason})`; });
  return { sim, player, state };
}
/** He holds forward along `pts`, to within 1 m of the last. `free`: held up by a trunk, he steps round it and jumps; otherwise he presses
 *  nothing but forward (and sprint), and a second and a half on one spot is a failure. */
function go({ sim, player, state }: ReturnType<typeof alone>, pts: readonly XZ[], o: { sprint?: boolean; free?: boolean } = {}): { secs: number; failed: string | null } {
  let [i, n, still] = [0, 0, 0];
  let mark = { x: player.pos.x, z: player.pos.z };
  for (; i < pts.length && !state.failed; n++) {
    const [dx, dz] = [pts[i][0] - player.pos.x, pts[i][1] - player.pos.z];
    if (Math.hypot(dx, dz) < (i === pts.length - 1 ? 1 : 0.9)) { i++; n--; continue; }
    if (Math.hypot(player.pos.x - mark.x, player.pos.z - mark.z) > 0.6) [mark, still] = [{ x: player.pos.x, z: player.pos.z }, 0];
    else still++;
    if (n > 60 * 60 || (!o.free && still > 90)) { state.failed = `stuck at (${at(player.pos.x)}, ${at(player.pos.y)}, ${at(player.pos.z)})`; break; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (o.sprint) { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
    if (o.free && still > 20) {
      inp.move = { x: still % 240 < 120 ? 0.8 : -0.8, y: 0.6 };
      if (still % 60 === 30) inp.pressed.jump = inp.down.jump = true;
    }
    sim.step(inp, FIXED_DT);
  }
  return { secs: n * FIXED_DT, failed: state.failed };
}

/** the point of the left path at the trail's mouth */
const MOUTH = LEFT_PATH.reduce((b, [x, z], k) => (Math.hypot(x - TRAIL[0][0], z - TRAIL[0][1]) < Math.hypot(LEFT_PATH[b][0] - TRAIL[0][0], LEFT_PATH[b][1] - TRAIL[0][1]) ? k : b), 0);

for (const seed of SEEDS) for (const four of [false, true])
  describe(`summer's find, seed ${seed}, the left path's four ${four ? 'on' : 'off'}${WITH}`, () => {
    const name = `FIND seed ${seed}, four ${four ? 'on' : 'off'}${WITH}`;

    it('lies in its clearing, on the ground, dry and off the growth', () => {
      const l = level(seed, four);
      const ph = new PhysicsWorld(l);
      expect(ours(l).length).toBe(1);
      expect(new Set(l.finds!.map((f) => f.id)).size).toBe(l.finds!.length);
      expect(findProblems(l)).toEqual([]);
      const { kind, pos: p } = ours(l)[0];
      expect(kind).toBe('shuriken');
      expect([p.x, p.z]).toEqual([FX, FZ]);
      const ground = ph.groundHeight(p.x, p.z, p.y + 0.5).y;
      // its stone: a solid of its own, the find on the middle of its top, low enough to walk over from every side
      const stone = l.solids.filter((q) => q.tag === 'find-stone' && Math.abs((q.box.min.x + q.box.max.x) / 2 - p.x) < 0.01 && Math.abs((q.box.min.z + q.box.max.z) / 2 - p.z) < 0.01);
      expect(stone.map((q) => Math.abs(q.box.max.y - p.y) < 0.002)).toEqual([true]);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(p.y - ph.terrainHeight(p.x + dx * 0.75, p.z + dz * 0.75), 'the step up').toBeLessThan(0.4);
      expect(Math.abs(ground - p.y)).toBeLessThanOrEqual(0.05);
      expect(ph.waterAt(p.x, p.z)).toBeNull();
      const { radius: r, height } = BODY_SIZE.player;
      expect(ph.isFree(box3(p.x - r, p.y + 0.42, p.z - r, p.x + r, p.y + height, p.z + r)), 'room for a body').toBe(true);
      const slow: string[] = [];
      let [low, high] = [Infinity, -Infinity];
      for (let dx = -INNER; dx <= INNER; dx += 0.25) for (let dz = -INNER; dz <= INNER; dz += 0.25) {
        if (Math.hypot(dx, dz) > INNER) continue;
        const q: Vec3 = { x: FX + dx, y: ph.terrainHeight(FX + dx, FZ + dz), z: FZ + dz };
        [low, high] = [Math.min(low, q.y), Math.max(high, q.y)];
        if (denseDepth({ level: l, physics: ph }, q) > 0) slow.push(`(${at(q.x)}, ${at(q.z)})`);
      }
      console.log(`${name}: id ${ID} at (${p.x}, ${p.y.toFixed(2)}, ${p.z}), ground ${ground.toFixed(2)}; the clearing's ground from ${low.toFixed(2)} to ${high.toFixed(2)}; ${slow.length} of its points in the growth`);
      expect(slow).toEqual([]);
    }, 600_000);

    it('the clearing: nothing to stand on, no slot; an old thing behind the find that is no lamp and no shrine', () => {
      const l = level(seed, four);
      const ph = new PhysicsWorld(l);
      const near = l.solids.filter((s) => s.box.max.x > FX - 8 && s.box.min.x < FX + 8 && s.box.max.z > FZ - 8 && s.box.min.z < FZ + 8);
      const what = (s: Solid) => `${s.id} ${s.tag ?? s.material} at (${at((s.box.min.x + s.box.max.x) / 2)}, ${at((s.box.min.z + s.box.max.z) / 2)})`;
      const trunks = near.filter((s) => s.tag === 'trunk' && toFind((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) < CLEARING - 0.2);
      expect(trunks.map(what), 'trunks in the clearing').toEqual([]);
      // every spot of the clearing: the highest footing a body finds there against the bare ground (a slide-off top is no footing)
      const perches = new Set<string>();
      for (let dx = -CLEARING; dx <= CLEARING; dx += 0.25) for (let dz = -CLEARING; dz <= CLEARING; dz += 0.25) {
        if (Math.hypot(dx, dz) > CLEARING) continue;
        const [x, z] = [FX + dx, FZ + dz];
        const y = ph.terrainHeight(x, z);
        for (const s of near) if (!s.slideTop && x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z && s.box.max.y > y + 0.4) perches.add(what(s));
      }
      expect([...perches], 'to stand on, over 0.4 m').toEqual([]);
      // (only what stands in a body's way: over a step and under his head)
      const inWay = near.filter((s) => {
        const y = ph.terrainHeight((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
        return s.box.max.y > y + 0.4 && s.box.min.y < y + BODY_SIZE.player.height;
      });
      const slots: string[] = [];
      let narrowest = Infinity;
      inWay.forEach((a, i) => inWay.slice(i + 1).forEach((b) => {
        const g = gapOf(a, b);
        if (toFind(g.x, g.z) > CLEARING + 0.5) return;
        narrowest = Math.min(narrowest, g.gap);
        if (g.gap > 0.5 && g.gap < 1.4) slots.push(`${g.gap.toFixed(2)} m between ${what(a)} and ${what(b)}`);
      }));
      expect(slots).toEqual([]);
      // THE OLD THING: beside the find or past it for who comes up the trail, clear of it, less than a man high, its whole foot on level ground
      const [bx, bz]: XZ = TRAIL[TRAIL.length - 2];
      const len = Math.hypot(FX - bx, FZ - bz);
      const marks = l.decor.filter((d) => d.kind === 'pagoda' && toFind(d.pos.x, d.pos.z) < CLEARING);
      expect(marks.length).toBe(1);
      const m = marks[0];
      const past = ((m.pos.x - FX) * (FX - bx) + (m.pos.z - FZ) * (FZ - bz)) / len;
      const tall = (DECOR_SIZE.pagoda.h + 2.15) * m.scale; // (its size is given to the last roof; the spire over it is drawn to 19.65)
      expect(past).toBeGreaterThan(0);
      expect(toFind(m.pos.x, m.pos.z), 'clear of the stone').toBeGreaterThan(1.1);
      const under: number[] = [];
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) under.push(ph.terrainHeight(m.pos.x + i * 0.117, m.pos.z + j * 0.117));
      const [lo, hi] = [Math.min(...under), Math.max(...under)];
      console.log(`${name}, the pagoda at (${at(m.pos.x)}, ${at(m.pos.z)}), ${toFind(m.pos.x, m.pos.z).toFixed(1)} m from the find: the ground under its foot from ${(lo - m.pos.y).toFixed(2)} to ${(hi - m.pos.y).toFixed(2)} m of it`);
      expect(hi - m.pos.y, 'the ground over its lowest step (the user: "not clipping into the valley side")').toBeLessThan(0.08);
      expect(m.pos.y - lo, 'its foot hangs').toBeLessThan(0.08);
      // (printed: every small piece of the maze whose foot stands on a slant)
      const slant = (x: number, z: number, r: number) => { const h = [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]].map(([a, b]) => ph.terrainHeight(x + a, z + b)); return Math.max(...h) - Math.min(...h); };
      const inMaze = (x: number, z: number) => x > -90 && x < 60 && z > -70 && z < 146;
      const small = [
        ...l.decor.filter((d) => ['stoneLantern', 'lantern', 'campfire', 'pagoda', 'torii', 'banner'].includes(d.kind) && inMaze(d.pos.x, d.pos.z)).map((d) => ({ what: `${d.kind}${d.tag ? ` ${d.tag}` : ''}`, x: d.pos.x, z: d.pos.z, s: slant(d.pos.x, d.pos.z, 0.35), sunk: ph.terrainHeight(d.pos.x, d.pos.z) - d.pos.y })),
        ...l.solids.filter((s) => ['log-pile', 'lookout-deck', 'find-stone'].includes(s.tag ?? '') && inMaze(s.box.min.x, s.box.min.z)).map((s) => { const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]; const hs = [s.box.min.x, x, s.box.max.x].flatMap((a) => [s.box.min.z, z, s.box.max.z].map((b) => ph.terrainHeight(a, b))); return { what: `${s.tag}, ${(s.box.max.y - Math.max(...hs)).toFixed(1)} m over its highest ground`, x, z, s: Math.max(...hs) - Math.min(...hs), sunk: 0 }; }),
      ];
      console.log(`${name}, ${small.length} small pieces; on a slant of more than 0.2 m or sunk more than 0.15 m: ${small.filter((q) => q.s > 0.2 || Math.abs(q.sunk) > 0.15).sort((a, b) => b.s - a.s).map((q) => `${q.what} (${at(q.x)}, ${at(q.z)}) slant ${q.s.toFixed(2)}, sunk ${q.sunk.toFixed(2)}`).join('; ') || 'none'}`);
      expect(past).toBeLessThan(CLEARING);
      expect(tall).toBeLessThan(BODY_SIZE.player.height);
      expect(Math.abs(m.pos.y - ph.terrainHeight(m.pos.x, m.pos.z))).toBeLessThan(0.3);
      const lamps = l.decor.filter((d) => toFind(d.pos.x, d.pos.z) < 8 && (d.kind === 'lantern' || d.kind === 'stoneLantern' || d.tag === 'village-lamp' || d.tag === 'resume-shrine'));
      expect(lamps.map((d) => `${d.kind} ${d.tag ?? ''}`), 'lamps and shrines by the find').toEqual([]);
      expect(l.checkpoints.filter((c) => toFind(c.pos.x, c.pos.z) < 16).map((c) => c.name)).toEqual([]);
      console.log(`${name}, the clearing: narrowest gap ${Number.isFinite(narrowest) ? `${narrowest.toFixed(2)} m` : 'none'}; the old pagoda ${past.toFixed(2)} m behind the find, ${tall.toFixed(2)} m high`);
    }, 600_000);

    it('the mouth is open and the find is seen from the path', () => {
      const l = level(seed, four);
      const ph = new PhysicsWorld(l);
      const f = ours(l)[0].pos;
      const target = { x: f.x, y: f.y + 0.6, z: f.z };
      const eye = (x: number, z: number) => ({ x, y: ph.terrainHeight(x, z) + 1.55, z });
      // the first 5 m: no plant of this wood on the drawn trail (2 m wide), no trunk of anybody's
      const inMouth = (x: number, z: number, m: number) => STEPS.some((p) => p.d <= 5 && Math.hypot(p.x - x, p.z - z) < m);
      const planted = l.decor.filter((d) => (d.tag === 'bush' || d.tag === 'fern' || d.tag === 'summer summer-wood') && inMouth(d.pos.x, d.pos.z, 1));
      expect(planted.map((d) => `${d.tag} (${at(d.pos.x)}, ${at(d.pos.z)})`)).toEqual([]);
      const trunks = l.solids.filter((s) => s.tag === 'trunk' && inMouth((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, 1.5));
      expect(trunks.map((s) => s.id)).toEqual([]);
      const blind = STEPS.filter((p) => p.d < run - 0.5 && !ph.lineOfSight(eye(p.x, p.z), target));
      const mouth = ph.lineOfSight(eye(...TRAIL[0]), target);
      const hit = mouth ? null : ph.raycast(eye(...TRAIL[0]), target);
      console.log(`${name}, the sight line: from the mouth ${mouth ? 'CLEAR' : `BLOCKED (${JSON.stringify(hit)})`}; blind at ${blind.map((p) => `${p.d.toFixed(1)} m`).join(', ') || 'no point'} of the trail; its second point is ${SECOND.toFixed(1)} m in`);
      // (from the mouth, or at the least from the second point on: the row says which. With the keepers on trees hide the clearing: printed only)
      if (!mouth && !keepers) expect(blind.filter((p) => p.d >= SECOND - 0.01).map((p) => p.d)).toEqual([]);
    }, 600_000);

    it('nobody within 16 m, and the four keep off the trail', () => {
      const l = level(seed, four);
      let nearest = Infinity;
      const bad: string[] = [];
      const boxD = (x: number, z: number, b: { min: Vec3; max: Vec3 }) => Math.hypot(Math.max(b.min.x - x, x - b.max.x, 0), Math.max(b.min.z - z, z - b.max.z, 0));
      const Q = SUMMER_WOOD.quiet;
      const FOUR: readonly number[] = [Q.first.id, Q.archer.id, Q.second.id, Q.white.id];
      for (const e of l.spawns.enemies) {
        // (his round is closed: the way between two of its points counts too)
        const round = e.patrol?.length ? [...e.patrol, e.patrol[0]] : [e.pos];
        const ways = [e.pos, ...round.slice(1).flatMap((b, k) => Array.from({ length: 13 }, (_, i) => ({ x: round[k].x + ((b.x - round[k].x) * i) / 12, z: round[k].z + ((b.z - round[k].z) * i) / 12 })))];
        const d = Math.min(...ways.map((p) => toFind(p.x, p.z)));
        nearest = Math.min(nearest, d);
        if (d < 16) bad.push(`${e.id} comes within ${at(d)} m of the find`);
        if (!FOUR.includes(e.id)) continue;
        const far = STEPS.filter((p) => p.d > 10);
        const onTrail = Math.min(...far.flatMap((p) => ways.map((q) => Math.hypot(p.x - q.x, p.z - q.z))));
        if (onTrail < 1) bad.push(`${e.id} walks on the trail`);
        if (!e.guardBox) continue;
        if (boxD(FX, FZ, e.guardBox) < 16) bad.push(`${e.id}'s ground comes within ${at(boxD(FX, FZ, e.guardBox))} m of the find`);
        const inside = far.find((p) => boxD(p.x, p.z, e.guardBox!) <= 1); // (the drawn trail is 1 m to either side)
        if (inside) bad.push(`${e.id}'s ground lies on the trail, ${at(inside.d)} m in`);
      }
      expect(l.spawns.enemies.filter((e) => FOUR.includes(e.id)).length).toBe(four ? 4 : 0);
      console.log(`${name}: the nearest enemy comes within ${at(nearest)} m of the find`);
      expect(bad).toEqual([]);
    }, 600_000);

    it('the real player runs in along the trail, stands on it, and walks out again', () => {
      const l = level(seed, four);
      const from = LEFT_PATH[MOUTH - 4];
      const w = alone(l, from, LEFT_PATH[MOUTH]);
      const inn = go(w, [LEFT_PATH[MOUTH], ...TRAIL.slice(1)]);
      expect(inn.failed, 'the way in').toBeNull();
      // (he lets go and stands)
      for (let k = 0; k < 60; k++) w.sim.step(emptyInput(), FIXED_DT);
      const p = { ...w.player.pos };
      const f = ours(l)[0].pos;
      const out = go(w, [...TRAIL.slice(0, -1)].reverse());
      console.log(`${name}, the real player: in ${inn.secs.toFixed(1)} s, stands ${toFind(p.x, p.z).toFixed(2)} m from it, ${(p.y - f.y).toFixed(2)} m over it; out ${out.failed ?? `${out.secs.toFixed(1)} s`}`);
      expect(toFind(p.x, p.z)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y - f.y)).toBeLessThan(0.6);
      expect(out.failed, 'the way out').toBeNull();
    }, 600_000);

    it('no shorter way: straight through the growth is not faster than the trail', () => {
      const l = level(seed, four);
      const rows: string[] = [];
      const bad: string[] = [];
      // (from 8, 16 and 24 points before and after the mouth, about 1 m each; at the mouth itself the straight line IS the trail, all but 1.3 m)
      for (const k of [-24, -16, -8, 8, 16, 24]) {
        const s = MOUTH + k;
        const start = LEFT_PATH[s];
        const path = k < 0 ? LEFT_PATH.slice(s, MOUTH + 1) : LEFT_PATH.slice(MOUTH, s + 1).reverse();
        const way: XZ[] = [...path.filter((_, i) => i && (i % 3 === 0 || i === path.length - 1)), ...TRAIL.slice(1)];
        const trail = go(alone(l, start, way[0]), way, { sprint: true });
        const straight = go(alone(l, start, [FX, FZ]), [[FX, FZ]], { sprint: true, free: true });
        rows.push(`from (${at(start[0])}, ${at(start[1])}) trail ${trail.failed ?? `${trail.secs.toFixed(2)} s`}, straight ${straight.failed ?? `${straight.secs.toFixed(2)} s`}`);
        if (trail.failed) bad.push(`the trail from ${start}: ${trail.failed}`);
        else if (!straight.failed && straight.secs < trail.secs) bad.push(`straight from ${start}: ${straight.secs.toFixed(2)} s against ${trail.secs.toFixed(2)} s`);
      }
      console.log(`${name}, sprinting: ${rows.join('; ')}`);
      expect(bad).toEqual([]);
      expect(offTrail(...LEFT_PATH[MOUTH - 8])).toBeGreaterThan(5);
    }, 600_000);
  });

describe(`summer's find, the build${WITH}`, () => {
  for (const seed of SEEDS) it(`seed ${seed}: a second build puts it at the same place and changes no constant`, () => {
    const first = structuredClone(ours(level(seed, true)));
    quiet.on = true; // (as the build sets them: switches, not constants)
    keep.on = keepers;
    const shared = () => structuredClone({ wood: SUMMER_WOOD, dense: SUMMER_WOOD_DENSE, path: LEFT_PATH, road: TOWN_ROAD });
    const before = shared();
    const again = build(seed, true);
    expect(ours(again)).toEqual(first);
    expect(shared()).toEqual(before);
    console.log(`FIND seed ${seed}: built twice, at ${JSON.stringify(first[0].pos)} both times`);
  }, 600_000);

  it('off: no such find; an id used twice is an error; the position is a copy', () => {
    undo.push(summerSwitches(true, false));
    quiet.on = false;
    keep.on = keepers;
    const l = buildJourney(1);
    expect(ours(l)).toEqual([]);
    expect((l.finds ?? []).filter((f) => toFind(f.pos.x, f.pos.z) < 10)).toEqual([]);
    const find = { id: ID, kind: 'shuriken', pos: { x: 1, y: 0, z: 1 } };
    const piece = () => ({ leg: 2, clear: [], solids: [], zones: [], decor: [], squads: [], checkpoints: [], paths: [], sections: [], routes: [], finds: [find] }) as never;
    applyLeg(l, piece(), idsAbove(l));
    expect(ours(l)).toEqual([find]);
    expect(ours(l)[0].pos).not.toBe(find.pos);
    expect(() => applyLeg(l, piece(), idsAbove(l))).toThrow(new RegExp(`find ${ID}: the id is taken`));
    console.log(`FIND off: no find ${ID} on the level; the second one of that id is refused`);
  }, 600_000);
});
}
