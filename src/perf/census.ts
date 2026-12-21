// What the camera draws, grouped by who owns it: the main pass's draw calls and triangles per scene owner (the named
// ancestor nearest the scene root — the world renderer's groups, a character, the VFX), with each owner's heaviest
// meshes. Used by the perf page (&census=1) at the frame with the most draw calls, so a view over budget names its
// contributors. Counts what three's main render submits for this camera, by its own rules (WebGLRenderer.projectObject
// + renderBufferDirect): a visible object on one of the camera's layers (each object tested on its own layers),
// frustum-passing when frustum-culled, with a visible material; a multi-material object draws once per geometry group
// whose material is visible; each draw covers the intersection of the geometry's drawRange (and the group's range)
// with its index / vertex count, and a draw with nothing in that range is not submitted; an InstancedMesh multiplies
// triangles by its count and draws nothing at count 0; so does a plain InstancedBufferGeometry (its instanceCount, bounded
// by its instanced attributes). Shadow, reflection and post passes are not included.
import * as THREE from 'three';

export interface CensusRow {
  owner: string;
  draws: number;
  tris: number;
  /** the owner's heaviest meshes: name [material] draws / triangles */
  top: string[];
}
export interface Census {
  draws: number;
  tris: number;
  rows: CensusRow[];
}

const frustum = new THREE.Frustum();
const pv = new THREE.Matrix4();

/** The owner label of `o`: the chain of names from the scene root's child down to the first named node (≤ 2 deep). */
function ownerOf(o: THREE.Object3D, root: THREE.Object3D): string {
  const chain: THREE.Object3D[] = [];
  for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) chain.push(p);
  chain.reverse();
  const named = chain.filter((c) => c.name);
  if (!named.length) {
    // unnamed: by what it is (material name or shader, geometry type) — enough to find its maker
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    const mat = Array.isArray(m) ? m[0] : m;
    const shader = mat && 'fragmentShader' in mat ? ((mat as THREE.ShaderMaterial).fragmentShader.match(/\/\/\s*([\w -]{4,40})/)?.[1] ?? '') : '';
    return `(unnamed ${chain[0]?.type ?? o.type}: ${mat?.name || mat?.type || '?'}${shader ? ` "${shader.trim()}"` : ''}, ${(o as THREE.Mesh).geometry?.type ?? ''})`;
  }
  return named
    .slice(0, 2)
    .map((c) => c.name)
    .join(' › ');
}

/** The draws three submits for `r` and the index / vertex elements they cover (renderBufferDirect's range rules). */
export function submitted(r: THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite): { draws: number; elements: number } {
  const g = r.geometry as THREE.BufferGeometry | undefined;
  if (!g) return { draws: 0, elements: 0 };
  const total = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
  const rangeStart = g.drawRange.start;
  const rangeEnd = Math.min(total, g.drawRange.start + g.drawRange.count);
  const span = (start: number, end: number) => Math.max(0, Math.min(rangeEnd, end) - Math.max(rangeStart, start));
  const mats = r.material as THREE.Material | THREE.Material[];
  if (!Array.isArray(mats)) {
    if (!mats?.visible) return { draws: 0, elements: 0 };
    const e = span(0, Infinity);
    return e > 0 ? { draws: 1, elements: e } : { draws: 0, elements: 0 };
  }
  // multi-material: one draw per group whose material is visible (no groups: nothing is drawn)
  let draws = 0;
  let elements = 0;
  for (const grp of g.groups) {
    const m = mats[grp.materialIndex ?? 0];
    if (!m?.visible) continue;
    const e = span(grp.start, grp.start + grp.count);
    if (e <= 0) continue;
    draws++;
    elements += e;
  }
  return { draws, elements };
}

export function census(root: THREE.Object3D, camera: THREE.Camera, topPerOwner = 4): Census {
  root.updateMatrixWorld();
  camera.updateMatrixWorld();
  pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(pv);
  const by = new Map<string, { draws: number; tris: number; meshes: { label: string; draws: number; tris: number }[] }>();
  /** instances a plain InstancedBufferGeometry draws, as three bounds it: min(instanceCount, the instanced attributes'
   *  count × meshPerAttribute — an InstancedBufferAttribute, or an interleaved attribute whose buffer is an
   *  InstancedInterleavedBuffer); 1 for an ordinary geometry. (three takes the first instanced attribute it binds; with
   *  several of different lengths the smallest is the safe bound, and they agree in practice.) */
  const instancesOf = (g: THREE.BufferGeometry | undefined): number => {
    const ig = g as THREE.InstancedBufferGeometry | undefined;
    if (!ig?.isInstancedBufferGeometry) return 1;
    let n = ig.instanceCount;
    for (const a of Object.values(ig.attributes)) {
      const ia = a as THREE.InstancedBufferAttribute;
      const il = a as THREE.InterleavedBufferAttribute;
      const data = il.isInterleavedBufferAttribute ? (il.data as THREE.InstancedInterleavedBuffer & { isInstancedInterleavedBuffer?: boolean }) : null;
      if (ia.isInstancedBufferAttribute) n = Math.min(n, ia.count * ia.meshPerAttribute);
      else if (data?.isInstancedInterleavedBuffer) n = Math.min(n, data.count * data.meshPerAttribute);
    }
    return Number.isFinite(n) ? Math.max(0, n) : 1;
  };
  let draws = 0;
  let tris = 0;
  root.traverseVisible((o) => {
    const r = o as THREE.Mesh & { isInstancedMesh?: boolean; count?: number; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
    if (!(r.isMesh || r.isPoints || r.isLine || r.isSprite)) return;
    if (!o.layers.test(camera.layers)) return; // (children are still visited: three tests layers object by object)
    if (r.isInstancedMesh && !r.count) return;
    if (r.frustumCulled && !(r.isSprite ? frustum.intersectsSprite(r as unknown as THREE.Sprite) : frustum.intersectsObject(r))) return;
    const { draws: groups, elements } = submitted(r);
    if (!groups) return;
    const n = r.isInstancedMesh ? r.count! : instancesOf(r.geometry);
    if (!n) return;
    const t = r.isMesh ? (elements / 3) * n : 0;
    draws += groups;
    tris += t;
    const owner = ownerOf(o, root);
    const e = by.get(owner) ?? { draws: 0, tris: 0, meshes: [] };
    if (!by.has(owner)) by.set(owner, e);
    e.draws += groups;
    e.tris += t;
    const mat = Array.isArray(r.material) ? r.material.map((m) => m.type).join('+') : r.material?.type ?? '';
    const wp = new THREE.Vector3().setFromMatrixPosition(r.matrixWorld);
    e.meshes.push({ label: `${o.name || o.type}${n !== 1 ? `×${n}` : ''} [${mat}] @(${wp.x.toFixed(0)},${wp.z.toFixed(0)})`, draws: groups, tris: t });
  });
  const rows = [...by]
    .map(([owner, e]) => ({
      owner,
      draws: e.draws,
      tris: Math.round(e.tris),
      top: e.meshes
        .sort((a, b) => b.tris - a.tris || b.draws - a.draws)
        .slice(0, topPerOwner)
        .map((m) => `${m.label} ${m.draws}/${Math.round(m.tris / 1000)}k`),
    }))
    .sort((a, b) => b.draws - a.draws || b.tris - a.tris);
  return { draws, tris: Math.round(tris), rows };
}
