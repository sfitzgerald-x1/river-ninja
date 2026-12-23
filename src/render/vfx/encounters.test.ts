import { beforeEach, expect, it } from 'vitest';
import * as T from 'three';
import { Encounters } from './encounters';
import { BurstMask } from './cover';
import { type Batch, Stamp } from './ink';
import type { LowFire } from './lowFire';

// Read the instance stream without allocating WebGL resources or painting a DOM canvas.
function stream() {
  const list: { transform: T.Matrix4; alpha: number; kind: number; arc: number }[] = [];
  const batch = { add(m: T.Matrix4, _color: T.Color, alpha: number, kind: number, arc: number) {
    list.push({ transform: m.clone(), alpha, kind, arc });
  } } as Batch;
  return { batch, list };
}
const camera = new T.PerspectiveCamera(55, 16 / 9, 0.05, 300);
const center = new T.Vector3(), up = new T.Vector3(0, 1, 0);
const stamps = stream(), ribbons = stream(), decals = stream();
const fx = new Encounters(camera, stamps.batch, ribbons.batch, decals.batch);
/** The flames of the enemies' fire (lowFire.ts), as they are handed over. */
const flames: { x: number; y: number; z: number; w: number; h: number }[] = [];
fx.low = { add: (x: number, y: number, z: number, _seed: number, w: number, h: number) => { flames.push({ x, y, z, w, h }); } } as unknown as LowFire;
beforeEach(() => {
  flames.length = 0; fx.clearTo = undefined; fx.water = undefined; fx.clear(); camera.position.set(0, 2, 6.5); camera.lookAt(center); fx.begin(1.2);
  stamps.list.length = ribbons.list.length = decals.list.length = 0;
});

it('keeps a full radius fire boundary to the last tick and removes it at expiry', () => {
  const normal = new T.Vector3(0, 1, 0.23).normalize();
  fx.fire(center, 2.4, normal, 0);
  expect(ribbons.list).toHaveLength(0); expect(stamps.list).toHaveLength(0);
  fx.fire(center, 2.4, normal, 0.001);
  const ring = ribbons.list[0], axis = new T.Vector3();
  expect(ring.arc).toBeCloseTo(2 * Math.PI); expect(ring.alpha).toBe(1);
  for (const i of [0, 1]) {
    axis.setFromMatrixColumn(ring.transform, i);
    expect(axis.length()).toBeCloseTo(2.4); expect(axis.dot(normal)).toBeCloseTo(0);
  }
  // No smoke puffs over the tongues (its glow is a ground decal): tongues of brushed fire (Rise) and dry ash (Brush).
  expect(stamps.list.some(s => s.kind === Stamp.Mist)).toBe(false);
  expect(stamps.list.some(s => s.kind === Stamp.Rise)).toBe(true);
  expect(stamps.list.length).toBeLessThanOrEqual(115);
});

it('preserves zone duration through hit stop, updates in place and clears quenched paint immediately', () => {
  fx.ignite(1, center, 1, 2, true); fx.ignite(1, center, 1, 2, true);
  fx.ignite(2, center, 2, 0.8, true); fx.hazards(0);
  expect(ribbons.list).toHaveLength(8); ribbons.list.length = 0;
  fx.hazards(0); expect(ribbons.list).toHaveLength(8); ribbons.list.length = 0;
  fx.hazards(0.81); expect(ribbons.list).toHaveLength(4); ribbons.list.length = 0;
  fx.extinguish(1); fx.hazards(0); expect(ribbons.list).toHaveLength(0);
});

it('uses a contracting blue window independent of boss orientation', () => {
  fx.exposed(center, 2.2, 0.75); fx.exposed(center, 2.2, 0.25);
  expect(ribbons.list[0].arc).toBeCloseTo(3 * ribbons.list[1].arc);
  expect(ribbons.list[0].transform.elements[13]).toBeGreaterThan(2.2);
});

it('renders both cleavers with opposite inclinations and suppresses near-camera fire and spectral paint', () => {
  fx.cleavers(center, 0.6, 2.2, 0.35);
  expect(ribbons.list).toHaveLength(6);
  expect(ribbons.list[0].arc).toBeCloseTo(-ribbons.list[3].arc);
  fx.fireball(camera.position, up); fx.spectral(camera.position, 0, true);
  expect(stamps.list).toHaveLength(0);
  // A dragon bolt through the lens: its 2 m tail is still visible further down, but nothing paints near the eye.
  fx.dragonBolt(camera.position, up);
  const p = new T.Vector3();
  for (const s of stamps.list) expect(p.setFromMatrixPosition(s.transform).distanceTo(camera.position)).toBeGreaterThan(0.35);
});

it.each([-1, 1])('leans both Phase swipes along direction %i and trails behind the arrival', sign => {
  const dir = new T.Vector3(sign * 4, 0, 0);
  fx.step(center, dir, 0.25, false); fx.step(dir, dir, 0.25, true);
  const [depart, arrive] = stamps.list.filter(s => s.kind === Stamp.Rift);
  expect(Math.sign(depart.transform.elements[4])).toBe(sign);
  expect(Math.sign(arrive.transform.elements[4])).toBe(sign);
  const streaks = stamps.list.filter(s => Math.abs(s.transform.elements[0]) > 2 && s.kind === Stamp.Brush);
  expect(streaks).toHaveLength(6);
  for (const s of streaks) expect(s.transform.elements[12] * sign).toBeGreaterThan(0);
  for (const s of streaks) expect(s.transform.elements[12] * sign).toBeLessThan(4);
});

it('keeps all study transforms finite even along the view axis', () => {
  fx.levitate(center, 2.1, 0.86); fx.rush(center, camera.position, 0.95, false);
  const open = new BurstMask(); open.open(center);
  fx.burst(center, 1.4, 0.56, open); fx.step(center, center, 0.12, true);
  fx.playerBolt(center, up); fx.playerBolt(center, camera.position.clone().sub(center));
  fx.fireball(center, up); fx.spectral(center, 1, false);
  fx.dragonCast(center, 0.7, 2.1, 0.6); fx.dragonBolt(center, up); fx.dragonBolt(center, camera.position.clone().sub(center));
  for (const list of [stamps.list, ribbons.list]) {
    expect(list.length).toBeGreaterThan(0);
    for (const { transform } of list) expect(transform.elements.every(Number.isFinite)).toBe(true);
  }
});

it('coils the casting dragon up from the right palm and grows it with the windup', () => {
  const yaw = 0.7, at = (power: number) => {
    stamps.list.length = 0; fx.dragonCast(center, yaw, 2.1, power);
    const ys = stamps.list.map(s => s.transform.elements[13]);
    return { n: stamps.list.length, top: Math.max(...ys) };
  };
  const early = at(0.1), late = at(1);
  expect(late.top - early.top).toBeGreaterThan(0.8);
  // The palm flame sits at her right hand: rightFromYaw(yaw) is (−cos, 0, sin).
  stamps.list.length = 0; fx.dragonCast(center, yaw, 2.1, 0.5);
  const palm = stamps.list.find(s => s.kind === Stamp.Mist)!.transform.elements;
  const dx = palm[12] - center.x, dz = palm[14] - center.z;
  expect(dx * -Math.cos(yaw) + dz * Math.sin(yaw)).toBeCloseTo(0.407, 2);
  expect(dx * Math.sin(yaw) + dz * Math.cos(yaw)).toBeCloseTo(0.368, 2);
  expect(palm[13] - center.y).toBeCloseTo(1.549, 3);
  // The 1.8 m Empress: no clamp by height, the measured held palm exactly.
  stamps.list.length = 0; fx.dragonCast(center, yaw, 1.8, 0.5);
  expect(stamps.list.find(s => s.kind === Stamp.Mist)!.transform.elements[13] - center.y).toBeCloseTo(1.549, 4);
});

it('streams the dragon bolt behind its head, with the head leading the flight', () => {
  const dir = new T.Vector3(1, 0, 0);
  fx.dragonBolt(center, dir);
  const xs = stamps.list.map(s => s.transform.elements[12] - center.x);
  expect(Math.max(...xs)).toBeLessThan(0.8); // the muzzle leads by about one head length
  expect(Math.min(...xs)).toBeLessThan(-1.6);
  // A readable head on a budget: 18 body + 2 mane + 12 head stamps.
  expect(stamps.list.length).toBeGreaterThan(20); expect(stamps.list.length).toBeLessThanOrEqual(40);
});

it('anchors the dragon to her raised position but the heat shimmer to the ground below', () => {
  const raised = center.clone().setY(2.5);
  fx.dragonCast(raised, 0, 2.1, 0.8, 0);
  const mists = stamps.list.filter(s => s.kind === Stamp.Mist).map(s => s.transform.elements[13]);
  expect(Math.max(...mists)).toBeGreaterThan(2.5 + 1.5); // the palm flame
  expect(Math.min(...mists)).toBeLessThan(0.5); // the shimmer
});

it('lays nothing on the ground under her charge: the dragon in her hand says it', () => {
  for (const power of [0.2, 0.6, 1]) { decals.list.length = ribbons.list.length = 0; fx.dragonCast(center.clone().setY(2.5), 0, 2.1, power, -0.5); expect(decals.list).toHaveLength(0); expect(ribbons.list).toHaveLength(0); }
});

// Sol on #440 (class 4): her A2 repro had 37 live patches against 24 paint slots, a 2.50 m disc at (-13.367, 30, 226)
// unpainted. The live patches from that repro, laid out round that disc (its exact centre among them).
it('paints every live patch at once — 37 of them (her A2 repro): the pool grows, a live patch is never dropped', () => {
  camera.position.set(-13.4, 38, 240); camera.lookAt(-13.367, 30, 226); fx.begin(1.2);
  const snaps = Array.from({ length: 37 }, (_, i) => ({
    id: 100 + i, faction: 'enemy' as const, pos: { x: -13.367 + ((i % 7) - 3) * 2.6, y: 30, z: 226 + (Math.floor(i / 7) - 2) * 2.6 },
    duration: 6, radius: 1.25, age: 1, dangerStart: 0.5, hurtHeight: 0.6 }));
  expect(snaps.some(p => Math.abs(p.pos.x + 13.367) < 1e-9 && p.pos.z === 226)).toBe(true);
  for (let frame = 0; frame < 2; frame++) {
    flames.length = 0;
    fx.hazards(1 / 60, snaps as never);
    for (const p of snaps) {
const painted = flames.filter(f => Math.hypot(f.x - p.pos.x, f.z - p.pos.z) < 1.25).length > 8;
      expect(painted, `patch ${p.id} at ${p.pos.x.toFixed(2)}, ${p.pos.z.toFixed(2)} (frame ${frame})`).toBe(true);
    }
  }
});

// Sol on #440 (class 3): lit by the SAME test as its damage (fire.ts: lit once time + 1e-9 >= born + grace).
it('paints a patch lit exactly when the mechanics count it lit: at age 0.4999999999999982 of a 0.5 s grace it burns', () => {
  const snap = (age: number) => [{ id: 5, faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, duration: 4, radius: 1.2, age, dangerStart: 0.5, hurtHeight: 0.6 }];
  fx.hazards(0, snap(0.4999999999999982) as never);
  expect(flames.length).toBeGreaterThan(0); // the tick it takes a pip: drawn burning
  fx.clear(); stamps.list.length = ribbons.list.length = decals.list.length = flames.length = 0;
  fx.hazards(0, snap(0.4999) as never);
  expect(flames).toHaveLength(0); // still its grace: catching
});

it('reads the mechanics\' own lit state when the patch carries it (FireZoneView.lit), as-is', () => {
  const snap = (age: number, lit: boolean) => [{ id: 6, faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, duration: 4, radius: 1.2, age, dangerStart: 0.5, hurtHeight: 0.6, lit }];
  fx.hazards(0, snap(0.45, true) as never); expect(flames.length).toBeGreaterThan(0); // lit says burning: burning
  fx.clear(); stamps.list.length = ribbons.list.length = decals.list.length = flames.length = 0;
  fx.hazards(0, snap(0.6, false) as never); expect(flames).toHaveLength(0); // lit says not yet: catching
});

// The user: "if the whole area is going to be flamed, then the little warning flames should appear". So on every patch of an enemy's.
const patch = (o: object = {}) => [{ id: 9, faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, duration: 4, radius: 1.4, age: 0.2, dangerStart: 0.5, hurtHeight: 0.6, ...o }] as never;
const small = () => stamps.list.filter(s => s.kind === Stamp.Bead && s.alpha > 0.1).map(s => ({ x: s.transform.elements[12], y: s.transform.elements[13], z: s.transform.elements[14] }));
const gap = (of: { x: number; z: number }[], R: number, ok: (x: number, z: number) => boolean = () => true) => {
  let g = 0; for (let x = -R; x <= R; x += 0.1) for (let z = -R; z <= R; z += 0.1) if (Math.hypot(x, z) <= R && ok(x, z)) g = Math.max(g, Math.min(...of.map(f => Math.hypot(f.x - x, f.z - z)))); return g;
};
it('a patch about to burn: small flames all over it, none past its edge, nothing burning and nothing drawn round it', () => {
  for (const age of [0, 0.25, 0.49]) {
    fx.clear(); stamps.list.length = ribbons.list.length = flames.length = 0; fx.hazards(0, patch({ age }));
    expect(flames).toHaveLength(0); expect(ribbons.list).toHaveLength(0); expect(gap(small(), 1.4)).toBeLessThan(0.9); for (const f of small()) expect(Math.hypot(f.x, f.z)).toBeLessThan(1.4);
  }
});
it('then it burns in those same places: all over, the higher flames along its rim, none reaching past its edge, none much higher than it hurts', () => {
  fx.hazards(0, patch({ age: 1 })); expect(small()).toHaveLength(0); expect(gap(flames, 1.4)).toBeLessThan(0.75); expect(ribbons.list).toHaveLength(0);
  for (const f of flames) { for (const k of [-0.47, 0.47]) expect(Math.hypot(f.x + k * f.w, f.z)).toBeLessThan(1.41); expect(f.y + f.h).toBeLessThan(0.7); }
  const mean = (l: typeof flames) => l.reduce((n, f) => n + f.h, 0) / l.length, out = (f: { x: number; z: number }) => Math.hypot(f.x, f.z); expect(mean(flames.filter(f => out(f) > 1))).toBeGreaterThan(1.15 * mean(flames.filter(f => out(f) < 0.8)));
});
it('no flame, small or burning, behind a wall, in water or on ground out of its reach', () => {
  const ground = (x: number, z: number) => ({ y: z < -0.7 ? 3 : 0, normal: { x: 0, y: 1, z: 0 } }); // (a ledge 3 m up at the back)
  fx.clearTo = (_from, to) => (to.x > 0.6 ? 0.6 / to.x : 1); fx.water = x => (x < -0.8 ? 0.3 : NaN);
  for (const age of [0.25, 1]) {
    fx.clear(); stamps.list.length = flames.length = 0; fx.hazards(0, patch({ age }), ground as never); const all = age < 0.5 ? small() : flames; expect(all.length).toBeGreaterThan(8);
    for (const f of all) { expect(f.x).toBeGreaterThan(-0.82); expect(f.x).toBeLessThan(0.72); expect(f.z).toBeGreaterThan(-0.72); expect(f.y).toBeLessThan(1); }
  }
});
it('in her opening her patches hurt nobody: embers and smoke, no flame; small flames again for the last 0.5 s; then they burn', () => {
  const at = (held: number) => { stamps.list.length = flames.length = 0; fx.hazards(0, undefined, undefined, owner => (owner === 7 ? held : 0)); return { burning: flames.length, widest: Math.max(0, ...stamps.list.filter(s => s.kind === Stamp.Bead).map(s => new T.Vector3().setFromMatrixColumn(s.transform, 0).length())) }; };
  fx.ignite(9, center, 1.4, 4, false, undefined, 0, 0.6, 7); fx.hazards(0); expect(flames.length).toBeGreaterThan(20);
  for (const held of [1.4, 0.8, 0.51]) { const v = at(held); expect(v.burning).toBe(0); expect(v.widest).toBeLessThan(0.07); } // (embers, 6 cm across)
  for (const held of [0.5, 0.2, 0.01]) { const v = at(held); expect(v.burning).toBe(0); expect(v.widest).toBeGreaterThan(0.12); }
  expect(at(0).burning).toBeGreaterThan(20);
});

// Sol on ce785934: a patch that is only catching, or held back, hid the rim of the one burning beside it.
it('only a patch that burns hides another\'s rim: not one still catching, nor one that is held back', () => {
  const beside = new T.Vector3(1.3, 0, 0), first = () => { fx.clear(); flames.length = 0; fx.ignite(1, center, 1.4, 4, false, undefined, 0, 0.6, 7); };
  first(); fx.hazards(0); const alone = flames.length; expect(alone).toBeGreaterThan(20);
  first(); fx.ignite(2, beside, 1.4, 4, false, undefined, 0.5, 0.6, 8); fx.hazards(0); expect(flames).toHaveLength(alone);
  first(); fx.ignite(2, beside, 1.4, 4, false, undefined, 0, 0.6, 8); fx.hazards(0, undefined, undefined, owner => (owner === 8 ? 1 : 0)); expect(flames).toHaveLength(alone);
  first(); fx.ignite(2, beside, 1.4, 4, false, undefined, 0, 0.6, 8); fx.hazards(0); expect(flames.length).toBeLessThan(2 * alone); // (both burn: one rim round the two)
});
it('cleared, nothing is left of a burnt-out patch, not even its grey scorch', () => {
  fx.ignite(1, center, 1.4, 4, false); fx.extinguish(1); fx.hazards(0.01); expect(decals.list.length).toBeGreaterThan(0); decals.list.length = stamps.list.length = 0; fx.clear(); fx.hazards(0.01); expect(decals.list).toHaveLength(0); expect(stamps.list).toHaveLength(0);
});
