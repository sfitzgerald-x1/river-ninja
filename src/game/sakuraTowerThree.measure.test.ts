// CAN THE WATCHTOWER CAMP BE WON WITH THREE SHURIKENS, by the stair and by throwing? One line a row, a grade and a hand, `TOWER3 …`.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
//
// HOW A HAND IS FILLED AGAIN (playerCombat.ts, `update`): by time alone, one shuriken every COMBAT.shurikenRegen (2.5 s) while it is short of its
// maximum. The clock starts with the first one missing, and later throws do not set it back. No kill gives one and none is picked up again; a throw
// that never left the hand comes back. (A bell and a respawn fill it: neither happens here.) So the FOURTH throw of a hand of 3 costs a wait.
// HOW A THROW IS AIMED: DEPTH.throwAuto is on in the game. A foe who has noticed him, near the crosshair and in sight, is aimed at by the game itself,
// led by her own speed; one who has not, within 8 degrees of it. So most of a hand's error of 1.2 degrees never reaches the shuriken. The error is
// put into the camera, as a player's is, and each line says how far off her chest his crosshair was and how far off the shuriken flew.
// THE GRADES: no `averageBot` exists. phase.measure.test.ts calls `decentBot` the average; below it bench.ts has the mashers, of which `panicBot` alone
// dodges at all (a roll 0.25 s after a hit). Neither ever throws, and neither answers an ARROW: where this file's script leads him, the decent one
// rolls from it (0.25 s after he saw it, one in five missed, as decentBot misses), the panicking one after a hit.
import { beforeAll, describe, expect, it } from 'vitest';
import { cameraPasses, ThirdPersonCamera } from '../core/camera';
import type { Actor, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { distXZ, Rng, yawOf, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BANDIT_AI } from '../mechanics/bandit/bandit';
import { GroundPlanner, isPartial } from '../mechanics/bandit/groundPath';
import { decentBot, hintFor, panicBot, type BenchEvent, type BotMaker, type BotSense } from '../mechanics/combat/bench';
import { angleTo, chestOf } from '../mechanics/shared/targeting';
import { COMBAT, MOVE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), DEAD = new Set(['dead', 'assassinated']), DEG = Math.PI / 180;
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

const ARCHER = 2509, BANDITS = [2507, 2508], HANDS = [3, 5] as const;
const ROW = {
  /** where he starts, and ± m on it by the seed; hearts; s a run lasts; the bar: this share of the runs won, and hearts more lost with 3 than with 5 */
  start: [54, -79.6], jitter: 0.3, hearts: 4, limit: 180, won: 0.8, more: 1,
  /** s between throws; degrees of a hand's error in yaw and in pitch (normal, one sigma) */
  every: 0.6, scatter: 1.2,
  /** out of her sight: m he goes for it, and how many he has in his hand when he comes back */
  cover: 8, back: 1,
  /** m: a roused bandit this near ends the throwing before the fight; and from here on her own level he fights her as the bot does */
  near: 4, sword: 4.5,
  /** s from seeing an arrow (or her draw) to rolling, ±, the share he misses, and m from his chest it must pass within */
  react: 0.25, wobble: 0.04, miss: 0.2, arrow: 0.8,
  /** m between the places in the clearing (sakuraTower.test.ts) */
  grid: 1.5,
};
type Way = 'stair' | 'throw' | 'first' | 'bot';
type Grade = 'decent' | 'panic';
const GRADES: Record<Grade, BotMaker> = { decent: decentBot(hintFor()), panic: panicBot };

describe.runIf(env.MEASURE === '1')('the watchtower camp with three shurikens', () => {
  const K = S.watch, stairZ = (K.stair.z0 + K.stair.z1) / 2;
  let level: Level, physics: PhysicsWorld, plan: GroundPlanner, places: Vec3[];
  const ground = (x: number, z: number): Vec3 => ({ x, y: physics.terrainHeight(x, z), z });
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
    physics = new PhysicsWorld(level);
    plan = new GroundPlanner(physics, 0.35, 1.7, BANDIT_AI.maxDrop);
    // (the open ground of the clearing, as sakuraTower.test.ts looks for it)
    const [cx, cz, r] = S.clearings.hollow;
    places = [];
    for (let x = cx - r; x <= cx + r; x += ROW.grid) for (let z = cz - r; z <= K.stair.z0 - 1.5; z += ROW.grid) {
      const q = ground(x, z);
      if (Math.hypot(x - cx, z - cz) <= r - 0.6 && physics.isFree({ min: { x: x - 0.4, y: q.y + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: q.y + 1.8, z: z + 0.4 } })) places.push(q);
    }
  }, 300_000);

  /** room for a shuriken from a to b: the middle of its way, both sides and its under side */
  const clearLine = (a: Vec3, b: Vec3) => {
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, r = COMBAT.shurikenRadius, sx = (-(b.z - a.z) / l) * r, sz = ((b.x - a.x) / l) * r;
    return [[0, 0, 0], [sx, 0, sz], [-sx, 0, -sz], [0, -r, 0]].every(([x, y, z]) => physics.lineOfSight({ x: a.x + x, y: a.y + y, z: a.z + z }, { x: b.x + x, y: b.y + y, z: b.z + z }));
  };

  const play = (way: Way, grade: Grade, hand: number, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), log: BenchEvent[] = [];
    const at = ground(ROW.start[0] + rng.range(-ROW.jitter, ROW.jitter), ROW.start[1] + rng.range(-ROW.jitter, ROW.jitter));
    const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: 0 } });
    components.setShurikenMax(hand, false);
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === ARCHER || BANDITS.includes(e.id)));
    const men = BANDITS.map((id) => sim.actors.find((a) => a.id === id)!), she = sim.actors.find((a) => a.id === ARCHER)!, all = [...men, she];
    // (a stream of its own for the script: the bot's draws are not shifted by it)
    const dice = new Rng(seed * 6151 + 29), bot = GRADES[grade](rng), lift = chestOf(p).y - p.pos.y, chestAt = (q: Vec3): Vec3 => ({ x: q.x, y: q.y + lift, z: q.z });
    const out = { hp0: p.hp(), hand0: p.hud().shuriken, lost: 0, byHer: 0, thrown: 0, early: 0, hits: 0, blades: 0, empty: 0, wait: 0, blind: 0, line: false, reached: false, noticed: false, hand: [] as number[], flew: [] as number[] };
    let opening = way === 'first', drawSeen = Infinity;
    const sees = (a: Actor) => physics.lineOfSight(chestOf(p), chestOf(a)), reaction = () => ROW.react + dice.range(-ROW.wobble, ROW.wobble);
    sim.events.onAny((type, e) => log.push({ type, p: e as unknown as Record<string, unknown>, time: sim.time }));
    sim.events.on('playerDamaged', (e) => { out.lost += e.amount; });
    sim.events.on('hit', (e) => {
      if (e.targetId === p.id && e.attackerId === ARCHER) out.byHer += e.damage;
      if (e.targetId === ARCHER && e.attackerId === p.id) { if (e.kind === 'shuriken') out.hits++; else out.blades++; }
    });
    sim.events.on('throw', (e) => {
      if (e.ownerId !== p.id) return;
      out.thrown++;
      if (opening) out.early++;
      const l = Math.hypot(e.vel.x, e.vel.y, e.vel.z) || 1;
      out.flew.push(angleTo(e.pos, { x: e.vel.x / l, y: e.vel.y / l, z: e.vel.z / l }, chestOf(she)) / DEG);
    });
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === ARCHER && e.kind === 'shoot') drawSeen = sees(she) ? sim.time + reaction() : Infinity; });

    // ---- the bot's senses, as sakuraRows.measure.test.ts gives them
    const sense = (foes: Actor[], events: BenchEvent[]): BotSense => {
      const hud = p.hud();
      return {
        t: sim.time, me: p.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt, events,
        enemies: foes.filter((q) => q.alive()).map((q) => q.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: sim.projectiles.map((q) => q.view()).filter((v) => v.owner !== p.faction && !v.stuck),
        dist: (v) => distXZ(v.pos, p.pos), chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (q, down = [], pressed = [], released = []) => {
          const f = chestOf(p), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
          const i = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
          i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
          return i;
        },
      };
    };

    // ---- what the script does: roll, walk, stand, throw
    const toHer = () => Math.atan2(she.pos.x - p.pos.x, she.pos.z - p.pos.z), stand = () => scriptedInput([], [], [], toHer());
    /** on her stair or her floor, or right at its foot (its solids go down into the ground: nobody is under it) */
    const onStair = (q: Vec3) => q.x > K.stair.x0 - 1.6 && q.x < K.tower.x1 && Math.abs(q.z - stairZ) < 1.4;
    const arrows = new Map<number, number>();
    let rollAt = Infinity;
    /** a roll, if one is due: to the side (on the stair: on, for it has no rail) */
    const roll = (): InputState | null => {
      let due = false;
      if (grade === 'panic') { if (sim.time >= rollAt) { due = true; rollAt = Infinity; } }
      else for (const q of sim.projectiles) {
        const v = q.view(), me = chestOf(p);
        if (v.owner === p.faction || v.stuck) continue;
        if (!arrows.has(v.id) && physics.lineOfSight(me, v.pos)) arrows.set(v.id, dice.next() < ROW.miss ? Infinity : Math.min(sim.time + reaction(), drawSeen));
        const d = { x: me.x - v.pos.x, y: me.y - v.pos.y, z: me.z - v.pos.z }, s2 = v.vel.x ** 2 + v.vel.y ** 2 + v.vel.z ** 2 || 1;
        const t = (d.x * v.vel.x + d.y * v.vel.y + d.z * v.vel.z) / s2, off = Math.hypot(d.x - v.vel.x * t, d.y - v.vel.y * t, d.z - v.vel.z * t);
        if (sim.time >= (arrows.get(v.id) ?? Infinity) && t > 0 && t <= MOVE.dodgeIFrameStart + FIXED_DT * 2 && off < ROW.arrow) { due = true; arrows.set(v.id, Infinity); }
      }
      return due ? scriptedInput([onStair(p.pos) ? 'forward' : dice.next() < 0.5 ? 'left' : 'right'], ['dodge'], [], toHer()) : null;
    };
    let route: { to: Vec3; at: number; way: Vec3[]; k: number } | null = null, held = { pos: { ...p.pos }, since: 0, last: -1 };
    const go = (q: { x: number; z: number }): InputState => {
      // (a second without headway: he hops)
      if (sim.time - held.last > 0.2 || distXZ(held.pos, p.pos) > 0.4) held = { pos: { ...p.pos }, since: sim.time, last: sim.time };
      held.last = sim.time;
      const hop = sim.time - held.since > 1;
      if (hop) held.since = sim.time;
      return scriptedInput(['forward'], hop ? ['jump'] : [], [], Math.atan2(q.x - p.pos.x, q.z - p.pos.z));
    };
    const walk = (to: Vec3): InputState => {
      if (!route || sim.time - route.at > 1.5 || distXZ(route.to, to) > 1) {
        const r = plan.path({ ...p.pos }, to, 0.9);
        route = { to: { ...to }, at: sim.time, way: Array.isArray(r) ? [...r, to] : isPartial(r) ? r.partial : [to], k: 0 };
      }
      const { way: w } = route;
      while (route.k < w.length - 1 && (distXZ(w[route.k], p.pos) < 0.6 || distXZ(w[route.k + 1], p.pos) < distXZ(w[route.k], w[route.k + 1]))) route.k++;
      return roll() ?? go(w[route.k] ?? to);
    };
    /** the throw through the game's own camera: the crosshair on her chest as she stands (no lead), off by his hand's error */
    const shot = (): InputState => {
      const chest = chestOf(she), cam = new ThirdPersonCamera();
      for (let k = 0; k < 12; k++) { // (turning moves the shoulder, and so the line)
        cam.follow(p.pos, 1, null);
        const d = { x: chest.x - cam.target.x, y: chest.y - cam.target.y, z: chest.z - cam.target.z };
        cam.yaw = yawOf(d);
        cam.pitch = Math.max(cam.minPitch, Math.min(cam.maxPitch, Math.atan2(d.y, Math.hypot(d.x, d.z))));
      }
      const m = Math.sqrt(-2 * Math.log(1 - dice.next())), a = dice.next() * Math.PI * 2, lens = new ThirdPersonCamera(); // (two normal numbers)
      lens.yaw = cam.yaw + m * Math.cos(a) * ROW.scatter * DEG;
      lens.pitch = cam.pitch + m * Math.sin(a) * ROW.scatter * DEG;
      lens.follow(p.pos, 1, physics, { passes: cameraPasses });
      const i = scriptedInput([], ['throw'], [], lens.yaw);
      i.cameraPos = { ...lens.position }; i.cameraPitch = lens.pitch; i.aimDir = lens.forward();
      out.hand.push(angleTo(i.cameraPos, i.aimDir, chest) / DEG);
      return i;
    };

    // ---- the ways
    const nearestOf = (ok: (q: Vec3) => boolean, within = Infinity) => [...places].sort((a, b) => distXZ(a, p.pos) - distXZ(b, p.pos)).find((q) => distXZ(q, p.pos) <= within && ok(q)) ?? null;
    let nextThrow = 0, hiding = false, cover: Vec3 | null = null, spot: { q: Vec3; at: number } | null = null;
    const barred = new Set<Vec3>();
    const throwAtHer = (): InputState => {
      const hand = p.hud().shuriken, her = chestOf(she), hidden = (q: Vec3) => !physics.lineOfSight(her, q);
      if (hand === 0 && !hiding) { hiding = true; cover = hidden(chestOf(p)) ? { ...p.pos } : nearestOf((q) => hidden(chestAt(q)), ROW.cover); }
      if (hiding && hand >= ROW.back) { hiding = false; spot = null; }
      if (hiding) return cover && distXZ(cover, p.pos) > 0.5 ? walk(cover) : roll() ?? stand();
      if (clearLine(chestOf(p), her)) {
        out.line = true;
        spot = null;
        const r = roll();
        if (r) return r;
        if (sim.time < nextThrow) return stand();
        nextThrow = sim.time + ROW.every;
        return shot();
      }
      if (!spot || sim.time - spot.at > 1 || distXZ(spot.q, p.pos) < 0.4) {
        if (spot && distXZ(spot.q, p.pos) < 0.4) barred.add(spot.q); // (he stands there and has none after all)
        const q = nearestOf((c) => !barred.has(c) && clearLine(chestAt(c), her));
        spot = q && { q, at: sim.time };
        if (!q) barred.clear();
      }
      if (spot) return walk(spot.q);
      out.blind += FIXED_DT;
      return roll() ?? stand();
    };
    /** up the middle of her stair (sakuraTower.test.ts: without a jump), then the bot's sword; should she come down, after her */
    const climb = (events: BenchEvent[]): InputState => {
      if (Math.abs(she.pos.y - p.pos.y) < 1 && distXZ(she.pos, p.pos) < ROW.sword && sees(she)) return bot(sense([she], events));
      if (!onStair(she.pos)) return walk(she.pos);
      if (!onStair(p.pos)) return walk(ground(K.stair.x0 - 1, stairZ));
      return roll() ?? go(p.pos.x < K.tower.x0 + 0.5 ? { x: K.tower.x0 + 1, z: stairZ } : she.pos);
    };
    const fight = (foes: Actor[], events: BenchEvent[]): InputState => {
      const near = foes.reduce((a, b) => (distXZ(b.pos, p.pos) < distXZ(a.pos, p.pos) ? b : a));
      return sees(near) || distXZ(near.pos, p.pos) < 2 ? bot(sense(foes, events)) : walk(near.pos); // (the bot walks straight: not round a cart)
    };
    const decide = (events: BenchEvent[]): InputState => {
      if (way === 'bot') return bot(sense(all, events));
      const living = men.filter((m) => m.alive());
      if (opening && (!she.alive() || p.hud().shuriken === 0 || living.some((m) => m.awareness() === 'alert' && distXZ(m.pos, p.pos) < ROW.near))) opening = false;
      if (opening) return throwAtHer();
      if (!living.length) return way === 'stair' ? climb(events) : throwAtHer();
      const i = fight(living, events);
      if (way !== 'stair') i.pressed.throw = i.down.throw = false;
      return i;
    };

    let seen = 0, emptyAt = -1;
    while (sim.time < ROW.limit && p.alive() && all.some((a) => a.alive())) {
      const events = log.slice(seen);
      seen = log.length;
      if (events.some((e) => e.type === 'playerDamaged')) rollAt = sim.time + 0.25;
      sim.step(decide(events), FIXED_DT);
      out.noticed ||= all.some((a) => a.awareness() !== 'unaware');
      out.reached ||= distXZ(she.pos, p.pos) < 2.5 && Math.abs(she.pos.y - p.pos.y) < 1;
      const none = p.hud().shuriken === 0 && she.alive();
      if (none && emptyAt < 0) { emptyAt = sim.time; out.empty++; }
      if (emptyAt >= 0) out.wait = Math.max(out.wait, sim.time - emptyAt);
      if (!none) emptyAt = -1;
    }
    return { ...out, t: sim.time, died: !p.alive(), fell: !she.alive(), won: p.alive() && !all.some((a) => a.alive()) };
  };
  type Run = ReturnType<typeof play>;

  const NAMES: Record<Way, string> = { stair: '1 by the stair', throw: '2 by throwing', first: '3 by throwing first', bot: '4 the bot as it is' };
  /** RUNS runs with each hand, on the same seeds: their lines, and what makes them worthless */
  const row = (way: Way, grade: Grade) => {
    const bad: string[] = [], by = {} as Record<(typeof HANDS)[number], Run[]>;
    for (const hand of HANDS) {
      const r = (by[hand] = Array.from({ length: RUNS }, (_, n) => play(way, grade, hand, 901 + n))), name = `${NAMES[way]}, ${grade}, a hand of ${hand}`;
      const n = (is: (q: Run) => boolean) => r.filter(is).length, hits = sum(r.map((q) => q.hits)), thrown = sum(r.map((q) => q.thrown)), notes: string[] = [];
      if (way === 'bot' && !n((q) => q.reached)) notes.push('IT NEVER GETS TO HER: THIS ROW SAYS NOTHING');
      if (!thrown) notes.push('he threw nothing: his hand made no difference here');
      if (way === 'first') notes.push(`thrown before the fight ${sum(r.map((q) => q.early))}, in ${n((q) => q.early > 0)} runs`);
      console.log(`TOWER3 ${name} | won ${n((q) => q.won)} of ${RUNS} | he died ${n((q) => q.died)}, she fell ${n((q) => q.fell)}, not over in ${ROW.limit} s ${n((q) => !q.won && !q.died)}`
        + ` | hearts lost: median ${med(r.map((q) => q.lost))}, worst ${Math.max(...r.map((q) => q.lost))} (to her: median ${med(r.map((q) => q.byHer))})`
        + ` | all dead after ${med(r.filter((q) => q.won).map((q) => q.t)).toFixed(1)} s (median of those won)`
        + ` | thrown ${thrown}, hits on her ${hits}, with the sword ${sum(r.map((q) => q.blades))}, he got to her in ${n((q) => q.reached)}`
        + ` | hand empty with her alive ${sum(r.map((q) => q.empty))} times, in ${n((q) => q.empty > 0)} runs, longest wait ${Math.max(...r.map((q) => q.wait)).toFixed(1)} s`
        + (thrown ? ` | off her chest, median: his crosshair ${med(r.flatMap((q) => q.hand)).toFixed(2)}°, the shuriken ${med(r.flatMap((q) => q.flew)).toFixed(2)}°` : '')
        + ` | no line to her from anywhere for ${Math.max(...r.map((q) => q.blind)).toFixed(1)} s at most${notes.map((q) => ` | ${q}`).join('')}`);
      const wrong = r.filter((q) => q.hand0 !== hand || q.hp0 !== ROW.hearts);
      if (wrong.length) bad.push(`${name}: began with ${wrong[0].hand0} shurikens and ${wrong[0].hp0} hearts`);
      if (way === 'bot') continue;
      if (!n((q) => q.noticed)) bad.push(`${name}: nobody noticed him in any run, so this shows nothing`);
      if (way === 'stair') continue;
      if (!n((q) => q.line)) bad.push(`${name}: no line to her from anywhere, so this shows nothing`);
      if (!thrown) bad.push(`${name}: not one throw, so this shows nothing`);
      if (way === 'first' && !n((q) => q.early > 0)) bad.push(`${name}: never a throw before the fight, so this is row 2 again`);
    }
    return { bad, by };
  };
  /** the bars are the decent player's; the grade below is logged, and fails only where it shows nothing */
  const both = (way: Way, mustWin: boolean) => {
    const { bad, by } = row(way, 'decent'), won = by[3].filter((q) => q.won).length, lost = HANDS.map((h) => med(by[h].map((q) => q.lost)));
    if (mustWin && won < ROW.won * RUNS) bad.push(`${NAMES[way]}, decent, a hand of 3: won ${won} of ${RUNS}, not ${Math.ceil(ROW.won * RUNS)}`);
    if (!(lost[0] <= lost[1] + ROW.more)) bad.push(`${NAMES[way]}, decent: hearts lost at the median ${lost[0]} with 3, ${lost[1]} with 5`);
    bad.push(...row(way, 'panic').bad);
    expect(bad).toEqual([]);
  };

  it('1: by the stair', () => both('stair', true), 1_800_000);
  it('2: by throwing', () => both('throw', true), 1_800_000);
  // (this row showed nothing on 1b681dfc: from where he starts there is no line to her, so nobody noticed anybody in 80 runs. It needs a place at the opening that has one)
  it.skip('3: by throwing first', () => both('first', false), 1_800_000);
  it('4: the bot as it is', () => expect(row('bot', 'decent').bad).toEqual([]), 1_800_000);
});
