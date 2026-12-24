// SNOW ASCENT 60 m ARCHER OUTPOST (test-only, never merged; Archer coder + Mechanics Lead, 2026-12-24): seed 1 on 3f7383d5 (rn/archer-outpost-1),
// frozen players v4b (d2715f08: archer/shoot within 62 m). Group 274: archer #2260 at (-20, 82.8, 712), blades #2261 (-2, 666) & #2262 (0, 668).
// Three counts (20 each):
//   1. Ordinary player, seen, open approach from 60 m (22, 667.9) to #2260 alone: <= 1 heart med, <= 2 worst, 0 deaths; prints draws > 40 m & hits.
//   2. Careful player taking the outpost quietly from (22, 667.9) to #2260's tower: reaches #2260 unseen in >= 10 of 20.
//   3. Outpost (#2261 + #2262) fought openly with #2260 alert vs without #2260 (same seeds 1-20): <= 1 heart more at median.
// SNOWPOST=1 switches it on.
import { expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { SNOW_POST, SNOW_POST_OF } from '../../world/journey/snowPost';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV4, unknown, VERSION } from './stretchPlayersV4.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const N = Number(env.SNOWPOST_N ?? 20), HEARTS = 5, SHURIKENS = 4, LIMIT = 90;
const HER = SNOW_POST.archer.id, BLADES: number[] = SNOW_POST.outpost.map((b) => b.id), ALL3: number[] = [HER, ...BLADES];
const say = (m: string) => console.log(`[snowpost] ${m}`);
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

function makeRig(base: Level, keepIds: number[], x: number, z: number, yaw: number) {
  const L = structuredClone(base);
  L.spawns.enemies = L.spawns.enemies.filter((e) => keepIds.includes(e.id));
  (COMBAT as B).shurikenMax = SHURIKENS;
  const sim = new Sim(L);
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z, sim.physics.terrainHeight(x, z) + 2).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const player = components.createPlayer(sim, L) as B;
  components.spawnEnemies(sim, L);
  player.health.max = player.health.hp = HEARTS;
  const foes = (sim.actors as Actor[]).filter((a) => a !== player);
  const eye = new GameEye(sim.physics, player, yaw);
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  return { L, sim, player, foes, eye };
}

/** Count 1: ordinary player, seen, open approach from 60 m to #2260 alone. */
function runCount1(base: Level, approach: { x: number; z: number }, seed: number) {
  const rng = new Rng(seed * 4001 + 11);
  const x = SNOW_POST.start.x + rng.range(-0.5, 0.5), z = SNOW_POST.start.z + rng.range(-0.5, 0.5);
  const [ax, az] = SNOW_POST.archer.at;
  const { sim, player, foes, eye } = makeRig(base, [HER], x, z, Math.atan2(ax - x, az - z));
  const archer = foes.find((a) => a.id === HER) as B;
  const him = stretchPlayerV4('ordinary', { eye, seed, physics: sim.physics, view: viewOf(foes) });
  const lag = lagFrames(seed), queue: (InputState | null)[] = [];
  let events: BenchEvent[] = [], lost = 0, draws = 0, farDraws = 0, farHits = 0, lastDrawFar = false, arrived = false;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId === HER && e.kind === 'shoot' && e.duration > 0) {
      draws++;
      lastDrawFar = Math.hypot(archer.pos.x - player.pos.x, archer.pos.y - player.pos.y, archer.pos.z - player.pos.z) > 40;
      if (lastDrawFar) farDraws++;
    }
  });
  sim.events.on('hit', (e: B) => {
    if (e.targetId === player.id && e.damage > 0) {
      lost += e.damage;
      if (e.attackerId === HER && lastDrawFar) farHits++;
    }
  });
  sim.step(eye.see(null), FIXED_DT);
  archer.notice(sim.context(scriptedInput([], [], [], eye.cam.yaw), FIXED_DT), { ...player.pos }, 'group');
  const roadPts: [number, number][] = [[10, 668.5], [-1, 667], [-12, 688], [ax, az]];
  let rLeg = 0;
  while (sim.time < LIMIT && player.alive() && archer.alive()) {
    if (flat(player.pos, { x: ax, z: az }) < 5.5 || flat(player.pos, approach) < 3) { arrived = true; break; }
    while (rLeg < roadPts.length - 1 && Math.hypot(roadPts[rLeg]![0] - player.pos.x, roadPts[rLeg]![1] - player.pos.z) < 2.5) rLeg++;
    const [tx, tz] = roadPts[rLeg]!;
    const a = him.decide(senseFor(sim, player, foes, events));
    const walk = scriptedInput(['forward'], [], [], Math.atan2(tx - player.pos.x, tz - player.pos.z));
    queue.push(a?.pressed.dodge ? a : walk);
    events = [];
    sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
  }
  return { seed, arrived, died: !player.alive(), secs: +sim.time.toFixed(1), lost, draws, farDraws, farHits };
}

/** Count 2: careful player taking the outpost quietly from (22, 667.9) to #2260's tower. */
function runCount2(base: Level, approach: { x: number; z: number }, seed: number) {
  const rng = new Rng(seed * 5003 + 23);
  const x = SNOW_POST.start.x + rng.range(-0.6, 0.6), z = SNOW_POST.start.z + rng.range(-0.6, 0.6);
  // Skirt south of the east-facing blades' cone along the snow terrace (z ~ 661), then sweep west & north behind them to the west rock-ledge slabs
  const wps: [number, number][] = [
    [12 + rng.range(-0.8, 0.8), 661.5 + rng.range(-0.6, 0.6)],
    [-8 + rng.range(-0.8, 0.8), 661.5 + rng.range(-0.6, 0.6)],
    [-22 + rng.range(-1, 1), 674 + rng.range(-1, 1)],
    [-31 + rng.range(-1, 1), 694 + rng.range(-1, 1)],
    [approach.x, approach.z],
  ];
  const { sim, player, foes, eye } = makeRig(base, ALL3, x, z, Math.atan2(wps[0][0] - x, wps[0][1] - z));
  const archer = foes.find((a) => a.id === HER) as B;
  let leg = 0, archerAlert = false, bladeAlert = false, arrived = false, stuck = 0, lastD = Infinity;
  sim.events.on('awareness', (e) => {
    if (e.level === 'alert') { if (e.enemyId === HER) archerAlert = true; else bladeAlert = true; }
  });
  while (sim.time < LIMIT && player.alive()) {
    if (leg >= wps.length) { arrived = true; break; }
    const [tx, tz] = wps[leg]!;
    const d = Math.hypot(tx - player.pos.x, tz - player.pos.z);
    if (d < 2.2) { leg++; stuck = 0; lastD = Infinity; continue; }
    if (d < lastD - 0.15) { lastD = d; stuck = 0; } else stuck++;
    const yaw = Math.atan2(tx - player.pos.x, tz - player.pos.z);
    const hop = stuck > 45 && stuck % 30 === 0;
    sim.step(eye.see(scriptedInput(['forward', 'sneak'], hop ? ['jump'] : [], [], yaw)), FIXED_DT);
  }
  const unseen = arrived && !archerAlert && archer.awareness() !== 'alert';
  return { seed, arrived, unseen, archerAlert, bladeAlert, secs: +sim.time.toFixed(1) };
}

/** Count 3: outpost blades fought openly with #2260 vs without #2260 (same seeds). */
function runCount3(base: Level, withArcher: boolean, seed: number) {
  const rng = new Rng(seed * 6007 + 31);
  const x = 6 + rng.range(-0.5, 0.5), z = 667 + rng.range(-0.5, 0.5);
  const { sim, player, foes, eye } = makeRig(base, withArcher ? ALL3 : BLADES, x, z, Math.atan2(-2 - x, 666 - z));
  const blades = foes.filter((a) => BLADES.includes(a.id)), archer = foes.find((a) => a.id === HER) as B | undefined;
  const him = stretchPlayerV4('ordinary', { eye, seed, physics: sim.physics, view: viewOf(foes) });
  const lag = lagFrames(seed), queue: (InputState | null)[] = [];
  let events: BenchEvent[] = [], lost = 0, arrowHits = 0, draws = 0;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === HER && e.kind === 'shoot' && e.duration > 0) draws++; });
  sim.events.on('hit', (e: B) => {
    if (e.targetId === player.id && e.damage > 0) { lost += e.damage; if (e.attackerId === HER) arrowHits += e.damage; }
  });
  while (sim.time < LIMIT && player.alive() && blades.some((b) => b.alive())) {
    const live = foes.filter((a) => a.alive() && (a as B).awareness() !== 'unaware');
    const a = live.length ? him.decide(senseFor(sim, player, live, events)) : null;
    const walk = scriptedInput(['forward'], [], [], Math.atan2(-1 - player.pos.x, 667 - player.pos.z));
    queue.push(a ?? walk);
    events = [];
    sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
  }
  return { seed, won: player.alive() && blades.every((b) => !b.alive()), died: !player.alive(), secs: +sim.time.toFixed(1), lost, arrowHits, draws, archerAlert: archer ? archer.awareness() === 'alert' : false };
}

it.runIf(env.SNOWPOST === '1')('Snow Ascent 60 m archer outpost — 3 counts', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off');
  rules.regenByWaiting = false;
  const L = buildJourney(1);
  const rec = SNOW_POST_OF.get(L);
  if (!rec) throw new Error('SNOW_POST not built on level');
  say(`base ${env.SNOWPOST_BASE ?? '3f7383d5'} | ${VERSION} | seed 1, ${HEARTS} hearts, ${SHURIKENS} shurikens, hearts by waiting off | ${N} runs per count | approach (${rec.approach.x.toFixed(1)}, ${rec.approach.z.toFixed(1)})`);

  const c1 = Array.from({ length: N }, (_, k) => runCount1(L, rec.approach, k + 1));
  for (const r of c1) console.log(`[snowpost c1] ${JSON.stringify(r)}`);
  say(`COUNT 1 (open approach 60 m to #2260 alone): arrived ${c1.filter((r) => r.arrived).length}/${N}, died ${c1.filter((r) => r.died).length} | hearts lost med ${med(c1.map((r) => r.lost))}, worst ${Math.max(...c1.map((r) => r.lost))} | BAR (<=1 med, <=2 worst, 0 deaths): ${med(c1.map((r) => r.lost)) <= 1 && Math.max(...c1.map((r) => r.lost)) <= 2 && c1.every((r) => !r.died) ? 'MET' : 'NOT MET'} | draws total ${c1.reduce((a, r) => a + r.draws, 0)}, beyond 40 m ${c1.reduce((a, r) => a + r.farDraws, 0)} (arrows hit from >40 m: ${c1.reduce((a, r) => a + r.farHits, 0)})`);

  const c2 = Array.from({ length: N }, (_, k) => runCount2(L, rec.approach, k + 1));
  for (const r of c2) console.log(`[snowpost c2] ${JSON.stringify(r)}`);
  say(`COUNT 2 (careful player quiet to #2260): arrived ${c2.filter((r) => r.arrived).length}/${N}, unseen by #2260 ${c2.filter((r) => r.unseen).length}/${N} (blades alerted ${c2.filter((r) => r.bladeAlert).length}) | BAR (>=10/20): ${c2.filter((r) => r.unseen).length >= 10 ? 'MET' : 'NOT MET'}`);

  const c3w = Array.from({ length: N }, (_, k) => runCount3(L, true, k + 1));
  const c3n = Array.from({ length: N }, (_, k) => runCount3(L, false, k + 1));
  for (const r of c3w) console.log(`[snowpost c3with] ${JSON.stringify(r)}`);
  for (const r of c3n) console.log(`[snowpost c3no] ${JSON.stringify(r)}`);
  const mw = med(c3w.map((r) => r.lost)), mn = med(c3n.map((r) => r.lost));
  say(`COUNT 3 (outpost open fight, with #2260 vs without): WITH won ${c3w.filter((r) => r.won).length}/${N}, lost med ${mw} worst ${Math.max(...c3w.map((r) => r.lost))} (#2260 alerted ${c3w.filter((r) => r.archerAlert).length}/${N}, draws ${c3w.reduce((a, r) => a + r.draws, 0)}, arrow dmg ${c3w.reduce((a, r) => a + r.arrowHits, 0)}) | WITHOUT won ${c3n.filter((r) => r.won).length}/${N}, lost med ${mn} worst ${Math.max(...c3n.map((r) => r.lost))} | delta med ${(mw - mn).toFixed(1)} | BAR (<=1 heart more med): ${mw - mn <= 1 ? 'MET' : 'NOT MET'}`);
  say(`warnings not in v4b table: ${[...unknown].join(', ') || 'none'}`);
  expect(c1.reduce((a, r) => a + r.farDraws, 0), 'Count 1 must actually draw from beyond 40 m').toBeGreaterThan(0);
  expect(true).toBe(true);
}, 5_400_000);
