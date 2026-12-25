import * as T from 'three';
import type { Solid } from '../../core/contract';
import { gateDrift } from './gateDrifts';
import { DOOR_PARTS, doorPlaces, stoneRolled, type GardenGroup } from '../../world/journey/palace/gardenDoorsData';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { rollingSeal } from './rollingSeal';
import { sealIce } from './sealIce';
import { gardenLeaf, leafGroup } from './gardenLeaves';
import type { Sight } from '../ink/sight';
import type { Forms } from './forms';
import { PanelSight } from './gate';
import { PAGODA } from '../../world/journey/palace/courtData';
import { pagodaScreens } from './pagodaScreens';

interface Door {
  hinges: { panel:T.Mesh; shut:number; x:number; slide:number }[];
  opening:boolean|'waiting'|'closing';
  swing:number;
  gust?:T.IUniform<number>;
  seal?:{ panel:T.Mesh; z:number; travel:T.IUniform<number> };
}

/** Only the renderer moves. Collision and the battle clock belong to the game. */
export class GardenCues {
  private readonly doors:Door[]=Array.from({length:4},()=>({hinges:[],opening:false,swing:0}));
  private shutter?:{panel:T.Mesh; travel:number; t:number; dropping:boolean};
  private pagoda?:ReturnType<typeof pagodaScreens>;
  private dimming=false;
  private fade=0;

  constructor(private readonly light:T.IUniform<number>) {}

  panels(solids:readonly Solid[],forms:Forms,material:T.Material,sight:Sight) {
    const panels:T.Mesh[]=[],bounds=new T.Box3(),screens:Solid[]=[];
    for(const s of solids) {
      if(s.tag===PAGODA.door.tag||s.tag===PAGODA.shutter.tag) screens.push(s);
      else if(s.tag===DOOR_PARTS.shutter) {
        forms.solid(s);
        const panel=forms.mesh(material);
        panel.name='Crane fan shutter';
        panel.castShadow=panel.receiveShadow=true;
        panel.renderOrder=-1;
        this.shutter={panel,travel:s.box.max.y-s.box.min.y,t:1,dropping:false};
        panels.push(panel);
      } else if(leafGroup(s.tag)!==4) panels.push(this.addLeaf(s,forms,material,sight));
      else {
        bounds.expandByPoint(new T.Vector3().copy(s.box.min));
        bounds.expandByPoint(new T.Vector3().copy(s.box.max));
      }
    }
    if(screens.length) {
      this.pagoda=pagodaScreens(screens,material);
      this.light.value=0;
      panels.push(this.pagoda.mesh);
    }
    if(!bounds.isEmpty()) {
      // Winter's courses are a single disc. Derive the lifted axle from
      // the uppermost course, not its lower edge buried under the snow.
      const {r,thick}=plan.doors.stone,z=(bounds.min.z+bounds.max.z)/2;
      const panel=new T.Mesh(rollingSeal(r,thick),material);
      panel.name='Rolling Seal';
      panel.position.set(bounds.max.x,bounds.max.y-r,z);
      panel.rotation.y=Math.PI/2;
      panel.geometry.computeBoundingBox();
      panel.castShadow=panel.receiveShadow=true;
      panel.renderOrder=-1;
      sight.staticBatch(panel,[new PanelSight(panel)]);
      const {mesh,travel}=sealIce(z);
      mesh.position.set(bounds.max.x,panel.position.y-plan.doors.stone.axle,z);
      this.doors[3].seal={panel,z,travel};
      panels.push(panel,mesh);
    }
    for(const place of doorPlaces()) {
      const door=this.doors[place.group-1];
      if(!door.hinges.length) continue;
      // Leaf blocks are buried below the lowest point in their footprint.
      // Their head, not their hinge origin, follows the raised garden floor.
      const head=solids.find(s=>leafGroup(s.tag)===place.group)!.box.max.y;
      const drift=gateDrift(place,head-plan.doors.high);
      if(drift) { panels.push(drift.mesh);door.gust=drift.gust; }
    }
    return panels;
  }

  addLeaf(s:Solid,forms:Forms,material:T.Material,sight:Sight) {
    const group=leafGroup(s.tag)!;
    const {x,z,side}=gardenLeaf(s,group);
    const shut=side*Math.PI/2;
    forms.solid(s);
    const panel=forms.mesh(material);
    panel.name=group===1?'Berserker gate':`Garden door ${group}`;
    // Only spring has room behind it for a full swing. Both south pairs
    // retract sideways; a three-metre swing would cut through the rear wall.
    panel.position.set(x,s.box.min.y,z);
    panel.geometry.translate(-panel.position.x,-panel.position.y,-panel.position.z).rotateY(-shut);
    panel.geometry.computeBoundingBox();
    panel.rotation.y=shut;
    panel.castShadow=panel.receiveShadow=true;
    panel.renderOrder=-1;
    sight.staticBatch(panel,[new PanelSight(panel)]);
    const slide=group===1?0:side*(s.box.max.x-s.box.min.x+.02);
    this.doors[group-1].hinges.push({panel,shut,x,slide});
    return panel;
  }

  /** Water Guardian only: unlit, eyes behind the curtain, or opening. */
  get doorProgress() {
    const door=this.doors[1];
    return door.opening==='waiting'?-1:door.swing;
  }

  setGateOpen(open:boolean|'waiting'|'closing',group:GardenGroup=1) {
    const door=this.doors[group-1];
    door.opening=open;
    if(door.seal && open===false) door.seal.travel.value=0;
    if((open===false||open==='waiting') && door.swing) this.turn(door,0);
  }

  /** Only the game knows when the niche is clear. Opening cancels a drop;
   * repeated closing cues, including after landing, never restart it. */
  setShutterOpen(open:boolean|'closing') {
    const s=this.shutter;
    if(!s) return;
    if(open==='closing') { s.dropping=s.t<1;return; }
    s.dropping=false;
    s.t=open?0:1;
    s.panel.visible=!open;
    s.panel.position.y=open?s.travel:0;
  }

  setPagodaOpen(open:boolean|'closing') {
    this.pagoda?.setOpen(open);
    this.updateLight();
  }

  setLit(lit:boolean) {
    this.dimming=!lit;
    if(lit) { this.fade=0; this.updateLight(); }
  }

  private updateLight() {
    // The archers' fade and the opening are independent; relighting on
    // reset must not show a single bright frame behind closed shutters.
    this.light.value=remaining(this.fade)*(this.pagoda?.light??1);
  }

  update(dt:number) {
    if(dt<=0) return;
    const s=this.shutter;
    if(s?.dropping) {
      s.t=Math.min(1,s.t+dt/.5);
      s.panel.visible=true;
      // The upper part slides inside the wall. Accelerate into the stop,
      // no overshoot below the sill or bounce back into the opening.
      s.panel.position.y=s.travel*(1-s.t*s.t);
      if(s.t===1) s.dropping=false;
    }
    for(let i=0;i<this.doors.length;i++) {
      const door=this.doors[i];
      const step=dt/plan.doors.opens[(i+1) as GardenGroup];
      if(door.opening===true && door.swing<1) this.turn(door,Math.min(1,door.swing+step));
      if(door.opening==='closing' && door.swing>0) this.turn(door,Math.max(0,door.swing-step));
    }
    this.pagoda?.update(dt);
    if(this.dimming && this.fade<1) this.fade=Math.min(1,this.fade+dt);
    this.updateLight();
  }

  private turn(door:Door,t:number) {
    door.swing=t;
    if(door.gust) door.gust.value=door.opening===true?4*t*(1-t):0;
    if(door.seal) {
      const dz=stoneRolled(t*plan.doors.opens[4]);
      door.seal.travel.value=Math.max(door.seal.travel.value,-dz);
      door.seal.panel.position.z=door.seal.z+dz;
      door.seal.panel.rotation.z=dz/plan.doors.stone.r;
    }
    for(const {panel,shut,x,slide} of door.hinges) {
      if(slide) panel.position.x=x+slide*(1-remaining(t));
      else panel.rotation.y=shut*remaining(t);
    }
  }
}

function remaining(t:number) { return 1-t*t*(3-2*t); }
