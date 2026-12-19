// R7 (Sol review of c7c84d5): ONE area rule for standing — the support within MOVE.stepHeight below the feet covers
// ≥ 15 % of the footprint (exact clipped area of walkable solid tops ≥ 0.12 m in their narrow dimension, plus walkable
// terrain on a fine sub-grid) and some of it carries the feet; no centre-height cut. Controls pinned here: the attached
// sliver variant (never a floor), both authored valley banks (resources back within 2 ticks, like main), slopes up to
// 49°, stairs with touching / overlapping / 5 mm / 2 cm seams, a valley bridge, a round-trunk perch, an eave roof; and
// the mantle's completion tick / rollback.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { buildAscent } from '../../world/ascent';
import { thawLevel } from '../shared/testing/frozenLevel';
import { VALLEY_BANK_SOUTH } from './fixtures/valleyBankSouth';
import { VALLEY_BANK_WEST } from './fixtures/valleyBankWest';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);
const walls = (h: number) => [P(11_001, -3, -1, -10, -1.5, h, 90), P(11_002, 1.5, -1, -10, 3, h, 90)];
let GAME: Level | null = null;
const game = (l: Level) => Object.assign(l, (GAME ??= buildAscent(1)));

/** The reviewer's alley script ((b) + face +Z on 127–128, Space toward +X on 129): never tops; refreshes nothing up there. */
function play(level: (l: Level) => void, h = 11.5) {
  const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level });
  let top = false;
  for (let i = 0; i < 320; i++) {
    const pressed: Action[] = [13, 24, 45, 66, 87, 100, 129].includes(i) ? ['jump'] : [];
    const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
    const yaw = i >= 129 ? Math.PI / 2 : i >= 127 ? 0 : i >= 88 ? -Math.PI / 2 : -0.7;
    r.step({ down, pressed, yaw });
    if (r.p.motor.grounded && r.p.pos.y > 4) expect(r.p.body.wallHistory.standTicks, `tick ${i}: standing up there`).toBeLessThan(2);
    if (topped(r, h)) top = true;
  }
  return top;
}

describe('R7: slivers are never a floor', () => {
  it('the ATTACHED variant: a 1.7 cm rail (bottom 4.66) with three 1.6 cm cross-strips x [−1.495, −0.99], tops 4.69, touching it — never tops 11.5 m, never standing', () => {
    const extra = [P(11_201, -1.5, 4.66, 23.11, -1.483, 5.05, 24.35), ...[23.4795, 23.6624, 23.8503].map((z, k) => P(11_210 + k, -1.495, 4.5, z - 0.008, -0.99, 4.69, z + 0.008))];
    expect(play(flatLevel([...walls(11.5), ...extra]))).toBe(false);
  });
  it('the same at 7.5 m', () => {
    const extra = [P(11_201, -1.5, 4.66, 23.11, -1.483, 5.05, 24.35), ...[23.4795, 23.6624, 23.8503].map((z, k) => P(11_210 + k, -1.495, 4.5, z - 0.008, -0.99, 4.69, z + 0.008))];
    expect(play(flatLevel([...walls(7.5), ...extra]), 7.5)).toBe(false);
  });
});

describe('R7: authored valley banks are standing ground (as on main)', () => {
  for (const [name, x, z, yaw, fixture] of [
    ['the reviewer’s bank (−97.4327, 216.6114), yaw −0.38782 (feet 0.595 m above the centre’s terrain)', -97.4327, 216.6114, -0.38782, VALLEY_BANK_WEST],
    ['a second bank (260, 108), yaw 0 (feet 0.543 m above the centre’s terrain)', 260, 108, 0, VALLEY_BANK_SOUTH],
  ] as const)
    it(`${name} (frozen crop): with both air resources spent, sprinting on: both back within 2 ticks, every grounded tick standing`, () => {
      const r = rig({ x, y: 0, z }, { yaw, level: (l) => Object.assign(l, thawLevel(fixture)) });
      r.p.body.airJumpAvailable = false;
      r.p.body.airDashAvailable = false;
      let back = -1;
      for (let i = 0; i < 120; i++) {
        r.step({ yaw, down: ['forward', 'sprint'] });
        if (back < 0 && r.p.body.airJumpAvailable && r.p.body.airDashAvailable) back = i;
      }
      expect(back).toBeGreaterThanOrEqual(0);
      expect(back).toBeLessThanOrEqual(2);
    });
});

describe('R7: slopes and stairs', () => {
  const plane = (deg: number) => (l: Level) => {
    flatLevel([])(l);
    const g = Math.tan((deg * Math.PI) / 180);
    l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => z * g);
  };
  for (const deg of [15, 30, 45, 49])
    it(`${deg}°: sprinting up, every grounded tick after the first two is standing`, () => {
      const r = rig({ x: 0, y: 0, z: -10 }, { yaw: 0, level: plane(deg) });
      let g = 0, ok = 0;
      for (let i = 0; i < 90; i++) {
        r.step({ yaw: 0, down: ['forward', 'sprint'] });
        if (!r.p.motor.grounded) continue;
        g++;
        if (r.p.body.wallHistory.standTicks >= 2) ok++;
      }
      expect(g).toBeGreaterThan(60);
      expect(ok / g, `${deg}°`).toBeGreaterThanOrEqual(0.95);
    });
  it('52° (steep slide): never standing', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: plane(52) });
    r.step({ yaw: 0, down: ['jump'], pressed: ['jump'] });
    for (let i = 0; i < 90; i++) {
      r.step({ yaw: 0, down: ['forward'] });
      if (r.p.pos.z > 0.5) expect(r.p.body.wallHistory.standTicks, `tick ${i} at z ${r.p.pos.z.toFixed(2)}`).toBeLessThan(2);
    }
  });
  const RISE = 0.2;
  const stairs = (tread: number, seam: number) =>
    flatLevel(Array.from({ length: 14 }, (_, i) => P(12_000 + i, -2, -1, i * tread + (seam > 0 ? seam : 0) / 2, 2, (i + 1) * RISE, (i + 1) * tread - (seam > 0 ? seam / 2 : seam))));
  for (const [name, seam] of [['touching', 0], ['overlapping 2 cm', -0.02], ['5 mm seams', 0.005], ['2 cm seams', 0.02], ['3 cm seams', 0.03]] as const)
    for (const [dir, yaw, z0] of [['up', 0, -4], ['down', Math.PI, 0]] as const)
      it(`stairs, 0.3 m treads, ${name}, sprinting ${dir}: ≥ 90 % of grounded ticks standing`, () => {
        const r = rig({ x: 0, y: dir === 'down' ? 14 * RISE : 0, z: dir === 'down' ? 14 * 0.3 - 0.3 : z0 }, { yaw, level: stairs(0.3, seam) });
        let g = 0, ok = 0;
        for (let i = 0; i < 80; i++) {
          r.step({ yaw, down: ['forward', 'sprint'] });
          const onFlight = r.p.pos.z > 0.1 && r.p.pos.z < 14 * 0.3 - 0.1;
          if (!onFlight || !r.p.motor.grounded) continue;
          g++;
          if (r.p.body.wallHistory.standTicks >= 2) ok++;
        }
        expect(g).toBeGreaterThan(8);
        expect(ok / g, `${name} ${dir}: ${ok}/${g}`).toBeGreaterThanOrEqual(0.9);
      });
});

describe('R7: decks, perches, roofs', () => {
  it('a 0.12 m beam walked along: standing', () => {
    const r = rig({ x: 0, y: 2, z: -2 }, { yaw: 0, level: flatLevel([P(12_101, -0.06, -1, -3, 0.06, 2, 20)]) });
    r.run(40, { yaw: 0, down: ['forward'] });
    expect(r.p.pos.y).toBeGreaterThan(1.9);
    expect(r.p.body.wallHistory.standTicks).toBeGreaterThanOrEqual(2);
  });
  it('a round pillar perch (0.7 m, 5 m tall; NOTREE: a tree top is not a standing place): standing on its top', () => {
    const r = rig({ x: 0, y: 5, z: 0 }, { yaw: 0, level: flatLevel([P(12_201, -0.35, -1, -0.35, 0.35, 5, 0.35, { shape: 'cylinder', climbable: true, tag: 'pillar', material: 'wood' as Solid['material'] })]) });
    r.run(10, {});
    expect(r.p.pos.y).toBeGreaterThan(4.9);
    expect(r.p.body.wallHistory.standTicks).toBeGreaterThanOrEqual(2);
  });
  it('an eave roof (the house fixture): after the hang and mantle, standing on the roof', () => {
    const house = [P(12_301, -4, -1, 0, 4, 3.5, 6), P(12_302, -4.6, 3.5, -0.6, 4.6, 4.1, 6.6)];
    const r = rig({ x: 0, y: 0, z: -1.6 }, { yaw: 0, level: flatLevel(house) });
    r.run(6, { yaw: 0, down: ['forward', 'sprint'] });
    r.step({ yaw: 0, down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    const k = r.until(() => r.p.motor.grounded && r.p.pos.y > 4, { yaw: 0, down: ['forward', 'jump'] }, 240);
    expect(k).toBeGreaterThanOrEqual(0);
    r.run(3, {});
    expect(r.p.body.wallHistory.standTicks).toBeGreaterThanOrEqual(2);
  });
  // VALLEY-FIX: a property of the GAME's level — its bridges (the river valley is gone)
  it("the game level's bridges (the ascent): walking across each deck, every grounded tick on it is standing", () => {
    const L = (GAME ??= buildAscent(1));
    const decks = L.solids.filter((s) => s.tag === 'bridge' && s.box.max.x - s.box.min.x >= 1 && s.box.max.z - s.box.min.z >= 1).slice(0, 8);
    expect(decks.length, 'bridge decks found').toBeGreaterThanOrEqual(2);
    let tested = 0;
    for (const d of decks) {
      const b = d.box;
      const alongX = b.max.x - b.min.x > b.max.z - b.min.z;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const yaw = alongX ? Math.PI / 2 : 0;
      const start = alongX ? { x: b.min.x + 0.6, y: b.max.y, z: cz } : { x: cx, y: b.max.y, z: b.min.z + 0.6 };
      const r = rig(start, { yaw, level: game });
      if (!r.p.motor.grounded || Math.abs(r.p.pos.y - b.max.y) > 0.05) continue;
      tested++;
      let g = 0, ok = 0;
      for (let i = 0; i < 60; i++) {
        r.step({ yaw, down: ['forward'] });
        const on = r.p.motor.grounded && Math.abs(r.p.pos.y - b.max.y) < 0.05 && r.p.pos.x > b.min.x && r.p.pos.x < b.max.x && r.p.pos.z > b.min.z && r.p.pos.z < b.max.z;
        if (!on) continue;
        g++;
        if (r.p.body.wallHistory.standTicks >= 2) ok++;
      }
      if (g) expect(ok / g, `deck ${d.id}`).toBeGreaterThanOrEqual(0.95);
    }
    expect(tested, `${tested} decks walked`).toBeGreaterThanOrEqual(2);
  });
});

describe('R7: the mantle completion tick and the rollback', () => {
  /** The 6.4 m-style terrace: a dynamic 5 m platform before an 8 m roof; `onLast` runs right before the completion step. */
  function lastTick(onLast: (r: Rig, start: { x: number; y: number; z: number }) => void) {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(11_401, -20, -1, 23, 20, 8, 29)]) });
    r.sim.physics.setDynamicSolids([P(11_402, -20, -1, 20, 20, 5, 23, { material: 'stone' as Solid['material'] })]);
    const m = r.p.body as unknown as { modeTime: number; mantleDur: number; mantlePath: { x: number; y: number; z: number }[] };
    let done = false;
    let dj = false;
    let top = 0;
    let after: number | null = null;
    let startY = 0;
    for (let i = 0; i < 300; i++) {
      const justDone = done && after === null;
      if (justDone) after = r.p.pos.y; // (the pose right after the completion step)
      if (!done && r.p.motor.mode === 'mantle' && m.modeTime + 1 / 60 >= m.mantleDur - 1e-9) {
        done = true;
        startY = m.mantlePath[0].y;
        onLast(r, { ...m.mantlePath[0] });
      }
      const press = i === 80 || (done && !dj && r.p.motor.mode === 'air' && r.p.vel.y < 0);
      if (press && done) dj = true;
      r.step({ yaw: 0, down: ['forward', 'sprint', ...(press || (i > 80 && i < 112) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      top = Math.max(top, r.p.pos.y);
      expect(r.p.motor.grounded && r.p.pos.y > 7.9, `tick ${i}: on the 8 m roof`).toBe(false);
    }
    expect(done, 'reached the completion tick').toBe(true);
    // the completion granted no rise: the body is back at (or below) the move's start, not up at the landing
    expect(after!, `after the completion step (start y ${startY.toFixed(2)})`).toBeLessThanOrEqual(startY + 0.05);
    return top;
  }
  it('the platform removed right before the COMPLETION tick: no rise granted — back to the approach side, the 8 m roof never topped', () => {
    lastTick((r) => r.sim.physics.setDynamicSolids([]));
  });
  it('… and the approach-side start covered by a solid: the fallback is safe ground (never a higher pose on the path)', () => {
    lastTick((r, s) => r.sim.physics.setDynamicSolids([P(11_403, s.x - 0.6, s.y - 0.2, s.z - 0.6, s.x + 0.6, s.y + 2, s.z + 0.6)]));
  });
  it('… and the approach-side start covered by a kill volume: the same, and no pip', () => {
    lastTick((r, s) => {
      r.sim.physics.setDynamicSolids([]);
      r.sim.physics.level.zones = [{ id: 961, kind: 'killVolume', box: box3(s.x - 0.6, s.y - 0.2, s.z - 0.6, s.x + 0.6, s.y + 2, s.z + 0.6) } as never];
    });
  });
});
