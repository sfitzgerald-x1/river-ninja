import { afterAll, beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { court } from '../../mechanics/empress/testkit';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { fireField } from '../../mechanics/shared/fire';
import { Library } from '../../render/characters/library';
import { Rig } from '../../render/characters/pose';

let library: Library;
const frames: CharacterView[] = [];
let descent = -1;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  const load = async (name: string) => {
    const bytes: Uint8Array = await fs.readFile(`public/models/ual-${name}.glb`);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  };
  library = new Library(await load('body'), await load('moves'));

  // Block every touchdown until the court serves the stun in the air (#143).
  const w = court({ heavies: false });
  w.engage();
  const e = w.empress;
  e.force = 'fan';
  const tick = () => {
    w.step();
    w.real.heal(5);
    frames.push(e.view());
  };
  while (frames.length < 300 && e.view().charge < 0.8) tick();
  const field = fireField(w.sim.physics);
  const patch = field.ignite(w.ctx(), {
    pos: { ...e.pos, y: 0 },
    radius: 50,
    duration: 15,
    faction: 'enemy',
    ownerId: 990,
    hitKind: 'enemyFire',
  });
  const hit = makeHit(w.player, e, { kind: 'drop', heavy: true, damage: 5, poiseDamage: 0, knockback: 0 });
  expect(deliverHit(w.ctx(), e, hit).applied).toBe(true);
  while (frames.length < 800) {
    tick();
    const i = frames.length - 1;
    if (frames[i - 1].anim === 'stagger' && frames[i].anim === 'levitate') {
      descent = i;
      break;
    }
  }
  expect(e.stats.airStuns).toBe(1);
  expect(descent).toBeGreaterThan(0);
  expect(frames[descent - 1].grounded).toBe(false);
  expect(frames[descent].vel.y).toBe(0);
  field.quench(w.ctx(), patch!);
  for (let i = 0; i < 30; i++) tick();
  expect(frames[descent + 30].grounded).toBe(true);
});
afterAll(() => library.dispose());

const mark = new Vector3(-0.407, 1.549, 0.368); // Encounters.dragonCast, in her bearing frame
it.each([30, 60, 144])('registers the offering palm from the first rising fire tick at %i Hz', (hz) => {
  const rig = new Rig(library, 'shogun', 'dragonEmpress');
  const palm = new Vector3();
  let rising = 0;
  const last = new Vector3();
  for (let frame = 0; frame < (descent * hz) / 60; frame++) {
    const v = frames[Math.floor((60 * frame) / hz)];
    if (v.anim === 'fall' && rising) break;
    rig.pose(v, 1 / hz);
    last.copy(palm);
    palm.set(0, 0.035, 0.06).applyMatrix4(rig.parts.sword.matrixWorld);
    if (v.telegraph !== 'fire') continue;
    if (v.vel.y > 0) rising++;
    expect(palm.distanceTo(mark)).toBeLessThan(0.003);
    expect(palm.distanceTo(last)).toBeLessThan(0.045);
  }
  expect(rising).toBeGreaterThan(0);
  rig.dispose();
});

it.each([false, true])('carries both palms through the airborne stun exit (skip first descent tick: %s)', (skip) => {
  const rig = new Rig(library, 'shogun', 'dragonEmpress');
  const hands = [rig.parts.sword, rig.parts.offhand];
  const last = hands.map(() => new Vector3());
  const palm = new Vector3();
  for (let i = descent - 110; i < frames.length; i++) {
    if (skip && i === descent) continue;
    rig.pose(frames[i], FIXED_DT * (skip && i === descent + 1 ? 2 : 1));
    for (let j = 0; j < hands.length; j++) {
      palm.set(0, 0.035, 0.06).applyMatrix4(hands[j].matrixWorld);
      if (i >= descent) expect(palm.distanceTo(last[j]), `hand ${j} at ${i - descent}`).toBeLessThan(0.04);
      last[j].copy(palm);
    }
  }
  rig.dispose();
});
