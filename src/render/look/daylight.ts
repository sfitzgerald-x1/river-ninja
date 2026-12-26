import { MathUtils, Vector4 } from 'three';
import type { Level } from '../../core/contract';

// In the west the road climbs out of the King's court into the summer wood.
// In the east it doubles back: even the northernmost maze clearing is spring.
// Store both ends of that curved front once, in world metres. Objects use the
// front at their feet; the whole sky uses the weights at the eye.
export class Daylight {
  readonly weights = {value:new Vector4(0,0,0,1)};
  readonly road = {value:new Vector4(0,0,0,0)}; // (a bare Vector4 ends in 1)
  readonly bend={value:0};
  readonly autumn: number;
  private readonly snow: Level['backdrop']['snow'];

  constructor({forts,paths=[],backdrop}: Pick<Level,'forts'|'paths'|'backdrop'>) {
    const king=forts.find(f=>f.id===1)?.courtyard;
    const gate=paths.find(p=>p.id==='town-road')?.points[0];
    const west=gate?.x ?? king?.min.x ?? 0;
    const start=king?.max.z;
    const end=gate?.z ?? paths.find(p=>p.id==='pond-crossing')?.points[0]?.z;
    // No journey (e.g. an isolated range): leave the sunrise response off.
    if(start!==undefined && end!==undefined && end>start) {
      let east=west+1, bend=start;
      for(const path of paths) if(path.leg===1) for(const p of path.points) {
        if(p.x>west && p.z>bend && p.z<end) { east=p.x; bend=p.z; }
      }
      // Leave space between the last cherries and the tips of the summer side trails.
      let edge=end;
      for(const path of paths) if(path.leg===2) for(const p of path.points) edge=Math.min(edge,p.z);
      this.road.value.set(west,Math.max(west+1,east),start,Math.max(start+1,edge));
      this.bend.value=Math.max(0,Math.min(bend-start,edge-start-1));
    }
    this.autumn=forts.find(f=>f.id===2)?.courtyard.max.z ?? 30;
    this.snow=backdrop.snow;
  }
  springAt(x:number,z:number) {
    const r=this.road.value;
    if(z>=r.w || r.z===r.w) return 0;
    const start=r.z+this.bend.value*MathUtils.smoothstep(x,r.x,r.y);
    return 1-MathUtils.smoothstep(z,start,r.w);
  }
  winterAt(y:number) { return this.snow ? MathUtils.smoothstep(y-2,this.snow.line,this.snow.full) : 0; }
  autumnAt(z:number) { return MathUtils.smoothstep(z,this.autumn,this.autumn+40); }
  track({x,y,z}:{x:number;y:number;z:number}) {
    const winter=this.winterAt(y),fall=this.autumnAt(z);
    const spring=this.springAt(x,z);
    const warm=(1-winter)*(1-fall);
    return this.weights.value.set(warm*spring,warm*(1-spring),(1-winter)*fall,winter);
  }
}

export const springField=`
uniform vec4 springRoad;
uniform float springBend;
float springAt(vec2 p){
  if(p.y>=springRoad.w || springRoad.z==springRoad.w) return 0.;
  float start=springRoad.z+springBend*smoothstep(springRoad.x,springRoad.y,p.x);
  return 1.-smoothstep(start,springRoad.w,p.y);
}`;
