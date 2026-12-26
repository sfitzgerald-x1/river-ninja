// Saves of edition 13 on the map without the brook door (the Captain, 2026-12-26): gate 12 and the two reds behind it (3048, 3049) are gone.
// The real order of Continue: BarredGates -> routeFacts -> carryOver -> resumePoint -> resolveResumePose -> applySaveToLevel.
import { describe, expect, it } from 'vitest';
import { BarredGates, memberIds } from '../core/barredGates';
import type { Level } from '../core/contract';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { buildJourney } from '../world';
import { MAP_EDITIONS, carryOver, currentEdition, unseenEditions } from './mapEdition';
import { components } from './registry';
import { resolveResumePose, resumePoint, routeFacts } from './resume';
import { applySaveToLevel, type RunSave } from './runSave';

const T = { timeout: 120_000 };
/** the edition that took the door away: the one after the save's that names its group */
const DOOR = MAP_EDITIONS.find((e) => e.edition > 13 && e.changed.groups?.includes(520))!;
const BUILT: Level = buildJourney(1);
const SHRINE = BUILT.checkpoints.find((c) => c.id === 22)!.pos;
const YARD_FOE = BUILT.spawns.enemies.find((e) => e.groupId === 500)!.id;

function saved(killed: number[], opened: number[], at: { x: number; z: number } | null): RunSave {
  const y = at ? new Sim(BUILT).physics.groundHeight(at.x, at.z, 84).y : 0;
  return {
    v: 1, level: 'journey', seed: 1, edition: 13, shrine: 22, shrines: [1, 10, 22], pose: at && { x: at.x, y, z: at.z, yaw: 0 },
    time: 942.5, kills: 47, deaths: 3, bosses: 3,
    beaten: [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 3, boss: 'hollowRonin' }],
    rung: [1, 2, 3], abilities: ['berserk', 'phase'], killed, counted: [...killed], spent: [702], opened, savedAt: 123456,
  } as RunSave;
}

function load(s0: RunSave) {
  const L = structuredClone(BUILT), sim = new Sim(L, { activation: true }), faults: string[] = [];
  const note = (m: string): void => void faults.push(m);
  const barred = new BarredGates(sim, { opened: s0.opened ?? [], warn: note, error: note });
  const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS), L, routeFacts(L, sim.physics));
  const point = resumePoint(L, s.shrine, { pos: { ...L.spawns.player }, yaw: 0 }), pose = resolveResumePose(sim.physics, point, s.pose, L.spawns.player);
  applySaveToLevel(L, s);
  components.createPlayer(sim, L);
  components.spawnEnemies(sim, L);
  barred.restore();
  const p = pose.pos, free = sim.physics.isFree(box3(p.x - 0.35, p.y + 0.05, p.z - 0.35, p.x + 0.35, p.y + 1.7, p.z + 0.35));
  return { L, s, barred, point, pos: p, free, faults };
}
const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('a save of edition 13 on the map without the brook door', () => {
  it('the door and its two reds are gone, and no gate waits for them', T, () => {
    expect(DOOR.changed).toEqual({ groups: [520] });
    expect((BUILT.barredGates ?? []).filter((g) => g.id === 12 || g.groups.includes(520))).toEqual([]);
    expect(BUILT.spawns.enemies.filter((e) => e.groupId === 520 || e.id === 3048 || e.id === 3049)).toEqual([]);
  });

  for (const [reds, dead] of [['both alive', []], ['one fallen', [3048]], ['both fallen', [3048, 3049]]] as [string, number[]][])
    for (const [door, opened] of [['shut', []], ['open', [1, 11, 12]]] as [string, number[]][])
      it(`the two ${reds}, the door ${door}: he wakes where he stopped by his shrine, every other gate is as it was, and no kill is lost`, T, () => {
        const killed = [...(opened.length ? BUILT.spawns.enemies.filter((e) => e.groupId === 500 || e.groupId === 501).map((e) => e.id) : [YARD_FOE]), ...dead];
        const at = { x: SHRINE.x + 1, z: SHRINE.z };
        const r = load(saved(killed, opened, at));
        expect(r.s.edition).toBe(currentEdition(MAP_EDITIONS));
        expect(r.s.edition).toBeGreaterThanOrEqual(DOOR.edition);
        expect(r.s.shrine).toBe(22);
        expect(flat(r.pos, at), 'm from where he stopped').toBeLessThan(0.5);
        expect(r.free).toBe(true);
        expect(r.barred.openedIds()).toEqual(opened.filter((id) => id !== 12));
        // every gate still counts everybody of its own who had not fallen
        for (const g of BUILT.barredGates ?? []) {
          const now = [...memberIds(r.L, r.L.barredGates!.find((q) => q.id === g.id)!)].sort();
          expect(now, `gate ${g.id}`).toEqual([...memberIds(BUILT, g)].filter((id) => !killed.includes(id)).sort());
        }
        expect(r.s.counted).toEqual(killed);
        expect([r.s.kills, r.s.deaths, r.s.bosses, r.s.time]).toEqual([47, 3, 3, 942.5]);
        expect(r.s.killed).toEqual(killed.filter((id) => !dead.includes(id)));
        expect(r.faults).toEqual([]);
      });

  // (a stored pose only counts right by its shrine, `resolveResumePose`: from anywhere farther off he wakes at the shrine itself)
  for (const [where, at] of [['in front of the door', { x: 57, z: 807 }], ['in the doorway', { x: 62, z: 807 }], ['right behind the door', { x: 64, z: 807 }], ['by the mill, deep in the ward', { x: 86, z: 826 }]] as [string, { x: number; z: number }][])
    it(`stopped ${where}: he wakes at his shrine, on open ground on this side of the wall`, T, () => {
      const r = load({ ...saved([3048], [1, 11, 12], null), pose: { x: at.x, y: 81.5, z: at.z, yaw: 0 } } as RunSave);
      expect(flat(r.pos, r.point.pos), 'm from his shrine').toBeLessThan(2);
      expect(r.pos.x).toBeLessThan(61);
      expect(r.free).toBe(true);
      expect(r.s.kills).toBe(47);
    });
});
