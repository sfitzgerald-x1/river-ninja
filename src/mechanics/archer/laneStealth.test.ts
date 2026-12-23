// THE ARROW WALK's QUIET WAY (the palace's lane, `src/world/journey/palace/arrowWalk.ts`): with WATCH POINTS for its two archers (3012 and
// 3013, on the gallery along its north side), can a player who sneaks the lane still get through unseen, and where? The points are tried
// here only; the garrison has none. The Lead's condition: a sneaking player must keep a way that neither archer sees.
//
// THE LANE: he comes in by G-D's passage (x -36 … -32, z 823.5) and leaves by G3's (x 30 … 34, z 831.5 … 836.5). The gallery's deck (70.5)
// is solid to the ground from x -26.7 to 28, and its edge cuts the archers' sight of the strip under its face; past x 28 the floor lies open.
//
// THE GATES' BARS ARE NOT IN THIS WORLD (the test kit's Sim has no gate controller), so G3 stands open. In play it opens once group 503
// is dead: what is measured here is what the ARCHERS leave him, not a way past the reds.
//
// Long form only: JOURNEY_LONG=1. Every line printed starts with [lane].
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, Level, SimContext } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, Rng, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';
import { ARROW_WALK } from '../../world/journey/palace/arrowWalk';
import { placeGarrison } from '../../world/journey/palace/garrison';
import { canSee } from '../shared/perception';
import { ARCHER, NINJA } from '../shared/tuning';
import type { ArcherActor } from './archer';
import { arena, at } from './testkit';

const T = { timeout: 1_800_000 };
type XZ = readonly [number, number];
type Version = 'AS BUILT' | 'WITH';
type Gait = 'sneak' | 'walk' | 'run' | 'sprint';

const ARCHERS = [3012, 3013] as const;
const REDS = [3009, 3010, 3011] as const;
/** the Lead's points, tried here only */
const POINTS: Readonly<Record<number, readonly Vec3[]>> = {
  3012: [at(-21, 69.4, 824.5), at(-11, 69.4, 824.5), at(0, 69.4, 824.5)],
  3013: [at(6, 69.4, 824.5), at(16, 69.4, 824.5), at(27, 69.4, 824.5)],
};

// ——— the ways ———
/** He stays at the point until `id` has turned from the stretch `over` (she was seen facing it, and turns away) */
interface Wait { id: number; over: readonly XZ[]; what: string }
interface Stop { x: number; z: number; why: string; wait?: Wait }
const stop = (x: number, z: number, why = '', wait?: Wait): Stop => ({ x, z, why, ...(wait ? { wait } : {}) });

/** in G-D's passage, outside the lane: he waits here while the world runs to the seeded phase */
const START: XZ = [-34, 822.4];
/** past this his body is clear of G-D's jambs: turned east any sooner, he would run into the east one */
const CLEAR_Z = ARROW_WALK.lane.z0 + BODY_SIZE.player.radius + 0.1;
/** he is through when he stands this deep in G3's passage */
const THROUGH_Z = 834;
const straight = (z: number, name: string): Stop[] => [stop(...START), stop(-34, z, name), stop(32, z, "before G3's passage"), stop(32, 835.5, 'through G3')];
const WAYS = {
  middle: straight(825.75, "the lane's middle"),
  'under the face': straight(827.5, "close under the gallery's face"),
  'far wall': straight(824, 'along the far wall'),
} as const;

/** THE QUIET WAY: over to the gallery's face at the entrance, where both archers are far; along under the deck's edge; round its east
 *  end close to the corner and G3's west jamb (the deck still covers a crouched man there), not out over the open floor to x 32. */
const QUIET: Stop[] = [
  stop(...START, "in G-D's passage", { id: 3012, over: [[-34, 824], [-34, 827.5], [-26, 827.5]], what: "3012 turns away from the lane's west end" }),
  stop(-34, 827.5, "across to the line of the gallery's face"),
  stop(27, 827.5, "under the face to the deck's east end", { id: 3013, over: [[28.7, 827.5], [30.6, 829.5], [30.6, 830.8]], what: '3013 turns away from the floor before G3' }),
  stop(28.7, 827.5, "round the deck's corner"),
  stop(30.6, 830.8, "at G3's west jamb"),
  stop(30.6, 835.5, 'through G3 along its west jamb'),
];

const f1 = (v: number) => v.toFixed(1);
const spot = (p: { x: number; z: number }) => `(${f1(p.x)}, ${f1(p.z)})`;
const mean = (xs: number[]) => (xs.length ? f1(xs.reduce((a, b) => a + b, 0) / xs.length) : '-');
const say = (line: string) => console.log(`[lane] ${line}`);

describe.runIf(longForm())("the Arrow Walk with watch points for its two archers: is there a quiet way? (seed 1)", () => {
  let L: Level;
  let ph: PhysicsWorld;
  beforeAll(() => {
    L = buildJourney(1);
    placeGarrison(L);
    ph = new PhysicsWorld(L);
  }, T.timeout);

  const spawnOf = (id: number): EnemySpawn => {
    const s = L.spawns.enemies.find((e) => e.id === id);
    if (!s) throw new Error(`no spawn ${id} on the level`);
    return structuredClone(s);
  };
  const spawns = (v: Version, reds: boolean): EnemySpawn[] => [
    ...ARCHERS.map((id) => ({ ...spawnOf(id), ...(v === 'WITH' ? { watch: POINTS[id].map((p) => ({ ...p })) } : {}) })),
    ...(reds ? REDS.map(spawnOf) : []),
  ];
  /** feet on the lane's floor (asked from over the floor and under G-D's lintel and the gallery's deck) */
  const floor = (x: number, z: number): Vec3 => at(x, ph.groundHeight(x, z, 69.5).y, z);
  const world = (v: Version, reds: boolean, x: number, z: number) => arena(spawns(v, reds), floor(x, z), { level: L, playerYaw: 0 });

  // ——— one crossing ———
  interface Notice { id: number; t: number; where: { x: number; z: number }; why: string }
  interface Run {
    seed: number;
    /** each enemy's first alert, in order */
    alerts: Notice[];
    /** an archer grew suspicious at some time (she turned to look), whether or not she then noticed him */
    wary: boolean;
    crossed: boolean;
    died: boolean;
    seconds: number;
    end: { x: number; z: number };
    waits: { at: number; s: number; lapsed: boolean }[];
  }
  const isArcher = (id: number) => id === 3012 || id === 3013;
  const byArcher = (r: Run) => r.alerts.find((n) => isArcher(n.id));

  /** He starts `(i + a seeded part) / n` of the way through 84 s of the world: two of 3012's scan cycles, so that 3013's shorter cycle
   *  stands at different places against hers. He keeps walking after he is noticed, until he is through or dead. */
  function cross(v: Version, way: readonly Stop[], gait: Gait, i: number, n: number, o: { waits?: boolean; reds?: boolean } = {}): Run {
    const seed = i + 1, r = new Rng(seed);
    const before = ((i + r.next()) / n) * 84;
    const w = world(v, !!o.reds, way[0].x + r.range(-0.2, 0.2), way[0].z + r.range(-0.2, 0.2));
    const alerts: Notice[] = [], waits: Run['waits'] = [];
    let wary = false, t0 = 0;
    w.sim.events.on('awareness', (e) => {
      if (e.level === 'suspicious' && isArcher(e.enemyId)) wary = true;
      if (e.level === 'alert' && !alerts.some((q) => q.id === e.enemyId)) alerts.push({ id: e.enemyId, t: w.sim.time - t0, where: { x: w.player.pos.x, z: w.player.pos.z }, why: e.reason ?? '?' });
    });
    const quiet: Action[] = gait === 'sneak' ? ['sneak'] : [];
    w.run(before, () => w.input(quiet));
    t0 = w.sim.time;

    // a corner is cut by less at a slow gait: the quiet way's last corner is a tight one
    const near = gait === 'sneak' || gait === 'walk' ? 0.25 : 1.2;
    let k = 0, crossed = false;
    let watching: { from: number; seen: boolean } | null = null;
    /** Has she been seen to turn from the stretch? Read off her body's yaw, as he reads her turning head. */
    const turned = (q: Wait): boolean => {
      const a = w.archers.find((c) => c.id === q.id);
      watching ??= { from: w.sim.time, seen: false };
      if (!a || !a.alive() || a.awareness() === 'alert') return true;
      const half = ((NINJA.visionHalfAngleDeg + 5) * Math.PI) / 180;
      const facing = q.over.some(([x, z]) => Math.abs(angleDiff(a.yaw, yawOf(at(x - a.pos.x, 0, z - a.pos.z)))) <= half);
      const edge = watching.seen && !facing;
      watching.seen ||= facing;
      return edge;
    };
    const drive = () => {
      const p = w.player.pos;
      // (the start counts as reached: he stands in the passage, wherever his seeded place in it is)
      while (k < way.length - 1 && (k === 0 || (Math.hypot(way[k].x - p.x, way[k].z - p.z) <= near && (k > 1 || p.z >= CLEAR_Z)))) {
        const q = way[k].wait;
        if (o.waits && q) {
          const go = turned(q), s = w.sim.time - watching!.from, lapsed = !go && s >= 60; // (longer than a whole scan: something else holds her)
          if (!go && !lapsed) return w.input(quiet);
          waits.push({ at: k, s, lapsed });
          watching = null;
        }
        k++;
      }
      w.setCamera(yawOf(at(way[k].x - p.x, 0, way[k].z - p.z)));
      const input = w.input(['forward', ...quiet, ...(gait === 'sprint' ? (['sprint'] as const) : [])]);
      if (gait === 'walk') input.move = { x: 0, y: 0.45 };
      return input;
    };
    const G = ARROW_WALK.g3.passage;
    w.run(o.waits ? 240 : 120, drive, () => {
      const p = w.player.pos;
      crossed = p.z >= THROUGH_Z && p.x > G[0] && p.x < G[1];
      return crossed || !w.player.alive();
    });
    return { seed, alerts, wary, crossed, died: !w.player.alive(), seconds: w.sim.time - t0, end: { x: w.player.pos.x, z: w.player.pos.z }, waits };
  }

  /** one line for a set of runs: noticed by whom and where, and the time to cross */
  function sum(runs: Run[]): string {
    const seen = runs.filter(byArcher), over = runs.filter((r) => r.crossed);
    const who = ARCHERS.map((id) => `${id} first in ${seen.filter((r) => byArcher(r)!.id === id).length}`).join(', ');
    const where = seen.map((r) => { const n = byArcher(r)!; return `s${r.seed} ${n.id} ${n.why} ${spot(n.where)} at ${f1(n.t)} s`; }).join('; ');
    const times = over.map((r) => r.seconds);
    return `noticed ${seen.length}/${runs.length}${seen.length ? ` (${who})` : ''}, an archer suspicious in ${runs.filter((r) => r.wary).length}; ` +
      `across ${over.length}/${runs.length} in ${mean(times)} s${times.length ? ` (${f1(Math.min(...times))} to ${f1(Math.max(...times))})` : ''}, died in ${runs.filter((r) => r.died).length}${where ? ` | ${where}` : ''}`;
  }
  /** nobody noticed him, he lived, and still he did not get through: the way itself is wrong there, and its row says nothing */
  const stuck = (name: string, runs: Run[]) => runs.filter((r) => !r.alerts.length && !r.crossed).map((r) => `${name}, seed ${r.seed}: never got through, unnoticed, last at ${spot(r.end)} after ${f1(r.seconds)} s`);

  // ——— what an archer can see, whichever way she looks ———
  /** a body for the sight rule alone: `canSee` reads its box, its life and its stealth (none: in plain view) */
  const body = (p: Vec3, h: number): Actor => {
    const r = BODY_SIZE.player.radius, b = box3(p.x - r, p.y, p.z - r, p.x + r, p.y + h, p.z + r);
    return { pos: p, bounds: () => b, alive: () => true } as unknown as Actor;
  };
  /** The game's own rule (`ArcherActor.perceive`, unaware) with her turned straight at him: her plain sight, and near one of her points
   *  the watch range as well. */
  function sees(ctx: SimContext, a: ArcherActor, p: Vec3, h: number, v: Version): boolean {
    const eyes = { pos: a.pos, yaw: yawOf(at(p.x - a.pos.x, 0, p.z - a.pos.z)) }, b = body(p, h);
    const sight = { range: NINJA.visionRange as number, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: ARCHER.visionDownDeg, eyeHeight: NINJA.eyeHeight };
    if (canSee(ctx, eyes, b, sight).seen) return true;
    return v === 'WITH' && POINTS[a.id].some((q) => Math.hypot(p.x - q.x, p.z - q.z) <= ARCHER.watchRadius) && canSee(ctx, eyes, b, { ...sight, range: ARCHER.watchRange }).seen;
  }

  it('1. the map of what they see', T, () => {
    const failures: string[] = [];
    const w = world('WITH', false, ...START);
    w.run(1); // (both stand on the deck and their scans are set up)
    for (const id of ARCHERS) {
      const a = w.archers.find((c) => c.id === id)!;
      if (Math.abs(a.pos.y - 70.5) > 0.3 || a.awareness() !== 'unaware') failures.push(`${id} is not unaware on the gallery: ${a.awareness()}, feet at ${spot(a.pos)}, height ${a.pos.y.toFixed(2)}`);
      // (0 = straight across the lane; east is +)
      say(`1 | ${id} at ${spot(a.pos)}: looks across the lane ${ARCHER.postDwell} s, then ${ARCHER.watchDwell} s each toward ${a.scanDirections().map((y) => `${((-angleDiff(Math.PI, y) * 180) / Math.PI).toFixed(0)} deg`).join(', ')} (east is +); the whole scan ${a.scanCycle()} s`);
    }
    const ctx = w.ctx(), [a12, a13] = ARCHERS.map((id) => w.archers.find((c) => c.id === id)!);
    // THE FLOOR from G-D's mouth to G3's, every metre: the lane's four rows, and the open floor east of the gallery up to G3
    const X0 = -36, X1 = 34;
    const onFloor = (x: number, z: number) => x >= X0 && x <= X1 && (z <= 827 || x >= 29);
    const rows = [831, 830, 829, 828, 827, 826, 825, 824];
    const r = BODY_SIZE.player.radius;
    const free = (x: number, z: number, h: number) => { const p = floor(x, z); return ph.isFree(box3(x - r, p.y + 0.05, z - r, x + r, p.y + h, z + r)); };
    for (const [pose, h] of [['standing', BODY_SIZE.player.height], ['sneaking', CROUCH_HEIGHT]] as const)
      for (const v of ['AS BUILT', 'WITH'] as const) {
        const seen = new Map<string, number>(); // bit 1: 3012, bit 2: 3013
        for (const z of rows) for (let x = X0; x <= X1; x++) {
          if (!onFloor(x, z) || !free(x, z, h)) continue;
          const p = floor(x, z);
          seen.set(`${x},${z}`, (sees(ctx, a12, p, h, v) ? 1 : 0) | (sees(ctx, a13, p, h, v) ? 2 : 0));
        }
        const cells = [...seen.values()];
        if (!cells.length) failures.push(`${v}, ${pose}: no free floor in the lane`);
        const share = (bits: number) => { const c = cells.filter((q) => q === bits).length; return `${c} (${((100 * c) / Math.max(1, cells.length)).toFixed(0)} %)`; };
        say(`1 | ${v}, ${pose}: of ${cells.length} m2 of floor in sight of 3012 alone ${share(1)}, 3013 alone ${share(2)}, both ${share(3)}, neither ${share(0)}`);
        if (v !== 'WITH') continue;
        // (a character is 2 m of x, the more seen of its two cells; the rows are 1 m of z: at 2 m the strip under the face would be lost)
        say(`1 | map ${v}, ${pose}: x ${X0} to ${X1} left to right, 2 m a character; 2 = 3012, 3 = 3013, B = both, . = neither, # = no room, blank = the gallery`);
        for (const z of rows) {
          let line = '';
          for (let x = X0; x <= X1; x += 2) {
            const pair = [x, x + 1].filter((q) => onFloor(q, z)), got = pair.map((q) => seen.get(`${q},${z}`)).filter((q) => q !== undefined);
            line += !pair.length ? ' ' : !got.length ? '#' : '.23B'[got.reduce((m, q) => m | q, 0)];
          }
          say(`1 | z ${z} |${line}|`);
        }
      }
    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('2. walking through, nobody else there', T, () => {
    const failures: string[] = [], N = 12;
    for (const v of ['AS BUILT', 'WITH'] as const)
      for (const [name, way] of Object.entries(WAYS))
        for (const gait of ['sneak', 'walk', 'run', 'sprint'] as const) {
          const runs = Array.from({ length: N }, (_, i) => cross(v, way, gait, i, N));
          say(`2 | ${v} | ${name} | ${gait}: ${sum(runs)}`);
          failures.push(...stuck(`${v}, ${name}, ${gait}`, runs));
        }
    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('3. a quiet way: at least 15 of 20 cross unnoticed', T, () => {
    const N = 20, BAR = 15;
    // what the way itself shows of a sneaking man, before any timing: a sample every half metre of each stretch
    const w = world('WITH', false, ...START);
    w.run(1);
    const ctx = w.ctx();
    QUIET.forEach((q, k) => {
      let open = '';
      if (k) {
        const p = QUIET[k - 1], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.5));
        const inSight = ARCHERS.map((id) => {
          const a = w.archers.find((c) => c.id === id)!;
          let c = 0;
          for (let i = 1; i <= n; i++) if (sees(ctx, a, floor(p.x + ((q.x - p.x) * i) / n, p.z + ((q.z - p.z) * i) / n), CROUCH_HEIGHT, 'WITH')) c++;
          return `${id} ${c}`;
        });
        open = `; of ${n} places on the way there, in sight of ${inSight.join(', ')}`;
      }
      say(`3 | point ${k + 1} (${q.x}, ${q.z}) ${q.why}${open}; ${q.wait ? `waits until ${q.wait.what}` : 'no wait'}`);
    });
    const runs = Array.from({ length: N }, (_, i) => cross('WITH', QUIET, 'sneak', i, N, { waits: true }));
    say(`3 | the quiet way: ${sum(runs)}`);
    QUIET.forEach((q, k) => {
      if (!q.wait) return;
      const s = runs.flatMap((r) => r.waits.filter((x) => x.at === k));
      say(`3 | wait at point ${k + 1} for ${q.wait.id}: mean ${mean(s.map((x) => x.s))} s, longest ${s.length ? f1(Math.max(...s.map((x) => x.s))) : '-'} s; given up in ${s.filter((x) => x.lapsed).length} of ${s.length}`);
    });
    const all = runs.flatMap((r) => r.waits.map((x) => x.s));
    say(`3 | the longest wait: ${all.length ? f1(Math.max(...all)) : '-'} s`);
    // the comparisons: do the waits matter, and does the corner?
    say(`3 | the same way without waiting: ${sum(Array.from({ length: N }, (_, i) => cross('WITH', QUIET, 'sneak', i, N)))}`);
    say(`3 | close under the gallery's face by itself, without waiting: ${sum(Array.from({ length: N }, (_, i) => cross('WITH', WAYS['under the face'], 'sneak', i, N)))}`);
    const bad = runs.filter((r) => byArcher(r) || !r.crossed).map((r) => {
      const n = byArcher(r);
      return `seed ${r.seed}: ${n ? `noticed by ${n.id} (${n.why}) at ${spot(n.where)} after ${f1(n.t)} s` : `never got through, last at ${spot(r.end)}`}`;
    });
    for (const line of bad) say(`3 | failed: ${line}`);
    expect(N - bad.length, `unnoticed across the lane, of ${N}; the others:\n${bad.join('\n')}`).toBeGreaterThanOrEqual(BAR);
  });

  it('4. the quiet way with the reds at their posts (printed only)', T, () => {
    const N = 20;
    const runs = Array.from({ length: N }, (_, i) => cross('WITH', QUIET, 'sneak', i, N, { waits: true, reds: true }));
    const red = (r: Run) => r.alerts.find((n) => !isArcher(n.id));
    for (const r of runs) say(`4 | seed ${r.seed}: ${r.alerts.length ? r.alerts.map((n) => `${n.id} ${n.why} at ${f1(n.t)} s, he at ${spot(n.where)}`).join('; ') : 'nobody'}; ${r.crossed ? 'through' : r.died ? 'dead' : 'not through'} at ${f1(r.seconds)} s ${spot(r.end)}`);
    const first = (want: (id: number) => boolean) => runs.filter((r) => r.alerts.length && want(r.alerts[0].id)).length;
    say(`4 | of ${N}: noticed by an archer ${runs.filter(byArcher).length}, by a red ${runs.filter(red).length}, by nobody ${runs.filter((r) => !r.alerts.length).length}; first an archer ${first(isArcher)}, first a red ${first((id) => !isArcher(id))}; through ${runs.filter((r) => r.crossed).length}, died ${runs.filter((r) => r.died).length}`);
  });
});
