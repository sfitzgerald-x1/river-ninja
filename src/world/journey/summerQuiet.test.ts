// THE LEFT PATH's FOUR (summerWood.ts `quiet`; the Mechanics Lead's conditions, 2026-12-22): each a group of his own, apart, off the
// growth, out of reach of the right path; the stones and the footbridge are quiet; and the white ninja never strikes a man on the stones.
import type { BenchEvent } from '../../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../../mechanics/combat/fighter';
import { ARCHER, NINJA } from '../../mechanics/shared/tuning';
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import { LEFT_PATH, SUMMER_WOOD, SUMMER_WOOD_ON } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const Q = SUMMER_WOOD.quiet;
const FOUR = [Q.first.id, Q.archer.id, Q.second.id, Q.white.id];
const OUT = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
/** where the stones begin, and his first step ashore behind them */
const onStones = (p: Vec3) => p.x < -21.5 && p.x > -43.5 && p.z > 71 && p.z < 100;
const along = (a: readonly (readonly number[])[], n = 12) => a.slice(1).flatMap((b, k) => Array.from({ length: n + 1 }, (_, i) => [a[k][0] + ((b[0] - a[k][0]) * i) / n, a[k][1] + ((b[1] - a[k][1]) * i) / n]));

function build(seed: number): Level {
  SUMMER_TOWN_ON.on = SUMMER_WOOD_ON.on = FALLS_HILL_ON.on = RING_GROUND_ON.on = true;
  (Q as { on: boolean }).on = true;
  return buildJourney(seed);
}

/** how many of THE FOUR are awake at once (as `up` below: anything but unaware), who, and how many of them were `alert`; and who was awake
 *  as he set foot on the stones */
class Together {
  most = 0;
  who = '';
  alert = 0;
  atStones: number[] | null = null;
  private readonly four: Actor[];
  constructor(foes: readonly Actor[]) { this.four = foes.filter((a) => (FOUR as readonly number[]).includes(a.id)); }
  see(him: Vec3): void {
    const up = this.four.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware');
    if (up.length > this.most) [this.most, this.who] = [up.length, up.map((a) => `${a.id} ${a.awareness()}`).join(' + ')];
    this.alert = Math.max(this.alert, up.filter((a) => a.awareness() === 'alert').length);
    if (!this.atStones && onStones(him)) this.atStones = up.map((a) => a.id);
  }
  /** the numbers alone: the passes are kept, their worlds are not */
  done() { return { most: this.most, who: this.who, alert: this.alert, atStones: this.atStones }; }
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
  const four = new Together(foes);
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

/** the real player at the head of `pts`, the game's camera behind him, everyone in, and every event kept for the fighter */
function stage(L0: Level, pts: Pts) {
  const L = structuredClone(L0);
  const ph = new PhysicsWorld(L);
  L.spawns.player = { x: pts[0][0], y: ph.groundHeight(pts[0][0], pts[0][1], 30).y, z: pts[0][1] };
  L.spawns.playerYaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.id >= 2040 && e.id <= 2060));
  const foes = (sim.actors as Actor[]).filter((a) => a.id >= 2040 && a.id <= 2060);
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  let log: BenchEvent[] = [];
  sim.events.onAny((type, p) => { log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }); });
  const [struck, hurt]: [string[], { lost: number }] = [[], { lost: 0 }];
  sim.events.on('enemyTelegraph', (e) => { struck.push(`${e.enemyId}${onStones(player.pos) ? ' ON THE STONES' : ''}`); });
  sim.events.on('playerDamaged', (e) => { hurt.lost += e.amount; });
  return { sim, player, foes, eye, struck, hurt, four: new Together(foes), step: (i: InputState | null) => { sim.step(eye.see(i), FIXED_DT); }, events: () => { const l = log; log = []; return l; } };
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

/** A RUNNER WHO DODGES: he runs his line and strikes nobody. His rolls are the shared fighter's (fighter.ts): a warning begun within 5 m,
 *  or out of a portal (the white one's stands up to 7.5 m off), is answered 0.15 s before the blow, one in five missed by its seeded
 *  dice; its swords are replaced by the running, and he rolls the way he runs. */
function dodger(L0: Level, pts: Pts, pace: 'run' | 'sprint', delay: number, seed: number) {
  const s = stage(L0, pts);
  let go = emptyInput();
  const bot = fighterBot({ eye: s.eye, seed, physics: s.sim.physics, view: viewOf(s.foes), notice: beforeBlow(0.15, 'moving'), windupWithin: 5, miss: 0.2, swords: () => () => go });
  for (let k = 0; k < delay; k++) s.step(null);
  let [i, n] = [1, 0];
  for (; i < pts.length && s.player.alive() && n < 60 * 60; n++) {
    if (Math.hypot(pts[i][0] - s.player.pos.x, pts[i][1] - s.player.pos.z) < 1.6) { i++; continue; }
    go = toward(s.player, pts[i][0], pts[i][1], pace, n * FIXED_DT);
    s.step(bot.decide(senseFor(s.sim, s.player, s.foes.filter((a) => a.hp() > 0 && a.awareness() !== 'unaware'), s.events())) ?? go);
    s.four.see(s.player.pos);
  }
  return { there: i >= pts.length, secs: n * FIXED_DT, lost: s.hurt.lost, struck: s.struck, four: s.four.done(), answered: bot.strikes.filter((k) => k.askedAt !== null).length, strikes: bot.strikes.length };
}
const dodgers = (l: Level, seed: number, side: 'left' | 'right', pace: 'run' | 'sprint') => once(`dodger ${side} ${pace} ${seed}`, () => Array.from({ length: 20 }, (_, k) => dodger(l, side === 'left' ? LEFT_PATH : rightOf(), pace, k * 23, seed * 1000 + k)));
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

const [BACK, HEAD_START, REACH] = [(110 * Math.PI) / 180, 17.5, 2]; // (HEAD_START: they see 16 m; at 17.5 he begins to mind them)
/** A SNEAKING PLAYER WITH EYES: he sneaks along the path. A sentry ahead who faces him he awaits in cover, 12 m or more short of him if he
 *  can; one who shows his back he follows, if he can reach him before he turns (he has watched the round), and takes him: ATTACK, on the
 *  HUD's 'Assassinate'. Past the archer he goes while she looks the other way. Whoever notices him he fights, with the shared fighter. */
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
  const onward = () => { const p = pts[Math.min(k + 2, pts.length - 1)]; return go(p[0], p[1]); };
  /** out of everybody's sight, where he is or in the nearest growth */
  const hide = () => {
    if (denseDepth(sim, player.pos) >= 0.3 || !foes.some((a) => unaware(a) && a.id !== Q.white.id && lineTo(a, player.pos))) return still();
    const near = covers.slice(Math.max(0, k - 4), k + 5).filter((c): c is readonly [number, number] => c !== null).sort((a, b) => Math.hypot(a[0] - player.pos.x, a[1] - player.pos.z) - Math.hypot(b[0] - player.pos.x, b[1] - player.pos.z))[0];
    return near ? go(near[0], near[1]) : still();
  };
  /** may he show himself on the next 5 m, for all the archer sees? Only while she looks elsewhere, and has not done so for long */
  const pastArcher = (): boolean => {
    if (!unaware(archer)) return true;
    const open = [{ x: player.pos.x, z: player.pos.z }, ...pts.slice(k + 1, k + 7).map(([x, z]) => ({ x, z }))].filter((p) => lineTo(archer, p));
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
    if (foes.some((a) => a.hp() > 0 && a.awareness() === 'suspicious')) { stalked = null; return hide(); }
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
  return { there: arrived(), secs: n * FIXED_DT, noticed: [...noticed].sort(), taken, four: s.four.done(), struck: s.struck, lost: s.hurt.lost, at: `(${player.pos.x.toFixed(0)}, ${player.pos.z.toFixed(0)})` };
}

for (const seed of [1, 8])
  describe(`the left path's four, seed ${seed}`, () => {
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
      // the find (38, 71): nobody within 16 m; and the archer has no line to anyone on the right path, chest or head, as far as she sees once alarmed (she draws at 30 m at most)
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
      expect(seen[Q.archer.id], 'the archer sees the right path here').toEqual([]);
    }, 300_000);
    it('the passes', () => {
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
    it('a runner who dodges', () => {
      const l = build(seed);
      const bad: string[] = [];
      for (const pace of ['sprint', 'run'] as const) {
        const [left, right] = (['left', 'right'] as const).map((side) => dodgers(l, seed, side, pace));
        for (const [n, xs] of [['left', left], ['RIGHT', right]] as const) console.log(`QUIET seed ${seed}, the ${n} path at a ${pace}, dodging 4 in 5: there ${xs.filter((x) => x.there).length}/${xs.length}, ${(xs.reduce((t, x) => t + x.secs, 0) / xs.length).toFixed(1)} s; hearts lost per pass median ${median(xs.map((x) => x.lost))}, worst ${Math.max(...xs.map((x) => x.lost))} (${xs.map((x) => x.lost).join(' ')}); strikes ${xs.reduce((t, x) => t + x.strikes, 0)}, answered ${xs.reduce((t, x) => t + x.answered, 0)}`);
        if (Math.max(...left.map((x) => x.lost)) > 1) bad.push(`left, ${pace}: a pass loses ${Math.max(...left.map((x) => x.lost))} hearts`);
        if (median(left.map((x) => x.lost)) > median(right.map((x) => x.lost))) bad.push(`left, ${pace}: the median ${median(left.map((x) => x.lost))} is above the right's ${median(right.map((x) => x.lost))}`);
      }
      expect(bad).toEqual([]);
    }, 1_200_000);
    it('at most two of the four awake at once behind a runner', () => {
      const l = build(seed);
      const bad: string[] = [];
      for (const pace of ['sprint', 'run'] as const)
        for (const [n, xs] of [[`at a ${pace}`, leftRuns(l, seed, pace)], [`at a ${pace}, dodging`, dodgers(l, seed, 'left', pace)]] as [string, Runner[]][]) {
          const worst = xs.reduce((a, b) => (b.four.most > a.four.most ? b : a)).four;
          console.log(`QUIET seed ${seed}, awake at once on the left ${n}: per pass ${xs.map((x) => x.four.most).join(' ')}; the most: ${worst.who || 'nobody'}; of them alert at once, at most ${Math.max(...xs.map((x) => x.four.alert))}`);
          if (worst.most > 2) bad.push(`${n}: ${worst.who}`);
        }
      for (const pace of ['sprint', 'run'] as const) console.log(`QUIET seed ${seed}, awake at once on the RIGHT at a ${pace}: per pass ${rightRuns(l, seed, pace).map((x) => x.most).join(' ')}`);
      expect(bad).toEqual([]);
    }, 1_200_000);
    it('no warning begins on the stones', () => {
      const l = build(seed);
      const bad: string[] = [];
      for (const pace of ['run', 'sprint'] as const)
        for (const [n, xs] of [[`at a ${pace}`, leftRuns(l, seed, pace)], [`at a ${pace}, dodging`, dodgers(l, seed, 'left', pace)]] as [string, Runner[]][]) {
          const on = xs.flatMap((x) => x.struck).filter((x) => x.includes('STONES'));
          console.log(`QUIET seed ${seed}, onto the stones ${n}: awake as he sets foot there, per pass: ${xs.map((x) => (x.four.atStones ? x.four.atStones.join('+') || 'nobody' : 'not there')).join(' | ')}; warnings begun there: ${on.join(', ') || 'none'}`);
          bad.push(...on.map((x) => `${n}: ${x}`));
          if (!xs.some((x) => x.four.atStones)) bad.push(`${n}: nobody reached the stones`);
        }
      expect(bad).toEqual([]);
    }, 1_200_000);
    it('a sneaking player with eyes', () => {
      const l = build(seed);
      const covers = coversOf(l);
      const xs = Array.from({ length: 10 }, (_, k) => sneaker(l, covers, k * 47, seed * 1000 + k));
      // (the white one's ambush is no notice: he is fought; but awake with another he counts)
      const good = xs.filter((x) => x.there && x.four.most <= 1);
      console.log(`QUIET seed ${seed}, sneaking with eyes: ${good.length} of ${xs.length} as they should be; cover beside ${covers.filter((c) => c).length} path points; ${xs.map((x) => `[${x.there ? 'there' : `NOT THERE, at ${x.at}`} ${x.secs.toFixed(0)} s; noticed by ${x.noticed.join('+') || 'nobody'}; took ${x.taken.join('+') || 'nobody'}; together ${x.four.most}: ${x.four.who || 'nobody'}; hearts lost ${x.lost}]`).join(' ')}`);
      expect(good.length).toBeGreaterThanOrEqual(9);
    }, 1_800_000);
  });
