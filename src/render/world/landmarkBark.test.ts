import {expect,it} from 'vitest';
import {sprig} from './sprig';
import {FoliageFade} from './foliageFade';
import {landmarkSprig} from './landmarkBark';
import {reduceCrown,thinMaple} from './crown';

it('closes the six-point sockets without editing a borrowed kit or detaching the far tier',()=>{
  for(const cherry of [false,true]) {
    const {branch}=sprig(cherry ? 4 : 5,cherry);
    const low=reduceCrown(branch,false);
    thinMaple(branch,low,false);
    const source=branch.attributes.position.array.slice();
    const {geometry,ink,far}=landmarkSprig(branch,cherry,new FoliageFade());
    const {position,uv,fibre,color,crownTarget}=geometry.attributes;
    expect(ink.defines?.INK_TREE_DOOR).toBe(1);
    expect(branch.attributes.position.array).toEqual(source);
    expect(geometry.index!.count).toBe(branch.index!.count);
    expect(far.attributes.crownTarget).toBe(crownTarget);
    expect(far.attributes.fibre).toBe(fibre);
    expect(far.index!.count).toBeLessThanOrEqual(low.index!.count);
    for(let i=0;i<position.count;i+=6) {
      expect(fibre.getW(i)).toBeGreaterThan(0);
      expect(color.getX(i)).toBeGreaterThan(color.getZ(i));
      if(uv.getY(i)===0 || uv.getY(i)===1) {
        for(let j=i+1;j<i+6;j++) for(let k=0;k<3;k++)
          expect(position.getComponent(j,k)).toEqual(position.getComponent(i,k));
      }
    }
  }
});
