import {Daylight} from './daylight';
import {Emitters} from './bloom';
import {groundField} from './field';
import {bakeBanks} from './probes';
import {caneShade} from './caneShade';
import {canopy} from './canopy';
import * as T from 'three';
import type { Level,CharacterView } from '../../core/contract';

export function settings(q:URLSearchParams, phone=false) {
  // A shared desktop link must not lift a touch-first device above grading.
  const tier=phone?'low':q.get('tier') ?? 'high';
  const allowed=q.get('fx')?.split(',');
  const has=(name:string)=>q.get('look')!=='today' && (tier!=='low'||name==='grade') &&
    (!allowed || allowed.includes(name));
  return {env:has('env'),pbr:has('pbr'),grade:has('grade'),ssao:has('ssao'),contact:has('contact'),fog:has('fog'),shafts:has('shafts'),lights:has('lights'),medium:tier==='medium',
    probes:tier==='high'&&has('probes'),ssr:tier==='high'&&has('ssr'),sss:tier==='high'&&has('sss'),
    taa:tier==='high'&&has('taa'),bloom:tier==='high'&&has('bloom')};
}

async function unpackSurfaces(blob:Blob,size:number,signal:AbortSignal) {
  signal.throwIfAborted();
  const worker=new Worker(new URL('./surface.worker.ts',import.meta.url),{type:'module'});
  let abort:()=>void;
  try{
    return await new Promise<ArrayBuffer>((resolve,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort);
      worker.onerror=worker.onmessageerror=()=>reject(Error('Surface worker failed'));
      worker.onmessage=({data})=>{
        if(data instanceof ArrayBuffer && data.byteLength===size) resolve(data);
        else reject(Error('Invalid surface atlas'));
      };
      worker.postMessage(blob);
    });
  }finally{
    signal.removeEventListener('abort',abort!);
    worker.terminate();
  }
}

async function bytes(name:string,size:number,signal:AbortSignal) {
  const base=import.meta.env.BASE_URL;
  const root=base==='./'?new URL(/* @vite-ignore */ '../look/',import.meta.url).href:base+'look/';
  const response=await fetch(root+name+'.bin',{signal});
  if(!response.ok || !response.body) throw Error('Missing look asset '+name);
  if(name==='surfaces') return unpackSurfaces(await response.blob(),size,signal);
  const reader=response.body.pipeThrough(new DecompressionStream('gzip'),{signal}).getReader();
  const data=new Uint8Array(size);
  let offset=0;
  while(true){
    const {done,value}=await reader.read();
    if(done) break;
    if(offset+value.length>size) throw Error('Oversized '+name);
    data.set(value,offset); offset+=value.length;
  }
  if(offset!==size) throw Error('Truncated '+name);
  return data.buffer;
}

export class Look {
  readonly enabled={value:true};
  epoch=0;
  removePreview?:()=>void;
  sky?:T.DataArrayTexture;
  maps?:T.DataArrayTexture;
  lut?:T.Data3DTexture;
  mood=new T.Vector3();
  sun=new T.Vector3();
  // Ground contacts and character inks retain the original baked key. Share
  // one live vector for the disc, cloud glare, shadow map and its receivers.
  readonly skyKey=new T.Vector3();
  aimSky(eye:T.Vector3){
    const w=this.daylight.track(eye);
    const key=this.skyKey.copy(this.sun);
    if(this.enabled.value && w.y+w.z>0) {
      // Keep the same bearing down the valley, moving from 73° to 12°.
      key.y+=w.y*(3.27-key.y)+w.z*(.21-key.y);
      key.normalize();
    }
  }
  readonly strength:{value:number};
  readonly emitters?:Emitters;
  constructor(readonly fx:ReturnType<typeof settings>,very=true) {
    this.strength={value:very?5:3};
    if(fx.bloom) this.emitters=new Emitters();
  }
  canopy?:ReturnType<typeof canopy>;
  lightForest(renderer:T.WebGLRenderer,stems:Parameters<typeof canopy>[0],roots?:Float32Array){
    if(!this.fx.shafts) return;
    this.canopy?.floor.dispose();
    this.canopy?.holes.dispose();
    this.canopy=canopy(stems,roots,this.sun);
    if(this.canopy){
      renderer.initTexture(this.canopy.floor);
      renderer.initTexture(this.canopy.holes);
    }
  }
  daylight!:Daylight;
  private level!:Level;
  bodies(actors?:readonly CharacterView[]){
    if(!this.fx.contact) return;
    let count=0;
    if(actors) for(const a of actors){
      if(!a.grounded || (a.presence??1)<=0 || a.hp<=0) continue;
      if(a.kind!=='player' && this.light && (this.light.target.position.x-a.pos.x)**2+(this.light.target.position.z-a.pos.z)**2>196) continue;
      this.feet[count++].set(a.pos.x,a.pos.y,a.pos.z,a.presence??1);
      if(count===4) break;
    }
    while(count<4) this.feet[count++].w=0;
  }
  field?:T.DataTexture;
  banks?:ReturnType<typeof bakeBanks>;
  grove?:ReturnType<typeof caneShade>;
  plant(renderer:T.WebGLRenderer,roots:Float32Array){
    if(!this.fx.shafts) return;
    this.grove?.texture.dispose();
    this.grove=caneShade(roots,this.sun);
    if(this.grove) renderer.initTexture(this.grove.texture);
  }
  bounds=new T.Vector4();
  feet=Array.from({length:4},()=>new T.Vector4(0,0,0,0));
  light?:T.DirectionalLight;
  grave={value:0};
  async load(renderer:T.WebGLRenderer,signal:AbortSignal,level:Level|Promise<Level>) {
    const [sky,maps,lut]=await Promise.all([this.fx.env && bytes('sky',64*32*12*8,signal),this.fx.pbr && bytes('surfaces',512*512*8*4,signal),this.fx.grade && bytes('grade',32**3*16,signal)]);
    this.level=await level;
    this.daylight=new Daylight(this.level);
    signal.throwIfAborted();
    this.sun.copy(this.level.backdrop.sunDir).normalize();
    this.skyKey.copy(this.sun);
    if(this.fx.probes||this.fx.ssr){
      this.banks=bakeBanks(this.level,this.fx.probes);
      if(this.banks){
        renderer.initTexture(this.banks.shore);
        if(this.banks.atlas) renderer.initTexture(this.banks.atlas);
      }
    }
    if((this.fx.lights||this.fx.contact||this.fx.pbr||this.fx.bloom)&&this.level.terrain) this.field=groundField(this.level,this.sun,this.bounds);
    if(sky){
      this.sky=new T.DataArrayTexture(new Uint16Array(sky),64,32,12);
      this.sky.type=T.HalfFloatType;
      this.sky.wrapS=T.RepeatWrapping;
    }
    if(maps){
      this.maps=new T.DataArrayTexture(new Uint8Array(maps),512,512,8);
      this.maps.wrapS=this.maps.wrapT=T.RepeatWrapping;
      this.maps.generateMipmaps=true;
    }
    if(lut) this.lut=new T.Data3DTexture(new Uint8Array(lut),32,32,128);
    for(const tex of [this.sky,this.maps,this.lut,this.field]) if(tex){
      tex.minFilter=tex.generateMipmaps?T.LinearMipmapLinearFilter:T.LinearFilter;
      tex.magFilter=T.LinearFilter;
      tex.needsUpdate=true;
      renderer.initTexture(tex);
    }
  }
  // Both valley layouts progress north. Blend across long approaches,
  // using the actual snow band rather than latitude for the last transition.
  track({x,y,z}:T.Vector3){
    const {forts}=this.level;
    const middle=forts.find(f=>f.id===2)?.courtyard;
    const court=forts.find(f=>f.id===3)?.courtyard;
    this.grave.value=court?1-T.MathUtils.smoothstep(Math.hypot(x-(court.max.x+court.min.x)/2,z-(court.max.z+court.min.z)/2),20,60):0;
    const winter=this.daylight.winterAt(y);
    const boundary=this.daylight.autumn;
    if(winter>0) this.mood.set(1,3,winter);
    else if(z>boundary) this.mood.set(0,1,this.daylight.autumnAt(z));
    else this.mood.set(middle?2:0,0,T.MathUtils.smoothstep(z,boundary-150,boundary-65));
  }
  dispose(){
    this.removePreview?.();this.removePreview=undefined;if(look===this) look=undefined;
    this.canopy?.floor.dispose();this.canopy?.holes.dispose();
    this.banks?.shore.dispose();this.banks?.atlas?.dispose();
    this.grove?.texture.dispose();this.field?.dispose();this.sky?.dispose();this.maps?.dispose();this.lut?.dispose();
  }
}

// One stage per document, including the independent comparison panes.
export let look:Look|undefined;
export async function prepareLook(renderer:T.WebGLRenderer,level:Level|Promise<Level>,phone=matchMedia('(pointer: coarse)').matches){
  look?.dispose();
  const q=new URLSearchParams(location.search);
  const fx=settings(q,phone);
  if(!(fx.env||fx.pbr||fx.grade||fx.ssao||fx.contact||fx.fog||fx.shafts||fx.lights||fx.probes||fx.ssr||fx.sss||fx.taa||fx.bloom)) return;
  const next=new Look(fx,q.get('strength')!=='strong');
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    await Promise.race([next.load(renderer,controller.signal,level),new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Look load timed out')),12000);
    })]);
    look=next;
  }catch(error){
    controller.abort();
    next.dispose();
    console.warn('AAA assets unavailable, using today rendering',error);
  }finally{clearTimeout(timer);}
}

// Install only after warm-up so even a key held during boot can't skip a draw.
export function installLookPreview(){
  const current=look;
  if(!current || current.removePreview || !location.pathname.endsWith('/game.html')) return;
  const label=document.createElement('div');
  label.style.cssText='position:fixed;right:1rem;bottom:1rem;padding:.35em .7em;font:13px Georgia,serif;color:#fffaf4;background:#25272bd9;pointer-events:none;z-index:20';
  label.hidden=true;
  document.body.append(label);
  let timer:ReturnType<typeof setTimeout>|undefined;
  const setLook=(mode?:'aaa'|'today')=>{
    current.epoch++;
    current.enabled.value=mode===undefined?!current.enabled.value:mode==='aaa';
  };
  const api=window as Window & {setLook?:typeof setLook};
  api.setLook=setLook;
  const key=(e:KeyboardEvent)=>{
    if(e.code!=='KeyT'||e.repeat||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.defaultPrevented) return;
    const target=e.target as HTMLElement|null;
    if(target?.isContentEditable || target?.closest?.('input,textarea,select,[role="textbox"]')) return;
    setLook();
    label.textContent=current.enabled.value?'New · T':'Today · T';
    label.hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>{label.hidden=true;},1050);
  };
  window.addEventListener('keydown',key);
  current.removePreview=()=>{
    clearTimeout(timer);
    label.remove();
    window.removeEventListener('keydown',key);
    if(api.setLook===setLook) delete api.setLook;
  };
}
