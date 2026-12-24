// THE WATCH IN THE RIVER BASIN (watchTower.ts), on the ground the game ships (seed 1): where its tower and well stand, the open circle and the two
// woods, the trees on the west bank, the east rock with its perch and the way there and back, the trails in and back, the battle for the well and its six; that the tower opens NO WAY past Gate 9 and the Hollow Ronin's seal; and that
// nothing of it exists with its switch off.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { COMBAT } from '../../mechanics/shared/tuning';
import { driveRoute } from '../../poc/world/routeDriver';
import { battleProblems, onGround } from '../../mechanics/shared/battle';
import { CLOSURE_OPTS, REACH, reachClosure, type Closure } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { searched } from '../ascent/reachPins.testkit';
import { HEART_WELL } from './heartWell';
import { lateOwn, within, type LateOwn } from './latePieces.testkit';
import { WATCH, WATCH_FIGHT, WATCH_ON, watchAt, watchRocks, watchTrails } from './watchTower';

const T = 1_800_000;
const C = WATCH.c, F = WATCH_FIGHT;
/** the maples of the autumn wood, at the least */
const MAPLES = 32;
const IDS = [2130, 2131, 2132, 2133, 2134, 2135];
type Solid = Level['solids'][number];
type P2 = readonly [number, number];
const mid = ({ box: b }: Solid): P2 => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const at = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
const TREES = new Set<string>(['pine', 'maple', 'blossom', 'bamboo']);
const UNDERGROWTH = new Set<string>(['grass', 'reeds', 'rock']);
/** the two banks' own pieces: the east rock, the west bank's trees and undergrowth (`WATCH.ids`) */
const ours = (q: { id: number }) => q.id <= WATCH.ids.rocks && q.id >= WATCH.ids.last;
/** m from a point to the way from a to b */
const toWay = ([x, z]: P2, [ax, az]: P2, [bx, bz]: P2) => {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
  return Math.hypot(ax + ex * t - x, az + ez * t - z);
};
/** along the east rim to the perch, all of it off the battle's ground: from the loop trail south of it up the gap between the two rocks, then from ledge to ledge.
 *  On to the first ledge he HOPS: it ends only 0.4 m over his feet on the slope before it, too much to walk up and too low for a 'jumpUp' (which looks for a face
 *  0.5 m over his feet, and would never jump) */
const RIM: { x: number; z: number; move?: 'jumpUp' | 'hop' }[] = [
  { x: 108.7, z: 431.3 }, { x: 112, z: 434.6 }, { x: 116.4, z: 434.9 }, { x: 119.5, z: 435 }, { x: 122, z: 436.4 }, { x: 121.3, z: 440.2, move: 'hop' },
  { x: 121.8, z: 444.2, move: 'jumpUp' }, { x: 121.8, z: 448.2, move: 'jumpUp' }, { x: 121.8, z: 452.2, move: 'jumpUp' }, { x: 121, z: 456, move: 'jumpUp' }, { x: 118, z: 456 },
];

const build = (on: boolean): Level => {
  const was = WATCH_ON.on;
  WATCH_ON.on = on;
  try { return buildJourney(1); } finally { WATCH_ON.on = was; }
};

describe('the Watch in the river basin, seed 1', () => {
  let on: Level;
  let off: Level;
  let own: LateOwn;
  let phys: PhysicsWorld;
  const slope = (x: number, z: number) => phys.terrain.slopeDeg(x, z);
  /** a standing body's room over its feet (from a step's height up, so that a slope is no wall) */
  const room = (x: number, y: number, z: number) => phys.isFree(box3(x - 0.35, y + 0.45, z - 0.35, x + 0.35, y + 1.7, z + 0.35));
  const six = (l: Level) => l.spawns.enemies.filter((e) => IDS.includes(e.id));
  beforeAll(() => {
    on = build(true);
    off = build(false);
    own = lateOwn(on, (s) => s.solids.some((q) => q.tag === 'watch-body'));
    phys = new PhysicsWorld(on);
  }, T);

  it('the tower stands at (103, 466), and nothing of it but the ground is a hold', () => {
    const tower = on.solids.filter((s) => s.tag?.startsWith('watch-'));
    const body = tower.filter((s) => s.tag === 'watch-body');
    expect(body.length).toBe(1);
    expect(apart(mid(body[0]), [103, 456])).toBeLessThan(0.002);
    expect(tower.filter((s) => s.climbable !== false).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    // (a tread or a floor that shed people would throw the six off it)
    expect(tower.filter((s) => s.slideTop && ['watch-step', 'watch-walk', 'watch-floor', 'watch-body'].includes(s.tag!)).map((s) => s.id)).toEqual([]);
  });

  // (as drawn, at (95.5, 466), it would stand inside the stair: `WATCH.well`)
  it("the heart well stands on the river's side of its foot, on flat dry ground, clear of the stair", () => {
    const [x, z] = WATCH.well.at;
    expect([x, z]).toEqual([97.0, 446.2]);
    const pieces = on.solids.filter((s) => s.tag?.startsWith(HEART_WELL.tag) && apart(mid(s), [x, z]) < 0.01);
    expect(pieces.map((s) => s.tag).sort()).toEqual([HEART_WELL.tag, HEART_WELL.roofTag]);
    expect(on.decor.filter((d) => d.tag === HEART_WELL.tag && apart([d.pos.x, d.pos.z], [x, z]) < 0.01).length).toBe(1);
    const bad: string[] = [];
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      const [a, b] = [x + i / 2, z + j / 2];
      if (Math.hypot(i, j) <= 4 && (phys.waterAt(a, b) || slope(a, b) > 12)) bad.push(`${at(a, b)} ${slope(a, b).toFixed(0)} degrees`);
    }
    expect(bad).toEqual([]);
    const gap = Math.min(...on.solids.filter((s) => s.tag?.startsWith('watch-')).map((s) => apart(mid(s), [x, z]) - (s.box.max.x - s.box.min.x) / 2 - HEART_WELL.body.r));
    expect(gap).toBeGreaterThanOrEqual(HEART_WELL.gap - 0.01);
  });

  it('one stone lantern beside the heart well, on dry level ground, clear of its body and of its open side', () => {
    const [x, z] = WATCH.well.at;
    const by = on.decor.filter((d) => d.kind === 'stoneLantern' && apart([d.pos.x, d.pos.z], [x, z]) < 4);
    expect(by.map((d) => [d.pos.x, d.pos.z])).toEqual([[95.3, 445]]);
    const { pos } = by[0];
    expect(!!phys.waterAt(pos.x, pos.z)).toBe(false);
    expect(slope(pos.x, pos.z)).toBeLessThan(12);
    const d = apart([pos.x, pos.z], [x, z]);
    expect(d - HEART_WELL.body.r, 'room between the two').toBeGreaterThan(0.6);
    // (he drinks from the open side, local +z: the lantern stands at least 60 degrees off it)
    expect(((pos.x - x) * Math.sin(WATCH.well.yaw) + (pos.z - z) * Math.cos(WATCH.well.yaw)) / d).toBeLessThan(0.5);
  });

  it('the fight\'s circle, 20 m round the tower and east of the river, holds no trunk, no rock and no plant', () => {
    const inside = (x: number, z: number) => x >= 90 && x <= 116 && Math.hypot(x - C.x, z - C.z) <= 20;
    // (the nearest point of a trunk or stone, not its middle)
    const solids = on.solids.filter((s) => (s.tag === 'trunk' || (s.material === 'rock' && s.tag !== 'stepping-stone')) && inside(Math.max(s.box.min.x, Math.min(C.x, s.box.max.x)), Math.max(s.box.min.z, Math.min(C.z, s.box.max.z))));
    expect(solids.map((s) => `${s.tag ?? s.material} ${s.id} ${at(...mid(s))}`)).toEqual([]);
    expect(on.decor.filter((d) => (TREES.has(d.kind) || UNDERGROWTH.has(d.kind)) && inside(d.pos.x, d.pos.z)).map((d) => `${d.kind} ${d.id} ${at(d.pos.x, d.pos.z)}`)).toEqual([]);
  });

  it('an autumn wood before it, snow pines behind it that thin out toward the waterfall, none on a trail or in the view from the bridge', () => {
    const trees = on.decor.filter((d) => within(d, own.decor) && d.tag === 'gates-wood');
    const { maple: M, pine: N } = WATCH.woods;
    const of = (kind: string, b: typeof M.box) => trees.filter((d) => d.kind === kind && d.pos.x >= b.x0 && d.pos.x <= b.x1 && d.pos.z >= b.z0 && d.pos.z <= b.z1);
    const [maples, pines] = [of('maple', M.box), of('pine', N.box)];
    const half = (N.box.z0 + N.box.z1) / 2;
    const [near, far] = [pines.filter((d) => d.pos.z < half).length, pines.filter((d) => d.pos.z >= half).length];
    console.log(`WATCH woods: ${maples.length} maples; ${pines.length} pines, ${near} in the near half, ${far} in the far one`);
    expect(maples.length + pines.length, 'each in its own box').toBe(trees.length);
    expect(maples.length, 'a dense autumn wood').toBeGreaterThanOrEqual(MAPLES);
    expect(pines.length).toBeGreaterThanOrEqual(6);
    expect(near).toBeGreaterThan(far);
    const points = watchTrails().flatMap((t) => t.line);
    const [vx, vz] = WATCH.view.from;
    const toLine = (x: number, z: number) => {
      const [ex, ez] = [C.x - vx, C.z - vz];
      const t = Math.max(0, Math.min(1, ((x - vx) * ex + (z - vz) * ez) / (ex * ex + ez * ez)));
      return Math.hypot(vx + ex * t - x, vz + ez * t - z);
    };
    // (every trunk of the level, not only ours)
    const trunks = on.solids.filter((s) => s.tag === 'trunk').map(mid).filter(([x, z]) => x > 80 && x < 126 && z > 410 && z < 510);
    expect(trunks.filter((q) => points.some((p) => apart(p, q) < 2)).map((q) => at(...q)), 'a trunk on a trail').toEqual([]);
    const bank = (on.paths ?? []).filter((p) => p.id.startsWith('far-bank-')).map((p) => p.points.map((q): P2 => [q.x, q.z]));
    expect(maples.filter((d) => bank.some((l) => l.some((p, i) => i > 0 && toWay([d.pos.x, d.pos.z], l[i - 1], p) < 2))).map((d) => at(d.pos.x, d.pos.z)), "a maple on the far bank's trail").toEqual([]);
    expect(trunks.filter(([x, z]) => x > F.box.x0 && x < F.box.x1 && z > F.box.z0 && z < F.box.z1).map((q) => at(...q)), "a trunk on the battle's ground").toEqual([]);
    expect(trunks.filter((q) => toLine(...q) < 2).map((q) => at(...q)), 'a trunk in the view').toEqual([]);
    expect(trunks.filter((q) => toWay(q, WATCH.wellView.from, WATCH.well.at) < 2).map((q) => at(...q)), 'a trunk between the river and the well').toEqual([]);
  });

  it('the trails: from the footbridge in to the stair, and by the east meadow back to it; dry, level, free, and no slow ground on them', () => {
    const [entry, stair, loop] = watchTrails().map((t) => t.line);
    expect([entry[0], loop[loop.length - 1]], "the footbridge's east end").toEqual([[90.4, 416.5], [90.4, 416.5]]);
    expect(stair[0], 'the stair path goes on from the entry').toEqual(entry[entry.length - 1]);
    expect((on.paths ?? []).filter((p) => p.id.startsWith('watch-')).map((p) => p.id)).toEqual(['watch-entry-trail', 'watch-stair-path', 'watch-loop-trail']);
    const bad: string[] = [];
    for (const { id, line } of watchTrails()) for (const [x, z] of line) {
      // (its first point lies on the footbridge's end)
      const g = phys.groundHeight(x, z, phys.terrainHeight(x, z) + 0.6), y = g.y, what = `${id} ${at(x, z)}`;
      if (g.solid?.tag !== 'bridge' && phys.waterAt(x, z)) bad.push(`${what}: water`);
      if (slope(x, z) > 30) bad.push(`${what}: ${slope(x, z).toFixed(0)} degrees`);
      if (!room(x, y, z)) bad.push(`${what}: no room`);
      for (const q of on.zones) if (q.dense && x > q.box.min.x - 0.5 && x < q.box.max.x + 0.5 && z > q.box.min.z - 0.5 && z < q.box.max.z + 0.5) bad.push(`${what}: slow zone ${q.id}`);
    }
    expect(bad.slice(0, 12)).toEqual([]);
  });

  it('THE REAL PLAYER runs in from the bridge, up the stair to the top floor, and the loop back to the bridge', () => {
    const run = (pts: readonly P2[]) => {
      const sim = new Sim(on);
      const p = createPlayer({ spawn: { x: pts[0][0], y: sim.physics.terrainHeight(...pts[0]) + 0.05, z: pts[0][1] }, yaw: Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), autoRespawn: false });
      sim.add(p);
      let i = 1;
      for (let leg = 0; i < pts.length && leg < 60 * 8; leg++) {
        const [dx, dz] = [pts[i][0] - p.pos.x, pts[i][1] - p.pos.z];
        if (Math.hypot(dx, dz) < 0.9) { i++; leg = 0; continue; }
        const inp = emptyInput();
        inp.cameraYaw = Math.atan2(dx, dz);
        inp.move = { x: 0, y: 1 };
        inp.down.forward = true;
        sim.step(inp, FIXED_DT);
      }
      return { left: pts.length - i, pos: p.pos };
    };
    const [entry, stair, loop] = watchTrails().map((t) => t.line);
    // (up the middle of the treads: the first flight, the landing, the second flight, and in through the arrival)
    const { one, two } = WATCH.stair;
    const steps: P2[] = [];
    const turn = (a: number, r: number): P2 => [C.x + r * Math.sin(((a + WATCH.turn) * Math.PI) / 180), C.z + r * Math.cos(((a + WATCH.turn) * Math.PI) / 180)];
    for (let a = one.from - 4; a >= two.to + 8; a -= 6) steps.push(turn(a, 5.8));
    steps.push(turn(-255, 5), turn(-254, 3), [C.x, C.z]);
    const up = run([...entry, ...stair.slice(1), ...steps]);
    expect([up.left, Math.abs(up.pos.y - (on.solids.find((s) => s.tag === 'watch-floor')!.box.max.y)) < 0.1], `up the tower: he ends at ${at(up.pos.x, up.pos.z)}, ${up.pos.y.toFixed(1)}`).toEqual([0, true]);
    const back = run(loop);
    expect(back.left, `the loop: he ends at ${at(back.pos.x, back.pos.z)}`).toBe(0);
  }, T);

  it('the battle: its entry as the Mechanics Lead set it, all of its ground dry, and the level check finds nothing', () => {
    expect(battleProblems(on)).toEqual([]);
    const mine = on.battles!.filter((b) => b.groupId === 242);
    expect(mine.length).toBe(1);
    const [b] = mine;
    expect(b.opening).toEqual({ quiet: 1.5, alone: 5 });
    expect(b.ground!.map(({ min, max }) => [min.x, min.z, max.x, max.z])).toEqual([[96, 436, 116, 462]]);
    expect([b.well!.x, b.well!.z]).toEqual([...WATCH.well.at]);
    const wet: string[] = [];
    for (const { min, max } of b.ground!) for (let x = min.x + 1.5; x <= max.x - 1.5; x += 0.5) for (let z = min.z + 1.5; z <= max.z - 1.5; z += 0.5) if (phys.waterAt(x, z)) wet.push(at(x, z));
    expect(wet).toEqual([]);
  });

  it('its six: two archers on the tower, a sorcerer, a ronin and two reds on the meadow, each with firm dry footing and room, inside the ground', () => {
    const them = six(on);
    expect(them.map((e) => [e.id, e.class])).toEqual([[2130, 'archer'], [2131, 'archer'], [2132, 'sorcerer'], [2133, 'wanderer'], [2134, 'blade'], [2135, 'blade']]);
    expect(on.spawns.enemies.filter((e) => e.groupId === F.group).map((e) => e.id), 'nobody else in the group').toEqual(IDS);
    expect(new Set(on.spawns.enemies.map((e) => e.id)).size, 'an id used twice').toBe(on.spawns.enemies.length);
    const { ground } = on.battles!.find((b) => b.groupId === F.group)!;
    const bad: string[] = [];
    const check = (e: EnemySpawn, ok: boolean, why: string) => { if (!ok) bad.push(`${e.id} (${e.class}) ${at(e.pos.x, e.pos.z)}: ${why}`); };
    for (const e of them) {
      const { x, y, z } = e.pos;
      check(e, onGround(ground!, x, z), 'outside the ground');
      check(e, room(x, y, z), 'no room');
      const g = phys.groundHeight(x, z, y + 0.2);
      check(e, Math.abs(g.y - y) < 0.05, `his feet at ${y.toFixed(2)}, the floor at ${g.y.toFixed(2)}`);
      if (e.class === 'archer') check(e, g.solid?.tag === (e.id === 2130 ? 'watch-walk' : 'watch-step'), `on ${g.solid?.tag ?? 'the ground'}`);
      else check(e, !g.solid && !phys.waterAt(x, z) && slope(x, z) < 15, 'not on level dry ground');
    }
    expect(bad).toEqual([]);
  });

  it('trees on the west bank too, on dry low ground: maples, then pines toward the waterfall; the footbridge, the stepping stones and the view stay open', () => {
    const { west: G, ids } = WATCH;
    const trees = on.decor.filter((d) => ours(d) && d.tag === 'gates-wood').sort((a, b) => a.pos.z - b.pos.z);
    const trunks = on.solids.filter((s) => ours(s) && s.tag === 'trunk');
    const [maples, pines] = ['maple', 'pine'].map((k) => trees.filter((d) => d.kind === k));
    console.log(`WATCH west bank: ${maples.length} maples, ${pines.length} pines, ids ${ids.trees} to ${Math.min(...trunks.map((s) => s.id))}`);
    expect(maples.length).toBeGreaterThanOrEqual(5);
    expect(pines.length).toBeGreaterThanOrEqual(3);
    expect(trees.filter((d) => d.pos.z < G.pines[0] && d.kind !== 'maple').length, 'a pine among the autumn trees').toBe(0);
    expect(trees.filter((d) => d.pos.z > G.pines[1] && d.kind !== 'pine').length, 'a maple by the waterfall').toBe(0);
    expect(trunks.map((s) => s.id).sort(), 'a trunk to each tree').toEqual(trees.map((d) => d.id).sort());
    const ends: P2[] = [[74.2, 416.5], [82.3, 416.5], [90.4, 416.5]];
    const bad: string[] = [];
    for (const d of trees) {
      const [x, z] = [d.pos.x, d.pos.z], what = `${d.kind} ${d.id} ${at(x, z)}`;
      if (x < 75.5 || x > 83 || z < 422 || z > 496) bad.push(`${what}: off the strip`);
      if (phys.waterAt(x, z)) bad.push(`${what}: its roots in the water`);
      if (d.pos.y > phys.terrainHeight(C.x, C.z) + 1) bad.push(`${what}: up on the cliff`);
      if (toWay([x, z], ends[0], ends[2]) < 5) bad.push(`${what}: at the footbridge`);
      if (apart([x, z], [80.2, 457.4]) < 2.5) bad.push(`${what}: where the stepping stones come ashore`);
      for (const from of ends) if (toWay([x, z], from, [C.x, C.z]) < 3) bad.push(`${what}: in the view from ${at(...from)}`);
    }
    // NO STEP UP THE CLIFF: nobody stands on a trunk, and even from its top the edge would be out of reach
    for (const s of trunks) {
      const [x, z] = mid(s);
      if (!s.slideTop || s.climbable !== false) bad.push(`trunk ${s.id}: a hold or a place to stand`);
      if (z < 437) continue; // (south of it no cliff stands behind the strip)
      const rim = Math.min(...[-2, -1, 0, 1, 2].map((k) => phys.terrainHeight(75.8, z + k)));
      if (s.box.max.y + REACH.up > rim - 1) bad.push(`trunk ${s.id} ${at(x, z)}: ${(rim - s.box.max.y).toFixed(1)} m under the cliff's edge`);
    }
    expect(bad).toEqual([]);
  });

  it("the east rock: eight pieces with their own ids, free of everything else, closed to the hill behind; the perch strictly outside the battle's ground", () => {
    const { rock: K, ids } = WATCH;
    const rocks = on.solids.filter((s) => ours(s) && s.tag === K.tag);
    expect(rocks.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ids.rocks - i));
    const plan = watchRocks(phys.terrain);
    expect(rocks.map((s) => s.box)).toEqual(plan.map((q) => q.box));
    const bad: string[] = [];
    for (const s of rocks) {
      const b = s.box;
      if (s.slideTop || s.climbable !== false) bad.push(`${s.id}: it sheds him, or he climbs it`);
      if (b.min.x <= F.box.x1 && b.max.z >= F.box.z0 && b.min.z <= F.box.z1) bad.push(`${s.id}: on the battle's ground`);
      for (const q of on.solids) if (q !== s && q.box.min.x < b.max.x - 1e-6 && q.box.max.x > b.min.x + 1e-6 && q.box.min.z < b.max.z - 1e-6 && q.box.max.z > b.min.z + 1e-6 && q.box.min.y < b.max.y && q.box.max.y > b.min.y) bad.push(`${s.id}: ${q.tag} ${q.id} in it`);
      for (let z = b.min.z; z <= b.max.z; z += 0.5) {
        if (phys.terrainHeight(b.max.x, z) < b.max.y) bad.push(`${s.id}: a trench behind it ${at(b.max.x, z)}`);
        if (phys.terrainHeight(b.min.x, z) < b.min.y) bad.push(`${s.id}: its foot shows ${at(b.min.x, z)}`);
      }
    }
    expect(bad).toEqual([]);
    // (over its edge a body's middle hangs out by its half width at most, 0.35 m)
    const perch = plan.find((q) => q.name === 'perch')!.box;
    const [x, z] = K.perch.stand;
    expect([x > perch.min.x && x < perch.max.x, z > perch.min.z && z < perch.max.z]).toEqual([true, true]);
    expect(perch.min.x - 0.35).toBeGreaterThan(F.box.x1);
    expect([perch.max.y >= 60, perch.max.y <= 61], `its top at ${perch.max.y}`).toEqual([true, true]);
    expect(onGround(on.battles!.find((b) => b.groupId === F.group)!.ground!, x, z)).toBe(false);
    expect(room(x, perch.max.y, z), 'room to stand').toBe(true);
    // IT OVERLOOKS THE BASIN: the two behind the tower, the way in, the meadow before the stair
    const eye = { x: perch.min.x + 0.3, y: perch.max.y + 1.5, z };
    const sees = (p: { x: number; y: number; z: number }) => phys.lineOfSight(eye, { x: p.x, y: p.y + 1, z: p.z });
    for (const e of six(on).filter((q) => q.id === 2132 || q.id === 2133)) expect(sees(e.pos), `${e.id} from the perch`).toBe(true);
    expect(sees({ x: F.entry[0], y: phys.terrainHeight(...F.entry), z: F.entry[1] }), 'the way in').toBe(true);
  });

  it('THE REAL PLAYER comes along the east rim to the perch without a step on the battle\'s ground, and leaps from it on to the tower over the upper archer', () => {
    const { ground } = on.battles!.find((b) => b.groupId === F.group)!;
    const sim = new Sim(on);
    const [from, next] = RIM;
    const p = createPlayer({ spawn: { x: from.x, y: phys.terrainHeight(from.x, from.z) + 0.05, z: from.z }, yaw: Math.atan2(next.x - from.x, next.z - from.z), autoRespawn: false });
    sim.add(p);
    const way = driveRoute(sim, p, RIM, { legTimeout: 8, arrive: 0.9, sneak: true, onStep: () => (onGround(ground!, p.pos.x, p.pos.z) ? `on the battle's ground at ${at(p.pos.x, p.pos.z)}` : null) });
    expect(way.failure).toBeNull();
    const perch = watchRocks(phys.terrain).find((q) => q.name === 'perch')!.box;
    expect(Math.abs(p.pos.y - perch.max.y), `he stands ${p.pos.y.toFixed(2)} high at ${at(p.pos.x, p.pos.z)}`).toBeLessThan(0.1);
    // THE LEAP (nobody but him is in this sim: the archer is his post). On the way he is over her head, near enough for the plunge
    const archer = six(on).find((e) => e.id === 2130)!.pos;
    const over: number[] = [];
    const step = sim.step.bind(sim);
    sim.step = (...a) => {
      const ctx = step(...a);
      const gap = p.pos.y - (archer.y + 1.7);
      if (apart([p.pos.x, p.pos.z], [archer.x, archer.z]) <= COMBAT.assassinAboveRadius && gap >= COMBAT.assassinAboveMin && gap <= COMBAT.assassinAboveMax) over.push(gap);
      return ctx;
    };
    longJump(sim, p, { target: archer, rise: 2, onto: 'solid' });
    expect(over.length, `never over her head; he ends at ${at(p.pos.x, p.pos.z)}, ${p.pos.y.toFixed(1)}`).toBeGreaterThan(0);
  }, T);

  it('THE REAL PLAYER leaves the perch another way too: down on to the stair\'s last flight and in to the top floor; and south over the ledges and the rock to the bridge', () => {
    const perch = watchRocks(phys.terrain).find((q) => q.name === 'perch')!.box;
    const floor = on.solids.find((s) => s.tag === 'watch-floor')!.box.max.y;
    const rig = (x: number, z: number, to: P2) => {
      const sim = new Sim(on);
      const p = createPlayer({ spawn: { x, y: perch.max.y + 0.05, z }, yaw: Math.atan2(to[0] - x, to[1] - z), autoRespawn: false });
      sim.add(p);
      return { sim, p };
    };
    const points = (l: readonly P2[]) => l.map(([x, z]) => ({ x, z }));
    // (the stair's flight on the east side: headings −180 to −262, up the middle of its treads and in through the arrival)
    const flight = [-190, -200, -210, -220, -230, -240, -250].map((a) => watchAt(a, 5.8));
    const down = rig(122.5, 456, flight[0]);
    const up = driveRoute(down.sim, down.p, [{ x: 122.5, z: 456 }, { x: flight[0][0], z: flight[0][1], move: 'gap' }, ...points([...flight.slice(1), watchAt(-255, 5), watchAt(-254, 3), [C.x, C.z]])], { legTimeout: 8, arrive: 0.9 });
    expect([up.failure, Math.abs(down.p.pos.y - floor) < 0.3], `by the stair: he ends at ${at(down.p.pos.x, down.p.pos.z)}, ${down.p.pos.y.toFixed(1)}`).toEqual([null, true]);
    const loop = watchTrails()[2].line;
    const home = rig(120.5, 456, [120.5, 452]);
    const south = driveRoute(home.sim, home.p, [{ x: 120.5, z: 456 }, ...points([[120.5, 452], [120.5, 448], [120.5, 444], [120.5, 440.2]]), { x: 120.8, z: 430.5, move: 'gap' }, ...points([[118.8, 429], [112.5, 433], ...loop.filter(([, z]) => z < 433)])], { legTimeout: 8 });
    expect(south.failure).toBeNull();
  }, T);

  // THE CAPTAIN's AND THE LEAD's RULE: Gate 9 and the seal stay unbypassable. The top floor stands about 66 m high some 22 m from the west cliff, whose
  // rim is about as high: only the measured reach decides. RED HERE means a jump from the tower crosses it: `WATCH.floor.top` is the height to lower
  it("NO WAY PAST GATE 9: with the tower the player's reach gains no place on the west cliff, beyond it, or north of the waterfall", () => {
    const fort = on.forts.find((f) => f.id === 3)!;
    const dom = { x0: 40, z0: 415, x1: 130, z1: 560 };
    const doors = [...(fort.gate ? [fort.gate] : []), ...(fort.seal ?? [])];
    const entry = { x: 99, y: phys.terrainHeight(99, 430), z: 430 };
    const floor = on.solids.find((s) => s.tag === 'watch-floor')!.box.max.y;
    const starts = [entry]; // (no checkpoint: one beyond the gate would make the search prove nothing)
    const was = { ...CLOSURE_OPTS };
    CLOSURE_OPTS.phase = 'never'; // (Phase comes with the Ronin's fall)
    try {
      const before = searched(reachClosure(off, dom, starts, doors), 'without the Watch');
      // (from its top floor and from the perch too: the proof must not hang on whether the search finds the way up)
      const [px, pz] = WATCH.rock.perch.stand, perch = watchRocks(phys.terrain).find((q) => q.name === 'perch')!.box.max.y;
      const after = searched(reachClosure(on, dom, [...starts, { x: C.x, y: floor, z: C.z }, { x: px, y: perch, z: pz }], doors), 'with the Watch');
      const key = (n: Closure['nodes'][number]) => `${Math.floor(n.x)},${Math.floor(n.z)},${n.y.toFixed(1)}`;
      const old = new Set(before.nodes.filter((_, i) => before.reached[i]).map(key));
      expect(after.nodes.some((n, i) => after.reached[i] && n.solid?.tag === 'watch-floor'), 'the search stood on the top floor').toBe(true);
      expect(after.nodes.some((n, i) => after.reached[i] && n.solid && ours(n.solid) && n.y === perch), 'the search stood on the perch').toBe(true);
      const beyond = after.nodes.flatMap((n, i) => (after.reached[i] && ((n.x < 78 && n.z > 433) || n.z > 537) && !old.has(key(n)) ? [i] : []));
      const gone = before.nodes.filter((n, i) => before.reached[i] && ((n.x < 78 && n.z > 433) || n.z > 537)).length;
      console.log(`WATCH reach: ${old.size} places without it, ${gone} of them on the cliff side or north of the fall; with it ${beyond.length} new ones there`);
      expect(beyond.slice(0, 3).map((i) => after.chain(i).join(' > '))).toEqual([]);
    } finally {
      Object.assign(CLOSURE_OPTS, was);
    }
  }, T);

  it('switched off, nothing of it exists', () => {
    expect(off.solids.filter((s) => s.tag?.startsWith('watch-') || (s.tag?.startsWith(HEART_WELL.tag) && apart(mid(s), WATCH.well.at) < 1)).map((s) => s.id)).toEqual([]);
    expect(off.decor.filter((d) => d.tag === HEART_WELL.tag && apart([d.pos.x, d.pos.z], WATCH.well.at) < 1)).toEqual([]);
    expect((off.paths ?? []).filter((p) => p.id.startsWith('watch-'))).toEqual([]);
    expect(six(off)).toEqual([]);
    expect(off.spawns.enemies.filter((e) => e.groupId === F.group)).toEqual([]);
    expect((off.battles ?? []).filter((b) => b.groupId === F.group)).toEqual([]);
    expect([...off.solids, ...off.decor].filter(ours).map((q) => q.id)).toEqual([]);
    expect(new Set(on.solids.map((s) => s.id)).size, 'a solid id used twice').toBe(on.solids.length);
    expect(new Set(on.decor.map((d) => d.id)).size, 'a decor id used twice').toBe(on.decor.length);
    // (and on, it changes no enemy that was there)
    expect(on.spawns.enemies.filter((e) => !IDS.includes(e.id))).toEqual(off.spawns.enemies);
  });
});
