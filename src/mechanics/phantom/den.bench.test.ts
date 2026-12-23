// THE MAPLE DEN (test-only, never to be merged; the captain, 2026-12-23): seed 1 on dd7098d8 (rn/journey-den-preview), from the edge of the glade at
// (46, 229). Full level with activation on and the real battle runner (HeartBattles + prepareNav). Frozen stretch players v3 (3ac3e762), decent and
// ordinary, 5 hearts, 3 shurikens (leg 2 half-found kit), Berserk, hearts by waiting off, 20 fights each = 40 in all. Reports: wins (Lead's bar:
// ordinary >= 10 of 20), hearts lost, fight length, hits without a warning, and whether two of the three ever strike together. DEN_BENCH=1 switches it on.
import { expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { DEN_FIGHT } from '../../world/journey/denFight';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV2, unknown, VERSION } from './stretchPlayersV2.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = Number(env.DEN_N ?? 20), LIMIT = 180, HEARTS = 5, SHURIKENS = 3, NEAR = 28;
const SEEDS = env.DEN_SEEDS ? env.DEN_SEEDS.split(',').map(Number) : Array.from({ length: FIGHTS }, (_, k) => k + 1);
const TRACE = env.DEN_TRACE === '1';
const PLAYERS_RUN = TRACE ? (['decent'] as const) : (['decent', 'ordinary'] as const);
const START = [46, 229] as const, INTO = [57, 244] as const;
const THREE = [DEN_FIGHT.ronin.id, DEN_FIGHT.sorcerer.id, DEN_FIGHT.berserker.id];
const NAME: Record<number, string> = { [DEN_FIGHT.ronin.id]: 'ronin', [DEN_FIGHT.sorcerer.id]: 'sorcerer', [DEN_FIGHT.berserker.id]: 'berserker' };
const say = (m: string) => console.log(`[den] ${m}`);

interface Fight {
  player: string; seed: number; end: 'won' | 'died' | 'no end';
  secs: number; fightSecs: number; left: number; lost: number; killer: string | null;
  by: Record<string, number>;
  unwarned: { at: number; by: string; kind: string; damage: number }[];
  /** steps where >= 2 of the three simultaneously had a live telegraph, and longest continuous overlap (s) */
  twoTellSteps: number; twoTellLongest: number;
  /** pairs of hits on the player from two different members of the three within 1.0 s of each other */
  closePairs: { at: number; gap: number; a: string; b: string }[];
  outsiders: string[]; resets: number; healed: number;
}

function one(base: Level, who: 'decent' | 'ordinary', seed: number): Fight {
  const L = structuredClone(base), rng = new Rng(seed * 4001 + 73);
  (COMBAT as B).shurikenMax = SHURIKENS;
  const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5);
  const yaw = Math.atan2(INTO[0] - x, INTO[1] - z);
  const sim = new Sim(L, { activation: true });
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
  const player = components.createPlayer(sim, L) as B;
  player.grantAbility('berserk');
  components.spawnEnemies(sim, L);
  prepareNav(sim.physics);
  const denView = () => battles.list().find((b) => b.groupId === DEN_FIGHT.group);
  const denState = () => denView()?.state;
  if (!denState()) throw new Error(`no battle for group ${DEN_FIGHT.group} on this level`);
  player.health.max = player.health.hp = HEARTS;
  if (player.maxHp() !== HEARTS || player.hud().shuriken !== SHURIKENS) throw new Error(`starts with ${player.maxHp()} hearts and ${player.hud().shuriken} shurikens`);
  const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const allNow = () => (sim.actors as Actor[]).filter((a) => a !== player);
  const him = stretchPlayerV2(who, { eye, seed, physics: sim.physics, view: (id) => viewOf(allNow())(id) });
  const o: Fight = { player: who, seed, end: 'no end', secs: 0, fightSecs: 0, left: 0, lost: 0, killer: null, by: {}, unwarned: [], twoTellSteps: 0, twoTellLongest: 0, closePairs: [], outsiders: [], resets: 0, healed: 0 };
  let events: BenchEvent[] = [], hp = HEARTS, struck = 0, fightAt: number | null = null, wasFighting = false, twoRun = 0;
  let lastHit: { at: number; by: number } | null = null;
  let lastDodgeAt = -Infinity, lastReturnAt = -Infinity, lastReturnReason = '';
  let prevOut = 0;
  interface Stay { from: number; to: number; secs: number; pos: [number, number]; edge: string; cause: string; anim: string; outEnd: number }
  const stays: Stay[] = [];
  let curStay: Stay | null = null;
  const edgeOf = (px: number, pz: number) => {
    const [cx, cz] = DEN_FIGHT.circle.at;
    if (px < DEN_FIGHT.ground.west) return `west edge (x=${px.toFixed(1)}<${DEN_FIGHT.ground.west})`;
    const dx = px - cx, dz = pz - cz, r = Math.hypot(dx, dz);
    const dir = Math.abs(dz) > Math.abs(dx) ? (dz > 0 ? 'north' : 'south') : (dx > 0 ? 'east' : 'west');
    return `${dir} rim (r=${r.toFixed(1)}m)`;
  };
  const closeStay = () => { if (curStay) { stays.push({ ...curStay, secs: +(curStay.to - curStay.from + FIXED_DT).toFixed(2) }); curStay = null; } };
  const warnedAt = new Map<number, number>();
  const outSet = new Set<string>();
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('dodge', (e: B) => { if (e.id === player.id) lastDodgeAt = sim.time; });
  sim.events.on('playerReturned', (e: B) => { lastReturnAt = sim.time; lastReturnReason = String(e.reason ?? 'return'); });
  sim.events.on('enemyTelegraph', (e) => {
    if (e.duration <= 0) return;
    warnedAt.set(e.enemyId, sim.time);
    if (!THREE.includes(e.enemyId) && denState() === 'fighting') outSet.add(`#${e.enemyId}:${e.kind}`);
  });
  sim.events.on('groundTell', (e: B) => {
    warnedAt.set(e.ownerId, sim.time);
    if (!THREE.includes(e.ownerId) && denState() === 'fighting') outSet.add(`#${e.ownerId}:${e.kind}`);
  });
  sim.events.on('hit', (e: B) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    struck += e.damage;
    const whoName = NAME[e.attackerId] ?? `other#${e.attackerId}`;
    o.by[whoName] = (o.by[whoName] ?? 0) + e.damage;
    if (!THREE.includes(e.attackerId)) outSet.add(`#${e.attackerId}:hit(${e.kind})`);
    const w = warnedAt.get(e.attackerId);
    if (w === undefined || sim.time - w > 8) o.unwarned.push({ at: +sim.time.toFixed(2), by: whoName, kind: e.kind, damage: e.damage });
    if (THREE.includes(e.attackerId) && lastHit && THREE.includes(lastHit.by) && lastHit.by !== e.attackerId && sim.time - lastHit.at <= 1.0) {
      o.closePairs.push({ at: +sim.time.toFixed(2), gap: +(sim.time - lastHit.at).toFixed(2), a: NAME[lastHit.by]!, b: whoName });
    }
    lastHit = { at: sim.time, by: e.attackerId };
    if (player.hp() <= 0) o.killer = whoName;
  });
  while (sim.time < LIMIT) {
    const st = denState();
    if (st === 'won') { o.end = 'won'; break; }
    if (!player.alive()) { o.end = 'died'; break; }
    if (st === 'fighting') { if (fightAt === null) fightAt = sim.time; wasFighting = true; }
    else if (wasFighting && st === 'waiting') {
      o.resets++; wasFighting = false;
      closeStay();
      if (TRACE) {
        const longest = stays.length ? Math.max(...stays.map((s) => s.secs)) : 0;
        console.log(`[den trace] seed ${seed} RESET #${o.resets} at ${sim.time.toFixed(2)} s: ${stays.length} stays, total ${stays.reduce((a, s) => a + s.secs, 0).toFixed(2)} s, longest ${longest.toFixed(2)} s`);
        for (const [k, s] of stays.entries()) console.log(`[den trace]   stay ${k + 1}: ${s.from.toFixed(2)}-${s.to.toFixed(2)} s (${s.secs.toFixed(2)} s, out=${s.outEnd.toFixed(2)} s) at (${s.pos[0]}, ${s.pos[1]}) ${s.edge} | cause=${s.cause} (anim=${s.anim})`);
      }
      stays.length = 0; prevOut = 0;
    }
    const all = allNow();
    const foes = all.filter((a) => a.hp() > 0 && (a as B).awareness?.() !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < NEAR);
    let input: InputState | null = foes.length && st === 'fighting' ? him.decide(senseFor(sim, player, foes, events)) : null;
    if (!input) {
      const tx = st === 'fighting' ? DEN_FIGHT.circle.at[0] : INTO[0], tz = st === 'fighting' ? DEN_FIGHT.circle.at[1] : INTO[1];
      input = scriptedInput(['forward'], [], [], Math.atan2(tx - player.pos.x, tz - player.pos.z));
    }
    queue.push(input);
    events = [];
    const sent = eye.see(queue.length > lag ? queue.shift()! : null);
    sent.fovY = (eye.cam.fov * Math.PI) / 180;
    sent.aspect = 16 / 9;
    sim.step(sent, FIXED_DT);
    battles.step(sim.context(sent, FIXED_DT));
    const curOut = denView()?.outside ?? 0;
    if (curOut > prevOut + 1e-9) {
      if (!curStay) {
        const anim = String(player.view().anim);
        const cause = sim.time - lastReturnAt <= 0.35 ? `water(${lastReturnReason})` : lastHit && sim.time - lastHit.at <= 0.55 ? `blow(${NAME[lastHit.by] ?? lastHit.by})` : sim.time - lastDodgeAt <= 0.55 || anim === 'dodge' || anim === 'airDash' ? 'roll' : 'step';
        curStay = { from: sim.time, to: sim.time, secs: FIXED_DT, pos: [+player.pos.x.toFixed(1), +player.pos.z.toFixed(1)], edge: edgeOf(player.pos.x, player.pos.z), cause, anim, outEnd: curOut };
      } else { curStay.to = sim.time; curStay.outEnd = curOut; }
    } else if (curStay) closeStay();
    prevOut = curOut;
    const liveThree = allNow().filter((a) => THREE.includes(a.id) && a.hp() > 0);
    if (liveThree.filter((a) => a.view().telegraph !== undefined).length > 1) { o.twoTellSteps++; twoRun++; o.twoTellLongest = Math.max(o.twoTellLongest, +(twoRun * FIXED_DT).toFixed(2)); }
    else twoRun = 0;
    const now = Math.max(0, player.hp()), back = now - (hp - struck);
    if (back > 0 && now > 0) o.healed += back;
    (hp = now), (struck = 0);
  }
  o.secs = +sim.time.toFixed(1);
  o.fightSecs = +(fightAt === null ? 0 : sim.time - fightAt).toFixed(1);
  o.left = Math.max(0, player.hp());
  o.lost = Object.values(o.by).reduce((a, b) => a + b, 0);
  o.outsiders = [...outSet];
  return o;
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

it.runIf(env.DEN_BENCH === '1')('the maple den, fought by both frozen players', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off on this build');
  rules.regenByWaiting = false;
  const L = buildJourney(1);
  say(`base ${env.DEN_BASE ?? 'dd7098d8'} | ${VERSION} | seed 1, full level + HeartBattles + prepareNav | start (${START.join(', ')}) | ${HEARTS} hearts, ${SHURIKENS} shurikens, Berserk | hearts by waiting: off | ${FIGHTS} fights each | BAR: ordinary >= 10 of 20`);
  for (const who of PLAYERS_RUN) {
    const all: Fight[] = [];
    for (const seed of SEEDS) { const f = one(L, who, seed); all.push(f); console.log(`[den fight] ${JSON.stringify(f)}`); }
    const won = all.filter((f) => f.end === 'won'), kinds = [...new Set(all.flatMap((f) => Object.keys(f.by)))].sort();
    const unw = all.reduce((a, f) => a + f.unwarned.length, 0);
    const twoFights = all.filter((f) => f.twoTellSteps > 0).length, maxTwo = Math.max(...all.map((f) => f.twoTellLongest));
    const closeFights = all.filter((f) => f.closePairs.length > 0).length, closeN = all.reduce((a, f) => a + f.closePairs.length, 0);
    const outFights = all.filter((f) => f.outsiders.length > 0).length;
    say(`${who}: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length}, no end ${all.filter((f) => f.end === 'no end').length} | hearts lost: median ${med(all.map((f) => f.lost))}, worst ${Math.max(...all.map((f) => f.lost))} (of won, left median ${med(won.map((f) => f.left))}, worst ${won.length ? Math.min(...won.map((f) => f.left)) : '-'}) | fight secs: median ${med(all.map((f) => f.fightSecs))}, worst ${Math.max(...all.map((f) => f.fightSecs))} (total median ${med(all.map((f) => f.secs))}) | hits without warning: ${unw} | two warnings open at once: ${twoFights} of ${all.length} (longest ${maxTwo} s) | two hits <= 1 s apart from different foes: ${closeN} in ${closeFights} fights | outsiders: ${outFights} | resets: ${all.reduce((a, f) => a + f.resets, 0)} | hearts lost to: ${kinds.map((k) => `${k} ${all.reduce((a, f) => a + (f.by[k] ?? 0), 0)}`).join(', ') || 'none'} | healed ${all.reduce((a, f) => a + f.healed, 0)}`);
  }
  say(`warnings not in his table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
