import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type Action, type CharacterView, type GameEvents } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer } from '../../mechanics/player';
import { graveyard } from '../../mechanics/ronin/testkit';
import { InkCharacterRenderer } from '../../render/characters';
import { Rig } from '../../render/characters/pose';

const renderer = new InkCharacterRenderer();
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  renderer.init(new Scene());
  await renderer.ready;
});
afterAll(() => {
  renderer.dispose();
  vi.restoreAllMocks();
});

function range() {
  const sim = new Sim(graveyard());
  const { combat } = createCombatKit();
  for (const id of ['fire', 'phase', 'berserk'] as const) combat.grantAbility!(id);
  const player = createPlayer({ spawn: { x: 0, y: 0, z: -11 }, yaw: 0, combat });
  sim.add(player);
  renderer.sync([], 0, 0);
  renderer.attach(sim.events);
  return { sim, player, actor: () => renderer['actors'].get(player.id)! };
}

// Like game/main, sample the latest directive at the interpolated body root.
const rates = [30, 60, 144];
it.each(rates)('meets the Fire flick in a continuous running stride at %i Hz', (hz) => {
  for (const sprint of [false, true]) {
    const { sim, player, actor } = range();
    const control = new Rig(renderer['library']!, 'player');
    let muzzle: Vector3 | undefined;
    let error = Infinity,
      release = 0,
      drift = 0;
    sim.events.on('abilityUsed', (e) => {
      if (e.id === 'fire') muzzle = new Vector3().copy(e.pos).addScaledVector(e.dir, 0.4);
    });
    const held: Action[] = sprint ? ['forward', 'sprint'] : ['forward'];
    let frame = 0;
    for (let tick = 0; tick < 70; tick++) {
      const previous = new Vector3().copy(player.pos);
      sim.step(scriptedInput(held, tick === 44 ? ['ability2'] : []), FIXED_DT);
      for (; frame * 60 < (tick + 1) * hz; frame++) {
        const v = player.view();
        v.pos = new Vector3().lerpVectors(previous, v.pos, (frame * 60) / hz - tick);
        renderer.sync([v], 1 / hz, sim.time);
        const { rig, root } = actor();
        const plain: CharacterView = v.anim === 'cast' ? { ...v, anim: sprint ? 'sprint' : 'run', aim: null } : v;
        control.pose(plain, 1 / hz);
        if (tick >= 44) {
          for (const joint of ['footL', 'footR', 'hips'] as const) {
            const a = new Vector3().setFromMatrixPosition(rig.parts[joint].matrixWorld);
            const b = new Vector3().setFromMatrixPosition(control.parts[joint].matrixWorld);
            drift = Math.max(drift, a.distanceTo(b));
          }
        }
        if (muzzle && !release) {
          release = tick;
          const palm = new Vector3(0, 0.085, 0)
            .applyMatrix4(rig.parts.handR.matrixWorld)
            .applyQuaternion(root.quaternion)
            .add(root.position);
          error = palm.distanceTo(muzzle);
          const bolt = sim.projectiles[0].view();
          expect(bolt.kind).toBe('fireBolt');
          expect(muzzle.distanceTo(bolt.pos)).toBeLessThan(0.002);
        }
      }
    }
    expect(error).toBeLessThan(0.002);
    expect(drift).toBeLessThan(0.001);
    control.dispose();
  }
});

it.each(rates)('plants the Step crouch at the old portal, cuts, then lands at the live root at %i Hz', (hz) => {
  const { sim, player, actor } = range();
  let blink: GameEvents['teleport'] | undefined;
  sim.events.on('teleport', (e) => {
    if (e.phase === 'appear') blink = e;
  });
  let launch = false,
    gap = false,
    landing = false;
  let frame = 0;
  for (let tick = 0; tick < 70; tick++) {
    const previous = new Vector3().copy(player.pos);
    sim.step(scriptedInput(['forward'], tick === 44 ? ['ability3'] : []), FIXED_DT);
    for (; frame * 60 < (tick + 1) * hz; frame++) {
      const v = player.view();
      v.pos = new Vector3().lerpVectors(previous, v.pos, (frame * 60) / hz - tick);
      renderer.sync([v], 1 / hz, sim.time);
      if (!blink) continue;
      const { rig, root, scarf } = actor();
      const head = rig.parts.hood.matrixWorld.elements[13];
      if (!root.visible) {
        expect(scarf.mesh.visible).toBe(false);
        gap = true;
      } else if (v.presence === 0) {
        expect(root.position.distanceTo(blink.from)).toBeLessThan(0.001);
        expect(head).toBeLessThan(1);
        launch = true;
      } else if (!landing) {
        expect(root.position.distanceTo(v.pos)).toBeLessThan(0.001);
        expect(root.position.distanceTo(blink.to)).toBeLessThan(1.1);
        expect(head).toBeLessThan(1.05);
        expect(scarf.points.at(-1)!.distanceTo(scarf.points[0])).toBeLessThan(3.1);
        landing = true;
      }
    }
  }
  expect(launch && gap && landing).toBe(true);
  expect(actor().rig.parts.hood.matrixWorld.elements[13]).toBeGreaterThan(1.15);
});

it.each(['attack', 'heavy'] as const)(
  'deepens Berserk stance and carries the %s through only after contact',
  (attack) => {
    const { sim, player, actor } = range();
    const control = new Rig(renderer['library']!, 'player');
    const tip = (r: Rig) => new Vector3(0, 0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);
    let active = -1,
      follow = 0,
      expired = false;
    for (let tick = -20; tick <= 303; tick++) {
      sim.step(scriptedInput([], tick === 0 ? ['ability1'] : tick === 18 ? [attack] : []), FIXED_DT);
      const v = player.view();
      renderer.sync([v], FIXED_DT, sim.time);
      control.pose({ ...v, berserk: false }, FIXED_DT);
      const { rig, scarf } = actor();
      const diff = tip(rig).distanceTo(tip(control));
      if (tick === 16)
        expect(control.parts.hips.matrixWorld.elements[13] - rig.parts.hips.matrixWorld.elements[13]).toBeGreaterThan(
          0.09,
        );
      if (v.attackPhase === 'active') active = Math.max(active, diff);
      if (v.attackPhase === 'recovery') follow = Math.max(follow, diff);
      if (tick > 290 && !v.berserk && !expired) {
        expect(scarf['rage']).toBe(0);
        for (const key of ['hips', 'hood', 'handL', 'handR'] as const)
          expect(rig.parts[key].matrixWorld.equals(control.parts[key].matrixWorld)).toBe(true);
        expired = true;
      }
    }
    expect(active).toBeGreaterThanOrEqual(0);
    expect(active).toBeLessThan(0.002);
    expect(follow).toBeGreaterThan(0.3);
    expect(expired).toBe(true);
    control.dispose();
  },
);
