import type { LateHookEntry } from '../switchRows.testkit';
import { SAKURA_GROUND_ON } from '../sakuraGround';

export default { name: 'the sakura maze’s ground', on: SAKURA_GROUND_ON, points: 39, by: 1.9 } satisfies LateHookEntry;
