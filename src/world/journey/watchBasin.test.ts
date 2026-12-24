// THE WATCH IN THE RIVER BASIN (watchTower.ts), on the ground the game ships (seed 1): where its tower and well stand, the open circle and the two
// woods, the trails in and back, the battle for the well and its six; that the tower opens NO WAY past Gate 9 and the Hollow Ronin's seal; and that
// nothing of it exists with its switch off.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { battleProblems, onGround } from '../../mechanics/shared/battle';
import { CLOSURE_OPTS, reachClosure, type Closure } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { searched } from '../ascent/reachPins.testkit';
import { HEART_WELL } from './heartWell';
import { lateOwn, within, type LateOwn } from './latePieces.testkit';
import { WATCH, WATCH_FIGHT, WATCH_ON, watchTrails } from './watchTower';

const T = 1_800_000;
const C = WATCH.c, F = WATCH_FIGHT;
const IDS = [2130, 2131, 2132, 2133, 2134, 2135];
type Solid = Level['solids'][number];
type P2 = readonly [number, number];
const mid = ({ box: b }: Solid): P2 => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const at = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
const TREES = new Set<string>(['pine', 'maple', 'blossom', 'bamboo']);
const UNDERGROWTH = new Set<string>(['grass', 'reeds', 'rock']);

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
    expect(maples.length).toBeGreaterThanOrEqual(6);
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
    expect(trunks.filter((q) => toLine(...q) < 2).map((q) => at(...q)), 'a trunk in the view').toEqual([]);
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
      // (from its top floor too: the proof must not hang on whether the search finds the stair)
      const after = searched(reachClosure(on, dom, [...starts, { x: C.x, y: floor, z: C.z }], doors), 'with the Watch');
      const key = (n: Closure['nodes'][number]) => `${Math.floor(n.x)},${Math.floor(n.z)},${n.y.toFixed(1)}`;
      const old = new Set(before.nodes.filter((_, i) => before.reached[i]).map(key));
      expect(after.nodes.some((n, i) => after.reached[i] && n.solid?.tag === 'watch-floor'), 'the search stood on the top floor').toBe(true);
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
    // (and on, it changes no enemy that was there)
    expect(on.spawns.enemies.filter((e) => !IDS.includes(e.id))).toEqual(off.spawns.enemies);
  });
});
