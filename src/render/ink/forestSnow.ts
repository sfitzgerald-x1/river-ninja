import * as T from 'three';
import { Rng } from '../../core/math';

// Three independent drift layers in one repeatable atlas. Raster only at
// init/resize, never into an extra render target on the way to the composite.
export function forestSnow() {
  const atlas = new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat);
  atlas.wrapS = atlas.wrapT = T.RepeatWrapping;
  atlas.minFilter = atlas.magFilter = T.LinearFilter;
  const layers = [new T.Vector2(), new T.Vector2(), new T.Vector2()];
  const eye = new T.Vector3(), last = new T.Vector3(), motion = new T.Vector3();
  let following = false;

  function resize(width: number, height: number) {
    const w = Math.min(960, Math.ceil(width / 2)), h = Math.min(540, Math.ceil(height / 2));
    if (w === atlas.image.width && h === atlas.image.height) return;
    const field = new Uint8Array(w*h*4), r = new Rng(9517);
    for (let c = 0; c < 3; c++) for (let i = 0; i < [60,170,390][c]; i++) {
      const x = r.next()*w, y = r.next()*h, span = Math.max(.92, r.range(.44,1.21)*[5.7,3.2,1.93][c]*h/540);
      const light = r.range(.44,1)*[1,.97,.74][c];
      for (let v = Math.floor(y-span); v <= y+span; v++) for (let u = Math.floor(x-span); u <= x+span; u++) {
        const d = Math.hypot((u-x)*1.14+(v-y)*.22,v-y)/span;
        if (d >= 1) continue;
        const at = 4*(((v%h+h)%h)*w+(u%w+w)%w)+c;
        field[at] = Math.max(field[at], 255*light*(1-T.MathUtils.smoothstep(d,.08,1)));
      }
    }
    atlas.dispose(); atlas.image = {data:field, width:w, height:h}; atlas.needsUpdate = true;
  }

  function track(camera: T.Camera, weight: number) {
    if (!weight) { following = false; return; }
    motion.subVectors(camera.position, eye);
    // Cut, don't pan across a teleport or a camera reset.
    if (following && motion.lengthSq() < 16) {
      const m = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
      const x = m[0]*motion.x+m[4]*motion.y+m[8]*motion.z;
      const y = m[1]*motion.x+m[5]*motion.y+m[9]*motion.z;
      const dx = m[0]*last.x+m[4]*last.y+m[8]*last.z;
      const dy = m[1]*last.x+m[5]*last.y+m[9]*last.z;
      for (let i=0; i<3; i++) {
        const depth = i===0 ? 2 : i===1 ? 4 : 7;
        layers[i].x = (layers[i].x+.5*p[0]*(x/depth-dx))%1;
        layers[i].y = (layers[i].y+.5*p[5]*(y/depth-dy))%1;
      }
    }
    following = true; eye.copy(camera.position); camera.getWorldDirection(last);
  }
  return {atlas, layers, resize, track};
}

/** the mark in a pixel's alpha for the dark inside of a cave (see the codes in `look/post.ts`: this one is no other's) */
export const caveDark = '246./255.';
export const driftWash = `
  if (stormWeight>0.) {
    // (the inside of a cave marks its pixels with caveDark: no snow drifts in there, and even a thin veil greys pure black)
    float veil=abs(mid.a*255.-246.)<.6 ? .12 : 1.;
    color=mix(color,vec3(.86,.91,.94),veil*stormWeight*.34*(1.-exp(-.00089*z*z)));
    vec3 fall=vec3(
      texture2D(storm,st+drift[0]+vec2(-.119,.509)*stormTime+vec2(.027*sin(1.3*stormTime),0.)).r,
      texture2D(storm,st+drift[1]+vec2(-.051,.248)*stormTime+vec2(.017*sin(.93*stormTime),0.)).g,
      texture2D(storm,st+drift[2]+vec2(-.031,.143)*stormTime+vec2(.008*sin(.73*stormTime),0.)).b);
    fall*=smoothstep(vec3(1.5,3.4,6.),vec3(2.2,4.5,7.7),vec3(z));
    color=mix(color,vec3(1.),stormWeight*max(fall.x,max(fall.y,fall.z)));
  }`;
