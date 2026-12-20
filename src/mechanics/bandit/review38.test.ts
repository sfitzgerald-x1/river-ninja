// The lead's rule (after the bench audit found him frozen 165 s): an enemy never idles while an engaged player is alive,
// visible and standing anywhere a player can stand. In his camp fight the King steered straight at the player with the
// local steerer; from inside the hall's U a player north of its north face is reached only by leaving the U by its
// mouth (east), so he pressed into the north face and — no lane through the 4.5–5.5 m wall — started nothing. Now:
// started nothing and closed < campStallGain m in campStallTime s → the ground planner's route round it (no route: the
// cleaver from where he stands, with its tell). Fixtures on the REAL arena-1 fort (buildAscent), court-relative spots.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from '../../world/ascent';
import { BENCH_IDLE_LIMIT, IdleMeter } from './bots';
import { alongYaw } from './botkit';
import { KING_AI } from './king';
import { at, setupReal } from './kingkit';

vi.setConfig({ testTimeout: 300_000 });

const lv0 = buildAscent(1);
const fort = lv0.forts.find((f) => f.bossSpawnId === 900)!;
const C = { x: (fort.courtyard.min.x + fort.courtyard.max.x) / 2, z: (fort.courtyard.min.z + fort.courtyard.max.z) / 2 };
const phys0 = new PhysicsWorld(lv0);
const floor = (x: number, z: number) => at(C.x + x, phys0.groundHeight(C.x + x, C.z + z, fort.courtyard.min.y + 2).y + 0.02, C.z + z);
const half = { x: (fort.courtyard.max.x - fort.courtyard.min.x) / 2, z: (fort.courtyard.max.z - fort.courtyard.min.z) / 2 };
const standable = (x: number, z: number) => {
  if (Math.abs(x) > half.x - 1 || Math.abs(z) > half.z - 1) return false;
  const p = floor(x, z);
  return Math.abs(p.y - (fort.courtyard.min.y + 0.5)) < 0.6 && phys0.isFree({ min: { x: p.x - 0.4, y: p.y + 0.3, z: p.z - 0.4 }, max: { x: p.x + 0.4, y: p.y + 1.7, z: p.z + 0.4 } });
};
/** Inside the hall's U, where seed 6 froze him (court-relative). */
const IN_U = { x: -7.9, z: -4.14 };
const U_MID = { x: -6.3, z: -5.4 };

/** He stands at `kAt` (inside the U by default); the player stands still at `spot` (kept alive). Over `secs`: his idle
 *  (the bench's IdleMeter: no laned strike started and his route distance not closed by 0.5 m/s — with and without a
 *  detour in progress), when his first attack started, the first laned strike's tell (asked vs held), his wall stuns. */
function standOff(spot: { x: number; z: number }, secs = 15, kAt = IN_U, world = false) {
  const pt = (q: { x: number; z: number }) => (world ? at(q.x, phys0.groundHeight(q.x, q.z, fort.courtyard.min.y + 2).y + 0.02, q.z) : floor(q.x, q.z));
  const ksp = { ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: pt(kAt), yaw: 0 };
  const w = setupReal([ksp], pt(spot), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
  const k = w.king();
  w.step();
  k.notice(w.ctx(), w.player.pos, 'hit');
  const meter = new IdleMeter(w, k);
  let first = -1;
  let laned: { t: number; asked: number; held: number } | null = null;
  let lanedState = '';
  let lanedDone = false;
  let firstLane = -1;
  let detourInStrike = 0;
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId === k.id && k.detouring()) detourInStrike++; // a strike starts: the detour must already be over
    if (e.enemyId !== k.id || laned) return;
    const lane = w.sim.physics.lineOfSight({ ...k.pos, y: k.pos.y + 2.3 }, { ...w.player.pos, y: w.player.pos.y + 1.1 });
    if (lane) laned = { t: w.sim.time, asked: e.duration, held: 0 };
  });
  for (let i = 0; i < secs * 60; i++) {
    w.player.health.hp = w.player.health.max;
    w.step(scriptedInput([]));
    meter.update();
    const st = k.currentState();
    const striking = st !== 'approach' && st !== 'hold' && st !== 'dormant' && st !== 'return';
    if (first < 0 && striking) first = (i + 1) * FIXED_DT;
    if (striking && k.detouring()) detourInStrike++;
    if (firstLane < 0 && w.sim.physics.lineOfSight({ ...k.pos, y: k.pos.y + 2.3 }, { ...w.player.pos, y: w.player.pos.y + 1.1 })) firstLane = (i + 1) * FIXED_DT;
    const L = laned as { t: number; asked: number; held: number } | null;
    if (L && !lanedState) lanedState = st;
    if (L && !lanedDone) {
      if (st === lanedState && (st === 'tell' || st === 'retell')) L.held += FIXED_DT;
      else lanedDone = true;
    }
  }
  meter.close();
  return { longest: meter.longest, longestDetour: meter.longestDetour, first, firstLane, laned: laned as { t: number; asked: number; held: number } | null, detours: k.campDetours, stuns: k.wallStunCount, detourInStrike };
}

describe('the King never idles at an engaged player in his camp (review38)', () => {
  it("seed 6's spot: he inside the hall's U, the player 7.8 m north of its north face", () => {
    const r = standOff({ x: -6.84, z: 3.56 });
    console.log(`[review38] seed 6's spot: idle ${r.longest.toFixed(2)} s (in a detour ${r.longestDetour.toFixed(2)} s), first attack at ${r.first.toFixed(2)} s, fallbacks ${r.detours}`);
    expect(r.longest).toBeLessThanOrEqual(3.0);
    expect(r.longestDetour).toBeLessThanOrEqual(8.0);
    expect(r.first).toBeGreaterThan(0);
  });

  it('eight spots round the U at 6–9 m, the court corners (its dead ends) and behind each wall of the U', () => {
    const spots: [string, { x: number; z: number }][] = [];
    for (let a = 0; a < 8; a++) {
      const yaw = (a * Math.PI) / 4;
      for (const r of [7.5, 6, 9]) {
        const q = { x: U_MID.x + Math.sin(yaw) * r, z: U_MID.z + Math.cos(yaw) * r };
        if (standable(q.x, q.z)) {
          spots.push([`U ${a * 45}° at ${r} m`, q]);
          break;
        }
      }
    }
    const m = 1.6;
    for (const [n, q] of [
      ['corner NE', { x: half.x - m, z: half.z - m }],
      ['corner NW', { x: -half.x + m, z: half.z - m }],
      ['corner SE', { x: half.x - m, z: -half.z + m }],
      ['corner SW', { x: -half.x + m, z: -half.z + m }],
      ['behind the north face', { x: -6.5, z: 1.5 }],
      ['behind the west wall', { x: -11.5, z: -5.5 }],
      ['behind the south run', { x: -5.5, z: -11.2 }],
    ] as const)
      if (standable(q.x, q.z)) spots.push([n, q]);
    expect(spots.length).toBeGreaterThanOrEqual(13);
    // (on the King before the fallback, U 225° at 9 m stood him 4.45 s: this test fails there)
    const rows: string[] = [];
    let worst = 0;
    for (const [n, q] of spots) {
      const r = standOff(q);
      rows.push(`${n} (${q.x.toFixed(1)}, ${q.z.toFixed(1)}): idle ${r.longest.toFixed(2)} s / in a detour ${r.longestDetour.toFixed(2)} s, first attack ${r.first.toFixed(2)} s, fallbacks ${r.detours}, wall stuns ${r.stuns}`);
      worst = Math.max(worst, r.longest);
      expect(r.longest, n).toBeLessThanOrEqual(3.0);
      expect(r.longestDetour, n).toBeLessThanOrEqual(8.0);
      expect(r.first, n).toBeGreaterThan(0);
    }
    console.log(`[review38] ${spots.length} spots, worst idle ${worst.toFixed(2)} s:\n  ${rows.join('\n  ')}`);
  });

  // the reviewer's WEST-WALL cases (authored world X / Z): his detour found a 13-waypoint route, but he left it to charge
  // the wall, stunned himself, and again, for 90 s. Now the detour has priority over a strike with no clear lane.
  it.each([
    [-9.85, -145.4],
    [-11.8, -144.1],
    [-13.82, -146.6],
  ])("the west wall: he at (-7.65, -144.65), the player at (%s, %s): a clear lane within 8 s, a laned strike with its full tell, 0 self-stuns", (x, z) => {
    const r = standOff({ x, z }, 30, { x: -7.65, z: -144.65 }, true);
    console.log(`[review38] west wall (${x}, ${z}): lane at ${r.firstLane.toFixed(2)} s, first laned strike at ${r.laned ? r.laned.t.toFixed(2) : '-'} s (tell ${r.laned ? r.laned.asked.toFixed(2) : '-'} s asked, ${r.laned ? r.laned.held.toFixed(2) : '-'} s held), wall stuns ${r.stuns}, fallbacks ${r.detours}, idle ${r.longest.toFixed(2)} / ${r.longestDetour.toFixed(2)} s`);
    expect(r.firstLane).toBeGreaterThan(0);
    expect(r.firstLane).toBeLessThanOrEqual(8.0);
    expect(r.laned).not.toBeNull();
    expect(r.laned!.held).toBeGreaterThanOrEqual(r.laned!.asked - 2 * FIXED_DT);
    expect(r.stuns).toBe(0);
    expect(r.longestDetour).toBeLessThanOrEqual(8.0);
    // the detour ends when a strike starts (the captain's reviewer: detouring() was still true after the first throw tell)
    expect(r.detourInStrike).toBe(0);
  });

  // EVERY strike start passes the detour's no-clear-lane rule — the drop-down chop included (the captain's reviewer: it
  // started ahead of the lane check); and a strike that does start ends the detour
  it('every strike start passes the detour lane rule: with a detour running and no lane, no chop / charge / flurry / throw starts; with a lane one starts and the detour ends', () => {
    type Gate = { campDetouring: boolean; yaw: number; startAttack(ctx: unknown, a: 'charge' | 'flurry' | 'chop' | 'throw', at: unknown): boolean };
    const pt = (q: { x: number; z: number }) => at(q.x, phys0.groundHeight(q.x, q.z, fort.courtyard.min.y + 2).y + 0.02, q.z);
    const head = (k: { pos: { x: number; y: number; z: number } }) => ({ ...k.pos, y: k.pos.y + 2.3 });
    const chest = (p: { x: number; y: number; z: number }) => ({ ...p, y: p.y + 1.1 });
    // no lane: the west wall between them
    {
      const w = setupReal([{ ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: pt({ x: -7.65, z: -144.65 }), yaw: 0 }], pt({ x: -11.8, z: -144.1 }), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
      const k = w.king();
      w.step();
      k.notice(w.ctx(), w.player.pos, 'hit');
      let tells = 0;
      w.sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId === k.id) tells++;
      });
      expect(w.sim.physics.lineOfSight(head(k), chest(w.player.pos))).toBe(false);
      const g = k as unknown as Gate;
      g.campDetouring = true;
      g.yaw = Math.atan2(w.player.pos.x - k.pos.x, w.player.pos.z - k.pos.z); // facing it: only the lane can refuse
      const started = (['chop', 'charge', 'flurry', 'throw'] as const).map((a) => g.startAttack(w.ctx(), a, w.player.pos));
      console.log(`[review38] detour, no lane: starts ${JSON.stringify(started)}, tells ${tells}, still detouring ${k.detouring()}`);
      expect(started).toEqual([false, false, false, false]);
      expect(tells).toBe(0);
      expect(k.detouring()).toBe(true);
    }
    // a lane (the open court, 10 m apart): the throw starts and the detour is over
    {
      const w = setupReal([{ ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: floor(0, 0), yaw: 0 }], floor(10, 0), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
      const k = w.king();
      w.step();
      k.notice(w.ctx(), w.player.pos, 'hit');
      expect(w.sim.physics.lineOfSight(head(k), chest(w.player.pos))).toBe(true);
      const g = k as unknown as Gate;
      g.campDetouring = true;
      g.yaw = Math.atan2(w.player.pos.x - k.pos.x, w.player.pos.z - k.pos.z);
      const ok = g.startAttack(w.ctx(), 'throw', w.player.pos);
      console.log(`[review38] detour, a lane: throw started ${ok}, still detouring ${k.detouring()}`);
      expect(ok).toBe(true);
      expect(k.detouring()).toBe(false);
    }
  });

  // a strike the SQUAD's spacing refuses (a squadmate's overlapping reservation) starts nothing — and so must leave the
  // detour and its count as they were (the captain's reviewer, round 2: the reset ran before the squad's admission)
  it("a strike the squad's spacing refuses: a clear lane, but a squadmate's overlapping reservation — no tell, the detour stays and its count is kept", () => {
    type Gate = { campDetouring: boolean; campProg: object | null; yaw: number; squad: { join(m: unknown): void; reserveSlash(id: number, t: number): void }; startAttack(ctx: unknown, a: 'throw', at: unknown): boolean };
    const w = setupReal([{ ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: floor(0, 0), yaw: 0 }], floor(10, 0), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    let tells = 0;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === k.id) tells++;
    });
    expect(w.sim.physics.lineOfSight({ ...k.pos, y: k.pos.y + 2.3 }, { ...w.player.pos, y: w.player.pos.y + 1.1 })).toBe(true);
    const g = k as unknown as Gate;
    // squadmates whose landings cover the next 3 s every 0.05 s: no landing time of his clears the spacing
    for (let i = 0; i < 60; i++) {
      const id = 7000 + i;
      g.squad.join({ id, pos: { ...w.player.pos }, alive: () => true });
      g.squad.reserveSlash(id, w.sim.time + i * 0.05);
    }
    const prog = { d: 10, t: w.sim.time, walked: 0 };
    g.campDetouring = true;
    g.campProg = prog;
    g.yaw = Math.atan2(w.player.pos.x - k.pos.x, w.player.pos.z - k.pos.z);
    const ok = g.startAttack(w.ctx(), 'throw', w.player.pos);
    console.log(`[review38] squad refuses: throw started ${ok}, tells ${tells}, still detouring ${k.detouring()}, count kept ${g.campProg === prog}`);
    expect(ok).toBe(false);
    expect(tells).toBe(0);
    expect(k.detouring()).toBe(true);
    expect(g.campProg).toBe(prog);
  });

  // THE BENCH's IDLE METER: only PRODUCTIVE detour time is exempt from the freeze limit (the captain's reviewer: a
  // motionless King with the detour flag set passed at 7 s). A stand-in King, motionless 7 s at an engaged player:
  // no detour → a freeze; the flag set but standing still → STILL a freeze; the flag set and walking → the detour's 10 s.
  it("the bench's idle meter: a motionless King fails the 6 s freeze limit with or without the detour flag; only walking a detour is exempt", () => {
    const run = (detouring: boolean, speed: number) => {
      const w = setupReal([], floor(8, 6), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
      const fake = {
        id: 9999,
        pos: floor(-4, -10),
        vel: { x: speed, y: 0, z: 0 },
        alive: () => true,
        bossInfo: () => ({ engaged: true }),
        cannotReach: () => false,
        currentState: () => 'approach',
        debugInfo: () => ({ attack: null }),
        detouring: () => detouring,
      };
      const meter = new IdleMeter(w, fake as unknown as ConstructorParameters<typeof IdleMeter>[1]);
      for (let i = 0; i < 7 * 60; i++) {
        w.player.health.hp = w.player.health.max;
        w.step(scriptedInput([]));
        meter.update();
      }
      meter.close();
      return { longest: meter.longest, longestDetour: meter.longestDetour };
    };
    const still = run(false, 0);
    const flagStill = run(true, 0);
    const flagWalking = run(true, 3);
    console.log(`[review38] idle meter, 7 s: no detour ${still.longest.toFixed(2)} s; flag set, motionless ${flagStill.longest.toFixed(2)} s (detour ${flagStill.longestDetour.toFixed(2)} s); flag set, walking ${flagWalking.longest.toFixed(2)} s (detour ${flagWalking.longestDetour.toFixed(2)} s)`);
    expect(still.longest).toBeGreaterThan(BENCH_IDLE_LIMIT);
    expect(flagStill.longest).toBeGreaterThan(BENCH_IDLE_LIMIT); // the negative case: the flag alone exempts nothing
    expect(flagWalking.longest).toBeLessThan(0.1);
    expect(flagWalking.longestDetour).toBeGreaterThan(6.9);
  });

  it('open-court controls: a player standing in the open, and one circling him at 6–8 m — no detour', () => {
    const stand = standOff({ x: 6, z: 0 }, 20, { x: 0, z: 0 });
    // circling: the player walks a 7 m circle round the court's centre
    const ksp = { ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: floor(0, 0), yaw: 0 };
    const w = setupReal([ksp], floor(7, 0), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    for (let i = 0; i < 20 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      const p = w.player.pos;
      const ang = Math.atan2(p.x - C.x, p.z - C.z) + Math.PI / 2;
      w.step(scriptedInput(['forward'], [], [], ang));
    }
    console.log(`[review38] open court: standing — fallbacks ${stand.detours}, idle ${stand.longest.toFixed(2)} s; circling — fallbacks ${k.campDetours}`);
    expect(stand.detours).toBe(0);
    expect(k.campDetours).toBe(0);
  });

  it('the fallback waits for its count: campStallTime s with nothing started and < campStallGain m closed', () => {
    expect(KING_AI.campStallTime).toBe(2.0);
    expect(KING_AI.campStallGain).toBe(0.5);
  });

  // KNOWN LIMIT (the lead's final ruling, stated under the stop on his code): the reviewer's SOUTH-WEST NOOK behind his
  // hall (authored world X / Z): from (-6.2, -135.6) he finds no lane to a player standing at (-8, -147.85) — a stand-off,
  // as on main. Pinned so a later change is noticed. (The attack-position build that answers it is parked on
  // rn/bandit-attackpos: it made him six wins easier.)
  /** shurikens the player actually releases from 150 throw inputs over the minute (measured; the rest fall in the throw's
   *  cooldown) */
  const NOOK_RELEASES = 28;
  function nook(secs: number, throwing: boolean) {
    const pt = (q: { x: number; z: number }) => at(q.x, phys0.groundHeight(q.x, q.z, fort.courtyard.min.y + 2).y + 0.02, q.z);
    const ksp = { ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: pt({ x: -6.2, z: -135.6 }), yaw: 0 };
    const w = setupReal([ksp], pt({ x: -8, z: -147.85 }), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    const hp0 = k.hp();
    let tells = 0;
    let lastTell = -Infinity;
    let unwarned = 0;
    let lost = 0;
    let throws = 0;
    let releases = 0;
    let laneTicks = 0;
    w.sim.events.on('throw', (e) => {
      if (e.ownerId === w.player.id) releases++;
    });
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== k.id) return;
      tells++;
      lastTell = w.sim.time;
    });
    for (let i = 0; i < secs * 60; i++) {
      const before = w.player.health.hp;
      const yk = Math.atan2(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z);
      const thr = throwing && i % 24 === 0;
      if (thr) throws++;
      w.step(thr ? alongYaw(w.player, yk, k, [], ['throw']) : scriptedInput([], [], [], yk));
      const d = Math.max(0, before - w.player.health.hp);
      if (d > 0) {
        lost += d;
        if (w.sim.time - lastTell > 1.5) unwarned++;
      }
      w.player.health.hp = w.player.health.max;
      if (w.sim.physics.lineOfSight({ ...k.pos, y: k.pos.y + 2.3 }, { ...w.player.pos, y: w.player.pos.y + 1.1 })) laneTicks++;
    }
    return { kingLost: hp0 - k.hp(), playerLost: lost, tells, unwarned, throws, releases, laneTicks };
  }

  it('known limit: he finds no lane to the south-west nook (as on main) — 60 s standing there: the lane stays blocked, neither side deals damage, nothing unwarned', () => {
    const r = nook(60, false);
    console.log(`[review38] known limit, the nook standing 60 s: the player lost ${r.playerLost} pips, he lost ${r.kingLost.toFixed(1)} HP, his tells ${r.tells}, unwarned hits ${r.unwarned}, clear-lane ticks ${r.laneTicks}`);
    expect(r.playerLost).toBe(0);
    expect(r.kingLost).toBe(0);
    expect(r.unwarned).toBe(0);
    expect(r.laneTicks).toBe(0); // the lane stays blocked the whole minute: the stand-off is the geometry, not luck
  });

  it('known limit: he finds no lane to the south-west nook (as on main) — 60 s THROWING from there (150 throw inputs, 28 shurikens released): he loses nothing (no free damage), the lane stays blocked', () => {
    const r = nook(60, true);
    console.log(`[review38] known limit, the nook throwing 60 s: ${r.throws} throw inputs, ${r.releases} shurikens actually released, he lost ${r.kingLost.toFixed(1)} HP, the player lost ${r.playerLost} pips, unwarned hits ${r.unwarned}, clear-lane ticks ${r.laneTicks}`);
    expect(r.kingLost).toBe(0);
    expect(r.unwarned).toBe(0);
    expect(r.laneTicks).toBe(0);
    // real releases, not inputs (the throw's cooldown and ammo pass most inputs over): stated in the title
    expect(r.releases).toBe(NOOK_RELEASES);
  });
});
