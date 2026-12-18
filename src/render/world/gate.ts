import * as T from 'three';
import type { Fort } from '../../core/contract';
import { angleDiff, type Box3 } from '../../core/math';
import { Forms } from './forms';
import { gateImpact } from './impact';

type Leaf = NonNullable<Fort['gateLeaves']>[number];
type Doorway = Pick<Fort,'gateLeaves'|'gateCloseTime'|'courtyard'>;

/** Older forts only describe the closed volume. Hang a pair on its two
 * inner jambs, opening toward the court (which need not be north). */
function jambs({min,max}:Box3, court:Box3):Leaf[] {
  const alongX=max.x-min.x>=max.z-min.z;
  const normal=alongX?'z':'x', span=alongX?'x':'z';
  const inward=court.min[normal]+court.max[normal]>=min[normal]+max[normal]?1:-1;
  const face=inward>0?max[normal]:min[normal];
  return [min,max].map((edge,i)=>({
    hinge:{x:alongX?edge.x:face,y:min.y,z:alongX?face:edge.z},
    width:(max[span]-min[span])/2,height:max.y-min.y,
    openYaw:alongX?(inward>0?0:Math.PI):inward*Math.PI/2,
    shutYaw:alongX?(i?-1:1)*Math.PI/2:(i?Math.PI:0),
  }));
}

// World data is rounded to milliradians. Restore exact cardinal endpoints
// so a hairline of daylight doesn't show through the centre of a shut pair.
function cardinal(yaw:number) {
  const axis=Math.round(yaw/(Math.PI/2))*Math.PI/2;
  return Math.abs(yaw-axis)<.00051?axis:yaw;
}

/** Only the solid notification latches the gate. A blocked swing can
 * reverse at any angle, even after it has visually reached the stop. */
export class SwingGate {
  readonly leaves:T.Mesh[]=[];
  readonly impact:ReturnType<typeof gateImpact>;
  private readonly hinges:{open:number;turn:number}[]=[];
  private readonly reopen:number;
  private time=0;
  private start=0;
  private duration=0;
  private from=0;
  private amount=0;
  private target=0;
  private solid=false;
  private struck=-Infinity;

  constructor(gate:Box3, fort:Doorway, material:T.Material) {
    const {min,max}=gate, w=max.x-min.x, d=max.z-min.z, depth=Math.min(w,d);
    const center=new T.Vector3().addVectors(min,max).multiplyScalar(.5);
    this.reopen=fort.gateCloseTime??.9;
    const specs=fort.gateLeaves?.length?fort.gateLeaves:jambs(gate,fort.courtyard);
    for(const spec of specs) {
      const {width,height,hinge}=spec;
      // Forms.door runs along local +X. Bake the offset into the mesh so
      // its origin stays fixed on the hinge throughout the whole swing.
      const open=cardinal(spec.openYaw)-Math.PI/2, shut=cardinal(spec.shutYaw)-Math.PI/2;
      const back=(center.x-hinge.x)*Math.sin(shut)+(center.z-hinge.z)*Math.cos(shut);
      const forms=new Forms();
      forms.door(width,height,depth);
      const panel=forms.mesh(material);
      panel.geometry.translate(width/2,height/2,back);
      panel.position.copy(hinge);
      panel.rotation.y=open;
      panel.castShadow=panel.receiveShadow=true;
      this.leaves.push(panel);
      this.hinges.push({open,turn:angleDiff(open,shut)});
    }
    this.impact=gateImpact(Math.max(w,d),max.y-min.y,depth);
    this.impact.position.copy(center).y=min.y;
    this.impact.rotation.y=w>=d?0:Math.PI/2;
    this.impact.visible=false;
  }

  closing(seconds:number) {
    if(this.target===1) return;
    this.swing(1,seconds);
  }

  set closed(value:boolean) {
    if(value) {
      if(this.solid) return;
      this.swing(1,0);
    } else {
      if(!this.target) return;
      // An aborted swing hasn't hit the stop. No dust or phantom impact.
      this.swing(0,this.reopen*this.amount);
    }
    if(this.solid!==value) {
      this.solid=value;
      this.struck=this.time;
      this.impact.visible=true;
      this.impact.material.uniforms.opening.value=!value;
      this.impact.material.uniforms.age.value=0;
    }
  }

  private swing(target:number,seconds:number) {
    this.from=this.amount;
    this.target=target;
    this.start=this.time;
    this.duration=Math.max(0,seconds);
    if(!this.duration) this.place(target);
  }

  update(time:number) {
    // Rebase without a jump on a sim clock reset. Render dt never moves a leaf.
    if(time<this.time) { this.start+=time-this.time;this.struck+=time-this.time; }
    this.time=time;
    if(this.duration) {
      const t=Math.min(1,(time-this.start)/this.duration);
      let ease=T.MathUtils.smoothstep(t,0,.84);
      // One small recoil inside the arc before the latch; never cross the stop.
      if(t>.84 && t<1) ease-=.012*Math.sin(Math.PI*(t-.84)/.16)**2;
      this.place(this.from+(this.target-this.from)*ease);
      if(t>=1) this.duration=0;
    }
    if(this.impact.visible) {
      const age=Math.min(1,(time-this.struck)/.32);
      this.impact.material.uniforms.age.value=age;
      this.impact.visible=age<1;
    }
  }

  private place(amount:number) {
    this.amount=amount;
    for(let i=0;i<this.hinges.length;i++) {
      const {open,turn}=this.hinges[i];
      this.leaves[i].rotation.y=open+turn*amount;
    }
  }
}
