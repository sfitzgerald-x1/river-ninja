// THE LEFT PATH's TWO RED SENTRIES IN THEIR BOXES, PLAYED (summerWood.ts `quiet`: 2050 and 2052, each with an `EnemySpawn.guardBox` he never
// leaves). The Mechanics Lead allows the boxes, because a red can throw at who stands outside, on two conditions, and they are measured here with
// the real player and the real enemies on the level of seed 1. Every printed line starts with `GUARDS`.
//   JUDGED: THE DANCER (he strikes from just outside the box and steps back) against the same player inside it; THE THROWER (a minute of shurikens
//   from outside: does the sentry die without an answer?).
//   PRINTED ONLY: the control (a sentry who cannot throw), and the whole left path with the boxes in and taken out.
// The player who fights is the Hunt Bench's frozen one (phantom/stretchPlayersV2.testkit.ts), imported as he is. HE NEVER THROWS at a red: his three
// shurikens stay in his hand. A run in which nobody is hurt for 60 s is STUCK: counted apart, never as a win or a loss.
// The rows of twenty with JOURNEY_LONG=1; without it two runs a row, printed and not judged, so that the file proves itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, moveDirWorld, type Actor, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import type { BenchEvent, BotSense } from '../../mechanics/combat/bench';
import { GameEye, senseFor, viewOf } from '../../mechanics/combat/fighter';
import { lagFrames } from '../../mechanics/phantom/standardPlayers.copy.testkit';
import { stretchPlayerV2 } from '../../mechanics/phantom/stretchPlayersV2.testkit';
import { denseDepth } from '../../mechanics/shared/growth';
import { COMBAT, MOVE, NINJA } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { longForm } from './mode';
import { LEFT_PATH, SUMMER_WOOD, summerSwitches } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type XZ = readonly [number, number];
const T = 3_600_000;
const LONG = longForm();
const N = LONG ? 20 : 2;
const Q = SUMMER_WOOD.quiet;
const FOUR: readonly number[] = [Q.first.id, Q.archer.id, Q.second.id, Q.white.id];
const SENTRIES = [[Q.first.id, 'the first sentry'], [Q.second.id, 'the second sentry']] as const;
/** m outside the box's edge, the dancer's three rows */
const ROWS = [0.6, 1.2, 2] as const;

const four = Q as { on: boolean };
const AMMO = COMBAT as unknown as { shurikenMax: number };
/** how many of a group may throw at once. THE CONTROL's SWITCH: neither the class nor its spawn has one for a red without shurikens, but every throw
 *  of a red, the answer from his box too, needs one of these from his squad: with none to give he never throws, and is otherwise the same man */
const THROWS = NINJA as unknown as { throwTokens: number };
const were = { four: four.on, ammo: AMMO.shurikenMax, throws: THROWS.throwTokens };
let back = (): void => undefined;
let BOXED: Level;
let OPEN: Level;
beforeAll(() => {
  back = summerSwitches(true);
  four.on = true;
  BOXED = buildJourney(1);
  // (the boxes come out of the built level's two spawns, never out of the config)
  OPEN = structuredClone(BOXED);
  for (const [id] of SENTRIES) delete spawnOf(OPEN, id).guardBox;
  AMMO.shurikenMax = 3;
}, T);
afterAll(() => { back(); four.on = were.four; AMMO.shurikenMax = were.ammo; THROWS.throwTokens = were.throws; });

const spawnOf = (l: Level, id: number): EnemySpawn => {
  const e = l.spawns.enemies.find((q) => q.id === id);
  if (!e) throw new Error(`no enemy ${id} on the level`);
  return e;
};
const boxOf = (id: number): Box3 => {
  const b = spawnOf(BOXED, id).guardBox;
  if (!b) throw new Error(`${id} has no guardBox`);
  return b;
};
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** m from a box's edge, seen from outside (0: inside) */
const outBy = (p: { x: number; z: number }, b: Box3) => Math.hypot(Math.max(b.min.x - p.x, p.x - b.max.x, 0), Math.max(b.min.z - p.z, p.z - b.max.z, 0));
const med = (a: readonly number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const num = (x: number, digits = 1) => (Number.isFinite(x) ? x.toFixed(digits) : 'none');
/** vitest's worker must answer its master now and then */
const breathe = () => new Promise((done) => setTimeout(done, 0));

/** The real player at `at`, those of `ids` at their posts. */
function world(from: Level, ids: readonly number[], at: Vec3, yaw: number, hearts: number) {
  const l = structuredClone(from);
  l.spawns.player = { ...at };
  l.spawns.playerYaw = yaw;
  const sim = new Sim(l, { activation: true });
  const player = components.createPlayer(sim, l) as unknown as Actor & B;
  player.health.max = player.health.hp = hearts;
  player.health.heal = () => {}; // (no heart comes back by waiting)
  components.spawnSome(sim, l, l.spawns.enemies.filter((e) => ids.includes(e.id)));
  const foes = (sim.actors as Actor[]).filter((a) => a.id !== player.id && ids.includes(a.id));
  if (foes.length !== ids.length) throw new Error(`${foes.length} enemies are in, not ${ids.length}`);
  if (player.hud().shuriken !== 3) throw new Error(`he has ${player.hud().shuriken} shurikens, not 3`);
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => void log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const by = (id: number): Actor & B => foes.find((a) => a.id === id)!;
  const step = (i: InputState) => { sim.step(i, FIXED_DT); };
  const wake = (id: number) => by(id).notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
  return { l, sim, player, foes, log, by, step, wake };
}

// ---------------------------------------------------------------------------------------------------------------- where a run begins
function standable(ph: PhysicsWorld, p: Vec3): boolean {
  const r = BODY_SIZE.player.radius;
  return ph.terrain.normal(p.x, p.z).y >= Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180) && !ph.waterAt(p.x, p.z) && ph.isFree(box3(p.x - r, p.y + 0.45, p.z - r, p.x + r, p.y + BODY_SIZE.player.height, p.z + r));
}
const chest = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 1.1, z: p.z });
/** Of the places [x, z] those he can stand on with a clear line to one of `to`. Off the slow growth if there are any (in it he is slow and
 *  hidden: that would be another question); `bare` says whether there were. */
function places(all: readonly XZ[], to: readonly Vec3[]): { at: Vec3[]; bare: boolean } {
  const ph = new PhysicsWorld(BOXED);
  const ok = all.map(([x, z]) => ({ x, y: ph.terrainHeight(x, z), z })).filter((p) => standable(ph, p) && to.some((q) => ph.lineOfSight(chest(p), chest(q))));
  const bare = ok.filter((p) => denseDepth({ level: BOXED, physics: ph }, p) <= 0);
  if (!ok.length) throw new Error('no place to begin the run');
  return { at: bare.length ? bare : ok, bare: bare.length > 0 };
}
const said = (p: { at: Vec3[]; bare: boolean }) => `${p.at.length} places to begin${p.bare ? '' : ', ALL IN THE SLOW GROWTH'}`;
const roundOf = (id: number): Vec3[] => spawnOf(BOXED, id).patrol ?? [spawnOf(BOXED, id).pos];
/** every half metre along the box's four sides, `d` m outside them */
function ringOf(b: Box3, d: number): XZ[] {
  const out: XZ[] = [];
  for (let x = b.min.x; x <= b.max.x; x += 0.5) out.push([x, b.min.z - d], [x, b.max.z + d]);
  for (let z = b.min.z; z <= b.max.z; z += 0.5) out.push([b.min.x - d, z], [b.max.x + d, z]);
  return out;
}
/** every half metre of the ground within `r` m of `p` */
function groundAround(p: Vec3, r: number): XZ[] {
  const out: XZ[] = [];
  for (let i = -r; i <= r; i += 0.5) for (let j = -r; j <= r; j += 0.5) if (Math.hypot(i, j) <= r) out.push([p.x + i, p.z + j]);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- the dancer
/** he need not stand to the centimetre: nearer than his distance by more than this is too near, m */
const SLACK = 0.1;
/** how far one roll carries him, m (its speed falls evenly) */
const ROLL = (MOVE.dodgeTime * (MOVE.dodgeSpeedStart + MOVE.dodgeSpeedEnd)) / 2;
/** a stroke of his own is under way */
const STROKE = new Set(['swipe', 'airSwipe', 'heavyAttack', 'launcher', 'lunge', 'backSlash', 'wideSlash', 'sprintAttack', 'slideAttack', 'chargeSpin', 'finisher', 'assassinate']);

/** THE WRAP. The frozen player decides on every step as always, and here it is only asked where that decision would put him:
 *   - the next step (at a run, and as many frames on as his hands lag behind his eyes, or he would always be a pace too near) leaves him `row` m or
 *     more outside the edge: his decision stands, be it a blow, a step or a roll;
 *   - it would not, and a stroke of his is under way: the stroke is left alone, with whatever ground its lunge takes, but no NEW one is begun from in
 *     there (his combo would carry him into the box, and he would be the player of the other row);
 *   - it would not, and he is not striking: he steps back along the line away from the sentry, his face to him. The same if the lunge has left him too
 *     near and he only stands there;
 *   - a roll of his that would end or pass too near goes back along that line instead, at the same moment: he answers the same warnings. */
function dance(i: InputState | null, s: BotSense, sentry: Actor, box: Box3, row: number, lag: number): InputState | null {
  const me = s.me.pos;
  const roll = !!i?.pressed.dodge;
  const dir = i ? moveDirWorld(i) : { x: 0, y: 0, z: 0 };
  const l = Math.hypot(dir.x, dir.z);
  const go = l < 1e-6 ? 0 : (roll ? ROLL : MOVE.runSpeed * FIXED_DT * (lag + 1)) / l;
  const near = Math.min(...(roll ? [0.25, 0.5, 0.75, 1] : [1]).map((t) => outBy({ x: me.x + dir.x * go * t, z: me.z + dir.z * go * t }, box)));
  if (near >= row - SLACK) return i;
  const at = s.chest({ pos: sentry.pos });
  if (roll) return s.aim(at, ['back'], ['dodge']);
  if (STROKE.has(s.me.anim)) return i && { ...i, down: { ...i.down, attack: false, heavy: false }, pressed: { ...i.pressed, attack: false, heavy: false } };
  return s.aim(at, ['back']);
}

interface Fight { end: 'won' | 'died' | 'stuck'; lost: number; secs: number; throws: number; landed: number; silent: number; from: number[] }
/** One sentry, awake as it begins, against the decent player. `row`: the dancer's distance; null: he fights as he always does */
function duel(id: number, seed: number, at: Vec3, row: number | null): Fight {
  const post = spawnOf(BOXED, id).pos;
  const box = boxOf(id);
  const yaw = Math.atan2(post.x - at.x, post.z - at.z);
  const w = world(BOXED, [id], at, yaw, 4);
  const { sim, player, log } = w;
  const one = w.by(id);
  const eye = new GameEye(sim.physics, player, yaw);
  const him = stretchPlayerV2('decent', { eye, seed, physics: sim.physics, view: viewOf([one]) });
  const lag = lagFrames(seed);
  const queue: (InputState | null)[] = [];
  w.step(eye.see(null));
  w.wake(id);
  let [seen, moved] = [0, sim.time];
  const over = (end: Fight['end']): Fight => {
    const all = (type: string, ok: (p: B) => boolean) => log.filter((e) => e.type === type && ok(e.p));
    return {
      end, secs: sim.time,
      lost: all('playerDamaged', () => true).reduce((a, e) => a + (e.p.amount as number), 0),
      throws: all('throw', (p) => p.ownerId === id).length,
      landed: all('hit', (p) => p.attackerId === id && p.kind === 'enemyShuriken' && p.damage > 0).length,
      silent: all('assassinate', (p) => p.targetId === id).length,
      from: all('swipe', (p) => p.ownerId === player.id).map((e) => outBy(e.p.pos as Vec3, box)),
    };
  };
  for (;;) {
    const events = log.slice(seen);
    seen = log.length;
    if (events.some((e) => e.type === 'hit' && (e.p.damage as number) > 0)) moved = sim.time;
    if (!player.alive()) return over('died');
    if (one.hp() <= 0) return over('won');
    if (sim.time - moved > 60 || sim.time > 300) return over('stuck');
    const s = senseFor(sim, player, [one], events);
    const his = him.decide(s);
    queue.push(row === null ? his : dance(his, s, one, box, row, lag));
    w.step(eye.see(queue.length > lag ? queue.shift()! : null));
  }
}
async function fights(id: number, row: number | null): Promise<{ rs: Fight[]; from: string }> {
  const box = boxOf(id);
  const post = spawnOf(BOXED, id).pos;
  const inside = groundAround(post, 12).filter(([x, z]) => Math.min(x - box.min.x, box.max.x - x, z - box.min.z, box.max.z - z) >= 0.5 && Math.hypot(x - post.x, z - post.z) >= 3);
  const from = places(row === null ? inside : ringOf(box, row + 0.2), roundOf(id));
  const rs: Fight[] = [];
  for (let seed = 1; seed <= N; seed++) {
    rs.push(duel(id, seed, new Rng(0x6b31 + seed * 131).pick(from.at), row));
    await breathe();
  }
  return { rs, from: said(from) };
}
const row = (rs: readonly Fight[]) => {
  const n = (e: Fight['end']) => rs.filter((r) => r.end === e).length;
  const fought = rs.filter((r) => r.end !== 'stuck');
  const lost = med(fought.map((r) => r.lost));
  const sum = (f: (r: Fight) => number) => rs.reduce((t, r) => t + f(r), 0);
  return {
    won: n('won'), decided: fought.length, lost,
    text: `won ${n('won')} / died ${n('died')} / stuck ${n('stuck')} of ${rs.length}; hearts lost at the median ${num(lost)}; the sentry threw ${sum((r) => r.throws)} (landed ${sum((r) => r.landed)}); seconds at the median ${num(med(fought.map((r) => r.secs)), 0)}; `
      + `his strokes began ${num(med(rs.flatMap((r) => r.from)))} m outside the edge at the median${sum((r) => r.silent) ? `; ${sum((r) => r.silent)} silent kills, the sentry having let him go` : ''}`,
  };
};

describe('THE DANCER: he strikes from just outside the box and steps back, 4 hearts', () => {
  for (const [id, what] of SENTRIES) it(`${what}, ${id}`, async () => {
    const base = await fights(id, null);
    const inside = row(base.rs);
    console.log(`GUARDS ${what} ${id}, the comparison, the same player INSIDE the box: ${inside.text}; ${base.from}`);
    const bad: string[] = [];
    for (const d of ROWS) {
      const { rs, from } = await fights(id, d);
      const r = row(rs);
      console.log(`GUARDS ${what} ${id}, the dancer ${d.toFixed(1)} m outside, ${LONG ? 'judged' : 'printed only'}: ${r.text}; ${from} (asked: at most ${inside.won} won, at least ${num(inside.lost)} hearts lost); within the sentry's own reach, and the dancer never throws: his three stars stay in his hand`);
      if (!r.decided) console.log(`GUARDS ${what} ${id}, the dancer ${d.toFixed(1)} m outside: EVERY fight was stuck; he wins nothing out there, and there are no hearts to compare`);
      if (r.won > inside.won) bad.push(`${d} m outside he wins ${r.won}, inside ${inside.won}`);
      if (r.decided && !(r.lost >= inside.lost)) bad.push(`${d} m outside he loses ${r.lost} hearts at the median, inside ${inside.lost}`);
      // THE CONTROL: the same fights against a sentry who cannot throw. If the row can see an advantage at all, it sees this one
      THROWS.throwTokens = 0;
      let mute: ReturnType<typeof row>;
      try {
        const c = await fights(id, d);
        mute = row(c.rs);
        expect(c.rs.reduce((t, q) => t + q.throws, 0), 'the control never throws').toBe(0);
      } finally {
        THROWS.throwTokens = were.throws;
      }
      const verdict = mute.won > r.won ? 'he wins more often: the row sees it' : mute.won === r.won && mute.lost < r.lost ? 'he wins as often and loses fewer hearts: the row sees it' : 'NO ADVANTAGE SEEN';
      console.log(`GUARDS ${what} ${id}, THE CONTROL ${d.toFixed(1)} m outside, a sentry who cannot throw (no throw token), printed only: ${mute.text}; ${verdict}`);
    }
    expect(base.rs.length).toBe(N);
    if (!LONG) return;
    expect(inside.decided, 'fights decided inside the box, or there is nothing to compare with').toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- out of both blades' reach
describe('3.5 m OUTSIDE THE BOX, where neither blade reaches: does the sentry answer at all?', () => {
  // (the Mechanics Lead, 2026-12-23: who can stand there for a minute without a throw or a step toward him has found a place to rest beside an enemy.
  //  The dancer's three rows are all within the sentry's reach, 2.98 m, and so flatter him)
  for (const [id, what] of SENTRIES) it(`${what}, ${id}`, async () => {
    const box = boxOf(id);
    const from = places(ringOf(box, 3.5), roundOf(id));
    let [threw, stepped, calm] = [0, 0, 0];
    const none: string[] = [];
    const nearest: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const at = new Rng(0x4a7d + seed * 131).pick(from.at);
      const post = spawnOf(BOXED, id).pos;
      const w = world(BOXED, [id], at, Math.atan2(post.x - at.x, post.z - at.z), 99);
      const one = w.by(id);
      w.step(emptyInput());
      w.wake(id);
      const start = far(one.pos, w.player.pos);
      let near = start;
      while (w.sim.time < 60) {
        w.step(emptyInput());
        near = Math.min(near, far(one.pos, w.player.pos));
      }
      const t = w.log.some((e) => e.type === 'throw' && e.p.ownerId === id);
      const s = start - near > 0.5;
      if (t) threw++;
      if (s) stepped++;
      if (!t && !s) none.push(`#${seed}, he at (${at.x.toFixed(1)}, ${at.z.toFixed(1)}), the sentry at the end at (${one.pos.x.toFixed(1)}, ${one.pos.z.toFixed(1)})`);
      if (one.awareness() === 'unaware') calm++;
      nearest.push(near);
      await breathe();
    }
    console.log(`GUARDS ${what} ${id}, he stands 3.5 m outside for a minute and does nothing, the sentry awake as it begins: a throw in ${threw} of ${N}, a step toward him in ${stepped}, NEITHER in ${none.length} (asked: at most 1 of 20)${none.length ? `: ${none.join('; ')}` : ''}; `
      + `the nearest at the median ${num(med(nearest))} m; at the end the sentry has let him go in ${calm}; ${said(from)}`);
    if (LONG) expect(none.length).toBeLessThanOrEqual(1);
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- the thrower
/** m outside the edge at least: out of the sentry's blade (2.98 m from its edge), so that a throw is the only answer he has */
const CLEAR = 3;
describe('THE THROWER: a minute of shurikens from outside the box', () => {
  for (const [id, what] of SENTRIES) it(`${what}, ${id}`, async () => {
    const post = spawnOf(BOXED, id).pos;
    const box = boxOf(id);
    const from = places(groundAround(post, 14).filter(([x, z]) => Math.hypot(x - post.x, z - post.z) >= 8 && outBy({ x, z }, box) >= CLEAR), [post]);
    let [struck, dead, begun, throws, landed] = [0, 0, 0, 0, 0];
    const mute: string[] = [];
    const [answers, off, lived]: [number[], number[], number[]] = [[], [], []];
    for (let seed = 1; seed <= N; seed++) {
      const rng = new Rng(0x51d3 + seed * 977);
      const at = rng.pick(from.at);
      // (99 hearts: he stands there for his minute whatever comes back. The sentry is on his round and has noticed nobody: the first shuriken is the thrower's)
      const w = world(BOXED, [id], at, Math.atan2(post.x - at.x, post.z - at.z), 99);
      const eye = new GameEye(w.sim.physics, w.player, w.l.spawns.playerYaw);
      const one = w.by(id);
      let [next, seen, first, answer] = [0.5 + rng.range(0, 1), 0, -1, -1];
      while (w.sim.time < 60 && one.hp() > 0 && w.player.alive()) {
        const s = senseFor(w.sim, w.player, [one], w.log.slice(seen));
        seen = w.log.length;
        const mark = s.enemies[0];
        if (s.ammo <= 0) w.player.combat.refill(); // (refilled as he throws: the bell's own refill, without its hearts)
        const go = !!mark && s.t >= next && s.ammo > 0 && w.sim.physics.lineOfSight(s.chest(s.me), s.chest(mark));
        if (go) {
          next = s.t + COMBAT.throwCooldown + rng.range(0.02, 0.2);
          off.push(s.dist(mark));
        }
        const n = w.log.length;
        w.step(eye.see(mark ? s.aim(s.chest(mark), [], go ? ['throw'] : []) : null));
        for (const e of w.log.slice(n)) {
          if (first < 0 && e.type === 'hit' && e.p.targetId === id && (e.p.damage as number) > 0) first = e.time;
          if (answer < 0 && e.type === 'throw' && e.p.ownerId === id) answer = e.time;
        }
      }
      const fell = one.hp() <= 0;
      if (first >= 0) struck++;
      if (fell) { dead++; lived.push(w.sim.time - first); }
      if (first >= 0 && answer >= 0) answers.push(answer - first);
      if (fell && answer < 0) mute.push(`#${seed} from (${at.x.toFixed(1)}, ${at.z.toFixed(1)}), ${(w.sim.time - first).toFixed(1)} s after the first hit`);
      if (fell && answer < 0 && w.log.some((e) => e.type === 'enemyTelegraph' && e.p.enemyId === id && e.p.kind === 'throw')) begun++;
      throws += w.log.filter((e) => e.type === 'throw' && e.p.ownerId === id).length;
      landed += w.log.filter((e) => e.type === 'hit' && e.p.attackerId === id && e.p.kind === 'enemyShuriken' && (e.p.damage as number) > 0).length;
      await breathe();
    }
    console.log(`GUARDS ${what} ${id}, the thrower 8 to 14 m from his post, ${CLEAR} m or more outside the box, ${LONG ? 'judged' : 'printed only'}: struck in ${struck} of ${N}, dead in ${dead} (${num(med(lived))} s after the first hit at the median); `
      + `DEAD WITHOUT ONE THROW in ${mute.length} (asked: at most 2 of 20)${mute.length ? `: ${mute.join('; ')}; in ${begun} of them he had begun one` : ''}; the sentry threw ${throws} (landed ${landed}); `
      + `his first answer ${num(med(answers))} s after the first hit at the median, the latest ${num(answers.length ? Math.max(...answers) : NaN)} s; thrown at him from ${num(off.length ? Math.min(...off) : NaN)} to ${num(off.length ? Math.max(...off) : NaN)} m; ${said(from)}`);
    if (!LONG) return;
    // (a thrower who does not hit him proves nothing about the answer)
    expect(struck, 'runs in which he is struck at all').toBeGreaterThan(N / 2);
    expect(mute.length).toBeLessThanOrEqual(2);
  }, T);
});

// ---------------------------------------------------------------------------------------------------------------- the whole path, boxes in and out
/** A line of his own: the left path, begun up to six points on, and in the wood swinging up to 0.9 m to either side of its middle. Not on the
 *  footbridge and the stones: they are too narrow for it, and the swing grows and dies away over eight points */
function lineOf(rng: Rng): XZ[] {
  const wood = LEFT_PATH.map(([x, z], k) => (x > 0 && z > 4 && z < 64 ? k : -1)).filter((k) => k >= 0);
  const [k0, k1] = [wood[0], wood[wood.length - 1]];
  const [wide, long, phase] = [rng.range(0.3, 0.9), rng.range(18, 40), rng.range(0, 2 * Math.PI)];
  const pts = LEFT_PATH.map(([x, z], k): XZ => {
    if (k <= k0 || k >= k1) return [x, z];
    const [a, b] = [LEFT_PATH[k - 1], LEFT_PATH[k + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const by = wide * Math.sin((2 * Math.PI * k) / long + phase) * Math.min(1, (k - k0) / 8, (k1 - k) / 8);
    return [x + ((b[1] - a[1]) / l) * by, z - ((b[0] - a[0]) / l) * by];
  });
  return pts.slice(rng.int(0, 6));
}
/** a blow, a throw or an arrow of his is under way */
const ATTACKS = new Set(['windup', 'attack', 'throw', 'bowDraw', 'bowRelease', 'portal', 'leapStrike']);

/** The four together against a man who holds forward along his line and strikes nobody. */
function pass(from: Level, sprint: boolean, seed: number) {
  const rng = new Rng(0x7a05 + seed * 131);
  const pts = lineOf(rng);
  const ph = new PhysicsWorld(from);
  const [[x, z], [x1, z1]] = pts;
  // (99 hearts: each pass runs to its end, or the ones who die early would have fewer behind them)
  const w = world(from, FOUR, { x, y: ph.groundHeight(x, z, 30).y, z }, Math.atan2(x1 - x, z1 - z), 99);
  const { player, foes } = w;
  for (let k = 0; k < (seed - 1) * 23; k++) w.step(emptyInput()); // (each pass finds the sentries elsewhere on their rounds)
  const awake = { most: 0, who: '' };
  const coming = { most: 0, who: '' };
  const were1s = new Map<number, number[]>(foes.map((a) => [a.id, []]));
  const second = Math.round(1 / FIXED_DT);
  const look = () => {
    const up = foes.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware');
    const after = foes.filter((a) => {
      const was = were1s.get(a.id)!;
      const d = far(a.pos, player.pos);
      was.push(d);
      const before = was.length > second ? was.shift()! : Infinity;
      if (a.hp() <= 0 || a.awareness() !== 'alert') return false;
      const v = a.view();
      return (Number.isFinite(before) && d < before - 0.01) || v.telegraph !== undefined || ATTACKS.has(v.anim);
    });
    if (up.length > awake.most) [awake.most, awake.who] = [up.length, up.map((a) => `${a.id} ${a.awareness()}`).join(' + ')];
    if (after.length > coming.most) [coming.most, coming.who] = [after.length, after.map((a) => a.id).join(' + ')];
  };
  let [i, still, n] = [1, 0, 0];
  let mark = { x: player.pos.x, z: player.pos.z };
  for (; i < pts.length && n * FIXED_DT < 90 && player.alive(); n++) {
    const [dx, dz] = [pts[i][0] - player.pos.x, pts[i][1] - player.pos.z];
    if (Math.hypot(dx, dz) < 1.6) { i++; n--; continue; }
    if (far(player.pos, mark) > 0.6) [mark, still] = [{ x: player.pos.x, z: player.pos.z }, 0];
    else still++;
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (sprint) { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
    if (still > 20) { // (held up by a trunk he steps round it and jumps)
      inp.move = { x: still % 240 < 120 ? 0.8 : -0.8, y: 0.6 };
      if (still % 60 === 30) inp.pressed.jump = inp.down.jump = true;
    }
    w.step(inp);
    look();
  }
  return { there: i >= pts.length, secs: n * FIXED_DT, awake, coming, lost: w.log.filter((e) => e.type === 'playerDamaged').reduce((t, e) => t + (e.p.amount as number), 0) };
}

describe('the four together along the whole left path (printed only)', () => {
  for (const sprint of [false, true]) it(sprint ? 'at a sprint' : 'at a run', async () => {
    for (const [what, l] of [['the boxes IN', BOXED], ['the boxes TAKEN OUT', OPEN]] as const) {
      const xs: ReturnType<typeof pass>[] = [];
      for (let seed = 1; seed <= N; seed++) {
        xs.push(pass(l, sprint, seed));
        await breathe();
      }
      const say = (of: 'awake' | 'coming') => {
        const top = xs.reduce((a, b) => (b[of].most > a[of].most ? b : a))[of];
        return `${xs.map((x) => x[of].most).join(' ')} (median ${num(med(xs.map((x) => x[of].most)))}, most ${top.most}: ${top.who || 'nobody'})`;
      };
      console.log(`GUARDS the left path at a ${sprint ? 'sprint' : 'run'}, ${what}, printed only: there ${xs.filter((x) => x.there).length} of ${N}, ${num(med(xs.map((x) => x.secs)))} s; awake at once, per pass: ${say('awake')}; `
        + `coming for him at once (alert, and nearer to him than a second before, or striking, or throwing or shooting at him), per pass: ${say('coming')}; hearts lost at the median ${num(med(xs.map((x) => x.lost)))}`);
      expect(xs.length).toBe(N);
    }
  }, T);
});
