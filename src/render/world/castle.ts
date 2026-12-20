import { Panels } from './palace';

const plaster='#fff1d9', ink='#1d202b', red='#bb2d20', ebony='#3a292c', gold='#efa741';

/** A storey of the keep or the wall walk. Every window is inlaid in place of
 * the wall, not a pile of boxes. Even the kick surfaces and narrow end walls
 * of the gate tower are completely opaque, flush with the solid. */
export function castleBays(w:number,h:number,d:number,scarlet=false,westBay=0) {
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
    // Reserve a narrow return opposite the keep's separate eastern
    // strip. Do not let its width shift the other screens off axis.
    const extra=f%2?0:westBay,body=span-extra;
    const n=Math.max(1,Math.round(body/(scarlet?2.32:2.74)));
    for(let i=extra?-1:0;i<n;i++) {
      const pitch=i<0?extra:body/n;
      const x=i<0?(f===0?-1:1)*body/2:(i+.5-n/2)*pitch+(f===0?1:-1)*extra/2;
      const left=x-pitch/2,right=x+pitch/2;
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

/** Paint a series of hipped bays directly into the walkable cap. Opposite
 * fields get different ink values, as on the keep's lit and shaded slopes.
 * Mitred ends, tile rolls and ridge saddles partition one plane, with no
 * backing lid, raised lip or overhang. */
export function galleryTiles(mesh:Panels,w:number,d:number,h:number) {
  const span=Math.max(w,d),half=Math.min(w,d)/2;
  mesh.face=d>w ? 1 : 0;
  const bays=roofBays(span,2*half),pitch=span/bays;
  const hip=half*.84,ridge=half*.125;
  for(let bay=0;bay<bays;bay++) {
    const a=bay*pitch-span/2,b=(bay+1)*pitch-span/2;
    const p=(x:number,z:number)=>mesh.point(x,h,z);
    for(const side of [-1,1]) {
      // Rotate the opposite face in the plane to preserve winding.
      const at=(u:number,v:number)=>p((a+b)/2+side*(u-.5)*(pitch-2*hip*v),side*(half+(ridge-half)*v));
      const band=(u:number,t:number,v:number,r:number,c:string)=>mesh.quad(c,at(u,v),at(t,v),at(t,r),at(u,r));
      band(0,1,0,.105,ink);
      const rolls=Math.ceil(pitch/.37);
      for(let j=0;j<rolls;j++) {
        const u=j/rolls,t=(j+.21)/rolls;
        band(u,t,.105,.91,side>0?'#8193a0':'#586879');
        band(t,(j+1)/rolls,.105,.91,side>0?'#4e5e75':'#2c384f');
      }
      band(0,1,.91,1,ink);
      // Return across the short hip, sharing the slant of both long fields.
      const end=(u:number,v:number)=>p((a+b)/2+side*(pitch/2-hip*v),side*(1-2*u)*(half+(ridge-half)*v));
      // Share every break along the hip with the long slope; long edges
      // otherwise round to slightly different lines in world Float32.
      for(const [l,r,c] of [[0,.095,ink],[.095,.18,'#9c8b69'],[.18,.88,'#39465a'],[.88,1,ink]] as const)
        for(const [a,b] of [[0,.105],[.105,.91],[.91,1]])
          mesh.quad(c,end(l,a),end(r,a),end(r,b),end(l,b));
    }
    const left=a+hip,right=b-hip;
    const strip=(l:number,r:number,c:string)=>mesh.quad(c,p(l,ridge),p(r,ridge),p(r,-ridge),p(l,-ridge));
    strip(left,left+.19,gold);strip(left+.19,right-.19,'#8593a0');strip(right-.19,right,gold);
  }
}

// Never split a broad roof into bays narrower than their two hips.
function roofBays(span:number,depth:number) {
  return Math.max(1,Math.min(Math.floor(span/depth),Math.round(span/6)));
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
    const bays=reach===0 ? roofBays(2*x,2*z) : 1;
    const steps=Math.max(4,Math.ceil((x+reach)*(reach===0 ? 4 : 5)/bays)),n=bays*steps;
    for(let i=0;i<n;i++) {
      const a=i*2/n-1,b=(i+1)*2/n-1;
      // The light and dark facets must share the straight chord of the
      // band above and below; resampling the curve here would overlap it.
      // One upturn per hip, visible under the long gallery from the court.
      const kick=2*(i%steps)/steps-1;
      const lo=kick**4,hi=(kick+2/steps)**4;
      const edge=(u:number,v:number)=>{
        const bend=lo+(hi-lo)*(u-a)/(b-a);
        // Recess the crown's frieze beneath the cap, leaving room for
        // the carved dragons without extending past the landing plane.
        const r=crown && v<.875 ? .06 : reach;
        // On a flush gallery the ink band fills the face all the way down
        // to the beam; only its painted tile boundary curves upwards.
        const y=reach===0 && v===0 ? 0 : h*(v+(1-v)*(reach===0 ? .76 : .55)*bend);
        return mesh.point((x+r)*u,y,z+r);
      };
      const soffit=(u:number)=>mesh.point(x*u,0,z);
      if(reach>0) mesh.quad(ink,edge(b,0),edge(a,0),soffit(a),soffit(b));
      const band=(l:number,r:number,v:number,t:number,c:string)=>mesh.quad(c,edge(l,v),edge(r,v),edge(r,t),edge(l,t));
      if(reach===0) {
        // Inset bracket teeth fill the dark underside; no extra lip in a kick lane.
        const tooth=a+.36*(b-a);
        band(a,tooth,0,.16,i%2?ebony:red);band(tooth,b,0,.16,ink);
      } else band(a,b,0,.16,ink);
      band(a,b,.16,.205,gold);
      const u=a+(b-a)*.23;
      const end=crown ? .82 : .875;
      band(a,u,.205,end,'#617185');band(u,b,.205,end,i%2?'#3c4d62':'#344459');
      if(crown) band(a,b,end,.875,ink);
      band(a,b,.875,1,ink);
    }
  }
  if(reach===0) galleryTiles(mesh,w,d,h);
  else mesh.lid('#414e5e',w+2*reach,d+2*reach,h);
  mesh.lid(ink,w,d,0,true);
  return mesh.geometry();
}
