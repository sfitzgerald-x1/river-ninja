// K2 — the Sol review of THE BANDIT KING at 0282290: a regression per item, each on the reviewer's repro.
//   B1 a perched target (the watch platform) no longer disables every attack: he throws from a clear lane (and leaps up)
//   B2 a cleaver from an abandoned fight never lands after the reset (cut on disengage / defeat; cooldown reset)
//   B3 a wave's vault is swept in full (an awning over the north landing), the player is never landed in, the walk-in
//   S1 every crossed threshold in order (one hit 420 → 110: phase 2 then 3, both waves, the second waveGap s later)
//   S2 the squad's contact gate      S3 the enraged chain waits for its pause      S4 gone henchmen leave sim + squad
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Action, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, boxContains, distXZ, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { CAMP, campLevel, kingSpawn, PLATFORM } from './arena';
import { aimedAt } from './botkit';
import { CONTACT_SPACING, contactAllowed, noteContact } from './common';
import { KING_AI, KING_TEST } from './king';
import { at, flatLevel, setup, setupReal, type World } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;
const KSPAWN = (x: number, z: number, yaw: number) => ({ id: 900, kind: 'shogun' as const, boss: 'banditKing' as const, pos: at(x, 0, z), yaw, groupId: 9 });
const chestOf = (p: { pos: Vec3 }) => ({ x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z });
/** Keep a stub player from dying (a dead player resets the arena). */
const godMode = (w: World) => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);

describe('K2 B1: a PERCHED target — the height rule bars ground attacks only', () => {
  it('the reviewer repro (the platform moved mid-yard in K3: the same spot on its deck — 0.2 m in from its west edge): a real player on the watch platform throwing shurikens without moving draws a tell within 3 s, a cleaver at least every 4 s while he is below, and takes hits', () => {
    const w = setupReal([kingSpawn()], at(PLATFORM.min.x + 0.2, PLATFORM.top + 0.001, PLATFORM.min.z + 1.0), campLevel(), Math.PI);
    w.run(0.2);
    const k = w.king();
    const p = w.player;
    const t0 = w.sim.time;
    let n = 0;
    const samples: { t: number; below: boolean; perched: boolean; engaged: boolean }[] = [];
    w.run(16, () => {
      n++;
      samples.push({ t: w.sim.time, below: k.pos.y < 1, perched: p.pos.y > 2, engaged: k.engaged });
      return n % 24 === 0 ? aimedAt(p, k, [], ['throw']) : aimedAt(p, k, []);
    });
    const tells = w.events('enemyTelegraph', (e) => e.enemyId === k.id);
    expect(tells.length).toBeGreaterThan(0);
    expect(tells[0].time - t0).toBeLessThanOrEqual(3);
    // while he is below the perched player, a cleaver or the leap up is never more than 4 s away
    let lastTell = tells[0].time;
    let worst = 0;
    for (const s of samples) {
      const prev = tells.filter((e) => e.time <= s.t).at(-1);
      if (prev) lastTell = prev.time;
      if (s.below && s.perched && s.engaged && s.t > tells[0].time) worst = Math.max(worst, s.t - lastTell);
    }
    expect(worst).toBeLessThanOrEqual(4);
    const cleavers = w.events('throw', (e) => e.ownerId === k.id);
    expect(cleavers.length).toBeGreaterThan(0);
    for (const c of cleavers) expect(c.p.kind).toBe('cleaver');
    expect(w.events('hit', (e) => e.targetId === p.id).length).toBeGreaterThan(0);
  }, 120000);

  it('every cleaver he throws at the perch has a clear line from its release point (nothing thrown through the platform)', () => {
    // the player deep in the back corner of the platform: from most of the yard the stack itself hides his chest
    const w = setup([kingSpawn()], at(PLATFORM.max.x - 0.3, PLATFORM.top + 0.001, PLATFORM.min.z + 0.3), campLevel(), Math.PI);
    w.run(0.2);
    const k = w.king();
    const bad: string[] = [];
    w.sim.events.on('throw', (e) => {
      if (e.ownerId !== k.id) return;
      if (!w.sim.physics.lineOfSight(e.pos, chestOf(w.player))) bad.push(`${w.sim.time.toFixed(2)}`);
    });
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'shuriken', damage: 1, knockback: 0 })); // he knows where it came from
    w.run(14);
    expect(bad).toEqual([]);
    expect(w.events('enemyTelegraph', (e) => e.enemyId === k.id).length).toBeGreaterThan(0);
  }, 120000);

  it('every second attack at the perch is a LEAP onto it when its top has room: he lands ON the platform (validated footprint), with the ring', () => {
    const w = setup([kingSpawn()], at((PLATFORM.min.x + PLATFORM.max.x) / 2, PLATFORM.top + 0.001, (PLATFORM.min.z + PLATFORM.max.z) / 2), campLevel(), Math.PI, { henchmen: false });
    w.run(0.2);
    const k = w.king();
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'shuriken', damage: 1, knockback: 0 }));
    let up = false;
    w.run(16, emptyInput(), () => {
      if (k.pos.y > 2.9 && k.currentState() !== 'leap') up = true;
    });
    const ring = w.events('dropStart', (e) => e.ownerId === k.id && (e.to as Vec3).y > 2.9);
    expect(ring.length).toBeGreaterThan(0);
    expect(up).toBe(true);
    // the cleaver came first (every SECOND one is the leap)
    expect(w.events('throw', (e) => e.ownerId === k.id)[0].time).toBeLessThan(ring[0].time);
  }, 120000);
});

describe('K2 B2: nothing of an abandoned fight lands after the reset', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('the reviewer repro: a throw forced from 12 m, a leash for one tick after the release, back into the old lane — bossDisengaged, HP reset, and the cleaver takes no pip', () => {
    const w = setupReal([KSPAWN(0, 12, Math.PI)], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    k.debugSetHpFrac(0.7);
    w.step();
    expect(k.debugStartAttack('throw', w.ctx())).toBe(true);
    let guard = 0;
    while (w.events('throw', (e) => e.ownerId === k.id).length === 0 && guard++ < 200) w.step();
    expect(w.events('throw', (e) => e.ownerId === k.id)).toHaveLength(1);
    const lane = { ...w.player.pos };
    Object.assign(w.player.pos, at(0, 0, -40)); // beyond the leash
    w.step();
    expect(w.events('bossDisengaged')).toHaveLength(1);
    expect(k.hp()).toBe(K.hp);
    // the throw cooldown went with the reset, and his echoes left the squad
    expect(k.debugInfo().throwReadyIn).toBeLessThanOrEqual(0);
    expect([...squadFor(w.sim.physics, k.groupId).members.keys()].filter((id) => id < 0)).toHaveLength(0);
    Object.assign(w.player.pos, lane); // back into the old lane
    const before = w.events('hit', (e) => e.targetId === w.player.id).length;
    w.run(1.5);
    expect(w.events('hit', (e) => e.targetId === w.player.id).length).toBe(before);
    expect(w.sim.projectiles.filter((pr) => pr.alive() && pr.view().kind === 'cleaver' && distXZ(pr.view().pos, w.player.pos) < 13)).toHaveLength(0);
  });

  it('the same on DEFEAT: a cleaver in flight when the King dies vanishes', () => {
    const w = setupReal([KSPAWN(0, 12, Math.PI)], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('throw', w.ctx())).toBe(true);
    let guard = 0;
    while (w.events('throw', (e) => e.ownerId === k.id).length === 0 && guard++ < 200) w.step();
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 99999, knockback: 1 }));
    w.step();
    expect([...squadFor(w.sim.physics, k.groupId).members.keys()].filter((id) => id < 0)).toHaveLength(0);
    w.run(1.5);
    expect(w.events('bossDefeated')).toHaveLength(1);
    expect(w.events('hit', (e) => e.targetId === w.player.id)).toHaveLength(0);
  });
});

/** The reviewer's awning: y 2.7–4.35 over the whole north wall-top entrance's landings (incl. (3.2, 0, 12.65)). */
const awning = (): Solid => ({ id: 77_001, box: box3(1.5, 2.7, 11.6, 8.5, 4.35, 14.4), material: 'wood', tag: 'awning' });

describe('K2 B3: a wave vault is swept in full before an entry is admitted', () => {
  it('the reviewer repro: an awning over the north landing — no vaulter ever overlaps it (per-tick body check incl. vaulting bodies); they land elsewhere', () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel({ extraSolids: [awning()] }), 0);
    w.run(0.5);
    const k = w.king();
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.3); // both thresholds: 1 + 2 owed
    const seen = new Map<number, ReturnType<typeof w.bandits>[number]>();
    // the per-tick check throws on any overlap (vaulting bodies included)
    w.run(KING_AI.waveGap + 2, emptyInput(), () => {
      for (const b of w.bandits()) if (!before.has(b.id)) seen.set(b.id, b);
    });
    const fresh = [...seen.values()];
    expect(fresh.length).toBeGreaterThan(0);
    for (const b of fresh) {
      expect(boxContains(k.courtyard, b.pos)).toBe(true);
      expect(boxContains(awning().box, { x: b.postOf().x, y: 3, z: b.postOf().z })).toBe(false);
    }
  });

  it('a PLAYER standing on the landing is never landed in: the entry is skipped (or the landing slides off him)', () => {
    // block every vault entry but the north one, and stand the player on its best landing
    const blocks: Solid[] = [
      { id: 77_010, box: box3(-14.4, 2.7, -4.5, -11, 4.35, 4.5), material: 'wood', tag: 'awning' },
      { id: 77_011, box: box3(11, 2.7, -8.5, 14.4, 4.35, -3.5), material: 'wood', tag: 'awning' },
    ];
    const w = setup([kingSpawn()], at(3.2, 0, 12.65), campLevel({ extraSolids: blocks }), Math.PI);
    w.run(0.5);
    const k = w.king();
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.6);
    let minD = Infinity;
    let landed = 0;
    const was = new Map<number, string>();
    w.run(4, emptyInput(), () => {
      godMode(w);
      for (const b of w.bandits()) {
        if (before.has(b.id) || !b.alive()) continue;
        const anim = b.view().anim;
        // the vault and its landing frame (the first frame out of it)
        if (anim === 'vault' || was.get(b.id) === 'vault') {
          minD = Math.min(minD, distXZ(b.pos, w.player.pos));
          if (anim !== 'vault') landed++;
        }
        was.set(b.id, anim);
      }
    });
    expect(landed).toBeGreaterThan(0);
    // never inside him: the bodies' radii apart (or more) for the whole vault and its landing frame
    expect(minD).toBeGreaterThanOrEqual(0.35 + 0.35 - 1e-6);
  });

  it('K8: a GROUND-LEVEL entrance is a RUN-IN — the reinforcement appears just outside the courtyard edge and runs in, alerted (never dropping from the air); a closed gate is no way in (the wave waits)', () => {
    const blocks = (): Solid[] => [
      awning(),
      { id: 77_010, box: box3(-14.4, 2.7, -4.5, -11, 4.35, 4.5), material: 'wood', tag: 'awning' },
      { id: 77_011, box: box3(11, 2.7, -8.5, 14.4, 4.35, -3.5), material: 'wood', tag: 'awning' },
    ];
    const wave = (gateless: boolean) => {
      const lvl = campLevel({ extraSolids: blocks() });
      if (gateless) lvl.forts[0].gate = undefined; // a camp whose gate never shuts
      const w = setup([kingSpawn()], at(-4, 0, 2), lvl, 0); // clear of the mid-yard platform
      w.run(0.5);
      const before = new Set(w.bandits().map((b) => b.id));
      w.king().debugSetHpFrac(0.6);
      const firstAt = new Map<number, Vec3>(); // where each one APPEARED
      let maxY = 0;
      w.run(3, emptyInput(), () => {
        for (const b of w.bandits())
          if (!before.has(b.id)) {
            if (!firstAt.has(b.id)) firstAt.set(b.id, { ...b.pos });
            maxY = Math.max(maxY, b.pos.y);
          }
      });
      return { w, fresh: w.bandits().filter((b) => !before.has(b.id)), firstAt, maxY };
    };
    const shut = wave(false);
    expect(shut.w.gates.isClosed(CAMP.fortId)).toBe(true);
    expect(shut.fresh).toHaveLength(0);
    const open = wave(true);
    expect(open.fresh).toHaveLength(K.henchmen.waveSizes[0]);
    const b = open.fresh[0];
    const at0 = open.firstAt.get(b.id)!;
    expect(at0.z).toBeLessThan(-CAMP.inner); // outside the courtyard, beyond the gate
    expect(open.maxY).toBeLessThan(0.6); // on foot, never in the air
    expect(b.awareness()).toBe('alert');
    expect(b.pos.z).toBeGreaterThan(at0.z + 1); // running in
  });
});

describe('K2 S1: every crossed threshold, in order', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it(`one hit 420 → 110 HP: bossPhase 2 then 3; wave 1 (${K.henchmen.waveSizes[0]}) now and wave 2 ${KING_AI.waveGap} s later; never more than ${K.henchmen.maxAlive} alive`, () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    const k = w.king();
    const ids0 = new Set(w.bandits().map((b) => b.id));
    // two henchmen down first, so the second wave has room
    for (const b of w.bandits().slice(0, 2)) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 999, knockback: 1 }));
    k.debugSetHpFrac(110 / K.hp); // one blow 420 → 110: both thresholds in one update
    expect(k.hp()).toBeCloseTo(110, 6);
    const t0 = w.sim.time;
    w.step();
    expect(w.events('bossPhase').map((e) => e.p.phase)).toEqual([2, 3]);
    const arrivals: number[] = [];
    let maxAlive = 0;
    w.run(KING_AI.waveGap + 1, emptyInput(), () => {
      godMode(w); // the fight must not end (a dead stub player would reset the arena)
      for (const b of w.bandits()) if (!ids0.has(b.id) && !arrivals.includes(b.id)) arrivals.push(b.id);
      maxAlive = Math.max(maxAlive, w.bandits().filter((b) => b.alive()).length);
    });
    const firsts = w.events('jump', (e) => !ids0.has(e.id as number) && e.id !== k.id).map((e) => e.time - t0);
    expect(arrivals.length).toBe(K.henchmen.waveSizes[0] + Math.min(K.henchmen.waveSizes[1], K.henchmen.maxAlive - 1 - K.henchmen.waveSizes[0]));
    expect(firsts[0]).toBeLessThan(0.1);
    expect(firsts.at(-1)!).toBeGreaterThanOrEqual(KING_AI.waveGap - 1e-6);
    expect(maxAlive).toBeLessThanOrEqual(K.henchmen.maxAlive);
  });

  it('no bossPhase after bossDisengaged: a threshold crossed on the tick he leashes is dropped with the fight', () => {
    const w = setup([KSPAWN(0, 8, Math.PI)], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.3);
    const k = w.king();
    expect(k.engaged).toBe(true);
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'drop', damage: K.hp * 0.8, poiseDamage: 0, knockback: 0 }));
    Object.assign(w.player.pos, at(0, 0, -60));
    w.run(1);
    const dis = w.events('bossDisengaged');
    expect(dis).toHaveLength(1);
    expect(w.events('bossPhase').filter((e) => e.time >= dis[0].time)).toHaveLength(0);
  });
});

describe('K2 S2: the squad contact gate', () => {
  it(`a squad-mate's strike reaching the player within ${CONTACT_SPACING} s of another's is withheld; the same striker, or ≥ ${CONTACT_SPACING} s later, is not`, () => {
    const w = setup([], at(0, 0, 0));
    const sq = squadFor(w.sim.physics, 4242);
    noteContact(sq, 1, 10);
    expect(contactAllowed(sq, 2, 10 + 0.168)).toBe(false); // the reviewer's late contact: 168 ms
    expect(contactAllowed(sq, 1, 10 + 0.1)).toBe(true); // its own multi-hit (a flurry's swings are 0.35 s apart anyway)
    expect(contactAllowed(sq, 2, 10 + CONTACT_SPACING)).toBe(true);
  });

  it('over a full fight with henchmen, no two strikes of the encounter land on the player within 0.25 s', () => {
    const w = setupReal([kingSpawn()], at(0, 0, -6), campLevel(), 0);
    const hits: number[] = [];
    w.sim.events.on('hit', (e) => {
      if (e.targetId === w.player.id) hits.push(w.sim.time);
    });
    w.run(25, (t) => scriptedInput([Math.floor(t / 1.5) % 2 ? 'left' : 'right'] as Action[], [], [], 0));
    for (let i = 1; i < hits.length; i++) expect(hits[i] - hits[i - 1]).toBeGreaterThanOrEqual(0.25 - 1e-6);
  }, 120000);
});

describe('K2 S3: the enraged chain waits for its pause', () => {
  it(`the second charge's tell starts no sooner than ${KING_AI.chargeChainPause} s after the first charge ends`, () => {
    const w = setup([KSPAWN(0, 12, Math.PI)], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    k.debugSetHpFrac(0.3);
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    let n = 0;
    while (k.currentState() !== 'charge' && n++ < 600) w.step();
    w.player.pos.x += 4; // out of the lane
    n = 0;
    while (k.currentState() === 'charge' && n++ < 600) w.step();
    const end = w.sim.time;
    w.run(2);
    const rush = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'rush');
    expect(rush.length).toBeGreaterThanOrEqual(2);
    expect(rush[1].time - end).toBeGreaterThanOrEqual(KING_AI.chargeChainPause - DT - 1e-6);
  });
});

describe('K2 S4: gone henchmen leave the simulation and the squad', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it('after the King falls and his henchmen flee and leave, none of them is in sim.actors or Squad.members', () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(1);
    const k = w.king();
    const ids = w.bandits().map((b) => b.id);
    expect(ids.length).toBe(K.henchmen.start);
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 99999, knockback: 1 }));
    w.run(11);
    const left = w.sim.actors.filter((a) => ids.includes(a.id));
    expect(left).toHaveLength(0);
    const sq = squadFor(w.sim.physics, k.groupId);
    for (const id of ids) expect(sq.members.has(id)).toBe(false);
  }, 60000);

  it('a reset sends the extras away: they leave sim.actors (no actor is skipped or updated twice that tick)', () => {
    const w: World = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    const k = w.king();
    k.debugSetHpFrac(0.6);
    w.run(1);
    expect(w.bandits().filter((b) => b.alive()).length).toBe(K.henchmen.maxAlive);
    const extra = w.bandits().filter((b) => b.alive()).at(-1)!;
    Object.assign(w.player.pos, at(0, 0, -60));
    w.run(0.5);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    expect(w.sim.actors.includes(extra)).toBe(false);
    const live = w.bandits().filter((b) => b.alive());
    const counts = live.map((b) => b.updateCount);
    w.step();
    live.forEach((b, i) => expect(b.updateCount).toBe(counts[i] + 1));
  });
});
