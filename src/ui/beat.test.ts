import { expect, it } from 'vitest';
import { InkHud } from './index';
import { EventBus } from '../core/events';
import type { GameEvents, HudView } from '../core/contract';

const view = (o: Partial<HudView> = {}): HudView => ({ hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null,
  hidden: false, prompt: null, paused: false, dead: false, lockOn: null, ...o });

it('plays the Hollow Ronin’s half-health beat as an edge wash that swells and draws back over its length', () => {
  const hud = new InkHud('test.beat'), bus = new EventBus<GameEvents>(); hud.attach(bus);
  bus.emit('bossEngaged', { enemyId: 9, fortId: 3, name: 'The Hollow Ronin', boss: 'hollowRonin' });
  hud.update(1 / 60, view());
  expect(hud.beatStrength()).toBe(0);
  bus.emit('bossPhase', { enemyId: 9, fortId: 3, phase: 2, boss: 'hollowRonin', beat: 1 });
  const at: number[] = [];
  for (let t = 0; t < 1.1; t += 0.1) { hud.update(0.1, view()); at.push(hud.beatStrength()); }
  expect(Math.max(...at)).toBeGreaterThan(0.95); // full mid-beat
  expect(at[0]).toBeLessThan(0.6); expect(at[8]).toBeLessThan(0.6); // swelling in, drawing back
  expect(at[at.length - 1]).toBe(0); // gone when he is touchable again
  // A silent phase step (no beat) plays no sting.
  bus.emit('bossPhase', { enemyId: 9, fortId: 3, phase: 3, boss: 'hollowRonin' });
  hud.update(0.1, view()); expect(hud.beatStrength()).toBe(0);
});
