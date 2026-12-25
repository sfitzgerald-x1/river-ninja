// The Shogun of the garden's opening scene (gardenIntro.ts): his timeline, his two teleports, and that he is no fighter.
import { describe, expect, it } from 'vitest';
import type { CharacterView, GameEvents } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { EventBus } from '../../../core/events';
import { v3 } from '../../../core/math';
import { GardenIntroShogun } from './gardenIntro';
import { MH } from './master';

const SEAL = v3(31, 80, 866);
const GATE = v3(0, 80, 891);
const STILL = v3(0, 0, 0);

/** His view at a moment when he must be there. */
const at = (s: GardenIntroShogun, t: number | null, sit = 10): CharacterView => {
  const v = s.viewAt(t, sit);
  if (!v) throw new Error(`nobody there at ${t}`);
  return v;
};

/** Steps the scene from 0 to `end` at 60 a second and notes each teleport with its scene time. */
function play(s: GardenIntroShogun, end = 7) {
  const events = new EventBus<GameEvents>();
  const told: { t: number; e: GameEvents['teleport'] }[] = [];
  let t = 0;
  events.on('teleport', (e) => told.push({ t, e }));
  for (let i = 0; i <= Math.round(end / FIXED_DT); i++) {
    t = i * FIXED_DT;
    s.step(FIXED_DT, t, events);
  }
  return told;
}

describe('the Shogun in the garden scene', () => {
  it('before the scene he sits on his seal, breathing', () => {
    const s = new GardenIntroShogun();
    for (let i = 0; i < 90; i++) s.step(FIXED_DT, null);
    const v = s.view();
    expect(v).toMatchObject({ pos: SEAL, vel: STILL, yaw: Math.PI, anim: 'sit', animProgress: 0, presence: 1, grounded: true });
    expect(v?.animTime).toBeCloseTo(1.5, 6);
    expect(s.done()).toBe(false);
  });

  it("has the master's look, no health, and cannot be targeted, at every moment", () => {
    const s = new GardenIntroShogun();
    for (const t of [null, 0, 1, 2.5, 3.2, 3.6, 4, 4.5, 6]) {
      expect(at(s, t)).toMatchObject({ id: 9901, kind: 'shogun', boss: 'shogun', height: MH, radius: 0.45, untargetable: true, hp: 0, maxHp: 0, targetId: null });
    }
  });

  it('0 → 2 s: he looks up evenly, and his breathing is not restarted', () => {
    const s = new GardenIntroShogun();
    for (const t of [0, 0.5, 1, 1.5, 1.99]) {
      const v = at(s, t);
      expect(v).toMatchObject({ pos: SEAL, yaw: Math.PI, anim: 'sit', presence: 1, grounded: true, animTime: 10 });
      expect(v.animProgress).toBeCloseTo(t / 2, 6);
    }
    for (let i = 0; i < 60; i++) s.step(FIXED_DT, null);
    s.step(FIXED_DT, 0);
    expect(s.view()?.animTime).toBeCloseTo(61 * FIXED_DT, 6);
  });

  it('2 → 3 s: he holds the look', () => {
    const s = new GardenIntroShogun();
    for (const t of [2, 2.5, 2.99]) expect(at(s, t)).toMatchObject({ pos: SEAL, anim: 'sit', animProgress: 1, animTime: 10, presence: 1 });
  });

  it('3 → 4.2 s: he dissolves on the seal (0.6 s) and re-forms in the gate (0.6 s, hard cut at 3.6 s)', () => {
    const s = new GardenIntroShogun();
    for (const [t, presence] of [[3, 1], [3.15, 0.75], [3.45, 0.25]]) {
      const v = at(s, t);
      expect(v).toMatchObject({ pos: SEAL, anim: 'sit', animProgress: 1 });
      expect(v.presence).toBeCloseTo(presence, 6);
    }
    for (const [t, presence] of [[3.6, 0], [3.75, 0.25], [4.05, 0.75]]) {
      const v = at(s, t);
      expect(v).toMatchObject({ pos: GATE, vel: STILL, yaw: 0, anim: 'idle', grounded: true });
      expect(v.presence).toBeCloseTo(presence, 6);
    }
  });

  it('tells its vanish and its appear once each with entrance: seatedShogun, on time', () => {
    const told = play(new GardenIntroShogun());
    expect(told.map((x) => x.e)).toEqual([
      { actorId: 9901, phase: 'vanish', from: SEAL, to: GATE, duration: 0.6, entrance: 'seatedShogun' },
      { actorId: 9901, phase: 'appear', from: SEAL, to: GATE, duration: 0.6, entrance: 'seatedShogun' },
    ]);
    for (const [i, due] of [3, 3.6].entries()) {
      expect(told[i].t).toBeGreaterThanOrEqual(due);
      expect(told[i].t).toBeLessThan(due + 1.5 * FIXED_DT);
    }
  });

  it('skip() mid-dissolve ends the scene and sends teleportCancelled', () => {
    const s = new GardenIntroShogun();
    const events = new EventBus<GameEvents>();
    const cancelled: GameEvents['teleportCancelled'][] = [];
    events.on('teleportCancelled', (e) => cancelled.push(e));
    s.step(FIXED_DT, 3.2, events);
    s.skip(events);
    expect(s.done()).toBe(true);
    expect(s.view()).toBeNull();
    expect(cancelled).toEqual([{ actorId: 9901, pos: SEAL, reason: 'skipped' }]);
  });

  it('a scene skipped to its end tells no teleport', () => {
    const s = new GardenIntroShogun();
    const events = new EventBus<GameEvents>();
    let n = 0;
    events.on('teleport', () => n++);
    s.step(FIXED_DT, 1, events);
    s.step(FIXED_DT, 6.7, events);
    expect(n).toBe(0);
    expect(s.done()).toBe(true);
  });

  it('4.2 → 6.7 s: walks through the gate, then climbs calmly on the upper third of the stairs', () => {
    const s = new GardenIntroShogun();
    expect(at(s, 4.2).pos).toEqual(GATE);
    const flat = at(s, 4.8);
    expect(flat).toMatchObject({ anim: 'walk', yaw: 0, presence: 1, grounded: true });
    expect(flat.pos.z).toBeCloseTo(893.5, 6);
    expect(flat.vel.y).toBe(0);
    expect(flat.vel.z).toBeCloseTo(5 / 1.2, 6);
    // After the gate shuts at 5.4 s, he climbs calmly on the upper third of the stairs (6.8 m → 10.0 m above y=80)
    const stairs = at(s, 6.05);
    expect(stairs).toMatchObject({ anim: 'walk', yaw: 0, presence: 1, grounded: true });
    expect(stairs.pos.y).toBeCloseTo(88.4, 6);
    expect(stairs.pos.z).toBeCloseTo(910.3, 6);
    expect(stairs.vel.y).toBeCloseTo(3.2 / 1.3, 6);
  });

  it('from 6.7 s he is gone, and a reset plays the scene again whole', () => {
    const s = new GardenIntroShogun();
    const first = play(s);
    expect(s.view()).toBeNull();
    expect(s.done()).toBe(true);
    s.reset();
    expect(s.done()).toBe(false);
    expect(s.view()).toMatchObject({ pos: SEAL, anim: 'sit', animTime: 0, animProgress: 0, presence: 1 });
    expect(play(s)).toEqual(first);
  });

  it('takes its own places, walk and times', () => {
    const seal = v3(1, 2, 3);
    const gate = v3(10, 2, 3);
    const s = new GardenIntroShogun({
      id: 7,
      seal,
      sealYaw: 1,
      gate,
      walk: [
        { pos: gate, at: 3 },
        { pos: v3(14, 2, 3), at: 5 },
        { pos: v3(14, 2, 3), at: 6 },
        { pos: v3(14, 2, 1), at: 7 },
      ],
      times: { lookEnd: 1, vanishAt: 1, vanishDur: 0.5, appearAt: 2, appearDur: 0.5, endAt: 8 },
    });
    expect(at(s, 0.5)).toMatchObject({ id: 7, pos: seal, yaw: 1, animProgress: 0.5 });
    expect(at(s, 1.25).presence).toBeCloseTo(0.5, 6);
    expect(at(s, 2.25)).toMatchObject({ pos: gate, anim: 'idle', presence: 0.5 });
    expect(at(s, 2.25).yaw).toBeCloseTo(Math.PI / 2, 6); // toward the walk
    expect(at(s, 2.75)).toMatchObject({ pos: gate, anim: 'idle', presence: 1 }); // whole, not yet walking
    expect(at(s, 4)).toMatchObject({ pos: v3(12, 2, 3), vel: v3(2, 0, 0), anim: 'walk' });
    expect(at(s, 5.5)).toMatchObject({ pos: v3(14, 2, 3), vel: STILL, anim: 'idle', animTime: 0.5 }); // two equal points: he stands
    expect(at(s, 5.5).yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(at(s, 6.5)).toMatchObject({ pos: v3(14, 2, 2), anim: 'walk', animTime: 0.5 });
    expect(Math.abs(at(s, 6.5).yaw)).toBeCloseTo(Math.PI, 6);
    expect(at(s, 7.5)).toMatchObject({ pos: v3(14, 2, 1), vel: STILL, anim: 'idle', animTime: 0.5 }); // arrived
    expect(s.viewAt(8, 0)).toBeNull();
    expect(at(new GardenIntroShogun({ gate, gateYaw: 0.3 }), 4).yaw).toBe(0.3);
    // (a gate alone moves the default walk with it)
    expect(at(new GardenIntroShogun({ gate }), 4.6).pos.x).toBe(10);
  });

  it('a view is a copy: writing on it moves nobody', () => {
    const s = new GardenIntroShogun();
    for (const t of [null, 3.6, 4.2, 5.5]) {
      const before = at(s, t);
      at(s, t).pos.x += 5;
      expect(at(s, t)).toEqual(before);
    }
  });

  it('writes no body: nothing here for player/arrivalScan.test.ts to classify', () => {
    const src = Object.values(import.meta.glob('./gardenIntro.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    // (the scan's own patterns)
    const writes = [/emit\('land'/, /\bgrounded\s*=[^=]/, /(this\.pos|\bpos|body\.pos)(\.[xyz])?\s*[-+*]?=[^=]/, /Object\.assign\((this\.pos|[\w.]*\bpos)\s*,/];
    const found = src.split('\n').filter((l) => writes.some((p) => p.test(l.split('//')[0])));
    expect(src).toContain('class GardenIntroShogun');
    expect(found).toEqual([]);
  });
});
