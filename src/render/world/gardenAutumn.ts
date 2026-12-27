import { BufferGeometry, Color, Float32BufferAttribute, Vector3 as V } from 'three';
import { Rng } from '../../core/math';

const tau = 2 * Math.PI;
const radial = (a:number, d:number, y:number) => new V(d*Math.cos(a), y, d*Math.sin(a));
const scarlet = ['#e34324','#ff7032','#d53326','#f65028'];
const amber = ['#ffcd49','#efa52a','#ffdf68','#eb9122'];

class Foliage {
  xyz:number[] = [];
  rgb:number[] = [];
  faces:number[] = [];

  point(p:V, c:Color, light = 1) {
    this.rgb.push(c.r*light, c.g*light, c.b*light);
    return this.xyz.push(p.x,p.y,p.z)/3-1;
  }

  // Crease along the midrib. Positive transverse offsets come first for +Y.
  leaf(base:V, a:number, length:number, rise:number, width:number, c:Color) {
    const tip = base.clone().add(radial(a,length,rise));
    const mid = base.clone().lerp(tip,.41);
    const root = this.point(base,c,.53), end = this.point(tip,c);
    for (const sign of [1,-1]) {
      const rim = this.point(mid.clone().add(radial(a+Math.PI/2,sign*width,-width*.38)),c,sign>0?.74:.93);
      if (sign>0) this.faces.push(root,rim,end);
      else this.faces.push(root,end,rim);
    }
  }

  finish() {
    const g = new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(this.xyz,3));
    g.setAttribute('color',new Float32BufferAttribute(this.rgb,3));
    g.setIndex(this.faces);
    g.computeVertexNormals();
    return g;
  }
}

function shrub(g:Foliage, r:Rng, gold:boolean) {
  const phase = r.next()*tau, bend = r.range(.22,.36);
  const peak = r.pick([-.42,.42]), palette = gold ? amber : scarlet;
  // Two staggered arcs. Let one shoulder rise and taper both ends into the turf.
  for (let i=0;i<10;i++) {
    const row = i%2, t = (Math.floor(i/2)-2)*.5;
    const x = .54*t+(row-.5)*.12+r.range(-.035,.035);
    const z = bend*t*t-.19+row*.26+r.range(-.045,.045);
    const p = radial(phase,x,0).add(radial(phase+Math.PI/2,z,0)).clampLength(0,.63);
    const a = phase+Math.atan(2*bend*t/.54)+r.range(-.36,.36);
    const w = r.range(.26,.36), depth = r.range(.17,.25);
    const h = (gold ? .6 : .54)-.22*Math.abs(t-peak)-row*.09+r.range(-.025,.025);
    const core = new Color(r.pick(gold ? ['#c36a22','#d88923'] : ['#af2520','#c6381f']));
    const top = g.point(p.clone().add(radial(a,w*r.range(-.26,.26),h)),new Color(r.pick(palette)));

    // Broad, uneven skirts run down to the soil. No trunk or exposed underside.
    const ring = g.xyz.length/3;
    for (let j=0;j<6;j++) {
      const b = j*tau/6+r.range(-.17,.17);
      const offset = radial(a,w*Math.cos(b),0).add(radial(a+Math.PI/2,depth*Math.sin(b),0));
      g.point(p.clone().addScaledVector(offset,r.range(.77,1)).setY(-.02),core,r.range(.49,.68));
      g.point(p.clone().addScaledVector(offset,r.range(.43,.72)).setY(h*r.range(.45,.88)),core,r.range(.8,1));
      const k = ring+j*2, next = ring+(j+1)%6*2;
      g.faces.push(k,k+1,next,next,k+1,next+1,top,next+1,k+1);
    }

    // Folded leaves spill over the skirt and break up the ridge in small sprays.
    for (let j=0;j<(gold?8:7);j++) {
      const b = a+j*2.4, tier = (j+r.range(.25,.75))/8;
      const reach = Math.hypot(w*Math.cos(b-a),depth*Math.sin(b-a));
      const base = p.clone().add(radial(b,reach*(.49-.43*tier),h*tier+.035));
      for (const side of [-1,0,1]) {
        const angle = b+side*r.range(.4,.74);
        const length = r.range(.14,.19)+.055*tier;
        const rise = j<2 ? r.range(.012,.055)-base.y :
          gold ? r.range(.08,.21) : r.range(-.045,.09);
        g.leaf(base,angle,length,rise,r.range(.05,gold?.072:.092),new Color(r.pick(palette)));
      }
    }
  }
}

function fern(g:Foliage, r:Rng) {
  const phase = r.next()*tau, rib = new Color('#bd773b');
  for (let i=0;i<6;i++) {
    const a = phase+i*2.4, span = r.range(.48,.705), lift = r.range(.39,.56);
    // The spine arches out, then hooks back under its last pair of leaflets.
    const at = (t:number) => radial(a,span*Math.sin(1.85*t),lift*Math.sin(2.88*t)-.014);
    let prev = 0;
    for (let j=0;j<=6;j++) {
      const t = j/7, p = at(t), width = .026-.016*t;
      const k = g.point(p.clone().add(radial(a+Math.PI/2,width,0)),rib);
      g.point(p.clone().add(radial(a+Math.PI/2,-width,0)),rib,.68);
      if (j) g.faces.push(prev,k,prev+1,k,k+1,prev+1);
      prev = k;
      if (j===0 || j===6) continue;
      for (const side of [-1,1]) {
        const size = (1-t*.88)*r.range(.89,1.08);
        g.leaf(p,a+side*(1.28-.4*t),.25*size,.073-.19*t,.062*size,
          new Color(r.pick(['#a85930','#ce8040','#b66834','#dc9951'])));
      }
    }
    g.faces.push(prev,g.point(at(1),rib),prev+1);
  }
}

// Five pointed lobes and a cleft fan, ordered around the vein junction.
const maple = [[1,0],[.34,.22],[.53,.79],[.04,.41],[-.34,.73],
  [-.29,0],[-.34,-.73],[.04,-.41],[.53,-.79],[.34,-.22]];
const ginkgo = [[.66,-.72],[.96,-.42],[1,-.1],[.64,0],[.98,.32],[.68,.72]];

export function deckMaples() {
  const g=new Foliage();
  drift(g,new Rng(367),true);
  const leaves=g.finish();
  return leaves.setAttribute('patina',leaves.attributes.color);
}

function drift(g:Foliage, r:Rng, deck=false) {
  const phase = r.next()*tau;
  const count=deck?3:12;
  for (let i=0;i<3*count;i++) {
    const fan = !deck && i%3!==0, edge = fan ? ginkgo : maple;
    const tint = new Color(r.pick(fan?amber:scarlet));
    // Three loose pools with stray leaves trailing downwind.
    const x = (Math.floor(i/count)-1)*.91+r.range(-.48,.48);
    const z = .15*Math.sin(4*x+phase)+r.range(-.245,.245);
    const p = new V(x,deck?.006:r.range(.015,.057),z);
    const a = r.range(-1.1,1.1)+(r.chance(.23)?Math.PI:0);
    const length = r.range(.124,.212), curl = r.range(.014,.035);
    const root = g.point(p,tint,.56);
    for (const [j,[u,v]] of edge.entries()) {
      const q = p.clone().add(radial(a,u*length,curl*(v*v+.35*u*u)))
        .add(radial(a+Math.PI/2,v*length,0));
      const k = g.point(q,tint,r.range(.78,1));
      if (j) g.faces.push(root,k,k-1);
      if (!fan && j===edge.length-1) g.faces.push(root,root+1,k);
    }
  }
}

export function autumnPlant(kind:'red'|'gold'|'fern'|'drift', seed:number):BufferGeometry {
  const g = new Foliage(), r = new Rng(seed);
  if (kind==='drift') drift(g,r);
  else if (kind==='fern') fern(g,r);
  else shrub(g,r,kind==='gold');
  return g.finish();
}
