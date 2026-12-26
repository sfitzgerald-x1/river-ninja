import * as T from 'three';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';

/** The Shogun's hall has its own continuous fascia projection. Up to its
 * doors, project the other ceilings once for both terrain and architecture.
 * A lintel is shelter even when made of stone; a gallery filled to the ground
 * is not. The pagoda's split floor shelters the lower storey, not its own top. */
export function fortressSnow(level: Level, hallZ: number, terrain: T.ShaderMaterial, forms: T.ShaderMaterial) {
  const gate = level.solids.find(s => s.tag === 'g0-gatehouse-lintel');
  if (!gate || gate.box.min.z >= hallZ || !level.backdrop.snow) return;
  const inside = (z: number) => z >= gate.box.min.z && z < hallZ;
  const ground = new Heightfield(level.terrain);
  const roofs = level.solids.filter(({ box, tag, material }) => inside(box.min.z) && (
    material === 'roof' || tag === 'lintel' || tag === 'g0-gatehouse-lintel' ||
    // Only what hangs is a ceiling: the gatehouse at S4, the rooms behind the
    // garden's gates and the wall over their mouths. Buried jambs beside a
    // real lintel would drag its filtered height down towards the floor.
    ((tag === 'gatehouse' || tag === 'garden-door-house' || tag === 'garden-door-niche' || tag === 'court-wall') && box.min.y > ground.height((box.min.x+box.max.x)/2, (box.min.z+box.max.z)/2)) ||
    // The court cuts the first half metre of the stair tower into a separate ice face.
    tag === 'stair-tower' || tag === 'court-ice' || tag === 'temple-gatehouse' ||
    tag === 'pagoda-floor' || tag === 'pagoda-edge'
  )).map(s => s.box);
  for (const d of level.drawn ?? []) if (d.kind === 'roof' && inside(d.box.min.z)) roofs.push(d.box);

  // Install before material variants are cloned, fill once the architecture
  // batches have emitted their actual roof skins (including decor-only gates).
  const map = new T.DataTexture(null, 1, 1, T.RGFormat, T.HalfFloatType);
  map.minFilter = map.magFilter = T.LinearFilter;
  const bounds = new T.Vector4();
  for (const m of [terrain, forms]) {
    m.defines.FORTRESS_SNOW = 1;
    m.uniforms.fortressBounds = { value: bounds };
    m.uniforms.fortressCeiling = { value: map };
  }
  return (cover: readonly T.Box3[]) => {
    // Include the front gate and curtain eaves in front of the collision line.
    const front = gate.box.min.z - 4;
    for (const strip of cover) if (strip.max.z >= front && strip.min.z < hallZ) roofs.push(strip);
    const scale = 2; // same half-metre grid as falling snow, padded by clear sky
    const left = Math.floor(Math.min(...roofs.map(b => b.min.x))) - 1;
    const near = Math.floor(Math.min(...roofs.map(b => b.min.z))) - 1;
    const width = (Math.ceil(Math.max(...roofs.map(b => b.max.x))) + 1 - left) * scale;
    const height = (Math.ceil(Math.max(...roofs.map(b => b.max.z))) + 1 - near) * scale;
    const data = new Uint16Array(width * height * 2), covered = T.DataUtils.toHalfFloat(1);
    for (const { min, max } of roofs) {
      const top = T.DataUtils.toHalfFloat(min.y);
      for (let z = Math.floor((min.z - near) * scale); z < (max.z - near) * scale; z++) {
        for (let x = Math.floor((min.x - left) * scale); x < (max.x - left) * scale; x++) {
          const i = 2 * (z * width + x);
          data[i] = Math.max(data[i], top);
          data[i + 1] = covered; // Open sky stores (0,0).
        }
      }
    }
    bounds.set(left, near, scale / width, scale / height);
    map.image = { data, width, height };
    map.needsUpdate = true;
  };
}
