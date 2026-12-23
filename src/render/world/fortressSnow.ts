import * as T from 'three';
import type { Level } from '../../core/contract';

/** The Shogun's hall has its own continuous fascia projection. Up to its
 * doors, project the other ceilings once for both terrain and architecture.
 * A lintel is shelter even when made of stone; a gallery filled to the ground
 * is not. The pagoda's split floor shelters the lower storey, not its own top. */
export function fortressSnow(level: Level, hallZ: number, terrain: T.ShaderMaterial, forms: T.ShaderMaterial) {
  const gate = level.solids.find(s => s.tag === 'g0-gatehouse-lintel');
  if (!gate || gate.box.min.z >= hallZ || !level.backdrop.snow) return;
  const inside = (z: number) => z >= gate.box.min.z && z < hallZ;
  const roofs = level.solids.filter(({ box, tag, material }) => inside(box.min.z) && (
    material === 'roof' || tag === 'lintel' || tag === 'g0-gatehouse-lintel' || tag === 'gatehouse' ||
    // The court cuts the first half metre of the stair tower into a separate ice face.
    tag === 'stair-tower' || tag === 'court-ice' || tag === 'temple-gatehouse' ||
    tag === 'pagoda-floor' || tag === 'pagoda-edge'
  )).map(s => s.box);
  for (const d of level.drawn ?? []) if (d.kind === 'roof' && inside(d.box.min.z)) roofs.push(d.box);

  // Round eaves outwards so a narrow snow ribbon cannot run along an inside
  // wall. Store the highest underside, not the ridge, to keep exposed tiles white.
  const scale = 4;
  const left = Math.floor(Math.min(...roofs.map(b => b.min.x)));
  const near = Math.floor(gate.box.min.z);
  const width = (Math.ceil(Math.max(...roofs.map(b => b.max.x))) - left) * scale;
  const height = (Math.ceil(Math.max(...roofs.map(b => b.max.z))) - near) * scale;
  const data = new Uint16Array(width * height);
  for (const { min, max } of roofs) {
    const top = T.DataUtils.toHalfFloat(min.y);
    for (let z = Math.floor((min.z - near) * scale); z < (max.z - near) * scale; z++) {
      for (let x = Math.floor((min.x - left) * scale); x < (max.x - left) * scale; x++) {
        const i = z * width + x;
        data[i] = Math.max(data[i], top);
      }
    }
  }
  const map = new T.DataTexture(data, width, height, T.RedFormat, T.HalfFloatType);
  map.needsUpdate = true;
  const bounds = new T.Vector4(left, near, scale / width, scale / height);
  for (const m of [terrain, forms]) {
    m.defines.FORTRESS_SNOW = 1;
    m.uniforms.fortressBounds = { value: bounds };
    m.uniforms.fortressCeiling = { value: map };
  }
}
