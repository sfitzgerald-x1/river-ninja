// AN OMITTED FOREST AMBUSH KEEPS EVERY OTHER ENEMY's ID (Sol's review of #428): a squad with no place under the rules is
// omitted on its seed — but its group number and its members' id slots are RESERVED at its place, so every surviving enemy has
// the id, group and class it has when nothing is omitted. A save keys kills by spawn id (`applySaveToLevel` drops them;
// `counted` credits the heart pips): a save made on the full build must remove exactly the enemies it killed on a build with
// F3, F4 or F5 omitted, never a neighbour. Forced omissions (`FOREST_FORCE_OMIT`, test-only), seed 1.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { applySaveToLevel } from '../../game/runSave';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { FOREST_FORCE_OMIT } from './forestLoop';
import { FOREST_HUNT_ON } from './forestHunt';
// (the old forest loop's own checks: run with the hunters' forest OFF — the loop as built, before the forest replaces it)
FOREST_HUNT_ON.on = false;

const T = { timeout: 600_000 };
const withOmitted = (keys: string[], f: () => Level): Level => {
  FOREST_FORCE_OMIT.keys = new Set(keys);
  try { return f(); } finally { FOREST_FORCE_OMIT.keys = new Set(); }
};
const r = (v: number) => v.toFixed(3);
const sig = (e: Level['spawns']['enemies'][number], withPos: boolean) => `${(e as { class?: string }).class ?? e.kind} g${e.groupId}${withPos ? ` ${r(e.pos.x)} ${r(e.pos.y)} ${r(e.pos.z)}` : ''}`;

describe('an omitted forest ambush reserves its ids and group: every other enemy keeps its own, and a save lands on the right enemies', () => {
  const full = buildJourney(1);
  const byId = new Map(full.spawns.enemies.map((e) => [e.id, e]));
  const groupOf = (L: Level, key: string): number | undefined => {
    const legs = JOURNEY_PARTS.get(L)!.legs;
    for (const s of legs) {
      if (s.applied?.groups[key] !== undefined) return s.applied.groups[key];
      for (const a of s.late ?? []) if (a.structures.applied?.groups[key] !== undefined) return a.structures.applied.groups[key];
    }
    return undefined;
  };
  const fullGroups = { F3: groupOf(full, 'F3')!, F4: groupOf(full, 'F4')!, F5: groupOf(full, 'F5')! };

  for (const keys of [['F3'], ['F4'], ['F5'], ['F3', 'F4']]) {
    it(`omitting ${keys.join(' + ')}: every surviving enemy has its full-build id, group and class${keys.includes('F3') ? ' (and its post, but F4 / F5\'s, whose search sees F3\'s hides)' : ' and post'}; a full-build save removes exactly its kills`, T, () => {
      const L = withOmitted(keys, () => buildJourney(1));
      const gone = new Set(keys.map((k) => fullGroups[k as 'F3' | 'F4' | 'F5']));
      // the omitted squads spawn nothing; their groups appear nowhere
      expect(L.spawns.enemies.filter((e) => gone.has(e.groupId))).toEqual([]);
      for (const k of keys) expect(groupOf(L, k), `${k} has no group on the level`).toBeUndefined();
      // every survivor: the same id → the same group and class (and post, unless the search moved it)
      const loopGroups = new Set([fullGroups.F4, fullGroups.F5]);
      const bad: string[] = [];
      for (const e of L.spawns.enemies) {
        const f = byId.get(e.id);
        const withPos = !(keys.includes('F3') && loopGroups.has(e.groupId));
        if (!f) bad.push(`#${e.id} ${sig(e, true)}: no such id in the full build`);
        else if (sig(f, withPos) !== sig(e, withPos)) bad.push(`#${e.id}: full ${sig(f, withPos)} — omitted ${sig(e, withPos)}`);
      }
      expect(bad).toEqual([]);
      expect(L.spawns.enemies.length).toBe(full.spawns.enemies.length - full.spawns.enemies.filter((e) => gone.has(e.groupId)).length);
      // a save from the full build: kills on every forest group (the omitted one's too) and on the leg-4 enemies after them
      const killed = full.spawns.enemies.filter((e) => e.leg === 4 && (e.groupId >= fullGroups.F3 || [fullGroups.F4, fullGroups.F5].includes(e.groupId))).map((e) => e.id);
      const lv = structuredClone(L);
      const removed = applySaveToLevel(lv, { beaten: [], killed, spent: [] });
      const expected = killed.filter((id) => L.spawns.enemies.some((e) => e.id === id)).sort((a, b) => a - b);
      expect([...removed].sort((a, b) => a - b)).toEqual(expected);
      for (const id of removed) expect(sig(byId.get(id)!, false)).toBe(sig(L.spawns.enemies.find((e) => e.id === id)!, false));
      // nothing the save did not kill was removed
      expect(lv.spawns.enemies.length).toBe(L.spawns.enemies.length - removed.length);
      console.log(`FOREST OMIT ${keys.join('+')}: ${L.spawns.enemies.length} enemies (full ${full.spawns.enemies.length}); the save's ${killed.length} kills → ${removed.length} removed, all the same enemies`);
    });
  }

  it('F3 omitted: its encounter record goes with it (no F3 fight ground; the forest counts one ambush fewer; its square is not moved)', T, () => {
    const L = withOmitted(['F3'], () => buildJourney(1));
    const leg4 = JOURNEY_PARTS.get(L)!.legs[2];
    const fullLeg4 = JOURNEY_PARTS.get(full)!.legs[2];
    expect(leg4.checks.fights.some((f) => f.key === 'F3')).toBe(false);
    expect(leg4.checks.forest!.ambushes).toBe(fullLeg4.checks.forest!.ambushes - 1);
    const loop = leg4.late!.find((a) => !!a.structures.checks.palisade)!.structures;
    expect(loop.checks.f3FightMoved).toBeUndefined();
    expect(leg4.checks.forestOmitted?.map((o) => o.key)).toEqual(['F3']);
    expect(leg4.omittedSquads?.map((o) => o.key)).toEqual(['F3']);
  });
});
