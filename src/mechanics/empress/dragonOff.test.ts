// THE HUNTING DRAGON SWITCHED OFF CHANGES NOTHING: her fights in her real court, every step hashed (every actor's place, facing, life, every
// projectile and every patch), against the hashes recorded before a line of hers was touched (3e4803d4, on the test machine). Half of them start with her
// at 55 % health, so her second phase, the only one that may ever cast it, is covered.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { buildJourney } from '../../world/ascent/journey';
import { fireField } from '../shared/fire';
import { fight, type BotKind } from './bots';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function court(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const mix = (h: number, n: number): number => Math.imul(h ^ (Math.round(n * 1e4) | 0), 16777619) >>> 0;

// (a change to her, her guards, the player or her court that is meant to move her fights records these anew: the lines are printed)
const RECORDED: Record<string, string> = {
  'decent 1': 'e2488f00',
  'skilled 2': '78bc34e',
  'decent 3, phase 2': 'c7fb7e3d',
  'skilled 4, phase 2': '717a426a',
};

describe('the hunting dragon, off', () => {
  for (const [kind, seed, half] of [['decent', 1, false], ['skilled', 2, false], ['decent', 3, true], ['skilled', 4, true]] as [BotKind, number, boolean][]) {
    const name = `${kind} ${seed}${half ? ', phase 2' : ''}`;
    it(`${name}: the same fight, step for step`, { timeout: 600_000 }, () => {
      let h = 2166136261, steps = 0;
      const r = fight(kind, seed, {
        arena: court(), berserk: true, maxTime: 40,
        setup: (w) => { if (half) (w.empress as unknown as { health: { hp: number; max: number } }).health.hp = Math.round((w.empress as unknown as { health: { max: number } }).health.max * 0.55); },
        onStep: (w) => {
          steps++;
          for (const a of w.sim.actors as (Actor & { yaw?: number })[]) { h = mix(h, a.id); h = mix(h, a.pos.x); h = mix(h, a.pos.y); h = mix(h, a.pos.z); h = mix(h, a.yaw ?? 0); h = mix(h, a.alive() ? 1 : 0); }
          for (const p of (w.sim as unknown as { projectiles: { pos: { x: number; y: number; z: number } }[] }).projectiles) { h = mix(h, p.pos.x); h = mix(h, p.pos.y); h = mix(h, p.pos.z); }
          for (const z of fireField(w.sim.physics).views()) { h = mix(h, z.pos.x); h = mix(h, z.pos.z); h = mix(h, z.radius); h = mix(h, z.age); }
        },
      });
      console.log(`[dragon-off] ${name}: ${h.toString(16)} over ${steps} steps, her health ${r.empressHp}, casts ${r.casts}, pips lost ${r.pipsLost}`);
      expect(steps).toBeGreaterThan(300);
      expect(r.casts).toBeGreaterThan(1);
      expect(h.toString(16)).toBe(RECORDED[name]);
    });
  }
});
