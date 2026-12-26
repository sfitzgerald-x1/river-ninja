import * as T from 'three';
import type * as GardenBundle from './gardenBundle';
import type { Level, LevelPath, River, Solid, TerrainData } from '../../core/contract';
import { farShape, rimY } from './farRibs';
import { GrowBuf } from './typedBuf';

// A 4 m side skips every other post of the playable 2 m rim. Split only
// the triangles touching that rim, never flatten the collision heightfield.
function ridgeGeometry({cols,rows,cellSize,originX,originZ,heights}:TerrainData, main:TerrainData) {
  const west=originX+(cols-1)*cellSize===main.originX;
  const east=originX===main.originX+(main.cols-1)*main.cellSize;
  const stitch=(west||east) && cellSize===2*main.cellSize;
  const positions:number[]=[], indices:number[]=[];
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++)
    positions.push(originX+i*cellSize,heights[j*cols+i],originZ+j*cellSize);

  for(let j=0;j<rows-1;j++) {
    // The first interval can straddle the south boundary: its midpoint
    // is the first playable post, not a sample outside the level.
    let mid=-1;
    if(stitch) {
      const z=originZ+(j+.5)*cellSize, row=(z-main.originZ)/main.cellSize;
      if(Number.isInteger(row) && row>=0 && row<main.rows) {
        const col=west?0:main.cols-1;
        mid=positions.length/3;
        positions.push(main.originX+col*main.cellSize,rimY(main.originX+col*main.cellSize,z,main.heights[row*main.cols+col]),z);
      }
    }
    for(let i=0;i<cols-1;i++) {
      const a=j*cols+i, b=a+cols, c=b+1, d=a+1;
      // Preserve the original b–d diagonal and upward winding on both sides.
      if(mid>=0 && east && i===0) indices.push(a,mid,d, mid,b,d);
      else indices.push(a,b,d);
      if(mid>=0 && west && i===cols-2) indices.push(b,c,mid, b,mid,d);
      else indices.push(b,c,d);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Distant folds use the authored grid without contact maps, scatter,
 * shadows or reflection proxies. Each field remains one draw. */
export function farGround(level: Pick<Level,'terrain'|'farTerrain'|'backdrop'>, field:T.Texture) {
  if (!level.farTerrain?.length) return [];
  const material=new T.ShaderMaterial({
    uniforms:{ ...T.UniformsUtils.clone(T.UniformsLib.fog), field:{value:field},
      sun:{value:new T.Vector3().copy(level.backdrop.sunDir).normalize()},
      seal:{value:new T.Color(level.backdrop.accent)} },
    fog:true,
    vertexShader:`
      varying vec3 ridge, slope;
      void main(){
        ridge=position; slope=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 ridge, slope;
      uniform sampler2D field;
      uniform vec3 sun, fogColor, seal;
      uniform float fogDensity;
      void main(){
        // Let the dry strokes break across a face, not along grid lines.
        vec2 uv=vec2(ridge.x+.63*ridge.z, ridge.y-.21*ridge.z);
        vec3 ink=texture2D(field,uv*vec2(.018,.009)).rgb;
        float bleed=texture2D(field,ridge.xz*.006).r-.5;
        vec3 n=normalize(slope);
        float value=.37*n.y+.57*dot(n,sun)+.30*(ink.r-.5)+.44*bleed;
        vec3 tone=mix(vec3(.068,.112,.154),vec3(.17,.24,.31),smoothstep(-.19,-.09,value));
        tone=mix(tone,vec3(.32,.41,.49),smoothstep(.11,.19,value));
        tone=mix(tone,vec3(.64,.71,.75),smoothstep(.40,.49,value));
        tone += .045*bleed-.11*ink.b;
        // Reserve paper between the crags and the nearer, playable ridge.
        float mist=.36*(1.-smoothstep(76.,154.,ridge.y+bleed*36.));
        vec3 ray=ridge-cameraPosition;
        float depth=length(ray)*fogDensity;
        float wash=1.-(.98-mist)*exp(-.71*depth*depth);
        // A lighter middle layer, with a little pigment surviving at the
        // outer silhouette. Keep the summit wall behind the temple intact.
        float side=smoothstep(122.,157.,abs(ridge.x));
        vec3 middle=mix(tone,vec3(.88,.906,.918),.35+.54*wash);
        vec3 col=mix(mix(tone,fogColor,wash),middle,side);
        // The vermilion sun prints through this last translucent wash,
        // but remains behind the opaque cliffs, pines and hall roof.
        float d=length(normalize(ray)-sun);
        col+=vec3(.14,.084,.03)*exp(-4.5*d);
        col=mix(col,seal+vec3(.13,.064,.02),.82*(1.-smoothstep(.041,.044,d)));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
  return farShape(level).map(data=>{
    const ridge=new T.Mesh(ridgeGeometry(data,level.terrain),material);
    ridge.name='Far ridge';
    ridge.renderOrder=90; // After the opaque valley, before the sky belts.
    return ridge;
  });
}

// Only visit the strip along each wet reach. High shelves beside a stream
// stay dry; saturate trails at bank height, including on small islands.
function shore(data:TerrainData,rivers:readonly River[]) {
  const {originX,originZ,cellSize:c,cols,rows,heights}=data;
  const wet=new Uint8Array(heights.length);
  for(const r of rivers) for(let k=1;k<r.points.length;k++) {
    const a=r.points[k-1],b=r.points[k],dx=b.x-a.x,dz=b.y-a.y;
    const pad=Math.max(r.widths[k-1],r.widths[k])*.5+7;
    const x0=Math.max(0,Math.ceil((Math.min(a.x,b.x)-pad-originX)/c));
    const z0=Math.max(0,Math.ceil((Math.min(a.y,b.y)-pad-originZ)/c));
    const x1=Math.min(cols-1,Math.floor((Math.max(a.x,b.x)+pad-originX)/c));
    const z1=Math.min(rows-1,Math.floor((Math.max(a.y,b.y)+pad-originZ)/c));
    for(let j=z0;j<=z1;j++) for(let i=x0;i<=x1;i++) {
      const x=originX+c*i-a.x,z=originZ+c*j-a.y,n=i+j*cols;
      const t=T.MathUtils.clamp((x*dx+z*dz)/(dx*dx+dz*dz||1),0,1);
      const gap=Math.hypot(x-t*dx,z-t*dz)-T.MathUtils.lerp(r.widths[k-1],r.widths[k],t)*.5;
      const rise=Math.abs(heights[n]-T.MathUtils.lerp(r.surfaceY[k-1],r.surfaceY[k],t));
      wet[n]=Math.max(wet[n],255*(1-T.MathUtils.smoothstep(gap,0,7))*(1-T.MathUtils.smoothstep(rise,.4,3)));
    }
  }
  return wet;
}

/** Match Heightfield.height, including the inside of saddles. In a cell the only
 * non-planar term is twist*u*v. On an n×n grid the maximum vertical error is
 * |twist|/(4*n²), also for triangles in a stitched subcell (bounded covariance).
 * Use dyadic steps so the coarse side of a seam can reuse every finer vertex. */
export function ground(data: TerrainData, material: T.Material, solids: readonly Solid[] = [], rivers?:readonly River[], scarp?:Uint8Array, garden?:{x:number;z:number}, deck?:LevelPath,
  water?:Pick<typeof GardenBundle,'GARDEN_PLAN'|'WATER_BOX'|'joinedCourses'>) {
  const { cols, rows, heights, cellSize, paint } = data, posts = heights.length;
  // Added vertices are mixed from the stored ones, and some points move afterwards: keep float64 until the end.
  const positions = new GrowBuf<Float64Array>(Float64Array, 3 * posts), colors = new GrowBuf<Float64Array>(Float64Array, 3 * posts);
  const index = new GrowBuf<Uint32Array>(Uint32Array, 6 * posts);
  const damp=rivers ? new GrowBuf<Float64Array>(Float64Array,posts) : undefined;
  damp?.append(shore(data,rivers!));
  // Linear-light mixing: pale clay paths stand out against sage fields;
  // low shores are saturated with cool ink even on a flat bank.
  const tones = ['#dbcdb7', '#b6bba1', '#84919c', '#788a8b', '#f6dfbb'].map(c => new T.Color(c));
  // Three independent weights: interpolating paint IDs would invent grass
  // halfway between rock and earth. The fourth byte marks waterfall cliffs
  // independently of the soil on the path above and the shore below.
  // Paint 5 is frozen, walkable terrain. Interpolate coverage (not the
  // paint ID) through the same contact refinements as the soil beneath it.
  const ice=paint?.includes(5) ? new GrowBuf<Uint8Array>(Uint8Array,2*posts) : undefined;
  ice?.append(new Uint8Array(2*paint!.length));
  const paintMix = new GrowBuf<Uint8Array>(Uint8Array, 4 * posts);
  const steps = new Uint16Array(heights.length);
  let finest = 1;
  for (let i = 0; i < heights.length; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    positions.push3(data.originX + col * cellSize, heights[i], data.originZ + row * cellSize);
    const crease = col && row && col < cols - 1 && row < rows - 1 ?
      (heights[i - 1] + heights[i + 1] + heights[i - cols] + heights[i + cols] - 4 * heights[i]) / cellSize : 0;
    const k = 1 - Math.min(.41, Math.max(0, crease * .3));
    const surface = paint?.[i] ?? 0;
    // The second byte measures water under the ice by distance from dry
    // paint, including the island. Search only frozen vertices, out to 5 m.
    if(ice && surface===5) {
      const n=Math.ceil(5/cellSize);
      let nearestSq=n*n;
      for(let z=Math.max(-row,-n);z<=Math.min(rows-1-row,n);z++) {
        if(z*z>=nearestSq) continue;
        for(let x=Math.max(-col,-n);x<=Math.min(cols-1-col,n);x++)
          if(paint![i+z*cols+x]!==5) nearestSq=Math.min(nearestSq,x*x+z*z);
      }
      ice.data[2*i]=255;
      ice.data[2*i+1]=Math.round(255*Math.min(1,Math.sqrt(nearestSq)*cellSize/5));
    } else if(ice && garden && data.originZ+row*cellSize>garden.z+76 && Math.abs(data.originX+col*cellSize-garden.x-12)<56) {
      // On the dry cliff behind the garden the shore-distance byte is free.
      // Store depth below the local lip in quarter metres. The cliff rises in
      // one cell (north, or east at the jog behind the court); interpolate
      // from its foot to its actual, irregular top through every subdivision.
      const north=row+1<rows ? heights[i+cols] : heights[i];
      const east=col+1<cols ? heights[i+1] : heights[i];
      const lip=Math.max(north,east-heights[i]>8*cellSize ? east : heights[i]);
      ice.data[2*i+1]=Math.min(255,Math.round(4*(lip-heights[i])));
    }
    const tone = tones[surface] ?? tones[0];
    paintMix.push4(surface===0?255:0, surface===1?255:0, surface===2?255:0, scarp?.[i]??0);
    colors.push3(tone.r * k, tone.g * k, tone.b * k);
    if (col === cols - 1 || row === rows - 1) continue;
    const twist = heights[i] - heights[i + 1] - heights[i + cols] + heights[i + cols + 1];
    let n = 1;
    while (Math.abs(twist) > 4 * .049 * n * n) n *= 2;
    steps[i] = n;
    finest = Math.max(finest, n);
  }

  // Only split cells crossing the live palace waterline. Use the ordinary
  // terrain fans to stitch them, including the dry side of each bend.
  const line = rivers && water?.joinedCourses(rivers)?.[0].surfaceY[0];
  const banks = new Set<number>();
  if (water && line !== undefined) {
    const {x,z,rx,rz} = water.GARDEN_PLAN.shallow;
    for (const box of [water.WATER_BOX, {x0:x-rx, x1:x+rx, z0:z-rz, z1:z+rz}]) {
      const left = Math.max(1, Math.floor((box.x0-data.originX)/cellSize));
      const right = Math.min(cols-3, Math.floor((box.x1-data.originX)/cellSize));
      const top = Math.max(1, Math.floor((box.z0-data.originZ)/cellSize));
      const bottom = Math.min(rows-3, Math.floor((box.z1-data.originZ)/cellSize));
      for (let row=top; row<=bottom; row++) for (let col=left; col<=right; col++) {
        const i = row*cols+col;
        const a=heights[i], b=heights[i+1], c=heights[i+cols], d=heights[i+cols+1];
        if (Math.min(a,b,c,d)>line+.045 || Math.max(a,b,c,d)<line-.045) continue;
        banks.add(i);
        let n = steps[i];
        while (cellSize/n > .25) n *= 2;
        steps[i] = n; finest = Math.max(finest,n);
      }
    }
  }

  // The crest of a cliff can also be a plateau in the heightfield. Refine
  // only contact cells, including non-grid-aligned cap edges. Keep one set of
  // shared vertices, so the ramp back to natural ground has no T junctions.
  const contacts = new Map<number, Solid[]>();
  for (const s of solids) {
    if (!['earth', 'rock', 'stone'].includes(s.material) && s.tag !== 'bridge') continue;
    const { min, max } = s.box;
    const x0 = Math.max(0, Math.floor((min.x - data.originX) / cellSize));
    const x1 = Math.min(cols - 2, Math.floor((max.x - data.originX) / cellSize));
    const z0 = Math.max(0, Math.floor((min.z - data.originZ) / cellSize));
    const z1 = Math.min(rows - 2, Math.floor((max.z - data.originZ) / cellSize));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * cols + x;
      const a = heights[i], b = heights[i + 1], c = heights[i + cols], d = heights[i + cols + 1];
      if (Math.min(a,b,c,d) > max.y + .05 || Math.max(a,b,c,d) < max.y - .04) continue;
      const caps = contacts.get(i) ?? [];
      caps.push(s); contacts.set(i, caps);
      let n = steps[i];
      while (cellSize / n > .5 || Math.abs(a - b - c + d) > .04 * n * n) n *= 2;
      steps[i] = n; finest = Math.max(finest, n);
    }
  }

  // Fit only the drawn paving to the two stone sills. Refine locally
  // before stitching, never edit the 2 m heightfield or the river bed.
  const bearings = new Set<number>();
  if (deck) for (const p of deck.points) {
    const pad = deck.width / 2 + 1;
    const x0 = Math.max(0, Math.floor((p.x - pad - data.originX) / cellSize));
    const x1 = Math.min(cols - 2, Math.floor((p.x + pad - data.originX) / cellSize));
    const z0 = Math.max(0, Math.floor((p.z - pad - data.originZ) / cellSize));
    const z1 = Math.min(rows - 2, Math.floor((p.z + pad - data.originZ) / cellSize));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * cols + x;
      let n = steps[i];
      while (cellSize / n > .125) n *= 2;
      steps[i] = n; finest = Math.max(finest, n);
      bearings.add(i);
    }
  }
  // The original row-major grid stays at the start of both arrays. Key only
  // added vertices, at half the finest pitch to include transition centres.
  const extra = new Map<number, number>(), scale = 2 * finest;
  function vertex(i: number, u: number, v: number) {
    if ((u === 0 || u === 1) && (v === 0 || v === 1)) return i + u + v * cols;
    const key = ((Math.floor(i / cols) + v) * scale * cols + i % cols + u) * scale;
    const cached = extra.get(key);
    if (cached !== undefined) return cached;
    const a = (1 - u) * (1 - v), b = u * (1 - v), c = (1 - u) * v, d = u * v;
    const id = positions.length / 3;
    positions.push3(positions.data[i * 3] + u * cellSize,
      a * heights[i] + b * heights[i + 1] + c * heights[i + cols] + d * heights[i + cols + 1],
      positions.data[i * 3 + 2] + v * cellSize);
    if(ice) for(let k=2*i;k<2*i+2;k++)
      ice.push(Math.round(a*ice.data[k]+b*ice.data[k+2]+c*ice.data[k+2*cols]+d*ice.data[k+2*cols+2]));
    if(damp) damp.push(a*damp.data[i]+b*damp.data[i+1]+c*damp.data[i+cols]+d*damp.data[i+cols+1]);
    for (let k = 3 * i; k < 3 * i + 3; k++) {
      colors.push(a * colors.data[k] + b * colors.data[k + 3] + c * colors.data[k + 3 * cols] + d * colors.data[k + 3 * cols + 3]);
    }
    for (let k=4*i;k<4*i+4;k++) {
      paintMix.push(Math.round(a*paintMix.data[k] + b*paintMix.data[k+4] + c*paintMix.data[k+4*cols] + d*paintMix.data[k+4*cols+4]));
    }
    extra.set(key, id);
    return id;
  }

  function fan(i: number, center: number, u: number, v: number, du: number, dv: number, count: number) {
    let prev = vertex(i, u, v);
    for (let j = 1; j <= count; j++) {
      const next = vertex(i, u + du * j / count, v + dv * j / count);
      index.push3(center, prev, next);
      prev = next;
    }
  }
  const paving = new Set<number>(), bankVertices = new Set<number>();
  for (let i = 0; i < steps.length; i++) {
    const n = steps[i];
    if (!n) continue;
    const s = 1 / n, start = index.length;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x * s, v = y * s;
      const left = x === 0 && i % cols !== 0 ? Math.max(1, steps[i - 1] / n) : 1;
      const bottom = y === n - 1 ? Math.max(1, steps[i + cols] / n) : 1;
      const right = x === n - 1 ? Math.max(1, steps[i + 1] / n) : 1;
      const top = y === 0 && i >= cols ? Math.max(1, steps[i - cols] / n) : 1;
      if (Math.max(left, bottom, right, top) === 1) {
        const a = vertex(i, u, v), b = vertex(i, u, v + s);
        const c = vertex(i, u + s, v + s), d = vertex(i, u + s, v);
        index.push6(a, b, d, b, c, d);
      } else {
        const center = vertex(i, u + s / 2, v + s / 2);
        fan(i, center, u, v, 0, s, left);
        fan(i, center, u, v + s, s, 0, bottom);
        fan(i, center, u + s, v + s, 0, -s, right);
        fan(i, center, u + s, v, -s, 0, top);
      }
    }
    if (banks.has(i)) for (let k = start; k < index.length; k++) bankVertices.add(index.data[k] * 3);
    if (bearings.has(i)) for (let k = start; k < index.length; k++) paving.add(index.data[k] * 3);
    const caps = contacts.get(i);
    if (!caps) continue;
    // Include the vertices of any triangle spanning the footprint even if no
    // vertex lands inside. Displacement is absolute, never additive at joins.
    for (const { box: { min, max } } of caps) for (let k = start; k < index.length; k++) {
      const j = index.data[k] * 3, x = positions.data[j], z = positions.data[j+2], y = positions.data[j+1];
      if (x < min.x-cellSize*s || x > max.x+cellSize*s || z < min.z-cellSize*s || z > max.z+cellSize*s) continue;
      if (y > max.y - .024 && y <= max.y + .024) positions.data[j+1] = max.y - .024;
    }
  }
  // Round the kinks where the bilinear bed crosses a 2 m grid line.
  // Box-filter each linear profile over ±.65 m; a neighbour beyond
  // the nearest grid line contributes the area of a triangular wedge.
  // Change shared vertices just once, tapering back to the unfiltered lawn
  // and bed. Reserve a few mm of the 5 cm contact budget for triangle error.
  if (line !== undefined) for (const j of bankVertices) {
    const y=positions.data[j+1], offset=Math.abs(y-line);
    if (offset>=.15) continue;
    const x=(positions.data[j]-data.originX)/cellSize, z=(positions.data[j+2]-data.originZ)/cellSize;
    const col=Math.round(x), row=Math.round(z), u=x-col, v=z-row;
    const radius=Math.min(.5,.65/cellSize);
    const wedge=(t:number)=>Math.max(0,radius-Math.abs(t))**2/(4*radius)+Math.max(0,-t);
    const left=wedge(u), right=wedge(-u);
    const top=wedge(v), bottom=wedge(-v);
    const sample=(i:number)=>left*heights[i-1]+(1-left-right)*heights[i]+right*heights[i+1];
    const i=row*cols+col;
    const smooth=top*sample(i-cols)+(1-top-bottom)*sample(i)+bottom*sample(i+cols);
    positions.data[j+1] += T.MathUtils.clamp(smooth-y,-.044,.044)*(1-T.MathUtils.smoothstep(offset,.05,.15));
  }
  // A level crossing has actual sloped sills. Keep the side grade, so
  // the bank comes through the paving exactly where it carries the feet.
  if (deck && deck.points[0].y !== deck.points[1].y) {
    const [a,b] = deck.points, span = Math.hypot(b.x-a.x,b.z-a.z);
    const dx = (b.x-a.x)/span, dz = (b.z-a.z)/span;
    for (const j of paving) {
      const x = positions.data[j]-a.x, z = positions.data[j+2]-a.z;
      const along = x*dx+z*dz, side = Math.abs(x*dz-z*dx)-deck.width/2;
      const inward = Math.min(along,span-along);
      // Cover every triangle touching the seam (.125 m pitch diagonal).
      // The seam lies on the same plane as the end of the bridge. Pitch
      // the soil slightly under the sill so the two faces never coincide.
      const sill = a.y + (b.y-a.y)*along/span - T.MathUtils.clamp(.04*inward,-.007,.014);
      const offset = Math.max(side, -inward, inward > 0 && positions.data[j+1] < sill ? inward : 0);
      positions.data[j+1] = T.MathUtils.lerp(sill,positions.data[j+1],T.MathUtils.smoothstep(offset,.18,.75));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions.view(), 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors.view(), 3));
  g.setAttribute('paintMix', new T.Uint8BufferAttribute(paintMix.view(),4,true));
  if(ice) g.setAttribute('ice',new T.Uint8BufferAttribute(ice.view(),2,true));
  if(damp) g.setAttribute('damp',new T.Uint8BufferAttribute(damp.view(),1,true));
  // Three chooses the width of an index only for a plain array. Keep its rule: 16 bits below 65535.
  const corners = index.view();
  g.setIndex(corners.some(i => i >= 65535) ? new T.Uint32BufferAttribute(corners, 1) : new T.Uint16BufferAttribute(corners, 1));
  g.computeVertexNormals();
  return new T.Mesh(g, material);
}
