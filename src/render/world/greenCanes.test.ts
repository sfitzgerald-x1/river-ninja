import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';
import { createInkMaterial } from '../ink/material';
import { morning, fullLight, lightUniforms } from './dawn';
import { look, prepareLook, settings } from '../look/state';
import { washMaterial } from './pigment';

const level = {
  forts: [{ id: 1, courtyard: { min: { x: -20, y: 0, z: -60 }, max: { x: 20, y: 9, z: -30 } } }],
  paths: [{ id: 'town-road', points: [{ x: 0, y: 0, z: 80 }] }], backdrop: { sunDir: { x: 1, y: 1, z: 1 } },
} as unknown as Level;
afterEach(() => { look?.dispose(); vi.unstubAllGlobals(); });

/** What the brush of a leaf or of a trunk is, once three asks for it. */
const brush = (defines: Record<string, number>) => {
  const m = createInkMaterial({ color: '#ffffff', foliage: true });
  m.defines = { ...m.defines, ...defines };
  const shader = { uniforms: {} as Record<string, T.IUniform>, vertexShader: '', fragmentShader: '#include <opaque_fragment>' };
  m.onBeforeCompile(shader as never, undefined as never);
  return shader;
};
const wash = (terrain: boolean) => washMaterial(new T.Texture(), level.backdrop, terrain);

it('a desktop link still only enables colour and grade on touch', () => {
  const fx = settings(new URLSearchParams('tier=high'), true, null);
  expect(Object.keys(fx).filter(key => fx[key as keyof typeof fx])).toEqual(['palette','grade']);
});

it('paints the whole valley with one season field even without the grade', async () => {
  vi.stubGlobal('location', {search:'?fx=palette'});
  await prepareLook({} as T.WebGLRenderer, level, true);
  expect(morning()).toBe(true);
  expect(fullLight()).toBe(false);
  // the canes, and their leaves, from the start to where spring ends
  expect(wash(false).fragmentShader).toContain('stemDye');
  expect(wash(false).uniforms.springRoad).toBe(lightUniforms().springRoad);
  const leaf = brush({ INK_CANE_TIPS: 1 });
  expect(leaf.fragmentShader).toContain('float bower(');
  expect(leaf.uniforms.reedLight.value).toBe(true);
  const ground=wash(true);
  expect(ground.fragmentShader).toContain('vec3 moss=');
  expect(ground.fragmentShader).not.toContain('texture2D(reedRoots');
  expect(ground.uniforms.daylight).toBe(look!.daylight.weights);
  expect(brush({}).uniforms.skyHours).toBe(ground.uniforms.daylight);
  expect(brush({INK_GROUND_COVER:1}).fragmentShader).toContain('float fern=');
});

it('leaves a computer in the old look as it was', () => {
  const plain = wash(false).fragmentShader;
  expect(morning()).toBe(false);
  expect(wash(false).fragmentShader).toBe(plain);
  expect(brush({ INK_CANE_TIPS: 1 }).fragmentShader).not.toContain('bower(');
});
