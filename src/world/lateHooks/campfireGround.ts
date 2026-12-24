import type { LateHookEntry } from '../switchRows.testkit';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';

export default { name: 'the ring of the campfire’s clearing', on: CAMPFIRE_GROUND_ON, points: 65, by: 2.4 } satisfies LateHookEntry;
