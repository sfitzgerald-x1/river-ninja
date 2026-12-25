import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { NinjaActor } from './ninja';
import { Squad } from './squad';
import type { NavLink } from './nav';

it('does not look up a surface just to discover no one holds a takeoff; expired claims still get pruned', () => {
  let reads = 0;
  const squad = new Squad(1), pos = { x: 1, y: 3, z: 2 };
  const link = { id: 44, start: pos, from: 9 } as NavLink;
  const actor = Object.assign(Object.create(NinjaActor.prototype), { id: 6, pos, grounded: true, squad, mySurface() { reads++; return 9; } });
  expect(actor.leaveTakeoff({ time: 0 }, pos)).toBe(false);
  expect(reads).toBe(0);
  expect(squad.requestTakeoff(6, link, 0, 0)).toBe(true);
  expect(squad.takeoffHeldNear(7, pos, 9, FIXED_DT)).toBe(link);
  expect(actor.leaveTakeoff({ time: FIXED_DT }, pos)).toBe(false);
  expect(reads).toBe(1);
  expect(actor.leaveTakeoff({ time: 2 * FIXED_DT }, pos)).toBe(false);
  expect(reads).toBe(2);
  expect(actor.leaveTakeoff({ time: 3 * FIXED_DT }, pos)).toBe(false);
  expect(reads).toBe(2);
});
