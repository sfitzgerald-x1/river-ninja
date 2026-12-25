import * as T from 'three';
import type { CharacterView, Decor, Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { riverSample } from '../../core/physics';
import { WalkingPaths } from './paths';
import { bridgeWindGap, campReach, cherryDrifts, gateLeaves, leafReach } from './gateLeaves';
import { windAt, windBeforeLanding } from '../vfx/wind';
import { sakuraCamp } from './campfire';
import { snowAt } from '../../core/snow';
import type * as GardenBundle from './gardenBundle';
import type { GardenSeasons } from './gardenSeasons';

// Only shed in stands. Test true distances across bucket boundaries so a
// lone tree on a cliff above the forest cannot borrow density from below.
function canopy(decor:readonly Decor[]) {
  const grid=new Map<string,Decor[]>();
  const trees=decor.filter(d=>d.kind==='pine'||d.kind==='bamboo'||(d.kind==='maple' && d.tag!=='shrub')||d.kind==='blossom');
  for(const d of trees) {
    const key=`${Math.floor(d.pos.x/8)}:${Math.floor(d.pos.z/8)}`;
    if(!grid.has(key)) grid.set(key,[]);
    grid.get(key)!.push(d);
  }
  return trees.filter(d=>{
    // Great trees shed even in a clearing.
    if((d.kind==='maple' && d.tag==='den-maple') || (d.kind==='blossom' && d.scale>=1.65)) return true;
    const {x,y,z}=d.pos;
    let count=0;
    for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) {
      const near=grid.get(`${Math.floor(x/8)+i}:${Math.floor(z/8)+j}`);
      if(near) for(const n of near) {
        if((n.pos.x-x)**2+(n.pos.y-y)**2+(n.pos.z-z)**2<=64 && ++count>=3) return true;
      }
    }
    return false;
  });
}

// Each spray has a fixed number of slots and no JS simulation. Six lobes,
// a folded centre and a short petiole keep the silhouette as the leaf tumbles.
const spray = 84, capacity = 32;
const cherryReach = 44; // 15.3 m crown + wind drift + the 25 m fade
// The solitary den tree shares the existing draw and wind table. Just a
// few curled leaves sit above the many flat ones in the ground print.
function denRain(level:Level,ground:Heightfield,pos:Decor['pos'],seed:number) {
  const slots=30*spray, r=new Rng(seed), m=new T.Matrix4(), buf=new Float32Array(slots*16);
  const well=level.decor.find(d=>d.tag==='heart-well' && Math.hypot(d.pos.x-pos.x,d.pos.z-pos.z)<8)?.pos;
  let count=0;
  for(let i=0;i<slots;i++) {
    const air=i<1920, bank=i>=slots-144;
    const centre=!air && well && i%5===0 ? well : pos;
    const a=r.range(0,Math.PI*2), radius=air?12.8*Math.sqrt(r.next()):r.range(1.2,centre===well?3.7:13);
    const x=bank?pos.x-r.range(14,23):centre.x+radius*Math.cos(a);
    const z=bank?pos.z+r.range(-7,7):centre.z+radius*Math.sin(a);
    if(!ground.inside(x,z)) continue;
    let y=ground.height(x,z);
    if(bank) {
      // A short windrow in the quiet margin, not on the bank or a fall.
      let surface:number|undefined;
      for(const river of level.rivers) {
        const h=riverSample(river,x,z);
        if(!h || h.dist>h.halfWidth-.25 || h.surfaceY<y+.05 || h.surfaceY<pos.y-3) continue;
        surface=h.surfaceY;
        break;
      }
      if(surface===undefined) continue;
      y=surface;
    } else if(Math.abs(y-pos.y)>.12) continue;
    const size=air ? r.range(.047,.176) : r.range(.085,.18);
    const height=air ? r.range(11,17) : 0;
    // Same matrix layout as the other sprays. The final row selects
    // maple, long wind travel, and a flat den leaf (2, not paving's 1).
    m.set(size,r.next(),r.range(.09,.97),x,
      height,0,1,y+r.range(.009,.018),
      0,r.range(.059,.098),0,z,
      0,air?1:0,2,1);
    m.toArray(buf,count++*16);
  }
  return {pos,buf:buf.subarray(0,count*16)};
}
export function mapleLeaves(level: Level, paths = new WalkingPaths(level.paths), camp = sakuraCamp(level.decor), seasons?:GardenSeasons,
  garden?:Pick<typeof GardenBundle,'gardenWeight'|'insideGarden'>) {
  const ground = new Heightfield(level.terrain);
  const overDeck = bridgeWindGap(level);
  const clusters = gateLeaves(level, ground, overDeck);
  // The garden's trunks are solids rather than grove records. Use the same
  // wind and instance budget, with small sprays close to their own canopy.
  if(seasons && garden) for(const {tag,box:{min,max}} of level.solids) {
    const pink=tag==='garden-tree-spring',green=tag==='garden-tree-summer';
    if(!pink && !green && tag!=='garden-tree-autumn') continue;
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
    const pos={x,y:max.y-2.2,z},r=new Rng(Math.round(x*473+z*103)),m=new T.Matrix4();
    const buf=new Float32Array(16*spray);
    let used=0;
    // Summer hardwoods keep their crowns, with just a little old litter.
    for(let i=0;i<(green?20:spray);i++) {
      const air=!green && i<24, a=r.range(0,Math.PI*2),rad=r.range(.42,air?1.9:3.4);
      const u=x+Math.cos(a)*rad,v=z+Math.sin(a)*rad;
      if(garden.gardenWeight(seasons,u,v,pink?2:green?0:1)<.65 || (!air && paths.overlaps(u,v,.16))) continue;
      if(air && !garden.insideGarden(u,v,1.5)) continue;
      const y=ground.height(u,v);
      if(Math.abs(y-pos.y)>.22) continue;
      const n=air ? T.Object3D.DEFAULT_UP : ground.normal(u,v);
      m.set(pink?r.range(.036,.082):r.range(.067,.143),r.next(),r.next(),u,
        air?r.range(4,5.6):0,n.x,n.y,y+.016,
        n.z,r.range(.09,.16),0,v,
        pink?1:green?2:0,0,air?-1:1,1);
      m.toArray(buf,16*used++);
    }
    if(used) clusters.push({pos,buf:buf.subarray(0,16*used)});
  }
  let den:ReturnType<typeof denRain>|undefined, cherry:typeof den;
  for (const { kind, pos, scale, seed, tag } of canopy(level.decor)) {
    // VFX owns snowfall. Summer hardwoods keep their leaves.
    if ((kind==='maple' && tag?.split(' ').includes('summer')) || snowAt(level,pos.y)>0) continue;
    if(kind==='maple' && tag==='den-maple') {
      den=denRain(level,ground,pos,seed);
      clusters.unshift(den);
      continue;
    }
    if(kind==='blossom' && tag==='campfire-cherry') {
      // Reserve a few sprays for the wood even when the giant is in
      // view. No sources over the logs; loose petals can still drift past.
      const r=new Rng(seed), m=new T.Matrix4(), buf=new Float32Array((capacity-2)*spray*16);
      for(let i=0;i<buf.length;i+=16) {
        const a=r.next()*2*Math.PI, radius=scale*Math.sqrt(r.next());
        // The wide fan leans east and north away from the fire.
        const dx=2.15+5.65*radius*Math.cos(a);
        let dz=1.25+4.65*radius*Math.sin(a);
        if((dx+5.6)**2+(dz+5.2)**2<3.1**2) dz=2.5-dz;
        const x=pos.x+dx,z=pos.z+dz;
        m.set(r.range(.048,.113),r.next(),r.range(.62,1),x,
          scale*r.range(3.7,6.1),0,1,ground.height(x,z)+.018,
          0,r.range(.059,.11),0,z,
          1,1,-1,1);
        m.toArray(buf,i);
      }
      cherry={pos,buf};
      continue;
    }
    const sakura=kind==='blossom' && scale>=1.65;
    const species=kind==='maple'?0:kind==='blossom'?1:kind==='bamboo'?2:tag==='cedar'||tag==='cryptomeria'?3:4;
    const glade=pos===camp?.tree.pos;
    const airCount=glade?520:sakura?180:[28,12,2,3,3][species];
    // Reserve 24 sprays for the camp, 16 for other old trees. Ground and
    // air share the existing 32-spray capacity with the maple renderer.
    const r = new Rng(seed), count=glade?24*spray:sakura ? 16*spray : species===0 ? spray : airCount;
    const buf = new Float32Array(16 * count);
    const m = new T.Matrix4();
    const drifts = [r.range(-1.8,1.8),r.range(-1.8,1.8)];
    let used = 0;
    for (let j = 0; j < count; j++) {
      const air = j < airCount;
      const a = r.range(0, 6.28), radius = scale * r.range(.22,species===2 ? .85 : species>=3 ? 1.4 : 2.95);
      let x = pos.x + Math.sin(a) * radius + (air ? 2.6 : .76);
      let z = pos.z + Math.cos(a) * radius * (air || sakura ? .85 : .22) + (air ? 0 : drifts[j%2]);
      if(glade && air) {
        // These are landing sites near the hearth, not wind velocities.
        x+=2.6; z-=3.4;
      } else if(glade && j%4!==0) {
        const u=r.range(-5.1,7.4), band=(j%5)-2;
        x=pos.x+u;
        z=pos.z+.57*Math.sin(u*1.25)-.36*u+2.51*band+r.range(-.48,.48);
      }
      const y = ground.height(x, z) + .027;
      const crown=glade ? scale*r.range(3.2,5.5) : species===2 ? T.MathUtils.clamp(8*scale,6,12)*r.range(.84,.99) : scale*r.range(4.5,7.5);
      if(air && pos.y+crown-y<1) continue;
      const height = air ? pos.y+crown-y : 0;
      // The shader reads the size, phase, hue, start height and terrain normal
      // directly from the instance record. No transient vectors in update().
      const n = air ? T.Object3D.DEFAULT_UP : ground.normal(x, z);
      const size=glade ? r.range(.029,air ? .073 : .069) : species===1 ? r.range(.026,.068)
        : species===2 ? r.range(.081,.159) : species>=3 ? r.range(.059,.091) : r.range(.063,.14);
      m.set(size, r.next(), r.next(), x,
        height, n.x, n.y, y,
        n.z, species===1 ? r.range(.075,.128) : r.range(.11,.175), r.next(), z,
        species,glade?1:0,0,1);
      if ((air || !paths.overlaps(x,z,m.elements[0])) && !overDeck?.(m.elements)) m.toArray(buf, 16*used++);
    }
    const cluster = {pos,buf:buf.subarray(0,16*used)};
    if(sakura) clusters.unshift(cluster);
    else clusters.push(cluster);
  }
  // Small near-ground clusters first: mature crowns can otherwise fill
  // both halves of the buffer before any trail petals get a slot.
  const drifts=cherryDrifts(level,ground);
  if(drifts.length) clusters.unshift(...drifts);
  // The entry camera is already in the second distance band. A whole
  // great-tree spray cannot fit after the nearby small trees have drawn.
  if(cherry) clusters.unshift(cherry);
  // Both active opponents can tell at once, even with a stationary camera.
  const tells=cherry ? [new T.Vector3(),new T.Vector3()] : [];
  const blade = new T.BufferGeometry();
  const points = [0,.14,0], triangles = [];
  const radii = [1,.45,.94,.46,.84,.37,.52,.15,.62,.14,.59,.35,.86,.49,.86,.41];
  for (let i=0; i<16; i++) {
    const a = Math.PI*i/8;
    points.push(Math.sin(a)*radii[i],0,Math.cos(a)*radii[i]);
    triangles.push(0, i+1, 1+(i+1)%16);
  }
  blade.setAttribute('position', new T.Float32BufferAttribute(points,3));
  blade.setIndex(triangles);
  // One shared table of travel to touchdown, indexed by seconds left.
  // Include the slowest great-tree showers (.044 cycles/s, 22.73 s aloft).
  const seconds = 23, before = new Float32Array(2 * (seconds + 1));
  // Falling sprays marked < 0: the garden's stay near their own crown; the
  // campfire cherry's, with the camp's long travel, ride wide. Without a
  // garden the shader source stays exactly as it was.
  const campSpray=seasons ? 'instanceMatrix[2].w<0. && instanceMatrix[1].w>.5' : 'instanceMatrix[2].w<0.';
  const material = new T.ShaderMaterial({
    defines: { ...(den && {DEN_MAPLE:1}), ...(cherry && {CHERRY_FALL:1}), ...(seasons && { GARDEN_SEASONS:1 }) },
    side: T.DoubleSide, uniforms: { tells:{value:tells}, tellCount:{value:0}, time: { value: 0 }, before: { value: before }, gust:{value:new T.Vector2()} },
    vertexShader: `uniform float time; varying vec3 hue;
      uniform vec2 before[${seconds+1}];
      #ifdef CHERRY_FALL
        uniform vec3 tells[2];
        uniform int tellCount;
      #endif
      #ifdef DEN_MAPLE
        uniform vec2 gust;
      #endif
      void main(){
        vec3 p=instanceMatrix[3].xyz;
        float seed=instanceMatrix[1].x, height=instanceMatrix[0].y;
        float phase=seed*6.283, a=phase;
        vec3 q=position*instanceMatrix[0].x;
        float kind=instanceMatrix[0].w;
        if(kind>.5 && length(q.xz)>0.) {
          float width=kind<1.5?.62:kind<2.5?.16:.069;
          vec2 edge=normalize(q.xz);
          q.xz=edge*instanceMatrix[0].x*vec2(width*(1.-.39*edge.y),1.);
          if(kind>1.5) q.y=instanceMatrix[0].x*.27*edge.y*edge.y;
        }
        if(height>0.){
          float rate=instanceMatrix[1].z, t=fract(time*rate+seed);
          float wave=phase+time*(2.1+.92*seed);
          p.y+=height*(1.-t);
          // The centre rides the air. Only the blade rolls and turns.
          float left=min((1.-t)/rate,${seconds}.);
          int k=min(int(left),${seconds-1});
          vec2 travel=mix(before[k],before[k+1],left-float(k));
          travel*=.72+.28*seed;
          float reach=mix(${leafReach},${campReach},instanceMatrix[1].w);${seasons ? `
          #ifdef GARDEN_SEASONS
            if(instanceMatrix[2].w<0. && instanceMatrix[1].w<.5) reach=1.35;
          #endif` : ''}
          #ifdef CHERRY_FALL
            if(${campSpray}) {
              // Start at the branch, catch the breeze, and taper away
              // before reaching the fighters' shoulders.
              reach=2.6;
              travel*=smoothstep(0.,.48,t);
              q*=smoothstep(1.95,3.5+seed,height*(1.-t));
            }
          #endif
          p.xz+=travel*reach*inversesqrt(reach*reach+dot(travel,travel));
          #ifdef DEN_MAPLE
            if(instanceMatrix[2].w>1.5) {
              // A passing gust sweeps a sheet of leaves sideways. Taper
              // at both ends so neither the branch nor the landing moves.
              p.xz+=gust*t*(1.-t)*(9.+3.*sin(wave));
              p.y+=.52*length(gust)*sin(wave)*sin(t*3.14159);
              q*=smoothstep(1.85,3.3,distance(cameraPosition,p));
            }
          #endif
          #ifdef CHERRY_FALL
            if(${campSpray}) q*=smoothstep(2.4,4.5,distance(cameraPosition,p));
            // Test the ray after wind displacement, not the landing site.
            // Protect the head, both hands and the mark over each attacker.
            for(int i=0;i<tellCount;i++) {
              vec3 ray=normalize(p-cameraPosition), target=tells[i]-cameraPosition;
              float gap=length(target-ray*max(0.,dot(ray,target)));
              q*=smoothstep(2.25,2.9,gap);
            }
          #endif
          float dist=distance(cameraPosition,p);
          q*=smoothstep(0.,.05,t)*(1.-smoothstep(.92,1.,t))*smoothstep(1.,2.4,dist)*(1.-smoothstep(19.,25.,dist));
          float roll=wave*1.54;
          q.xy=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*q.xy;
          a+=wave;
        }
        q.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*q.xz;
        if(height==0.) {
          // Gate windrows lie flat; the standard folded midrib is too tall on paving.
          if(instanceMatrix[2].w>.5) q.y=0.;
          q.y-=dot(q.xz,vec2(instanceMatrix[1].y,instanceMatrix[0].z))/max(.4,instanceMatrix[2].y);
        }
        float tint=instanceMatrix[2].x;
        if(kind<.5) hue=mix(vec3(.42,.013,.004),vec3(1.,.54,.026),tint*tint);
        else if(kind<1.5) hue=mix(vec3(.78,.15,.18),vec3(1.,.84,.79),tint);
        else if(kind<2.5) hue=mix(vec3(.048,.106,.047),vec3(.63,.65,.14),tint);
        else if(kind<3.5) hue=mix(vec3(.034,.071,.033),vec3(.49,.24,.061),tint);
        else hue=mix(vec3(.029,.053,.058),vec3(.41,.39,.13),tint);
        #ifdef DEN_MAPLE
          if(instanceMatrix[2].w>1.5) {
            hue=mix(vec3(.71,.036,.004),vec3(1.,.57,.035),tint*tint);
            if(height==0.) q*=1.-smoothstep(18.,25.,distance(cameraPosition,p));
          }
        #endif
        hue*=.87+.28*position.z;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p+q,1.);
      }`,
    fragmentShader: `varying vec3 hue; void main(){
      gl_FragColor=vec4(hue,1.);
      #include <colorspace_fragment>
    }`,
  });
  const slots = Math.min(capacity*spray,clusters.reduce((n,c)=>n+c.buf.length/16,0));
  const mesh = new T.InstancedMesh(blade, material, slots);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.name = 'maple-wind'; mesh.frustumCulled = false; mesh.count = 0;
  const eye = new T.Vector3(Infinity,0,0);
  const wind=den && windAt(0);
  return { mesh, update(camera: T.Vector3,time: number,actors?:readonly CharacterView[]) {
    material.uniforms.time.value = time;
    if(cherry) {
      let n=0;
      if(actors && camera.distanceToSquared(cherry.pos)<cherryReach*cherryReach) for(const a of actors) {
        if(a.kind==='player' || (!a.telegraph && a.attackPhase!=='startup' && a.attackPhase!=='active')) continue;
        if((a.pos.x-cherry.pos.x)**2+(a.pos.z-cherry.pos.z)**2>18*18) continue;
        tells[n++].set(a.pos.x,a.pos.y+1.3,a.pos.z);
        if(n===tells.length) break;
      }
      material.uniforms.tellCount.value=n;
    }
    if(wind && den && camera.distanceToSquared(den.pos)<50*50) {
      windAt(time,wind);
      material.uniforms.gust.value.set(wind.x*wind.gust,wind.z*wind.gust);
    }
    const moved=eye.distanceToSquared(camera)>=1;
    if (mesh.count || moved) windBeforeLanding(time,before);
    if (!moved) return;
    eye.copy(camera);
    let n=0;
    // Give nearby crowns priority when there are more leaves than slots.
    for(let band=0; band<2 && n<slots; band++) {
      for (let i=0; i<clusters.length && n<slots; i++) {
        const c=clusters[i], d=eye.distanceToSquared(c.pos);
        // A den leaf can lie 24 m from its tree and fades out at 25 m.
        if(c===cherry) {
          if(band!==0 || d>cherryReach*cherryReach) continue;
        } else if (c===den ? (d>49*49 || band!==0) : (d>27*27 || (d>13*13 ? 1 : 0)!==band)) continue;
        if(n+c.buf.length/16>slots) continue;
        mesh.instanceMatrix.array.set(c.buf, n*16);
        n+=c.buf.length/16;
      }
    }
    mesh.count=n;
    mesh.visible=n>0;
    if(n) mesh.instanceMatrix.needsUpdate=true;
  }};
}
