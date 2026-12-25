// THE BERSERKER struck from stealth: the light backstab (shared/perception.ts) on top of the shared AMBUSH, and no assassination.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { NO_HIT, type MechanicsHitInfo } from '../shared/damage';
import { assassinationNoise, BACKSTAB_DAMAGE, findAssassinationTarget, findBackstabTarget, type StealthProfile } from '../shared/perception';
import { AMBUSH } from '../shared/tuning';
import { BERSERKER as B } from './index';
import { alert, at, setup, spawn, type World } from './testkit';

type Stance = 'standing' | 'sneaking' | 'phased';
type Mood = 'unaware' | 'suspicious' | 'alert';
const PROFILE: Record<Stance, StealthProfile> = {
  standing: { sneaking: false, hidden: false, noiseRadius: 0 },
  sneaking: { sneaking: true, hidden: false, noiseRadius: 0 },
  phased: { sneaking: false, hidden: true, noiseRadius: 0, untargetable: true, phased: true },
};
const DIST = 1.4;

/** He stands at z = 3 with his back to -Z; the player `offBack` degrees round from straight behind him (180 = in front), `up` m above the ground. */
function scene(stance: Stance, mood: Mood = 'unaware', offBack = 0, up = 0) {
  const w = setup([spawn(701, at(0, 0, 3), 0)], at(0, 0, 3 - DIST));
  const b = w.berserkers()[0];
  w.step();
  const a = (offBack * Math.PI) / 180;
  Object.assign(w.player.pos, at(Math.sin(a) * DIST, w.player.pos.y + up, 3 - Math.cos(a) * DIST));
  (w.player as { stealth(): StealthProfile }).stealth = () => PROFILE[stance];
  if (mood === 'suspicious') b.notice(w.ctx(), { ...w.player.pos }, 'noise');
  if (mood === 'alert') alert(w, b);
  expect(b.awareness()).toBe(mood);
  expect(b.hp()).toBe(B.hp);
  return { w, b };
}
type Scene = ReturnType<typeof scene>;
const hitOf = (w: World, extra: Partial<MechanicsHitInfo> = {}): HitInfo => ({ attackerId: w.player.id, kind: 'swipe', damage: 10, knockback: at(0, 0, 0), pos: { ...w.player.pos }, heavy: false, ...extra });

/** The blow costs him `damage`, staggers him or only makes him flinch, and he is alert. */
function takes({ w, b }: Scene, extra: Partial<MechanicsHitInfo>, damage: number, staggered: boolean): void {
  expect(b.receiveHit(hitOf(w, extra), w.ctx())).toMatchObject({ applied: true, killed: false, damage, staggered });
  expect(b.hp()).toBe(B.hp - damage);
  expect(b.debug().action).toBe(staggered ? 'stagger' : 'hurt');
  expect(b.awareness()).toBe('alert');
  expect(b.alive()).toBe(true);
}

describe('the light backstab', () => {
  it('is worth 30', () => {
    expect(BACKSTAB_DAMAGE * B.guardedTakenMul).toBe(30);
  });

  it.each(['unaware', 'suspicious'] as const)('a sneaking light swipe from behind, %s: 30 and a stagger', (mood) => {
    takes(scene('sneaking', mood), {}, 30, true);
  });

  it('a light swipe from behind out of Phase, unaware: 30 and a stagger, no assassination', () => {
    const s = scene('phased');
    expect(findAssassinationTarget(s.w.ctx(), s.w.player)).toBeNull();
    takes(s, {}, 30, true);
  });

  it('a swipe begun as a backstab still is one when it lands after the attack broke the sneak', () => {
    takes(scene('standing', 'suspicious'), { backstab: true }, 30, true);
  });

  it('while he looks into another assassination it is an ordinary blow', () => {
    const s = scene('sneaking');
    assassinationNoise(s.w.ctx(), s.w.player); // (the sound of one, where the player stands)
    expect(s.b.awareness()).toBe('suspicious');
    expect(findBackstabTarget(s.w.ctx(), s.w.player)).toBeNull();
    takes(s, {}, 10, false);
  });

  it.each([
    ['in front, unaware', 'unaware', 180],
    ['in front, suspicious', 'suspicious', 180],
    ['at his side, unaware', 'unaware', 90],
    ['at his side, suspicious', 'suspicious', 90],
    ['behind, already alert', 'alert', 0],
  ] as const)('a sneaking light swipe %s: an ordinary 10 and a flinch', (_name, mood, offBack) => {
    takes(scene('sneaking', mood, offBack), {}, 10, false);
  });
});

describe('the ambush stays as it was', () => {
  it.each([0, 75, -75])('a standing light swipe %s degrees off his back, unaware: double and a stagger', (offBack) => {
    expect(Math.abs(offBack)).toBeLessThan(AMBUSH.behindDeg);
    takes(scene('standing', 'unaware', offBack), {}, 20, true);
  });

  it.each([
    [20, 40],
    [40, 80],
  ])('a direct drop of %s: %s and a stagger, whatever the stance', (damage, taken) => {
    for (const stance of ['standing', 'sneaking', 'phased'] as const) takes(scene(stance, 'unaware', 0, 2.5), { kind: 'drop', heavy: true, damage }, taken, true);
  });

  it('the wave of a drop beside him: 20 and a stagger, from any side', () => {
    for (const offBack of [0, 90, 180]) takes(scene('standing', 'unaware', offBack), { kind: 'drop', heavy: false, damage: 10 }, 20, true);
  });

  it('a heavy swipe from behind: 28 and a stagger, standing or sneaking', () => {
    for (const stance of ['standing', 'sneaking'] as const) takes(scene(stance), { kind: 'swipe', heavy: true, damage: 14 }, 28, true);
  });
});

describe('no assassination', () => {
  const places = [
    ['behind', 0, 0],
    ['at his side', 90, 0],
    ['in front', 180, 0],
    ['above', 0, 3.5],
  ] as const;
  it.each(places)('%s: not standing, sneaking or phased, whatever he knows', (_name, offBack, up) => {
    for (const stance of ['standing', 'sneaking', 'phased'] as const)
      for (const mood of ['unaware', 'suspicious', 'alert'] as const) {
        const { w, b } = scene(stance, mood, offBack, up);
        const why = `${stance}, ${mood}`;
        expect(b.canBeAssassinatedBy(w.player), why).toBe(false);
        expect(findAssassinationTarget(w.ctx(), w.player), why).toBeNull();
        expect(b.receiveHit(hitOf(w, { kind: 'assassination', heavy: true, damage: 9999 }), w.ctx()), why).toBe(NO_HIT);
        expect([b.hp(), b.alive(), b.awareness()], why).toEqual([B.hp, true, mood]);
      }
  });
});

describe('the backstab prompt', () => {
  it.each(['sneaking', 'phased'] as const)('%s behind him: while he is unaware or suspicious, never once alert', (stance) => {
    for (const mood of ['unaware', 'suspicious'] as const) {
      const { w, b } = scene(stance, mood);
      expect(findBackstabTarget(w.ctx(), w.player), mood).toBe(b);
    }
    const { w } = scene(stance, 'alert');
    expect(findBackstabTarget(w.ctx(), w.player), 'alert').toBeNull();
  });

  it('never for a player who stands', () => {
    for (const mood of ['unaware', 'suspicious', 'alert'] as const) {
      const { w } = scene('standing', mood);
      expect(findBackstabTarget(w.ctx(), w.player), mood).toBeNull();
    }
  });
});
