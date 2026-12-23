import * as T from 'three';
import { expect, it } from 'vitest';
import type { BattleView, Decor, GameEvents, Level } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { RISE, SCATTER } from './pipWell';
import { fallAt, UNCOVER, WellLights } from './wells';

const tree = (kind: 'maple' | 'blossom' | 'pine', x: number) => ({ id: 1, kind, pos: v3(x, 0, 0), yaw: 0, scale: 1, seed: 1 }) as Decor;
function rig() {
  let t = 10; const bus = new EventBus<GameEvents>(), scene = new T.Scene(), wells = new WellLights(); wells.init(scene); wells.attach(bus, () => t);
  wells.setLevel({ battles: [{ groupId: 7, gap: 0.4, well: v3(5, 1, 0) }, { groupId: 8, gap: 0.4, well: v3(60, 0, 0) }, { groupId: 9, gap: 0.4 }], decor: [tree('blossom', 8), tree('maple', 58)] } as unknown as Level, () => 0);
  const lights = () => scene.children.filter(o => o.name === 'Pip well light'), glow = (i: number) => (((lights()[i] as T.Group).children[0] as T.Mesh).material as T.ShaderMaterial).uniforms.glow.value as number;
  const frame = (dt: number, list?: BattleView[]) => { t += dt; if (list) wells.setBattles(list); wells.update(t, v3(5, 2, 2)); return lights().map((o, i) => (o.visible ? glow(i) : 0)); };
  const stands = (state: BattleView['state'], drunk?: true, group = 7): BattleView[] => [{ groupId: group, state, outside: 0, ...(drunk ? { drunk } : {}) }]; return { bus, scene, wells, lights, frame, stands };
}
it('one light for each battle with a well, made hidden with the level; a new level puts them away', () => {
  const { lights, wells, scene } = rig(); expect(lights()).toHaveLength(2); expect(lights().every(o => !o.visible)).toBe(true); expect(wells.state.map(w => [w.group, w.fall])).toEqual([[7, 'petal'], [8, 'maple']]);
  wells.setLevel({}, () => 0); expect(scene.children).toHaveLength(0);
});
it('won: dark until the lid is off, then the light comes up and stays; the other wells stay dark', () => {
  const { bus, frame, stands } = rig(); expect(frame(0.1, stands('fighting'))).toEqual([0, 0]); bus.emit('wellOpened', { groupId: 7, pos: v3(5, 1, 0) }); const won = stands('won');
  expect(frame(UNCOVER - 0.05, won)).toEqual([0, 0]); expect(frame(0.3, won)[0]).toBeGreaterThan(0.05); for (let i = 0; i < 40; i++) frame(0.1, won); const g = frame(0.1, won); expect(g[0]).toBeCloseTo(1, 2); expect(g[1]).toBe(0);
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
  bus.emit('wellOpened', { groupId: 7, pos: v3(5, 1, 0) }); frame(UNCOVER + RISE); expect(lights()[0].visible).toBe(true); bus.emit('runStart', {} as never); frame(0.1); expect(lights()[0].visible).toBe(false);
});
it('its leaves: snow where it snows, else those of the nearest tree that sheds', () => {
  const at = v3(); expect(fallAt(at, [tree('blossom', 5)], 0.9)).toBe('snow'); expect(fallAt(at, [tree('blossom', 9), tree('maple', 4)], 0)).toBe('maple'); expect(fallAt(at, [tree('blossom', 9), tree('pine', 2)], 0)).toBe('petal'); expect(fallAt(at, [], 0)).toBe('maple');
});
