import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Decor, Find, GameEvents, LevelPath, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, v3 } from '../../core/math';
import { Forms } from './forms';
import { FindStones } from './hiddenStar';

const finds:Find[]=[v3(73,7.1,-68.2),v3(38,13.35,71),v3(36.558,47.2,346.494),v3(-69.7,67,648)]
  .map((pos,i)=>({id:701+i,kind:'shuriken',pos}));
const solids:Solid[]=[
  {id:1,leg:1,tag:'cave-stone',material:'rock',box:box3(72.75,6.3,-68.45,73.25,7.1,-67.95)},
  {id:2,leg:2,tag:'find-stone',material:'rock',box:box3(37.6,12.6,70.6,38.4,13.35,71.4)},
  {id:4,leg:4,tag:'find-stone',material:'rock',box:box3(-71,66.3,647.7,-69.4,67,648.3)},
];
const beam:Decor={id:3,leg:3,kind:'routeMarker',tag:'find-beam',pos:finds[2].pos,yaw:.559,scale:1,seed:3};

// A pre-existing wall and several finds in one batch stress index offsets.
function build(live:Find[],pieces=solids,decor=[beam],paths?:LevelPath[]) {
  const events=new EventBus<GameEvents>(), root=new T.Group(), f=new Forms();
  const art=new FindStones({solids:pieces,decor,finds:live,paths},events);
  f.litter(new T.BoxGeometry());
  art.queue((_,draw)=>draw(f),root);
  const g=f.geometry(); art.bind(g);
  return {events,art,root,g,index:g.index!.array};
}

describe('hidden blades',()=>{
  it('removes exactly one blade and glint per findTaken without touching the wall, cloth, or other finds',()=>{
    const {events,root,art,index,g}=build(finds), before=index.slice(), bare=build([]);
    const start=bare.index.length, count=(index.length-start)/4;
    expect(count).toBeGreaterThan(0);
    expect(index.slice(0,start)).toEqual(bare.index);
    expect(root.children).toHaveLength(4);
    expect(g.groups).toHaveLength(0);
    const camera=new T.PerspectiveCamera();
    camera.position.copy(finds[1].pos).x-=35;
    const time=5.7-(702*.37)%5.7+.16;
    art.update(camera,time);
    expect(root.children[1].visible).toBe(true);
    events.emit('findTaken',finds[1]);
    art.update(camera,time);
    expect(root.children[1].visible).toBe(false);
    expect(index).toEqual(before.slice().fill(0,start+count,start+2*count));
    events.emit('findTaken',finds[1]);
    events.emit('findTaken',finds[3]);
    expect(index).toEqual(before.fill(0,start+count,start+2*count).fill(0,start+3*count));
    art.dispose();
    const after=index.slice();
    events.emit('findTaken',finds[0]);
    expect(index).toEqual(after);
  });

  it('faces the clearing entrance with bright metal and leaves a long red fold on the moss after collection',()=>{
    const find:Find={...finds[0],pos:v3(35.5,7,-81.6)};
    const stone:Solid={...solids[0],tag:'find-stone',box:box3(35.25,5.89,-81.85,35.75,7,-81.35)};
    const live=build([find],[stone],[]), gone=build([],[stone],[]);
    const {position:p,color:c}=live.g.attributes, n=gone.g.attributes.position.count;
    const blade=new T.Box3(), red=new T.Box3(), rock=new T.Box3();
    for(let i=24;i<p.count;i++) {
      const v=new T.Vector3().fromBufferAttribute(p,i).sub(find.pos);
      if(i>=n) blade.expandByPoint(v);
      else if(c.getX(i)>.35 && c.getY(i)<.1) red.expandByPoint(v);
      else if(c.getW(i)===0) rock.expandByPoint(v);
    }
    expect(blade.max.x-blade.min.x).toBeGreaterThan(.75);
    expect(blade.max.z-blade.min.z).toBeLessThan(.1);
    expect(blade.min.y).toBeLessThan(0);
    expect(red.max.x-red.min.x).toBeGreaterThan(.3);
    expect(red.min.y).toBeLessThan(-.3);
    expect(red.max.z).toBeGreaterThan(rock.max.z);
    expect(rock.max.y).toBeCloseTo(0,4);
    expect(rock.min.x).toBeGreaterThanOrEqual(-.25);
    expect(rock.max.x).toBeLessThanOrEqual(.25);
    expect(p.array.every(Number.isFinite)).toBe(true);
    live.events.emit('findTaken',find);
    expect(live.index.slice(0,gone.index.length)).toEqual(gone.index);
    expect(live.index.slice(gone.index.length).every(i=>i===0)).toBe(true);
    expect(live.art.any).toBe(false);
  });

  it('has nothing to do per frame once the last find is taken, or where there is none',()=>{
    const {events,art}=build(finds);
    expect(art.any).toBe(true);
    for(const f of finds) events.emit('findTaken',f);
    expect([art.any,build([]).art.any]).toEqual([false,false]);
  });

  it('enlarges only the summer glint from 15 to 35 m without extending its flash duration',()=>{
    const {root,art}=build(finds), camera=new T.PerspectiveCamera();
    for(const [i,{id}] of finds.entries()) {
      const tip=root.children[i], peak=5.7-(id*.37)%5.7+.16;
      for(const d of [2,15,25,35,37]) {
        camera.position.copy(tip.position).x+=d;
        art.update(camera,peak);
        expect(tip.visible).toBe(true);
        const factor=id!==702||d<=15?1:d===25?1.5:2;
        expect(tip.scale.x).toBeCloseTo((.104+.006*d)*factor,6);
        art.update(camera,peak+.17);
        expect(tip.visible).toBe(false);
      }
      // At the fork the camera trails the player by 6.5 m, up to 12 m zoomed out.
      for(const d of [38.1,41.5,47.1,48.1]) {
        camera.position.copy(tip.position).x+=d;
        art.update(camera,peak);
        expect(tip.visible).toBe(id===702 && d<48);
        if(tip.visible) expect(tip.scale.x).toBeCloseTo((.104+.006*d)*2,6);
      }
    }
    art.dispose();
  });

  it('echoes 702 at the trail mouth until pickup, even with the real tip out of range',()=>{
    const trail:LevelPath={id:'left-find',width:2,surface:'earth',points:[v3(5,12,59),v3(16,13,63),v3(46,14,74)]};
    const summer={...finds[1],pos:v3(46,14.75,74)};
    const {events,art,root,index}=build([summer],[],[],[trail]);
    const [tip,hint]=root.children as T.Mesh[], camera=new T.PerspectiveCamera();
    const peak=5.7-(702*.37)%5.7+.16;
    expect(root.children).toHaveLength(2);
    expect(index).toEqual(build([summer],[],[]).index);
    expect(hint.geometry).toBe(tip.geometry);
    expect((hint.material as T.Material).opacity).toBeLessThan(1);
    const {x,y,z}=hint.position;
    expect(Math.hypot(x-5,z-59)).toBeCloseTo(3.7,5);
    expect(y).toBeCloseTo(13.1+3.7/Math.hypot(11,4),5);
    camera.position.set(-6,14,55); camera.lookAt(hint.position);
    art.update(camera,peak);
    expect([tip.visible,hint.visible]).toEqual([false,true]);
    expect(hint.quaternion.equals(camera.quaternion)).toBe(true);
    camera.position.set(15,14,62);
    for(const dt of [-.17,0,.17,5.7]) {
      art.update(camera,peak+dt);
      expect(hint.visible).toBe(dt===0||dt===5.7);
      expect(tip.visible).toBe(hint.visible);
    }
    events.emit('findTaken',summer);
    art.update(camera,peak);
    expect([tip.visible,hint.visible,art.any]).toEqual([false,false,false]);
    expect(build([],[],[],[trail]).root.children).toHaveLength(0);
    expect(build([finds[0]],[],[],[trail]).root.children).toHaveLength(1);
    expect(build([summer],[],[],[{...trail,id:'grove'}]).root.children).toHaveLength(1);
    art.dispose();
  });

  it('leaves the red knot on each support after reload, including the exposed end of the winter shelf',()=>{
    const {g,root}=build([]), {position:p,color:c}=g.attributes;
    expect(root.children).toHaveLength(0);
    const centers=new Set<number>();
    for(let i=0;i<p.count;i++) {
      if(c.getX(i)<.5||c.getY(i)>.1) continue;
      const v=new T.Vector3().fromBufferAttribute(p,i);
      const item=finds.find(f=>v.distanceTo(f.pos)<.23);
      expect(item).toBeDefined();
      centers.add(item!.id);
    }
    expect([...centers].sort()).toEqual([701,702,703,704]);
    expect(p.array.every(Number.isFinite)).toBe(true);
  });

  it('keeps the winter knot on a grey shelf that widens into the cliff at the foot',()=>{
    const shelf=solids[2], {g}=build([],[shelf],[]), {position:p}=g.attributes;
    const {x,y,z}=finds[3].pos;
    const top=new T.Box3(), foot=new T.Box3();
    for(let i=24;i<p.count;i++) {
      const v=new T.Vector3().fromBufferAttribute(p,i);
      if(v.y===y) top.expandByPoint(v);
      if(v.y<y-.4) foot.expandByPoint(v);
    }
    expect(top.containsPoint(new T.Vector3(x,y,z))).toBe(true);
    expect(foot.min.x).toBeLessThan(x-.6);
    expect(foot.max.x).toBeGreaterThan(top.max.x+.08);
    expect(foot.max.x).toBeLessThan(shelf.box.max.x+.1);
    expect(foot.max.z-foot.min.z).toBeGreaterThan(.6);
  });

  it('draws only tagged garden pagodas as unlit stone even with no finds left',()=>{
    const marker:Decor={...beam,kind:'pagoda',tag:'garden-pagoda',scale:.085,pos:v3(39.8,23,70.5)};
    const {g,root}=build([],[],[marker]);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y-marker.pos.y).toBeCloseTo(1.67,2);
    expect(root.children).toHaveLength(0);
    expect(g.attributes.color.array.every((c,i)=>i%4!==3||c===0)).toBe(true);
    expect(build([],[],[{...marker,tag:'landmark'}]).index.length).toBe(36);
  });

  it('uses only the permanent beam marker, never a torii group, and does not grow a stone there',()=>{
    const torii:Solid={...solids[0],tag:'torii-top',group:4};
    expect(build([],[torii],[]).index.length).toBe(36);
    const {g}=build([],[torii]);
    const p=g.attributes.position, v=new T.Vector3();
    for(let i=24;i<p.count;i++) {
      v.fromBufferAttribute(p,i).sub(beam.pos);
      expect(v.y).toBeGreaterThan(0);
      expect(v.length()).toBeLessThan(.23);
    }
  });

  it('binds each tail to its own cell even with empty intervening batches',()=>{
    const events=new EventBus<GameEvents>(), art=new FindStones({solids,decor:[beam],finds},events);
    const cells=new Map<number,Array<(f:Forms)=>void>>();
    art.queue((p,draw)=>{
      const key=Math.floor(p.z/64);
      if(!cells.has(key)) cells.set(key,[]);
      cells.get(key)!.push(draw);
    },new T.Group());
    const f=new Forms(), batches=new Map<number,T.BufferGeometry>();
    for(const [key,draws] of cells) {
      for(const draw of draws) draw(f);
      const g=f.geometry(); art.bind(g); batches.set(key,g);
      art.bind(f.geometry());
    }
    events.emit('findTaken',finds[2]);
    expect(batches.size).toBe(4);
    for(const [key,g] of batches) expect(g.index!.array.at(-1)===0).toBe(key===5);
  });
});
