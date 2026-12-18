import * as T from 'three';
export { InkPost } from './post';
export * from './brush';

/** A matte ink with distinct pools of light and shade. Works with the stage fog, with or
 * without post, and does not need a gradient texture per actor. Colours are sRGB inputs. */
export function createInkMaterial({ color, shadowColor, bands = 3 }: {
  color: T.ColorRepresentation; shadowColor?: T.ColorRepresentation; bands?: number;
}) {
  const light = new T.Color(color);
  return new T.ShaderMaterial({
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      base: { value: light }, shade: { value: shadowColor === undefined ? light.clone().multiplyScalar(0.34) : new T.Color(shadowColor) },
      steps: { value: Math.max(2, Math.round(bands)) },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 n;
      void main() {
        n = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 base, shade;
      uniform float steps;
      varying vec3 n;
      void main() {
        float d = dot(normalize(n), normalize(mat3(viewMatrix)*vec3(-.42,.82,.4)));
        float tone = floor(clamp(.45+.64*d,0.,.9999)*steps)/(steps-1.);
        gl_FragColor = vec4(mix(shade,base,tone),1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
