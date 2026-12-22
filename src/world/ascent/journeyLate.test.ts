// A LEG's LATE STRUCTURES (`LegStructures.late`; the lead, for the journey coder's cemetery): applied LAST by
// `buildJourney` — after its own late solids and the spawn catch — so every solid, zone, decor and spawn id of the build
// without them is unchanged and the late ones come after. Leg 4, the last leg, is given a late structure of two solids
// and a squad of one enemy (cloned from its own first squad's member, moved), appended after any late structure it
// already carries, through `buildJourney` itself (the leg module mocked).
// Today's layout never sees it (it has no legs).
import { describe, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';
import type { LegStructures } from '../journey/types';
import { STRETCH_OF } from '../stretch';
import { afterLate } from './afterLate';

const INJECT = vi.hoisted(() => ({ on: false }));
vi.mock('../journey/leg4', async (orig) => {
  const m = await orig<typeof import('../journey/leg4')>();
  return {
    ...m,
    journeyLeg4: (ctx: Parameters<typeof m.journeyLeg4>[0]): LegStructures => {
      const s = m.journeyLeg4(ctx);
      if (!INJECT.on) return s;
      const member = s.squads.flatMap((q) => q.members)[0];
      if (!member) throw new Error('leg 4 has no squad member to clone');
      const late: LegStructures = {
        ...s,
        solids: [
          { box: { min: { x: 0, y: 10, z: 400 }, max: { x: 1, y: 11, z: 401 } }, material: 'stone', tag: 'late-test', key: 'late-a' },
          { box: { min: { x: 2, y: 10, z: 400 }, max: { x: 3, y: 11, z: 401 } }, material: 'stone', tag: 'late-test', key: 'late-b' },
        ],
        zones: [], decor: [], checkpoints: [], paths: [], sections: [], routes: [], clear: [],
        squads: [{ key: 'late-squad', members: [{ ...member, pos: { x: 1.5, y: 11, z: 403 } }] }],
        late: undefined,
        also: undefined,
        applied: undefined,
        postStretch: undefined, // (the leg's post-stretch jobs stay the leg's: a late structure carries none)
      };
      // (appended AFTER any late structure the leg already carries — the cemetery — so the test's come last of all)
      return { ...s, late: [...(s.late ?? []), { structures: late, ninja: 1, group: 990 }] };
    },
  };
});

const { buildJourney } = await import('./journey');
const { buildAscent } = await import('./build');
const T = { timeout: 1_200_000 };
// THE RULE ON THE STRETCHED JOURNEY: the late structures' records come last EXCEPT what a POST-STRETCH job adds after them
// (the stretch's `replaced` record lists each by its job: the forest's slit boxes, shrine stone, fallen lantern; F5's
// re-placed enemies) — those are left out of both builds' lists before they are compared
const post = (l: Level, kind: 'solid' | 'zone' | 'decor' | 'enemy') => new Set((STRETCH_OF.get(l)?.replaced ?? []).filter((r) => r.kind === kind && !r.removed).map((r) => r.id));
// (and the stones that come after everything, by the ids they are listed under: afterLate.ts)
const solidsOf = (l: Level) => { const p = post(l, 'solid'), a = afterLate(l); return l.solids.filter((s) => !p.has(s.id) && !a.has(s.id)); };
const enemiesOf = (l: Level) => { const p = post(l, 'enemy'); return l.spawns.enemies.filter((e) => !p.has(e.id)); };
const idsOf = (l: Level) => {
  const pz = post(l, 'zone'), pd = post(l, 'decor');
  return {
    solids: solidsOf(l).map((s) => `${s.id}:${s.tag}:${JSON.stringify(s.box)}`),
    zones: l.zones.filter((z) => !pz.has(z.id)).map((z) => `${z.id}:${z.kind}:${JSON.stringify(z.box)}`),
    decor: l.decor.filter((d) => !pd.has(d.id)).map((d) => `${d.id}:${d.kind}`),
    enemies: enemiesOf(l).map((e) => `${e.id}:${e.groupId}:${e.pos.x},${e.pos.z}`),
  };
};

describe('a leg\'s late structures are applied last: nothing built before them renumbers', () => {
  for (const seed of [1, 2, 3])
    it(`the journey, seed ${seed}: every id of the build without them unchanged; the two solids and one enemy come last`, T, () => {
      INJECT.on = false;
      const base = buildJourney(seed);
      INJECT.on = true;
      const withLate = buildJourney(seed);
      INJECT.on = false;
      const a = idsOf(base), b = idsOf(withLate);
      expect(b.solids.slice(0, a.solids.length)).toEqual(a.solids);
      expect(b.zones).toEqual(a.zones);
      expect(b.decor).toEqual(a.decor);
      expect(b.enemies.slice(0, a.enemies.length)).toEqual(a.enemies);
      const newSolids = solidsOf(withLate).slice(solidsOf(base).length);
      expect(newSolids.map((s) => s.tag)).toEqual(['late-test', 'late-test']);
      const top = Math.max(...solidsOf(base).map((s) => s.id));
      expect(newSolids.every((s) => s.id > top)).toBe(true);
      const newEnemies = enemiesOf(withLate).slice(enemiesOf(base).length);
      expect(newEnemies.length).toBe(1);
      expect(newEnemies[0].id).toBeGreaterThan(Math.max(...enemiesOf(base).map((e) => e.id)));
      console.log(`seed ${seed}: late solids ${newSolids.map((s) => s.id).join(', ')} (main's top ${top}); late enemy ${newEnemies[0].id} group ${newEnemies[0].groupId}`);
    });

  it('today\'s layout never sees it (no legs): identical with the injection on', T, () => {
    INJECT.on = false;
    const a = idsOf(buildAscent(1));
    INJECT.on = true;
    const b = idsOf(buildAscent(1));
    INJECT.on = false;
    expect(b).toEqual(a);
  });
});
