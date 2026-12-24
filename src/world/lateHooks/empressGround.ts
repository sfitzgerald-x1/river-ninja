import type { LateHookEntry } from '../switchRows.testkit';
import { EMPRESS_GROUND_ON } from '../relief';

export default { name: 'the Dragon Empress’s ground', on: EMPRESS_GROUND_ON, points: 150, by: 10 } satisfies LateHookEntry;
