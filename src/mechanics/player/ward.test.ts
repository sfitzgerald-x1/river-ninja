// WARD (user: "Boss ward: fire for the Empress, ink veil for the Ronin, only during the fight"): Fort.wards become
// dynamic solids tagged 'ward' while the boss is engaged. A ward COLLIDES like any solid but is never a parkour surface:
// no wall run, wall jump / cling, ledge grab, mantle, vault or climb on it — never a height source.
import { describe, expect, it } from 'vitest';
import type { Level, River, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const PARKOUR = new Set(['wallRun', 'wallSlide', 'ledgeHang', 'mantle', 'climb']);
const wardWall = (ward: boolean, h = 8): Solid => ({ id: 3101, box: box3(0.75, -5, -4, 0.95, h, 16), material: 'stone', ...(ward ? { tag: 'ward' } : {}) }) as Solid;
function modes(r: Rig, n: number, spec: (t: number) => Parameters<Rig['step']>[0]) {
  const seen = new Set<string>();
  let vaulted = false;
  for (let t = 0; t < n; t++) {
    r.step(spec(t));
    seen.add(r.p.body.mode);
    vaulted ||= (r.p.body as unknown as { vaulting: boolean }).vaulting;
  }
  return { seen, vaulted };
}
/** reach.ts's along-run (a plain wall along +z, face at x 1), here beside a 12 m gap (z 3…15): sprint in at 20°, jump
 *  just before the face, hold Space while rising — a wall run on a plain wall. */
function runAlong(ward: boolean) {
  const wall = { id: 3101, box: box3(1, -12, -10, 1.6, 8, 40), material: 'plaster', ...(ward ? { tag: 'ward' } : {}) } as Solid;
  const level = (l: Level) => {
    flatLevel([wall])(l);
    l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => (z < 3 || z > 15 ? 0 : -10));
  };
  const a = (20 * Math.PI) / 180;
  const r = rig({ x: 1 - 7 * Math.sin(a), y: 0, z: 2 - 7 * Math.cos(a) }, { yaw: a, level });
  const seen = new Set<string>();
  let jumped = false;
  for (let i = 0; i < 200; i++) {
    const press = !jumped && r.p.motor.grounded && 1 - r.p.pos.x <= 0.35 + 1.2 * Math.sin(a) + 0.2;
    if (press) jumped = true;
    const hold = jumped && r.p.vel.y > 0;
    r.step({ yaw: a, down: press || hold ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
    seen.add(r.p.body.mode);
  }
  return { seen, jumped };
}

describe('WARD: a ward face is not a surface for parkour', () => {
  it('the control (tag unset): a sprint-jump along the wall over the 12 m gap wall-runs, as today', () => {
    const c = runAlong(false);
    expect(c.jumped).toBe(true);
    expect(c.seen.has('wallRun')).toBe(true);
  });
  it('a ward: the same sprint-jump never wall-runs, clings, hangs, mantles or climbs', () => {
    const { seen } = runAlong(true);
    for (const m of PARKOUR) expect(seen.has(m), m).toBe(false);
  });
  it('a jump at the ward from every feet height 0–8 m: no cling, no grab, no mantle (the control grabs somewhere)', () => {
    let controlGrabs = 0;
    for (const ward of [true, false])
      for (let h = 0; h <= 8; h += 0.25) {
        const r = rig({ x: 0, y: h, z: -2 }, { yaw: Math.PI / 2, level: flatLevel([wardWall(ward)]) });
        const { seen } = modes(r, 90, (t) => ({ yaw: Math.PI / 2, down: ['forward', 'jump'], pressed: t === 0 ? ['jump'] : [] }));
        const parkour = [...PARKOUR].filter((m) => seen.has(m));
        if (ward) expect(parkour, `ward, feet ${h} m`).toEqual([]);
        else if (parkour.length) controlGrabs++;
      }
    expect(controlGrabs).toBeGreaterThan(0);
  });
  it('a low ward (1.1 m) at a sprint: no vault, no mantle — he stops against it', () => {
    const low = { id: 3102, box: box3(-5, 0, 2, 5, 1.1, 2.3), material: 'stone', tag: 'ward' } as Solid;
    const r = rig({ x: 0, y: 0, z: -4 }, { yaw: 0, level: flatLevel([low]) });
    const { seen, vaulted } = modes(r, 90, () => ({ yaw: 0, down: ['forward', 'sprint'] }));
    expect(vaulted).toBe(false);
    for (const m of PARKOUR) expect(seen.has(m), m).toBe(false);
    expect(r.p.pos.z).toBeLessThan(2);
    expect(r.p.pos.y).toBeLessThan(0.1);
  });
});

describe('WARD: never a height source', () => {
  it('dropped onto a ward slab\u2019s top (0.4 m thick, 4 m tall): not grounded there, shed across its short side within 0.5 s', () => {
    const slab = { id: 3106, box: box3(-10, 0, -0.2, 10, 4, 0.2), material: 'stone', tag: 'ward' } as Solid;
    const r = rig({ x: 3, y: 4.3, z: 0.05 }, { yaw: 0, settle: 0, level: flatLevel([slab]) } as never);
    let onTop = 0;
    let off = -1;
    for (let i = 0; i < 60; i++) {
      r.step({ yaw: 0 });
      if (r.p.body.grounded && r.p.pos.y > 3.9) onTop++;
      if (off < 0 && r.p.pos.y < 0.1 && r.p.body.grounded) off = i;
    }
    expect(onTop).toBe(0);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThanOrEqual(45);
    expect(Math.abs(r.p.pos.x - 3)).toBeLessThan(0.2); // (across, not along the slab)
  });
  // (the second review's should-fix: EXACT dead centre, facing along the slab, was carried 10.9 m along the top)
  for (const yaw of [Math.PI / 2, -Math.PI / 2, 0, Math.PI])
    it(`dropped onto a ward top at EXACT dead centre, facing yaw ${yaw.toFixed(2)}: shed across within 0.5 s, never along it`, () => {
      const slab = { id: 3107, box: box3(-10, 0, -0.2, 10, 4, 0.2), material: 'stone', tag: 'ward' } as Solid;
      const r = rig({ x: 0, y: 4.3, z: 0 }, { yaw, settle: 0, level: flatLevel([slab]) } as never);
      let first = -1;
      let last = -1;
      for (let i = 0; i < 90; i++) {
        r.step({ yaw });
        if (first < 0 && r.p.pos.y < 4.05) first = i;
        if (r.p.pos.y > 3.9) last = i;
      }
      expect(first).toBeGreaterThanOrEqual(0);
      expect(last - first).toBeLessThanOrEqual(30);
      expect(Math.abs(r.p.pos.x)).toBeLessThan(0.2); // (across the short side, not along the slab)
      expect(r.p.body.grounded && r.p.pos.y < 0.1).toBe(true);
    });
});

describe('WARD: the confirmations', () => {
  it('(1) a Phase step into a ward that went solid THIS step ends at its face (ground and air)', () => {
    for (const air of [false, true]) {
      const { combat } = createCombatKit();
      const r = rig({ x: 0, y: air ? 3 : 0, z: 0 }, { yaw: 0, combat, level: flatLevel([]) });
      (r.p as unknown as { grantAbility(id: string): void }).grantAbility('phase');
      if (air) r.step({ yaw: 0 });
      const ward = { id: 3103, box: box3(-5, -1, 3, 5, 8, 3.5), material: 'stone', tag: 'ward' } as Solid;
      r.sim.physics.setDynamicSolids([ward]);
      r.step({ yaw: 0, down: ['forward', 'ability3'], pressed: ['ability3'] });
      expect(r.p.pos.z, air ? 'air' : 'ground').toBeLessThanOrEqual(3 - 0.35 + 1e-6);
      expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
    }
  });
  it('(2) a player 0.2 m inside a ward slab on the tick it goes solid ends beside it — never on top, never lifted', () => {
    for (const side of [-1, 1]) {
      // the slab z 1…1.4; the body (radius 0.35) placed 0.2 m into it from either side
      const z0 = side < 0 ? 1 - 0.35 + 0.2 : 1.4 + 0.35 - 0.2;
      const r = rig({ x: 0, y: 0, z: z0 }, { yaw: 0, level: flatLevel([]) });
      const y0 = r.p.pos.y;
      r.sim.physics.setDynamicSolids([{ id: 3104, box: box3(-5, -1, 1, 5, 4, 1.4), material: 'stone', tag: 'ward' } as Solid]);
      for (let t = 0; t < 30; t++) r.step({ yaw: 0 });
      expect(r.sim.physics.isFree(r.p.bounds()), `side ${side}`).toBe(true);
      expect(r.p.pos.y).toBeLessThanOrEqual(y0 + 0.05);
      expect(Math.abs(r.p.pos.z - z0)).toBeLessThanOrEqual(1);
    }
  });
  it('(3) a ward across a water channel ends a run at its face exactly as a plain wall does: no lift, no snag, never past it', () => {
    const band = (z0: number, z1: number, s: number): River => ({ points: [{ x: -40, y: (z0 + z1) / 2 }, { x: 40, y: (z0 + z1) / 2 }], widths: [z1 - z0, z1 - z0], surfaceY: [s, s], flow: 0 });
    const runInto = (tag: string | undefined) => {
      const wall = { id: 3105, box: box3(-10, -3, 5, 10, 8, 5.4), material: 'stone', ...(tag ? { tag } : {}) } as Solid;
      const level = (l: Level) => {
        flatLevel([wall])(l);
        l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, (_x, z) => (z < 0 || z > 9 ? 0.3 : -2));
        l.rivers = [band(0, 9, 0)];
      };
      const r = rig({ x: 0, y: 0.3, z: -6 }, { yaw: 0, level });
      let ran = false;
      let maxYOverWater = -Infinity;
      let maxZ = -99;
      const trace: string[] = [];
      for (let t = 0; t < 90; t++) {
        r.step({ yaw: 0, down: ['forward', 'sprint'] });
        ran ||= r.p.body.skimming;
        if (ran && r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)) maxYOverWater = Math.max(maxYOverWater, r.p.pos.y);
        maxZ = Math.max(maxZ, r.p.pos.z);
        trace.push(`${r.p.body.mode} ${r.p.pos.y.toFixed(4)} ${r.p.pos.z.toFixed(4)}`);
      }
      return { ran, maxYOverWater, maxZ, trace };
    };
    const ward = runInto('ward');
    const plain = runInto(undefined);
    expect(ward.ran).toBe(true);
    expect(ward.maxYOverWater).toBeLessThanOrEqual(0 + 1e-6); // never lifted off the surface
    expect(ward.maxZ).toBeLessThanOrEqual(5 - 0.35 + 1e-6);
    expect(ward.trace).toEqual(plain.trace); // (at the face: the run stops, one sinking tick, then he swims — as at any wall)
  });
});
