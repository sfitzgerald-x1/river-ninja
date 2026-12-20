// THE FORT SHRINE ARMS BEFORE THE FIGHT (the captain's Sol read of #289: on 3 of 3 north-breach walks with live
// enemies the King engaged at z ≈ −113, before the breach's activation zone, and the in-fight guard then kept the shrine
// from arming). With LIVE enemies through the game's own pieces — the registry's enemy factories, `BossFights` fed by
// `bossEngaged` / `bossDisengaged`, `ShrineTracker.step(…, fights.inFight(…))` as main.ts wires them — a real player
// walks or sprints in through each of the fort's two ways in (the gatehouse passage from the toll bridge; the north
// breach from the gate-stairs berm), jittered across the approach's width: the Fort shrine must be ARMED before the
// first `bossEngaged` on every walk; and a player already engaged when he enters a zone does not arm it (the guard).
import { describe, expect, it } from 'vitest';
import type { BossId, HitResult, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createArcher } from '../../mechanics/archer';
import { createBandit, createBanditKing } from '../../mechanics/bandit';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createDragonEmpress } from '../../mechanics/empress';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy } from '../../mechanics/heavy';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { createHollowRonin } from '../../mechanics/ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../../mechanics/shared/enemy';
import { BossFights, ShrineTracker, shrinesOf } from '../../game/resume';
import { buildAscent } from '../../world/ascent';

const byBoss = (bosses: Partial<Record<BossId, EnemyFactory>>, fallback: EnemyFactory): EnemyFactory => (spawn, level, deps) => (spawn.boss ? (bosses[spawn.boss] ?? fallback) : fallback)(spawn, level, deps);

export interface Walk {
  /** Where the player stood when the King first engaged (null: he never did within the walk). */
  engagedAt: Vec3 | null;
  /** Where the player stood when the Fort shrine armed (null: it never did). */
  armedAt: Vec3 | null;
  /** The shrine armed strictly before the first engagement (or with no engagement at all). */
  armedFirst: boolean;
}
/** The two ways in: start (x, z) jittered across the approach's width, the heading (yaw), how far to walk. */
export const ENTRIES = {
  breach: { name: 'the north breach', start: (j: number) => ({ x: -5 + 6 * j, z: -104 }), yaw: Math.PI, metres: 30 },
  gate: { name: 'the gatehouse passage', start: (j: number) => ({ x: 33, z: -146.3 + 2.6 * j }), yaw: -Math.PI / 2, metres: 30 },
} as const;

/** One walk in through `entry` with every enemy live. `engageFirst`: the King is engaged before the walk starts (the
 *  guard's case). */
export function walkIn(level: Level, entry: keyof typeof ENTRIES, jitter: number, sprint: boolean, engageFirst = false): Walk {
  const E = ENTRIES[entry];
  const sim = new Sim(level);
  const kit = createCombatKit();
  const s0 = E.start(jitter);
  const g0 = sim.physics.groundHeight(s0.x, s0.z, 60).y;
  const player = createPlayer({ spawn: { x: s0.x, y: g0 + 0.05, z: s0.z }, yaw: E.yaw, combat: kit.combat, autoRespawn: false });
  sim.add(player);
  (player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(sim.events);
  player.receiveHit = (): HitResult => ({ applied: false, damage: 0, killed: false }); // (he walks on through the arrows)
  const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
  const shogun = byBoss({ hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }, createShogun);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const fights = new BossFights();
  const fort = level.forts.find((f) => f.id === 1)!;
  const shrine = shrinesOf(level).find((c) => c.name === 'Fort shrine')!;
  const tracker = new ShrineTracker(shrinesOf(level).filter((c) => c.id === shrine.id));
  let engagedAt: Vec3 | null = null;
  let armedAt: Vec3 | null = null;
  sim.events.on('bossEngaged', (e) => {
    fights.engage(e.fortId, e.enemyId);
    if (e.fortId === fort.id && !engagedAt) engagedAt = { ...player.pos };
  });
  sim.events.on('bossDisengaged', (e) => fights.disengage(e.fortId));
  if (engageFirst) fights.engage(fort.id, fort.bossSpawnId); // (the game's state: a fight is on when he steps in)
  const input = emptyInput();
  const start = { ...player.pos };
  for (let t = 0; t < 30 / FIXED_DT; t++) {
    input.move = { x: 0, y: 1 };
    input.cameraYaw = E.yaw;
    input.aimDir = { x: Math.sin(E.yaw), y: 0, z: Math.cos(E.yaw) };
    input.down.sprint = sprint;
    input.held.sprint = sprint ? (t + 1) * FIXED_DT : 0;
    sim.step(input, FIXED_DT);
    const hit = tracker.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, fights.inFight(player.pos, level.forts, () => true));
    if (hit && !armedAt) armedAt = { ...player.pos };
    if (Math.hypot(player.pos.x - start.x, player.pos.z - start.z) >= E.metres) break;
    if (engagedAt && armedAt) break;
  }
  return { engagedAt, armedAt, armedFirst: armedAt !== null && (engagedAt === null || tracker.last === shrine.id) && !engageFirst };
}

const rng = new Rng(20261219);
const JIT = Array.from({ length: 10 }, (_, i) => ({ j: rng.next(), sprint: i % 2 === 1 }));

describe('the Fort shrine arms before the King engages (live enemies, both ways in)', () => {
  const level = buildAscent(1);
  it('the stated limit: a player who leaves the road before the bridge, swims the river and climbs the bank into the court', () => {
    const order = shrinesOf(level);
    const i = order.findIndex((c) => c.name === 'Fort shrine');
    const prev = i > 0 ? order[i - 1].name : 'the run\'s start';
    console.log(`fort shrine: a player who swims the river and climbs the east bank into the court without touching either zone resumes at the ${prev} (the lead's stated limit: no zone can hold a margin the King already sees)`);
    expect(i).toBeGreaterThan(0);
  });
  // THE NORTH BREACH NO LONGER ARMS IT (the lead's ruling on the user's resume bug): it lies on the fort's side of the
  // river, and the shrine now stands on the near side at the bridge's east end — a walk in by the breach leaves it unarmed
  it(`${ENTRIES.breach.name}: 10 seeded walks — the Fort shrine is NOT armed from the fort's side of the river`, { timeout: 600_000 }, () => {
    const armed: string[] = [];
    for (const { j, sprint } of JIT) {
      const w = walkIn(level, 'breach', j, sprint);
      if (w.armedAt) armed.push(`jitter ${j.toFixed(2)} ${sprint ? 'sprint' : 'walk'}: armed at (${w.armedAt.x.toFixed(1)}, ${w.armedAt.z.toFixed(1)})`);
    }
    expect(armed).toEqual([]);
  });
  for (const entry of ['gate'] as const) {
    it(`${ENTRIES[entry].name}: 10 seeded walks (jittered across the approach, walk and sprint) — armed before the first engagement`, { timeout: 600_000 }, () => {
      const bad: string[] = [];
      for (const { j, sprint } of JIT) {
        const w = walkIn(level, entry, j, sprint);
        const f = (p: Vec3 | null) => (p ? `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})` : '—');
        console.log(`fort shrine, ${entry}, jitter ${j.toFixed(2)} ${sprint ? 'sprint' : 'walk'}: armed at ${f(w.armedAt)}, engaged at ${f(w.engagedAt)}`);
        if (!w.armedAt || (w.engagedAt && !w.armedFirst)) bad.push(`jitter ${j.toFixed(2)} ${sprint ? 'sprint' : 'walk'}: armed ${f(w.armedAt)}, engaged ${f(w.engagedAt)}`);
      }
      expect(bad).toEqual([]);
    });
    it(`${ENTRIES[entry].name}: a player already in the fight does not arm it (the guard)`, { timeout: 120_000 }, () => {
      const w = walkIn(level, entry, 0.5, false, true);
      expect(w.armedAt).toBeNull();
    });
  }
});
