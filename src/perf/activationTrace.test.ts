// Sim activation (src/game/main.ts: `new Sim(level, { activation: true })`) must not change a boss fight. For each of
// the journey's four arenas (the game's own debug start `?at=arenaN`, the registry's enemy factories, gates), one
// scripted fight is run with activation off and on, and every fixed step's trace is compared: the boss's and the
// player's views, every actor within ACTIVATION.full of the player, and every event. Also: the step-time saving along
// the journey's route. Heavy (builds the journey 8×): opt in with RN_ACTIVATION_TRACE=1.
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

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUN = env.RN_ACTIVATION_TRACE === '1';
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
const gameplay = (json: string): string => JSON.stringify(JSON.parse(json, (k, v) => (CLOCKS.has(k) ? undefined : v)));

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

function compare(arena: string, defeat: boolean) {
  const off = fight(false, arena, defeat);
  const on = fight(true, arena, defeat);
  const n = off.trace.fight.length;
  const firstDiff = (a: string[], b: string[]) => {
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
    return -1;
  };
  const fightDiff = firstDiff(off.trace.fight, on.trace.fight);
  const gateDiff = firstDiff(off.trace.gates, on.trace.gates);
  const otherDiff = firstDiff(off.trace.other, on.trace.other);
  // other actors within ACTIVATION.full of the player: gameplay state (views without animation clocks) must match;
  // clock-only differences are listed
  let gameplayDiff = '';
  const clockOnly = new Map<number, { from: number; steps: number }>();
  for (let i = 0; i < n && !gameplayDiff; i++) {
    const A = off.trace.near[i];
    const B = on.trace.near[i];
    for (const id of new Set([...A.keys(), ...B.keys()])) {
      const va = A.get(id);
      const vb = B.get(id);
      if (va === vb) continue;
      if (!va || !vb) {
        gameplayDiff = `step ${i}: actor ${id} within ${ACTIVATION.full} m only with activation ${va ? 'off' : 'on'}`;
        break;
      }
      if (gameplay(va) !== gameplay(vb)) {
        gameplayDiff = `step ${i}: actor ${id}\n  off: ${gameplay(va).slice(0, 500)}\n  on:  ${gameplay(vb).slice(0, 500)}`;
        break;
      }
      const c = clockOnly.get(id) ?? { from: i, steps: 0 };
      c.steps++;
      clockOnly.set(id, c);
    }
  }
  const count = (t: string[], re: RegExp) => t.filter((l) => re.test(l)).length;
  const defeated = count(off.trace.fight, /bossDefeated/);
  console.log(`[activation] ${arena}${defeat ? ' DEFEAT RUN' : ''} (${off.bossName}): ${n} steps; boss + player + their events identical ${fightDiff < 0}; gate events identical ${gateDiff < 0} (${count(off.trace.gates, /gate/)} steps with gate events); other events identical ${otherDiff < 0}; nearby actors' gameplay state identical ${!gameplayDiff}; clock-only offsets: ${[...clockOnly].map(([id, c]) => `#${id} from step ${c.from} (${c.steps} steps)`).join(', ') || 'none'}; end HP player ${off.playerHp}/${on.playerHp}, boss ${off.bossHp}/${on.bossHp}; bossDefeated ${defeated}/${count(on.trace.fight, /bossDefeated/)}`);
  if (fightDiff >= 0) console.log(`[activation]   fight off: ${off.trace.fight[fightDiff].slice(0, 600)}\n[activation]   fight on:  ${on.trace.fight[fightDiff].slice(0, 600)}`);
  if (gateDiff >= 0) console.log(`[activation]   gates step ${gateDiff} off: ${off.trace.gates[gateDiff]}\n[activation]   on: ${on.trace.gates[gateDiff]}`);
  if (gameplayDiff) console.log(`[activation]   ${gameplayDiff}`);
  expect(fightDiff).toBe(-1);
  expect(gateDiff).toBe(-1);
  expect(otherDiff).toBe(-1);
  expect(gameplayDiff).toBe('');
  return { defeated };
}

describe.runIf(RUN)('activation on: boss fights unchanged', () => {
  it.each(['arena1', 'arena2', 'arena3', 'arena4'])('%s', (arena) => {
    compare(arena, false);
  }, 900_000);

  it.each(['arena1', 'arena4'])('%s to the boss\'s defeat (player invulnerable, boss at 40 HP)', (arena) => {
    const { defeated } = compare(arena, true);
    expect(defeated).toBeGreaterThan(0);
  }, 900_000);

  it('step-time saving along the journey (player at each arena door and on the road)', () => {
    for (const at of [null, 'boss1', 'boss2', 'boss3', 'boss4']) {
      const row: string[] = [];
      for (const activation of [false, true]) {
        const { sim, player } = world(activation, at);
        for (let i = 0; i < 120; i++) sim.step(emptyInput(), FIXED_DT);
        let updated = 0;
        for (const a of sim.actors) {
          const up = a.update.bind(a);
          a.update = (ctx) => {
            updated++;
            up(ctx);
          };
        }
        const steps = 900;
        const times: number[] = [];
        for (let i = 0; i < steps; i++) {
          const t0 = performance.now();
          sim.step(emptyInput(), FIXED_DT);
          times.push(performance.now() - t0);
        }
        times.sort((x, y) => x - y);
        const mean = times.reduce((x, y) => x + y, 0) / times.length;
        row.push(`${activation ? 'on ' : 'off'}: ${sim.actors.length} actors, ${(updated / steps).toFixed(1)} updated/step, step mean ${mean.toFixed(2)} ms, p99 ${times[Math.floor(0.99 * (times.length - 1))].toFixed(2)} ms`);
        void player;
      }
      console.log(`[activation] at ${at ?? 'start'} — ${row.join(' | ')}`);
    }
  }, 900_000);
});
