import { Vector3 as V, type BufferGeometry } from 'three';
import { Rng, clamp } from '../../core/math';
import { Strokes } from './trees';

type Season = 'summer' | 'autumn' | 'spring' | 'winter';
const greens = ['#246342', '#418139', '#759e39', '#96b84d'];
const maple = ['#993b1c', '#dc401a', '#ee8026', '#efb733'];
const bloom = ['#b95170', '#e58093', '#ffb5bc'];
const evergreen = ['#173f38', '#285549', '#427765'];
const snow = '#dae8f2';

// Turn growing points inward near the edges, reserving room for whole leaves.
function shoot(p: V, angle: number, reach: number, rise: number) {
  return new V(clamp(p.x + Math.cos(angle)*reach,-2.39,2.39), p.y + rise,
    clamp(p.z + Math.sin(angle)*reach,.57,3.02));
}

/** Six metres along local X. The wall is behind the tall stems at Z=0. */
export function gardenBelt(season: Season, seed: number): BufferGeometry {
  const r = new Rng(seed), g = new Strokes(false, new Rng(seed ^ 0x763a));
  const winter = season === 'winter', spring = season === 'spring';
  const foliage = winter ? evergreen : season === 'autumn' ? maple : greens;
  const bark = winter ? '#343238' : '#402b26';
  const wind = r.range(-.42,.42);

  function spray(p: V, angle: number, count: number, color: string, fall: number, wide = false) {
    for (let j=0; j<count; j++) {
      const a = angle + (j-(count-1)/2)*.69 + r.range(-.22,.22);
      const length = r.range(.27,.54), width = wide ? .125 : .046;
      const end = p.clone().add(new V(Math.cos(a)*length,fall+r.range(-.16,.13),Math.sin(a)*length));
      // blade winds downwards. Reverse the spread for an independently lit upper face.
      g.blade(p,end,a,width,foliage[0]);
      g.blade(p,end,a,-width,color);
    }
  }

  function tuft(p: V, a: number, color: string, size: number, loaded: boolean) {
    g.pad(p,.48*size,.21*size,.4*size,color,6);
    const high = shoot(p,a+.6,.22*size,.13*size);
    g.pad(high,.34*size,(loaded ? .1 : .17)*size,.28*size,loaded ? snow : color,5);
  }

  function bamboo(root: V, height: number) {
    const lean = wind + r.range(-.51,.51);
    let node = root;
    for (let j=1; j<=7; j++) {
      const t = j/7, radius = .064-.043*t;
      const tip = shoot(root,0,lean*t*t,height*t);
      tip.z += (winter ? .71 : .22)*t*t*t;
      g.stem(node,tip,radius+.006,radius,'#345639',4);
      if (j<7 && j%2) g.stem(tip,tip.clone().setY(tip.y+.043),radius*1.3,radius,'#779357');
      if (j>=3) {
        const a = j*2.4 + lean + r.range(-.39,.39);
        const end = shoot(tip,a,r.range(.34,.71),winter ? -.24 : r.range(.09,.36));
        g.stem(tip,end,.026,.008,'#394d33');
        const color = r.pick(foliage);
        g.pad(end,.5,.21,.34,color,5);
        g.pad(tip.clone().lerp(end,.45),.42,.16,.29,color,4);
        spray(end,a,4,color,winter ? -.43 : -.22);
        if (winter) g.pad(shoot(end,a,.06,.1),.36,.105,.26,snow,5);
      }
      node = tip;
    }
  }

  function tree(root: V, height: number, tall: boolean, flowering: boolean) {
    const lean = wind + r.range(-.47,.47), turn = r.range(0,6.28);
    const steps = tall ? 6 : 4, girth = tall ? .12 : .079;
    const tint = r.pick(foliage);
    let node = root;
    for (let j=1; j<=steps; j++) {
      const t = j/steps, radius = girth*(1-.86*t);
      const joint = shoot(root,0,lean*t + Math.sin(turn+j*1.7)*.16,height*t);
      joint.z += .18*Math.sin(turn+j);
      g.stem(node,joint,radius+girth/steps,radius,bark,4);
      node = joint;
      if (j===1) continue;
      const a = turn + j*2.4, span = (tall ? 1.12 : .75)*(1-.53*t*t);
      const elbow = shoot(node,a,span*.57,r.range(.08,.29));
      const end = shoot(elbow,a+r.range(-.64,.64),span*.49,r.range(.17,.48));
      g.stem(node,elbow,radius*.72,.031,bark);
      g.stem(elbow,end,.034,.009,bark);
      if (winter) {
        // Forked bare twigs above a streak of snow on the older limb.
        const fork = shoot(elbow,a+1.6,.32,.34);
        g.stem(elbow,fork,.021,.005,bark);
        g.stem(fork,shoot(fork,a+.7,.24,.22),.009,.002,bark);
        g.stem(end,shoot(end,a-.8,.23,.32),.013,.002,bark);
        g.stem(node.clone().setY(node.y+radius*.61),elbow.clone().setY(elbow.y+.025),.022,.014,snow);
      } else {
        const color = flowering ? r.pick(bloom) : r.chance(.65) ? tint : r.pick(foliage);
        tuft(end,a,color,tall ? 1 : .8,false);
        g.pad(elbow,.34,.135,.27,flowering ? bloom[0] : tint,5);
        spray(end,a,3,color,flowering ? -.39 : -.14,true);
        if (flowering) g.pad(shoot(end,a,.32,-.31),.19,.14,.16,bloom[2],4);
      }
    }
  }

  const count = season === 'summer' || winter ? 5 : 4;
  const leader = r.int(0,count-1);
  const xAt = (i: number, n: number) => ((i+r.range(.18,.82))/n-.5)*5.1;
  for (let i=0; i<count; i++) {
    const root = new V(xAt(i,count),0,r.range(.56,1.16));
    const height = i===leader ? r.range(7.55,8.6) : r.range(5.1,7.5);
    if (season === 'summer' || (winter && (i+leader)%2===0)) bamboo(root,height);
    else tree(root,height,true,spring && i!==leader);
  }
  for (let i=0; i<3; i++) {
    tree(new V(xAt(i,3),0,r.range(1.48,2.04)),r.range(2.04,3.29),false,spring && i===1);
  }
  for (let i=0; i<8; i++) {
    const root = new V(xAt(i,8),0,r.range(2.29,2.97));
    const a = r.range(0,6.28), top = shoot(root,a,.25,r.range(.63,1.18));
    g.stem(root,top,.044,.017,bark);
    const color = r.pick(foliage);
    tuft(top,a,color,.95,winter);
    spray(top,a,5,color,-.27,true);
    spray(root.clone().lerp(top,.54),a+Math.PI,3,r.pick(foliage),.03);
  }
  // The lower branches face the walk, the upper ones recede into the tall crowns.
  const cane = winter || season === 'summer';
  for (let i=0; i<6; i++) {
    const x = (i-2.5)*1.04 + r.range(-.1,.1);
    const sway = r.range(-.26,.26);
    let prev = new V(x,0,r.range(1.38,1.96));
    const offset = r.range(-.25,.25);
    for (let j=0; j<6; j++) {
      const side = (j+i)%2 ? 1 : -1;
      const y = .92 + j*.91 + offset + r.range(-.15,.15);
      const point = new V(x+sway*j/6+side*.07,y,prev.z + r.range(-.08,.08)-.105);
      const radius = .062-j*.008;
      g.stem(prev,point,radius,radius-.007,cane ? '#365739' : bark);
      prev = point;
      const color = spring && j>=3 && i%2 ? r.pick(bloom) : r.pick(foliage);
      const mid = new V(x+side*.11,y,clamp(point.z+r.range(.04,.48),.78,2.29));
      g.pad(mid,r.range(.97,1.18),r.range(.68,.81),.6,color,6);
      for (const sign of [-1,1]) {
        const lobe = mid.clone().add(new V(sign*r.range(.32,.58),sign*side*r.range(.19,.38),r.range(.14,.46)));
        lobe.y = Math.max(.2,lobe.y);
        g.pad(lobe,.72,.43,.42,color,4);
        if (sign===side && winter && j%2) g.pad(lobe.clone().add(new V(0,.29,0)),.54,.16,.36,snow,4);
      }
      if (season==='summer' && (j===3 || j===5)) {
        spray(shoot(mid,1.57,.48,0),side>0 ? .45 : 2.69,3,color,-.34);
      }
    }
  }
  // Low, spreading fans hide the gaps below the first forks.
  for (let i=0; i<12; i++) {
    const p = new V((i-5.5)*.49,r.range(.085,.13),r.range(2.42,2.89));
    g.pad(p,.92,.36,.55,r.pick(foliage),6);
    g.pad(p.clone().add(new V(r.range(-.23,.23),.29,.16)),.68,.4,.42,r.pick(foliage),5);
  }
  const geometry = g.finish();
  // Ease outer leaves into the bay edges without cutting a flat seam.
  const positions = geometry.attributes.position;
  for (let i=0; i<positions.count; i++) {
    const x = positions.getX(i);
    if (Math.abs(x)>2.5) positions.setX(i,Math.sign(x)*(2.5+.5*Math.tanh(2*(Math.abs(x)-2.5))));
    // Break the clipped-hedge line at the top, push lobes out towards the
    // walk and give the thin high sprays a wider mass of leaves below.
    const y=positions.getY(i),z=positions.getZ(i);
    const roll=.5+.3*Math.cos(1.45*x+seed)+.2*Math.sin(2.3*x-seed*.7);
    const crest=clamp((y-2)/3.4,0,1)*clamp((9-y)/2.6,0,1);
    positions.setY(i,y+crest*roll*1.78);
    const front=Math.sin(1.6*x+.84*y+seed)*Math.cos(1.58*y-.52*x);
    positions.setZ(i,z+front*.44*Math.min(z,3.6-z)*clamp(y,0,1));
  }
  geometry.computeVertexNormals();
  if(winter) {
    const {normal:n,color:c}=geometry.attributes;
    for(let i=0;i<positions.count;i++) {
      const x=positions.getX(i), y=positions.getY(i);
      const dust=clamp((n.getY(i)+.25*Math.sin(x*3+y*5)-.19)*1.6,0,1);
      if(y>.2 && c.getY(i)>c.getX(i)) c.setXYZ(i,
        c.getX(i)*(1-dust)+.78*dust,c.getY(i)*(1-dust)+.88*dust,c.getZ(i)*(1-dust)+.98*dust);
    }
  }
  geometry.deleteAttribute('uv');
  return geometry;
}
