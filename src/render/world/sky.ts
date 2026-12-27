import * as T from 'three';
import {morning} from './dawn';
import {look} from '../look/state';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Backdrop, Level } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Crossing } from './toll';

/** A viewer can supply its own fog until it restores the original density.
 * Never stack survey attenuation on top of that override. */
export function surveyFog(fog: T.FogExp2) {
  const base = fog.density;
  let applied = base;
  return (height: number, overview?: boolean) => {
    if (fog.density !== applied && fog.density !== base) return;
    fog.density = applied = surveyDensity(base, height, overview);
  };
}

/** Keep ground-level contrast intact. A survey camera can opt in explicitly;
 * otherwise thin the mist progressively on the climb to a whole-valley view. */
export function surveyDensity(base: number, height: number, overview?: boolean) {
  if (overview !== undefined) return overview ? base * .12 : base;
  const high = T.MathUtils.smoothstep(height, 75, 215);
  return T.MathUtils.lerp(base, Math.min(base, .27 / Math.max(1,height)), high);
}

// Only the atmosphere follows the eye. The passes and peaks are stationary geometry.
export function skydome(b: Backdrop) {
  const sky = new T.Mesh(new T.SphereGeometry(2000, 36, 18), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: {
      ...(morning()?{reedLight:look!.enabled,daylight:look!.daylight.weights}:{}),
      sun: { value: new T.Vector3().copy(b.sunDir).normalize() },
      accent: { value: new T.Color(b.accent) }, paper: { value: new T.Color(b.paper) },
    },
    vertexShader: `varying vec3 ray;
      void main(){ray=position; gl_Position=(projectionMatrix*modelViewMatrix*vec4(position,1.)).xyww;}`,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 sun,accent,paper;
      ${morning()?'uniform bool reedLight; uniform vec4 daylight;':''}
      void main(){
        vec3 d=normalize(ray); float dist=length(d-sun);
        vec3 col=mix(paper,vec3(.59,.65,.71),smoothstep(-.09,.88,d.y));
        col+=vec3(.18,.105,.04)*exp(-dist*4.5);
        col=mix(col,accent+vec3(.13,.064,.02),1.-smoothstep(.041,.044,dist));
        ${morning()?`float dawn=reedLight?daylight.x:0.;
        col=mix(col,mix(vec3(1.,.484,.254),vec3(.305,.55,.856),smoothstep(.32,.78,d.y)),.83*dawn);
        col+=dawn*vec3(.23,.18,.12)*(1.-smoothstep(.001,.0045,abs(dist-.042)));
        if(reedLight && daylight.y+daylight.z>0.) {
          vec3 blue=mix(vec3(.54,.84,1.),vec3(.034,.315,.81),smoothstep(.01,.62,d.y));
          vec3 apricot=mix(vec3(1.,.64,.18),vec3(1.,.307,.073),smoothstep(.13,.44,d.y));
          apricot=mix(apricot,vec3(.72,.25,.253),smoothstep(.34,.61,d.y+.08*min(1.,dist)));
          apricot=mix(apricot,vec3(.39,.257,.396),smoothstep(.68,.94,d.y));
          float disc=1.-smoothstep(.041,.044,dist);
          blue+=vec3(.83,.69,.47)*(disc+.45*exp(-dist*5.));
          apricot+=vec3(.39,.89,.76)*disc+vec3(.34,.35,.095)*exp(-dist*3.6);
          col+=(blue-col)*daylight.y+(apricot-col)*daylight.z;
        }
        `:''}
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  }));
  // Draw the atmosphere last among opaque surfaces. Terrain and architecture
  // already have depth, so hidden sky and mountain fragments are rejected.
  sky.renderOrder = 101;
  return sky;
}

/** Journey's closed gate and its water arch. The shorter Ascent uses the
 * same timber kit, but has neither this valley mouth nor the mountain leg. */
export function rearValley(level: Level) {
  const gate=level.solids.find(s=>s.group===1300 && s.tag==='gatehouse');
  if(!gate || !level.solids.some(s=>s.leg===4)) return;
  const {min,max}=gate.box;
  return new T.Vector2((min.x+max.x)*.5+4,min.z-1);
}

// Offset the saddle from one ridge to the next, like overlapping brush
// strokes. The blue at each crest drains into paper below it. All three
// folds share the first mountain belt's material and depth pass.
function valleyFolds(belt:T.BufferGeometry,axis:number,edge:number) {
  const parts=[belt], paper=new T.Color('#e2e9ed'), tint=new T.Color();
  for(const [setback,notch,peak,ink] of [[18,.23,1.08,0x344858],[52,-.22,1.18,0x526676],[103,.16,1.31,0x8598a6]]) {
    const slices=88, steps=6, g=new T.PlaneGeometry(1,1,slices,steps);
    const p=g.attributes.position, colors=new Float32Array(p.count*3), rock=new T.Color(ink);
    const span=setback+39;
    for(let i=0;i<=slices;i++) {
      const u=2*i/slices-1, a=u+setback;
      const spur=.064*Math.sin(a*13)+.026*Math.cos(a*29)+.009*Math.sin(a*83);
      const shoulder=T.MathUtils.smoothstep(Math.abs(u-notch),0,.54);
      const crest=(peak-.65+.65*shoulder+spur)*(1-T.MathUtils.smoothstep(Math.abs(u),.65,1));
      for(let j=0;j<=steps;j++) {
        const id=i+j*(slices+1), f=j/steps;
        const h=crest-f*(crest+.18);
        const fold=.065*Math.sin(22*a+f*4)+.036*Math.sin(53*a-f*7);
        p.setXYZ(id,axis+span*(u-.12*f*notch),9+span*h,edge-setback+span*(.18*f-.04*Math.sin(12*a)));
        const haze=1-T.MathUtils.smoothstep(h+fold,.15,.84);
        tint.copy(rock).lerp(paper,.79*haze+.11+fold).toArray(colors,id*3);
      }
    }
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    // Keep the plane's uniform light: a hard specular-looking vertical
    // stripe on each narrow fold would read as a waterfall.
    parts.push(g);
  }
  const merged=mergeGeometries(parts);
  for(const g of parts) g.dispose();
  return merged;
}

// Keep other valleys and the flanking peaks intact. The lip's fall volume
// gives the centre, width and direction of the pass even without a fort.
function hilltop(level:Level) {
  const edge=level.zones.find(z=>z.kind==='killVolume' && z.tag==='hilltop edge');
  if(!edge) return;
  const {min,max}=edge.box;
  const side=max.z-level.bounds.max.z > level.bounds.min.z-min.z ? 1 : -1;
  return {x:(min.x+max.x)*.5,y:max.y,z:side>0?max.z:min.z,side,width:max.x-min.x};
}

/** Steep folded foothills outside the playable heightfield. Each belt has its own
 * saddles, depth, and fog so the silhouettes shift against one another in flight. */
export function mountains(level: Level, ridge?: {x:number;y:number}) {
  const { terrain: t, backdrop: b } = level;
  const w = (t.cols - 1) * t.cellSize / 2, d = (t.rows - 1) * t.cellSize / 2;
  const seed = new Rng(b.seed), bands = [], pass=hilltop(level);
  const garden=ridge??level.decor.find(d=>d.leg===4 && d.tag==='snow-sakura')?.pos;
  for (let layer = 0; layer < 3; layer++) {
    const slices = 420, steps = 16, g = new T.PlaneGeometry(1, 1, slices, steps);
    const p = g.attributes.position, phase = seed.range(0, 6.28);
    const colors = new Float32Array(3 * p.count);
    const rock = new T.Color(['#445b78', '#526f8e', '#7089a3'][layer]), mistColor = new T.Color('#d8e0e1'), tint = new T.Color();
    for (let j = 0; j <= slices; j++) {
      const theta = (j % slices) / slices * 2 * Math.PI, x = Math.cos(theta), z = Math.sin(theta);
      const edge = Math.min(w / Math.abs(x), d / Math.abs(z));
      const range = 1 + .57 * layer;
      for (let k = 0; k <= steps; k++) {
        const f = k / steps, id = j + k * (slices + 1);
        const a = theta + phase + f * .15;
        const relief = .55 + .29 * Math.sin(7 * a) + .19 * Math.sin(13 * a + phase) + .084 * Math.cos(31 * a) + .033 * Math.sin(89 * a);
        const radius = edge + layer * 100 + range * (-2 + 115 * f + 4 * Math.sin(27 * a) * Math.sin(f * Math.PI));
        let height = range * ((46 + layer * 21) * relief * (1 - Math.abs(.5 - f) * 2) - 9 - 60 * Math.abs(.5 - f) ** 4);
        const px=t.originX+w+x*radius, pz=t.originZ+d+z*radius;
        if(pass) {
          const behind=(pz-pass.z)*pass.side;
          // Open a shallow saddle behind the last terrace, leaving pale
          // receding ridges on either side of a broad reserve of paper.
          const angle=Math.abs(px-pass.x)/Math.max(1,behind+.25*pass.width);
          const recess=T.MathUtils.smoothstep(behind,0,55)*(1-T.MathUtils.smoothstep(angle,.08,.94));
          height-=recess*Math.max(0,height-pass.y)*.66;
        }
        // Journey's summit falls away on both sides of the temple. Carry
        // the nearest distant ridge through those saddles, behind the end
        // of the heightfield. Keep the central dip clear of the sun.
        if(garden && layer===0 && pz>level.bounds.max.z) {
          const u=px-garden.x;
          const fold=8*Math.sin(u*.068)+5*Math.cos(u*.131)+3*Math.sin(1.83*j+phase);
          const shoulder=1-T.MathUtils.smoothstep(Math.abs(u),110,160);
          const crest=garden.y+36+fold+31*T.MathUtils.smoothstep(Math.abs(u),28,86);
          height=Math.max(height,shoulder*(1-Math.abs(2*f-1))*crest);
        }
        // The last wash behind Journey's side fields. Lift only the upper
        // parts of the three existing sky belts, never the terrain lip or
        // the valley ends. Offset the mass of each layer from the one below.
        if(level.farTerrain?.length) {
          const side=T.MathUtils.smoothstep(Math.abs(px),145,191)*(1-T.MathUtils.smoothstep(pz,690,860));
          const q=pz+.51*Math.abs(px)+64*Math.sign(px);
          const peaks=10*Math.sin(.044*q+.55*Math.sin(.065*q))+5*Math.cos(.103*q+.013*px)
            +3*Math.sin(q*.226+px*.17)+18*Math.sin(pz*.025+px*.041);
          const lift=65+20*layer+peaks+.5*T.MathUtils.clamp(14+pz*.087,4,75);
          height+=side*T.MathUtils.smoothstep(height,-4,23)**1.8*lift;
        }
        p.setXYZ(id, px, height, pz);
        const mist = Math.exp(-Math.max(0, height) / 17) * .65;
        tint.copy(rock).lerp(mistColor, mist).toArray(colors, id * 3);
      }
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, fog: false });
    const layered=!!level.farTerrain?.length;
    material.customProgramCacheKey=()=>layered ? 'wash' : 'mountains';
    material.onBeforeCompile = shader => {
      if(layered) {
        // The belts are untextured. Bake their former uniform into the
        // spare UV so a single submission keeps all three washes.
        shader.vertexShader='varying float beltTint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n beltTint=uv.x;');
        shader.fragmentShader='varying float beltTint;\n'+shader.fragmentShader;
      }
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        // At higher eye levels let distant summits dissolve into the
        // same pale air as the valley; keep the lower ridges readable.
        float height=smoothstep(16.,75.,cameraPosition.y);
        float haze = 1.0-exp(-length(vViewPosition)*(.00355+.00185*height));
        outgoingLight=mix(outgoingLight,vec3(.9,.9,.88),haze);
        ${layered?`
          vec3 world=cameraPosition-vViewPosition*mat3(viewMatrix);
          float side=smoothstep(145.,191.,abs(world.x))*(1.-smoothstep(690.,860.,world.z));
          float lift=world.y+13.*sin(length(vViewPosition)*.071);
          float tint=min(.975,beltTint+.36*(1.-smoothstep(87.,172.,lift)));
          outgoingLight=mix(outgoingLight,mix(vec3(.128,.214,.29),vec3(.89,.909,.914),tint),side);` : ''}
        #include <opaque_fragment>`);
    };
    const rear=layer===0 && rearValley(level);
    const belt = new T.Mesh(rear ? valleyFolds(g,rear.x,t.originZ) : g, material);
    belt.renderOrder = 100;
    if(layered) {
      const uv=belt.geometry.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setX(i,.61+.094*layer);
    }
    bands.push(belt);
  }
  if(level.farTerrain?.length) {
    // All encircle the camera. Same depth order and triangles; the two
    // released calls carry the nearer west and east hillside woods.
    const joined=mergeGeometries(bands.map(b=>b.geometry));
    for(const band of bands) {
      band.geometry.dispose();
      if(band!==bands[0])band.material.dispose();
    }
    bands[0].geometry=joined;
    return [bands[0]];
  }
  return bands;
}

export function mist(level: Level, field: T.Texture, toll?:Crossing) {
  const clouds: { pos: { x: number; y: number; z: number }; scale: number; tag?:string }[] = level.decor.filter(d => d.kind === 'mist');
  const pass=hilltop(level);
  if(pass) {
    // Long torn washes below the peaks. The first sheet floats just
    // beyond the drop; none of them overlaps a playable landing.
    for(let j=-3;j<=3;j++) clouds.push({
      pos:{x:pass.x+j*pass.width*.31,y:pass.y+5+3*Math.sin(j*2.37),z:pass.z+pass.side*(71+16*Math.cos(j*3))},
      scale:3.4+.48*Math.sin(j*4.1),tag:'river-veil',
    });
  }
  if(toll) {
    // Low reed haze, then lighter bands behind the stockade. The far
    // reach borrows the actual plunge and shelf heights, not the gate.
    const bank=toll.bridge.box.min,z=toll.z,y=toll.bridge.box.max.y;
    const veil=(x:number,y:number,z:number,scale:number)=>clouds.push({pos:{x,y,z},scale,tag:'river-veil'});
    veil(toll.x,y-.86,z+19,.73); veil(toll.x,y-.92,z-18,.65);
    veil(bank.x-9,y+1.3,z+38,1.18); veil(bank.x-46,y+2.1,z,1.52);
    veil(bank.x-44,y+4.1,z+22,1.26);
    for(const {foot,halfWidth} of level.falls??[]) if(Math.hypot(foot.x-toll.x,foot.z-z)<120)
      veil(foot.x,foot.y+2,foot.z-halfWidth*1.7,1.33);
  }
  // Trace the course of the river down from the upper courts. Keep
  // spray below the lip, not across the walk or the gate silhouettes.
  for(const {foot,halfWidth} of level.falls??[]) {
    if(toll && Math.hypot(foot.x-toll.x,foot.z-toll.z)<120) continue;
    for(const side of [-1,1]) clouds.push({pos:{x:foot.x+side*halfWidth*1.7,y:foot.y+2,z:foot.z},
      scale:1.21, tag:'river-veil'});
  }
  // Low billows of spray at the transition from a steep drop to a pool.
  for (const { points, surfaceY, widths } of level.rivers) {
    const steep = (i: number) => i + 1 < points.length && surfaceY[i] - surfaceY[i + 1] >
      Math.hypot(points[i].x - points[i + 1].x, points[i].y - points[i + 1].y);
    for (let i = 1; i < points.length; i++) if (steep(i - 1) && !steep(i)) {
      for (let j = -2; j <= 2; j++) clouds.push({
        pos: { x: points[i].x + widths[i] * j * .23, y: surfaceY[i] + Math.abs(j) * .38, z: points[i].y },
        scale: .54 + .17 * Math.cos(j * 2),
      });
    }
  }
  const material = new T.ShaderMaterial({
    uniforms: { field: { value: field }, time: { value: 0 },
      ...(morning()?{reedLight:look!.enabled,daylight:look!.daylight.weights}:{}) },
    transparent: true, depthWrite: false, side: T.FrontSide,
    vertexShader: `varying vec3 p,unit,cold;
      void main(){
        cold=instanceColor;
        unit=position; vec4 v=instanceMatrix*vec4(position,1.); p=v.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*v;
      }`,
    fragmentShader: `${morning()?'uniform bool reedLight; uniform vec4 daylight;':''}varying vec3 p,unit,cold; uniform sampler2D field; uniform float time;
      void main(){
        float w=texture2D(field,p.xz*.041+vec2(time*.009,0.)).r;
        vec3 view=normalize(cameraPosition-p);
        float soft=max(0.,dot(unit,normalize(view*vec3(.5,2.86,1.))));
        float a=soft*soft*w*.34*smoothstep(6.,24.,length(cameraPosition-p));
        if(cold.g>.5) {
          float tear=texture2D(field,p.xz*.077+vec2(p.y*.16,-time*.014)).g;
          float stroke=smoothstep(.12,.73,w+.64*(tear-.48)-.32*abs(unit.y));
          gl_FragColor=vec4(vec3(.84,.89,.88),.51*soft*stroke*smoothstep(15.,41.,length(cameraPosition-p)));
        } else gl_FragColor=vec4(mix(vec3(.97,.94,.91),vec3(.25,.59,.92),cold.r),a*(1.+1.51*cold.r));
        ${morning()?`if(reedLight) gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(1.,.725,.442),.65*daylight.x);`:''}
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 16, 10), material, clouds.length);
  const m = new T.Matrix4();
  mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(clouds.length*3),3);
  clouds.forEach(({ scale: s, pos, tag }, i) => {
    const cold=tag==='ronin',veil=tag==='river-veil';
    mesh.instanceColor!.setXYZ(i,cold?1:0,veil?1:0,0);
    if(veil) mesh.setMatrixAt(i,m.makeScale(10*s,2.03*s,14*s).setPosition(pos.x,pos.y,pos.z));
    else mesh.setMatrixAt(i,m.makeScale(16*s,(cold?1.6:2.8)*s,8*s).setPosition(pos.x,pos.y+(cold?.48:1)*s,pos.z));
  });
  return mesh;
}
