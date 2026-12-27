import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { AUTUMN_WIDER as autumn, AUTUMN_WIDER_ON } from '../../world/journey/palace/autumnWider';
import { courtStands, MAINS, palaceLift } from '../../world/journey/palace/courtData';

/** One static field shared by both ink washes, the grove, contacts and VFX.
 * R summer, G autumn, B spring, A winter. UV grows with world X and Z. */
export interface GardenSeasons { texture: T.DataTexture; bounds: T.Vector4 }

// The face now contains two non-winter openings. Keep a snow texel
// beyond the walls, so filtering never stretches those colours outside.
const {x0:left,x1:right,z0:south,z1:far}=GARDEN_PLAN.bounds;
const hall=GARDEN_PLAN.hallCorner, wide=AUTUMN_WIDER_ON.on;
// The missing corner used to be the hall in the west. With the hall gone
// it is the lane EAST of the tunnel. Positive distances face the garden.
const near=wide?autumn.z0:south;
const corner=wide?{x:autumn.x1,z:south,side:-1}:{...hall,side:1};
function wallDistance(x:number,z:number) {
  return Math.min(x-left,right-x,z-near,far-z,Math.max(corner.side*(x-corner.x),z-corner.z));
}
const step=.5;
const x0=left-step,z0=near-step;
const width=3+(right-left)/step, height=3+(far-near)/step;
const smooth=T.MathUtils.smoothstep;

/** The old island is gone, but the mountain silhouette and cliff wash
 * behind the temple still use its summit as a reference point. */
export function gardenRidge(level:Level) {
  const p=MAINS.cherry.pos;
  return {x:p.x,y:p.y+palaceLift(level),z:p.z};
}

export function gardenSeasons(level:Level):GardenSeasons|undefined {
  if(!courtStands(level)) return;
  const {seal:{at:[cx,cz],r},border,gravel,doors,berserkerGate}=GARDEN_PLAN;
  const [sx,sz]=doors.places.find(p=>p.group===2)!.at;
  const mouth=(across:number,depth:number)=>depth>=0 && depth<1.25 ?
    1-smooth(Math.abs(across),doors.half,doors.half+1.25):0;
  const data=new Uint8Array(width*height*4);
  // The carved axes continue to the edge of the seal. To the west the
  // frost falls to the hall corner. To the east both banks take their
  // colour from the river, leaving one filter step inside each bank.
  const line=[...border.line,[cx+r,cz]];
  const snow=gravel.z0-2.5;
  for(let i=0;i<width;i++) {
    const x=x0+i*step,dx=x-cx;
    const east=smooth(dx,-2.5,2.5);
    let divide=cz,band=2.5;
    if(x<hall.x) {
      // The wall pines flank the den maple. Leave a narrow strip of
      // autumn between the eastern pine and the hall so the den connects.
      const den=T.MathUtils.lerp(hall.z,snow,smooth(x,-43,-35));
      const pine=smooth(x,-35,-30.5)-smooth(x,-30.5,hall.x);
      divide=T.MathUtils.lerp(den,hall.z+2,pine);
      band=2;
    } else if(dx < -r) {
      divide=T.MathUtils.lerp(snow,cz,T.MathUtils.inverseLerp(hall.x,cx-r,x));
      band=2+.5*smooth(x,hall.x,hall.x+6);
    } else if(dx>r) {
      let j=1;
      while(j<line.length-1 && x<line[j][0]) j++;
      const [a,b]=line[j], [u,v]=line[j-1];
      divide=T.MathUtils.lerp(b,v,T.MathUtils.inverseLerp(a,u,Math.min(x,u)));
      band=T.MathUtils.lerp(band,border.wide/2-step,smooth(dx,r,border.pool.x-cx));
    }
    for(let j=0;j<height;j++) {
      const z=z0+j*step;
      // The expanded court has masonry immediately outside the face. Fade
      // under that stone, not on the walkable floor (including the gate).
      const court=wide && x>=left && x<=autumn.x1 && z>=near && z<=autumn.west.z1;
      const rim=court?1:Math.max(smooth(wallDistance(x,z),0,1.25),mouth(x-sx,z-sz),mouth(z-berserkerGate.z,berserkerGate.x-x));
      const north=smooth(z,divide-band,divide+band);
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
  return {texture,bounds:new T.Vector4(x0-step/2,z0-step/2,1/(width*step),1/(height*step))};
}

export function insideGarden(x:number,z:number,pad=0) {
  return wallDistance(x,z)>pad;
}

/** Match the GPU's bilinear filter at ground contacts, without allocations. */
export function gardenWeight(field:GardenSeasons|undefined,x:number,z:number,channel:0|1|2|3) {
  if(!field || x<=x0 || z<=z0 || x>=right+step || z>=far+step) return channel===3?1:0;
  const u=(x-x0)/step,v=(z-z0)/step,i=Math.floor(u),j=Math.floor(v);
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
  if(material.uniforms.newLook) material.defines.GARDEN_LIGHT=1;
  if(material.defines.TERRAIN) {
    const strokes=groundStrokes();
    if(material.uniforms.newLook) {
      // The ink field's RGB and the petals both repeat with trilinear
      // filtering. Tile the 256 print twice in its unused alpha. Use raw
      // bytes: writing through a canvas would premultiply the ink by alpha.
      const canvas=material.uniforms.field.value.image as HTMLCanvasElement;
      const pixels=canvas.getContext('2d')!.getImageData(0,0,512,512).data;
      const data=new Uint8Array(pixels.buffer);
      for(let y=0;y<512;y++) for(let x=0;x<512;x++)
        data[4*(y*512+x)+3]=strokes.image.data![((511-y)&255)*256+(x&255)];
      const packed=new T.DataTexture(data,512,512);
      packed.flipY=true;
      packed.wrapS=packed.wrapT=T.RepeatWrapping;
      packed.magFilter=T.LinearFilter; packed.minFilter=T.LinearMipmapLinearFilter;
      packed.generateMipmaps=true; packed.needsUpdate=true;
      material.uniforms.field={value:packed};
      material.defines.PACKED_PETALS=1;
    } else material.uniforms.gardenStrokes={value:strokes};
  }
  material.uniforms.gardenMap={value:field.texture};
  material.uniforms.gardenBounds={value:field.bounds};
}

export const gardenGLSL=`
  #if defined(TERRAIN) && !defined(PACKED_PETALS)
    uniform sampler2D gardenStrokes;
  #endif
  uniform sampler2D gardenMap;
  uniform vec4 gardenBounds;
  vec4 gardenAt(vec2 xz) {
    #if defined(GARDEN_LIGHT) && defined(TERRAIN)
      // The shared field fades to winter across the last 1.25 m. Fresh
      // powder turns that filter guard into a white stripe. On the inside
      // face only, carry the adjoining turf all the way to the masonry.
      const vec2 lo=vec2(${left.toFixed(1)},${near.toFixed(1)}),hi=vec2(${right.toFixed(1)},${far.toFixed(1)});
      const vec2 notch=vec2(${corner.x.toFixed(1)},${corner.z.toFixed(1)});
      const float side=${corner.side.toFixed(1)};
      vec2 inset=(xz-notch)*vec2(side,1.);
      if(newLook && all(greaterThanEqual(xz,lo)) && all(lessThanEqual(xz,hi)) && max(inset.x,inset.y)>=0.) {
        xz=clamp(xz,lo+1.5,hi-1.5);
        if(max(inset.x,inset.y)<1.5) {
          if(inset.x>inset.y) xz.x=notch.x+side*1.5;
          else xz.y=notch.y+1.5;
        }
      }
    #endif
    vec2 uv=(xz-gardenBounds.xy)*gardenBounds.zw;
    if(any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) return vec4(0.,0.,0.,1.);
    return texture2D(gardenMap,uv);
  }
`;
