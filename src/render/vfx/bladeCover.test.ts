import { expect, it } from 'vitest';
import { Matrix4 } from 'three';
import { box3, v3 } from '../../core/math';
import { Stem } from '../world/stems';
import { BladeCover } from './bladeCover';

it('uses live stems and only dense crown centres, not vegetation in the lens opening', () => {
  const cover = new BladeCover(), a = v3(0,1,6), b = v3(0,1,-2);
  const stem = new Stem({ id: 1, tag:'trunk', material:'bamboo', box:box3(-.1,0,-.1,.1,4,.1) });
  cover.bind({ stems: [stem], trees: [] });
  expect(cover.blocks(a,b)).toBe(true);
  stem.transform.elements[4] = 1;
  expect(cover.blocks(a,b)).toBe(false);
  cover.bind({ stems: [], trees: [{ kind:'maple', stem, seed:1, matrix:new Matrix4() }] });
  expect(cover.blocks(a,b)).toBe(false);
  expect(cover.blocks(v3(0,5,6),v3(0,5,-2))).toBe(true);
  cover.bind({ stems: [], trees: [], roots:new Float32Array([0,0,5,.9]) });
  expect(cover.blocks(a,b)).toBe(false);
  cover.bind({ stems: [], trees: [], roots:new Float32Array([0,0,2,.9]) });
  expect(cover.blocks(a,b)).toBe(true);
  cover.bind(undefined);
  expect(cover.blocks(a,b)).toBe(false);
});
