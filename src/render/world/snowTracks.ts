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

/** A two-cell wash: a sole (mirrored for the other foot), and brushed snow
 * dragged under a shoulder or thigh. R = hollow, G = lip, B = fresh pressure. */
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
    bytes[q+3]=255;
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
    uniforms:{clock:{value:0},elapsed:{value:0},brush:{value:brush()},yard:{value:null},hasYard:{value:false}},
    vertexShader:`
      attribute vec4 origin, axes, pressure;
      attribute float hiddenAt;
      uniform float clock, elapsed;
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
        float alpha=abs(pressure.z)*(1.-smoothstep(0.,${LIFE}.,age));
        alpha*=1.-smoothstep(0.,.5,elapsed-hiddenAt);
        alpha*=1.-smoothstep(14.,24.,distance(p,cameraPosition));
        float smear=pressure.w;
        #ifdef RAKED_GRAVEL
          // One instanced ring: 0/1 sole/drag in snow, 2/3 in gravel.
          sand=step(2.,smear);
          smear-=2.*sand;
        #endif
        stamp=vec4((q.x*sign(pressure.z)+1.)*.25+.5*smear,q.y*.5+.5,alpha,1.-smoothstep(1.,6.,age));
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
        vec3 ink=texture2D(brush,stamp.xy).rgb;
        if(hasYard && all(lessThan(abs(yardUV-.5),vec2(.5)))) {
          vec2 uv=yardUV*vec2(.75,.9375);
          if(texture2D(yard,vec2(uv.x,1.-uv.y)).a>=.42) discard;
        }
        float hollow=ink.r+.25*ink.b*stamp.w;
        float lip=ink.g*(.82+.74*stamp.w);
        vec3 color=mix(vec3(.028,.05,.09),vec3(1.,.995,.948),lip/(.001+lip+hollow));
        #ifdef RAKED_GRAVEL
          if(sand>.5) {
            // Packed grit in the hollow, displaced pale stones on the lip.
            hollow*=1.36;
            color=mix(vec3(.079,.054,.035),vec3(.96,.82,.61),lip/(.001+lip+hollow));
          }
        #endif
        gl_FragColor=vec4(color,min(.94,stamp.z*(hollow+lip)));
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
  constructor(private readonly level:Level,private readonly paths:T.DataTexture|undefined,
    cover:readonly Box3[], bare:readonly Box3[],private readonly seasons?:GardenSeasons,private readonly garden?:GardenArt) {
    const line=level.backdrop.snow!.line;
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
    if(this.paths) {
      const {data,width,height}=this.paths.image;
      const j=Math.floor(u*width/(cols-1))+width*Math.floor(v*height/(rows-1));
      if(data && data[j*(this.paths.format===T.RGFormat ? 2 : 4)+1]>24) return NaN;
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
  private readonly drag=new Map<number,{x:number;z:number;seen:boolean}>();
  private gravelReset=0;
  private next=0;
  private last=Infinity; // the newest mark's time; Infinity = none since the ring was emptied
  constructor(level:Level,private readonly scene:T.Scene,paths?:T.DataTexture,private readonly yard?:T.MeshBasicMaterial,
    cover:readonly Box3[]=[],bare:readonly Box3[]=[],seasons?:GardenSeasons,garden?:GardenArt) {
    this.bed=new SnowBed(level,paths,cover,bare,seasons,garden);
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
    for(let j=0;j<steps;j++) this.mark(v,time,x-dx*j/steps,z-dz*j/steps,yaw,1,.46*size,size,true);
    if(prev) { prev.x=x; prev.z=z; } else this.drag.set(v.id,{x,z,seen:true});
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
    for(const [id,d] of this.drag) if(!d.seen) this.drag.delete(id);
    for(const [i,id] of this.whites) if(!this.visible.has(id)) {
      this.ring[i*STRIDE+HIDDEN]=u.elapsed.value;
      this.state[i]=2;
      this.whites.delete(i);
    }
    this.pack(time,u.elapsed.value);
  }
}
