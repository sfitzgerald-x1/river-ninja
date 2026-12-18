import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { GateController } from '../../core/gates';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { ascent } from '../../poc/world-art/ascent';
import { ExitSeal, FortRites } from './shrine';

const material = new T.MeshBasicMaterial();
const level = ascent(), camp = level.forts[0];
const second = { ...camp, id: 14, shrine: {x:21, y:12, z:3}, seal: [box3(1, 12, 1, 1.6, 20, 7)] };

describe('exit seals and shrine bells', () => {
  it.each([box3(-3, 0, 10, 3, 4.5, 10.6), box3(5, 72, -7, 5.6, 80, -3)])(
    'fits all six faces of a seal, with a blocked central sightline on either axis', box => {
      const {barrier, charms} = new ExitSeal(box, material);
      expect(barrier.visible).toBe(true); expect(charms.visible).toBe(false);
      const bounds = new T.Box3().setFromObject(barrier);
      for (const end of ['min','max'] as const) {
        expect(bounds[end].distanceTo(new T.Vector3().copy(box[end]))).toBeLessThan(.001);
      }
      const normal = new T.Vector3(0,0,1).applyQuaternion(barrier.quaternion);
      for (const side of [-1, 1]) for (const h of [.1, .6, 1.7, 2.4]) {
        const direction = normal.clone().multiplyScalar(side);
        const eye = barrier.position.clone().addScaledVector(direction,-2); eye.y += h;
        const hit = new T.Raycaster(eye,direction).intersectObject(barrier)[0];
        expect(hit.distance).toBeGreaterThanOrEqual(1.699);
        expect(hit.distance).toBeLessThan(1.75);
      }
      expect(barrier.geometry.index!.count).toBeLessThan(18000);
    });

  it('keeps two exits sealed across a retreat, then clears both with their physics, exactly once', () => {
    const sim = new Sim({...level, forts:[second, camp]});
    const controller = new GateController(sim);
    const root = new T.Group(), art = new FortRites(root, sim.level, material, sim.events);
    sim.events.on('gate', e => { if (e.seal) art.open(e.fortId); });
    const exits = art.seals.get(camp.id)!;
    expect(exits).toHaveLength(2);
    const match = (closed: boolean) => {
      for (const exit of exits) {
        const {x,y,z} = exit.barrier.position;
        const hit = sim.physics.raycast({x,y:y+1,z:z-1}, {x,y:y+1,z:z+1});
        expect(hit?.solid?.tag === 'seal').toBe(closed);
        expect(exit.barrier.visible).toBe(closed);
      }
    };
    const boss = { fortId: camp.id, enemyId: camp.bossSpawnId };
    match(true);
    sim.events.emit('bossEngaged', {...boss,name:camp.name}); controller.step();
    expect(controller.isClosed(camp.id)).toBe(true); match(true);
    sim.events.emit('bossDisengaged', boss);
    expect(controller.isClosed(camp.id)).toBe(false); match(true);
    expect(art.bells.get(camp.id)!.bell.visible).toBe(false);
    sim.events.emit('bossDefeated', boss); match(false);
    expect(art.bells.get(camp.id)!.light.visible).toBe(true);
    expect(art.seals.get(second.id)![0].barrier.visible).toBe(true);
    expect(art.bells.get(second.id)!.bell.visible).toBe(false);
    for (const exit of exits) expect(exit.charms.visible).toBe(true);
    const initial = exits[0].charms.instanceMatrix.array.slice();
    art.update(.4,.4); art.open(camp.id);
    expect(exits[0].charms.instanceMatrix.array).not.toEqual(initial);
    art.update(.9,.5); art.open(camp.id); match(false);
    for (const exit of exits) expect(exit.charms.visible).toBe(false);
    art.dispose();
  });

  it('anchors the empty frame and revealed bell to the VFX point, and retires only the claimed glow', () => {
    const events = new EventBus<GameEvents>();
    const art = new FortRites(new T.Group(), {forts:[camp,second], decor:level.decor}, material, events);
    const {frame, bell, light} = art.bells.get(camp.id)!;
    expect(frame.visible).toBe(true); expect(bell.visible).toBe(false); expect(light.visible).toBe(false);
    for (const part of [frame,bell]) {
      expect(part.position.distanceTo(new T.Vector3().copy(camp.shrine!))).toBe(0);
      expect(part.rotation.y).toBeCloseTo(level.decor.find(d => d.tag === 'shrine-bell')!.yaw);
      expect(part.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
    }
    expect(new T.Box3().setFromObject(frame).min.y).toBeCloseTo(camp.shrine!.y);
    events.emit('bossDefeated',{fortId:camp.id, enemyId:camp.bossSpawnId});
    expect(bell.visible).toBe(true); expect(light.visible).toBe(true);
    events.emit('abilityUnlocked', {id:'fire', pos:second.shrine});
    expect(light.visible).toBe(true);
    events.emit('abilityUnlocked', {id:'berserk', pos:camp.shrine!});
    art.open(camp.id); // late seal notification cannot relight a claimed bell
    expect(light.visible).toBe(false); expect(bell.visible).toBe(true);
    art.dispose();
  });

  it('drops subscriptions on unload and supports levels without an event bus', () => {
    const events = new EventBus<GameEvents>();
    const old = new FortRites(new T.Group(),level,material,events);
    old.dispose();
    events.emit('bossDefeated',{fortId:camp.id,enemyId:camp.bossSpawnId});
    events.emit('abilityUnlocked',{id:'berserk',pos:camp.shrine!});
    expect(old.bells.get(camp.id)!.bell.visible).toBe(false);
    const current = new FortRites(new T.Group(),level,material);
    current.open(-1); current.open(camp.id);
    expect(current.bells.get(camp.id)!.bell.visible).toBe(true);
    current.dispose();
  });
});
