import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Find, GameEvents, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, v3 } from '../../core/math';
import { FindStones } from './hiddenStar';
import { WINTER_FIND as spur } from '../../world/journey/winterFind';
import { Forms } from './forms';

// The rendering path runs even when a reloaded game has already removed the star.
function painted(i: number) {
  const { x0, x1, z0, z1, h, tag } = spur.blocks[i];
  const box = box3(x0, 76.32, z0, x1, 77.62+h, z1);
  const f = new Forms();
  const solid: Solid = { box, leg: 4, id: spur.firstId-i, group: spur.group, tag, material: 'rock' };
  f.solid(solid);
  const mesh = f.mesh(new T.MeshBasicMaterial());
  return { mesh, box, tag, solid };
}

describe('the winter shuriken spur', () => {
  it('carries powder to each landing and keeps the lamp and slate within 15 cm of the real rock', () => {
    let triangles = 0, proud = 0;
    for (let i=0; i<spur.blocks.length; i++) {
      const { mesh, box: { min, max }, tag } = painted(i);
      const { position, color } = mesh.geometry.attributes;
      triangles += mesh.geometry.index!.count/3;
      const bounds = new T.Box3(new T.Vector3().copy(min), new T.Vector3().copy(max));
      const v = new T.Vector3();
      for (let j=0; j<position.count; j++) {
        v.fromBufferAttribute(position, j);
        proud = Math.max(proud, bounds.distanceToPoint(v));
      }
      for (const x of [min.x+.12, (min.x+max.x)/2, max.x-.12]) {
        for (const z of [min.z+.12, (min.z+max.z)/2, max.z-.12]) {
          const ray = new T.Raycaster(new T.Vector3(x,max.y+1,z),new T.Vector3(0,-1,0));
          const hit = ray.intersectObject(mesh)[0];
          expect(Math.abs(hit?.point.y-max.y),tag).toBeLessThan(.08);
          const { a,b,c } = hit.face!;
          expect(Math.min(...[a,b,c].map(j=>color.getZ(j))),tag).toBeGreaterThan(.75);
        }
      }
    }
    expect(proud).toBeLessThan(.15);
    expect(triangles).toBeLessThan(9000);
  });

  it('shows the glint above the cornice from both trail cameras until pickup', () => {
    const blocks = spur.blocks.map((_,i)=>painted(i));
    const top = blocks.find(b=>b.tag==='winter-find-top')!;
    const [x,z] = spur.findXZ;
    const star: Find = { id: spur.id, pos: v3(x,top.box.max.y,z), kind: 'shuriken' };
    const events = new EventBus<GameEvents>(), root = new T.Group(), f = new Forms();
    const art = new FindStones({ finds: [star], solids: blocks.map(b=>b.solid), decor: [] }, events);
    art.queue((_,draw)=>draw(f),root);
    const blade = f.mesh(new T.MeshBasicMaterial());
    art.bind(blade.geometry);
    const glow = root.children[0], camera = new T.PerspectiveCamera();
    for (const eye of [v3(9.57,80.73,671.93), v3(14.68,80.12,669.95)]) {
      camera.position.copy(eye);
      art.update(camera,1.88);
      expect(glow.visible).toBe(true);
      expect(glow.scale.x).toBeGreaterThan(.33);
      const tip = glow.position.clone().sub(camera.position);
      const ray = new T.Raycaster(camera.position,tip.clone().normalize(),0,tip.length());
      expect(ray.intersectObjects([...blocks.map(b=>b.mesh),blade])).toHaveLength(0);
    }
    events.emit('findTaken',star);
    expect(glow.visible || art.any).toBe(false);
    expect(blade.geometry.index!.array.every(n=>!n)).toBe(true);
    art.dispose();
  });

  it('leaves the east wall-run face clear and close to the collision plane', () => {
    const { mesh, box: { min,max } } = painted(spur.blocks.findIndex(b=>b.tag==='winter-find-wall'));
    for (let z=min.z+.16; z<max.z-.16; z+=.2) {
      for (let y=min.y+.25; y<max.y-.2; y+=.17) {
        const ray = new T.Raycaster(new T.Vector3(max.x+1,y,z),new T.Vector3(-1,0,0));
        expect(Math.abs(ray.intersectObject(mesh)[0]?.distance-1)).toBeLessThan(.08);
      }
    }
  });
});
