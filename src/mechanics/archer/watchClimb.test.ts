// THE CLIMB: the lower archer on the Watch's tower against a player on the first flight of its stair. The real player with
// the real keys, the real archer, the real journey (seed 1).
//   1: he runs up without stopping: she may hardly ever hit him on the first flight, and he always gets up.
//   1b: the same climbs by a decent player, who answers 4 warnings in 5 with a roll: her arrow on the landing is an ordinary warned shot.
//   2: he stands on treads 17 to 22, in her view, and answers her draw with a roll along the stair.
// WHAT THE NUMBERS ARE FOR. On the stair nobody can step aside, so an arrow there must be rare (row 1: at most 3 climbs of 20), and
// whoever stands there must still be able to roll through it along the stair (row 2: at least 14 of 20). On the landing he has seen her
// draw and has the room to answer, so there only the player who does answer is judged (row 1b: hit in at most 6 climbs of 20), and the
// hits on the one who runs straight past her are printed, never asserted.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import { distXZ, forwardFromYaw, Rng, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH, watchAt, watchPost, watchStairTop, watchTreads } from '../../world/journey/watchTower';
import { yawToward } from '../shared/targeting';
import { ARCHER, MOVE } from '../shared/tuning';
import type { ArcherActor } from './archer';
import { arena, archerSpawn, type Arena } from './testkit';

type Who = 'upper' | 'lower';
const WATCHED: Record<Who, [number, number][]> = {
  upper: [[80, 286], [77, 291], [84, 292]],
  lower: [[82, 281], [78, 284], [84, 286]],
};
const GROUP = 9100;
const C = WATCH.c;
const R = BODY_SIZE.player.radius;
/** his square's corner, from its middle */
const CORNER = R * Math.SQRT2;
const { one, two } = WATCH.stair;
const TREADS = watchTreads();
/** the room between the stair's two walls, from C */
const INNER = WATCH.wall.at + WATCH.wall.r;
const OUTER = WATCH.rail.at - WATCH.rail.r;
/** his line on the stair */
const LINE = [5.4, 6.4] as const;
const SLOW = { timeout: 900_000 };

const steps = (s: number): number => Math.round(s / FIXED_DT);
const f2 = (v: number): string => v.toFixed(2);
const say = (what: string): void => console.log(`[watch-climb] ${what}`);
const deg = (rad: number): number => (rad * 180) / Math.PI;

let L: Level;
let phys: PhysicsWorld;
/** the terrain at the tower's middle: its heights are over this */
let Y = 0;
beforeAll(() => {
  L = buildJourney(1);
  phys = new PhysicsWorld(L);
  Y = phys.terrainHeight(C.x, C.z);
}, 300_000);

// ---------------------------------------------------------------------------------------------------- where he is
const heading = (p: Vec3): number => deg(Math.atan2(p.x - C.x, p.z - C.z));
const flat = (a: number, r: number): Vec3 => {
  const [x, z] = watchAt(a, r);
  return { x, y: 0, z };
};

interface Spot {
  where: 'ground' | 'first' | 'landing' | 'second' | 'off';
  /** counted from 1 on each flight; 0 elsewhere */
  tread: number;
}
/** Which part of the stair carries him, by the heading of his middle (his square already meets the next tread or two, so his
 *  feet are higher than this tread's top, never lower: lower, or outside the two walls, he is off the stair). */
function spotOf(p: Vec3): Spot {
  const a = heading(p);
  if (a > one.from) return { where: 'ground', tread: 0 };
  if (p.y < Y + watchStairTop(a) - 0.05) return { where: 'off', tread: 0 };
  const nth = (f: { n: number; from: number; to: number }) => Math.min(f.n, Math.floor(((f.from - a) * f.n) / (f.from - f.to) + 1e-9) + 1);
  if (a <= one.to && a >= two.from) return { where: 'landing', tread: 0 }; // (its wall is further out than the flights')
  const r = Math.hypot(p.x - C.x, p.z - C.z);
  if (r < INNER || r > OUTER) return { where: 'off', tread: 0 };
  return a > one.to ? { where: 'first', tread: nth(one) } : { where: 'second', tread: nth(two) };
}
const NAMES: Record<Spot['where'], string> = { ground: 'the ground', first: 'tread', landing: 'the landing', second: 'second flight, tread', off: 'off the stair' };
const name = (s: Spot): string => (s.tread ? `${NAMES[s.where]} ${s.tread}` : NAMES[s.where]);

/** The point at `p`, a little over the highest thing under his square that is not over `under` (above the stair's foot hang its last
 *  treads): he drops the rest. */
function placeAt(p: Vec3, under: number): Vec3 {
  let y = -Infinity;
  for (const [dx, dz] of [[0, 0], [-R, -R], [-R, R], [R, -R], [R, R]]) y = Math.max(y, phys.groundHeight(p.x + dx, p.z + dz, under).y);
  return { x: p.x, y: y + 0.1, z: p.z };
}
const onGround = (p: Vec3): Vec3 => placeAt(p, phys.terrainHeight(p.x, p.z) + 0.65);
/** the heading at radius `r` where his square stands just clear of the first tread */
const footHeading = (r: number): number => TREADS[0].a + deg((WATCH.stair.r + CORNER + 0.05) / r);

// ---------------------------------------------------------------------------------------------------- the two of them
/** another archer for every seed: her aim's jitter and her pace come from her id */
const idOf = (seed: number): number => 9101 + 2 * seed;
function archerAt(who: Who, id: number) {
  const post = watchPost(who);
  const [x, z] = watchAt(post.a, post.r);
  const watch = WATCHED[who].map(([wx, wz]) => ({ x: wx, y: phys.terrainHeight(wx, wz), z: wz }));
  return archerSpawn(id, { x, y: Y + post.y + 0.02, z }, (post.a * Math.PI) / 180, { groupId: GROUP, watch });
}
/** (her cooldown is private, and no spawn sets it) */
function setCooldown(a: ArcherActor, s: number): void {
  (a as unknown as { cooldown: number }).cooldown = s;
}
/** One step with the camera behind him, looking along `yaw`. Unhurt: a hit costs him its stun and its knock, never the run. */
function go(w: Arena, yaw: number, down: Action[] = [], pressed: Action[] = []): void {
  const p = w.player.pos;
  const f = forwardFromYaw(yaw);
  w.setCamera(yaw);
  const i = w.input(down, pressed);
  i.cameraPos = { x: p.x - f.x * 3, y: p.y + 1.5, z: p.z - f.z * 3 };
  w.player.heal?.(99);
  w.step(i);
}
/** What was logged since the last call. */
function reader(w: Arena) {
  let n = w.log.length;
  return () => {
    const fresh = w.log.slice(n);
    n = w.log.length;
    return fresh;
  };
}
const abortsOf = (all: readonly ArcherActor[]): string => {
  const sum = new Map<string, number>();
  for (const a of all) for (const [why, n] of Object.entries(a.aborts)) if (n) sum.set(why, (sum.get(why) ?? 0) + n);
  return [...sum].map(([why, n]) => `${why} ${n}`).join(', ') || 'none';
};

// ---------------------------------------------------------------------------------------------------- 1: the run
/** he aims at the tread two ahead */
const AHEAD = (2 * (one.from - one.to)) / one.n;
/** he is up in the middle of the second flight's fifth tread */
const UP = TREADS[one.n + 4].a;
/** a climb takes about 3 s: after this he is stuck */
const STUCK = 15;

interface Seen {
  who: Who;
  at: Spot;
}
/** Row 1b: one of her draws, and what he made of it. */
interface Warning {
  answers: boolean;
  /** `at`: where he was as he pressed; `time`: when (sim s); `began`: the roll did begin (stunned by a hit, he cannot) */
  press: { at: Spot; time: number; way: string; began: boolean } | null;
  release: { at: Spot; time: number } | null;
  calledOff: boolean;
  /** where her arrow met him */
  hit: Spot | null;
}
interface Climb {
  /** (row 1b only) */
  warnings: Warning[];
  draws: Seen[];
  loosed: Seen[];
  hits: (Seen & { stab: boolean })[];
  /** arrows still flying as he arrived */
  flying: number;
  /** s from tread 17 to the landing */
  took: number | null;
  up: boolean;
  seconds: number;
  end: Spot;
  setup: string;
  archers: ArcherActor[];
}
/** `answers`: he is the player of row 1b (the climb itself is the same: his answers come from a random stream of their own). */
function climb(seed: number, posts: readonly Who[], answers = false): Climb {
  const rng = new Rng(seed);
  const back = rng.range(0, 3);
  const r = rng.range(LINE[0], LINE[1]);
  const delay = rng.range(0, 0.5);
  const cooldowns = posts.map(() => rng.range(0, 1)); // (the lower one's first: the same in both sets)

  // his start: `back` m from the first tread along the trodden path (straight on along his line stand the last treads that reach the ground)
  const foot = flat(footHeading(r), r);
  const way = [foot, ...[2, 1].map((k) => flat(WATCH.way.foot[k][0], WATCH.way.foot[k][1]))];
  let start = foot;
  for (let k = 1, left = back; k < way.length && left > 0; k++) {
    const d = distXZ(way[k - 1], way[k]);
    const t = Math.min(1, left / d);
    start = { x: way[k - 1].x + (way[k].x - way[k - 1].x) * t, y: 0, z: way[k - 1].z + (way[k].z - way[k - 1].z) * t };
    left -= d;
  }
  const ids = posts.map((_, k) => idOf(seed) + k);
  const w = arena(posts.map((who, k) => archerAt(who, ids[k])), onGround(start), { level: L, player: 'real' });
  const whoIs = (id: unknown): Who | undefined => posts[ids.indexOf(id as number)];

  let joined = false;
  let inside = false;
  const steer = (): number => {
    const p = w.player.pos;
    const a = heading(p);
    if (answers) {
      // (a roll on the landing may take him in through the doorway: he comes out by it again, then runs on)
      const from = Math.hypot(p.x - C.x, p.z - C.z);
      if (from < WATCH.wall.at) inside = true;
      else if (from > INNER + CORNER) inside = false;
      if (inside) return yawToward(p, flat(DOOR.a, Math.abs(a - DOOR.a) < DOOR.half ? DOOR.out : DOOR.in));
    }
    if (!joined && (a <= footHeading(r) || distXZ(p, foot) < 0.6)) joined = true;
    // (the point ahead lies that much further out that he runs ON his line, not on the smaller circle inside it)
    return yawToward(p, joined ? flat(a - AHEAD, r / Math.cos((AHEAD * Math.PI) / 180)) : foot);
  };
  for (let k = 0; k < steps(0.5); k++) go(w, steer());
  posts.forEach((who, k) => {
    const [x, z] = watchAt(watchPost(who).a, watchPost(who).r);
    expect(distXZ(w.archers[k].pos, { x, y: 0, z }), `seed ${seed}: the ${who} archer stands at her post`).toBeLessThan(0.1);
    setCooldown(w.archers[k], cooldowns[k]);
  });
  expect(spotOf(w.player.pos).where, `seed ${seed}: he starts on the ground`).toBe('ground');

  const fresh = reader(w);
  w.alertAll();
  const c: Climb = {
    warnings: [], draws: [], loosed: [], hits: [], flying: 0, took: null, up: false, seconds: 0, end: spotOf(w.player.pos), archers: w.archers,
    setup: `from ${f2(back)} m, radius ${f2(r)}, off ${f2(delay)} s after the alert, cooldown ${cooldowns.map(f2).join(' and ')} s`,
  };
  for (let k = 0; k < steps(delay); k++) go(w, steer());
  const t0 = w.sim.time;
  let at17: number | null = null;
  const nerve = new Rng(5000 + seed);
  let pressAt: number | null = null;
  for (let k = 0; k < steps(STUCK) && !c.up; k++) {
    const last = c.warnings.at(-1);
    if (last && pressAt !== null && w.sim.time > pressAt - FIXED_DT / 2) {
      pressAt = null;
      const on = steer();
      const roll = answerFrom(w.player.pos, w.archers[0].pos, on);
      last.press = { at: spotOf(w.player.pos), time: w.sim.time, way: roll.way, began: false };
      go(w, roll.yaw, ['forward'], ['dodge']);
    } else go(w, steer(), ['forward']);
    // (a hit moves him only on his next step: where he is now is where it met him)
    const at = (c.end = spotOf(w.player.pos));
    for (const { type, p, time } of fresh()) {
      const warned = c.warnings.at(-1);
      if (type === 'enemyTelegraph' && p.kind === 'shoot') {
        const who = whoIs(p.enemyId);
        if (who) c.draws.push({ who, at });
        if (who && answers) {
          // (both numbers are taken for every warning, so that one answer never changes the next)
          const yes = nerve.chance(ANSWERS);
          const moment = PRESS + nerve.range(-1, 1) * PRESS_SPREAD;
          c.warnings.push({ answers: yes, press: null, release: null, calledOff: false, hit: null });
          // (from the draw's own time: it may have begun before he set off)
          pressAt = yes ? time + ARCHER.drawTelegraph + moment : null;
        }
      } else if (type === 'throw' && p.kind === 'arrow') {
        const who = whoIs(p.ownerId);
        if (who) c.loosed.push({ who, at });
        if (who && warned) warned.release = { at, time };
      } else if (type === 'hit' && p.targetId === w.player.id) {
        const who = whoIs(p.attackerId);
        if (who) c.hits.push({ who, at, stab: p.kind !== 'enemyArrow' });
        // (her arrows are more than 2 s apart: it is always the last one)
        if (who && warned && p.kind === 'enemyArrow') warned.hit = at;
      } else if (type === 'dodge' && p.id === w.player.id && warned?.press) warned.press.began = true;
    }
    const open = c.warnings.at(-1);
    if (open && !open.release && !open.calledOff && w.archers[0].debug().shot !== 'draw') {
      // (she lowers the bow without an arrow, and he sees it)
      open.calledOff = true;
      pressAt = null;
    }
    if (at17 === null && at.where === 'first' && at.tread >= 17) at17 = w.sim.time;
    if (at17 !== null && c.took === null && at.where === 'landing') c.took = w.sim.time - at17;
    c.up = at.where === 'second' && heading(w.player.pos) <= UP;
  }
  c.seconds = w.sim.time - t0;
  c.flying = w.sim.projectiles.filter((q) => {
    const v = q.view();
    return v.kind === 'arrow' && !v.stuck;
  }).length;
  return c;
}

/** an arrow met him on the landing */
const hitOnLanding = (c: Climb): boolean => c.hits.some((h) => !h.stab && h.at.where === 'landing');

/** 20 climbs, each printed, and their sum. */
function climbs(what: string, posts: readonly Who[]): Climb[] {
  const all = Array.from({ length: 20 }, (_, k) => climb(k + 1, posts));
  const list = (seen: readonly Seen[]) => seen.map((s) => (posts.length > 1 ? `${s.who} at ${name(s.at)}` : name(s.at))).join(', ') || 'none';
  const count = (hits: Climb['hits'], where: Spot['where']) => hits.filter((h) => h.at.where === where).length;
  const places = (hits: Climb['hits']) =>
    `first flight ${count(hits, 'first')}, landing ${count(hits, 'landing')}, second flight ${count(hits, 'second')}, elsewhere ${count(hits, 'ground') + count(hits, 'off')}; stabs among them ${hits.filter((h) => h.stab).length}`;
  all.forEach((c, k) =>
    say(
      `1 ${what}, climb ${k + 1} (${c.setup}): draws at ${list(c.draws)}; loosed at ${list(c.loosed)}; hits: ${places(c.hits)}${c.hits.length ? ` (${list(c.hits)})` : ''}; ` +
        `tread 17 to the landing ${c.took === null ? 'never' : `${f2(c.took)} s`}; ${c.up ? `up after ${f2(c.seconds)} s` : `STUCK, last at ${name(c.end)}`}${c.flying ? `, ${c.flying} arrow(s) still flying` : ''}`,
    ),
  );
  const hits = all.flatMap((c) => c.hits);
  const took = all.flatMap((c) => (c.took === null ? [] : [c.took]));
  const archers = all.flatMap((c) => c.archers);
  say(
    `1 ${what}, all 20: ${all.flatMap((c) => c.draws).length} draws, ${all.flatMap((c) => c.loosed).length} arrows; hits: ${places(hits)}; ` +
      `climbs with a hit on the first flight ${all.filter((c) => count(c.hits, 'first')).length}, with a hit anywhere ${all.filter((c) => c.hits.length).length}; ` +
      `tread 17 to the landing ${took.length ? `${f2(Math.min(...took))} to ${f2(Math.max(...took))} s` : 'never'}; up ${all.filter((c) => c.up).length}; ` +
      `draws called off: ${abortsOf(archers)}; steps refused by a no-draw zone ${archers.reduce((n, a) => n + a.zoneStats.refused, 0)}`,
  );
  say(`1 ${what}, he runs straight past her without dodging: hit by an arrow on the landing in ${all.filter(hitOnLanding).length} of 20 climbs (never asserted)`);
  return all;
}

// ---------------------------------------------------------------------------------------------------- 1b: the run, answered
/** he answers this share of her warnings, pressing about so long from the release (s; negative: before it) */
const ANSWERS = 0.8;
const PRESS = -0.15;
const PRESS_SPREAD = 0.1;
/** m: a side of the landing with this much has room; of two such he takes the one that leads on */
const ROOM = 2;
/** the way into the low floor, between the pillar and the parapet: its middle, how far to either side he passes clear of both
 *  (degrees), and a point on its line inside and outside the tower (m from C) */
const DOOR = { a: (WATCH.pillar.at[1] + WATCH.parapet.runs[1][0]) / 2, half: 9, in: 3.4, out: (LINE[0] + LINE[1]) / 2 };

/** How far he can roll from `p` on the landing's level (the low floor behind the doorway is on it too), a roll's length at most:
 *  up to a wall, or to where the first flight goes down. */
function roomAt(p: Vec3, yaw: number): number {
  const f = forwardFromYaw(yaw);
  const floor = Y + WATCH.floor.low;
  // (what he steps up on is no wall)
  const over = 0.45;
  for (let n = 1; n / 10 <= ROLL; n++) {
    const q = { x: p.x + (f.x * n) / 10, y: floor + over, z: p.z + (f.z * n) / 10 };
    if (!phys.isFree(bodyBox({ pos: q, radius: R, height: CROUCH_HEIGHT - over })) || phys.groundHeight(q.x, q.z, q.y).y < floor - 0.3) return (n - 1) / 10;
  }
  return ROLL;
}
/** His roll in row 1b. `on`: the yaw he runs along. */
function answerFrom(p: Vec3, her: Vec3, on: number): { yaw: number; way: string } {
  const { where } = spotOf(p);
  if (where === 'first' || where === 'second') return { yaw: yawToward(p, flat(heading(p) - rollTurn(p), ROLL_END)), way: 'up along the stair' };
  if (where !== 'landing') return { yaw: on, way: 'straight on' };
  const line = yawToward(her, p);
  const ahead = forwardFromYaw(on);
  const sides = [line + Math.PI / 2, line - Math.PI / 2].map((yaw) => {
    const f = forwardFromYaw(yaw);
    return { yaw, room: roomAt(p, yaw), leads: f.x * ahead.x + f.z * ahead.z };
  });
  // (more than ROOM counts as ROOM: then the side that leads on is the better one)
  const [best, other] = sides.sort((a, b) => Math.min(b.room, ROOM) - Math.min(a.room, ROOM) || b.leads - a.leads);
  return { yaw: best.yaw, way: `to the side, ${best.leads >= 0 ? 'onward' : 'back'} (room ${f2(best.room)} m, on the other side ${f2(other.room)} m)` };
}

function tell(q: Warning): string {
  const { press, release } = q;
  const early = press && release ? `, ${f2(press.time - release.time)} s from the release` : '';
  const answer = press
    ? `answered at ${name(press.at)}${early}, ${press.way}${press.began ? '' : ', BUT NO ROLL BEGAN'}`
    : !q.answers ? 'did not answer' : q.calledOff ? 'would have answered' : 'the climb ended before his press';
  const end = release ? `released with him at ${name(release.at)}, ${q.hit ? `HIT at ${name(q.hit)}` : 'not hit'}` : q.calledOff ? 'called off, no arrow' : 'no arrow before the climb ended';
  return `${answer}; ${end}`;
}
/** The 20 climbs of row 1 by the player who answers. */
function answeredClimbs(): Climb[] {
  const all = Array.from({ length: 20 }, (_, k) => climb(k + 1, ['lower'], true));
  all.forEach((c, k) =>
    say(
      `1b climb ${k + 1} (${c.setup}): ${c.warnings.map((q, n) => `warning ${n + 1}: ${tell(q)}`).join(' | ') || 'no warning'}; ` +
        `on the landing ${hitOnLanding(c) ? 'HIT' : 'not hit'}${c.hits.some((h) => h.stab) ? `; stabbed at ${c.hits.filter((h) => h.stab).map((h) => name(h.at)).join(', ')}` : ''}; ` +
        `${c.up ? `up after ${f2(c.seconds)} s` : `STUCK, last at ${name(c.end)}`}${c.flying ? `, ${c.flying} arrow(s) still flying` : ''}`,
    ),
  );
  const warnings = all.flatMap((c) => c.warnings);
  const loosed = warnings.filter((q) => q.release);
  say(
    `1b all 20: ${warnings.length} warnings, answered ${warnings.filter((q) => q.press).length}, called off ${warnings.filter((q) => q.calledOff).length}; ` +
      `${loosed.length} arrows, ${loosed.filter((q) => q.release?.at.where === 'landing').length} of them released with him on the landing; ` +
      `climbs with an arrow's hit on the landing ${all.filter(hitOnLanding).length}, on the first flight ${all.filter((c) => c.hits.some((h) => !h.stab && h.at.where === 'first')).length}; ` +
      `hits on the landing after an answer ${warnings.filter((q) => q.press && q.hit?.where === 'landing').length}, without one ${warnings.filter((q) => !q.press && q.hit?.where === 'landing').length}; up ${all.filter((c) => c.up).length}`,
  );
  return all;
}

// ---------------------------------------------------------------------------------------------------- 2: the roll
/** what a roll and the step or two he needs to stop after it carry him (m) */
const ROLL = ((MOVE.dodgeSpeedStart + MOVE.dodgeSpeedEnd) / 2) * MOVE.dodgeTime + 0.25;
/** A roll is straight and the stair is not: it ends on this radius, so that its middle stays off the inner wall. */
const ROLL_END = 6.2;
/** degrees he keeps from either end of the flight */
const SPARE = 1;
/** s: a try without an arrow ends; with one it ends so long after the release */
const NO_SHOT = 6;
const AFTER = 0.6;
const SPREAD = 0.1;
const MOMENTS = Array.from({ length: 11 }, (_, k) => (k - 7) / 20);

interface Roll {
  way: 'up' | 'down';
  yaw: number;
}
/** the degrees round the tower that a roll along the stair from `p` carries him */
function rollTurn(p: Vec3): number {
  const r = Math.hypot(p.x - C.x, p.z - C.z);
  return deg(Math.acos(Math.min(1, (r * r + ROLL_END * ROLL_END - ROLL * ROLL) / (2 * r * ROLL_END))));
}
/** Up wherever that ends on the flight (he is climbing), else down. */
function rollFrom(p: Vec3): Roll {
  const turn = rollTurn(p);
  const up = heading(p) - turn >= one.to + SPARE;
  return { way: up ? 'up' : 'down', yaw: yawToward(p, flat(heading(p) + (up ? -turn : turn), ROLL_END)) };
}

interface Try {
  seed: number;
  tread: number;
  r: number;
  shot: boolean;
  /** s from the release to his press (negative: before it); null: he never pressed */
  press: number | null;
  way: Roll['way'] | null;
  /** s from the release to the hit */
  hit: number | null;
  why: string;
  /** how he left the first flight, if he did */
  left: string | null;
  end: Spot;
  aborts: string;
}
/** One try. `at`: the moment of his press from the release (s); null: he only stands there. */
function attempt(seed: number, at: number | null, spread: number): Try {
  const rng = new Rng(seed);
  const tread = 17 + (seed % 6);
  const r = rng.range(LINE[0], LINE[1]);
  const moment = at === null ? null : at + rng.range(-1, 1) * spread;

  // SHE KNOWS HIM FROM BELOW, as she does whenever he has climbed here: only then does she hold her post. Alerted first when he
  // already stands within 2 m of her height and 7 m of her, she backs away and never draws. So: alerted while he is at the foot, then
  // he is put on his tread. Held at her post and off her bow until the try begins.
  const id = idOf(seed);
  const w = arena([archerAt('lower', id)], onGround(flat(footHeading(r), r)), { level: L, player: 'real' });
  const a = w.archers[0];
  for (let k = 0; k < 6; k++) go(w, 0);
  const post = { ...a.pos };
  const wait = (): void => {
    setCooldown(a, 1);
    a.pos = { ...post };
    a.vel = { x: 0, y: 0, z: 0 };
    go(w, yawToward(w.player.pos, a.pos));
  };
  w.alertAll();
  for (let k = 0; k < steps(2) && !a.debug().perched; k++) wait();
  expect(a.debug().perched, `seed ${seed}: she holds her post`).toBe(true);
  const spot = flat(TREADS[tread - 1].a, r);
  Object.assign(w.player.pos, placeAt(spot, Y + TREADS[tread - 1].top + 0.65));
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  for (let k = 0; k < steps(0.5); k++) wait();
  expect(name(spotOf(w.player.pos)), `seed ${seed}: settled`).toBe(`tread ${tread}`);
  expect(distXZ(w.player.pos, spot), `seed ${seed}: settled where he was put`).toBeLessThan(0.1);
  expect(w.player.view().grounded, `seed ${seed}: on his feet`).toBe(true);

  const fresh = reader(w);
  setCooldown(a, 0);
  w.alertAll();
  let plan: number | null = null; // the step of his press
  let pressed: number | null = null;
  let way: Roll['way'] | null = null;
  let drawing = false;
  let loosed: number | null = null;
  let hit: number | null = null;
  let left: string | null = null;
  for (let k = 0; loosed === null ? k < steps(NO_SHOT) : k <= loosed + steps(AFTER); k++) {
    if (plan === k && hit === null) {
      const roll = rollFrom(w.player.pos);
      way = roll.way;
      pressed = k;
      go(w, roll.yaw, ['forward'], ['dodge']);
    } else go(w, yawToward(w.player.pos, a.pos));
    for (const { type, p: e } of fresh()) {
      if (type === 'enemyTelegraph' && e.enemyId === id && e.kind === 'shoot') {
        // (each draw is answered anew: a roll that made her call one off is no answer to the next)
        drawing = true;
        pressed = null;
        way = null;
        if (moment !== null) plan = k + steps(ARCHER.drawTelegraph) + steps(moment);
      } else if (type === 'throw' && e.ownerId === id && e.kind === 'arrow') {
        drawing = false;
        loosed = k;
      } else if (type === 'hit' && e.attackerId === id && e.targetId === w.player.id && e.kind === 'enemyArrow') hit ??= k;
    }
    if (drawing && a.debug().shot !== 'draw') {
      // (she lowers the bow without an arrow, and he sees it)
      drawing = false;
      plan = null;
    }
    const now = spotOf(w.player.pos);
    if (left === null && now.where !== 'first') left = name(now);
  }
  let why = '';
  if (hit !== null) {
    if (pressed === null) why = 'no roll begun';
    else {
      const t = (hit - pressed) * FIXED_DT;
      why = `${f2(t)} s after the press: the protection ${t < MOVE.dodgeIFrameStart ? 'had not begun' : t > MOVE.dodgeIFrameEnd ? 'was over' : 'SHOULD HAVE HELD'}`;
    }
  }
  return {
    seed, tread, r, way, why, left,
    shot: loosed !== null,
    press: pressed === null || loosed === null ? null : (pressed - loosed) * FIXED_DT,
    hit: hit === null || loosed === null ? null : (hit - loosed) * FIXED_DT,
    end: spotOf(w.player.pos),
    aborts: abortsOf([a]),
  };
}
const dodged = (t: Try): boolean => t.shot && t.hit === null && t.left === null;

/** One seed after another until `want` of them had an arrow, `most` seeds at most. */
function collect(first: number, want: number, most: number, at: number | null, spread: number): { shot: Try[]; none: Try[] } {
  const shot: Try[] = [];
  const none: Try[] = [];
  for (let seed = first; seed < first + most && shot.length < want; seed++) {
    const t = attempt(seed, at, spread);
    (t.shot ? shot : none).push(t);
  }
  return { shot, none };
}

const EACH = 10;
let found: number | null = null;
/** The search, run once whichever of the tests asks first: the moment with the fewest hits; among equals the one whose neighbours
 *  within the spread are hit least (he does not press to the step). A moment that leaves her without an arrow is none to measure at. */
function bestMoment(): number {
  if (found !== null) return found;
  const rows = MOMENTS.map((at) => {
    const { shot, none } = collect(100, EACH, 3 * EACH, at, 0);
    const hits = shot.filter((t) => t.hit !== null);
    say(
      `2 search, press ${f2(at)} s from the release: hit ${hits.length} of ${shot.length}, dodged on the stair ${shot.filter(dodged).length}; no shot ${none.length}` +
        `${hits.length ? `; ${hits.map((t) => `tread ${t.tread} ${t.way ?? 'no roll'}: ${t.why}`).join('; ')}` : ''}`,
    );
    return { at, hits: hits.length, missing: EACH - shot.length };
  });
  const reach = Math.round(SPREAD / 0.05);
  const near = (k: number): number => {
    let sum = 0;
    // (beyond the ends nothing was measured: counted as hit)
    for (let j = k - reach; j <= k + reach; j++) sum += rows[j] ? rows[j].hits + rows[j].missing : EACH;
    return sum;
  };
  const order = rows.map((q, k) => ({ ...q, near: near(k) })).sort((p, q) => p.missing - q.missing || p.hits - q.hits || p.near - q.near || p.at - q.at);
  found = order[0].at;
  say(`2 search: the best moment is ${f2(found)} s from the release (hit ${order[0].hits} of ${EACH - order[0].missing})`);
  return found;
}

describe('the lower archer and a player on the first flight of the stair', () => {
  it('1: he runs up without stopping: hit on the first flight in at most 3 of 20 climbs, and up in all', SLOW, () => {
    const all = climbs('lower archer', ['lower']);
    expect(all.filter((c) => !c.up).map((c) => `${c.setup}: last at ${name(c.end)}`)).toEqual([]);
    expect(all.filter((c) => c.hits.some((h) => h.at.where === 'first')).length).toBeLessThanOrEqual(3);
  });

  it('1: the same with the upper archer in place too (printed only)', SLOW, () => {
    climbs('both archers', ['lower', 'upper']);
  });

  it('1b: he answers 4 warnings in 5 with a roll: hit by an arrow on the landing in at most 6 of 20 climbs', SLOW, () => {
    expect(answeredClimbs().filter(hitOnLanding).length).toBeLessThanOrEqual(6);
  });

  it('2: the search for the moment of the press (printed only)', SLOW, () => {
    bestMoment();
  });

  it('2: standing on treads 17 to 22, he dodges her arrow on the stair in at least 14 of 20', SLOW, () => {
    const at = bestMoment();
    const { shot, none } = collect(200, 20, 120, at, SPREAD);
    for (const t of none) say(`2 seed ${t.seed}, tread ${t.tread}, radius ${f2(t.r)}: no shot within ${NO_SHOT} s (draws called off: ${t.aborts}), ended at ${name(t.end)}`);
    for (const t of shot)
      say(
        `2 seed ${t.seed}, tread ${t.tread}, radius ${f2(t.r)}: ${t.press === null ? 'never pressed' : `press ${f2(t.press)} s from the release, ${t.way}`}; ` +
          `${t.hit === null ? 'not hit' : `HIT ${f2(t.hit)} s after the release, ${t.why}`}; ended at ${name(t.end)}${t.left ? `, left the flight: ${t.left}` : ''}; ${dodged(t) ? 'dodged' : 'NOT dodged'}`,
      );
    const good = shot.filter(dodged).length;
    say(`2 a press at ${f2(at)} ± ${f2(SPREAD)} s: dodged ${good} of ${shot.length}, hit ${shot.filter((t) => t.hit !== null).length}, left the flight ${shot.filter((t) => t.left !== null).length}; no shot in ${none.length} more`);

    // the same men without any roll
    const still = shot.map((t) => attempt(t.seed, null, 0));
    say(
      `2 without a roll: hit ${still.filter((t) => t.hit !== null).length} of ${still.filter((t) => t.shot).length} with an arrow; ` +
        still.map((t) => `seed ${t.seed} tread ${t.tread} ${!t.shot ? 'no shot' : t.hit === null ? 'not hit' : 'hit'}`).join(', '),
    );
    expect(shot.length, 'tries with an arrow').toBe(20);
    expect(good).toBeGreaterThanOrEqual(14);
  });
});
