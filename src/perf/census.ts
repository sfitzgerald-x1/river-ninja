// What the camera draws, grouped by who owns it: the main pass's draw calls and triangles per scene owner (the named
// ancestor nearest the scene root — the world renderer's groups, a character, the VFX), with each owner's heaviest
// meshes. Used by the perf page (&census=1) at the frame with the most draw calls, so a view over budget names its
// contributors. Counts what three's main render would submit for this camera: visible, non-empty, frustum-passing
// meshes, lines and points (one call per material group); shadow, reflection and post passes are not included.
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

export function census(root: THREE.Object3D, camera: THREE.Camera, topPerOwner = 4): Census {
  root.updateMatrixWorld();
  camera.updateMatrixWorld();
  pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(pv);
  const by = new Map<string, { draws: number; tris: number; meshes: { label: string; draws: number; tris: number }[] }>();
  let draws = 0;
  let tris = 0;
  root.traverseVisible((o) => {
    const r = o as THREE.Mesh & { isInstancedMesh?: boolean; count?: number; isPoints?: boolean; isLine?: boolean; isSprite?: boolean };
    if (!(r.isMesh || r.isPoints || r.isLine || r.isSprite)) return;
    if (r.isInstancedMesh && !r.count) return;
    if (r.frustumCulled && !frustum.intersectsObject(r)) return;
    const g = r.geometry as THREE.BufferGeometry | undefined;
    const groups = Array.isArray(r.material) ? Math.max(1, g?.groups.length ?? 1) : 1;
    const per = g ? (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / (r.isMesh ? 3 : 1) : 0;
    const n = r.isInstancedMesh ? r.count! : 1;
    const t = r.isMesh ? per * n : 0;
    draws += groups;
    tris += t;
    const owner = ownerOf(o, root);
    const e = by.get(owner) ?? { draws: 0, tris: 0, meshes: [] };
    if (!by.has(owner)) by.set(owner, e);
    e.draws += groups;
    e.tris += t;
    const mat = Array.isArray(r.material) ? r.material.map((m) => m.type).join('+') : r.material?.type ?? '';
    const wp = new THREE.Vector3().setFromMatrixPosition(r.matrixWorld);
    e.meshes.push({ label: `${o.name || o.type}${r.isInstancedMesh ? `×${n}` : ''} [${mat}] @(${wp.x.toFixed(0)},${wp.z.toFixed(0)})`, draws: groups, tris: t });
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
