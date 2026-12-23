// @ts-nocheck
// MEASURING ONLY, NEVER MERGED: the third net on the walk along the route. Three walks in one run: with main's player (playerMain.ts), with the net,
// and with the net but its fetches out of a solid suppressed. The first and the last must be the same, hash for hash, at every step.
// Sim activation (src/game/main.ts: `new Sim(level, { activation: true })`) must not change a boss fight. For each of
// the journey's four arenas (the game's own debug start `?at=arenaN`, the registry's enemy factories, gates), one
// scripted fight is run with activation off and on, and every fixed step's trace is compared: the boss's and the
// player's views, every actor within ACTIVATION.full of the player, and every event. Also: the step-time saving along
// the journey's route. Heavy (builds the journey 8×): opt in with RN_ACTIVATION_TRACE=1.
import { stone, report, reset } from './stoneWatch';
import { describe, expect, it } from 'vitest';
import type { Actor, BossId, InputState, Level } from '../core/contract';
import { ACTIVATION, FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { applyDebugStart, resolveDebugStart } from '../game/debugStart';
import { rejectWispSpawns } from '../game/wispGuard';
import { createArcher } from '../mechanics/archer';
import { createBandit, createBanditKing } from '../mechanics/bandit';
import { createShogun, createShogunMaster } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { createDragonEmpress } from '../mechanics/empress';
import { createNinja, prepareNav } from '../mechanics/enemies';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createPlayer } from '../mechanics/player';
import { createHollowRonin } from '../mechanics/ronin';
import { PLAYER } from '../mechanics/shared/tuning';
import { byClass, spawnEnemies, type EnemyFactory } from '../mechanics/shared/enemy';
import { buildJourney } from '../world';
import { gameSim } from './headless';
import { ascentJourneyDraft } from '../world/relief.draft';
import type { RailPoint } from './route';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUN = env.RN_IDENTITY === '1';
const SECONDS = Number(env.RN_TRACE_SECONDS ?? 40);

function byBoss(bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory {
  return (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);
}

/** The game's wiring (src/game/main.ts + registry.ts), headless: level → Sim → debug start → gates → player → enemies → nav. */
function world(activation: boolean, at: string | null, defeat = false) {
  const level: Level = buildJourney(1);
  const sim = new Sim(level, { activation });
  if (at) {
    const sec = resolveDebugStart(new URLSearchParams(`at=${at}`), level, sim.physics);
    if (!sec) throw new Error(`no debug start ${at}`);
    applyDebugStart(level, sec);
  }
  const gates = new GateController(sim, { swing: true });
  const kit = createCombatKit();
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false, maxHp: PLAYER.hearts.start });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  if (defeat) {
    // the defeat run: the player cannot die, and every boss starts at 40 HP (the game's ?bosshp test option)
    player.receiveHit = () => ({ applied: false, damage: 0, killed: false });
    for (const sp of level.spawns.enemies) if (sp.kind === 'shogun') sp.debugHp = 40;
  }
  const ninja = rejectWispSpawns(byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit }));
  const shogun = byBoss({ shogun: createShogunMaster, hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  prepareNav(sim.physics);
  return { level, sim, gates, player };
}

/** A deterministic fighter: walk at the nearest living boss, strike when close, dodge every 2.5 s, throw every 3.1 s. */
function fighterInput(step: number, me: Actor, boss: Actor | undefined): InputState {
  const s = emptyInput();
  if (!boss) return s;
  const dx = boss.pos.x - me.pos.x;
  const dz = boss.pos.z - me.pos.z;
  const d = Math.hypot(dx, dz);
  s.cameraYaw = Math.atan2(dx, dz);
  s.cameraPos = { x: me.pos.x - Math.sin(s.cameraYaw) * 4.5, y: me.pos.y + 2.2, z: me.pos.z - Math.cos(s.cameraYaw) * 4.5 };
  s.aimDir = { x: Math.sin(s.cameraYaw), y: 0, z: Math.cos(s.cameraYaw) };
  const press = (a: keyof InputState['pressed']) => {
    s.pressed[a] = true;
    s.down[a] = true;
  };
  if (d > 2.6) {
    s.down.forward = true;
    s.held.forward = FIXED_DT;
    s.move = { x: 0, y: 1 };
  }
  if (d < 3.2 && step % 24 === 0) press('attack');
  if (step % 150 === 75) press('dodge');
  if (step % 186 === 93) press('throw');
  return s;
}

interface Trace {
  /** per step: the boss(es) and the player (views) and every event whose type or payload names the boss or the player */
  fight: string[];
  /** per step: every other actor within ACTIVATION.full of the player (views) */
  near: Map<number, string>[];
  /** per step: gate and seal events */
  gates: string[];
  /** per step: every other event */
  other: string[];
}

/** The animation clocks of a view: the only fields activation may change for an actor (a thinned actor's idle loop runs
 *  on the time it was updated; it is not gameplay state). */
const CLOCKS = new Set(['animTime', 'animProgress']);
export const gameplay = (json: string): string => JSON.stringify(JSON.parse(json, (k, v) => (CLOCKS.has(k) ? undefined : v)));

function fight(activation: boolean, arena: string, defeat = false): { trace: Trace; bossName: string; bossId: number; playerHp: number; bossHp: number } {
  const { sim, gates, player } = world(activation, arena, defeat);
  const bosses = () => sim.actors.filter((a) => a.kind === 'shogun');
  const events: [string, string][] = [];
  sim.events.onAny((type, payload) => events.push([String(type), JSON.stringify(payload)]));
  const trace: Trace = { fight: [], near: [], gates: [], other: [] };
  const nearest = () => {
    let best: Actor | undefined;
    let bd = Infinity;
    for (const b of bosses()) {
      if (!b.alive()) continue;
      const d = Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z);
      if (d < bd) ((bd = d), (best = b));
    }
    return best;
  };
  const boss0 = nearest();
  const ids = new Set(bosses().map((b) => b.id).concat(player.id));
  const mentions = (payload: string) => [...ids].some((id) => new RegExp(`"(enemyId|id|attackerId|targetId|sourceId|actorId|by|bossId)":${id}[,}]`).test(payload));
  const steps = Math.round(SECONDS / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    sim.step(fighterInput(i, player, nearest()), FIXED_DT);
    gates.step();
    const f: string[] = [];
    const near = new Map<number, string>();
    for (const a of sim.actors) {
      if (ids.has(a.id)) f.push(`${a.id}:${JSON.stringify(a.view())}`);
      else if (Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) <= ACTIVATION.full) near.set(a.id, JSON.stringify(a.view()));
    }
    const fe: string[] = [];
    const ge: string[] = [];
    const oe: string[] = [];
    for (const [t, p] of events) (t.startsWith('gate') || t.startsWith('seal') ? ge : t.startsWith('boss') || t.startsWith('player') || mentions(p) ? fe : oe).push(`${t} ${p}`);
    events.length = 0;
    trace.fight.push(`${f.join('|')} EV ${fe.join(';')}`);
    trace.gates.push(ge.join(';'));
    trace.other.push(oe.join(';'));
    trace.near.push(near);
  }
  return { trace, bossName: boss0 ? `${boss0.view().boss ?? 'shogun'} #${boss0.id}` : 'none', bossId: boss0?.id ?? -1, playerHp: player.hp(), bossHp: boss0?.hp() ?? -1 };
}



function journeyRoute(): RailPoint[] {
  const out: RailPoint[] = [];
  for (const p of ascentJourneyDraft().paths)
    for (const [x, , z] of p.points) {
      const last = out[out.length - 1];
      if (last && Math.hypot(last.x - x, last.z - z) > 60) continue;
      out.push({ x, z, note: last?.note === p.id ? undefined : p.id });
    }
  return out;
}
class H {
  a = 0x811c9dc5 >>> 0;
  b = 0x01000193 >>> 0;
  add(s: string): void {
    let a = this.a;
    let b = this.b;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    }
    this.a = a;
    this.b = b;
  }
  hex(): string {
    return this.a.toString(16).padStart(8, '0') + this.b.toString(16).padStart(8, '0');
  }
}
const num = (x: number) => (Object.is(x, -0) ? '-0' : String(x));

import { Player as PlayerMain } from '../mechanics/player/playerMain';
const hashes: Record<string, string> = {};
function walk(mode: 'before' | 'net' | 'muted'): string {
  const g = gameSim(buildJourney(1), journeyRoute(), 12);
  prepareNav(g.sim.physics);
  const pl = g.sim.actors.find((q) => q.id === 1) as any, ph = g.sim.physics as any, say = (t: string) => console.log(`NETWALK ${mode} ${t}`);
  let steps = 0, fires = 0, others = 0, deep = 0;
  if (mode === 'before') Object.setPrototypeOf(pl, PlayerMain.prototype); // (the same fields; main's methods)
  const orig = pl.unstuckReturn.bind(pl);
  const inner = () => { const b = pl.body.bounds(), e = 0.02; return { min: { x: b.min.x + e, y: b.min.y + e, z: b.min.z + e }, max: { x: b.max.x - e, y: b.max.y - e, z: b.max.z - e } }; };
  const p3 = (v: any) => `(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`;
  pl.unstuckReturn = (c: any, why: string, sec: number) => {
    const at = { ...pl.pos }, sol = ph.querySolids(inner()).map((q: any) => `#${q.id} ${q.tag ?? q.material}`).join(' + '), mine = why === 'inside a solid';
    const r = mine && mode === 'muted' ? false : orig(c, why, sec);
    if (mine) fires++; else others++;
    say(`step ${steps}: ${why}, at ${p3(at)}, ground ${ph.terrainHeight(at.x, at.z).toFixed(3)}, in ${sol || 'no solid'}; ${r ? `put to ${p3(pl.pos)}` : 'not moved'}; rail s ${Number(g.s).toFixed(2)}`);
    return r;
  };
  const h = new H(), ev: string[] = [], marks: string[] = [];
  g.sim.events.onAny((t, p) => ev.push(`${String(t)} ${JSON.stringify(p)}`));
  // (for the valley, the captain: how near he comes to every barred gate, and the highest count within 12 m of it or in its court; the raised palace)
  const level = ph.level as Level, near = (level.barredGates ?? []).map((q) => ({ id: q.id, bar: q.bar[0], court: q.court, d: Infinity, top: 0, steps: 0 }));
  const palace = { steps: 0, top: 0, low: Infinity, high: -Infinity, inside: 0 };
  const off = (b: any): number => Math.hypot(Math.max(b.min.x - pl.pos.x, 0, pl.pos.x - b.max.x), Math.max(b.min.z - pl.pos.z, 0, pl.pos.z - b.max.z));
  while (g.s < g.rail.length) {
    const from = { ...pl.pos };
    g.step();
    steps++;
    for (const q of near) {
      const d = off(q.bar);
      q.d = Math.min(q.d, d);
      if (d < 12 || off(q.court) === 0) { q.steps++; q.top = Math.max(q.top, stone.cur); }
    }
    if (pl.pos.z > 740) { palace.steps++; palace.top = Math.max(palace.top, stone.cur); if (stone.cur > 0) palace.inside++; palace.low = Math.min(palace.low, pl.pos.y); palace.high = Math.max(palace.high, pl.pos.y); }
    if (!ph.isFree(inner())) {
      if (++deep === 1 || deep % 15 === 0) say(`in a solid for ${deep} steps, step ${steps}: ${p3(pl.pos)}, moved ${Math.hypot(pl.pos.x - from.x, pl.pos.y - from.y, pl.pos.z - from.z).toFixed(3)} m, mode ${pl.motor.mode}, in ${ph.querySolids(inner()).map((q: any) => `#${q.id} ${q.tag ?? q.material}`).join(' + ') || 'the ground only'}, rail s ${Number(g.s).toFixed(2)}`);
    } else deep = 0;
    for (const a of g.sim.actors) h.add(`${a.id}|${num(a.pos.x)}|${num(a.pos.y)}|${num(a.pos.z)}|${num(a.vel.x)}|${num(a.vel.y)}|${num(a.vel.z)}|${a.alive()}|${a.hp()}|${JSON.stringify(a.view())}`);
    h.add(ev.join(';'));
    ev.length = 0;
    if (steps % 500 === 0) marks.push(`${steps}:${h.hex()}`);
  }
  if (mode === 'net') {
    for (const q of near) console.log(`STONE walk, gate ${q.id}: he comes within ${q.d.toFixed(1)} m of its bar, ${q.steps} steps in its court or within 12 m; the highest count there ${q.top.toFixed(3)} s`);
    console.log(`STONE walk, palace (z over 740): ${palace.steps} steps, his feet from ${palace.low.toFixed(1)} to ${palace.high.toFixed(1)} m, ${palace.inside} steps in a solid; the highest count there ${palace.top.toFixed(3)} s`);
  }
  say(`${steps} steps, ${g.sim.actors.length} bodies, ${fires} fetches out of a solid${mode === 'muted' ? ' asked for and suppressed' : ''}, ${others} other returns; hash ${h.hex()} (${marks.join(' ')})`);
  return h.hex();
}
describe('the third net on the walk along the route', () => {
  it("with main's player", () => { hashes.before = walk('before'); }, 1_800_000);
  it('with the net', () => { reset(); hashes.net = walk('net'); report('the route walk'); }, 1_800_000);
  it('with the net, its fetches suppressed: the same as before at every step', () => { hashes.muted = walk('muted'); expect(hashes.muted).toBe(hashes.before); }, 1_800_000);
});
