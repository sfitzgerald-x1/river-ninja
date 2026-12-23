// node src/poc/world-art/surfaceSweep.mjs [output directory]
// Run away from a live dev server. No game branches, flags or instrumentation.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const out=process.argv[2]??'shots/surface-sweep';
await mkdir(out,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:5179,strictPort:true,hmr:false}});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({headless:true,args:['--enable-gpu','--use-angle=metal']});
  for(const seed of [1,42]) {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e));
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
    await page.route('**/probe.html',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
    await page.goto('http://127.0.0.1:5179/probe.html');
    const report=await page.evaluate(async seed=>{
      const T=await import('/node_modules/three/build/three.module.js');
      const {buildAscent}=await import('/src/world/ascent/build.ts');
      const {inkField,washMaterial}=await import('/src/render/world/pigment.ts');
      const {surfaces}=await import('/src/poc/world-art/surfaceMeshes.mjs');
      const {inspect}=await import('/src/poc/world-art/planes.mjs');
      const level=buildAscent(seed),pieces=surfaces(level,seed===42);
      const overlaps=inspect(pieces);
      // Include intersecting bounds independently of the plane check:
      // two nearly flush layers can compete even without exact coplanarity.
      const blocks=[false,true].map(village=>pieces.filter(p=>p.name.startsWith('village-')===village));
      // Orthographic dolly: move forward 23 mm between frames, keeping every
      // pixel on exactly the same world ray (no resampling of grain or edges).
      // Reverse submission at the new pose, then offset the viewport by
      // (2,2) pixels. Preserve derivative quads: shifting by a single pixel
      // changes fwidth() on every brush stroke. Test 1px checker/stripe
      // patterns separately by spatial periodicity below.
      const size=64,cols=12,width=cols*size;
      const renderer=new T.WebGLRenderer({antialias:false});
      const target=new T.WebGLRenderTarget(width,width);
      target.texture.colorSpace=T.SRGBColorSpace;
      renderer.autoClear=false;renderer.setRenderTarget(target);
      const scene=new T.Scene(),camera=new T.OrthographicCamera();
      scene.fog=new T.FogExp2('#f3f1eb',0);
      const material=washMaterial(inkField(level.backdrop.seed),level.backdrop);
      const light=new T.DirectionalLight('#fff6ea',2.1);light.position.copy(level.backdrop.sunDir);
      scene.add(light,new T.HemisphereLight('#fffaf2','#9dafc0',1.96));
      function mesh(p) {
        if(p.mesh) return p.mesh;
        const m=p.mesh=new T.Mesh(p.geo,material);m.frustumCulled=false;
        const g=p.geo;
        if(!g.index) g.setIndex(Array.from({length:g.attributes.position.count},(_,j)=>j));
        p.forward=g.index;p.reverse=g.index.clone();
        const a=p.reverse.array;
        for(let i=0;i<a.length;i+=3) a.set(g.index.array.subarray(i,i+3),a.length-3-i);
        return m;
      }
      const jobs=[];
      for(const p of pieces) {
        const neighbors=[p];
        for(const q of blocks[+p.name.startsWith('village-')]) if(q!==p&&p.box.intersectsBox(q.box)) neighbors.push(q);
        const center=p.box.getCenter(new T.Vector3()),span=p.box.getSize(new T.Vector3());
        // Also scan the isolated piece: a larger neighbor may hide it from
        // some directions. Fit depth separately to avoid slicing a neighbor
        // with a moving near/far plane and mistaking the cut for flicker.
        const groups=neighbors.length===1?[neighbors]:[[p],neighbors];
        for(const group of groups) {
          const range=Math.max(...group.map(q=>q.box.getBoundingSphere(new T.Sphere()).radius+q.box.getCenter(new T.Vector3()).distanceTo(center)));
          for(let axis=0;axis<3;axis++) for(const sign of [-1,1]) for(const angle of [0,.31,-.51]) {
            const n=new T.Vector3().setComponent(axis,sign).setComponent((axis+1)%3,angle).setComponent((axis+2)%3,.07+angle*.53).normalize();
            const diameter=Math.max(.01,span.length());
            jobs.push({name:p.name,center,group,range,n,axis,sign,angle,radius:diameter*(angle===0?.57:angle>0?.39:.72)});
          }
        }
      }
      const buffers=Array.from({length:4},()=>new Uint8Array(width*width*4));
      const flags=[],edges=[];
      let frames=0;
      function delta(a,b,i,j=i) {
        return Math.max(Math.abs(a[i]-b[j]),Math.abs(a[i+1]-b[j+1]),Math.abs(a[i+2]-b[j+2]))>=16;
      }
      function bands(rgb,origin,dx,dy) {
        const sign=Math.sign(rgb[origin]-rgb[origin+dx]);
        const alternate=(rgb[origin+dy]-rgb[origin+dy+dx])*sign<0;
        for(let y=0;y<6;y++) {
          const polarity=alternate&&y%2?-sign:sign;
          for(let x=0;x<5;x++) {
            const k=origin+y*dy+x*dx;
            if((rgb[k]-rgb[k+dx])*(x%2?-polarity:polarity)<16) return false;
          }
        }
        return true;
      }
      function draw({center,group,n,radius,range},frame,x,y) {
        frames++;
        renderer.setViewport(x,y,size,size);
        const distance=range+radius+3;
        camera.position.copy(center).addScaledVector(n,distance+(frame===0?.023:0));
        camera.lookAt(center);camera.right=camera.top=radius;camera.bottom=camera.left=-radius;
        camera.near=.01;camera.far=distance*2;camera.updateProjectionMatrix();
        for(const [i,p] of group.entries()) {
          const m=mesh(p);p.geo.setIndex(frame===2?p.reverse:p.forward);
          m.renderOrder=frame===2?-i:i;scene.add(m);
        }
        renderer.render(scene,camera);
        for(const p of group) scene.remove(p.mesh);
      }
      // A row of slats may be a pixel wide at this scale. Only flag a
      // repeating pattern if its phase actually flips on the same world
      // rays when we shift by one pixel along the periodic axis.
      const shifted=new Uint8Array(size*size*4);
      function phaseFlips(job,original,base,sites,vertical) {
        if(sites.length<4) return 0;
        const x=vertical?0:1,y=vertical?1:0;
        renderer.clear();draw(job,1,x,y);
        renderer.readRenderTargetPixels(target,x,y,size,size,shifted);
        let flips=0;
        for(const [u,v] of sites) {
          const i=base+4*(v*width+u)+1,j=4*(v*size+u)+1;
          const contrast=original[i]-original[i+(vertical?width*4:4)];
          if((shifted[j]-shifted[j+(vertical?size*4:4)])*Math.sign(contrast)<=-16) flips++;
        }
        return flips;
      }
      for(let start=0;start<jobs.length;start+=cols*cols) {
        const batch=jobs.slice(start,start+cols*cols);
        for(const [frame,pixels] of buffers.entries()) {
          renderer.clear();
          const shift=frame===3?2:0;
          for(const [tile,job] of batch.entries()) draw(job,frame,tile%cols*size+shift,Math.floor(tile/cols)*size+shift);
          renderer.readRenderTargetPixels(target,0,0,width,width,pixels);
        }
        const [a,b,c,d]=buffers;
        for(const [tile,{name,axis,sign,angle,group}] of batch.entries()) {
          const base=4*(tile%cols*size+Math.floor(tile/cols)*size*width);
          const rows=[],columns=[];
          let flicker=0,stipple=0,order=0,screen=0,x0=size,x1=0,y0=size,y1=0;
          for(let y=1;y<size-2;y++) for(let x=1;x<size-2;x++) {
            const i=base+4*(y*width+x);
            // Sample a 6x6 neighborhood for alternating light/dark bands
            // repeated at the same phase, or alternating phase (checker).
            if(x<=size-6&&y<=size-6&&Math.abs(b[i+1]-b[i+5])>=20&&bands(b,i+1,4,4*width)) columns.push([x,y]);
            if(x<=size-6&&y<=size-6&&Math.abs(b[i+1]-b[i+1+4*width])>=20&&bands(b,i+1,4*width,4)) rows.push([x,y]);
            const moved=delta(a,b,i),changed=delta(b,c,i),locked=delta(b,d,i,i+8*(1+width));
            if(!moved&&!changed&&!locked) continue;
            if(moved) flicker++;
            if(changed) order++;
            if(locked) screen++;
            x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
            for(const step of [4,width*4]) {
              if((b[i+1]-b[i+1-step])*(b[i+1]-b[i+1+step])>256) {stipple++;break;}
            }
          }
          const periodic=phaseFlips(batch[tile],b,base,columns,false)+phaseFlips(batch[tile],b,base,rows,true);
          if(Math.max(flicker,order,screen)<12&&stipple<6&&periodic<4) continue;
          // A single raster row/column can land exactly on a face boundary.
          // Retain these candidates in JSON for inspection. A geometric
          // overlap still fails the run, even if narrower than a pixel.
          const result=periodic<4&&(x0===x1||y0===y1)?edges:flags;
          result.push({name,axis,sign,angle,group:group.map(q=>q.name),flicker,order,screen,stipple,periodic,bounds:x1>=x0?[x0,y0,x1,y1]:null});
        }
      }
      if(renderer.getContext().isContextLost()) throw Error('lost WebGL context');
      const summary={seed,solids:level.solids.length,pieces:pieces.length,views:jobs.length,frames,edges:edges.length,screen:flags.filter(f=>f.screen>=12).length,
        overlapPairs:overlaps.length,area:overlaps.reduce((s,b)=>s+b.area,0),
        flicker:flags.filter(f=>f.flicker>=12).length,stipple:flags.filter(f=>f.stipple>=6||f.periodic>=4).length,order:flags.filter(f=>f.order>=12).length};
      return {summary,names:pieces.map(p=>p.name),flags,edges,overlaps};
    },seed);
    if(errors.length) throw Error(errors.join('\n'));
    console.log(report.summary);
    await writeFile(join(out,`seed-${seed}.json`),JSON.stringify(report));
    if(report.overlaps.length||report.flags.length) process.exitCode=1;
    await page.close();
  }
} finally {await browser?.close();await server.close();}
