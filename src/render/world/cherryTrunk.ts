import { BufferGeometry, Color, Float32BufferAttribute, Vector3 as V } from 'three';
import { Rng } from '../../core/math';

// A spiral of narrow, split bark plates. All knots are relative to the
// boards. +Z is north here. Keep the low trunk inside its ground column;
// the collar and broken limbs above it stay inside the protected tree well.
type Ring = [x:number,y:number,z:number,r:number];
export function cherryTrunk(seed:number,deck:number) {
  const rng=new Rng(seed^0x39b1),xyz:number[]=[],rgb:number[]=[],tri:number[]=[];
  const polar=(a:number)=>new V(Math.cos(a),0,Math.sin(a));
  const bark=['#251c23','#624638','#382b2b','#a17d5a','#3f302c','#715546','#30232b','#57392e'];
  const green=['#4a5532','#7f843a','#505d32','#84894a'];
  const point=(p:V,c:Color,k:number)=>{xyz.push(p.x,p.y+deck,p.z);rgb.push(c.r*k,c.g*k,c.b*k);};
  function stroke(rings:Ring[],n:number,twist:number,broken=false) {
    const dir=new V(...rings.at(-1)!.slice(0,3)).sub(new V(...rings[0].slice(0,3))).normalize();
    const u=new V(0,0,1).cross(dir).normalize(),v=dir.clone().cross(u);
    const phase=rng.range(0,6.28);
    const ridges=Array.from({length:n},(_,i)=>({width:rng.range(.93,1.04)*(i%2?1:.89),ink:new Color(bark[i%bark.length])}));
    const start=xyz.length/3;
    for(const [j,[x,y,z,r]] of rings.entries()) {
      const t=j/(rings.length-1),q=new V(x,y,z);
      const angle=phase+t*twist+.21*Math.sin(t*8);
      for(let i=0;i<n;i++) {
        const a=angle+i*2*Math.PI/n+rng.range(-.08,.08);
        const d=r*ridges[i].width*rng.range(.96,1.03);
        const p=q.clone().addScaledVector(u,d*Math.cos(a)).addScaledVector(v,d*Math.sin(a));
        if(broken&&j===rings.length-1) p.addScaledVector(dir,rng.range(-.057,.12));
        const north=p.z>.31&&y<1.67&&y>-.7;
        const moss=north&&rng.chance(.8);
        point(p,moss?new Color(rng.pick(green)):ridges[i].ink,rng.range(.74,1.37));
        const k=start+j*n+i,next=start+j*n+(i+1)%n;
        if(j) tri.push(k-n,next-n,k,k,next-n,next);
      }
    }
    if(broken) {
      const end=xyz.length/3,[x,y,z]=rings.at(-1)!;
      point(new V(x,y,z).addScaledVector(dir,-.048),new Color('#e5aa65'),1);
      for(let i=0;i<n;i++) tri.push(end,end-n+i,end-n+(i+1)%n);
    }
  }
  stroke([[0,-deck,0,.635],[0,.48-deck,0,.59],[0,2.2-deck,0,.59],[.04,-2.8,-.03,.57],
    [-.04,-1.47,.03,.59],[0,-.54,-.03,.59],[-.03,-.16,-.06,.685],[.09,.25,-.115,.616],
    [.11,.58,-.065,.57],[.06,.95,.096,.618],[-.075,1.37,.153,.595],[-.11,1.63,.087,.592],
    [.02,1.97,-.06,.507],[.08,2.26,-.18,.374],[0,2.61,-.19,.23],[0,2.87,-.18,.02]],32,2.51);
  // Knuckled roots climb over the inner lip, never out onto the running line.
  for(let i=0;i<6;i++) {
    const a=i*Math.PI/3+.18;
    const foot=(angle:number,d:number,h:number,r:number):Ring=>{
      const p=polar(angle).multiplyScalar(d);return [p.x,h,p.z,r];
    };
    stroke([foot(a,.967,-.18,.106),foot(a,.877,.13,.176),foot(a+.14,.628,.37,.223),
      foot(a+.39,.44,.76,.184),foot(a+.51,.325,1.18,.078)],10,.98);
  }
  stroke([[.02,.84,.03,.32],[-.21,1.31,.42,.295],[-.24,1.59,.73,.238],[-.32,1.85,.907,.172]],14,.73,true);
  stroke([[.11,.26,.09,.21],[-.331,.64,-.32,.245],[-.51,.94,-.59,.168],[-.565,1.06,-.77,.115]],10,-.76,true);
  const g=new BufferGeometry().setIndex(tri);
  g.setAttribute('position',new Float32BufferAttribute(xyz,3));g.setAttribute('color',new Float32BufferAttribute(rgb,3));
  g.computeVertexNormals();return g;
}
