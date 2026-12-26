// Scalar selection before batching.
import * as T from 'three';
import type { Grove } from './grove';
import type { Forest } from './nature';
import { inSun, type StemBatches } from './stems';
import { forestReach, surveyView } from './range';
import { FADE_START, HORIZON, TREE_NEAR } from './foliageFade';
import { crownCut, crownWidth } from './crown';
import { sendUsed } from './sendUsed';

export function scalarView(this:Grove,camera:boolean,survey:boolean) {
    this['visibleStems'].pick(this['eye'],survey);
    for(let i=0;i<this['visibleStems'].count;i++) {
      const stem=this['visibleStems'].nearby[i];
      stem.visible=!camera||this['frustum'].intersectsSphere(stem.bounds);
    }
}

export function scalarCards(this:Grove,horizonDistance:number,survey:boolean) {
    for (let i=0; i<this['horizonMeshes'].length; i++) this['horizonMeshes'][i].count = 0;
    const cardStartSq = (FADE_START*horizonDistance) ** 2;
    this['crowns'].pick(this['eye'],survey);
    for(let i=0;i<this['crowns'].count;i++) {
      const {kind,matrix,stem}=this['crowns'].nearby[i];
      if (!stem.visible) continue;
      // Once installed, deciduous grafts thin in place all the way to fog.
      if (this['forest'] && (kind==='blossom' || kind==='maple' || kind==='summer')) continue;
      // On ascent the unbacked fallback continues to TREE_FAR without a card.
      if (!stem.active && horizonDistance !== HORIZON.journey) continue;
      // Overlap only the fade band. Complementary Bayer masks keep a single
      // opaque silhouette at every pixel, even on a turn between snapshots.
      const e = matrix.elements;
      const d2 = (e[12] - this['eye'].x) ** 2 + (e[13] - this['eye'].y) ** 2 + (e[14] - this['eye'].z) ** 2;
      if (d2 <= cardStartSq || (!survey && (e[12]-this['eye'].x)**2+(e[14]-this['eye'].z)**2>forestReach**2)) continue;
      const mesh = this['horizon'].get(kind)!;
      mesh.setMatrixAt(mesh.count++, matrix);
    }
    for (let i=0; i<this['horizonMeshes'].length; i++) {
      const mesh = this['horizonMeshes'][i];
      mesh.visible = mesh.count > 0;
      if (mesh.visible) sendUsed(mesh.instanceMatrix,mesh.count);
    }
}

export function scalarForest(this:Forest,eye:T.Vector3,horizon:number,survey=surveyView(eye)) {
    this['entries'].pick(eye,survey);
    for (let i=0;i<this['entries'].count;i++) {
        const {row,batch:{near,mid,far,shadow}}=this['entries'].nearby[i];
        const {matrix,anchor,stem,kind}=row,e=anchor.elements;
        if(!survey && (e[12]-eye.x)**2+(e[14]-eye.z)**2>forestReach**2) continue;
        const d = (e[12]-eye.x)**2 + (e[13]-eye.y)**2 + (e[14]-eye.z)**2;
        if(kind==='pine' && d>horizon*horizon) continue;
        const casts=!stem.plateau && d<=TREE_NEAR*TREE_NEAR;
        // A low sun can carry the shadow of a tree behind the camera into
        // the shot. Only submit its proxy; paint follows the view frustum.
        if(shadow && !stem.plateau && (this['sun'] ? inSun(stem.bounds,eye,this['sun'],1) : casts)) shadow.append(matrix);
        if(!stem.visible && (shadow || !casts)) continue;
        let meshes=casts ? near : mid;
        if(far && (shadow || !casts)) {
          // Use the individual graft's origin and scale, as in the shader.
          const a=matrix.elements;
          const span=Math.max(1,(a[0]*a[0]+a[1]*a[1]+a[2]*a[2])/(crownWidth*crownWidth));
          const r=(a[12]-eye.x)**2+(a[13]-eye.y)**2+(a[14]-eye.z)**2;
          if(r>crownCut*span) meshes=far;
        }
        meshes.append(matrix);
    }
    for(let i=0;i<this['tiers'].length;i++) this['tiers'][i].finish();
}

export function scalarBark(this:StemBatches,eye:T.Vector3,overview?:boolean) {
    const survey=surveyView(eye,overview);
    this['range'].pick(eye,survey);
    const meshes = this.meshes, stems = this['range'].nearby, sun = this['direction'];
    const ex = eye.x, ey = eye.y, ez = eye.z;
    for (let i=0; i<meshes.length; i++) meshes[i].count = 0;
    for (let i=0; i<this['range'].count; i++) {
      const stem = stems[i];
      if (!stem.active) continue;
      const m=stem.transform.elements;
      if(!survey && (m[12]-ex)**2+(m[14]-ez)**2>forestReach**2) continue;
      const slot = stem.batch;
      if (stem.visible) {
        // Squared distance to the box, not its centre. Stay scalar here:
        // Three's shared vector call sites box numbers in the full game.
        const min = stem.box.min, max = stem.box.max;
        const dx = Math.max(0, min.x-ex, ex-max.x);
        const dy = Math.max(0, min.y-ey, ey-max.y);
        const dz = Math.max(0, min.z-ez, ez-max.z);
        const limit=stem.detailed ? stem.releaseDistanceSq : stem.detailDistanceSq;
        stem.detailed=dx*dx + dy*dy + dz*dz <= limit;
        const target = this['bark'][slot * 2 + (stem.detailed ? 0 : 1)];
        // Positive green is reserved for Sight. Keep trunk profiles negative
        // so the shared wash always keeps this batch in its opaque pass.
        // A negative blue encodes a taller shoulder in the same hardwood draw.
        target.instanceColor?.setXYZ(target.count,stem.bark,0-stem.profile,stem.frost ? 1 : stem.sightline ? -1-stem.soil : stem.soil);
        target.setMatrixAt(target.count++,stem.transform);
      }
      // Do not use the view frustum for shadows; light can enter from behind.
      if (!stem.plateau && inSun(stem.bounds,eye,sun)) {
        const proxy = this['proxies'][slot];
        proxy.setMatrixAt(proxy.count++, stem.silhouette);
      }
    }
    for (let i=0; i<meshes.length; i++) {
      const mesh = meshes[i];
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        sendUsed(mesh.instanceMatrix,mesh.count);
        if(mesh.instanceColor) sendUsed(mesh.instanceColor,mesh.count);
      }
    }
}
