import * as T from 'three';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import ink from './garden-seal-ink.webp?url';
import cut from './garden-seal-cut.webp?url';

/** Channel order matches the seasonal field, not the clockwise order on the stone. */
export type SealSeason = 'summer' | 'autumn' | 'spring' | 'winter';
const channel = { summer: 0, autumn: 1, spring: 2, winter: 3 };
const { at: [x, z], r, up } = GARDEN_PLAN.seal;

/** A decal over the existing arena. No solid, secondary light pass or program change
 * when a quarter wakes. Geometry, textures and material are owned by the world root. */
export function gardenSeal(floor: number, loader = new T.TextureLoader()) {
  const lit = new T.Vector4(0, 0, 0, 0);
  const maps = [ink, cut].map(url => {
    let loaded!: (ok: boolean) => void;
    const done = new Promise<boolean>(resolve => { loaded = resolve; });
    const texture = loader.load(url, () => loaded(true), undefined, () => loaded(false));
    texture.anisotropy = 8;
    return { texture, done };
  });
  maps[0].texture.colorSpace = T.SRGBColorSpace;
  const material = new T.ShaderMaterial({
    name: 'incisedGardenStone', fog: true,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      stone: { value: maps[0].texture }, carving: { value: maps[1].texture }, lit: { value: lit },
    },
    vertexShader: `#include <fog_pars_vertex>
      varying vec2 st;
      void main() {
        st = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      varying vec2 st;
      uniform sampler2D stone, carving;
      uniform vec4 lit;
      void main() {
        vec3 relief = texture2D(carving, st).rgb;
        // RG stores tangent-space XY. B is the thin luminous edge of each cut.
        vec2 xy = 2.0 * relief.rg - 1.0;
        vec3 n = vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
        float rake = dot(n, vec3(-0.42, 0.58, 0.70));
        vec3 base = texture2D(stone, st).rgb * (0.62 + 0.58 * rake);
        vec2 side = smoothstep(vec2(0.498), vec2(0.502), st);
        float strength = mix(mix(lit.x, lit.y, side.x), mix(lit.z, lit.w, side.x), side.y);
        float edge = smoothstep(0.045, 0.84, relief.b);
        gl_FragColor = vec4(base + strength * edge * vec3(1.02, 0.43, 0.095), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  // UV +U is west (-X), +V north (+Z): spring at upper left from the terrace.
  const disk = new T.CircleGeometry(r, 128).rotateX(-Math.PI / 2).rotateY(Math.PI);
  const mesh = new T.Mesh(disk, material);
  mesh.name = 'Garden seal';
  mesh.position.set(x, floor + up, z);
  mesh.visible = false;
  const ready = Promise.all(maps.map(m => m.done)).then(ok => { mesh.visible = ok.every(Boolean); });
  function set(season: SealSeason, strength: number) {
    lit.setComponent(channel[season], Number.isFinite(strength) ? T.MathUtils.clamp(strength, 0, 1) : 0);
  }
  return { mesh, ready, set };
}
