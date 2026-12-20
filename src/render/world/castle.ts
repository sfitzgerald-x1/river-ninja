import { Panels } from './palace';

const plaster='#fff1d9', ink='#1d202b', red='#bb2d20', ebony='#3a292c', gold='#efa741';

/** A storey of the keep or the wall walk. Every window is inlaid in place of
 * the wall, not a pile of boxes. Even the kick surfaces and narrow end walls
 * of the gate tower are completely opaque, flush with the solid. */
export function castleBays(w:number,h:number,d:number,scarlet=false) {
  const mesh=new Panels();
  for(let f=0;f<4;f++) {
    mesh.face=f;
    const span=f%2?d:w, z=(f%2?w:d)/2;
    const rect=(left:number,right:number,lo:number,hi:number,c:string)=>{
      const p=(x:number,y:number)=>mesh.point(x,y,z);
      mesh.quad(c,p(left,lo),p(right,lo),p(right,hi),p(left,hi));
    };
    const course=(a:number,b:number,c:string)=>rect(-span/2,span/2,a,b,c);
    const post=scarlet?red:ebony, wall=scarlet?'#721e23':plaster;
    const low=.09*h, high=.83*h;
    course(0,low,post);
    course(high,h*.89,post);
    const n=Math.max(1,Math.round(span/(scarlet?2.32:2.74))),pitch=span/n;
    for(let i=0;i<n;i++) {
      const x=(i+.5-n/2)*pitch, left=x-pitch/2,right=x+pitch/2;
      const half=pitch*(scarlet ? .425 : .459);
      rect(left,x-half,low,high,post);rect(x+half,right,low,high,post);
      const win=half*(scarlet ? .87 : .54),sill=h*(scarlet ? .135 : .31),top=h*(scarlet ? .77 : .68);
      rect(x-half,x+half,low,sill,wall);rect(x-half,x+half,top,high,wall);
      rect(x-half,x-win,sill,top,wall);rect(x+win,x+half,sill,top,wall);
      rect(x-win,x+win,sill,sill+.074,ink);rect(x-win,x+win,top-.074,top,ink);
      const panes=scarlet?12:8;
      for(let j=0;j<=panes;j++) {
        const u=(k:number)=>x+win*(2*k/(panes+1)-1);
        rect(u(j),u(j+1),sill+.074,top-.074,j%2?(scarlet?'#d4ab78':'#65493f'):ink);
      }
      // Two bracket blocks and the gold line above the shutter heads.
      for(let j=0;j<2;j++) {
        const a=left+j*pitch/2;
        rect(a,a+pitch*.14,h*.89,h*.98,red);
        rect(a+pitch*.14,a+pitch*.5,h*.89,h*.98,ink);
      }
    }
    course(h*.98,h,gold);
  }
  mesh.lid(ink,w,d,0,true);mesh.lid(ink,w,d,h);
  return mesh.geometry();
}

/** The collision box ends in a continuous flat ridge. Curl the soffit and
 * the tile band beneath it, never the landing plane. Carry the same plane
 * over the drip edge: the player's centre can still stand out here while
 * the 35 cm capsule overlaps the solid. */
export function walkableEave(w:number,d:number,h:number,reach:number,crown=false) {
  const mesh=new Panels();
  for(let f=0;f<4;f++) {
    mesh.face=f;
    const x=(f%2?d:w)/2,z=(f%2?w:d)/2;
    const n=Math.max(4,Math.ceil((x+reach)*5));
    for(let i=0;i<n;i++) {
      const a=i*2/n-1,b=(i+1)*2/n-1;
      // The light and dark facets must share the straight chord of the
      // band above and below; resampling the curve here would overlap it.
      const edge=(u:number,v:number)=>{
        const bend=a**4+(b**4-a**4)*(u-a)/(b-a);
        // Recess the crown's frieze beneath the cap, leaving room for
        // the carved dragons without extending past the landing plane.
        const r=crown && v<.875 ? .06 : reach;
        // On a flush gallery the ink band fills the face all the way down
        // to the beam; only its painted tile boundary curves upwards.
        const y=reach===0 && v===0 ? 0 : h*(v+(1-v)*.55*bend);
        return mesh.point((x+r)*u,y,z+r);
      };
      const soffit=(u:number)=>mesh.point(x*u,0,z);
      if(reach>0) mesh.quad(ink,edge(b,0),edge(a,0),soffit(a),soffit(b));
      const band=(l:number,r:number,v:number,t:number,c:string)=>mesh.quad(c,edge(l,v),edge(r,v),edge(r,t),edge(l,t));
      band(a,b,0,.16,ink);band(a,b,.16,.205,gold);
      const u=a+(b-a)*.23;
      const end=crown ? .82 : .875;
      band(a,u,.205,end,'#617185');band(u,b,.205,end,i%2?'#3c4d62':'#344459');
      if(crown) band(a,b,end,.875,ink);
      band(a,b,.875,1,ink);
    }
  }
  mesh.lid('#414e5e',w+2*reach,d+2*reach,h);
  mesh.lid(ink,w,d,0,true);
  return mesh.geometry();
}
