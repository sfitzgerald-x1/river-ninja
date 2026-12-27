import { expect, it } from 'vitest';
import source from './campfire.ts?raw';

// #1206 took a line out and left an `else` behind without its `if`: no camp fire was drawn on any page, and nothing here noticed.
it('no `else` in the fires\' shader stands after a finished statement', () => {
  const shaders = [...source.matchAll(/(?:(?:vertexShader|fragmentShader):|\/\* glsl \*\/)\s*`([^`]*)`/g)].map((m) => m[1].replace(/\/\/.*$/gm, ''));
  expect(shaders.length).toBeGreaterThan(1);
  // (after a `;` an `else` may only follow an `if` without braces)
  const orphans = shaders.flatMap((s) => [...s.matchAll(/([^;{}]*);\s*else\b/g)].filter((m) => !/^\s*(?:else\s+)?if\s*\(/.test(m[1])).map((m) => m[1].trim()));
  expect(orphans).toEqual([]);
});
