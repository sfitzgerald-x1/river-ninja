import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { InkPost } from '../ink/post';
import { installP3, primaries } from './p3';

vi.mock('../ink/brush', () => ({ paperGrain: () => ({ width: 1, height: 1 }) }));
afterEach(() => vi.unstubAllGlobals());

class Context {
  space = 'srgb';
  writes: string[] = [];
  lost = false;
  fail = '';
  isContextLost() { return this.lost; }
  get drawingBufferColorSpace() {
    if (this.fail === 'read') throw Error('unsupported');
    return this.space;
  }
  set drawingBufferColorSpace(value: string) {
    this.writes.push(value);
    if (value === 'display-p3') {
      if (this.fail === 'write') throw Error('unsupported');
      if (this.fail === 'ignore') return;
    }
    this.space = value;
  }
}

class ElementStub extends EventTarget {
  attrs: Record<string, string> = {};
  innerHTML = '';
  hidden = false;
  remove = vi.fn();
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  click() { this.dispatchEvent(new Event('click')); }
}

function rig(matches = true, legacy = false) {
  const events = new EventTarget();
  const change = (fn: EventListener) => events.addEventListener('change', fn);
  const remove = (fn: EventListener) => events.removeEventListener('change', fn);
  const media = { matches, ...(legacy ? { addListener: change, removeListener: remove } : {
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
  }) };
  vi.stubGlobal('matchMedia', vi.fn(() => media));
  vi.stubGlobal('document', { createElement: () => new ElementStub() });
  const append = vi.fn();
  const parent = { append } as unknown as HTMLElement;
  const gl = new Context(), canvas = new EventTarget();
  const renderer = { domElement: canvas, getContext: () => gl, outputColorSpace: 'srgb' } as unknown as T.WebGLRenderer;
  const post = new InkPost(), material = post['quad'].material;
  const enabled = { value: true };
  return { gl, renderer, parent, post, material, enabled, append,
    start: () => installP3(renderer, material, enabled, parent),
    button: () => append.mock.calls.at(-1)![1] as ElementStub,
    display(value: boolean) { media.matches = value; events.dispatchEvent(new Event('change')); },
    context(lost: boolean) {
      gl.lost = lost;
      canvas.dispatchEvent(new Event(lost ? 'webglcontextlost' : 'webglcontextrestored'));
    },
  };
}

it('leaves cold today alone and rejects a Three-created own property', () => {
  const r = rig();
  r.post.installColours(r.renderer, r.parent);
  expect(matchMedia).not.toHaveBeenCalled();
  Object.defineProperty(r.gl, 'drawingBufferColorSpace', { writable: true, value: 'srgb' });
  expect(r.start()).toBeUndefined();
  expect(r.gl.writes).toEqual([]);
  expect(r.material.uniforms.wideColour).toBeUndefined();
  r.post.dispose();
});

it.each(['ignore', 'read', 'write', 'media'])('fails closed on %s failure', failure => {
  const r = rig();
  r.gl.fail = failure;
  if (failure === 'media') vi.stubGlobal('matchMedia', () => { throw Error('unsupported'); });
  const original = r.material.fragmentShader;
  const p = r.start();
  expect(r.append).not.toHaveBeenCalled();
  expect(r.gl.space).toBe('srgb');
  expect(r.material.fragmentShader).toBe(original);
  p?.dispose();
  r.post.dispose();
});

it.each([1, 2])('switches only the buffer and preinstalled uniform at DPR %i', dpr => {
  const r = rig();
  r.post.setSize(1920, 1080, dpr);
  const p = r.start()!, b = r.button();
  expect(r.gl.writes).toEqual(['display-p3', 'srgb']);
  expect(matchMedia).toHaveBeenCalledWith('(color-gamut: p3)');
  expect(b.attrs).toMatchObject({ 'aria-label': 'Richer colours', 'aria-pressed': 'false' });
  expect(b.innerHTML).toContain('same brightness');
  expect(b.innerHTML).toContain('Richer colours · Off');
  const { version, fragmentShader, uniforms } = r.material;
  expect(fragmentShader).toMatch(/if\(wideColour\) gl_FragColor.rgb=displayP3\(gl_FragColor.rgb\);\s*#include <colorspace_fragment>/);
  expect(uniforms.wideColour.value).toBe(false);
  expect(r.post['resolved']?.texture.colorSpace).toBe(dpr === 2 ? T.SRGBColorSpace : undefined);
  const blit = r.post['blit'].material;
  const blitVersion = blit.version;
  b.click();
  expect(b.attrs['aria-pressed']).toBe('true');
  expect(b.innerHTML).toContain('Richer colours · On');
  expect(uniforms.wideColour.value).toBe(true);
  expect(r.gl.space).toBe('display-p3');
  p.frame(); p.frame();
  expect(r.gl.writes).toHaveLength(3);
  r.enabled.value = false; p.frame();
  expect(b.hidden).toBe(true);
  expect(r.gl.space).toBe('srgb');
  expect(uniforms.wideColour.value).toBe(false);
  r.enabled.value = true; p.frame();
  expect(r.gl.space).toBe('display-p3');
  b.click();
  expect(r.gl.space).toBe('srgb');
  expect(r.renderer.outputColorSpace).toBe('srgb');
  expect(r.material.version).toBe(version);
  expect(r.material.fragmentShader).toBe(fragmentShader);
  expect(blit.version).toBe(blitVersion);
  p.dispose();
  r.post.dispose();
});

it.each([false, true])('tracks screen and context changes, then detaches (legacy %s)', legacy => {
  const r = rig(false, legacy), p = r.start()!;
  expect(r.gl.writes).toEqual(['display-p3', 'srgb']);
  expect(r.append).not.toHaveBeenCalled();
  const version = r.material.version;
  r.display(true);
  expect(r.material.version).toBe(version);
  const old = r.button();
  old.click();
  r.display(false);
  expect(old.remove).toHaveBeenCalled();
  expect(r.gl.space).toBe('srgb');
  old.click();
  r.display(true);
  expect(r.gl.space).toBe('display-p3');
  r.context(true);
  expect(r.material.uniforms.wideColour.value).toBe(false);
  r.context(false);
  expect(r.gl.space).toBe('display-p3');
  p.dispose();
  expect(r.gl.space).toBe('srgb');
  r.context(false); r.display(true);
  expect(r.append).toHaveBeenCalledTimes(3);
  r.post.dispose();
});

it('withdraws the switch if the driver stops accepting P3', () => {
  const r = rig(), p = r.start()!, b = r.button();
  r.gl.fail = 'ignore';
  b.click();
  expect(b.remove).toHaveBeenCalled();
  expect(r.gl.space).toBe('srgb');
  expect(r.material.uniforms.wideColour.value).toBe(false);
  p.dispose();
  r.post.dispose();
});

// CPU reference for the shader, comparing linear-light values in sRGB.
const matrix = new T.Matrix3().fromArray(primaries);
const inverse = matrix.clone().invert();
// Actual sRGB pixels from the round4 stills. Keep these fixtures inline so
// the suite needs neither the untracked screenshots nor an image decoder.
it.each([
  ['bridge pink', 0xf4a2a4], ['bridge blue', 0x154082], ['bandit', 0xdba14d],
  ['bamboo', 0xf1aa6e], ['tree', 0x839648], ['summer', 0x748637],
  ['falls2', 0xd27f2e], ['camp', 0x78551d], ['garden', 0xe6aa5f],
] as const)('extends %s beyond sRGB at constant luminance', (_, hex) => {
  const c = new T.Vector3().fromArray(new T.Color(hex).toArray());
  const p = pigment(c);
  expect(Math.min(...p.toArray())).toBeGreaterThanOrEqual(-1e-7);
  expect(Math.max(...p.toArray())).toBeLessThanOrEqual(1.0000001);
  expect(p.dot(new T.Vector3(.22897456, .69173852, .07928692)))
    .toBeCloseTo(c.dot(new T.Vector3(.212639, .715169, .072192)), 5);
  const rgb = p.applyMatrix3(inverse).toArray();
  expect(rgb.some(v => v < -.001 || v > 1.001)).toBe(true);
});
function pigment(c: T.Vector3) {
  const p = c.clone().applyMatrix3(matrix);
  const y = p.dot(new T.Vector3(.22897456, .69173852, .07928692));
  const lo = Math.min(...p.toArray()), hi = Math.max(...p.toArray());
  const peak = Math.max(c.x, c.y, c.z);
  const spread = peak - Math.min(c.x, c.y, c.z);
  const dye = .34 * T.MathUtils.smoothstep(spread, .07, .26)
    * T.MathUtils.smoothstep(spread, .32 * peak, .68 * peak + .0001)
    * T.MathUtils.smoothstep(Math.max(c.y, c.z), .08 * peak, .22 * peak + .0001);
  const lift = Math.min(dye, lo / Math.max(.0001, y - lo), (1 - hi) / Math.max(.0001, hi - y));
  return p.addScaledVector(p.clone().subScalar(y), lift);
}

it('preserves greys, paper, scarf and warning reds', () => {
  for (const grey of [0, .02, .5, 1]) {
    const c = new T.Vector3().setScalar(grey);
    expect(pigment(c).distanceTo(c)).toBeLessThan(1e-7);
  }
  for (const hex of [0xf2eee4, 0xd11a14, 0xc8231c, 0xff0000, 0x7c0f0b]) {
    const c = new T.Vector3().fromArray(new T.Color(hex).toArray());
    expect(pigment(c).applyMatrix3(inverse).distanceTo(c)).toBeLessThan(1e-6);
  }
});

it('reaches outside sRGB for jade and turquoise while keeping P3 in bounds and luminance stable', () => {
  for (const c of [new T.Vector3(.01, .65, .08), new T.Vector3(.01, .52, .68)]) {
    const p = pigment(c);
    for (const channel of p.toArray()) {
      expect(channel).toBeGreaterThanOrEqual(-1e-7);
      expect(channel).toBeLessThanOrEqual(1);
    }
    expect(p.dot(new T.Vector3(.22897456, .69173852, .07928692)))
      .toBeCloseTo(c.dot(new T.Vector3(.212639, .715169, .072192)), 5);
    expect(p.applyMatrix3(inverse).x).toBeLessThan(-.025);
  }
});
