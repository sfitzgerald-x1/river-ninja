import type { Matrix4, Vector3 } from 'three';
import { forestReach, Range } from './range';
import type { Stem } from './stems';

const size=16;

// A graft can move both the bole and its enclosing sphere.
let revision=0;
export function planted() { revision++; }

export class Stretch<T> {
  x=0; y=0; z=0;
  radius=0;
  view=0;
  shadow=0;
  detail=0;
  pine=false;
  onlyPines=true;
  moving=false;
  constructor(readonly rows:T[],readonly start:number,readonly end:number) {}

  include(stem:Stem) {
    const c=stem.bounds.center,r=stem.bounds.radius;
    const d=Math.hypot(c.x-this.x,c.y-this.y,c.z-this.z)+.002;
    this.view=Math.max(this.view,d+r);
    // The sun cylinder fits inside this sphere, including Forest's extra metre.
    this.shadow=Math.max(this.shadow,d+Math.hypot(106+r,50+r));
  }
}

// Split within cells so a Range refresh only copies references to existing runs.
// Every add() has to come before the first select(): the runs are cut once, and a row entered later would never be drawn.
// Bounds that grow later are fine; call planted() for them.
export class Stretches<T> extends Range<T> {
  private readonly runs=new Range<Stretch<T>>(forestReach);
  private readonly plantedRuns:Stretch<T>[]=[];
  private version=-1;
  get stale() { return this.version!==revision; }
  singles=0;
  constructor(private origin:(row:T)=>Matrix4,private extend:(run:Stretch<T>,row:T)=>void) {
    super(forestReach);
  }
  private prepare() {
    const runs=this.runs;
    if(!runs.nearby.length) {
      for(const [x,column] of this.columns) for(const [z,rows] of column) {
        for(let i=0;i<rows.length;i+=size) {
          const run=new Stretch(rows,i,Math.min(i+size,rows.length));
          this.plantedRuns.push(run);
          runs.add(run,64*x,64*z);
        }
      }
    }
    for(const run of this.plantedRuns) {
      let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity;
      for(let i=run.start;i<run.end;i++) {
        const m=this.origin(run.rows[i]).elements;
        x=Math.min(x,m[12]); y=Math.min(y,m[13]); z=Math.min(z,m[14]);
        X=Math.max(X,m[12]); Y=Math.max(Y,m[13]); Z=Math.max(Z,m[14]);
      }
      run.x=(x+X)/2; run.y=(y+Y)/2; run.z=(z+Z)/2;
      run.radius=Math.hypot(X-x,Y-y,Z-z)/2+.002;
      run.view=run.shadow=run.detail=0;
      for(let i=run.start;i<run.end;i++) this.extend(run,run.rows[i]);
    }
    this.version=revision;
  }
  select(eye:Vector3,survey:boolean) {
    if(this.stale) this.prepare();
    this.runs.pick(eye,survey);
    this.singles=0;
    return this.runs;
  }
}
