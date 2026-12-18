import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { at, engage, roninSpawns, setup } from '../../mechanics/ronin/testkit';
import { Library } from '../../render/characters/library';
import { Rig } from '../../render/characters/pose';

let library: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  const load = async (name: string) => {
    const bytes: Uint8Array = await fs.readFile(`public/models/ual-${name}.glb`);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  };
  library = new Library(await load('body'), await load('moves'));
});
afterAll(() => library.dispose());

// Use actual published ticks: neither the first thrust progress nor the
// duration of the feint's invisible half is specified by the renderer.
it.each(['step', 'feint', 'dash'] as const)('draws clear through live Ronin %s contact and follow-through', (kind) => {
  const dash = kind === 'dash';
  const w = setup(roninSpawns(), at(0, 0, dash ? -6 : -2));
  w.run(0.05);
  engage(w);
  expect(w.ronin.debugStartAttack(kind, w.ctx())).toBe(true);
  const rig = new Rig(library, 'shogun', 'hollowRonin');
  let prev: Vector3 | undefined,
    previousAnim = '',
    struck = false,
    follow = 0;
  for (let tick = 0; tick < 110; tick++) {
    w.step();
    const v = w.ronin.view();
    rig.pose(v, FIXED_DT);
    const m = rig.parts.sword.matrixWorld;
    const tip = new Vector3(0, 0.122, 1.059).applyMatrix4(m);
    if (prev) expect(tip.distanceTo(prev), `tip step at ${tick}`).toBeLessThan(dash ? 0.54 : 0.33);
    // Include the curved edge, not just the hilt and tip. The trailing
    // shawl is behind the shoulder; the cut must stay on the open side.
    for (let i = 0; i <= 16; i++) {
      const f = i / 16;
      const edge = new Vector3(0, 0.122 * f * f, 1.059 * f).applyMatrix4(m);
      expect(Math.hypot(edge.x, edge.z)).toBeGreaterThan(0.44);
      expect(edge.z).toBeGreaterThan(0.23);
    }
    if (v.anim === (dash ? 'thrust' : 'attack') && previousAnim !== v.anim)
      expect(previousAnim).toBe(dash ? 'windup' : 'portal');
    if (!struck && w.events(dash ? 'hit' : 'swipe').length) {
      expect(v.anim).toBe(dash ? 'thrust' : 'attack');
      expect(tip.z).toBeGreaterThan(1.45);
      expect(Math.abs(tip.x)).toBeLessThan(0.24);
      expect(tip.y).toBeGreaterThan(0.8);
      struck = true;
    } else if (struck && ++follow === 9) break;
    previousAnim = v.anim;
    prev = tip;
  }
  expect(follow).toBe(9);
  rig.dispose();
});
