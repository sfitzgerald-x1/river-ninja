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
import { IdleMeter } from './bots';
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
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== k.id || laned) return;
    const lane = w.sim.physics.lineOfSight({ ...k.pos, y: k.pos.y + 2.3 }, { ...w.player.pos, y: w.player.pos.y + 1.1 });
    if (lane) laned = { t: w.sim.time, asked: e.duration, held: 0 };
  });
  for (let i = 0; i < secs * 60; i++) {
    w.player.health.hp = w.player.health.max;
    w.step(scriptedInput([]));
    meter.update();
    const st = k.currentState();
    if (first < 0 && st !== 'approach' && st !== 'hold' && st !== 'dormant' && st !== 'return') first = (i + 1) * FIXED_DT;
    if (firstLane < 0 && w.sim.physics.lineOfSight({ ...k.pos, y: k.pos.y + 2.3 }, { ...w.player.pos, y: w.player.pos.y + 1.1 })) firstLane = (i + 1) * FIXED_DT;
    const L = laned as { t: number; asked: number; held: number } | null;
    if (L && !lanedState) lanedState = st;
    if (L && !lanedDone) {
      if (st === lanedState && (st === 'tell' || st === 'retell')) L.held += FIXED_DT;
      else lanedDone = true;
    }
  }
  meter.close();
  return { longest: meter.longest, longestDetour: meter.longestDetour, first, firstLane, laned: laned as { t: number; asked: number; held: number } | null, detours: k.campDetours, stuns: k.wallStunCount };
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
    }
    return { kingLost: hp0 - k.hp(), playerLost: lost, tells, unwarned, throws };
  }

  it('known limit: he finds no lane to the south-west nook (as on main) — 60 s standing there: neither side deals damage, nothing unwarned', () => {
    const r = nook(60, false);
    console.log(`[review38] known limit, the nook standing 60 s: the player lost ${r.playerLost} pips, he lost ${r.kingLost.toFixed(1)} HP, his tells ${r.tells}, unwarned hits ${r.unwarned}`);
    expect(r.playerLost).toBe(0);
    expect(r.kingLost).toBe(0);
    expect(r.unwarned).toBe(0);
  });

  it('known limit: he finds no lane to the south-west nook (as on main) — 60 s THROWING from there: he loses nothing (no free damage)', () => {
    const r = nook(60, true);
    console.log(`[review38] known limit, the nook throwing 60 s: ${r.throws} shurikens, he lost ${r.kingLost.toFixed(1)} HP, the player lost ${r.playerLost} pips, unwarned hits ${r.unwarned}`);
    expect(r.kingLost).toBe(0);
    expect(r.unwarned).toBe(0);
  });
});
