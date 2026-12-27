import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { inValleyEdgeMask, VALLEY_EDGE_MASK } from '../../world/valleyEdgeMask';
import { jz, STRETCH_OF, unjz } from '../../world/stretchRecord';
import type { readForest } from './nature';
import { farShape, rimY } from './farRibs';
import { forestReach, type ViewPlanes } from './range';
import { sendUsed } from './sendUsed';

/** The side fields and the shared, inaccessible top edge only. These are
 * neither level decor nor regular forest stems: no collider, shadow, pond
 * proxy or occlusion. Sample grid posts so the root sits on the drawn mesh. */
export function crestPines(level:Level) {
  const rows:{x:number;y:number;z:number;h:number;scale:number;yaw:number}[]=[];
  if(!level.farTerrain?.length) return rows;
  const main=new Heightfield(level.terrain), cuts=STRETCH_OF.get(level)?.cuts;
  for(const sign of [-1,1]) {
    const edge=sign<0 ? level.terrain.originX : main.maxX;
    const side=level.farTerrain.find(f=>sign<0 ? f.originX+(f.cols-1)*f.cellSize===edge : f.originX===edge);
    const seed=level.backdrop.seed ^ (sign<0?0x4811:0x7321);
    const original=new Rng(seed);
    // Choose the places on the level's own field, stand on the drawn one.
    const drawn=side && new Heightfield(farShape({farTerrain:[side]})[0]);
    for(const field of [main,...(side?[new Heightfield(side)]:[])]) {
      const {originZ,cellSize,cols}=field.data;
      const far=field!==main;
      // Keep negative space between groups. The distant fold can carry
      // trees past the village, but leave the summit axis and temple clear.
      const end=Math.min(field.maxZ-10,jz(far?755:VALLEY_EDGE_MASK.z1,level));
      // Extra near groups must not advance the stream used by the far
      // field: its groves south of the first cut should stay put.
      let rng=original;
      for(let start=originZ+21;start<end-23;start+=rng.range(31,65)) {
        if(!far && start>=VALLEY_EDGE_MASK.z1-23 && rng===original) rng=new Rng(seed^0x91a3);
        const count=rng.int(3,7), size=rng.range(6.6,11.6);
        let lastRow=-1;
        for(let j=0;j<count;j++) {
          const row=Math.round((start+3.6*j+rng.range(-.6,.6)-originZ)/cellSize);
          // On the coarse (4 m) field two neighbours can round to one post.
          if(row===lastRow) continue;
          lastRow=row;
          const z=originZ+row*cellSize;
          let i=sign<0?0:cols-1;
          if(far) {
            // Follow the actual high point, not the old nominal 40 m setback.
            for(let k=1;k<cols;k++) if(field.vertex(k,row)>field.vertex(i,row)) i=k;
            i-=sign*rng.int(0,2);
            if(i<0 || i>=cols) continue;
          }
          const x=field.data.originX+i*cellSize,y=field.vertex(i,row);
          if(far ? sign*(x-edge)<VALLEY_EDGE_MASK.farSetback : y-main.height(x-sign*12,z)<=24) continue;
          if(y-main.height(0,z)<=36 || Math.abs(field.vertex(i,row-1)-field.vertex(i,row+1))>3.8*cellSize) continue;
          if(level.forts.some(({bounds:{min,max}})=>x>min.x-20 && x<max.x+20 && z>min.z-20 && z<max.z+20)) continue;
          // Consume this post's random samples before masking it so a changed
          // keep-out doesn't redistribute every subsequent grove on this side.
          const h=size*rng.range(.54,1.13), scale=h*rng.range(.84,1.47), yaw=rng.range(0,Math.PI*2);
          if(rng!==original && cuts && z<=cuts[0].z) continue;
          if(far || inValleyEdgeMask(x,cuts?unjz(z,cuts):z)) rows.push({x,y:far?drawn!.vertex(i,row):rimY(x,z,y),z,h,scale,yaw});
        }
      }
    }
  }
  return rows;
}

/** Keep the kit's real trunk forks, needle geometry and alpha cutouts. Both
 * parts use the same distant ink value, so they fit in one instanced draw. */
export function crestStand(rows:ReturnType<typeof crestPines>,kit:Awaited<ReturnType<typeof readForest>>) {
  const pine=kit.variants.get('Pine_5');
  if(!pine || !rows.length) return;
  const pos:number[]=[], uv:number[]=[], indices:number[]=[];
  let map:T.Texture|null=null;
  for(const {geometry:g,material:m} of pine) {
    const {position:p,uv:t}=g.attributes, offset=pos.length/3;
    if(m.alphaTest && m instanceof T.MeshLambertMaterial) map=m.map;
    for(let i=0;i<p.count;i++) {
      // build-nature grafts pines at .33 of a gameplay tree's height.
      // No separate collision bole here: extend the kit trunk to the soil.
      pos.push(p.getX(i),(p.getY(i)-.33)/.67,p.getZ(i));
      if(m.alphaTest) uv.push(t.getX(i),t.getY(i)); else uv.push(-1,0);
    }
    for(let i=0;i<(g.index?.count??p.count);i+=3) {
      const a=g.index?.getX(i)??i,b=g.index?.getX(i+1)??i+1,c=g.index?.getX(i+2)??i+2;
      if(!m.alphaTest && Math.max(p.getY(a),p.getY(b),p.getY(c))<.46) continue;
      indices.push(offset+a,offset+b,offset+c);
    }
    // Pine_5's lower wood is a narrow insertion peg. The rim has no
    // planted bole to hide it. Replace it within the same indexed draw.
    if(!m.alphaTest) {
      const base=pos.length/3;
      for(let i=0;i<8;i++) {
        const a=i*Math.PI/4,x=Math.cos(a),z=Math.sin(a),k=base+i*2,n=base+(i+1)%8*2;
        pos.push(.024*x,-.03,.024*z,.012*x,.38,.012*z);
        uv.push(-1,0,-1,0);
        indices.push(k,k+1,n,n,k+1,n+1);
      }
    }
  }
  if(!map) return;
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  // The forest owns the needle map. Unlike the close crowns, the rim keeps
  // its blue-grey silhouette well beyond the normal tree handoff.
  const ink=new T.MeshBasicMaterial({color:0x223944,map,side:T.DoubleSide,fog:false});
  ink.onBeforeCompile=shader=>{
    // Radial haze: a tree must not darken as the player turns it towards
    // the edge of the screen. The farther fold gets a thinner grey wash.
    shader.vertexShader='varying float density;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 root=instanceMatrix[3].xyz;
      vec3 delta=root-cameraPosition;
      float pigment=mix(.93,.61,smoothstep(150.,173.,abs(root.x)));
      density=pigment*exp(-.000013*dot(delta,delta));`);
    shader.fragmentShader='varying float density;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      if(vMapUv.x>=0. && texture2D(map,vMapUv).a<.33) discard;
      diffuseColor.rgb=mix(vec3(.90,.915,.91),diffuseColor.rgb,density);`);
  };
  const mesh=new T.InstancedMesh(geometry,ink,rows.length);
  mesh.name='Crest pines'; mesh.frustumCulled=false;
  const instances=rows.map(({x,y,z,h,scale,yaw})=>{
    const matrix=new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3(scale,h,scale)).setPosition(x,y-.76,z);
    return {matrix,sphere:geometry.boundingSphere!.clone().applyMatrix4(matrix)};
  });
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.count=0;
  return {mesh, update(eye:T.Vector3,frustum:ViewPlanes|undefined,survey:boolean) {
    let n=0;
    for(let i=0;i<instances.length;i++) {
      const {matrix,sphere}=instances[i];
      if(!survey && sphere.center.distanceToSquared(eye)>forestReach**2) continue;
      if(frustum && !frustum.intersectsSphere(sphere)) continue;
      mesh.setMatrixAt(n++,matrix);
    }
    mesh.count=n;
    if(n) sendUsed(mesh.instanceMatrix,n);
  }};
}
