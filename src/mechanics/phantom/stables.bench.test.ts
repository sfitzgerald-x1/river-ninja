// THE STABLES' YARD (test-only, never merged; Sorcerer coder + Mechanics Lead, 2026-12-24): seed 1 on 9cfa791e (rn/sorcerer-rain),
// GATEKEEPERS group 270 (ronin 2250, sorcerer 2251, red1 2252, red2 2253). Full level + activation + prepareNav. Frozen players v4b (d2715f08),
// 6 hearts, 5 shurikens, Berserk + Fire (leg 4 half-found kit), hearts by waiting off, 20 fights each = 40 in all. Start [7, 693] (road turning in).
// STABLES_BENCH=1 switches it on.
import { expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { GATEKEEPERS } from '../../world/journey/gatekeepers';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV4, unknown, VERSION } from './stretchPlayersV4.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = Number(env.STABLES_N ?? 20), LIMIT = 180, HEARTS = 6, SHURIKENS = 5, NEAR = 34;
const START = GATEKEEPERS.comesIn[1]!, INTO = [24, 704] as const;
const FOUR: number[] = [GATEKEEPERS.posts.ronin.id, GATEKEEPERS.posts.sorcerer.id, GATEKEEPERS.posts.red1.id, GATEKEEPERS.posts.red2.id];
const SORC_ID = GATEKEEPERS.posts.sorcerer.id;
const onYard = (p: Vec3) => p.x >= GATEKEEPERS.court.x0 && p.x <= GATEKEEPERS.court.x1 && p.z >= GATEKEEPERS.court.z0 && p.z <= GATEKEEPERS.court.z1;
const NAME: Record<number, string> = { [GATEKEEPERS.posts.ronin.id]: 'ronin', [SORC_ID]: 'sorcerer', [GATEKEEPERS.posts.red1.id]: 'red1', [GATEKEEPERS.posts.red2.id]: 'red2' };
const say = (m: string) => console.log(`[stables] ${m}`);

interface Fight {
  player: string; seed: number; end: 'won' | 'died' | 'no end';
  secs: number; fightSecs: number; left: number; lost: number; killer: string | null;
  by: Record<string, number>;
  unwarned: { at: number; by: string; kind: string; damage: number }[];
  twoTellSteps: number; twoTellLongest: number;
  closePairs: { at: number; gap: number; a: string; b: string }[];
  outsiders: string[]; healed: number;
  casts: number; rains: number; midCastStars: number; rings: number; ringBalls: number;
}

function one(base: Level, who: 'decent' | 'ordinary', seed: number, trace = false): Fight {
  const L = structuredClone(base), rng = new Rng(seed * 4001 + 137);
  (COMBAT as B).shurikenMax = SHURIKENS;
  const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5);
  const yaw = Math.atan2(INTO[0] - x, INTO[1] - z);
  const sim = new Sim(L, { activation: true });
  const gates = new BarredGates(sim, { warn: () => undefined, error: () => undefined });
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const player = components.createPlayer(sim, L) as B;
  player.grantAbility('berserk');
  player.grantAbility('fire');
  components.spawnEnemies(sim, L);
  prepareNav(sim.physics);
  player.health.max = player.health.hp = HEARTS;
  const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const allNow = () => (sim.actors as Actor[]).filter((a) => a !== player);
  const him = stretchPlayerV4(who, { eye, seed, physics: sim.physics, view: (id) => viewOf(allNow())(id) });
  const o: Fight = { player: who, seed, end: 'no end', secs: 0, fightSecs: 0, left: 0, lost: 0, killer: null, by: {}, unwarned: [], twoTellSteps: 0, twoTellLongest: 0, closePairs: [], outsiders: [], healed: 0, casts: 0, rains: 0, midCastStars: 0, rings: 0, ringBalls: 0 };
  let events: BenchEvent[] = [], hp = HEARTS, struck = 0, fightAt: number | null = null, twoRun = 0, wasRain = false, wasCage = false;
  const seenRingBalls = new Set<number>();
  let lastHit: { at: number; by: number } | null = null;
  const warnedAt = new Map<number, number>(), outSet = new Set<string>();
  const castTimes: number[] = [];
  let nextSample = 0;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => {
    if (e.duration <= 0) return;
    warnedAt.set(e.enemyId, sim.time);
    if (e.enemyId === SORC_ID) {
      o.casts++;
      castTimes.push(+sim.time.toFixed(2));
      if (trace) {
        const sA = allNow().find((a) => a.id === SORC_ID);
        console.log(`[stables trace cast] t=${sim.time.toFixed(2)} kind=${e.kind} pat=${(sA?.view() as B)?.castPattern ?? '-'} p=(${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)}) onYard=${onYard(player.pos)} s=(${sA?.pos.x.toFixed(1)},${sA?.pos.y.toFixed(1)},${sA?.pos.z.toFixed(1)}) d=${sA ? Math.hypot(sA.pos.x - player.pos.x, sA.pos.z - player.pos.z).toFixed(1) : '-'}`);
      }
    }
    if (!FOUR.includes(e.enemyId) && fightAt !== null) {
      outSet.add(`#${e.enemyId}:${e.kind}`);
      if (trace) {
        const oA = allNow().find((a) => a.id === e.enemyId);
        console.log(`[stables trace outsider] t=${sim.time.toFixed(2)} id=#${e.enemyId} kind=${e.kind} p=(${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)}) onYard=${onYard(player.pos)} foe=(${oA?.pos.x.toFixed(1)},${oA?.pos.z.toFixed(1)})`);
      }
    }
  });
  sim.events.on('groundTell', (e: B) => {
    warnedAt.set(e.ownerId, sim.time);
    if (!FOUR.includes(e.ownerId) && fightAt !== null) outSet.add(`#${e.ownerId}:${e.kind}`);
  });
  sim.events.on('hit', (e: B) => {
    if (e.targetId === SORC_ID && e.damage > 0 && e.kind === 'shuriken') {
      const sv = allNow().find((a) => a.id === SORC_ID)?.view() as B;
      if (sv?.castPhase === 'charge' || sv?.castPhase === 'release') o.midCastStars++;
    }
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    struck += e.damage;
    const whoName = NAME[e.attackerId] ?? `other#${e.attackerId}`;
    o.by[whoName] = (o.by[whoName] ?? 0) + e.damage;
    if (!FOUR.includes(e.attackerId)) outSet.add(`#${e.attackerId}:hit(${e.kind})`);
    const w = warnedAt.get(e.attackerId);
    if (w === undefined || sim.time - w > 8) o.unwarned.push({ at: +sim.time.toFixed(2), by: whoName, kind: e.kind, damage: e.damage });
    if (FOUR.includes(e.attackerId) && lastHit && FOUR.includes(lastHit.by) && lastHit.by !== e.attackerId && sim.time - lastHit.at <= 1.0) {
      o.closePairs.push({ at: +sim.time.toFixed(2), gap: +(sim.time - lastHit.at).toFixed(2), a: NAME[lastHit.by]!, b: whoName });
    }
    lastHit = { at: sim.time, by: e.attackerId };
    if (player.hp() <= 0) o.killer = whoName;
  });
  while (sim.time < LIMIT) {
    const all = allNow();
    const liveFour = all.filter((a) => FOUR.includes(a.id) && a.hp() > 0);
    if (liveFour.length === 0) { o.end = 'won'; break; }
    if (!player.alive()) { o.end = 'died'; break; }
    const foes = all.filter((a) => a.hp() > 0 && (a as B).awareness?.() !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < NEAR);
    if (foes.length && fightAt === null) fightAt = sim.time;
    let input: InputState | null = foes.length ? him.decide(senseFor(sim, player, foes, events)) : null;
    if (!input) {
      const target = liveFour.reduce((a, b) => (Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) <= Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z) ? a : b));
      const tx = fightAt === null ? INTO[0] : target.pos.x, tz = fightAt === null ? INTO[1] : target.pos.z;
      input = scriptedInput(['forward'], [], [], Math.atan2(tx - player.pos.x, tz - player.pos.z));
    }
    queue.push(input);
    events = [];
    const sent = eye.see(queue.length > lag ? queue.shift()! : null);
    sent.fovY = (eye.cam.fov * Math.PI) / 180;
    sent.aspect = 16 / 9;
    sim.step(sent, FIXED_DT);
    gates.step();
    const sorcView = liveFour.find((a) => a.id === SORC_ID)?.view() as B;
    const isRain = !!(sorcView && sorcView.castPattern === 'fan' && (sorcView.castPhase === 'charge' || sorcView.castPhase === 'release'));
    if (isRain && !wasRain) o.rains++;
    wasRain = isRain;
    const isCage = !!(sorcView && sorcView.castPattern === 'cage' && (sorcView.castPhase === 'charge' || sorcView.castPhase === 'release'));
    if (isCage && !wasCage) o.rings++;
    wasCage = isCage;
    if (isCage) {
      for (const p of (sim.projectiles as unknown as B[])) {
        if (p.kind === 'fireBolt' && p.ownerId === SORC_ID && !seenRingBalls.has(p.id)) { seenRingBalls.add(p.id); o.ringBalls++; }
      }
    }
    if (trace && sim.time + 1e-6 >= nextSample) {
      const sA = liveFour.find((a) => a.id === SORC_ID) as B | undefined;
      const los = sA ? sim.physics.lineOfSight({ x: sA.pos.x, y: sA.pos.y + 1.2, z: sA.pos.z }, { x: player.pos.x, y: player.pos.y + 1.2, z: player.pos.z }) : false;
      const d = sA ? Math.hypot(sA.pos.x - player.pos.x, sA.pos.z - player.pos.z).toFixed(1) : '-';
      const aliveIds = liveFour.map((a) => `${NAME[a.id]}(${a.hp()})`).join(',');
      console.log(`[stables trace] t=${sim.time.toFixed(1)} p=(${player.pos.x.toFixed(1)},${player.pos.y.toFixed(1)},${player.pos.z.toFixed(1)}) onYard=${onYard(player.pos)} stars=${player.hud().shuriken} pAnim=${player.view().anim} | sorc=${sA ? `(${sA.pos.x.toFixed(1)},${sA.pos.y.toFixed(1)},${sA.pos.z.toFixed(1)}) hp=${sA.hp()} aw=${sA.awareness?.()} anim=${sorcView?.anim} pat=${sorcView?.castPattern ?? '-'} d=${d} los=${los}` : 'DEAD'} | alive=[${aliveIds}]`);
      nextSample += sim.time < 40 ? 2 : 5;
    }
    if (liveFour.filter((a) => a.view().telegraph !== undefined).length > 1) { o.twoTellSteps++; twoRun++; o.twoTellLongest = Math.max(o.twoTellLongest, +(twoRun * FIXED_DT).toFixed(2)); }
    else twoRun = 0;
    const now = Math.max(0, player.hp()), back = now - (hp - struck);
    if (back > 0 && now > 0) o.healed += back;
    (hp = now), (struck = 0);
  }
  if (trace) {
    const liveEnd = allNow().filter((a) => FOUR.includes(a.id) && a.hp() > 0).map((a) => `${NAME[a.id]}#${a.id} hp=${a.hp()} at=(${a.pos.x.toFixed(1)},${a.pos.y.toFixed(1)},${a.pos.z.toFixed(1)})`);
    const last60 = castTimes.filter((t) => t >= sim.time - 60);
    const pts = [0, ...castTimes, +sim.time.toFixed(2)];
    let maxGap = 0;
    for (let i = 1; i < pts.length; i++) maxGap = Math.max(maxGap, +(pts[i]! - pts[i - 1]!).toFixed(2));
    console.log(`[stables trace end] aliveAtEnd=[${liveEnd.join('; ')}] | castTimes=[${castTimes.join(', ')}] | castsInLast60s=${last60.length} | longestGap=${maxGap}s`);
  }
  o.secs = +sim.time.toFixed(1);
  o.fightSecs = +(fightAt === null ? 0 : sim.time - fightAt).toFixed(1);
  o.left = Math.max(0, player.hp());
  o.lost = Object.values(o.by).reduce((a, b) => a + b, 0);
  o.outsiders = [...outSet];
  return o;
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

it.runIf(env.STABLES_BENCH === '1')('the stables\' yard, fought by both frozen players', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off on this build');
  rules.regenByWaiting = false;
  const L = buildJourney(1);
  say(`base ${env.STABLES_BASE ?? '9cfa791e'} | ${VERSION} | seed 1, full level + prepareNav | start (${START.join(', ')}) | ${HEARTS} hearts, ${SHURIKENS} shurikens, Berserk + Fire | hearts by waiting: off | ${FIGHTS} fights each`);
  const traceSeed = env.STABLES_TRACE_SEED ? Number(env.STABLES_TRACE_SEED) : 0;
  if (traceSeed > 0) {
    const f = one(L, 'decent', traceSeed, true);
    console.log(`[stables fight] ${JSON.stringify(f)}`);
    expect(true).toBe(true);
    return;
  }
  for (const who of ['decent', 'ordinary'] as const) {
    const all: Fight[] = [];
    for (let seed = 1; seed <= FIGHTS; seed++) { const f = one(L, who, seed); all.push(f); console.log(`[stables fight] ${JSON.stringify(f)}`); }
    const won = all.filter((f) => f.end === 'won'), kinds = [...new Set(all.flatMap((f) => Object.keys(f.by)))].sort();
    const unw = all.reduce((a, f) => a + f.unwarned.length, 0);
    const twoFights = all.filter((f) => f.twoTellSteps > 0).length, maxTwo = Math.max(...all.map((f) => f.twoTellLongest));
    const closeFights = all.filter((f) => f.closePairs.length > 0).length, closeN = all.reduce((a, f) => a + f.closePairs.length, 0);
    const outFights = all.filter((f) => f.outsiders.length > 0).length;
    say(`${who}: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length}, no end ${all.filter((f) => f.end === 'no end').length} | sorcerer: casts ${all.reduce((a, f) => a + f.casts, 0)}, rains ${all.reduce((a, f) => a + f.rains, 0)} (in ${all.filter((f) => f.rains > 0).length} fights), rings ${all.reduce((a, f) => a + f.rings, 0)} (balls in ring: ${all.reduce((a, f) => a + f.ringBalls, 0)}), mid-cast shurikens ${all.reduce((a, f) => a + f.midCastStars, 0)} | hearts lost: median ${med(all.map((f) => f.lost))}, worst ${Math.max(...all.map((f) => f.lost))} (of won, left median ${med(won.map((f) => f.left))}, worst ${won.length ? Math.min(...won.map((f) => f.left)) : '-'}) | fight secs: median ${med(all.map((f) => f.fightSecs))}, worst ${Math.max(...all.map((f) => f.fightSecs))} | hits without warning: ${unw} | two warnings open at once: ${twoFights} of ${all.length} (longest ${maxTwo} s) | two hits <= 1 s apart from different foes: ${closeN} in ${closeFights} fights | outsiders: ${outFights} | hearts lost to: ${kinds.map((k) => `${k} ${all.reduce((a, f) => a + (f.by[k] ?? 0), 0)}`).join(', ') || 'none'} | healed ${all.reduce((a, f) => a + f.healed, 0)}`);
  }
  say(`warnings not in v4b table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
