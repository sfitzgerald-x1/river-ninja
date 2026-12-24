import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera, cameraPasses, tunnelHeadroom } from './camera';
import type { Decor, Level, Solid } from './contract';
import { box3, damp, dirFromYawPitch } from './math';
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

  it('looks past a tagged duel tree, but not past other wide trunks or a tagged post', () => {
    expect(lens(trunk(-3, 1.5, { cameraTag: 'duel-tree' }))).toBeCloseTo(6.5, 6);
    expect(lens(trunk(-3, 1.5))).toBeLessThan(3);
    expect(lens(trunk(-3, 1.5, { tag: 'post', cameraTag: 'duel-tree' }))).toBeLessThan(3);
  });

  it("looks past a free-standing piece tagged 'fades', whatever it is made of, but not past a wide one", () => {
    const cover = (half: number, extra: Partial<Solid> = {}) => trunk(-3, half, { tag: 'pillar', material: 'stone', shape: undefined, ...extra });
    expect(lens(cover(0.5))).toBeLessThan(4);
    expect(lens(cover(0.5, { cameraTag: 'fades' }))).toBeCloseTo(6.5, 6);
    expect(lens(cover(0.5, { cameraTag: 'fades', material: 'wood' }))).toBeCloseTo(6.5, 6);
    // A cover of 1.8 x 0.2 m turned by 45 degrees has a box of 1.414 x 1.414 m: narrow along both axes, and still too wide.
    expect(lens(cover(0.707, { cameraTag: 'fades' }))).toBeLessThan(4);
    // A round pillar has no corners: its diameter counts.
    expect(lens(cover(0.7, { cameraTag: 'fades', shape: 'cylinder' }))).toBeCloseTo(6.5, 6);
    expect(lens(cover(0.8, { cameraTag: 'fades', shape: 'cylinder' }))).toBeLessThan(4);
    // Tagged by mistake, a wall or anything else wider than 1.5 m still stops the camera.
    expect(lens(cover(0.8, { cameraTag: 'fades' }))).toBeLessThan(4);
    expect(lens(at(-4, 0.25, { material: 'stone', cameraTag: 'fades' }))).toBeLessThan(4.2);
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

describe('the camera and the screens (boxes only the lens may not pass)', () => {
  it('without screens, or with an empty list, a film past a wall is bit for bit what it always was', () => {
    const wall: Solid = { id: 1, box: box3(2, 0, -3, 6, 8, -2.5), material: 'stone' };
    const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: [wall], zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
    const none = new ThirdPersonCamera(), empty = new ThirdPersonCamera(), eye = { x: 0, y: 0, z: 0 }, dt = 1 / 60;
    none.snap(FEET, 0);
    empty.snap(FEET, 0);
    // the rule as it was before there were screens: in at once, out by `damp` at 4
    let was = none.distance, pulled = 0, eased = 0;
    for (let i = 0; i < 180; i++) {
      const feet = { x: i / 10, y: 0, z: 0 };
      none.follow(feet, dt, physics);
      empty.follow(feet, dt, physics, { screens: [] });
      const hit = physics.raycast(none.target, none.idealEye(eye)), dist = hit ? Math.max(none.minDistance * 0.5, hit.t * none.distance - 0.3) : none.distance;
      if (dist < was) pulled++;
      else if (dist > was) eased++;
      was = dist < was ? dist : damp(was, dist, 4, dt);
      const fwd = dirFromYawPitch(none.yaw, none.pitch), t = none.target;
      expect(none.position, `frame ${i}`).toEqual({ x: t.x - fwd.x * was, y: t.y - fwd.y * was, z: t.z - fwd.z * was });
      expect(empty.position, `frame ${i}`).toEqual(none.position);
      expect(empty.target, `frame ${i}`).toEqual(none.target);
    }
    expect(pulled).toBeGreaterThan(0);
    expect(eased).toBeGreaterThan(30);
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

  it('he falls short of a beam, catches its edge and pulls himself up: the beams bring the lens nearer in a glide, not at once', () => {
    let out = 0, nearer = 0;
    // a row with one empty place (gate 12): he stands on gate 11, jumps, falls short of gate 13 and catches it
    const gap = tunnelHeadroom(gates.filter((_, i) => i !== 12))!, from = gates[11].pos, to = gates[13].pos;
    for (const short of [0.5, 0.8]) for (const low of [3.7, 4.1]) for (const pitch of [0.07, 0.1, 0.15]) for (const zoom of [6.5, 12]) for (const speed of [4, 12, 20]) {
      const caught = to.z - short, feet = Array.from({ length: 160 }, (_, i) => {
        if (i < 30) return { x: 0, y: from.y + 5.1, z: from.z };
        if (i < 78) return { x: 0, y: from.y + 5.1 + 2.2 * (1 - ((i - 54) / 24) ** 2), z: from.z + ((caught - from.z) * (i - 30)) / 48 };
        // (the last of the fall, three frames at the edge, and up)
        const up = i < 84 ? from.y + 5.1 + ((to.y + low - from.y - 5.1) * (i - 77)) / 7 : to.y + Math.min(5.1, low + (Math.max(0, i - 87) * speed) / 60);
        return { x: 0, y: up, z: up < to.y + 5.1 ? caught : to.z };
      });
      // (along the line he looks along: how far the lens is lowered under the beams at the same time does not count)
      const cam = new ThirdPersonCamera(), dist = (): number => Math.hypot(cam.position.x - cam.target.x, cam.position.z - cam.target.z) / Math.cos(pitch);
      cam.pitch = pitch;
      cam.distance = zoom;
      cam.snap(feet[0], 0);
      let was = dist(), most = 0;
      for (const [i, f] of feet.entries()) {
        cam.follow(f, 1 / 60, null, { headroom: gap });
        const now = dist();
        // (from the catch on: what the jump before it does to the lens is another matter)
        if (i > 77) most = Math.max(most, was - now);
        if (i === 87 && now > zoom - 2) out++;
        was = now;
      }
      if (was < zoom - 2) nearer++;
      // (33 m/s: 0.55 m in a frame)
      expect.soft(most, `${short} m short, caught at ${low} m, pitch ${pitch}, zoom ${zoom}, ${speed} m/s up`).toBeLessThan(0.551);
    }
    expect(out, 'places where the lens is out when he catches the edge').toBeGreaterThan(20);
    expect(nearer, 'places where the beams then bring it nearer').toBeGreaterThan(20);
  });

  const world = (...solids: Partial<Solid>[]): PhysicsWorld => new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: solids.map((s, i) => ({ material: 'wood', ...s, id: i + 1 }) as Solid), zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50) } as unknown as Level);
  const gateAt = (z: number): typeof room => tunnelHeadroom([{ ...gates[0], pos: { x: 0, y: 0, z } }])!;

  it('a wall that pulls the lens in never pulls it into a beam, from on top or from the road, whatever the zoom', () => {
    const one = gateAt(0);
    let pulled = 0;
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
        if (cam.target.z - q.z < zoom * Math.cos(pitch) - 0.5) pulled++;
        if (Math.abs(q.z) >= 0.4) continue;
        if (up) expect(q.y, say).toBeGreaterThan(5.08 + 0.45);
        else expect(q.y, say).toBeLessThan(3.02);
      }
    }
    expect(pulled).toBeGreaterThan(5000);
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

  it('nor does the edge of a wall: he turns past it in small steps, and only the distance jumps', () => {
    let jumps = 0, worst = 0, where = '';
    for (const headroom of [gateAt(0), room]) for (const up of [true, false]) for (const pitch of up ? [-0.5, -0.25, -0.1, 0, 0.2, 0.41, 0.6] : [-0.25, -0.6, -1]) for (const zoom of [6.5, 12]) {
      const z0 = headroom === room ? 20 : 0, foot = headroom === room ? rise(z0) : 0;
      const physics = world({ box: box3(-9, 0, z0 - 1.5, 0.2, 20, z0 - 0.3), material: 'stone' });
      const cam = new ThirdPersonCamera(), f = { x: 0, y: (headroom === room ? rise(z0 + 3) : 0) + (up ? 4.76 : 0), z: z0 + 3 };
      cam.pitch = pitch;
      cam.distance = zoom;
      cam.snap(f, -0.7);
      let was: number | null = null, dist = 0;
      for (let i = 0; i < 280; i++) {
        cam.yaw = i < 140 ? -0.7 + i * 0.01 : 0.7 - (i - 140) * 0.01;
        cam.follow(f, 1 / 60, physics, { headroom });
        const q = cam.position, t = cam.target, flat = Math.hypot(q.x - t.x, q.z - t.z), tilt = Math.atan2(q.y - t.y, flat), at = Math.hypot(flat, q.y - t.y);
        if (was !== null) {
          if (Math.abs(tilt - was) > worst) [worst, where] = [Math.abs(tilt - was), `${up ? 'top' : 'road'}, foot ${foot.toFixed(1)}, pitch ${pitch}, zoom ${zoom}, yaw ${cam.yaw.toFixed(2)}`];
          if (Math.abs(at - dist) > 2) jumps++;
        }
        was = tilt;
        dist = at;
      }
    }
    // (on top, looking up, the beams mostly hold the lens nearer than the wall would: the jumps up there come from the level looks and
    // the looks down)
    expect(jumps).toBeGreaterThan(20);
    // (a step here is 0.57 degrees of yaw; on the road the view's tilt follows the beams by 1.7 at most)
    expect((worst * 180) / Math.PI, where).toBeLessThan(1.72);
  });

  it('eases out again once the wall is gone, as it does anywhere else, also past the beams that held it nearer', () => {
    const one = gateAt(0), wall = world({ box: box3(-6, 0, -1.3, 6, 14, -0.3), material: 'stone' }), open = world();
    let nearer = 0;
    for (const pitch of [0, 0.2, 0.41, 0.6]) for (const zoom of [6.5, 9, 12]) {
      const cam = new ThirdPersonCamera(), f = { x: 0, y: 4.76, z: 3 }, dist = (): number => Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
      cam.pitch = pitch;
      cam.distance = zoom;
      cam.snap(f, 0);
      cam.follow(f, 1 / 60, open, { headroom: one });
      const full = dist(); // (the zoom, or as far out as that line is over the beams)
      for (let i = 0; i < 30; i++) cam.follow(f, 1 / 60, wall, { headroom: one });
      let was = dist();
      if (was < 2.9 / Math.cos(pitch)) nearer++;
      const ease = (look: string): void => {
        for (let i = 0; i < 240; i++) {
          cam.follow(f, 1 / 60, open, { headroom: one });
          // (main's own easing: 6.5 % of what is left to the zoom in a frame; where the beams are in the way it ends at them)
          expect(dist() - was, `pitch ${pitch}, zoom ${zoom}, ${look}, frame ${i}`).toBeLessThan(0.07 * (zoom - was) + 0.03);
          was = dist();
        }
      };
      ease('the wall gone');
      expect(was).toBeCloseTo(full, 1);
      // he looks down again: the beams that held it nearer no longer do, and it eases out past them, all the way
      cam.pitch = -0.25;
      ease('looking down again');
      expect(was).toBeCloseTo(zoom, 1);
    }
    expect(nearer).toBeGreaterThan(3);
  });

  it('never hangs inside anything solid, whatever ledges stand behind him', () => {
    const one = gateAt(0);
    let s = 7, pulled = 0;
    const rnd = (): number => ((s = (s * 48271) % 2147483647) / 2147483647);
    for (let n = 0; n < 4000; n++) {
      const thin = n % 4 > 0, top = n % 2 === 1 || thin;
      const lips = Array.from({ length: thin ? 7 : 5 }, (_, i) => {
        const z = thin ? (i ? 0.2 + i * 0.32 + rnd() * 0.25 : -0.1) : 1.2 - i * (0.25 + rnd() * 0.5), y = thin ? (i ? 5.4 + rnd() * 0.7 : 2) : 3.5 + rnd() * 3;
        return { box: box3(-6, y, z - (thin ? 0.3 : 0.12), 6, y + (thin ? (i ? 0.06 + rnd() * 0.14 : 3) : 0.2 + rnd() * 0.8), z), material: 'stone' } as Partial<Solid>;
      });
      const physics = world(...lips), cam = new ThirdPersonCamera(), f = { x: 0, y: top ? 4.76 : 0, z: 3 };
      cam.pitch = thin ? 0.35 + rnd() * 0.4 : top ? rnd() * 0.75 : -0.2 - rnd();
      cam.distance = 4 + rnd() * 8;
      cam.snap(f, 0);
      for (let i = 0; i < 4; i++) {
        cam.follow(f, 1 / 60, physics, { headroom: one });
        const q = cam.position, d = Math.hypot(q.x - cam.target.x, q.y - cam.target.y, q.z - cam.target.z);
        // (main's own floor: never nearer than 0.6 m, also with something right behind him)
        if (d < 0.61) continue;
        if (Math.hypot(q.x - cam.target.x, q.y - cam.target.y, q.z - cam.target.z) < cam.distance - 0.5) pulled++;
        for (const l of lips) expect(q.x > l.box!.min.x && q.x < l.box!.max.x && q.y > l.box!.min.y && q.y < l.box!.max.y && q.z > l.box!.min.z && q.z < l.box!.max.z, `ledges ${n}, frame ${i}`).toBe(false);
      }
    }
    expect(pulled).toBeGreaterThan(1000);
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
    // (as high as the beam's tips, but in its middle, where the lens would hang inside it)
    expect(back(gateAt(-3), { ...beam, box: box3(-0.7, 4.4, -3.35, 0.7, 5.75, -2.65) }, cameraPasses)).toBeLessThan(3);
    expect(back(gateAt(-3), { ...beam, box: box3(-0.7, 4.4, -3.35, 0.7, 5.1, -2.65) })).toBeCloseTo(6.5, 6);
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

  /** One solid piece of a gate's top beam, `v` m along it: round, 0.2 m thick, its top where the beam is drawn; `ahead`: m in front of it. */
  const piece = (g: Decor, v: number, top = 5.08 + 0.48 * (Math.abs(2 * v) / 7.24) ** 4, ahead = 0): Solid => {
    const c = Math.cos(g.yaw), s = Math.sin(g.yaw), x = g.pos.x + v * c + ahead * s, z = g.pos.z - v * s + ahead * c, y = g.pos.y + top;
    return { id: 1, box: box3(x - 0.345, y - 0.2, z - 0.345, x + 0.345, y, z + 0.345), material: 'wood', tag: 'torii-top', shape: 'cylinder' };
  };

  it('on a steep road the lens is never inside a beam it looks past', () => {
    const steep = (z: number): number => z * 0.5;
    let tries = 0, left = 0, passed = 0;
    for (const turn of [0.47, 0]) {
      const row = Array.from({ length: 12 }, (_, i): Decor => ({ ...gates[0], id: i + 1, pos: { x: 0, y: steep(i * 1.6), z: i * 1.6 }, yaw: turn }));
      const pieces = row.flatMap((g) => Array.from({ length: 18 }, (_, i) => piece(g, -3.4 + i * 0.4))).map((s, i) => ({ ...s, id: i + 1 }));
      const headroom = tunnelHeadroom(row)!;
      expect(pieces.filter((s) => !headroom.covers(s)), `turned ${turn}: pieces it does not look past`).toEqual([]);
      const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, (_, z) => steep(z)), solids: pieces, zones: [], rivers: [], bounds: box3(-50, -40, -50, 50, 60, 50) } as unknown as Level);
      for (const n of [0, 2, 3, 8, 9, 10, 11]) for (const up of [true, false]) for (const yaw of [0, Math.PI, Math.PI / 2]) for (const pitch of [-1.2, -0.5, -0.25, 0, 0.4, 0.5, 0.6, 0.75, ...(up ? [] : [-0.6, -0.58, -0.56, -0.54, -0.24, -0.22])]) for (const zoom of [4, 6.5, 9, 12]) {
        const cam = new ThirdPersonCamera(), foot = row[n].pos, f = { x: 0, y: foot.y + (up ? 5.08 : 0), z: foot.z };
        cam.pitch = pitch;
        cam.distance = zoom;
        cam.snap(f, yaw);
        for (let i = 0; i < 40; i++) cam.follow(f, 1 / 60, physics, { headroom, passes: cameraPasses });
        tries++;
        // (his own shoulders among the beams: no place on the line to them need be clear)
        if (headroom.among(cam.target.x, cam.target.y, cam.target.z)) { left++; continue; }
        if (physics.raycast(cam.target, cam.position)?.solid?.tag === 'torii-top') passed++;
        const q = cam.position;
        const inside = pieces.filter(({ box: { min, max } }) => Math.hypot(q.x - (min.x + max.x) / 2, q.z - (min.z + max.z) / 2) < 0.345 && q.y > min.y && q.y < max.y);
        expect(inside, `turned ${turn}, gate ${n}, ${up ? 'top' : 'road'}, yaw ${yaw.toFixed(2)}, pitch ${pitch}, zoom ${zoom}`).toEqual([]);
      }
    }
    expect(left).toBeLessThan(tries / 2);
    // (few by nature: along the row the lens is on his own side of the beams, and so is the line to it. It crosses them only where
    // the lens hangs out past the row's end, hence the gates near both ends above. From on top none does, for the beams are the
    // lens' floor there: they all come from the road, hence its extra looks, at which the line meets the thin solid piece)
    expect(passed, `lines through a solid beam, of ${tries} tries`).toBeGreaterThan(20);
  });

  it('turning on top of a gate does not tilt the view', () => {
    let tries = 0, nearer = 0, worst = 0, where = '', jump = 0, thrown = '', stuck = '';
    for (const slope of [0.12, 0.5]) for (const turn of [0.47, 0]) {
      const row = Array.from({ length: 12 }, (_, i): Decor => ({ ...gates[0], id: i + 1, pos: { x: 0, y: i * 1.6 * slope, z: i * 1.6 }, yaw: turn }));
      const pieces = row.flatMap((g) => Array.from({ length: 18 }, (_, i) => piece(g, -3.4 + i * 0.4))).map((s, i) => ({ ...s, id: i + 1 }));
      const headroom = tunnelHeadroom(row)!;
      const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, (_, z) => z * slope), solids: pieces, zones: [], rivers: [], bounds: box3(-50, -40, -50, 50, 60, 50) } as unknown as Level);
      for (const n of [0, 5, 11]) for (const v of [0, 3]) for (const pitch of [-0.6, 0, 0.4, 0.75]) for (const zoom of [4, 6.5, 12]) {
        // (his feet on the beam as it is drawn there: at the top of a piece of it at that place)
        const cam = new ThirdPersonCamera(), foot = row[n].pos, f = { x: foot.x + v * Math.cos(turn), y: piece(row[n], v).box.max.y, z: foot.z - v * Math.sin(turn) };
        const tilt = (): number => Math.atan2(cam.position.y - cam.target.y, Math.hypot(cam.position.x - cam.target.x, cam.position.z - cam.target.z));
        const dist = (): number => Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
        const say = (): string => `road ${slope}, turned ${turn}, gate ${n}, ${v} m out, pitch ${pitch}, zoom ${zoom}, yaw ${cam.yaw.toFixed(2)}`;
        const frame = (): void => {
          cam.follow(f, 1 / 60, physics, { headroom, passes: cameraPasses });
          const q = cam.position;
          if (!stuck && pieces.some(({ box: { min, max } }) => q.y > min.y && q.y < max.y && Math.hypot(q.x - (min.x + max.x) / 2, q.z - (min.z + max.z) / 2) < 0.345)) stuck = say();
        };
        cam.pitch = pitch;
        cam.distance = zoom;
        cam.snap(f, 0);
        for (let i = 0; i < 40; i++) frame();
        tries++;
        let was = tilt(), far = dist(), least = far;
        for (const step of [0.05, -0.05, 0.1, -0.1]) for (let i = 0; i < (2 * Math.PI) / Math.abs(step); i++) {
          cam.yaw += step;
          frame();
          const now = tilt();
          if (Math.abs(now - was) > worst) [worst, where] = [Math.abs(now - was), `${say()}, step ${step}`];
          was = now;
          const at = dist();
          if (Math.abs(at - far) > jump) [jump, thrown] = [Math.abs(at - far), `${say()}, step ${step}`];
          far = at;
          least = Math.min(least, at);
        }
        if (least <= zoom - 0.5) nearer++;
      }
    }
    expect((worst * 180) / Math.PI, where).toBeLessThanOrEqual(1);
    expect(jump, `the most the lens came in or went out in one frame: ${thrown}`).toBeLessThanOrEqual(0.05);
    expect(stuck, 'where the eye was inside a solid piece').toBe('');
    // (half of them look up, and all of those have beams round them that bring the lens nearer, whichever way they turn)
    expect(nearer, `lenses brought nearer somewhere in their turn, of ${tries} tries`).toBeGreaterThan(tries / 3);
  }, 60_000);

  it('knows how far out a lens is over all the beams, whichever way it goes, and is not needlessly short', () => {
    let tries = 0, limited = 0;
    const low: string[] = [], short: string[] = [];
    for (const slope of [0.12, 0.5]) for (const turn of [0.47, 0]) {
      const row = Array.from({ length: 12 }, (_, i): Decor => ({ ...gates[0], id: i + 1, pos: { x: 0, y: i * 1.6 * slope, z: i * 1.6 }, yaw: turn }));
      const headroom = tunnelHeadroom(row)!;
      /** How far (x, y, z) is over the drawn crest of the gates whose timber it is over or under, the least of them; Infinity: of none. */
      const over = (x: number, y: number, z: number): number => Math.min(...row.map((g) => {
        const dx = x - g.pos.x, dz = z - g.pos.z, u = Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn)), along = Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn));
        return along < 0.345 + 0.25 && u < 3.62 + 0.3 ? y - g.pos.y - 5.08 - 0.48 * Math.min(1, u / 3.62) ** 4 : Infinity;
      }));
      for (const n of [0, 5, 11]) for (const v of [0, 3]) for (const fall of [-0.3, 0, 0.15, 0.25, 0.45, 0.9]) {
        // (his shoulders, 1.5 m over the beam he stands on)
        const foot = row[n].pos, x = foot.x + v * Math.cos(turn), y = piece(row[n], v).box.max.y + 1.5, z = foot.z - v * Math.sin(turn);
        const rho = headroom.reach(x, y, z, fall), say = `road ${slope}, turned ${turn}, gate ${n}, ${v} m out, fall ${fall}: ${rho.toFixed(2)} m`;
        tries++;
        if (rho === -1) continue;
        const far = rho === Infinity ? 12 : 0.98 * rho, past = 1.15 * rho + 0.7;
        let sunk = false, met = false;
        for (let i = 0; i < 72; i++) {
          const sx = Math.sin((i * Math.PI) / 36), sz = Math.cos((i * Math.PI) / 36);
          // (in 60 steps: where a beam only just limits it, the strip in which the lens is too low over it is 0.3 m wide)
          for (let t = 1; t <= 60; t++) {
            const m = (far * t) / 60, qx = x + sx * m, qy = y - fall * m, qz = z + sz * m;
            // (0.25: where the timber of a gate begins for the lens)
            if (over(qx, qy, qz) <= 0.25) sunk = true;
            // sinking, it has one height for the whole circle: a beam nearer in counts as if the lens were over it. Rising, its own
            const px = x + (sx * past * t) / 60, pz = z + (sz * past * t) / 60;
            if (rho !== Infinity && over(px, y - fall * (fall > 0 ? past : (past * t) / 60), pz) < 0.55) met = true;
          }
        }
        if (sunk) low.push(say);
        if (rho === Infinity) continue;
        limited++;
        if (!met) short.push(say);
      }
    }
    expect(limited, `places with a limit, of ${tries}`).toBeGreaterThan(tries / 2);
    // (soft: each of the two is told, also when the other one fails)
    expect.soft(low, 'not 0.25 m over the drawn crest on the way out').toEqual([]);
    expect.soft(short, 'no beam met by 1.15 times that distance and 0.7 m').toEqual([]);
  });

  it('on top of a gate he looks up as freely as anywhere', () => {
    let tries = 0, nearer = 0, worst = Infinity, where = '', stuck = '', close = '', hidden = '';
    for (const slope of [0.12, 0.5]) for (const turn of [0.47, 0]) {
      const row = Array.from({ length: 12 }, (_, i): Decor => ({ ...gates[0], id: i + 1, pos: { x: 0, y: i * 1.6 * slope, z: i * 1.6 }, yaw: turn }));
      const pieces = row.flatMap((g) => Array.from({ length: 18 }, (_, i) => piece(g, -3.4 + i * 0.4))).map((s, i) => ({ ...s, id: i + 1 }));
      const headroom = tunnelHeadroom(row)!;
      const physics = new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, (_, z) => z * slope), solids: pieces, zones: [], rivers: [], bounds: box3(-50, -40, -50, 50, 60, 50) } as unknown as Level);
      for (const n of [0, 5, 11]) for (const v of [0, 3]) for (const yaw of [0, Math.PI / 2, Math.PI]) for (const zoom of [4, 6.5, 12]) {
        const cam = new ThirdPersonCamera(), foot = row[n].pos, f = { x: foot.x + v * Math.cos(turn), y: piece(row[n], v).box.max.y, z: foot.z - v * Math.sin(turn) }, chest = { x: f.x, y: f.y + 1.1, z: f.z };
        const dist = (): number => Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
        const tilt = (): number => Math.atan2(cam.position.y - cam.target.y, Math.hypot(cam.position.x - cam.target.x, cam.position.z - cam.target.z));
        const say = (): string => `road ${slope}, turned ${turn}, gate ${n}, ${v} m out, yaw ${yaw.toFixed(2)}, zoom ${zoom}, pitch ${cam.pitch.toFixed(2)}`;
        const frame = (): void => {
          cam.follow(f, 1 / 60, physics, { headroom, passes: cameraPasses });
          const q = cam.position;
          if (!stuck && pieces.some(({ box: { min, max } }) => q.y > min.y && q.y < max.y && Math.hypot(q.x - (min.x + max.x) / 2, q.z - (min.z + max.z) / 2) < 0.345)) stuck = say();
          // (a hair less than 0.6: the distance is worked out again from two rounded places)
          if (!close && dist() < 0.6 - 1e-6) close = `${say()}: ${dist().toFixed(3)} m`;
          if (!hidden && physics.raycast(chest, q)?.solid?.tag === 'torii-top') hidden = say();
        };
        cam.pitch = -0.25;
        cam.distance = zoom;
        cam.snap(f, yaw);
        for (let i = 0; i < 40; i++) frame();
        let was = tilt();
        // 23 steps up, to 0.9, and 23 back
        for (let i = 1; i <= 46; i++) {
          const step = i <= 23 ? 0.05 : -0.05;
          cam.pitch = -0.25 + 0.05 * (i <= 23 ? i : 46 - i);
          frame();
          // (he looks up: the lens sinks, so its tilt changes the other way round)
          const now = tilt(), reached = (was - now) / step;
          if (reached < worst) [worst, where] = [reached, `${say()}, on the way ${step > 0 ? 'up' : 'back'}`];
          was = now;
          // (pitch 0.5, on the way up)
          if (i === 15 && zoom === 6.5) {
            tries++;
            if (dist() <= zoom - 2) nearer++;
          }
        }
      }
    }
    expect(worst, `the least part of a step that reached the view: ${where}`).toBeGreaterThanOrEqual(0.8);
    expect(stuck, 'where the eye was inside a solid piece').toBe('');
    expect(close, 'where the eye was nearer than 0.6 m').toBe('');
    expect(hidden, 'where a beam stood between the eye and his chest').toBe('');
    expect(nearer, `lenses at least 2 m nearer than the zoom at pitch 0.5, of ${tries} set-ups`).toBeGreaterThan(tries / 2);
  }, 60_000);

  it('passes a piece only up to the height of the beam as it is drawn there', () => {
    const one = gateAt(0), g = gates[0];
    for (const v of [0, 1.8, -1.8, 3.4, -3.4]) expect(one.covers(piece(g, v)), `the beam's own piece at ${v}`).toBe(true);
    // (the tips are drawn up to 5.56, the middle up to 5.08)
    expect(one.covers(piece(g, 3.4, 5.8)), 'higher than the tip').toBe(false);
    expect(one.covers(piece(g, 0, 5.3)), 'higher than the middle').toBe(false);
    expect(one.covers(piece(g, 0, 5.15)), 'a little over the middle').toBe(true);
    expect(one.covers(piece(g, 0, 5.08, 0.7)), 'in front of the beam').toBe(false);
  });
});

describe('the camera over his shoulder beside a wall', () => {
  // he looks along +Z, so his right is -X; the wall's face is at x = `face`
  const world = (...boxes: ReturnType<typeof box3>[]): PhysicsWorld => new PhysicsWorld({ terrain: terrainFromFn(-50, -50, 2, 51, 51, () => 0), solids: boxes.map((box, i) => ({ id: i + 1, box, material: 'stone' as const })), zones: [], rivers: [], bounds: box3(-50, -10, -50, 50, 50, 50), spawns: { player: { ...FEET }, playerYaw: 0, enemies: [] } } as unknown as Level);
  const wall = (face: number): ReturnType<typeof box3> => box3(face - 1, 0, -20, face, 8, 20);

  it('stays out of a wall on his right, and keeps its full place where there is room', () => {
    for (const [face, side] of [[-0.36, 0.21], [-0.5, 0.35], [-3, 0.45]] as const) {
      const cam = new ThirdPersonCamera(), physics = world(wall(face));
      cam.snap(FEET, 0);
      cam.follow(FEET, 1 / 60, physics);
      expect(cam.target.x, `wall at ${face}`).toBeCloseTo(-side, 3);
      expect(cam.position.x).toBeGreaterThan(face + 0.14);
      // (and it looks back along the wall at its full distance, not from close behind him)
      expect(Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z)).toBeGreaterThan(6);
    }
  });

  it('comes no nearer while it makes room: two posts one after the other leave it at its full distance', () => {
    const cam = new ThirdPersonCamera(), physics = world(box3(-1, 0, 4, -0.38, 8, 4.3), box3(-1, 0, 5.2, -0.42, 8, 5.5));
    cam.snap(FEET, 0);
    let last = 6.5, jump = 0;
    for (let i = 0; i < 200; i++) {
      cam.follow({ x: 0, y: 0, z: i * 0.05 }, 1 / 60, physics);
      const d = Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
      jump = Math.max(jump, last - d); last = d;
    }
    expect(jump).toBeLessThan(0.05);
  });

  it('slides in and out as he runs past a post, never in a jump, and is back in its place after it', () => {
    const cam = new ThirdPersonCamera(), physics = world(box3(-1.2, 0, 4, -0.4, 8, 4.8));
    cam.snap(FEET, 0);
    let x = NaN, most = 0, least = Infinity;
    for (let i = 0; i < 360; i++) {
      cam.follow({ x: 0, y: 0, z: i * 0.05 }, 1 / 60, physics);
      if (i) most = Math.max(most, Math.abs(cam.target.x - x));
      x = cam.target.x; least = Math.min(least, -x);
    }
    expect(least).toBeCloseTo(0.25, 2);
    expect(most).toBeLessThanOrEqual(4 / 60 + 1e-6);
    expect(-x).toBeCloseTo(0.45, 2);
  });
});
