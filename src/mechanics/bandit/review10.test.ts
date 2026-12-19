// K8a.2 — the review of K8a (a57f1b5): the ambush's rise is ONE counted transition and then normal perception (B1);
// discovery is decided for the whole group before anyone springs (B2); the King keeps the pressure on a target down the
// bank or beyond an open side (B3); the bank teeters at oblique angles (S1); a fort whose only entrance is its closed
// gate keeps a wave queued (S2).
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, forwardFromYaw } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import type { StealthProfile } from '../shared/perception';
import { CAMP, kingSpawn } from './arena';
import { ASCENT, ascentCampLevel } from './ascent';
import { KING_AI, KING_TEST } from './king';
import { at, setup, type World } from './kingkit';
import { ROAD, roadAmbushers, roadLevel } from './road';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;
const godMode = (w: World) => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);
const PHASED: StealthProfile = { sneaking: false, hidden: true, untargetable: true, noiseRadius: 0, phased: true };

describe('K8a.2 B1: the rise is one counted transition; then NORMAL perception (never the player\'s position for free)', () => {
  it('the reviewer repro at 20 trigger timings: a PHASED player behind solid cover enters the road trigger — the group springs (the trigger is positional), nobody acquires him', () => {
    const walls: Solid[] = [
      { id: 91_001, box: box3(-2.6, 0, -2, -2.1, 3.5, 14), material: 'wood', tag: 'cover' },
      { id: 91_002, box: box3(2.1, 0, -2, 2.6, 3.5, 14), material: 'wood', tag: 'cover' },
    ];
    let sprung = 0;
    let acquired = 0;
    for (let k = 0; k < 20; k++) {
      const lvl = roadLevel();
      lvl.solids.push(...walls);
      const w = setup(roadAmbushers(2), at(0, 0, -12), lvl, 0);
      (w.player as unknown as { stealth(): StealthProfile }).stealth = () => PHASED;
      for (let i = 0; i < 61 + k; i++) w.step();
      Object.assign(w.player.pos, at(0, 0, ROAD.trigger.z)); // on the road point, walled off from both
      const bs = w.bandits();
      for (let i = 0; i < Math.round(3 / DT); i++) {
        w.step();
        godMode(w);
        if (bs.some((b) => b.awareness() === 'alert')) acquired++;
      }
      if (bs.every((b) => !b.isLurking())) sprung++;
      if (k === 0) for (const b of bs) expect(b.awareness()).toBe('suspicious'); // investigating the road point
    }
    console.log(`[k8a.2] phased player walled off: sprung ${sprung} / 20, frames with an alert ambusher ${acquired}`);
    expect(sprung).toBe(20);
    expect(acquired).toBe(0);
  }, 60_000);

  it('a VISIBLE player inside the trigger is engaged at the end of the rise (alert, ≥ 0.6 s after the ambush event)', () => {
    const w = setup(roadAmbushers(2), at(0, 0, -12), roadLevel(), 0);
    w.run(0.5);
    Object.assign(w.player.pos, at(0, 0, ROAD.trigger.z));
    const t0 = w.sim.time;
    let alertAt = Infinity;
    for (let i = 0; i < Math.round(2 / DT); i++) {
      w.step();
      godMode(w);
      if (alertAt === Infinity && w.bandits().every((b) => b.awareness() === 'alert')) alertAt = w.sim.time - t0;
    }
    expect(alertAt).toBeGreaterThanOrEqual(0.6 - 1e-6);
    expect(alertAt).toBeLessThan(1.0);
  });
});

describe('K8a.2 B2: discovery is decided for the whole group before any member springs', () => {
  const spawns = (): EnemySpawn[] => {
    const trig = { at: at(0, 0, 0), radius: 1 };
    return [
      { id: 930, kind: 'ninja', class: 'bandit', pos: at(0, 0, 1), yaw: Math.PI, groupId: 93, ambush: trig },
      { id: 931, kind: 'ninja', class: 'bandit', pos: at(6, 0, 1), yaw: -Math.PI / 2, groupId: 93, ambush: trig },
    ] as EnemySpawn[];
  };
  const outcome = (nearFirst: boolean) => {
    const w = setup(spawns(), at(0, 0, -6), roadLevel(), 0);
    w.run(0.3);
    const acts = w.sim.actors;
    const iNear = acts.findIndex((a) => a.id === 930);
    const iFar = acts.findIndex((a) => a.id === 931);
    if ((iNear < iFar) !== nearFirst) [acts[iNear], acts[iFar]] = [acts[iFar], acts[iNear]];
    Object.assign(w.player.pos, at(0, 0, -1.08));
    w.step();
    Object.assign(w.player.pos, at(0, 0, -0.98)); // inside the 1 m trigger AND within 2 m of the near ambusher
    w.step();
    const [near, far] = [930, 931].map((id) => w.bandits().find((b) => b.id === id)!);
    const before = { near: near.isLurking(), far: far.isLurking(), events: w.events('ambush' as never).length };
    // K8a.3 B1: then — still within 3 m — the player HITS the found one: it springs on its own, no second event, and
    // its hit reaction stands
    w.run(0.2, undefined, () => godMode(w));
    const hp0 = near.health.hp;
    deliverHit(w.ctx(), near, makeHit(w.player, near, { kind: 'swipe', damage: 1, knockback: 0 }));
    w.step();
    const afterHit = { near: near.isLurking(), aware: near.awareness(), damaged: near.health.hp < hp0, events: w.events('ambush' as never).length };
    w.run(1.0, undefined, () => godMode(w));
    return { ...before, afterHit, stillLurking: near.isLurking(), awareLater: near.awareness() };
  };
  it('both actor orders give the same outcome; the tie goes to discovery: the found one stays passive, its mate springs — and a later HIT on the found one springs it alone (K8a.3 B1)', () => {
    const a = outcome(true);
    const b = outcome(false);
    expect(a).toEqual(b);
    expect(a).toEqual({ near: true, far: false, events: 1, afterHit: { near: false, aware: 'alert', damaged: true, events: 1 }, stillLurking: false, awareLater: 'alert' });
  });
});

describe('K8a.2 B3: the King keeps the pressure on a target he cannot walk to', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  const pressure = (spot: { x: number; y: number; z: number }) => {
    const w = setup([kingSpawn()], at(4, 0, 4), ascentCampLevel(), 0, { henchmen: false });
    w.run(1.0); // engaged
    const k = w.king();
    expect(k.engaged).toBe(true);
    // the player RUNS there (6 m/s, in his view), as the reviewer's did — no teleport past his senses
    const from = { ...w.player.pos };
    const len = Math.hypot(spot.x - from.x, spot.z - from.z);
    const n = Math.ceil(len / 6 / DT);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      Object.assign(w.player.pos, { x: from.x + (spot.x - from.x) * f, y: f < 0.92 ? from.y : spot.y, z: from.z + (spot.z - from.z) * f });
      w.step();
      godMode(w);
    }
    const t0 = w.sim.time;
    w.run(12, undefined, () => {
      Object.assign(w.player.pos, spot);
      godMode(w);
    });
    const throws = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'throw').filter((e) => e.time >= t0).map((e) => e.time);
    // the chops he DECIDED on once the player was there (a tell begun before he left is the player's dodge, not a choice)
    const slams = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'slam').filter((e) => e.time >= t0).map((e) => e.time);
    const allRings = w.events('dropStart', (e) => e.ownerId === k.id);
    const rings = slams.map((t) => allRings.find((e) => e.time >= t)).filter((e) => !!e);
    const gaps = throws.slice(1).map((t, i) => t - throws[i]);
    return { w, k, throws, rings, gaps };
  };
  it('down the bank at (15.3, −2.75, 5): ≥ 3 throws in 12 s at a steady cadence, no chop whose ring cannot reach him', () => {
    const spot = at(15.3, -2.75, 5);
    const r = pressure(spot);
    console.log(`[k8a.2] down the bank: ${r.throws.length} throws, gaps ${r.gaps.map((g) => g.toFixed(2)).join(', ')} s, ${r.rings.length} chops (ring to target ${r.rings.map((e) => distXZ(e.p.to as never, spot).toFixed(2) + " m, dy " + ((e.p.to as { y: number }).y - spot.y).toFixed(2)).join("; ")})`);
    expect(r.throws.length).toBeGreaterThanOrEqual(3);
    for (const g of r.gaps) expect(g).toBeLessThanOrEqual(3.3);
    for (const e of r.rings) {
      expect(distXZ(e.p.to as never, spot)).toBeLessThanOrEqual(K.chop.radius);
      expect(Math.abs((e.p.to as { y: number }).y - spot.y)).toBeLessThanOrEqual(1.2);
    }
  });
  it('beyond the north opening at (0, 0, 20): ≥ 3 throws in 12 s, no out-of-range chop; and the leash still resets him beyond it', () => {
    const spot = at(0, 0, 20);
    const r = pressure(spot);
    console.log(`[k8a.2] beyond the north opening: ${r.throws.length} throws, gaps ${r.gaps.map((g) => g.toFixed(2)).join(', ')} s, ${r.rings.length} chops (ring to target ${r.rings.map((e) => distXZ(e.p.to as never, spot).toFixed(2) + " m, dy " + ((e.p.to as { y: number }).y - spot.y).toFixed(2)).join("; ")})`);
    expect(r.throws.length).toBeGreaterThanOrEqual(3);
    for (const g of r.gaps) expect(g).toBeLessThanOrEqual(3.3);
    for (const e of r.rings) {
      expect(distXZ(e.p.to as never, spot)).toBeLessThanOrEqual(K.chop.radius);
      expect(Math.abs((e.p.to as { y: number }).y - spot.y)).toBeLessThanOrEqual(1.2);
    }
    // beyond his leash: he disengages and resets
    r.w.run(6, undefined, () => Object.assign(r.w.player.pos, at(0, 0, CAMP.inner + K.leash + 4)));
    expect(r.w.events('bossDisengaged')).toHaveLength(1);
    expect(r.k.engaged).toBe(false);
    expect(r.k.health.hp).toBe(K.hp);
  });
});

describe('K8a.2 S1: the bank stops a charge at EVERY angle that reaches the lip', () => {
  for (const deg of [0, 15, 30, 45, 60, 75]) {
    it(`a charge meeting the bank ${deg}° off its normal stops at the lip and TEETERS (no wall stun), never over`, () => {
      const th = (deg * Math.PI) / 180;
      const yaw = Math.atan2(Math.cos(th), Math.sin(th)); // heading (cos θ, sin θ) in (x, z): yaw 0 faces +z
      const f = forwardFromYaw(yaw);
      const start = at(ASCENT.bankX - 1 - 9 * f.x, 0, -6);
      const w = setup([{ ...kingSpawn(), pos: start, yaw }], at(start.x + f.x * 7, 0, start.z + f.z * 7), ascentCampLevel(), yaw + Math.PI, { henchmen: false });
      w.run(0.1);
      const k = w.king();
      expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
      let charged = false;
      let maxX = -Infinity;
      let minY = 0;
      let stunT = 0;
      for (let i = 0; i < Math.round(2.6 / DT); i++) {
        if (charged) Object.assign(w.player.pos, at(-10, 0, -12)); // out of the lane once he locks
        w.step();
        godMode(w);
        if (k.currentState() === 'charge') charged = true;
        if (charged && k.currentState() === 'stun') stunT += DT;
        maxX = Math.max(maxX, k.pos.x);
        minY = Math.min(minY, k.pos.y);
      }
      expect(charged).toBe(true);
      expect(minY).toBeGreaterThan(-0.05);
      expect(maxX).toBeLessThanOrEqual(ASCENT.bankX + 0.05);
      expect(stunT).toBeGreaterThan(KING_AI.ledgeTeeter - 0.1); // the teeter …
      expect(stunT).toBeLessThan(K.charge.wallStun - 0.1); // … not the wall stun
      expect(w.events('wallContact', (e) => e.id === k.id)).toHaveLength(0);
    });
  }
});

describe('K8a.2 S2: a fort whose only authored entrance is its closed gate', () => {
  it('the wave stays QUEUED — no vaulter at an unmarked corner', () => {
    const lvl = ascentCampLevel();
    const fort = lvl.forts[0];
    fort.entrances = [fort.gate!];
    const w = setup([kingSpawn()], at(4, 0, 4), lvl, 0);
    w.run(1.0);
    expect(w.gates.isClosed(CAMP.fortId)).toBe(true);
    const k = w.king();
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.6);
    w.run(8, undefined, () => godMode(w));
    expect(w.bandits().filter((b) => !before.has(b.id))).toHaveLength(0);
    expect((k as unknown as { waveQueue: number[] }).waveQueue.length).toBeGreaterThan(0); // still owed
  });
});

describe('K8a.3: the rise and stale information', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('SHOULD: in a visible three-bandit trigger every member ends its rise on the SAME tick, 0.600 s after the ambush event (none one tick early)', () => {
    const w = setup(roadAmbushers(3), at(0, 0, -12), roadLevel(), 0);
    w.run(0.5);
    Object.assign(w.player.pos, at(0, 0, ROAD.trigger.z));
    const bs = w.bandits();
    const alertAt = new Map<number, number>();
    for (let i = 0; i < Math.round(1.5 / DT); i++) {
      const tick = w.sim.time; // the step's own sim time (events carry it)
      w.step();
      godMode(w);
      for (const b of bs) if (!alertAt.has(b.id) && b.awareness() === 'alert') alertAt.set(b.id, tick);
    }
    const ev = w.events('ambush' as never);
    expect(ev).toHaveLength(1);
    const t0 = ev[0].time;
    const ts = bs.map((b) => alertAt.get(b.id)! - t0);
    console.log(`[k8a.3] rise ends ${ts.map((t) => t.toFixed(3)).join(', ')} s after the event`);
    const earliest = Math.min(...ts);
    expect(earliest).toBeGreaterThanOrEqual(0.6 - 1e-6);
    expect(earliest).toBeLessThan(0.6 + DT / 2);
    for (const t of ts) expect(t).toBeCloseTo(earliest, 6);
  });

  it('B2: a perch leap is never decided on stale information — the player leaves the deck unseen (quiet, hidden): no slam onto the empty deck; lost, he flurries once at the last known spot and holds the centre', () => {
    const w = setup([kingSpawn()], at(1.2, ASCENT.deck.top + 0.001, -1.2), ascentCampLevel(), 0, { henchmen: false });
    const k = w.king();
    // wait for his first cleaver at the perched player
    let thrown = false;
    for (let i = 0; i < Math.round(8 / DT) && !thrown; i++) {
      w.step();
      godMode(w);
      thrown = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'throw').length > 0;
    }
    expect(thrown).toBe(true);
    (w.player as unknown as { stealth(): StealthProfile }).stealth = () => ({ sneaking: true, hidden: true, noiseRadius: 0 });
    const moved = w.sim.time;
    let held = false;
    w.run(8, undefined, () => {
      Object.assign(w.player.pos, at(-6, 0, 10));
      godMode(w);
      if (k.currentState() === 'hold') held = true;
    });
    const deckSlams = w.events('dropStart', (e) => e.ownerId === k.id).filter((e) => e.time > moved && (e.p.to as { y: number }).y > 2);
    const slamTells = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'slam').filter((e) => e.time > moved + 0.05);
    console.log(`[k8a.3] after the unseen move: ${slamTells.length} slam tells, ${deckSlams.length} landings on the deck, held the centre: ${held}`);
    expect(deckSlams).toHaveLength(0);
    expect(slamTells).toHaveLength(0);
    expect(held).toBe(true);
  });
});
