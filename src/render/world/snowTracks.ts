import * as T from 'three';
import type { CharacterView, Level, Solid } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld, type WaterHit } from '../../core/physics';
import { snowAt } from '../../core/snow';
import { paintedMap } from './blankMap';
import type * as GardenBundle from './gardenBundle';
import type { GardenSeasons } from './gardenSeasons';
import { lanternDecks } from './winterBridges';

type GardenArt=Pick<typeof GardenBundle,'gardenWeight'|'gravelAt'|'winterGravel'>;

// Borrowed from scene.userData.snowContacts for this sync only. The character
// renderer reuses both the arrays and the records. Never keep a pose alive.
type Plant = { x:number; z:number; yaw:number; side:-1|1; landing?:boolean };
type Contacts = ReadonlyMap<number,readonly Plant[]>;
const CAP = 256, LIFE = 46, HIDE = .5; // the shader fades by the same LIFE and HIDE
// A mark's floats, in attribute order: origin (w = when it was made), axes, pressure, hiddenAt.
const STRIDE = 13, BORN = 3, KIND = 11, HIDDEN = 12;

const clods=[[-.37,.55,.117],[.12,.68,.128],[.47,.42,.084]];

/** The spare alpha channel of the gravel brush holds signed snow relief.
 * Four half-height tiles: sole, shoulder, then two ends (sun ahead/behind).
 * Bake the little windrows here, not in every overlapping fragment. */
function powder(x:number,z:number,tile:number,grit:number) {
  const smooth=T.MathUtils.smoothstep;
  const u=x+.024*Math.sin(11*z+4*x)+.018*Math.sin(24*z-6*x)+grit*.043;
  const v=z+.025*Math.sin(22*x)+grit*.04;
  // Leave a gutter even on the shortest drag. Never print the quad boundary.
  const edge=1-smooth(Math.max(Math.abs(x),Math.abs(z)),.81,.91);
  if(tile===0) {
    const ball=((u+.05)/.54)**2+((v-.30)/.405)**2;
    const heel=((u-.02)/.4)**2+((v+.47)/.28)**2;
    const arch=((u-.16)/.27)**2+((v+.1)/.45)**2;
    const d=Math.sqrt(Math.min(ball,heel,arch));
    const sole=(1-smooth(d,.5,1.03))*(.47+.31*(1-smooth(Math.min(ball,heel),.35,1.1))+.09*grit);
    return edge*(.39*(1-smooth(Math.abs(d-1.085),0,.19))-sole);
  }
  // Sun is on the +u side. Across each lumpy crest its blue lee gives way to white.
  const flank=Math.abs(u)-.61+.09*v*v+.038*Math.sin(17*v+7*u);
  const bank=(1-smooth(Math.abs(flank),.025,.23))*(.84+.24*grit+.12*Math.sin(13*v-7*u));
  const bed=(1-smooth(Math.abs(u)+.26*v*v,.34,.65))*(.22+.04*grit+.018*Math.cos(13*u+3*v));
  let relief=(bank*(1.84*smooth(Math.sign(u)*flank,-.095,.025)-.88)-bed)*(1-smooth(Math.abs(v),.36,.94));
  if(tile>=2) {
    // A broken scallop across the nose and three little clods beyond it.
    const crest=v-.23+.57*u*u+.075*Math.sin(14*u);
    const cap=1-smooth(Math.abs(crest),.045,.26);
    const light=tile===2 ? 1 : -1;
    relief=relief*(1-smooth(crest,-.16,.04))+cap*(1-smooth(Math.abs(u),.47,.71))*
      (1.8*smooth(crest*light+.07*u,-.13,.036)-.81+.13*grit);
    for(const [cx,cz,r] of clods) {
      const dx=(u-cx)/r, dz=(v-cz)/r;
      relief+=(1-smooth(dx*dx+dz*dz,.22,1.3))*(1.8*smooth(dx+.66*light*dz,-.45,.14)-.89);
    }
  }
  return edge*relief;
}

/** Gravel keeps its two original RGB cells: hollow, lip, fresh pressure. */
function brush() {
  const n=96, bytes=new Uint8Array(n*n*2*4), smooth=T.MathUtils.smoothstep;
  let seed=1;
  for(let k=0;k<2;k++) for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const x=(i+.5)/n*2-1, z=(j+.5)/n*2-1;
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const grit=seed/4294967296-.5;
    const u=x+.028*Math.sin(23*z+3*x)+.019*Math.sin(42*z-10*x)+grit*.069;
    const v=z+.018*Math.sin(35*x)+.029*grit;
    const ball=((u+.054)/.54)**2+((v-.302)/.405)**2;
    const heel=((u-.024)/.401)**2+((v+.473)/.283)**2;
    const arch=((u-.158)/.268)**2+((v+.1)/.45)**2;
    const d=k ? Math.abs(u)*1.28+v*v*.64 : Math.sqrt(Math.min(ball,heel,arch));
    const rim=1-smooth(Math.abs(d-1.07),.015,k ? .32 : .2);
    let core=(1-smooth(d,.48,1.22))*(.84+.22*grit+.068*Math.sin(12*v+8*u));
    if(k) core*=.68+.19*Math.sin(24*u+1.5*v)+.11*Math.cos(73*x+2*v);
    else core*=.55+.45*(1-smooth(Math.min(heel,ball),.4,1.28));
    const q=4*(j*n*2+k*n+i);
    bytes[q]=255*core;
    bytes[q+1]=255*rim*(.13+.84*Math.max(0,-x)+.16*grit);
    bytes[q+2]=k ? 0 : 255*(1-smooth(Math.min(ball,heel),.22,.91));
    const tile=k+(j>=n/2 ? 2 : 0);
    const relief=powder(x,z*2+(j<n/2 ? 1 : -1),tile,grit);
    bytes[q+3]=128+Math.round(127*T.MathUtils.clamp(relief,-1,1));
  }
  const map=new T.DataTexture(bytes,2*n,n);
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

function trackMesh() {
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,0,-1, -1,0,1, 1,0,1, 1,0,-1],3));
  geometry.setIndex([0,1,2,0,2,3]);
  geometry.instanceCount=0;
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{clock:{value:0},elapsed:{value:0},sun:{value:new T.Vector2()},brush:{value:brush()},yard:{value:null},hasYard:{value:false}},
    vertexShader:`
      attribute vec4 origin, axes, pressure;
      attribute float hiddenAt;
      uniform float clock, elapsed;
      uniform vec2 sun;
      varying vec4 stamp;
      #ifdef RAKED_GRAVEL
        varying float sand;
      #endif
      varying vec2 yardUV;
      void main(){
        vec2 q=position.xz;
        vec2 offset=q.x*axes.xy+q.y*axes.zw;
        vec3 p=origin.xyz+vec3(offset.x,dot(offset,pressure.xy)+.016,offset.y);
        float age=clock-origin.w;
        float alpha=abs(pressure.z);
        alpha*=1.-smoothstep(0.,.5,elapsed-hiddenAt);
        alpha*=1.-smoothstep(14.,24.,distance(p,cameraPosition));
        float smear=pressure.w;
        #ifdef RAKED_GRAVEL
          // One instanced ring: 0/1 sole/drag in snow, 2/3 in gravel.
          sand=step(2.,smear);
          if(sand>.5) {
            stamp=vec4((q.x*sign(pressure.z)+1.)*.25+.5*(smear-2.),q.y*.5+.5,
              alpha*(1.-smoothstep(0.,${LIFE}.,age)),1.-smoothstep(1.,6.,age));
          } else
        #endif
        {
          // A negative drag is the final shoulder contact, not another instance.
          bool end=smear<0.;
          float column=end ? step(dot(axes.zw,sun),0.) : smear;
          float flip=smear==0. ? sign(pressure.z) : (dot(axes.xy,sun)<0. ? -1. : 1.);
          // Vary the shoulders within the gutter, so adjoining prints don't
          // repeat the same scallop at every sample along a straight slide.
          if(smear==1.) q.x*=.925+.06*fract(dot(origin.xz,vec2(3.37,5.61)));
          vec2 uv=vec2(q.x*flip,q.y)*.25+.25+vec2(column,end ? 1. : 0.)*.5;
          float fill=smoothstep(0.,${LIFE}.,age);
          stamp=vec4(uv,end ? alpha*1.95 : alpha,fill*fill);
        }
        // Same yard rectangle and alpha test as Timber.yard in stables.ts.
        yardUV=(p.xz-vec2(-6.,677.))/vec2(54.,60.);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform sampler2D brush, yard;
      uniform bool hasYard;
      varying vec4 stamp;
      #ifdef RAKED_GRAVEL
        varying float sand;
      #endif
      varying vec2 yardUV;
      void main(){
        vec4 ink=texture2D(brush,stamp.xy);
        if(hasYard && all(lessThan(abs(yardUV-.5),vec2(.5)))) {
          vec2 uv=yardUV*vec2(.75,.9375);
          if(texture2D(yard,vec2(uv.x,1.-uv.y)).a>=.42) discard;
        }
        #ifdef RAKED_GRAVEL
          if(sand>.5) {
            float hollow=(ink.r+.25*ink.b*stamp.w)*1.36;
            float lip=ink.g*(.82+.74*stamp.w);
            vec3 color=mix(vec3(.079,.054,.035),vec3(.96,.82,.61),lip/(.001+lip+hollow));
            gl_FragColor=vec4(color,min(.94,stamp.z*(hollow+lip)));
          } else
        #endif
        {
          // Snow fills from the shallow margins inward. Only the deepest
          // pockets and highest crests still break the surface near the end.
          float relief=ink.a*(255./127.)-128./127.;
          float depth=max(abs(relief)-stamp.w,0.);
          vec3 color=relief>0. ? vec3(1.,.997,.974) : vec3(.36,.50,.66);
          gl_FragColor=vec4(color,min(.96,stamp.z*depth*1.55));
        }
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='Snow tracks';
  mesh.frustumCulled=false;
  mesh.visible=false;
  mesh.userData.skipForegroundReplay=true;
  mesh.renderOrder=-5;
  return mesh;
}

/** Where the paths are paved, one bit for each point of their picture: all that a footprint asks of it. The picture itself is
 * 32 times as large, and a phone lets it go once it is sent (oneCopy.ts). */
export function pavedMask({image,format}:T.DataTexture) {
  const {width,height}=image, data=image.data as Uint8Array, step=format===T.RGFormat ? 2 : 4;
  const bits=new Uint8Array(Math.ceil(width*height/8));
  for(let j=0,k=1;j<width*height;j++,k+=step) if(data[k]>24) bits[j>>3]|=1<<(j&7);
  return {width,height,at:(j:number)=>(bits[j>>3]>>(j&7)&1)===1};
}

/** Sample the height actually drawn by ground.ts: bilinear grid subdivided
 * until its twist is small, then split along the b–d diagonal. */
class SnowBed {
  private readonly probe=box3(0,0,0,0,0,0);
  private readonly field:PhysicsWorld;
  readonly raked:boolean;
  private readonly candidates:Solid[]=[];
  private readonly decks:Set<Solid>;
  private readonly support={y:0,solid:null as Solid|null};
  private readonly water:Partial<WaterHit>={};
  private readonly paved?:ReturnType<typeof pavedMask>;
  constructor(private readonly level:Level,paths:T.DataTexture|undefined,
    cover:readonly Box3[], bare:readonly Box3[],private readonly seasons?:GardenSeasons,private readonly garden?:GardenArt) {
    const line=level.backdrop.snow!.line;
    if(paths) this.paved=pavedMask(paths);
    this.raked=!!garden && level.solids.some(s=>s.tag==='garden-set-rock');
    // Index the drawn eaves alongside the snowy solids in this private grid.
    // Never scan several thousand roof strips per footfall or add them to play.
    const solids=level.solids.filter(s=>s.box.max.y>=line);
    const cedar=lanternDecks(level.solids);
    this.decks=new Set(solids.filter(s=>s.tag==='broken-bridge' || s.tag==='bridge-span' || s.tag==='lake-bridge' ||
      (s.tag==='bridge' && !cedar.has(s)) || (s.material==='stone' && (s.tag==='temple-step' || s.tag==='walk-stair'))));
    const mask=(box:Box3,tag:'snow-shelter'|'snow-finish')=>{
      if(box.max.y>=line) solids.push({id:-1-solids.length,box,material:'wood',tag});
    };
    for(const box of cover) mask(box,'snow-shelter');
    for(const box of bare) mask(box,'snow-finish');
    for(const d of level.drawn??[]) mask(d.box,d.kind==='roof'?'snow-shelter':'snow-finish');
    this.field=new PhysicsWorld({...level,solids});
  }

  height(x:number,z:number) {
    const {originX,originZ,cellSize,cols,rows,heights,paint}=this.level.terrain;
    const u=(x-originX)/cellSize, v=(z-originZ)/cellSize;
    if(u<0 || v<0 || u>=cols-1 || v>=rows-1) return NaN;
    const i=Math.floor(u)+Math.floor(v)*cols;
    const surface=paint?.[Math.round(u)+Math.round(v)*cols];
    if(surface===2 || surface===3 || surface===5) return NaN;
    if(this.paved) {
      const {width,height}=this.paved;
      const j=Math.floor(u*width/(cols-1))+width*Math.floor(v*height/(rows-1));
      if(this.paved.at(j)) return NaN;
    }
    const twist=heights[i]-heights[i+1]-heights[i+cols]+heights[i+cols+1];
    let n=1;
    while(Math.abs(twist)>4*.049*n*n) n*=2;
    const a=u*n%1,b=v*n%1;
    return this.field.terrain.height(x,z)-twist*Math.min(a*b,(1-a)*(1-b))/(n*n);
  }

  deckAt({x,y,z}:Vec3) {
    if(!this.decks.size || snowAt(this.level,y)<.45) return;
    const {solid}=this.field.groundHeight(x,z,y+.035,this.support);
    if(solid && this.decks.has(solid) && Math.abs(solid.box.max.y-y)<=.035) return solid;
  }

  gravel(x:number,z:number,r:number) {
    return this.raked && this.garden!.winterGravel().contains(x,z,r+.15,true);
  }

  /** Point contact or a full brush which must fit on a single surface. */
  snowOnSurface(x:number,y:number,z:number,r=0,deck?:Solid,sand=false) {
    if(!Number.isFinite(y) || (!sand && snowAt(this.level,y)*(this.garden?.gardenWeight(this.seasons,x,z,3)??1)<.45)) return false;
    const {min,max}=this.probe, pad=Math.max(r,.001);
    min.x=x-pad; min.y=y-.035; min.z=z-pad;
    max.x=x+pad; max.y=Infinity; max.z=z+pad;
    let cap=false;
    // Only the counted prefix belongs to this contact; a previous one may have hit more solids.
    const count=this.field.queryInto(this.probe,this.candidates);
    for(let i=0;i<count;i++) {
      const s=this.candidates[i], b=s.box;
      if(s.tag==='snow-finish') {
        if(b.min.y<=y+.22) return false;
      } else if(s.tag==='snow-shelter') {
        if(b.max.y>y+.035) return false;
      } else {
        // Keep the whole print on one deck, away from its broken edge and
        // any post or covering roof. Terrain prints still reject all solids.
        if(b.max.y>y+.035 || (r && s!==deck)) return false;
        if(deck && (min.x<b.min.x || max.x>b.max.x || min.z<b.min.z || max.z>b.max.z)) return false;
        if((s.material==='wood' && !this.decks.has(s)) || s.material==='bamboo' || s.material==='vine') return false;
        cap=true;
      }
    }
    if(cap || deck) return cap;
    // Powder between the teeth is too thin to hold footprints. The exposed
    // stone crowns above it and airborne flakes still use ordinary snow.
    if(!sand && this.raked && this.garden!.gravelAt(x,z,r+.15)) return false;
    // A stamp already used height() for its centre; the blade supplies an
    // independent physics height, which may differ by a terrain subdivision.
    return !this.field.waterAt(x,z,this.water) && (r>0 || Math.abs(this.height(x,z)-y)<.08);
  }

  supports(v:CharacterView,x:number,y:number,z:number,r:number,sand:boolean) {
    // A toe can reach past a plank or rock while the owner stands on it.
    return Math.abs(y-v.pos.y)<=.45 && Math.abs(this.field.terrainHeight(v.pos.x,v.pos.z)-v.pos.y)<=.31 &&
      this.snowOnSurface(x,y,z,r,undefined,sand);
  }
}

function shown(v:CharacterView) {
  return (v.presence??1)>=1 && !v.phased && !v.shadow && !v.untargetable && (!v.snowAssassin || v.awareness==='alert');
}

/** One fixed ring shared by all nearby feet. Time lives in uniforms so resting
 * prints never have to be uploaded again just to fill with snow. The buffers
 * hold only prints that still show, packed in ring order: overlapping washes
 * blend in that order, so dropping a spent one never changes the picture. */
export class SnowTracks {
  readonly mesh=trackMesh();
  private readonly bed:SnowBed;
  private readonly attrs=[this.attribute('origin',4),this.attribute('axes',4),this.attribute('pressure',4),this.attribute('hiddenAt',1)];
  private readonly ring=new Float32Array(CAP*STRIDE);
  private readonly state=new Uint8Array(CAP); // ring slot: 0 spent, 1 packed, 2 changed since it was packed
  private readonly packed=new Int16Array(CAP).fill(-1); // instance → ring slot
  private readonly whites=new Map<number,number>(); // ring slot → maker, only until hidden or spent
  private readonly visible=new Set<number>();
  private readonly drag=new Map<number,{x:number;z:number;seen:boolean;tip?:number}>();
  private gravelReset=0;
  private next=0;
  private last=Infinity; // the newest mark's time; Infinity = none since the ring was emptied
  constructor(level:Level,private readonly scene:T.Scene,paths?:T.DataTexture,private readonly yard?:T.MeshBasicMaterial,
    cover:readonly Box3[]=[],bare:readonly Box3[]=[],seasons?:GardenSeasons,garden?:GardenArt) {
    this.bed=new SnowBed(level,paths,cover,bare,seasons,garden);
    const {x,z}=level.backdrop.sunDir;
    this.mesh.material.uniforms.sun.value.set(x,z);
    if(this.bed.raked) this.mesh.material.defines.RAKED_GRAVEL=1;
  }

  snowOnSurface(x:number,y:number,z:number) { return this.bed.snowOnSurface(x,y,z); }

  private attribute(name:string,size:number) {
    const attr=new T.InstancedBufferAttribute(new Float32Array(CAP*size),size).setUsage(T.DynamicDrawUsage);
    this.mesh.geometry.setAttribute(name,attr);
    return attr;
  }

  private mark(v:CharacterView,time:number,x:number,z:number,yaw:number,side:number,depth:number,scale:number,smear=false) {
    const deck=this.bed.deckAt(v.pos), y=deck ? deck.box.max.y : this.bed.height(x,z);
    const w=(smear ? .385 : .162)*scale, h=(smear ? .34 : .251)*scale, r=Math.hypot(w,h);
    const sand=!deck && this.bed.gravel(x,z,r);
    if(deck ? !this.bed.snowOnSurface(x,y,z,r,deck) : !this.bed.supports(v,x,y,z,r,sand)) return;
    const dx=deck ? 0 : (this.bed.height(x+w,z)-this.bed.height(x-w,z))/(2*w);
    const dz=deck ? 0 : (this.bed.height(x,z+h)-this.bed.height(x,z-h))/(2*h);
    if(!(dx*dx+dz*dz<.45)) return;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    // Skip sharp crests rather than letting the far corner hang in the air.
    if(!deck) for(let sign=-1;sign<=1;sign+=2) for(let end=-1;end<=1;end+=2) {
      const a=sign*w*c+end*h*s,b=end*h*c-sign*w*s;
      if(!(Math.abs(this.bed.height(x+a,z+b)-y-dx*a-dz*b)<.023)) return;
    }
    const i=this.next;
    // Forms.solid lays 6 cm planks centred on the bridge collision plane.
    this.ring.set([x,deck?.tag==='bridge' ? y+.03 : y,z,time, w*c,-w*s,h*s,h*c, dx,dz,side*depth,+smear+(sand ? 2 : 0), 1e20],i*STRIDE);
    this.state[i]=2;
    if(v.snowAssassin) this.whites.set(i,v.id); else this.whites.delete(i);
    this.next=(i+1)%CAP;
    this.last=time;
    return i;
  }

  /** Drop the prints whose alpha has reached zero for good and close the gaps.
   * Compare in float32, as the shader does. Nothing is sent unless a print moved. */
  private pack(time:number,elapsed:number) {
    const {ring,state,packed}=this, clock=Math.fround(time), now=Math.fround(elapsed);
    let n=0, from=CAP, to=0;
    for(let i=0;i<CAP;i++) {
      if(!state[i]) continue;
      const o=i*STRIDE;
      if(clock-ring[o+BORN]>=LIFE || now-ring[o+HIDDEN]>=HIDE) {
        state[i]=0; this.whites.delete(i);
        continue;
      }
      if(packed[n]!==i || state[i]===2) {
        let k=o;
        for(const {array,itemSize} of this.attrs) for(let j=0;j<itemSize;j++) array[n*itemSize+j]=ring[k++];
        packed[n]=i; state[i]=1;
        from=Math.min(from,n); to=n+1;
      }
      n++;
    }
    packed.fill(-1,n);
    if(to) for(const attr of this.attrs) {
      // One range, widened until it is sent: undrawn frames must not pile up records.
      const start=from*attr.itemSize, end=to*attr.itemSize, r=attr.updateRanges[0];
      if(r) { const e=Math.max(end,r.start+r.count); r.start=Math.min(start,r.start); r.count=e-r.start; }
      else attr.addUpdateRange(start,end-start);
      attr.needsUpdate=true;
    }
    this.mesh.geometry.instanceCount=n;
    this.mesh.visible=n>0;
  }

  private smear(v:CharacterView,time:number) {
    const {x,z}=v.pos;
    const prev=this.drag.get(v.id);
    const dx=prev ? x-prev.x : 0, dz=prev ? z-prev.z : 0;
    const d=Math.hypot(dx,dz);
    if(prev) prev.seen=true;
    if(prev && d<.17) return;
    // Fill short frame gaps along the movement, never across a teleport.
    const steps=d>2 ? 1 : Math.max(1,Math.ceil(d/.24));
    const yaw=d>.01 ? Math.atan2(dx,dz) : v.yaw;
    const t=v.motorAnimProgress??v.animProgress;
    const size=.6+.55*Math.sin(t*Math.PI);
    const tip=this.mark(v,time,x,z,yaw,1,.46*size,size,true);
    for(let j=1;j<steps;j++) this.mark(v,time,x-dx*j/steps,z-dz*j/steps,yaw,1,.46*size,size,true);
    if(prev) { prev.x=x; prev.z=z; prev.tip=tip; } else this.drag.set(v.id,{x,z,seen:true,tip});
  }

  update(eye:Vec3,time:number,dt:number,actors:readonly CharacterView[]=[]) {
    const u=this.mesh.material.uniforms;
    if(time<u.clock.value || time-this.last>=LIFE) {
      this.next=0; this.last=Infinity;
      this.state.fill(0);
      this.whites.clear(); this.drag.clear();
    }
    // Battle retreats and checkpoint respawns need not rewind the clock.
    // Erase only gravel, never the snow sharing this ring.
    const reset=this.scene.userData.gravelReset??0;
    if(reset!==this.gravelReset) {
      this.gravelReset=reset;
      // Free the slot and forget its maker, or a hiding white would revive it. pack() closes the gap.
      for(let i=0;i<CAP;i++) if(this.state[i] && this.ring[i*STRIDE+KIND]>=2) { this.state[i]=0; this.whites.delete(i); }
    }
    u.clock.value=time;
    u.elapsed.value+=dt;
    // The placeholder is opaque: it would cut every print out of the yard.
    u.yard.value=paintedMap(this.yard);
    u.hasYard.value=!!u.yard.value;
    const contacts:Contacts|undefined=this.scene.userData.snowContacts;
    this.visible.clear();
    for(const d of this.drag.values()) d.seen=false;
    for(const v of actors) {
      if(!shown(v)) continue;
      if(v.snowAssassin) this.visible.add(v.id);
      if(!v.grounded || v.hp<=0 || v.anim==='dead' || v.ninjaClass==='wisp' || v.anim==='levitate') continue;
      const p=v.pos;
      if((eye.x-p.x)**2+(eye.z-p.z)**2+(eye.y-p.y)**2>24*24) continue;
      const a=v.motorAnim??v.anim;
      if(a==='dodge' || a==='slide' || a==='slideAttack') {
        this.smear(v,time);
        continue;
      }
      const feet=contacts?.get(v.id);
      if(!feet) continue;
      const big=v.ninjaClass==='heavy' || v.ninjaClass==='berserker' || v.ninjaClass==='lieutenant' || v.boss==='banditKing';
      for(const f of feet) this.mark(v,time,f.x,f.z,f.yaw,f.side,(big ? 1.16 : a==='sprint' ? .99 : .9)*(f.landing ? 1.2 : 1),big ? 1.29 : 1);
    }
    for(const [id,d] of this.drag) if(!d.seen) {
      // Cap only the last supported snow stamp. The ring may already have
      // reused the slot, or the motion may have stopped on bare ground.
      if(d.tip!==undefined) {
        const i=d.tip, o=i*STRIDE;
        if(this.state[i] && this.ring[o+KIND]===1 && this.ring[o]===Math.fround(d.x) && this.ring[o+2]===Math.fround(d.z)) {
          this.ring[o+KIND]=-1;
          this.state[i]=2;
        }
      }
      this.drag.delete(id);
    }
    for(const [i,id] of this.whites) if(!this.visible.has(id)) {
      this.ring[i*STRIDE+HIDDEN]=u.elapsed.value;
      this.state[i]=2;
      this.whites.delete(i);
    }
    this.pack(time,u.elapsed.value);
  }
}
