import * as T from 'three';
import { clamp } from '../../core/math';

// WHAT BROKEN ROCK IS MADE OF, for the skins drawn over the ground's own walls: uneven noise, columns with gullies between them, and the brush's
// light on their facets.
const fract = (v: number) => v - Math.floor(v);
export const hash = (a: number, b: number, c = 0) => fract(Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453);
/** value noise in space, −1 … 1 */
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  let s = 0;
  for (let n = 0; n < 8; n++) {
    const a = n & 1, b = (n >> 1) & 1, c = n >> 2;
    s += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * hash(i + a, k + c, j + b);
  }
  return 2 * s - 1;
}
/** the column at (x, z): its number, its neighbour's, and how far the edge between them is (m) */
export function column(x: number, z: number, size: number): { a: number; b: number; edge: number } {
  const u = x / size, v = z / size, i = Math.floor(u), j = Math.floor(v);
  let d1 = Infinity, d2 = Infinity, a = 0, b = 0;
  for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
    const cx = i + p + 0.5 + 0.8 * (hash(i + p, j + q, 1) - 0.5), cz = j + q + 0.5 + 0.8 * (hash(i + p, j + q, 2) - 0.5);
    const d = Math.hypot(u - cx, v - cz), id = (i + p) * 57 + (j + q) * 1013;
    if (d < d1) (d2 = d1), (b = a), (d1 = d), (a = id);
    else if (d < d2) (d2 = d), (b = id);
  }
  return { a, b, edge: (d2 - d1) * size * 0.5 };
}
/** (A channel of its own: the broken rock farther north has another light, and either may be there without the other.)
 * Lets the ground's wash read `mouthTone` (four signed bytes a vertex: light or dark, how much of all this, the wall's own way out in x and z). A mesh
 * without it is drawn as ever. Each facet takes its light by how it turns away from its own wall, as if lit from the wall's left and above. */
export function toneRock(ground: T.ShaderMaterial): void {
  if (ground.vertexShader.includes('mouthTone')) return;
  const put = (code: string, at: string, by: string) => {
    if (code.split(at).length !== 2) throw new Error(`broken rock: the ground shader has no single "${at}"`);
    return code.replace(at, by);
  };
  ground.vertexShader = 'attribute vec4 mouthTone;\nvarying vec4 mouthShade;\n' + put(ground.vertexShader, 'surfaceMix=paintMix; grove=canopy;', 'surfaceMix=paintMix; grove=canopy; mouthShade=mouthTone;');
  // (the wash's own beds run level across the whole wall, one every 0.8 m: here they show only in patches)
  const beds = put(ground.fragmentShader, 'mix(paperInk,plate,mineralSlope*(1.-.53*cliff))', 'mix(paperInk,plate,mineralSlope*(1.-.53*cliff)*(1.-min(1.,1.6*mouthShade.y)*(1.-.55*smoothstep(.5,.72,cleft.r+.3*grain))))');
  ground.fragmentShader = 'varying vec4 mouthShade;\n' + put(beds, '#include <colorspace_fragment>', `if(mouthShade.y>0.) {
          float away=distance(p,cameraPosition), off=smoothstep(12.,55.,away);
          float near=mouthShade.y*(1.-.74*smoothstep(58.,135.,away)); // the valley's haze takes it back
          vec3 face=normalize(vec3(mouthShade.z,.16,mouthShade.w)+vec3(0.,0.,1e-4)), light=.66*face+vec3(-.6*face.z,.45,.6*face.x);
          float lit=1.5*(dot(plane,light)-dot(face,light))+mouthShade.x+.28*grain;
          float snowy=smoothstep(.3,.62,gl_FragColor.g);
          vec3 pale=mix(vec3(.17,.18,.195),vec3(.44,.435,.44),off);
          if(lit>0.) gl_FragColor.rgb=mix(gl_FragColor.rgb,max(gl_FragColor.rgb,pale),near*min(.62,1.1*lit)*(.6+.8*clamp(grain+.5,0.,1.)));
          else gl_FragColor.rgb*=1.+near*max(-.72,lit*(1.1-.7*snowy));
        }
        #include <colorspace_fragment>`);
}
export const tones = (rows: readonly (readonly [number, number, number, number])[]) => new T.BufferAttribute(new Int8Array(rows.flatMap((r) => r.map((v) => 127 * clamp(v, -1, 1)))), 4, true);
