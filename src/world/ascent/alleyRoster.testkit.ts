// THE SHRINE ALLEY's REAL ROSTER (the lead's ruling on #455): the alley's two groups (bandits 121–123, archers 124–125) made
// from the level's OWN spawns by the GAME's factories (src/game/registry.ts `enemyFactories`: blade, archer, heavy, phantom,
// BANDIT — a harness without `bandit` silently makes blade ninjas of them), the real Player and the real combat kit; the
// group alerted to him where he stands; he stands still (or crouched) and every hit on him is logged.
import type { EnemySpawn, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createArcher } from '../../mechanics/archer';
import { createBandit } from '../../mechanics/bandit';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy } from '../../mechanics/heavy';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { byClass } from '../../mechanics/shared/enemy';

/** the game's ninja factory, exactly as registry.ts builds it (no wisps in level data) */
export const gameNinja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });

export const ALLEY_IDS = [121, 122, 123, 124, 125];

export interface Exposure {
  /** seconds from the alert to the first damage (null: none within the window) */
  first: number | null;
  hits: { by: number; kind: string; t: number }[];
  /** the player's feet where he ended (he must not have been knocked off the point for the reading to count) */
  end: Vec3;
}

/** The player at `at` (still, or crouched: Ctrl held), the alley's groups alerted to him after 0.1 s, `seconds` run (stops at
 *  the first hit when `stopAtFirst`). The roster: `spawns` (default: the level's alley spawns) by the game's factories. */
export function exposure(L: Level, at: Vec3, o: { crouch?: boolean; seconds?: number; stopAtFirst?: boolean; spawns?: EnemySpawn[] } = {}): Exposure {
  const sim = new Sim(L);
  const kit = createCombatKit();
  const p = createPlayer({ spawn: at, yaw: 0, combat: kit.combat, autoRespawn: false, maxHp: 999 });
  sim.add(p);
  const spawns = o.spawns ?? L.spawns.enemies.filter((e) => ALLEY_IDS.includes(e.id));
  const enemies = spawns.map((s) => gameNinja(s, L, { shuriken: kit.shuriken }));
  for (const e of enemies) sim.add(e);
  const hits: Exposure['hits'] = [];
  let t0 = 0;
  sim.events.onAny((type, pl) => {
    const q = pl as Record<string, unknown>;
    if (type === 'hit' && q.targetId === p.id) hits.push({ by: Number(q.attackerId ?? q.ownerId ?? -1), kind: String(q.kind), t: sim.time - t0 });
  });
  const input = () => (o.crouch ? scriptedInput(['sneak'], [], [], 0) : emptyInput());
  for (let i = 0; i < Math.round(0.1 / FIXED_DT); i++) sim.step(input(), FIXED_DT);
  const ctx = sim.context(emptyInput(), FIXED_DT);
  for (const e of enemies) (e as unknown as { notice: (c: typeof ctx, at: Vec3, r: string) => void }).notice(ctx, { ...p.pos }, 'group');
  t0 = sim.time;
  const n = Math.round((o.seconds ?? 30) / FIXED_DT);
  for (let i = 0; i < n; i++) {
    sim.step(input(), FIXED_DT);
    if (o.stopAtFirst && hits.length) break;
  }
  return { first: hits.length ? hits[0].t : null, hits, end: { ...p.pos } };
}
