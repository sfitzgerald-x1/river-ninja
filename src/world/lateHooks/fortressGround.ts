import type { LateHookEntry } from '../switchRows.testkit';
import { FORTRESS_GROUND_ON } from '../relief';

export default { name: 'the fortress’s ground', on: FORTRESS_GROUND_ON, points: 340, by: 23 } satisfies LateHookEntry;
