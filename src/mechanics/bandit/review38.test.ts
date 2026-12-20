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
import { stealthOf } from '../shared/perception';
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

/** He stands inside the U; the player stands still at `spot` (kept alive). Over `secs`: his longest idle stretch (in his
 *  approach / hold, nothing started, < 0.5 m/s, the player alive and visible) and when his first attack started. */
function standOff(spot: { x: number; z: number }, secs = 15) {
  const ksp = { ...lv0.spawns.enemies.find((e) => e.id === 900)!, pos: floor(IN_U.x, IN_U.z), yaw: 0 };
  const w = setupReal([ksp], floor(spot.x, spot.z), buildAscent(1), 0, { autoRespawn: false, check: false, henchmen: false });
  const k = w.king();
  w.step();
  k.notice(w.ctx(), w.player.pos, 'hit');
  let run = 0;
  let longest = 0;
  let first = -1;
  for (let i = 0; i < secs * 60; i++) {
    w.player.health.hp = w.player.health.max;
    w.step(scriptedInput([]));
    const st = k.currentState();
    if (first < 0 && st !== 'approach' && st !== 'hold' && st !== 'dormant' && st !== 'return') first = (i + 1) * FIXED_DT;
    const idle = k.bossInfo().engaged && w.player.alive() && !stealthOf(w.player).untargetable && !k.cannotReach() && (st === 'approach' || st === 'hold') && Math.hypot(k.vel.x, k.vel.z) < 0.5;
    run = idle ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { longest: longest * FIXED_DT, first, detours: k.campDetours };
}

describe('the King never idles at an engaged player in his camp (review38)', () => {
  it("seed 6's spot: he inside the hall's U, the player 7.8 m north of its north face", () => {
    const r = standOff({ x: -6.84, z: 3.56 });
    console.log(`[review38] seed 6's spot: longest idle ${r.longest.toFixed(2)} s, first attack at ${r.first.toFixed(2)} s, fallbacks ${r.detours}`);
    expect(r.longest).toBeLessThanOrEqual(3.0);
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
      rows.push(`${n} (${q.x.toFixed(1)}, ${q.z.toFixed(1)}): idle ${r.longest.toFixed(2)} s, first attack ${r.first.toFixed(2)} s, fallbacks ${r.detours}`);
      worst = Math.max(worst, r.longest);
      expect(r.longest, n).toBeLessThanOrEqual(3.0);
      expect(r.first, n).toBeGreaterThan(0);
    }
    console.log(`[review38] ${spots.length} spots, worst idle ${worst.toFixed(2)} s:\n  ${rows.join('\n  ')}`);
  });

  it('the fallback waits for its count: campStallTime s with nothing started and < campStallGain m closed', () => {
    expect(KING_AI.campStallTime).toBe(2.0);
    expect(KING_AI.campStallGain).toBe(0.5);
  });
});
