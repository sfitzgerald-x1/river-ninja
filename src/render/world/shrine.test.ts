import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type GameEvents } from '../../core/contract';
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

  it('shows the tiles, brass edges and binding from above the exit cut',()=>{
    const {barrier, charms}=new ExitSeal(box3(-5,0,-.3,5,10,.3),material);
    const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
    const colors=barrier.geometry.attributes.color, finishes=new Set<number>();
    for(const [x,z] of [[0,.02],[2.1,.04],[2.1,.231]]) {
      ray.ray.origin.set(x,11,z);
      const hit=ray.intersectObject(barrier)[0];
      expect(hit.distance).toBeCloseTo(1,2);
      finishes.add(Math.round(colors.getW(hit.face!.a)*255));
    }
    expect(finishes).toEqual(new Set([0,4,5]));
    barrier.geometry.dispose(); charms.dispose(); charms.geometry.dispose();
  });

  it.each([false, true])('backs every slat gap with opaque wood on both faces (rotated: %s)', rotated => {
    const panels = camp.seal!.map(({min, max}) => rotated ?
      box3(min.z,min.y,-max.x,max.z,max.y,-min.x) : {min,max});
    const sim = new Sim({...level, solids:[], forts:[{...camp, seal:panels}]});
    new GateController(sim);
    for (const box of panels) {
      const {barrier} = new ExitSeal(box, material);
      barrier.updateMatrixWorld();
      const half = (rotated ? box.max.z : box.max.x), height = box.max.y - box.min.y;
      const slats = Math.round(half * 2 / .35);
      const offsets = Array.from({length:slats-1}, (_, i) => half * (2 * (i+1) / slats - 1));
      // Include the exact misses reported on the short and tall panels.
      offsets.push(-2.489, -2.294);
      for (const x of offsets) for (const y of [.19,1.5,3.105,5.52,height*.87,height-.02]) {
        if (y >= height) continue;
        for (const side of [-1,1]) {
          const from = barrier.localToWorld(new T.Vector3(x,y,-side));
          const to = barrier.localToWorld(new T.Vector3(x,y,side));
          const hit = sim.physics.raycast(from,to);
          expect(hit?.solid?.tag).toBe('seal');
          const ray = new T.Raycaster(from,to.sub(from).normalize(),0,2);
          const surface = ray.intersectObject(barrier)[0];
          expect(surface?.distance).toBeGreaterThanOrEqual(.699);
          expect(surface.distance).toBeLessThan(.795); // backing inset 93 mm
        }
      }
      barrier.geometry.dispose();
    }
  });

  it('keeps both rock shoulders solid when the tall seal clears', () => {
    const sim = new Sim(level);
    new GateController(sim);
    const tag = (x:number) => sim.physics.raycast({x,y:1,z:24},{x,y:1,z:32})?.solid?.tag;
    for (const x of [-2.99,0,2.99]) expect(tag(x)).toBe('seal');
    sim.events.emit('bossDefeated',{fortId:camp.id,enemyId:camp.bossSpawnId});
    for (const x of [-2.99,0,2.99]) expect(tag(x)).toBeUndefined();
    for (const x of [-24,-8,-3.01,3.01,8,24]) expect(tag(x)).toBe('rock');
  });

  it('cuts off the pond across the full map width until the boss falls', () => {
    const sim = new Sim(level);
    new GateController(sim);
    const {player} = BODY_SIZE;
    const walk = (pos: T.Vector3, dx: number, dz: number) => {
      const body = {pos, ...player, vel:{x:dx*5, y:-1, z:dz*5}};
      sim.physics.moveAndCollide(body, .1, {wasGrounded:true});
    };
    // Replay the west detour and its mirror at player size, without jumping.
    for (const side of [-1,1]) {
      const pos = new T.Vector3(0,0,19);
      for (let i=0;i<72;i++) walk(pos,side,0);
      for (let i=0;i<36;i++) walk(pos,0,1);
      for (let i=0;i<72;i++) walk(pos,-side,0);
      expect(pos.z).toBeLessThan(28);
    }
    // Flood a half-metre grid with the production stepper. Seed every
    // approach column at z=19, even remote hills a player may not reach.
    // This includes routes that turn along the rock / terrain seams.
    function reachesPond() {
      const limit = level.bounds.max.x - player.radius;
      const queue: T.Vector3[] = [];
      const visited = new Set<number>();
      const key = (x:number,z:number) => Math.round(z*2)*1024+Math.round(x*2);
      for (let x=Math.ceil(2*(level.bounds.min.x+player.radius))*.5;x<=limit;x+=.5) {
        queue.push(new T.Vector3(x,sim.physics.terrain.height(x,19),19));
        visited.add(key(x,19));
      }
      const steps = [[0,1],[-1,0],[1,0],[0,-1]];
      for (let i=0;i<queue.length;i++) {
        const p = queue[i];
        if (p.z >= 37) return true;
        for (const [dx,dz] of steps) {
          const x=p.x+dx*.5, z=p.z+dz*.5;
          if (z<19 || Math.abs(x)>limit || visited.has(key(x,z))) continue;
          const next=p.clone(); walk(next,dx,dz);
          if (Math.abs(next.x-x)>.001 || Math.abs(next.z-z)>.001) continue;
          visited.add(key(x,z)); queue.push(next);
        }
      }
      return false;
    }
    expect(reachesPond()).toBe(false);
    sim.events.emit('bossDefeated',{fortId:camp.id,enemyId:camp.bossSpawnId});
    expect(reachesPond()).toBe(true);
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

  it.each([false, true])('restores a saved bell silently without opening its seal (rung: %s)', rung => {
    const events = new EventBus<GameEvents>();
    const art = new FortRites(new T.Group(), level, material, events);
    const {bell, light} = art.bells.get(camp.id)!;
    let emitted = 0;
    events.onAny(() => emitted++);
    art.restore(-1, rung);
    expect(bell.visible).toBe(false);
    art.restore(camp.id, rung);
    art.restore(camp.id, rung);
    expect(emitted).toBe(0);
    expect(bell.visible).toBe(true);
    expect(light.visible).toBe(!rung);
    expect(art.seals.get(camp.id)![0].barrier.visible).toBe(true);

    events.emit('bossDefeated', {fortId:camp.id, enemyId:camp.bossSpawnId});
    expect(light.visible).toBe(!rung);
    events.emit('abilityUnlocked', {id:'berserk', pos:camp.shrine!});
    art.restore(camp.id, rung); // A late restore cannot undo a live claim.
    expect(light.visible).toBe(false);
    expect(emitted).toBe(2);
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
