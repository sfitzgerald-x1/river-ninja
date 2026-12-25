// EVERY HIDDEN FIND CAN BE WALKED UP TO. He takes a find from at most 1 m below it (finds.ts; it was 2 m), and nobody may lose one by
// that: the real player walks and runs at every find of the finished level, from each of 16 sides he can come from, without a jump.
// No find is named here: one that is added later is covered by itself.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, type Find, type Level, type Solid } from '../core/contract';
import { box3, type Box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { isUnstandableTop } from '../mechanics/shared/kinematics';
import { MOVE } from '../mechanics/shared/tuning';
import { Finds } from './finds';
import { PICKUP_HEIGHT, PICKUP_RADIUS } from './pickups';
import { chooseLevel } from './registry';

/** The pages looked at, by their query (without the seed). A branch whose finds need another page adds its own: 'town=1&wood=1'. */
const PAGES = [''];
const SEEDS = [1, 2, 3];
const CASES = PAGES.flatMap((page) => SEEDS.map((seed) => ({ page, seed })));
const T = 600_000;

const SIDES = 16;
/** m: he starts this far out, and is asked about every `STEP` on his way. */
const [NEAR, FAR, STEP] = [2, 5, 0.1];
const START_SLOPE_DEG = 45;
/** m he may fall on his way. */
const FALL = 2;
/** m: what carries him must do so with this much of his width to spare; a gap he only just bridges is a gap. */
const SPARE = 0.1;
const SECONDS = 4;
/** THE CONTROL: the find this much (m) higher. Asked only of a walk that never led more than `CONTROL_OVER` over the find's own place
 *  within his reach (down a slope, over the stone): from up there the higher one may be his. */
const RAISED = 1.5;
const CONTROL_OVER = 0.4;

const { radius: R, height: H } = BODY_SIZE.player;
/** The stick: under half is his upright walk (the sneak is crouched), all of it his run. */
const GAITS = { walking: 0.49, running: 1 } as const;
type Gait = keyof typeof GAITS;

const bodyAt = (x: number, y: number, z: number): Box3 => box3(x - R, y + 0.02, z - R, x + R, y + H, z + R);
const wet = (ph: PhysicsWorld, x: number, y: number, z: number, depth: number): boolean => {
  const w = ph.waterAt(x, z);
  return (!!w && w.surfaceY - y > depth) || ph.inZone(bodyAt(x, y, z), 'deepWater') || ph.inZone(bodyAt(x, y, z), 'killVolume');
};

/** What carries a body of half-width `r` whose feet are not over `from`: as the physics has it, anything under his whole width. (`groundHeight`
 *  asks one point: beside the middle of a narrow beam it says "the road", and he stands on the beam.) */
function footing(ph: PhysicsWorld, x: number, z: number, from: number, r = R): { y: number; solid: Solid | null } {
  const k = r * 0.9;
  let y = Math.max(...[[0, 0], [-k, -k], [k, -k], [-k, k], [k, k]].map(([dx, dz]) => ph.terrainHeight(x + dx, z + dz)));
  let solid: Solid | null = null;
  for (const s of ph.querySolids(box3(x - r, from - 50, z - r, x + r, from, z + r)))
    if (s.box.max.y <= from && s.box.max.y > y) [y, solid] = [s.box.max.y, s];
  return { y, solid };
}

/** Where he starts on the side (ux, uz), or why he cannot (of the nearest place). */
function startOn(ph: PhysicsWorld, { pos }: Find, ux: number, uz: number): Vec3 | string {
  let why = '';
  for (let i = 0; i <= Math.round((FAR - NEAR) / STEP); i++) {
    const [x, z] = [pos.x + ux * (NEAR + i * STEP), pos.z + uz * (NEAR + i * STEP)];
    const from = pos.y + MOVE.stepHeight;
    const { y, solid } = footing(ph, x, z, from);
    const no = isUnstandableTop(solid) || y - footing(ph, x, z, from, R - SPARE).y > MOVE.stepHeight ? 'no footing'
      : !solid && ph.terrain.slopeDeg(x, z) > START_SLOPE_DEG ? 'too steep'
      : wet(ph, x, y, z, 0) ? 'water'
      : !ph.isFree(bodyAt(x, y, z)) ? 'no room'
      : null;
    if (!no) return { x, y, z };
    why ||= `no start: ${no}`;
  }
  return why;
}

/** Can he come from `start` to the find on his feet, straight on? null = yes, else why not. */
function wayBarred(ph: PhysicsWorld, { pos }: Find, start: Vec3): string | null {
  const thing = ph.groundHeight(pos.x, pos.z, pos.y + MOVE.stepHeight).solid; // what it lies on; null = the ground
  const far = Math.hypot(pos.x - start.x, pos.z - start.z);
  const [ux, uz] = [(pos.x - start.x) / far, (pos.z - start.z) / far];
  let [y, left] = [start.y, far];
  let stood = y; // (the last height he had a foothold at: a steep bank is a fall)
  for (let i = 1; left > 0; i++) {
    const to = Math.max(0, far - i * STEP);
    const [x, z] = [pos.x - ux * to, pos.z - uz * to];
    const g = footing(ph, x, z, y + MOVE.stepHeight);
    if (g.y > y + MOVE.stepHeight) return 'a bank';
    if (isUnstandableTop(g.solid) && g.solid !== thing) return 'no footing on the way';
    const n = ph.terrain.normal(x, z);
    const steep = !g.solid && ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG;
    // (up it or along it he slides off; down it he comes. In the last metre he should have the find already)
    if (steep && to > PICKUP_RADIUS && n.x * ux + n.z * uz < 0.7 * Math.hypot(n.x, n.z)) return 'too steep on the way';
    if (stood - footing(ph, x, z, y + MOVE.stepHeight, R - SPARE).y > FALL) return 'it falls away';
    if (wet(ph, x, g.y, z, MOVE.shallowDepth)) return 'water on the way';
    const inWay = ph.querySolids(bodyAt(x, g.y, z));
    const other = inWay.find((s) => s !== thing);
    if (other) return `blocked by ${other.tag ?? other.material}`;
    if (thing && inWay.length) {
      if (thing.box.min.y > y + MOVE.stepHeight) return 'it lies over his head';
      if (left > PICKUP_RADIUS) return 'what it lies on is too wide';
      // up to PICKUP_HEIGHT he had it before: that side counts, and is lost if he does not take it now
      return pos.y - y > PICKUP_HEIGHT ? 'what it lies on is too high' : null;
    }
    y = g.y;
    if (!steep) stood = y;
    left = to;
  }
  return y < pos.y - MOVE.stepHeight ? 'it lies over his head' : null;
}

interface Walk {
  took: boolean;
  /** m his feet were below it then */
  below: number;
  /** jumps up to then */
  jumps: number;
  /** did the same walk take the raised one? null = not asked (CONTROL_OVER) */
  tookRaised: boolean | null;
  /** where he was at the end */
  end: string;
}

/** The real player, forward only, straight at the find. */
function walk(level: Level, find: Find, start: Vec3, gait: Gait): Walk {
  const { pos } = find;
  let yaw = Math.atan2(pos.x - start.x, pos.z - start.z);
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { ...start, y: start.y + 0.03 }, yaw, autoRespawn: false });
  sim.add(p);
  let jumped = 0;
  sim.events.on('jump', () => jumped++);
  for (let t = 0; t < 20; t++) sim.step(inp({ yaw }), FIXED_DT);
  const real = new Finds([find], 3, 1);
  const raised = new Finds([{ ...find, pos: { ...pos, y: pos.y + RAISED } }], 3, 1);
  const quiet = { emit: () => undefined };
  let [took, tookRaised, there] = [false, false, false];
  let [below, jumps, over] = [0, 0, -Infinity];
  for (let t = 0; t < SECONDS / FIXED_DT; t++) {
    const d = Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z);
    there ||= d < 0.5; // (from here on he keeps his line: he never turns back for it)
    if (!there) yaw = Math.atan2(pos.x - p.pos.x, pos.z - p.pos.z);
    sim.step(inp({ yaw, move: { x: 0, y: GAITS[gait] } }), FIXED_DT);
    const now = Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z);
    if (now <= PICKUP_RADIUS) over = Math.max(over, p.pos.y - pos.y);
    if (raised.step(p, sim.physics, quiet)) tookRaised = true;
    if (!took && real.step(p, sim.physics, quiet)) [took, below, jumps] = [true, pos.y - p.pos.y, jumped];
    if (took && now > PICKUP_RADIUS + 0.5) break; // past it
  }
  const end = `${Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z).toFixed(2)} m off, ${(pos.y - p.pos.y).toFixed(2)} m below it`;
  return { took, below, jumps, tookRaised: over > CONTROL_OVER ? null : tookRaised, end };
}

/** One find: its walks from the sides that count, by name, and why the others do not. */
interface Report {
  id: number;
  sides: number;
  walks: (Walk & { name: string; gait: Gait })[];
  out: Record<string, number>;
}

function report(level: Level, ph: PhysicsWorld, find: Find): Report {
  const r: Report = { id: find.id, sides: 0, walks: [], out: {} };
  for (let k = 0; k < SIDES; k++) {
    const a = (k * 2 * Math.PI) / SIDES;
    const start = startOn(ph, find, Math.sin(a), Math.cos(a));
    const why = typeof start === 'string' ? start : wayBarred(ph, find, start);
    if (typeof start === 'string' || why) {
      const w = why ?? '';
      r.out[w] = (r.out[w] ?? 0) + 1;
      continue;
    }
    r.sides++;
    for (const gait of ['walking', 'running'] as const)
      r.walks.push({ ...walk(level, find, start, gait), gait, name: `find ${find.id}, ${gait} from ${(k * 360) / SIDES}°` });
  }
  return r;
}

describe.each(CASES)('every find can be walked up to: seed $seed, page "$page"', ({ page, seed }) => {
  let reports: Report[] = [];
  const walks = () => reports.flatMap((r) => r.walks);

  beforeAll(async () => {
    const q = new URLSearchParams(page);
    q.set('seed', String(seed));
    const level = await chooseLevel(q);
    const ph = new PhysicsWorld(level);
    reports = (level.finds ?? []).map((f) => report(level, ph, f));
    for (const { id, sides, walks: all, out } of reports) {
      const taken = all.filter((w) => w.took);
      const by = (gait: Gait) => taken.filter((w) => w.gait === gait).length;
      const lowest = taken.length ? `${Math.max(...taken.map((w) => w.below)).toFixed(2)} m below it` : 'never';
      const left = Object.entries(out).map(([why, n]) => `${why} ${n}`).join(', ') || 'none';
      console.log(`FINDS seed ${seed}${page && ` (${page})`}, find ${id}: taken from ${by('walking')} / ${by('running')} of ${sides} sides (walking / running); lowest he stood when he took it: ${lowest}; sides left out: ${left}`);
    }
  }, T);

  it('the level hides at least one, and each has a side he can come from', () => {
    expect(reports.length).toBeGreaterThan(0);
    expect(reports.filter((r) => r.sides === 0).map((r) => `find ${r.id}: ${JSON.stringify(r.out)}`)).toEqual([]);
  });

  it('he takes it from every such side, walking and running', () => {
    expect(walks().length).toBeGreaterThan(0);
    expect(walks().filter((w) => !w.took).map((w) => `${w.name}: ended ${w.end}`)).toEqual([]);
  });

  it('and never by a jump', () => {
    expect(walks().filter((w) => w.took).length).toBeGreaterThan(0);
    expect(walks().filter((w) => w.took && w.jumps > 0).map((w) => w.name)).toEqual([]);
  });

  it(`THE CONTROL: ${RAISED} m higher, the same walks do not take it`, () => {
    const asked = (r: Report) => r.walks.filter((w) => w.tookRaised !== null);
    expect(reports.length).toBeGreaterThan(0);
    expect(reports.filter((r) => !asked(r).length).map((r) => `find ${r.id}: no walk to ask`)).toEqual([]);
    expect(reports.flatMap(asked).filter((w) => w.tookRaised).map((w) => w.name)).toEqual([]);
  });
});
