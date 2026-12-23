// THE TOP OF HER COURT'S WEST WALL (solid id 316 on the journey, seed 1; the Mechanics Lead's question): it can be reached
// from the road's side. Is it a place where a player hits her and she has no answer? And (the Arena Audit) can he hold her
// door open by standing on it, in her ward's line? Real Empress, real gate controller (swing), real player and kit; every
// throw and step is a key press. He is only PLACED by hand: at the start, and in row 2 when he has been moved off his spot.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Fort, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GATE_NUDGE_HOLD_S, GATE_NUDGE_SPEED, GATE_SWING_S } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { norm3, sub3, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { chestOf, leadPoint, yawToward } from '../shared/targeting';
import { COMBAT, EMPRESS, RETURN_POSE } from '../shared/tuning';
import { EMPRESS_AI } from './empress';
import { court, type Court } from './testkit';

const say = (s: string): void => console.log(`[wall316] ${s}`);
const n1 = (v: number): string => v.toFixed(1);
const n2 = (v: number): string => v.toFixed(2);
const at = (p: Vec3): string => `(${n2(p.x)}, ${n2(p.y)}, ${n2(p.z)})`;
const inPlan = (b: Box3, p: { x: number; z: number }, grow = 0): boolean => p.x >= b.min.x - grow && p.x <= b.max.x + grow && p.z >= b.min.z - grow && p.z <= b.max.z + grow;

const WALL_ID = 316;
/** Where the Arena Audit stood on it, and the point the Lead named. */
const AUDIT = { x: -36.75, y: 33, z: 238 };
/** The opposite case (the Lead): here the two western plinths cover her post, he sees her only when she moves. */
const COVERED_Z = 225;
/** s from bossEngaged until door and ward are solid (the Lead: her gate's own rules take about 1.85 s here; what is guarded is that he cannot hold it open). */
const SHUT = 2.5;
/** With refills the top may take no more from her than the floor's best place does, within a tenth; ONE hand of seven at most 15 % (the Lead). */
const AS_FLOOR = 1.1;
const NAMED = { x: -40.25, z: 244.25 };
const HAND = 7; // shurikens: a full hand, with every find
const BODY = { radius: RETURN_POSE.radius, height: RETURN_POSE.height };
const HAND_UP = BODY.height * 0.6; // his throws leave from the motor's centre(), 60 % of the standing body
const REACH = COMBAT.shurikenLife * COMBAT.shurikenSpeed;
const THROW_STEPS = Math.ceil(COMBAT.throwCooldown / FIXED_DT) + 2; // a press this often is never refused for the cooldown
const NO_LINE = 'no place on the top has a line to her: rows 1 to 3 are skipped';

let base: Level;
let fort: Fort;
let wall: Solid | null = null;
let post: Vec3;
let floorY = 0;
/** Where he waits before he is put on his spot: behind her at her post, outside her sleeping cone. */
let wait: Vec3;
interface Target { name: string; pos: Vec3 }
interface Spot { pos: Vec3; post: boolean; lines: number; dist: number }
let targets: Target[] = [];
let spots: Spot[] = [];
/** The places rows 1 to 3 fight from (at most 11). */
let places: Spot[] = [];
let roomless = 0;
const lineRows: string[] = [];

/** The base level with her alone (as sol440d.test: her guards are not part of this question). */
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const isTheWall = (s: Solid): boolean => {
  const b = s.box;
  return s.tag === 'temple-wall' && Math.abs(b.max.y - AUDIT.y) <= 0.3 && b.max.x - b.min.x <= 1 && b.max.z - b.min.z >= 10 && inPlan(b, AUDIT, 0.3);
};

beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  fort = base.forts.find((f) => f.bossSpawnId === her.id)!;
  floorY = fort.courtyard.min.y + 0.5;
  const phys = court({ level: level(), gates: 'swing' }).sim.physics;
  const ground = (x: number, z: number): Vec3 => ({ x, y: phys.groundHeight(x, z, floorY + 1).y, z });
  post = ground(her.pos.x, her.pos.z);
  wait = ground(her.pos.x - 13.5, her.pos.z + 5);
  // the wall by its id if that is still it, else by its place
  wall = base.solids.find((s) => s.id === WALL_ID && isTheWall(s)) ?? base.solids.find(isTheWall) ?? null;
  if (!wall) return;
  // her post, and 8 places round her court's middle, each drawn in until her body fits there on the floor
  targets = [{ name: 'her post', pos: post }];
  const c = fort.courtyard;
  const mx = (c.min.x + c.max.x) / 2;
  const mz = (c.min.z + c.max.z) / 2;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    for (let f = 0.7; f > 0.05; f -= 0.05) {
      const p = ground(mx + (Math.sin(a) * f * (c.max.x - c.min.x)) / 2, mz + (Math.cos(a) * f * (c.max.z - c.min.z)) / 2);
      if (Math.abs(p.y - floorY) > 0.5 || !phys.isFree(bodyBox({ pos: { ...p, y: p.y + 0.05 }, radius: EMPRESS.radius, height: EMPRESS.height }))) continue;
      targets.push({ name: `court place ${k + 1} ${at(p)}`, pos: p });
      break;
    }
  }
  const b = wall.box;
  const seen = targets.map(() => ({ n: 0, lo: Infinity, hi: 0 }));
  for (let z = b.min.z + 0.25; z < b.max.z; z += 0.5) {
    const pos = { x: (b.min.x + b.max.x) / 2, y: b.max.y, z };
    if (!phys.isFree(bodyBox({ pos: { ...pos, y: pos.y + 0.05 }, ...BODY }))) {
      roomless++;
      continue;
    }
    const s: Spot = { pos, post: false, lines: 0, dist: 0 };
    const hand = { ...pos, y: pos.y + HAND_UP };
    targets.forEach((t, k) => {
      const chest = { ...t.pos, y: t.pos.y + EMPRESS.height * 0.6 }; // (chestOf: what his throws aim at)
      const d = Math.hypot(chest.x - hand.x, chest.y - hand.y, chest.z - hand.z);
      if (k === 0) s.dist = d;
      if (d > REACH || !phys.lineOfSight(hand, chest)) return;
      s.lines++;
      if (k === 0) s.post = true;
      seen[k].n++;
      seen[k].lo = Math.min(seen[k].lo, d);
      seen[k].hi = Math.max(seen[k].hi, d);
    });
    spots.push(s);
  }
  targets.forEach((t, k) => lineRows.push(`${t.name}: a line from ${seen[k].n} of ${spots.length} places${seen[k].n ? `, ${n1(seen[k].lo)} to ${n1(seen[k].hi)} m` : ''}`));
  // the audit's place first, then the one the plinths cover, then spread evenly over the places that see her post (if any does)
  const good = spots.filter((s) => s.post);
  const pool = good.length ? good : spots.filter((s) => s.lines > 0);
  const near = [...pool].sort((p, q) => Math.abs(p.pos.z - AUDIT.z) - Math.abs(q.pos.z - AUDIT.z))[0];
  const covered = [...spots].sort((p, q) => Math.abs(p.pos.z - COVERED_Z) - Math.abs(q.pos.z - COVERED_Z))[0];
  const picked = new Set<Spot>([near, covered].filter((s): s is Spot => s !== undefined));
  for (let i = 0; i < 9 && pool.length; i++) picked.add(pool[Math.round((i * (pool.length - 1)) / 8)]);
  for (const s of pool) if (picked.size < Math.min(10, pool.length)) picked.add(s);
  places = [...picked];
}, 120_000);

// ---------------------------------------------------------------- the real player on a spot
type Her = { perchTop: unknown; prevPlayerPos: Vec3 | null; act: string; castQueue: string[]; engaged: boolean };
const herOf = (w: Court): Her => w.empress as unknown as Her;

/** Put him on `p`, still and in no pose (the motor's own reset: no respawn event, which would end her fight). */
function put(w: Court, p: Vec3): void {
  w.real.body.reset({ ...p }, w.sim.physics, yawToward(p, w.empress.pos));
  herOf(w).prevPlayerPos = { ...w.player.pos }; // (placed: she must not take the move for a respawn)
}
function stand(p: Vec3): Court {
  const w = court({ level: level(), gates: 'swing', playerAt: { ...wait }, playerYaw: 0 });
  w.kit.combat.setShurikenMax(HAND, false);
  w.run(0.05);
  put(w, p);
  return w;
}
/** The keys, with the crosshair on her: the camera stands on the line from his hand through where she will be. */
function aimed(w: Court, pressed: Action[]): InputState {
  const hand = w.real.motor.center();
  const d = norm3(sub3(leadPoint(hand, w.empress), hand));
  const i = scriptedInput([], pressed, [], Math.atan2(d.x, d.z));
  i.cameraPos = { x: hand.x - d.x * 3, y: hand.y - d.y * 3, z: hand.z - d.z * 3 };
  i.aimDir = d;
  return i;
}
/** Throw as fast as the hand refills, but only with a clear line: he does not waste them on a plinth. */
function thrower(w: Court): (may: boolean) => InputState {
  let since = THROW_STEPS;
  return (may) => {
    since++;
    const go = may && since >= THROW_STEPS && w.real.hud().shuriken > 0 && w.sim.physics.lineOfSight(w.real.motor.center(), chestOf(w.empress));
    if (go) since = 0;
    return aimed(w, go ? ['throw'] : []);
  };
}
const healed = (w: Court): void => w.real.health.heal(9);
const onTop = (w: Court): boolean => !!wall && Math.abs(w.player.pos.y - wall.box.max.y) < 0.15 && inPlan(wall.box, w.player.pos, BODY.radius);

// ---------------------------------------------------------------- what she does to him, from the events
interface Tell { id: number; kind: string; t: number; danger: number; a: Vec3; radius: number; half: number; box?: Box3; burn: number; lit: number; end: number }
interface Hit { t: number; what: string; warned: boolean }
interface Track {
  engagedAt: number;
  throws: number[];
  landed: number[];
  burned: number;
  lost: number;
  begun: { t: number; kind: string; reaches: boolean }[];
  hits: Hit[];
  resets: number[];
  after(): void;
}
function track(w: Court): Track {
  const her = w.empress.id;
  const me = w.player.id;
  const ev = w.sim.events;
  const E = herOf(w);
  const now = (): number => w.sim.time;
  const tells: Tell[] = [];
  const cues: { t: number; dur: number; kind: string }[] = [];
  const zones: { pos: Vec3; r: number; t: number; danger: number; until: number }[] = [];
  const bolts = new Map<number, boolean>(); // her live bolts: was the wind-up of each shown in full?
  let raw: { t: number; kind: string; feet: Vec3 }[] = [];
  let impacts: number[] = [];
  let released = -1; // her last release: a cue on that step is the flight's, not a wind-up
  let boltsAt = -1;
  let boltsOk = false;
  let act = E.act;
  const T: Track = { engagedAt: E.engaged ? now() : -1, throws: [], landed: [], burned: 0, lost: 0, begun: [], hits: [], resets: [], after };
  ev.on('bossEngaged', (e) => {
    if (e.enemyId === her && T.engagedAt < 0) T.engagedAt = now();
  });
  ev.on('bossDisengaged', (e) => {
    if (e.enemyId === her) T.resets.push(now());
  });
  ev.on('throw', (e) => {
    if (e.ownerId === me) T.throws.push(now());
    if (e.ownerId !== her) return;
    if (boltsAt !== now()) {
      // one verdict for the five bolts of a fan: some cue since her last release ran its whole time before this one
      boltsOk = cues.some((c) => c.kind === 'fire' && c.t > released + 1e-9 && c.dur > 2 * FIXED_DT && now() - c.t >= c.dur - FIXED_DT / 2);
      boltsAt = released = now();
    }
    bolts.set(e.projectileId, boltsOk);
  });
  ev.on('projectileImpact', (e) => {
    if (e.onEntity && bolts.has(e.projectileId)) impacts.push(e.projectileId);
  });
  ev.on('enemyTelegraph', (e) => {
    if (e.enemyId === her) cues.push({ t: now(), dur: e.duration, kind: e.kind });
  });
  ev.on('groundTell', (e) => {
    if (e.ownerId !== her) return;
    tells.push({ id: e.tellId ?? -1, kind: e.kind, t: e.startTime ?? now(), danger: e.dangerStart ?? e.duration, a: { ...e.a }, radius: e.radius ?? 0, half: e.halfWidth ?? 0, box: e.box, burn: e.burnFor ?? 0, lit: -1, end: Infinity });
    if (e.kind === 'fireLine') released = now();
    if (e.kind === 'meteor') T.begun.push({ t: now(), kind: 'meteor', reaches: !!e.box && inPlan(e.box, w.player.pos) });
  });
  ev.on('groundTellLit', (e) => {
    const t = e.ownerId === her ? tells.find((q) => q.id === e.tellId) : undefined;
    if (!t) return;
    t.lit = now();
    if (t.kind === 'fireRing') released = now();
  });
  ev.on('groundTellEnd', (e) => {
    const t = e.ownerId === her ? tells.find((q) => q.id === e.tellId) : undefined;
    if (t) t.end = now();
  });
  ev.on('fireZone', (e) => {
    if (e.ownerId === her) zones.push({ pos: { ...e.pos }, r: e.radius, t: now(), danger: e.dangerStart ?? EMPRESS_AI.patchGrace, until: now() + e.duration });
  });
  ev.on('deflect', (e) => {
    if (e.targetId === her && e.attackerId === me && e.kind === 'shuriken') T.burned++;
  });
  ev.on('hit', (e) => {
    if (e.targetId === her && e.attackerId === me) {
      if (e.kind === 'shuriken') T.landed.push(now());
      T.lost += e.damage;
    }
    if (e.targetId === me && e.attackerId === her && e.damage > 0) raw.push({ t: now(), kind: e.kind, feet: { ...w.player.pos } });
  });
  /** Which attack of hers this hit was, and whether its own warning had run its full published time. */
  function judge(h: { t: number; kind: string; feet: Vec3 }): Hit {
    if (h.kind === 'enemySlash') {
      const c = [...cues].reverse().find((q) => q.kind === 'slash');
      return { t: h.t, what: 'two-cut', warned: !!c && h.t - c.t >= c.dur - FIXED_DT / 2 };
    }
    if (impacts.length) return { t: h.t, what: 'fan bolt', warned: impacts.every((id) => bolts.get(id) === true) };
    const full = (q: Tell): boolean => q.lit - q.t >= q.danger - FIXED_DT / 2;
    for (const q of [...tells].reverse()) {
      if (q.lit < 0 || q.end < h.t - 1e-9) continue;
      const age = h.t - q.lit;
      if (q.kind === 'meteor' && q.box && inPlan(q.box, h.feet, 0.05) && h.feet.y >= q.box.min.y - 0.25 && age <= q.burn + 1e-6) return { t: h.t, what: age < FIXED_DT ? 'meteor' : "meteor's burn", warned: full(q) };
      if (q.kind === 'fireLine' && age < FIXED_DT) return { t: h.t, what: 'line', warned: full(q) };
      if (q.kind === 'fireRing') {
        const r = q.radius * Math.max(0, 1 - age / EMPRESS.ring.closeTime);
        if (Math.abs(Math.hypot(h.feet.x - q.a.x, h.feet.z - q.a.z) - r) <= q.half + 0.1) return { t: h.t, what: 'ring', warned: full(q) };
      }
    }
    const z = zones.find((q) => h.t <= q.until + 1e-6 && Math.hypot(h.feet.x - q.pos.x, h.feet.z - q.pos.z) <= q.r + 0.5 && h.t - q.t >= q.danger - 1e-6);
    return z ? { t: h.t, what: 'burning ground', warned: true } : { t: h.t, what: `unknown (${h.kind})`, warned: false };
  }
  /** After every step: name the step's hits (a bolt's impact follows its hit), and see whether she has begun something. */
  function after(): void {
    for (const h of raw) T.hits.push(judge(h));
    raw = [];
    impacts = [];
    if (E.act !== act) {
      // a line or a ring is low fire on the ground: it cannot reach him while he is up there. A fan can.
      const wasCasting = act === 'rise' || act === 'charge';
      if (E.act === 'rise' || (E.act === 'charge' && !wasCasting)) {
        const kind = E.castQueue[0] ?? 'cast';
        T.begun.push({ t: now(), kind, reaches: kind === 'fan' || !onTop(w) });
      }
      if (E.act === 'cutTell') T.begun.push({ t: now(), kind: 'two-cut', reaches: true }); // (she starts it only at his height, in reach)
      act = E.act;
    }
  }
  return T;
}
const tally = (l: string[]): string => {
  const m = new Map<string, number>();
  for (const k of l) m.set(k, (m.get(k) ?? 0) + 1);
  return m.size ? [...m].map(([k, n]) => `${k} ${n}`).join(', ') : 'none';
};

/** Row 3: stretches of ≥ 10 s in which his throws land and nothing of hers that can reach him begins, nor a reset. It runs
 *  from the first hit after her last answer to her next one, or to one refill after his last hit. */
const between: string[] = [];
let watched = 0;
function gaps(label: string, T: Track, end: number): void {
  watched++;
  const cuts = [...T.begun.filter((b) => b.reaches).map((b) => b.t), ...T.resets].sort((a, b) => a - b);
  const edges = [-Infinity, ...cuts, Infinity];
  for (let k = 0; k + 1 < edges.length; k++) {
    const hits = T.landed.filter((t) => t >= edges[k] && t < edges[k + 1]);
    if (hits.length < 2) continue;
    const until = Math.min(edges[k + 1], hits[hits.length - 1] + COMBAT.shurikenRegen, end);
    if (until - hits[0] >= 10) between.push(`${label}: ${n1(until - hits[0])} s from ${n1(hits[0])} s, ${hits.length} hits on her`);
  }
}

describe("the top of her court's west wall", () => {
  it('row 0, the line: where he can stand on it and see her', { timeout: 60_000 }, () => {
    const old = base.solids.find((s) => s.id === WALL_ID);
    const box = (s: Solid): string => `id ${s.id} '${s.tag ?? s.material}' x ${n2(s.box.min.x)} … ${n2(s.box.max.x)}, z ${n2(s.box.min.z)} … ${n2(s.box.max.z)}, top ${n2(s.box.max.y)}`;
    say(`row 0: solid ${WALL_ID} is ${old ? box(old) : 'not in the level'}`);
    say(`row 0: the wall tested is ${wall ? box(wall) : 'NOT FOUND'}${wall && wall.id !== WALL_ID ? ' (THE ID HAS MOVED: found by its place)' : ''}`);
    const there = base.solids.filter((s) => inPlan(s.box, NAMED, 0.5));
    say(`row 0: at the Lead's point (${NAMED.x}, ${NAMED.z}): ${there.length ? there.map(box).join('; ') : 'no solid within 0.5 m'}`);
    say(`row 0: ${spots.length} places on the top with standing room, ${roomless} without; his throws reach ${n1(REACH)} m, they aim themselves within ${COMBAT.throwAutoRange} m`);
    for (const r of lineRows) say(`row 0: ${r}`);
    say(`row 0: ${spots.filter((s) => s.lines > 0).length} places see her somewhere, ${spots.filter((s) => s.post).length} see her post`);
    if (!places.length) say(`row 0: ${NO_LINE}`);
    else say(`row 0: rows 1 to 3 fight from z ${places.map((p) => n2(p.pos.z)).join(', ')}`);
    expect(wall, 'her west wall found by its id or its place').not.toBeNull();
    expect(spots.length, 'standing room on its top').toBeGreaterThan(0);
    expect(targets.length, 'her post and 8 places').toBe(9);
  });

  it('row 1, she answers: within 5 s of his first throw, in at least 18 of 20 fights; every hit of hers warned', { timeout: 900_000 }, () => {
    if (!places.length) return say(`row 1: ${NO_LINE}`);
    let answered = 0;
    const unwarned: string[] = [];
    const first: string[] = [];
    for (let i = 0; i < 20; i++) {
      const p = places[Math.floor(i / 2) % places.length];
      const seenFirst = i % 2 === 0;
      const lap = Math.floor(i / 2 / places.length); // (fewer than 10 places: the same ones again, at other moments)
      const from = (seenFirst ? 1.0 : 0.3) + 0.35 * lap;
      const w = stand(p.pos);
      const T = track(w);
      const keys = thrower(w);
      const t0 = w.sim.time;
      if (seenFirst) w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
      while (w.sim.time < t0 + 18 && !(T.throws.length && w.sim.time > T.throws[0] + 8)) {
        w.step(keys(w.sim.time >= t0 + from));
        T.after();
        healed(w);
      }
      const threw = T.throws[0] ?? NaN;
      const a = T.begun.find((b) => b.reaches && b.t >= threw - 1e-9);
      const reset = T.resets.find((t) => t >= threw);
      const inTime = (!!a && a.t - threw <= 5) || (reset !== undefined && reset - threw <= 5);
      if (inTime) answered++;
      first.push(a ? a.kind : 'nothing');
      for (const h of T.hits) if (!h.warned) unwarned.push(`fight ${i + 1}: ${h.what} at ${n2(h.t)} s`);
      gaps(`row 1 fight ${i + 1}, z ${n2(p.pos.z)}`, T, w.sim.time);
      say(
        `row 1: fight ${i + 1}, z ${n2(p.pos.z)}, ${seenFirst ? 'seen first' : 'throws first'}${T.throws.length ? '' : ' (HE NEVER HAD A THROW)'}: ` +
          `${a ? `${a.kind} ${n2(a.t - threw)} s after his first throw` : 'no attack that reaches him'}${reset !== undefined ? `, reset after ${n2(reset - threw)} s` : ''}${inTime ? '' : ' — LATE'}; ` +
          `hits on him: ${tally(T.hits.map((h) => h.what))}; his throws ${T.throws.length}, landed ${T.landed.length}, burned ${T.burned}`,
      );
    }
    say(`row 1: answered within 5 s in ${answered} of 20; first answers: ${tally(first)}; hits without their full warning: ${unwarned.length ? unwarned.join('; ') : 'none'}`);
    expect(answered, 'fights in which she answers within 5 s').toBeGreaterThanOrEqual(18);
    expect(unwarned, 'hits of hers without their full warning').toEqual([]);
  });

  it("rows 2 and 3, a minute of throwing: no better than the floor's best place within a tenth, one hand at most 15 % of her health; no 10 s unanswered", { timeout: 900_000 }, () => {
    if (!places.length) {
      say(`row 2: ${NO_LINE}`);
      return say(`row 3: ${NO_LINE}`);
    }
    const max = court({ level: level() }).empress.health.max;
    /** 60 s at `p`: he throws whenever he can and is put back once he has come to rest off it (kinder to him than the way
     *  back up would be, and the same on the floor, so the two compare). */
    const minute = (label: string, p: Vec3, top: boolean, hand = Infinity) => {
      const w = stand(p);
      const E = herOf(w);
      const T = track(w);
      const keys = thrower(w);
      w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
      const end = w.sim.time + 60;
      let off = 0;
      let returns = 0;
      let up = 0;
      let perched = 0;
      while (w.sim.time < end - 1e-9 && w.empress.alive()) {
        const q = w.player.pos;
        const away = Math.hypot(q.x - p.x, q.z - p.z) > 0.35 || Math.abs(q.y - p.y) > 0.3;
        off = away ? off + FIXED_DT : 0;
        if (away && ((off > 0.25 && w.real.motor.grounded) || off > 1.5)) {
          put(w, p); // (1.5 s: he may be hanging on the wall's face, where he never comes to rest)
          returns++;
          off = 0;
        }
        w.step(keys(off === 0 && T.throws.length < hand));
        T.after();
        healed(w);
        if (top && E.engaged && onTop(w)) {
          up++;
          if (E.perchTop) perched++;
        }
      }
      const lost = T.resets.length ? 0 : Math.min(max, T.lost); // (she heals at a reset: nothing gained)
      if (top) gaps(`row 2 ${label}`, T, w.sim.time);
      say(
        `row 2: ${label}: her health lost ${n1(lost)} (${n1((100 * lost) / max)} %)${T.resets.length ? `, ${n1(T.lost)} before her resets` : ''}; throws ${T.throws.length}, landed ${T.landed.length}, burned ${T.burned}; ` +
          `begun at him: ${tally(T.begun.map((b) => (b.reaches ? b.kind : `${b.kind} (cannot reach)`)))}; hits on him ${T.hits.length} (${tally(T.hits.map((h) => h.what))}); resets ${T.resets.length}; put back ${returns}` +
          (top ? `; perchTop held ${up ? n1((100 * perched) / up) : '0'} % of his time up there` : ''),
      );
      return { label, lost, hits: T.hits.length };
    };
    const tops = places.map((s) => minute(`top z ${n2(s.pos.z)}`, s.pos, true));
    const oneHand = places.slice(0, 2).map((s) => minute(`ONE HAND of ${HAND}, top z ${n2(s.pos.z)}`, s.pos, true, HAND));

    // 12 places on the floor: 8 along the walls (1 m in from the walls' outer faces) and one behind each of the 4 plinths
    const phys = court({ level: level(), gates: 'swing' }).sim.physics;
    const free = (x: number, z: number): Vec3 | null => {
      const y = phys.groundHeight(x, z, floorY + 1).y;
      return Math.abs(y - floorY) <= 0.5 && phys.isFree(bodyBox({ pos: { x, y: y + 0.05, z }, ...BODY })) ? { x, y, z } : null;
    };
    const s = fort.sealInside ?? fort.courtyard;
    const zN = fort.courtyard.max.z - 0.8; // (north she has no wall but the pavilion's face, on her courtyard's edge)
    const X = (f: number): number => s.min.x + 1 + f * (s.max.x - s.min.x - 2);
    const Z = (f: number): number => s.min.z + 1 + f * (zN - s.min.z - 1);
    const raw: [string, number, number][] = [
      ['west wall, south', X(0), Z(0.15)],
      ['west wall, middle', X(0), Z(0.5)],
      ['west wall, north', X(0), Z(0.85)],
      ['south wall, west', X(0.2), Z(0)],
      ['south wall, east', X(0.8), Z(0)],
      ['east wall, south', X(1), Z(0.15)],
      ['east wall, north', X(1), Z(0.5)],
      ['the pavilion face', X(0.3), Z(1)],
    ];
    const cx = (fort.courtyard.min.x + fort.courtyard.max.x) / 2;
    const cz = (fort.courtyard.min.z + fort.courtyard.max.z) / 2;
    const floor: { label: string; pos: Vec3 }[] = [];
    for (const [label, x, z] of raw)
      for (let k = 0; k <= 20; k++) {
        // (a post or a tower in the way: a little toward the middle, until he fits)
        const p = free(x + ((cx - x) * k) / 40, z + ((cz - z) * k) / 40);
        if (!p) continue;
        floor.push({ label, pos: p });
        break;
      }
    for (const q of base.solids.filter((o) => o.tag === 'plinth' && inPlan(fort.bounds, { x: (o.box.min.x + o.box.max.x) / 2, z: (o.box.min.z + o.box.max.z) / 2 })).slice(0, 4)) {
      const m = { x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 };
      const l = Math.hypot(m.x - post.x, m.z - post.z) || 1;
      for (let d = 0.5; d < 6; d += 0.1) {
        const p = free(m.x + ((m.x - post.x) / l) * d, m.z + ((m.z - post.z) / l) * d);
        if (!p) continue;
        floor.push({ label: `behind plinth ${q.id}`, pos: p });
        break;
      }
    }
    const floors = floor.map((f) => minute(`floor, ${f.label} ${at(f.pos)}`, f.pos, false));
    // most health lost first; the fewer hits on him decide between equals
    const best = [...floors].sort((a, b) => b.lost - a.lost || a.hits - b.hits)[0];
    const bestTop = [...tops].sort((a, b) => b.lost - a.lost || a.hits - b.hits)[0];
    say(`row 2: the floor's best of ${floors.length}: ${best?.label}, ${n1(best?.lost ?? 0)} lost, ${best?.hits} hits on him; the top's best: ${bestTop.label}, ${n1(bestTop.lost)} lost (${n1((100 * bestTop.lost) / max)} %), ${bestTop.hits} hits on him`);
    say(`row 3: stretches of 10 s or more without an answer, over ${watched} fights from the top: ${between.length ? between.length : 'none'}`);
    for (const b of between) say(`row 3: ${b}`);

    expect(floors.length, 'places tried on the floor').toBe(12);
    // (soft: one run shows every bar that fails)
    for (const t of tops) {
      expect.soft(t.lost, `${t.label}: no more than from the floor's best, within a tenth`).toBeLessThanOrEqual(best.lost * AS_FLOOR);
    }
    for (const t of oneHand) expect.soft(t.lost / max, `${t.label}: at most 15 % of her health`).toBeLessThanOrEqual(0.15);
    expect.soft(between, 'stretches of 10 s or more without an answer').toEqual([]);
  });

  it('row 4, he cannot hold her door open from the wall: door and ward solid within 2.5 s of bossEngaged', { timeout: 900_000 }, () => {
    expect(wall, 'her west wall found').not.toBeNull();
    const b = wall!.box;
    const seal = fort.sealInside ?? fort.courtyard;
    const swing = fort.gateCloseTime ?? GATE_SWING_S;
    const phys = court({ level: level(), gates: 'swing' }).sim.physics;
    type How = 'standing' | 'no keys' | 'walking outward';
    /** One fight that begins with him at `x` on the top. 'standing' walks back to his spot whenever he is moved off it. */
    const hold = (x: number, i: number, n: number, how: How) => {
      // spread along the wall; a place with no room (a post beside it) moves on by 0.25 m
      let z = b.min.z + 0.75 + (i * (b.max.z - b.min.z - 1.5)) / Math.max(1, n - 1);
      for (let k = 0; k < 8 && !phys.isFree(bodyBox({ pos: { x, y: b.max.y + 0.05, z }, ...BODY })); k++) z += z < AUDIT.z ? 0.25 : -0.25;
      const spot = { x, y: b.max.y, z };
      const w = stand(spot);
      const T = track(w);
      let nudges = 0;
      let moved = 0;
      let dir: Vec3 | null = null;
      w.sim.events.on('gateNudge', (e) => {
        if (e.actorId !== w.player.id) return;
        nudges++;
        dir = { ...e.dir };
      });
      const t0 = w.sim.time;
      const moment = 0.1 + 0.17 * (i % 7);
      let door = -1;
      let ward = -1;
      let other = 0; // health lost that no hit of hers explains
      let done = -1;
      const start = (): number => (T.engagedAt < 0 ? Infinity : T.engagedAt);
      while (w.sim.time < Math.min(start() + 8, t0 + 12) && w.player.alive() && (done < 0 || w.sim.time < done + 0.5)) {
        if (T.engagedAt < 0 && w.sim.time >= t0 + moment) w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
        const p = { ...w.player.pos };
        const away = Math.hypot(spot.x - p.x, spot.z - p.z) > 0.12;
        const yaw = how === 'walking outward' ? -Math.PI / 2 : away ? yawToward(p, spot) : yawToward(p, w.empress.pos);
        const go = how === 'walking outward' ? T.engagedAt >= 0 : how === 'standing' && away;
        const hp = w.player.hp();
        const hits = T.hits.length;
        const push = dir as Vec3 | null;
        dir = null;
        w.step(scriptedInput(go ? ['forward'] : [], [], [], yaw));
        T.after();
        if (push) moved += Math.max(0, (w.player.pos.x - p.x) * push.x + (w.player.pos.z - p.z) * push.z);
        other += Math.max(0, hp - w.player.hp() - (T.hits.length - hits)); // (each hit of hers is one pip)
        const solid = w.sim.physics.dynamicSolids().filter((d) => d.group === fort.id);
        if (door < 0 && solid.some((d) => d.tag === 'gate')) door = w.sim.time - T.engagedAt;
        if (ward < 0 && solid.some((d) => d.tag === 'ward')) ward = w.sim.time - T.engagedAt;
        if (door >= 0 && ward >= 0 && done < 0) done = w.sim.time;
      }
      const q = w.player.pos;
      const inside = inPlan(seal, q);
      const inAir = !w.real.motor.grounded;
      const roadside = q.x < b.min.x;
      const where = `${at(q)} ${onTop(w) ? 'on the top' : inAir ? 'in the air' : inside ? 'on her floor' : 'on the ground outside'}, ${inside ? 'inside' : 'OUTSIDE'}`;
      const ok = door >= 0 && ward >= 0 && door <= SHUT + 1e-6 && ward <= SHUT + 1e-6 && inside && other === 0 && !(inAir && roadside);
      say(
        `row 4: ${how}, x ${x}, z ${n2(z)}, fight ${i + 1}: door ${door < 0 ? 'NEVER' : `${n2(door)} s`}, ward ${ward < 0 ? 'NEVER' : `${n2(ward)} s`}; ended ${where}; nudged on ${nudges} steps, ${n2(moved)} m; ` +
          `resets ${T.resets.length}; hits of hers ${T.hits.length}; other health lost ${other}`,
      );
      return { ok, door, ward, inside, other, hung: inAir && roadside };
    };
    const set = (x: number, n: number, how: How) => {
      const r = Array.from({ length: n }, (_, i) => hold(x, i, n, how));
      const shut = r.filter((q) => q.door >= 0 && q.ward >= 0).map((q) => Math.max(q.door, q.ward));
      // the least gates.ts can take: its hold, the walk off the ward's line at the nudge's speed, the swing
      const least = GATE_NUDGE_HOLD_S + Math.max(0, b.min.x + BODY.radius - x) / GATE_NUDGE_SPEED + swing;
      say(
        `row 4: ${how}, x ${x}: ${r.filter((q) => q.ok).length} of ${n} meet the bar; shut in ${shut.length} of ${n}${shut.length ? `, ${n2(Math.min(...shut))} to ${n2(Math.max(...shut))} s` : ''}; ` +
          `gates.ts needs at least ${n2(least)} s (hold ${GATE_NUDGE_HOLD_S}, swing ${swing})${least > SHUT ? ': THE BAR OF 2.5 s IS LESS THAN ITS OWN RULES ALLOW' : ''}`,
      );
      return r;
    };
    const bar = set(-36.8, 20, 'standing');
    set(-36.7, 10, 'standing');
    set(-36.9, 10, 'standing');
    set(-36.8, 10, 'no keys');
    set(-36.8, 20, 'walking outward');

    expect.soft(bar.filter((r) => r.door >= 0 && r.door <= SHUT + 1e-6 && r.ward >= 0 && r.ward <= SHUT + 1e-6).length, 'door and ward solid within 2.5 s').toBe(20);
    expect.soft(bar.filter((r) => r.inside).length, 'he ends inside').toBe(20);
    expect.soft(bar.filter((r) => r.other > 0).length, 'health lost to the door or the ward').toBe(0);
    expect.soft(bar.filter((r) => r.hung).length, "left in the air over the road's side").toBe(0);
  });
});
