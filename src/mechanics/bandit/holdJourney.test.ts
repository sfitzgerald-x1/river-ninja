// SQUAD HOLD (bandit) — the bandit reviewer's authored case on a22783ee (the lead a67ac790): on the real journey
// (seed 1) the player comes from his spawn straight at group 1's camp (≈ 7 m/s, set on the ground every step); at tick
// 1,319 camp sitter 108, still seated, is in clear view 6.44 m away. Its view() — the animation clock the camp seat's breathing reads above all — must be the same
// on EVERY tick in all three modes: full rate (activation off), activation on with squad hold off (it slept by
// DISTANCE first), and activation on with hold on (held).
import { expect, it } from 'vitest';
import type { Actor, CharacterView, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { HOLD_SWITCH } from '../enemies/squad';
import { isBandit } from './bandit';

const TICKS = 1_330;
type Mode = 'full' | 'thin' | 'held';

function run(mode: Mode): { views: Map<number, string[]>; sitterAt1319: { dist: number; view: CharacterView } | null } {
  HOLD_SWITCH.on = mode === 'held';
  try {
    const L = (A.buildJourney as (s: number) => Level)(1);
    const sim = new Sim(L, { activation: mode !== 'full' });
    const player = components.createPlayer(sim, L) as unknown as Actor & { health: { invuln: number; hp: number; max: number } };
    components.spawnEnemies(sim, L);
    // from the spawn straight at sitter 108, arriving 6.44 m from it on tick 1,319; the player invulnerable
    const s108 = L.spawns.enemies.find((e) => e.id === 108)!.pos;
    const from = { ...L.spawns.player };
    const span = Math.hypot(s108.x - from.x, s108.z - from.z);
    const speed = (span - 6.44) / (1_319 * FIXED_DT);
    const views = new Map<number, string[]>();
    let sitter: { dist: number; view: CharacterView } | null = null;
    for (let i = 0; i < TICKS; i++) {
      const f = Math.min(1, (speed * (i + 1) * FIXED_DT) / span);
      const pos = { x: from.x + (s108.x - from.x) * f, z: from.z + (s108.z - from.z) * f };
      Object.assign(player.pos, { x: pos.x, y: sim.physics.groundHeight(pos.x, pos.z, 200).y, z: pos.z });
      player.health.invuln = 5;
      player.health.hp = player.health.max;
      sim.step(emptyInput(), FIXED_DT);
      for (const a of sim.actors) {
        if (!isBandit(a) || a.groupId !== 1) continue;
        const v = a.view();
        (views.get(a.id) ?? views.set(a.id, []).get(a.id)!).push(JSON.stringify(v));
        if (i === 1318 && a.id === 108) sitter = { dist: Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z), view: v };
      }
    }
    return { views, sitterAt1319: sitter };
  } finally {
    HOLD_SWITCH.on = true;
  }
}

it("the reviewer's authored approach (journey seed 1, group 1): every bandit's view() identical on every tick at full rate, dormant by distance and held — sitter 108 at tick 1,319", { timeout: 600_000 }, () => {
  const full = run('full');
  const thin = run('thin');
  const held = run('held');
  const s = full.sitterAt1319!;
  console.log(`[bandit hold journey] sitter 108 at tick 1,319: ${s.dist.toFixed(2)} m from the player, ${s.view.anim} animTime ${s.view.animTime.toFixed(3)} s (full) / ${held.sitterAt1319!.view.animTime.toFixed(3)} s (held) / ${thin.sitterAt1319!.view.animTime.toFixed(3)} s (dormant by distance, hold off); group 1 bandits ${[...full.views.keys()].join(', ')}`);
  expect(s.view.anim).toBe('sit');
  expect(Math.abs(s.dist - 6.44)).toBeLessThan(0.05);
  for (const [id, rows] of full.views) {
    const t = thin.views.get(id)!;
    const h = held.views.get(id)!;
    for (let i = 0; i < rows.length; i++) {
      if (t[i] !== rows[i]) expect(t[i], `bandit ${id}, tick ${i + 1}: activation (hold off) vs full rate`).toBe(rows[i]);
      if (h[i] !== rows[i]) expect(h[i], `bandit ${id}, tick ${i + 1}: held vs full rate`).toBe(rows[i]);
    }
  }
});
