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
  private animated=false;
  private openingTime=0;
  private lastFrame=0;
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
      // Rebate the meeting stile (including straps, core and studs). A
      // rectangular outside corner sweeps a radius hypot(width, depth),
      // cutting into the opposite panel before latch. This straight bevel
      // lies inside the hinge circle; by convexity so does every triangle.
      // Keep the court face full width so the shut seam is light-tight.
      const p=panel.geometry.attributes.position;
      const rebate=width-Math.sqrt(Math.max(0,width*width-depth*depth))+.003;
      for(let i=0;i<p.count;i++) {
        // Taper all courses together. Clamping just their tips would put
        // the core and the straps on the very same plane as the stile.
        const reach=width-rebate*Math.abs(p.getZ(i))/depth;
        p.setX(i,Math.max(0,p.getX(i)*reach/width));
      }
      panel.geometry.computeBoundingBox();panel.geometry.computeBoundingSphere();
      panel.visible=false;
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

  closing(seconds:number,at=this.time) {
    if(this.target===1) return;
    this.animated=true;
    this.swing(1,seconds,at);
  }

  set closed(value:boolean) {
    if(value) {
      if(this.solid) return;
      this.swing(1,0);
    } else {
      if(!this.target) return;
      // An aborted swing hasn't hit the stop. No dust or phantom impact.
      this.swing(0,this.animated ? this.reopen*this.amount : 0);
      this.animated=false;
    }
    if(this.solid!==value) {
      this.solid=value;
      this.struck=this.time;
      this.impact.visible=true;
      this.impact.material.uniforms.opening.value=!value;
      this.impact.material.uniforms.age.value=0;
    }
  }

  private swing(target:number,seconds:number,at=this.time) {
    this.from=this.amount;
    this.target=target;
    this.start=at;
    this.openingTime=0;
    if(!target) this.lastFrame=performance.now();
    this.duration=Math.max(0,seconds);
    this.place(this.duration ? this.from : target);
  }

  update(time:number,dt?:number) {
    // Closing is authoritative sim time, including multi-tick render gaps.
    // On victory the sim stops. Advance the non-solid return and its dust
    // with the later clock, never adding a render frame to a sim tick.
    if(time<this.time) { this.start+=time-this.time;this.struck+=time-this.time; }
    this.time=time;
    if(!this.target && (this.duration||this.impact.visible)) {
      // game/main also zeros dt at end-of-run. Only a non-solid return
      // may use wall time; a paused close must stay on the exact sim tick.
      const now=performance.now();
      const elapsed=dt===0 ? (now-this.lastFrame)/1000 : dt??0;
      this.lastFrame=now;
      this.openingTime=Math.max(time-this.start,this.openingTime+Math.max(0,elapsed));
      time=this.start+this.openingTime;
    }
    if(this.duration) {
      const t=(time-this.start)/this.duration;
      const ease=T.MathUtils.smoothstep(t,0,1);
      if(t>=1-1e-9) this.duration=0;
      this.place(this.duration ? this.from+(this.target-this.from)*ease : this.target);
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
      this.leaves[i].visible=!!(amount||this.duration);
      this.leaves[i].rotation.y=open+turn*amount;
    }
  }
}
