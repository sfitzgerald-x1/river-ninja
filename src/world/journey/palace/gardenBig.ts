// THE BIGGER GARDEN's DRAFT IS THE PLAN NOW: every measure stands in `gardenPlan.ts`. This name stays for the files that were written against the draft; new ones read
// `GARDEN_PLAN`.
import { GARDEN_PLAN } from './gardenPlan';
export type { GardenKind, GardenTreeAt } from './gardenPlan';

export const GARDEN_BIG = { ...GARDEN_PLAN, gatehouse: GARDEN_PLAN.berserkerGate };
