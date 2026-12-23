// THE RETURN ZONE OVER THE SPRING'S BED, above the palace's east ward. On the journey a waterfall drops into the ward out of a groove in the rock (x 84 to 86, z 900 to 914,
// y 92.5; `VALLEY_HEAD.spring` in `relief.ts`, before the stretch). He could stand in it. Nobody has ever got there, but nobody may stay there either, and the rock cannot be
// filled, because the waterfall comes out of it. So the palace owner lays a zone over it that puts whoever gets in back, unhurt, on the last safe ground he stood on.
//  - THE BOX COVERS THE BED: every place he can stand on in the groove, with 3 degrees to spare, lies inside it by half a body on every side;
//  - THE BOX TOUCHES NO PLACE HE MAY BE: nobody on a run-rock's top or on the ground below y 91 within 40 m;
//  - THE REAL PLAYER, let fall into it from above and sideways over each edge, is back where he had stood within 2 s, unhurt. He STANDS on safe ground first: put into the air
//    by a respawn he has no safe ground behind him, and nothing could put him back;
//  - THE SAME WITH ATTACKS PRESSED: written, but switched off (`ATTACKS`);
//  - THE CONTROL (seed 1): without the zone the same falls leave him in the bed, or the rows above would prove nothing.
// The zone is looked for in the level. As long as it is not there, the test lays its own copy, and every line says which of the two was tested.
// Seeds 1, 2 and 3; JOURNEY_LONG=1: 1 to 12.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, MAX_WALK_SLOPE_DEG, type Zone } from '../core/contract';
import { emptyInput } from '../core/input';
import { type Box3, box3, boxContains, boxesOverlap, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { HILLSIDE } from './journey/palace/hillsideReturn';
import { PALACE_RIM } from './palaceRim';
import { realPlayer } from './realTries.testkit';

/** ROW d, the falls with attacks pressed. A fix for the dive attack is still missing on main: TO BE SWITCHED ON when the dive fix is on main */
const ATTACKS: boolean = false;

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const TIMEOUT = 1_200_000;
/** half his width, and his height */
const BODY = 0.35;
const TALL = 1.8;
/** the zone as the palace owner will lay it, and a point in the bed by which it is found */
const BOX: Box3 = box3(83, 92, 900, 87, 104, 914);
const IN_BED: Vec3 = { x: 85.05, y: 93, z: 905 };
/** the run-rocks' tops */
const ROCK_TOP = 86.5;
/** ticks: the longest he may be in the zone before he is put back */
const BACK_MAX = Math.round(2 / FIXED_DT);
const MOST_FAULTS = 12;

const LEVELS = new Map<number, Level>();
const journey = (seed: number): Level => {
  let level = LEVELS.get(seed);
  if (!level) LEVELS.set(seed, (level = buildJourney(seed)));
  return level;
};
/** the return zone over the bed, if the level has it */
const springZone = (level: Level): Zone | undefined => level.zones.find((z) => z.kind === 'deepWater' && z.tag !== HILLSIDE.tag && boxContains(z.box, IN_BED));
/** the level with the zone (its own, or the test's in a copy), the level without it, and which of the two zones it is */
function withZone(seed: number): { level: Level; dry: Level; zone: Zone; which: string } {
  const L = journey(seed);
  const own = springZone(L);
  if (own) return { level: L, dry: { ...L, zones: L.zones.filter((z) => z !== own) }, zone: own, which: 'built' };
  // (`returnOnly` is not in the type on every branch yet)
  const zone = { id: Math.max(0, ...L.zones.map((z) => z.id)) + 1, kind: 'deepWater', tag: 'spring return', returnOnly: true, box: BOX } as Zone;
  return { level: { ...L, zones: [...L.zones, zone] }, dry: L, zone, which: "the test's own copy" };
}

/** where the REAL player stands (`motor.ts`; as in `palaceSlope.test.ts`); `spare`: degrees more than he can */
function stands(hf: Heightfield, x: number, z: number, spare = 0): boolean {
  if (hf.slopeDeg(x, z) <= 50.74 + spare) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (BODY * n.x) / l, z - (BODY * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG + spare) return false;
  return Math.abs(hf.height(qx, qz) - feetAt(hf, x, z)) <= 0.1;
}
/** his feet stand on the highest ground under his whole body */
function feetAt(hf: Heightfield, x: number, z: number): number {
  let y = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) y = Math.max(y, hf.height(x + a, z + b));
  return y;
}
/** the free space between two boxes (0: they touch or overlap) */
const apart = (a: Box3, b: Box3): number =>
  Math.hypot(Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0), Math.max(a.min.y - b.max.y, b.min.y - a.max.y, 0), Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0));
const at = (q: Vec3): string => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;

/** the faults of a row: all are counted, the first few are told */
class Faults {
  count = 0;
  readonly told: string[] = [];
  note(what: string): void {
    this.count++;
    if (this.told.length < MOST_FAULTS) this.told.push(what);
  }
}

// ---------------------------------------------------------------------------- the falls
/** where he stood before. `y`: the height it has to have, where it is no ground but a rock's top */
const BASES: { name: string; x: number; z: number; y?: number }[] = [
  { name: 'the east ward', x: 90, z: 893 },
  { name: 'the upper ward', x: 57, z: 951 },
  { name: "a run-rock's top", x: 52.4, z: 890, y: ROCK_TOP },
];
/** no key, or forward held in one of four directions */
const HOLDS: { name: string; yaw: number | null }[] = [
  { name: 'no key', yaw: null },
  { name: 'north held', yaw: 0 },
  { name: 'east held', yaw: Math.PI / 2 },
  { name: 'south held', yaw: Math.PI },
  { name: 'west held', yaw: -Math.PI / 2 },
];
interface Start { what: string; pos: Vec3; vel: Vec3 }
/** over the bed, above the box, without any speed */
function overBed(): Start[] {
  const out: Start[] = [];
  for (const x of [84.7, 85.05, 85.4]) for (let z = 901; z <= 911; z += 2) out.push({ what: 'over the bed', pos: { x, y: 105.5, z }, vel: { x: 0, y: 0, z: 0 } });
  return out;
}
/** over each of the box's four edges: from 3 m outside it, 4 m over whatever is highest under him there, 8 m/s towards the bed (he falls 3 m on the way: from lower he
 *  comes down on the rock beside the groove first) */
function sideways(sim: Sim, box: Box3): Start[] {
  const out: Start[] = [];
  const add = (edge: string, x: number, z: number, vx: number, vz: number): void => {
    const y = Math.max(...[-BODY, 0, BODY].flatMap((a) => [-BODY, 0, BODY].map((b) => sim.physics.groundHeight(x + a, z + b).y))) + 4;
    out.push({ what: `over the ${edge} edge`, pos: { x, y, z }, vel: { x: vx, y: 0, z: vz } });
  };
  for (let z = box.min.z + 1; z <= box.max.z - 1 + 1e-6; z += 2) {
    add('west', box.min.x - 3, z, 8, 0);
    add('east', box.max.x + 3, z, -8, 0);
  }
  for (let x = box.min.x + 1; x <= box.max.x - 1 + 1e-6; x += 1) {
    add('south', x, box.min.z - 3, 0, 8);
    add('north', x, box.max.z + 3, 0, -8);
  }
  return out;
}

interface Stage {
  sim: Sim;
  p: ReturnType<typeof realPlayer>['p'];
  returns: { pos: Vec3; reason: string }[];
  /** did his body touch the box since the last call? */
  touched: () => boolean;
}
function stage(level: Level, box: Box3): Stage {
  const sim = new Sim({ ...level, spawns: { ...level.spawns, enemies: [] } });
  const { p } = realPlayer(sim);
  const returns: Stage['returns'] = [];
  sim.events.on('playerReturned', (e) => void returns.push({ pos: { ...e.pos }, reason: e.reason }));
  // (THE TOUCH IS SEEN INSIDE THE TICK: the game puts him back in the same tick in which he gets into the zone, and after it he is gone from there. His own step only: the game's
  //  probes move copies)
  const ph = sim.physics;
  const real = ph.moveAndCollide.bind(ph);
  const state = { hit: false };
  ph.moveAndCollide = (body, dt, opts) => {
    const c = real(body, dt, opts);
    if (body.pos === p.pos && boxesOverlap(p.body.bounds(), box)) state.hit = true;
    return c;
  };
  const touched = (): boolean => {
    const hit = state.hit || boxesOverlap(p.body.bounds(), box);
    state.hit = false;
    return hit;
  };
  return { sim, p, returns, touched };
}
/** one tick's keys: forward held or not, and an attack tapped every 24 ticks or not */
function keys(yaw: number | null, attack: boolean, k: number): InputState {
  const input = emptyInput();
  input.cameraYaw = yaw ?? 0;
  if (yaw !== null) (input.move = { x: 0, y: 1 }), (input.down.forward = true);
  if (attack) {
    const t = k % 24;
    input.down.attack = t < 3;
    input.held.attack = t < 3 ? t * FIXED_DT : 0;
    input.pressed.attack = t === 0;
    input.released.attack = t === 3;
  }
  return input;
}
/** He stands on the base for 40 ticks, is lifted 12 m over the start for 15, and is put there with his speed. Returns where he had stood, or null: he did not really stand there */
function standAndLift(S: Stage, base: (typeof BASES)[number], start: Start): Vec3 | null {
  const { sim, p } = S;
  const ground = sim.physics.groundHeight(base.x, base.z, (base.y ?? sim.physics.terrainHeight(base.x, base.z)) + 1).y;
  p.respawn({ x: base.x, y: ground + 0.05, z: base.z }, sim.context(emptyInput(), FIXED_DT));
  S.returns.length = 0;
  for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
  const stood = { ...p.pos };
  if (!p.body.grounded || S.returns.length || Math.hypot(stood.x - base.x, stood.z - base.z) > 0.5 || Math.abs(stood.y - (base.y ?? ground)) > 0.3) return null;
  Object.assign(p.pos, start.pos, { y: start.pos.y + 12 });
  for (let k = 0; k < 15; k++) sim.step(emptyInput(), FIXED_DT);
  Object.assign(p.pos, start.pos);
  Object.assign(p.vel, start.vel);
  S.returns.length = 0;
  S.touched();
  return stood;
}

interface Tally { falls: number; clean: number; touched: number; back: number; never: number; other: number }
/** rows c and d: every fall, from every base, with every key */
function fallsPutBack(seed: number, attack: boolean): void {
  const { level, zone, which } = withZone(seed);
  const S = stage(level, zone.box);
  const { sim, p, returns } = S;
  const bad = new Faults();
  const tally = (): Tally => ({ falls: 0, clean: 0, touched: 0, back: 0, never: 0, other: 0 });
  const [over, side] = [tally(), tally()];
  const reasons = new Map<string, number>();
  const edges = new Map<string, number>();
  let slowest = 0;
  let farthest = 0;
  /** falls in which he was on his feet somewhere else before he touched the box */
  let landed = 0;
  const all: [Tally, Start[]][] = [[over, overBed()], [side, sideways(sim, zone.box)]];
  for (const base of BASES)
    for (const [T, starts] of all)
      for (const start of starts)
        for (const hold of HOLDS) {
          const what = `${start.what} from ${at(start.pos)}, before that on ${base.name}, ${hold.name}${attack ? ', attacks' : ''}`;
          T.falls++;
          const stood = standAndLift(S, base, start);
          if (!stood) {
            bad.note(`${what}: he does not really stand on ${base.name}, he is at ${at(p.pos)}, ${p.body.mode}`);
            continue;
          }
          const hp = p.hp();
          /** the tick of the first touch */
          let first = -1;
          /** where he was last on his feet before it: the game may take the rock beside the groove for his last safe ground */
          let feet: Vec3 | null = null;
          let k = 0;
          for (; ; k++) {
            sim.step(keys(hold.yaw, attack, k), FIXED_DT);
            if (S.touched() && first < 0) first = k;
            if (first < 0 && p.body.grounded) feet = { ...p.pos };
            if (returns.length || (first < 0 ? k >= 300 : k - first >= BACK_MAX)) break;
          }
          if (first < 0) {
            // (he never came to the box; put back all the same, it was by something else)
            T.never++;
            if (returns.length) T.other++;
            continue;
          }
          T.touched++;
          if (feet) landed++;
          edges.set(start.what, (edges.get(start.what) ?? 0) + 1);
          if (!returns.length) {
            bad.note(`${what}: not put back within ${(BACK_MAX * FIXED_DT).toFixed(0)} s of the touch, he is at ${at(p.pos)}, ${p.body.mode}`);
            continue;
          }
          T.back++;
          slowest = Math.max(slowest, (k - first) * FIXED_DT);
          reasons.set(returns[0].reason, (reasons.get(returns[0].reason) ?? 0) + 1);
          // (WHO WAS ON HIS FEET ON THE ROCK BESIDE THE GROOVE BEFORE HE GOT IN HAD COME UP THERE ALREADY: it is the last ground he stood on, and the zone gives him back to it, no
          //  farther. Counted apart; that nobody comes up there is held by `palaceRim.test.ts`, not here)
          const home = feet ?? stood;
          const off = Math.hypot(p.pos.x - home.x, p.pos.z - home.z);
          farthest = Math.max(farthest, off);
          const faults: string[] = [];
          if (p.hp() !== hp) faults.push(`his health went from ${hp} to ${p.hp()}`);
          if (off > 4 || Math.abs(p.pos.y - home.y) > 1) faults.push(`not where he had stood, ${at(home)}`);
          if (!feet && p.pos.y > 90) faults.push('up on the rim');
          if (!feet) T.clean++;
          if (faults.length) bad.note(`${what}: put back to ${at(p.pos)}: ${faults.join('; ')}${feet ? ` (before the box he was on his feet at ${at(feet)})` : ''}`);
        }
  const say = (T: Tally): string => `${T.falls} falls, ${T.touched} touch the box, ${T.back} put back, ${T.never} never touch it (${T.other} of them put back by something else)`;
  const list = (m: Map<string, number>): string => [...m].map(([name, n]) => `${name} ${n}`).join(', ') || 'none';
  const line = [
    `SPRING RETURN seed ${seed}, ${attack ? 'falls with attacks' : 'falls'}, zone: ${which}: over the bed ${say(over)}`,
    `sideways ${say(side)}`,
    `touches ${list(edges)}, ${landed} of them after he had been on his feet on the rock beside it (given back to that place)`,
    `reasons ${list(reasons)}`,
    `slowest return ${slowest.toFixed(2)} s, at most ${farthest.toFixed(2)} m from where he had stood`,
    `${bad.count} faults${bad.told.length ? `: ${bad.told.join(' | ')}` : ''}`,
  ];
  console.log(line.join('; '));
  expect(bad.told, 'faults').toEqual([]);
  expect(over.touched, 'falls over the bed that touch the box').toBeGreaterThanOrEqual(over.falls * 0.6);
  expect(side.clean, 'sideways falls that come into the box straight from the air').toBeGreaterThanOrEqual(20);
}

// ---------------------------------------------------------------------------- the rows
describe("the return zone over the spring's bed: its box", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: it covers the bed`, () => {
      const { level, zone, which } = withZone(seed);
      const hf = new Heightfield(level.terrain);
      const { min, max } = zone.box;
      const bad = new Faults();
      let places = 0;
      let least = Infinity;
      const ext = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
      for (let i = 0; i <= 120; i++)
        for (let j = 0; j <= 360; j++) {
          const [x, z] = [82 + i * 0.05, 898 + j * 0.05];
          const y = hf.height(x, z);
          if (y < 88 || y > 100 || !stands(hf, x, z, 3)) continue;
          places++;
          ext.x0 = Math.min(ext.x0, x);
          ext.x1 = Math.max(ext.x1, x);
          ext.y0 = Math.min(ext.y0, y);
          ext.y1 = Math.max(ext.y1, y);
          ext.z0 = Math.min(ext.z0, z);
          ext.z1 = Math.max(ext.z1, z);
          const inside = Math.min(x - min.x, max.x - x, z - min.z, max.z - z);
          least = Math.min(least, inside);
          if (inside < BODY - 1e-6) bad.note(`he can stand at ${at({ x, y, z })}, ${inside.toFixed(2)} m inside the box`);
          // (inside it in x and z, but under or over it, the zone would not have him either)
          const feet = feetAt(hf, x, z);
          if (feet >= max.y || feet + TALL <= min.y) bad.note(`he can stand at ${at({ x, y: feet, z })}, under or over the box`);
        }
      const extent = `x ${ext.x0.toFixed(2)} to ${ext.x1.toFixed(2)}, y ${ext.y0.toFixed(2)} to ${ext.y1.toFixed(2)}, z ${ext.z0.toFixed(2)} to ${ext.z1.toFixed(2)}`;
      console.log(`SPRING RETURN seed ${seed}, the bed, zone: ${which}: ${places} places to stand, ${extent}, at least ${least.toFixed(2)} m inside the box; ${bad.count} faults`);
      expect(places, 'places to stand: fewer, and the search has looked at nothing').toBeGreaterThanOrEqual(100);
      expect(bad.told).toEqual([]);
    }, TIMEOUT);

  for (const seed of SEEDS)
    it(`seed ${seed}: it touches no place he may be`, () => {
      const { level, zone, which } = withZone(seed);
      const hf = new Heightfield(level.terrain);
      const B = zone.box;
      const bad = new Faults();
      // THE RUN-ROCKS: he stands as far out as half his body over the edge, so all the bodies on one top together fill the rock's plan and a whole body's width round it
      let rocks = Infinity;
      for (const r of PALACE_RIM.rocks) {
        const bodies = box3(r.x0 - 2 * BODY, ROCK_TOP, r.z0 - 2 * BODY, r.x1 + 2 * BODY, ROCK_TOP + TALL, r.z1 + 2 * BODY);
        rocks = Math.min(rocks, apart(bodies, B));
        if (boxesOverlap(bodies, B)) bad.note(`somebody on the run-rock x ${r.x0} to ${r.x1} touches the box`);
      }
      // THE GROUND below y 91, every 12.5 cm
      let places = 0;
      let ground = Infinity;
      let nearest: Vec3 = { x: 0, y: 0, z: 0 };
      const [nx, nz] = [Math.round((B.max.x - B.min.x + 80) / 0.125), Math.round((B.max.z - B.min.z + 80) / 0.125)];
      for (let i = 0; i <= nx; i++)
        for (let j = 0; j <= nz; j++) {
          const [x, z] = [B.min.x - 40 + i * 0.125, B.min.z - 40 + j * 0.125];
          if (Math.hypot(Math.max(B.min.x - x, 0, x - B.max.x), Math.max(B.min.z - z, 0, z - B.max.z)) > 40) continue;
          if (hf.height(x, z) >= 91 || !hf.inside(x, z) || !stands(hf, x, z)) continue;
          places++;
          const feet = feetAt(hf, x, z);
          const body = box3(x - BODY, feet, z - BODY, x + BODY, feet + TALL, z + BODY);
          const d = apart(body, B);
          if (d < ground) (ground = d), (nearest = { x, y: feet, z });
          if (boxesOverlap(body, B)) bad.note(`somebody on the ground at ${at({ x, y: feet, z })} touches the box`);
        }
      const far = `from the run-rocks' tops ${rocks.toFixed(2)} m; from ${places} places on the ground ${ground.toFixed(2)} m, the nearest ${at(nearest)}`;
      console.log(`SPRING RETURN seed ${seed}, the places he may be, zone: ${which}: smallest distance ${Math.min(rocks, ground).toFixed(2)} m; ${far}; ${bad.count} faults`);
      expect(places, 'places on the ground: fewer, and the search has looked at nothing').toBeGreaterThan(1000);
      expect(bad.told).toEqual([]);
    }, TIMEOUT);
});

describe("the return zone over the spring's bed: the real player", () => {
  for (const seed of SEEDS) it(`seed ${seed}: whoever falls in is put back where he had stood, unhurt, within 2 s`, () => fallsPutBack(seed, false), TIMEOUT);

  it('the control, seed 1: without the zone he stays in the bed', () => {
    const { dry, zone, which } = withZone(1);
    expect(springZone(dry), 'no zone over the bed').toBeUndefined();
    const S = stage(dry, zone.box);
    const { sim, p, returns } = S;
    const bad = new Faults();
    const inBed = (q: Vec3): boolean => q.x > BOX.min.x && q.x < BOX.max.x && q.z > BOX.min.z && q.z < BOX.max.z && q.y >= 92 && q.y <= 94;
    let [falls, standing, held] = [0, 0, 0];
    for (const base of BASES)
      for (const start of overBed())
        for (const hold of HOLDS) {
          falls++;
          if (!standAndLift(S, base, start)) {
            bad.note(`he does not really stand on ${base.name}, he is at ${at(p.pos)}, ${p.body.mode}`);
            continue;
          }
          // (half a second within half a metre of one place in the bed: on his feet he has come to stand there, off them he is held)
          let spot = { ...p.pos };
          let still = 0;
          for (let k = 0; k < 480 && still < 30 && !returns.length; k++) {
            sim.step(keys(hold.yaw, false, k), FIXED_DT);
            if (inBed(p.pos) && Math.hypot(p.pos.x - spot.x, p.pos.y - spot.y, p.pos.z - spot.z) <= 0.5) still++;
            else (still = 0), (spot = { ...p.pos });
          }
          if (still < 30) continue;
          if (p.body.grounded) standing++;
          else held++;
        }
    console.log(`SPRING RETURN seed 1, the control, without the zone (with it: ${which}): of ${falls} falls over the bed ${standing} come to stand in it, ${held} are held in it; ${bad.count} faults`);
    expect(bad.told).toEqual([]);
    expect(standing + held, 'falls that end in the bed').toBeGreaterThanOrEqual(falls / 3);
  }, TIMEOUT);
});

// TO BE SWITCHED ON (`ATTACKS`, at the top) when the dive fix is on main
describe.runIf(ATTACKS)("the return zone over the spring's bed: the real player with attacks pressed", () => {
  for (const seed of SEEDS) it(`seed ${seed}: attacks every 24 ticks, he is put back all the same`, () => fallsPutBack(seed, true), TIMEOUT);
});
