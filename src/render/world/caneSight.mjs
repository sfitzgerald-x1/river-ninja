// Headless pixel regression: node src/render/world/caneSight.mjs from the repo root.
// Hold the camera, depth, rig and bent cane fixed. Compare the visible ink of
// waiting red and white ninjas against opaque solid stems, not a white background.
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
  for(const [label,x,z] of [['between',.21,3],['beside',2,.5],['behind',0,-.5],['lens',0,5],['guard',0,4]]) {
    const stem=new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',
      box:{min:{x:x-.1,y:-.6,z:z-.1},max:{x:x+.1,y:6,z:z+.1}}});
    fade.screens.plant(stem.transform);
    const batch=new StemBatches([stem],wash,new T.Vector3(0,1,0));
    batch.update(camera.position);
    camera.lookAt(x,1,z);
    // Keep the player well beside the stalk to isolate the smaller strike opening.
    const player={kind:'player',id:1,pos:{x:-4,y:0,z:0}};
    const bandit={kind:'ninja',ninjaClass:'bandit',id:2,hp:1,awareness:'alert',targetId:1,
      attackPhase:'active',pos:{x:0,y:0,z:0},height:1.9};
    const pixels=(mesh,enabled,attack=false,post)=>{
      fade.chest.value.set(attack?-4:0,1,0,enabled);
      const actors=attack?[player,bandit]:[player];
      if(post) actors.push({kind:'ninja',id:3,hp:1,awareness:'unaware',anim:'sit',height:2,
        pos:{x:0,y:0,z:-post},vel:{x:0,y:0,z:0}});
      fade.screens.update(camera,actors,.2,fade.chest.value);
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
      const off=pixels(mesh,0),on=pixels(mesh,1),strike=pixels(mesh,1,true);
      if((label==='lens'||label==='guard') && name==='canes-near') {
        // A stamp above the path at the ford: a distant sitter protects
        // just the middle of a shaft. Scan for ink bounded by daylight both
        // above and below. A nearby sitter can veto a strike but not the
        // player's sightline or the camera's 2 m clear zone.
        const far=pixels(mesh,1,false,84),near=pixels(mesh,1,false,35),both=pixels(mesh,1,true,35);
        for(let x=60;x<68;x++) {
          const column=image=>Array.from({length:128},(_,y)=>image[(y*128+x)*4]===0?'#':'.').join('');
          if(column(off)!=='#'.repeat(128)) throw Error('Missing full-height control');
          // The radial feather alternates opaque and discarded pixels;
          // only a detached patch inside the opaque core is a failure.
          for(const image of [far,near,both]) if(/\.+#+\.+/.test(column(image).slice(40,88))) throw Error(`Floating cane patch: ${column(image)}`);
          const expected=label==='lens'?'.'.repeat(128):column(off);
          if(!column(far).includes('.') || column(near)!==column(far) || column(both)!==expected) throw Error('Wrong stalk guard: '+[label,x,column(far),column(near),column(both)]);
        }
      }
      let covered=0,changed=0,struck=0;
      for(let i=0;i<off.length;i++) {
        if(off[i]!==255) covered++;
        if(off[i]!==on[i]) changed++;
      }
      for(let i=0;i<off.length;i++) if(off[i]!==strike[i]) struck++;
      rows.push({label,name,covered,changed,struck});
    }
  }
  // A tilted view through the original two-metre lens opening. All three
  // boughs lie in front in plan; the last is behind the runner in view depth.
  camera.layers.set(0);camera.fov=65;camera.updateProjectionMatrix();camera.lookAt(0,.1,5.1);
  const twig=new T.Mesh(new T.PlaneGeometry(.18,.18),new T.MeshLambertMaterial());
  fade.bindTree(twig.material);scene.add(twig);
  function count(enabled) {
    fade.chest.value.set(0,.1,5.1,enabled);
    renderer.render(scene,camera);
    const pixels=new Uint8Array(128*128*4);
    renderer.readRenderTargetPixels(target,0,0,128,128,pixels);
    return new Uint32Array(pixels.buffer).filter(p=>p!==0xffffffff).length;
  }
  // All corners are within 2 m. At z=5.3 the depth plane cuts y=-.1.
  const cuts=[.1,-.1,-.3].map(y=>{
    twig.position.set(.55,y,5.3);
    const solid=count(0);
    if(!solid) throw Error('Missing tilted bough');
    return 1-count(1)/solid;
  });
  if(cuts[0]!==1 || !(cuts[1]>0 && cuts[1]<1) || cuts[2]!==0) throw Error('Tilted lens depth: '+cuts);
  camera.fov=40;camera.updateProjectionMatrix();
  scene.remove(twig);twig.material.dispose();twig.geometry.dispose();
  // Only the lens veil is active. The same leaf must keep every pixel
  // alongside the runner, and lose both pigment and nib out at the lens.
  const {nibTargets}=await import('/src/render/ink/nib.ts');
  const leaf=new T.Mesh(new T.PlaneGeometry(.16,.16),new T.MeshLambertMaterial({alphaTest:.33}));
  fade.strength.value=0;fade.bindTree(leaf.material);scene.add(leaf);
  camera.lookAt(0,1,0);camera.fov=65;camera.updateProjectionMatrix();
  const probeLeaf=(reach,x,d,pigment)=>{
    leaf.position.set(x,1,6-d);
    fade.chest.value.set(0,1,6-reach,1);fade.updateFringe(camera.position,[]);
    if(pigment) nibTargets.add(target);else nibTargets.delete(target);
    renderer.render(scene,camera);
    const pixels=new Uint8Array(128*128*4),ink=[];
    renderer.readRenderTargetPixels(target,0,0,128,128,pixels);
    for(let i=0;i<pixels.length;i+=4) if(pixels[i]===0) ink.push(pixels[i+3]);
    return ink;
  };
  const beside=probeLeaf(1.2,.45,1,true),control=probeLeaf(.7,.45,1,true);
  const feather=probeLeaf(6,0,1.75,true),opaque=probeLeaf(6,0,1.75,false);
  if(!control.length || control.length!==beside.length || beside.some(a=>a!==255)) throw Error('Pulled-in leaf clipped');
  if(!feather.length || feather.length!==opaque.length || opaque.some(a=>a!==255) || feather.some(a=>a<105 || a>125))
    throw Error('Wrong canopy pressure: '+feather);
  const canopy={control:control.length,beside:beside.length,nib:feather[0],ordinary:opaque[0]};
  fade.strength.value=1;
  scene.remove(leaf);leaf.material.dispose();leaf.geometry.dispose();
  camera.fov=40;camera.updateProjectionMatrix();
  // A waiting blade on the axis used to collapse the circle to a capsule.
  // Measure actual uncovered pixels, not the equation copied into JS. Use
  // a pitched, off-axis view so world-space spheres/ellipses don't pass.
  const screen=new T.Mesh(new T.PlaneGeometry(16,16),new T.MeshLambertMaterial());
  fade.bindTree(screen.material);scene.add(screen);
  camera.position.set(0,3,6);camera.lookAt(0,2,0);camera.fov=62;camera.updateProjectionMatrix();
  fade.chest.value.set(.6,1,0,1);
  const circles=[];
  nibTargets.add(target);
  for(const guard of [false,true]) {
    fade.updateFringe(camera.position,guard?[{kind:'ninja',hp:2,height:1.7,awareness:'unaware',pos:{x:.6,y:0,z:-2}}]:[]);
    for(const z of [2,3]) {
      screen.position.set(0,1,z);
      renderer.render(scene,camera);
      const pixels=new Uint8Array(128*128*4);
      renderer.readRenderTargetPixels(target,0,0,128,128,pixels);
      const rows=new Uint16Array(128),cols=new Uint16Array(128);
      for(let i=0;i<128*128;i++) if(pixels[4*i]===255){cols[i%128]++;rows[i>>7]++;}
      // Average one full Bayer period at the projected centre. Taking the
      // longest row/column would select two different threshold sequences.
      const centre=new T.Vector3(.6,1,0).project(camera);
      const span=(samples,axis)=>{
        const start=Math.round(64*(1+axis))-2;
        return samples.slice(start,start+4).reduce((sum,n)=>sum+n,0)/4;
      };
      const width=span(rows,centre.y),height=span(cols,centre.x);
      circles.push({guard,z,width,height});
      if(width<34 || Math.abs(width-height)>2 || (z===3 && width!==circles.at(-2).width)) throw Error('Waiting guard aperture: '+JSON.stringify(circles));
      // This is the post's pigment attachment. Wherever the dither can
      // expose the background, surviving cover must not outline the holes.
      let clear=0,soft=0;
      if(guard) for(let i=0;i<128*128;i++) {
        const r=Math.hypot(i%128+.5-64*(1+centre.x),(i>>7)+.5-64*(1+centre.y));
        if(r<16 && pixels[4*i]===255) clear++;
        if(r>19 && r<23 && pixels[4*i]===0 && pixels[4*i+3]===0) soft++;
      }
      if(guard && (clear<790 || soft<100)) throw Error(`Incomplete core or outlined rim: ${clear}, ${soft}`);
    }
  }
  nibTargets.delete(target);
  scene.remove(screen);screen.material.dispose();screen.geometry.dispose();
  camera.position.set(0,1,6);camera.lookAt(0,1,0);camera.fov=40;camera.updateProjectionMatrix();
  const { PhantomActor }=await import('/src/mechanics/phantom/phantom.ts');
  const { InkCharacterRenderer }=await import('/src/render/characters/index.ts');
  const { buildJourney }=await import('/src/world/index.ts');
  const { NinjaActor }=await import('/src/mechanics/enemies/ninja.ts');
  const level=buildJourney(1), enemies=level.spawns.enemies;
  // Snowy valley, seed 1. The buried foot is 2.43 m away, the shaft only 1.83 m.
  const {forestCanes}=await import('/src/render/world/forestCanes.ts');
  const {huntFloor}=await import('/src/render/world/forestFloor.ts');
  const root=new Float32Array([-4.646144,67.223076,590.499573,.4286407]), [x,y,z]=root;
  const group=new T.Group(), lens=new T.PerspectiveCamera(65,16/9);
  const field=forestCanes(level,huntFloor(level),root,scene,group,[]);
  scene.add(group);
  for(const near of [false,true]) {
    lens.position.set(x-(near?1.12:2),y+1.6,z-(near?1.45:0));
    lens.lookAt(near?x-1.12:x,y+1.6,near?z+5:z);
    field.update(lens,0,[{kind:'player',height:1.7,pos:{x:x-1.12,y,z:z+5},vel:{x:0,z:0}}]);
    renderer.render(scene,lens);
    const pixels=new Uint8Array(128*128*4);
    renderer.readRenderTargetPixels(target,0,0,128,128,pixels);
    if(pixels.every(v=>v===255)!==near) throw Error('Wrong valley lens clearance: '+near);
  }
  scene.remove(group); field.dispose();
  const {winterTree}=await import('/src/render/world/cemetery/winterTree.ts');
  const elder=winterTree({x:0,y:0,z:2.5},null);
  elder.strength=fade.strength;elder.fringe=fade.fringe;
  elder.update([{kind:'player',pos:{x:0,y:0,z:0},height:1.7,hp:3}]);
  scene.add(elder.mesh);
  for(const enabled of [0,1]) {
    fade.strength.value=enabled;
    renderer.render(scene,camera);
    const mid=new Uint8Array(4);
    renderer.readRenderTargetPixels(target,64,64,1,1,mid);
    if(mid.every(v=>v===255)!==!!enabled) throw Error('Winter tree aperture: '+enabled);
  }
  scene.remove(elder.mesh);elder.mesh.material.dispose();elder.mesh.geometry.dispose();
  const white=enemies.find(e=>e.class==='phantom' && e.ambush && !e.ambush.unseen);
  const red=enemies.find(e=>e.class==='blade' && e.ambush && e.leg===3);
  if (!white || !red) throw Error('Missing Journey ambusher');
  const chars=new InkCharacterRenderer();
  chars.init(scene); await chars.ready;
  renderer.setClearColor(0x905783);
  camera.layers.set(0); camera.lookAt(0,1,0);
  renderer.setRenderTarget(null);
  target.setSize(320,320);
  renderer.setRenderTarget(target);
  const hunters=[];
  for (const spawn of [white,red]) for (const x of [0,.47]) {
    // Translate each Journey ambusher onto and just off the sightline.
    const post={...spawn,pos:{x,y:0,z:2}};
    const actorAtPost=spawn===white ? new PhantomActor(post,{}) : new NinjaActor(post,{},level);
    if(spawn===red) actorAtPost.updateAnim(1/60);
    const hunter=actorAtPost.view();
    if(hunter.awareness!=='unaware' || hunter.presence===0 ||
      (spawn===white ? !hunter.snowAssassin : hunter.snowAssassin || hunter.anim!=='crouch')) throw Error('Not a waiting ambusher');
    chars.sync([hunter],1/60,1);
    const stalk=x*.65,z=3.4;
    const stem=new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',
      box:{min:{x:stalk-.1,y:-.6,z:z-.1},max:{x:stalk+.1,y:6,z:z+.1}}},true);
    fade.screens.plant(stem.transform);
    const batch=new StemBatches([stem],wash,new T.Vector3(0,1,0));
    batch.update(camera.position);
    const mesh=batch.meshes.find(m=>m.name==='canes-near');
    const actor=chars.actors.get(hunter.id);
    if(!actor?.root.visible) throw Error('Hunter missing from character renderer');
    const rig=[actor.root,actor.scarf.mesh];
    scene.add(mesh);
    // Pixels where removing the actor actually changes the image. Reuse the
    // same pose and clear colour so a cane fading over empty ground is ignored.
    function mask(enabled,actor,strike=false) {
      fade.chest.value.set(strike?-4:0,1,0,enabled);
      const player={kind:'player',id:1,pos:{x:-4,y:0,z:0}};
      const attacker={kind:'ninja',id:2,hp:1,awareness:'alert',targetId:1,attackPhase:'active',
        pos:{x:x*1.5,y:0,z:0},height:1.9};
      fade.screens.update(camera,strike?[player,attacker,actor]:[actor],.2,fade.chest.value);
      const out=[];
      for (const visible of [false,true]) {
        for (const root of rig) root.visible=visible;
        renderer.render(scene,camera);
        const image=new Uint8Array(320*320*4);
        renderer.readRenderTargetPixels(target,0,0,320,320,image);
        out.push(new Uint32Array(image.buffer));
      }
      return out[0].map((p,i)=>Number(p!==out[1][i]));
    }
    // Main registers non-collidable canes only with Sight. A solid stem
    // never ghosted. Also a conservative bound for decorative stalks.
    const main=mask(0,hunter), waiting=mask(1,hunter), sprung=mask(1,{...hunter,awareness:'alert'});
    const extra=m=>m.reduce((n,p,i)=>n+Number(p && !main[i]),0);
    const overlap=mask(1,hunter,true),release=mask(1,{...hunter,awareness:'alert'},true);
    hunters.push({kind:spawn.class,x,main:main.reduce((a,b)=>a+b,0),extra:extra(waiting),sprung:extra(sprung),
      overlap:extra(overlap),release:extra(release)});
    scene.remove(mesh);
  }
  chars.dispose();
  return {rows,hunters,canopy,circles};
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
  const {rows,hunters,canopy,circles}=await page.evaluate(probe);
  console.table(circles);
  console.log({canopy});
  assert.deepEqual(errors,[]);
  console.table(hunters);
  for(const h of hunters) {
    assert(h.main>0 && h.sprung>0,`Missing rig or ineffective control at ${h.x}`);
    assert.equal(h.extra,h.sprung,`Waiting hunter blocked the player at ${h.x}`);
    assert(h.release>0 && h.overlap===0,`Strike guard ineffective at ${h.x}`);
  }
  console.table(rows);
  for(const {label,name,covered,changed,struck} of rows) {
    assert(covered>0,`${label} ${name} was missing`);
    if(label==='between' && name==='canes-near') assert(changed>0 && changed<struck && struck<covered);
    else if(label==='lens' && name==='canes-near') assert(struck===covered && changed===covered);
    else if(label==='guard' && name==='canes-near') assert(struck===covered && changed>0 && changed<covered);
    else assert.equal(changed+struck,0,`${label} ${name} changed`);
  }
} finally {
  await browser?.close(); await server.close();
}
