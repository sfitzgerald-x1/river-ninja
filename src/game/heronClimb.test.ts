// Regression (review of PR #25): the broad-phase grid size must not change gameplay. Seed-1 Heron Gate: a jump + double
// jump at the fort wall beside the gate climbs and mantles (16 m cells did); grid-order-dependent wall picks wall-ran
// the non-climbable gate instead.
import { expect, it } from 'vitest';
import { Sim } from '../core/sim';
import { scriptedInput } from '../core/input';
import { FIXED_DT } from '../core/contract';
import { buildRiverValley } from '../world/riverValley';
import { createPlayer } from '../mechanics/player';
import { createCombatKit } from '../mechanics/combat';
it('Heron Gate: jump + double jump onto the wall beside the gate climbs and mantles (grid order independent)', { timeout: 60_000 }, () => {
  const level = buildRiverValley(1);
  const sim = new Sim(level);
  const kit = createCombatKit();
  const p = createPlayer({ spawn: { x: 124.3, y: 20.01, z: 86 }, yaw: 0, combat: kit.combat }) as any;
  sim.add(p);
  for (let i = 0; i < 10; i++) sim.step(scriptedInput([]), FIXED_DT);
  let maxY = -1e9; const anims: string[] = [];
  for (let t = 0; t < 240; t++) {
    const down: any[] = ['forward']; const pressed: any[] = [];
    if (t === 0 || t === 17) pressed.push('jump');
    if (t < 16 || (t >= 17 && t < 200)) down.push('jump');
    const i = scriptedInput(down, pressed);
    sim.step(i, FIXED_DT);
    maxY = Math.max(maxY, p.pos.y); const a = p.view().anim; if (anims[anims.length - 1] !== a) anims.push(a);
  }
  expect(anims).toContain('climb');
  expect(anims).toContain('mantle');
  expect(anims).not.toContain('wallRunUp');
  expect(maxY).toBeGreaterThan(28);
});
