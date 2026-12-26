// THE 40 m BOWS AND THE SHRINES: does an archer who reaches 40 m and, alerted, sees 44 m disturb a player who rests at a shrine?
// On the journey (seed 1), the shipped actors, nothing patched. Every number is read from ARCHER / ARCHER_AI, so the same file runs on
// the code before the change too. Report and bars, long form (JOURNEY_LONG=1); every line starts with [reach40-places].
//  A  nobody has noticed him: he rests at the shrine            B  she has noticed him: he runs to the shrine and rests there
//     (A and B: one row each per entry of SHRINE_LINES, under the names given there; the world's level check reads that list)
//  C  places inside a shrine's circle she could shoot at        D  the ring round the Fort shrine, archer 114 (checks the bench)
//  E  archer 2101 and group 232's ambush ground
import { describe, expect, it } from 'vitest';
import type { Checkpoint, EnemySpawn, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { dist3, distXZ, forwardFromYaw, Rng, yawOf, type Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';
import { alongYaw } from '../bandit/botkit';
import { deliverHit, makeHit } from '../shared/damage';
import { isEnemyActor, type EnemyActor } from '../shared/enemy';
import { isUnstandableTop } from '../shared/kinematics';
import { ARCHER, NINJA, STEALTH } from '../shared/tuning';
import { ARCHER_AI, ArcherActor, rememberAuthoredZones } from './archer';
import { SHRINE_LINES } from './shrineLines';

const LONG = { timeout: 1_800_000 };
const REST_S = 60;
const KEEP_M = 60; // enemies farther than this from the shrine and from the archer are left out
const MAX: number = ARCHER.maxRange;
const SIGHT: number = ARCHER.visionRangeAlert;
const SHRINE_R: number = ARCHER_AI.noDraw.shrineR;
const SHRINE_DY: number = ARCHER_AI.noDraw.shrineDy;
const P_R = BODY_SIZE.player.radius;
const P_H = BODY_SIZE.player.height;
const WALK = 0.45; // stick: a walk (a full stick runs), so he stops where he is meant to

const say = (s: string): void => console.log(`[reach40-places] ${s}`);
const at = (p: Vec3): string => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
/** Let the runner breathe between two runs (each is one long synchronous stretch). */
const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------- the world
let built: Level | null = null;
const journey = (): Level => (built ??= buildJourney(1));
function spawnOf(id: number): EnemySpawn {
  const s = journey().spawns.enemies.find((e) => e.id === id);
  if (!s) throw new Error(`no spawn ${id} on the journey`);
  return s;
}
function shrineOf(name: string): Checkpoint {
  const c = journey().checkpoints.find((k) => k.shrine && k.name === name);
  if (!c) throw new Error(`no ${name} on the journey`);
  return c;
}
const nearPair = (a: EnemySpawn, shrine: Vec3): EnemySpawn[] => journey().spawns.enemies.filter((e) => distXZ(e.pos, shrine) <= KEEP_M || distXZ(e.pos, a.pos) <= KEEP_M);

interface Log {
  aware: { t: number; id: number; level: string; reason: string; pos: Vec3; off: number }[];
  /** Attacks begun ('shoot' = a draw): by whom, from where, and where he stood. */
  tells: { t: number; id: number; kind: string; pos: Vec3; him: Vec3 }[];
  hits: { t: number; by: number; kind: string }[];
}
/** A fresh world as the game makes it, with only `spawns` alive in it. */
function world(spawns: readonly EnemySpawn[]) {
  const J = journey();
  const L: Level = { ...J, spawns: { ...J.spawns, enemies: J.spawns.enemies } };
  rememberAuthoredZones(L); // (before anything is left out, as main.ts does: every group keeps its ground)
  L.spawns.enemies = structuredClone([...spawns]);
  const sim = new Sim(L);
  const gates = new GateController(sim, { swing: true });
  const player = components.createPlayer(sim, L);
  components.spawnEnemies(sim, L);
  const log: Log = { aware: [], tells: [], hits: [] };
  sim.events.on('awareness', (e) => log.aware.push({ t: sim.time, id: e.enemyId, level: e.level, reason: e.reason ?? '?', pos: { ...e.pos }, off: dist3(e.pos, player.pos) }));
  sim.events.on('enemyTelegraph', (e) => log.tells.push({ t: sim.time, id: e.enemyId, kind: e.kind, pos: { ...e.pos }, him: { ...player.pos } }));
  sim.events.on('hit', (e) => {
    if (e.targetId === player.id && e.damage > 0) log.hits.push({ t: sim.time, by: e.attackerId, kind: e.kind });
  });
  return {
    sim,
    player,
    log,
    ctx: () => sim.context(emptyInput(), FIXED_DT),
    step(input: InputState): void {
      sim.step(input, FIXED_DT);
      gates.step();
      player.heal?.(99); // (a report on what they do, not on how long he lasts; every hit is counted)
    },
    foes: (): EnemyActor[] => sim.actors.filter(isEnemyActor).filter((a) => a.alive()),
    archer(id: number): ArcherActor {
      const a = sim.actors.find((q) => q.id === id);
      if (!(a instanceof ArcherActor)) throw new Error(`${id} is no archer in this world`);
      return a;
    },
  };
}
type World = ReturnType<typeof world>;

const steps = (seconds: number): number => Math.round(seconds / FIXED_DT);
const stay = (w: World, yaw: number): InputState => alongYaw(w.player, yaw, null, []);
function toward(w: World, p: Vec3, stick: number): InputState {
  const i = alongYaw(w.player, yawOf({ x: p.x - w.player.pos.x, y: 0, z: p.z - w.player.pos.z }), null, ['forward']);
  i.move = { x: 0, y: stick };
  return i;
}
/** The world runs a seeded while before he is there (he waits at the level's start): scans and patrols are met at every phase. */
function lead(w: World, rng: Rng): void {
  const n = steps(rng.range(0.2, ARCHER.postDwell + ARCHER.watchDwell));
  for (let k = 0; k < n; k++) w.step(emptyInput());
}
/** Put down 4 m off at `from`, he walks to `to`: an arrival that holds the archers' fire until he has moved is over. */
function arrive(w: World, from: Vec3, to: Vec3): boolean {
  w.player.respawn({ ...from }, w.ctx());
  for (let k = 0; k < steps(8); k++) {
    if (distXZ(w.player.pos, to) <= 0.3) return true;
    w.step(toward(w, to, WALK));
  }
  return false;
}

// ---------------------------------------------------------------- places
/** His feet standing free at (x, z) on the highest floor under `fromY`: level under the whole body, dry, in no cover or hazard. */
function standAt(ph: PhysicsWorld, x: number, z: number, fromY: number): Vec3 | null {
  const g = ph.groundHeight(x, z, fromY);
  if (isUnstandableTop(g.solid)) return null;
  let y = g.y;
  for (const dx of [-P_R, P_R])
    for (const dz of [-P_R, P_R]) {
      const h = ph.groundHeight(x + dx, z + dz, fromY).y;
      if (Math.abs(h - g.y) > 0.35) return null;
      y = Math.max(y, h);
    }
  const water = ph.waterAt(x, z);
  if (water && water.surfaceY > y - 0.05) return null;
  const p = { x, y: y + 0.02, z };
  const b = bodyBox({ pos: p, radius: P_R, height: P_H });
  if (!ph.isFree(b) || ph.inZone(b, 'thicket') || ph.inZone(b, 'deepWater') || ph.inZone(b, 'killVolume')) return null;
  return p;
}
/** A place 4.2 m from `p` from which he can walk to it in a straight line (bearings tried from the `first`), or null. */
function approachTo(ph: PhysicsWorld, p: Vec3, first: number): Vec3 | null {
  for (let k = 0; k < 16; k++) {
    const f = forwardFromYaw(((first + k) % 16) * (Math.PI / 8));
    let q: Vec3 | null = p;
    for (let i = 1; i <= 12 && q; i++) {
      const n = standAt(ph, p.x + f.x * 0.35 * i, p.z + f.z * 0.35 * i, q.y + 0.6);
      q = n && Math.abs(n.y - q.y) <= 0.35 ? n : null;
    }
    if (q) return q;
  }
  return null;
}
/** Where an archer stands of her own accord: her post and the ends of her patrol. */
const standsOf = (s: EnemySpawn): Vec3[] => [s.pos, ...(s.patrol ?? [])];
/** Her clear view of a player at `p` from `from`, facing him (perception.ts canSee: range, elevation, a line to head, middle or shins). */
function seesFrom(ph: PhysicsWorld, from: Vec3, p: Vec3): boolean {
  const eye = { x: from.x, y: from.y + NINJA.eyeHeight, z: from.z };
  const mid = { x: p.x, y: p.y + P_H / 2, z: p.z };
  const shade = ph.inZone(bodyBox({ pos: p, radius: P_R, height: P_H }), 'shadow') ? STEALTH.shadowRangeMul : 1;
  if (dist3(eye, mid) > SIGHT * shade) return false;
  const up = (Math.atan2(mid.y - eye.y, distXZ(eye, mid)) * 180) / Math.PI;
  if (up > NINJA.visionUpDeg || up < -ARCHER.visionDownDeg) return false;
  return [P_H - 0.15, P_H / 2, 0.35].some((h) => ph.lineOfSight(eye, { x: p.x, y: p.y + h, z: p.z }));
}
/** Her arrow's way, bow to chest, from `from` to a player at `p`: its length, or Infinity where something stands in it. */
function shotLength(ph: PhysicsWorld, from: Vec3, p: Vec3): number {
  const f = forwardFromYaw(yawOf({ x: p.x - from.x, y: 0, z: p.z - from.z }));
  const bow = { x: from.x + f.x * ARCHER_AI.bowForward, y: from.y + ARCHER_AI.bowHeight, z: from.z + f.z * ARCHER_AI.bowForward };
  const chest = { x: p.x, y: p.y + P_H * 0.6, z: p.z };
  return ph.lineOfSight(bow, chest) ? dist3(bow, chest) : Infinity;
}
const couldShoot = (ph: PhysicsWorld, stands: readonly Vec3[], p: Vec3): boolean => stands.some((s) => shotLength(ph, s, p) <= MAX && seesFrom(ph, s, p));

interface Place {
  p: Vec3;
  /** 4 m off, where he is put down */
  from: Vec3;
}
/** Up to `n` seeded places that `sample` offers, at least 0.75 m apart, each with a way to walk up to it. */
function pickPlaces(ph: PhysicsWorld, n: number, rng: Rng, sample: () => Vec3 | null): Place[] {
  const out: Place[] = [];
  for (let k = 0; k < 6000 && out.length < n; k++) {
    const p = sample();
    if (!p || out.some((q) => dist3(q.p, p) < 0.75)) continue;
    const from = approachTo(ph, p, rng.int(0, 15));
    if (from) out.push({ p, from });
  }
  return out;
}
/** A seeded point of the ring r0 … r1 round `c` (even over its area), on the floor under `fromY`. */
function onRing(ph: PhysicsWorld, rng: Rng, c: Vec3, r0: number, r1: number, fromY: number): Vec3 | null {
  const a = rng.range(0, Math.PI * 2);
  const r = Math.sqrt(rng.range(r0 * r0, r1 * r1));
  return standAt(ph, c.x + Math.sin(a) * r, c.z + Math.cos(a) * r, fromY);
}
/** Inside a shrine's circle, half a metre clear of its edges (so that a step aside does not leave it). */
const inCircle = (ph: PhysicsWorld, rng: Rng, c: Vec3): Vec3 | null => {
  const p = onRing(ph, rng, c, 0, SHRINE_R - 0.5, c.y + 2.5);
  return p && Math.abs(p.y - c.y) <= SHRINE_DY - 0.5 ? p : null;
};

// ---------------------------------------------------------------- the trails
interface Trail {
  at: Vec3[];
  /** Metres to the shrine by way of the trails, and the next point on the way there (-1: the shrine itself). */
  far: number[];
  next: number[];
}
/** The level's trails within 130 m of a shrine, a point a metre, joined where they meet; shortest ways to the shrine. */
function trailsTo(ph: PhysicsWorld, L: Level, shrine: Vec3): Trail {
  const pts: Vec3[] = [];
  const along: boolean[] = []; // (is the point before it the one before it on the same trail?)
  for (const path of L.paths ?? []) {
    let y = -Infinity;
    let joined = false;
    for (let k = 1; k < path.points.length; k++) {
      const a = path.points[k - 1], b = path.points[k];
      const n = Math.max(1, Math.ceil(distXZ(a, b))) * 4; // (quarter metres: the floor is followed up a stair, not looked up from the straight line)
      for (let i = k === 1 ? 0 : 1; i <= n; i++) {
        const t = i / n;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (Math.hypot(x - shrine.x, z - shrine.z) > 130) {
          y = -Infinity;
          joined = false;
          continue;
        }
        y = ph.groundHeight(x, z, Math.max(y, a.y + (b.y - a.y) * t) + 0.6).y;
        if (i % 4) continue;
        pts.push({ x, y, z });
        along.push(joined);
        joined = true;
      }
    }
  }
  const knee = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 0.9, z: p.z });
  const links: { to: number; d: number }[][] = pts.map(() => []);
  const link = (i: number, j: number, d: number): void => {
    links[i].push({ to: j, d });
    links[j].push({ to: i, d });
  };
  for (let j = 0; j < pts.length; j++) {
    if (along[j]) link(j - 1, j, dist3(pts[j - 1], pts[j]));
    // (another trail, or the same one coming back, close by with nothing between: a crossing; dearer, so that he keeps to the trail)
    for (let i = 0; i < j - 1; i++) if (distXZ(pts[i], pts[j]) <= 2.5 && Math.abs(pts[i].y - pts[j].y) <= 1 && ph.lineOfSight(knee(pts[i]), knee(pts[j]))) link(i, j, dist3(pts[i], pts[j]) * 1.5);
  }
  const far = pts.map(() => Infinity);
  const next = pts.map(() => -1);
  const byNear = pts.map((p, i) => ({ i, d: dist3(p, shrine) })).sort((p, q) => p.d - q.d);
  const door = byNear.find((q) => ph.lineOfSight(knee(pts[q.i]), knee(shrine))) ?? byNear[0];
  if (door) far[door.i] = door.d;
  const open = new Set(pts.keys());
  while (open.size) {
    let i = -1;
    for (const k of open) if (far[k] < Infinity && (i < 0 || far[k] < far[i])) i = k;
    if (i < 0) break;
    open.delete(i);
    for (const l of links[i])
      if (far[i] + l.d < far[l.to]) {
        far[l.to] = far[i] + l.d;
        next[l.to] = i;
      }
  }
  return { at: pts, far, next };
}
/** The way from trail point `i` to the shrine, the shrine last. */
function wayFrom(T: Trail, i: number, shrine: Vec3): Vec3[] {
  const out: Vec3[] = [];
  for (let k = T.next[i]; k >= 0; k = T.next[k]) out.push(T.at[k]);
  out.push(shrine);
  return out;
}
/** He runs the way, point to point, and walks the last steps. null: he is there; else where he stuck (2 s without getting nearer). */
function runWay(w: World, way: readonly Vec3[], each: () => void): Vec3 | null {
  const rest = way.map(() => 0);
  for (let k = way.length - 2; k >= 0; k--) rest[k] = rest[k + 1] + distXZ(way[k], way[k + 1]);
  let k = 0;
  let best = Infinity;
  let bestAt = w.sim.time;
  while (w.player.alive()) {
    const me = w.player.pos;
    while (k < way.length - 1 && (distXZ(me, way[k]) < 0.9 || distXZ(me, way[k + 1]) < distXZ(way[k], way[k + 1]))) k++;
    const d = distXZ(me, way[k]);
    if (k === way.length - 1 && d < 0.8) return null;
    if (d + rest[k] < best - 0.3) {
      best = d + rest[k];
      bestAt = w.sim.time;
    } else if (w.sim.time - bestAt >= 2) break;
    w.step(toward(w, way[k], k === way.length - 1 && d < 2.5 ? WALK : 1));
    each();
  }
  return { ...w.player.pos };
}

// ---------------------------------------------------------------- one place, one minute, she alone with him
interface Stood {
  draws: number;
  hits: number;
  /** Seconds she saw him, and saw him within her bow's reach. */
  saw: number;
  could: number;
  refused: number;
  first: string;
}
/** He stands at `place` for a minute, she kept alert: null when he could not walk up to it. */
function standThere(id: number, place: Place, seed: number): Stood | null {
  const w = world([spawnOf(id)]);
  lead(w, new Rng(seed));
  if (!arrive(w, place.from, place.p)) return null;
  const her = w.archer(id);
  const t0 = w.sim.time;
  const refused0 = her.zoneStats.refused;
  let saw = 0, could = 0;
  for (let k = 0; k < steps(REST_S) && w.player.alive(); k++) {
    if (k % steps(1) === 0) her.notice(w.ctx(), { ...w.player.pos }, 'group'); // ('sight' only makes an unaware archer suspicious)
    // (an arrow pushes him: he steps back to his place, so that it is this place that is measured)
    w.step(distXZ(w.player.pos, place.p) > 0.45 ? toward(w, place.p, WALK) : stay(w, 0));
    if (her.debug().sinceSeen > 0) continue;
    saw += FIXED_DT;
    if (shotLength(w.sim.physics, her.pos, w.player.pos) <= MAX) could += FIXED_DT;
  }
  const draws = w.log.tells.filter((e) => e.t >= t0 && e.id === id && e.kind === 'shoot');
  return {
    draws: draws.length,
    hits: w.log.hits.filter((e) => e.t >= t0).length,
    saw,
    could,
    refused: her.zoneStats.refused - refused0,
    first: draws.length ? `first draw at ${(draws[0].t - t0).toFixed(2)} s, she at ${at(draws[0].pos)}, he at ${at(draws[0].him)}` : 'no draw',
  };
}
/** Every place of a row: a line each, and a failure for each draw where `silent` is asked. */
async function standAll(row: string, id: number, places: readonly Place[], silent: boolean, failures: string[]): Promise<{ draws: number; hits: number; stood: number }> {
  const sum = { draws: 0, hits: 0, stood: 0 };
  let could = 0;
  for (const [k, place] of places.entries()) {
    const seed = id * 1000 + k;
    const r = standThere(id, place, seed);
    const name = `${row} #${id} place ${k + 1} (seed ${seed}) he at ${at(place.p)}, put down at ${at(place.from)}, her post ${at(spawnOf(id).pos)}`;
    if (!r) {
      say(`${name}: NOT REACHED, not counted`);
      failures.push(`${name}: he could not walk up to it (the bench)`);
      continue;
    }
    sum.draws += r.draws;
    sum.hits += r.hits;
    sum.stood++;
    could += r.could;
    say(`${name}: draws ${r.draws}, hits ${r.hits}; she saw him ${r.saw.toFixed(1)} s, with a shot in reach ${r.could.toFixed(1)} s, refused by a no-draw ground on ${r.refused} steps`);
    if (silent && r.draws) failures.push(`${name}: ${r.draws} draws, ${r.first}`);
    await breathe();
  }
  say(`${row} #${id}: ${places.length} places found, ${sum.stood} stood at, draws ${sum.draws}, hits ${sum.hits}, a shot in reach ${could.toFixed(1)} s in all`);
  return sum;
}
const verdict = (failures: readonly string[]): void => {
  for (const f of failures) say(`FAILED ${f}`);
  expect(failures).toEqual([]);
};

describe('the list of shrine lines (shrineLines.ts)', () => {
  it('names an archer and a shrine of the journey in every entry, and no entry twice', { timeout: 120_000 }, () => {
    // When the garden is on, old palace posts 3012–3014 (and Terrace shrine) are replaced by the garden's own archers.
    const retiredByGarden = new Set([3012, 3013, 3014]);
    const active = SHRINE_LINES.filter((l) => !retiredByGarden.has(l.archer) || journey().spawns.enemies.some((e) => e.id === l.archer));
    for (const l of active) {
      expect(spawnOf(l.archer).class, `${l.archer}`).toBe('archer');
      expect(shrineOf(l.shrine).shrine, l.shrine).toBe(true);
    }
    expect(new Set(SHRINE_LINES.map((l) => l.rows[0])).size).toBe(SHRINE_LINES.length);
  });
});

describe.runIf(longForm())(`the archers' bows of ${MAX} m and the places of rest`, () => {
  for (const l of SHRINE_LINES) it(l.rows[0], LONG, async () => {
    const failures: string[] = [];
    say(`A the bow reaches ${MAX} m, an alerted archer sees ${SIGHT} m; he stands still (the game has no kneeling or resting action at a shrine)`);
    for (const [id, name] of [[l.archer, l.shrine]] as const) {
      const shrine = shrineOf(name).pos;
      const spawns = nearPair(spawnOf(id), shrine);
      const all = { left: 0, hers: 0, meter: 0, near: Infinity, nearWho: 'nobody', came: 0, hits: 0 };
      for (let seed = 1; seed <= 20; seed++) {
        const rng = new Rng(seed * 7919 + id);
        const w = world(spawns);
        lead(w, rng);
        const ph = w.sim.physics;
        const chest = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 1.2, z: p.z });
        let free: Vec3 | null = null;
        for (let k = 0; k < 500 && !free; k++) {
          const p = onRing(ph, rng, shrine, 0, 2.9, shrine.y + 1);
          if (p && Math.abs(p.y - shrine.y) <= 0.4 && ph.lineOfSight(chest(p), chest(shrine))) free = p;
        }
        if (!free) {
          failures.push(`A #${id} seed ${seed}: no free spot within 3 m of the ${name} ${at(shrine)} (the bench)`);
          continue;
        }
        const spot: Vec3 = free;
        const her = w.archer(id);
        w.player.respawn({ ...spot }, w.ctx());
        const t0 = w.sim.time;
        const there = new Set(w.foes().filter((e) => distXZ(e.pos, spot) <= SHRINE_R).map((e) => e.id));
        const came = new Map<number, string>();
        let meter = 0, near = Infinity, nearWho = 'nobody';
        for (let k = 0; k < steps(REST_S) && w.player.alive(); k++) {
          w.step(stay(w, shrineOf(name).yaw ?? 0));
          meter = Math.max(meter, her.debug().meter);
          for (const e of w.foes()) {
            const d = distXZ(e.pos, w.player.pos);
            if (d < near) {
              near = d;
              nearWho = `#${e.id} at ${at(e.pos)} after ${(w.sim.time - t0).toFixed(1)} s`;
            }
            if (d <= SHRINE_R && !there.has(e.id) && !came.has(e.id)) came.set(e.id, `#${e.id} (${e.awareness()}) at ${at(e.pos)} after ${(w.sim.time - t0).toFixed(1)} s`);
          }
        }
        const left = w.log.aware.filter((e) => e.t >= t0 && e.level !== 'unaware');
        const hers = left.filter((e) => e.id === id);
        const hits = w.log.hits.filter((e) => e.t >= t0).length;
        const case_ = `A #${id} at the ${name} seed ${seed}: he at ${at(spot)}, she at ${at(her.pos)}`;
        say(`${case_}: noticed by ${left.map((e) => `#${e.id} ${e.level} by ${e.reason} at ${(e.t - t0).toFixed(1)} s from ${e.off.toFixed(1)} m`).join(', ') || 'nobody'}; her meter ${meter.toFixed(2)}; nearest ${near.toFixed(1)} m, ${nearWho}; hits ${hits}${w.player.alive() ? '' : '; HE DIED'}`);
        if (hers.length) failures.push(`${case_}: she noticed him: ${hers.map((e) => `${e.level} by ${e.reason} at ${(e.t - t0).toFixed(1)} s, she at ${at(e.pos)}, ${e.off.toFixed(1)} m off`).join(', ')}`);
        if (came.size) failures.push(`${case_}: came within ${SHRINE_R} m: ${[...came.values()].join(', ')}`);
        if (!w.player.alive()) failures.push(`${case_}: he died`);
        all.left += left.length;
        all.hers += hers.length;
        all.came += came.size;
        all.hits += hits;
        all.meter = Math.max(all.meter, meter);
        if (near < all.near) {
          all.near = near;
          all.nearWho = `${nearWho}, seed ${seed}`;
        }
        await breathe();
      }
      say(`A #${id} at the ${name} ${at(shrine)}, 20 rests among ${spawns.length} enemies: left 'unaware' ${all.left} times, she ${all.hers}; her highest meter ${all.meter.toFixed(2)}; nearest ${all.near.toFixed(1)} m (${all.nearWho}); came within ${SHRINE_R} m: ${all.came}; hits ${all.hits}`);
    }
    verdict(failures);
  });

  for (const l of SHRINE_LINES) it(l.rows[1], LONG, async () => {
    const failures: string[] = [];
    for (const [id, name] of [[l.archer, l.shrine]] as const) {
      const shrine = shrineOf(name).pos;
      const mine = spawnOf(id);
      const spawns = nearPair(mine, shrine);
      // THE START, found once: the trail point nearest the shrine by trail, outside her no-draw grounds, in her clear view
      const survey = world([mine]);
      const ph = survey.sim.physics;
      const c = survey.ctx();
      const eyes = survey.archer(id);
      const stands = standsOf(mine);
      const T = trailsTo(ph, survey.sim.level, shrine);
      const round = (p: Vec3): Vec3[] => [p, { ...p, x: p.x + 0.4 }, { ...p, x: p.x - 0.4 }, { ...p, z: p.z + 0.4 }, { ...p, z: p.z - 0.4 }];
      const inView = (p: Vec3): boolean => stands.some((s) => seesFrom(ph, s, p));
      const open = (p: Vec3): boolean => round(p).every((q) => !eyes.inNoDrawZone(c, q));
      const offShrine = (p: Vec3): boolean => distXZ(p, shrine) > SHRINE_R + 0.5;
      const order = [...T.at.keys()].filter((i) => T.far[i] < Infinity).sort((i, j) => T.far[i] - T.far[j]);
      let start = -1, strict = true;
      for (const rule of [open, offShrine]) {
        for (const i of order) {
          if (!offShrine(T.at[i])) continue;
          const p = standAt(ph, T.at[i].x, T.at[i].z, T.at[i].y + 0.6);
          if (p && rule(p) && inView(p) && approachTo(ph, p, 0)) {
            start = i;
            break;
          }
        }
        if (start >= 0) break;
        strict = false; // (no such point: her other no-draw grounds are let go, the shrine's own circle is kept)
      }
      if (start < 0) {
        say(`B #${id} at the ${name}: NO trail point outside the shrine's circle in her clear view within ${SIGHT} m of ${stands.map(at).join(', ')}: not measured`);
        failures.push(`B #${id} at the ${name} ${at(shrine)}: no place to start from, she at ${at(mine.pos)} (the bench)`);
        continue;
      }
      const node = T.at[start];
      const way = wayFrom(T, start, shrine);
      say(`B #${id} at the ${name} ${at(shrine)}: he starts at ${at(node)}, ${T.far[start].toFixed(1)} m by trail, ${distXZ(node, shrine).toFixed(1)} m straight, ${dist3(node, mine.pos).toFixed(1)} m from her post ${at(mine.pos)}${strict ? '' : `; NOT outside all her no-draw grounds: no trail point in her view within ${SIGHT} m is, this is the nearest outside the shrine's circle`}`);
      const all = { made: 0, own: 0, inside: 0, wayDraws: 0, wayHits: 0, restHits: 0, came: 0, alertS: 0 };
      for (let seed = 1; seed <= 20; seed++) {
        const rng = new Rng(seed * 104729 + id);
        // (a metre either way, still a place of the same kind)
        const place = pickPlaces(ph, 1, rng, () => {
          const p = onRing(ph, rng, node, 0, 1, node.y + 0.6);
          return p && offShrine(p) && (!strict || open(p)) && inView(p) ? p : null;
        })[0];
        const case_ = `B #${id} at the ${name} seed ${seed}`;
        if (!place) {
          failures.push(`${case_}: no free start round ${at(node)} (the bench)`);
          continue;
        }
        const w = world(spawns);
        lead(w, rng);
        const her = w.archer(id);
        if (!arrive(w, place.from, place.p)) {
          say(`${case_}: from ${at(place.from)} he did not get to the start ${at(place.p)}, he at ${at(w.player.pos)}: NOT MADE`);
          await breathe();
          continue;
        }
        const t0 = w.sim.time;
        const faceHer = yawOf({ x: her.pos.x - w.player.pos.x, y: 0, z: her.pos.z - w.player.pos.z });
        while (her.awareness() !== 'alert' && w.sim.time - t0 < 20 && w.player.alive()) w.step(stay(w, faceHer));
        const forced = her.awareness() !== 'alert';
        let how = '';
        let calledFrom = w.sim.time; // (her shout may come while he still walks up to the start)
        if (forced) {
          her.notice(w.ctx(), { ...w.player.pos }, 'sight');
          // ('sight' leaves an unaware archer suspicious; 'hit' alerts her, and lets her shout to her group as her own sighting would)
          if (her.awareness() !== 'alert') her.notice(w.ctx(), { ...w.player.pos }, 'hit');
          how = 'she did not notice him in 20 s: alerted by the bench';
        } else {
          const e = w.log.aware.filter((q) => q.id === id && q.level === 'alert').at(-1);
          calledFrom = e?.t ?? calledFrom;
          how = `alert after ${Math.max(0, (e?.t ?? t0) - t0).toFixed(1)} s by ${e?.reason === 'sight' ? 'her own sight' : (e?.reason ?? '?')}`;
          if (e?.reason === 'sight') all.own++;
        }
        const alertAt = w.sim.time;
        const alert = { s: 0, until: Infinity };
        const track = (): void => {
          if (her.alive() && her.awareness() === 'alert') alert.s += FIXED_DT;
          else if (alert.until === Infinity) alert.until = w.sim.time;
        };
        const stuck = runWay(w, way, track);
        const restAt = w.sim.time;
        const drawn = (): Log['tells'] => w.log.tells.filter((e) => e.t >= t0 && e.kind === 'shoot');
        const inside = (e: Log['tells'][number]): boolean => distXZ(e.him, shrine) <= SHRINE_R;
        const insideFail = (): void => {
          const bad = drawn().filter(inside);
          all.inside += bad.length;
          if (bad.length) failures.push(`${case_}: start ${at(place.p)}: ${bad.length} draws within ${SHRINE_R} m of the shrine: ${bad.map((e) => `#${e.id} at ${at(e.pos)} at ${(e.t - restAt).toFixed(2)} s of the rest, he at ${at(e.him)}`).join('; ')}`);
        };
        if (stuck) {
          say(`${case_}: ${how}; he ${w.player.alive() ? 'STUCK' : 'DIED'} at ${at(stuck)} on the way from ${at(place.p)}, ${distXZ(stuck, shrine).toFixed(1)} m from the shrine: NOT MADE; draws on the way ${drawn().length}, hits ${w.log.hits.filter((e) => e.t >= t0).length}`);
          insideFail();
          await breathe();
          continue;
        }
        all.made++;
        const spot = { ...w.player.pos };
        const posted = new Set(spawns.filter((e) => distXZ(e.pos, shrine) <= SHRINE_R).map((e) => e.id));
        const came = new Map<number, { t: number; as: string; pos: Vec3; near: number }>();
        for (let k = 0; k < steps(REST_S) && w.player.alive(); k++) {
          w.step(stay(w, shrineOf(name).yaw ?? 0));
          track();
          for (const e of w.foes()) {
            const d = distXZ(e.pos, shrine);
            if (d > SHRINE_R || posted.has(e.id)) continue;
            const v = came.get(e.id);
            if (v) v.near = Math.min(v.near, d);
            else came.set(e.id, { t: w.sim.time - restAt, as: e.awareness(), pos: { ...e.pos }, near: d });
          }
        }
        // (whom she alerted: her group's members gone alert by a shout from the step she was alert)
        const group = new Set(spawns.filter((e) => e.groupId === mine.groupId && e.id !== id).map((e) => e.id));
        const called = new Set(w.log.aware.filter((e) => e.t >= calledFrom - FIXED_DT * 1.5 && e.level === 'alert' && e.reason === 'group' && group.has(e.id)).map((e) => e.id));
        const did = (who: number): string => [...new Set(w.log.tells.filter((e) => e.id === who && e.t >= restAt).map((e) => e.kind))].join('/') || 'no attack';
        const who = [...came].map(([k, v]) => `#${k}${k === id ? ' (she herself)' : called.has(k) ? ' (alerted by her)' : ''} ${v.as} after ${v.t.toFixed(1)} s at ${at(v.pos)}, nearest ${v.near.toFixed(1)} m, ${did(k)}, hits ${w.log.hits.filter((h) => h.by === k && h.t >= restAt).length}`);
        const wayDraws = drawn().filter((e) => e.t < restAt);
        const wayHits = w.log.hits.filter((e) => e.t >= t0 && e.t < restAt);
        const restHits = w.log.hits.filter((e) => e.t >= restAt);
        const ins = drawn().filter(inside);
        say(`${case_}: start ${at(place.p)}, ${how}; run ${(restAt - alertAt).toFixed(1)} s, draws on the way ${wayDraws.length} (${wayDraws.map((e) => `#${e.id}`).join(' ') || 'none'}), hits ${wayHits.length} (${wayHits.map((e) => `#${e.by} ${e.kind}`).join(', ') || 'none'}); rests at ${at(spot)}, ${distXZ(spot, shrine).toFixed(1)} m from the shrine; draws within ${SHRINE_R} m ${ins.length} (${ins.map((e) => `#${e.id}`).join(' ') || 'none'}); hits at rest ${restHits.length} (${restHits.map((e) => `#${e.by} ${e.kind}`).join(', ') || 'none'}); came: ${who.join('; ') || 'nobody'}; she alerted ${[...called].map((k) => `#${k}`).join(' ') || 'nobody'}; alert ${alert.s.toFixed(1)} s in all, ${alert.until === Infinity ? 'to the end' : `at a stretch ${(alert.until - alertAt).toFixed(1)} s`}`);
        insideFail();
        const bad = [...came.keys()].filter((k) => called.has(k));
        if (bad.length) failures.push(`${case_}: start ${at(place.p)}, he rests at ${at(spot)}, she at ${at(her.pos)}: alerted by her and within ${SHRINE_R} m of the shrine: ${bad.map((k) => `#${k} after ${came.get(k)!.t.toFixed(1)} s at ${at(came.get(k)!.pos)}`).join(', ')}`);
        if (!w.player.alive()) failures.push(`${case_}: start ${at(place.p)}: he died at rest at ${at(spot)}`);
        all.wayDraws += wayDraws.length;
        all.wayHits += wayHits.length;
        all.restHits += restHits.length;
        all.came += came.size;
        all.alertS += alert.s;
        await breathe();
      }
      say(`B #${id} at the ${name}: made ${all.made} of 20, noticed by her own sight ${all.own}; draws within ${SHRINE_R} m ${all.inside}; on the way draws ${all.wayDraws}, hits ${all.wayHits}; at rest hits ${all.restHits}, came within ${SHRINE_R} m ${all.came}; alert ${(all.alertS / Math.max(1, all.made)).toFixed(1)} s a run made`);
      if (!all.made) failures.push(`B #${id} at the ${name}: no run was made from ${at(node)}: nothing is shown (the bench)`);
    }
    verdict(failures);
  });

  it("C: inside a shrine's circle, in her clear line and reach", LONG, async () => {
    const failures: string[] = [];
    let found = 0;
    for (const id of [113, 115, 2008, 2101, 3013, 3014]) {
      const mine = spawnOf(id);
      const stands = standsOf(mine);
      const ph = world([mine]).sim.physics;
      const near = journey().checkpoints.filter((c) => c.shrine && stands.some((s) => distXZ(s, c.pos) <= MAX + SHRINE_R));
      const rng = new Rng(id * 31 + 3);
      const places = near.length
        ? pickPlaces(ph, 12, rng, () => {
            const p = inCircle(ph, rng, rng.pick(near).pos);
            return p && couldShoot(ph, stands, p) ? p : null;
          })
        : [];
      say(`C #${id}: ${places.length} places within ${SHRINE_R} m of ${near.map((c) => c.name ?? `shrine ${c.id}`).join(', ') || 'no shrine in reach'}`);
      found += places.length;
      await standAll('C', id, places, true, failures);
    }
    if (!found) failures.push('C: not one place found for any archer: nothing is shown (the bench)');
    verdict(failures);
  });

  /** How far she shoots: the archers of a fort with `shortBows` (the Bandit King's) keep the bow from before the 40 m one. */
  const reachOf = (id: number): number => (journey().forts.some((f) => f.id === spawnOf(id).fortId && f.shortBows) ? ARCHER_AI.fortFight.maxRange : MAX);

  it('D: the ring round the Fort shrine, archer 114: out of reach of her short bow, not one draw', LONG, async () => {
    const failures: string[] = [];
    const id = 114;
    const stands = standsOf(spawnOf(id));
    const ph = world([spawnOf(id)]).sim.physics;
    const shrine = shrineOf('Fort shrine').pos;
    const rng = new Rng(id * 31 + 4);
    const ring = pickPlaces(ph, 12, rng, () => {
      const p = onRing(ph, rng, shrine, 15.5, 25, shrine.y + 2.5);
      return p && couldShoot(ph, stands, p) ? p : null;
    });
    const out = await standAll('D ring', id, ring, false, failures);
    // (a bow too short for the ring's near edge cannot check anything there: said, not failed; the 30 m bow of before)
    if (distXZ(spawnOf(id).pos, shrine) - 25 >= reachOf(id)) {
      say(`D ring #${id}: out of reach of a bow of ${reachOf(id)} m: ${out.draws} draws (row F shows that the bench can see one)`);
      if (out.draws) failures.push(`D: ${out.draws} draws from out of her reach`);
    }
    else if (!out.draws) failures.push(`D: no draw at any of ${ring.length} places of the ring round ${at(shrine)}, her post ${at(spawnOf(id).pos)}: the bench is not shown to work`);
    const inner = pickPlaces(ph, 12, rng, () => {
      const p = inCircle(ph, rng, shrine);
      return p && couldShoot(ph, stands, p) ? p : null;
    });
    await standAll('D circle', id, inner, true, failures);
    verdict(failures);
  });

  // THE ONE ANSWER (the lead's ruling): the quiet is for a player who rests. One who hits her from inside it has ended it for one draw, or the
  // shrine would be a place to kill from. The hit is given to her as the shuriken gives it (thrownFrom), so that every run has its hit; everything
  // after it is hers. 115 and 3014 reach their shrines and answer. 113 stands 33 to 35 m from the Fort shrine: with the short bow she keeps
  // (Fort.shortBows) she does not reach it and does not answer, as on main before the 40 m bow; nobody else comes either.
  for (const [ID, place] of [[113, 'Fort shrine'], [115, 'Fort shrine'], [3014, 'Terrace shrine']] as const)
  it(`F: he kneels at the ${place} and hits archer ${ID} from there: one draw a hit, within 3 s, if he is in her reach, else none; nobody comes`, LONG, async () => {
    const failures: string[] = [];
    const shrine = shrineOf(place).pos;
    const strike = (w: World, her: ArcherActor): void => {
      const p = w.player.pos;
      deliverHit(w.ctx(), her, { ...makeHit(w.player, her, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }), thrownFrom: { x: p.x, y: p.y + P_H * 0.6, z: p.z } });
    };
    for (let run = 0; run < 10; run++) {
      const w = world(nearPair(spawnOf(ID), shrine));
      const her = w.archer(ID);
      lead(w, new Rng(ID * 100 + run));
      const from = approachTo(w.sim.physics, shrine, run * 36);
      const name = `F #${ID} run ${run + 1}`;
      if (!from || !arrive(w, from, { x: shrine.x + (from.x - shrine.x) * 0.2, y: shrine.y, z: shrine.z + (from.z - shrine.z) * 0.2 })) {
        failures.push(`${name}: he could not walk up to the shrine (the bench)`);
        continue;
      }
      let nearest = Infinity;
      const loosed: { t: number }[] = [];
      let shots = her.shotsFired;
      /** `s` seconds at the shrine, she called to him every second if `call`: the draws of every archer in them. */
      const rest = (sec: number, call: boolean) => {
        const n = w.log.tells.length;
        for (let k = 0; k < steps(sec); k++) {
          if (call && k % steps(1) === 0) her.notice(w.ctx(), { ...w.player.pos }, 'group');
          w.step(stay(w, 0));
          if (her.shotsFired > shots) loosed.push({ t: w.sim.time });
          shots = her.shotsFired;
          for (const f of w.foes()) nearest = Math.min(nearest, distXZ(f.pos, shrine));
        }
        return w.log.tells.slice(n).filter((e) => e.kind === 'shoot');
      };
      const range = dist3(her.pos, w.player.pos);
      const asked = range <= reachOf(ID) ? 1 : 0;
      const quiet = rest(10, true);
      const answers: string[] = [];
      for (const hit of [1, 2]) {
        const t0 = w.sim.time;
        const l0 = loosed.length;
        strike(w, her);
        const d = rest(12, true);
        const hers = d.filter((e) => e.id === ID);
        const sign = hers.length && loosed.length > l0 ? loosed[l0].t - hers[0].t : NaN;
        answers.push(`hit ${hit}: ${hers.length} draws, the first after ${hers.length ? (hers[0].t - t0).toFixed(2) : '-'} s, its sign ${sign.toFixed(2)} s, others' draws ${d.length - hers.length}`);
        if (hers.length !== asked) failures.push(`${name}, hit ${hit}: ${hers.length} draws of hers in 12 s (${asked} asked, she ${range.toFixed(1)} m off)`);
        else if (asked) {
          if (hers[0].t - t0 > ARCHER_AI.noDraw.answerFor + 1e-6) failures.push(`${name}, hit ${hit}: her draw began only after ${(hers[0].t - t0).toFixed(2)} s`);
          if (!(sign >= 0.5)) failures.push(`${name}, hit ${hit}: its sign ${sign.toFixed(2)} s`);
        }
        if (d.length > hers.length) failures.push(`${name}, hit ${hit}: draws of others ${d.filter((e) => e.id !== ID).map((e) => e.id).join(' ')}`);
      }
      if (quiet.length) failures.push(`${name}: ${quiet.length} draws before he touched her`);
      if (nearest < SHRINE_R) failures.push(`${name}: somebody came within ${nearest.toFixed(1)} m of the shrine`);
      say(`${name}: she ${range.toFixed(1)} m off; 10 s untouched: ${quiet.length} draws; ${answers.join('; ')}; nearest anyone came to the shrine ${nearest.toFixed(1)} m`);
      await breathe();
    }
    if (ID !== 113) return verdict(failures);
    // he walks out of the zone, she alone with him: an ordinary archer again (row D's ring, for her)
    const w = world([spawnOf(ID)]);
    const her = w.archer(ID);
    const out = { x: 18.5, y: 6, z: -145 };
    const reached = arrive(w, { x: out.x + 4, y: 6.05, z: out.z }, out);
    const n = w.log.tells.length;
    for (let k = 0; k < steps(20); k++) {
      if (k % steps(1) === 0) her.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.step(distXZ(w.player.pos, out) > 0.45 ? toward(w, out, WALK) : stay(w, 0));
    }
    const drew = w.log.tells.slice(n).filter((e) => e.kind === 'shoot').length;
    say(`F outside, he at ${at(w.player.pos)}, ${distXZ(w.player.pos, shrine).toFixed(1)} m from the shrine, she ${dist3(her.pos, w.player.pos).toFixed(1)} m off: ${drew} draws in 20 s`);
    if (!reached || !drew) failures.push(`F outside: ${drew} draws in 20 s, reached ${reached}`);
    verdict(failures);
  });

  it("E: archer 2101 and group 232's ambush ground", LONG, async () => {
    const failures: string[] = [];
    const id = 2101;
    const stands = standsOf(spawnOf(id));
    const survey = world([spawnOf(id)]); // (group 232 is not in it: its ground is what rememberAuthoredZones kept)
    const ph = survey.sim.physics;
    const her = survey.archer(id);
    const c = survey.ctx();
    const triggers = journey().spawns.enemies.filter((e) => e.groupId === 232).flatMap((e) => (e.ambush ? [e.ambush] : []));
    const margin: number = ARCHER_AI.noDraw.ambushMargin;
    const rng = new Rng(id * 31 + 5);
    const ground = triggers.length
      ? pickPlaces(ph, 12, rng, () => {
          const t = rng.pick(triggers);
          const p = onRing(ph, rng, t.at, 0, t.radius + margin - 0.5, t.at.y + 3);
          return p && Math.abs(p.y - t.at.y) <= 3 + margin - 0.5 && couldShoot(ph, stands, p) ? p : null;
        })
      : [];
    say(`E group 232's triggers: ${[...new Set(triggers.map((t) => `${at(t.at)} radius ${t.radius}`))].join(', ') || 'NONE'} + ${margin} m`);
    if (!ground.length) failures.push(`E: no place in group 232's ground in the clear view of 2101 at ${at(spawnOf(id).pos)}: nothing is shown (the bench)`);
    for (const q of ground) if (!her.inNoDrawZone(c, q.p)) failures.push(`E: ${at(q.p)} is in group 232's ground but not in 2101's no-draw ground: the kept trigger is lost`);
    await standAll("E in 232's ground", id, ground, true, failures);
    const outside = pickPlaces(ph, 12, rng, () => {
      const s = rng.pick(stands);
      const p = onRing(ph, rng, s, 20, 40, s.y + 2); // (20: she may stand high over him; the 30 to 40 m are bow to chest)
      const d = p ? shotLength(ph, s, p) : Infinity;
      return p && d >= 30 && d <= 40 && !her.inNoDrawZone(c, p) ? p : null;
    });
    await standAll('E outside, 30 to 40 m', id, outside, false, failures);
    verdict(failures);
  });
});
