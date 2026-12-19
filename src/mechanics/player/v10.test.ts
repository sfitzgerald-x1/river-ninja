// Movement v3 "flow", item 0: ROUND TRUNKS (core Solid.shape 'cylinder'). Grounded contact never climbs or wall-runs a
// round trunk and off-centre runs deflect around it; a jump attaches from every bearing (the radial contact normal makes
// "head-on" mean "toward the axis from the contact point"); A / D orbit the trunk with the radial normal re-taken every
// step; the top is mantled from any bearing; a wall jump leaves along the radial normal.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { MotorMode } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { onTop, rig, type InputSpec, type Rig } from './testkit';

const R = BODY_SIZE.player.radius;
// NOTREE (user: "trees are scenery you collide with at the base"): a 'trunk' is collision only now, so the round-solid
// climbing mechanic is tested on a climbable round PILLAR (tag 'pillar'); the bamboo clump below stays a 'trunk'.
const round = (id: number, x: number, z: number, w: number, h: number, climbable = true, tag = 'pillar'): Solid => ({
  id,
  box: box3(x - w / 2, 0, z - w / 2, x + w / 2, h, z + w / 2),
  material: 'wood',
  climbable,
  tag,
  shape: 'cylinder',
});
const flat = (solids: Solid[]) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const SPEEDS: [string, InputSpec][] = [
  ['walk', { move: { x: 0, y: 0.4 } }],
  ['run', { down: ['forward'] }],
  ['sprint', { down: ['forward', 'sprint'] }],
];
const axisDist = (r: Rig, t: Solid) => Math.hypot(r.p.pos.x - (t.box.min.x + t.box.max.x) / 2, r.p.pos.z - (t.box.min.z + t.box.max.z) / 2);

/** Run / jump at a trunk at (0, 20) along `yaw`; `jumpAt` = distance from the axis to press Space (null: never). */
function approach(t: Solid, yaw: number, input: InputSpec, jumpAt: number | null, lateral = 0, steps = 240, from = 9) {
  const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const r = rig({ x: -f.x * from + side.x * lateral, y: 0, z: 20 - f.z * from + side.z * lateral }, { yaw, level: flat([t]) });
  const modes = new Set<MotorMode>();
  let invalid = 0;
  let jumped = -1;
  let entry: MotorMode | null = null;
  let prev: MotorMode = 'ground';
  for (let i = 0; i < steps; i++) {
    let spec: InputSpec = { ...input, yaw };
    if (jumpAt !== null && jumped < 0 && axisDist(r, t) <= jumpAt && r.p.motor.grounded) jumped = i;
    if (jumped >= 0) spec = { ...spec, down: [...(spec.down ?? []), 'jump'], ...(i === jumped ? { pressed: ['jump'] } : {}) };
    prev = r.p.motor.mode;
    r.step(spec);
    modes.add(r.p.motor.mode);
    if (r.p.motor.mode === 'climb' && entry === null) entry = prev;
    if (!r.sim.physics.isFree(r.p.bounds())) invalid++;
    if (jumped >= 0 && ['climb', 'ledgeHang', 'mantle'].includes(r.p.motor.mode)) break;
  }
  return { r, modes, invalid, entry, jumped };
}

describe('item 0: round trunks (cylinders) — grounded', () => {
  for (const w of [0.5, 0.7, 0.8])
    for (const [speed, input] of SPEEDS)
      it(`${w} m round trunk, ${speed} head-on for 4 s: never 'climb' / 'wallRun', stops at the bark, every pose free`, () => {
        const t = round(1001, 0, 20, w, 8);
        const { r, modes, invalid } = approach(t, 0, input, null, 0, 240, 4);
        expect(modes.has('climb')).toBe(false);
        expect(modes.has('wallRun')).toBe(false);
        expect(invalid).toBe(0);
        expect(r.p.pos.y).toBeLessThan(0.05);
        expect(axisDist(r, t)).toBeLessThan(w / 2 + R * Math.SQRT2 + 0.05);
      });
  it('a 1.4 m round bamboo clump (not climbable): sprinting head-on or glancing never wall-runs', () => {
    const clump = round(1002, 0, 20, 1.4, 6, false, 'trunk');
    for (const yaw of [0, 0.8]) {
      const { modes, invalid } = approach(clump, yaw, { down: ['forward', 'sprint'] }, null, 0, 180);
      expect(modes.has('wallRun')).toBe(false);
      expect(modes.has('climb')).toBe(false);
      expect(invalid).toBe(0);
    }
  });
  // (the body is an axis-aligned box 0.7 m wide: within ± 0.35 m of the axis its flat front meets the bark — a head-on
  // stop; further out its corner meets the round stem and the radial push-out slides it around)
  for (const lateral of [0.45, 0.6])
    it(`an off-centre run (${lateral} m off the axis) deflects smoothly around a 0.7 m round trunk and keeps going`, () => {
      const t = round(1003, 0, 20, 0.7, 8);
      const { r, modes, invalid } = approach(t, 0, { down: ['forward'] }, null, lateral, 150);
      expect(modes.has('climb') || modes.has('wallRun') || modes.has('wallSlide')).toBe(false);
      expect(invalid).toBe(0);
      expect(r.p.pos.z, 'got past the trunk').toBeGreaterThan(21.5);
      expect(r.p.body.speedXZ()).toBeGreaterThan(0.8 * MOVE.runSpeed);
    });
});

describe('item 0: round trunks — climbing', () => {
  it('a jump attaches from all 16 bearings at walk / run / sprint on 0.5 / 0.7 / 0.8 m round trunks — from the air, 0 invalid poses', () => {
    const misses: string[] = [];
    let total = 0;
    for (const w of [0.5, 0.7, 0.8])
      for (let d = 0; d < 16; d++)
        for (const [speed, input] of SPEEDS) {
          total++;
          const yaw = (d / 16) * Math.PI * 2;
          const t = round(1004, 0, 20, w, 5.5);
          // jump 0.9 m from the bark (0.3 m at a walk: a walking jump covers ≈ 0.7 m)
          const { modes, invalid, entry } = approach(t, yaw, input, w / 2 + R + (speed === 'walk' ? 0.3 : 0.9), 0, 300, speed === 'walk' ? w / 2 + R + 2 : 9);
          const ok = modes.has('climb') || modes.has('ledgeHang') || modes.has('mantle');
          if (!ok || invalid > 0 || (entry && entry !== 'air')) misses.push(`${w} dir ${d} ${speed}: ${[...modes].join(',')} invalid ${invalid} entry ${entry}`);
        }
    expect(misses, `${total - misses.length}/${total}: ${misses.join(' | ')}`).toEqual([]);
  });
  const climbing = (w: number, bearing: number, h = 8) => {
    const t = round(1005, 0, 20, w, h);
    const { r } = approach(t, bearing, { down: ['forward'] }, w / 2 + R + 0.9, 0, 200);
    expect(r.p.motor.mode).toBe('climb');
    return { r, t };
  };
  for (const [key, sx] of [
    ['D', 1],
    ['A', -1],
  ] as const)
    it(`${key} orbits a 0.7 m round trunk: the bearing turns, the body stays seated against the bark, the normal stays radial`, () => {
      const { r, t } = climbing(0.7, 0);
      const cx = 0;
      const cz = 20;
      const b0 = Math.atan2(r.p.pos.x - cx, r.p.pos.z - cz);
      let turned = 0;
      let prevB = b0;
      for (let i = 0; i < 120; i++) {
        r.step({ move: { x: sx, y: 0 } });
        expect(r.p.motor.mode).toBe('climb');
        expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
        const b = Math.atan2(r.p.pos.x - cx, r.p.pos.z - cz);
        turned += Math.atan2(Math.sin(b - prevB), Math.cos(b - prevB));
        prevB = b;
        const d = axisDist(r, t);
        expect(d).toBeGreaterThan(0.35 + R - 0.01);
        expect(d).toBeLessThan(0.35 + R * Math.SQRT2 + 0.06);
        const n = r.p.view().wallNormal!;
        const rad = { x: (r.p.pos.x - cx) / d, z: (r.p.pos.z - cz) / d };
        expect(n.x * rad.x + n.z * rad.z).toBeGreaterThan(0.99);
      }
      expect(Math.abs(turned), `orbited ${((turned * 180) / Math.PI).toFixed(0)}°`).toBeGreaterThan(Math.PI / 2);
    });
  it('W climbs and S descends on a round trunk', () => {
    const { r } = climbing(0.7, 0);
    const y0 = r.p.pos.y;
    r.run(30, { move: { x: 0, y: 1 } });
    expect(r.p.pos.y).toBeGreaterThan(y0 + 0.5);
    const y1 = r.p.pos.y;
    r.run(20, { move: { x: 0, y: -1 } });
    expect(r.p.pos.y).toBeLessThan(y1 - 0.3);
  });
  for (let k = 0; k < 8; k++)
    it(`bearing ${k * 45}°: climb a 0.7 m / 5.5 m round trunk and mantle onto its top, standing on it`, () => {
      const { r, t } = climbing(0.7, (k * Math.PI) / 4, 5.5);
      const n = r.until(() => onTop(r, 5.5, (s) => s.id === t.id), { move: { x: 0, y: 1 } }, 300);
      expect(n, `stuck at ${JSON.stringify(r.p.pos)} in ${r.p.motor.mode}`).toBeGreaterThan(0);
    });
  it('16 bearings (22.5° steps) × 0.5 / 0.7 / 0.8 m round trunks: jump → climb → MANTLE → stand on the top, still standing 1 s after releasing', () => {
    const misses: string[] = [];
    for (const w of [0.5, 0.7, 0.8])
      for (let k = 0; k < 16; k++) {
        const t = round(1006, 0, 20, w, 5.5);
        const { r } = approach(t, (k * Math.PI) / 8, { down: ['forward'] }, w / 2 + R + 0.9, 0, 200);
        const seen: MotorMode[] = [r.p.motor.mode];
        const n = r.until(() => onTop(r, 5.5, (s) => s.id === t.id), () => {
          if (seen.at(-1) !== r.p.motor.mode) seen.push(r.p.motor.mode);
          return { move: { x: 0, y: 1 } };
        }, 300);
        r.run(60); // release everything for 1 s
        const standing = onTop(r, 5.5, (s) => s.id === t.id);
        if (n < 0 || !seen.includes('mantle') || !standing) misses.push(`${w} m @ ${k * 22.5}°: ${seen.join('>')} standing ${standing}`);
      }
    expect(misses, misses.join(' | ')).toEqual([]);
  });
  it('S + Space off a round trunk: the wall jump leaves along the radial normal (from any bearing after an orbit)', () => {
    const { r } = climbing(0.7, 0.6);
    r.run(25, { move: { x: 1, y: 0 } }); // orbit somewhere else first
    r.step({}); // (a jump DURING sideways climbing keeps the sideways climb speed, as on a flat face)
    const n = { ...r.p.view().wallNormal! } as Vec3;
    const facing = Math.atan2(-n.x, -n.z); // the camera looks at the trunk: S = away from it
    r.step({ down: ['jump'], pressed: ['jump'], move: { x: 0, y: -1 }, yaw: facing });
    const v = r.p.vel;
    const h = Math.hypot(v.x, v.z);
    expect(h).toBeGreaterThan(1);
    expect((v.x * n.x + v.z * n.z) / h).toBeGreaterThan(0.95);
  });
});
