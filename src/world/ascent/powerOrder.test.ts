// NO POWER COMES BEFORE A GATE THAT WAS ONLY MEASURED WITHOUT IT (the mechanics lead e7f247af, the captain 4c9c8baf). Each seal is proved shut with the powers
// of the bosses already beaten and no other (`ascentOrder`, and the real player's flights): the King's holds because Phase comes only after the Hollow Ronin, and
// with Phase there are some 95 places behind it. So this compares what the game really hands out, and where, with the kits those proofs use. Red here means: the
// named seals have to be flown again with the bigger kit, not that a pin is to be changed.
import { describe, expect, it } from 'vitest';
import type { AbilityId, BossId, Level } from '../../core/contract';
import { ABILITY_ORDER } from '../../core/contract';
import { BOSS_ABILITY } from '../../game/bossPowers';
import { buildJourney } from './journey';
import { POWER_OF_FORT } from './validate';

const NAME: Record<number, string> = { 1: 'the Bandit King', 2: 'the Dragon Empress', 3: 'the Hollow Ronin' };
interface Source { power: AbilityId; from: string; z: number; /** the fort whose boss gives it: his own seal is judged while he lives */ fort?: number }

/** the bosses of the journey that give a power, each where he stands */
const bosses = (l: Level, table: Partial<Record<BossId, AbilityId>>): Source[] =>
  l.forts.flatMap((f) => {
    const e = l.spawns.enemies.find((q) => q.id === f.bossSpawnId), power = e?.boss && table[e.boss];
    return power ? [{ power, from: `boss ${e.boss} of fort ${f.id}`, z: e.pos.z, fort: f.id }] : [];
  });
/** for every sealed gate: the powers he can hold in front of it while its boss lives, against the kit it was measured with. (The road runs toward +z: what stands
 *  before the seal's far side can be had before it.) */
const faults = (l: Level, sources: Source[]): string[] => {
  const sealed = l.forts.filter((f) => f.seal?.length);
  return sealed.flatMap((f, k) => {
    const line = Math.max(...f.seal!.map((b) => b.max.z)), kit = sealed.slice(0, k).map((q) => POWER_OF_FORT[q.id] as AbilityId);
    return sources.filter((s) => s.z < line && s.fort !== f.id && !kit.includes(s.power))
      .map((s) => `${NAME[f.id]}'s seal was measured without ${s.power}, but ${s.from} gives it before that seal: fly the seal again with ${[...kit, s.power].join(', ')}`);
  });
};

describe('no power before a gate that was only measured without it', () => {
  const l = buildJourney(1);
  it('the game gives at each boss what the proofs of the seals take for granted, and nothing more', () => {
    const got = bosses(l, BOSS_ABILITY);
    console.log(`POWERS: ${got.map((s) => `${s.power} from ${s.from} at z ${s.z.toFixed(0)}`).join('; ')}; seals at z ${l.forts.filter((f) => f.seal?.length).map((f) => Math.max(...f.seal!.map((b) => b.max.z)).toFixed(1)).join(', ')}`);
    expect(Object.fromEntries(got.map((s) => [s.fort, s.power]))).toEqual(POWER_OF_FORT);
    expect(got.map((s) => s.power)).toEqual([...ABILITY_ORDER]);
    expect(l.forts.filter((f) => f.seal?.length).slice(0, 3).map((f) => f.id)).toEqual([1, 2, 3]);
    expect(faults(l, got)).toEqual([]);
  });
  it('no find along the way gives a power', () => {
    // (what a find is known to be. A new kind is red until somebody has said here that it lengthens no flight; the only call in the game that grants a power is
    //  `BossPowers`)
    const HARMLESS = ['shuriken'], strange = (finds: readonly { kind: string }[]) => [...new Set(finds.map((f) => f.kind))].filter((k) => !HARMLESS.includes(k));
    expect(strange(l.finds ?? []), 'a find of a new kind: does it give a power?').toEqual([]); // (2026-12-23: the level hides none yet)
    expect(strange([{ kind: 'shuriken' }, { kind: 'scroll' }])).toEqual(['scroll']);
  });
  it('THE CONTROL: Phase before a seal is named with every seal that has to be flown again', () => {
    const now = bosses(l, BOSS_ABILITY);
    const early = faults(l, [...now, { power: 'phase', from: 'a find on the first stretch', z: -300 }]);
    expect(early.map((q) => q.split("'s seal")[0])).toEqual([NAME[1], NAME[2], NAME[3]]);
    expect(early.every((q) => q.includes('measured without phase'))).toBe(true);
    // the King giving Phase instead of Berserk: his own seal is judged while he lives, the two after it are not
    expect(faults(l, bosses(l, { ...BOSS_ABILITY, banditKing: 'phase' })).map((q) => q.split("'s seal")[0])).toEqual([NAME[2], NAME[3]]);
  });
});
