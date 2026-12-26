// Tests for the fourth hidden shuriken (id 704, the winter cave behind D5) AND the end-to-end row over ALL
// live finds on buildJourney(1): pause menu count (Finds.secrets()), survival across death, and save/load round-trip.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Finds, JOURNEY_SECRETS, findProblems } from '../../game/finds';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { MOURNERS } from './mourners';
import { WINTER_FIND, WINTER_FIND_ON } from './winterFind';

const T = 180_000;
const W = WINTER_FIND;

function pointInPoly(x: number, z: number, poly: readonly { x: number; z: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, zi = poly[i].z, xj = poly[j].x, zj = poly[j].z;
    if (((zi > z) !== (zj > z)) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function makeInput(cameraYaw: number, forward: number, jump = false, jumpHeld = false, sprint = false): InputState {
  const s = emptyInput();
  s.cameraYaw = cameraYaw;
  s.move = { x: 0, y: forward };
  s.pressed.jump = jump;
  s.down.jump = jumpHeld || jump;
  s.down.sprint = sprint;
  return s;
}

describe('the fourth hidden shuriken (id 704, cave behind D5)', () => {
  const L: Level = buildJourney(1);
  const phys = new PhysicsWorld(L);
  const find704 = (L.finds ?? []).find((f) => f.id === W.id)!;

  it('keeps the old spur and its IDs (-3400..-3403), well away from the new stone', () => {
    expect(find704).toBeDefined();
    expect(find704.kind).toBe('shuriken');
    expect(findProblems(L)).toEqual([]);
    const mine = L.solids.filter((s) => s.group === W.group);
    expect(mine.map((s) => s.id)).toEqual([-3400, -3401, -3402, -3403]);
    expect(new Set(L.solids.map((s) => s.id)).size).toBe(L.solids.length);
    // Clear of all hunts
    for (const h of L.hunts ?? []) {
      for (const s of mine) {
        const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
        expect(pointInPoly(cx, cz, h.bounds)).toBe(false);
      }
    }
    // Clear of Mourners' Graveyard and unrelated enemies (the niche is for the blue heavy).
    expect(Math.hypot(find704.pos.x - MOURNERS.oval.x, find704.pos.z - MOURNERS.oval.z)).toBeGreaterThan(80);
    for (const e of L.spawns.enemies) {
      if (e.id === 2438 && e.class === 'heavy') continue;
      expect(Math.hypot(e.pos.x - find704.pos.x, e.pos.z - find704.pos.z), `enemy #${e.id}`).toBeGreaterThan(16);
    }
  }, T);

  it('can no longer be seen from the snowy winter trail (forest-trail-L0-X1)', () => {
    const target = { x: find704.pos.x, y: find704.pos.y + 0.6, z: find704.pos.z };
    for (const [vx, vz] of [[8.4, 669.3], [2.7, 670.7]] as const) {
      const eye = { x: vx, y: phys.terrainHeight(vx, vz) + 1.6, z: vz };
      expect(phys.lineOfSight(eye, target), `LOS from (${vx}, ${vz})`).toBe(false);
    }
  }, T);

  it('THE REAL PLAYER can still climb the ledges and run the wall, but neither that nor jumping awards 704; falling costs 0 HP', () => {
    const total = (L.finds ?? []).length;
    // 1. Control: jumping straight from ground beside the overlook top never picks up 704
    {
      const sim = new Sim(L);
      const start = { x: -4.2, y: phys.terrainHeight(-4.2, 667.0), z: 667.0 };
      const p = createPlayer({ spawn: start, yaw: -Math.PI / 2 });
      sim.add(p);
      const finds = Finds.of(L, null, total);
      for (let i = 0; i < 120; i++) {
        sim.step(makeInput(-Math.PI / 2, i < 40 ? 1 : 0, i === 20 || i === 38, (i >= 20 && i <= 34) || (i >= 38 && i <= 52)), FIXED_DT);
        finds.step(p, sim.physics, sim.events);
      }
      expect(finds.takenIds(), 'ground jump must not take 704').toEqual([]);
    }

    // 2. Real climb: ground -> ledge 1 -> ledge 2 -> wall-run +x face -> overlook top.
    const perch = L.solids.find(s => s.tag === 'winter-find-top')!.box.max.y;
    {
      const sim = new Sim(L);
      const start = { x: -1.6, y: phys.terrainHeight(-1.6, 660.7), z: 660.7 };
      const p = createPlayer({ spawn: start, yaw: -Math.PI / 2 });
      sim.add(p);
      const finds = Finds.of(L, null, total);
      let reached = false;
      const tickAll = (steps: number, fn: (i: number) => InputState) => {
        for (let i = 0; i < steps; i++) {
          sim.step(fn(i), FIXED_DT);
          finds.step(p, sim.physics, sim.events);
          if (Math.hypot(p.pos.x + 6.2, p.pos.z - 666.9) < 1 && Math.abs(p.pos.y - perch) < 2) reached = true;
        }
      };
      // Jump up onto ledge 1 (-5.4..-3.0, z 659.5..661.9, +1.85 m)
      tickAll(55, (i) => makeInput(-Math.PI / 2, p.pos.x > -4.2 ? 1 : 0, i === 6, i >= 6 && i <= 20, true));
      expect(p.pos.y, 'landed on ledge 1').toBeGreaterThan(start.y + 1.5);

      // Jump up onto ledge 2 (-8.0..-5.4, z 659.5..661.9, +3.65 m)
      tickAll(65, (i) => makeInput(-Math.PI / 2, p.pos.x > -6.8 ? 1 : 0, i === 4 || i === 22, (i >= 4 && i <= 18) || (i >= 22 && i <= 36), true));
      expect(p.pos.y, 'landed on ledge 2').toBeGreaterThan(start.y + 3.3);

      // Sprint & jump from ledge 2 to the +x wall-run face (x -9.3, z 661.5..667.8), wall-run north, and leap onto overlook top
      let jumpedWall = false;
      tickAll(130, (i) => {
        if (p.pos.z < 662.2) {
          const toWall = yawOf({ x: -8.95 - p.pos.x, y: 0, z: 662.8 - p.pos.z });
          return makeInput(toWall, 1, i === 6, i >= 6 && i <= 18, true);
        }
        if (p.pos.z < 665.6) {
          const needJump = !jumpedWall && p.pos.z > 664.4;
          if (needJump) jumpedWall = true;
          return makeInput(-0.18, 1, needJump, needJump, true);
        }
        const toFind = yawOf({ x: -6.2 - p.pos.x, y: 0, z: 666.9 - p.pos.z });
        return makeInput(toFind, 1, false, false, true);
      });
      expect(reached).toBe(true);
      expect(finds.takenIds()).not.toContain(W.id);

      // 3. Falling off the overlook top back to the snow costs 0 HP
      const hpBefore = p.hp();
      tickAll(90, () => makeInput(Math.PI / 2, 1, false, false, true));
      expect(p.pos.y, 'fell back to snow').toBeLessThan(perch - 3);
      expect(p.hp(), 'falling costs 0 HP').toBe(hpBefore);
    }
  }, T);

  it('ALL LIVE FINDS on buildJourney(1): in pause menu count (Finds.secrets()), survive death, and survive save & load', () => {
    const live = L.finds ?? [];
    expect(live.length).toBeGreaterThanOrEqual(3);
    expect(live.length).toBeLessThanOrEqual(JOURNEY_SECRETS.shuriken);
    expect(live.map((f) => f.id)).toContain(701);
    expect(live.map((f) => f.id)).toContain(703);
    expect(live.map((f) => f.id)).toContain(704);

    const sim = new Sim(L);
    const p = createPlayer({ spawn: { x: 0, y: phys.terrainHeight(0, 0), z: 0 }, yaw: 0 });
    sim.add(p);

    // Pause menu starts at 0 / live.length
    const f1 = Finds.of(L, null, live.length);
    expect(f1.secrets()).toEqual([{ kind: 'shuriken', found: 0, total: live.length }]);

    // Collect every live find on buildJourney(1)
    for (const q of live) {
      Object.assign(p.pos, q.pos);
      expect(f1.step(p, sim.physics, sim.events), `take find #${q.id}`).toBe(true);
    }
    expect(f1.takenIds().sort((a, b) => a - b)).toEqual(live.map((q) => q.id).sort((a, b) => a - b));
    expect(f1.secrets()).toEqual([{ kind: 'shuriken', found: live.length, total: live.length }]);

    // Survives death (re-visiting after respawn does not re-take or lose count)
    for (const q of live) {
      Object.assign(p.pos, q.pos);
      expect(f1.step(p, sim.physics, sim.events), `find #${q.id} already taken`).toBe(false);
    }
    expect(f1.secrets()).toEqual([{ kind: 'shuriken', found: live.length, total: live.length }]);

    // Survives save & load round-trip
    const saved = f1.saved();
    const f2 = Finds.of(L, { finds: saved.finds, startShurikens: saved.startShurikens } as never, live.length);
    expect(f2.secrets()).toEqual([{ kind: 'shuriken', found: live.length, total: live.length }]);
    expect(f2.takenIds().sort((a, b) => a - b)).toEqual(live.map((q) => q.id).sort((a, b) => a - b));
    expect(f2.saved()).toEqual(saved);
  }, T);

  it('switched off: leaves no solid and no find 704', () => {
    const was = WINTER_FIND_ON.on;
    WINTER_FIND_ON.on = false;
    try {
      const off = buildJourney(1);
      expect(off.solids.filter((s) => s.group === W.group)).toEqual([]);
      expect((off.finds ?? []).filter((f) => f.id === W.id)).toEqual([]);
    } finally {
      WINTER_FIND_ON.on = was;
    }
  }, T);
});
