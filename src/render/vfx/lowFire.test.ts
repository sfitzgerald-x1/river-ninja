import { expect, it } from 'vitest';
import * as T from 'three';
import { LowFire } from './lowFire';

const camera = new T.PerspectiveCamera(); // (at the origin, looking along -z)
const feet = (f: LowFire) => { const a = f.mesh.geometry.getAttribute('aFoot'); return Array.from({ length: f.mesh.geometry.instanceCount }, (_, i) => a.getZ(i)); };

it('draws the flames it was given this frame, the farthest first, and none of the last frame\'s', () => {
  const scene = new T.Scene(), fire = new LowFire(scene); for (const z of [-3, -9, -1, -5]) fire.add(0, 0, z, 1, 0.4, 0.5); fire.flush(camera, 1);
  expect(feet(fire)).toEqual([-9, -5, -3, -1]); expect(fire.mesh.visible).toBe(true); fire.add(0, 0, -2, 1, 0.4, 0.5); fire.flush(camera, 1.1); expect(feet(fire)).toEqual([-2]);
  fire.flush(camera, 1.2); expect(feet(fire)).toEqual([]); expect(fire.mesh.visible).toBe(false);
});
it('a flame with no height is none; too many at once: those of burning ground give way, thinned evenly, never the others', () => {
  const fire = new LowFire(new T.Scene(), 3); fire.add(0, 0, -1, 1, 0.4, 0); fire.add(0, 0, -1, 1, 0.4, NaN); expect(fire.count).toBe(0);
  for (let i = 1; i <= 5; i++) fire.add(0, 0, -i, i, 0.4, 0.5); fire.flush(camera, 0); expect(feet(fire)).toEqual([-5, -4, -3, -2, -1]); // (five that strike, room or not)
  const big = new LowFire(new T.Scene(), 300); for (let i = 0; i < 400; i++) big.add(0, 0, -1000 - i, i, 0.4, 0.5, 0, 99, 99, true); for (let i = 0; i < 120; i++) big.add(0, 0, -i, i, 0.4, 0.5); big.flush(camera, 0);
  const at = feet(big); expect(at).toHaveLength(300); expect(at.filter(z => z > -1000)).toHaveLength(120); const kept = at.filter(z => z <= -1000).map(z => -1000 - z).sort((a, b) => a - b); expect(kept).toHaveLength(180); for (let i = 1; i < kept.length; i++) expect(kept[i] - kept[i - 1]).toBeLessThanOrEqual(3);
});
it('the shader is told each flame\'s room, and draws nothing past it', () => {
  const fire = new LowFire(new T.Scene()); fire.add(0, 0, -1, 1, 0.4, 0.5, 0.2, 0.1, 0.3); fire.add(0, 0, -2, 1, 0.4, 0.5); fire.flush(camera, 0); const r = fire.mesh.geometry.getAttribute('aRoom'); expect([r.getX(0), r.getY(0)]).toEqual([99, 99]); expect(r.getX(1)).toBeCloseTo(0.1); expect(r.getY(1)).toBeCloseTo(0.3);
  const { vertexShader: v, fragmentShader: f } = fire.mesh.material; expect(v).toContain('vOff = position.x * aShape.x * 1.7 + aShape.z * k * k'); expect(v).toContain('right * (position.x * aShape.x * 1.7 + aShape.z * k * k)'); expect(f).toMatch(/room = min\(vRoom\.y - vOff, vOff \+ vRoom\.x\); if \(room < 0\.\) discard/);
});
it('is one mesh in the scene, however many flames, and leaves with its owner', () => {
  const scene = new T.Scene(), fire = new LowFire(scene); for (let i = 0; i < 900; i++) fire.add(i, 0, -i, i, 0.4, 0.5); fire.flush(camera, 0); expect(scene.children).toEqual([fire.mesh]); expect(fire.mesh.geometry.instanceCount).toBe(900);
  fire.clear(); expect(fire.mesh.visible).toBe(false); fire.dispose(); expect(scene.children).toHaveLength(0);
});
