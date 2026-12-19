// K3 — the re-review of K2 (396086c): a regression per item on the reviewer's repro.
//   BLOCKER a mid-vault retarget sweeps the REMAINING arc from the current pose and checks the touchdown; with no safe
//           landing the vault is called off (the bandit leaves; the King owes the arrival again)
//   S1 the contact gate covers cleavers    S2 wave timers reset with the fight    S3 a gone bandit is fully inert
//   S4 the arena perimeter is a SOFT line (plan §11.2a): leaving disengages and resets him; the perch stands mid-yard
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Action, InputState, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, boxContains, boxesOverlap, distXZ, Rng, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { hostileTo, targetsInWedge, facingWedge } from '../shared/hitbox';
import { BANDIT_KING } from '../shared/tuning';
import { CAMP, campLevel, kingSpawn, PLATFORM } from './arena';
import type { BanditActor } from './bandit';
import { contactAllowed, noteContact } from './common';
import { KING_AI, KING_TEST } from './king';
import { at, flatLevel, setup, setupReal, spawn, zone, type World } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;
const godMode = (w: World) => ((w.player as unknown as { health: { invuln: number } }).health.invuln = 1);
const KSPAWN = (x: number, z: number, yaw: number) => ({ id: 900, kind: 'shogun' as const, boss: 'banditKing' as const, pos: at(x, 0, z), yaw, groupId: 9 });

/** A bandit vaulting from `land` + 2.6 m to `land` (the King's wave hop), in world `w`. */
function startVault(w: World, b: BanditActor, land: Vec3): void {
  b.vaultIn(w.ctx(), at(land.x, land.y + KING_AI.vaultHeight, land.z), land, KING_AI.vaultTime, w.player.pos);
}

describe('K3 BLOCKER: retargeting a vault sweeps the remaining arc and checks the touchdown — or calls the vault off', () => {
  it("the reviewer repro: an awning beside the north landing (x ±0.6, y 2.05–4.65, z 13.06–14.5); the player steps onto the landing after the hop began — the bandit never overlaps the awning (per-tick body check) and never lands in him", () => {
    const land = at(3.2, 0, 12.65); // the camp's north vault landing
    const awning: Solid = { id: 78_001, box: box3(land.x - 0.6, 2.05, 13.06, land.x + 0.6, 4.65, 14.5), material: 'wood', tag: 'awning' };
    const w = setup([spawn(501, at(3.2, 0, 4), 0, { groupId: 51 })], at(3.2, 0, 9), campLevel({ extraSolids: [awning] }), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    startVault(w, b, land);
    w.step();
    Object.assign(w.player.pos, land); // onto the landing, after the hop began
    let inHim = 0;
    let wasVault = true;
    for (let i = 0; i < Math.ceil(1.5 / DT); i++) {
      godMode(w);
      w.step(); // throws on any overlap with geometry / a hazard, vaulting bodies included
      const v = b.view().anim;
      // the vault and its landing frame: never inside the player's body
      if (b.alive() && (v === 'vault' || wasVault) && boxesOverlap(b.bounds(), w.player.bounds())) inHim++;
      wasVault = v === 'vault';
    }
    expect(inHim).toBe(0);
    expect(b.isGone() || b.wasVaultAborted() || b.view().anim !== 'vault').toBe(true);
    if (b.alive()) expect(boxContains(awning.box, { x: b.pos.x, y: 3, z: b.pos.z })).toBe(false);
  });

  it('a dry pad surrounded by deep water, the player standing on it: no legal alternate → the vault is CALLED OFF (it leaves; never lands on him, never in the water)', () => {
    const pad = at(0, 0, 0);
    const water = [
      zone('deepWater', box3(-6, -3, -6, -0.6, 0.3, 6)),
      zone('deepWater', box3(0.6, -3, -6, 6, 0.3, 6)),
      zone('deepWater', box3(-0.6, -3, -6, 0.6, 0.3, -0.6)),
      zone('deepWater', box3(-0.6, -3, 0.6, 0.6, 0.3, 6)),
    ];
    const w = setup([spawn(502, at(0, 0, -12), 0, { groupId: 52 })], at(0, 0, 3), flatLevel([], water), 0);
    w.run(0.05);
    const b = w.bandits()[0];
    startVault(w, b, pad);
    w.step();
    Object.assign(w.player.pos, pad);
    const lands: number[] = [];
    w.sim.events.on('land', (e) => {
      if (e.id === b.id) lands.push(w.sim.time);
    });
    w.run(1.5, emptyInput(), () => godMode(w));
    expect(lands).toHaveLength(0);
    expect(b.isGone()).toBe(true);
    expect(b.wasVaultAborted()).toBe(true);
    expect(w.events('hit', (e) => e.targetId === w.player.id)).toHaveLength(0);
  });

  it('a called-off arrival is owed again: the King requeues it and it comes with the next attempt', () => {
    const w = setup([kingSpawn()], at(0, 0, -10), campLevel(), 0);
    w.run(0.5);
    const k = w.king();
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.6);
    w.step();
    const vaulter = w.bandits().find((b) => !before.has(b.id))!;
    expect(vaulter.view().anim).toBe('vault');
    (vaulter as unknown as { abortVault(): void }).abortVault();
    const seen = new Set<number>();
    w.run(KING_AI.waveRetry + 1, emptyInput(), () => {
      godMode(w);
      for (const b of w.bandits()) if (!before.has(b.id) && b !== vaulter) seen.add(b.id);
    });
    expect(seen.size).toBe(K.henchmen.waveSizes[0]);
  });
});

describe('K3 S1: the contact gate covers CLEAVERS', () => {
  function cleaverDuel() {
    const w = setupReal([KSPAWN(0, 12, Math.PI)], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('throw', w.ctx())).toBe(true);
    let n = 0;
    while (!w.sim.projectiles.some((p) => p.alive() && p.view().kind === 'cleaver') && n++ < 200) w.step();
    const cl = w.sim.projectiles.find((p) => p.alive() && p.view().kind === 'cleaver')!;
    expect(cl).toBeTruthy();
    return { w, k, cl };
  }

  it("the reviewer repro: a squad-mate's contact registered while the cleaver is 1.73 m out → the cleaver is WITHHELD: it passes through him harmlessly", () => {
    const { w, k, cl } = cleaverDuel();
    const sq = squadFor(w.sim.physics, k.groupId);
    let n = 0;
    while (cl.alive() && distXZ(cl.view().pos, w.player.pos) > 1.73 && n++ < 200) w.step();
    noteContact(sq, 4321, w.sim.time); // a grunt's blow lands now
    w.run(0.5);
    expect(w.events('hit', (e) => e.targetId === w.player.id && e.attackerId === k.id)).toHaveLength(0);
    expect(w.events('projectileImpact', (e) => e.projectileId === cl.id && e.onEntity === true)).toHaveLength(0);
  });

  it('a cleaver that lands RECORDS its contact: a grunt blow 50 ms later is withheld', () => {
    const { w, k } = cleaverDuel();
    const sq = squadFor(w.sim.physics, k.groupId);
    let n = 0;
    while (w.events('hit', (e) => e.targetId === w.player.id && e.attackerId === k.id).length === 0 && n++ < 200) w.step();
    const hit = w.events('hit', (e) => e.targetId === w.player.id && e.attackerId === k.id)[0];
    expect(hit).toBeTruthy();
    expect(contactAllowed(sq, 4321, hit.time + 0.05)).toBe(false);
    expect(contactAllowed(sq, 4321, hit.time + 0.25)).toBe(true);
  });
});

describe('K3 S2: wave timers reset with the fight', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it(`a wave owed by a double crossing (the second ${KING_AI.waveGap} s after the first) is dropped by a disengage: in the next fight a crossing brings its wave at once, no stale gap`, () => {
    const w = setup([kingSpawn()], at(-4, 0, 2), campLevel(), 0); // clear of the mid-yard platform
    w.run(0.5);
    const k = w.king();
    for (const b of w.bandits().slice(0, 2)) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 999, knockback: 1 }));
    k.debugSetHpFrac(0.3); // both thresholds: wave 1 now, wave 2 owed waveGap s later
    w.run(1, emptyInput(), () => godMode(w));
    Object.assign(w.player.pos, at(0, 0, -60)); // leash: the fight is abandoned with wave 2 still owed
    w.run(0.3);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    w.run(KING_AI.waveGap + 1); // the owed wave never comes to an empty arena
    Object.assign(w.player.pos, at(-4, 0, 2));
    w.run(1, emptyInput(), () => godMode(w)); // re-engaged
    expect(k.engaged).toBe(true);
    // the stale double-crossing never shows up: the next crossing brings its own wave at once
    for (const b of w.bandits().filter((x) => x.alive()).slice(0, 1)) deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 999, knockback: 1 }));
    const before = new Set(w.bandits().map((b) => b.id));
    k.debugSetHpFrac(0.6);
    const t0 = w.sim.time;
    let first = Infinity;
    w.run(1, emptyInput(), () => {
      godMode(w);
      if (first === Infinity && w.bandits().some((b) => !before.has(b.id))) first = w.sim.time - t0;
    });
    expect(first).toBeLessThan(0.2);
  });
});

describe('K3 S3 / K5: a gone bandit leaves the simulation; a killed one stays a corpse', () => {
  it('a gone bandit BEFORE the King in sim.actors: gone() → true, the Sim removes it after the actor loop, it is out of the squad, inert, with no bounds anywhere a blow or a body can reach', () => {
    const w = setup([spawn(503, at(-3, 0, 3), 0, { groupId: CAMP.groupId }), kingSpawn()], at(0, 0, -20), campLevel(), 0);
    w.run(0.3);
    const b = w.bandits().find((x) => x.id === 503)!;
    const k = w.king();
    expect(w.sim.actors.indexOf(b)).toBeLessThan(w.sim.actors.indexOf(k));
    const n = w.sim.actors.length;
    b.despawn();
    expect(b.gone()).toBe(true);
    w.step();
    expect(w.sim.actors.includes(b)).toBe(false);
    expect(w.sim.actors).toHaveLength(n - 1);
    expect(w.sim.actors.includes(k)).toBe(true);
    const c0 = b.updateCount;
    w.run(1);
    expect(b.updateCount).toBe(c0); // never updated again
    expect(b.alive()).toBe(false);
    expect(b.view().presence).toBe(0);
    expect(b.bounds().max.y).toBeLessThan(-1e5);
    expect(squadFor(w.sim.physics, CAMP.groupId).members.has(b.id)).toBe(false);
    const wedge = facingWedge({ x: b.pos.x, y: 1, z: b.pos.z - 1 }, 0, 3, 360, 0);
    expect(targetsInWedge(w.ctx(), { ...wedge, yMin: -1, yMax: 3 }, hostileTo('player')).some((t) => t.id === b.id)).toBe(false);
    expect(deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 1 })).applied).toBe(false);
  });

  it('a KILLED bandit is not gone: its corpse stays in the simulation (gone() false)', () => {
    const w = setup([spawn(504, at(-3, 0, 3), 0, { groupId: 71 })], at(0, 0, -20), flatLevel(), 0);
    w.run(0.2);
    const b = w.bandits()[0];
    deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 999, knockback: 1 }));
    w.run(2);
    expect(b.alive()).toBe(false);
    expect(b.gone()).toBe(false);
    expect(w.sim.actors.includes(b)).toBe(true);
  });
});

describe('K3 S4 (plan §11.2a): the arena perimeter is a SOFT line — leaving it disengages and resets the King', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  const outside = (p: Vec3) => Math.abs(p.x) > CAMP.inner + 0.05 || Math.abs(p.z) > CAMP.inner + 0.05;
  /** Run `input` from the deck until the body first stands on the YARD floor (a launch from the deck is over) or `max` s. */
  function fromDeck(start: Vec3, input: (i: number) => InputState, max = 4): { escaped: boolean; topY: number } {
    const w = setupReal([], start, campLevel(), 0, { check: false });
    let topY = 0;
    for (let i = 0; i < Math.round(max / DT); i++) {
      w.step(input(i));
      const p = w.player.pos;
      topY = Math.max(topY, p.y);
      if (outside(p)) return { escaped: true, topY }; // over / onto the palisade
      if (i > 3 && p.y < 0.05 && w.player.view().grounded) break;
    }
    return { escaped: false, topY };
  }

  it('the watch platform (his perch) stands mid-yard, ≥ 12 m inside the palisade, its deck ≥ 2 × 2 m (room for him to land on it), ≥ 1.2 m up', () => {
    expect(CAMP.inner - Math.max(Math.abs(PLATFORM.min.x), Math.abs(PLATFORM.max.x))).toBeGreaterThanOrEqual(12);
    expect(CAMP.inner - Math.max(Math.abs(PLATFORM.min.z), Math.abs(PLATFORM.max.z))).toBeGreaterThanOrEqual(12);
    expect(PLATFORM.max.x - PLATFORM.min.x).toBeGreaterThanOrEqual(2);
    expect(PLATFORM.max.z - PLATFORM.min.z).toBeGreaterThanOrEqual(2);
    expect(PLATFORM.top).toBeGreaterThan(KING_AI.perchDy);
    expect(campLevel().solids.filter((s) => s.tag === 'platform')).toHaveLength(1);
  });

  it('leaving the camp is allowed: a player who goes over the palisade beyond his leash → bossDisengaged and a FULL reset (420 HP, henchmen back to three, no cleaver left in flight)', () => {
    const w = setupReal([kingSpawn()], at(-4, 0, 2), campLevel(), 0);
    w.run(1, undefined, () => godMode(w));
    const k = w.king();
    expect(k.engaged).toBe(true);
    k.debugSetHpFrac(0.5); // a fight in progress: a wave has come, he is hurt
    w.run(1, undefined, () => godMode(w));
    // a cleaver in flight when he is left (he may be mid-attack: try until he can start one)
    let n = 0;
    while (!k.debugStartAttack('throw', w.ctx()) && n++ < 300) {
      w.step();
      godMode(w);
    }
    n = 0;
    while (!w.events('throw', (e) => e.ownerId === k.id).length && n++ < 120) {
      w.step();
      godMode(w);
    }
    expect(w.events('throw', (e) => e.ownerId === k.id).length).toBeGreaterThan(0);
    // over the north wall and away (a soft line: nothing stops him)
    Object.assign(w.player.pos, at(-4, 0, CAMP.half + K.leash + 2));
    w.run(0.5);
    expect(w.events('bossDisengaged')).toHaveLength(1);
    expect(k.hp()).toBe(K.hp);
    expect(w.sim.projectiles.filter((p) => p.alive() && p.view().kind === 'cleaver')).toHaveLength(0);
    w.run(6);
    expect(w.bandits().filter((b) => b.alive())).toHaveLength(K.henchmen.start);
    expect(k.engaged).toBe(false);
  });

  it("INFORMATIONAL: the reviewer's route from the deck and a 40-run seeded jump / double-jump / dash / sprint search — escapes are logged, not failed (leaving is legal; the scripted keyboard trajectories follow the motor's input handling)", () => {
    const route = fromDeck(at(PLATFORM.min.x + 1.6, PLATFORM.top + 0.001, PLATFORM.max.z - 0.75), (i) => scriptedInput(i >= 6 ? (['forward', 'sprint'] as Action[]) : [], i === 0 || i === 14 ? (['jump'] as Action[]) : [], [], 0));
    let escapes = 0;
    let top = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = new Rng(0x57a + seed * 131);
      const start = at(rng.range(PLATFORM.min.x + 0.4, PLATFORM.max.x - 0.4), PLATFORM.top + 0.001, rng.range(PLATFORM.min.z + 0.4, PLATFORM.max.z - 0.4));
      const yaw = rng.range(-Math.PI, Math.PI);
      let seg = 0;
      let down: Action[] = [];
      const r = fromDeck(start, (i) => {
        if (i >= seg) {
          const dirs: Action[][] = [['forward'], ['forward', 'left'], ['forward', 'right'], ['left'], ['right'], ['back']];
          down = [...dirs[Math.floor(rng.next() * dirs.length)], ...(rng.next() < 0.7 ? (['sprint'] as Action[]) : []), ...(rng.next() < 0.5 ? (['jump'] as Action[]) : [])];
          seg = i + 6 + Math.floor(rng.next() * 18);
        }
        const pressed: Action[] = [];
        if (rng.next() < 0.12) pressed.push('jump');
        if (rng.next() < 0.04) pressed.push('dodge');
        return scriptedInput(down, pressed, [], yaw);
      });
      top = Math.max(top, r.topY);
      if (r.escaped) escapes++;
    }
    console.log(`[k3] deck launches: reviewer route ${route.escaped ? 'left the camp' : 'landed in the yard'}; 40 runs, ${escapes} left the camp, highest point ${top.toFixed(2)} m (wall top ${CAMP.wallH} m)`);
    expect(top).toBeGreaterThan(PLATFORM.top); // the search ran (it jumped off the deck)
  }, 120000);
});
