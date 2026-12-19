// K8 — the ascent's camp: reinforcements RUN IN at ground-level entrances (vault only over wall tops); a reset restores
// the camp as first seen (refills sit where the post sits); his group's bandits outside the arena are not his; the
// river bank (a 2.75 m drop, no wall) stops his charge without a stun and never takes a body over.
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { boxContains, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { CAMP, kingSpawn } from './arena';
import { ASCENT, ascentCampLevel, ascentHenchmen, ascentSpawns } from './ascent';
import { KING_AI, strayGroupOf, KING_TEST } from './king';
import { at, setup, spawn, type World } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;
const godMode = (w: World) => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);

afterEach(() => vi.restoreAllMocks());

describe('K8: the ascent camp — adoption and the camp as first seen', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('his three henchmen are the level\'s: three bandits sitting at the fire, adopted (he spawns none); unaware and seated before the fight', () => {
    const w = setup(ascentSpawns(), at(0, 0, -24), ascentCampLevel(), 0);
    w.run(1);
    const k = w.king();
    expect(k.engaged).toBe(false);
    const bs = w.bandits();
    expect(bs).toHaveLength(3);
    expect(bs.map((b) => b.id).sort()).toEqual(ascentHenchmen().map((s) => s.id).sort());
    for (const b of bs) {
      expect(b.awareness()).toBe('unaware');
      expect(b.view().anim).toBe('sit');
    }
  });

  it('a leash reset restores the camp exactly: the survivors walk back to the seats and sit, a lost one is refilled SITTING at its seat, all unaware', () => {
    const w = setup(ascentSpawns(), at(0, 0, -8), ascentCampLevel(), 0);
    const seats = ascentHenchmen().map((s) => s.pos);
    w.run(1.5, undefined, () => godMode(w));
    const k = w.king();
    expect(k.engaged).toBe(true);
    const victim = w.bandits()[0];
    deliverHit(w.ctx(), victim, makeHit(w.player, victim, { kind: 'swipe', damage: 999, knockback: 1 }));
    k.debugSetHpFrac(0.6); // a wave (an extra) too
    w.run(2, undefined, () => godMode(w));
    Object.assign(w.player.pos, at(0, 0, -60)); // leash
    w.run(0.3);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    w.run(14);
    const living = w.bandits().filter((b) => b.alive());
    expect(living).toHaveLength(K.henchmen.start);
    for (const b of living) {
      expect(b.awareness()).toBe('unaware');
      expect(b.view().anim).toBe('sit');
      expect(Math.min(...seats.map((s) => distXZ(s, b.pos)))).toBeLessThan(0.6);
    }
  }, 60000);
});

describe('K8: run-ins at ground-level entrances, vaults over wall tops', () => {
  it('the open north: with the player far south, a reinforcement RUNS IN from just outside the north edge — on foot, alerted; walls (W / S) are vaulted', () => {
    const w = setup(ascentSpawns(), at(0, 0, -11), ascentCampLevel(), 0);
    w.run(0.5, undefined, () => godMode(w));
    const k = w.king();
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.6);
    const firstAt = new Map<number, Vec3>();
    const maxY = new Map<number, number>(); // until it is inside the courtyard (later it may hop a crate)
    const vaulted = new Set<number>();
    w.run(2.5, undefined, () => {
      godMode(w);
      for (const b of w.bandits())
        if (!before.has(b.id)) {
          if (!firstAt.has(b.id)) firstAt.set(b.id, { ...b.pos });
          if (b.view().anim === 'vault') vaulted.add(b.id);
          if (b.pos.z > CAMP.inner - 1) maxY.set(b.id, Math.max(maxY.get(b.id) ?? -Infinity, b.pos.y));
        }
    });
    const fresh = w.bandits().filter((b) => !before.has(b.id));
    expect(fresh).toHaveLength(K.henchmen.waveSizes[0]);
    const b = fresh[0];
    const p0 = firstAt.get(b.id)!;
    // farthest from the player and out of his view: the north run-in (outside the courtyard), never in the air
    expect(p0.z).toBeGreaterThan(CAMP.inner);
    expect(p0.y).toBeLessThan(0.1);
    expect(maxY.get(b.id)!).toBeLessThan(0.1); // on foot across the edge, never in the air
    expect(vaulted.has(b.id)).toBe(false);
    expect(b.awareness()).toBe('alert');
    expect(b.pos.z).toBeLessThan(p0.z - 1); // running in
  });

  it('the player standing north: the wave VAULTS over a wall top (west or south) instead', () => {
    const w = setup(ascentSpawns(), at(0, 0, 11), ascentCampLevel(), Math.PI);
    w.run(0.5, undefined, () => godMode(w));
    const before = new Set(w.bandits().map((b) => b.id));
    w.king().debugSetHpFrac(0.6);
    let vaulted = false;
    let landed: Vec3 | null = null;
    w.run(1.5, undefined, () => {
      godMode(w);
      for (const b of w.bandits())
        if (!before.has(b.id)) {
          if (b.view().anim === 'vault') vaulted = true;
          else if (vaulted && !landed) landed = { ...b.pos };
        }
    });
    expect(vaulted).toBe(true);
    expect(landed).not.toBeNull();
    expect(boxContains(w.king().courtyard, landed!)).toBe(true);
    expect(landed!.z < -10 || landed!.x < -10).toBe(true); // inside the south or west stretch
  });
});

describe('K8: bandits of his group outside the arena are not his', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('a stray in his group outside the palisade: moved to its own squad (one dev warning), never alerted by his fight, untouched by his reset', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stray = spawn(670, at(-26, 0, -26), Math.PI * 1.25, { groupId: CAMP.groupId }); // outside, facing away
    const w = setup([...ascentSpawns(), stray], at(0, 0, -8), ascentCampLevel(), 0);
    w.run(3, undefined, () => godMode(w));
    const k = w.king();
    expect(k.engaged).toBe(true);
    const s = w.bandits().find((b) => b.id === 670)!;
    expect(s.groupId).toBe(strayGroupOf(CAMP.groupId));
    expect(warn).toHaveBeenCalledTimes(1);
    // his henchmen are alerted and fighting; the stray is not pulled in
    expect(w.bandits().filter((b) => b.id !== 670 && b.alive()).every((b) => b.awareness() === 'alert')).toBe(true);
    expect(s.awareness()).toBe('unaware');
    const p0 = { ...s.pos };
    Object.assign(w.player.pos, at(0, 0, -60)); // leash → his reset
    w.run(2);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    expect(s.alive()).toBe(true);
    expect(distXZ(s.pos, p0)).toBeLessThan(0.5);
    expect(s.groupId).toBe(strayGroupOf(CAMP.groupId));
  });
});

describe('K8: the river bank (a 2.75 m drop, no wall)', () => {
  it(`his CHARGE at the bank stops at the lip and TEETERS ${KING_AI.ledgeTeeter} s (no wall stun, no wall contact), never over the edge`, () => {
    const w = setup([{ ...kingSpawn(), pos: at(5, 0, 6), yaw: Math.PI / 2 }], at(13.6, 0, 6), ascentCampLevel(), -Math.PI / 2, { henchmen: false });
    w.run(0.1);
    const k = w.king();
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    Object.assign(w.player.pos, at(13.6, 0, 9.5)); // out of the lane once he locks
    let charged = false;
    let minY = 0;
    let maxX = -Infinity;
    const states = new Set<string>();
    for (let i = 0; i < Math.round(3 / DT); i++) {
      w.step();
      godMode(w);
      if (k.currentState() === 'charge') charged = true;
      if (charged) states.add(k.currentState());
      minY = Math.min(minY, k.pos.y);
      maxX = Math.max(maxX, k.pos.x);
    }
    expect(charged).toBe(true);
    expect(minY).toBeGreaterThan(-0.05); // never down the bank
    expect(maxX).toBeLessThanOrEqual(ASCENT.bankX + 0.05);
    expect(maxX).toBeGreaterThan(ASCENT.bankX - K.radius - 1.0); // he did run to the lip
    expect(states.has('stun')).toBe(true); // the teeter (a short opening)
    expect(w.events('wallContact', (e) => e.id === k.id)).toHaveLength(0);
  });

  it('a henchman driven at the bank by a sprint slash stops at the lip (never over, never in the water)', () => {
    const w = setup([spawn(680, at(13.4, 0, 0), Math.PI / 2, { groupId: 68 })], at(11, 0, 0), ascentCampLevel(), Math.PI / 2);
    w.run(0.2);
    const b = w.bandits()[0];
    let minY = 0;
    for (let n = 0; n < 3; n++) {
      deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'sprintSlash', damage: 1, knockback: 14, heavy: true, from: at(b.pos.x - 1, 0, b.pos.z) }));
      w.run(1, undefined, () => (minY = Math.min(minY, b.pos.y)));
    }
    expect(minY).toBeGreaterThan(-0.05);
    expect(b.pos.x).toBeLessThanOrEqual(ASCENT.bankX + 0.05);
  });
});
