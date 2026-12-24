import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { courtStands, MAINS } from '../../world/journey/palace/templeCourt';
import { palaceLift } from '../../world/journey/palace/graph';

/** One static field shared by both ink washes, the grove, contacts and VFX.
 * R summer, G autumn, B spring, A winter. UV grows with world X and Z. */
export interface GardenSeasons { texture: T.DataTexture; bounds: T.Vector4 }

// Inside faces of the temple garden walls. The wall itself stays in winter;
// clamping to the outer row gives the old altitude rule everywhere outside.
const {x0:left,x1:right,z0:near,z1:far}=GARDEN_PLAN.bounds;
const hall=GARDEN_PLAN.hallCorner;
// The audience hall cuts a rectangular notch out of the south-west corner.
function wallDistance(x:number,z:number) {
  return Math.min(x-left,right-x,z-near,far-z,Math.max(x-hall.x,z-hall.z));
}
const step=.5;
const width=1+(right-left)/step, height=1+(far-near)/step;
const smooth=T.MathUtils.smoothstep;

/** The old island is gone, but the mountain silhouette and cliff wash
 * behind the temple still use its summit as a reference point. */
export function gardenRidge(level:Level) {
  const p=MAINS.cherry.pos;
  return {x:p.x,y:p.y+palaceLift(level),z:p.z};
}

export function gardenSeasons(level:Level):GardenSeasons|undefined {
  if(!courtStands(level)) return;
  const {summer,autumn,spring,winter,blend}=GARDEN_PLAN.seasons;
  const half=blend/2, {gravel,berserkerGate}=GARDEN_PLAN;
  const bowl=(gravel.x0+gravel.x1)/2;
  const data=new Uint8Array(width*height*4);
  // The central bank curls round the entrance cedars, then follows the
  // east shore of the ice. Further west the pine grove wraps the gravel
  // and turns south between the den maple and the pair of wall pines.
  const shore=(spring[0]+winter[0])/2+4;
  const banks=Array.from({length:height},(_,j)=>{
    const z=near+j*step;
    return T.MathUtils.lerp(20,shore,smooth(z,842,855))+Math.sin((z-855)*.15);
  });
  for(let i=0;i<width;i++) {
    const x=left+i*step;
    // Follow the oval's south lip up to the lake. Two maples stand in the
    // narrow strip of autumn between the gravel and the audience hall.
    const u=Math.max(0,(x-bowl)/(gravel.x1-bowl));
    const lip=gravel.z0-2.5+10*u*u;
    const lake=(autumn[1]+winter[1])/2-.5+Math.cos((x+23)*.19);
    const ice=T.MathUtils.lerp(lip,lake,smooth(x,gravel.x1-4,gravel.x1+3));
    const pines=1-smooth(x,bowl-5,bowl+2);
    // Spring bends down the avenue to the gate, but not over the summer
    // stream. Keep the colour changes across the open fight legible.
    const gate=berserkerGate.x;
    const avenue=smooth(x,gate-20,gate-6)*(1-smooth(x,gate+4,gate+14));
    const orchard=(summer[1]+spring[1])/2+1.5+.45*Math.sin((x-90)*.14)-5*avenue;
    const band=2+3*smooth(x,gravel.x1,gravel.x1+10)-2*smooth(x,0,15);
    for(let j=0;j<height;j++) {
      const z=near+j*step,rim=smooth(wallDistance(x,z),0,1.25);
      // Pin the four banks to their carvings. Ease back to the meandering
      // boundaries outside the rim; the same field drives the VFX and contacts.
      const {at,r}=GARDEN_PLAN.seal;
      const dx=x-at[0],dz=z-at[1],far=smooth(dx*dx+dz*dz,(r+1)**2,(r+12)**2);
      const east=T.MathUtils.lerp(smooth(dx,-1,1),smooth(x,banks[j]-.6*half,banks[j]+.6*half),far);
      const walk=T.MathUtils.lerp(ice,orchard,east);
      const bank=T.MathUtils.lerp(smooth(z,walk-band,walk+band),1,pines);
      const north=T.MathUtils.lerp(smooth(dz,-1,1),bank,far);
      const k=4*(i+j*width);
      // Quantize cumulative weights so that the four bytes sum to exactly 255.
      const south=Math.round(255*rim*(1-north));
      data[k]=Math.round(south*east);
      data[k+1]=south-data[k];
      data[k+2]=Math.round(255*rim*(1-north+east*north))-south;
      data[k+3]=255-south-data[k+2];
    }
  }
  const texture=new T.DataTexture(data,width,height,T.RGBAFormat);
  texture.name='Temple garden seasons';
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return {texture,bounds:new T.Vector4(left-step/2,near-step/2,1/(width*step),1/(height*step))};
}

export function insideGarden(x:number,z:number,pad=0) {
  return wallDistance(x,z)>pad;
}

/** Match the GPU's bilinear filter at ground contacts, without allocations. */
export function gardenWeight(field:GardenSeasons|undefined,x:number,z:number,channel:0|1|2|3) {
  if(!field || !insideGarden(x,z)) return channel===3?1:0;
  const u=(x-left)/step,v=(z-near)/step,i=Math.floor(u),j=Math.floor(v);
  const b=field.texture.image.data!,k=(i+j*width)*4+channel,t=k+width*4;
  const lo=b[k]+(u-i)*(b[k+4]-b[k]),hi=b[t]+(u-i)*(b[t+4]-b[t]);
  return (lo+(v-j)*(hi-lo))/255;
}

/** Pointed strokes about 12 cm long. Small windrows alternate with bare
 * moss. Wrap every stroke, then let mipmaps dissolve them into the wash. */
function groundStrokes() {
  const r=new Rng(1984),size=256,data=new Uint8Array(size*size);
  for(let i=0;i<96;i++) {
    const x=r.range(0,size),z=r.range(0,size),wind=r.range(0,Math.PI);
    for(let j=0;j<5;j++) {
      const cx=x+r.range(-16,16),cz=z+r.range(-10,10),a=wind+r.range(-1,1);
      const c=Math.cos(a),s=Math.sin(a),length=r.range(2.3,4.6),tone=r.range(145,255);
      for(let y=Math.floor(cz-5);y<=cz+5;y++) for(let u=Math.floor(cx-5);u<=cx+5;u++) {
        const dx=u-cx,dz=y-cz,t=(dx*c+dz*s)/length,across=(dz*c-dx*s)/length;
        const edge=1-t*t-2*Math.abs(across+.12*t*t);
        if(edge<=0) continue;
        const k=(y&(size-1))*size+(u&(size-1));
        data[k]=Math.max(data[k],tone*Math.min(1,edge*3));
      }
    }
  }
  const map=new T.DataTexture(data,size,size,T.RedFormat);
  map.name='Fallen leaves and petals';
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.magFilter=T.LinearFilter; map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

export function bindGarden(material:T.ShaderMaterial,field?:GardenSeasons) {
  if(!field) return;
  material.defines.GARDEN_SEASONS=1;
  if(material.defines.TERRAIN) material.uniforms.gardenStrokes={value:groundStrokes()};
  material.uniforms.gardenMap={value:field.texture};
  material.uniforms.gardenBounds={value:field.bounds};
}

export const gardenGLSL=`
  #ifdef TERRAIN
    uniform sampler2D gardenStrokes;
  #endif
  uniform sampler2D gardenMap;
  uniform vec4 gardenBounds;
  vec4 gardenAt(vec2 xz) {
    vec2 uv=(xz-gardenBounds.xy)*gardenBounds.zw;
    if(any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) return vec4(0.,0.,0.,1.);
    return texture2D(gardenMap,uv);
  }
`;
