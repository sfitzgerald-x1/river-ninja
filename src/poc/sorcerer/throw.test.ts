// A REAL THROW, SEEN AS THE PLAYER SEES IT. The sorcerer's own fight feeds the real effects renderer: every place his bolts will burn
// shows small flames from the step they leave him until it burns, and nowhere burns that did not show them. (Sol's review of 9c17cac5:
// the mechanics announced those places and the renderer dropped the event.) It stands here because it needs both sides: mechanics never
// import the renderer, nor the renderer mechanics.
import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Action } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { SORCERER } from '../../mechanics/sorcerer/spells';
import { arena, at, spawn } from '../../mechanics/sorcerer/testkit';
import { fireField } from '../../mechanics/shared/fire';
import { InkVfx } from '../../render/vfx';
import { Stamp } from '../../render/vfx/ink';
import { FLAMES } from '../../render/vfx/sorcerer';

afterEach(() => vi.unstubAllGlobals());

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
        if (tile.getY(i) !== Stamp.Bead || !his.some((f) => Math.abs(c.getX(i) - f.r) + Math.abs(c.getY(i) - f.g) + Math.abs(c.getZ(i) - f.b) < 1e-4)) continue;
        stamps.getMatrixAt(i, m);
        if (m.elements[13] < 1 && Math.hypot(m.elements[12] - x, m.elements[14] - z) < r) n++;
      }
      return n;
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
      w.sim.events.on('projectileImpact', (e) => { if (e.onEntity && bolts.includes(e.projectileId) && hit < 0) hit = bolts.indexOf(e.projectileId); });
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
