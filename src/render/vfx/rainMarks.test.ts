import * as T from 'three';
import { expect, it, vi } from 'vitest';
import type { CharacterView, RainMarkView } from '../../core/contract';
import { RainMarks } from './rainMarks';

const view = (rainMarks?: RainMarkView[]) => [{ ninjaClass: 'sorcerer', rainMarks } as CharacterView];
const spot = (x: number): RainMarkView => ({ x, y: 4, z: 0, radius: 1.2, left: 2, of: 2 });

it('only published landings get embers; all 24 heat independently and disappear on impact without resampling', () => {
  const fx = new RainMarks(new T.Scene()), sample = vi.fn(() => ({ y: 4, normal: { x: 0, y: 1, z: 0 } }));
  fx.update(view(), sample); expect(fx.mesh.visible).toBe(false);
  const marks = Array.from({ length: 24 }, (_, i) => spot(i * 3.2));
  fx.update(view(marks), sample);
  const g = fx.mesh.geometry, heat = g.getAttribute('heat') as T.InstancedBufferAttribute;
  expect(g.instanceCount).toBe(24 * heat.meshPerAttribute); expect(heat.getX(1)).toBe(0);
  sample.mockClear(); marks.shift(); marks[0].left = .5; fx.update(view(marks), sample);
  expect(heat.getX(0)).toBe(-1); expect(heat.getX(1)).toBe(.75); expect(heat.getX(2)).toBe(0);
  expect(sample).not.toHaveBeenCalled(); fx.update(view([]), sample); expect(fx.mesh.visible).toBe(false);
  fx.dispose(); expect(fx.mesh.parent).toBeNull();
});

it('follows slopes, separates stair treads and stops at the bridge edge, always within the given radius', () => {
  const fx = new RainMarks(new T.Scene());
  fx.update(view([spot(0)]), (x, z) => x > .8 ? { y: -2, normal: { x: 0, y: 1, z: 0 } } :
    x > 0 ? { y: 4.5, normal: { x: 0, y: 1, z: 0 } } : { y: 4 + z * .3, normal: { x: 0, y: 1, z: -.3 } });
  const g = fx.mesh.geometry, f = g.getAttribute('foot'), corners = g.getAttribute('corners');
  for (let i = 0; i < g.instanceCount; i++) {
    const x = f.getX(i), z = f.getZ(i);
    expect(Math.max(Math.abs(x), Math.abs(z)) + f.getW(i)).toBeLessThanOrEqual(1.20001);
    if (x > .8) expect(f.getW(i)).toBe(0);
    else {
      expect(f.getY(i)).toBeCloseTo((x > 0 ? 4.5 : 4 + .3 * z) + .025);
      expect(corners.getW(i)).toBeCloseTo(x > 0 ? 0 : .3 * f.getW(i));
    }
  }
  fx.dispose();
});
