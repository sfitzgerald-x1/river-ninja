import type { ShaderMaterial, WebGLRenderer } from 'three';
import { browserStorage } from './tierFallback';

// On for whoever has never touched the switch (the user, 31 Dec); only a choice is stored.
export const RICHER_KEY = 'rn-richer-colours';
export function richerColours(storage: Pick<Storage, 'getItem'> | null = browserStorage()): boolean {
  try { return storage?.getItem(RICHER_KEY) !== 'off'; } catch { return true; }
}
export function saveRicherColours(on: boolean, storage: Pick<Storage, 'setItem'> | null = browserStorage()): void {
  try { storage?.setItem(RICHER_KEY, on ? 'on' : 'off'); } catch { /* storage is optional */ }
}

// Linear sRGB -> XYZ D65 -> linear Display P3, in GLSL column order.
// Both spaces use the sRGB transfer curve. The resolved path can store
// P3 coordinates in SRGB8: encode on write, decode on sampling, filter
// in linear light, then encode once for the drawing buffer.
export const primaries = [
  .82246197, .03319420, .01708263,
  .17753803, .96680580, .07239744,
  0, 0, .91051993,
];
const output = `
  uniform bool wideColour;
  vec3 displayP3(vec3 c) {
    c=clamp(c,0.,1.);
    vec3 p=mat3(${primaries.join(',')})*c;
    // Require absolute and relative chroma, then taper to zero around
    // vermilion. Amber and petals retain their green or blue component.
    float peak=max(c.r,max(c.g,c.b));
    float spread=peak-min(c.r,min(c.g,c.b));
    float dye=.34*smoothstep(.07,.26,spread)
      *smoothstep(.32*peak,.68*peak+.0001,spread)
      *smoothstep(.08*peak,.22*peak+.0001,max(c.g,c.b));
    float y=dot(p,vec3(.22897456,.69173852,.07928692));
    float lo=min(p.r,min(p.g,p.b)), hi=max(p.r,max(p.g,p.b));
    float room=min(lo/max(.0001,y-lo),(1.-hi)/max(.0001,hi-y));
    return p+(p-y)*min(dye,room);
  }
`;

// Three sets this property even where the platform has no such API.
function nativeSpace(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const key = 'drawingBufferColorSpace';
  if (Object.hasOwn(gl, key)) return false;
  for (let proto = Object.getPrototypeOf(gl); proto; proto = Object.getPrototypeOf(proto)) {
    const d = Object.getOwnPropertyDescriptor(proto, key);
    if (d) return !!d.get && !!d.set;
  }
  return false;
}

// The pause sound pill owns visibility and Space handling. Use the
// opposite corner except on upright phones, where it owns the full row.
function control(parent: HTMLElement, toggle: () => void) {
  const style = document.createElement('style');
  style.textContent = `
    .rn-rich {
      position:fixed; right:max(10px,env(safe-area-inset-right)); bottom:inherit;
      background:#f4efe3; color:#15120f; border:1px solid currentColor; border-radius:24px;
      font:bold 14px/16px Georgia,serif; padding:3px 10px; cursor:pointer; touch-action:manipulation;
    }
    .rn-rich small {display:block;font:11px/14px Georgia,serif}
    .rn-rich[aria-pressed=true] {background:#25201b;color:#fffaf0}
    @media (pointer:coarse) { .rn-rich {min-height:44px} }
    @media (max-width:600px) { .rn-rich {font-size:12px;padding-inline:5px} }
    @media (orientation:portrait) and (max-width:700px) {
      .rn-sound:has(.rn-rich:not([hidden])) {right:10px}
      .rn-sound:has(.rn-rich:not([hidden])) .rn-sound-slider {flex:1;min-width:0}
      .rn-rich {position:static;flex:none;padding:0 5px;border:0}
    }
  `;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'rn-rich';
  button.setAttribute('aria-label', 'Richer colours');
  button.title = 'Display P3 · wider colour range at the same brightness';
  button.addEventListener('click', toggle);
  parent.append(style, button);
  return {
    show(active: boolean, on: boolean) {
      button.innerHTML = 'Richer colours · ' + (on ? 'On' : 'Off') + '<small>P3 · same brightness</small>';
      button.hidden = !active;
      button.setAttribute('aria-pressed', String(on));
    },
    remove() {
      button.removeEventListener('click', toggle);
      button.remove();
      style.remove();
    },
  };
}

export function installP3(renderer: WebGLRenderer, material: ShaderMaterial, enabled: { value: boolean }, parent: HTMLElement) {
  const canvas = renderer.domElement;
  const gl = renderer.getContext();
  let gamut: MediaQueryList;
  try {
    if (!nativeSpace(gl)) return;
    gamut = matchMedia('(color-gamut: p3)');
  } catch { return; }

  const wide = { value: false };
  let ui: ReturnType<typeof control> | undefined;
  let selected = richerColours();
  let active = enabled.value;

  function setSpace(space: PredefinedColorSpace) {
    try {
      if (gl.isContextLost()) return false;
      gl.drawingBufferColorSpace = space;
      return gl.drawingBufferColorSpace === space;
    } catch { return false; }
  }
  function hide() {
    ui?.remove();
    ui = undefined;
    if (wide.value) setSpace('srgb');
    wide.value = false;
  }
  function sync() {
    active = enabled.value;
    const next = !!ui && active && selected;
    if (next !== wide.value) {
      if (!setSpace(next ? 'display-p3' : 'srgb')) {
        setSpace('srgb');
        hide();
        return;
      }
      wide.value = next;
    }
    ui?.show(active, next);
  }
  function refresh() {
    hide();
    if (!gamut.matches && material.uniforms.wideColour) return;
    const accepted = setSpace('display-p3');
    if (!setSpace('srgb') || !accepted) return;
    // Warm the branch even on an sRGB screen if the context supports P3.
    // A click only changes a uniform and the drawing buffer tag.
    if (!material.uniforms.wideColour) {
      material.uniforms.wideColour = wide;
      material.fragmentShader = output + material.fragmentShader.replace('#include <colorspace_fragment>',
        'if(wideColour) gl_FragColor.rgb=displayP3(gl_FragColor.rgb);\n    #include <colorspace_fragment>');
      material.needsUpdate = true;
    }
    if (!gamut.matches) return;
    ui = control(parent, () => { selected = !selected; saveRicherColours(selected); sync(); });
    sync();
  }
  const modern = typeof gamut.addEventListener === 'function' && typeof gamut.removeEventListener === 'function';
  if (modern) gamut.addEventListener('change', refresh);
  else if (typeof gamut.addListener === 'function' && typeof gamut.removeListener === 'function') gamut.addListener(refresh);
  else return;
  canvas.addEventListener('webglcontextlost', hide);
  canvas.addEventListener('webglcontextrestored', refresh);
  refresh();
  return {
    frame() { if (active !== enabled.value) sync(); },
    dispose() {
      hide();
      if (modern) gamut.removeEventListener('change', refresh);
      else gamut.removeListener(refresh);
      canvas.removeEventListener('webglcontextlost', hide);
      canvas.removeEventListener('webglcontextrestored', refresh);
    },
  };
}
