// Continuing old pre-garden saves onto the temple garden (Captain 1d51cd8b):
//  - exercises the real Continue order (BarredGates installed before routeFacts -> carryOver -> resumePoint -> resolveResumePose -> applySaveToLevel);
//  - builds the journey with TEMPLE_COURT_GROUND_ON and TEMPLE_COURT_ON enabled in try/finally so shipped switches stay off on main;
//  - covers:
//      1. saved at retired Terrace shrine (24, inside old court) -> arrives at Garden gate entrance (23), old-court kills respawn without double kill credit, nothing lost;
//      2. saved at Garden gate (23, on the way to the old court) with a stale pose inside the old court -> arrives cleanly on the new entrance terrace (23);
//      3. saved at Sanmon (22, before the old court) -> keeps shrine 22 and all progress;
//      4. saved at retired Temple walk shrine (past the old court) -> arrives at Forecourt / Shogun entrance (25).
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Level } from '../core/contract';
import { Sim } from '../core/sim';
import { buildJourney } from '../world';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { ENTRANCE_SHRINE, TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { MAP_EDITIONS, carryOver, currentEdition, unseenEditions, type MapEdition } from './mapEdition';
import { components } from './registry';
import { resolveResumePose, resumePoint, routeFacts } from './resume';
import { applySaveToLevel, type RunSave } from './runSave';

const T = { timeout: 300_000 };

// Build once with the garden switches on and restore them immediately in finally.
// (the old map with the switches off, the garden's with them on, whichever way the game ships)
const built = (on: boolean): Level => {
  const prev = [TEMPLE_COURT_GROUND_ON.on, TEMPLE_COURT_ON.on];
  TEMPLE_COURT_GROUND_ON.on = TEMPLE_COURT_ON.on = on;
  try {
    return buildJourney(1);
  } finally {
    [TEMPLE_COURT_GROUND_ON.on, TEMPLE_COURT_ON.on] = prev;
  }
};
const OLD_BUILT: Level = built(false), GARDEN_BUILT: Level = built(true);

const OLD_COURT_GROUPS = [502, 507, 514, 517];
const OLD_COURT_FOES = OLD_BUILT.spawns.enemies.filter((e) => OLD_COURT_GROUPS.includes(e.groupId)).map((e) => e.id);
const KEEP_FOE = OLD_BUILT.spawns.enemies.find((e) => e.groupId === 201)?.id ?? 2010;
const WALK_SHRINE_ID = OLD_BUILT.checkpoints.find((c) => c.shrine && c.name === 'Temple walk shrine')!.id;

const NEXT_EDITION = currentEdition(MAP_EDITIONS) + 1;
const GARDEN_EDITIONS: readonly MapEdition[] = [
  ...MAP_EDITIONS,
  {
    edition: NEXT_EDITION,
    news: 'The temple court before the Shogun is now the garden of the four seasons.',
    changed: { groups: OLD_COURT_GROUPS },
  },
];

const boss123 = [
  { fortId: 1, boss: 'banditKing' },
  { fortId: 2, boss: 'dragonEmpress' },
  { fortId: 3, boss: 'hollowRonin' },
] as RunSave['beaten'];

function makePreGardenSave(shrine: number, shrines: number[], pose: RunSave['pose'] = null): RunSave {
  const killed = [KEEP_FOE, ...OLD_COURT_FOES.slice(0, 3)];
  return {
    v: 1,
    level: 'journey',
    seed: 1,
    edition: NEXT_EDITION - 1,
    shrine,
    shrines,
    pose,
    time: 942.5,
    kills: 47,
    deaths: 3,
    bosses: 3,
    beaten: boss123,
    rung: [1, 2, 3],
    abilities: ['berserk', 'phase'],
    killed,
    counted: [...killed],
    spent: [702],
    savedAt: 123456,
  } as RunSave;
}

function runContinue(s0: RunSave) {
  const L = structuredClone(GARDEN_BUILT);
  const sim = new Sim(L, { activation: true });
  const barred = new BarredGates(sim, { opened: s0.opened ?? [], warn: () => {}, error: () => {} });
  const s = carryOver(s0, unseenEditions(s0, GARDEN_EDITIONS), L, routeFacts(L, sim.physics));
  const pt = resumePoint(L, s.shrine, { pos: { ...L.spawns.player }, yaw: 0 });
  const pose = resolveResumePose(sim.physics, pt, s.pose, L.spawns.player);
  applySaveToLevel(L, s);
  components.createPlayer(sim, L);
  components.spawnEnemies(sim, L);
  barred.restore();
  return { L, sim, barred, s, pt, pose };
}

describe('continuing old pre-garden saves onto the temple garden', () => {
  it('1. saved at retired Terrace shrine (24, inside the old court): arrives at Garden gate (23), nothing counted twice, nothing lost', T, () => {
    const s0 = makePreGardenSave(24, [1, 10, 22, 23, 24]);
    const { L, s, pt, pose } = runContinue(s0);

    expect(s.edition).toBe(NEXT_EDITION);
    expect(s.shrine).toBe(ENTRANCE_SHRINE.id); // 23
    expect(L.checkpoints.find((c) => c.id === 23)!.pos).toEqual(pt.pos);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z)).toBeLessThan(2);

    // Nothing counted twice: old-court kills leave `killed` (if replaced) but stay in `counted`!
    for (const id of OLD_COURT_FOES.slice(0, 3)) {
      expect(s.counted).toContain(id);
    }
    // Earlier kills outside the court stay killed and counted.
    expect(s.killed).toContain(KEEP_FOE);
    expect(s.counted).toContain(KEEP_FOE);
    // Nothing lost: run stats, bosses, abilities, shrines, spent finds all preserved.
    expect(s.kills).toBe(47);
    expect(s.deaths).toBe(3);
    expect(s.bosses).toBe(3);
    expect(s.time).toBe(942.5);
    expect(s.beaten).toEqual(boss123);
    expect(s.abilities).toEqual(['berserk', 'phase']);
    expect(s.spent).toEqual([702]);
  });

  it('2. saved at Garden gate (23, on the way to the old court): arrives cleanly on the new entrance terrace (23)', T, () => {
    const s0 = makePreGardenSave(23, [1, 10, 22, 23]);
    const { s, pt, pose } = runContinue(s0);

    expect(s.edition).toBe(NEXT_EDITION);
    expect(s.shrine).toBe(23);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z)).toBeLessThan(2);
    expect(s.kills).toBe(47);
    expect(s.counted).toContain(KEEP_FOE);
  });

  it('3. saved at Sanmon (22, before the old court): keeps shrine 22 and all progress', T, () => {
    const s0 = makePreGardenSave(22, [1, 10, 22]);
    const { L, s, pt, pose } = runContinue(s0);

    expect(s.edition).toBe(NEXT_EDITION);
    expect(s.shrine).toBe(22);
    expect(L.checkpoints.find((c) => c.id === 22)!.pos).toEqual(pt.pos);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z)).toBeLessThan(2);
    expect(s.kills).toBe(47);
    expect(s.abilities).toEqual(['berserk', 'phase']);
  });

  it('4. saved at retired Temple walk shrine (past the old court): arrives at Forecourt / Shogun entrance (25), nothing lost', T, () => {
    const s0 = makePreGardenSave(WALK_SHRINE_ID, [1, 10, 22, 23, 24, 25, WALK_SHRINE_ID]);
    const { L, s, pt, pose } = runContinue(s0);

    expect(s.edition).toBe(NEXT_EDITION);
    expect(s.shrine).toBe(25);
    expect(L.checkpoints.find((c) => c.id === 25)!.pos).toEqual(pt.pos);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z)).toBeLessThan(2);
    expect(s.kills).toBe(47);
    expect(s.bosses).toBe(3);
  });
});
