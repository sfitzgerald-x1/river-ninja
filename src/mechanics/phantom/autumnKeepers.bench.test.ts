// THE TWO KEEPERS OF THE AUTUMN FORK (test-only, never to be merged; the captain, 2026-12-23): blue knight 2120 at (27, 311) and ronin 2121 at
// (90, 342), seed 1 on ede15153 (rn/autumn-keepers-gate). Each fought on his own ground with the real level's other enemies intact (activation on), so
// we see whether anybody else joins in. Frozen stretch players v3 (3ac3e762), 5 hearts, 4 shurikens, Berserk + Fire (leg 3 half-found kit), 20 fights
// each per keeper = 80 in all. Reports: wins, hearts lost, fight length, hits without a warning, and any other enemy who joins in. AKEEP=1 switches it on.
import { expect, it } from 'vitest';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { KEEPERS_GATE as G } from '../../world/journey/gatesForkGate';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { HEALTH_RULES } from '../player/player';
import { COMBAT } from '../shared/tuning';
import { lagFrames } from './standardPlayers.copy.testkit';
import { stretchPlayerV2, unknown, VERSION } from './stretchPlayersV2.testkit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const FIGHTS = Number(env.AKEEP_N ?? 20), LIMIT = 180, HEARTS = 5, SHURIKENS = 4, NEAR = 26;
const say = (m: string) => console.log(`[akeep] ${m}`);
const shoveWarns = new Set<number>();

interface Spec { name: string; id: number; group: number; cls: string; start: (L: Level) => readonly [number, number] }
const KEEPERS: Spec[] = [
  {
    name: 'blue knight 2120', id: G.keepers.knight.id, group: G.keepers.knight.group, cls: G.keepers.knight.class,
    start: (L) => {
      const pts = L.paths?.find((p) => p.id === 'thousand-gates')?.points ?? [];
      const [kx, kz] = G.keepers.knight.at;
      const cand = pts.filter((p) => p.z < kz - 8).sort((a, b) => Math.abs(Math.hypot(a.x - kx, a.z - kz) - 14) - Math.abs(Math.hypot(b.x - kx, b.z - kz) - 14))[0];
      return cand ? [cand.x, cand.z] as const : [22.5, 297.5] as const;
    },
  },
  { name: 'ronin 2121', id: G.keepers.ronin.id, group: G.keepers.ronin.group, cls: G.keepers.ronin.class, start: () => [90, 329] as const },
];

interface Fight {
  keeper: string; player: string; seed: number; end: 'won' | 'died' | 'no end';
  /** total s from spawn, and fight s from the keeper's first notice */
  secs: number; fightSecs: number; left: number; lost: number; by: Record<string, number>;
  /** hits on the player where that attacker had no open enemyTelegraph */
  unwarned: { at: number; by: number; kind: string; damage: number; sinceWarn: number | null }[];
  /** other enemies who became alert, emitted a telegraph, or hit the player */
  joined: { id: number; cls: string; group: number; minDist: number; alerted: boolean; warned: boolean; hit: boolean }[];
  warnings: number; shoves: number; healed: number; from: number;
}

function one(base: Level, spec: Spec, who: 'decent' | 'ordinary', seed: number): Fight {
  const L = structuredClone(base), rng = new Rng(seed * 4001 + (spec.id % 97));
  (COMBAT as B).shurikenMax = SHURIKENS;
  const sim = new Sim(L, { activation: true });
  const kSpawn = L.spawns.enemies.find((e) => e.id === spec.id);
  if (!kSpawn) throw new Error(`keeper ${spec.id} is not on this level`);
  const [sx, sz] = spec.start(L);
  const x = sx + rng.range(-0.5, 0.5), z = sz + rng.range(-0.5, 0.5);
  const yaw = Math.atan2(kSpawn.pos.x - x, kSpawn.pos.z - z);
  L.spawns.player = { x, y: sim.physics.groundHeight(x, z).y + 0.02, z };
  L.spawns.playerYaw = yaw;
  const player = components.createPlayer(sim, L) as B;
  player.grantAbility('berserk');
  player.grantAbility('fire');
  components.spawnEnemies(sim, L);
  const all = (sim.actors as Actor[]).filter((a) => a !== player), keeper = all.find((a) => a.id === spec.id) as B;
  if (!keeper || keeper.view().ninjaClass !== spec.cls) throw new Error(`keeper ${spec.id} missing or wrong class: ${keeper?.view().ninjaClass}`);
  const groupOf = new Map(L.spawns.enemies.map((e) => [e.id, e.groupId as number]));
  player.health.max = player.health.hp = HEARTS;
  if (player.maxHp() !== HEARTS || player.hud().shuriken !== SHURIKENS) throw new Error(`starts with ${player.maxHp()} hearts and ${player.hud().shuriken} shurikens`);
  const eye = new GameEye(sim.physics, player, yaw), lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const him = stretchPlayerV2(who, { eye, seed, physics: sim.physics, view: viewOf(all) });
  const o: Fight = { keeper: spec.name, player: who, seed, end: 'no end', secs: 0, fightSecs: 0, left: 0, lost: 0, by: {}, unwarned: [], joined: [], warnings: 0, shoves: 0, healed: 0, from: Math.hypot(keeper.pos.x - x, keeper.pos.z - z) };
  let events: BenchEvent[] = [], hp = HEARTS, struck = 0, metAt: number | null = null;
  const lastWarn = new Map<number, { at: number; until: number; kind: string }>();
  const others = new Map<number, { id: number; cls: string; group: number; minDist: number; alerted: boolean; warned: boolean; hit: boolean }>();
  const touchOther = (id: number) => {
    let e = others.get(id);
    if (!e) {
      const a = all.find((q) => q.id === id) as B;
      e = { id, cls: a?.view().ninjaClass ?? a?.view().kind ?? '?', group: groupOf.get(id) ?? -1, minDist: a ? Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) : Infinity, alerted: false, warned: false, hit: false };
      others.set(id, e);
    }
    return e;
  };
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('enemyTelegraph', (e) => {
    if (e.duration <= 0) return;
    lastWarn.set(e.enemyId, { at: sim.time, until: sim.time + e.duration + 1.2, kind: e.kind });
    if (e.enemyId === spec.id) {
      o.warnings++;
      if (spec.cls === 'heavy' && e.kind === 'slash') (o.shoves++), shoveWarns.add(+e.duration.toFixed(2));
    } else touchOther(e.enemyId).warned = true;
  });
  sim.events.on('hit', (e: B) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    struck += e.damage;
    const w = lastWarn.get(e.attackerId);
    const label = e.attackerId === spec.id ? (spec.cls === 'heavy' && w?.kind === 'slash' ? 'shove' : w?.kind ?? e.kind) : `other#${e.attackerId}:${e.kind}`;
    o.by[label] = (o.by[label] ?? 0) + e.damage;
    if (e.attackerId !== spec.id) touchOther(e.attackerId).hit = true;
    if (!w || sim.time > w.until) o.unwarned.push({ at: +sim.time.toFixed(2), by: e.attackerId, kind: e.kind, damage: e.damage, sinceWarn: w ? +(sim.time - w.at).toFixed(2) : null });
  });
  while (sim.time < LIMIT) {
    if (keeper.hp() <= 0) { o.end = 'won'; break; }
    if (!player.alive()) { o.end = 'died'; break; }
    const d = Math.hypot(keeper.pos.x - player.pos.x, keeper.pos.z - player.pos.z);
    const awake = keeper.awareness() !== 'unaware' && d < NEAR;
    if (awake && metAt === null) metAt = sim.time;
    const foes = all.filter((a) => a.hp() > 0 && (a as B).awareness() !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < NEAR);
    for (const a of all) {
      if (a.id === spec.id || a.hp() <= 0) continue;
      if ((a as B).awareness() === 'alert') {
        const e = touchOther(a.id);
        e.alerted = true;
        e.minDist = Math.min(e.minDist, Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z));
      }
    }
    let input = foes.length ? him.decide(senseFor(sim, player, foes, events)) : null;
    if (!awake && !foes.length) input = scriptedInput(['forward'], [], [], Math.atan2(keeper.pos.x - player.pos.x, keeper.pos.z - player.pos.z));
    queue.push(input);
    events = [];
    sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
    const now = Math.max(0, player.hp()), back = now - (hp - struck);
    if (back > 0 && now > 0) o.healed += back;
    (hp = now), (struck = 0);
  }
  o.secs = +sim.time.toFixed(1);
  o.fightSecs = +(metAt === null ? 0 : sim.time - metAt).toFixed(1);
  o.left = Math.max(0, player.hp());
  o.lost = Object.values(o.by).reduce((a, b) => a + b, 0);
  o.joined = [...others.values()].map((e) => ({ ...e, minDist: +e.minDist.toFixed(1) }));
  return o;
}

const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s.length ? (s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2 : NaN; };

it.runIf(env.AKEEP === '1')('the two keepers of the autumn fork', () => {
  const rules = HEALTH_RULES as unknown as Record<string, unknown>;
  if (!('regenByWaiting' in rules)) throw new Error('hearts by waiting cannot be switched off on this build');
  rules.regenByWaiting = false;
  const L = buildJourney(1);
  say(`base ${env.AKEEP_BASE ?? 'ede15153'} | ${VERSION} | seed 1, full level with activation on | ${HEARTS} hearts, ${SHURIKENS} shurikens, Berserk + Fire | hearts by waiting: off | ${FIGHTS} fights a cell, seeds 1 to ${FIGHTS}`);
  for (const spec of KEEPERS) {
    const [sx, sz] = spec.start(L);
    say(`keeper ${spec.name} (group ${spec.group}, ${spec.cls}): player starts near (${sx.toFixed(1)}, ${sz.toFixed(1)})`);
    for (const who of ['decent', 'ordinary'] as const) {
      const all: Fight[] = [];
      for (let seed = 1; seed <= FIGHTS; seed++) { const f = one(L, spec, who, seed); all.push(f); console.log(`[akeep fight] ${JSON.stringify(f)}`); }
      const won = all.filter((f) => f.end === 'won'), kinds = [...new Set(all.flatMap((f) => Object.keys(f.by)))].sort();
      const unw = all.reduce((a, f) => a + f.unwarned.length, 0), joinFights = all.filter((f) => f.joined.length > 0);
      const joinIds = [...new Set(joinFights.flatMap((f) => f.joined.map((j) => `#${j.id}(${j.cls},g${j.group})`)))];
      say(`${spec.name}, ${who}: WON ${won.length} of ${all.length}, died ${all.filter((f) => f.end === 'died').length}, no end ${all.filter((f) => f.end === 'no end').length} | hearts lost: median ${med(all.map((f) => f.lost))}, worst ${Math.max(...all.map((f) => f.lost))} (of won, left median ${med(won.map((f) => f.left))}, worst ${won.length ? Math.min(...won.map((f) => f.left)) : '-'}) | fight secs: median ${med(all.map((f) => f.fightSecs))}, worst ${Math.max(...all.map((f) => f.fightSecs))} (total median ${med(all.map((f) => f.secs))}) | hits without warning: ${unw} | others joined: ${joinFights.length} of ${all.length} (${joinIds.join(', ') || 'none'}) | hearts lost to: ${kinds.map((k) => `${k} ${all.reduce((a, f) => a + (f.by[k] ?? 0), 0)}`).join(', ') || 'none'} | shoves ${all.reduce((a, f) => a + f.shoves, 0)} of ${all.reduce((a, f) => a + f.warnings, 0)}`);
    }
  }
  say(`knight shove warned for ${[...shoveWarns].join(' / ') || 'NO SHOVE DRAWN'} s | warnings not in his table: ${[...unknown].join(', ') || 'none'}`);
  expect(true).toBe(true);
}, 5_400_000);
