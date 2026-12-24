// AFTER THE GARDEN IS WON (the user, 2026-12-24: "put a shrine at the entrance to the shogun's temple so its a saved point - you dont want to lose progress after the big fight in the garden"): a run saved at the shrine behind the
// temple's gate, written out, read back and put on the freshly built level. THE VICTORY ITSELF is not fought here: it is what the runner writes when the last season falls (the battle's number and the gate's).
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../../../core/barredGates';
import type { Actor, Level } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { ShrineTracker, resolveResumePose, resumeAt, resumePoint, routeFacts, shrinesOf } from '../../../game/resume';
import { applySaveToLevel, parseSave, SAVE_VERSION, serializeSave, type RunSave } from '../../../game/runSave';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { buildJourney } from '../../ascent/journey';
import { COURT_GATE, COURT_HEAD_SHRINE } from './courtKeepers';
import { GARDEN_COMPANY, GARDEN_GROUP, placeGardenGroups } from './gardenGroups';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 600000, KEY = { level: 'journey', seed: 1 }, SHRINE = COURT_HEAD_SHRINE.id, KEEPERS = ([1, 2, 3, 4] as const).map((g) => GARDEN_COMPANY[g].keepers[0] as number);
let L: Level;
beforeAll(() => {
  const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
  placeGardenGroups(L);
}, T);

const run = (more: Partial<RunSave>): RunSave => ({
  v: SAVE_VERSION, ...KEY, shrine: SHRINE, shrines: [23, SHRINE], pose: null, time: 2400, kills: 90, deaths: 3, bosses: 3, beaten: [{ fortId: 1 }, { fortId: 2 }, { fortId: 3 }], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 1, ...more,
});
/** written out as text, read back, and put on a copy of the level as the game does at boot */
function load(save: RunSave) {
  const read = parseSave(serializeSave(save), KEY);
  expect(read, 'the save is readable').not.toBeNull();
  const level: Level = { ...L, spawns: { ...L.spawns, enemies: structuredClone(L.spawns.enemies) } };
  applySaveToLevel(level, read!);
  const sim = new Sim(level), gates = new BarredGates(sim, { opened: read!.opened ?? [] });
  // (who is on the level stands there alive: the gate looks at the living, not at the list)
  for (const e of level.spawns.enemies) if (KEEPERS.includes(e.id)) sim.add({ id: e.id, faction: 'enemy', pos: { ...e.pos }, vel: { x: 0, y: 0, z: 0 }, hp: () => 100, alive: () => true, bounds: () => box3(e.pos.x - 0.35, e.pos.y, e.pos.z - 0.35, e.pos.x + 0.35, e.pos.y + 1.75, e.pos.z + 0.35) } as unknown as Actor);
  gates.restore(); // (a gate with keepers opens here, if none of them lives; main.ts does it behind the boot veil)
  const at = resumeAt(level, read!, routeFacts(level, sim.physics)), spawn = { pos: level.spawns.player, yaw: level.spawns.playerYaw ?? 0 }, point = resumePoint(level, at, spawn);
  return { at, point, pose: resolveResumePose(sim.physics, point, read!.pose, spawn.pos), open: gates.openedIds().includes(COURT_GATE.id), keepers: level.spawns.enemies.filter((e) => KEEPERS.includes(e.id)).map((e) => e.id) };
}

describe('the shrine behind the temple’s gate, after the garden', () => {
  it('won, saved, loaded: he wakes at that shrine, the gate stands open, and none of the four keepers is there', () => {
    const c = L.checkpoints.find((q) => q.id === SHRINE)!, got = load(run({ opened: [COURT_GATE.id], battles: [GARDEN_GROUP] }));
    expect([got.at, got.open, got.keepers]).toEqual([SHRINE, true, []]);
    expect(Math.hypot(got.pose.pos.x - c.pos.x, got.pose.pos.z - c.pos.z), got.pose.source).toBeLessThan(1);
    expect(Math.abs(got.pose.pos.y - c.pos.y)).toBeLessThan(0.1);
  }, T);
  it('THE CONTROL: saved at the entrance before the fight, the gate is shut and all four wait', () => {
    const got = load(run({ shrine: 23, shrines: [23], opened: [], battles: [] }));
    expect([got.at, got.open, [...got.keepers].sort()]).toEqual([23, false, [...KEEPERS].sort()]);
  }, T);
  it('a run saved at the old temple walk (21) wakes there as well', () => {
    expect(load(run({ shrine: 21, shrines: [23, 21], opened: [COURT_GATE.id] })).at).toBe(SHRINE);
  }, T);
  it('nothing of the garden wakes it: from no place south of the temple’s gate does it take him', () => {
    const ph = new PhysicsWorld(L), c = L.checkpoints.find((q) => q.id === SHRINE)!, bar = L.barredGates!.find((g) => g.id === COURT_GATE.id)!.bar;
    ph.setDynamicSolids(bar.map((box, i) => ({ id: -1 - i, box, material: 'wood' as const })));
    const near = (z0: number, z1: number) => { let n = 0; for (let x = c.pos.x - 6; x <= c.pos.x + 6; x += 0.5) for (let z = z0; z <= z1; z += 0.5) for (const up of [0, 2, 4, 8, 12]) if (new ShrineTracker(shrinesOf(L).filter((q) => q.id === SHRINE), ph).step({ pos: { x, y: ph.groundHeight(x, z, c.pos.y + 0.5).y + up, z }, alive: true, grounded: true }, false)) n++; return n; };
    const gate = bar[0].min.z;
    expect(near(gate - 8, gate - 0.35)).toBe(0);
    expect(near(c.pos.z - 1, c.pos.z + 1), 'at the shrine itself it does').toBeGreaterThan(0);
  }, T);
});
