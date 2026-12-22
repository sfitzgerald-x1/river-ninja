// THE RESTED POSE (the Mechanics Lead's ruling): an arrival and a strike's landing are judged where physics rests the body —
// on the highest support under its footprint, a rise a walker can step up (MOVE.stepHeight) being support — not at the height
// of the ground under its centre, where on any slope over ~5° and on any flight of steps the uphill part of the body was
// "inside" the hill or the next step. Real fights: one leashed white assassin, a player standing still.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { MOVE, PHANTOM } from '../shared/tuning';
import { checkAppear, H, landingFor, leapClear, R, searchAppearPoint, standable } from './appear';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const rad = (d: number) => (d * Math.PI) / 180;

/** arrivals the search finds over 16 facings, and the first tell and hit of a live fight, for a player at (0, 0) */
function row(level: ReturnType<typeof flatLevel>, y: (x: number, z: number) => number, seconds = 12) {
  const w = setup([spawn(901, at(0, y(0, 6), 6), Math.PI, 'phantom', { groupId: 9 })], at(0, y(0, 0) + 0.3, 0), level) as B;
  const p = w.player, ev = { tell: -1, hit: -1, swing: -1, minWarn: Infinity };
  w.sim.events.on('enemyTelegraph', (e: B) => e.enemyId === 901 && (ev.tell = w.sim.time));
  w.sim.events.on('swipe', (e: B) => e.ownerId === 901 && ev.swing < 0 && (ev.swing = w.sim.time));
  w.sim.events.on('hit', (e: B) => {
    if (e.attackerId !== 901 || e.targetId !== p.id || !(e.damage > 0) || ev.hit >= 0) return;
    ev.hit = w.sim.time;
    ev.minWarn = w.sim.time - ev.tell;
  });
  w.run(0.5); // (he comes to rest)
  let found = 0;
  for (let f = 0; f < 16; f++) {
    p.yaw = (f * Math.PI) / 8;
    if (searchAppearPoint(w.ctx(), null, p, { ...p.pos }, 5 + f).chosen) found++;
  }
  p.yaw = 0;
  alertOn(w, w.phantoms[0]);
  for (let i = 0; i < seconds * 60 && ev.hit < 0; i++) w.step();
  return { found, ...ev, w };
}
const plane = (deg: number) => (x: number, z: number) => (x * 0.6 + z * 0.8) * Math.tan(rad(deg));
/** a flight of `n` steps rising along +z through (0, 0), he on its middle step */
function flight(riser: number, tread: number, n = 24): { solids: Solid[]; y: (x: number, z: number) => number } {
  const z0 = -(n / 2) * tread - tread / 2, solids: Solid[] = [];
  for (let k = 0; k < n; k++) solids.push(solid(box3(-6, -1, z0 + k * tread, 6, (k + 1) * riser, z0 + n * tread + 12)));
  return { solids, y: (_x, z) => Math.max(0, Math.min(n, Math.floor((z - z0) / tread) + 1)) * riser };
}
const cell = (r: ReturnType<typeof row>) => `${String(r.found).padStart(2)}/16 ${r.hit >= 0 ? `hit ${r.hit.toFixed(1)}s` : 'no hit'}`;

describe('arrivals and landings at the rested pose', () => {
  it('THE SLOPE SWEEP, 0–50°: he is reached, with the full tell, on every slope whose footprint standable admits (≤ 25° here)', () => {
    const out: string[] = [];
    for (let deg = 0; deg <= 50; deg += 5) {
      const h = plane(deg);
      const r = row(flatLevel([], [], h), h);
      out.push(`${deg}° ${cell(r)}`);
      if (deg <= 25) {
        expect(r.found, `${deg}°: arrivals`).toBeGreaterThan(0);
        expect(r.hit, `${deg}°: hit`).toBeGreaterThan(0);
        expect(r.minWarn).toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-6);
      }
    }
    console.log(`[rested slope] ${out.join(' · ')}`);
  }, 120_000);

  it('THE STEP SWEEP, risers 0.1–0.6 m × treads 0.3–1.0 m', () => {
    for (const riser of [0.1, 0.2, 0.278, 0.3, 0.4, 0.5, 0.6]) {
      const out: string[] = [];
      for (const tread of [0.3, 0.367, 0.533, 0.7, 1.0]) {
        const f = flight(riser, tread);
        const r = row(flatLevel(f.solids), f.y);
        out.push(`tread ${tread}: ${cell(r)}`);
        if (riser <= 0.3 && tread >= 0.36) {
          expect(r.found, `riser ${riser} tread ${tread}`).toBeGreaterThan(0);
          expect(r.hit, `riser ${riser} tread ${tread}: hit`).toBeGreaterThan(0);
          expect(r.minWarn).toBeGreaterThanOrEqual(PHANTOM.appearTell - 1e-6);
        }
      }
      console.log(`[rested steps] riser ${riser} | ${out.join(' | ')}`);
    }
  }, 240_000);

  describe('still refused', () => {
    const judge = (solids: Solid[], x: number, y: number, z = 5.5, h: (x: number, z: number) => number = () => 0) => {
      const w = setup([spawn(901, at(0, 0, 30), Math.PI, 'phantom', { groupId: 9 })], at(0, 0.01, 0), flatLevel(solids, [], h), Math.PI) as B;
      w.run(0.2);
      return checkAppear(w.ctx(), w.phantoms[0], w.player, { ...w.player.pos }, { x, y: y + 0.001, z }) as string | null;
    };
    it('control: open ground, and the same spot half on a step he could climb', () => {
      expect(judge([], 0, 0)).toBeNull();
      const ledge = solid(box3(0.1, 0, 4, 3, MOVE.stepHeight, 7));
      expect(judge([ledge], 0, MOVE.stepHeight)).toBeNull();
    });
    it('half on a ledge taller than a step: a solid in the body', () => {
      expect(judge([solid(box3(0.1, 0, 4, 3, MOVE.stepHeight + 0.05, 7))], 0, 0)).toBe('solid');
    });
    it('half over a drop, its centre on the edge', () => {
      expect(judge([solid(box3(-3, 0, 4, 0.1, 0.8, 7))], 0, 0.8)).toBe('edge');
    });
    it('its centre over the drop, a corner on the ledge', () => {
      expect(judge([solid(box3(-3, 0, 4, -0.1, 0.8, 7))], 0, 0.8)).toBe('floor');
    });
    it('half on a tree trunk’s top, however low: never support', () => {
      expect(judge([solid(box3(0.1, 0, 4, 3, 0.3, 7), 'wood', 'trunk')], 0, 0)).toBe('solid');
    });
  });

  it('physics agrees: every accepted pose of 3,000 random ones on steps, slopes and kerbs is where the body rests, to 2 cm', () => {
    let s = 7;
    const r = (a: number, b: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), a + ((b - a) * s) / 2 ** 32);
    let ok = 0, raised = 0;
    const wrong: string[] = [];
    for (let k = 0; k < 60; k++) {
      const deg = r(0, 30), h = plane(k % 2 ? deg : 0);
      const solids = Array.from({ length: 8 }, () => {
        const x = r(-6, 6), z = r(-6, 6), a = r(0.3, 2), b = r(0.3, 2);
        return solid(box3(x - a, h(x, z) - 3, z - b, x + a, h(x, z) + r(-0.2, 0.6), z + b));
      });
      const w = setup([], at(0, 60, 40), flatLevel(solids, [], h)) as B, ctx = w.ctx(), ph = ctx.physics;
      for (let i = 0; i < 50; i++) {
        const x = r(-6, 6), z = r(-6, 6), g = ph.groundHeight(x, z, 50).y;
        const land = landingFor(ctx, { x, y: g, z: z + 6 }, { x, y: g, z: z - 1.1 }); // (the landing pose over (x, z))
        if (standable(ctx, land) !== null || !ph.isFree({ min: { x: land.x - R, y: land.y + 0.001, z: land.z - R }, max: { x: land.x + R, y: land.y + H, z: land.z + R } })) continue;
        ok++;
        if (land.y - ph.groundHeight(land.x, land.z, land.y + 0.2).y > 0.02) raised++;
        const q = { ...land }, body = { pos: q, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
        for (let n = 0; n < 60; n++) {
          body.vel.y -= 20 * FIXED_DT;
          ph.moveAndCollide(body, FIXED_DT, { wasGrounded: true, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        }
        if (Math.hypot(q.x - land.x, q.z - land.z) > 0.02 || Math.abs(q.y - land.y) > 0.02) wrong.push(`(${land.x.toFixed(2)}, ${land.y.toFixed(2)}, ${land.z.toFixed(2)}) → (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`);
      }
    }
    console.log(`[rested physics] accepted ${ok} (${raised} of them raised above the ground under the centre), moved by physics ${wrong.length} ${wrong.slice(0, 3).join(' | ')}`);
    expect(ok).toBeGreaterThan(500);
    expect(raised).toBeGreaterThan(50);
    expect(wrong).toEqual([]);
  }, 120_000);

  it('the leap itself reaches a landing on a flight (W4’s: riser 0.278 m, tread 0.367 m), down it and up it', () => {
    const f = flight(0.278, 0.367);
    const w = setup([], at(0, f.y(0, 0) + 0.3, 0), flatLevel(f.solids)) as B;
    w.run(0.5);
    const ctx = w.ctx(), him = { ...w.player.pos };
    for (const z of [5, -5]) {
      const from = { x: 0, y: f.y(0, z) + 0.001, z };
      expect(leapClear(ctx, from, landingFor(ctx, from, him), [w.player]), `from z ${z}`).toBe(true);
    }
  });
});
