import * as T from 'three';
import {it,expect,vi,afterEach} from 'vitest';
import {groundField} from './field';
import {look,prepareLook,settings,installLookPreview} from './state';
import {InkPost} from '../ink/post';
import {common} from '../characters/paint';
import {washMaterial,snowLip} from '../world/pigment';
import {lamplight} from '../world/firstBridge';
import {reserveSurface} from './powder';
import {lightHem,lightWash} from './wash';
import {Scarf} from '../characters/scarf';
import type {Level} from '../../core/contract';

vi.mock('../ink/brush',()=>({pigment:()=>()=>0,paperGrain:()=>({width:1,height:1})}));
const level={backdrop:{sunDir:{x:0,y:1,z:0}},forts:[]} as unknown as Level;
const winter={...level.backdrop,snow:{line:47,full:61}};
const renderer={initTexture:vi.fn()} as unknown as T.WebGLRenderer;
function setup(search:string){
  vi.stubGlobal('location',{search,pathname:'/game.html'});
  vi.stubGlobal('window',{});
  vi.stubGlobal('matchMedia',()=>({matches:false}));
  vi.stubGlobal('navigator',{userAgent:'desktop'});
}
afterEach(()=>{look?.dispose();vi.unstubAllGlobals();vi.restoreAllMocks();vi.useRealTimers();});

it('today overrides explicit opt-ins and keeps the original programs and targets',async()=>{
  setup('?look=today&tier=high&fx=env,pbr,grade,ssao,contact');
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
  await prepareLook(renderer,level);
  installLookPreview();
  expect(window).not.toHaveProperty('setLook');
  expect(fetch).not.toHaveBeenCalled();
  expect(look).toBeUndefined();
  const terrain=washMaterial(new T.Texture(),winter,true);
  expect(terrain.fragmentShader).not.toContain('powderCover');
  expect(terrain.uniforms).not.toHaveProperty('newLook');
  terrain.dispose();
  const s={uniforms:{},fragmentShader:'original',vertexShader:''};
  lightWash(s,'world');
  lightWash(s,'forest');
  expect(s).toEqual({uniforms:{},fragmentShader:'original',vertexShader:''});
  const post=new InkPost();
  expect(post.warmExtras()).toHaveLength(1);
  expect(post['quad'].material.uniforms).not.toHaveProperty('poolMap');
  expect(post['quad'].material.uniforms).not.toHaveProperty('film');
  post.dispose();
});

it.each(['?look=today','?tier=medium&fx=sss','?tier=high&fx=sss'])('keeps transmission on the player hem only: %s',async mode=>{
  setup(mode);
  await prepareLook(renderer,level);
  const enabled=mode.includes('tier=high');
  for(const [hero,cape] of [[true,false],[false,false],[false,true]]){
    const scarf=new Scarf({} as ConstructorParameters<typeof Scarf>[0],hero,false,cape);
    const mat=scarf.mesh.material,original=mat.fragmentShader;
    lightHem(mat,hero);
    if(!enabled || cape) expect(mat.fragmentShader).toBe(original);
    else {
      expect(mat.uniforms.hemLight).toBe(look!.enabled);
      expect(mat.uniforms.playerHem.value).toBe(hero);
      expect(mat.fragmentShader).toContain('playerHem && hemLight && st.y>.77 && inkPass');
      expect(mat.fragmentShader).toContain('finishInk(silk+.082*step(.87,st.y)');
    }
    scarf.dispose();
  }
});

it('limits coarse devices and honors allow lists',()=>{
  const read=(s:string)=>settings(new URLSearchParams(s),true);
  expect(read('')).toMatchObject({env:false,pbr:false,grade:true,ssao:false,contact:false});
  expect(read('tier=high&fx=none')).toMatchObject({env:false,pbr:false,grade:false,ssao:false,contact:false});
  for(const q of ['look=aaa&tier=high','tier=medium','tier=high&fx=bloom,taa,grade,ssr'])
    expect(Object.keys(read(q)).filter(k=>read(q)[k as keyof ReturnType<typeof settings>])).toEqual(['grade']);
  expect(read('look=today&tier=high').grade).toBe(false);
  expect(settings(new URLSearchParams('tier=medium&fx=ssao,env'))).toMatchObject({env:true,pbr:false,grade:false,ssao:true,contact:false,medium:true});
});

const reach:Level={...level,decor:[],
  terrain:{originX:0,originZ:0,cellSize:1,cols:32,rows:32,heights:new Array(1024).fill(-1)},
  solids:[{id:1,material:'stone',box:{min:{x:21,y:0,z:2},max:{x:24,y:6,z:30}}}],
  rivers:[{points:[{x:16,y:0},{x:16,y:31}],widths:[8,8],surfaceY:[0,0],flow:1}]};

it.each(['look=today','tier=medium','tier=low','tier=high&fx=none'])('skips bank resources for %s',async mode=>{
  setup('?'+mode+'&fx=probes,ssr,sss');
  const initTexture=vi.fn();
  await prepareLook({initTexture} as unknown as T.WebGLRenderer,reach);
  expect(look).toBeUndefined();
  expect(initTexture).not.toHaveBeenCalled();
  const post=new InkPost();
  expect(post['quad'].material.fragmentShader).not.toContain('wetInk');
  post.dispose();
});

it.each(['probes','ssr','sss'])('isolates %s on high',async fx=>{
  setup('?tier=high&fx='+fx);
  const initTexture=vi.fn();
  await prepareLook({initTexture} as unknown as T.WebGLRenderer,reach);
  const post=new InkPost(),code=post['quad'].material.fragmentShader;
  expect(code.includes('vec4 nearbyView')).toBe(fx==='probes');
  expect(code.includes('vec4 reflectedHit')).toBe(fx==='ssr');
  expect(initTexture).toHaveBeenCalledTimes(fx==='probes'?2:fx==='ssr'?1:0);
  const leaf={uniforms:{},vertexShader:'',fragmentShader:'#include <opaque_fragment>'};
  lightWash(leaf,'forest');
  expect(leaf.fragmentShader.includes('float transmitted=throughWash')).toBe(fx==='sss');
  for(const kind of ['forest','cast','world'] as const){
    const thick={uniforms:{},vertexShader:'',fragmentShader:'#include <opaque_fragment>'};
    lightWash(thick,kind,true);
    expect(thick.fragmentShader).not.toContain('float throughWash');
  }
  const mist=new T.ShaderMaterial({fragmentShader:'#include <fog_pars_fragment>'});
  reserveSurface(mist,'fall');
  expect(mist.fragmentShader).toContain('\n#include <fog_pars_fragment>');
  mist.dispose();
  const field=new T.Texture(),ice=washMaterial(field,winter,true);
  expect(ice.fragmentShader.includes('249./255.')).toBe(fx!=='sss');
  expect(ice.fragmentShader.includes('max(track.r,track.g)<.08')).toBe(fx!=='sss');
  ice.dispose();field.dispose();post.dispose();
});

it('treats painted garden ice as a weak receiver even without a river',async()=>{
  setup('?fx=probes');
  const paint=new Array(1024).fill(0);
  paint[16*32+16]=5;
  await prepareLook({initTexture:vi.fn()} as unknown as T.WebGLRenderer,
    {...reach,rivers:[],terrain:{...reach.terrain,paint}});
  const data=look!.banks!.shore.image.data!;
  expect(data.some((v,i)=>i%4===2 && v===95)).toBe(true);
  expect(data.some((v,i)=>i%4===2 && v===255)).toBe(false);
});

it('warms one static bank atlas and shoreline and keeps them through resize and T',async()=>{
  setup('?tier=high&fx=probes,ssr,sss');
  const events=new EventTarget(),initTexture=vi.fn();
  vi.stubGlobal('window',events);
  vi.stubGlobal('document',{createElement:()=>({style:{},remove:vi.fn()}),body:{append:vi.fn()}});
  await prepareLook({initTexture} as unknown as T.WebGLRenderer,reach);
  const {shore,atlas}=look!.banks!;
  expect(initTexture).toHaveBeenCalledWith(shore);
  expect(initTexture).toHaveBeenCalledWith(atlas);
  const pixels=atlas!.image.data!;
  expect(pixels.some((r,i)=>i%4===0 && r===0x37)).toBe(true);
  expect(pixels.some((r,i)=>i%4===0 && r===0xb5)).toBe(true);
  expect(shore.image.data![2]).toBe(0);
  const release=[vi.spyOn(shore,'dispose'),vi.spyOn(atlas!,'dispose')];
  const post=new InkPost(),quad=post['quad'].material,version=quad.version;
  expect(post.warmExtras()).toHaveLength(1);
  expect(quad.fragmentShader).toContain('damp=atWaterline(z,code==250.)');
  expect(quad.fragmentShader).toContain('color=wetInk(color,z,riverHit,stroke,damp)');
  const river=new T.ShaderMaterial({fragmentShader:'#include <fog_fragment>'});
  reserveSurface(river,'river');
  expect(river.fragmentShader).toContain('gl_FragColor.a=250./255.');
  expect(river.uniforms.newLook).toBe(quad.uniforms.newLook);
  installLookPreview();
  for(const enabled of [false,true]){
    events.dispatchEvent(Object.assign(new Event('keydown'),{code:'KeyT'}));
    expect(quad.uniforms.newLook.value).toBe(enabled);
    post.setSize(enabled?1281:805,721,1);
    expect(quad.uniforms.shoreMap.value).toBe(shore);
    expect(quad.uniforms.bankViews.value).toBe(atlas);
    expect(quad.version).toBe(version);
  }
  expect(initTexture).toHaveBeenCalledTimes(2);
  river.dispose();post.dispose();
  for(const dispose of release) expect(dispose).toHaveBeenCalledOnce();
});

// Vitest runs without Web Workers or ImageBitmap. Decode the actual shipped
// monochrome tiles with the bake tool's image library, in the same layer order.
function surfaceWorker(){
  vi.stubGlobal('Worker',class {
    onmessage!:(e:{data:ArrayBuffer|null})=>void;
    terminate(){}
    async postMessage(blob:Blob){
      try{
        const {default:sharp}=await import('sharp');
        const {data,info}=await sharp(await blob.arrayBuffer()).extractChannel(0).raw().toBuffer({resolveWithObject:true});
        if(info.width!==2048 || info.height!==4096) throw Error('Invalid surface atlas');
        const out=new Uint8Array(data.length);
        for(let i=0;i<out.length;i++)out[i]=data[(i&~2047)+(i&3)*512+((i&2047)>>2)];
        this.onmessage({data:out.buffer});
      }catch{this.onmessage({data:null});}
    }
  });
}

it('loads shipped arrays and preserves vermilion through trilinear grading in all moods',async()=>{
  surfaceWorker();
  setup('');
  // Host scheduling of zlib worker threads must not decide this data test.
  // The deadline itself is exercised separately with a stalled fetch.
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  const fs=await import('node:'+'fs');
  vi.stubGlobal('fetch',async(path:string)=>new Response(fs.readFileSync('public'+path)));
  await prepareLook(renderer,level);
  expect(renderer.initTexture).toHaveBeenCalledTimes(3);
  expect(look!.maps!.image.data!.length).toBe(512*512*8*4);
  expect(look!.sky!.image.data!.length).toBe(64*32*12*4);
  const table=look!.lut!.image.data!;
  const red=new T.Color('#d11a14').toArray().map(v=>31*Math.sqrt(v));
  for(let m=0;m<4;m++){
    const rgb=[0,0,0];
    for(let i=0;i<8;i++){
      let w=1,index=m*32**3;
      red.forEach((v,j)=>{
        const bit=(i>>j)&1;
        w*=1-Math.abs(v-Math.floor(v)-bit);
        index+=(Math.floor(v)+bit)*32**j;
      });
      for(let c=0;c<3;c++) rgb[c]+=w*table[index*4+c]/255;
    }
    const out=new T.Color().fromArray(rgb.map(x=>x*x)).convertLinearToSRGB().toArray();
    out.forEach((v,c)=>expect(Math.abs(v*255-[209,26,20][c])).toBeLessThan(2));
  }
  const post=new InkPost();
  post.setSize(3840,2160,1);
  const extras=post.warmExtras();
  expect(extras).toHaveLength(5);
  const pool=extras[1].target!;
  const targets=[post['target'],post['ghost'],post['foreground'],post['resolved']!,pool,extras[2].target!,extras[3].target!,extras[4].target!];
  expect(targets.map(t=>t.width)).toEqual([1920,1920,1920,1920,960,320,160,1920]);
  const disposed=targets.map(t=>vi.spyOn(t,'dispose'));
  post.setSize(805,603,1);
  expect(pool.width).toBe(403);expect(pool.height).toBe(302);
  expect(targets.slice(0,3).every(t=>t.width===805&&t.height===603)).toBe(true);
  expect(post['quad'].material.uniforms.poolMap.value).toBe(pool.texture);
  expect(post['quad'].material.uniforms.film.value).toBe(look!.lut);
  disposed.forEach((spy,i)=>{if(i!==3) spy.mockClear();});
  post.dispose();
  disposed.forEach(spy=>expect(spy).toHaveBeenCalled());
});

it('keeps paper neutral and accent colour separate from exposure, mist and shaft light',async()=>{
  setup('?fx=env,grade,shafts,fog');
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  const fs=await import('node:'+'fs');
  vi.stubGlobal('fetch',async(path:string)=>new Response(fs.readFileSync('public'+path)));
  await prepareLook(renderer,level);
  const post=new InkPost();
  const composite=post['quad'].material.fragmentShader;
  expect(composite).toContain('dot(v*v,weights)');
  expect(composite).toContain('c+(c-l)*lift');
  expect(composite).toContain('color,protectSignal(base)');
  expect(composite).not.toContain('splitTone');
  expect(composite).toContain('color*=1.+1.38*max(0.,lightColumn)*(1.-smoothstep(.38,.84,peak))');
  expect(composite).toContain('neutral*(1.-line)');
  expect(composite).toContain('tone.b+=.009*(1.-accent)');
  const cane={uniforms:{},vertexShader:'',fragmentShader:'gl_FragColor=vec4(mix(col'};
  lightWash(cane,'canes');
  expect(cane.fragmentShader).toContain('max(.95,caneGain.g)');
  expect(cane.fragmentShader).toContain('vec3(.86,1.14,.81)');
  expect(cane.fragmentShader).toContain('dot(radial,washSun.xz)');
  expect(cane.fragmentShader).toContain('max(incidence,sideSun)');
  expect(cane.fragmentShader).toContain('2.65*lip*jointShade');
  const glass=washMaterial(new T.Texture(),winter);
  expect(glass.fragmentShader).toContain('abs(finish-5.)<.5 && tint.r>tint.g*1.5');
  expect(glass.fragmentShader).toContain('vec3(1.14,1.,.58)');
  expect(glass.fragmentShader).toContain('exposed*smoothstep(.01,.4,dot(N,washSun))');
  expect(glass.fragmentShader).toContain('mix(mix(.63,1.2,direct),1.,signalRed)');
  expect(glass.fragmentShader).toContain('washGain=max(washGain,vec3(.34))');
  expect(glass.fragmentShader).toContain('sunRim(N,normalize(cameraPosition-p))*exposed');
  expect(glass.fragmentShader).toContain('if(masonry && inkPass && gl_FragColor.a==1.) gl_FragColor.a=251./255.');
  expect(composite).toContain('code==251.) {mid.a=1.;keepPaper=true;}');
  const coat=new T.ShaderMaterial({fragmentShader:common});
  lightWash(coat,'cast');
  expect(coat.fragmentShader).toContain('grazing<.17');
  expect(coat.fragmentShader).toContain('gl_FragColor.a=252./255.');
  expect(composite).toContain('code==252.) {mid.a=1.;keepPaper=true;}');
  expect(coat.uniforms.lightStrength).toBe(look!.strength);
  coat.dispose();
  glass.dispose();
  const forest={uniforms:{},vertexShader:'',fragmentShader:'#include <opaque_fragment>'};
  lightWash(forest,'forest');
  expect(forest.fragmentShader).toContain('vec3(1.31),key');
  expect(forest.fragmentShader).toContain('grazingLight*backlight*smoothstep(-.04,.42,dot(surfaceNormal,washSun))');
  expect(forest.fragmentShader).toContain('outgoingLight=litDye(outgoingLight,leafGain)');
  expect(forest.fragmentShader).toContain('min(fill,headroom)');
  expect(forest.fragmentShader).toContain('max(leafGain,vec3(1.02))');
  const river=new T.ShaderMaterial({fragmentShader:'#include <fog_fragment>'});
  reserveSurface(river,'river');
  expect(river.fragmentShader).toContain('gl_FragColor.b-gl_FragColor.r');
  river.dispose();
  post.dispose();
});

it.each([{name:'',power:5},{name:'strong',power:3},{name:'very',power:5}])('shares canopy openings at strength $name',async({name,power})=>{
  setup('?look=aaa&fx=shafts'+(name?'&strength='+name:''));
  const gpu={initTexture:vi.fn()} as unknown as T.WebGLRenderer;
  await prepareLook(gpu,{...level,backdrop:{...level.backdrop,sunDir:{x:.12,y:.34,z:.93}}});
  const post=new InkPost();
  const box=new T.Box3(new T.Vector3(-.25,0,-.25),new T.Vector3(.25,9,.25));
  look!.lightForest(gpu,[{box,bamboo:true}],new Float32Array([60,54,60,.2]));
  const {floor,holes,cross,up,bounds}=look!.canopy!;
  expect(gpu.initTexture).toHaveBeenCalledTimes(2);
  expect(cross.dot(look!.sun)).toBeCloseTo(0);
  expect(up.dot(look!.sun)).toBeCloseTo(0);
  const {data,width,height}=floor.image;
  const sample=(x:number,z:number,c=0)=>data![2*(Math.round((z-bounds.y)*bounds.w*height)*width+Math.round((x-bounds.x)*bounds.z*width))+c];
  expect(sample(0,0)).toBe(255);
  expect(sample(60,60)).toBe(255);
  expect(sample(30,30)).toBe(0);
  expect(sample(-1,-7.75,1)).toBeGreaterThan(0);
  const draws=post.warmExtras();
  expect(draws).toHaveLength(2);
  const air=(draws[1].scene as T.Mesh<T.PlaneGeometry,T.ShaderMaterial>).material;
  expect(air.uniforms.lightStrength).toBe(post['quad'].material.uniforms.lightStrength);
  expect(air.uniforms.lightStrength.value).toBe(power);
  expect(air.fragmentShader).toContain('openingUV(worldRay)');
  expect(post['quad'].material.fragmentShader).toContain('openingUV(pos)');
  expect(post['quad'].material.fragmentShader).toContain('int count=first==0?9:cherry?5:6;');
  expect(post['quad'].material.fragmentShader).toContain('min(scatter,allowance)*transmission');
  const composite=post['quad'].material.fragmentShader;
  expect(composite).toContain('bool aerial=first==11 || i>=6;');
  expect(composite).toContain('if(aerial && depth<=t) continue;');
  expect(composite).toContain('beam*clearance*smoothstep(7.,11.,depth)');
  expect(composite).toContain('airLight=max(airLight,min(.72,airborne))');
  expect(composite).toContain('if(spray) emission*=smoothstep(.1,2.5,axial)');
  expect(composite).toContain('mix(vec3(1.),.22*stain,bark)');
  expect(air.fragmentShader).toContain('smoothstep(-.09,.21,rise)*mix(.54,1.,smoothstep(0.,.21,rise))');
  expect(air.fragmentShader).toContain('beam*=smoothstep(12.,20.,distance(point.xz');
  expect(air.fragmentShader).toContain('1.+.58*cane');
  expect(air.fragmentShader).toContain('shade*(1.-smoothstep(0.,.09,beam))+.085*beam');
  const release=[vi.spyOn(floor,'dispose'),vi.spyOn(holes,'dispose')];
  post.dispose();
  for(const dispose of release) expect(dispose).toHaveBeenCalledOnce();
});

it.each(['high','medium'])('projects rooted cane shade along sunlight and warms the existing %s pass',async tier=>{
  setup('?fx=shafts&tier='+tier);
  const gpu={initTexture:vi.fn()} as unknown as T.WebGLRenderer;
  await prepareLook(gpu,{...level,backdrop:{...level.backdrop,sunDir:{x:0,y:.4,z:1}}});
  const post=new InkPost();
  look!.plant(gpu,new Float32Array([10,50,600,.5,30,50,610,.25]));
  const {projection,texture}=look!.grove!;
  expect(gpu.initTexture).toHaveBeenCalledExactlyOnceWith(texture);
  expect(texture.image.width*texture.image.height).toBeLessThanOrEqual(768*512);
  const stem=new T.Vector3(10,54,600);
  const ahead=stem.clone().addScaledVector(look!.sun,4).applyMatrix4(projection);
  stem.applyMatrix4(projection);
  expect(ahead.x).toBeCloseTo(stem.x);
  expect(ahead.y).toBeCloseTo(stem.y);
  expect(ahead.z).toBeGreaterThan(stem.z);
  const {width,height,data}=texture.image;
  const at=(x:number)=>data![2*(Math.floor(stem.y*height)*width+Math.floor(x*width))+1];
  expect(at(stem.x)).toBeGreaterThan(0);
  expect(at(.5)).toBe(0);
  const extras=post.warmExtras();
  expect(extras).toHaveLength(2);
  const shader=(extras[1].scene as T.Mesh<T.PlaneGeometry,T.ShaderMaterial>).material.fragmentShader;
  expect(shader).toContain('exposure*=1.-block');
  expect(shader).toContain('openings+=weight*gap*gap');
  expect(shader).toContain('float gap=exposure*');
  expect(shader).toContain('shaft=mix(shaft,mix(-.34,.66,catchLight)*mix(.81,1.12,towardSun),inGrove)');
  expect(shader).toContain('dot(normalize(ray),sunEye)');
  expect(shader).toContain('smoothstep(.1,1.6,z-t)');
  expect(shader).toContain('for(int i=0;i<'+(tier==='medium'?6:10)+';i++)');
  expect(shader).not.toMatch(/gl_FragCoord|time|random/);
  const release=vi.spyOn(texture,'dispose');
  post.dispose();
  expect(release).toHaveBeenCalledOnce();
});

it('leaves transmission through overlapping shafts while keeping the upper sprays denser',async()=>{
  setup('?fx=shafts');
  await prepareLook(renderer,{...level,backdrop:{...level.backdrop,sunDir:{x:0,y:.4,z:1}}});
  const roots=new Float32Array(4*10);
  for(let i=0;i<roots.length;i+=4) roots.set([0,0,0,.5],i);
  look!.plant(renderer,roots);
  const {projection,texture}=look!.grove!;
  const {data,width,height}=texture.image;
  const row=(y:number)=>{
    const v=new T.Vector3(0,y,0).applyMatrix4(projection).y;
    const first=Math.floor(v*height)*width;
    let cover=0;
    for(let i=first;i<first+width;i++) cover=Math.max(cover,data![2*i+1]);
    return cover/255;
  };
  expect(row(2)).toBeGreaterThan(.18);
  expect(row(2)).toBeLessThan(.56);
  expect(row(9.9)).toBeGreaterThan(row(2));
});

it('limits only neutral carry behind opaque rival reds and restores the original nib',async()=>{
  setup('?fx=contact');
  await prepareLook(renderer,level);
  const jacket=new T.ShaderMaterial({fragmentShader:common});
  lightWash(jacket,'cast');
  const marker=jacket.fragmentShader.split('#ifdef RIVAL')[1];
  expect(marker).toContain('newLook && inkPass && ghost==0. && charge==0. && impact==0.');
  expect(marker).toContain('gl_FragColor.a=253./255.');
  expect(jacket.uniforms.newLook).toBe(look!.enabled);
  const post=new InkPost();
  const shader=post['quad'].material.fragmentShader;
  const guard=shader.split('if(newLook && code==253. && keepRed)')[1].split('vec3 color=mix')[0];
  expect(guard).toContain('max(max(l,r),max(t,b))-z');
  expect(guard).toContain('bleed.gb-=');
  expect(guard).not.toMatch(/bleed\.r|base\s*=|line\s*=/);
  expect(shader).toContain('abs(nib*255.-253.)<.01) nib=1.');
  jacket.dispose();
  post.dispose();
});

it('skips the grove upload without shafts, a planted stand or a usable sun direction',async()=>{
  const gpu={initTexture:vi.fn()} as unknown as T.WebGLRenderer;
  const roots=new Float32Array([1,2,3,.4]);
  setup('?fx=contact');
  await prepareLook(gpu,{...level,backdrop:{...level.backdrop,sunDir:{x:0,y:.4,z:1}}});
  look!.plant(gpu,roots);
  expect(look!.grove).toBeUndefined();
  setup('?fx=shafts');
  await prepareLook(gpu,level);
  look!.plant(gpu,roots);
  look!.sun.set(0,.4,1).normalize();
  look!.plant(gpu,new Float32Array());
  expect(gpu.initTexture).not.toHaveBeenCalled();
});

it('limits the tip lift to pale blossom pigment and the drifts to sunlit bamboo snow',async()=>{
  setup('?fx=env,lights');
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  const fs=await import('node:'+'fs');
  vi.stubGlobal('fetch',async(path:string)=>new Response(fs.readFileSync('public'+path)));
  await prepareLook(renderer,{...level,terrain:{originX:0,originZ:0,cols:8,rows:8,cellSize:1,heights:[]},decor:[],solids:[],rivers:[]});
  const forest={uniforms:{},vertexShader:'',fragmentShader:'#include <opaque_fragment>'};
  lightWash(forest,'forest');
  const bloom=forest.fragmentShader.split('#ifdef INK_BLOOM')[1].split('#elif')[0];
  expect(bloom).toContain('smoothstep(.25,.46,min(outgoingLight.g,outgoingLight.b))');
  expect(bloom).toContain('max(leafGain,vec3(1.035)),paleTip');
  expect(forest.fragmentShader.indexOf('if(newLook)')).toBeLessThan(forest.fragmentShader.indexOf('float paleTip'));
  const terrain=washMaterial(new T.Texture(),winter,true);
  const snow=terrain.fragmentShader.split('if(newLook && powderCover>0.)')[1];
  const drifts=snow.split('#if defined(TERRAIN) && defined(CANE_FLOOR)')[1].split('#endif')[0];
  expect(drifts).toContain('p.xz-caneBounds.xy');
  expect(drifts).toContain('smoothstep(.015,.32,shade)');
  expect(drifts).toContain('driftWeight*=1.-spill');
  expect(drifts).toContain('sin(dot(p.xz');
  expect(drifts).not.toMatch(/texture|grain|gl_FragCoord|time/);
  terrain.dispose();
});

it.each(['env','pbr','ssao','contact','grade','fog','shafts','lights'] as const)('isolates %s in high and caps low',async name=>{
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  const q=new URLSearchParams('fx='+name);
  const chosen=settings(q);
  expect(Object.keys(chosen).filter(k=>chosen[k as keyof typeof chosen])).toEqual([name]);
  expect(settings(q,true)[name]).toBe(name==='grade');
  setup('?fx='+name);
  if(name==='pbr') surfaceWorker();
  const fs=await import('node:'+'fs');
  vi.stubGlobal('fetch',async(path:string)=>new Response(fs.readFileSync('public'+path)));
  await prepareLook(renderer,{...level,terrain:{originX:0,originZ:0,cols:8,rows:8,cellSize:1,heights:[]},decor:[],solids:[],rivers:[]});
  const post=new InkPost();
  const composite=post['quad'].material;
  expect(composite.uniforms.newLook).toBe(look!.enabled);
  expect(composite.fragmentShader).not.toContain('undefined');
  expect(composite.fragmentShader.includes('lightColumn')).toBe(name==='shafts');
  expect(composite.fragmentShader.includes('.24*accept*density.x')).toBe(name==='contact');
  const terrain=washMaterial(new T.Texture(),winter,true);
  expect(terrain.uniforms.newLook).toBe(look!.enabled);
  expect(terrain.fragmentShader).toContain('powderCover=max(powderCover,roadSnow)');
  expect(terrain.fragmentShader).toContain('lake(inout float cover');
  expect(terrain.fragmentShader).toContain('lake(powderCover,paperInk');
  expect(terrain.fragmentShader).toContain('gl_FragColor.a=reservePaper(nib)');
  expect(terrain.fragmentShader.includes('vec3 fresh=')).toBe(['env','pbr','contact','lights'].includes(name));
  expect(terrain.fragmentShader.includes('smoothstep(.40,.78,lamp.b)')).toBe(name==='lights');
  expect(terrain.fragmentShader.includes('float driftWeight=')).toBe(name==='env');
  expect(terrain.fragmentShader).not.toContain('driftWeight*=1.-spill');
  terrain.dispose();
  expect(composite.fragmentShader).toContain('bool keepPaper=newLook');
  if(['contact','ssao','shafts'].includes(name)) expect(composite.fragmentShader).toContain('if(newLook && !keepPaper && !keepRed)');
  if(name==='grade') expect(composite.fragmentShader).toContain('if(newLook && !keepPaper && !keepRed) color=mix(graded');
  if(name==='fog') expect(composite.fragmentShader).toContain('if(!newLook || keepPaper || keepRed)');
  for(const kind of ['cast','world','gate','canes','forest'] as const){
    const shader={uniforms:{} as Record<string,T.IUniform>,vertexShader:'',
      fragmentShader:'void finishInk(vec3 pigment){ pigment+=vec3(.57,.253,.063)*warmth; } float level=clamp; vec3 rgb=dye;\n#include <opaque_fragment>\ngl_FragColor=vec4(mix(col'};
    lightWash(shader,kind,true);
    expect(shader.fragmentShader.includes('float paleTip=')).toBe(kind==='forest' && name==='env');
    if(kind==='cast'){
      expect(shader.fragmentShader).toContain('if(!newLook) pigment+=vec3(.57,.253,.063)*warmth;');
      expect(shader.fragmentShader.includes('grazing<.15')).toBe(name==='lights');
      expect(shader.fragmentShader).not.toContain('washLight(castPoint');
      if(name==='lights'){
        expect(shader.fragmentShader).toContain('return vec2(textureLodOffset(localField');
        expect(shader.fragmentShader).toContain('peak<.48');
        expect(shader.fragmentShader).toContain('charge==0. && impact==0.');
        expect(shader.fragmentShader).toContain('facing*rim*lamp.b');
      }
    }
    expect(shader.fragmentShader).not.toContain('undefined');
    if(shader.uniforms.newLook) expect(shader.uniforms.newLook).toBe(look!.enabled);
    if(!shader.fragmentShader.includes('uniform sampler2D localField')) expect(shader.fragmentShader).not.toContain('fieldAt(');
  }
  expect(post.warmExtras().length).toBe(['contact','ssao','shafts'].includes(name)?2:1);
  expect(!!post['quad'].material.uniforms.eyeHeight).toBe(name==='fog');
  expect(!!post['quad'].material.uniforms.film).toBe(name==='grade');
  post.dispose();
});

it('keeps the bridge rim source and limits the additive halo only in the warmed look',async()=>{
  setup('?fx=lights');
  await prepareLook(renderer,{...level,terrain:{originX:0,originZ:0,cols:8,rows:8,cellSize:1,heights:[]},decor:[],rivers:[],
    solids:[{id:1,material:'wood',tag:'wood-bridge-lamp',box:{min:{x:3,y:0,z:3},max:{x:4,y:2,z:4}}}]});
  expect(look!.field!.image.data!.some((v,i)=>i%4===2 && v>190)).toBe(true);
  const halo=lamplight([[3.5,1.51,3.5]]);
  expect(halo.material.uniforms.newLook).toBe(look!.enabled);
  expect(halo.material.vertexShader).toContain('newLook?.38*smoothstep(4.5,7.,-p.z):1.15');
  halo.material.dispose();
  halo.geometry.dispose();
});

it('reserves winter caps, raised snow and cool water with the shared preview switch',async()=>{
  setup('?fx=fog,lights');
  await prepareLook(renderer,{...level,terrain:{originX:0,originZ:0,cols:8,rows:8,cellSize:1,heights:[]},decor:[],solids:[],rivers:[]});
  const field=new T.Texture(),cap=washMaterial(field,winter),lip=snowLip(field,winter);
  const dry=washMaterial(field,level.backdrop);
  expect(dry.fragmentShader).not.toContain('powderCover');
  expect(cap.fragmentShader).toContain('smoothstep(.065,.36,depth)');
  expect(cap.fragmentShader).toContain('amber*=1.-powderCover*smoothstep(.7,2.');
  expect(cap.fragmentShader).toContain('powderCover=cap');
  expect(lip.fragmentShader).toContain('reservePaper(gl_FragColor.a)');
  for(const kind of ['river','fall'] as const){
    const water=new T.ShaderMaterial({fragmentShader:'#include <fog_fragment>'});
    reserveSurface(water,kind);
    expect(water.uniforms.newLook).toBe(look!.enabled);
    expect(water.fragmentShader).toContain('if(newLook && inkPass)');
    expect(water.fragmentShader).toContain('max(gl_FragColor.b,max(gl_FragColor.r,gl_FragColor.g))');
    water.dispose();
  }
  for(const material of [cap,lip,dry,field]) material.dispose();
});

it('terminates a failed surface worker without uploading a partial array',async()=>{
  setup('?fx=pbr');
  const terminate=vi.fn(),initTexture=vi.fn();
  vi.stubGlobal('fetch',async()=>new Response('short'));
  vi.stubGlobal('Worker',class {
    terminate=terminate;
    onmessage!:(e:{data:ArrayBuffer})=>void;
    postMessage(){this.onmessage({data:new ArrayBuffer(32)});}
  });
  vi.spyOn(console,'warn').mockImplementation(()=>{});
  await prepareLook({initTexture} as unknown as T.WebGLRenderer,level);
  expect(look).toBeUndefined();
  expect(terminate).toHaveBeenCalledOnce();
  expect(initTexture).not.toHaveBeenCalled();
});

it.each(['missing','malformed','truncated','timeout'])('falls back once on %s with no late upload',async failure=>{
  setup('?fx=grade');
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  const initTexture=vi.fn();
  let finish!:(response:Response)=>void;
  const zlib=await import('node:'+'zlib');
  const fs=await import('node:'+'fs');
  vi.useFakeTimers();
  vi.stubGlobal('fetch',async()=>{
    if(failure==='timeout') return new Promise<Response>(resolve=>{finish=resolve;});
    if(failure==='missing') return new Response(null,{status:404});
    return new Response(failure==='truncated'?zlib.gzipSync('short'):'bad');
  });
  const boot=prepareLook({initTexture} as unknown as T.WebGLRenderer,level);
  if(failure==='timeout') await vi.advanceTimersByTimeAsync(12001);
  await boot;
  vi.useRealTimers();
  if(failure==='timeout'){
    finish(new Response(fs.readFileSync('public/look/grade.bin')));
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  expect(look).toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(initTexture).not.toHaveBeenCalled();
});

it('releases AAA before re-entering today in the same realm',async()=>{
  setup('?fx=shafts,fog,contact,lights');
  const fixture={...level,solids:[],rivers:[],terrain:{originX:0,originZ:0,cols:8,rows:8,cellSize:1,heights:[]},
    decor:[{kind:'lantern',pos:{x:3,y:0,z:3},scale:1,yaw:0,id:1,seed:1}]} as Level;
  await prepareLook(renderer,fixture);
  const release=vi.spyOn(look!.field!,'dispose');
  const post=new InkPost();
  expect(post.warmExtras()).toHaveLength(2);
  post.dispose();
  expect(release).toHaveBeenCalledOnce();
  expect(look).toBeUndefined();
  setup('?look=today');
  await prepareLook(renderer,fixture);
  const today=new InkPost();
  expect(today.warmExtras()).toHaveLength(1);
  expect(today['quad'].material.uniforms).not.toHaveProperty('eyeHeight');
  today.dispose();
});

it('switches the warmed game in place, skips the extra draw and removes controls on disposal',async()=>{
  setup('?fx=ssao,contact,lights,fog');
  const events=new EventTarget() as EventTarget & {setLook?:(mode:'today'|'aaa')=>void};
  vi.stubGlobal('window',events);
  const label={hidden:false,style:{},textContent:'',remove:vi.fn()};
  vi.stubGlobal('document',{createElement:()=>label,body:{append:vi.fn()}});
  await prepareLook(renderer,level);
  const post=new InkPost(),quad=post['quad'].material,enabled=quad.uniforms.newLook;
  const camera=new T.PerspectiveCamera(),scene=new T.Scene();
  const draws=vi.fn();
  const r={shadowMap:{autoUpdate:true},autoClear:true,getRenderTarget:()=>null,setRenderTarget:vi.fn(),render:draws} as unknown as T.WebGLRenderer;
  const frame=()=>{draws.mockClear();post.render(r,scene,camera,0);return draws.mock.calls.length;};
  const press=(props={})=>events.dispatchEvent(Object.assign(new Event('keydown'),{code:'KeyT'},props));
  installLookPreview();
  installLookPreview();
  expect(label.hidden).toBe(true);
  expect(frame()).toBe(3);
  for(const props of [{repeat:true},{ctrlKey:true},{shiftKey:true},{altKey:true},{metaKey:true},{isComposing:true},{code:'KeyP'}]) press(props);
  Object.assign(events,{isContentEditable:true});press();
  Object.assign(events,{isContentEditable:false});
  expect(enabled.value).toBe(true);
  const target=post.warmExtras()[1].target;
  const version=quad.version;
  press();
  expect(label.textContent).toBe('Today · T');
  expect(enabled.value).toBe(false);
  expect(frame()).toBe(2);
  press();
  expect(label.textContent).toBe('New · T');
  expect(frame()).toBe(3);
  events.setLook!('today');
  expect(frame()).toBe(2);
  events.setLook!('aaa');
  expect(frame()).toBe(3);
  expect(post.warmExtras()[1].target).toBe(target);
  expect(quad.version).toBe(version);
  post.dispose();
  expect(events.setLook).toBeUndefined();
  expect(label.remove).toHaveBeenCalledOnce();
  press();
  expect(enabled.value).toBe(true);
});

it.each(['/pages/perf.html','/pages/look.html'])('leaves %s free of preview controls',async pathname=>{
  setup('?fx=fog');
  vi.stubGlobal('location',{pathname,search:'?fx=fog'});
  await prepareLook(renderer,level);
  installLookPreview();
  expect(window).not.toHaveProperty('setLook');
});

it.each(['forest-lantern-dark','ronin','forest-lantern-lit'])('keeps contact but only emits from lit lamps (%s)',tag=>{
  const map=groundField({...level,solids:[],rivers:[],terrain:{originX:0,originZ:0,cols:8,rows:8,cellSize:1,heights:[]},
    decor:[{kind:'stoneLantern',tag,pos:{x:4,y:0,z:4},scale:1,yaw:0,id:1,seed:1}]},new T.Vector3(0,1,0),new T.Vector4());
  const bytes=map.image.data!;
  expect(bytes.some((v,i)=>i%4===0&&v>0)).toBe(true);
  expect(bytes.some((v,i)=>i%4===2&&v>0)).toBe(tag==='forest-lantern-lit');
  map.dispose();
});
