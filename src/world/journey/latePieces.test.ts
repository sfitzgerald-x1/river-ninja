// latePieces.testkit.ts on a planting NORTH of a cut, where the stretch has moved it (Sol's review of 820905364): its shift counts once
import { expect, it } from 'vitest';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { FOREST_GROUND_ON, NEW_VALLEY } from '../forestGround';
import { NORTH_LIFT } from '../northLift';
import { jz } from '../stretch';
import { PALACE_GROUND_ON } from '../palaceGround';
import { FOREST_HUNT_ON } from './forestHunt';
import { PALACE_STAGES } from './palace/palace';
import { expectCaught, lateFaults, lateOwn } from './latePieces.testkit';

/** The level without the palace and without the new valley: the one planting north of a cut that can be compared is the fortress's curtain wall. The
 *  palace rebuilds it, and the valley lifts its ground by 12 m: then nothing there stands as planted, and there would be nothing to check */
function plain(): ReturnType<typeof buildJourney> {
  const stages = PALACE_STAGES as Record<string, boolean>, keys = Object.keys(stages);
  const valley = [FOREST_GROUND_ON, NEW_VALLEY, NORTH_LIFT, FOREST_HUNT_ON] as { on: boolean }[];
  PALACE_GROUND_ON.on = false;
  for (const k of keys) stages[k] = false;
  for (const v of valley) v.on = false;
  try { return buildJourney(1); } finally {
    PALACE_GROUND_ON.on = true;
    for (const k of keys) stages[k] = true;
    for (const v of valley) v.on = true;
  }
}

it('a planting north of a cut stands as planted, and one of its pieces changed, in place or not, is caught', () => {
  const on = plain();
  const late = JOURNEY_PARTS.get(on)!.legs.flatMap((l) => l.late ?? []).map((a) => a.structures);
  const rows = late.map((s, i) => {
    const own = lateOwn(on, (q) => q === s);
    const z = own.planted.solids.map((q) => (q.box.min.z + q.box.max.z) / 2);
    return { i, own, solids: z.length, moved: z.length ? Math.min(...z.map((v) => jz(v, on) - v)) : 0, faults: lateFaults(on, own) };
  });
  for (const r of rows) console.log(`LATE ${r.i}: ${r.solids} solids, moved at least ${r.moved.toFixed(1)} m, faults ${r.faults.length} ${r.faults.slice(0, 3).join('; ')}`);
  for (const r of rows)
    for (const p of r.own.planted.decor.filter((q) => r.faults.some((m) => m.startsWith(`${q.kind} ${q.id} `))).slice(0, 4)) {
      const q = on.decor.find((d) => d.id === p.id);
      console.log(`  planted (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) → expected z ${jz(p.pos.z, on).toFixed(2)}, stands (${q?.pos.x.toFixed(2)}, ${q?.pos.y.toFixed(2)}, ${q?.pos.z.toFixed(2)}), scale ${p.scale} → ${q?.scale}`);
    }
  const north = rows.filter((r) => r.solids > 0 && r.moved > 1 && !r.faults.length);
  expect(north.length, 'plantings north of a cut that stand as planted').toBeGreaterThan(0);
  for (const r of north) expectCaught(on, r.own);
  // (Sol's review of 36990d176: a spread copy of the level lost its stretch record, so north of a cut every check "caught" something.
  // Now the copy is refused, and the record is what the comparison rests on: a piece put back where it stood BEFORE the stretch is a fault)
  expect(() => lateFaults({ ...on }, north[0].own)).toThrow(/copy/);
  const p = north[0].own.planted.solids[0];
  const b = on.solids.find((q) => q.id === p.id)!.box;
  const was = [b.min.z, b.max.z];
  [b.min.z, b.max.z] = [p.box.min.z, p.box.max.z];
  try {
    expect(lateFaults(on, north[0].own)).toEqual([expect.stringContaining(`solid ${p.id} `)]);
  } finally {
    [b.min.z, b.max.z] = was;
  }
}, 300_000);
