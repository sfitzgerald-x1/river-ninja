// THE FORTRESS's INDOOR MAZE, STAGE 1 (`innerMaze.ts`), on the finished level of seed 1, built once: its share of the solids, its copings, its shrine
// beside the untouched sanmon shrine, and the real player on foot from before the open gate through every room to gate 1, and up to the beams.
// STAGE 2 (`innerMazeBattle.ts`): the first two rooms' twelve at their posts, their battles, and their doors, shut until the last of a room has fallen.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates, barredGateProblems, courtFloor, LIFT_CLEAR_S, memberIds, OUT_S } from '../../../core/barredGates';
import { FIXED_DT, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { createPlayer, type Player } from '../../../mechanics/player';
import { onGround } from '../../../mechanics/shared/battle';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretchRecord';
import { palaceLift } from './graph';
import { INNER_MAZE as M, type MazeRect } from './innerMaze';
import { MAZE_ENTRY_BARS, MAZE_GROUPS, MAZE_POSTS, placeInnerMazeBattles } from './innerMazeBattle';
import { PALACE_BY } from './kit';

const T = 600_000;
let L: Level, ph: PhysicsWorld, up: number, floor: number;
beforeAll(() => {
  L = buildJourney(1);
  ph = new PhysicsWorld(L);
  up = palaceLift(L);
  floor = M.floor + up;
}, T);

const body = (x: number, y: number, z: number, r: number = BODY.player.radius) => box3(x - r, y + 0.02, z - r, x + r, y + BODY.player.height, z + r);
const within = (r: MazeRect, p: { x: number; z: number }) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1;

/** the real player on foot, forward only, from the first point to each next one; the places he was at, and where he stopped short */
function walk(way: readonly (readonly [number, number])[], y: number): { at: { x: number; y: number; z: number }[]; stopped: string | null } {
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } }), p = createPlayer({ spawn: { x: way[0][0], y: y + 0.02, z: way[0][1] }, yaw: 0 });
  sim.add(p);
  const at: { x: number; y: number; z: number }[] = [];
  for (const [x, z] of way.slice(1)) {
    let n = 0;
    for (; n < 900 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4; n++) {
      const i = emptyInput();
      i.cameraYaw = yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z });
      // (the last metre slowly: he runs 9 m/s and would circle the point)
      i.move = { x: 0, y: Math.hypot(x - p.pos.x, z - p.pos.z) < 1.5 ? 0.4 : 1 };
      i.down.forward = true;
      sim.step(i, FIXED_DT);
      at.push({ ...p.pos });
    }
    if (n === 900) return { at, stopped: `on the way to (${x}, ${z}) at (${p.pos.x.toFixed(2)}, ${(p.pos.y - up).toFixed(2)}, ${p.pos.z.toFixed(2)})` };
  }
  return { at, stopped: null };
}

describe("the fortress's indoor maze, stage 1", () => {
  it('stays in its share of solids', () => {
    const mine = L.solids.filter((s) => s.tag?.startsWith('maze-')).length;
    console.log(`INNER MAZE: ${mine} solids of its own, ${L.solids.length} on the map`);
    expect(mine).toBeGreaterThan(80);
    expect(mine).toBeLessThanOrEqual(220);
    expect(L.solids.length).toBeLessThanOrEqual(8100);
  });

  it('its copings pass the slide-off rules', () => {
    expect(L.solids.filter((s) => s.tag === 'maze-roof' && s.slideTop).length).toBe(4);
    expect(slideTopProblems(L)).toEqual([]);
  });

  it('its shrine stands free on the floor, and the sanmon shrine where it was', () => {
    const inner = L.checkpoints.filter((c) => c.id === M.shrine.id), sanmon = L.checkpoints.filter((c) => c.id === 22);
    expect(inner).toHaveLength(1);
    expect(inner[0]).toMatchObject({ shrine: true, name: 'Inner Keep shrine', pos: { x: -5.5, y: floor, z: M.shrine.z } });
    const { x, y, z } = inner[0].pos;
    expect(ph.groundHeight(x, z, y + 0.5).y).toBeCloseTo(y, 3);
    expect(ph.isFree(body(x, y, z))).toBe(true);
    expect(sanmon).toHaveLength(1);
    expect(sanmon[0]).toMatchObject({ shrine: true, name: 'Sanmon shrine', pos: { x: 30, y: 68 + up, z: 797 } });
    // (he comes to them in this order: `previousShrinePos` reads the list's)
    expect(L.checkpoints.indexOf(inner[0])).toBeLessThan(L.checkpoints.indexOf(sanmon[0]));
  });

  it('every room is level, and nobody is posted in a wall', () => {
    const off: string[] = [];
    for (const r of Object.values(M.rooms)) for (let x = r.x0 + 0.1; x < r.x1; x += 0.5) for (let z = r.z0 + 0.1; z < r.z1; z += 0.5) {
      const flight = (within(M.doors.entry, { x, z: 752.5 }) && z < 755) || (within(M.doors.exit, { x, z: 787.5 }) && z > 784);
      const y = ph.groundHeight(x, z, floor + 0.05).y;
      if (!flight && Math.abs(y - floor) > 1e-3) off.push(`${r.name} (${x.toFixed(1)}, ${z.toFixed(1)}): ${(y - up).toFixed(2)}`);
    }
    expect(off).toEqual([]);
    const { outer: O } = M, posted = L.spawns.enemies.filter((e) => within(O, e.pos));
    // (the old outer court's six are gone: the rooms have their own people, below, and nobody else)
    const rooms: number[] = Object.values(MAZE_GROUPS);
    expect(posted.filter((e) => !rooms.includes(e.groupId)).map((e) => e.id)).toEqual([]);
    expect(posted.filter((e) => !ph.isFree(body(e.pos.x, e.pos.y, e.pos.z, 0.5)) || Math.abs(ph.groundHeight(e.pos.x, e.pos.z, e.pos.y + 0.5).y - e.pos.y) > 0.01).map((e) => e.id)).toEqual([]);
  });

  it('the real player walks in at the open gate and through every room to gate 1', () => {
    // (from the middle of the gate's opening, x 24 … 28: (29, 750) lies inside the gatehouse's east post)
    const { at, stopped } = walk([[26, 746], ...M.way, [28, 789]], 63 + up);
    expect(stopped).toBeNull();
    const R = M.rooms, order: MazeRect[] = [R.entry, R.guard, R.stores, R.gallery, R.beams, R.shrine, R.armoury, R.knights, R.exit];
    const first = order.map((r) => at.findIndex((p) => within(r, p)));
    expect(first.every((n) => n >= 0)).toBe(true);
    expect(first).toEqual([...first].sort((a, b) => a - b));
    const end = at[at.length - 1];
    expect(end.z).toBeGreaterThan(788.5);
    expect(Math.abs(end.y - 68 - up)).toBeLessThan(0.25);
  }, T);

  it('all four corner towers in room 3 are 3x3 m at +2.9 m, clear of doors, mutually visible top-to-top, and reachable in one jump + pull', () => {
    const T0 = M.towers;
    expect(T0.rects).toHaveLength(4);
    const tops = T0.rects.map((r) => ({ x: (r.x0 + r.x1) / 2, y: T0.top + up + 1.35, z: (r.z0 + r.z1) / 2, name: r.name }));
    // All 6 tower-to-tower sightlines unobstructed
    for (let i = 0; i < tops.length; i++) for (let j = i + 1; j < tops.length; j++) {
      expect(ph.lineOfSight(tops[i], tops[j]), `LOS ${tops[i].name} <-> ${tops[j].name}`).toBe(true);
    }
    // Single jump + ledge-pull from the floor reaches every tower top
    for (const tw of T0.rects) {
      const cx = (tw.x0 + tw.x1) / 2, cz = (tw.z0 + tw.z1) / 2;
      const side = tw.climb[0], sx = side === '+x' ? tw.x1 + 0.9 : side === '-x' ? tw.x0 - 0.9 : cx, sz = side === '+z' ? tw.z1 + 0.9 : side === '-z' ? tw.z0 - 0.9 : cz;
      const yaw = Math.atan2(cx - sx, cz - sz);
      const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: sx, y: floor, z: sz }, yaw });
      sim.add(p);
      let reached = false;
      for (let k = 0; k < 180; k++) {
        const inp = emptyInput();
        inp.cameraYaw = yaw;
        inp.move = { x: 0, y: 1 };
        inp.down.forward = true;
        if (k === 5 || k === 35) { inp.pressed.jump = true; inp.down.jump = true; }
        else if (k > 5 && k < 70) inp.down.jump = true;
        sim.step(inp, FIXED_DT);
        if (p.pos.y >= T0.top + up - 0.15 && p.pos.x >= tw.x0 && p.pos.x <= tw.x1 && p.pos.z >= tw.z0 && p.pos.z <= tw.z1) { reached = true; break; }
      }
      expect(reached, `climb ${tw.name} tower from (${sx}, ${sz})`).toBe(true);
    }
  }, T);
});

describe('stage 2: rooms 1 and 2 real battles and barred doors', () => {
  type XZ = { x: number; z: number };
  const ROOMS = [
    { group: MAZE_GROUPS.guard, gate: 31, class: 'blade', ids: [3500, 3501, 3502, 3503, 3504, 3505], from: (p: XZ) => p.x - 36, out: M.doors.d1, into: M.doors.guard, stand: { x: 38, z: 756 } },
    { group: MAZE_GROUPS.stores, gate: 32, class: 'phantom', ids: [3506, 3507, 3508, 3509, 3510, 3511], from: (p: XZ) => p.z - 771, out: M.doors.d2, into: M.doors.d1, stand: { x: 41, z: 773 } },
  ];
  const of = (group: number) => L.spawns.enemies.filter((e) => e.groupId === group);
  const gate = (id: number) => L.barredGates!.find((g) => g.id === id)!;

  it('all twelve stand on the floor, clear of everything, 5 m or more from the door he comes in by', () => {
    for (const r of ROOMS) {
      const its = of(r.group);
      expect(its.map((e) => e.id)).toEqual(r.ids);
      for (const e of its) {
        const { x, y, z } = e.pos, under = ph.groundHeight(x, z, y + 0.5);
        expect(e, `${e.id}`).toMatchObject({ leg: 4, kind: 'ninja', class: r.class });
        expect(y, `${e.id}: his height`).toBeCloseTo(floor, 6);
        expect(under.y, `${e.id}: the floor under him`).toBeCloseTo(y, 3);
        expect(under.solid?.slideTop ?? false, `${e.id}: on a top that sheds`).toBe(false);
        expect(ph.isFree(body(x, y, z, 0.5)), `${e.id}: clear of solids`).toBe(true);
        expect(r.from(e.pos), `${e.id}: m from the door`).toBeGreaterThanOrEqual(5);
      }
    }
    // (none of the guardroom's looks toward its door, in the west)
    for (const e of of(MAZE_GROUPS.guard)) expect(Math.sin(e.yaw), `${e.id}`).toBeGreaterThan(-1e-6);
  });

  it('each room is one closed battle, everybody of it on its ground; placed once, and in the record', () => {
    for (const r of ROOMS) {
      const its = L.battles!.filter((b) => b.groupId === r.group);
      expect(its).toHaveLength(1);
      expect(its[0]).toMatchObject({ room: true, gap: 0.5 });
      expect(of(r.group).filter((e) => !onGround(its[0].ground!, e.pos.x, e.pos.z)).map((e) => e.id)).toEqual([]);
    }
    const count = () => [L.spawns.enemies.length, L.battles!.length, L.barredGates!.length], was = count();
    placeInnerMazeBattles(L);
    expect(count()).toEqual(was);
    const noted = (STRETCH_OF.get(L)?.replaced ?? []).filter((q) => q.kind === 'enemy' && q.by === PALACE_BY && q.added).map((q) => q.id);
    for (const e of MAZE_POSTS) expect(noted.filter((id) => id === e.id), `${e.id}`).toHaveLength(1);
  });

  it('each way out has its bar, from jamb to jamb and from under the floor to the lintel, and waits for its own six', () => {
    expect(barredGateProblems(L)).toEqual([]);
    for (const r of ROOMS) {
      const g = gate(r.gate), inside = courtFloor(ph, g.court);
      expect(g).toMatchObject({ look: 'doors', groups: [r.group] });
      expect([...memberIds(L, g)].sort()).toEqual(r.ids);
      // (off the floor the gate knows, a member stops counting after OUT_S, and the gate opens by itself)
      expect(of(r.group).filter((e) => !inside(e.pos).size).map((e) => e.id), `gate ${r.gate}: who is off its court's floor`).toEqual([]);
      const entry = MAZE_ENTRY_BARS.find((b) => b.groupId === r.group)!;
      // (the entry bars are no part of the level: the valley's lift does not raise them)
      for (const { bar, d, lift } of [{ bar: g.bar[0], d: r.out, lift: up }, { bar: entry.bar, d: r.into, lift: 0 }]) {
        const alongX = d.way[1] === 'z';
        expect(alongX ? [bar.min.x, bar.max.x] : [bar.min.z, bar.max.z]).toEqual(alongX ? [d.x0, d.x1] : [d.z0, d.z1]);
        expect(alongX ? [bar.min.z, bar.max.z] : [bar.min.x, bar.max.x]).toEqual(alongX ? [d.z0 + 0.25, d.z1 - 0.25] : [d.x0 + 0.25, d.x1 - 0.25]);
        expect(bar.max.y).toBeCloseTo(d.head + lift, 6);
        expect(bar.min.y).toBeLessThan(M.floor + lift);
      }
    }
  });

  it('a door stays shut while one of its six lives, and opens when the last has fallen', () => {
    const ids = ROOMS.flatMap((r) => r.ids), groups: number[] = ROOMS.map((r) => r.group), warned: string[] = [];
    // he waits outside, before the open gate
    const spawns = { ...L.spawns, player: { x: 26, y: 63 + up + 0.02, z: 746 }, playerYaw: 0, enemies: L.spawns.enemies.filter((e) => ids.includes(e.id)) };
    const level: Level = structuredClone({ ...L, spawns, battles: L.battles!.filter((b) => groups.includes(b.groupId)), barredGates: ROOMS.map((r) => gate(r.gate)) });
    const sim = new Sim(level), p = components.createPlayer(sim, level) as unknown as Player;
    const gates = new BarredGates(sim, { warn: (m) => warned.push(m) });
    components.spawnSome(sim, level, level.spawns.enemies);
    const wait = (s: number) => {
      for (let n = Math.round(s / FIXED_DT); n > 0; n--) {
        p.health.hp = p.health.max;
        sim.step(emptyInput(), FIXED_DT);
        gates.step();
      }
    };
    const left = (its: readonly number[]) => sim.actors.filter((a) => its.includes(a.id) && a.hp() > 0);
    /** he strikes from inside the room (no blow passes a battle's edge) until only `keep` of its six live */
    const fell = (r: (typeof ROOMS)[number], keep: number) => {
      for (let n = 0; n < 1500 && left(r.ids).length > keep; n++) {
        const ctx = sim.context(emptyInput(), FIXED_DT);
        p.teleport({ x: r.stand.x, y: floor + 0.02, z: r.stand.z }, ctx, 0);
        for (const a of left(r.ids).slice(keep)) deliverHit(ctx, a, makeHit(p, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
        wait(FIXED_DT);
      }
      expect(left(r.ids), `group ${r.group}: still alive`).toHaveLength(keep);
    };

    // (longer than the gates take to let go of somebody they cannot place)
    wait(OUT_S + LIFT_CLEAR_S + 2);
    expect(left(ids)).toHaveLength(12);
    expect(gates.openedIds()).toEqual([]);
    const opened: number[] = [];
    for (const r of ROOMS) {
      fell(r, 1);
      wait(LIFT_CLEAR_S + 1);
      expect(gates.openedIds(), `gate ${r.gate} with one of its six alive`).toEqual(opened);
      fell(r, 0);
      wait(LIFT_CLEAR_S + 0.5);
      opened.push(r.gate);
      expect(gates.openedIds(), `gate ${r.gate} with all six fallen`).toEqual(opened);
    }
    expect(warned).toEqual([]);
  }, T);
});
