// THE WALLED VILLAGE as a stretch for stretches.bench.test.ts (STRETCH=row): River shrine -> Spur shrine on the summer coder's head. Three fights
// must be won, their two archers included (the coming gate waits for them); the bridge guard outside the gate may be left behind.
import type { Level } from '../../../core/contract';
import { buildJourney } from '../../../world/ascent/journey';
import { chainOfLevel } from '../../../world/ascent/closure';
import { TOWN_ROAD } from '../../../world/journey/summerRoad';
import { summerSwitches } from '../../../world/journey/summerWood';

const RIVER = 8, SPUR = 10;
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;

/** The town road from the River shrine to its end, then the level's old main way from there to 10 m past the Spur shrine (that way still
 *  follows the road from before the village, so it cannot be used for the first half). */
function road(L: Level): { x: number; z: number }[] {
  const at = (id: number) => L.checkpoints.find((c) => c.shrine && c.id === id)!.pos;
  const nearest = (line: readonly { x: number; z: number }[], p: { x: number; z: number }) =>
    line.reduce((b, q, k) => (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(line[b].x - p.x, line[b].z - p.z) ? k : b), 0);
  const town = TOWN_ROAD.map(([x, z]) => ({ x, z })), old = (chainOfLevel(L) as { x: number; z: number }[]).map(({ x, z }) => ({ x, z }));
  const from = nearest(old, town[town.length - 1]), to = nearest(old, at(SPUR));
  if (to <= from) throw new Error(`the old way does not lead from the town road's end to the Spur shrine (${from}, ${to})`);
  const all = [...town.slice(nearest(town, at(RIVER))), ...old.slice(from + 1, to + 1), at(SPUR)];
  const [a, b] = [all[all.length - 2], all[all.length - 1]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return [...all, { x: b.x + ((b.x - a.x) / l) * 10, z: b.z + ((b.z - a.z) / l) * 10 }];
}

export async function village(settings: Record<string, string>): Promise<void> {
  Object.assign(env, { STRETCH: 'row', ST_BASE: 'rn/journey-summer-next 60fff3cbd', ...settings });
  let line: { x: number; z: number }[] | null = null;
  (globalThis as unknown as { STRETCH_ROW: unknown }).STRETCH_ROW = {
    title: 'River shrine -> Spur shrine, the walled village', from: { shrine: RIVER }, to: SPUR,
    groups: [212, 205, 202, 206], must: [205, 202, 206], passable: [212],
    kits: { nothing: [4, 3], half: [5, 3], all: [5, 5] }, powers: ['berserk'], beaten: [1], beatenGroups: [210, 211],
    prepare: () => void summerSwitches(true),
    // (read after the bench has built its level, the switches on)
    get road() { return (line ??= road(buildJourney(1))); },
  };
  await import('../stretches.bench.test');
}
