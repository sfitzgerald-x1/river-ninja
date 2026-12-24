import type * as T from 'three';
import type { Solid } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import type { Sight } from '../ink/sight';
import type { Forms } from './forms';
import { PanelSight } from './gate';

/** Only the renderer moves. Collision and the battle clock belong to the game. */
export class GardenCues {
  private readonly hinges: { panel:T.Mesh; shut:number }[]=[];
  private opening=false;
  private swing=0;
  private dimming=false;
  private fade=0;
  private last?:number;

  constructor(private readonly light:T.IUniform<number>) {}

  addLeaf(s:Solid,forms:Forms,material:T.Material,sight:Sight) {
    const {min,max}=s.box;
    const north=min.z>=GARDEN_PLAN.berserkerGate.z;
    const shut=north ? Math.PI/2 : -Math.PI/2;
    // The avenue looks along +X. Inset the pivot so the boards don't
    // coincide with the masonry when both leaves park along +X.
    forms.solid(s);
    const panel=forms.mesh(material);
    panel.name='Berserker gate';
    // The brass boss projects 17.65 cm from the wood. Leave the entire
    // middle 5.5 m of the six-metre opening clear, including those bosses.
    panel.position.set(min.x+.06,min.y,north ? max.z : min.z);
    panel.geometry.translate(-panel.position.x,-panel.position.y,-panel.position.z).rotateY(-shut);
    panel.geometry.computeBoundingBox();
    panel.rotation.y=shut;
    panel.castShadow=panel.receiveShadow=true;
    panel.renderOrder=-1;
    sight.staticBatch(panel,[new PanelSight(panel)]);
    this.hinges.push({panel,shut});
    return panel;
  }

  setGateOpen(open:boolean) {
    this.opening=open;
    if(!open && this.swing) this.turn(0);
  }

  setLit(lit:boolean) {
    this.dimming=!lit;
    if(lit) { this.fade=0; this.light.value=1; }
  }

  update(time:number) {
    const dt=Math.max(0,time-(this.last??time));
    this.last=time;
    if(!dt) return;
    if(this.opening && this.swing<1) this.turn(Math.min(1,this.swing+dt));
    if(this.dimming && this.fade<1) {
      this.fade=Math.min(1,this.fade+dt);
      this.light.value=remaining(this.fade);
    }
  }

  private turn(t:number) {
    this.swing=t;
    for(const {panel,shut} of this.hinges) panel.rotation.y=shut*remaining(t);
  }
}

function remaining(t:number) { return 1-t*t*(3-2*t); }
