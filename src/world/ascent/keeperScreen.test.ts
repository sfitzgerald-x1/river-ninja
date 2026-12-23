// THE SCREEN ON ARCHER 115's POST (`keeperScreen.ts`; the Mechanics Lead's order), seeds 1, 2 and 3: she sees nothing of the keeper's lesson and
// all of the court as before; nothing else moved; nobody stands, rests or hangs on the two merlons; they are no step; the vine is still walked.
// WRITTEN WITHOUT A RUN. Rows its author is unsure of:
//  a: with `eastTo` -148.5 it would probably fail. From (17, -147.9), the north-east end of her post, the line to the north edge of the 17 m circle leaves
//     the stub (x 18) at z -148.2 to -148.4, just north of the merlon's end; the yard's edge is as close a thing (-148.47). On paper -148 closes both.
//     The table prints every length: the lead chooses from it.
//  e: the counts are of any place he gets to, the river bank under the stub too: a hang there is printed with its place, and may be older than the screen.
//  f: only a NEW solid is a fault. One may be lost: a try that flew off the stub's south or east edge now meets a merlon (printed).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { driveRoute } from '../../poc/world/routeDriver';
import { capDrops, CHAINS, chainStep, DROP_FROM, realPlayer, type RealPlayer } from '../realTries.testkit';
import type { RoutePoint } from '../riverValley';
import { capExitProblems, slideTopProblems } from '../slideTop';
import { FORT_ROUTES } from './arenas';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { KEEPER_SCREEN, KEEPER_SCREEN_ON } from './keeperScreen';

const T = 3_600_000;
const K = KEEPER_SCREEN;
const BOXES = [K.south, K.east];
const TOP = K.south.max.y;
const STUB = { x0: 14, x1: 18, z0: -152, z1: -147.5, top: K.south.min.y };
const FLOOR = 6;
type P3 = { x: number; y: number; z: number };
const show = (q: P3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;

function built(seed: number, on: boolean): Level {
  KEEPER_SCREEN_ON.on = on;
  try { return buildJourney(seed); } finally { KEEPER_SCREEN_ON.on = true; }
}
const alone = (L: Level): Level => ({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
/** a copy of the level with these boxes in it */
const withBoxes = (L: Level, boxes: readonly Box3[], slideTop = true): Level =>
  ({ ...L, solids: [...L.solids, ...boxes.map((box, i): Solid => ({ id: -9000 - i, box, material: 'stone', tag: 'test', ...(slideTop ? { slideTop } : {}) }))] });
const enemy = (L: Level, id: number) => {
  const e = L.spawns.enemies.find((q) => q.id === id);
  if (!e) throw new Error(`no enemy ${id}`);
  return e;
};

// ---- her eyes (the measure of `zz_keeper.reference.txt`)
/** her eyes, 1.55 m up, at every place of her post: within 2.5 m of it on the same top */
function eyes(L: Level, ph: PhysicsWorld): P3[] {
  const a = enemy(L, 115).pos, out: P3[] = [];
  for (let x = -2.5; x <= 2.5; x += 0.5) for (let z = -2.5; z <= 2.5; z += 0.5) {
    if (Math.hypot(x, z) > 2.5) continue;
    const y = ph.groundHeight(a.x + x, a.z + z, a.y + 0.6).y;
    if (Math.abs(y - a.y) < 0.1) out.push({ x: a.x + x, y: y + 1.55, z: a.z + z });
  }
  return out;
}
const sees = (ph: PhysicsWorld, s: P3, p: P3) => [0.4, 1, 1.6].some((u) => ph.lineOfSight(s, { x: p.x, y: p.y + u, z: p.z }));
/** the places within `r` of the heavy, and how many of them she sees from within `far` */
function lesson(L: Level, ph: PhysicsWorld, from: readonly P3[], r: number, far: number): { places: number; seen: number } {
  const h = enemy(L, 112).pos;
  let [places, seen] = [0, 0];
  for (let x = -r; x <= r + 1e-9; x += 1) for (let z = -r; z <= r + 1e-9; z += 1) {
    if (Math.hypot(x, z) > r) continue;
    const p = { x: h.x + x, y: 0, z: h.z + z };
    p.y = ph.groundHeight(p.x, p.z, h.y + 1.5).y;
    if (Math.abs(p.y - h.y) > 2) continue;
    places++;
    if (from.some((s) => Math.hypot(p.x - s.x, p.y + 0.9 - s.y, p.z - s.z) <= far && sees(ph, s, p))) seen++;
  }
  return { places, seen };
}
/** of the walked places in a rectangle at the floor's height (every 0.5 m), how many she sees */
function floorSeen(ph: PhysicsWorld, from: readonly P3[], x0: number, x1: number, z0: number, z1: number): { places: number; seen: number } {
  let [places, seen] = [0, 0];
  for (let x = x0; x <= x1 + 1e-9; x += 0.5) for (let z = z0; z <= z1 + 1e-9; z += 0.5) {
    const y = ph.groundHeight(x, z, FLOOR + 1.5).y;
    if (Math.abs(y - FLOOR) > 0.6) continue;
    places++;
    if (from.some((s) => sees(ph, s, { x, y, z }))) seen++;
  }
  return { places, seen };
}
function sight(L: Level) {
  const ph = new PhysicsWorld(L), from = eyes(L, ph);
  let level = true;
  for (let x = 14; x <= 16; x += 0.25) for (let z = -149.15; z <= -147.65 + 1e-9; z += 0.25) if (Math.abs(ph.groundHeight(x, z, STUB.top + 0.6).y - STUB.top) > 0.01) level = false;
  return {
    near: lesson(L, ph, from, 17, 30), yard: lesson(L, ph, from, 8.5, 40), all: lesson(L, ph, from, 17, 44),
    bridge: floorSeen(ph, from, 18.5, 31, -147.5, -142.5), passage: floorSeen(ph, from, 13, 15, -147.5, -142.5),
    places: from.length, level,
  };
}

// ---- held or not
/** Watches one try: the longest hang and the worst shake. HANG: without ground, water, an edge or the vine, and either not 0.3 m from where it began or
 *  still over the stub's top (a body that falls is long past it). SHAKE: the most turns back within one second. In ticks. */
function watcher() {
  let anchor: P3 | null = null, prev: P3 | null = null, step = { x: 0, z: 0 }, still = 0, over = 0, tick = 0;
  let turns: number[] = [];
  const out = { hang: 0, shake: 0 };
  return {
    out,
    see(q: P3, loose: boolean) {
      tick++;
      if (!anchor || !loose || Math.hypot(q.x - anchor.x, q.y - anchor.y, q.z - anchor.z) >= 0.3) (anchor = { ...q }), (still = 0);
      else still++;
      over = loose && q.y > STUB.top - 0.2 ? over + 1 : 0;
      out.hang = Math.max(out.hang, still, over);
      if (prev) {
        const d = { x: q.x - prev.x, z: q.z - prev.z };
        // (steps under 5 mm are no movement anybody sees)
        if (Math.hypot(d.x, d.z) > 0.005) {
          if (d.x * step.x + d.z * step.z < 0) turns.push(tick);
          step = d;
        }
      }
      prev = { ...q };
      turns = turns.filter((t) => tick - t < 60);
      out.shake = Math.max(out.shake, turns.length);
    },
  };
}
const isLoose = (p: RealPlayer) => !p.body.grounded && !['swim', 'ledgeHang', 'mantle', 'climb'].includes(p.body.mode);

/** Many tries with one player: let go at `start`, a direction held (or none) for 6 s, then nothing for 0.5 s. */
function holds(L: Level) {
  const sim = new Sim(alone(L)), { p } = realPlayer(sim);
  let back = 0;
  sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') back++; });
  const sum = { tries: 0, hangs: 0, shakes: 0, notFree: 0, returned: 0, faults: [] as string[], hang: { ticks: 0, what: 'none' }, shake: { turns: 0, what: 'none' } };
  const go = (start: P3, yaw: number | null, sprint: boolean) => {
    const what = `from ${show(start)} ${yaw === null ? 'no direction' : `${((yaw * 180) / Math.PI).toFixed(0)}° ${sprint ? 'sprinting' : 'on foot'}`}`;
    p.respawn(start, sim.context(emptyInput(), FIXED_DT));
    const w = watcher(), was = back;
    let down = 0, gone = false;
    for (let k = 0; k < 360 && !gone && back === was; k++) {
      const i = { ...emptyInput(), cameraYaw: yaw ?? 0 };
      if (yaw !== null) (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint }), (i.held = { ...i.held, sprint: sprint ? 1 : 0 });
      sim.step(i, FIXED_DT);
      w.see(p.pos, isLoose(p));
      // (off the stub and half a second on lower ground, or in the river: this try is over)
      down = p.body.grounded && p.pos.y < STUB.top - 0.5 ? down + 1 : 0;
      gone = down >= 30 || p.body.mode === 'swim';
    }
    const at = { ...p.pos };
    let free = true;
    if (!gone && back === was && isLoose(p)) {
      for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
      free = !isLoose(p) || Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) >= 0.3;
    }
    sum.tries++;
    const said = [w.out.hang >= 120 ? 'hangs' : '', w.out.shake >= 4 ? 'shakes' : '', free ? '' : 'not free after letting go', back > was ? 'the game put him back' : ''].filter(Boolean);
    if (w.out.hang >= 120) sum.hangs++;
    if (w.out.shake >= 4) sum.shakes++;
    if (!free) sum.notFree++;
    if (back > was) sum.returned++;
    if (said.length) sum.faults.push(`${what}: ${said.join(', ')} at ${show(at)}`);
    if (w.out.hang > sum.hang.ticks) sum.hang = { ticks: w.out.hang, what };
    if (w.out.shake > sum.shake.turns) sum.shake = { turns: w.out.shake, what };
  };
  return { go, sum };
}
const tell = (s: ReturnType<typeof holds>['sum']) => `${s.tries} tries: ${s.hangs} hang, ${s.shakes} shake, ${s.notFree} not free 0.5 s after letting go, ${s.returned} put back; worst: ${(s.hang.ticks * FIXED_DT).toFixed(2)} s without ground ${s.hang.what}, ${s.shake.turns} turns in a second ${s.shake.what}`;
const YAWS = Array.from({ length: 24 }, (_, k) => (k * Math.PI) / 12);

for (const seed of [1, 2, 3])
  describe(`the screen on archer 115's post, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false);
    const mine = L.solids.filter((s) => !bare.solids.some((q) => q.id === s.id));

    it('a. she sees nothing of the lesson; without the screen she does', () => {
      const east = (to: number) => ({ min: { ...K.east.min }, max: { ...K.east.max, z: to } });
      const rows: [string, Box3[]][] = [['no east box', [K.south]], ...[-150, -149.5, -149, -148.5, -148, -147.5].map((to): [string, Box3[]] => [`eastTo ${to}`, [K.south, east(to)]]), ['no screen', []]];
      const say = (name: string, s: ReturnType<typeof sight>) => console.log(`SCREEN seed ${seed} a, ${name}: (1) ${s.near.seen} of ${s.near.places} within 17 m of him seen from within 30 m; (2) ${s.yard.seen} of ${s.yard.places} of his yard from within 40 m; (3) ${s.all.seen} within 17 m from within 44 m; bridge ${s.bridge.seen} of ${s.bridge.places}, passage ${s.passage.seen} of ${s.passage.places}; ${s.places} places on her post, the 2 x 1.5 m round it ${s.level ? 'level and free' : 'NOT FREE'}`);
      let none: ReturnType<typeof sight> | null = null;
      for (const [name, boxes] of rows) say(name, (none = sight(withBoxes(bare, boxes))));
      const now = sight(L);
      say(`AS BUILT (eastTo ${K.eastTo})`, now);
      expect(none!.near.seen, 'control (1)').toBeGreaterThan(100);
      expect(none!.yard.seen, 'control (2)').toBeGreaterThan(100);
      expect(now.level, 'the 2 x 1.5 m round her post').toBe(true);
      expect(now.near.seen, '(1) within 17 m of him, within 30 m of her').toBe(0);
      expect(now.yard.seen, '(2) his yard, within 40 m of her').toBe(0);
    }, T);

    it('b. her view into the court is the same, from every place both levels have', () => {
      const c = L.forts.find((f) => f.id === 1)!.courtyard;
      const [pl, pb] = [new PhysicsWorld(L), new PhysicsWorld(bare)];
      const key = (s: P3) => `${s.x},${s.z}`, kept = new Set(eyes(L, pl).map(key)), from = eyes(bare, pb).filter((s) => kept.has(key(s)));
      const view = (ph: PhysicsWorld) => {
        const out = new Set<string>();
        for (const s of from) for (let x = Math.ceil(c.min.x); x <= c.max.x; x++) for (let z = Math.ceil(c.min.z); z <= c.max.z; z++) if (sees(ph, s, { x, y: ph.groundHeight(x, z, FLOOR + 1.5).y, z })) out.add(`${key(s)} > ${x},${z}`);
        return out;
      };
      const differ = (a: Set<string>, b: Set<string>) => [...[...a].filter((q) => !b.has(q)), ...[...b].filter((q) => !a.has(q))];
      const [on, off] = [view(pl), view(pb)];
      // (the control: a merlon on the stub's WEST edge would cost her the court)
      const west = view(new PhysicsWorld(withBoxes(bare, [box3(14, STUB.top, -152, 14.4, TOP, -147.5)])));
      const d = differ(on, off);
      console.log(`SCREEN seed ${seed} b: from ${from.length} places on her post ${on.size} views of the court with the screen, ${off.size} without, ${d.length} differ; with a merlon on the west edge ${differ(west, off).length} would`);
      expect(from.length).toBeGreaterThan(10);
      expect(off.size).toBeGreaterThan(100);
      expect(differ(west, off).length).toBeGreaterThan(100);
      expect(d.slice(0, 8)).toEqual([]);
    }, T);

    it('c. two new solids and nothing else', () => {
      console.log(`SCREEN seed ${seed} c: ${bare.solids.length} solids, ${L.solids.length} with the screen: ${mine.map((s) => `#${s.id} ${s.tag}`).join(', ')}`);
      const theirs = bare.solids.find((s) => s.tag === K.tag && s.group === K.group)!;
      expect(mine.map((s) => ({ ...s, id: 0 }))).toEqual(BOXES.map((box) => ({ ...theirs, id: 0, box, slideTop: true })));
      expect(new Set(L.solids.map((s) => s.id)).size).toBe(L.solids.length);
      const ids = new Set(mine.map((s) => s.id));
      expect(L.solids.filter((s) => !ids.has(s.id))).toEqual(bare.solids);
      for (const k of Object.keys(bare) as (keyof Level)[]) if (k !== 'solids') expect(L[k], String(k)).toEqual(bare[k]);
      const own = (q: string) => mine.some((s) => q.includes(`solid ${s.id} `));
      expect([...slideTopProblems(L), ...capExitProblems(L, new PhysicsWorld(L))].filter(own)).toEqual([]);
      expect(buildAscent(seed).solids.filter((s) => s.tag === K.tag && s.slideTop)).toEqual([]);
    }, T);

    it('d. nobody stands or rests on it (`capDrops`); without `slideTop` he does', () => {
      const run = (l: Level) => {
        const sim = new Sim(alone(l)), { p } = realPlayer(sim);
        // (his footprint over a merlon, on its top; or his hands on its edge: then his feet are a body's length lower)
        const held = (q: P3) => BOXES.some((b) => q.x > b.min.x - 0.36 && q.x < b.max.x + 0.36 && q.z > b.min.z - 0.36 && q.z < b.max.z + 0.36) && q.y < TOP + 0.3 && q.y > (p.body.mode === 'ledgeHang' ? STUB.top - 0.6 : TOP - 0.5);
        return capDrops(sim, p, BOXES, 13, held, { grid: 0.5 });
      };
      const r = run(L), c = run(withBoxes(bare, BOXES, false));
      console.log(`SCREEN seed ${seed} d: ${r.touched} of ${r.drops} drops touch it, ${r.unplaced} without a clear start; ${r.footholds.length} footholds, ${r.footholds.filter((q) => q.rest).length} rests, ${r.rescued} put back; ${r.pieces.map((q) => `hit ${q.hits}, off by ${JSON.stringify(q.sides)}`).join(' | ')}${r.elsewhere.length ? `; stuck elsewhere: ${r.elsewhere.slice(0, 4).join(' | ')}` : ''}; without \`slideTop\` ${c.footholds.filter((q) => q.rest).length} rests`);
      expect(c.footholds.filter((q) => q.rest).length).toBeGreaterThan(c.drops / 10);
      expect(r.faults.slice(0, 8)).toEqual([]);
      expect(r.footholds.length).toBe(0);
      expect(r.rescued).toBe(0);
      expect(r.touched).toBeGreaterThan(r.drops * 0.7);
    }, T);

    it('e. the corner holds nobody, falling or pushing from the stub’s top; a well does', () => {
      const h = holds(L), starts = new Map<string, P3>();
      // (every 0.25 m over both merlons, and 0.25 m past their edges: his footprint is 0.35 m to a side)
      for (const b of BOXES) for (let x = b.min.x - 0.25; x <= b.max.x + 0.26; x += 0.25) for (let z = b.min.z - 0.25; z <= b.max.z + 0.26; z += 0.25) starts.set(`${x.toFixed(2)},${z.toFixed(2)}`, { x, y: TOP + DROP_FROM, z });
      const tryAll = (s: P3) => { for (const yaw of YAWS) for (const sprint of [false, true]) h.go(s, yaw, sprint); };
      for (const s of starts.values()) h.go(s, null, false), tryAll(s);
      const falls = h.sum.tries;
      for (let x = 16; x <= 17.01; x += 0.25) for (let z = -151; z <= -149.99; z += 0.25) tryAll({ x, y: STUB.top + 0.02, z });
      console.log(`SCREEN seed ${seed} e: ${falls} falls and ${h.sum.tries - falls} from the stub's top; ${tell(h.sum)}${h.sum.faults.length ? `; ${h.sum.faults.slice(0, 5).join(' | ')}` : ''}`);

      // CONTROLS: a shedding top at the bottom of a well, every way off it shut, holds the real player until the game takes him out …
      const [x, z] = [16, -150], up = TOP + 5;
      const well = holds(withBoxes(bare, [box3(x - 0.5, STUB.top, z - 0.5, x + 0.5, TOP, z + 0.5), box3(x - 1, STUB.top, z - 1, x - 0.5, up, z + 1), box3(x + 0.5, STUB.top, z - 1, x + 1, up, z + 1), box3(x - 0.5, STUB.top, z - 1, x + 0.5, up, z - 0.5), box3(x - 0.5, STUB.top, z + 0.5, x + 0.5, up, z + 1)]));
      for (const yaw of YAWS) well.go({ x, y: TOP + DROP_FROM, z }, yaw, false);
      // … and the watcher tells a hang and a shake from a fall, on made-up paths
      const path = (at: (k: number) => P3) => { const w = watcher(); for (let k = 0; k < 150; k++) w.see(at(k), true); return w.out; };
      const [hung, shaken, fallen] = [path(() => ({ x, y: 9, z })), path((k) => ({ x: x + 0.05 * ((k >> 2) % 2), y: 9, z })), path((k) => ({ x, y: 13 - k * 0.1, z }))];
      console.log(`SCREEN seed ${seed} e, controls: the well: ${tell(well.sum)}; made-up paths: hang ${hung.hang}, shake ${shaken.shake}, fall ${fallen.hang} and ${fallen.shake}`);
      expect(well.sum.faults.length).toBe(YAWS.length);
      expect(hung.hang).toBeGreaterThanOrEqual(120);
      expect(shaken.shake).toBeGreaterThanOrEqual(4);
      expect([fallen.hang < 120, fallen.shake]).toEqual([true, 0]);

      expect(h.sum.faults.slice(0, 8)).toEqual([]);
      expect([h.sum.hangs, h.sum.shakes, h.sum.notFree, h.sum.returned]).toEqual([0, 0, 0, 0]);
    }, T);

    it('f. it is no step: 2,000 tries with every chain of moves bring him onto the same solids', () => {
      const rng = new Rng(11500 + seed), pl = new PhysicsWorld(L), pb = new PhysicsWorld(bare);
      const body = (q: P3): Box3 => ({ min: { x: q.x - 0.35, y: q.y + 0.02, z: q.z - 0.35 }, max: { x: q.x + 0.35, y: q.y + 1.8, z: q.z + 0.35 } });
      const starts: { at: P3; yaw: number; outside: boolean }[] = [];
      while (starts.length < 2000) {
        const outside = starts.length % 2 === 1;
        const x = outside ? rng.range(STUB.x0 - 6, STUB.x1 + 6) : rng.range(14.4, 17), z = outside ? rng.range(STUB.z0 - 6, STUB.z1 + 6) : rng.range(-151, -147.9);
        const y = outside ? pb.groundHeight(x, z, FLOOR + 1.5).y : STUB.top, at = { x, y: y + 0.02, z };
        const water = pb.waterAt(x, z);
        if ((outside && water && water.surfaceY > y) || !pl.isFree(body(at)) || !pb.isFree(body(at))) continue;
        // (from outside at the stub, three in four; the rest and all from its top anywhere)
        const aim = { x: rng.range(STUB.x0, STUB.x1), z: rng.range(STUB.z0, STUB.z1) };
        starts.push({ at, yaw: outside && rng.next() < 0.75 ? Math.atan2(aim.x - x, aim.z - z) : rng.range(0, 2 * Math.PI), outside });
      }
      const run = (l: Level) => {
        const sim = new Sim(alone(l)), { p, airSpins } = realPlayer(sim), on = new Map<number, string>();
        const out = { on, spins: 0, stood: { x: 0, y: -Infinity, z: 0 } as P3, feet: -Infinity, below: -Infinity };
        starts.forEach(({ at, yaw, outside }, n) => {
          p.respawn(at, sim.context(emptyInput(), FIXED_DT));
          for (let i = 0; i < 10; i++) sim.step(emptyInput(), FIXED_DT);
          let climbed = false;
          // (the chains by pairs of starts, so that each is tried from the top and from outside)
          for (let k = 0; k < 210; k++) {
            chainStep(sim, p, yaw, k, CHAINS[(n >> 1) % CHAINS.length]);
            const q = p.pos, s = p.body.groundSolid;
            if (p.body.grounded) {
              if (s) on.set(s.id, `#${s.id} ${s.tag ?? s.material}`);
              if (q.y > out.stood.y) out.stood = { ...q };
            }
            if (!outside) continue;
            climbed ||= p.body.mode === 'climb' || (p.body.grounded && q.y > STUB.top - 0.1);
            out.feet = Math.max(out.feet, q.y);
            if (!climbed) out.below = Math.max(out.below, q.y);
          }
        });
        out.spins = airSpins();
        return out;
      };
      const [a, b] = [run(L), run(bare)];
      const only = (p: Map<number, string>, q: Map<number, string>) => [...p].filter(([id]) => !q.has(id)).map(([, name]) => name);
      const [gained, lost] = [only(a.on, b.on), only(b.on, a.on)];
      const under = (y: number) => `${(TOP - y).toFixed(2)} m`;
      console.log(`SCREEN seed ${seed} f: ${starts.length} tries, ${a.spins} spins in the air; he stands on ${a.on.size} solids with the screen, ${b.on.size} without; new ${gained.join(', ') || 'none'}, lost ${lost.join(', ') || 'none'}; highest he stands ${show(a.stood)} with, ${show(b.stood)} without; from the ground outside his feet stay ${under(a.below)} under the screen's top (${under(b.below)} without) while he has not used the vine or stood as high as the stub, ${under(a.feet)} (${under(b.feet)}) with those (negative: over it)`);
      expect(a.spins).toBeGreaterThan(100);
      expect(gained, 'new with the screen').toEqual([]);
    }, T);

    it('g. the way up stays: the vine on the south stub, 30 jittered tries; with its face boarded up none', () => {
      const R = FORT_ROUTES.find((q) => q.name === "the vine on the gatehouse's south stub")!;
      const route = R.legs.map(([x, z, move]): RoutePoint => ({ x, z, move }));
      const run = (l: Level, tries: number) => {
        const rng = new Rng(4100 + R.name.length), fails: string[] = [];
        for (let k = 0; k < tries; k++) {
          const sim = new Sim(alone(l)), s = { x: route[0].x + rng.next() - 0.5, z: route[0].z + rng.next() - 0.5 };
          const yaw = Math.atan2(route[1].x - s.x, route[1].z - s.z) + (rng.next() - 0.5) * 0.8;
          const player = createPlayer({ spawn: { x: s.x, y: sim.physics.groundHeight(s.x, s.z, FLOOR + 1).y + 0.02, z: s.z }, yaw });
          sim.add(player);
          for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
          const r = driveRoute(sim, player, [{ ...route[0], ...s }, ...route.slice(1)], { legTimeout: 15, arrive: 0.8 }), p = player.motor.pos;
          const onPost = Math.hypot(p.x - R.post.x, p.z - R.post.z) < 1.2 && Math.abs(p.y - (FLOOR + R.post.top)) < 0.3 && player.motor.mode === 'ground';
          if (!r.ok || !onPost) fails.push(`try ${k}: ${r.failure ?? `ended at ${show(p)}`}`);
        }
        return fails;
      };
      const fails = run(L, 30), shut = run(withBoxes(bare, [box3(13.5, FLOOR - 1, -152, 14, TOP + 5, -147.5)]), 5);
      console.log(`SCREEN seed ${seed} g: ${30 - fails.length} of 30 on her post by the vine${fails.length ? `; ${fails.slice(0, 3).join(' | ')}` : ''}; with the west face boarded up ${5 - shut.length} of 5`);
      expect(shut.length).toBe(5);
      expect(fails).toEqual([]);
    }, T);
  });
