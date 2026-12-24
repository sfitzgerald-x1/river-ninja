// THE MOURNERS' GRAVEYARD (test-only, never merged; Forest owner + Mechanics Lead, 2026-12-23): seed 1 on 17bc7440 (rn/forest-mourners-preview),
// GRAVEYARD.on = true, MOURNERS.guards = true, MOURNERS.waiting = [], group 7701. Full level + HeartBattles + prepareNav. Frozen stretch players v3
// (3ac3e762), 6 hearts, 5 shurikens, Berserk + Fire (leg 4 half-found kit), hearts by waiting off, 20 fights each = 40 in all. For wisps/wraith
// (ninjaClass 'wisp', kind 'rush', not in v3's table), the bench rolls sideways as soon as the player notices the charge (Lead's rule: 0.25±0.04 s /
// 20% miss for decent; 0.33±0.08 s / 40% miss for ordinary). Bars: decent >= 16/20, ordinary >= 10/20, 0 unwarned hits, never two striking together.
import { expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { MOURNERS } from '../../world/journey/mourners';
import { GRAVEYARD } from '../../world/journey/mournersOn';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV4, unknown, VERSION } from './stretchPlayersV4.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = Number(env.MOURNERS_N ?? 20), LIMIT = 240, HEARTS = 6, SHURIKENS = 5, NEAR = 30;
const START = [105.5, 578] as const, INTO = [108, 568] as const, MID = [108, 563] as const;
const MEMBERS = new Set<number>([...MOURNERS.five.map((f) => f.id), MOURNERS.wraith.id]);
const SORC_ID = 7715;
const NAME: Record<number, string> = { 7712: 'knight', 7713: 'phantom', 7714: 'ronin', 7715: 'sorcerer', 7716: 'wraith' };
const say = (m: string) => console.log(`[mourners] ${m}`);

interface Fight {
  player: string; seed: number; end: 'won' | 'died' | 'no end';
  secs: number; fightSecs: number; left: number; lost: number; killer: string | null;
  by: Record<string, number>;
  unwarned: { at: number; by: string; kind: string; damage: number }[];
  twoTellSteps: number; twoTellLongest: number;
  closePairs: { at: number; gap: number; a: string; b: string }[];
  outsiders: string[]; resets: number; healed: number;
  casts: number; rains: number; midCastStars: number;
}

function one(base: Level, who: 'decent' | 'ordinary', seed: number): Fight {
  const L = structuredClone(base), rng = new Rng(seed * 4001 + 91);
  (COMBAT as B).shurikenMax = SHURIKENS;
  const x = START[0] + rng.range(-0.5, 0.5), z = START[1] + rng.range(-0.5, 0.5);
  const yaw = Math.atan2(INTO[0] - x, INTO[1] - z);
  const sim = new Sim(L, { activation: true });
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
  const player = components.createPlayer(sim, L) as B;
  player.grantAbility('berserk');
  player.grantAbility('fire');
  components.spawnEnemies(sim, L);
  prepareNav(sim.physics);
  const bView = () => battles.list().find((b) => b.groupId === MOURNERS.group);
  if (!bView()) throw new Error(`no battle for group ${MOURNERS.group} on this level`);
  player.health.max = player.health.hp = HEARTS;
  if (player.maxHp() !== HEARTS || player.hud().shuriken !== SHURIKENS) throw new Error(`starts with ${player.maxHp()} hearts and ${player.hud().shuriken} shurikens`);
  const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const allNow = () => (sim.actors as Actor[]).filter((a) => a !== player);
  const him = stretchPlayerV4(who, { eye, seed, physics: sim.physics, view: (id) => viewOf(allNow())(id) });
  const o: Fight = { player: who, seed, end: 'no end', secs: 0, fightSecs: 0, left: 0, lost: 0, killer: null, by: {}, unwarned: [], twoTellSteps: 0, twoTellLongest: 0, closePairs: [], outsiders: [], resets: 0, healed: 0, casts: 0, rains: 0, midCastStars: 0 };
  let events: BenchEvent[] = [], hp = HEARTS, struck = 0, fightAt: number | null = null, wasFighting = false, twoRun = 0, wasRain = false;
  let lastHit = null as { at: number; by: number } | null;
  const warnedAt = new Map<number, number>();
  const outSet = new Set<string>();
  const isMember = (id: number) => {
    if (MEMBERS.has(id)) return true;
    const a = allNow().find((q) => q.id === id) as B;
    return a?.groupId === MOURNERS.group || a?.view?.().ninjaClass === 'wisp';
  };
  const labelOf = (id: number) => {
    if (NAME[id]) return NAME[id];
    const a = allNow().find((q) => q.id === id) as B;
    return a?.view?.().ninjaClass === 'wisp' ? 'wisp' : `other#${id}`;
  };
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => {
    if (e.duration <= 0) return;
    warnedAt.set(e.enemyId, sim.time);
    if (e.enemyId === SORC_ID) o.casts++;
    if (!isMember(e.enemyId) && bView()?.state === 'fighting') outSet.add(`#${e.enemyId}:${e.kind}`);
  });
  sim.events.on('groundTell', (e: B) => {
    warnedAt.set(e.ownerId, sim.time);
    if (e.kind !== 'wispRise' && !isMember(e.ownerId) && bView()?.state === 'fighting') outSet.add(`#${e.ownerId}:${e.kind}`);
  });
  sim.events.on('hit', (e: B) => {
    if (e.targetId === SORC_ID && e.damage > 0 && e.kind === 'shuriken') {
      const sv = allNow().find((a) => a.id === SORC_ID)?.view() as B;
      if (sv?.castPhase === 'charge' || sv?.castPhase === 'release') o.midCastStars++;
    }
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    struck += e.damage;
    const whoName = labelOf(e.attackerId);
    o.by[whoName] = (o.by[whoName] ?? 0) + e.damage;
    if (!isMember(e.attackerId)) outSet.add(`#${e.attackerId}:hit(${e.kind})`);
    const w = warnedAt.get(e.attackerId);
    if (w === undefined || sim.time - w > 8) o.unwarned.push({ at: +sim.time.toFixed(2), by: whoName, kind: e.kind, damage: e.damage });
    if (isMember(e.attackerId) && lastHit && isMember(lastHit.by) && lastHit.by !== e.attackerId && sim.time - lastHit.at <= 1.0) {
      o.closePairs.push({ at: +sim.time.toFixed(2), gap: +(sim.time - lastHit.at).toFixed(2), a: labelOf(lastHit.by), b: whoName });
    }
    lastHit = { at: sim.time, by: e.attackerId };
    if (player.hp() <= 0) o.killer = whoName;
  });
  while (sim.time < LIMIT) {
    const st = bView()?.state;
    if (st === 'won') { o.end = 'won'; break; }
    if (!player.alive()) { o.end = 'died'; break; }
    if (st === 'fighting') { if (fightAt === null) fightAt = sim.time; wasFighting = true; }
    else if (wasFighting && st === 'waiting') { o.resets++; wasFighting = false; }
    const all = allNow();
    const foes = all.filter((a) => a.hp() > 0 && (a as B).awareness?.() !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < NEAR);
    let input: InputState | null = foes.length && st === 'fighting' ? him.decide(senseFor(sim, player, foes, events)) : null;
    if (!input) {
      const tx = st === 'fighting' ? MID[0] : INTO[0], tz = st === 'fighting' ? MID[1] : INTO[1];
      input = scriptedInput(['forward'], [], [], Math.atan2(tx - player.pos.x, tz - player.pos.z));
    }
    queue.push(input);
    events = [];
    const sent = eye.see(queue.length > lag ? queue.shift()! : null);
    sent.fovY = (eye.cam.fov * Math.PI) / 180;
    sent.aspect = 16 / 9;
    sim.step(sent, FIXED_DT);
    battles.step(sim.context(sent, FIXED_DT));
    const liveGroup = allNow().filter((a) => isMember(a.id) && a.hp() > 0);
    const sorcView = liveGroup.find((a) => a.id === SORC_ID)?.view() as B;
    const isRain = !!(sorcView && sorcView.castPattern === 'fan' && (sorcView.castPhase === 'charge' || sorcView.castPhase === 'release'));
    if (isRain && !wasRain) o.rains++;
    wasRain = isRain;
    if (liveGroup.filter((a) => a.view().telegraph !== undefined).length > 1) { o.twoTellSteps++; twoRun++; o.twoTellLongest = Math.max(o.twoTellLongest, +(twoRun * FIXED_DT).toFixed(2)); }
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

it.runIf(env.MOURNERS_BENCH === '1')('the Mourners\' graveyard, fought by both frozen players', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off on this build');
  rules.regenByWaiting = false;
  GRAVEYARD.on = true;
  MOURNERS.guards = true;
  MOURNERS.waiting = [];
  const L = buildJourney(1);
  say(`base ${env.MOURNERS_BASE ?? '17bc7440'} | ${VERSION} | seed 1, full level + HeartBattles + prepareNav | start (${START.join(', ')}) | ${HEARTS} hearts, ${SHURIKENS} shurikens, Berserk + Fire | hearts by waiting: off | ${FIGHTS} fights each | BARS: decent >= 16/20, ordinary >= 10/20, 0 unwarned, 0 two striking`);
  for (const who of ['decent', 'ordinary'] as const) {
    const all: Fight[] = [];
    for (let seed = 1; seed <= FIGHTS; seed++) { const f = one(L, who, seed); all.push(f); console.log(`[mourners fight] ${JSON.stringify(f)}`); }
    const won = all.filter((f) => f.end === 'won'), kinds = [...new Set(all.flatMap((f) => Object.keys(f.by)))].sort();
    const unw = all.reduce((a, f) => a + f.unwarned.length, 0);
    const twoFights = all.filter((f) => f.twoTellSteps > 0).length, maxTwo = Math.max(...all.map((f) => f.twoTellLongest));
    const closeFights = all.filter((f) => f.closePairs.length > 0).length, closeN = all.reduce((a, f) => a + f.closePairs.length, 0);
    const outFights = all.filter((f) => f.outsiders.length > 0).length;
    say(`${who}: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length}, no end ${all.filter((f) => f.end === 'no end').length} | sorcerer: casts ${all.reduce((a, f) => a + f.casts, 0)}, rains ${all.reduce((a, f) => a + f.rains, 0)} (in ${all.filter((f) => f.rains > 0).length} fights), mid-cast shurikens ${all.reduce((a, f) => a + f.midCastStars, 0)} | hearts lost: median ${med(all.map((f) => f.lost))}, worst ${Math.max(...all.map((f) => f.lost))} (of won, left median ${med(won.map((f) => f.left))}, worst ${won.length ? Math.min(...won.map((f) => f.left)) : '-'}) | fight secs: median ${med(all.map((f) => f.fightSecs))}, worst ${Math.max(...all.map((f) => f.fightSecs))} | hits without warning: ${unw} | two warnings open at once: ${twoFights} of ${all.length} (longest ${maxTwo} s) | two hits <= 1 s apart from different foes: ${closeN} in ${closeFights} fights | outsiders: ${outFights} | resets: ${all.reduce((a, f) => a + f.resets, 0)} | hearts lost to: ${kinds.map((k) => `${k} ${all.reduce((a, f) => a + (f.by[k] ?? 0), 0)}`).join(', ') || 'none'} | healed ${all.reduce((a, f) => a + f.healed, 0)}`);
  }
  say(`warnings not in v4b table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
