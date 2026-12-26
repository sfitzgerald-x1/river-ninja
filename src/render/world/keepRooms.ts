import * as T from 'three';
import type { Solid } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { lamplight } from './firstBridge';
import { Joinery, cedar, oak, root, iron, red, gold } from './keepJoinery';
import { Finish, Room, keepWash } from './keepWash';

import { fixture, size } from './keepFixtures';
import { keepShadows } from './keepShadows';

const pi=Math.PI;

function table(j:Joinery, box:Box3) {
  const {x,z,w,h,d}=size(box), y=box.max.y;
  j.box(x,y-.18,z,w-.14,.22,d-.16,root);
  for(let i=0;i<7;i++)j.box(x,y-.06,z+(i-3)*d/7,w,.12,d/7-.009,oak);
  for(const u of [-1,1])for(const v of [-1,1]) {
    const X=x+u*(w/2-.26),Z=z+v*(d/2-.25);
    j.box(X,y-h/2-.1,Z,.32,h-.2,.32,cedar);
    j.box(X,y-h+.11,Z,.36,.14,.36,iron,Finish.Metal);
    j.box(X,y-.158,Z,.57,.25,.53,red);
  }
  // The watch's unfinished game, six cups and a rolled dispatch stay below
  // a hand's breadth so the same table top takes a vault or a landing.
  j.box(x,y+.037,z,1.26,.074,1.26,0xf2c17b);
  for(let i=-6;i<=6;i++) {
    j.box(x+i*.09,y+.076,z,.006,.004,1.08,root);
    j.box(x,y+.076,z+i*.09,1.08,.004,.006,root);
  }
  for(let i=0;i<19;i++) {
    const a=i%5-2,b=Math.floor(i/5)-2;
    j.put(new T.CylinderGeometry(.037,.039,.026,8),x+.09*(a+b),y+.092,z+.09*(b-a),i%3?0x241e21:0xffeddc);
  }
  for(const u of [-1,0,1])for(const v of [-1,1]) {
    const X=x+u*w*.31+.19*v,Z=z+v*(d*.36+.06*u);
    j.put(new T.CylinderGeometry(.094,.063,.115,10),X,y+.058,Z,0xe2d2ac);
    j.put(new T.CylinderGeometry(.081,.081,.005,10),X,y+.115,Z,0x543232);
  }
  j.box(x+1.67,y+.01,z,.96,.018,1.28,0xe0c794,Finish.Cloth,.16);
  for(const t of [-1,1])j.put(new T.CylinderGeometry(.062,.062,1.1,10),x+1.67+.09*t,y+.08,z+.58*t,0xe4bd7d,Finish.Cloth,1,1,1,.16,pi/2);
}

function chest(j:Joinery, box:Box3, angle=0) {
  const {x,z,w,h,d}=size(box),y=box.min.y,b=j.face(x,z,angle);
  b(0,y+.45*h,0,w,.90*h,d,0x884837);
  b(0,y+.89*h,0,w+.036,.22*h,d+.036,red);
  for(const u of [-1,1]) {
    b(u*w*.344,y+h/2,0,.086,h+.016,d+.064,iron,Finish.Metal);
    for(const v of [.16,.71,.89])b(u*w*.344,y+v*h,d/2+.043,.042,.042,.018,gold,Finish.Metal);
  }
  b(0,y+.72*h,d/2+.027,.135,.274,.041,gold,Finish.Metal);
  j.ring(x+Math.sin(angle)*(d/2+.081),y+.62*h,z+Math.cos(angle)*(d/2+.081),.069,angle,iron);
}

// Each ceiling gives exactly the open floor beneath it. Only decorate the
// intersection with actual wall faces. Stacked sill/lintel pairs, gaps into
// adjoining rooms and the L-shaped stores are never covered by a fake wall.
function walls(j:Joinery, ceiling:Box3, floor:number, masonry:Solid[]) {
  const {min:a,max:b}=ceiling, height=a.y-floor;
  for(const along of ['x','z'] as const)for(const side of [-1,1]) {
    const normal=along==='x'?'z':'x', edge=(side>0?a:b)[normal];
    const angle=along==='x'?(side>0?0:pi):side*pi/2;
    for(const {box:{min:l,max:r},tag} of masonry) {
      if(Math.abs((side>0?r:l)[normal]-edge)>.002)continue;
      const lo=Math.max(a[along],l[along]), hi=Math.min(b[along],r[along]);
      const base=Math.max(l.y,floor), top=Math.min(r.y,a.y), len=hi-lo;
      if(len<.08 || top<=base)continue;
      const centre=(lo+hi)/2, X=along==='x'?centre:edge,Z=along==='x'?edge:centre;
      const beam=j.face(X,Z,angle);
      beam(0,(base+top)/2,.01,len,top-base,.018,root);
      if(tag==='maze-lintel') {
        beam(0,base+.17,.078,len,.34,.128,red);
        beam(0,base+.055,.132,len,.051,.026,gold);
        const slit=base-floor<3, low=slit?floor+1.3:floor;
        for(const sign of [-1,1]) {
          const u=sign*(len/2+.04);
          beam(u,(low+base)/2,.062,.207,base-low,.147,cedar);
          for(const v of [.11,base-low-.12])beam(u,low+v,.077,.227,.19,.135,iron,Finish.Metal);
        }
        continue;
      }
      const n=Math.max(1,Math.round(len/3.65)), pitch=len/n;
      for(let i=0;i<n;i++) {
        const u=(i+.5)*pitch-len/2, xx=X+Math.cos(angle)*u, zz=Z-Math.sin(angle)*u;
        beam(u-pitch/2+.088,(base+top)/2,.064,.17,top-base,.13,cedar);
        if(pitch<1.24 || top-base<4)continue;
        if(j.room===Room.Guard || j.room===Room.Beams || j.room===Room.Knights) {
          const high=j.room!==Room.Guard, cold=j.room===Room.Knights;
          if(!cold && (j.room===Room.Beams || i%3!==1)) j.screen(xx,zz,angle,floor+1.83,pitch-.38,2.35,false);
          else j.standard(xx,floor+2.05,zz,angle,cold);
          if(high)j.screen(xx,zz,angle,floor+height*.725,pitch-.39,height*.39,true);
        } else if(j.room===Room.Armoury) {
          if(pitch>2.4) {
            // A pair of crossed yari held flat against the upper wall.
            // Neither shafts nor points form a walkable ledge.
            for(const sign of [-1,1]) {
              const tilt=sign*.51, t=.067+sign*.025;
              const pole=(v:number,width:number,h:number,c:number,finish=Finish.Timber)=>
                beam(u-Math.sin(tilt)*v,floor+4.87+Math.cos(tilt)*v,t,width,h,.044,c,finish,tilt);
              pole(0,.064,2.92,oak);
              pole(-1.34,.081,.17,gold,Finish.Metal);
              pole(1.21,.097,.31,red);
              pole(1.41,.145,.061,gold,Finish.Metal);
              pole(1.58,.108,.31,0xe8eaf1,Finish.Metal);
              pole(1.77,.056,.09,0xe8eaf1,Finish.Metal);
            }
            beam(u,floor+4.87,.128,.24,.117,.036,gold,Finish.Metal);
          }
          if(i%3===1 || pitch<2.4)j.standard(xx,floor+2.33,zz,angle);
          else {
            for(const sign of [-1,1])beam(u+sign*.58,floor+2.26,.046,.102,1.6,.087,oak);
            for(let k=0;k<4;k++) {
              const y=floor+1.69+k*.36;
              beam(u,y,.111,Math.min(2.08,pitch-.15),.077,.056,k%2?0xe1e1d4:iron,Finish.Metal);
              beam(u-.49,y,.111,.046,.217,.068,gold,Finish.Metal);
              beam(u-.72,y,.111,.42,.084,.062,red);
            }
          }
        } else if(j.room===Room.Passage && pitch>2.2) {
          if(i%2)j.standard(xx,floor+2.11,zz,angle);
          else j.screen(xx,zz,angle,floor+2.07,pitch-.4,2.04,false);
        }
      }
      for(const v of [.18,3.24,height-.49])if(v+.11<=top-floor)beam(0,floor+v,.064,len,.2,.109,cedar);
    }
  }
}

function ceilingKit(j:Joinery, box:Box3, floor:number, masonry:Solid[], entry:boolean) {
  const {x,z,w,d}=size(box),top=box.min.y;
  // Leave the cut through the ground at the entry to the actual stair flight.
  const cut=entry?3:0;
  j.box(x,floor-.024,z+cut/2,w,.081,d-cut,0x976d5c,Finish.Boards);
  // Keep the lining clear of the shell at grazing angles. Across the long
  // guardroom sightline use broad girders instead of a comb of thin slats.
  j.box(x,top+.01,z,w,.078,d,root);
  const guard=j.room===Room.Guard, n=Math.round(w/(guard?3.6:1.23));
  for(let i=0;i<n;i++) j.box(box.min.x+(i+.5)*w/n,top-.041,z,guard?.46:.26,.112,d,cedar);
  const count=Math.round(d/3.9);
  for(let i=0;i<count;i++)j.box(x,top-.068,box.min.z+(i+.5)*d/count,w,.16,.38,oak);
  walls(j,box,floor,masonry);
}

function style(s:Solid, floor:number) {
  const height=s.box.min.y-floor;
  if(Math.abs(height-6.5)<.01)return Room.Guard;
  if(Math.abs(height-5.5)<.01 && s.box.min.z>770 && s.box.min.x>35)return Room.Stores;
  if(height>10)return Room.Beams;
  if(Math.abs(height-7)<.01)return Room.Armoury;
  if(Math.abs(height-8)<.01)return Room.Knights;
  return Room.Passage;
}

// At one section of a wall, the cone from the eye to a whole room has
// rectangular bounds. Test both near and far faces, not just the room's
// centre: a glimpse through a doorway or the watch slit must keep it drawn.
function behind(eye:T.Vector3, room:T.Box3, wall:Box3, axis:'x'|'z', across:'x'|'z') {
  const at=(wall.min[axis]+wall.max[axis])/2, d=at-eye[axis];
  if(d>0 ? d<.45 || room.min[axis]<=at : d>-.45 || room.max[axis]>=at)return false;
  const near=d/(room.min[axis]-eye[axis]), far=d/(room.max[axis]-eye[axis]);
  const covered=(k:'x'|'z'|'y')=>{
    const a=room.min[k]-eye[k], b=room.max[k]-eye[k];
    return eye[k]+Math.min(a*near,a*far)>wall.min[k]+.01 && eye[k]+Math.max(b*near,b*far)<wall.max[k]-.01;
  };
  return covered(across) && covered('y');
}

export function keepRooms(solids:readonly Solid[]) {
  const tableSolid=solids.find(s=>s.tag==='maze-table');
  if(!tableSolid)return;
  const floor=tableSolid.box.min.y;
  // Moving doors are owned by CourtBars. Never swallow a future, unknown
  // tag here: an undressed solid must still reach the default Forms pass.
  const tags=new Set(['maze-wall','maze-lintel','maze-roof','maze-ceiling','maze-floor','maze-stair',
    'maze-table','maze-crate','maze-pillar','maze-beam','maze-tower','maze-rack','maze-shelf','maze-lamp']);
  const parts=new Set(solids.filter(s=>tags.has(s.tag??'')));
  const pieces=[...parts], masonry=pieces.filter(s=>s.tag==='maze-wall'||s.tag==='maze-lintel');
  const ceilings=pieces.filter(s=>s.tag==='maze-ceiling');
  const {x,z}=size(tableSolid.box);
  const lights=pieces.filter(s=>s.tag==='maze-lamp').map(s=>size(s.box));
  const centre=(p:ReturnType<typeof size>|undefined)=>p?new T.Vector3(p.x,p.y,p.z):new T.Vector3(0,-100,0);
  const above=lights.filter(p=>p.z>=tableSolid.box.min.z && p.z<=tableSolid.box.max.z);
  const store=lights.find(p=>!above.includes(p));
  const material=keepWash(floor,centre(above[0]),centre(above[1]),centre(store)),shell=new Joinery(Room.Shell);
  const meshes:T.Mesh[]=[],cover:T.Box3[]=[];
  // RoofMask blends four half-metre columns. Include the next sample in
  // each wall (even at the off-grid sanmon jambs), so a drifting flake
  // finishes fading outside the opening, never against an indoor screen.
  const weatherMargin=new T.Vector3(.5,0,.5);
  const lamps:[number,number,number][]=[];
  for(const s of pieces) {
    const {x,y,z,w,h,d}=size(s.box);
    if(s.tag==='maze-ceiling'||s.tag==='maze-lintel') {
      const roof=new T.Box3(new T.Vector3().copy(s.box.min),new T.Vector3().copy(s.box.max));
      cover.push(roof.expandByVector(weatherMargin));
    }
    if(s.material==='wood'||s.tag==='maze-pillar')continue;
    // Carry the floor through the thickness of an internal doorway. The
    // entry and exit have their own stone treads, and the spy slit a sill.
    if(s.tag==='maze-lintel' && s.box.min.y-floor>=4 && s.box.min.y-floor<5)
      shell.box(x,floor-.025,z,w,.083,d,root);
    const roof=s.tag==='maze-roof';
    shell.box(x,y,z,w,h,d,roof?0xcad5ea:0x797278,roof?Finish.Snow:Finish.Stone);
  }
  meshes.push(shell.finish(material));
  for(const s of ceilings) {
    const room=style(s,floor), j=new Joinery(room), {min:a,max:b}=s.box;
    const inside=(x:number,z:number)=>a.x<=x && x<b.x && a.z<=z && z<b.z;
    ceilingKit(j,s.box,floor,masonry,inside(26,754));
    if(inside(x,z))table(j,tableSolid.box);
    const before=lamps.length;
    for(const p of lights)if(inside(p.x,p.z)) {
      j.lantern(p.x,p.y,p.z,a.y);
      lamps.push([p.x,p.y,p.z]);
    }
    for(const part of pieces) {
      const q=size(part.box);
      if(!inside(q.x,q.z))continue;
      if(part.tag==='maze-crate')chest(j,part.box,pi);
      else if(part.material==='wood'||part.tag==='maze-pillar')fixture(j,part,s.box);
    }
    const mesh=j.finish(material);
    mesh.name=`keep-interior-${room}`;
    mesh.userData.lit=before<lamps.length;
    meshes.push(mesh);
  }
  const interiors=meshes.slice(1), shade=keepShadows(pieces,floor);
  const halo=lamps.length?lamplight(lamps):undefined;
  meshes.push(shade.mesh);
  if(halo)meshes.push(halo);
  // Leave the mass and roof in the valley view. Keep even the full length
  // of the exit walk in range, including a chase rig outside its mouth.
  const update:typeof shade.update=(eye,actors)=>{
    if(halo)halo.visible=false;
    for(const m of interiors) {
      const bounds=m.geometry.boundingBox!;
      m.visible=bounds.distanceToPoint(eye)<49 && !masonry.some(({box})=>
        behind(eye,bounds,box,'x','z') || behind(eye,bounds,box,'z','x'));
      if(halo && m.visible && m.userData.lit)halo.visible=true;
    }
    shade.update(eye,actors);
  };
  return { parts, meshes, cover, update };
}
