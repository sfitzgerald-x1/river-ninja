import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createInkMaterial } from '../ink';
import type { Stem } from './stems';

export interface Sapling {
  kind: 'pine' | 'blossom' | 'maple' | 'summer';
  seed: number;
  stem: Stem;
  matrix: T.Matrix4;
  scenery?: boolean;
}

export function cultivar(kind: Sapling['kind'], seed: number, height: number) {
  const h = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
  if (kind === 'blossom') return `CherryBlossom_${1 + ((h >>> 6) % 5)}`;
  if (kind === 'maple' || kind === 'summer') return `${kind==='summer'?'Summer':'Maple'}_${1 + ((h >>> 7) % 6)}`;
  if (height >= 11) return `GiantPine_${1 + h % 3}`;
  if (h % 13 === 0) return `TwistedTree_${1 + h % 3}`;
  if (h % 7 === 0) return `CommonTree_${1 + h % 3}`;
  return `Pine_${1 + h % 5}`;
}

type Part = { geometry: T.BufferGeometry; material: T.Material };
// Keep the old cherry and its two low forks together at the overlook.
// The proxy pass must switch on the very same frame as the detailed kit.
export function crownRange(kind:string, matrix:T.Matrix4, horizon:number) {
  return kind==='blossom' && matrix.getMaxScaleOnAxis()>=1.65 ? Math.max(horizon,190) : horizon;
}

type Row = { matrix: T.Matrix4; anchor: T.Matrix4; stem: Stem; scenery?: boolean; kind:Sapling['kind']; skirt?:boolean };
type Batch = { rows: Row[]; near: T.InstancedMesh[]; mid: T.InstancedMesh[] };

/** One file shares the bark and cutout textures across all variants.
 * Quantization inserts an offset and a scale at the parent node. Bake that once,
 * in float space, so all daughter meshes can use one decor transform. */
export async function readForest(signal?: AbortSignal) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Relative production builds share this chunk under dist/assets/ between
  // game.html and pages/*.html. Their document-relative roots differ.
  const base = import.meta.env.BASE_URL;
  const root = base === './' ? new URL(/* @vite-ignore */ '../nature/', import.meta.url).href : `${base}nature/`;
  // A superseding level must not join the old loader's stalled URL request.
  const response = await fetch(`${root}forest.glb`, { signal });
  if (!response.ok) throw new Error(`Forest request failed: ${response.status}`);
  const { scene } = await loader.parseAsync(await response.arrayBuffer(), root);
  scene.updateMatrixWorld();
  const variants = new Map<string, Part[]>();
  const images = new Set<T.Texture>();
  const surfaces = new Map<T.MeshStandardMaterial, T.Material>();
  for (const node of scene.children) {
    const parts: Part[] = [];
    variants.set(node.name, parts);
    node.traverse(m => {
      if (!(m instanceof T.Mesh)) return;
      const source: T.MeshStandardMaterial = m.material;
      const map = source.map!;
      images.add(map);
      let material = surfaces.get(source);
      if (!material) {
        const leaf = source.name.startsWith('Leaves'), pink = source.name.includes('Cherry');
        const ink = createInkMaterial({ color: !leaf ? '#484242' : pink ? '#f9b5aa' : '#425255',
          side: T.DoubleSide, scale: 9, strength: 1.24, nature: leaf ? pink ? 'bloom' : 'needle' : 'bark' });
        ink.map = map;
        ink.alphaTest = leaf ? .33 : 0;
        ink.shadowSide = T.DoubleSide;
        material = ink;
        surfaces.set(source, material);
      }
      const g: T.BufferGeometry = m.geometry;
      const p = g.getAttribute('position');
      const xyz = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
      for (let i=0; i<p.count; i++) xyz.setXYZ(i,p.getX(i),p.getY(i),p.getZ(i));
      g.setAttribute('position',xyz);
      g.applyMatrix4(m.matrixWorld);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      parts.push({ geometry: g, material });
    });
  }
  // Reuse decoded hardwoods. Only the leaf material differs — the branch
  // forks, pressure textures, alpha masks and packed geometry remain shared.
  const seasonal = new Set<T.Material>();
  for (const summer of [false,true]) for (let i = 0; i < 6; i++) {
    const source = `${i < 3 ? 'CommonTree' : 'TwistedTree'}_${i % 3 + 1}`;
    variants.set(`${summer?'Summer':'Maple'}_${i + 1}`, variants.get(source)!.map(part => {
      if (!(part.material instanceof T.MeshLambertMaterial) || !part.material.alphaTest) return part;
      const material = createInkMaterial({ color: summer ? '#6e963d' : i % 2 ? '#ed4420' : '#ffae2f',
        side: T.DoubleSide, scale: 9, strength: 1.24, nature: summer?'summer':'maple' });
      material.map = part.material.map;
      material.alphaTest = part.material.alphaTest;
      material.shadowSide = T.DoubleSide;
      seasonal.add(material);
      return { geometry: part.geometry, material };
    }));
  }
  for (const m of surfaces.keys()) m.dispose();
  return { variants, dispose() {
    for (const [name, parts] of variants) if (!name.startsWith('Maple_') && !name.startsWith('Summer_')) {
      for (const part of parts) part.geometry.dispose();
    }
    for (const m of seasonal) m.dispose();
    for (const m of surfaces.values()) m.dispose();
    for (const map of images) {
      map.dispose();
      if (typeof ImageBitmap !== 'undefined' && map.image instanceof ImageBitmap) map.image.close();
    }
  } };
}

export class Forest {
  readonly meshes: T.InstancedMesh[] = [];
  private batches: Batch[] = [];
  constructor(trees: Sapling[], kit: Awaited<ReturnType<typeof readForest>>) {
    const groups = new Map<string, Row[]>();
    for (const { kind, matrix, seed, stem, scenery } of trees) {
      const height = 8.6 * matrix.getMaxScaleOnAxis();
      const key = cultivar(kind, seed, height);
      if (!groups.has(key)) groups.set(key, []);
      if(stem.forked) {
        // The decoded branch bases are at 40–41% of the model. Pivot
        // there, preserving the anchor for culling, sway and reflections.
        // Two opposing, unequal low grafts close the underside of the
        // crown. Each uses the same bark & leaf draws as the main leader.
        const cherry=kind==='blossom';
        for(const side of [0,-1,1]) {
          const rise=side ? (cherry?4.15:4.98)+.53*side : cherry?8:9.1;
          const spread=(cherry?10.7:12.8)*(side?.72:1);
          const lift=2.34+.16*Math.sin(seed*2.41)+side*.19;
          const lean=side*(cherry?3.29:2.81);
          const graft=new T.Matrix4().makeRotationY(side*2.17).scale(new T.Vector3(spread,rise,spread));
          graft.elements[4]+=lean;
          graft.setPosition(-.405*lean,lift-.405*rise,0);
          groups.get(key)!.push({matrix:matrix.clone().multiply(graft),anchor:matrix,stem,scenery,kind,skirt:!!side});
        }
        continue;
      }
      // Short, non-climbable stems end at 45%, not 65%. Stretch the upper
      // graft down to meet that shoulder while leaving the treetop in place.
      const reach = (stem.box.max.y - matrix.elements[13]) / height < .55 ? 1.28 : 1;
      const ancient=kind==='blossom' && height>=8.6*1.65;
      const spread = ancient ? 13.4 : 8.6;
      const transform = matrix.clone().scale(new T.Vector3(spread, 8.6 * reach, spread));
      transform.elements[13] -= height * (reach - 1);
      groups.get(key)!.push({ matrix: transform, anchor: matrix, stem, scenery, kind });
      if(ancient) {
        // Old cherries fork low. Rotate two smaller scions so the weight
        // falls on opposite sides, retaining the one physical trunk.
        for(const side of [-1,1]) {
          const scion=matrix.clone().multiply(new T.Matrix4().makeRotationY(side*1.93));
          scion.scale(new T.Vector3(9.2,side>0?5.8:6.5,8.4));
          const lean = side*.72;
          scion.elements[4]+=scion.elements[5]*lean;
          scion.elements[12]-=scion.elements[5]*lean*.42;
          groups.get(key)!.push({matrix:scion,anchor:matrix,stem,scenery,kind});
        }
      }
    }
    for (const [key, rows] of groups) {
      const parts = kit.variants.get(key)!;
      const batch = (near: boolean) => parts.map(({ geometry, material }) => {
        const mesh = new T.InstancedMesh(geometry, material, rows.length);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.name = `${key}-${near ? 'near' : 'mid'}`;
        mesh.visible = false; mesh.count = 0;
        mesh.castShadow = near; mesh.receiveShadow = near;
        mesh.frustumCulled = false;
        this.meshes.push(mesh);
        return mesh;
      });
      this.batches.push({rows, near:batch(true), mid:batch(false)});
      for (const { stem, matrix } of rows) for (const { geometry } of parts) {
        stem.bounds.union(geometry.boundingSphere!.clone().applyMatrix4(matrix));
      }
    }
  }

  // The reflected frustum can see the island crown even when the main
  // camera cuts it off. Borrow the same grafts and maps, not the culled list.
  reflect(visitor:(mesh:T.InstancedMesh, transforms:T.Matrix4[])=>void) {
    for(const {near,rows} of this.batches) {
      const transforms=rows.map(r=>r.matrix);
      for(const mesh of near) visitor(mesh,transforms);
    }
  }

  update(eye: T.Vector3, horizon: number) {
    for (const mesh of this.meshes) mesh.count = 0;
    for (const { rows, near, mid } of this.batches) {
      for (const { matrix, anchor, stem, scenery, kind, skirt } of rows) {
        const range=crownRange(kind,anchor,horizon);
        const e = anchor.elements;
        const d = (e[12]-eye.x)**2 + (e[13]-eye.y)**2 + (e[14]-eye.z)**2;
        // Unpaired scenery has no silhouette batch past the horizon.
        if (scenery) stem.active = d <= range*range;
        if (d > range*range || (skirt && d>54*54) || (!stem.visible && d > 42*42)) continue;
        for (const mesh of d <= 42*42 ? near : mid) mesh.setMatrixAt(mesh.count++, matrix);
      }
    }
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
