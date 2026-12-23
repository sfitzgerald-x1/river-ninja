import { afterEach, expect, it } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { buildJourney } from '../../world';
import { summerSwitches } from '../../world/journey/summerWood';
import { alarmPapers } from './alarmPapers';
import { forkBridge } from './forkBridge';
import { townParts, townWall } from './townWall';

// Every summer drawing is chosen by one of these tags (or by the alarm).
// None on the level: the shared kits never enter a summer branch.
const solidTag=/^(town-|brook-arch-|fork-bridge-|log-pile$|lookout-deck$|find-stone$)/;
const decorTag=/^(camp-bandit|camp-ninja|garden-pagoda)$/;

let undo:(()=>void)|undefined;
afterEach(()=>{undo?.();undo=undefined;});

it.each([1,8])('off: nothing of the summer is drawn, exactly as without it (seed %i)',seed=>{
  undo=summerSwitches(false);
  const level=buildJourney(seed);
  expect(level.solids.filter(s=>s.leg===2 && solidTag.test(s.tag??''))).toEqual([]);
  expect(level.decor.filter(d=>decorTag.test(d.tag??''))).toEqual([]);
  expect(level.finds?.some(f=>f.id===702)??false).toBe(false);
  // No mesh, and no solid taken away from the ordinary kit.
  expect(townParts(level.solids)).toEqual([]);
  expect(townWall(level.solids)).toBeUndefined();
  expect(forkBridge(level.solids)).toBeUndefined();
  // No alarm: no paper is recorded in the torii, and nobody listens.
  expect(level.spawns.enemies.some(e=>e.alarm)).toBe(false);
  expect(alarmPapers(level,new EventBus<GameEvents>())).toBeUndefined();
},120_000);
