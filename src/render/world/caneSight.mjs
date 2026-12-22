// Headless pixel regression: node src/render/world/caneSight.mjs from the repo root.
// Keep a single cane still and switch only the sight target. A white patch
// stands in for a hunter behind it: count the actual pixels exposed by the cut.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

async function probe() {
  const T=await import('/@id/cane-three');
  const { FoliageFade }=await import('/src/render/world/foliageFade.ts');
  const { Stem, StemBatches }=await import('/src/render/world/stems.ts');
  const { caneCurve }=await import('/src/render/world/bamboo.ts');
  const fade=new FoliageFade();
  // The welded wash without the terrain textures. Keep the actual shaft,
  // bending function, instance packing, fade hook and shadow proxy.
  const wash=new T.ShaderMaterial({defines:{WELDED:1},uniforms:{finish:{value:7}},
    vertexShader:`${caneCurve}
      varying vec3 p;
      void main(){
        p=(instanceMatrix*vec4(caneCurve(),1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`varying vec3 p; uniform float finish;
      void main(){
        gl_FragColor=vec4(0.,0.,0.,1.);
      }`});
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(40,1,.02,30);
  camera.position.set(0,1,6);
  const renderer=new T.WebGLRenderer({antialias:false});
  renderer.setClearColor(0xffffff);
  const target=new T.WebGLRenderTarget(128,128);
  renderer.setRenderTarget(target);
  fade.bindTree(wash);
  const rows=[];
  for(const [label,x,z] of [['between',0,3],['beside',2,.5],['behind',0,-.5]]) {
    const stem=new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',
      box:{min:{x:x-.1,y:-.6,z:z-.1},max:{x:x+.1,y:6,z:z+.1}}});
    const batch=new StemBatches([stem],wash,new T.Vector3(0,1,0));
    batch.update(camera.position);
    camera.lookAt(x,1,z);
    const pixels=(mesh,enabled)=>{
      fade.chest.value.set(0,1,0,enabled);
      camera.layers.mask=mesh.layers.mask;
      scene.add(mesh);
      renderer.render(scene,camera);
      scene.remove(mesh);
      const image=new Uint8Array(128*128*4);
      renderer.readRenderTargetPixels(target,0,0,128,128,image);
      return image;
    };
    for (const name of ['canes-near','canes-shadow']) {
      const mesh=batch.meshes.find(m=>m.name===name);
      if(name==='canes-shadow') mesh.material=mesh.customDepthMaterial;
      const off=pixels(mesh,0),on=pixels(mesh,1);
      let covered=0,changed=0;
      for(let i=0;i<off.length;i++) {
        if(off[i]!==255) covered++;
        if(off[i]!==on[i]) changed++;
      }
      rows.push({label,name,covered,changed});
    }
  }
  return rows;
}

const server=await createServer({
  server:{host:'127.0.0.1',port:5387,hmr:false,watch:null},logLevel:'error',
  plugins:[{name:'cane-three',
    resolveId(id){if(id==='cane-three') return id;},
    load(id){if(id==='cane-three') return `export * from 'three';`;},
  }],
});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/render/world/foliageFade.ts`);
  const rows=await page.evaluate(probe);
  assert.deepEqual(errors,[]);
  console.table(rows);
  for(const {label,name,covered,changed} of rows) {
    assert(covered>0,`${label} ${name} was missing`);
    if(label==='between' && name==='canes-near') assert(changed>0);
    else assert.equal(changed,0,`${label} ${name} changed`);
  }
} finally {
  await browser?.close(); await server.close();
}
