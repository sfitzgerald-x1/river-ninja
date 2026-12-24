import { Vector3 as V } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Decor, Solid } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';
import { Brush, tau } from './cemetery/brush';

const iron='#393937', oak='#7b4830', cedar='#573624', straw='#c09856', cord='#d4b478';

/** Turn logs, wheels and axles together, along X rather than up. */
export function waystationLoad(s:Solid,field:Heightfield) {
  const g=new Brush(field), cross=new Brush(field);
  const {min:a,max:b}=s.box,x=(a.x+b.x)/2,z=(a.z+b.z)/2,y=b.y;
  const w=(b.x-a.x)/2,d=(b.z-a.z)/2;
  if(s.tag==='waystation-firewood') {
    // Split rounds, dark bark around exposed end grain, held by four stakes.
    for(let row=0;row<6;row++) for(let i=0;i<9-(row%2);i++) {
      const h=y-.165-row*.168, v=z+.187*(i-4+.5*(row%2));
      const end=b.x+g.random.range(-.04,.04), r=g.random.range(.086,.099);
      cross.turned(-h,v,[[a.x,r],[end,r]],g.random.pick([cedar,'#46322a','#68422e']),6);
      cross.turned(-h,v,[[end,r*.88],[end+.004,r*.85]],g.random.pick([cord,'#b28350','#d9a561']),6);
      if(i%5===row%5) cross.turned(-h,v,[[end+.004,r*.42],[end+.006,r*.38]],'#976539',5);
    }
    for(const side of [-1,1]) {
      for(const u of [-1,1]) g.block(x+u*(w-.09),z+side*(d-.046),.09,.085,a.y,y+.04,cedar);
      g.block(x,z+side*d/2,w*2+.05,d,y-.09,y,oak);
      g.block(x+side*(w-.09),z,.064,d*2+.04,y,y+.026,iron);
    }
  } else {
    // A parked two-wheel handcart. One pair of feet props up the rear;
    // the grips fold against the headboard, clear of the road.
    const hubY=Math.min(field.height(x-w,z),field.height(x+w,z))+.398;
    cross.turned(-hubY,z,[[a.x-.05,.076],[b.x+.05,.076]],iron,10);
    g.block(x,z,w*2-.22,2*d-.06,y-.6,y-.49,cedar);
    for(const side of [-1,1]) {
      const wheel=x+side*(w-.035);
      for(let j=0;j<12;j++) {
        const angle=j*tau/12;
        const rim=(a:number)=>new V(wheel,hubY+.39*Math.sin(a),z+.39*Math.cos(a));
        g.stem(new V(wheel,hubY,z),rim(angle),.025,.019,oak,5);
        g.stem(rim(angle),rim(angle+tau/12),.049,.049,iron,7);
      }
      cross.turned(-hubY,z,[[wheel-.062,.1],[wheel+.062,.1]],oak,10);
      for(let i=0;i<3;i++) {
        const h=y-.49+i*.135;
        g.block(x+side*(w-.14),z,.065,2*d-.1,h,h+.131,i===1?oak:'#955d35');
        g.block(x,z+side*(d-.06),2*w-.22,.08,h,h+.131,i===1?oak:'#955d35');
      }
      g.block(x+side*(w-.098),z,.12,d*2,y-.096,y,cedar);
      g.block(x,z+side*(d-.063),2*w-.12,.12,y-.096,y,cedar);
      const grip=x+side*.34;
      g.block(grip,z,.082,2*d,y-.66,y-.58,cedar);
      g.block(grip,b.z+.025,.079,.08,y-.67,y+.077,cedar);
      g.block(grip,b.z+.025,.09,.09,y-.12,y-.05,cord);
      for(const u of [-1,1]) {
        const v=z+u*(d-.15),c=x+side*(w-.08);
        g.block(c,v,.092,.097,u<0?a.y:y-.615,y+.03,oak);
        g.block(c,v,.106,.108,y-.115,y-.034,iron);
      }
    }
    // Indigo wrapping, hemp ties and a roll of reed matting fill the top.
    for(const side of [-1,1]) {
      const v=z+side*d*.42;
      g.block(x,v,2*w-.36,d*.82,y-.49,y-.022,side===1?'#3c5961':'#91603b');
      for(const u of [-1,1]) g.block(x+u*.25,v,.037,d*.83,y-.025,y-.012,cord);
      g.block(x,v,2*w-.35,.036,y-.023,y-.01,cord);
    }
    cross.turned(.064-y,z,[[x-.4,.084],[x+.4,.084]],straw,10);
    for(const u of [-.26,.26]) cross.turned(.064-y,z,[[x+u-.016,.09],[x+u+.016,.09]],cedar,10);
  }
  return mergeGeometries([g.finish(),cross.finish().rotateZ(-Math.PI/2)]);
}

/** Knee-low nonblocking door goods. Stay inside the small rock's footprint. */
export function waystationGoods(d:Decor,field:Heightfield) {
  const g=new Brush(field), {x,y,z}=d.pos;
  if(d.tag==='waystation-basket') {
    g.turned(0,0,[[-.16,.56],[.08,.61],[.81,.78]],'#987044',12);
    for(let i=0;i<12;i++) {
      const a=tau*i/12;
      g.stem(new V(.61*Math.cos(a),.05,.61*Math.sin(a)),new V(.78*Math.cos(a),.81,.78*Math.sin(a)),.026,.027,cord,4);
    }
    for(let i=1;i<=5;i++) {
      const h=i*.16,r=.63+h*.23;
      g.turned(0,0,[[h,r],[h+.048,r]],i===5?cedar:straw,12);
    }
    for(let i=0;i<7;i++) {
      const a=i*tau/6,r=i===6?0:.47,h=i===6?1.16:1.04;
      g.turned(r*Math.cos(a),r*Math.sin(a),[[.81,.18],[h-.12,.23],[h,.15]],i%2?'#b4421c':'#db7427',7);
      g.turned(r*Math.cos(a),r*Math.sin(a),[[h,.07],[h+.03,.04]],'#475431',5);
    }
  } else {
    g.turned(0,0,[[-.2,.44],[.06,.51],[.53,.67],[.8,.62],[.96,.37],[1.06,.36]],'#385764',12);
    g.turned(0,0,[[.67,.665],[.74,.65]],'#dfcba0',12);
    g.turned(0,0,[[1.04,.41],[1.117,.41]],'#273c47',12);
    g.turned(0,0,[[1.117,.321],[1.12,.318]],'#171d22',12);
  }
  return g.finish().rotateY(d.yaw).scale(d.scale,d.scale,d.scale).translate(x,y,z);
}
