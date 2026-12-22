import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera, cameraPasses, tunnelHeadroom } from './camera';
import type { Decor, Level, Solid } from './contract';
import { box3 } from './math';
import { PhysicsWorld } from './physics';
import { terrainFromFn } from './terrain';

// The player stands at the origin and looks along +Z: the lens hangs 6.5 m behind him, over -Z.
const FEET = { x: 0, y: 0, z: 0 };
const at = (z: number, half: number, extra: Partial<Solid> = {}): Solid => ({ id: 1, box: box3(-1.5 - half, 0, z - half, -1.5 + half + 3, 8, z + half), material: 'wood', ...extra });
const trunk = (z: number, half = 0.4, extra: Partial<Solid> = {}): Solid => ({ id: 1, box: box3(-half, 0, z - half, half, 8, z + half), material: 'wood', tag: 'trunk', shape: 'cylinder', ...extra });

function lens(...solids: Solid[]): number { return reach(solids, cameraPasses); }
function reach(solids: Solid[], passes?: (s: Solid) => boolean): number {
  const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: solids.map((s, i) => ({ ...s, id: i + 1 })), zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
  const cam = new ThirdPersonCamera();
  cam.snap(FEET, 0);
  cam.follow(FEET, 1 / 60, physics, { shoulderOffset: 0, passes });
  return Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
}

describe('the camera in a dense wood', () => {
  it('looks past slim trunks, however many stand in the line, and even with the lens inside one', () => {
    expect(lens()).toBeCloseTo(6.5, 6);
    expect(lens(trunk(-0.8))).toBeCloseTo(6.5, 6);
    expect(lens(trunk(-0.8), trunk(-3), trunk(-6.3))).toBeCloseTo(6.5, 6);
  });

  it('stops at a trunk like at anything else unless the game says its renderer melts them (the greybox pages)', () => {
    expect(reach([trunk(-3)])).toBeLessThan(2.6);
    expect(reach([trunk(-3)], cameraPasses)).toBeCloseTo(6.5, 6);
  });

  it('still stops at a wall, also at one behind a trunk', () => {
    const wall = at(-4, 0.25, { material: 'stone' });
    const alone = lens(wall);
    expect(alone).toBeLessThan(4.2);
    expect(lens(trunk(-1.5), wall)).toBeCloseTo(alone, 6);
  });

  it("still stops at a great tree's bole, at bamboo and at wood that is no trunk", () => {
    expect(lens(trunk(-3, 1.2))).toBeLessThan(3);
    expect(lens(trunk(-3, 0.4, { material: 'bamboo' }))).toBeLessThan(4);
    expect(lens(trunk(-3, 0.4, { tag: 'post' }))).toBeLessThan(4);
  });

  it('stops at a slim trunk the renderer cannot melt, and only at that one', () => {
    const grave = trunk(-3);
    const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: [grave, trunk(-1.5, 0.4, { id: 2 })], zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
    const cam = new ThirdPersonCamera();
    cam.snap(FEET, 0);
    cam.follow(FEET, 1 / 60, physics, { shoulderOffset: 0, passes: (s) => cameraPasses(s) && s !== grave });
    const d = Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
    expect(d).toBeLessThan(2.6);
    expect(d).toBeGreaterThan(2);
  });

  it('only the camera passes them: sight lines and other rays still hit a trunk', () => {
    const t = trunk(-3);
    expect(cameraPasses(t)).toBe(true);
    const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: [t], zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
    const a = { x: 0, y: 1.5, z: 0 };
    const b = { x: 0, y: 1.5, z: -6 };
    expect(physics.raycast(a, b)?.solid?.tag).toBe('trunk');
    expect(physics.lineOfSight(a, b)).toBe(false);
    expect(physics.raycast(a, b, cameraPasses)).toBeNull();
  });
});

describe('the camera under a row of gates (their beams are drawn, not solid)', () => {
  // a climb of 13 % along +Z, a gate every 1.6 m from z 0 to z 40
  const rise = (z: number): number => z * 0.13;
  const gates = Array.from({ length: 26 }, (_, i): Decor => ({ id: i + 1, kind: 'torii', tag: 'tunnel', pos: { x: 0, y: rise(i * 1.6), z: i * 1.6 }, yaw: 0, scale: 1, seed: 1 }) as Decor);
  const room = tunnelHeadroom(gates)!;
  const run = (z0: number, z1: number, pitch: number, headroom?: typeof room) => {
    const cam = new ThirdPersonCamera(), out: { x: number; y: number; z: number }[] = [], way = Math.sign(z1 - z0);
    cam.pitch = pitch;
    cam.snap({ x: 0, y: rise(z0), z: z0 }, way > 0 ? 0 : Math.PI);
    for (let z = z0; way * (z1 - z) > 0; z += (way * 12.5) / 60) {
      cam.follow({ x: 0, y: rise(z), z }, 1 / 60, null, { headroom });
      out.push({ ...cam.position });
    }
    return out;
  };

  it('stays 0.6 m clear of every beam, both ways and at any look, where it hung among them before', () => {
    const inside = (q: { y: number; z: number }) => gates.some((g) => Math.abs(q.z - g.pos.z) < 0.73 && q.y > g.pos.y + 3.02 && q.y < g.pos.y + 6.2);
    expect(run(-15, 60, -0.25).some(inside)).toBe(true);
    for (const pitch of [-0.1, -0.25, -0.5, -0.9, -1.2]) for (const [a, b] of [[-15, 60], [60, -15]]) expect(run(a, b, pitch, room).filter(inside)).toEqual([]);
  });

  it('never jumps: from one frame to the next it rises or sinks less than a sprinting player moves', () => {
    for (const [a, b] of [[-15, 60], [60, -15]]) {
      const q = run(a, b, -0.25, room);
      for (let i = 1; i < q.length; i++) expect(Math.abs(q[i].y - q[i - 1].y)).toBeLessThan(12.5 / 60);
    }
  });

  it('changes nothing 5 m from the gates and beyond, nor on a level without them', () => {
    expect(tunnelHeadroom([])).toBeNull();
    const before = run(-40, 80, -0.25), after = run(-40, 80, -0.25, room);
    const far = before.map((q, i) => i).filter((i) => before[i].z < -5 || before[i].z > 45);
    expect(far.length).toBeGreaterThan(50);
    for (const i of far) expect(after[i]).toEqual(before[i]);
  });

  // his feet on the tops, 4.76 m over each gate's foot
  const top = (z: number): number => rise(z) + 4.76;
  /** `cam` follows his feet frame by frame: the lens' height over the gates' feet below it. */
  const film = (feet: { x: number; y: number; z: number }[], yaw = 0): { over: number; y: number }[] => {
    const cam = new ThirdPersonCamera();
    cam.snap(feet[0], yaw);
    return feet.map((f) => {
      cam.follow(f, 1 / 60, null, { headroom: room });
      return { over: cam.position.y - rise(cam.position.z), y: cam.position.y };
    });
  };
  const steps = (q: { y: number }[]): number => Math.max(...q.slice(1).map((p, i) => Math.abs(p.y - q[i].y)));
  const fall = (z: number, vz: number): { x: number; y: number; z: number }[] => {
    const out = Array.from({ length: 30 }, () => ({ x: 0, y: top(z), z }));
    for (let y = top(z), v = 0, q = z; out.length < 150; ) {
      v += 28 / 60;
      q += vz / 60;
      y = Math.max(rise(q), y - v / 60);
      out.push({ x: 0, y, z: q });
    }
    return out;
  };

  it('stands on a gate or runs along the tops: the lens hangs where it would without the gates, over all their beams', () => {
    for (const yaw of [0, Math.PI]) {
      const still = film(Array.from({ length: 60 }, () => ({ x: 0, y: top(20), z: 20 })), yaw);
      const running = film(Array.from({ length: 120 }, (_, i) => { const z = yaw ? 34 - i / 5 : 10 + i / 5; return { x: 0, y: top(z), z }; }), yaw);
      for (const q of [...still, ...running]) expect(q.over).toBeGreaterThan(6.3);
    }
  });

  it('drops off a gate to the road: over the beams while he is up there, under them soon after he lands, without a jump', () => {
    for (const vz of [0, 8.5, -8.5]) {
      const q = film(fall(20, vz));
      expect(q[29].over).toBeGreaterThan(6.3);
      expect(q[80].over).toBeLessThan(3.02);
      expect(steps(q)).toBeLessThan(0.45);
    }
  });

  it('climbs onto the tops: under the beams until he is up, over them after, without a jump; a double jump from the road stays under', () => {
    const climb = film(Array.from({ length: 120 }, (_, i) => ({ x: 0, y: rise(20) + Math.min(4.76, (Math.max(0, i - 20) * 6) / 60), z: 20 })));
    expect(climb[20].over).toBeLessThan(3.02);
    expect(climb[119].over).toBeGreaterThan(6.3);
    expect(steps(climb)).toBeLessThan(0.45);
    const hop = film(Array.from({ length: 80 }, (_, i) => ({ x: 0, y: rise(20) + Math.max(0, 3.83 - 3.83 * ((i - 40) / 32) ** 2), z: 20 })));
    for (const q of hop) expect(q.over).toBeLessThan(3.02);
  });

  const world = (...solids: Partial<Solid>[]): PhysicsWorld => new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: solids.map((s, i) => ({ material: 'wood', ...s, id: i + 1 }) as Solid), zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
  const gateAt = (z: number): typeof room => tunnelHeadroom([{ ...gates[0], pos: { x: 0, y: 0, z } }])!;

  it('a wall that pulls the lens in never pulls it into a beam, from on top or from the road, whatever the zoom', () => {
    const one = gateAt(0);
    let among = 0;
    for (const up of [true, false]) for (const wall of [0.2, 0.3, 0.5, 0.7, 1, 2]) for (const pitch of up ? [0, 0.2, 0.41, 0.6, 0.75] : [-0.1, -0.25, -0.6, -1.2]) for (const zoom of [4, 6.5, 9, 12]) {
      const physics = world({ box: box3(-6, 0, -wall - 1, 6, 14, -wall), material: 'stone' });
      const cam = new ThirdPersonCamera(), f = { x: 0, y: up ? 4.76 : 0, z: 3 }, say = `${up ? 'top' : 'road'}, wall ${wall}, pitch ${pitch}, zoom ${zoom}`;
      cam.pitch = pitch;
      cam.distance = zoom;
      cam.snap(f, 0);
      for (let i = 0; i < 60; i++) {
        cam.follow(f, 1 / 60, physics, { headroom: one });
        const q = cam.position;
        expect(q.z, say).toBeGreaterThan(-wall);
        if (Math.abs(q.z) >= 0.4) continue;
        among++;
        if (up) expect(q.y, say).toBeGreaterThan(5.08 + 0.45);
        else expect(q.y, say).toBeLessThan(3.02);
      }
    }
    expect(among).toBeGreaterThan(1000);
  });

  it('a post that comes between them pulls the lens in without tilting the view', () => {
    // under the gates, a post 1 m behind him for one second: the same direction from the lens to him, only nearer
    const cam = new ThirdPersonCamera(), f = { x: 0, y: rise(20), z: 20 }, open = world(), post = world({ box: box3(-1.2, 0, 18.6, 0.3, 12, 19), material: 'wood' });
    cam.snap(f, 0);
    const tilt = (): number => Math.atan2(cam.position.y - cam.target.y, cam.target.z - cam.position.z);
    for (let i = 0; i < 60; i++) cam.follow(f, 1 / 60, open, { headroom: room });
    const was = tilt(), far = cam.target.z - cam.position.z;
    cam.follow(f, 1 / 60, post, { headroom: room });
    expect(cam.target.z - cam.position.z).toBeLessThan(far / 2);
    expect(Math.abs(tilt() - was)).toBeLessThan(0.02);
  });

  it('looks past a solid beam only where it keeps clear of it: never without the gates, at another gate, or past more than a beam', () => {
    const beam = { tag: 'torii-top', box: box3(-3, 4.4, -3.35, 3, 5.1, -2.65) };
    const back = (headroom: typeof room | undefined, s: Partial<Solid>, passes?: (o: Solid) => boolean): number => {
      const cam = new ThirdPersonCamera(), f = { x: 0, y: 3.5, z: 0 };
      cam.pitch = 0;
      cam.snap(f, 0);
      cam.follow(f, 1 / 60, world(s), { headroom, passes });
      return cam.target.z - cam.position.z;
    };
    expect(back(gateAt(-3), beam)).toBeCloseTo(6.5, 6);
    expect(back(undefined, beam, cameraPasses)).toBeLessThan(3);
    expect(back(gateAt(-20), beam, cameraPasses)).toBeLessThan(3);
    expect(back(gateAt(-3), { ...beam, tag: 'torii-post' }, cameraPasses)).toBeLessThan(3);
    expect(back(gateAt(-3), { ...beam, box: box3(-3, 0, -3.35, 3, 8, -2.65) }, cameraPasses)).toBeLessThan(3);
  });

  it('on top it keeps clear of the beams from above too, however he looks and zooms', () => {
    for (const at of [0, 2.09]) for (const yaw of [0, Math.PI]) for (const pitch of [-0.25, 0, 0.2, 0.375, 0.6, 0.75]) for (const zoom of [3, 5, 6.5, 6.88, 9, 12]) {
      const cam = new ThirdPersonCamera(), f = { x: at, y: top(20), z: 20 };
      cam.pitch = pitch;
      cam.distance = zoom;
      cam.snap(f, yaw);
      for (let i = 0; i < 30; i++) cam.follow(f, 1 / 60, null, { headroom: room });
      const q = cam.position;
      for (const g of gates) if (Math.abs(q.z - g.pos.z) < 0.4) expect(q.y - g.pos.y, `x ${at}, yaw ${yaw}, pitch ${pitch}, zoom ${zoom}`).toBeGreaterThan(5.08 + 0.45);
    }
  });
});
