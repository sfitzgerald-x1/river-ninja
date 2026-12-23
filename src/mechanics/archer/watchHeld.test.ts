// HELD: no hit of the player's takes an archer off his floor on the Watch's tower. The real archer on the real journey
// (seed 1). Each hit is tried twice from each side: by the REAL player beside him with the real keys, wherever there is
// room to stand (the slide's leg cut never: a real slide needs a run-up the tower has no room for), and DELIVERED
// (deliverHit) with exactly the kit's numbers, from all eight sides.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HitKind, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, distXZ, forwardFromYaw, norm3, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH, watchAt, watchPost, watchTreads } from '../../world/journey/watchTower';
import { dropNumbers } from '../combat/drop';
import { FINISHER, spinFor } from '../combat/playerCombat';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { ABILITY, COMBAT, DROP, LAUNCH, STROKES } from '../shared/tuning';
import type { ArcherActor } from './archer';
import { arena, archerSpawn, flatLevel, type Arena } from './testkit';

type Who = 'upper' | 'lower';
const POSTS: Who[] = ['upper', 'lower'];
const WATCHED: Record<Who, [number, number][]> = {
  upper: [[80, 286], [77, 291], [84, 292]],
  lower: [[82, 281], [78, 284], [84, 286]],
};
const ID = 9101;
const GROUP = 9100;
const C = WATCH.c;
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
/** the tower's outermost piece, from its middle */
const OUT = WATCH.rail.at + WATCH.rail.r;
/** he may come down this far: off the wall-walk (0.25 m), never a storey */
const MAX_DOWN = 0.6;
/** what the edge may add to a launch's times */
const EDGE = 0.3;
/** where the player stands beside him: inside every stroke's reach without a step */
const BESIDE = 1.6;
/** the drop attack's height over his feet */
const FALL = 5;
const SLOW = { timeout: 900_000 };

const steps = (s: number): number => Math.round(s / FIXED_DT);
const f2 = (v: number): string => v.toFixed(2);
const say = (what: string): void => console.log(`[watch-held] ${what}`);
const DIRS = [0, 45, 90, 135, 180, 225, 270, 315];
const side = (deg: number): Vec3 => forwardFromYaw((deg * Math.PI) / 180);

// ---------------------------------------------------------------------------------------------------- where he stands
/** A level with one archer's post in it, and a far place where the player waits (or charges) unseen. */
interface Stage {
  name: string;
  level: Level;
  phys: PhysicsWorld;
  post: Vec3;
  yaw: number;
  watch?: Vec3[];
  wait: Vec3;
}
interface Place {
  name: string;
  p: Vec3;
}
let L: Level;
let phys: PhysicsWorld;
/** the terrain at the tower's middle: its heights are over this */
let Y = 0;
let FLAT: Stage;
beforeAll(() => {
  L = buildJourney(1);
  phys = new PhysicsWorld(L);
  Y = phys.terrainHeight(C.x, C.z);
  const level = flatLevel();
  FLAT = { name: 'flat', level, phys: new PhysicsWorld(level), post: { x: 0, y: 0, z: 0 }, yaw: 0, wait: { x: 60, y: 0, z: 60 } };
}, 300_000);

const MIDDLE: Place = { name: 'flat floor', p: { x: 0, y: 0, z: 0 } };
const onTower = (a: number, r: number, y: number): Vec3 => {
  const [x, z] = watchAt(a, r);
  return { x, y: Y + y, z };
};
function towerStage(who: Who): Stage {
  const p = watchPost(who);
  const watch = WATCHED[who].map(([x, z]) => ({ x, y: phys.terrainHeight(x, z), z }));
  return { name: who, level: L, phys, post: onTower(p.a, p.r, p.y), yaw: (p.a * Math.PI) / 180, watch, wait: { ...L.spawns.player } };
}

/** The treads' round pieces, the landing left out. The first flight's last tread lies level with the landing: part of it. */
const STEPS = watchTreads()
  .filter((t) => Math.abs(t.top - WATCH.floor.low) > 0.01)
  .flatMap((t) => WATCH.stair.at.map((r) => ({ at: watchAt(t.a, r), top: t.top })));
/** the tread that carries feet at `p` (their square meets its round top, at its height), by its height over Y */
function treadUnder(p: Vec3): number | null {
  for (const s of STEPS) {
    if (Math.abs(p.y - Y - s.top) > 0.05) continue;
    const dx = Math.max(0, Math.abs(p.x - s.at[0]) - R);
    const dz = Math.max(0, Math.abs(p.z - s.at[1]) - R);
    if (Math.hypot(dx, dz) < WATCH.stair.r) return s.top;
  }
  return null;
}
/** The heading on the landing from which the first tread `up` or down is 0.4 m away. At the outer piece's radius: beside
 *  the seam of the two his square would already touch the tread. */
function besideTread(up: boolean): number {
  const near = STEPS.filter((s) => Math.abs(s.top - WATCH.floor.low) < 0.3 && (up ? s.top > WATCH.floor.low : s.top < WATCH.floor.low));
  const r = WATCH.stair.at[1];
  let a = watchPost('lower').a;
  for (let k = 0; k < 400; k++) {
    const [x, z] = watchAt(a, r);
    if (Math.min(...near.map((s) => Math.hypot(x - s.at[0], z - s.at[1]))) - WATCH.stair.r <= 0.4) return a;
    a += up ? -0.1 : 0.1;
  }
  throw new Error('no first tread beside the landing');
}
function placesOf(who: Who): Place[] {
  const post = watchPost(who);
  const at = (name: string, a: number, r: number): Place => ({ name, p: onTower(a, r, post.y) });
  const W = WATCH.walk;
  const stair = WATCH.stair.at[1];
  return who === 'upper'
    ? [at('post', post.a, post.r), at('walk end by the river', W.from, W.at), at('walk end upstream', W.to, W.at), at('walk inner edge', post.a, 2.7)]
    : // (the ends: as near the piers as he fits, by the outer wall)
      [at('post', post.a, post.r), at('landing end, lower flight', -42, 7.1), at('landing end, upper flight', -78, 7.1), at('0.4 m from the tread down', besideTread(false), stair), at('0.4 m from the tread up', besideTread(true), stair)];
}

// ---------------------------------------------------------------------------------------------------- the player's hits
type Press = (w: Arena) => Generator<InputState, void, undefined>;
interface Blow {
  name: string;
  kind: HitKind;
  /** the kit's own hit, from a striker at `from` */
  hit: (id: number, from: Vec3, a: ArcherActor) => MechanicsHitInfo;
  /** the event of the real one (absent: any of its kind) */
  is?: (p: Record<string, unknown>) => boolean;
  /** the real keys: `wind` far away before he is put beside the archer, `press` there; no `press`: only delivered */
  wind?: Press;
  press?: Press;
  /** he comes from above */
  above?: boolean;
}
function* tap(w: Arena): Generator<InputState, void, undefined> {
  yield w.input([], ['attack']);
  yield w.input([], [], ['attack']);
}
/** two lights of one combo, each followed by the wait for its timed window (as the launcher's own tests press it) */
function* twoLights(w: Arena): Generator<InputState, void, undefined> {
  for (let i = 0; i < 2; i++) {
    const seen = w.events('swipeWindow').length;
    yield* tap(w);
    for (let k = 0; k < 60 && w.events('swipeWindow').length === seen; k++) yield w.input();
    yield w.input();
  }
}
const [LIGHT, , LAST] = COMBAT.swipes;
const SPIN = spinFor(1);
const FIRE = ABILITY.fire.levels[2];
const DIVE = dropNumbers(FALL);
const airSwipe = (id: number, from: Vec3, a: ArcherActor): MechanicsHitInfo =>
  makeHit({ id, pos: from }, a, { kind: 'swipe', damage: COMBAT.airSwipe.damage, knockback: COMBAT.airSwipe.knockback, poiseDamage: COMBAT.airSwipe.poise });

const LAUNCHER: Blow = {
  name: 'launcher',
  kind: 'launcher',
  hit: (id, pos, a) => ({ ...makeHit({ id, pos }, a, { kind: 'launcher', damage: STROKES.launcher.damage, knockback: STROKES.launcher.knockback, heavy: true, poiseDamage: STROKES.launcher.poise }), pierce: true, launch: LAUNCH.vy }),
  *press(w) {
    yield* twoLights(w);
    yield w.input([], ['heavy']);
  },
};
const BLOWS: Blow[] = [
  {
    name: 'light',
    kind: 'swipe',
    hit: (id, pos, a) => makeHit({ id, pos }, a, { kind: 'swipe', damage: LIGHT.damage, knockback: LIGHT.knockback, heavy: LIGHT.heavy, poiseDamage: LIGHT.poise }),
    press: tap,
  },
  {
    name: 'heavy',
    kind: 'heavy',
    hit: (id, pos, a) => ({ ...makeHit({ id, pos }, a, { kind: 'heavy', damage: STROKES.heavy.damage, knockback: STROKES.heavy.knockback, heavy: true, poiseDamage: STROKES.heavy.poise }), pierce: true }),
    *press(w) {
      yield w.input([], ['heavy']);
    },
  },
  {
    // (it pushes harder than the heavy stroke: 9 m/s against 7)
    name: 'combo last',
    kind: 'swipe',
    hit: (id, pos, a) => makeHit({ id, pos }, a, { kind: 'swipe', damage: LAST.damage, knockback: LAST.knockback, heavy: LAST.heavy, poiseDamage: LAST.poise }),
    is: (p) => p.heavy === true,
    *press(w) {
      yield* twoLights(w);
      yield* tap(w);
    },
  },
  LAUNCHER,
  {
    name: 'charged circle',
    kind: 'spin',
    hit: (id, pos, a) => makeHit({ id, pos }, a, { kind: 'spin', damage: SPIN.damage, knockback: COMBAT.spin.knockback, heavy: SPIN.heavy, poiseDamage: SPIN.poise }),
    is: (p) => p.damage === SPIN.damage,
    *wind(w) {
      yield w.input([], ['attack']);
      for (let k = 0; k < steps(COMBAT.chargeFull + 0.2); k++) yield w.input(['attack']);
    },
    *press(w) {
      yield w.input([], [], ['attack']);
    },
  },
  {
    name: 'drop attack',
    kind: 'drop',
    hit: (id, pos, a) => makeHit({ id, pos }, a, { kind: 'drop', damage: DIVE.directDamage, knockback: DROP.waveKnockback * 0.6, heavy: true, poiseDamage: DIVE.directPoise, lift: 0 }),
    is: (p) => p.heavy === true, // (the blade's own hit, not its shockwave)
    above: true,
    *press(w) {
      for (let k = 0; k < 3; k++) yield w.input(); // (falling first)
      yield* tap(w);
    },
  },
  {
    name: 'full Fire bolt',
    kind: 'fire',
    hit: (id, pos, a) => ({ ...makeHit({ id, pos }, a, { kind: 'fire', damage: FIRE.damage, knockback: FIRE.knockback, poiseDamage: FIRE.poise, lift: ABILITY.fire.lift }), thrown: true, level: 3 }),
    is: (p) => p.damage === FIRE.damage,
    *wind(w) {
      yield w.input([], ['ability2']);
      for (let k = 0; k < steps(ABILITY.fire.levelTimes[1] + 0.15); k++) yield w.input(['ability2']);
    },
    *press(w) {
      yield w.input([], [], ['ability2']);
    },
  },
  {
    name: 'leg cut',
    kind: 'legSweep',
    hit: (id, pos, a) => makeHit({ id, pos }, a, { kind: 'legSweep', damage: COMBAT.slideAttack.damage, knockback: COMBAT.slideAttack.knockback, heavy: COMBAT.slideAttack.heavy, poiseDamage: COMBAT.slideAttack.poise }),
  },
];

// ---------------------------------------------------------------------------------------------------- the two of them
/** Hold the archer at `p`, as he stood: a blow lands on him THERE, not where he had walked to meanwhile. */
function hold(a: ArcherActor, p: Vec3): void {
  a.pos = { ...p };
  a.vel = { x: 0, y: 0, z: 0 };
}
/** One step with the player looking at him from behind his own back (what his aim and his auto-target read), unhurt. */
function go(w: Arena, a: ArcherActor, input: () => InputState): void {
  const p = w.player.pos;
  const yaw = yawToward(p, a.pos);
  const f = forwardFromYaw(yaw);
  w.setCamera(yaw);
  const i = input();
  i.cameraPos = { x: p.x - f.x * 3, y: p.y + 1.5, z: p.z - f.z * 3 };
  i.aimDir = norm3({ x: a.pos.x - i.cameraPos.x, y: a.pos.y + 1 - i.cameraPos.y, z: a.pos.z - i.cameraPos.z });
  w.player.heal?.(99);
  w.step(i);
}
function put(w: Arena, p: Vec3): void {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
}
/** Where the real player can strike him from on that side: free footing about level with him and a clear line; or null. */
function standAt(s: Stage, at: Vec3, dir: number, above = false): Vec3 | null {
  const f = side(dir);
  const chest = { x: at.x, y: at.y + 1.2, z: at.z };
  if (above) {
    const p = { x: at.x + f.x * 0.4, y: at.y + FALL, z: at.z + f.z * 0.4 };
    const shaft = box3(p.x - R, at.y + H + 0.1, p.z - R, p.x + R, p.y + H, p.z + R);
    return s.phys.isFree(shaft) && s.phys.lineOfSight(p, chest) ? p : null;
  }
  const x = at.x + f.x * BESIDE;
  const z = at.z + f.z * BESIDE;
  let y = -Infinity;
  for (const [dx, dz] of [[0, 0], [-R, -R], [-R, R], [R, -R], [R, R]]) {
    const g = s.phys.groundHeight(x + dx, z + dz, at.y + 0.65);
    if (g.solid?.slideTop) return null; // (a wall's top: it would shed him)
    y = Math.max(y, g.y);
  }
  const p = { x, y: y + 0.01, z };
  if (Math.abs(y - at.y) > 0.6 || !s.phys.isFree(bodyBox({ pos: { x, y: y + 0.02, z }, radius: R, height: H }))) return null;
  return s.phys.lineOfSight({ x, y: y + 1.2, z }, chest) ? p : null;
}

/** The archer posted, then stood at `place`; the player far away. */
function posted(s: Stage, place: Place, tough: boolean): { w: Arena; a: ArcherActor; at: Vec3 } {
  const spot = { ...s.post, y: s.post.y + 0.02 };
  const w = arena([archerSpawn(ID, spot, s.yaw, { groupId: GROUP, ...(s.watch ? { watch: s.watch } : {}) })], s.wait, { level: s.level, player: 'real' });
  const a = w.archers[0];
  w.player.grantAbility?.('fire');
  // (his own 20 health ends with most of these hits: he must outlive the one tried, or nothing is shown)
  if (tough) a.health.max = a.health.hp = 1e6;
  for (let k = 0; k < 6; k++) go(w, a, () => w.input());
  expect(distXZ(a.pos, s.post), `${s.name}: settled at his post`).toBeLessThan(0.1);
  a.pos = { ...place.p, y: place.p.y + 0.02 };
  a.vel = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < 12; k++) {
    a.pos = { x: place.p.x, y: a.pos.y, z: place.p.z };
    a.vel = { x: 0, y: a.vel.y, z: 0 };
    go(w, a, () => w.input());
  }
  const at = { x: place.p.x, y: a.pos.y, z: place.p.z };
  expect(a.view().grounded, `${s.name}, ${place.name}: stands`).toBe(true);
  expect(Math.abs(at.y - place.p.y), `${s.name}, ${place.name}: on his floor`).toBeLessThan(0.1);
  expect(s.phys.isFree(bodyBox({ pos: { ...at, y: at.y + 0.02 }, radius: R, height: H })), `${s.name}, ${place.name}: fits`).toBe(true);
  return { w, a, at };
}

interface Visit {
  tread: number;
  from: number;
  back: number;
}
/** Follows his feet: each visit to a tread, until he stands on the landing again. */
function treadWatch(w: Arena, a: ArcherActor, floor: number) {
  const visits: Visit[] = [];
  let open: Visit | null = null;
  return {
    visits,
    /** the seconds of the visit he is still on, or null */
    away: (): number | null => (open ? w.sim.time - open.from : null),
    look(): void {
      if (!a.view().grounded) return; // (in the air he is neither on a tread nor back)
      const tread = treadUnder(a.pos);
      if (tread !== null) {
        if (!open) visits.push((open = { tread, from: w.sim.time, back: Infinity }));
        else if (Math.abs(tread - WATCH.floor.low) > Math.abs(open.tread - WATCH.floor.low)) open.tread = tread; // (the farthest)
      } else if (open && Math.abs(a.pos.y - floor) < 0.1) {
        open.back = w.sim.time - open.from;
        open = null;
      }
    },
  };
}

type Mode = 'real' | 'delivered';
/** what follows a launch: nothing, the string's two air swipes, or swings without end */
type After = 'nothing' | 'string' | 'swinging';
interface Outcome {
  what: string;
  /** m in plan from where he was struck, until he is on his feet again (his own walking after that is not the hit's) */
  carried: number;
  /** m under the floor he stood on, at most */
  down: number;
  /** m beyond the tower's outermost piece, at most (negative: inside) */
  beyond: number;
  ended: boolean;
  /** s from the hit until he is first grounded; until he may act */
  grounded: number;
  acts: number;
  airHits: number;
  visits: Visit[];
}
/** One blow at one place from one side, then `seconds`. Null: no room for the real player there, or his blow missed. */
function strike(s: Stage, place: Place, blow: Blow, dir: number, mode: Mode, after: After, seconds: number): Outcome | null | 'missed' {
  if (mode === 'real' && (!blow.press || !standAt(s, place.p, dir, blow.above))) return null;
  const { w, a, at } = posted(s, place, true);
  const f = side(dir);
  const from = { x: at.x + f.x * BESIDE, y: at.y, z: at.z + f.z * BESIDE };
  if (mode === 'real') {
    const stand = standAt(s, at, dir, blow.above);
    if (!stand) return null;
    const landed = () => w.events('hit', (p) => p.attackerId === w.player.id && p.targetId === ID && p.kind === blow.kind && (blow.is?.(p) ?? true)).length > 0;
    const press = function* () {
      yield* blow.press!(w);
      for (let k = 0; k < 60; k++) yield w.input();
    };
    const play = (keys: Generator<InputState, void, undefined>): boolean => {
      // (each input is made inside `go`, with the camera already on him: so ask for the next one there)
      for (;;) {
        let over = false;
        hold(a, at);
        go(w, a, () => {
          const n = keys.next();
          if (n.done) over = true;
          return n.done ? w.input() : n.value;
        });
        if (landed()) return true;
        if (over) return false;
      }
    };
    if (blow.wind) {
      // (the key stays down from the last step of the charge to the release beside him)
      const keys = blow.wind(w);
      for (let n = keys.next(); !n.done; n = keys.next()) {
        const i = n.value;
        hold(a, at);
        go(w, a, () => i);
      }
    }
    put(w, stand);
    w.alertAll(); // (an unaware one would be assassinated, not struck)
    if (!play(press())) return 'missed';
  } else {
    hold(a, at);
    const res = deliverHit(w.ctx(), a, blow.hit(w.player.id, from, a));
    expect(res.applied, `${blow.name} applied`).toBe(true);
  }

  const lifted = a.debug().react === 'launched';
  if (blow === LAUNCHER) expect(lifted, `${place.name}, ${dir}°: launched`).toBe(true);
  const t0 = w.sim.time;
  const o: Outcome = { what: `${blow.name} at ${place.name} from ${dir}° (${mode})`, carried: distXZ(a.pos, at), down: 0, beyond: -Infinity, ended: false, grounded: Infinity, acts: Infinity, airHits: 0, visits: [] };
  const feet = treadWatch(w, a, at.y);
  o.visits = feet.visits;
  const mine = () => w.events('hit', (p) => p.attackerId === w.player.id && p.targetId === ID).length;
  const last = steps(seconds);
  let thrown = true;
  for (let k = 1; k <= last || (s.name === 'lower' && (feet.away() ?? Infinity) < 10); k++) {
    const flying = a.debug().react === 'launched';
    const before = mine();
    if (mode === 'delivered') {
      // (an air swipe takes 0.3 s: 18 steps)
      if ((after === 'string' && flying && (k === 18 || k === 36)) || (after === 'swinging' && k % 18 === 0)) deliverHit(w.ctx(), a, airSwipe(w.player.id, from, a));
      go(w, a, () => w.input());
    } else
      go(w, a, () => {
        if (after === 'nothing' || k > last) return w.input();
        // the launcher's string: the jump cancels its recovery (its active frames last 6 steps), then a swipe every 0.3 s
        const n = k - 8;
        const on = k >= 7 && (after === 'swinging' || n <= 19) && distXZ(w.player.pos, a.pos) > 1.2 ? (['forward'] as const) : [];
        if (k === 7) return w.input(['jump', ...on], ['jump']);
        if (n >= 0 && n % 18 === 0 && (after === 'swinging' || n <= 18)) return w.input([...on], ['attack']);
        if (n >= 0 && n % 18 === 1) return w.input([...on], [], ['attack']);
        return w.input([...on]);
      });
    if (flying) o.airHits += mine() - before;
    if (s.name === 'lower') feet.look();
    const v = a.view();
    const t = w.sim.time - t0;
    const react = a.debug().react as string;
    if (v.grounded && o.grounded === Infinity) o.grounded = t;
    if (o.acts === Infinity && react !== 'launched' && react !== 'down' && react !== 'getUp') o.acts = t;
    if (k > last) continue; // (only his way back from the stair is still followed)
    if (thrown) o.carried = Math.max(o.carried, distXZ(a.pos, at));
    if (v.grounded && react === 'none') thrown = false;
    o.down = Math.max(o.down, at.y - a.pos.y);
    o.beyond = Math.max(o.beyond, Math.hypot(a.pos.x - C.x, a.pos.z - C.z) - OUT);
    o.ended = v.grounded;
  }
  return o;
}

interface Sweep {
  all: Outcome[];
  real: number;
  noRoom: number;
  missed: number;
}
/** Row 1's blows at every place from every side, both ways. Kept: row 3 reads the lower archer's again. */
const swept = new Map<string, Sweep>();
function sweep(who: Who, blow: Blow): Sweep {
  const key = `${who} ${blow.name}`;
  const known = swept.get(key);
  if (known) return known;
  const s = towerStage(who);
  const r: Sweep = { all: [], real: 0, noRoom: 0, missed: 0 };
  const after: After = blow === LAUNCHER ? 'string' : 'nothing';
  for (const place of placesOf(who))
    for (const dir of DIRS)
      for (const mode of ['real', 'delivered'] as const) {
        if (mode === 'real' && !blow.press) continue;
        const o = strike(s, place, blow, dir, mode, after, 6);
        if (o === null) r.noRoom++;
        else if (o === 'missed') r.missed++;
        else {
          r.all.push(o);
          if (mode === 'real') r.real++;
        }
      }
  swept.set(key, r);
  return r;
}
const visitsOf = (o: Outcome): string[] =>
  o.visits.map((v) => `${o.what}: tread ${f2(v.tread - WATCH.floor.low)} m from the landing, ${v.back === Infinity ? 'not back' : `back after ${f2(v.back)} s`}`);

describe('the archers on the Watch are held on their floors', () => {
  // (with the finisher on, his next press on a launched or staggered man EXECUTES him: rows 1 to 3 need him alive)
  const finisher = FINISHER.on;
  beforeAll(() => {
    FINISHER.on = false;
  });
  afterAll(() => {
    FINISHER.on = finisher;
  });

  describe.each(POSTS)('the %s archer', (who) => {
    it.each(BLOWS.map((b) => [b.name, b] as const))('1: %s: he stays on his floor', SLOW, (_name, blow) => {
      const r = sweep(who, blow);
      const far = r.all.reduce((m, o) => (o.carried > m.carried ? o : m));
      const low = r.all.reduce((m, o) => (o.down > m.down ? o : m));
      const how = blow.press ? `real player ${r.real} (no room for him ${r.noRoom}, missed ${r.missed}), ` : '';
      say(`1 ${who} ${blow.name}: ${how}delivered ${r.all.length - r.real}; farthest carried ${f2(far.carried)} m: ${far.what}; deepest ${f2(low.down)} m under his floor: ${low.what}`);
      const off = r.all.filter((o) => o.down > MAX_DOWN || o.beyond > 0 || !o.ended);
      expect(off.map((o) => `${o.what}: ${f2(o.down)} m down, ${f2(o.beyond)} m beyond the outer wall, ends ${o.ended ? 'grounded' : 'in the air'}`)).toEqual([]);
      expect(r.all.length - r.real).toBe(placesOf(who).length * DIRS.length);
      if (blow.press) expect(r.real, 'the real player struck him at least once').toBeGreaterThan(0);
    });

    it.each(['nothing', 'swinging'] as const)('2: launched at the edge, then %s: no longer helpless than on a flat floor', SLOW, (after) => {
      const s = towerStage(who);
      const bad: string[] = [];
      const lines: string[] = [];
      for (const mode of ['real', 'delivered'] as const) {
        const run = (stage: Stage, place: Place): Outcome[] =>
          DIRS.map((dir) => strike(stage, place, LAUNCHER, dir, mode, after, 5)).filter((o): o is Outcome => o !== null && o !== 'missed');
        const flat = run(FLAT, MIDDLE);
        expect(flat.length, `${mode}: launched on the flat floor`).toBeGreaterThan(0);
        const most = (all: Outcome[], k: 'grounded' | 'acts' | 'airHits') => Math.max(...all.map((o) => o[k]));
        const G = most(flat, 'grounded');
        const A = most(flat, 'acts');
        lines.push(`${mode}, flat: grounded ${f2(G)} s, acts ${f2(A)} s, ${most(flat, 'airHits')} air hits`);
        let tried = 0;
        for (const place of placesOf(who)) {
          const all = run(s, place);
          tried += all.length;
          if (all.length) lines.push(`${mode}, ${place.name} (${all.length}): grounded ${f2(most(all, 'grounded'))} s, acts ${f2(most(all, 'acts'))} s, ${most(all, 'airHits')} air hits`);
          for (const o of all) {
            const ok = after === 'nothing' ? o.grounded <= G + EDGE + 1e-6 && o.acts <= A + EDGE + 1e-6 : o.grounded <= (G > 3 ? G + EDGE : 3) + 1e-6;
            if (!ok) bad.push(`${o.what}: grounded after ${f2(o.grounded)} s (flat ${f2(G)}), acts after ${f2(o.acts)} s (flat ${f2(A)})`);
          }
        }
        expect(tried, `${mode}: launched on the tower`).toBeGreaterThan(0);
      }
      say(`2 ${who}, then ${after}: ${lines.join('; ')}`);
      expect(bad).toEqual([]);
    });
  });

  it('3: the lower archer, every hit of row 1: never on the stair, or back on the landing within 10 s', SLOW, () => {
    const all = BLOWS.flatMap((b) => sweep('lower', b).all);
    const on = all.filter((o) => o.visits.length);
    say(`3 lower, ${all.length} hits: on a tread after ${on.length}${on.length ? `:\n  ${on.flatMap(visitsOf).join('\n  ')}` : ''}`);
    expect(on.filter((o) => o.visits.some((v) => v.back > 10)).flatMap(visitsOf)).toEqual([]);
  });

  it('3: the lower archer, 30 s of a fight on the landing: never on the stair, or back within 10 s', SLOW, () => {
    const s = towerStage('lower');
    const { w, a, at } = posted(s, placesOf('lower')[0], true);
    const stand = DIRS.map((d) => standAt(s, at, d)).find((p) => p !== null);
    if (!stand) throw new Error('no room beside the lower archer');
    put(w, stand);
    w.alertAll();
    const feet = treadWatch(w, a, at.y);
    let down = 0;
    let carried = 0;
    // (past the 30 s only while he is still on his way back)
    for (let k = 0; k < steps(30) || (feet.away() ?? Infinity) < 10; k++) {
      // three lights and a heavy, one press every 0.35 s, always closing on him
      go(w, a, () => fightKeys(w, a, k, 21, true));
      feet.look();
      down = Math.max(down, at.y - a.pos.y);
      carried = Math.max(carried, distXZ(a.pos, at));
    }
    const hits = w.events('hit', (p) => p.attackerId === w.player.id && p.targetId === ID).length;
    const visits = feet.visits.map((v) => `tread ${f2(v.tread - WATCH.floor.low)} m from the landing at ${f2(v.from)} s, ${v.back === Infinity ? 'not back' : `back after ${f2(v.back)} s`}`);
    say(`3 lower, a fight (real player): ${hits} hits, at most ${f2(carried)} m from his post and ${f2(down)} m under the landing; on a tread ${visits.length} times${visits.length ? `: ${visits.join('; ')}` : ''}`);
    expect(hits).toBeGreaterThan(5);
    expect(feet.visits.filter((v) => v.back > 10)).toEqual([]);
  });
});

/** The player's keys in a plain fight: toward him while he is out of reach, a stroke every `every` steps within it. */
function fightKeys(w: Arena, a: ArcherActor, k: number, every: number, heavies: boolean): InputState {
  const d = distXZ(w.player.pos, a.pos);
  const near = d < 2.4 && Math.abs(w.player.pos.y - a.pos.y) < 1.2;
  const n = k % every;
  if (n === 0 && near) return w.input([], [heavies && Math.floor(k / every) % 4 === 3 ? 'heavy' : 'attack']);
  if (n === 1) return w.input([], [], ['attack', 'heavy']);
  return w.input(d > BESIDE ? ['forward'] : []);
}

describe.each(POSTS)('the %s archer killed at his post', (who) => {
  it('4: light strokes of the real player: he dies up there and lies on his floor', { timeout: 120_000 }, () => {
    const s = towerStage(who);
    const { w, a, at } = posted(s, placesOf(who)[0], false); // (his ordinary health)
    const hp = a.hp();
    const stand = DIRS.map((d) => standAt(s, at, d)).find((p) => p !== null);
    if (!stand) throw new Error(`no room beside the ${who} archer`);
    put(w, stand);
    w.alertAll();
    const t0 = w.sim.time;
    for (let k = 0; k < steps(15) && !a.isDead(); k++) go(w, a, () => fightKeys(w, a, k, 18, false));
    const took = w.sim.time - t0;
    for (let k = 0; k < steps(3); k++) go(w, a, () => w.input());
    const hits = w.events('hit', (p) => p.attackerId === w.player.id && p.targetId === ID);
    const off = Math.hypot(a.pos.x - C.x, a.pos.z - C.z);
    say(`4 ${who} (real player): ${hp} health, ${hits.length} hits (${hits.map((h) => h.p.kind).join(', ')}), dead after ${f2(took)} s; lies ${f2(distXZ(a.pos, at))} m from his post, ${f2(at.y - a.pos.y)} m under it, ${f2(off)} m from the tower's middle`);
    expect(hp).toBe(20);
    expect(a.isDead()).toBe(true);
    expect(hits.every((h) => h.p.kind === 'swipe')).toBe(true);
    expect(a.view().grounded).toBe(true);
    expect(off).toBeLessThan(OUT);
    if (who === 'upper') expect(at.y - a.pos.y).toBeLessThan(WATCH.walk.h + 0.1); // (the wall-walk or the floor inside it)
    else {
      expect(Math.abs(at.y - a.pos.y)).toBeLessThan(0.1);
      expect(treadUnder(a.pos)).toBeNull();
    }
  });
});
