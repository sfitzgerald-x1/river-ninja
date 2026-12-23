// A REAL THROW, SEEN AS THE PLAYER SEES IT. The sorcerer's own fight feeds the real effects renderer: every place his bolts will burn
// shows small flames from the step they leave him until it burns, and nowhere burns that did not show them. (Sol's review of 9c17cac5:
// the mechanics announced those places and the renderer dropped the event.) It stands here because it needs both sides: mechanics never
// import the renderer, nor the renderer mechanics.
import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Action, Level } from '../../core/contract';
import { EventBus } from '../../core/events';
import { scriptedInput } from '../../core/input';
import { SORCERER } from '../../mechanics/sorcerer/spells';
import { box3, distXZ, Rng, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { arena, at, flat, solid, spawn } from '../../mechanics/sorcerer/testkit';
import { fireField } from '../../mechanics/shared/fire';
import { InkVfx } from '../../render/vfx';
import { Stamp } from '../../render/vfx/ink';
import { FLAMES } from '../../render/vfx/sorcerer';

afterEach(() => vi.unstubAllGlobals());

/** One of his small flames, near (`f`) or from afar (deeper, towards the edge colour: encounters.ts, `kindling`). */
const like = (c: { getX(i: number): number; getY(i: number): number; getZ(i: number): number }, i: number, f: T.Color): boolean => {
  const e = FLAMES.ochre.edge;
  const [p, d] = [[c.getX(i) - f.r, c.getY(i) - f.g, c.getZ(i) - f.b], [e.r - f.r, e.g - f.g, e.b - f.b]];
  const t = Math.min(0.85, Math.max(0, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
  return Math.abs(p[0] - t * d[0]) + Math.abs(p[1] - t * d[1]) + Math.abs(p[2] - t * d[2]) < 1e-4;
};
/** The real InkVfx on a scene without a canvas. */
function effects() {
  const blank = { canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>;
  const ctx = new Proxy(blank, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const [vfx, scene, camera] = [new InkVfx(), new T.Scene(), new T.PerspectiveCamera(60, 16 / 9, 0.1, 400)];
  const m = new T.Matrix4();
  const his = [FLAMES.ochre.small, FLAMES.ochre.spark];
  return {
    vfx,
    scene,
    camera,
    /** the small warning flames that stand on the ground within `r` m of x / z this frame */
    small(x: number, z: number, r: number): number {
      const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh;
      const tile = stamps.geometry.getAttribute('params');
      const c = stamps.instanceColor!;
      let n = 0;
      for (let i = 0; i < stamps.count; i++) {
        if (tile.getY(i) !== Stamp.Bead || !his.some((f) => like(c, i, f))) continue;
        stamps.getMatrixAt(i, m);
        if (m.elements[13] < 1 && Math.hypot(m.elements[12] - x, m.elements[14] - z) < r) n++;
      }
      return n;
    },
    /** the small flames of a mark, its disc and its streak from b to a, that are in the picture this frame */
    seen(a: Vec3, r: number, b?: Vec3, half = 0): number {
      const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh;
      const tile = stamps.geometry.getAttribute('params');
      const c = stamps.instanceColor!;
      const [dx, dz] = b ? [a.x - b.x, a.z - b.z] : [0, 0];
      let n = 0;
      for (let i = 0; i < stamps.count; i++) {
        if (tile.getY(i) !== Stamp.Bead || !his.some((f) => like(c, i, f))) continue;
        stamps.getMatrixAt(i, m);
        const p = new T.Vector3().setFromMatrixPosition(m);
        const k = b ? Math.min(1, Math.max(0, ((p.x - b.x) * dx + (p.z - b.z) * dz) / (dx * dx + dz * dz))) : 0;
        if (Math.hypot(p.x - a.x, p.z - a.z) > r + 0.02 && !(b && Math.hypot(p.x - b.x - k * dx, p.z - b.z - k * dz) < half + 0.02)) continue;
        p.project(camera);
        if (p.z < 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1) n++;
      }
      return n;
    },
    /** where each small flame stands now */
    beads(): Vec3[] {
      const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh;
      const tile = stamps.geometry.getAttribute('params');
      const c = stamps.instanceColor!;
      const out: Vec3[] = [];
      for (let i = 0; i < stamps.count; i++) {
        if (tile.getY(i) !== Stamp.Bead || !his.some((f) => like(c, i, f))) continue;
        stamps.getMatrixAt(i, m);
        const p = new T.Vector3().setFromMatrixPosition(m);
        out.push({ x: p.x, y: p.y, z: p.z });
      }
      return out;
    },
    /** the flames of burning ground there */
    burning(x: number, z: number, r: number): number {
      const low = scene.getObjectByName('Low fire') as T.Mesh<T.InstancedBufferGeometry>;
      const foot = low.geometry.getAttribute('aFoot');
      let n = 0;
      for (let i = 0; low.visible && i < low.geometry.instanceCount; i++) if (Math.hypot(foot.getX(i) - x, foot.getZ(i) - z) < r) n++;
      return n;
    },
  };
}

it('every place a real throw will burn shows its small flames before it burns, and no other place burns', () => {
  const w = arena([spawn(301, at(0, 0, 0))], at(0, 0, 11), { yaw: Math.PI, maxHp: 500 });
  const fx = effects();
  fx.vfx.attach(w.sim.events);
  fx.vfx.init(fx.scene, fx.camera);
  interface Spot { x: number; z: number; r: number; from: number; shown: number; least: number; lit: number | null; burnt: number }
  const spots = new Map<number, Spot>();
  const strays: string[] = [];
  let last: GameEvents['groundTellLit'] | null = null;
  w.sim.events.on('groundTell', (e) => {
    if (e.kind === 'fireDisc') spots.set(e.tellId!, { x: e.a.x, z: e.a.z, r: e.radius!, from: w.sim.time, shown: 0, least: Infinity, lit: null, burnt: 0 });
  });
  w.sim.events.on('groundTellLit', (e) => {
    last = e;
    const s = spots.get(e.tellId);
    if (s) s.lit = w.sim.time;
  });
  w.sim.events.on('fireZone', (e) => {
    const s = last && spots.get(last.tellId);
    if (!s || Math.hypot(e.pos.x - s.x, e.pos.z - s.z) > 1e-6) strays.push(`${e.pos.x.toFixed(2)}, ${e.pos.z.toFixed(2)}`);
  });
  w.step();
  w.alertAll();
  const facing = () => scriptedInput([], [], [], Math.atan2(w.sorcerers[0].pos.x - w.player.pos.x, w.sorcerers[0].pos.z - w.player.pos.z));
  w.run(12, facing, () => {
    const eye = w.rig.position;
    fx.camera.position.set(eye.x, eye.y, eye.z);
    fx.camera.lookAt(w.sorcerers[0].pos.x, w.sorcerers[0].pos.y, w.sorcerers[0].pos.z);
    fx.camera.updateMatrixWorld(true);
    fx.vfx.update(FIXED_DT, w.sim.actors.map((a) => a.view()), w.sim.time, w.sim.projectiles.map((p) => p.view()), fireField(w.sim.physics).views());
    for (const s of spots.values()) {
      if (s.lit === null) {
        const n = fx.small(s.x, s.z, s.r + 0.02);
        if (n) s.shown++;
        s.least = Math.min(s.least, n);
        expect(fx.burning(s.x, s.z, s.r)).toBe(0); // (small flames only, until it is lit)
      } else s.burnt = Math.max(s.burnt, fx.burning(s.x, s.z, s.r));
    }
    return spots.size > 0 && [...spots.values()].every((s) => s.lit !== null && w.sim.time > s.lit + 1);
  });
  const all = [...spots.values()];
  console.log(`[throw] ${all.length} places announced: ${all.map((s) => `${s.least} or more small flames for ${(s.lit! - s.from).toFixed(2)} s, then ${s.burnt} flames burning`).join('; ')}`);
  expect(all).toHaveLength(3);
  expect(strays).toEqual([]);
  for (const s of all) {
    expect(s.shown).toBeGreaterThan(40); // (steps of it: at least 0.9 s of flight)
    expect(s.least).toBeGreaterThan(3);
    expect(s.burnt).toBeGreaterThan(4);
  }
});

// THE MARK ON THE PLACE WHERE HE STOPS (the lead's row; his ruling about the stopped sprint rests on it). Who sprints aside for 0.64 to 0.76 s as
// the fan leaves and then stops comes to rest where an outer bolt comes down, and is hit. That is fair only if the place was marked for him: its
// small flames in the picture, or the arrow to it at the screen's edge, for at least half a second without a break until it hits him.
it('who stops on an outer bolt\'s place had seen its flames, or the arrow to it, for half a second, on a wide screen and on an upright phone', { timeout: 600_000 }, () => {
  for (const [name, W, H] of [['1280 x 720', 1280, 720], ['390 x 844', 390, 844]] as const) {
    const seen: { by: 'flames' | 'arrow' | 'both'; t: number }[] = [];
    let thrown = 0;
    for (const hold of [0.64, 0.68, 0.72, 0.76]) for (const d of [8, 10, 12]) for (const i of [0, 1, 2, 3]) {
      const a = i * 0.5;
      const w = arena([spawn(301 + i, at(0, 0, 0), a)], at(Math.sin(a) * 10, 0, Math.cos(a) * 10), { yaw: a + Math.PI, maxHp: 500 });
      const s = w.sorcerers[0];
      const fx = effects();
      fx.vfx.attach(w.sim.events);
      fx.vfx.init(fx.scene, fx.camera);
      fx.camera.aspect = W / H;
      fx.camera.updateProjectionMatrix();
      const spots: { id: number; x: number; y: number; z: number; r: number; t: number; flames: boolean; arrow: boolean }[] = [];
      const bolts: number[] = [];
      let hit = -1;
      w.sim.events.on('throw', (e) => { if (e.kind === 'fireBolt') bolts.push(e.projectileId); });
      w.sim.events.on('groundTell', (e) => { if (e.kind === 'fireDisc') spots.push({ id: e.tellId!, ...e.a, r: e.radius!, t: 0, flames: false, arrow: false }); });
      w.sim.events.on('projectileImpact', (e) => { if (e.onEntity && !e.harmless && bolts.includes(e.projectileId) && hit < 0) hit = bolts.indexOf(e.projectileId); });
      const face = (keys: Action[] = []) => scriptedInput(keys, [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z));
      const frame = () => {
        const [c, f] = [w.rig.position, w.rig.forward()];
        fx.camera.position.set(c.x, c.y, c.z);
        fx.camera.lookAt(c.x + f.x, c.y + f.y, c.z + f.z);
        fx.camera.updateMatrixWorld(true);
        const views = w.sim.actors.map((q) => q.view());
        fx.vfx.update(FIXED_DT, views, w.sim.time, w.sim.projectiles.map((p) => p.view()), fireField(w.sim.physics).views());
        const off = fx.vfx.offscreen;
        off.layout(W, H, fx.camera, views.find((v) => v.id === w.player.id));
        const tells = (off as unknown as { tells: { live: boolean; tell: number; angle: number; alpha: number; at: number }[] }).tells;
        for (const q of spots) {
          const p = new T.Vector3(q.x, q.y + 0.2, q.z).project(fx.camera);
          const inside = p.z < 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
          const flames = inside && fx.small(q.x, q.z, q.r + 0.02) > 3;
          const t = tells.find((k) => k.live && k.tell === q.id);
          const arrow = !!t && !inside && t.alpha > 0.5 && off.marks.slice(0, off.shown).some((k) => !k.quiet && Math.abs(Math.atan2(Math.sin(k.angle - t.angle), Math.cos(k.angle - t.angle))) < 0.6);
          if (flames || arrow) [q.t, q.flames, q.arrow] = [q.t + FIXED_DT, q.flames || flames, q.arrow || arrow];
          else [q.t, q.flames, q.arrow] = [0, false, false];
        }
      };
      w.step();
      w.alertAll();
      if (!w.run(16, () => face(), () => s.debug().act === 'charge' && s.debug().spell === 'fan' && s.debug().actT > SORCERER.charge - 0.3)) continue;
      const up = s.pos.y - w.sim.physics.terrainHeight(s.pos.x, s.pos.z);
      w.run(0.9, () => face(), () => {
        frame();
        if (s.stats.casts.fan) return true;
        const b = Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z);
        const [x, z] = [w.player.pos.x + Math.sin(b) * d, w.player.pos.z + Math.cos(b) * d];
        Object.assign(s.pos, { x, y: w.sim.physics.terrainHeight(x, z) + up, z });
        return false;
      });
      if (!s.stats.casts.fan) continue;
      thrown++;
      const left = w.sim.time;
      w.run(2, (t) => (t - left >= 0.33 && t - left < 0.33 + hold ? face([i % 2 ? 'left' : 'right', 'sprint']) : face()), () => (hit < 0 && frame(), hit >= 0));
      if (hit !== 0 && hit !== 2) continue;
      const q = spots.reduce((x, k) => (Math.hypot(k.x - w.player.pos.x, k.z - w.player.pos.z) < Math.hypot(x.x - w.player.pos.x, x.z - w.player.pos.z) ? k : x));
      seen.push({ by: q.flames && q.arrow ? 'both' : q.arrow ? 'arrow' : 'flames', t: q.t });
    }
    const n = (k: string) => seen.filter((q) => q.by === k).length;
    const ts = seen.map((q) => q.t).sort((x, y) => x - y);
    console.log(`[mark] ${name}: ${thrown} fans, ${seen.length} hits by an outer bolt on who had stopped; its place marked without a break until then for ${ts[0]?.toFixed(2)} s at least, ${ts[ts.length >> 1]?.toFixed(2)} at the median; by flames ${n('flames')}, by the arrow ${n('arrow')}, by one and then the other ${n('both')}; under 0.5 s: ${ts.filter((t) => t < 0.5).length}`);
    expect(seen.length).toBeGreaterThan(20);
    expect(ts.filter((t) => t < 0.5)).toHaveLength(0);
  }
});

// EVERY MARK IS SEEN BY WHO IS HIT ON IT (the lead's row): whatever he stands on, the mark of that very bolt, its disc or its streak, was in his
// picture, or the arrow to it at the edge, for at least half a second without a break until it hit him. (What stands before a flame, a railing or
// fern, is not asked here.)
const WATER = (): Level => flat({ height: (_x, z) => (Math.abs(z) < 40 ? -0.8 : 0), extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [80, 80], surfaceY: [-0.2, -0.2], flow: 0 }] as never } });
const PLANKS = (): Level => flat({ height: () => -0.25, solids: [solid(box3(-60, -0.25, -60, 60, 0, 60), { material: 'wood' })] });
const STEPS = (): Level => flat({ solids: Array.from({ length: 15 }, (_, k) => (k - 7) * 4).map((z) => solid(box3(-40, 0, z - 1, 40, 0.25, z + 1))) });
it('who is hit had seen the mark of that bolt for half a second: on open ground, in water, on planks, on steps and right under him, on both screens', { timeout: 900_000 }, () => {
  for (const [name, W, H] of [['1280 x 720', 1280, 720], ['390 x 844', 390, 844]] as const)
    for (const [floor, level, under] of [['open ground', () => flat(), false], ['water', WATER, false], ['planks', PLANKS, false], ['steps', STEPS, false], ['right under him', () => flat(), true]] as [string, () => Level, boolean][]) {
      const seen: { t: number; least: number; arrow: boolean }[] = [];
      let thrown = 0;
      for (let i = 0; i < 20; i++) {
        const away = i % 2 === 1 && !under;
        const wet = floor === 'water';
        const w = arena([spawn(301 + i, at(0, 0, wet ? 42 : 0), Math.PI)], at((i % 5) - 2, wet ? -0.8 : 0, wet ? 30 : -10 - (i % 3)), { level: level(), yaw: 0, maxHp: 500 });
        const s = w.sorcerers[0];
        const fx = effects();
        fx.vfx.attach(w.sim.events);
        fx.vfx.init(fx.scene, fx.camera);
        fx.vfx.setLevel(w.level);
        fx.vfx.setPhysics(w.sim.physics);
        fx.vfx.setGroundSampler(((x: number, z: number, y: number) => ({ y: w.sim.physics.groundHeight(x, z, y + 0.5).y, normal: { x: 0, y: 1, z: 0 } })) as never);
        fx.camera.aspect = W / H;
        fx.camera.updateProjectionMatrix();
        const marks = new Map<number, { id: number; a: Vec3; r: number; b?: Vec3; half: number; t: number; least: number; arrow: boolean }>();
        let bolt = -1;
        let hit = -1;
        w.sim.events.on('throw', (e) => void (e.kind === 'fireBolt' && (bolt = e.projectileId)));
        w.sim.events.on('groundTell', (e) => void (e.kind === 'fireDisc' && marks.set(bolt, { id: e.tellId!, a: { ...e.a }, r: e.radius!, ...(e.b ? { b: { ...e.b } } : {}), half: e.halfWidth ?? 0, t: 0, least: Infinity, arrow: false })));
        w.sim.events.on('projectileImpact', (e) => void (e.onEntity && !e.harmless && marks.has(e.projectileId) && hit < 0 && (hit = e.projectileId)));
        const look = (off: boolean) => Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z) + (off ? Math.PI : 0);
        const frame = () => {
          const [c, f] = [w.rig.position, w.rig.forward()];
          fx.camera.position.set(c.x, c.y, c.z);
          fx.camera.lookAt(c.x + f.x, c.y + f.y, c.z + f.z);
          fx.camera.updateMatrixWorld(true);
          const views = w.sim.actors.map((q) => q.view());
          fx.vfx.update(FIXED_DT, views, w.sim.time, w.sim.projectiles.map((p) => p.view()), fireField(w.sim.physics).views());
          const off = fx.vfx.offscreen;
          off.layout(W, H, fx.camera, views.find((v) => v.id === w.player.id));
          const tells = (off as unknown as { tells: { live: boolean; tell: number; angle: number; alpha: number }[] }).tells;
          for (const q of marks.values()) {
            const n = fx.seen(q.a, q.r, q.b, q.half);
            const t = tells.find((k) => k.live && k.tell === q.id);
            const arrow = !!t && t.alpha > 0.5 && off.marks.slice(0, off.shown).some((k) => !k.quiet && Math.abs(Math.atan2(Math.sin(k.angle - t.angle), Math.cos(k.angle - t.angle))) < 0.6);
            if (n > 3 || arrow) [q.t, q.least, q.arrow] = [q.t + FIXED_DT, Math.min(q.least, arrow ? q.least : n), q.arrow || arrow];
            else [q.t, q.least, q.arrow] = [0, Infinity, false];
          }
        };
        w.step();
        w.alertAll();
        const flees = () => away && ((s.debug().act === 'charge' && s.debug().actT > 0.6) || s.stats.casts.fan > 0);
        const input = () => scriptedInput(flees() ? ['forward'] : [], [], [], look(flees()));
        if (!w.run(20, input, () => {
          const q = s.debug();
          if (under && q.act === 'charge' && q.spell === 'fan' && q.actT > SORCERER.charge - 0.12) Object.assign(s.pos, { x: w.player.pos.x + Math.sin(i) * (i % 4) * 0.8, z: w.player.pos.z + Math.cos(i) * (i % 4) * 0.8 });
          frame();
          return s.stats.casts.fan === 1;
        })) continue;
        thrown++;
        w.run(2.5, input, () => (hit < 0 && frame(), hit >= 0));
        const q = marks.get(hit);
        if (hit >= 0 && q) seen.push({ t: q.t, least: q.least, arrow: q.arrow });
      }
      const ts = seen.map((q) => q.t).sort((x, y) => x - y);
      console.log(`[seen] ${name}, ${floor}: ${thrown} fans, ${seen.length} hits; the mark of that bolt seen without a break until then for ${ts[0]?.toFixed(2)} s at least, ${ts[ts.length >> 1]?.toFixed(2)} at the median; ${seen.filter((q) => q.arrow).length} with an arrow; by flames alone never fewer than ${Math.min(...seen.filter((q) => !q.arrow).map((q) => q.least))}`);
      expect(thrown).toBeGreaterThanOrEqual(18);
      expect(seen.length).toBeGreaterThan(0.6 * thrown);
      expect(ts.filter((t) => t < 0.5)).toHaveLength(0);
    }
});

// FLAME AND HIT ARE ONE (the user: "no flame means it is safe", both ways round; the lead: one rule for what is drawn and what harms). The drawing and
// the mechanics each ask it with their own code, so they are held against each other here, on every kind of ground.
type Mark = { a: Vec3; radius: number; b?: Vec3; halfWidth?: number; places?: readonly number[] };
/** m from `p` to the nearest place of this mark on his floor `y`. */
const toPlace = (t: Mark, p: Vec3, y: number): number => {
  let d = Infinity;
  const q = t.places ?? [];
  for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i + 1] - y) < 0.4) d = Math.min(d, Math.hypot(q[i] - p.x, q[i + 2] - p.z));
  return d;
};
/** m from `p` to the edge of what is drawn of this mark, its disc or its streak with square ends (below 0: within it). */
const outside = (t: Mark, p: Vec3): number => {
  const disc = distXZ(t.a, p) - t.radius;
  if (!t.b) return disc;
  const l = distXZ(t.a, t.b);
  const [ux, uz] = [(t.a.x - t.b.x) / l, (t.a.z - t.b.z) / l];
  const along = (p.x - t.b.x) * ux + (p.z - t.b.z) * uz;
  const [ahead, aside] = [Math.max(-along, along - l), Math.abs((p.x - t.b.x) * uz - (p.z - t.b.z) * ux) - t.halfWidth!];
  return Math.min(disc, ahead <= 0 && aside <= 0 ? Math.max(ahead, aside) : Math.hypot(Math.max(0, ahead), Math.max(0, aside)));
};
const flying = (w: ReturnType<typeof arena>): number => w.sim.projectiles.filter((p) => p.view().kind === 'fireBolt' && !p.view().stuck).length;
const WOOD = { material: 'wood' } as const;
const GROUNDS: [string, () => Level][] = [
  ['open ground', () => flat()],
  ['a slope of 1 in 4', () => flat({ height: (_x, z) => Math.min(0, z + 4) * -0.25 })],
  ['a stair up', () => flat({ solids: Array.from({ length: 8 }, (_, k) => solid(box3(-40, 0, k === 7 ? -40 : -7 - k, 40, 0.3 * (k + 1), -6 - k))) })],
  ['a deck of 1.2 m beside it', () => flat({ solids: [solid(box3(0.4, 0, -20, 12, 1.2, -2), WOOD)] })],
  ['a deck of 2.5 m beside it', () => flat({ solids: [solid(box3(0.4, 0, -20, 12, 2.5, -2), WOOD)] })],
  ['a thin wall beside it', () => flat({ solids: [solid(box3(0.4, 0, -20, 0.5, 4, -2))] })],
  ['a wall behind him', () => flat({ solids: [solid(box3(-40, 0, -14.5, 40, 8, -13.5))] })],
  ['a drop of 1.35 m', () => flat({ height: (_x, z) => (z < -10 ? -1.35 : 0) })],
  ['a drop of 4 m', () => flat({ height: (_x, z) => (z < -10 ? -4 : 0) })],
  ['a river bank', () => flat({ height: (_x, z) => (z < -10 ? -0.8 : 0), extra: { rivers: [{ points: [{ x: -80, y: -20 }, { x: 80, y: -20 }], widths: [20, 20], surfaceY: [-0.2, -0.2], flow: 0 }] as never } })],
];
it('where a small flame stands who stands there is harmed, and who is hit has a small flame at his feet, on every kind of ground', { timeout: 900_000 }, () => {
  const all = Number((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.MARKS_TRIES ?? 24);
  for (const [name, level] of GROUNDS) {
    const rng = new Rng(83);
    let [stood, moved, hits, out, far] = [0, 0, 0, 0, -Infinity];
    const gaps: number[] = [];
    const spared: string[] = [];
    const bare: string[] = [];
    for (let k = 0; stood + moved < 2 * all && k < 6 * all; k++) {
      const w = arena([spawn(301, at(0, 0, 0), Math.PI)], at((k % 5) * 0.3 - 1.2, 0, -8 - (k % 5)), { level: level(), yaw: 0, maxHp: 500 });
      const ph = w.sim.physics;
      const ground = (x: number, z: number, y: number) => Math.max(ph.groundHeight(x, z, y).y, ph.waterAt(x, z)?.surfaceY ?? -Infinity);
      w.player.pos.y = ground(w.player.pos.x, w.player.pos.z, 10);
      const s = w.sorcerers[0];
      const fx = effects();
      fx.vfx.attach(w.sim.events);
      fx.vfx.init(fx.scene, fx.camera);
      fx.vfx.setLevel(w.level);
      fx.vfx.setPhysics(ph);
      fx.vfx.setGroundSampler(((x: number, z: number, y: number) => ({ y: ph.groundHeight(x, z, y + 0.5).y, normal: { x: 0, y: 1, z: 0 } })) as never);
      const draw = () => {
        const [c, f] = [w.rig.position, w.rig.forward()];
        fx.camera.position.set(c.x, c.y, c.z);
        fx.camera.lookAt(c.x + f.x, c.y + f.y, c.z + f.z);
        fx.camera.updateMatrixWorld(true);
        fx.vfx.update(FIXED_DT, w.sim.actors.map((q) => q.view()), w.sim.time, w.sim.projectiles.map((p) => p.view()), fireField(ph).views());
      };
      const yaw = () => Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z);
      const mine = new Set<number>();
      const marks = () => w.events('groundTell', (e) => e.ownerId === 301 && e.kind === 'fireDisc').map((e) => e.p as unknown as Mark);
      let beads: Vec3[] = [];
      let [harmed, fresh] = [false, true];
      // (each bolt's own mark: its tell follows its throw at once)
      const own = new Map<number, Mark>();
      let last = -1;
      w.sim.events.on('throw', (e) => void (e.kind === 'fireBolt' && mine.add((last = e.projectileId))));
      w.sim.events.on('groundTell', (e) => void (e.kind === 'fireDisc' && own.set(last, e as unknown as Mark)));
      w.sim.events.on('hit', (e) => void (e.targetId === w.player.id && e.attackerId === 301 && (harmed = true)));
      const stands = k % 2 === 0;
      w.sim.events.on('projectileImpact', (e) => {
        if (stands || !e.onEntity || !mine.has(e.projectileId)) return;
        if (e.harmless) return void out++;
        hits++;
        const p = w.player.pos;
        const y = ground(p.x, p.z, p.y + 0.1);
        // (to the edge of what is drawn of THIS bolt's mark, and to a flame of its own on his floor: they are strewn, not laid side by side)
        const its = own.get(e.projectileId);
        const near = its ? Math.min(...beads.filter((b) => Math.abs(b.y - y) < 0.6 && outside(its, b) < 0.1).map((b) => distXZ(b, p))) : Infinity;
        const edge = its ? outside(its, p) : Infinity;
        if (its && toPlace(its, p, y) > 0.251) bare.push(`no place of its mark within ${toPlace(its, p, y).toFixed(2)} m`);
        far = Math.max(far, edge);
        if (edge > 0.251 || near > 1) bare.push(`${edge.toFixed(2)} m outside, the nearest flame ${near.toFixed(2)} m off, he at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`);
      });
      w.step();
      w.alertAll();
      if (!w.run(20, () => scriptedInput([], [], [], yaw()), () => ((s.debug().act === 'charge' || s.stats.casts.fan > 0) && draw(), s.stats.casts.fan === 1))) continue;
      const left = w.sim.time;
      w.run(0.05, () => scriptedInput([], [], [], yaw()), () => (draw(), false));
      beads = fx.beads();
      if (!beads.length) continue;
      // how far from the next flame can he be within a streak? (on open ground, where all of it is drawn)
      if (name === 'open ground') for (const q of marks()) if (q.b) for (let i = 0; i < 40; i++) {
        const l = distXZ(q.a, q.b);
        const [u, v] = [rng.next(), (rng.next() * 2 - 1) * q.halfWidth!];
        const c = { x: q.b.x + (q.a.x - q.b.x) * u + ((q.a.z - q.b.z) / l) * v, y: 0, z: q.b.z + (q.a.z - q.b.z) * u - ((q.a.x - q.b.x) / l) * v };
        gaps.push(Math.min(...beads.map((b) => distXZ(b, c))));
      }
      const mid = beads[Math.floor(rng.next() * beads.length)];
      const free = (q: Vec3) => ph.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.4, z: q.z }, radius: 0.35, height: 1.3 }));
      let q: Vec3 | null = null;
      for (let i = 0; i < 20 && !q; i++) {
        const [a, d] = [rng.next() * Math.PI * 2, stands ? 0 : (k % 4 === 1 ? 3 : 1.1) * Math.sqrt(rng.next())];
        const [x, z] = [mid.x + Math.sin(a) * d, mid.z + Math.cos(a) * d];
        const c = { x, y: ph.groundHeight(x, z, stands ? mid.y + 0.3 : 6).y, z };
        if (free(c)) q = c;
        if (stands) break;
      }
      if (!q) continue; // (a flame so near a wall that nobody fits there)
      Object.assign(w.player.pos, q);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      harmed = false;
      if (stands) {
        stood++;
        w.run(2.6, () => scriptedInput([], [], [], yaw()), () => harmed);
        if (!harmed) spared.push(`${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}`);
        continue;
      }
      moved++;
      // (one in three stands still there, near a flame or on something beside it)
      const [way, runs, jumpAt] = [rng.next() * Math.PI * 2, rng.chance(0.5), rng.chance(1 / 3) ? Infinity : left + 0.1 + rng.next()];
      w.run(2, () => {
        const go = fresh && w.sim.time >= jumpAt;
        if (go) fresh = false;
        return scriptedInput([...(runs && jumpAt < Infinity ? (['forward'] as Action[]) : []), ...(fresh ? [] : (['jump'] as Action[]))], go ? ['jump'] : [], [], way);
      }, () => (draw(), (beads = ((n) => (n.length ? n : beads))(fx.beads())), false));
    }
    console.log(`[both] ${name}: ${stood} stood at a flame, spared ${spared.length}${spared.length ? ' (' + spared.slice(0, 6).join('; ') + ')' : ''}; ${moved} moved about and jumped, ${hits} hits, his feet at most ${far.toFixed(2)} m outside the edge of what is drawn${bare.length ? ', BARE ' + bare.slice(0, 5).join('; ') : ''}; ${out} bolts went out on him`);
    // (the lead's bar, 49 of 50: at the very edge a bolt only grazes him, and on a stair it may meet the next step's edge a hand before him)
    expect.soft(spared.length).toBeLessThanOrEqual(Math.ceil(0.02 * stood));
    expect.soft(bare).toEqual([]);
    if (gaps.length) {
      gaps.sort((x, y) => x - y);
      console.log(`[gaps] within a streak the next small flame is ${gaps[gaps.length >> 1].toFixed(2)} m away at the median, ${gaps[Math.floor(gaps.length * 0.95)].toFixed(2)} m for one place in twenty, ${gaps[gaps.length - 1].toFixed(2)} m at most (${gaps.length} places)`);
    }
    expect.soft(stood).toBeGreaterThan(0.6 * all);
    expect.soft(moved).toBeGreaterThan(0.6 * all);
  }
});

const chunks = (q: readonly number[]): string[] => Array.from({ length: q.length / 3 }, (_, i) => q.slice(3 * i, 3 * i + 3).map((v) => v.toFixed(3)).join());
it('a gate that opens in the throw adds no place, one that shuts shelters who is behind it, and with none he is hit in the flames of that very bolt', { timeout: 600_000 }, () => {
  const all = Number((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.MARKS_TRIES ?? 24);
  // (the two controls: the drawing is not given the list of places, or not told that it has become shorter. The row must see flames behind the leaf there)
  for (const [gate, kept] of [['none', ''], ['opens', ''], ['shuts', ''], ['opens', 'the list'], ['shuts', 'the news']] as const) {
    let [n, hits, out, lit, soonest] = [0, 0, 0, 0, Infinity];
    let [lied, told] = [0, 0]; // fans with a live flame of that bolt behind the leaf more than a step after it stood so; and with a shorter list
    const wrong: string[] = [];
    const tries = kept ? Math.ceil(all / 4) : all;
    for (let k = 0; n < tries && k < tries * 40; k++) {
      const w = arena([spawn(301, at(0, 0, 0), Math.PI)], at(0, 0, -8 - (k % 9) / 2), { level: flat(), yaw: 0, maxHp: 500 });
      const ph = w.sim.physics;
      // (it stands along the way of the middle bolt, before him, 0.1 m to its side)
      const leaf = solid(box3(0.1, 0, w.player.pos.z + 0.7, 0.15, 4, w.player.pos.z + 2.6));
      const s = w.sorcerers[0];
      const own = new Map<number, Mark>();
      let last = -1;
      w.sim.events.on('throw', (e) => void (e.kind === 'fireBolt' && (last = e.projectileId)));
      w.sim.events.on('groundTell', (e) => void (e.kind === 'fireDisc' && own.set(last, e as unknown as Mark)));
      const fx = effects();
      // (the drawing sees ONE bolt: the tells of his fire are held back, and only that of the bolt this is about is passed on)
      const bus = new EventBus<GameEvents>();
      fx.vfx.attach(bus);
      let its: number | null = null;
      const held = new Map<number, GameEvents['groundTell']>();
      w.sim.events.onAny((type, p) => {
        const e = p as { ownerId?: number; tellId?: number; kind?: string };
        if (type === 'groundTell' && e.ownerId === 301 && e.kind === 'fireDisc') return void held.set(e.tellId!, p as GameEvents['groundTell']);
        if (String(type).startsWith('groundTell') && e.ownerId === 301 && held.has(e.tellId!) && e.tellId !== its) return;
        if (type === 'groundTellPlaces' && kept === 'the news') return;
        bus.emit(type, p as never);
      });
      fx.vfx.init(fx.scene, fx.camera);
      fx.vfx.setLevel(w.level);
      fx.vfx.setPhysics(ph);
      fx.vfx.setGroundSampler(((x: number, z: number, y: number) => ({ y: ph.groundHeight(x, z, y + 0.5).y, normal: { x: 0, y: 1, z: 0 } })) as never);
      const draw = () => {
        const [c, f] = [w.rig.position, w.rig.forward()];
        fx.camera.position.set(c.x, c.y, c.z);
        fx.camera.lookAt(c.x + f.x, c.y + f.y, c.z + f.z);
        fx.camera.updateMatrixWorld(true);
        fx.vfx.update(FIXED_DT, w.sim.actors.map((q) => q.view()), w.sim.time, w.sim.projectiles.map((p) => p.view()), []);
      };
      const face = () => scriptedInput([], [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z));
      w.step();
      w.alertAll();
      if (!w.run(20, face, () => {
        // (straight before him as it leaves, so that its way runs along the leaf)
        const q = s.debug();
        if (q.act === 'charge' && q.spell === 'fan' && q.actT > SORCERER.charge - 0.06) {
          s.pos.x = 0;
          if (gate === 'opens' && !ph.dynamicSolids().length) ph.setDynamicSolids([leaf]);
        }
        if (q.act === 'charge') draw(); // (the effects must know him before his tells come: his flames have his colour)
        return s.stats.casts.fan === 1;
      })) continue;
      // behind the leaf, beside the way of one of the bolts, near enough for it to touch him
      const spot = [...own].map(([id, m]) => {
        const z = w.player.pos.z + 1.1 + 0.8 * ((k * 0.618) % 1);
        if (!m.b || Math.abs(m.a.z - m.b.z) < 1) return null;
        const u = (z - m.b.z) / (m.a.z - m.b.z);
        const x = m.b.x + (m.a.x - m.b.x) * u;
        return u > 0.05 && u < 0.95 && Math.abs(x) < 0.08 ? { id, m, z } : null;
      }).find((q) => q);
      if (!spot) continue;
      n++;
      its = (spot.m as unknown as { tellId: number }).tellId;
      const tell = { ...held.get(its)! };
      if (kept === 'the list') delete tell.places;
      bus.emit('groundTell', tell);
      let live = true;
      for (const type of ['groundTellLit', 'groundTellCancel', 'groundTellEnd'] as const) w.sim.events.on(type, (e) => void (e.ownerId === 301 && e.tellId === its && (live = false)));
      const first = new Set(chunks(spot.m.places!));
      w.sim.events.on('groundTellPlaces', (e) => {
        if (e.ownerId !== 301 || e.tellId !== its) return;
        told++;
        if (e.places.length >= spot.m.places!.length || chunks(e.places).some((c) => !first.has(c))) wrong.push('a list that is no shorter, or has a new place in it');
      });
      Object.assign(w.player.pos, { x: 0.51, y: 0, z: spot.z });
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      const left = w.sim.time;
      let since = NaN; // (a flame of that very mark stands beside him since)
      w.sim.events.on('projectileImpact', (e) => {
        if (!e.onEntity || !own.has(e.projectileId)) return;
        if (e.harmless) return void out++;
        hits++;
        if (e.projectileId !== spot.id) return;
        soonest = Math.min(soonest, w.sim.time - since);
        if (!(w.sim.time - since >= 0.5 - 2 * FIXED_DT)) wrong.push(`${(w.sim.time - since).toFixed(2)} s of its flame`);
      });
      const [acts, then] = [left + (gate === 'opens' ? 0.2 : 0.3), gate === 'opens' ? [] : [leaf]];
      let done = gate === 'none';
      let [stands, burnt] = [gate === 'opens' ? 0 : -1, 0]; // steps since the leaf stood or was away for good; and with a flame behind it
      w.run(2, face, () => {
        draw();
        if (stands >= 0) stands++;
        const beside = fx.beads().some((b) => outside(spot.m, b) < 0.1 && b.x > 0.15 && distXZ(b, w.player.pos) < 0.6);
        since = beside ? (Number.isNaN(since) ? w.sim.time : since) : NaN;
        // (right behind the leaf: past its ends he is hit, and flames belong there)
        if (stands > 0 && live && fx.beads().some((b) => outside(spot.m, b) < 0.1 && b.x > 0.15 && b.z > leaf.box.min.z && b.z < leaf.box.max.z)) burnt++;
        // (what moves now is seen by him on the next step, and drawn at its end: that is the one step)
        if (!done && w.sim.time >= acts) (done = true), ph.setDynamicSolids(then), (stands = Math.max(stands, 0));
        return flying(w) === 0;
      });
      if (burnt) lied++, (lit += burnt);
    }
    console.log(`[gate] ${gate === 'none' ? 'no gate' : `it ${gate}`}${kept ? `, ${kept} kept from the drawing` : ''}: ${n} stood behind its place beside a bolt's way: hit ${hits}, ${out} bolts went out on him; a live flame of that very bolt behind it in ${lied} fans (${lit} steps), a shorter list in ${told}`
      + `${Number.isFinite(soonest) ? `; its flame had stood beside him for ${soonest.toFixed(2)} s at least` : ''}${wrong.length ? '; WRONG ' + wrong.slice(0, 4).join('; ') : ''}`);
    expect.soft(n).toBeGreaterThan(0.5 * tries);
    expect.soft(wrong).toEqual([]);
    if (gate === 'none') expect.soft(hits).toBeGreaterThan(0.8 * n);
    else expect.soft(hits).toBe(0);
    if (kept) expect.soft(lied).toBeGreaterThan(0.8 * n);
    else expect.soft(lied).toBe(0);
    expect.soft(told).toBe(gate === 'shuts' ? n : 0);
  }
});

// (Sol: the list was right, but a flame at the rim was drawn a hand past the leaf. And a leaf just short of the landing place stops the bolt there)
it('a gate that shuts right across the place where a bolt lands: on the step after, a live flame stands behind the leaf only where a place is left, and on planks none is', { timeout: 600_000 }, () => {
  for (const [floor, level] of [['planks', PLANKS], ['ground that burns', () => flat()]] as [string, () => Level][])
    for (const off of [-0.45, -0.25, -0.05, 0.15, 0.35]) {
      let [n, frames, past, bad, places, near, deepest] = [0, 0, 0, 0, 0, 0, 0];
      for (let k = 0; k < 6; k++) {
        const w = arena([spawn(301, at(0, 0, 0), Math.PI)], at((k % 3) - 1, 0, -8 - k * 0.7), { level: level(), yaw: 0, maxHp: 500 });
        const ph = w.sim.physics;
        const s = w.sorcerers[0];
        const tells: GameEvents['groundTell'][] = [];
        const fx = effects();
        const bus = new EventBus<GameEvents>();
        fx.vfx.attach(bus);
        let its = -1;
        let live = true;
        let left: readonly number[] = [];
        w.sim.events.onAny((type, p) => {
          const e = p as { ownerId?: number; tellId?: number; kind?: string };
          if (type === 'groundTell' && e.ownerId === 301 && e.kind === 'fireDisc') return void tells.push(p as GameEvents['groundTell']);
          if (String(type).startsWith('groundTell') && e.ownerId === 301 && e.tellId !== its) return;
          if (type === 'groundTellPlaces') left = (p as GameEvents['groundTellPlaces']).places;
          if (['groundTellLit', 'groundTellCancel', 'groundTellEnd'].includes(String(type)) && e.tellId === its) live = false;
          bus.emit(type, p as never);
        });
        fx.vfx.init(fx.scene, fx.camera);
        fx.vfx.setLevel(w.level);
        fx.vfx.setPhysics(ph);
        fx.vfx.setGroundSampler(((x: number, z: number, y: number) => ({ y: ph.groundHeight(x, z, y + 0.5).y, normal: { x: 0, y: 1, z: 0 } })) as never);
        const draw = () => {
          const [c, f] = [w.rig.position, w.rig.forward()];
          fx.camera.position.set(c.x, c.y, c.z);
          fx.camera.lookAt(c.x + f.x, c.y + f.y, c.z + f.z);
          fx.camera.updateMatrixWorld(true);
          fx.vfx.update(FIXED_DT, w.sim.actors.map((q) => q.view()), w.sim.time, w.sim.projectiles.map((p) => p.view()), []);
        };
        const face = () => scriptedInput([], [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z));
        w.step();
        w.alertAll();
        if (!w.run(20, face, () => (s.debug().act === 'charge' && draw(), s.stats.casts.fan === 1))) continue;
        const tell = tells[1]; // the middle bolt: it flies toward -z
        if (!tell?.places) continue;
        n++;
        its = tell.tellId!;
        left = tell.places;
        bus.emit('groundTell', tell);
        Object.assign(w.player.pos, { x: 30, y: w.player.pos.y, z: 30 });
        w.run(0.3, face, () => (draw(), false));
        // (`off` m before its landing place, seen from him; below 0: behind it)
        const z = tell.a.z + off;
        ph.setDynamicSolids([solid(box3(-20, -0.25, z - 0.025, 20, 4, z + 0.025))]);
        w.step(face());
        draw();
        for (let i = 0; i < left.length; i += 3) left[i + 2] < z - 0.025 ? places++ : near++;
        w.run(2, face, () => {
          if (live) {
            frames++;
            const over = fx.beads().filter((b) => b.z < z - 0.025);
            if (over.length) past++, (deepest = Math.max(deepest, ...over.map((b) => z - 0.025 - b.z)));
            if (over.some((b) => { for (let i = 0; i < left.length; i += 3) if (left[i + 2] < z - 0.025 && Math.hypot(left[i] - b.x, left[i + 2] - b.z) < 0.35) return false; return true; })) bad++;
          }
          draw();
          return !live;
        });
      }
      console.log(`[across] ${floor}, the leaf ${Math.abs(off).toFixed(2)} m ${off > 0 ? 'before' : 'behind'} the landing place: ${n} fans, ${near} places left before it, ${places} behind it; a live flame behind it in ${past} of ${frames} frames (at most ${deepest.toFixed(3)} m), ${bad} with no place there`);
      expect.soft(n).toBeGreaterThan(3);
      expect.soft(near).toBeGreaterThan(0);
      expect.soft(bad).toBe(0);
      if (floor === 'planks') expect.soft(places).toBe(0);
    }
});
