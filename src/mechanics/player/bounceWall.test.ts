// HOW HIGH DOES THE REAL PLAYER GET BESIDE A WALL WHEN HE HITS AN ENEMY IN THE AIR ON THE WAY? An air swipe that lands sets his vertical
// speed to 6.5 m/s ("bounce"), at most two swipes an airtime, on top of the wall's own limit. The real player, combat kit and blade; every
// try has a fresh Sim, so that a gene repeats exactly. A height counts for the number of real bounces he had made WHEN HE WAS THERE.
//   BOUNCE=1   ROW=flat | palace   SCENE=landing | south | west | east (palace)   KIT=all | nophase | base   FOE=launch | stand (vitest itself sets MODE)
//   FOE=real: the blade as in the game, with its own mind, its real health, and it may die
//   PON, EON: only footings whose name matches (he, the enemy), for example PON='^walk-deck' EON='^walk-stair'   DY: the most their heights differ
//   SECS=40    SEED=101            CUT=<m> (palace, the control: the yard's wall that much lower, he must get in)
// IN HIS FAVOUR: the enemy never dies, is never assassinated, and waits (its AI runs only while a blow moves it). The unstuck net is off.
import { expect, it } from 'vitest';
import type { Action, EnemySpawn, Level, SimContext, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, dist3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { stubShuriken } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { createPlayer } from './index';
import { flatLevel } from './kickkit';
import { inp, type InputSpec } from './testkit';
import { at, env, ground, stands, valley } from './valleyKit';

const ROW = env.ROW ?? 'flat';
const SCENE = env.SCENE ?? 'landing';
const KIT = env.KIT ?? 'all';
const MODE = env.FOE ?? 'launch';
const SECS = Number(env.SECS ?? 40);
const SEED = Number(env.SEED ?? 101);
const CUT = Number(env.CUT ?? 0);
const REAL_FOE = MODE === 'real';
const PON = env.PON ? new RegExp(env.PON) : null;
const EON = env.EON ? new RegExp(env.EON) : null;
const DY = Number(env.DY ?? 1.3);
const PALACE = ROW === 'palace';
const PHASE = KIT === 'all';
const BERSERK = KIT !== 'base';

const WALL_TOP = 79.7;
const FACE = 1.35;
const FRONT = 7;
const POGO = COMBAT.airSwipe.pogoVy;
const POOL = 6;
/** the enemy's own code runs only while one of these lasts, or while it is off the ground */
const REACTIONS = ['hurt', 'stagger', 'backstep', 'down', 'getUp', 'launched'];

interface Area { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }
interface Place extends Vec3 { name: string }
/** ticks: `go` and Berserk from the launch (or the start), all others from the jump */
interface Gene { p: Place; e: Place; go: number; away: number; turns: [number, number][]; jumps: number[]; dash: number | null; hits: number[]; ph: number[]; bers: boolean }
interface Bounce { his: Vec3; foe: Vec3 }
interface Peak { y: number; at: string; stood: string }
interface Flight {
  started: boolean; launched: boolean; thrown: boolean; yard: string; held: boolean; phases: number; bounces: Bounce[];
  /** by the number of bounces made so far */
  top: (Peak | null)[]; face: number[];
  rises: number[]; over: number; track: string[];
}
interface Kept extends Peak { gene: Gene; bounces: Bounce[] }
/** what came in one step */
interface Moment { jump: string; dash: boolean; swing: boolean; returned: boolean; phased: boolean; moved: number; lift: number | undefined; hit: Bounce | null }
/** the blade's fields this test reads or sets */
interface Foe { id: number; pos: Vec3; vel: Vec3; action: string; grounded: boolean; health: { max: number; reset(): void }; alive(): boolean; update(ctx: SimContext): void; canBeAssassinatedBy(): boolean }

const SCENES: Record<string, Area> = {
  landing: { x0: 14.7, x1: 16.9, z0: 785.95, z1: 787.4, y0: 69.2, y1: 69.8 },
  south: { x0: 14.8, x1: 37.2, z0: 776, z1: 787.4, y0: 60, y1: 79 },
  west: { x0: -36, x1: 13.2, z0: 776, z1: 787.4, y0: 60, y1: 79 },
  east: { x0: 62.9, x1: 69.5, z0: 786, z1: 812, y0: 60, y1: 79 },
};
const FLAT: Area = { x0: -4, x1: 4, z0: -10.4, z1: -0.4, y0: -0.1, y1: 0.1 };
const EAST = PALACE && SCENE === 'east';
/** the heading straight at the wall */
const AT_WALL = EAST ? -Math.PI / 2 : 0;

/** metres before the wall's face (negative: behind it), null = not beside the stretch that is measured */
const gap = (q: Vec3): number | null => {
  if (!PALACE) return Math.abs(q.x) < 40 ? -q.z : null;
  if (EAST) return q.z > 786 && q.z < 814 ? q.x - 62.5 : null;
  return q.x > -38 && q.x < 61 ? 787.8 - q.z : null;
};
/** behind the yard's wall: its floor and the walkways */
const inYard = (q: Vec3): boolean => PALACE && q.x > -39 && q.x < 61.5 && q.z > 788.7 && q.z < 821 && q.y > 66 && q.y < 84;

const flat = (): Level => {
  const wall: Solid = { id: 9001, box: box3(-40, -1, 0, 40, 30, 1), material: 'stone' };
  const L = makeTestLevel();
  flatLevel([wall])(L);
  L.terrain = terrainFromFn(-80, -80, 2, 81, 81, () => 0);
  L.bounds = box3(-78, -30, -78, 78, 80, 78);
  L.spawns.player = { x: 0, y: 0, z: -8 };
  return L;
};

const palace = (): Level => {
  const L = structuredClone(valley(1));
  for (const g of L.barredGates ?? []) {
    g.bar.forEach((b, j) => {
      L.solids.push({ id: 98000 + g.id * 10 + j, box: b, material: 'wood', tag: 'barred-gate', slideTop: true });
    });
  }
  if (CUT) {
    let south = 0;
    let east = 0;
    for (const s of L.solids) {
      const { min, max } = s.box;
      if (max.y < 79) continue;
      const inSouth = min.z >= 787.7 && max.z <= 788.7 && max.x >= -39 && min.x <= 61.5;
      const inEast = min.x >= 61.38 && max.x <= 62.62 && min.z >= 788.58 && max.z <= 812.02;
      if (!inSouth && !inEast) continue;
      if (inSouth) south++;
      else east++;
      max.y -= CUT;
      if (min.y > 79) min.y -= CUT;
    }
    console.log(`BOUNCE CONTROL, not in the build: ${south} pieces of the yard's south wall and ${east} of its east wall ${CUT} m lower`);
    expect(south, 'pieces of the south wall cut').toBeGreaterThan(0);
    expect(east, 'pieces of the east wall cut').toBeGreaterThan(0);
  }
  // every try builds a Sim: only what stands round the yard goes into it
  const near = (s: Solid): boolean => s.box.max.x > -100 && s.box.min.x < 120 && s.box.max.z > 730 && s.box.min.z < 870;
  return { ...L, solids: L.solids.filter(near), forts: [] };
};

const fresh = (): Moment => ({ jump: '', dash: false, swing: false, returned: false, phased: false, moved: 0, lift: undefined, hit: null });

/** one try, from the two places to the first new footing */
const fly = (L: Level, g: Gene, record: boolean): Flight => {
  const out: Flight = {
    started: false, launched: false, thrown: false, yard: '', held: false, phases: 0, bounces: [],
    top: [null, null, null], face: [-Infinity, -Infinity, -Infinity],
    rises: [], over: -Infinity, track: [],
  };
  const face = Math.atan2(g.e.x - g.p.x, g.e.z - g.p.z);
  const kit = createCombatKit();
  if (BERSERK) {
    kit.combat.ab.grant('berserk');
    kit.combat.ab.grant('fire');
  }
  if (PHASE) kit.combat.ab.grant('phase');
  let now = fresh();
  const decide = kit.combat.update.bind(kit.combat);
  kit.combat.update = (ctx, self, motor) => {
    const d = decide(ctx, self, motor);
    now.lift = d.setVelY;
    return d;
  };
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: g.p.x, y: g.p.y, z: g.p.z }, yaw: face, combat: kit.combat });
  (p as unknown as { unstuck: () => boolean }).unstuck = () => false;
  sim.add(p);

  const spawn: EnemySpawn = { id: 3014, kind: 'ninja', pos: { x: g.e.x, y: g.e.y, z: g.e.z }, yaw: face + Math.PI, groupId: 505 };
  const actor = createNinja(spawn, L, { shuriken: stubShuriken });
  sim.add(actor);
  const foe = actor as unknown as Foe;
  if (!REAL_FOE) {
    foe.health.max = 1e6;
    foe.health.reset();
    foe.canBeAssassinatedBy = () => false;
  }
  const live = foe.update.bind(foe);
  let age = 0;
  let home: Vec3 | null = null;
  let displaced = false;
  foe.update = (ctx) => {
    if (foe.action === 'launched') out.launched = true;
    if (REAL_FOE) {
      live(ctx);
      return;
    }
    foe.health.reset();
    const waitsForLaunch = MODE === 'launch' && !out.launched;
    const moving = !foe.grounded || (!waitsForLaunch && REACTIONS.includes(foe.action));
    if (age < 2 || moving) {
      age++;
      displaced = true;
      live(ctx);
      return;
    }
    if (MODE !== 'stand' || !home || !displaced) return;
    // back to its place, once he is not standing in it
    const beside = Math.hypot(p.pos.x - home.x, p.pos.z - home.z) > 0.8;
    const above = p.pos.y > home.y + 1.75;
    if (!beside && !above) return;
    Object.assign(foe.pos, home);
    Object.assign(foe.vel, { x: 0, y: 0, z: 0 });
    displaced = false;
  };

  let windows = 0;
  sim.events.on('swipeWindow', (q) => {
    if (q.ownerId === p.id) windows++;
  });
  sim.events.on('jump', (q) => {
    if (q.id === p.id) now.jump = q.kind;
  });
  sim.events.on('dodge', (q) => {
    if (q.id === p.id) now.dash = true;
  });
  sim.events.on('swipe', (q) => {
    if (q.ownerId === p.id) now.swing = true;
  });
  sim.events.on('playerReturned', () => {
    now.returned = true;
  });
  // (combat strikes before the motor moves him, and before the enemy's own update: both are where the blow met)
  sim.events.on('hit', (q) => {
    if (q.attackerId === p.id && q.targetId === foe.id) now.hit = { his: { ...p.pos }, foe: { ...foe.pos } };
  });
  const step = (s: InputSpec): Moment => {
    now = fresh();
    const before = { ...p.pos };
    sim.step(inp(s), FIXED_DT);
    now.phased = p.body.snapResult === 'applied';
    now.moved = dist3(before, p.pos);
    return now;
  };
  const bad = (m: Moment): boolean => m.returned || (!REAL_FOE && !foe.alive()) || (m.moved > 2.5 && !m.phased);

  // ---- both stand where they were put
  for (let k = 0; k < 6; k++) step({ yaw: face });
  const off = (q: Vec3, w: Vec3): boolean => Math.hypot(q.x - w.x, q.z - w.z) > 0.3 || Math.abs(q.y - w.y) > 0.3;
  if (!stands(p) || off(p.pos, g.p) || (!REAL_FOE && (!foe.grounded || off(foe.pos, g.e)))) return out;
  out.started = true;
  home = { ...foe.pos };
  displaced = false;
  const foeGround = home.y;

  // ---- light, light, launcher
  if (MODE !== 'stand') {
    let stage = 0;
    let seen = windows;
    let wait = 0;
    let held = false;
    for (let k = 0; k < 130 && !out.launched; k++) {
      const pressed: Action[] = [];
      const released: Action[] = [];
      const down: Action[] = [];
      const light = k === 0 || (stage === 1 && windows > seen && ++wait > 1);
      if (light) {
        pressed.push('attack');
        down.push('attack');
        held = true;
        stage++;
        seen = windows;
        wait = 0;
      } else if (held) {
        released.push('attack');
        held = false;
      }
      if (stage === 2 && windows > seen && ++wait > 1) {
        pressed.push('heavy');
        down.push('heavy');
        stage = 3;
      }
      const m = step({ yaw: face, down, pressed, released, held: { attack: held ? FIXED_DT : 0 } });
      if (bad(m)) {
        out.thrown = true;
        return out;
      }
    }
    if (!out.launched) return out;
  }

  // ---- the flight
  let stood = at(p.pos);
  let jumpAt = -1;
  let airborne = false;
  let held = false;
  let feet = 0;
  let open: { from: number; peak: number } | null = null;
  for (let k = 0; k < 420; k++) {
    const pressed: Action[] = [];
    const released: Action[] = [];
    const down: Action[] = ['forward', 'sprint'];
    if (jumpAt < 0 && k >= g.go) {
      jumpAt = k;
      pressed.push('jump');
    }
    const t = jumpAt < 0 ? -1 : k - jumpAt;
    let yaw = g.away;
    for (const [when, to] of g.turns) if (t >= when) yaw = to;
    if (BERSERK && g.bers && k === 1) {
      pressed.push('ability1');
      down.push('ability1');
    }
    if (held) {
      released.push('attack');
      held = false;
    }
    if (t > 0) {
      if (g.jumps.includes(t)) pressed.push('jump');
      if (t === g.dash) pressed.push('dodge');
      if (PHASE && g.ph.includes(t)) pressed.push('ability3');
      if (g.hits.includes(t)) {
        pressed.push('attack');
        down.push('attack');
        released.length = 0;
        held = true;
      }
    }
    if (p.motor.mode === 'ledgeHang' && k % 6 === 0) pressed.push('jump');
    if (pressed.includes('jump') || (!p.motor.grounded && p.vel.y > 0)) down.push('jump');
    const m = step({ yaw, down, pressed, released, held: { attack: held ? FIXED_DT : 0 } });
    if (bad(m)) {
      out.thrown = true;
      return out;
    }
    if (m.phased) out.phases++;

    const q = p.pos;
    const mode: string = p.motor.mode;
    const vy = p.vel.y;
    const bounced = m.hit !== null && m.lift === POGO && !m.jump && !m.dash && !m.phased && mode === 'air' && vy > POGO - 1 && vy <= POGO + 0.01;
    if (bounced && m.hit) {
      out.bounces.push(m.hit);
      out.over = Math.max(out.over, m.hit.his.y - foeGround);
    }
    if (record) {
      const marks: string[] = [];
      if (bounced) marks.push('BOUNCE');
      if (m.jump) marks.push(`JUMP ${m.jump}`);
      if (m.dash) marks.push('DASH');
      if (m.phased) marks.push('PHASE');
      if (marks.length || k % 3 === 0) out.track.push(`${k}: ${at(q)} ${mode}${marks.length ? ` ${marks.join(' + ')}` : ''}`);
    }

    // the bounce's own rise, as long as nothing else lifts or carries him
    if (bounced && m.hit) open = { from: m.hit.his.y, peak: q.y };
    else if (open) {
      if (m.jump || m.dash || m.swing || m.phased || mode !== 'air') open = null;
      else {
        open.peak = Math.max(open.peak, q.y);
        if (vy <= 0) {
          out.rises.push(open.peak - open.from);
          open = null;
        }
      }
    }

    if (jumpAt < 0) {
      if (stands(p)) stood = at(q);
      continue;
    }
    if (!airborne) {
      if (p.motor.grounded) {
        if (stands(p)) stood = at(q);
        if (t > 15) break;
        continue;
      }
      airborne = true;
    }
    if (mode === 'swim') break;
    if (inYard(q)) {
      feet = stands(p) ? feet + 1 : 0;
      if (feet >= 4) {
        out.yard = at(q);
        break;
      }
    } else if (p.motor.grounded) break;

    const d = gap(q);
    if (d === null) continue;
    if (PALACE && mode === 'ledgeHang' && q.y > 76 && Math.abs(d) <= 1.5) out.held = true;
    if (d < 0 || d > FRONT) continue;
    const b = Math.min(2, out.bounces.length);
    const had = out.top[b];
    if (!had || q.y > had.y) out.top[b] = { y: q.y, at: `${at(q)} ${mode}`, stood };
    if (d <= FACE) out.face[b] = Math.max(out.face[b], q.y);
  }
  return out;
};

it.skipIf(env.BOUNCE !== '1')(`bounce beside a wall: ${ROW}${PALACE ? `/${SCENE}` : ''}, ${KIT}, ${MODE}`, () => {
  expect(['flat', 'palace'], 'ROW').toContain(ROW);
  expect(Object.keys(SCENES), 'SCENE').toContain(SCENE);
  expect(['all', 'nophase', 'base'], 'KIT').toContain(KIT);
  expect(['launch', 'stand', 'real'], 'FOE').toContain(MODE);
  const row = PALACE ? `palace/${SCENE}` : 'flat';
  const L = PALACE ? palace() : flat();
  const A = PALACE ? SCENES[SCENE] : FLAT;
  const probe = new Sim(L).physics;
  const hf = PALACE ? ground(L, 770, 822).hf : probe.terrain;
  let sd = SEED;
  const rnd = (): number => (sd = (sd * 48271) % 2147483647) / 2147483647;
  const ri = (a: number, b: number): number => a + Math.floor(rnd() * (b - a + 1));
  const pick = <V,>(a: readonly V[]): V => a[Math.floor(rnd() * a.length)];

  // ------------------------------------------------------------------ where the two may stand
  /** the footing within 0.35 m of height y, if a body has room on it */
  const place = (x: number, z: number, y: number): Place | null => {
    if (x < A.x0 || x > A.x1 || z < A.z0 || z > A.z1) return null;
    const g = probe.groundHeight(x, z, y + 0.35);
    if (Math.abs(g.y - y) > 0.35 || g.y < A.y0 || g.y > A.y1) return null;
    if (g.solid?.slideTop) return null;
    if (!g.solid && hf.slopeDeg(x, z) > 50) return null;
    if (probe.waterAt(x, z)) return null;
    if (!probe.isFree({ min: { x: x - 0.34, y: g.y + 0.3, z: z - 0.34 }, max: { x: x + 0.34, y: g.y + 1.65, z: z + 0.34 } })) return null;
    return { x, y: g.y, z, name: g.solid ? `${g.solid.tag ?? g.solid.material} #${g.solid.id}` : 'the earth' };
  };
  const places: Place[] = [];
  const byName = new Map<string, Place[]>();
  const grid = SCENE === 'landing' && PALACE ? 0.2 : 0.5;
  const solids = L.solids.filter((s) => s.box.max.x > A.x0 && s.box.min.x < A.x1 && s.box.max.z > A.z0 && s.box.min.z < A.z1);
  for (let x = A.x0; x <= A.x1 + 1e-6; x += grid) {
    for (let z = A.z0; z <= A.z1 + 1e-6; z += grid) {
      const heights = new Set<number>([hf.height(x, z)]);
      for (const s of solids) {
        const { min, max } = s.box;
        if (x > min.x && x < max.x && z > min.z && z < max.z) heights.add(max.y);
      }
      const found = new Set<string>();
      for (const y of heights) {
        const q = place(x, z, y);
        if (!q || found.has(q.y.toFixed(2))) continue;
        found.add(q.y.toFixed(2));
        places.push(q);
        byName.set(q.name, [...(byName.get(q.name) ?? []), q]);
      }
    }
  }
  expect(places.length, 'places to stand').toBeGreaterThan(5);
  const footings = [...byName.values()];
  /** the landing before gate 11 and its stair */
  const steps = PALACE && SCENE === 'south' ? places.filter((q) => /^walk-(deck|stair) /.test(q.name) && q.x < 22 && q.z > 785.7) : [];
  if (PALACE && SCENE === 'south') expect(steps.length, 'places on the landing and its stair').toBeGreaterThan(0);
  const named = [...byName].map(([n, l]) => `${n} ${Math.max(...l.map((q) => q.y)).toFixed(1)}`);
  console.log(`BOUNCE PLACES ${row}: ${places.length} on ${byName.size} footings, name and highest: ${named.slice(0, 40).join(', ')}`);

  const fits = (p: Place, e: Place): boolean => {
    const d = Math.hypot(p.x - e.x, p.z - e.z);
    return d >= 0.95 && d <= 2.4 && Math.abs(p.y - e.y) < DY && (!PON || PON.test(p.name)) && (!EON || EON.test(e.name));
  };
  /** each footing gets its share, however small it is */
  const anywhere = (): Place => (rnd() < 0.5 ? pick(places) : pick(pick(footings)));
  const pair = (nearWall: boolean): { p: Place; e: Place } | null => {
    for (let n = 0; n < (PON || EON ? 200 : 20); n++) {
      const onSteps = steps.length > 0 && rnd() < 0.34;
      const first = onSteps ? pick(steps) : anywhere();
      const others = places.filter((q) => fits(first, q) || fits(q, first));
      if (!others.length) continue;
      const second = pick(others);
      const [p, e] = fits(first, second) && (rnd() < 0.5 || !fits(second, first)) ? [first, second] : [second, first];
      if (nearWall && (gap(p) ?? Infinity) > 5) continue;
      return { p, e };
    }
    return null;
  };

  // ------------------------------------------------------------------ flights: new ones and changed ones
  const draw = (): Gene | null => {
    const wallFirst = rnd() < 0.5;
    const two = pair(wallFirst);
    if (!two) return null;
    const { p, e } = two;
    const side = rnd() < 0.5 ? -1 : 1;
    const bers = rnd() < 0.5;
    const dash = rnd() < 0.6 ? ri(3, 100) : null;
    const jumps = Array.from({ length: ri(1, 4) }, () => ri(3, 110));
    const ph = PHASE && rnd() < 0.7 ? [ri(4, 60), ri(40, 110)] : [];
    const swings = rnd() < 0.12 ? 0 : ri(1, 2);
    if (wallFirst) {
      // up the wall or along it, the swipe after he has met it
      const up = rnd() < 0.5;
      const away = AT_WALL + (up ? (rnd() - 0.5) * 0.8 : side * (0.8 + rnd() * 0.65));
      const turn = ri(12, 60);
      const turns: [number, number][] = [
        [turn, AT_WALL + (rnd() - 0.5) * 2 * Math.PI],
        [turn + ri(5, 45), AT_WALL + (rnd() - 0.5) * 0.8],
      ];
      return { p, e, go: ri(1, 25), away, turns, jumps, dash, hits: Array.from({ length: swings }, () => ri(10, 75)), ph, bers };
    }
    const toFoe = Math.atan2(e.x - p.x, e.z - p.z);
    const away = rnd() < 0.5 ? toFoe + (rnd() - 0.5) * 0.6 : AT_WALL + (rnd() - 0.5) * 1.2;
    const turns: [number, number][] = [[ri(3, 70), AT_WALL + (rnd() - 0.5) * 0.8]];
    return { p, e, go: ri(1, 45), away, turns, jumps, dash, hits: Array.from({ length: swings }, () => ri(1, 75)), ph, bers };
  };
  const shift = (v: number, by: number): number => Math.max(1, v + ri(-by, by));
  const nudge = (q: Place): Place => place(q.x + (rnd() - 0.5) * 0.4, q.z + (rnd() - 0.5) * 0.4, q.y) ?? q;
  const times = (list: number[], by: number, most: number, latest: number): number[] => {
    const next = list.map((v) => shift(v, by));
    if (rnd() < 0.1 && next.length < most) next.push(ri(3, latest));
    else if (rnd() < 0.05 && next.length) next.splice(ri(0, next.length - 1), 1);
    return next;
  };
  const change = (g: Gene): Gene => {
    let { p, e } = g;
    if (rnd() < 0.4) p = nudge(p);
    if (rnd() < 0.4) e = nudge(e);
    if (!fits(p, e)) {
      p = g.p;
      e = g.e;
    }
    let dash = g.dash;
    if (dash !== null) dash = rnd() < 0.05 ? null : shift(dash, 4);
    else if (rnd() < 0.1) dash = ri(3, 100);
    return {
      p,
      e,
      go: shift(g.go, 3),
      away: g.away + (rnd() - 0.5) * 0.3,
      turns: g.turns.map(([t, y]): [number, number] => [shift(t, 4), y + (rnd() - 0.5) * 0.3]),
      jumps: times(g.jumps, 4, 6, 110),
      dash,
      hits: times(g.hits, 3, 2, 90),
      ph: PHASE ? times(g.ph, 4, 3, 110) : [],
      bers: rnd() < 0.05 ? !g.bers : g.bers,
    };
  };

  // ------------------------------------------------------------------ the search
  const pools: Kept[][] = [[], [], []];
  const raised = [0, 0, 0];
  const atFace = [-Infinity, -Infinity, -Infinity];
  const rises: number[] = [];
  let tries = 0, noStart = 0, launched = 0, once = 0, twice = 0, withStep = 0, thrown = 0, yard = 0, holds = 0, over = -Infinity;
  const t0 = Date.now();
  for (let r = 0; Date.now() - t0 < SECS * 1000; r++) {
    const filled = pools.filter((v) => v.length);
    const old = r % 3 && filled.length ? pick(pick(filled)).gene : null;
    const gene = old ? change(old) : draw();
    if (!gene) {
      noStart++;
      continue;
    }
    const f = fly(L, gene, false);
    if (!f.started) {
      noStart++;
      continue;
    }
    if (f.thrown) {
      thrown++;
      continue;
    }
    tries++;
    if (f.launched) launched++;
    if (f.bounces.length === 1) once++;
    if (f.bounces.length > 1) twice++;
    if (f.phases) withStep++;
    if (f.held) holds++;
    if (f.yard) {
      yard++;
      if (yard <= 3) console.log(`BOUNCE IN THE YARD, try ${tries}: ${f.yard}, bounces ${f.bounces.length}, Phase steps ${f.phases}: ${JSON.stringify(gene)}`);
    }
    rises.push(...f.rises);
    over = Math.max(over, f.over);
    for (let b = 0; b < 3; b++) {
      atFace[b] = Math.max(atFace[b], f.face[b]);
      const top = f.top[b];
      if (!top) continue;
      const pool = pools[b];
      if (!pool.length || top.y > pool[0].y + 0.005) raised[b] = tries;
      if (pool.some((v) => Math.abs(v.y - top.y) < 1e-6)) continue;
      pool.push({ ...top, gene, bounces: f.bounces.slice(0, b) });
      pool.sort((u, v) => v.y - u.y);
      pool.length = Math.min(pool.length, POOL);
    }
  }

  // ------------------------------------------------------------------ what came of it
  const m2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '-');
  const height = (v: number): string => (!Number.isFinite(v) ? 'never there' : PALACE ? `${m2(v)} (${m2(WALL_TOP - v)} under ${WALL_TOP})` : `${m2(v)} above the floor`);
  console.log(`BOUNCE ${row}, ${KIT}, ${MODE}, seed ${SEED}, cut ${CUT}: ${tries} tries, launched ${launched}, bounced once ${once}, twice ${twice}, ${withStep} with a real Phase step, ${thrown} thrown out; IN THE YARD ${yard}, held the edge ${holds}`);
  console.log(`BOUNCE NOT COUNTED: ${noStart} draws without two good places or not standing on them`);
  const again: (number | null)[] = [null, null, null];
  const keys: string[] = [];
  for (let b = 0; b < 3; b++) {
    const v = pools[b][0];
    if (!v) {
      console.log(`BOUNCE BEST, ${b} bounces: never within ${FRONT} m of the wall`);
      continue;
    }
    const foeFeet = v.bounces.map((q) => m2(q.foe.y)).join(' / ') || '-';
    const hisFeet = v.bounces.map((q) => m2(q.his.y)).join(' / ') || '-';
    console.log(`BOUNCE BEST, ${b} bounces: feet ${height(v.y)}, at the face ${height(atFace[b])}, at ${v.at}, stood last at ${v.stood}, enemy's feet at the bounce ${foeFeet}, his feet at the bounce ${hisFeet}, last raised at try ${raised[b]}`);
    const f = fly(L, v.gene, true);
    again[b] = f.top[b]?.y ?? -Infinity;
    keys.push(`BOUNCE KEYS ${b}: ${JSON.stringify(v.gene)}`);
    keys.push(`BOUNCE TRACK ${b}: ${f.track.join(' > ')}`);
  }
  rises.sort((u, v) => u - v);
  const median = rises.length ? rises[Math.floor(rises.length / 2)] : NaN;
  const most = rises.length ? rises[rises.length - 1] : NaN;
  console.log(`BOUNCE WORTH: rise from the bounce to the next highest point without another move: median ${m2(median)}, most ${m2(most)} (${rises.length} bounces); highest his feet were over the enemy's standing ground when he bounced ${m2(over)}`);
  for (const line of keys) console.log(line);

  expect.soft(tries, 'counted tries').toBeGreaterThan(100);
  console.log(`BOUNCE SETTING: enemy ${MODE}, he on ${env.PON ?? 'any footing'}, the enemy on ${env.EON ?? 'any footing'}, heights at most ${DY} apart; tries whose launch worked ${launched} of ${tries}`);
  if (MODE === 'launch' && !EON) expect.soft(launched, 'launches').toBeGreaterThanOrEqual(50);
  if (!EON && !REAL_FOE) expect.soft(once + twice, 'tries with a real bounce').toBeGreaterThanOrEqual(20);
  if (PALACE && CUT) expect.soft(yard, 'CONTROL: over the lower wall he gets in').toBeGreaterThan(0);
  if ((EON || REAL_FOE) && !pools[1].length) return;
  expect(pools[1].length, 'a flight with one bounce near the wall').toBeGreaterThan(0);
  expect(Math.abs((again[1] ?? -Infinity) - pools[1][0].y), 'the best flight with one bounce, played again').toBeLessThan(0.02);
}, SECS * 1000 + 600_000);
