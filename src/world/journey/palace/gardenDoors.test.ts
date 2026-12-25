// THE GARDEN's FOUR GATES (`gardenDoors.ts`) in the real garden, at the heights the palace is built at (`asBuilt`): all four lie flush in the garden's outer wall and their rooms are closed; round autumn's the wall steps forward; shut
// nobody gets in, open the way is as wide as planned, and winter's stone rolls clear of everything and takes nobody with it. Every row has its control: the same measurement where the thing is wrong.
// (SPRING's, SUMMER's AND WINTER's ROOMS NEED THEIR GROUND: until World Terrain has cut it to the garden's floor the hill stands in them, and the rows that go into a room fail)
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARROW_WALK } from './arrowWalk';
import { pagodaAt } from './courtPagoda';
import { DOOR_PARTS, doorPlaces, doorTag, stoneRolled, type DoorPlace } from './gardenDoors';
import { GARDEN_PLAN as P } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { HALL_FIRST_ON } from './hallIsFirst';
import { asBuilt } from './lift.testkit';
import { COURT, TEMPLE_COURT_OF, TEMPLE_COURT_ON } from './templeCourt';

const TIME = 1_800_000, F: number = P.floor, Q = P.doors.stone, E = SCENE_PARTS.edge;
const PLAYER = { r: BODY.player.radius, h: BODY.player.height };
const f2 = (v: number) => v.toFixed(2);

let L: Level, open: Level, ph: PhysicsWorld, free: PhysicsWorld, places: DoorPlace[], autumn: DoorPlace, stone: Solid[];
/** everything the gates are made of: what stands before and behind the walls, and what fills them over the openings */
let made: Solid[];
/** autumn's stretch of wall that steps forward, with what is left of the old wall behind its room; and how high the south wall beside it is */
let stretch: Solid[], beside: number;
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = asBuilt(() => buildJourney(1)); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  places = doorPlaces();
  autumn = places.find((d) => d.group === 3)!;
  const { added, partOf } = TEMPLE_COURT_OF.get(L)!;
  made = added.filter((s) => ['doors', "gates' openings in the walls"].includes(partOf.get(s.id) ?? ''));
  const { z0, z1 } = ARROW_WALK.gardenWall, F3 = autumn.forward!;
  stretch = made.filter(({ tag, box: { min, max } }) => ['court-wall', 'court-coping', 'court-roof'].includes(tag ?? '') && min.x > F3.x0 - 1e-6 && max.x < ARROW_WALK.g3.x0 + 1e-6 && min.z > z0 - 1e-6 && max.z < autumn.face + 1e-6);
  beside = Math.max(...L.solids.filter(({ box: { min, max } }) => min.x < F3.x0 - 1 && max.x > F3.x0 - 1 && min.z < (z0 + z1) / 2 && max.z > (z0 + z1) / 2).map((s) => s.box.max.y));
  const tags = new Set([...places.map((d) => doorTag(d.group)), DOOR_PARTS.shutter]);
  open = { ...L, solids: L.solids.filter((s) => !tags.has(s.tag ?? '')) };
  stone = L.solids.filter((s) => s.tag === doorTag(4));
  ph = new PhysicsWorld(L);
  free = new PhysicsWorld(open);
}, TIME);

/** a point before a gate: `u` along its face, `m` out of its shut leaves' front into the garden */
const at = (D: DoorPlace, u: number, m: number, y = F + 0.02): Vec3 => (D.into === '+z' ? { x: D.mid + u, y, z: D.leaf + m } : { x: D.into === '+x' ? D.leaf + m : D.leaf - m, y, z: D.mid + u });
/** how far before the shut leaves' front somebody stands; less than nothing: behind it */
const before = (D: DoorPlace, p: Vec3) => (D.into === '+z' ? p.z - D.leaf : D.into === '+x' ? p.x - D.leaf : D.leaf - p.x);
const inward = (D: DoorPlace) => (D.into === '+z' ? Math.PI : D.into === '+x' ? -Math.PI / 2 : Math.PI / 2);
const body = (p: Vec3, r: number, y0: number, y1: number) => box3(p.x - r, y0, p.z - r, p.x + r, y1, p.z + r);
function heading(yaw: number): InputState {
  const i = emptyInput();
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
function world(level: Level, p0: Vec3, yaw: number) {
  const sim = new Sim({ ...level, spawns: { player: p0, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: p0, yaw });
  sim.add(p);
  return { sim, p };
}
/** a point in a gate's wall: `u` along the face from its middle, `w` m BEHIND the face */
const inWall = (D: DoorPlace, u: number, w: number, y: number): Vec3 => (D.into === '+z' ? { x: D.mid + u, y, z: D.face - w } : { x: D.into === '+x' ? D.face - w : D.face + w, y, z: D.mid + u });
const holds = ({ box: { min, max } }: Solid, p: Vec3) => p.x > min.x && p.x < max.x && p.y > min.y && p.y < max.y && p.z > min.z && p.z < max.z;
/** how far a box stands out of the wall's face into the garden */
const standsOut = (D: DoorPlace, { box: { min, max } }: Solid) => (D.into === '+z' ? max.z - D.face : D.into === '+x' ? max.x - D.face : D.face - min.x);
/** ... and from where to where it goes along it, from the gate's middle */
const alongFace = (D: DoorPlace, { box: { min, max } }: Solid): [number, number] => (D.into === '+z' ? [min.x - D.mid, max.x - D.mid] : [min.z - D.mid, max.z - D.mid]);
const near = (D: DoorPlace, s: Solid, m = 15) => { const [a, c] = alongFace(D, s); return a < m && c > -m && Math.abs(standsOut(D, s)) < 12; };
/** is this place in a gate's opening, or in the berserker's niche, `m` m of its edge included? */
const inOpening = (D: DoorPlace, u: number, y: number, m = 0) => {
  const N = P.berserkerGate.walk;
  if (D.group === 4) return Math.hypot(u, y - F - Q.axle) < Q.mouth + m;
  return (Math.abs(u) < P.doors.half + m && y < F + P.doors.high + m) || (D.group === 1 && D.mid + u > N.z0 - m && D.mid + u < N.z1 + m && y > N.top - m && y < N.top + N.high + m);
};
/** WHERE A SMALL BOX GETS TO, step by step in every direction, from there: null if it is in something from the start. It goes no farther than where `end` holds; it is wider than its steps, so no wall is stepped over */
function reaches(w: PhysicsWorld, from: Vec3, end: (p: Vec3) => boolean): Vec3[] | null {
  const step = 0.25, r = 0.15, room = (p: Vec3) => w.isFree(body(p, r, p.y - r, p.y + r)), key = (p: Vec3) => [p.x - from.x, p.y - from.y, p.z - from.z].map((v) => Math.round(v / step)).join();
  if (!room(from)) return null;
  const all = [from], seen = new Set([key(from)]);
  for (let i = 0; i < all.length && all.length < 60_000; i++) {
    if (end(all[i])) continue;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const p = { x: all[i].x + dx * step, y: all[i].y + dy * step, z: all[i].z + dz * step };
      if (seen.has(key(p)) || !room(p)) continue;
      seen.add(key(p));
      all.push(p);
    }
  }
  return all;
}
const without = (gone: (s: Solid) => boolean): PhysicsWorld => new PhysicsWorld({ ...L, solids: L.solids.filter((s) => !gone(s)) });
const rolled = (by: number): Solid[] => stone.map((s) => ({ ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z + by, s.box.max.x, s.box.max.y, s.box.max.z + by) }));

describe("the garden's four gates", () => {
  it('all four lie flush in the outer wall, at most 5 cm off and parallel to it, without an exception', () => {
    expect(places.map((d) => d.group)).toEqual([1, 2, 3, 4]);
    expect(places.map((d) => d.face), "each face is the garden's own edge, autumn's the front of the wall that steps forward").toEqual([P.bounds.x1, P.bounds.z0, 839, P.bounds.x0]);
    // THE OPENING's EDGE, just outside it, at both ends and over its head: wall from 5 cm behind the face on, and nothing of it from 5 cm before the face on
    const off = (D: DoorPlace, by = 0) => {
      const rim: [number, number][] = D.group === 4
        ? Array.from({ length: 48 }, (_, k): [number, number] => [(Q.mouth + 0.15) * Math.sin((k * Math.PI) / 24), F + Q.axle + (Q.mouth + 0.15) * Math.cos((k * Math.PI) / 24)]).filter(([, y]) => y > F + 0.1)
        : [...[0.1, 1.3, 2.6, 3.8].flatMap((y): [number, number][] => [[-P.doors.half - 0.05, F + y], [P.doors.half + 0.05, F + y]]), ...[-2.9, -1, 1, 2.9].map((u): [number, number] => [u, F + P.doors.high + 0.05])];
      const wall = L.solids.filter((s) => s.tag === 'court-wall' && near(D, s, 60));
      return rim.filter(([u, y]) => !wall.some((s) => holds(s, inWall(D, u, by + 0.05, y))) || wall.some((s) => holds(s, inWall(D, u, by - 0.05, y)))).length;
    };
    expect(places.map((D) => off(D))).toEqual([0, 0, 0, 0]);
    expect(places.map((D) => off(D, 0.1) > 0 && off(D, -0.1) > 0), 'the control: a face 10 cm off, either way').toEqual([true, true, true, true]);
    // NOTHING ELSE OF A GATE STANDS OUT
    const may = new Set<string | undefined>([E.tag, DOOR_PARTS.trunk, doorTag(4)]), out = (D: DoorPlace, all: Solid[]) => all.filter((s) => near(D, s) && !may.has(s.tag) && standsOut(D, s) > 0.05).map((s) => `gate ${D.group}: ${s.tag} ${f2(standsOut(D, s))} m`);
    expect(made.length).toBeGreaterThan(60);
    expect(places.flatMap((D) => out(D, made))).toEqual([]);
    expect(out({ ...autumn, face: P.bounds.z0 }, made).length, "the control: autumn's, measured from the old wall behind it").toBeGreaterThan(5);
  });

  it('the shut leaves of spring stand in the face, the stone door of summer at the end of its cave, the leaves of autumn at the end of their passage', () => {
    const front = (D: DoorPlace) => Math.max(...L.solids.filter((s) => s.tag === doorTag(D.group)).map((s) => standsOut(D, s)));
    const [spring, summer, , winter] = places;
    expect(front(spring)).toBeLessThanOrEqual(0.001);
    expect(front(spring)).toBeGreaterThanOrEqual(-0.05);
    expect(front(summer)).toBeCloseTo(P.doors.places.find((p) => p.group === 2)!.leaf, 3);
    expect(front(autumn)).toBeCloseTo(-4.5, 3);
    expect(front(winter), "the control: winter's stone stands before its wall").toBeCloseTo(Q.gap + Q.thick, 3);
  });

  it('the wall is whole beside and over each of them: 10 m to either side, or as far as autumn’s stretch goes, its face has no step but the piers of the plan', () => {
    const { east, west, wide } = P.buttresses, TAGS = new Set(['court-wall', 'court-coping', DOOR_PARTS.tag, DOOR_PARTS.niche]);
    const steps = (D: DoorPlace, all: readonly Solid[]) => {
      const piers = D.group === 1 ? east : D.group === 4 ? west : [], wall = all.filter((s) => TAGS.has(s.tag ?? '') && near(D, s, 60)), bad: string[] = [];
      const [from, to] = D.forward ? [D.forward.x0 - D.mid, D.forward.x1 - D.mid] : [-10, 10], top = D.forward ? beside : F + 17.5;
      for (let u = -9.97; u < 10; u += 0.3) { // (this grid never falls on a seam between two pieces)
        if (u < from || u > to) continue;
        if (piers.some((z) => D.mid + u > z - 0.02 && D.mid + u < z + wide + 0.02)) continue; // (THE EXCEPTION: the outer walls' own piers, `buttresses`)
        for (let y = F + 0.23; y < top; y += 0.4) {
          if (inOpening(D, u, y, 0.15)) continue;
          if (!wall.some((s) => holds(s, inWall(D, u, 0.02, y)))) bad.push(`gate ${D.group}: open at ${f2(u)}, ${f2(y)}`);
          if (wall.some((s) => holds(s, inWall(D, u, -0.02, y)))) bad.push(`gate ${D.group}: proud at ${f2(u)}, ${f2(y)}`);
        }
      }
      return bad;
    };
    expect(places.flatMap((D) => steps(D, L.solids)).slice(0, 10)).toEqual([]);
    for (const D of places) {
      const p = inWall(D, 5, 0, F + 6), proud: Solid = { id: 9_000_000, material: 'stone', tag: 'court-wall', box: body(p, 0.3, F + 5, F + 7) };
      expect(steps(D, [...L.solids, proud]).some((q) => q.includes('proud')), 'the control: a stone 0.3 m proud of it').toBe(true);
      expect(steps(D, L.solids.filter((s) => !made.includes(s) || s.tag !== 'court-wall')).some((q) => q.includes('open')), 'the control: nothing over the opening').toBe(true);
    }
  });

  it('the rooms are closed: with its gate shut there is no way out of any, in no direction, not even upward', () => {
    /** the first place outside the room's own outline, or over its ceiling */
    const out = (w: PhysicsWorld, D: DoorPlace) => {
      const { house: H, inside: I } = D, top = F + (D.group === 4 ? Q.axle + Q.mouth : P.doors.high) + 0.5, away = (p: Vec3) => p.x < H.x0 || p.x > H.x1 || p.z < H.z0 || p.z > H.z1 || p.y > top || p.y < F - 0.5;
      const got = reaches(w, { x: (I.x0 + I.x1) / 2, y: F + 1, z: (I.z0 + I.z1) / 2 }, away);
      if (!got) return `gate ${D.group}: its room is not free`;
      const p = got.find(away);
      return p ? `gate ${D.group}: out at (${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})` : got.length < 200 ? `gate ${D.group}: only ${got.length} places` : 'closed';
    };
    expect(places.map((D) => out(ph, D))).toEqual(['closed', 'closed', 'closed', 'closed']);
    // THE CONTROLS: the gate open, and each room without its walls and ceiling (autumn's are the wall's own mass)
    const own = (s: Solid) => s.tag === DOOR_PARTS.tag || stretch.includes(s), bare = without(own), lidless = without((s) => own(s) && s.box.min.y > F + 1);
    for (const [what, w] of [['open', free], ['without its walls', bare], ['without its ceiling', lidless]] as const) expect(places.map((D) => out(w, D).includes('out at')), what).toEqual([true, true, true, true]);
  }, TIME);

  it('the berserker’s niche: he has room to stand in it, and the only way out of it is back into the garden', () => {
    const N = P.berserkerGate.walk, [x, z] = N.stand, D = places[0], from = { x: (D.face + N.x1) / 2, y: N.top + 1, z: D.mid };
    expect(free.groundHeight(x, z, N.top + 0.3).y).toBeCloseTo(N.top, 3);
    expect(free.isFree(body({ x, y: 0, z }, 0.45, N.top + 0.02, N.top + 1.95))).toBe(true);
    // (its corners, a little over its floor: open to the garden, stone behind)
    const away = (p: Vec3) => p.x < D.face || p.x > N.x1 || p.z < N.z0 || p.z > N.z1 || p.y < N.top || p.y > N.top + N.high;
    const through = (w: PhysicsWorld) => reaches(w, from, away)?.filter((p) => away(p) && p.x >= D.face).length;
    expect(through(free)).toBe(0);
    expect(reaches(free, from, away)!.some((p) => p.x < D.face), 'open toward the garden').toBe(true);
    expect(reaches(ph, from, away)!.some((p) => p.x < D.face), 'its shutter down: closed').toBe(false);
    expect(through(new PhysicsWorld({ ...open, solids: open.solids.filter((s) => s.tag !== DOOR_PARTS.niche) })), 'the control: without its back and sides').toBeGreaterThan(0);
  });

  it('NO PERCH beside spring’s gate: set down where its ledges were or on the trunks beside it, the real player is on the lawn within 2 s', () => {
    const tops = L.solids.filter((s) => s.tag === DOOR_PARTS.trunk).map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, y: s.box.max.y, z: (s.box.min.z + s.box.max.z) / 2 }));
    expect(tops.length).toBe(2);
    const four = [{ x: 111.6, y: F + E.up, z: 876.05 }, { x: 111.6, y: F + E.up, z: 883.95 }, ...tops];
    const down = (level: Level) => four.map((at) => {
      const { sim, p } = world(level, { ...at, y: at.y + 0.02 }, -Math.PI / 2);
      for (let k = 0; k < 2 / FIXED_DT; k++) sim.step(emptyInput(), FIXED_DT);
      return p.pos.y - F;
    });
    expect(down(L).filter((y) => y > 1)).toEqual([]);
    const held: Level = { ...L, solids: L.solids.map((s) => (s.tag === DOOR_PARTS.trunk ? { ...s, slideTop: false } : s)) };
    expect(down(held).filter((y) => y > 4).length, 'the control: tops that hold').toBe(2);
  }, TIME);

  it('NO PERCH beside summer’s gate either: set down where its two ledges were, he is on the lawn within 2 s', () => {
    for (const x of [49.8, 58.2]) {
      const { sim, p } = world(L, { x, y: F + E.up + 0.02, z: 833.4 }, 0);
      for (let k = 0; k < 2 / FIXED_DT; k++) sim.step(emptyInput(), FIXED_DT);
      expect(p.pos.y - F, `at x ${x}`).toBeLessThan(1);
    }
  }, TIME);

  it('ITS SHUTTER lies flush in the wall, closes the whole opening, and leaves nothing to stand on before it', () => {
    const N = P.berserkerGate.walk, D = places[0], all = L.solids.filter((s) => s.tag === DOOR_PARTS.shutter), y1 = N.top + N.high;
    expect(all.length).toBe(1);
    const { min, max } = all[0].box;
    expect([min.x, min.y, min.z, max.y, max.z].map((v) => +v.toFixed(3))).toEqual([D.face, N.top, N.z0, y1, N.z1]);
    /** a small box pushed from the garden straight at the wall, over the opening and half a metre beyond: how far it comes, and where one could stand in the last metre before the face, from the lintel up */
    const look = (w: PhysicsWorld) => {
      const deep: string[] = [], foot: string[] = [];
      for (let z = N.z0 - 0.5; z <= N.z1 + 0.5; z += 0.1) for (let y = N.top - 0.5; y <= y1 + 0.5; y += 0.1) {
        if (w.isFree({ min: { x: D.face + 0.03, y, z: z - 0.02 }, max: { x: D.face + 0.06, y: y + 0.04, z: z + 0.02 } })) deep.push(`${f2(y)}, ${f2(z)}`);
        for (const x of [D.face - 0.05, D.face - 0.3, D.face - 0.6]) if (!w.isFree({ min: { x: x - 0.02, y, z: z - 0.02 }, max: { x: x + 0.02, y: y + 0.04, z: z + 0.02 } })) foot.push(`${f2(x)}, ${f2(y)}, ${f2(z)}`);
      }
      return { deep, foot };
    };
    expect(look(ph)).toEqual({ deep: [], foot: [] });
    expect(look(free).deep.length, 'the control: without it the niche is open').toBeGreaterThan(1000);
  });

  it('the real player set down in the niche gets neither through it nor over the wall, whichever way he runs and jumps', () => {
    const N = P.berserkerGate.walk, [x, z] = N.stand;
    const tries = (level: Level) => Array.from({ length: 8 }, (_, d) => (d * Math.PI) / 4).map((yaw) => {
      const { sim, p } = world(level, { x, y: N.top + 0.02, z }, yaw);
      let far = -Infinity, high = -Infinity;
      for (let k = 0; k < 420; k++) {
        const i = heading(yaw);
        i.down.jump = k % 40 > 12;
        i.pressed.jump = k % 40 === 13 || k % 40 === 26;
        sim.step(i, FIXED_DT);
        far = Math.max(far, p.pos.x);
        high = Math.max(high, p.pos.y);
      }
      return { far, high };
    });
    // (only the shutter out: with the leaves under it out too he would run into the room)
    const lifted: Level = { ...L, solids: L.solids.filter((s) => s.tag !== DOOR_PARTS.shutter) }, got = tries(lifted);
    console.log('NICHE', JSON.stringify(got.map((q) => ({ far: +f2(q.far), high: +f2(q.high) }))));
    expect(Math.max(...got.map((q) => q.far))).toBeLessThan(N.x1);
    expect(COURT.east.top - Math.max(...got.map((q) => q.high)), 'm left under the top of the wall').toBeGreaterThan(3.6);
    expect(Math.max(...tries({ ...lifted, solids: lifted.solids.filter((s) => s.tag !== DOOR_PARTS.niche) }).map((q) => q.far)), 'the control: without its back he runs through').toBeGreaterThan(N.x1);
  }, TIME);

  it('open, the way is free for a knight from the room behind the leaves out into the garden', () => {
    const blocked = (w: PhysicsWorld, D: DoorPlace) => {
      const deep = D.into === '+z' ? D.inside.z1 - D.inside.z0 : D.inside.x1 - D.inside.x0, out: string[] = [], wide = D.group === 4 ? 2 : P.doors.half - 0.55, thick = D.group === 4 ? Q.thick : 0.4;
      for (let m = -(deep + thick) + 0.65; m <= Math.abs(D.face - D.leaf) + 2; m += 0.25) for (let u = -wide; u <= wide + 1e-6; u += wide / 4) {
        const p = at(D, u, m);
        if (!w.isFree(body(p, 0.5, F + 0.35, F + 2.05))) out.push(`gate ${D.group}: (${f2(p.x)}, ${f2(p.z)})`);
      }
      return out;
    };
    expect(places.flatMap((D) => blocked(free, D))).toEqual([]);
    expect(places.map((D) => blocked(ph, D).length > 0), 'the control: shut').toEqual([true, true, true, true]);
  });

  it('shut, the real player gets behind none of them, running and jumping at three places of each', () => {
    const farthest = (level: Level, D: DoorPlace, u: number) => {
      const yaw = inward(D), { sim, p } = world(level, at(D, u, 5), yaw);
      let least = Infinity;
      for (let k = 0; k < 270; k++) {
        const i = heading(yaw);
        i.down.jump = k % 70 > 30;
        i.pressed.jump = k % 70 === 31;
        sim.step(i, FIXED_DT);
        least = Math.min(least, p.pos.y < F + P.doors.high ? before(D, p.pos) : Infinity);
      }
      return least;
    };
    const us = [-1.9, 0, 1.9];
    expect(places.flatMap((D) => us.map((u) => ({ gate: D.group, u, m: farthest(L, D, u) }))).filter((q) => q.m < 0)).toEqual([]);
    expect(places.map((D) => farthest(open, D, 0) < -1), 'the control: open, he runs in').toEqual([true, true, true, true]);
  }, TIME);

  it("winter's stone is felt where it is seen: no corner of its courses more than 0.2 m outside the disc, and its mouth is covered", () => {
    const y = F + Q.axle, z = places.find((d) => d.group === 4)!.mid;
    const corners = stone.flatMap(({ box: { min, max } }) => [min.z, max.z].flatMap((cz) => [Math.max(min.y, F), max.y].map((cy) => Math.hypot(cz - z, cy - y))));
    expect(stone.length).toBeGreaterThan(8);
    expect(Math.max(...corners)).toBeLessThan(Q.r + 0.2);
    expect(Math.max(...corners), 'the control: not a smaller disc').toBeGreaterThan(Q.r - 0.05);
    const covered = (r: number) => Array.from({ length: 48 }, (_, k) => (k * Math.PI) / 24).every((a) => {
      const pz = z + r * Math.sin(a), py = y + r * Math.cos(a);
      return py < F || stone.some(({ box: q }) => pz > q.min.z && pz < q.max.z && py > q.min.y && py < q.max.y);
    });
    expect(covered(Q.mouth)).toBe(true);
    expect(covered(Q.r + 0.3), 'the control').toBe(false);
  });

  it("winter's mouth is round: at 48 places on its edge there is air 0.15 m inside and stone 0.15 m outside", () => {
    const y = F + Q.axle, D = places.find((d) => d.group === 4)!, x = (COURT.west.x0 + COURT.west.x1) / 2; // (in the middle of the wall itself)
    const wrong = (r: number) => Array.from({ length: 48 }, (_, k) => (k * Math.PI) / 24).filter((a) => {
      const solid = (q: number) => { const pz = D.mid + q * Math.sin(a), py = y + q * Math.cos(a); return !free.isFree(box3(x - 0.01, py - 0.005, pz - 0.005, x + 0.01, py + 0.005, pz + 0.005)); };
      return y + (r + 0.15) * Math.cos(a) > F + 0.1 && (solid(r - 0.15) || !solid(r + 0.15));
    }).length;
    expect(wrong(Q.mouth)).toBe(0);
    expect(wrong(Q.mouth + 0.5), 'the control').toBeGreaterThan(10);
  });

  it('it rolls 7 m in its time, starts and stops softly, and meets nothing on its way', () => {
    const T = P.doors.opens[4], way = Array.from({ length: 49 }, (_, k) => stoneRolled((T * k) / 48));
    expect(way[0]).toBeCloseTo(0, 6);
    expect(way[48]).toBeCloseTo(-7, 6);
    expect(way.every((v, k) => !k || v < way[k - 1])).toBe(true);
    expect(Math.abs(way[1])).toBeLessThan(0.02);
    const hits = (by: number) => rolled(by).flatMap(({ box: b }) => free.querySolids(box3(b.min.x + 0.005, Math.max(b.min.y, F + 0.05), b.min.z + 0.005, b.max.x - 0.005, b.max.y, b.max.z - 0.005)).map((s) => `${f2(by)} m: ${s.tag}`));
    expect([...new Set(way.flatMap(hits))]).toEqual([]);
    expect(hits(-8).length, 'the control: a metre farther it runs into the pier').toBeGreaterThan(0);
    // rolled aside, nothing of it stands before the mouth
    const z = places.find((d) => d.group === 4)!.mid;
    expect(Math.max(...rolled(way[48]).map((s) => s.box.max.z))).toBeLessThan(z - Q.mouth);
  });

  it('whoever stands in its way is pushed aside and never ends up in it', () => {
    const run = (from: Vec3, moving: boolean) => {
      const { sim, p } = world(open, from, 0);
      let deepest = 0;
      for (let k = 0; k < 200; k++) {
        const now = rolled(stoneRolled((k - 20) * FIXED_DT));
        if (moving) sim.physics.setDynamicSolids(now);
        sim.step(emptyInput(), FIXED_DT);
        for (const { box: b } of now) {
          if (b.max.y < p.pos.y + 0.1 || b.min.y > p.pos.y + PLAYER.h) continue;
          deepest = Math.max(deepest, Math.min(b.max.x - (p.pos.x - PLAYER.r), p.pos.x + PLAYER.r - b.min.x, b.max.z - (p.pos.z - PLAYER.r), p.pos.z + PLAYER.r - b.min.z));
        }
      }
      return { deepest, x: p.pos.x, y: p.pos.y, z: p.pos.z };
    };
    const D = places.find((d) => d.group === 4)!, x = D.face + Q.gap + Q.thick / 2, zs = [P.buttresses.west[0] + P.buttresses.wide + PLAYER.r + 0.05, 863.5, 865, 866.5, 868, 869.1];
    const ends = zs.map((z) => run({ x, y: F + 0.02, z }, true));
    console.log('STONE pushes him', JSON.stringify(ends.map((q, i) => ({ from: zs[i], in: +f2(q.deepest), to: [+f2(q.x), +f2(q.y), +f2(q.z)] }))));
    expect(ends.filter((q) => q.deepest > 0.15)).toEqual([]);
    expect(ends.filter((q) => Math.abs(q.y - F) > 0.6), 'he stays on the ground').toEqual([]);
    expect(run({ x, y: F + 0.02, z: 866 }, false).deepest, 'the control: a stone that is only drawn rolls through him').toBeGreaterThan(0.3);
  }, TIME);

  it('two edges at winter’s gate, none at the others’: room to stand on them, clear of the leaves, the trunks and the stone’s whole way; over them the wall goes on smoothly', () => {
    const edges = places.map((D) => made.filter((s) => s.tag === E.tag && near(D, s) && Math.abs(standsOut(D, s) - E.deep) < 1e-3));
    expect(edges.map((q) => q.length)).toEqual([0, 0, 0, 2]);
    for (const [i, D] of places.entries()) expect(edges[i].map((s) => Math.sign(alongFace(D, s)[0])).sort((a, b) => a - b), `gate ${D.group}: one on either side`).toEqual(D.group <= 3 ? [] : [-1, 1]);
    const moving = [...made.filter((s) => s.tag === DOOR_PARTS.trunk || places.some((d) => s.tag === doorTag(d.group))), ...Array.from({ length: 49 }, (_, k) => rolled(stoneRolled((P.doors.opens[4] * k) / 48))).flat()];
    const meets = (a: Solid, b: Solid) => (['x', 'y', 'z'] as const).every((k) => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]) > 1e-6);
    expect(edges.flat().filter((s) => moving.some((q) => meets(s, q))).length).toBe(0);
    const inWay: Solid = { ...edges[3][0], box: box3(P.bounds.x0, F + 2.4, 868, P.bounds.x0 + E.deep, F + E.up, 869.2) };
    expect(moving.some((q) => meets(inWay, q)), 'the control: an edge beside the mouth lies in the stone’s way').toBe(true);

    /** what is wrong with one: too high to catch from the ground, no room on it, or the wall's top over it too near for an outer wall */
    const wrong = (D: DoorPlace, { box: { min, max } }: Solid) => {
      const c = { x: (min.x + max.x) / 2, y: max.y, z: (min.z + max.z) / 2 }, back = inWall(D, (D.into === '+z' ? c.x : c.z) - D.mid, 0.4, 0);
      const up = max.y - ph.groundHeight(c.x, c.z, max.y - 0.35).y, on = ph.groundHeight(back.x, back.z, F + 40).y - max.y;
      return up <= E.up + 0.3 && ph.isFree(body(c, PLAYER.r, max.y + 0.02, max.y + PLAYER.h)) && on > 10.7 ? [] : [`gate ${D.group} at (${f2(c.x)}, ${f2(c.z)}): up ${f2(up)}, on ${f2(on)}`];
    };
    expect(places.flatMap((D, i) => edges[i].flatMap((s) => wrong(D, s)))).toEqual([]);
    const moved = edges[3].map((s): Solid => ({ ...s, box: box3(s.box.min.x - 1.5, s.box.min.y, s.box.min.z, s.box.max.x - 1.5, s.box.max.y, s.box.max.z) }));
    expect(moved.flatMap((s) => wrong(places[3], s)).length, 'the control: winter’s, 1.5 m farther back, in the wall').toBe(2);
  });

  it('where the wall steps forward round autumn’s gate there are 5 m or more of plain wall on either side of the opening, in one plane with it', () => {
    /** from the opening's edge outward: m of face, from the ground to the wall's top, without a step */
    const plain = (all: readonly Solid[], side: 1 | -1) => {
      const wall = all.filter((s) => ['court-wall', 'court-coping'].includes(s.tag ?? '') && near(autumn, s, 60));
      let m = 0.03;
      const whole = () => { for (let y = F + 0.23; y < beside; y += 0.4) { const u = side * (P.doors.half + m); if (!wall.some((s) => holds(s, inWall(autumn, u, 0.02, y))) || wall.some((s) => holds(s, inWall(autumn, u, -0.02, y)))) return false; } return true; };
      while (m < 30 && whole()) m += 0.1;
      return m;
    };
    expect(plain(L.solids, -1)).toBeGreaterThanOrEqual(5);
    expect(plain(L.solids, 1)).toBeGreaterThanOrEqual(5);
    const narrow = L.solids.map((s) => (stretch.includes(s) && s.box.min.x < autumn.mid - P.doors.half - 1 ? { ...s, box: box3(autumn.mid - P.doors.half - 1, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z) } : s));
    expect(plain(narrow, -1), 'the control: a front with 1 m of wall beside its opening, a house').toBeLessThan(1.2);
  });

  it('nothing of that stretch comes nearer than 3 m to the pagoda’s balcony', () => {
    const B = pagodaAt().balcony, off = ({ box: { min, max } }: Solid) => Math.hypot(Math.max(0, min.x - B.x1, B.x0 - max.x), Math.max(0, min.z - B.z1, B.z0 - max.z));
    expect(stretch.length).toBeGreaterThan(12);
    expect(Math.min(...stretch.map(off))).toBeGreaterThanOrEqual(3 - 1e-6);
    // (THE WESTERN EDGE is no part of the wall: right beside the opening, as far away as it can lie, it leaves 2.9 m)
    expect(Math.min(...made.filter((s) => s.tag === E.tag && near(autumn, s)).map(off))).toBeGreaterThan(2.9);
    expect(Math.min(...stretch.map((s) => off({ ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z + 0.1) }))), 'the control: 10 cm farther forward').toBeLessThan(3);
  });

  it('it is one mass with the way in and the south wall: as high in front as that wall, its whole top sheds, and nothing is hollow but the gate', () => {
    const F3 = autumn.forward!, g3 = ARROW_WALK.g3, { z0, z1 } = ARROW_WALK.gardenWall, T = P.terrace.floor;
    expect([F3.x1, T.z0], 'it meets the landing, and the nook behind that is filled up to gate 3’s house').toEqual([T.x0, g3.z1]);
    const bad = (w: PhysicsWorld) => {
      const out: string[] = [];
      for (let x = F3.x0 + 0.13; x < g3.x0; x += 0.25) for (let z = z1 + 0.13; z < (x < F3.x1 ? autumn.face : g3.z1); z += 0.25) {
        const g = w.groundHeight(x, z, F + 40), front = z > autumn.face - 1.5, what = `(${f2(x)}, ${f2(z)})`;
        if (!g.solid?.slideTop || g.y < beside - 1e-6 || (front && Math.abs(g.y - beside) > 1e-6)) out.push(`${what}: its top at ${f2(g.y)}`);
        const gate = x > autumn.mid - P.doors.half && x < autumn.mid + P.doors.half;
        for (let y = F + (gate ? P.doors.high : 0) + 0.11; y < g.y; y += 0.5) if (w.isFree(box3(x - 0.01, y - 0.01, z - 0.01, x + 0.01, y + 0.01, z + 0.01))) { out.push(`${what}: hollow at ${f2(y)}`); break; }
      }
      return out;
    };
    expect(bad(ph).slice(0, 5)).toEqual([]);
    expect(bad(without((s) => s.tag === 'court-roof' && stretch.includes(s))).length, 'the control: without its courses').toBeGreaterThan(0);
    // THE COURSES: none wider than the fence, each 0.3 m or more from the next, all falling toward the garden
    const tops = stretch.filter((s) => s.tag === 'court-roof' && s.box.max.x <= F3.x1 + 1e-6).sort((a, b) => a.box.min.z - b.box.min.z);
    expect(tops.map((s) => +(s.box.max.y - beside).toFixed(3))).toEqual([1.05, 0.7, 0.35]);
    expect(Math.max(...tops.map((s) => s.box.max.z - s.box.min.z))).toBeLessThanOrEqual(1.5 + 1e-6);
    // THE LANE's SIDE: half a metre of the old wall is left behind the room, from the ground up
    const lane = (w: PhysicsWorld) => Array.from({ length: 24 }, (_, k) => autumn.room.x0 + 0.125 + k * 0.25).filter((x) => [0.2, 1.5, 2.6, 3.8].some((y) => w.isFree(box3(x - 0.05, F + y - 0.05, z0 + 0.05, x + 0.05, F + y + 0.05, autumn.room.z0 - 0.05)))).length;
    expect(autumn.room.z0 - z0).toBeCloseTo(0.5, 6);
    expect(lane(ph)).toBe(0);
    expect(lane(without((s) => stretch.includes(s))), 'the control').toBe(24);
  });

  it('the real player let go 2 m over that stretch does not stay up there, whichever way he holds', () => {
    const F3 = autumn.forward!, zs = [833.75, 835.25, 836.75, 838.25], stays = (level: Level, xs: number[]) => {
      const up: string[] = [];
      for (const x of xs) for (const z of zs) for (let d = 0; d <= 8; d++) {
        const yaw = (d * Math.PI) / 4, { sim, p } = world(level, { x, y: beside + 3.05, z }, yaw);
        let down = false;
        for (let k = 0; k < 360 && !down; k++) { sim.step(d < 8 ? heading(yaw) : emptyInput(), FIXED_DT); down = p.pos.y < beside - 4; }
        if (!down) up.push(`from (${x}, ${z}) toward ${d < 8 ? d * 45 : 'nothing'}: at (${f2(p.pos.x)}, ${f2(p.pos.y)}, ${f2(p.pos.z)})`);
      }
      return up;
    };
    expect(stays(L, [F3.x0 + 1, autumn.mid, F3.x1 - 1])).toEqual([]);
    expect(stays({ ...L, solids: L.solids.map((s) => (stretch.includes(s) ? { ...s, slideTop: false } : s)) }, [autumn.mid]).length, 'the control: a top that does not shed').toBeGreaterThan(0);
  }, TIME);

  it('both who come out through autumn’s door have room behind it, with a body of 0.5 m either way', () => {
    const I = autumn.inside, z = (I.z0 + I.z1) / 2, fits = (w: PhysicsWorld, at: number) => [-1.2, 1.2].map((u) => w.isFree(body({ x: autumn.mid + u, y: 0, z: at }, 0.5, F + 0.02, F + 2.05)));
    expect(fits(ph, z)).toEqual([true, true]);
    expect(fits(ph, z - 0.7), 'the control: 0.7 m farther back they stand in the wall').toEqual([false, false]);
  });
});
