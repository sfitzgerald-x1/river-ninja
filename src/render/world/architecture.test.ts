import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ascent } from '../../poc/world-art/ascent';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { BODY_SIZE } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { isPortalPost, portalPosts } from './portal';
import { Forms } from './forms';
import { Pond, stillWater } from './pond';
import { plantGeometry } from './trees';

const level=ascent();
const field=new Heightfield(level.terrain);
const river=level.rivers[0];
describe('ascent kit',()=>{
  it('anchors the palace, both side shrines, camp, pavilion and graves to solid bases',()=>{
    for(const tag of ['temple-hall','shrine','crimson-pavilion','ronin-shrine','palisade','grave','temple-wall']) {
      const solid=level.solids.find(s=>s.tag===tag)!;
      for(const swap of [true,false]) {
        const f=new Forms();
        const {min,max}=solid.box;
        const flip=({x,y,z}:typeof min)=>swap?{x:z,y,z:x}:{x,y,z};
        f.solid({...solid,box:{min:flip(min),max:flip(max)}});
        const g=f.geometry(); g.computeBoundingBox();
        const b=g.boundingBox!;
        if(tag==='temple-hall') expect(b.min.y).toBeGreaterThan(min.y-2);
        else expect(b.min.y).toBeCloseTo(min.y,3);
        expect(b.max.y).toBeGreaterThanOrEqual(max.y-.001);
        expect(b.min.x).toBeLessThanOrEqual(flip(min).x+.06);
        if(tag==='temple-hall') expect(b.max.y).toBeGreaterThan(max.y+10);
        expect(g.index!.count).toBeLessThan(65000);
      }
    }
  });
  it('closes the valley mouth with a pair of iron-bound doors under a tiled, swept roof',()=>{
    const f=new Forms();
    for(const [id,[tag,x,y,z,w,h,d]] of ([
      ['gatepost',-6,0,-1.3,1.2,10.6,2.6],['gatepost',4.8,0,-1.3,1.2,10.6,2.6],
      ['gate-door',-4.8,0,-.6,9.6,6.5,1.2],['gatehouse',-4.8,6.5,-1,9.6,3.5,2],
      ['gatehouse-roof',-6,10,-1.5,12,.6,3],
    ] as const).entries()) {
      f.solid({id,tag,material:tag==='gatehouse-roof'?'roof':'wood',box:{min:{x,y,z},max:{x:x+w,y:y+h,z:z+d}}});
    }
    const mesh=f.mesh(new T.MeshBasicMaterial()),g=mesh.geometry;
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(10.6,4);
    expect(g.boundingBox!.max.z).toBeCloseTo(1.5,4);
    const ray=new T.Raycaster();
    for(const side of [-1,1]) for(const x of [-5.97,-4.81,-4.6,-.18,0,1.86,4.81,5.9]) {
      for(const y of [.041,1.6,2.8,5.2,6.501,9.86]) {
        ray.ray.origin.set(x,y,4*side); ray.ray.direction.set(0,0,-side);
        expect(ray.intersectObject(mesh)[0]?.distance,`${side} ${x} ${y}`).toBeLessThan(3.5);
      }
    }
    const c=g.attributes.color;
    for(const finish of [2,3,4,5]) expect(c.array.some((v,i)=>i%4===3&&v===finish)).toBe(true);
    g.dispose(); (mesh.material as T.Material).dispose();
  });
  it('caps a mossy toro at 2.15 m with four amber windows and a buried foot',()=>{
    const forms=new Forms();
    const slope=new Heightfield(terrainFromFn(-2,-2,.25,17,17,(x,z)=>.69*x-.53*z));
    const decor={id:31,kind:'stoneLantern' as const,tag:'toro',pos:{x:0,y:0,z:0},yaw:0,scale:1,seed:13};
    forms.decor(decor,slope);
    const small=forms.geometry();small.computeBoundingBox();
    expect(small.boundingBox!.max.y).toBeLessThan(1);small.dispose();
    const solid={id:13,tag:'toro',material:'stone' as const,shape:'cylinder' as const,
      box:{min:{x:-.22,y:-.7,z:-.22},max:{x:.22,y:2,z:.22}}};
    const malformed={...solid,shape:'box' as const};
    forms.decor(decor,slope,[malformed]);
    const fallback=forms.geometry();fallback.computeBoundingBox();
    expect(fallback.boundingBox!.max.y).toBeLessThan(1);fallback.dispose();
    forms.solid(malformed,slope);
    const plain=forms.geometry();
    expect(plain.attributes.color.array.some((c,i)=>i%4===3 && c===5)).toBe(false);
    plain.dispose();
    forms.solid(solid,slope);
    forms.decor(decor,slope,[solid]);
    const g=forms.geometry();g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(2.15,3);
    expect(g.boundingBox!.min.y).toBeLessThan(-.61);
    const c=g.attributes.color,p=g.attributes.position;
    const glowing=new Set<string>();let moss=0;
    for(let i=0;i<p.count;i++) {
      const finish=Math.round(c.getW(i)*255);
      if(finish===10) moss++;
      if(finish===5 && p.getY(i)>1.3 && p.getY(i)<1.86)
        glowing.add(`${Math.sign(p.getX(i))}:${Math.sign(p.getZ(i))}`);
    }
    expect(glowing.size).toBeGreaterThanOrEqual(4);
    expect(moss).toBeGreaterThan(80);
    g.dispose();
  });
  it('lets a grounded player walk under the first eave at z=245 until the shaft stops them',()=>{
    const physics=new PhysicsWorld(level), lamp=level.solids.find(s=>s.id===10000)!;
    const {min,max}=lamp.box, x=(min.x+max.x)/2, z=245;
    expect((min.z+max.z)/2).toBe(z);
    const pos={x:0,y:field.height(0,z),z};
    const body={pos,...BODY_SIZE.player,vel:{x:0,y:0,z:0}};
    for(let i=0;i<90;i++) {
      body.vel.x=Math.sign(x)*4; body.vel.y=-1;
      const {walls,grounded}=physics.moveAndCollide(body,1/60,{wasGrounded:true});
      expect(grounded).toBe(true);
      // Touch probes also report nearby walls before velocity is blocked.
      if(body.vel.x!==0) continue;
      expect(walls[0].solid?.id,`stopped ${Math.abs(x-pos.x).toFixed(3)} m from centre`).toBe(lamp.id);
      expect(Math.abs(x-pos.x)).toBeCloseTo(body.radius+.22,2);
      return;
    }
    throw new Error('missed the shaft');
  });
  it('supports a falling player at the visible stone, including diagonal overlaps with the finial',()=>{
    const physics=new PhysicsWorld(level), lamp=level.solids.find(s=>s.id===10000)!;
    const {min,max}=lamp.box, x=(min.x+max.x)/2, z=(min.z+max.z)/2;
    const f=new Forms();f.solid(lamp,field);
    const mat=new T.MeshBasicMaterial({side:T.DoubleSide}),mesh=f.mesh(mat);
    const ray=new T.Raycaster();ray.ray.direction.set(0,-1,0);
    for(const offset of [.6,.45,.3,0]) for(let j=0;j<24;j++) {
      const a=j*Math.PI/12, pos={x:x+offset*Math.cos(a),y:max.y+1,z:z+offset*Math.sin(a)};
      ray.ray.origin.copy(pos);
      const stone=ray.intersectObject(mesh)[0].point.y;
      const body={pos,...BODY_SIZE.player,vel:{x:0,y:-4,z:0}};
      let landed=false;
      for(let i=0;i<25 && !landed;i++) landed=physics.moveAndCollide(body,1/60).grounded;
      expect(landed).toBe(true);
      expect(Math.abs(pos.y-stone),`r=${offset}, angle=${j*15}°`).toBeLessThan(.075);
    }
    mesh.geometry.dispose();mat.dispose();
  });
  it('matches the narrow shafts and wide eaves of all eight torii-walk lights to separate cylinders',()=>{
    const physics=new PhysicsWorld(level),lights=level.solids.filter(s=>s.tag==='toro');
    expect(lights).toHaveLength(8);
    for(const s of lights) {
      const {min,max}=s.box,x=(min.x+max.x)/2,z=(min.z+max.z)/2,y=max.y-1.1;
      const d=level.decor.find(d=>d.tag==='toro' && d.pos.x===x && d.pos.z===z)!;
      const shade=level.solids.find(t=>t.tag==='toro-eave' && Math.abs(t.box.min.x+.67-x)<.001 && Math.abs(t.box.min.z+.67-z)<.001)!;
      expect(shade.box.min.y).toBeCloseTo(max.y,5);
      const cap=level.solids.find(t=>t.tag==='toro-cap' && Math.abs(t.box.min.x+.07-x)<.001 && Math.abs(t.box.min.z+.07-z)<.001)!;
      expect(cap.box.min.y).toBeCloseTo(shade.box.max.y,5);
      const forms=new Forms();forms.solid(s,field);forms.solid(shade,field);forms.solid(cap,field);forms.decor(d,field,lights);
      const g=forms.geometry();g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeCloseTo(cap.box.max.y,4);
      const p=g.attributes.position, radius=(max.x-min.x)/2;
      const mat=new T.MeshBasicMaterial({side:T.DoubleSide}),mesh=new T.Mesh(g,mat);
      let eave=0;
      for(let i=0;i<p.count;i++) {
        const r=Math.hypot(p.getX(i)-x,p.getZ(i)-z);
        if(p.getY(i)>d.pos.y+1.8) eave=Math.max(eave,r);
        else if(p.getY(i)>d.pos.y+.3) expect(r).toBeLessThan(radius+.04);
      }
      expect(eave).toBeCloseTo((shade.box.max.x-shade.box.min.x)/2,4);
      for(let j=0;j<12;j++) {
        const dx=Math.cos(j*Math.PI/6),dz=Math.sin(j*Math.PI/6);
        expect(g.boundingBox!.min.y).toBeLessThan(field.height(x+.49*dx,z+.49*dz));
        const ray=new T.Raycaster(new T.Vector3(x+dx,y,z+dz),new T.Vector3(-dx,0,-dz));
        const contact=physics.raycast(ray.ray.origin,{x,y,z})!;
        expect(contact.solid?.id).toBe(s.id);
        expect(Math.abs(ray.intersectObject(mesh)[0].distance-(1-radius))).toBeLessThan(.01);
        const offset=eave-.01, across=(h:number)=>physics.raycast({x:x+dx-dz*offset,y:h,z:z+dz+dx*offset},
          {x:x-dx-dz*offset,y:h,z:z-dz+dx*offset});
        expect(across(y)?.solid).not.toBe(s);
        expect(across(max.y+.01)?.solid?.id).toBe(shade.id);
      }
      mat.dispose();g.dispose();
    }
  });
  it('keeps the passage clear below the swept gate and successive torii',()=>{
    const portals=level.decor.filter(d=>d.kind==='torii'||d.tag==='temple-gate');
    expect(portals.length).toBe(10);
    for(const d of portals) {
      const f=new Forms(); f.decor({...d,pos:{x:0,y:0,z:0},yaw:0,scale:1});
      const mesh=new T.Mesh(f.geometry(),new T.MeshBasicMaterial({side:T.DoubleSide}));
      const gate=d.kind!=='torii';
      for(const x of [-1,0,1]) for(const y of [.2,1.71,gate?3.96:2.7]) {
        const ray=new T.Raycaster(new T.Vector3(x*(gate?1.87:1.53),y,-8),new T.Vector3(0,0,1));
        expect(ray.intersectObject(mesh)).toHaveLength(0);
      }
    }
  });
  it('grounds all 22 posts and matches the rendered faces to physics, without duplicate shafts', () => {
    const physics = new PhysicsWorld(level);
    const posts = level.solids.filter(isPortalPost);
    expect(posts).toHaveLength(22);
    const forms = new Forms(), legacy = new Forms();
    for (const s of posts) forms.solid(s);
    for (const d of level.decor.filter(d => d.kind === 'torii' || d.tag === 'temple-gate')) {
      forms.decor(d, field, posts);
      legacy.decor(d, field);
    }
    const g = forms.geometry();
    expect(g.index!.count).toBe(legacy.geometry().index!.count);
    const material = new T.MeshBasicMaterial();
    const ray = new T.Raycaster();
    let worst = 0;
    for (const s of posts) {
      const f = new Forms(); f.solid(s);
      const mesh = new T.Mesh(f.geometry(), material);
      const { min, max } = s.box;
      const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2, r = (max.x - min.x) / 2;
      expect(s.shape).toBe('cylinder');
      for (let i = 0; i < 32; i++) {
        const dx = Math.cos(i * Math.PI / 16), dz = Math.sin(i * Math.PI / 16);
        const ground = field.height(x + dx*r, z + dz*r);
        expect(min.y).toBeLessThanOrEqual(ground + .001);
        if (s.tag === 'temple-gate-post') expect(min.y).toBeCloseTo(ground, 4);
        for (const height of [.27, 1.55, 3.2]) {
          const y = ground + height;
          const from = new T.Vector3(x + dx * (r + .05), y, z + dz * (r + .05));
          const hit = physics.raycast(from, { x, y, z });
          expect(hit?.solid?.id).toBe(s.id);
          ray.set(from, new T.Vector3(-dx, 0, -dz));
          const face = ray.intersectObject(mesh)[0];
          worst = Math.max(worst, face.point.distanceTo(new T.Vector3().copy(hit!.point)));
        }
      }
    }
    expect(worst).toBeLessThan(.013);
  });
  it('stops the player at x=2.48 but leaves the middle of the ascent walkable', () => {
    const physics = new PhysicsWorld(level);
    const walk = (x: number, start: number, end: number) => {
      const pos = { x, y: field.height(x, start) + .15, z: start };
      const body = { pos, ...BODY_SIZE.player, vel: { x: 0, y: 0, z: 0 } };
      for (let i = 0; i < 900 && pos.z < end; i++) {
        body.vel.z = 5; body.vel.y = -1;
        const { walls } = physics.moveAndCollide(body, 1/60, { wasGrounded: true });
        if (walls.length) return walls[0].solid?.tag;
      }
      expect(pos.z).toBeGreaterThanOrEqual(end);
      return 'clear';
    };
    expect(walk(2.48, 244, 250)).toBe('torii-post');
    expect(walk(5.106, 295.8, 298)).toBe('temple-gate-post');
    expect(walk(0, 244, 302)).toBe('clear');
  });
  it('rotates the entire four-post footprint about a scaled entry, not the world origin', () => {
    const d = level.decor.find(d => d.tag === 'temple-gate')!;
    const posts = portalPosts({ ...d, yaw: Math.PI / 2, scale: 2, pos: {x: 9, y: 4, z: 7} });
    expect(posts).toHaveLength(4);
    for (const {box: {min, max}} of posts) {
      expect(Math.abs((max.x+min.x)/2 - 9)).toBeCloseTo(2);
      expect(Math.abs((max.z+min.z)/2 - 7)).toBeCloseTo(6.9);
      expect(max.y).toBeCloseTo(13.8);
    }
  });
  it('steps up to the gate in thirty consecutive solid risers and leaves the duel floor empty',()=>{
    const steps=level.solids.filter(s=>s.tag==='temple-step');
    expect(steps).toHaveLength(30);
    let last=steps[0].box.min.y;
    for(const step of steps) {
      const f=new Forms(); f.solid(step); const g=f.geometry(); g.computeBoundingBox();
      const y=g.boundingBox!.max.y;
      expect(y-last).toBeCloseTo(.18,3);
      expect(y).toBeGreaterThan(field.height(0,step.box.min.z)); last=y;
    }
    expect(last).toBeCloseTo(field.height(0,296),4);
    const court=new T.Box3(new T.Vector3(-12,41,303),new T.Vector3(12,46,330));
    for(const {box} of level.solids) expect(court.intersectsBox(new T.Box3(new T.Vector3().copy(box.min),new T.Vector3().copy(box.max)))).toBe(false);
  });
  it('allows a 2.9 m boss to cross the open main hall without hitting a decorative facade',()=>{
    const f=new Forms();
    for(const s of level.solids) if(s.tag?.startsWith('temple-')) f.solid(s);
    const mesh=new T.Mesh(f.geometry(),new T.MeshBasicMaterial({side:T.DoubleSide}));
    for(let x=-6;x<=6;x+=1.5) for(const y of [41.61,43,44.54]) {
      const ray=new T.Raycaster(new T.Vector3(x,y,304),new T.Vector3(0,0,1));
      const hit=ray.intersectObject(mesh)[0];
      expect(hit.point.z).toBeGreaterThan(354);
    }
  });
  it('lands at the authored elevation on each lantern cap and both beam axes',()=>{
    for(const s of level.solids.filter(s=>s.tag==='crimson-pillar'||s.tag==='temple-beam')) {
      const {min,max}=s.box;
      for(const swap of [false,true]) {
        const flip=({x,y,z}:typeof min)=>swap?{x:z,y,z:x}:{x,y,z};
        const f=new Forms();
        f.solid({...s,shape:swap?undefined:s.shape,box:{min:flip(min),max:flip(max)}});
        const g=f.geometry(), mesh=new T.Mesh(g,new T.MeshBasicMaterial());
        for(const u of [.04,.49,.96]) {
          const p=flip({x:min.x+(max.x-min.x)*u,y:max.y+2,z:(min.z+max.z)/2});
          const ray=new T.Raycaster(new T.Vector3().copy(p),new T.Vector3(0,-1,0));
          expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(max.y,4);
        }
        g.computeBoundingBox(); expect(g.boundingBox!.max.y).toBeCloseTo(max.y,4);
      }
    }
    const floor=level.solids.find(s=>s.tag==='temple-floor')!.box;
    expect(level.decor.filter(d=>d.kind==='grass' && d.pos.z>floor.min.z && d.pos.z<floor.max.z && Math.abs(d.pos.x)<18)).toHaveLength(0);
  });
  it('thins foreground fronds to nine brush marks in the distance',()=>{
    const high=plantGeometry('fern',0,true),low=plantGeometry('fern',0,false);
    expect(low.index!.count).toBe(54);
    expect(high.index!.count).toBeGreaterThan(10*low.index!.count);
  });
});

describe('still-water reflection',()=>{
  it('keeps the island above the pool and excludes flowing or cascading spans',()=>{
    expect(stillWater(river)).toBe(true);
    expect(stillWater({...river,flow:.1})).toBe(false);
    expect(stillWater({...river,points:[river.points[0],river.points[0]]})).toBe(false);
    expect(stillWater({...river,surfaceY:[2,1]})).toBe(false);
    const tree=level.decor.find(d=>d.kind==='blossom')!;
    expect(tree.pos.y).toBeGreaterThan(river.surfaceY[0]);
    expect(field.height(-12,60)).toBeLessThan(river.surfaceY[0]);
  });
  it('draws once per changed visible camera, restores post target and borrows shoreline buffers',()=>{
    const pond=new Pond(river,new T.Texture()), camera=new T.PerspectiveCamera(64,1.6,.1,500);
    const original=new T.WebGLRenderTarget(), render=vi.fn(),setRenderTarget=vi.fn();
    const renderer={render,setRenderTarget,getRenderTarget:()=>original} as unknown as T.WebGLRenderer;
    const geo=new T.BoxGeometry(), dispose=vi.spyOn(geo,'dispose');
    const island=new T.Mesh(geo); island.position.set(1,3,60); pond.shore(island);
    camera.position.set(0,5,18); camera.lookAt(0,0,60); camera.updateMatrixWorld();
    pond.update(renderer,camera,0); pond.update(renderer,camera,1);
    expect(render).toHaveBeenCalledTimes(1);
    expect(pond.mesh.material.uniforms.time.value).toBe(1);
    expect(setRenderTarget).toHaveBeenLastCalledWith(original);
    const scene:T.Scene=render.mock.calls[0][0];
    const warm=pond.warmExtra();
    expect(warm.scene).toBe(scene);
    expect(warm.target).toBe(setRenderTarget.mock.calls[0][0]);
    expect(warm.target.texture).toBe(pond.mesh.material.uniforms.pool.value);
    const reflected=scene.children[0].children[0];
    expect(reflected.getWorldPosition(new T.Vector3()).y).toBeCloseTo(2*river.surfaceY[0]-3);
    camera.lookAt(0,5,-40); camera.updateMatrixWorld(); pond.update(renderer,camera,2);
    expect(render).toHaveBeenCalledTimes(1);
    camera.lookAt(1,0,60); camera.updateMatrixWorld(); pond.update(renderer,camera,3);
    expect(render).toHaveBeenCalledTimes(2);
    pond.dispose(); expect(dispose).not.toHaveBeenCalled();
  });
});
