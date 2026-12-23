// THE LATE PHASE's ID ORDER (one helper for every test that pins a late structure's ids; the world coder's helper, carried
// here so there is one version). A late structure (`LegStructures.late`) is applied after everything `buildJourney` adds,
// its solids numbered by `applyLeg` from above every solid built before it — so a later late structure may follow it, but
// nothing built BEFORE the late phase may hold a greater id. (The post-stretch phase's additions come after both.)
import type { Level, Solid } from '../../core/contract';
import { JOURNEY_PARTS } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';

type LateOf = { late?: { structures: { applied?: { solids: [number, number] } } }[] };

/** every late structure's recorded solid-id range, [first, end), in the order applied */
export function lateRanges(level: Level): [number, number][] {
  return (JOURNEY_PARTS.get(level)?.legs ?? [])
    .flatMap((s) => (s as unknown as LateOf).late ?? [])
    .map((a) => a.structures.applied?.solids)
    .filter((r): r is [number, number] => !!r);
}

/** [] when `mine` is one contiguous block inside one recorded late range, and no solid outside every late range (built
 *  before the late phase) has a greater id than its first */
export function lateBlockProblems(level: Level, mine: readonly Solid[]): string[] {
  const out: string[] = [];
  const ids = mine.map((s) => s.id).sort((a, b) => a - b);
  if (!ids.length) return ['no solids'];
  for (let i = 1; i < ids.length; i++)
    if (ids[i] !== ids[i - 1] + 1) {
      out.push(`ids not contiguous at ${ids[i - 1]} → ${ids[i]}`);
      break;
    }
  const ranges = lateRanges(level);
  if (!ranges.some(([a, b]) => ids[0] >= a && ids[ids.length - 1] < b)) out.push(`ids ${ids[0]} … ${ids[ids.length - 1]} lie in no recorded late range (${ranges.map(([a, b]) => `${a} … ${b - 1}`).join(', ') || 'none'})`);
  // (the POST-STRETCH phase comes after the late phase — the terrain coder's hook, LAST of the build: a solid it ADDED, listed
  // in the stretch's record, is not one built before the late phase)
  const post = new Set((STRETCH_OF.get(level)?.replaced ?? []).filter((q) => q.kind === 'solid' && q.added).map((q) => q.id));
  const before = level.solids.filter((s) => !ranges.some(([a, b]) => s.id >= a && s.id < b) && !post.has(s.id) && s.id > ids[0]);
  if (before.length) out.push(`${before.length} solid(s) built before the late phase hold a greater id than ${ids[0]}: ${before.slice(0, 5).map((s) => `${s.id} ${s.tag ?? s.material}`).join(', ')}`);
  return out;
}
