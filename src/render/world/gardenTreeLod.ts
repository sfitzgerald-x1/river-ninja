import { BufferGeometry, Color, Float32BufferAttribute, Vector3 as V } from 'three';
import { Rng } from '../../core/math';
import type { GardenKind } from '../../world/journey/palace/gardenBig';

export function gardenTreeTier(distance: number): 'near' | 'mid' | 'far' {
  return distance < 25 ? 'near' : distance < 58 ? 'mid' : 'far';
}

// Height/spread, first foliage as a fraction of height, pad radius as a
// fraction of spread, shadow and sunlit edges (sRGB).
const forms: Record<GardenKind, [number, number, number, number, number]> = {
  summerWood: [10.7/8.5, .52, .192, 0x365238, 0xb4ce69],
  summer: [9/7.3, .54, .235, 0x173e30, 0x82ab49],
  cedar: [12.1/9, .42, .218, 0x142e29, 0x57835c],
  red: [10/7.7, .56, .215, 0x751d20, 0xff6231],
  gold: [10/7.7, .54, .209, 0x9b421a, 0xffc643],
  den: [10/11, .57, .21, 0x80351b, 0xe99b39],
  ginkgo: [11.15/6, .46, .17, 0x995618, 0xffda48],
  cherry: [8.6/7.2, .56, .209, 0x9c515f, 0xffd4d4],
  trail: [7.8/6.4, .65, .19, 0xac6372, 0xffdce0],
  wall: [8/7.2, .48, .22, 0x984959, 0xffc3ca],
  great: [11.5/11, .54, .228, 0xa35665, 0xffd3d5],
  weeping: [7.25/9, .6, .161, 0xa36064, 0xffd0d0],
  pine: [9.3/6.4, .44, .218, 0x153631, 0x59826b],
  giantPine: [12/8, .39, .23, 0x132e2a, 0x50715d],
  bare: [9.42/6, .48, 0, 0, 0],
  elder: [13/10, .45, 0, 0, 0],
};

const polar = (a: number, r: number, y: number) => new V(Math.sin(a)*r, y, Math.cos(a)*r);
const snow = new Color(0xf3f7fb);

// A hard minimum gives low sprays a flat bottom, especially when a tree
// swaps to its distant fans. Roll off the last half metre continuously;
// higher branches are untouched, and no two tips land on the same plane.
export function lowSpray(y: number, floor: number) {
  const knee = floor + .5;
  return y >= knee ? y : floor + .5 * Math.exp(2 * (y - knee));
}

export function gardenTreeLod(kind: GardenKind, variant: number, tier: 'mid' | 'far',
                              width: number, radius: number): BufferGeometry {
  const [aspect, skirt, size, dark, light] = forms[kind];
  const mid = tier === 'mid', bare = !size, pond = kind === 'weeping';
  const snowy = kind === 'pine' || kind === 'giantPine';
  const conifer = snowy || kind === 'cedar', upright = kind === 'ginkgo';
  const bark = new Color(bare || snowy ? 0x362f32 : 0x483433);
  const shade = new Color(dark), sun = new Color(light);
  const h = width * aspect, neck = Math.min(2.23, h*.4);
  // Independent streams keep extra mid-distance foliage from moving later forks.
  const seed = variant * 173 + kind.charCodeAt(0)*31 + kind.length;
  const rng = new Rng(seed), detail = new Rng(seed ^ 0x5517);
  const xyz: number[] = [], rgb: number[] = [], indices: number[] = [], uv:number[]=[];
  function vertex(p: V, c: Color, value = 1,u=.04,v=.04) {
    uv.push(u,v);
    xyz.push(p.x,p.y,p.z);
    rgb.push(c.r*value,c.g*value,c.b*value);
    return xyz.length/3-1;
  }

  // Sweep tapered strokes with a continuous seam around bends. The upward
  // ridge of resting winter limbs catches snow.
  const trunkSides = mid ? 7 : 3;
  function stroke(path: V[], r: number, trunk = false, frost = false) {
    const n = trunk ? trunkSides : mid ? 4 : 3;
    const end = path.length-1;
    const axis = path[end].clone().sub(path[0]);
    const side = trunk ? new V(1,0,0) : new V(axis.z,0,-axis.x).normalize();
    let prev = 0;
    for (let i=0; i<end; i++) {
      const dir = trunk && (!pond || i<3) ? new V(0,1,0) : path[i+1].clone().sub(path[Math.max(0,i-1)]).normalize();
      const up = side.clone().cross(dir).normalize();
      const across = dir.clone().cross(up);
      const thick = trunk && i<3 ? [r+.075,r*.96,r*.83][i] : r*(1-.88*i/end);
      const base = xyz.length/3;
      for (let j=0; j<n; j++) {
        const a = j*2*Math.PI/n;
        const d = up.clone().multiplyScalar(Math.cos(a)).addScaledVector(across,Math.sin(a));
        const white = frost && d.y > .48;
        vertex(d.multiplyScalar(thick).add(path[i]), white ? snow : bark, white ? 1 : .68+.16*(j%3));
        if (i) {
          const k = (j+1)%n;
          indices.push(prev+j,prev+k,base+j, base+j,prev+k,base+k);
        }
      }
      prev = base;
    }
    const tip = vertex(path[end],bark);
    for (let j=0; j<n; j++) indices.push(prev+j,prev+(j+1)%n,tip);
  }

  // Curved impressions of the Journey fan, not opaque pyramids. Turn
  // through several planes so a look up into the tree still finds leaves.
  function pad(p: V, a: number, r: number, depth: number, n: number, tint: number) {
    const light=snowy?snow:sun;
    const blossom=kind==='trail'||kind==='great'||kind==='wall'||kind==='cherry'||pond;
    const middle=shade.clone().lerp(light,snowy?.91:blossom?.78:.53);
    for(let i=0;i<Math.floor(n/2);i++) {
      const theta=a+2.37*i;
      const u=polar(theta,r,.13*depth*Math.sin(theta));
      const v=polar(theta+Math.PI/2,r*(i===2?.96:.36),depth*(i===2?.22:1));
      const center=vertex(p.clone().add(polar(theta+.8,r*.13,.23*depth)),middle,tint,.594,.5);
      for(let j=0;j<4;j++) {
        const x=j===0||j===3?-1:1,y=j<2?-1:1;
        vertex(p.clone().addScaledVector(u,x).addScaledVector(v,y),y>0?light:shade,tint,.594+.36*x,.5+.43*y);
        indices.push(center,center+1+j,center+1+(j+1)%4);
      }
    }
  }

  // A whorl of descending boughs round the leader. Split the load of snow
  // over dark needle tips, rather than painting the broadleaf shape white.
  function pine(p:V,a:number,r:number,tint:number) {
    const tip=p.clone().add(polar(a,-.41*r,.21*r));
    for(let j=0;j<5;j++) {
      const theta=a+j*2.4, reach=r*(j===0?1.6:1.13);
      const wing=polar(theta+Math.PI/2,r*.62,0);
      const v=polar(theta,reach,-r*(.52+.13*j));
      const start=tip.clone().add(polar(theta,reach*.29,.075*r*j));
      const base=vertex(start.clone().sub(wing).sub(v),snow,tint,.23,.93);
      vertex(start.clone().add(wing).sub(v),snow,tint,.95,.93);
      vertex(start.clone().add(wing).add(v),shade,tint,.95,.07);
      vertex(start.clone().sub(wing).add(v),shade,tint,.23,.07);
      indices.push(base,base+1,base+2,base,base+2,base+3);
      if(mid) for(let k=-1;k<=1;k++) {
        const end=start.clone().addScaledVector(v,.56).addScaledVector(wing,k*.67);
        pad(end,theta+.55*k,r*.36,r*.21,3,tint);
      }
    }
  }

  function tuft(p: V, a: number, r: number, tint: number) {
    if(snowy) { pine(p,a,r,tint); return; }
    const depth = r*(upright ? 1.18 : conifer ? .56 : .65);
    // Five smaller impressions even in the final band; fan edges stay broken
    // from a high viewpoint instead of showing a single large panel.
    for(let j=0;j<5;j++) {
      const b=a+j*2.4,center=p.clone().add(polar(b,.48*r,depth*(j%3-1)*.5));
      const u=polar(b,.73*r,.1*depth),v=polar(b+Math.PI/2,.56*r,.71*depth);
      const base=vertex(center.clone().sub(u).sub(v),shade,tint,.23,.07);
      vertex(center.clone().add(u).sub(v),shade,tint,.95,.07);
      vertex(center.clone().add(u).add(v),sun,tint,.95,.93);
      vertex(center.clone().sub(u).add(v),sun,tint,.23,.93);
      indices.push(base,base+1,base+2,base,base+2,base+3);
    }
    if (!mid) return;
    for (let j=0; j<3; j++) {
      const b = a+j*2.1+detail.range(-.4,.4);
      const q = p.clone().add(polar(b,r*.67,depth*(j===1 ? .39 : -.23)));
      pad(q,b,r*.51,depth*.58,5,tint);
      pad(q.clone().add(polar(b+.48,r*.39,-depth*.26)),b,r*.24,depth*.31,3,tint);
    }
  }

  const phase = rng.range(0,6.28);
  const spine = [new V(), polar(phase,.034,neck*.24), new V(0,neck,0)];
  const bend = kind==='elder' ? .146 : conifer || upright ? .022 : .075;
  if (pond) {
    // Vary the arch of the long arm, keeping its last fork over the water.
    const arch = rng.range(-.055,.06), sway = rng.range(-.11,.11);
    spine.push(new V(-.02*width,.48*h,.095*width),new V(sway*width,(.57+arch)*h,.27*width),
      new V(.5*sway*width,(.53+arch)*h,.41*width),new V(-.03*width,.61*h,.55*width));
  } else {
    for (let i=0; i<4; i++) {
      const y = neck+(h*(bare ? 1 : .89)-neck)*(i+1)/4;
      spine.push(polar(phase+i*2.55, width*bend*rng.range(.62,1.1), y));
    }
  }
  stroke(spine,radius,true);
  const leader = pond ? new V(rng.range(-.11,.11)*width,.87*h,.15*width) : spine[6];
  if (pond) stroke([spine[3],leader],radius*.66);
  if (!bare) tuft(leader,phase,width*size*(conifer ? .62 : .87),1);

  const count = pond ? 8 : bare ? 10 : 9;
  for (let i=0; i<count; i++) {
    const t = i/count;
    let a = phase+i*2.4+rng.range(-.36,.36);
    const lift = skirt+(.87-skirt)*t+rng.range(-.044,.044);
    const spread = (bare ? .41 : snowy ? .235 : .32)*(1-(conifer ? .73*t : upright ? .62*t*t : .44*t*t));
    let tip = polar(a,width*spread*rng.range(.84,1.12),h*lift);
    const level = 2+t*(conifer ? 3.7 : bare ? 3.3 : 2.8);
    const k = Math.floor(level);
    let base = spine[k].clone().lerp(spine[k+1],level-k);
    if (pond) {
      const pair = i>>1;
      base = [spine[3],spine[4],spine[6],leader][pair];
      a = (i%2 ? 1 : -1)*[2.34,1.6,.65,1.97][pair]+rng.range(-.22,.22);
      tip = base.clone().add(polar(a,width*[.26,.29,.134,.19][pair],h*rng.range(.02,.1)));
    }
    const elbow = base.clone().lerp(tip,.54).add(polar(a+1.57,width*rng.range(-.065,.065),
      h*(upright ? -.053 : rng.range(-.061,.036))));
    stroke([base,elbow,tip],radius*(bare ? .48 : .39)*(1-.39*t),false,bare);
    if (bare) {
      for (let j=0; j<3; j++) {
        const root = elbow.clone().lerp(tip,j*.5);
        const b = a+(j%2 ? -1 : 1)*rng.range(.56,1.42);
        const bud = root.clone().add(polar(b,width*rng.range(.068,.127),h*rng.range(.055,.134)));
        const joint = root.clone().lerp(bud,.54).add(polar(b+1.6,.022*width,-.015*h));
        stroke(mid ? [root,joint,bud] : [root,bud],radius*.18);
        if (mid) {
          stroke([joint,joint.clone().add(polar(b-1,.066*width,.053*h))],radius*.095);
          stroke([bud,bud.clone().add(polar(b+1,.032*width,.047*h))],radius*.056);
        }
      }
    } else {
      tuft(tip,a,width*size*(1-(conifer ? .42 : .13)*t),rng.range(.78,1));
      if (pond && i<6 && (mid || i>=4)) {
        const drop = i>=4 ? .41 : .129;
        const end = tip.clone().add(polar(a,.042*width,-drop*h));
        stroke([tip,end],.027);
        pad(end,a,.035*width,.071*h,3,.94);
        if (mid) for (let j=1; j<=4; j++) {
          pad(tip.clone().lerp(end,j/5),a+j,.039*width,.067*h,4,.89);
        }
      }
    }
  }

  const g = new BufferGeometry();
  const pos = new Float32BufferAttribute(xyz,3);
  g.setAttribute('position',pos);
  g.setAttribute('color',new Float32BufferAttribute(rgb,3));
  g.setAttribute('uv',new Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeBoundingBox();
  const bounds = g.boundingBox!.getSize(new V());
  // Fit the crown without scaling the collision-sized bole. Only hanging
  // blossoms beyond the bank can extend below the low branch clearance.
  const scale = width/Math.max(bounds.x,bounds.z);
  for (let i=0; i<pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (i<3*trunkSides) continue;
    const fitted = neck+(y-neck)*(h-neck)/(bounds.y-neck);
    const overWater = pond && z*scale>width*.5;
    const lift = !overWater && Math.hypot(x,z)*scale>radius+.095;
    pos.setXYZ(i,x*scale,lift ? lowSpray(fitted,2.21) : fitted,z*scale);
  }
  g.computeBoundingBox();
  g.computeVertexNormals();
  return g;
}
