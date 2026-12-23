import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { box3 } from '../../core/math';
import { ThirdPersonCamera } from '../../core/camera';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import type { CharacterView } from '../../core/contract';
import { GHOST_LAYER, Sight } from '../ink/sight';
import { SwingGate } from './gate';
import { Forms, rockJoints } from './forms';
import { buildAscent } from '../../world';
import { jointConflicts } from '../../poc/world-art/surfaceJoints';

const material=new T.MeshBasicMaterial();
const gate=box3(-5,72,245,5,78,246), courtyard=box3(-18,71.5,246,18,80,270);

it.each(['x','z'] as const)('derives inward-facing jambs and closes exactly onto the %s collider',axis=>{
  for(const sign of [-1,1]) {
    const box=axis==='x'?box3(-4,2,-1,1,5,1):box3(-1,-2,5,1,1,10);
    const court=box3(20*sign-1,0,20*sign-1,20*sign+1,8,20*sign+1);
    const door=new SwingGate(box,{courtyard:court},material);
    const normal=axis==='x'?'z':'x';
    const [a,b]=door.leaves;
    expect(a.position[axis]).toBe(box.min[axis]);expect(b.position[axis]).toBe(box.max[axis]);
    const hinge=sign>0?box.max[normal]:box.min[normal];
    expect(a.position[normal]).toBe(hinge);
    expect(new T.Box3().setFromObject(a).getCenter(new T.Vector3())[normal]*sign).toBeGreaterThan(sign*hinge);
    door.closed=true; // no swing notification: snap shut synchronously
    const bounds=new T.Box3().setFromObject(a), right=new T.Box3().setFromObject(b);
    expect(bounds.max[axis]).toBeCloseTo(right.min[axis],5);
    bounds.union(right);
    for(const k of ['x','y','z'] as const) {
      expect(bounds.min[k]).toBeCloseTo(box.min[k],5);
      expect(bounds.max[k]).toBeCloseTo(box.max[k],5);
    }
  }
});

it('fades only the obstructing panel, including a lens inside the shut gate and the shared seam',()=>{
  const sight=new Sight(), camera=new T.PerspectiveCamera();
  const door=new SwingGate(gate,{courtyard},material,sight);
  const check=(x:number,expected:number[])=>{
    sight.clear();
    camera.position.set(x,73.6,245.85);
    const player={kind:'player',height:1.8,pos:{x,y:72,z:246.45}} as CharacterView;
    sight.update(camera,1/60,[player]);
    door.leaves.forEach((leaf,i)=>{
      expect(leaf.layers.isEnabled(GHOST_LAYER)).toBe(!!expected[i]);
      const fade=leaf.geometry.getAttribute('sightFade');
      expect(fade.count).toBe(leaf.geometry.attributes.position.count);
      expect(fade.getX(0)).toBe(expected[i]);
      expect(fade.getX(fade.count-1)).toBe(expected[i]);
    });
  };
  door.closed=true;
  check(-.37,[1,0]);check(.37,[0,1]);
  check(-.35,[1,1]);check(.35,[1,1]);
  door.closed=false; // without an animated approach these panels are now hidden
  camera.position.set(-5,73.6,248);
  sight.update(camera,1/60,[{kind:'player',height:1.8,pos:{x:-4,y:72,z:248}} as CharacterView]);
  expect(sight.active).toBe(0);
  for(const leaf of door.leaves) expect(leaf.geometry.getAttribute('sightFade').getX(0)).toBe(0);
});

it('keeps the shut Shogun gate opaque behind him and releases once on a slow orbit',()=>{
  const level=buildJourney(1),world=new PhysicsWorld(level),cam=new ThirdPersonCamera();
  const fort=level.forts.find(f=>f.gate && Math.abs(f.gate.max.z-936)<1)!;
  const sight=new Sight(),lens=new T.PerspectiveCamera(),dt=1/60;
  const door=new SwingGate(fort.gate!,fort,new T.MeshBasicMaterial({side:T.DoubleSide}),sight);
  const actor={kind:'player',height:1.8,pos:{x:-2,y:fort.gate!.min.y,z:fort.gate!.max.z+.45}} as CharacterView;
  door.closed=true;
  cam.snap(actor.pos,Math.PI);
  const screens=[fort.gate!];
  const frame=(degrees:number)=>{
    cam.yaw=degrees*Math.PI/180;
    cam.follow(actor.pos,dt,world,{screens});
    lens.position.copy(cam.position);
    sight.update(lens,dt,[actor]);
    return Math.max(...door.leaves.map(m=>m.geometry.getAttribute('sightFade').getX(0)));
  };
  // Reproduce the stuck *hold*, not just a fresh start: first look into
  // the hall through the wood, then turn out and allow the release tail.
  for(let i=0;i<30;i++) frame(0);
  expect(frame(0)).toBe(1);
  for(let i=0;i<15;i++) frame(180);
  const glass=Array.from({length:230},()=>frame(180)).filter(Boolean).length;
  expect(glass).toBe(0);
  let exits=0,starts=0,clear=0,prev=0;
  for(let i=-720;i<=720;i++) {
    const fade=frame(i/4);
    // The eye and the whole body are on the court side: no new fade,
    // and even a fully transparent panel has recovered after 0.25 s.
    if(cam.position.z>fort.gate!.max.z) {
      expect(fade).toBeLessThanOrEqual(prev);
      if(++clear>=15) expect(fade).toBe(0);
    } else clear=0;
    if(fade>=.5 && prev<.5) starts++;
    if(fade<.5 && prev>=.5) exits++;
    prev=fade;
  }
  expect([starts,exits]).toEqual([1,1]);
},120_000);

it('tracks a swinging panel, not its world AABB or an infinite ray past the player',()=>{
  const sight=new Sight(), camera=new T.PerspectiveCamera();
  const door=new SwingGate(gate,{courtyard},material,sight);
  const sample=(x:number,eyeZ:number,z:number)=>{
    sight.clear();
    camera.position.set(x,73.5,eyeZ);
    sight.update(camera,1/60,[{kind:'player',height:1.8,pos:{x,y:72,z}} as CharacterView]);
    return door.leaves.map(m=>m.geometry.getAttribute('sightFade').getX(0));
  };
  door.closing(1);door.update(0);
  expect(sample(-4.5,242,248)).toEqual([1,0]); // visible, still at its open yaw
  door.update(.5);
  expect(sample(-3,242,249)).toEqual([1,0]);
  expect(sample(3,242,249)).toEqual([0,1]);
  expect(sample(-4.9,248.5,249)).toEqual([0,0]); // inside the diagonal panel's world bounds only
  expect(sample(-3,244.6,244.9)).toEqual([0,0]);
});

it('uses authored hinge, width, height and the short arc through the yaw seam',()=>{
  const gateLeaves=[{hinge:{x:5,y:72,z:246},width:3,height:4,openYaw:Math.PI*2,shutYaw:-1.571}];
  const door=new SwingGate(gate,{courtyard,gateLeaves},material);
  expect(door.leaves).toHaveLength(1);
  const [leaf]=door.leaves, start=leaf.rotation.y;
  door.update(14);door.closing(2);door.update(15);
  expect(leaf.rotation.y-start).toBeCloseTo(-Math.PI/4);
  expect(leaf.position.toArray()).toEqual([5,72,246]);
  door.update(16);
  const b=new T.Box3().setFromObject(leaf);
  expect(b.min.x).toBeCloseTo(2);expect(b.max.y).toBeCloseTo(76);
  expect(b.max.z).toBeCloseTo(246);expect(b.min.z).toBeCloseTo(245);
});

it('eases, settles, and waits for the solid event before striking, all on absolute sim time',()=>{
  const door=new SwingGate(gate,{courtyard,gateCloseTime:1.2},material),[leaf]=door.leaves;
  const open=leaf.rotation.y;
  door.update(30);door.closing(.9);door.update(30.1);
  expect(leaf.rotation.y-open).toBeGreaterThan(0);
  expect(leaf.rotation.y-open).toBeLessThan(.1);
  const frozen=leaf.rotation.y;
  for(let i=0;i<120;i++) door.update(30.1);
  expect(leaf.rotation.y).toBe(frozen);
  door.closing(.9);door.update(30+.9*.5);
  expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
  door.update(30+.9*.92);expect(leaf.rotation.y).toBeLessThan(-.01);
  door.update(30.9);expect(leaf.rotation.y).toBeCloseTo(0);
  expect(door.impact.visible).toBe(false);
  door.closed=true;door.update(31.06);door.closed=true;
  expect(door.impact.material.uniforms.age.value).toBeCloseTo(.5);
  door.closed=false;expect(leaf.rotation.y).toBeCloseTo(0);
  door.update(31.06+1.2*.5);expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
  door.update(32.3);expect(leaf.rotation.y).toBeCloseTo(open);
  expect(door.impact.visible).toBe(false);expect(leaf.visible).toBe(false);
});

// Gate layout is fixed. Exercise the second sweep seed without a third level build.
const level=buildAscent(42);

it('has no competing coplanar pigment on A1 decks and representative world joints (seed 42)',()=>{
  expect(jointConflicts(level).slice(0,5)).toEqual([]);
});

it('keeps the actual rendered volumes inside disjoint half-spans, including every surviving arena jamb',()=>{
  let count=0;
  for(const fort of level.forts) {
    if(!fort.gate) continue;
    count++;
    const {min,max}=fort.gate,span=max.x-min.x>=max.z-min.z?'x':'z';
    const middle=(min[span]+max[span])/2;
    const door=new SwingGate(fort.gate,fort,material);
    const forms=new Forms();forms.gateOpenings.push(fort.gate);
    if(fort.id===1) {
      forms.tollJambs(fort.gate);
      const p=forms.geometry().attributes.position;
      let left=-Infinity,right=Infinity;
      for(let j=0;j<p.count;j++) {
        const z=p.getZ(j);
        if(z<middle) left=Math.max(left,z);else right=Math.min(right,z);
      }
      expect(left).toBeCloseTo(min.z,4);expect(right).toBeCloseTo(max.z,4);
    } else {
      // The shared entrance uses stone posts; older courts cut the opening
      // into a plaster wall. Require a real rendered cheek on each side.
      const normal=span==='x'?'z':'x';
      const jambs=level.solids.filter(({box,tag})=>(tag==='temple-wall'||tag==='gatehouse')&&
        box.min[normal]<max[normal]&&box.max[normal]>min[normal]&&box.min.y<max.y&&box.max.y>min.y&&
        (box.max[span]===min[span]||box.min[span]===max[span]));
      // A2 can retain both perimeter walls underneath the two uprights.
      // Each present pair must meet the opening. Probe every wall below.
      expect(jambs.length,`A${fort.id}`).toBeGreaterThan(0);
      for(const tag of new Set(jambs.map(s=>s.tag))) {
        const pair=jambs.filter(s=>s.tag===tag);
        expect(pair,`A${fort.id} ${tag}`).toHaveLength(2);
        expect(pair.filter(s=>s.box.max[span]===min[span])).toHaveLength(1);
      }
      if(jambs.some(s=>s.tag==='gatehouse')) {
        const group=jambs.find(s=>s.tag==='gatehouse')!.group;
        const lintel=level.solids.find(s=>s.group===group&&s.tag==='gatehouse-lintel');
        expect(lintel).toBeDefined();
        forms.solid(lintel!);
        const arch=forms.geometry();arch.computeBoundingBox();
        // The eaves span the jambs; pendants stay beside the opening.
        // Check whole triangles, not just vertices or the loose roof box.
        const p=arch.attributes.position,index=arch.index!,tri=new T.Box3(),v=new T.Vector3();
        const intrusions:number[]=[];
        for(let i=0;i<index.count;i+=3) {
          tri.makeEmpty();
          for(let k=i;k<i+3;k++) tri.expandByPoint(v.fromBufferAttribute(p,index.getX(k)));
          if(tri.min.y>=max.y||tri.max[span]<=min[span]||tri.min[span]>=max[span]) continue;
          if(tri.max.y<=min.y+.013 && tri.max[normal]<=min[normal]) continue; // outer sill
          intrusions.push(i/3);
        }
        expect(intrusions).toEqual([]);
        expect(arch.boundingBox!.min[span]).toBeLessThan(min[span]-2);
        expect(arch.boundingBox!.max[span]).toBeGreaterThan(max[span]+2);
        const eye=new T.Vector3().addVectors(min,max).multiplyScalar(.5);
        const ray=new T.Raycaster(eye,new T.Vector3(0,1,0));
        expect(ray.intersectObject(new T.Mesh(arch,material))[0].point.y).toBeCloseTo(max.y,5);
      }
      const fit=rockJoints(jambs);
      for(const wall of jambs) {
        const fitted=fit.get(wall);
        forms.solid(fitted??wall);
        const g=forms.geometry();g.computeBoundingBox();
        if(fitted) {
          // An older perimeter that runs behind the cheek must stop inside it.
          const left=wall.box.max[span]===min[span];
          const cheek=jambs.find(s=>s.tag==='gatehouse'&&(s.box.max[span]===min[span])===left)!;
          const edge=left?g.boundingBox!.max[span]:g.boundingBox!.min[span];
          expect(edge).toBeGreaterThan(cheek.box.min[span]);
          expect(edge).toBeLessThan(cheek.box.max[span]);
        } else if(wall.box.max[span]===min[span]) expect(g.boundingBox!.max[span]).toBeCloseTo(min[span],5);
        else expect(g.boundingBox!.min[span]).toBeCloseTo(max[span],5);
      }
    }
    door.closing(.9);
    // Precise mode transforms every vertex, not the corners of a loose
    // local bounding box. The jamb and mid planes separate whole triangles.
    const bounds=new T.Box3();
    let overlap=-Infinity;
    // Every angle is also bounded by the hinge radius, not just the 6 ms samples.
    for(const leaf of door.leaves) {
      const p=leaf.geometry.attributes.position;
      const radius=Math.abs(leaf.position[span]-middle);
      let farthest=0;
      for(let j=0;j<p.count;j++) farthest=Math.max(farthest,Math.hypot(p.getX(j),p.getZ(j)));
      expect(farthest).toBeCloseTo(radius,5);
    }
    for(let i=0;i<=900;i+=6) {
      door.update(i/1000);
      for(const leaf of door.leaves) {
        bounds.setFromObject(leaf,true);
        const left=leaf.position[span]<middle;
        overlap=Math.max(overlap,(left?min[span]:middle)-bounds.min[span],bounds.max[span]-(left?middle:max[span]));
      }
    }
    expect(overlap,`A${fort.id}`).toBeLessThan(.00001);
  }
  const ruined=level.solids.some(s=>s.group===101&&s.tag==='arch-springer');
  expect(count).toBe(ruined?3:4);
});

it('starts on the supplied catch-up tick and follows only sim time in both directions',()=>{
  const door=new SwingGate(gate,{courtyard},material),[leaf]=door.leaves;
  const open=leaf.rotation.y;
  expect(leaf.visible).toBe(false);
  door.update(15-8/60);door.closing(.9,15);door.update(15);
  expect(leaf.visible).toBe(true);expect(leaf.rotation.y).toBe(open);
  for(let i=0;i<120;i++) door.update(15);
  expect(leaf.rotation.y).toBe(open);
  door.update(15.45);expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
  door.update(15.8);expect(leaf.rotation.y).toBeLessThan(-.04);
  door.update(15.9);door.closed=true;door.closed=false;
  for(let i=1;i<=120;i++) {
    door.update(15.9+i/60);
    if(i===27) expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
  }
  expect(leaf.rotation.y).toBe(open);expect(door.impact.visible).toBe(false);
  expect(door.leaves.every(l=>!l.visible)).toBe(true);
  door.closed=true;expect(leaf.visible).toBe(true);
  door.closed=false;expect(leaf.visible).toBe(false); // legacy close, no wind-up
});

it('uses real frame time for the actual end screen, where sim.time and dt both stop',()=>{
  let now=15000;
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now);
  try {
    const door=new SwingGate(gate,{courtyard},material),[leaf]=door.leaves;
    door.closing(.9);door.update(.9);door.closed=true;door.closed=false;
    now+=450;door.update(1.0125); // quarter speed: only 112.5 ms of sim elapsed
    const angle=leaf.rotation.y;
    expect(angle).toBeCloseTo(-Math.PI/2*.04296875,6);
    now+=5000;door.update(1.0125); // ordinary pause
    expect(leaf.rotation.y).toBe(angle);expect(door.impact.visible).toBe(true);
    door.endRun();
    now+=337.5;door.update(1.0125);expect(leaf.rotation.y).toBeCloseTo(-Math.PI/4);
    now+=450;door.update(1.0125);expect(leaf.visible).toBe(false);
    expect(door.impact.visible).toBe(false);
  } finally { clock.mockRestore(); }
});

it('reverses a blocked swing without snapping, striking or restarting on duplicate events',()=>{
  const door=new SwingGate(gate,{courtyard},material),[leaf]=door.leaves;
  door.closing(1);door.update(.42);
  const start=leaf.rotation.y;
  door.closed=false;expect(leaf.rotation.y).toBe(start);
  door.update(.6);expect(leaf.rotation.y).toBeLessThan(start);
  const abort=leaf.rotation.y;
  door.closed=false;door.closing(.9);expect(leaf.rotation.y).toBe(abort);
  door.update(.8);expect(leaf.rotation.y).toBeGreaterThan(abort);
  expect(door.impact.visible).toBe(false);
  door.closed=true;expect(leaf.rotation.y).toBeCloseTo(0);
});
