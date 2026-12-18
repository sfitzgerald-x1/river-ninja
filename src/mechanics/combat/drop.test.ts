// DROP ATTACK (plan §10.4, numbers from shared DROP) on the real player + kit.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { createPlayer } from '../player';
import { poiseOf } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { DROP } from '../shared/tuning';
import { DROP_ANIM, dropNumbers } from './drop';
import { AT, dummy, makeArena, stepAt, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
type DropStart = { ownerId: number; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; duration: number; radius: number };
type DropImpact = { ownerId: number; pos: { x: number; y: number; z: number }; radius: number; height: number; hit: boolean };
const starts = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'dropStart').map((e) => e[1] as DropStart);
const impacts = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'dropImpact').map((e) => e[1] as DropImpact);
const swipes = (w: Arena) => w.events('swipe');

/** The real player released `h` m above the meadow (falling from rest); dummies / level edits optional. */
const fallFrom = (h: number, dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4], x = -20, z = 0) => {
  const w = makeArena(real, AT(x, z, h), 0, dummies, level);
  w.step(); // airborne, falling
  w.clear();
  return w;
};
/** Press attack now (and release it next step), then run until the drop is over (or `n` steps). */
const attackAndRun = (w: Arena, n = 120, each?: (k: number) => InputState) => {
  w.step(w.input([], ['attack']));
  for (let k = 0; k < n; k++) {
    w.step(each ? each(k) : emptyInput());
    if (impacts(w).length && w.kit.combat.phase() === 'idle') break;
  }
};

describe('drop attack — trigger and priority', () => {
  it('heights 1.5 / 2.2 → air swipe; 2.5 / 4 / 8 / 12 → drop (falling)', () => {
    for (const h of [1.5, 2.2, 2.5, 4, 8, 12]) {
      const w = fallFrom(h + 0.02);
      w.step(w.input([], ['attack']));
      const dove = starts(w).length === 1;
      expect(dove, `${h} m`).toBe(h >= DROP.minHeight);
      if (!dove) expect(swipes(w)[0]).toMatchObject({ air: true });
    }
  });

  it('rising fast (a jump off a 4 m pillar) → air swipe; the same jump on its way down → drop', () => {
    const level = (l: { solids: unknown[] }) => (l.solids as ReturnType<typeof wall>[]).push(wall(9600, -21, 0, -1, -19, 4, 1));
    const w = makeArena(real, AT(-20, 0, 4.01), 0, [], level as never);
    w.settle();
    w.step(w.input(['jump'], ['jump']));
    w.step(w.input(['jump']), 2);
    w.clear();
    expect(w.p.vel.y).toBeGreaterThan(3.2);
    w.step(w.input([], ['attack']));
    expect(starts(w)).toHaveLength(0);
    expect(swipes(w)[0]).toMatchObject({ air: true });
    // walk off the pillar edge and fall: from 4 m a press dives
    const v = makeArena(real, AT(-20, 0, 4.01), 0, [], level as never);
    v.settle();
    let n = 0;
    while (v.p.view().grounded && n++ < 60) v.step(v.input(['forward']));
    v.step(emptyInput(), 3);
    v.clear();
    v.step(v.input([], ['attack']));
    expect(starts(v)).toHaveLength(1);
  });

  it('a plain jump from the ground never dives (apex < 2.5 m); a hostile level with you gets an air swipe', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.6))]);
    w.settle();
    w.step(w.input(['jump'], ['jump']));
    let n = 0;
    while (w.p.vel.y > 0 && n++ < 60) w.step(w.input(['jump']));
    w.clear();
    w.step(w.input([], ['attack']));
    expect(starts(w)).toHaveLength(0);
    expect(swipes(w)[0]).toMatchObject({ air: true });
  });

  it('with and without a hostile below: both dive; an UNAWARE enemy below → the plunge prompt wins (silent assassination)', () => {
    for (const aw of ['alert', 'unaware'] as const) {
      const w = fallFrom(6, [dummy(50, AT(-20, 1.0), { awareness: aw, hp: 100 })]);
      w.step();
      const prompt = w.kit.combat.hud().prompt;
      w.step(w.input([], ['attack']));
      if (aw === 'unaware') {
        expect(prompt).toBe('Assassinate');
        expect(starts(w)).toHaveLength(0);
        expect(w.kit.combat.phase()).toBe('plunge');
      } else {
        expect(prompt).toBeNull();
        expect(starts(w)).toHaveLength(1);
        expect(starts(w)[0].to.z).toBeCloseTo(1.0, 1); // soft-aimed onto the alert dummy
      }
    }
    const empty = fallFrom(6);
    empty.step(empty.input([], ['attack']));
    expect(starts(empty)).toHaveLength(1);
  });

  it('sneak + attack in the air forces the dive from 1.5 m (the down + attack shortcut); not below it', () => {
    for (const [h, dives] of [
      [1.7, true],
      [1.3, false],
    ] as const) {
      const w = fallFrom(h);
      w.step(w.input(['sneak'], ['attack']));
      expect(starts(w).length === 1, `${h} m`).toBe(dives);
    }
  });
});

describe('drop attack — the dive', () => {
  it('commits: steering, dodge and jump are ignored; it lands at the predicted point (≤ 0.3 m), the soft aim included', () => {
    for (const dz of [0, 2.5]) {
      const w = fallFrom(8, dz ? [dummy(50, AT(-20, dz), { hp: 200 })] : []);
      // steer, dodge and jump every other step until the impact
      attackAndRun(w, 120, (k) => (impacts(w).length ? emptyInput() : k % 2 ? w.input(['left', 'forward'], ['dodge', 'jump']) : w.input(['left'])));
      const s = starts(w)[0];
      const i = impacts(w)[0];
      expect(s, `dz ${dz}`).toBeDefined();
      expect(i).toBeDefined();
      expect(Math.hypot(i.pos.x - s.to.x, i.pos.z - s.to.z), `dz ${dz}`).toBeLessThanOrEqual(0.3 + (dz ? 0.7 : 0)); // on a body: lands at its head, ≤ its radius off
      expect(w.events('dodge' as never)).toHaveLength(0);
      expect(w.events('jump')).toHaveLength(0);
      expect(w.directives.filter((d) => d.anim?.anim === DROP_ANIM).every((d) => d.allowDodge === false && d.allowJump === false && d.allowParkour === false)).toBe(true);
    }
  });

  it('events: dropStart once (to / duration / radius), dropImpact once (pos / radius / height / hit)', () => {
    const w = fallFrom(8, [dummy(50, AT(-20, 0.6), { hp: 200 })]);
    const t0 = w.sim.time;
    attackAndRun(w);
    expect(starts(w)).toHaveLength(1);
    expect(impacts(w)).toHaveLength(1);
    const s = starts(w)[0];
    const i = impacts(w)[0];
    expect(s.ownerId).toBe(w.p.id);
    expect(i).toMatchObject({ ownerId: w.p.id, hit: true });
    expect(i.radius).toBeCloseTo(dropNumbers(i.height).waveRadius, 6);
    const impactAt = w.log.find((e) => (e[0] as string) === 'dropImpact')!;
    void impactAt;
    expect(s.duration).toBeGreaterThan(DROP.startup);
    expect(w.sim.time - t0).toBeGreaterThan(0);
  });
});

describe('drop attack — the landing', () => {
  it('direct-hit damage / poise and the shockwave radius scale with the height fallen (2.5 / 5 / 8 m)', () => {
    for (const h of [2.5, 5, 8]) {
      const w = fallFrom(h + 0.02, [dummy(50, AT(-20, 0.5), { hp: 500 })]);
      attackAndRun(w);
      const i = impacts(w)[0];
      const n = dropNumbers(i.height);
      const hit = w.events('hit').find((e) => e.targetId === 50)!;
      expect(hit, `${h} m`).toMatchObject({ heavy: true });
      expect(hit.damage).toBeCloseTo(n.directDamage, 6);
      expect(poiseOf(w.ds[0].log.at(-1)!)).toBeCloseTo(n.directPoise, 6);
      expect(i.radius).toBeCloseTo(n.waveRadius, 6);
      // the height fallen in the dive is about the release height (the hang holds the player in place)
      expect(i.height).toBeGreaterThan(Math.min(h, DROP.fullHeight) - 2.3);
    }
  });

  it('from 8 m it kills a 40 HP blade and carries ≥ 60 poise (breaks a heavy samurai); from 2.5 m it does not', () => {
    const top = fallFrom(10, [dummy(50, AT(-20, 0.5), { hp: 40 })]);
    attackAndRun(top);
    expect(top.ds[0].alive()).toBe(false);
    expect(poiseOf(top.ds[0].log.at(-1)!)).toBeGreaterThanOrEqual(60);
    const low = fallFrom(2.52, [dummy(50, AT(-20, 0.5), { hp: 40 })]);
    attackAndRun(low);
    expect(low.ds[0].alive()).toBe(true);
    expect(poiseOf(low.ds[0].log.at(-1)!)).toBeLessThan(60);
  });

  it('the shockwave is light (not heavy), knocks away, and respects line of sight (a wall between: no hit)', () => {
    for (const walled of [false, true]) {
      // dummy 50 straight below takes the direct hit (the soft aim's pick); dummy 51 stands 2.4 m off: the shockwave only
      const w = fallFrom(8, [dummy(50, AT(-20, 0), { hp: 500 }), dummy(51, AT(-17.6, 0), { hp: 100 })], walled ? (l) => l.solids.push(wall(9700, -18.6, 0, -1, -18.4, 3, 1)) : undefined);
      attackAndRun(w);
      const hits = w.events('hit').filter((e) => e.targetId === 51);
      if (walled) expect(hits).toHaveLength(0);
      else {
        expect(hits).toHaveLength(1);
        expect(hits[0]).toMatchObject({ heavy: false });
        expect(hits[0].damage).toBeCloseTo(dropNumbers(impacts(w)[0].height).waveDamage, 6);
        expect(hits[0].dir.x).toBeGreaterThan(0.5); // pushed away from the impact (+x)
      }
    }
  });

  it('a miss: 0.55 s rooted landing, no dodge for 0.3 s; a hit: 0.25 s, then a swipe continues the combo at step 2', () => {
    const miss = fallFrom(6);
    miss.step(miss.input([], ['attack']));
    let n = 0;
    while (!impacts(miss).length && n++ < 120) miss.step();
    expect(impacts(miss)[0].hit).toBe(false);
    miss.step(emptyInput(), stepAt(DROP.landMissLock) - 3);
    miss.step(miss.input([], ['dodge']));
    expect(miss.m.mode).not.toBe('dodge');
    let left = 0;
    while (miss.kit.combat.phase() === 'drop' && left++ < 60) miss.step();
    expect(left).toBeGreaterThan(stepAt(DROP.landMiss - DROP.landMissLock) - 4);
    const v = fallFrom(6);
    v.step(v.input([], ['attack']));
    n = 0;
    while (!impacts(v).length && n++ < 120) v.step();
    v.step(emptyInput(), stepAt(DROP.landMissLock) + 1);
    v.step(v.input([], ['dodge']));
    expect(v.m.mode).toBe('dodge');

    const hit = fallFrom(6, [dummy(50, AT(-20, 0.6), { hp: 500 })]);
    hit.step(hit.input([], ['attack']));
    n = 0;
    while (!impacts(hit).length && n++ < 120) hit.step();
    expect(impacts(hit)[0].hit).toBe(true);
    let rec = 0;
    while (hit.kit.combat.phase() === 'drop' && rec++ < 60) hit.step();
    expect(rec).toBeLessThanOrEqual(stepAt(DROP.landHit) + 1);
    hit.tap('attack');
    hit.step(emptyInput(), 10);
    expect(swipes(hit).at(-1)!.comboIndex).toBe(1);
  });

  it('into water: no shockwave (radius 0, no hits), the player swims', () => {
    // the stream at x 10 is swimmable (the pool at x −18 is the test hazard)
    const w = makeArena(real, AT(10, 48.8, 7), 0);
    w.step();
    w.clear();
    attackAndRun(w, 160);
    const i = impacts(w)[0];
    expect(i).toMatchObject({ radius: 0, hit: false });
    expect(w.events('hit')).toHaveLength(0);
    w.step(emptyInput(), 20);
    expect(w.m.mode).toBe('swim');
  });

  it('dive off a climb: attack while climbing ≥ 2.5 m up lets go and dives', () => {
    const w = makeArena(real, AT(15, 78.4), 0);
    w.settle();
    let n = 0;
    while (w.p.bounds().max.z < 79.2 && n++ < 240) w.step(w.input(['forward']));
    w.step(w.input(['forward', 'jump'], ['jump']));
    n = 0;
    while (w.m.mode !== 'climb' && n++ < 90) w.step(w.input(['forward', 'jump']));
    expect(w.m.mode).toBe('climb');
    n = 0;
    while (w.p.pos.y < 3.2 && n++ < 240) w.step(w.input(['forward']));
    w.clear();
    w.step(w.input([], ['attack']));
    expect(starts(w)).toHaveLength(1);
    n = 0;
    while (!impacts(w).length && n++ < 120) w.step();
    expect(impacts(w)).toHaveLength(1);
  });

  it('determinism: the same dive twice gives the identical event log', () => {
    const run = () => {
      const w = fallFrom(7, [dummy(50, AT(-20, 1.5), { hp: 100 }), dummy(51, AT(-17.8, 0.5), { hp: 100 })]);
      attackAndRun(w);
      return JSON.stringify(w.log);
    };
    expect(run()).toBe(run());
  });
});

describe('drop attack — cue', () => {
  it("'dropAttack' shows while the drop conditions hold; 'plunge' (not dropAttack) above an unaware enemy", () => {
    const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
    const w = fallFrom(6);
    w.step();
    expect(cues(w)).toContain('dropAttack');
    const p = fallFrom(6, [dummy(50, AT(-20, 1.0), { awareness: 'unaware' })]);
    p.step();
    expect(cues(p)).toContain('plunge');
    expect(cues(p)).not.toContain('dropAttack');
    const g = makeArena(real, AT(-20, 0), 0);
    g.settle();
    expect(cues(g)).not.toContain('dropAttack');
  });
});

void box3;
