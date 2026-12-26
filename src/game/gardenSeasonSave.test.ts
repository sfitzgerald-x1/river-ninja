// The save between two seasons of the garden's battle, through the real `serializeSave` / `parseSave`, with the battle's own people (GARDEN_COMPANY).
import { describe, expect, it } from 'vitest';
import type { GameEvents } from '../core/contract';
import { forwardFromYaw } from '../core/math';
import { PLAYER } from '../mechanics/shared/tuning';
import { GARDEN_PLAN } from '../world/journey/palace/gardenPlan';
import { GARDEN_OPENING_ID } from './gardenOpening';
import {
  canSaveGardenSeason, clearedSeasonEnemyIds, GARDEN_SEAL_XZ, GARDEN_SEASON_LOOK, gardenOpeningSeenBySave, gardenResumePose, nextGardenSeason, openGardenDoorsFor, type GardenSeason,
} from './gardenSeasonSave';
import { enterWithHearts, HeartTracker } from './hearts';
import { parseSave, serializeSave, type RunSave } from './runSave';

// The battle's people (world/journey/palace/gardenGroups.ts) land in another piece: until the file is here made-up ids stand in for them, then its own are used.
type Company = { keepers: readonly number[]; door: readonly number[]; wall: readonly number[]; posted: readonly number[]; caster?: number; ghost?: number };
const groups = Object.values(import.meta.glob('../world/journey/palace/gardenGroups.ts', { eager: true }))[0] as { GARDEN_COMPANY: Readonly<Record<GardenSeason, Company>> } | undefined;
const GARDEN_COMPANY: Readonly<Record<GardenSeason, Company>> = groups?.GARDEN_COMPANY ?? {
  1: { keepers: [101], door: [102, 103], wall: [104], posted: [] },
  2: { keepers: [201], door: [202], wall: [], posted: [203] },
  3: { keepers: [301], door: [302], wall: [303], posted: [], caster: 304 },
  4: { keepers: [401, 402], door: [403], wall: [], posted: [], ghost: 404 },
};

const KEY = { level: 'journey', seed: 1 };
/** The garden's floor on the lifted level. */
const GROUND = 80;
const save = (over: Partial<RunSave> = {}): RunSave => ({
  v: 1, ...KEY, shrine: 23, shrines: [22, 23], pose: null, time: 900, kills: 30, deaths: 2, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, hearts: 6, ...over,
});
/** Written, and read again as a reload does. */
const reload = (s: RunSave): RunSave => {
  const back = parseSave(serializeSave(s), KEY);
  if (!back) throw new Error('the save was lost');
  return back;
};
const membersOf = (s: GardenSeason): number[] => {
  const c = GARDEN_COMPANY[s];
  return [...c.keepers, ...c.door, ...c.wall, ...c.posted, ...(c.caster === undefined ? [] : [c.caster]), ...(c.ghost === undefined ? [] : [c.ghost])];
};
const MEMBERS: Readonly<Record<GardenSeason, readonly number[]>> = { 1: membersOf(1), 2: membersOf(2), 3: membersOf(3), 4: membersOf(4) };
const EVERYBODY = [...MEMBERS[1], ...MEMBERS[2], ...MEMBERS[3], ...MEMBERS[4]];

/** What each save must give: the season he fights next, the doors that stand open, and what he looks at. */
const ROWS: readonly { won: GardenSeason; next: GardenSeason | null; doors: GardenSeason[]; look: { x: number; z: number }; left: number[] }[] = [
  { won: 1, next: 2, doors: [1], look: { x: 54, z: 833 }, left: [...MEMBERS[2], ...MEMBERS[3], ...MEMBERS[4]] },
  { won: 2, next: 3, doors: [1, 2], look: { x: 15.5, z: 823.5 }, left: [...MEMBERS[3], ...MEMBERS[4]] },
  { won: 3, next: 4, doors: [1, 2, 3], look: { x: -57, z: 873 }, left: [...MEMBERS[4]] },
  { won: 4, next: null, doors: [1, 2, 3, 4], look: { x: 0, z: 895 }, left: [] },
];

describe.each(ROWS)('saved after season $won, and loaded', ({ won, next, doors, look, left }) => {
  const loaded = reload(save({ gardenSeasons: won }));
  const seasons = loaded.gardenSeasons as GardenSeason;

  it('the number comes back, and the right season is next', () => {
    expect(loaded.gardenSeasons).toBe(won);
    expect(nextGardenSeason(seasons)).toBe(next);
  });

  it('he has full hearts', () => {
    const hearts = HeartTracker.of(PLAYER.hearts, loaded, () => 0);
    const he = { hp: 1, max: PLAYER.hearts.start as number, heal(pips: number) { const was = this.hp; this.hp = Math.min(this.max, this.hp + pips); return this.hp - was; } };
    const emit = (_: 'maxHealthUp', e: GameEvents['maxHealthUp']): void => void (he.max = e.maxHp);
    enterWithHearts(hearts, loaded.counted.length, 'start', he, { emit });
    expect([he.max, he.hp]).toEqual([6, 6]);
  });

  it('he stands in the middle of the seal and looks at what comes next', () => {
    const { pos, yaw } = gardenResumePose(seasons, GROUND);
    expect(pos).toEqual({ x: 31, y: GROUND, z: 866 });
    expect(GARDEN_SEASON_LOOK[seasons]).toEqual(look);
    expect(yaw).toBeCloseTo(Math.atan2(look.x - 31, look.z - 866), 12);
    // (and the game's own forward from that yaw does point there)
    const way = Math.hypot(look.x - 31, look.z - 866), f = forwardFromYaw(yaw);
    expect(pos.x + f.x * way).toBeCloseTo(look.x, 9);
    expect(pos.z + f.z * way).toBeCloseTo(look.z, 9);
  });

  it('the doors he has won stand open, the others do not', () => expect(openGardenDoorsFor(seasons)).toEqual(doors));

  it('nobody of a season he has won is left, and everybody of the others is', () => {
    const gone = clearedSeasonEnemyIds(seasons, MEMBERS), there = EVERYBODY.filter((id) => !gone.has(id));
    expect(doors.flatMap((s) => MEMBERS[s]).filter((id) => there.includes(id))).toEqual([]);
    expect(there).toEqual(left);
  });

  it("the Shogun's opening scene counts as seen, though its id is not in the list", () => {
    expect(loaded.seenEntrances).toBeUndefined();
    expect(gardenOpeningSeenBySave(loaded)).toBe(true);
  });
});

describe('the field in the save', () => {
  it('an older save without it loads whole, with no season won: spring is next', () => {
    const old = reload(save());
    expect(old).not.toHaveProperty('gardenSeasons');
    expect(old).toMatchObject({ shrine: 23, time: 900, kills: 30, hearts: 6 });
    const won = old.gardenSeasons ?? 0;
    expect([won, nextGardenSeason(won), openGardenDoorsFor(won), clearedSeasonEnemyIds(won, MEMBERS).size, gardenOpeningSeenBySave(old)]).toEqual([0, 1, [], 0, false]);
  });
  it('0 is not written', () => {
    expect(serializeSave(save({ gardenSeasons: 0 }))).toBe(serializeSave(save()));
    expect(serializeSave(save({ gardenSeasons: 1 }))).toContain('"gardenSeasons":1');
  });
  it('a damaged value counts as none, and never costs the run', () => {
    for (const bad of [0, -1, 5, 1.5, '2', null, true, [], {}]) {
      const back = parseSave(JSON.stringify({ ...save(), gardenSeasons: bad }), KEY);
      expect(back, JSON.stringify(bad)).not.toBeNull();
      expect(back, JSON.stringify(bad)).not.toHaveProperty('gardenSeasons');
    }
  });
});

describe('the opening scene, seen or not', () => {
  it('a new run has not; one who watched it has, also before the first season is won', () => {
    expect(gardenOpeningSeenBySave(null)).toBe(false);
    expect(gardenOpeningSeenBySave(reload(save({ seenEntrances: ['garden-berserker'] })))).toBe(false);
    expect(gardenOpeningSeenBySave(reload(save({ seenEntrances: [GARDEN_OPENING_ID] })))).toBe(true);
  });
});

describe('when it may be saved', () => {
  it('never in a fight', () => {
    for (const cleared of [null, 1, 2, 3, 4]) for (const healed of [true, false]) expect(canSaveGardenSeason(true, cleared, healed)).toBe(false);
  });
  it('between two seasons, and only once he is healed', () => {
    for (const cleared of [1, 2, 3, 4]) expect([canSaveGardenSeason(false, cleared, true), canSaveGardenSeason(false, cleared, false)]).toEqual([true, false]);
    expect(canSaveGardenSeason(false, null, true)).toBe(false);
  });
});

it("the seal's place is the plan's", () => expect([GARDEN_SEAL_XZ.x, GARDEN_SEAL_XZ.z]).toEqual([...GARDEN_PLAN.seal.at]));
