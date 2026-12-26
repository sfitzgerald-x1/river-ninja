import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { InkPost } from '../ink/post';
import { InkVfx } from '../vfx';
import { InkCharacterRenderer } from '../characters';
import type { CharacterView } from '../../core/contract';
import { look, prepareLook } from '../look/state';
import { InkWorldRenderer } from './index';
import { makeRenderer } from './shaderTestKit';
import { stubForestAssets } from './forestTestKit';

// Use Three's real program cache, shader chunks, defines, shadow counts and
// onBeforeCompile hooks. The stubs supply image data, not material switches.
vi.mock('./contact',()=>({contact:()=>({contactMap:{value:new T.Texture()}})}));
function canvas() {
  const image=(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4),width:w,height:h});
  const c={getContext:()=>ctx,style:{}};
  const ctx:object=new Proxy({canvas:c,createImageData:image,getImageData:(_:number,__:number,w:number,h:number)=>image(w,h),
    createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}})},
    {get:(t,k)=>Reflect.get(t,k)??(()=>{})});
  return c;
}

// Same conditional grammar as GLSL. Expand all variants in one invocation of
// the runner's C preprocessor, resetting defines between translation units.
// No graphics driver or browser installation needed on GitHub's Linux host.
async function counts(programs:string[]) {
  const {execFileSync}=await import('node:'+'child_process');
  const input=programs.map(glsl=>{
    const source=glsl.replace(/^\s*#(?:version|extension)\b.*$/gm,'');
    const reset=[...source.matchAll(/^\s*#\s*define\s+(\w+)/gm)].map(m=>'#undef '+m[1]);
    return [source,...reset].join('\n');
  }).join('\nEND_OF_PROGRAM\n');
  const processed:string=execFileSync('cc',['-E','-P','-x','c','-'],{input,encoding:'utf8',maxBuffer:64<<20});
  return processed.split('END_OF_PROGRAM').map(source=>{
    const samplers:string[]=[];
    for(const m of source.matchAll(/\buniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+([^;]+);/g)){
      for(const name of m[1].split(',')){
        const match=/^\s*(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(name);
        if(!match) throw Error('Uncounted sampler: '+name);
        for(let i=0;i<Number(match[2]??1);i++) samplers.push(match[1]);
      }
    }
    return samplers;
  });
}

const overBudget=(rows:string[][])=>rows.filter(r=>r.length>15);

it('counts arrays, conditional declarations and comma lists against 15',async()=>{
  expect(await counts(['#define N 2\nuniform highp sampler2DShadow sun[N];\n#ifdef N\nuniform sampler3D a,b;\n#endif',
    '#ifdef N\nuniform sampler2D old;\n#endif\nuniform sampler2DArray atlas;'])).toEqual([['sun','sun','a','b'],['atlas']]);
  const crowded=await counts(['uniform sampler2D a[15];','uniform sampler2D a[15],extra;']);
  expect(overBudget(crowded)).toEqual([crowded[1]]);
});

// Inspect the actual material on every block, not just the union of programs:
// a neighbouring block can keep a sampler alive while this one loses its floor.
function checkFloors(scene:T.Scene, garden:boolean, aaa:boolean) {
  const seen=new Set<string>();
  scene.traverse(o=>{
    if(!(o instanceof T.Mesh && o.material instanceof T.ShaderMaterial && o.material.defines.TERRAIN)) return;
    const {defines,uniforms:u,fragmentShader}=o.material;
    const box=o.geometry.boundingBox as T.Box3;
    const needs=(name:string,texture:string)=>{
      seen.add(name);
      const where=`${name} on ${box.min.toArray()} to ${box.max.toArray()}`;
      expect(defines[name],where).toBeTruthy();
      expect(u[texture]?.value,where).toBeInstanceOf(T.Texture);
    };
    needs('WALKING_PATHS','pathMap');
    const touches=(lo:number,hi:number)=>box.min.z<=hi && box.max.z>=lo;
    const court=u.courtCentre.value.z;
    if(touches(court-15.15,court+38)) needs('DRAGON_COURT','courtSeal');
    if(touches(u.cherryRoot.value.z-15,u.cherryRoot.value.z+15)) needs('CHERRY_FALL','cherryCarpet');
    if(touches(u.denRoot.value.z-17,u.denRoot.value.z+17)) needs('DEN_MAPLE','denCarpet');
    if(touches(418,536)) needs('WATCH_BASIN','watchLitter');
    const roof=u.fortressBounds.value;
    if(touches(roof.y,roof.y+1/roof.w)) needs('FORTRESS_SNOW','fortressCeiling');
    if(garden && touches(820,897)) {
      needs('GARDEN_SEASONS','gardenMap');
      needs('KEEPERS','gardenPaving');
      needs('RAKED_GRAVEL','rakeBed');
    }
    if(aaa && defines.DRAGON_COURT) {
      // #1157 had every sampler, but grass painted over everything off-road.
      expect(fragmentShader).toContain('floorPrint=max(floorPrint,paving)');
      expect(fragmentShader).toMatch(/col=mix\(col,grassDye[^;]*\(1\.-floorPrint\)/);
    }
  });
  expect(seen.size).toBe(garden?9:6);
}

afterEach(()=>{look?.dispose();vi.restoreAllMocks();vi.unstubAllGlobals();});
it.each([false,true])('keeps all fragment programs within 15 samplers, garden=%s',async garden=>{
  const switches=[TEMPLE_COURT_GROUND_ON,HALL_FIRST_ON,TEMPLE_COURT_ON];
  const saved=switches.map(s=>s.on);
  switches.forEach(s=>s.on=garden);
  const level=(()=>{try{return buildJourney(1);}finally{switches.forEach((s,i)=>s.on=saved[i]);}})();
  const fs=await import('node:'+'fs');
  const fetch=globalThis.fetch;
  vi.stubGlobal('fetch',async(url:string|Request)=>{
    const path=typeof url==='string'?url:url.url;
    if(path.startsWith('blob:')) return fetch(url);
    return new Response(fs.readFileSync('public'+path));
  });
  vi.spyOn(T.TextureLoader.prototype,'load').mockImplementation((_,loaded)=>{
    const map=new T.Texture<HTMLImageElement>();
    loaded?.(map);
    return map;
  });
  vi.stubGlobal('ProgressEvent',class {});
  await stubForestAssets();
  vi.stubGlobal('document',{createElement:canvas});vi.stubGlobal('Path2D',class{});
  vi.stubGlobal('window',{addEventListener(){},removeEventListener(){}});vi.stubGlobal('navigator',{userAgent:'desktop'});
  vi.stubGlobal('matchMedia',()=>({matches:false}));
  vi.spyOn(GLTFLoader.prototype,'loadAsync').mockImplementation(async url=>
    new GLTFLoader().parseAsync(new Uint8Array(fs.readFileSync('public'+url)).buffer,''));
  for(const style of ['today','aaa']){
    const renderer=makeRenderer(),gl=renderer.getContext(),programs:string[]=[];
    gl.createShader=(type:number)=>({type});
    gl.shaderSource=(s,source)=>{if((s as {type:number}).type===gl.FRAGMENT_SHADER) programs.push(source);};
    const scene=new T.Scene(),camera=new T.PerspectiveCamera();camera.layers.enableAll();
    const world=new InkWorldRenderer(),chars=new InkCharacterRenderer(),vfx=new InkVfx();
    vi.stubGlobal('location',{search:'?look='+style,pathname:'/game.html'});
    // Workers only unpack the surface array; its actual bytes are tested in look.test.ts.
    vi.stubGlobal('Worker',class {
      onmessage?:(e:{data:ArrayBuffer})=>void;
      postMessage(){this.onmessage?.({data:new ArrayBuffer(512*512*8*4)});}
      terminate(){}
    });
    await prepareLook({initTexture(){}} as unknown as T.WebGLRenderer,level,false);
    vi.stubGlobal('Worker',undefined);
    expect(!!look).toBe(style==='aaa');
    const post=new InkPost();
    try {
      renderer.initTexture=()=>{};
      world.init(level,scene,renderer);chars.init(scene);await Promise.all([world.ready,chars.ready]);
      checkFloors(scene,garden,style==='aaa');
      vfx.init(scene,camera);vfx.setLevel(level);
      vfx.setWeatherCover(world.weatherCover());vfx.setGardenSeasons(world.gardenSeasons());
      const bosses=['banditKing','dragonEmpress','hollowRonin','shogun'];
      const views=['player','blade','archer','phantom','heavy','bandit','lieutenant','wisp','sorcerer','sorceress',
        'wanderer','berserker',...bosses].map((n,i)=>({
        id:i+1,kind:bosses.includes(n)?'shogun':i?'ninja':'player',ninjaClass:bosses.includes(n)||!i?undefined:n,
        boss:bosses.includes(n)?n:undefined,pos:{x:i,y:0,z:0},vel:{x:0,y:0,z:0},yaw:0,
        height:n==='shogun'?2.4:1.7,anim:'idle',animTime:0,animProgress:0,charge:0,comboIndex:0,grounded:true,hp:5,maxHp:5,hitFlash:0,
      } as CharacterView));
      chars.sync(views,1/60,0);
      renderer.compile(scene,camera);
      const variants=[...vfx.warmVariants(),...chars.warmVariants()];
      try {for(const v of variants)v.apply();renderer.compile(scene,camera);}
      finally {for(const v of variants.reverse())v.restore();}
      // compile() skips shadow passes. Include their custom fragment programs.
      const depth=new T.Scene();
      scene.traverse(o=>{if(o instanceof T.Mesh && o.customDepthMaterial) depth.add(new T.Mesh(o.geometry,o.customDepthMaterial));});
      for(const extra of [...world.warmExtras(),...post.warmExtras(),{scene:depth},{scene:post['quad']},{scene:post['blit']}])
        renderer.compile(extra.scene,camera);
      const rows=await counts(programs);
      console.log(style,{garden,programs:rows.length,max:Math.max(...rows.map(r=>r.length))});
      expect(rows.length).toBeGreaterThan(50);
      expect(rows.some(r=>r.includes('gardenMap')&&r.includes('gardenPaving')&&r.includes('rakeBed'))).toBe(garden);
      expect(rows.some(r=>r.includes('brush'))).toBe(true);
      expect(rows.some(r=>r.includes('bankViews')&&r.includes('film'))).toBe(style==='aaa');
      expect(rows.some(r=>r.includes('directionalShadowMap')&&r.includes('pathMap'))).toBe(true);
      expect(rows.some(r=>r.includes('pigment')&&r.includes('ghost'))).toBe(true);
      expect(overBudget(rows),`${style} garden=${garden} fragment samplers`).toEqual([]);
      if(style==='aaa') expect(rows.filter(r=>r.length>14)).toEqual([]);
    }finally{vfx.dispose();chars.dispose();post.dispose();world.dispose();}
  }
},120000);
