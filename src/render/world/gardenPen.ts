import type * as T from 'three';
import type { Forms } from './forms';

/** The garden's kits draw into somebody else's Forms: the same batch, origin and yaw. They cannot be its base classes,
 * because they are downloaded only for a level with the court. Bracket access keeps these members protected
 * for everybody else, and still goes through a subclass's own `add`. */
export abstract class GardenPen {
  constructor(private readonly forms:Forms,protected readonly gardenFloor:number) {}
  protected get indices() { return this.forms['indices']; }
  protected get origin() { return this.forms['origin']; }
  protected get yaw() { return this.forms['yaw']; }
  protected set yaw(yaw:number) { this.forms['yaw']=yaw; }
  protected add(g:T.BufferGeometry,c:string,x:number,y:number,z:number,w:number,h:number,d:number,tilt=0) {
    this.forms['add'](g,c,x,y,z,w,h,d,tilt);
  }
  protected box(c:string,x:number,y:number,z:number,w:number,h:number,d:number,tilt=0) {
    this.forms['box'](c,x,y,z,w,h,d,tilt);
  }
  protected capBox(c:string,x:number,y:number,z:number,w:number,h:number,d:number) {
    this.forms['capBox'](c,x,y,z,w,h,d);
  }
  protected recordRoof(start:number) { this.forms['recordRoof'](start); }
  protected festivalLantern(x:number,z:number) { this.forms['festivalLantern'](x,z); }
  protected markProp(draw:()=>void) { this.forms.markProp(draw); }
}
