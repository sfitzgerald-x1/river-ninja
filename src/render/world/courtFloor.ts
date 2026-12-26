import * as T from 'three';
import type { Level } from '../../core/contract';
import { fortressSnow } from './fortressSnow';

/** One roof projection for both the terrain finish and indoor prop weathering.
 * The combat floor remains the original terrain: no second depth surface to
 * fight the ink decals or obscure the boss's ground warnings. */
export function courtFloor(level: Level, terrain: T.ShaderMaterial, forms: T.ShaderMaterial) {
  const slab = level.solids.find(s => s.tag === 'temple-hall');
  if (!slab) return;
  const { min, max } = slab.box;
  const projectSnow = fortressSnow(level, min.z, terrain, forms);
  const half = new T.Vector2((max.x - min.x) / 2, (max.z - min.z) / 2);
  const ceiling = new T.Vector3(min.x + half.x, min.y, min.z + half.y);
  // Opposite fascias are symmetric about the slab. Each pair overlaps the
  // hip, but the two pairs stop short of one another at the outer corners.
  const ends = half.clone(), sides = half.clone();
  const porch = new T.Vector2(), gilt = new T.Vector2();
  // The wind packs snow into the west corner beside the swept flags.
  // Keep the eaves themselves intact for flakes, contacts and props.
  const patio = level.drawn?.find(d => d.tag === 'forecourt-patio' && d.kind === 'paving')?.box;
  if (patio) {
    terrain.defines.FORECOURT_DRIFT = 1;
    terrain.uniforms.westFlags = { value: new T.Vector3(patio.min.x, patio.max.y, patio.min.z) };
  }
  for (const material of [terrain, forms]) {
    material.defines.SHOGUN_HALL = 1;
    material.uniforms.hallCeiling = { value: ceiling };
    material.uniforms.hallHalf = { value: half };
    material.uniforms.hallEnds = { value: ends };
    material.uniforms.hallSides = { value: sides };
    material.uniforms.hallPorch = { value: porch };
    material.uniforms.hallGilt = { value: gilt };
  }
  return { ends, sides, porch, gilt, projectSnow };
}

export const hallWash = `
#ifdef SHOGUN_HALL
  uniform vec3 hallCeiling;
  uniform vec2 hallHalf, hallEnds, hallSides, hallPorch, hallGilt;
  #ifdef FORECOURT_DRIFT
    uniform vec3 westFlags;
  #endif
  bool sheltered(vec3 point) {
    vec2 q=abs(point.xz-hallCeiling.xz);
    return point.y < hallCeiling.y && (
      all(lessThanEqual(q,hallEnds)) || all(lessThanEqual(q,hallSides)) ||
      all(lessThanEqual(q,hallPorch)) || all(lessThanEqual(q,hallGilt)));
  }
  #ifdef TERRAIN
    vec3 lacquer(vec3 point, float contact, float grain, float pool) {
      vec2 q=point.xz-hallCeiling.xz;
      vec2 pixel=min(vec2(.22),fwidth(q));
      // Long cedar boards with staggered butt joints, a rubbed high edge
      // and narrow sumi seams. Filter the strokes as they recede.
      float row=floor(q.x/.58);
      vec2 unit=vec2(.58,5.8);
      vec2 uv=q/unit+vec2(0.,fract(.397*row));
      vec2 edge=(.5-abs(fract(uv)-.5))*unit;
      float tone=fract(52.982*fract(dot(floor(uv),vec2(.06711,.005837))));
      float cut=fract(uv.x)+.09*sin(q.y*1.7+row)+grain*.23;
      float fibre=texture2D(field,vec2(cut*1.9,q.y*.044+tone)).r-.5;
      vec3 wood=mix(vec3(.077,.036,.023),vec3(.182,.081,.042),tone);
      wood*=1.+.53*fibre+.28*grain+.31*pool;
      // Soft broken reflections of the two rows of amber lamps. Reflect
      // the eye ray at the wood and intersect the plane of the shades.
      vec3 ray=point-cameraPosition;
      vec2 reflected=q+ray.xz*(6.8/max(.35,-ray.y));
      vec2 highlight=vec2(abs(reflected.x)-8.86,reflected.y-hallHalf.y+12.);
      highlight.y-=5.*clamp(floor(highlight.y*.2+.5),-1.,1.);
      highlight.x+=1.4*fibre+.58*grain;
      highlight*=vec2(.51,.23);
      float glow=1./(1.+dot(highlight,highlight));
      float sheen=1.-smoothstep(.0,.75,abs(normalize(ray).y));
      wood+=vec3(.47,.224,.064)*glow*glow*(.77+.68*fibre+.34*tone);
      wood+=vec3(.046,.053,.065)*sheen*(.85+.52*fibre);
      vec2 seam=(1.-smoothstep(vec2(.002),vec2(.016)+pixel*.46,edge))*(1.-pixel*3.8);
      wood*=1.-.79*max(seam.x,seam.y);
      // The double gilt edge encloses the unobstructed fighting lane.
      // No bright lines or seal on its centre that could read as a tell.
      vec2 inset=vec2(9.34,hallHalf.y-1.7)-abs(q);
      float rail=min(inset.x,inset.y);
      float aa=min(.09,fwidth(rail)*.48);
      float stripe=abs(rail);
      wood=mix(wood,vec3(.032,.017,.016),.74*(1.-smoothstep(.17,.19+aa,stripe)));
      float trim=min(abs(rail-.095),abs(rail+.097)*1.85);
      wood=mix(wood,vec3(.62,.334,.083)*(.93+.48*grain),1.-smoothstep(.019,.042+aa,trim));
      vec2 room=hallHalf-abs(q);
      float rim=smoothstep(.8,2.9,min(room.x,room.y));
      return wood*(.66+.34*rim)*(.6+.4*contact);
    }
  #endif
#endif
`;
