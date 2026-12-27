import * as T from 'three';
import { expect, it } from 'vitest';
import type { BattleView, Decor, GameEvents, Level } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { PipWellLight, RISE, SCATTER } from './pipWell';
import { fallAt, WellLights } from './wells';

it('preallocates one denser snow pass, with half the extra instances on a phone', () => {
  for (const phone of [false, true]) {
    const light = new PipWellLight(new T.Scene(), 'snow', phone);
    const mesh = light.root.children[3] as T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
    const seeds = mesh.geometry.getAttribute('seed'), count = phone ? 310 : 430;
    expect(seeds.count).toBe(count);
    expect(mesh.geometry.instanceCount).toBe(190);
    const well = { pos: v3(), litAt: 0, drunkAt: 3 };
    light.update(well, 3.75, v3(), v3(1, 0, 0));
    expect(mesh.geometry.getAttribute('seed')).toBe(seeds);
    expect(mesh.geometry.instanceCount).toBe(count);
    expect(mesh.material.forceSinglePass).toBe(true);
    light.setFall('maple'); light.update(well, 3.75);
    expect(mesh.geometry.instanceCount).toBe(190);
    expect(mesh.material.forceSinglePass).toBe(false);
    light.dispose();
  }
});

const tree = (kind: 'maple' | 'blossom' | 'pine', x: number) => ({ id: 1, kind, pos: v3(x, 0, 0), yaw: 0, scale: 1, seed: 1 }) as Decor;
function rig() {
  let t = 10; const bus = new EventBus<GameEvents>(), scene = new T.Scene(), wells = new WellLights(); wells.init(scene); wells.attach(bus, () => t);
  wells.setLevel({ battles: [{ groupId: 7, gap: 0.4, well: v3(5, 1, 0) }, { groupId: 8, gap: 0.4, well: v3(60, 0, 0) }, { groupId: 9, gap: 0.4 }], decor: [tree('blossom', 8), tree('maple', 58)] } as unknown as Level, () => 0);
  const lights = () => scene.children.filter(o => o.name === 'Pip well light'), glow = (i: number) => (((lights()[i] as T.Group).children[0] as T.Mesh).material as T.ShaderMaterial).uniforms.glow.value as number;
  const frame = (dt: number, list?: BattleView[]) => { t += dt; if (list) wells.setBattles(list); wells.update(t, v3(5, 2, 2)); return lights().map((o, i) => (o.visible ? glow(i) : 0)); };
  const stands = (state: BattleView['state'], drunk?: true, group = 7, opening?: number): BattleView[] => [{ groupId: group, state, outside: 0, ...(drunk ? { drunk } : {}), ...(opening === undefined ? {} : { opening }) }]; return { bus, scene, wells, lights, frame, stands };
}
it('one light for each battle with a well, made hidden with the level; a new level puts them away', () => {
  const { lights, wells, scene } = rig(); expect(lights()).toHaveLength(2); expect(lights().every(o => !o.visible)).toBe(true); expect(wells.state.map(w => [w.group, w.fall])).toEqual([[7, 'petal'], [8, 'maple']]);
  wells.setLevel({}, () => 0); expect(scene.children).toHaveLength(0);
});
it('won: dark for as long as its lid falls, however long the rule takes; on the first frame that it is down the light comes up, and stays', () => {
  for (const slow of [1, 4]) { const { bus, frame, stands } = rig(); expect(frame(0.1, stands('fighting'))).toEqual([0, 0]); bus.emit('wellOpened', { groupId: 7, pos: v3(5, 1, 0) });
    for (let i = 0; i <= 12 * slow; i++) expect(frame(0.1, stands('won', undefined, 7, i / (12 * slow + 1)))).toEqual([0, 0]);
    const won = stands('won'); expect(frame(0.1, won)[0]).toBeLessThan(0.1); expect(frame(0.3, won)[0]).toBeGreaterThan(0.1); for (let i = 0; i < 40; i++) frame(0.1, won); const g = frame(0.1, won); expect(g[0]).toBeCloseTo(1, 2); expect(g[1]).toBe(0); }
});
it('he drinks as soon as he may: the light has come up before the stream runs, and never comes up again after it', () => {
  const { bus, frame, stands, lights } = rig(), stream = () => (lights()[0] as T.Group).children.at(-1)!.visible; frame(0.1, stands('fighting')); for (let i = 0; i < 12; i++) frame(0.1, stands('won', undefined, 7, i / 12)); let lit = 0;
  for (let i = 0; i < 10; i++) { lit = frame(0.1, stands('won'))[0]; expect(stream()).toBe(false); } expect(lit).toBeGreaterThan(0.9); bus.emit('wellDrunk', { groupId: 7, pos: v3(5, 1, 0), maxHp: 5 });
  frame(0.05, stands('won', true)); expect(stream()).toBe(true); for (let i = 0; i < 40; i++) frame(0.1, stands('won', true)); expect(lights()[0].visible).toBe(false); for (let i = 0; i < 40; i++) expect(frame(0.1, stands('won', true))[0]).toBe(0);
});
it('found open after a load or a return: it burns from the first frame, without its opening', () => {
  const { frame, stands } = rig(); expect(frame(0.016, stands('won'))[0]).toBeCloseTo(1, 2);
});
it('he drinks: the light goes, then the leaves, and it stays dark; found drunk it is dark from the first frame', () => {
  const { bus, frame, stands, lights } = rig(); frame(0.1, stands('won')); bus.emit('wellDrunk', { groupId: 7, pos: v3(5, 1, 0), maxHp: 5 }); const drunk = stands('won', true);
  expect(frame(0.1, drunk)[0]).toBeGreaterThan(0.5); expect(frame(1.2, drunk)[0]).toBe(0); expect(lights()[0].visible, 'the leaves still fall').toBe(true); frame(SCATTER, drunk); expect(lights()[0].visible).toBe(false); expect(frame(5, drunk)[0]).toBe(0);
  const later = rig(); for (let i = 0; i < 5; i++) { expect(later.frame(0.1, later.stands('won', true))).toEqual([0, 0]); expect(later.lights()[0].visible).toBe(false); }
});
it('a new run, or a battle that is not won: shut again', () => {
  const { bus, frame, stands, lights } = rig(); frame(0.1, stands('won')); expect(lights()[0].visible).toBe(true); frame(0.1, stands('waiting')); expect(lights()[0].visible).toBe(false);
  frame(0.1, stands('won', undefined, 7, 0.5)); expect(lights()[0].visible).toBe(false); frame(0.1, stands('waiting')); frame(0.1, stands('won')); frame(RISE); expect(lights()[0].visible).toBe(true); bus.emit('runStart', {} as never); frame(0.1); expect(lights()[0].visible).toBe(false);
});
it('looks beside the roof, keeps the same warm meshes, and whirls snow from where he drank, even if he moves', () => {
  const { wells, lights, bus, stands, frame } = rig();
  const well = lights()[0] as T.Group, before = well.children.slice();
  const spray = (well.children[3] as T.Mesh).material as T.ShaderMaterial;
  wells.setSurface((x, y) => x === 7.4 && y === 1.2, () => ({ y: 1.2, normal: v3(0, 1, 0) }));
  frame(.1, stands('won'));
  expect(wells.state.map(w => w.fall)).toEqual(['snow', 'maple']);
  expect(spray.uniforms.shape.value).toBe(2);
  const colour = (i: number) => ((before[i] as T.Mesh).material as T.ShaderMaterial).uniforms.rose.value as T.Color;
  expect(colour(1).b).toBeGreaterThan(colour(1).r); // the column
  expect(before[1].scale.x).toBeLessThan(1);
  expect(colour(5).r).toBeGreaterThan(colour(5).b); // the heart running into him
  bus.emit('wellDrunk', { groupId: 7, pos: v3(5, 1, 0), maxHp: 5 });
  wells.update(10.2, v3(6, 2, 2), v3(6, 1.2, 2));
  wells.update(11.4, v3(12, 2, 2), v3(12, 1, 2));
  expect(spray.uniforms.foot.value.toArray()).toEqual([1, 1.2 - 1, 2]);
  expect(well.children.filter(m => m.visible)).toEqual([before[3]]);
  wells.update(10.11 + SCATTER); expect(well.visible).toBe(true);
  wells.update(10.11 + 2.7); expect(well.visible).toBe(false);
  wells.setSurface(() => false); frame(.1, stands('waiting')); frame(.1, stands('won'));
  expect(spray.uniforms.shape.value).toBe(0);
  expect(before[1].scale.x).toBe(1); expect(colour(1)).toEqual(colour(5));
  expect(well.children).toHaveLength(6); before.forEach((m, i) => expect(well.children[i]).toBe(m));
});
it('its leaves: snow where it snows, else those of the nearest tree that sheds', () => {
  const at = v3(); expect(fallAt(at, [tree('blossom', 5)], 0.9)).toBe('snow'); expect(fallAt(at, [tree('blossom', 9), tree('maple', 4)], 0)).toBe('maple'); expect(fallAt(at, [tree('blossom', 9), tree('pine', 2)], 0)).toBe('petal'); expect(fallAt(at, [], 0)).toBe('maple');
});
it('a well out of the picture costs no draw call; every leaf, mote and drop lies inside the bounds that say so', () => {
  const { frame, stands, lights, bus, wells } = rig(); frame(0.1, [...stands('won'), ...stands('won', undefined, 8)]); const well = lights()[0] as T.Group, at = well.position, ball = (o: T.Object3D) => (o as T.Mesh).geometry.boundingSphere ?? ((o as T.Mesh).geometry.computeBoundingSphere(), (o as T.Mesh).geometry.boundingSphere!);
  const drawn = (eye: T.Vector3, to: T.Vector3) => { const c = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400); c.position.copy(eye); c.lookAt(to); c.updateMatrixWorld(true); const f = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)); let n = 0; for (const l of lights()) if (l.visible) { l.updateMatrixWorld(true); for (const m of l.children) if (m.visible && (!m.frustumCulled || f.intersectsObject(m))) n++; } return n; };
  const eye = new T.Vector3(5, 3, 14); expect(drawn(eye, new T.Vector3(5, 3, 40)), 'behind him').toBe(0); expect(drawn(eye, new T.Vector3(5, 3, 0)), 'before him').toBe(5); expect(drawn(new T.Vector3(5, 12, 9), new T.Vector3(5, 13.5, 0)), 'only its top in the picture').toBeGreaterThan(1);
  // (the shaders' own reckoning: pipWell.ts, LEAF_V and BEAD_V)
  const out = (o: T.Object3D, x: number, y: number, z: number, size: number) => Math.hypot(x - ball(o).center.x, y - ball(o).center.y, z - ball(o).center.z) + size - ball(o).radius, mix = (a: number, b: number, k: number) => a + (b - a) * k, soft = (a: number, b: number, q: number) => { const k = Math.min(1, Math.max(0, (q - a) / (b - a))); return k * k * (3 - 2 * k); };
  const [, , , leaves, motes, drops] = well.children; let far = -9; for (const h of [0, 0.2, 0.43, 0.6, 0.72, 0.9, 1]) for (const y1 of [0, 1]) for (const w1 of [0, 1]) for (const go of [0, 0.3, 0.7, 1]) { const y = 0.55 + h * 9.5 * 0.92 - go * go * (1.4 + 1.6 * w1), r = mix(1.75, 2.75, Math.sin(Math.PI * Math.min(1, h * 1.15))) * (0.86 + 0.3 * w1) * mix(1, 0.55, soft(0.72, 1, h)) + go * (1.2 + 1.8 * y1); far = Math.max(far, out(leaves, r, y, 0, 0.36 * (0.75 + 0.6 * y1) * 0.71)); } expect(far, 'leaves').toBeLessThan(0);
  far = -9; for (const h of [0, 0.5, 1]) for (const y1 of [0, 1]) for (const w1 of [0, 1]) far = Math.max(far, out(motes, (0.12 + 0.6 * w1) * (1 + 0.5 * h), 0.76 + h * (1.5 + 3.6 * y1), 0, (0.03 + 0.045 * w1) * 1.42)); expect(far, 'motes').toBeLessThan(0);
  // He drinks with his back to it: the water is behind the camera, and the stream still reaches him.
  bus.emit('wellDrunk', { groupId: 7, pos: v3(5, 1, 0), maxHp: 5 }); for (const him of [v3(5, 2, 2), v3(6.6, 1.9, 0.4), v3(5, 4, 9)]) { wells.update(10.4, him); far = -9; const to = [him.x - at.x, him.y - at.y, him.z - at.z];
    for (let a = 0; a < 6.3; a += 0.4) for (const w1 of [0, 1]) for (const y1 of [0, 1]) for (let k = 0; k <= 1; k += 0.1) { const f = [Math.cos(a) * 0.5 * w1, 0.76, Math.sin(a) * 0.5 * w1], m = [mix(f[0], to[0], 0.5) + Math.cos(a) * 0.35, mix(f[1], to[1], 0.5) + 0.75 + 0.35 * y1, mix(f[2], to[2], 0.5) + Math.sin(a) * 0.35], c = [0, 1, 2].map(i => mix(mix(f[i], m[i], k), mix(m[i], to[i], k), k)); far = Math.max(far, out(drops, c[0], c[1], c[2], (0.1 + 0.12 * w1) * 1.42)); } expect(far, 'drops').toBeLessThan(0); }
  wells.update(10.5, v3(5, 2, 9)); expect(drawn(new T.Vector3(5, 2.4, 6), new T.Vector3(5, 2, 9)), 'he alone in the picture').toBeGreaterThan(0);
});
