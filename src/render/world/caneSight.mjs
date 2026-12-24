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
  for(const [label,x,z] of [['between',.05,3],['beside',2.7,.5],['behind',0,-.5],['lens',0,5],['guard',0,4]]) {
    const stem=new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',
      box:{min:{x:x-.1,y:-.6,z:z-.1},max:{x:x+.1,y:6,z:z+.1}}});
    const batch=new StemBatches([stem],wash,new T.Vector3(0,1,0));
    batch.update(camera.position);
    camera.lookAt(x,1,z);
    // The attack is on-axis but the player is not. No second window.
    const player={kind:'player',id:1,pos:{x:-4,y:0,z:0}};
    const bandit={kind:'ninja',ninjaClass:'bandit',id:2,hp:1,awareness:'alert',targetId:1,
      attackPhase:'active',pos:{x:0,y:0,z:0},height:1.9};
    const pixels=(mesh,enabled,offset=false,attack=false)=>{
      fade.chest.value.set(offset?-4:0,1,0,enabled*1.7);
      const actors=attack?[player,bandit]:[player];
      fade.updateFringe(camera.position,actors);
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
      const idle=pixels(mesh,1,true),strike=pixels(mesh,1,true,true);
      let covered=0,changed=0,struck=0;
      for(let i=0;i<off.length;i++) {
        if(off[i]!==255) covered++;
        if(off[i]!==on[i]) changed++;
      }
      for(let i=0;i<off.length;i++) if(idle[i]!==strike[i]) struck++;
      rows.push({label,name,covered,changed,struck});
    }
  }
  // One placement, not one fade: the two ends of a leaning giant bracket
  // the player. Its off-centre trunk reaches into the original round
  // fringe. Moving it outside that circle must leave every pixel intact.
  const giant=new T.Group();
  const ink=new T.MeshLambertMaterial(); fade.bindTree(ink);
  const trunk=new T.Mesh(new T.CylinderGeometry(.3,.45,8,16),ink);
  trunk.position.set(.98,3.1,1.7); trunk.rotation.z=.22;
  const crown=new T.Mesh(new T.SphereGeometry(3,16,12),ink);
  crown.position.set(-1,6.5,1.7);
  giant.add(trunk,crown); scene.add(giant);
  if(!new T.Box3().setFromObject(giant).containsPoint(new T.Vector3(0,1,0))) throw Error('Control bounds');
  camera.layers.set(0); camera.lookAt(0,1,0);
  function giantPixels(enabled) {
    fade.chest.value.set(0,1,0,enabled*1.7);
    renderer.render(scene,camera);
    const buf=new Uint8Array(128*128*4);renderer.readRenderTargetPixels(target,0,0,128,128,buf);
    return new Uint32Array(buf.buffer);
  }
  for(const [label,x,z] of [['leaning',0,0],['behind',-1.45,-2.5],['near',-.1,-1.5],['between',-1.45,0],['beside',2.5,-1.5]]) {
    giant.position.set(x,0,z);
    camera.lookAt(label==='beside'?3:0,1,0);
    const off=giantPixels(false),on=giantPixels(true);
    rows.push({label,name:'giant',covered:off.filter(p=>p!==0xffffffff).length,changed:on.filter((p,i)=>p!==off[i]).length});
  }
  scene.remove(giant);ink.dispose();trunk.geometry.dispose();crown.geometry.dispose();
  // An off-axis twig stays open at the lens but closes before crossing
  // the player's depth, even when the camera is pulled into a wall.
  const twig=new T.Mesh(new T.PlaneGeometry(.18,.18),new T.MeshLambertMaterial());
  fade.bindTree(twig.material);scene.add(twig);
  // The small twig was only ~7 pixels across. Sample several full
  // ordered cells at either preview size without enlarging the twig.
  const side=896, sample=new Uint8Array(side*side*4);
  renderer.setRenderTarget(null);target.setSize(side,side);renderer.setRenderTarget(target);
  const count=(depth,y=1)=>{
    fade.chest.value.set(0,y,6-depth,1.7);
    renderer.render(scene,camera);
    renderer.readRenderTargetPixels(target,0,0,side,side,sample);
    let hits=0;
    for(const p of new Uint32Array(sample.buffer)) if(p!==0xffffffff) hits++;
    return hits;
  };
  const lensCuts=[];
  for(const d of [1.6,2.2,2.5,2.8,3.1]) {
    twig.position.set(.55*d,1,6-d*Math.sqrt(1-.55**2));camera.lookAt(twig.position);
    const opaque=count(1),near=count(6);
    if(!opaque || count(6-twig.position.z)!==opaque) throw Error('Lens reached player depth');
    lensCuts.push(1-near/opaque);
  }
  if(lensCuts[0]!==1 || lensCuts.at(-1)!==0 || lensCuts.some((n,i)=>i && n>=lensCuts[i-1]))
    throw Error('Lens feather: '+lensCuts);
  // Outside the lens band, check both axes of the pre-802 circle and
  // its half-strength midpoint. Place a small patch on each test ray.
  const disk=[];
  for(const fringe of [1,0]) for(const axis of ['x','y']) {
    fade.fringe.value=fringe;
    const cuts=[];
    for(const radius of (fringe ? [1.4,1.975,2.55] : [.9,1.465,2.05])) {
      twig.position.set(0,1,6-4.5*Math.sqrt(1-(radius/6)**2));
      twig.position[axis]+=4.5*radius/6;
      camera.lookAt(twig.position);
      const solid=count(0);
      if(!solid) throw Error('Missing radial sample');
      cuts.push(1-count(6)/solid);
    }
    if(cuts[0]!==1 || Math.abs(cuts[1]-.5)>.1 || cuts[2]!==0) throw Error('Round feather: '+cuts);
    disk.push(cuts);
  }
  // Through the fence, only rays aimed at the hidden disk keep the
  // shorter lens clearance. The ordinary near opening still works.
  twig.material.defines.INK_SAKURA=1;
  twig.material.needsUpdate=true;
  twig.position.set(0,1,4.5);camera.lookAt(twig.position);
  fade.cherryScreen.value.set(0,-10,4,1);
  const screen=count(0);
  if(!screen || count(2)!==screen) throw Error('Maze lens exposed the clearing');
  fade.cherryScreen.value.x=10;
  if(count(2)!==0) throw Error('Maze lens closed away from the clearing');
  fade.cherryScreen.value.w=0;
  // Pitch down 45° with the chest 1.92 m away. Both low boughs are in
  // front in XZ and outside the body opening. Only the lower one is behind
  // in camera depth. Sample the feather between them, too.
  camera.fov=65;camera.updateProjectionMatrix();camera.lookAt(0,-.36,4.64);
  const tiltCuts=[-.4,-.625,-1].map(y=>{
    twig.position.set(.68,y,5);
    const solid=count(0);
    if(!solid) throw Error('Missing tilted bough');
    return 1-count(1.36,-.36)/solid;
  });
  if(tiltCuts[0]!==1 || !(tiltCuts[1]>0 && tiltCuts[1]<1) || tiltCuts[2]!==0)
    throw Error('Tilted lens feather: '+tiltCuts);
  renderer.setRenderTarget(null);target.setSize(128,128);renderer.setRenderTarget(target);
  camera.fov=40;camera.updateProjectionMatrix();
  scene.remove(twig);twig.material.dispose();twig.geometry.dispose();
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
  for(const beside of [false,true]) {
    lens.position.set(x,y+1.6,z-1.45);
    lens.lookAt(x,y+1.6,z+5);
    function capture(actors) {
      field.update(lens,0,actors);renderer.render(scene,lens);
      const pixels=new Uint8Array(128*128*4);
      renderer.readRenderTargetPixels(target,0,0,128,128,pixels);
      return new Uint32Array(pixels.buffer);
    }
    const off=capture([]),on=capture([{kind:'player',pos:{x:x+(beside?4:0),y,z:z+5},height:1.7,vel:{x:0,z:0}}]);
    const changed=on.filter((p,i)=>p!==off[i]).length;
    if(!changed) throw Error('Valley cane stayed at the lens: '+beside);
  }
  scene.remove(group); field.dispose();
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
    const stalk=x*.65,z=2.75; // outside the lens feather, ahead of the hunter
    const stem=new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',
      box:{min:{x:stalk-.1,y:-.6,z:z-.1},max:{x:stalk+.1,y:6,z:z+.1}}},true);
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
      fade.chest.value.set(strike?-4:0,1,0,enabled*1.7);
      const player={kind:'player',id:1,pos:{x:-4,y:0,z:0}};
      const attacker={kind:'ninja',id:2,hp:1,awareness:'alert',targetId:1,attackPhase:'active',
        pos:{x:x*1.5,y:0,z:0},height:1.9};
      fade.updateFringe(camera.position,strike?[player,attacker,actor]:[actor]);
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
    // Opaque reference, waiting guard with no optional fringe, then alert.
    const main=mask(0,hunter), waiting=mask(1,hunter), sprung=mask(1,{...hunter,awareness:'alert'});
    const extra=m=>m.reduce((n,p,i)=>n+Number(p && !main[i]),0);
    const overlap=mask(1,hunter,true),release=mask(1,{...hunter,awareness:'alert'},true);
    hunters.push({kind:spawn.class,x,main:main.reduce((a,b)=>a+b,0),extra:extra(waiting),sprung:extra(sprung),
      overlap:extra(overlap),release:extra(release)});
    scene.remove(mesh);
  }
  chars.dispose();
  // Compare finished colour, not the depth mask. On a broad planar card
  // there are no real silhouettes, even when viewed obliquely. The result
  // should match the same card with the post pen lifted unconditionally.
  const { InkPost }=await import('/src/render/ink/post.ts');
  const post=new InkPost(), flat=new T.Scene(), lift={value:false};
  post.setSize(320,320,1);
  const surface=new T.MeshLambertMaterial({color:0x97836b});
  surface.onBeforeCompile=s=>{
    s.uniforms.lift=lift;
    s.fragmentShader='uniform bool lift;\n'+s.fragmentShader.replace('#include <opaque_fragment>',
      '#include <opaque_fragment>\n if(lift) gl_FragColor.a=0.;');
  };
  fade.bindTree(surface);
  const card=new T.Mesh(new T.PlaneGeometry(20,20),surface);
  flat.add(card,new T.AmbientLight(0xffffff,Math.PI));
  camera.fov=70;camera.updateProjectionMatrix();
  camera.position.set(0,0,4);camera.lookAt(0,0,0);fade.fringe.value=1;
  const finished=(off)=>{
    lift.value=off;
    post.render(renderer,flat,camera,0);
    const pixels=new Uint8Array(320*320*4);
    renderer.readRenderTargetPixels(target,0,0,320,320,pixels);
    return pixels;
  };
  for(const angle of [0,.28,-.31,.43]) {
    card.rotation.y=angle;
    // The last card crosses the depth stop inside the feather.
    fade.chest.value.set(angle*.4,0,angle===.43?-.78:-2,1.7);
    const normal=finished(false), unlined=finished(true);
    if(normal.some((v,i)=>unlined[i]-v>2)) throw Error('Ink around a cut at '+angle);
  }
  card.geometry.dispose();surface.dispose();post.dispose();
  return {rows,hunters,lensCuts,tiltCuts,disk};
}

const server=await createServer({
  server:{host:'127.0.0.1',port:5179,strictPort:true,hmr:false,watch:null},logLevel:'error',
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
  const rim=process.argv.includes('--coarse')?'coarse':'fine';
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/src/render/world/foliageFade.ts?rim=${rim}`);
  const {rows,hunters,lensCuts,tiltCuts,disk}=await page.evaluate(probe);
  console.log('Radial removal (horizontal / vertical, then guarded horizontal / vertical):',disk);
  console.log('Tilted lens removal (near / feather / deeper):',tiltCuts);
  console.log('Off-axis lens removal at 1.6/2.2/2.5/2.8/3.1 m:',lensCuts);
  assert.deepEqual(errors,[]);
  console.table(hunters);
  for(const h of hunters) {
    assert(h.main>0 && (h.x!==0 || h.sprung>0),`Missing rig or ineffective control at ${h.x}`);
    assert(h.extra<=h.sprung,`Guard widened the opening at ${h.x}`);
    assert(h.release===0 && h.overlap===0,`Strike guard ineffective at ${h.x}`);
  }
  console.table(rows);
  for(const {label,name,covered,changed,struck} of rows) {
    assert(covered>0,`${label} ${name} was missing`);
    assert.equal(struck??0,0,`${label} ${name} opened for an attack`);
    if(['between','lens','guard','leaning','near'].includes(label) && name!=='canes-shadow') assert(changed>0,`${label} ${name} stayed opaque`);
    else assert.equal(changed,0,`${label} ${name} changed`);
  }
} finally {
  await browser?.close(); await server.close();
}
