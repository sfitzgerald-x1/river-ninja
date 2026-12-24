import type { LateHookEntry } from '../switchRows.testkit';
import { SWITCHBACK_CLIFF_ON } from '../switchbackCliff';

export default { name: 'the stepped cliff above the waystation switchback', on: SWITCHBACK_CLIFF_ON, points: 100, by: 9 } satisfies LateHookEntry;
