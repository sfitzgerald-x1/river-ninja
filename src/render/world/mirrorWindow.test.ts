import * as T from 'three';
import { expect,it } from 'vitest';
import { MirrorWindow } from './mirrorWindow';

const plane=new T.Matrix4().makeScale(1,-1,1), view=new T.Matrix4();
const water=(x:number)=>new T.Box3(new T.Vector3(x-.1,0,-.5),new T.Vector3(x+.1,0,.5));

it('repopulates the mirror on the same frame as a turn, including ripple and filter neighbours',()=>{
  const window=new MirrorWindow();
  const trees=new T.InstancedMesh(new T.BoxGeometry(.001,.001,.001),new T.MeshBasicMaterial(),4);
  const at=[[-.6,0],[-.71,.049],[.6,0],[.71,.049]];
  at.forEach(([x,y],i)=>trees.setMatrixAt(i,new T.Matrix4().makeTranslation(x,y,0)));
  window.forest(trees);
  const sphere=trees.boundingSphere!.clone();
  for(const x of [-.6,.6,-.6]) {
    window.begin();window.include(water(x),view);window.pack(view,plane);
    expect(trees.count).toBe(2);
    const m=new T.Matrix4();trees.getMatrixAt(0,m);
    expect(m.elements[12]).toBeCloseTo(x);
    expect(trees.boundingSphere).toEqual(sphere);
  }
  // A strip through the camera cannot be projected safely. Keep the full picture.
  window.begin();window.include(water(.6),new T.Matrix4().makeScale(0,0,0).multiplyScalar(0));
  window.pack(view,plane);expect(trees.count).toBe(4);
  trees.geometry.dispose();trees.material.dispose();trees.dispose();
});

it('trims only the two ends of a static proxy, restoring the full range on a vertex change',()=>{
  const g=new T.BufferGeometry(), positions=new Float32Array(3*384*3);
  for(let i=0;i<384*3;i++) positions[i*3]=i<384?-.6:i<768?0:.6;
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial()),window=new MirrorWindow();
  window.shore(mesh);
  for(const x of [-.6,.6]) {
    window.begin();window.include(water(x),view);window.pack(view,plane);
    expect(g.drawRange).toEqual({start:x<0?0:768,count:384});
  }
  g.attributes.position.needsUpdate=true;
  window.pack(view,plane);
  expect(g.drawRange).toEqual({start:0,count:1152});
  g.dispose();mesh.material.dispose();
});
