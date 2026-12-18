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

// The player follows the attempted landing column, forcing an airborne
// charge without a new 'rise'. Both sides of the edge are 'levitate'.
function blockedTouchdown() {
  const w = court({ playerAt: { x: 0, y: 0, z: -1 }, heavies: false });
  const e = w.empress;
  e.force = 'fan';
  w.step();
  w.engage();
  const views: CharacterView[] = [];
  let charge = -1;
  while (views.length < 600) {
    if (e.debug().act === 'descend' && !e.stats.airCasts) {
      const under = { ...e.pos, y: 0.001 };
      w.real.teleport(under, w.ctx(), 0);
      // Match E13's moving blocker without triggering the respawn reset.
      Object.assign(e, { prevPlayerPos: under });
    }
    w.step();
    w.real.heal(5);
    if (e.stats.airCasts && charge < 0) charge = views.length;
    views.push(e.view());
    if (charge >= 0 && views.length > charge + 30) break;
  }
  expect(charge).toBeGreaterThan(30);
  expect(views[charge - 1].anim).toBe('levitate');
  expect(views[charge - 1].telegraph).toBeUndefined();
  expect(views[charge].telegraph).toBe('fire');
  expect(views[charge].vel.y).toBeGreaterThan(0);
  return { views, charge };
}

it.each([30, 60, 144])('carries the free palm into a blocked-touchdown recast at %i Hz', (hz) => {
  const { views, charge } = blockedTouchdown();
  for (const skip of [false, true]) {
    const rig = new Rig(library, 'shogun', 'dragonEmpress');
    const hand = new Vector3(),
      last = new Vector3();
    let previous = -1;
    for (let f = 0; f < (views.length * hz) / 60; f++) {
      const tick = Math.floor((60 * f) / hz);
      if (skip && tick === charge) continue;
      const dt = (f - previous) / hz;
      previous = f;
      rig.pose(views[tick], dt);
      hand.set(0, 0.035, 0.06).applyMatrix4(rig.parts.offhand.matrixWorld);
      if (tick >= charge) {
        expect(hand.distanceTo(last), `skip=${skip} tick ${tick - charge}`).toBeLessThan(0.035);
        const offering = new Vector3(0, 0.035, 0.06).applyMatrix4(rig.parts.sword.matrixWorld);
        expect(offering.distanceTo(mark)).toBeLessThan(0.003);
      }
      last.copy(hand);
    }
    expect(hand.y).toBeGreaterThan(1.2);
    rig.dispose();
  }
});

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
