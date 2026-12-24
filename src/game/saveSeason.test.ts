import { describe, expect, it } from 'vitest';
import { buildJourney } from '../world/ascent/journey';
import { MAP_EDITIONS } from './mapEdition';
import { SAVE_PREFIX, SAVE_VERSION, saveKey } from './runSave';
import {
  JOURNEY_SEASON_Z,
  SAVE_SEASON_EDITION,
  SAVE_SEASON_PREFIX,
  SAVE_SEASON_VERSION,
  SHRINE_SEASONS,
  readSaveSeason,
  seasonFromZ,
  type ReadOnlyStorage,
} from './saveSeason';

function mem(entries: Record<string, string> = {}): ReadOnlyStorage & { writes: number } {
  const map = new Map(Object.entries(entries));
  return {
    writes: 0,
    getItem: (k) => map.get(k) ?? null,
  };
}

const makeSave = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    v: SAVE_SEASON_VERSION,
    level: 'journey',
    seed: 1,
    edition: SAVE_SEASON_EDITION,
    shrine: null,
    pose: null,
    ...over,
  });

describe('saveSeason (pre-module save -> season)', () => {
  it('stays in sync with runSave constants and the latest map edition', () => {
    expect(SAVE_SEASON_VERSION).toBe(SAVE_VERSION);
    expect(SAVE_SEASON_PREFIX).toBe(SAVE_PREFIX);
    expect(SAVE_SEASON_EDITION).toBe(MAP_EDITIONS[MAP_EDITIONS.length - 1].edition);
    expect(`${SAVE_SEASON_PREFIX}.journey.1`).toBe(saveKey({ level: 'journey', seed: 1 }));
  });

  it('matches every fort border and every shrine on the real journey level (seed 1)', { timeout: 60_000 }, () => {
    const level = buildJourney(1);
    const fortByBoss = (boss: string) =>
      level.forts.find((f) => level.spawns.enemies.find((e) => e.id === f.bossSpawnId)?.boss === boss)!;
    // Borders sit at the three mini-boss forts' north exits
    expect(JOURNEY_SEASON_Z.summer).toBe(Math.round(fortByBoss('banditKing').bounds.max.z));
    expect(JOURNEY_SEASON_Z.autumn).toBe(Math.round(fortByBoss('dragonEmpress').bounds.max.z));
    expect(JOURNEY_SEASON_Z.winter).toBe(Math.round(fortByBoss('hollowRonin').bounds.max.z));
    // Every shrine on the real map is listed and matches its own z border
    const shrines = level.checkpoints.filter((c) => c.shrine);
    expect(shrines.length).toBeGreaterThan(0);
    for (const s of shrines) {
      expect(SHRINE_SEASONS[s.id], `shrine ${s.id} (${s.name})`).toBe(seasonFromZ(s.pos.z));
    }
  });

  it('maps z across all four seasons cleanly', () => {
    expect(seasonFromZ(-300)).toBe('spring');
    expect(seasonFromZ(-119)).toBe('spring');
    expect(seasonFromZ(-118)).toBe('summer');
    expect(seasonFromZ(190)).toBe('summer');
    expect(seasonFromZ(246.9)).toBe('summer');
    expect(seasonFromZ(247)).toBe('autumn');
    expect(seasonFromZ(478)).toBe('autumn');
    expect(seasonFromZ(520.9)).toBe('autumn');
    expect(seasonFromZ(521)).toBe('winter');
    expect(seasonFromZ(950)).toBe('winter');
    expect(seasonFromZ(NaN)).toBe('spring');
  });

  it('returns spring for missing, broken, wrong-seed, wrong-version, older-edition, practice, and newrun starts', () => {
    const k = saveKey({ level: 'journey', seed: 1 });
    const winterSave = makeSave({ shrine: 22, pose: { pos: { x: 0, y: 80, z: 800 }, yaw: 0 } });
    expect(readSaveSeason(null)).toBe('spring');
    expect(readSaveSeason(mem())).toBe('spring');
    expect(readSaveSeason(mem({ [k]: '{corrupt' }))).toBe('spring');
    expect(readSaveSeason(mem({ [k]: makeSave({ v: 99, shrine: 22 }) }))).toBe('spring');
    expect(readSaveSeason(mem({ [k]: makeSave({ edition: SAVE_SEASON_EDITION - 1, shrine: 22 }) }))).toBe('spring');
    expect(readSaveSeason(mem({ [k]: makeSave({ level: 'ascent', shrine: 22 }) }))).toBe('spring');
    expect(readSaveSeason(mem({ [k]: winterSave }), '?newrun=1')).toBe('spring');
    expect(readSaveSeason(mem({ [k]: winterSave }), '?at=palace')).toBe('spring');
    expect(readSaveSeason(mem({ [k]: winterSave }), '?skip=2')).toBe('spring');
    expect(readSaveSeason(mem({ [k]: winterSave }), '?test')).toBe('spring');
    expect(readSaveSeason(mem({ [k]: winterSave }), '?seed=2')).toBe('spring');
    // Throwing storage never throws
    expect(readSaveSeason({ getItem: () => { throw new Error('denied'); } })).toBe('spring');
  });

  it('handles live/continue saves (pose.pos.z), post-death saves (pose: null, shrine), and custom seeds', () => {
    const k1 = saveKey({ level: 'journey', seed: 1 });
    const k3 = saveKey({ level: 'journey', seed: 3 });
    // Continue mid-leg (pose wins over older shrine)
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 1, pose: { pos: { x: 0, y: 24, z: 100 }, yaw: 0 } }) }))).toBe('summer');
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 10, pose: { pos: { x: 0, y: 40, z: 320 }, yaw: 0 } }) }))).toBe('autumn');
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 15, pose: { pos: { x: 0, y: 76, z: 690 }, yaw: 0 } }) }))).toBe('winter');
    // After death (pose is null, resumes at last shrine)
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 1, pose: null }) }))).toBe('spring');
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 31, pose: null }) }))).toBe('spring');
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 8, pose: null }) }))).toBe('summer');
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 15, pose: null }) }))).toBe('autumn');
    expect(readSaveSeason(mem({ [k1]: makeSave({ shrine: 22, pose: null }) }))).toBe('winter');
    // Seed 3
    expect(readSaveSeason(mem({ [k3]: makeSave({ seed: 3, shrine: 15, pose: null }) }), '?seed=3')).toBe('autumn');
  });
});
