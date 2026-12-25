import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { courtFloor } from './courtFloor';
import { box3 } from '../../core/math';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world';
import { Waymarks } from './waymarks';
import { brazierSparks, shogunCourt } from './shogunCourt';

it('skips non-hall levels and does not dress ordinary campfires', () => {
  expect(shogunCourt(makeTestLevel())).toBeUndefined();
  expect(brazierSparks([{kind:'campfire',pos:{x:0,y:0,z:0},scale:1,seed:0,id:0,yaw:0}])).toBeUndefined();
});

it('keeps the lacquer floor within the level’s exact ceiling projection', () => {
  const level = makeTestLevel(), terrain = new T.ShaderMaterial(), forms = new T.ShaderMaterial();
  courtFloor(level, terrain, forms);
  expect(terrain.defines.SHOGUN_HALL).toBeUndefined();
  const box = box3(3, 86.6, 835, 41, 87.2, 861);
  level.solids.push({id: 9000, material: 'roof', tag: 'temple-hall', box});
  for (const offset of [0, 100]) {
    box.min.z += offset; box.max.z += offset;
    courtFloor(level, terrain, forms);
    for (const material of [terrain, forms]) {
      expect(material.defines.SHOGUN_HALL).toBe(1);
      expect(material.uniforms.hallCeiling.value.toArray()).toEqual([22, 86.6, 848 + offset]);
      expect(material.uniforms.hallHalf.value.toArray()).toEqual([19, 13]);
    }
  }
  terrain.dispose(); forms.dispose();
});

// The half-metre flake grid cannot resolve centimetre-wide fascia gaps.
// Cast against the actual roof triangles instead, before they are batched.
class HallProbe extends Waymarks {
  private readonly triangles: T.Triangle[] = [];
  protected override recordRoof(start: number, extent?: T.Vector2) {
    super.recordRoof(start, extent);
    const vertex = (i: number) => new T.Vector3().fromArray(this.points.data, this.indices.data[i] * 3);
    for (let i = start; i < this.indices.length; i += 3) {
      this.triangles.push(new T.Triangle(vertex(i), vertex(i + 1), vertex(i + 2)));
    }
  }
  underRoof(p: T.Vector2, floor: number) {
    const ray = new T.Ray(new T.Vector3(p.x, floor, p.y), new T.Vector3(0, 1, 0));
    const hit = new T.Vector3();
    return this.triangles.some(({a, b, c}) => ray.intersectTriangle(a, b, c, false, hit) !== null);
  }
}

it.each(['Journey', 'Ascent'])('matches both porches and the open fascia corners on %s', layout => {
  const level = layout === 'Journey' ? buildJourney(1) : buildAscent(1);
  const slab = level.solids.find(s => s.tag === 'temple-hall')!;
  const terrain = new T.ShaderMaterial(), props = new T.ShaderMaterial();
  const forms = new HallProbe(true);
  forms.hallEaves = courtFloor(level, terrain, props);
  forms.solid(slab);
  const { min, max } = slab.box, x = (min.x + max.x) / 2;
  for (const side of [-1, 1]) {
    const edge = side < 0 ? min.z : max.z;
    // The front corner is z=832.615 (Journey) or 242.615 (Ascent).
    // Move 7 cm along either axis to land just inside one fascia.
    for (const [dx, out, finish] of [
      [.1, -.01, 'wood'], [.1, .01, 'dry'], [.1, 2.45, 'dry'],
      [.1, 2.60, 'dry'], [.1, 2.62, 'dry'], [.1, 2.64, 'dry'], [.1, 2.69, 'snow'],
      [4.44, 2.60, 'dry'], [4.44, 2.64, 'snow'], [6, 2.45, 'snow'], [6, 2.29, 'dry'],
      [21.385, 2.385, 'snow'], [21.315, 2.385, 'dry'], [21.385, 2.315, 'dry'],
    ] as const) {
      const p = new T.Vector2(x + dx, edge + side * out);
      const covered = forms.underRoof(p, min.y - 1);
      expect(covered).toBe(finish !== 'snow');
      for (const { uniforms: u } of [terrain, props]) {
        const q = new T.Vector2(Math.abs(p.x - u.hallCeiling.value.x), Math.abs(p.y - u.hallCeiling.value.z));
        const inside = (extent: T.Vector2) => q.x <= extent.x && q.y <= extent.y;
        expect([u.hallEnds.value, u.hallSides.value, u.hallPorch.value, u.hallGilt.value].some(inside)).toBe(covered);
        expect(inside(u.hallHalf.value)).toBe(finish === 'wood');
      }
    }
  }
  terrain.dispose(); props.dispose();
}, 120_000);

it('follows a translated hall without adding obstacles or crossing a combat lane', async () => {
  const level = buildAscent(1);
  const roof = level.solids.find(s => s.tag === 'temple-hall')!.box;
  const texture = new T.Texture<HTMLImageElement>(), dispose = vi.spyOn(texture, 'dispose');
  const load = vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, done) => {
    queueMicrotask(() => done?.(texture));
    return texture;
  });
  try {
    for (const offset of [0, 100]) {
      roof.min.z += offset;
      roof.max.z += offset;
      for (const fire of level.decor) if (fire.tag === 'brazier') fire.pos.z += offset;
      const {panels, ready, sparks} = shogunCourt(level)!;
      expect(panels.material.visible).toBe(false);
      await ready;
      expect(panels.material.visible).toBe(true);
      expect(panels.geometry.boundingSphere!.center.z).toBeCloseTo(roof.max.z - 16.7, 0);
      expect(panels.material.depthWrite).toBe(true);
      expect(panels.material.transparent).toBe(false);
      expect(panels.geometry.groups).toHaveLength(0);
      expect(panels.geometry.index!.count / 3).toBeLessThan(2000);
      const p = panels.geometry.attributes.position;
      let bad = 0;
      const guardians = [new T.Box3(), new T.Box3()];
      for (let i=0; i<p.count; i++) {
        const x=Math.abs(p.getX(i)), y=p.getY(i)-level.forts[3].gate!.min.y, z=p.getZ(i)-roof.max.z+1;
        if (z < -25.1) {
          if (x <= 22) bad++;
          guardians[Number(p.getX(i) > 0)].expandByPoint(new T.Vector3(x, y, z));
          continue;
        }
        const perimeter = z >= -.07 || x >= 17.93;
        const exterior = z < -25 && x > 5;
        if (y < .5 || (!perimeter && !exterior && y < 5)) bad++;
      }
      expect(bad).toBe(0);
      for (const bounds of guardians) {
        expect(bounds.max.z - bounds.min.z).toBeGreaterThan(3);
        expect(bounds.max.y).toBeGreaterThan(6);
        expect(bounds.min.y).toBeLessThan(0);
      }
      expect(sparks!.geometry.index!.count).toBe(4 * 19 * 6);
      expect(sparks!.material.depthWrite).toBe(false);
      expect(sparks!.material.depthTest).toBe(true);
      sparks!.geometry.dispose(); sparks!.material.dispose();
      panels.geometry.dispose(); panels.material.dispose();
    }
    expect(dispose).toHaveBeenCalledTimes(2);
  } finally { load.mockRestore(); }
});
