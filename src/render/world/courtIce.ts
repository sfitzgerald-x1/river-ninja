import { Vector3 } from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { Strokes } from './trees';
import { TEMPLE_COURT_GROUND } from '../../world/palaceGround';

// The court replaces the island garden. Its ground tool clears the old
// paint on edited vertices, so read the shallow basin, not leftover blue.
export function courtIce(field:Heightfield,walls:readonly Solid[]) {
  if(!walls.some(s=>s.tag==='temple-gatehouse')) return;
  const {pond:{x,z,r},court}=TEMPLE_COURT_GROUND;
  const y=field.height(x,z), bank=field.height(x,z-r-4);
  if(bank-y<.2 || bank-y>.4) return;
  const {data}=field, {originX,originZ,cellSize,cols,rows,heights}=data;
  // A private drawing copy feeds the lake shader and the normal terrain
  // subdivision. The movement field, surface IDs and heights are untouched.
  const paint=data.paint?.slice()??new Array<number>(heights.length).fill(0);
  for(let j=Math.max(0,Math.ceil((court.z0-originZ)/cellSize));j<rows && originZ+j*cellSize<=court.z1;j++) {
    for(let i=Math.max(0,Math.ceil((court.x0-originX)/cellSize));i<cols && originX+i*cellSize<=court.x1;i++) {
      const k=j*cols+i;
      if(Math.abs(heights[k]-y)<.01 && Math.hypot(originX+i*cellSize-x,originZ+j*cellSize-z)<=r) paint[k]=5;
      else if(paint[k]===5) paint[k]=0;
    }
  }
  return {x,y,z,terrain:{...data,paint}};
}

/** Follow the slope round the actual clipped grid cells. Leave washes of
 * open snow between groups, and keep the approach to the grille clear. */
export function courtShore(field:Heightfield,pond:NonNullable<ReturnType<typeof courtIce>>) {
  const r=new Rng(830), strokes=new Strokes(true,r);
  for(let a=0;a<Math.PI*2;a+=r.range(.055,.105)) {
    if(r.chance(.21)) continue;
    const u=Math.cos(a),v=Math.sin(a);
    let lo=9,hi=15;
    for(let j=0;j<7;j++) {
      const mid=(lo+hi)*.5;
      if(field.height(pond.x+mid*u,pond.z+mid*v)<pond.y+.2) lo=mid;
      else hi=mid;
    }
    const at=hi+r.range(-.25,.28),x=pond.x+u*at,z=pond.z+v*at;
    const size=r.range(.26,.68),w=size*r.range(.68,1.25),d=size*r.range(.63,1.19);
    if(x+1.3*w>=-3 || z-1.3*d<=858) continue;
    const base=new Vector3(x,field.height(x,z)-.033,z),h=r.range(.13,.24);
    strokes.pad(base,w,h,d,r.pick(['#45515b','#536272','#68717b']),7);
    base.y+=h*.58;
    strokes.pad(base,w*.85,h*.68,d*.86,'#c7d6e2',7);
  }
  const g=strokes.finish(),p=g.attributes.position;
  for(let i=0;i<p.count;i++) p.setY(i,Math.min(p.getY(i),field.height(p.getX(i),p.getZ(i))+.29));
  return g;
}
