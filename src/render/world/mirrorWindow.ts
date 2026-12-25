import * as T from 'three';

// Only exclude complete runs of triangles. Never rebuild or reorder the shared bank index.
const RUN=128*3;

/** The part of the mirror that potentially visible water can sample, in clip space.
 * The renderer still uses the same camera, target and shaders. Only the list of
 * static proxies submitted to that target changes. */
export class MirrorWindow {
  private readonly rect=new T.Box2();
  private readonly v=new T.Vector4();
  private readonly p=new T.Vector2();
  private readonly frustum=new T.Frustum();
  private readonly crop=new T.Matrix4();
  private readonly banks:{mesh:T.Mesh;spans:T.Box3[];start:number;end:number;version:number}[]=[];
  private readonly trees:{mesh:T.InstancedMesh;boxes:T.Box3[];matrices:T.Matrix4[]}[]=[];

  shore(mesh:T.Mesh) {
    const {attributes:{position},index,drawRange}=mesh.geometry;
    if(!(position instanceof T.BufferAttribute)) return;
    const start=drawRange.start,end=Math.min(start+drawRange.count,index?.count??position.count);
    const v=new T.Vector3(),spans:T.Box3[]=[];
    for(let i=start;i<end;i+=RUN) {
      const b=new T.Box3();
      for(let k=i;k<Math.min(i+RUN,end);k++) b.expandByPoint(v.fromBufferAttribute(position,index?index.getX(k):k));
      spans.push(b.translate(mesh.position).expandByScalar(.01));
    }
    this.banks.push({mesh,spans,start,end,version:position.version});
  }

  forest(mesh:T.InstancedMesh) {
    // Keep the full original sort sphere. Read the exact static matrices the mirror borrowed.
    mesh.computeBoundingSphere();
    if(!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const matrices=Array.from({length:mesh.count},(_,i)=>{
      const m=new T.Matrix4();mesh.getMatrixAt(i,m);return m;
    });
    const boxes=matrices.map(m=>mesh.geometry.boundingBox!.clone().applyMatrix4(m).expandByScalar(.01));
    this.trees.push({mesh,matrices,boxes});
  }

  begin() { this.rect.makeEmpty(); }

  include(box:T.Box3,vp:T.Matrix4) {
    const {min,max}=box;
    for(let i=0;i<8;i++) {
      const v=this.v.set(i&1?max.x:min.x,i&2?max.y:min.y,i&4?max.z:min.z,1).applyMatrix4(vp);
      if(v.w<.1) { this.rect.min.set(-1,-1);this.rect.max.set(1,1);return; }
      this.rect.expandByPoint(this.p.set(v.x/v.w,v.y/v.w));
    }
  }

  pack(vp:T.Matrix4,mirror:T.Matrix4) {
    // pond.ts: UV displacement ≤ .0045 horizontally and .0125+.012*(.38+.28)
    // vertically. Double for NDC and add more than a texel at 448 × 256.
    const {min,max}=this.rect;
    const l=Math.max(-1,min.x-.018),r=Math.min(1,max.x+.018);
    const b=Math.max(-1,min.y-.056),t=Math.min(1,max.y+.056);
    const crop=r>l && t>b;
    if(crop) this.frustum.setFromProjectionMatrix(this.crop.set(
      2/(r-l),0,0,-(l+r)/(r-l), 0,2/(t-b),0,-(t+b)/(t-b), 0,0,1,0, 0,0,0,1,
    ).multiply(vp).multiply(mirror));
    for(const {mesh,spans,start,end,version} of this.banks) {
      const g=mesh.geometry;
      let i=0,j=spans.length;
      // Alarm papers can move, and a collected find changes the index. Fall back
      // to the complete proxy if its original bounds no longer describe it.
      if(crop && (g.attributes.position as T.BufferAttribute).version===version && !g.index?.version) {
        while(i<j&&!this.frustum.intersectsBox(spans[i])) i++;
        while(i<j&&!this.frustum.intersectsBox(spans[j-1])) j--;
      }
      mesh.visible=i<j;
      if(mesh.visible) g.setDrawRange(start+RUN*i,Math.min(end,start+RUN*j)-start-RUN*i);
    }
    for(const {mesh,matrices,boxes} of this.trees) {
      let count=0;
      for(let i=0;i<boxes.length;i++) if(!crop||this.frustum.intersectsBox(boxes[i])) mesh.setMatrixAt(count++,matrices[i]);
      mesh.count=count;
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
}
