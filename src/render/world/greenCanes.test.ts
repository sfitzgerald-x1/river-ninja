import * as T from 'three';
import { afterEach, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { createInkMaterial } from '../ink/material';
import { greenCanes, greenShoots, lightUniforms } from './dawn';
import { washMaterial } from './pigment';

const level = {
  forts: [{ id: 1, courtyard: { min: { x: -20, y: 0, z: -60 }, max: { x: 20, y: 9, z: -30 } } }],
  paths: [{ id: 'town-road', points: [{ x: 0, y: 0, z: 80 }] }], backdrop: { sunDir: { x: 1, y: 1, z: 1 } },
} as unknown as Level;
afterEach(() => greenShoots(undefined));

/** What the brush of a leaf or of a trunk is, once three asks for it. */
const brush = (defines: Record<string, number>) => {
  const m = createInkMaterial({ color: '#ffffff', foliage: true });
  m.defines = { ...m.defines, ...defines };
  const shader = { uniforms: {} as Record<string, T.IUniform>, vertexShader: '', fragmentShader: '#include <opaque_fragment>' };
  m.onBeforeCompile(shader as never, undefined as never);
  return shader;
};
const wash = (terrain: boolean) => washMaterial(new T.Texture(), level.backdrop, terrain);

it('gives a phone the spring bamboo’s green, and nothing else of the new look', () => {
  const plain = { ground: wash(true).fragmentShader, tree: brush({}).fragmentShader };
  greenShoots(level, true);
  expect(greenCanes()).toBe(true);
  // the canes, and their leaves, from the start to where spring ends
  expect(wash(false).fragmentShader).toContain('stemDye');
  expect(wash(false).uniforms.springRoad).toBe(lightUniforms().springRoad);
  const leaf = brush({ INK_CANE_TIPS: 1 });
  expect(leaf.fragmentShader).toContain('float bower(');
  expect(leaf.uniforms.reedLight.value).toBe(true);
  // not the ground nor the other trees: not a letter of their brushes changes
  expect(wash(true).fragmentShader).toBe(plain.ground);
  expect(brush({}).fragmentShader).toBe(plain.tree);
});

it('leaves a computer in the old look as it was', () => {
  const plain = wash(false).fragmentShader;
  greenShoots(level, false);
  expect(greenCanes()).toBe(false);
  expect(wash(false).fragmentShader).toBe(plain);
  expect(brush({ INK_CANE_TIPS: 1 }).fragmentShader).not.toContain('bower(');
});
