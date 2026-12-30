import { expect, it } from 'vitest';
import { bole } from './stems';

it('keeps the four conifer roots low and the knot inside the climb envelope',()=>{
  const mesh=bole();
  const {straight,forks}=mesh.attributes;
  // Near and every third spoke at distance. The widest live trunk is
  // .836 m; stress at 1.008 m. The shader clips just the low toes.
  for(const [attribute,axis] of [[straight,0],[forks,0],[forks,2]] as const) {
    for(const step of [1,3]) {
      const radii=(ring:number)=>Array.from({length:24/step},(_,i)=>{
        const j=ring*24+i*step;
        return Math.hypot(attribute.getComponent(j,axis),attribute.getComponent(j,axis+1));
      });
      const foot=radii(1),n=foot.length;
      expect(foot.filter((r,i)=>r>foot[(i+1)%n] && r>foot[(i+n-1)%n]).length).toBeGreaterThanOrEqual(3);
      expect(Math.max(...foot)-Math.min(...foot)).toBeGreaterThan(.38);
      expect(straight.getZ(3*24)).toBeLessThan(.25);
      for(let j=3;j<=12;j++) expect((Math.max(...radii(j))-.5)*1.008).toBeLessThan(.15);
      expect(Math.max(...radii(6))).toBeGreaterThan(.54);
    }
  }
  mesh.dispose();
});
