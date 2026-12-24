import type * as T from 'three';
import type { Solid } from '../../core/contract';
import type { GardenGroup } from '../../world/journey/palace/gardenDoors';
import { gardenLeaf, leafGroup } from './gardenLeaves';
import type { Sight } from '../ink/sight';
import type { Forms } from './forms';
import { PanelSight } from './gate';

interface Door {
  hinges: { panel:T.Mesh; shut:number }[];
  opening:boolean;
  swing:number;
}

/** Only the renderer moves. Collision and the battle clock belong to the game. */
export class GardenCues {
  private readonly doors:Door[]=Array.from({length:4},()=>({hinges:[],opening:false,swing:0}));
  private dimming=false;
  private fade=0;

  constructor(private readonly light:T.IUniform<number>) {}

  addLeaf(s:Solid,forms:Forms,material:T.Material,sight:Sight) {
    const group=leafGroup(s.tag)!;
    const {x,z,side}=gardenLeaf(s,group);
    const shut=side*Math.PI/2;
    forms.solid(s);
    const panel=forms.mesh(material);
    panel.name=group===1?'Berserker gate':`Garden door ${group}`;
    // The brass boss projects 17.65 cm from the wood. Leave the entire
    // middle 5.5 m of the six-metre opening clear, including those bosses.
    panel.position.set(x,s.box.min.y,z);
    panel.geometry.translate(-panel.position.x,-panel.position.y,-panel.position.z).rotateY(-shut);
    panel.geometry.computeBoundingBox();
    panel.rotation.y=shut;
    panel.castShadow=panel.receiveShadow=true;
    panel.renderOrder=-1;
    sight.staticBatch(panel,[new PanelSight(panel)]);
    this.doors[group-1].hinges.push({panel,shut});
    return panel;
  }

  setGateOpen(open:boolean,group:GardenGroup=1) {
    const door=this.doors[group-1];
    door.opening=open;
    if(!open && door.swing) this.turn(door,0);
  }

  setLit(lit:boolean) {
    this.dimming=!lit;
    if(lit) { this.fade=0; this.light.value=1; }
  }

  update(dt:number) {
    if(dt<=0) return;
    for(const door of this.doors) if(door.opening && door.swing<1) this.turn(door,Math.min(1,door.swing+dt));
    if(this.dimming && this.fade<1) {
      this.fade=Math.min(1,this.fade+dt);
      this.light.value=remaining(this.fade);
    }
  }

  private turn(door:Door,t:number) {
    door.swing=t;
    for(const {panel,shut} of door.hinges) panel.rotation.y=shut*remaining(t);
  }
}

function remaining(t:number) { return 1-t*t*(3-2*t); }
