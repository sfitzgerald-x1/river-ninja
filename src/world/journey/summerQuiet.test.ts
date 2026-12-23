// THE LEFT PATH's FOUR (summerWood.ts `quiet`; the Mechanics Lead's conditions, 2026-12-22): each a group of his own, apart, off the
// growth, out of reach of the right path; the stones and the footbridge are quiet; and the white ninja never strikes a man on the stones.
import type { BenchEvent } from '../../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf, type EyeView } from '../../mechanics/combat/fighter';
import { ARCHER_AI } from '../../mechanics/archer/archer';
import { PHANTOM_AI } from '../../mechanics/phantom/phantom';
import { lagFrames } from '../../mechanics/phantom/standardPlayers.copy.testkit';
import { stretchPlayerV2 } from '../../mechanics/phantom/stretchPlayersV2.testkit';
import { ARCHER, NINJA } from '../../mechanics/shared/tuning';
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { CROUCH_HEIGHT, FIXED_DT, moveDirWorld } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { denseDepth, denseTouched } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN } from './summerTown';
import { LEFT_PATH, SUMMER_WOOD, summerSwitches } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** THE ARCHERS' BORDER: do archers keep to their own ground (`EnemySpawn.guardBox`) yet? The rows that play with archer 2051 awake were measured with it.
 *  Set it true, here and in summerLure.test.ts, when archers read `guardBox` */
const ARCHERS_KEEP_THEIR_BOX: boolean = false;
const Q = SUMMER_WOOD.quiet;
const FOUR = [Q.first.id, Q.archer.id, Q.second.id, Q.white.id];
const OUT = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
/** where the stones begin, and his first step ashore behind them */
const onStones = (p: Vec3) => p.x < -21.5 && p.x > -43.5 && p.z > 71 && p.z < 100;
const along = (a: readonly (readonly number[])[], n = 12) => a.slice(1).flatMap((b, k) => Array.from({ length: n + 1 }, (_, i) => [a[k][0] + ((b[0] - a[k][0]) * i) / n, a[k][1] + ((b[1] - a[k][1]) * i) / n]));

const undo: (() => void)[] = [];
const four = Q as { on: boolean };
const fourWas = four.on;
afterEach(() => { while (undo.length) undo.pop()!(); four.on = fourWas; });
function build(seed: number): Level {
  undo.push(summerSwitches(true));
  four.on = true;
  return buildJourney(seed);
}

/** how many of THE FOUR are awake at once (as `up` below: anything but unaware), who, and how many of them were `alert`; who was awake
 *  as he set foot on the stones; and how many of them are ENGAGED at once (the Mechanics Lead's ruling, 2026-12-23: the limit of two counts these):
 *  who is COMING FOR HIM, alert and by his OWN steps a metre or more nearer to him than a second before (the archer never does: she stays on her
 *  stand, leaning about on it, and counts when she draws or shoots; nor does a sentry who stands at the edge of his box), or ATTACKING HIM, from the first sign of a blow, a leap, a throw or a
 *  shot until the time its warning gives (a throw out of a sentry's box is one like any other) */
class Together {
  most = 0;
  who = '';
  alert = 0;
  engaged = 0;
  engagedWho = '';
  atStones: number[] | null = null;
  private readonly four: Actor[];
  /** where each stood, step by step; and his last attack: its kind, and until when it counts */
  private readonly off = new Map<number, Vec3[]>();
  private readonly strike = new Map<number, { kind: string; until: number }>();
  constructor(private readonly sim: Sim, foes: readonly Actor[]) {
    this.four = foes.filter((a) => (FOUR as readonly number[]).includes(a.id));
    sim.events.on('enemyTelegraph', (e) => {
      if (e.duration > 0) this.strike.set(e.enemyId, { kind: e.kind, until: sim.time + e.duration });
      else this.strike.delete(e.enemyId); // (called off)
    });
  }
  private engagement(him: Vec3): string[] {
    const SECOND = Math.round(1 / FIXED_DT);
    return this.four.flatMap((a) => {
      const ds = this.off.get(a.id) ?? [];
      this.off.set(a.id, ds);
      ds.push({ ...a.pos });
      if (a.hp() <= 0) return [];
      const s = this.strike.get(a.id);
      if (s && this.sim.time <= s.until) return [`${a.id} attacking (${s.kind})`];
      const before = ds[ds.length - 1 - SECOND];
      // (both measured to where he is NOW: what his own running does to the distance is not theirs)
      const to = (q: Vec3) => Math.hypot(q.x - him.x, q.z - him.z);
      return a.id !== Q.archer.id && a.awareness() === 'alert' && before !== undefined && to(before) - to(a.pos) >= 1 ? [`${a.id} coming`] : [];
    });
  }
  see(him: Vec3): void {
    const at = this.engagement(him);
    if (at.length > this.engaged) [this.engaged, this.engagedWho] = [at.length, `${at.join(' + ')}, he at (${him.x.toFixed(0)}, ${him.z.toFixed(0)})`];
    const up = this.four.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware');
    if (up.length > this.most) [this.most, this.who] = [up.length, up.map((a) => `${a.id} ${a.awareness()}`).join(' + ')];
    this.alert = Math.max(this.alert, up.filter((a) => a.awareness() === 'alert').length);
    if (!this.atStones && onStones(him)) this.atStones = up.map((a) => a.id);
  }
  /** the numbers alone: the passes are kept, their worlds are not */
  done() { return { most: this.most, who: this.who, alert: this.alert, engaged: this.engaged, engagedWho: this.engagedWho, atStones: this.atStones }; }
}

/** the real player holds forward along `pts` with everyone in; who notices him, who strikes, and where he is then */
function pass(L0: Level, pts: readonly (readonly number[])[], pace: 'run' | 'sprint' | 'sneak', delay: number) {
  const L = structuredClone(L0);
  const ph = new PhysicsWorld(L);
  L.spawns.player = { x: pts[0][0], y: ph.groundHeight(pts[0][0], pts[0][1], 30).y, z: pts[0][1] };
  L.spawns.playerYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => (e.id >= 2040 && e.id <= 2060)));
  const foes = (sim.actors as Actor[]).filter((a) => a.id >= 2040 && a.id <= 2060);
  const [woke, struck, hits]: [Set<number>, string[], string[]] = [new Set(), [], []];
  sim.events.on('enemyTelegraph', (e) => { struck.push(`${e.enemyId}${onStones(player.pos) ? ' ON THE STONES' : ''}`); });
  sim.events.on('playerDamaged', () => { hits.push(`(${player.pos.x.toFixed(0)}, ${player.pos.z.toFixed(0)})${onStones(player.pos) ? ' ON THE STONES' : ''}`); });
  for (let k = 0; k < delay; k++) sim.step(emptyInput(), FIXED_DT);
  let [i, n, most] = [1, 0, 0];
  const four = new Together(sim, foes);
  for (; i < pts.length && player.alive() && n < 60 * (pace === 'sneak' ? 240 : 60); n++) {
    const [dx, dz] = [pts[i][0] - player.pos.x, pts[i][1] - player.pos.z];
    if (Math.hypot(dx, dz) < 1.6) { i++; continue; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (pace === 'sprint') { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
    if (pace === 'sneak') inp.down.sneak = true;
    sim.step(inp, FIXED_DT);
    const up = foes.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware');
    for (const a of up) woke.add(a.id);
    most = Math.max(most, up.length);
    four.see(player.pos);
  }
  return { there: i >= pts.length, secs: n * FIXED_DT, woke: [...woke].sort(), struck, hits, most, four: four.done() };
}
type Pts = readonly (readonly number[])[];
type Runner = Pick<ReturnType<typeof pass>, 'four' | 'struck'>;
const results = new Map<string, unknown>();
/** the passes are long: each set is run once, whoever asks first */
const once = <T>(key: string, make: () => T): T => {
  if (!results.has(key)) results.set(key, make());
  return results.get(key) as T;
};
const rightOf = () => OUT.slice(0, OUT.findIndex(([x, z]) => x < -40 && z > 98));
const leftRuns = (l: Level, seed: number, pace: 'run' | 'sprint') => once(`left ${pace} ${seed}`, () => Array.from({ length: 20 }, (_, k) => pass(l, LEFT_PATH, pace, k * 23)));
const rightRuns = (l: Level, seed: number, pace: 'run' | 'sprint') => once(`right ${pace} ${seed}`, () => Array.from({ length: 20 }, (_, k) => pass(l, rightOf(), pace, k * 23)));

/** the real player at the head of `pts`, the game's camera behind him, everyone in (or only `ids`), and every event kept for the fighter */
function stage(L0: Level, pts: Pts, ids: (id: number) => boolean = () => true) {
  const L = structuredClone(L0);
  const ph = new PhysicsWorld(L);
  L.spawns.player = { x: pts[0][0], y: ph.groundHeight(pts[0][0], pts[0][1], 30).y, z: pts[0][1] };
  L.spawns.playerYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.id >= 2040 && e.id <= 2060 && ids(e.id)));
  const foes = (sim.actors as Actor[]).filter((a) => a.id >= 2040 && a.id <= 2060);
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  let log: BenchEvent[] = [];
  sim.events.onAny((type, p) => { log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }); });
  const [struck, hurt]: [string[], { lost: number }] = [[], { lost: 0 }];
  sim.events.on('enemyTelegraph', (e) => { struck.push(`${e.enemyId}${onStones(player.pos) ? ' ON THE STONES' : ''}`); });
  sim.events.on('playerDamaged', (e) => { hurt.lost += e.amount; });
  return { sim, player, foes, eye, struck, hurt, four: new Together(sim, foes), step: (i: InputState | null) => { sim.step(eye.see(i), FIXED_DT); }, events: () => { const l = log; log = []; return l; } };
}
/** forward toward (x, z), at his pace */
function toward(player: Actor, x: number, z: number, pace: 'run' | 'sprint' | 'sneak', t: number): InputState {
  const inp = emptyInput();
  inp.cameraYaw = Math.atan2(x - player.pos.x, z - player.pos.z);
  inp.move = { x: 0, y: 1 };
  inp.down.forward = true;
  if (pace === 'sprint') { inp.down.sprint = true; inp.held.sprint = t; }
  if (pace === 'sneak') { inp.down.sneak = true; inp.held.sneak = t; }
  return inp;
}

/** Is `p` in the picture? (as the edge marks ask it, offscreen.ts: a point 1.2 m over her feet, projected through the game's camera) */
function inPicture(v: EyeView, p: Vec3): boolean {
  const [d, f] = [{ x: p.x - v.pos.x, y: p.y - v.pos.y, z: p.z - v.pos.z }, v.forward];
  const flat = Math.hypot(f.x, f.z) || 1e-6;
  const deep = d.x * f.x + d.y * f.y + d.z * f.z;
  const side = (d.x * f.z - d.z * f.x) / flat;
  const up = d.y * flat - ((d.x * f.x + d.z * f.z) * f.y) / flat;
  const half = deep * Math.tan((v.fov * Math.PI) / 360);
  return deep > 0.1 && Math.abs(up) <= half && Math.abs(side) <= half * v.aspect;
}
/** THE ARCHER's ARROWS: how many she shot, and for each that struck him the seconds from her warning to the hit, and how long of that warning she was
 *  in his picture (`clear`: with nothing solid between the camera and her) or outside it, where the edge mark shows her (offscreen.ts draws one for every live
 *  warning from outside the picture). The warning lives as long as her view shows the draw: the arrow's flight is in `secs` alone. Two of her
 *  arrows are never in the air at once (ARCHER.arrowLife is shorter than her cooldown), so a hit is the last one's */
function arrowsOf(s: ReturnType<typeof stage>) {
  /** THE SPLIT (the Mechanics Lead, 2026-12-23): of each arrow, when it was nearest to him and whether it struck; and his rolls: when each began, and its
   *  angle to the way he was running the moment before */
  const her = s.foes.find((a) => a.id === Q.archer.id);
  const split = { arrows: [] as { from: number; shot: number; near: number; at: number; hit: boolean }[], rolls: [] as { t: number; deg: number; line: number }[] };
  let run = { x: 0, z: 1 };
  s.sim.events.on('dodge', (e) => {
    if (e.id !== s.player.id) return;
    const d = Math.hypot(e.dir.x, e.dir.z) || 1;
    // (and to the line from her to him: 90 is square across it)
    const l = her ? { x: s.player.pos.x - her.pos.x, z: s.player.pos.z - her.pos.z } : { x: 0, z: 1 };
    const line = (Math.acos(Math.min(1, Math.abs(e.dir.x * l.x + e.dir.z * l.z) / d / (Math.hypot(l.x, l.z) || 1))) * 180) / Math.PI;
    split.rolls.push({ line, t: s.sim.time, deg: (Math.acos(Math.max(-1, Math.min(1, (e.dir.x * run.x + e.dir.z * run.z) / d))) * 180) / Math.PI });
  });
  const out = { shot: 0, /** s of a draw, at most, on which she was neither in his picture nor marked at its edge */ dark: 0, hits: [] as { secs: number; seen: number; clear: number; edge: number; at: string }[] };
  type Tell = { from: number; seen: number; clear: number; edge: number };
  const now: { tell: Tell | null; last: Tell | null } = { tell: null, last: null };
  s.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === Q.archer.id) now.tell = e.kind === 'shoot' && e.duration > 0 ? { from: s.sim.time, seen: 0, clear: 0, edge: 0 } : null; });
  s.sim.events.on('throw', (e) => { if (e.ownerId === Q.archer.id) { out.shot++; now.last = now.tell; out.dark = Math.max(out.dark, now.tell ? s.sim.time - now.tell.from - now.tell.seen - now.tell.edge : Infinity); split.arrows.push({ from: now.tell?.from ?? s.sim.time, shot: s.sim.time, near: Infinity, at: s.sim.time, hit: false }); } });
  s.sim.events.on('hit', (e) => {
    if (e.attackerId !== Q.archer.id || e.targetId !== s.player.id || e.kind !== 'enemyArrow' || e.damage <= 0) return;
    const mine = split.arrows[split.arrows.length - 1];
    if (mine) [mine.hit, mine.at] = [true, s.sim.time];
    const t = now.last ?? { from: s.sim.time, seen: 0, clear: 0, edge: 0 };
    out.hits.push({ secs: s.sim.time - t.from, seen: t.seen, clear: t.clear, edge: t.edge, at: `(${s.player.pos.x.toFixed(0)}, ${s.player.pos.z.toFixed(0)})` });
  });
  /** after every step */
  const look = () => {
    const v = s.player.vel, speed = Math.hypot(v.x, v.z);
    if (speed > 3 && !/dodge|roll/i.test(s.player.view().anim)) run = { x: v.x / speed, z: v.z / speed };
    const fly = split.arrows[split.arrows.length - 1];
    if (fly && !fly.hit) for (const q of s.sim.projectiles.map((p) => p.view())) if (q.kind === 'arrow' && !q.stuck) {
      const d = Math.hypot(q.pos.x - s.player.pos.x, q.pos.y - s.player.pos.y - 1, q.pos.z - s.player.pos.z);
      if (d < fly.near) [fly.near, fly.at] = [d, s.sim.time];
    }
    const t = now.tell;
    if (!t || !her || her.hp() <= 0 || her.view().telegraph !== 'shoot') return;
    const [eye, p] = [s.eye.view(), { x: her.pos.x, y: her.pos.y + 1.2, z: her.pos.z }];
    if (!inPicture(eye, p)) { t.edge += FIXED_DT; return; }
    t.seen += FIXED_DT;
    if (s.sim.physics.lineOfSight(eye.pos, p)) t.clear += FIXED_DT;
  };
  /** each arrow in a word: struck or missed, and his roll between her warning and its arrival */
  const words = () => split.arrows.map((a) => {
    const r = split.rolls.filter((q) => q.t >= a.from && q.t <= a.at + 0.02).pop();
    const way = !r ? '' : r.deg < 45 ? 'along his run' : r.deg > 135 ? 'against it' : 'across it';
    return `${a.hit ? 'HIT' : 'miss'}, ${r ? `a roll ${way}, ${r.line > 45 ? 'across' : 'along'} her line, ${(a.at - r.t).toFixed(2)} s before it, ${(r.t - a.from).toFixed(2)} s after her warning` : 'no roll'}`;
  });
  return { out, look, words };
}
/** a roll in the direction (x, z) of the world, put on his running: the stick alone turns, the camera stays on his way */
function rolling(go: InputState, x: number, z: number): InputState {
  const a = Math.atan2(x, z) - go.cameraYaw;
  go.move = { x: -Math.sin(a), y: Math.cos(a) };
  go.pressed.dodge = go.down.dodge = true;
  return go;
}

/** A RUNNER WHO DODGES: the Hunt Bench's frozen player (stretchPlayersV2.testkit.ts, unchanged), made to run. THE WRAP: he is asked on every step
 *  with everything that has happened, as in any fight, and decides as he would there. If he decides a ROLL it is taken, `lagFrames` later as his
 *  hands always are, in the direction he meant it (`rolling`). Everything else he decides, swings, throws, steps toward an enemy, is dropped,
 *  and he runs on along the path instead. So when he rolls, which way and which warnings he misses are his; the rest is the runner's. */
type Who = 'decent' | 'ordinary';
function dodger(L0: Level, pts: Pts, who: Who, pace: 'run' | 'sprint', delay: number, seed: number) {
  const s = stage(L0, pts);
  const arrows = arrowsOf(s);
  const him = stretchPlayerV2(who, { eye: s.eye, seed, physics: s.sim.physics, view: viewOf(s.foes) });
  const lag = lagFrames(seed);
  const queue: (Vec3 | null)[] = [];
  for (let k = 0; k < delay; k++) s.step(null);
  let [i, n] = [1, 0];
  for (; i < pts.length && s.player.alive() && n < 60 * 60; n++) {
    if (Math.hypot(pts[i][0] - s.player.pos.x, pts[i][1] - s.player.pos.z) < 1.6) { i++; continue; }
    const d = him.decide(senseFor(s.sim, s.player, s.foes.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware'), s.events()));
    queue.push(d?.pressed.dodge ? moveDirWorld(d) : null);
    const roll = queue.length > lag ? queue.shift() ?? null : null;
    const go = toward(s.player, pts[i][0], pts[i][1], pace, n * FIXED_DT);
    s.step(roll ? rolling(go, roll.x, roll.z) : go);
    s.four.see(s.player.pos);
    arrows.look();
  }
  return { there: i >= pts.length, secs: n * FIXED_DT, lost: s.hurt.lost, struck: s.struck, four: s.four.done(), arrows: arrows.out, split: arrows.words(), answered: him.warnings.filter((w) => w.askedAt !== null).length, strikes: him.warnings.length };
}
const dodgers = (l: Level, seed: number, side: 'left' | 'right', pace: 'run' | 'sprint', who: Who) => once(`dodger ${who} ${side} ${pace} ${seed}`, () => Array.from({ length: 20 }, (_, k) => dodger(l, side === 'left' ? LEFT_PATH : rightOf(), who, pace, k * 23, seed * 1000 + k)));

/** HER ARROWS ALONE: nobody else is there, he runs the path and answers every arrow with a roll THE WAY HE RUNS, 0.1 s before it reaches him */
function arrowRoller(L0: Level, pts: Pts, delay: number) {
  const s = stage(L0, pts, (id) => id === Q.archer.id);
  const arrows = arrowsOf(s);
  const answered = new Set<number>();
  for (let k = 0; k < delay; k++) s.step(null);
  let [i, n] = [1, 0];
  for (; i < pts.length && s.player.alive() && n < 60 * 60; n++) {
    if (Math.hypot(pts[i][0] - s.player.pos.x, pts[i][1] - s.player.pos.z) < 1.6) { i++; continue; }
    const go = toward(s.player, pts[i][0], pts[i][1], 'run', n * FIXED_DT);
    // (when it is nearest to his chest, as both move now)
    const due = s.sim.projectiles.map((q) => q.view()).find((q) => {
      if (q.kind !== 'arrow' || q.stuck || answered.has(q.id)) return false;
      const [r, v] = [{ x: q.pos.x - s.player.pos.x, y: q.pos.y - s.player.pos.y - 1, z: q.pos.z - s.player.pos.z }, { x: q.vel.x - s.player.vel.x, y: q.vel.y - s.player.vel.y, z: q.vel.z - s.player.vel.z }];
      const t = -(r.x * v.x + r.y * v.y + r.z * v.z) / (v.x * v.x + v.y * v.y + v.z * v.z || 1);
      return t > 0 && t <= 0.1 + FIXED_DT / 2;
    });
    if (due) { answered.add(due.id); go.pressed.dodge = go.down.dodge = true; }
    s.step(go);
  }
  return { there: i >= pts.length, shot: arrows.out.shot, answered: answered.size, hit: arrows.out.hits.length };
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };

/** COVER beside the path, by path point: the nearest place in the growth he can walk to in a straight line, 3 m or more off both rounds */
function coversOf(l: Level): (readonly [number, number] | null)[] {
  const ph = new PhysicsWorld(l);
  const rounds = [...along(Q.first.round, 4), ...along(Q.second.round, 4)];
  const at = (x: number, z: number) => ({ x, y: ph.groundHeight(x, z, 60).y, z });
  const free = (x: number, z: number) => { const { y } = at(x, z); return ph.isFree(box3(x - 0.35, y + 0.35, z - 0.35, x + 0.35, y + 1.3, z + 0.35)); };
  return LEFT_PATH.map(([px, pz]) => {
    if (px < -15 || pz < 2.9) return null;
    const near: [number, number, number][] = [];
    for (let dx = -6; dx <= 6; dx += 0.5) for (let dz = -6; dz <= 6; dz += 0.5) near.push([px + dx, pz + dz, Math.hypot(dx, dz)]);
    near.sort((a, b) => a[2] - b[2]);
    const hit = near.find(([x, z, d]) => d <= 6 && denseDepth({ level: l, physics: ph } as never, at(x, z)) >= 0.4 && rounds.every(([a, b]) => Math.hypot(a - x, b - z) >= 3)
      && Array.from({ length: 13 }, (_, k) => k / 12).every((t) => free(px + (x - px) * t, pz + (z - pz) * t)));
    return hit ? [hit[0], hit[1]] as const : null;
  });
}

/** THE STRIP OF SLOW GROWTH as he walks it (`quiet.archer.strip`): in behind the long pile, close round its west end, along to the short pile, to the foot of
 *  her stand at its south-east corner; and out of it again, from her stand west to the path, short of the second sentry's eyes */
const STAND = { x: Q.archer.at[0], z: Q.archer.at[1], half: Q.archer.stand.half };
const FOOT: readonly [number, number] = [STAND.x + STAND.half - 0.35, STAND.z - STAND.half - 0.4];
const STRIP_IN: Pts = [[5.4, 28.05], [4.15, 28.15], [4.15, 29.7], [5.6, 31.6], [7, 34.6], [9.4, 37.4], [FOOT[0], FOOT[1] - 0.9], FOOT];
const STRIP_OUT: Pts = [[FOOT[0], FOOT[1] - 0.5], [9.4, 37.4], [5.6, 37.2]];
/** what he tries at her stand before he gives her up, s: her look goes round once in 30 (ARCHER.postDwell and twice watchDwell) */
const PATIENCE = 45;

const [BACK, HEAD_START, REACH] = [(110 * Math.PI) / 180, 17.5, 2]; // (HEAD_START: they see 16 m; at 17.5 he begins to mind them)
/** A SNEAKING PLAYER WITH EYES: he sneaks along the path. A sentry ahead who faces him he awaits in cover, 12 m or more short of him if he
 *  can; one who shows his back he follows, if he can reach him before he turns (he has watched the round), and takes him: ATTACK, on the
 *  HUD's 'Assassinate'. The archer he takes out of the growth: where the long pile stops hiding him from her he leaves the path for the strip, crouches
 *  along it to the foot of her stand, jumps up behind her, crouches again (from below she cannot be taken: a man strikes from behind on her own level, or from
 *  above her head) and takes her when he is at her back. If that does not come about in `PATIENCE` he goes back down and past her while she looks the other way.
 *  Whoever notices him he fights, with the shared fighter. */
function sneaker(L0: Level, covers: readonly (readonly [number, number] | null)[], delay: number, seed: number) {
  const pts: Pts = LEFT_PATH;
  const s = stage(L0, pts);
  const { sim, player, foes } = s;
  const phys = sim.physics;
  const bot = fighterBot({ eye: s.eye, seed, physics: phys, view: viewOf(foes), notice: beforeBlow(), windupWithin: 5 });
  const byId = (id: number) => foes.find((a) => a.id === id)!;
  const archer = byId(Q.archer.id);
  const sentries = [Q.first, Q.second].map((q) => ({ a: byId(q.id), round: q.round as Pts }));
  const yawOfFoe = (a: Actor) => a.view().yaw;
  const [taken, noticed]: [number[], Set<number>] = [[], new Set()];
  sim.events.on('assassinate', (e) => { taken.push(e.targetId); });
  // (who woke first, and by what: `sight`, `noise`, `group`: told by his fellows, `body`: he found a dead man ...)
  const wakings: string[] = [];
  const awake = new Set<number>();
  sim.events.on('awareness', (e) => {
    if (e.level === 'unaware' || awake.has(e.enemyId) || !(FOUR as readonly number[]).includes(e.enemyId)) return;
    awake.add(e.enemyId);
    wakings.push(`${e.enemyId} ${e.level} by ${e.reason ?? 'no reason given'} at ${sim.time.toFixed(0)} s, he at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)}), ${e.enemyId} at (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)})`);
  });
  for (let k = 0; k < delay; k++) s.step(null);

  const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
  /** the angle between where he looks and the direction to `p` */
  const offLook = (a: Actor, p: { x: number; z: number }) => Math.abs(angleDiff(yawOfFoe(a), Math.atan2(p.x - a.pos.x, p.z - a.pos.z)));
  const eyeOf = (a: Actor) => ({ x: a.pos.x, y: a.pos.y + NINJA.eyeHeight, z: a.pos.z });
  /** nothing solid between his eyes and a crouching man at `p`, in his range (a watched path: hers is longer) */
  const lineTo = (a: Actor, p: { x: number; z: number }) =>
    flat(a.pos, p) < (a === archer && Q.archer.watch.some(([x, z]) => Math.hypot(p.x - x, p.z - z) < ARCHER.watchRadius) ? ARCHER.watchRange : NINJA.visionRange)
    && phys.lineOfSight(eyeOf(a), { x: p.x, y: phys.terrainHeight(p.x, p.z) + 0.9, z: p.z });
  const cone = ((NINJA.visionHalfAngleDeg + 1) * Math.PI) / 180;
  const unaware = (a: Actor) => a.hp() > 0 && a.awareness() === 'unaware';
  const still = () => { const i = emptyInput(); i.cameraYaw = s.eye.cam.yaw; i.down.sneak = true; return i; };

  let [k, n, pressed, slipping, lookYaw, lookSince] = [0, 0, -99, false, yawOfFoe(archer), 0];
  let stalked: Actor | null = null;
  const last = pts[pts.length - 1];
  const arrived = () => Math.hypot(player.pos.x - last[0], player.pos.z - last[1]) < 1.6;
  let [stuckAt, stuckFor] = [{ ...(player.pos as Vec3) }, 0];
  const go = (x: number, z: number) => {
    const i = toward(player, x, z, 'sneak', n * FIXED_DT);
    if (flat(player.pos, stuckAt) > 0.5) [stuckAt, stuckFor] = [{ ...(player.pos as Vec3) }, 0];
    else if (++stuckFor > 90) i.move = { x: stuckFor % 240 < 120 ? 0.9 : -0.9, y: 0.4 }; // (round a trunk)
    return i;
  };
  // THE STRIP. `gate`: the last point of the path where the long pile still hides him from her (she stands still: he sees that for himself)
  const open0 = pts.findIndex(([x, z]) => x > 0 && z > 22 && lineTo(archer, { x, z }));
  const gate = open0 > 0 ? open0 - 1 : pts.findIndex(([x, z]) => x > 0 && z > 26);
  const strip = { stage: 'before' as 'before' | 'in' | 'up' | 'out' | 'done', at: 0, since: 0, jumped: -99 };
  const before = () => strip.stage === 'before' && unaware(archer) && k <= gate + 1;
  const through = () => strip.stage === 'in' || strip.stage === 'up' || strip.stage === 'out';
  /** from the ground up on her deck and to her back, always at its edge, out of the corner of her eye */
  const climb = (): InputState => {
    const [top, half] = [archer.pos.y, STAND.half - 0.3];
    if (player.pos.y > top - 0.1) {
      // (over the deck: let go of everything but the crouch, and come down quietly; then to her back)
      if (!player.view().grounded) return player.pos.z < STAND.z - STAND.half + 0.1 ? toward(player, player.pos.x, STAND.z, 'sneak', 0) : still();
      const yaw = yawOfFoe(archer);
      const on = (v: number, mid: number) => Math.max(mid - half, Math.min(mid + half, v));
      const [x, z] = [on(archer.pos.x - Math.sin(yaw) * 1.2, STAND.x), on(archer.pos.z - Math.cos(yaw) * 1.2, STAND.z)];
      return Math.hypot(x - player.pos.x, z - player.pos.z) < 0.15 ? still() : go(x, z);
    }
    if (player.view().grounded && Math.hypot(FOOT[0] - player.pos.x, FOOT[1] - player.pos.z) > 0.4) return go(FOOT[0], FOOT[1]);
    const i = toward(player, player.pos.x, STAND.z, 'sneak', 0);
    if (player.view().grounded && n - strip.jumped > 30) { strip.jumped = n; i.pressed.jump = true; }
    i.down.jump = n - strip.jumped < 25;
    return i;
  };
  const crawl = (): InputState => {
    // (she is dead, or he has tried long enough: out again, by the nearer end of the way out)
    if (strip.stage !== 'out' && (archer.hp() <= 0 || (strip.stage === 'up' && sim.time - strip.since > PATIENCE))) {
      strip.stage = 'out';
      strip.at = player.pos.x > 10.5 ? 0 : player.pos.x > 7 ? 1 : 2;
    }
    if (strip.stage === 'up') return climb();
    const way = strip.stage === 'in' ? STRIP_IN : STRIP_OUT;
    const [x, z] = way[strip.at];
    if (Math.hypot(x - player.pos.x, z - player.pos.z) > 0.35) return go(x, z);
    if (++strip.at >= way.length) {
      strip.stage = strip.stage === 'in' ? 'up' : 'done';
      strip.at = 0;
      strip.since = sim.time;
    }
    return still();
  };
  const onward = () => {
    if (before() && k >= gate - 1) { strip.stage = 'in'; stalked = null; return crawl(); }
    const p = pts[Math.min(k + 2, before() ? gate : pts.length - 1)];
    return go(p[0], p[1]);
  };
  /** out of everybody's sight, where he is or in the nearest growth */
  const hide = () => {
    if (denseDepth(sim, player.pos) >= 0.3 || !foes.some((a) => unaware(a) && a.id !== Q.white.id && lineTo(a, player.pos))) return still();
    const near = covers.slice(Math.max(0, k - 4), k + 5).filter((c): c is readonly [number, number] => c !== null).sort((a, b) => Math.hypot(a[0] - player.pos.x, a[1] - player.pos.z) - Math.hypot(b[0] - player.pos.x, b[1] - player.pos.z))[0];
    return near ? go(near[0], near[1]) : still();
  };
  /** may he show himself on the next 5 m, for all the archer sees? Only while she looks elsewhere, and has not done so for long */
  const pastArcher = (): boolean => {
    if (!unaware(archer)) return true;
    // (before the strip his next metres end where he leaves the path)
    const open = [{ x: player.pos.x, z: player.pos.z }, ...pts.slice(k + 1, before() ? Math.min(k + 7, gate + 1) : k + 7).map(([x, z]) => ({ x, z }))].filter((p) => lineTo(archer, p));
    if (!open.length) { slipping = false; return true; }
    if (slipping && offLook(archer, player.pos) > cone) return true; // (on his way: he goes through with it)
    slipping = open.every((p) => offLook(archer, p) > cone) && sim.time - lookSince < 8;
    return slipping;
  };
  const think = (): InputState | null => {
    const up = foes.filter((a) => a.hp() > 0 && (a.awareness() === 'alert' || a.awareness() === 'searching'));
    const events = s.events();
    if (player.hud().prompt === 'Assassinate') {
      if (n - pressed < 12) return still();
      pressed = n;
      const i = still();
      i.pressed.attack = i.down.attack = true;
      return i;
    }
    if (up.length) {
      stalked = null;
      const near = up.reduce((a, b) => (flat(b.pos, player.pos) < flat(a.pos, player.pos) ? b : a));
      if (near === archer && archer.pos.y - player.pos.y > 1) { // (up to her, on her stand)
        const i = toward(player, archer.pos.x, archer.pos.z, 'run', 0);
        if (flat(archer.pos, player.pos) < 3.2) { i.down.jump = n % 45 < 25; i.pressed.jump = n % 45 === 0; }
        return i;
      }
      return bot.decide(senseFor(sim, player, up, events));
    }
    // (in the strip the growth hides him where he is: he keeps still)
    if (foes.some((a) => a.hp() > 0 && a.awareness() === 'suspicious')) { stalked = null; return through() ? still() : hide(); }
    if (through()) return crawl();
    // the sentry ahead (one whose round he has left behind him he leaves alone)
    const ahead = sentries.find(({ a, round }) => unaware(a) && flat(a.pos, player.pos) < HEAD_START && player.pos.z < round[round.length - 1][1] + 1);
    if (ahead) {
      const { a, round } = ahead;
      const d = flat(a.pos, player.pos);
      const back = offLook(a, player.pos) > BACK;
      const end = round[round.length - 1];
      const north = Math.cos(yawOfFoe(a)) > 0;
      // how long he still shows his back: his way to the turn, and his stops on it
      const left = back && north ? Math.hypot(end[0] - a.pos.x, end[1] - a.pos.z) / NINJA.patrolSpeed + 1.5 * round.slice(1, -1).filter(([, z]) => z > a.pos.z + 0.3).length : 0;
      if (back && north && (stalked === a || ((d * 1.05 - REACH) / NINJA.patrolSpeed < left && pastArcher()))) {
        stalked = a;
        if (d > 5) return onward();
        return go(a.pos.x - Math.sin(yawOfFoe(a)) * 1.2, a.pos.z - Math.cos(yawOfFoe(a)) * 1.2);
      }
      stalked = null;
      // (at the strip's mouth, and he looks away: in)
      if (back && before() && k >= gate - 1) return onward();
      const p = pts[Math.min(k + 2, pts.length - 1)];
      if (d > 12 && (left > 1.5 || (!lineTo(a, player.pos) && !lineTo(a, { x: p[0], z: p[1] }))) && pastArcher()) return onward();
      return hide();
    }
    return pastArcher() ? onward() : hide();
  };
  for (; !arrived() && player.alive() && n < 60 * 420; n++) {
    let best = k;
    for (let j = Math.max(0, k - 6); j < Math.min(pts.length, k + 11); j++) if (Math.hypot(pts[j][0] - player.pos.x, pts[j][1] - player.pos.z) < Math.hypot(pts[best][0] - player.pos.x, pts[best][1] - player.pos.z)) best = j;
    k = best;
    if (Math.abs(angleDiff(lookYaw, yawOfFoe(archer))) > 0.2) [lookYaw, lookSince] = [yawOfFoe(archer), sim.time];
    s.step(think());
    s.four.see(player.pos);
    for (const a of foes) if (a.id !== Q.white.id && a.hp() > 0 && a.awareness() !== 'unaware') noticed.add(a.id);
  }
  return { there: arrived(), secs: n * FIXED_DT, noticed: [...noticed].sort(), wakings, strip: strip.stage, taken, four: s.four.done(), struck: s.struck, lost: s.hurt.lost, at: `(${player.pos.x.toFixed(0)}, ${player.pos.z.toFixed(0)})` };
}

for (const seed of [1, 8])
  describe(`the left path's four, seed ${seed}`, () => {
    it("the white one's post lies far from every shrine and boss's exit: at such a place he notices nobody, and could be walked up to", () => {
      const l = build(seed);
      const him = l.spawns.enemies.find((e) => e.id === Q.white.id)!;
      const rest = l.checkpoints.filter((c) => c.shrine || c.bossExit !== undefined);
      expect(rest.length).toBeGreaterThan(5);
      const beyond = rest.map((c) => ({ name: c.name, d: Math.hypot(c.pos.x - him.pos.x, c.pos.z - him.pos.z) - (c.shrine ? PHANTOM_AI.noticeShrine : PHANTOM_AI.noticeBossExit) })).sort((a, b) => a.d - b.d);
      console.log(`QUIET seed ${seed}, the white one's post: ${beyond[0].d.toFixed(1)} m beyond the ground of "${beyond[0].name}", the nearest of ${rest.length}`);
      expect(beyond[0].d).toBeGreaterThan(PHANTOM_AI.ambushFound + 0.5);
    }, 300_000);

    it('where they stand', () => {
      const l = build(seed);
      const ph = new PhysicsWorld(l);
      const four = l.spawns.enemies.filter((e) => (FOUR as readonly number[]).includes(e.id));
      const bad: string[] = [];
      expect(four.map((e) => e.id).sort()).toEqual(FOUR);
      expect(new Set(l.spawns.enemies.map((e) => e.id)).size).toBe(l.spawns.enemies.length);
      for (const e of four) if (l.spawns.enemies.some((o) => o.id !== e.id && o.groupId === e.groupId)) bad.push(`${e.id} shares his group ${e.groupId}`);
      const posts = new Map(four.map((e) => [e.id, (e.patrol ? along([...e.patrol, e.patrol[0]].map((p) => [p.x, p.z])) : [[e.pos.x, e.pos.z]]).map(([x, z]) => ({ x, z, y: ph.groundHeight(x, z, e.pos.y + 0.6).y }))]));
      for (const [id, ps] of posts) for (const p of ps) {
        if (id !== Q.archer.id && denseDepth({ level: l, physics: ph } as never, p) > 0 && id !== Q.white.id) bad.push(`${id} walks in the growth at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        if (ph.waterAt(p.x, p.z)) bad.push(`${id} stands in water`);
      }
      const near = (a: number, b: number) => Math.min(...posts.get(a)!.flatMap((p) => posts.get(b)!.map((q) => Math.hypot(p.x - q.x, p.z - q.z))));
      for (const [a, b] of [[Q.first.id, Q.second.id], [Q.second.id, Q.white.id], [Q.first.id, Q.white.id]]) if (near(a, b) < 16) bad.push(`${a} and ${b} come within ${near(a, b).toFixed(1)} m`);
      const bridgeEnd = SUMMER_WOOD.bridge.x[1];
      const toBridge = Math.min(...posts.get(Q.first.id)!.map((p) => Math.hypot(p.x - bridgeEnd, p.z - SUMMER_WOOD.bridge.z)));
      if (toBridge < 16) bad.push(`the first sentry comes within ${toBridge.toFixed(1)} m of the footbridge`);
      // the find (38, 71): nobody within 16 m
      // (what the archer sees of the right path is printed; whether she SHOOTS there is played: `the archer and the right path`)
      for (const [id, ps] of posts) if (ps.some((p) => Math.hypot(p.x - 38, p.z - 71) < 16)) bad.push(`${id} stands by the find`);
      const eye = (e: { x: number; y: number; z: number }) => ({ x: e.x, y: e.y + 1.55, z: e.z });
      const sees = (id: number, x: number, z: number) => posts.get(id)!.filter((_, k) => k % 3 === 0).some((p) => Math.hypot(p.x - x, p.z - z) < ARCHER.visionRangeAlert && [1.1, 1.7].some((h) => ph.lineOfSight(eye(p), { x, y: ph.groundHeight(x, z, 30).y + h, z })));
      const seen: Record<number, string[]> = {};
      for (const id of [Q.first.id, Q.archer.id, Q.second.id]) seen[id] = OUT.filter(([x, z], k) => k % 2 === 0 && sees(id, x, z)).map(([x, z]) => `(${x.toFixed(0)}, ${z.toFixed(0)})`);
      const camps = l.spawns.enemies.filter((e) => e.id >= 2040 && e.id <= 2048);
      const stones = LEFT_PATH.filter(([x, z]) => onStones({ x, y: 0, z }));
      const toStones = camps.map((e) => Math.min(...stones.map(([x, z]) => Math.hypot(x - e.pos.x, z - e.pos.z))));
      console.log(`QUIET seed ${seed}: groups ${four.map((e) => `${e.id} g${e.groupId} ${e.class}`).join(', ')}; sentries apart ${near(Q.first.id, Q.second.id).toFixed(1)}, second to white ${near(Q.second.id, Q.white.id).toFixed(1)}, archer to first ${near(Q.archer.id, Q.first.id).toFixed(1)}, to second ${near(Q.archer.id, Q.second.id).toFixed(1)}; first to the footbridge ${toBridge.toFixed(1)}; nearest bandit to the stones ${Math.min(...toStones).toFixed(1)} m; sight to the right path: ${JSON.stringify(seen)}`);
      expect(bad).toEqual([]);
      expect(Math.min(...toStones)).toBeGreaterThan(24);
    }, 300_000);
    // THE ARCHER AND THE RIGHT PATH (the Mechanics Lead, 2026-12-23): her 40 m bow reaches the road between the two camps, and what counts is what she
    // does with it. She never wakes for a man there; while a camp has him she never shoots at him; with both camps beaten and she already alarmed
    // it is the bow the user asked for, every draw of it shown from its start. (Of 78 such arrows 2 hit, and that was a player who did not roll. That a
    // roll on her warning dodges nine of ten is judged once the archers' roll is in the game.)
    it.runIf(ARCHERS_KEEP_THEIR_BOX)('the archer and the right path', async () => {
      const l = build(seed);
      const groupOf = (id: number) => l.spawns.enemies.find((e) => e.id === id)!.groupId;
      const [first, second] = [2045, 2042].map((id) => l.spawns.enemies.filter((e) => e.groupId === groupOf(id)).map((e) => e.id));
      expect([first.length, second.length]).toEqual([3, 3]);
      const far = ARCHER_AI.otherGround as { beyond: number };
      const was = far.beyond;
      const bad: string[] = [];
      const cases: [string, number[], boolean, boolean][] = [
        ['both camps, she unaware', [...first, ...second], false, true], ['no camp, she unaware', [], false, true],
        ['both camps, she alarmed', [...first, ...second], true, true], ['both camps, she alarmed, HER RULE FOR FAR SHOTS OUT', [...first, ...second], true, false],
        ['the first camp gone, she alarmed', second, true, true], ['the second camp gone, she alarmed', first, true, true], ['both camps gone, she alarmed', [], true, true],
      ];
      try {
        for (const [what, camps, alarmed, rule] of cases) for (const pace of ['run', 'sprint'] as const) {
          far.beyond = rule ? was : Infinity;
          const n = { woke: 0, shot: 0, fought: 0, hits: 0, dark: 0, fight: 0 };
          for (let k = 0; k < 20; k++) {
            const s = stage(l, rightOf(), (id) => id === Q.archer.id || camps.includes(id));
            s.player.health.max = s.player.health.hp = 99;
            const arrows = arrowsOf(s);
            const her = s.foes.find((a) => a.id === Q.archer.id)! as Actor & B;
            // (somebody of a camp at him: alert, within the 15 m that her own rule asks for)
            const atHim = () => s.foes.some((a) => a !== her && a.hp() > 0 && a.awareness() === 'alert' && Math.hypot(a.pos.x - s.player.pos.x, a.pos.y - s.player.pos.y, a.pos.z - s.player.pos.z) <= 15);
            s.sim.events.on('throw', (e) => { if (e.ownerId === her.id && atHim()) n.fought++; });
            for (let q = 0; q < k * 7; q++) s.step(null);
            const pts = rightOf();
            let [up, told, fight] = [false, false, false];
            for (let i = 1, q = 0; i < pts.length && q < 60 * 60; q++) {
              if (Math.hypot(pts[i][0] - s.player.pos.x, pts[i][1] - s.player.pos.z) < 1.6) { i++; continue; }
              // (as if he had woken her on the left path and crossed over: she is told where he is as he comes into her reach)
              if (alarmed && !told && s.player.pos.z > 18) { told = true; her.notice(s.sim.context(emptyInput(), FIXED_DT), { ...s.player.pos }, 'group'); }
              s.step(toward(s.player, pts[i][0], pts[i][1], pace, q * FIXED_DT));
              arrows.look();
              if (her.awareness() !== 'unaware') up = true;
              if (atHim()) fight = true;
            }
            n.woke += up ? 1 : 0; n.fight += fight ? 1 : 0;
            n.shot += arrows.out.shot; n.hits += arrows.out.hits.length; n.dark = Math.max(n.dark, arrows.out.dark);
            await new Promise((d) => setTimeout(d, 0));
          }
          console.log(`QUIET seed ${seed}, the archer and the RIGHT path, ${what}, he at a ${pace}: awake in ${n.woke} of 20; a camp at him in ${n.fight}; ${n.shot} arrows, ${n.fought} of them while a camp had him, ${n.hits} hits; at most ${n.dark.toFixed(2)} s of a draw without any sign`);
          const say = `${what}, ${pace}`;
          if (!alarmed && (n.woke || n.shot)) bad.push(`${say}: she wakes in ${n.woke}, ${n.shot} arrows`);
          if (alarmed && n.woke < 20) bad.push(`${say}: she was not alarmed, the row proves nothing`);
          if (alarmed && rule && camps.length === 6 && n.shot) bad.push(`${say}: ${n.shot} arrows`);
          if (rule && n.fought) bad.push(`${say}: ${n.fought} arrows while a camp had him`);
          if (rule && camps.length && n.fight < 20) bad.push(`${say}: a camp was at him in ${n.fight} of 20 only, the row proves nothing`);
          if (!rule && !n.fought) bad.push(`${say}: she does not shoot without it either: it is not this rule that holds her`);
          if (n.dark > 3 * FIXED_DT) bad.push(`${say}: ${n.dark.toFixed(2)} s of a draw without any sign`);
        }
      } finally { far.beyond = was; }
      expect(bad).toEqual([]);
    }, 2_400_000);
    it.runIf(ARCHERS_KEEP_THEIR_BOX)('the passes', () => {
      const l = build(seed);
      const stones = LEFT_PATH.slice(LEFT_PATH.findIndex(([x]) => x < -20 && x > -24 ) < 0 ? 0 : LEFT_PATH.findIndex(([x, z]) => z > 60 && x < -20));
      const a = Array.from({ length: 20 }, (_, k) => pass(l, stones, 'run', k * 7));
      const whole = leftRuns(l, seed, 'sprint');
      const run = leftRuns(l, seed, 'run');
      const count = (xs: { woke: number[] }[]) => { const c: Record<number, number> = {}; for (const x of xs) for (const id of x.woke) c[id] = (c[id] ?? 0) + 1; return JSON.stringify(c); };
      const row = (n: string, xs: ReturnType<typeof pass>[]) => console.log(`QUIET seed ${seed}, ${n}: there ${xs.filter((x) => x.there).length}/${xs.length}, ${(xs.reduce((t, x) => t + x.secs, 0) / xs.length).toFixed(1)} s; noticed by ${count(xs)}; most aware at once ${Math.max(...xs.map((x) => x.most))}; hits ${xs.reduce((t, x) => t + x.hits.length, 0)} ${[...new Set(xs.flatMap((x) => x.hits))].slice(0, 8).join(' ')}; strikes begun on the stones ${xs.flatMap((x) => x.struck).filter((x) => x.includes('STONES')).join(',') || 'none'}`);
      row('over the stones at a run', a);
      row('the whole left path at a sprint', whole);
      row('the whole left path at a run', run);
      // the Mechanics Lead's measure: from the split to where the two paths meet, the left costs no more hits than the right for the same behaviour
      row('THE RIGHT path at a sprint', rightRuns(l, seed, 'sprint'));
      row('THE RIGHT path at a run', rightRuns(l, seed, 'run'));
      const sneak = Array.from({ length: 10 }, (_, k) => pass(l, LEFT_PATH, 'sneak', k * 47));
      row('the whole left path sneaking', sneak);
      console.log(`QUIET seed ${seed}, sneaking, each pass (awake at once: who): ${sneak.map((x) => `${x.most}: ${x.woke.join('+') || 'nobody'}`).join(' | ')}`);
      const bandits = a.flatMap((x) => x.woke).filter((id) => id >= 2040 && id <= 2045);
      expect(bandits, 'bandits who notice him on the stones').toEqual([]);
      expect([...a, ...whole, ...run].flatMap((x) => x.struck).filter((x) => x.includes('STONES'))).toEqual([]);
      expect(Math.max(...whole.map((x) => x.most))).toBeLessThanOrEqual(5);
    }, 600_000);
    it('their own ground, and what the archer sees of it', () => {
      const l = build(seed);
      const ph = new PhysicsWorld(l);
      const spawnOf = (id: number) => l.spawns.enemies.find((e) => e.id === id)!;
      const [first, archer, second] = [Q.first.id, Q.archer.id, Q.second.id].map((id) => spawnOf(id));
      const stones = l.solids.filter((q) => q.tag === 'stepping-stone').map((q) => ({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 })).filter((q) => onStones({ ...q, y: 0 }) || Math.hypot(q.x + 21.5, q.z - 72.8) < 4);
      expect(stones.length).toBeGreaterThan(5);
      const toStones: number[] = [];
      for (const [e, round] of [[first, Q.first.round], [second, Q.second.round]] as const) {
        const b = e.guardBox!;
        expect(b, `${e.id} has his box`).toBeDefined();
        for (const [x, z] of [[e.pos.x, e.pos.z], ...along([...round, round[0]])]) expect(Math.min(x - b.min.x, b.max.x - x, z - b.min.z, b.max.z - z), `${e.id}'s body at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThanOrEqual(0.35);
        toStones.push(Math.min(...stones.map((q) => Math.hypot(Math.max(b.min.x - q.x, q.x - b.max.x, 0), Math.max(b.min.z - q.z, q.z - b.max.z, 0)) - SUMMER_WOOD.stones.r)));
      }
      expect(Math.min(...toStones)).toBeGreaterThanOrEqual(12);
      expect(first.guardBox!.max.z).toBeLessThan(33);
      // THE ARCHER'S (the Movement Audit, 2026-12-23: driven to the village's bridge without a blow): room on every side of her stand and open ground to step
      // on, neither sentry's box in it, and nowhere near that bridge
      const hold = archer.guardBox!;
      expect(hold, 'she has her box').toBeDefined();
      expect(Math.min(archer.pos.x - hold.min.x, hold.max.x - archer.pos.x, archer.pos.z - hold.min.z, hold.max.z - archer.pos.z)).toBeGreaterThanOrEqual(4);
      expect(hold.max.y - archer.pos.y).toBeGreaterThan(2);
      for (const w of archer.watch!) expect(Math.min(w.x - hold.min.x, hold.max.x - w.x, w.z - hold.min.z, hold.max.z - w.z), 'her watch points in it').toBeGreaterThan(1.5);
      // (none of it is ground on which she may not draw at him: 13 m round another group's circle, ARCHER_AI.noDraw. No margin: accepted)
      const lair = spawnOf(Q.white.id).ambush!;
      const toLair = Math.hypot(Math.max(hold.min.x - lair.at.x, lair.at.x - hold.max.x, 0), Math.max(hold.min.z - lair.at.z, lair.at.z - hold.max.z, 0));
      expect(toLair, "from the white one's circle").toBeGreaterThanOrEqual(lair.radius + 13 - 1e-6);
      for (const e of [first, second]) expect(Math.max(hold.min.z - e.guardBox!.max.z, e.guardBox!.min.z - hold.max.z), `clear of ${e.id}'s box`).toBeGreaterThanOrEqual(0.5);
      const bridge = SUMMER_TOWN.bridge;
      expect(Math.hypot(hold.min.x - bridge.x1, bridge.z - hold.max.z)).toBeGreaterThan(70);
      let [free, all] = [0, 0];
      for (let x = hold.min.x + 0.5; x < hold.max.x; x++) for (let z = hold.min.z + 0.5; z < hold.max.z; z++) {
        const y = ph.terrainHeight(x, z);
        all++;
        if (ph.isFree(box3(x - 0.35, y + 0.3, z - 0.35, x + 0.35, y + 1.8, z + 0.35))) free++;
      }
      console.log(`QUIET seed ${seed}, the archer's box: ${free} of ${all} m² free to stand on`);
      expect(free).toBeGreaterThan(150);
      // the first sentry BESIDE the path: east of it, 2.5 to 4 m off, 8 m or more on the way north
      const path = along(LEFT_PATH, 8);
      const off = along(Q.first.round).map(([x, z]) => { const [px, pz] = path.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(a[0] - x, a[1] - z) ? b : a)); return { x, px, z, d: Math.hypot(px - x, pz - z) }; });
      expect(off.filter((o) => o.d < 2.5 || o.d > 4 || o.x < o.px || o.z < 16 || o.z > 27)).toEqual([]);
      const [a, b] = [Q.first.round[0], Q.first.round[Q.first.round.length - 1]];
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThanOrEqual(8);
      expect(b[1]).toBeGreaterThan(a[1]);
      // from anywhere on her stand: no line to his round, nor to the path in his box
      const lean = Q.archer.stand.lean;
      const eyes = [[0, 0], [lean, lean], [lean, -lean], [-lean, lean], [-lean, -lean]].map(([x, z]) => ({ x: archer.pos.x + x, y: archer.pos.y + NINJA.eyeHeight, z: archer.pos.z + z }));
      const sees = (x: number, z: number) => eyes.some((eye) => [1.1, 1.7].some((h) => ph.lineOfSight(eye, { x, y: ph.terrainHeight(x, z) + h, z })));
      const box = first.guardBox!;
      const his = [...along(Q.first.round), ...path.filter(([x, z]) => x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z)];
      const open = his.filter(([x, z]) => sees(x, z)).map(([x, z]) => `(${x.toFixed(1)}, ${z.toFixed(1)})`);
      const hers = LEFT_PATH.filter(([x, z]) => z >= 34 && z <= 46 && x > 0);
      const seen = hers.filter(([x, z]) => sees(x, z)).map(([, z]) => z);
      const [sx, sz] = [(Q.archer.screen[0] + Q.archer.screen[2]) / 2, (Q.archer.screen[1] + Q.archer.screen[3]) / 2];
      const pile = l.solids.find((q) => q.tag === 'log-pile' && Math.abs((q.box.min.x + q.box.max.x) / 2 - sx) < 0.1 && Math.abs((q.box.min.z + q.box.max.z) / 2 - sz) < 0.1)!;
      console.log(`QUIET seed ${seed}, their ground: first ${Math.min(...off.map((o) => o.d)).toFixed(1)}..${Math.max(...off.map((o) => o.d)).toFixed(1)} m beside the path; boxes to the stones ${toStones.map((d) => d.toFixed(1)).join(', ')} m; the south pile ${(pile.box.max.y - ph.terrainHeight(sx, sz)).toFixed(2)} m high, she stands ${(archer.pos.y - ph.terrainHeight(sx, sz)).toFixed(2)} m over its foot; of the first one's ground she sees ${open.length} of ${his.length} points; of the path from z 34 to 46: z ${seen.join(', ') || 'nothing'}`);
      expect(open).toEqual([]);
      expect(seen.some((z) => z > 42), 'she still watches the path north of her pile').toBe(true);
    }, 300_000);
    it('the strip of slow growth: open to a sneaker, off the path, off the sentries, and no way for a runner', () => {
      const l = build(seed);
      const ph = new PhysicsWorld(l);
      const boxes: Pts = Q.archer.strip;
      const bad: string[] = [];
      const gap = (x: number, z: number, [x0, z0, x1, z1]: readonly number[]) => Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(z0 - z, z - z1, 0));
      const nearest = Math.min(...along(LEFT_PATH, 8).flatMap(([x, z]) => boxes.map((b) => gap(x, z, b))));
      if (nearest < 1.2) bad.push(`the growth comes within ${nearest.toFixed(2)} m of the path's middle`);
      for (const b of boxes) {
        for (const q of [Q.first, Q.second]) {
          if (b[0] < q.box[2] && b[2] > q.box[0] && b[1] < q.box[3] && b[3] > q.box[1]) bad.push(`(${b.join(', ')}) reaches into ${q.id}'s box`);
          if (along(q.round).some(([x, z]) => gap(x, z, b) < 0.35)) bad.push(`(${b.join(', ')}) lies on ${q.id}'s round`);
        }
        if (gap(Q.archer.at[0], Q.archer.at[1], b) < 0.35) bad.push(`(${b.join(', ')}) hides the archer`);
      }
      // the way through it: free for a crouching man, his body in the growth at every step, and drawn as growth on both sides of him
      const bushes = l.decor.filter((d) => d.kind === 'grass' && d.tag === 'bush').map((d) => d.pos);
      let bare = 0;
      for (const [x, z] of along(STRIP_IN, 20)) {
        const { y } = ph.groundHeight(x, z, ph.terrainHeight(x, z) + 0.5);
        const say = `(${x.toFixed(2)}, ${z.toFixed(2)})`;
        if (!ph.isFree(box3(x - 0.34, y + 0.4, z - 0.34, x + 0.34, y + CROUCH_HEIGHT, z + 0.34))) bad.push(`something stands in the way at ${say}`);
        if (!denseTouched(ph, box3(x - 0.35, y, z - 0.35, x + 0.35, y + CROUCH_HEIGHT, z + 0.35))) bad.push(`no growth about him at ${say}`);
        bare = Math.max(bare, Math.min(...bushes.map((p) => Math.hypot(p.x - x, p.z - z))));
      }
      if (bare > 1.6) bad.push(`a place in the strip is ${bare.toFixed(2)} m from the nearest bush`);
      // from the path to the strip the long pile hides him from her, wherever on her stand she leans
      const her = l.spawns.enemies.find((e) => e.id === Q.archer.id)!;
      const lean = Q.archer.stand.lean;
      const eyes = [[0, 0], [lean, lean], [lean, -lean], [-lean, lean], [-lean, -lean]].map(([x, z]) => ({ x: her.pos.x + x, y: her.pos.y + NINJA.eyeHeight, z: her.pos.z + z }));
      const mouth = LEFT_PATH.filter(([x, z]) => x > 0 && z > 26 && z < 27)[0];
      const seen = along([mouth, STRIP_IN[0]], 12).filter(([x, z]) => eyes.some((eye) => [0.35, 0.9].some((h) => ph.lineOfSight(eye, { x, y: ph.terrainHeight(x, z) + h, z }))));
      if (seen.length) bad.push(`she sees him on ${seen.length} of 13 steps from the path into the strip`);
      // (printed: a man who stands up at the foot of her stand, from the second sentry's round)
      const stands = along(Q.second.round, 4).filter(([x, z]) => [1.1, 1.7].some((h) => ph.lineOfSight({ x, y: ph.terrainHeight(x, z) + NINJA.eyeHeight, z }, { x: FOOT[0], y: ph.terrainHeight(...FOOT) + h, z: FOOT[1] })));
      // A RUNNER in it, she alone at her post: she must notice him, every time
      const runs = Array.from({ length: 10 }, (_, k) => {
        const from = LEFT_PATH.slice(LEFT_PATH.indexOf(mouth) - 4, LEFT_PATH.indexOf(mouth) + 1);
        const pts: Pts = [...from, ...STRIP_IN];
        const s = stage(l, pts, (id) => id === Q.archer.id);
        const woke: string[] = [];
        s.sim.events.on('awareness', (e) => { if (e.level !== 'unaware') woke.push(`${e.level} by ${e.reason ?? 'no reason given'}`); });
        for (let t = 0; t < k * 180; t++) s.step(null);
        let [i, n] = [1, 0];
        for (; i < pts.length && s.player.alive() && n < 60 * 20; n++) {
          if (Math.hypot(pts[i][0] - s.player.pos.x, pts[i][1] - s.player.pos.z) < 0.6) { i++; continue; }
          s.step(toward(s.player, pts[i][0], pts[i][1], 'run', n * FIXED_DT));
        }
        return { secs: n * FIXED_DT, there: i >= pts.length, woke };
      });
      const length = along([mouth, ...STRIP_IN], 1).reduce((t, p, k, a) => (k ? t + Math.hypot(p[0] - a[k - 1][0], p[1] - a[k - 1][1]) : 0), 0);
      console.log(`QUIET seed ${seed}, the strip: ${boxes.length} boxes, ${nearest.toFixed(2)} m off the path's middle; ${bushes.filter((p) => boxes.some((b) => gap(p.x, p.z, b) === 0)).length} bushes in it, nowhere farther than ${bare.toFixed(2)} m from one; the second sentry sees a man who stands at its end from ${stands.length} points of his round; at a run ${length.toFixed(0)} m of it: ${runs.map((r) => `${r.there ? '' : 'NOT THROUGH, '}${r.secs.toFixed(1)} s, she ${r.woke.join(', ') || 'NOTICES NOTHING'}`).join(' | ')}`);
      if (runs.some((r) => !r.woke.length)) bad.push(`a runner passes through it unnoticed in ${runs.filter((r) => !r.woke.length).length} of ${runs.length}`);
      expect(bad).toEqual([]);
    }, 600_000);
    // (the Mechanics Lead's bars, 2026-12-23: the LEFT path at a RUN, hearts lost at the median. The sprint and the right path are printed only)
    it.runIf(ARCHERS_KEEP_THEIR_BOX)('a runner who dodges', () => {
      const l = build(seed);
      const bad: string[] = [];
      const bar: Record<Who, number> = { decent: 1, ordinary: 2 };
      for (const who of ['decent', 'ordinary'] as const)
        for (const [side, pace] of [['left', 'run'], ['left', 'sprint'], ['right', 'run'], ['right', 'sprint']] as const) {
          const xs = dodgers(l, seed, side, pace, who);
          const judged = side === 'left' && pace === 'run';
          const lost = median(xs.map((x) => x.lost));
          console.log(`QUIET seed ${seed}, the ${side === 'left' ? 'left' : 'RIGHT'} path at a ${pace}, the ${who} player${judged ? '' : ' (printed only)'}: there ${xs.filter((x) => x.there).length}/${xs.length}, ${(xs.reduce((t, x) => t + x.secs, 0) / xs.length).toFixed(1)} s; hearts lost per pass median ${lost}${judged ? ` (asked: at most ${bar[who]})` : ''}, worst ${Math.max(...xs.map((x) => x.lost))} (${xs.map((x) => x.lost).join(' ')}); warnings he could notice ${xs.reduce((t, x) => t + x.strikes, 0)}, answered ${xs.reduce((t, x) => t + x.answered, 0)}`);
          if (judged && lost > bar[who]) bad.push(`left, ${pace}, ${who}: ${lost} hearts at the median, at most ${bar[who]} asked`);
          if (side === 'right') continue;
          const hits = xs.flatMap((x, k) => x.arrows.hits.map((h) => ({ ...h, pass: k + 1 })));
          const says = hits.map((h) => `#${h.pass} at ${h.at}: ${h.secs.toFixed(2)} s from her warning to the hit, in his picture ${h.seen.toFixed(2)} (clear to see ${h.clear.toFixed(2)}), outside it with the edge mark ${h.edge.toFixed(2)}`);
          console.log(`QUIET seed ${seed}, her arrows on the left at a ${pace}, the ${who} player: ${xs.reduce((t, x) => t + x.arrows.shot, 0)} shot, ${hits.length} hit him${says.length ? `: ${says.join('; ')}` : ''}`);
          // (the split: how often each kind, its seconds rounded to a tenth)
          const kinds = new Map<string, number>();
          for (const w of xs.flatMap((x) => x.split)) { const k = w.replace(/(\d+\.\d)\d/g, '$1'); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
          console.log(`QUIET seed ${seed}, THE SPLIT of her arrows at a ${pace}, the ${who} player: ${[...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} x ${k}`).join(' | ') || 'none shot'}`);
          hits.forEach((h, k) => { if (Math.max(h.seen, h.edge) < 0.5 - 1e-6) bad.push(`left, ${pace}, ${who}: an arrow with too little warning, ${says[k]}`); });
        }
      const rolls = Array.from({ length: 20 }, (_, k) => arrowRoller(l, LEFT_PATH, k * 23));
      const sum = (f: (r: (typeof rolls)[number]) => number) => rolls.reduce((t, r) => t + f(r), 0);
      console.log(`QUIET seed ${seed}, her arrows alone, at a run, each answered with a roll the way he runs 0.1 s before it lands: ${sum((r) => r.shot)} shot in ${rolls.length} passes, ${sum((r) => r.answered)} answered, ${sum((r) => r.shot - r.hit)} miss him, ${sum((r) => r.hit)} hit; per pass (hit of shot) ${rolls.map((r) => `${r.hit}/${r.shot}`).join(' ')}; there ${rolls.filter((r) => r.there).length}/${rolls.length}`);
      expect(bad).toEqual([]);
    }, 2_400_000);
    // (the Mechanics Lead's ruling: who is merely awake is printed; the limit of two counts who comes for him or attacks him, see `Together`)
    it.runIf(ARCHERS_KEEP_THEIR_BOX)('at most two of the four engaged at once behind a runner', () => {
      const l = build(seed);
      const bad: string[] = [];
      for (const pace of ['sprint', 'run'] as const)
        for (const [n, xs] of [[`at a ${pace}`, leftRuns(l, seed, pace)], [`at a ${pace}, the decent player`, dodgers(l, seed, 'left', pace, 'decent')], [`at a ${pace}, the ordinary player`, dodgers(l, seed, 'left', pace, 'ordinary')]] as [string, Runner[]][]) {
          const awake = xs.reduce((a, b) => (b.four.most > a.four.most ? b : a)).four;
          const worst = xs.reduce((a, b) => (b.four.engaged > a.four.engaged ? b : a)).four;
          console.log(`QUIET seed ${seed}, at once on the left ${n}: awake per pass ${xs.map((x) => x.four.most).join(' ')}, the most: ${awake.who || 'nobody'} (alert at once, at most ${Math.max(...xs.map((x) => x.four.alert))}); ENGAGED per pass ${xs.map((x) => x.four.engaged).join(' ')}, the most: ${worst.engagedWho || 'nobody'}`);
          if (worst.engaged > 2) bad.push(`${n}: ${worst.engagedWho}`);
        }
      for (const pace of ['sprint', 'run'] as const) console.log(`QUIET seed ${seed}, awake at once on the RIGHT at a ${pace}: per pass ${rightRuns(l, seed, pace).map((x) => x.most).join(' ')}`);
      expect(bad).toEqual([]);
    }, 1_200_000);
    it.runIf(ARCHERS_KEEP_THEIR_BOX)('no warning begins on the stones', () => {
      const l = build(seed);
      const bad: string[] = [];
      for (const pace of ['run', 'sprint'] as const)
        for (const [n, xs] of [[`at a ${pace}`, leftRuns(l, seed, pace)], [`at a ${pace}, dodging`, dodgers(l, seed, 'left', pace, 'decent')]] as [string, Runner[]][]) {
          const on = xs.flatMap((x) => x.struck).filter((x) => x.includes('STONES'));
          console.log(`QUIET seed ${seed}, onto the stones ${n}: awake as he sets foot there, per pass: ${xs.map((x) => (x.four.atStones ? x.four.atStones.join('+') || 'nobody' : 'not there')).join(' | ')}; warnings begun there: ${on.join(', ') || 'none'}`);
          bad.push(...on.map((x) => `${n}: ${x}`));
          if (!xs.some((x) => x.four.atStones)) bad.push(`${n}: nobody reached the stones`);
        }
      expect(bad).toEqual([]);
    }, 1_200_000);
    it('back from the stones, the way the user ran past him: the white one notices every runner before he is past', () => {
      // (the user, 2026-12-23: "I ran straight past the white ninja in the summer maze and he did not notice me")
      const l = build(seed);
      const east = LEFT_PATH.filter(([x, z]) => x > -30 && z > 48).slice().reverse();
      const him = l.spawns.enemies.find((e) => e.id === Q.white.id)!.pos;
      const bad: string[] = [];
      // (hopping too, the way a player runs who wants not to be heard: a hop out of a run is as loud as the run)
      for (const pace of ['run', 'sprint'] as const) for (const hops of [false, true]) {
        const ahead: number[] = [];
        const said: string[] = [];
        let late = 0;
        for (let k = 0; k < 20; k++) {
          const st = stage(l, east, (id) => id === Q.white.id);
          const white = st.foes[0];
          for (let n = 0; n < k * 23; n++) st.step(emptyInput());
          let [i, seen, before] = [1, false, false];
          for (let n = 0; i < east.length && st.player.alive() && n < 60 * 40; n++) {
            const [x, z] = east[i];
            if (Math.hypot(x - st.player.pos.x, z - st.player.pos.z) < 1.6) { i++; continue; }
            const inp = toward(st.player, x, z, pace, n * FIXED_DT);
            if (hops && (n + k * 7) % 45 === 20) inp.pressed.jump = inp.down.jump = true;
            st.step(inp);
            if (white.awareness() !== 'unaware') {
              seen = true;
              // (past him: farther along the way than the point of it that is nearest to his post)
              const at = (p: { x: number; z: number }) => east.reduce((m, [a, b], j) => { const d = Math.hypot(a - p.x, b - p.z); return d < m.d ? { d, j } : m; }, { d: Infinity, j: 0 }).j;
              const [mine, his] = [at(st.player.pos), at(him)];
              const way = (a: number, b: number) => { let w = 0; for (let j = Math.min(a, b) + 1; j <= Math.max(a, b); j++) w += Math.hypot(east[j][0] - east[j - 1][0], east[j][1] - east[j - 1][1]); return a <= b ? w : -w; };
              const m = way(mine, his);
              before = m > 0;
              ahead.push(m);
              said.push(`(${st.player.pos.x.toFixed(1)}, ${st.player.pos.z.toFixed(1)})`);
              break;
            }
          }
          if (!seen || !before) late++;
          if (st.struck.some((q) => q.includes('STONES'))) bad.push(`${pace} #${k}: he strikes at him on the stones`);
        }
        console.log(`QUIET seed ${seed}, back from the stones at a ${pace}${hops ? ', hopping' : ''}: the white one notices him in ${ahead.length} of 20, ${ahead.length ? `${median(ahead).toFixed(1)} m of way before he is level with him at the median, ${Math.min(...ahead).toFixed(1)} at the least` : 'never'}; past him or unnoticed in ${late}; at ${said.slice(0, 4).join(' ')}`);
        if (late) bad.push(`at a ${pace}${hops ? ', hopping' : ''}: ${late} of 20 got past him`);
      }
      expect(bad).toEqual([]);
    }, 1_200_000);
    it.runIf(ARCHERS_KEEP_THEIR_BOX)('a sneaking player with eyes', () => {
      const l = build(seed);
      const covers = coversOf(l);
      const xs = Array.from({ length: 10 }, (_, k) => sneaker(l, covers, k * 47, seed * 1000 + k));
      // (the white one's ambush is no notice: he is fought; but awake with another he counts)
      const good = xs.filter((x) => x.there && x.four.most <= 1);
      console.log(`QUIET seed ${seed}, sneaking with eyes: ${good.length} of ${xs.length} as they should be; cover beside ${covers.filter((c) => c).length} path points; ${xs.map((x) => `[${x.there ? 'there' : `NOT THERE, at ${x.at}`} ${x.secs.toFixed(0)} s; noticed by ${x.noticed.join('+') || 'nobody'}; first awake: ${x.wakings.join(', then ') || 'nobody'}; the strip: ${x.strip}; took ${x.taken.join('+') || 'nobody'}; together ${x.four.most}: ${x.four.who || 'nobody'}; hearts lost ${x.lost}]`).join(' ')}`);
      expect(good.length).toBeGreaterThanOrEqual(9);
    }, 1_800_000);
  });
