// A PLAYER ON A BRIDGE, and how deep water must be to part two banks. The sorcerer who fights over one side of a brook
// (EnemySpawn.fightAt) leaves a player on the bridge alone from one end of its deck to the other, over the dry banks too, until he is
// struck from there. One `it` for each rule, with its figures printed. REAL player and REAL combat kit.
import { expect, it, vi } from 'vitest';
import type { InputState, Level } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, clamp, distXZ } from '../../core/math';
import { makeHit } from '../shared/damage';
import { FLIGHT, Ground } from './flight';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 300_000 });

// NORTH is +z. The brook runs along x, 8 m wide (z -4 to 4) and 0.7 m deep; he waits above the house north of it, his camp lies south.
const BANK = 4;
const WATER = -0.2;
const BED = -0.9;
const PERCH = at(0, 5, 9);
const CAMP = at(0, 0, -14);
const SOUTH = Math.PI; // (the yaw that looks south)
// the bridge: its deck reaches 2 m over the dry bank at each end, with a parapet along each side
const DECK = WATER + 1;
const END = BANK + 2;
const MID = 7.5; // x of its middle
const HALF = 1.5;
const RAIL = { thick: 0.2, high: 0.6 };
const PLACES = [END - 0.7, 2.5, 0, -2.5, 0.7 - END]; // z: over the far bank, over the water, over his own bank

const parapet = (id: number, x: number) =>
  solid(box3(x, DECK, -END, x + RAIL.thick, DECK + RAIL.high, END), { id, tag: 'brook-arch-rail', slideTop: true });
const brook = (): Level =>
  flat({
    height: (_, z) => (Math.abs(z) < BANK ? BED : 0),
    solids: [
      solid(box3(-2, 0, 7.5, 2, 4.5, 10.5), { id: 1, slideTop: true, tag: 'house' }),
      solid(box3(MID - HALF, DECK - 0.3, -END, MID + HALF, DECK, END), { id: 2, tag: 'brook-arch-deck' }),
      parapet(3, MID - HALF),
      parapet(4, MID + HALF - RAIL.thick),
    ],
    extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [2 * BANK, 2 * BANK], surfaceY: [WATER, WATER], flow: 0 }] },
  });
const facing = (w: Arena): InputState => {
  const s = w.sorcerers[0].pos;
  const p = w.player.pos;
  return scriptedInput([], [], [], Math.atan2(s.x - p.x, s.z - p.z));
};
/** The camera on him, the player moving at `x`, `z` (parts of a run) over the ground. */
const going = (w: Arena, x: number, z: number, jump: 'press' | 'hold' | null = null): InputState => {
  const i = facing(w);
  const [sy, cy] = [Math.sin(i.cameraYaw), Math.cos(i.cameraYaw)];
  i.move = { x: -x * cy + z * sy, y: x * sy + z * cy };
  if (jump) i.down.jump = true;
  if (jump === 'press') i.pressed.jump = true;
  return i;
};
/** The charges he has announced (a warning taken back says 0 s). */
const warnings = (w: Arena) => w.events('enemyTelegraph', (p) => p.enemyId === 301 && (p.duration as number) > 0).length;
const onDeck = (z: number) => at(MID, DECK, z);
/** He has come across, and the player, who looks at him, is where he was put. */
const met = (playerAt: Vec3): Arena => {
  const w = arena([spawn(301, { ...PERCH }, SOUTH, { fightAt: { ...CAMP } })], playerAt, { level: brook(), maxHp: 500 });
  w.step();
  w.rig.pitch = -0.1; // (a little up from the resting camera, so that all of him is on the screen)
  w.alertAll();
  expect(w.run(14, () => facing(w), () => w.sorcerers[0].pos.z < -5.9)).toBe(true); // (his way ends 2 m past the south bank)
  return w;
};

it('he never casts at a player who stands anywhere on the deck, over the water or over the dry bank, and leaves him alone', () => {
  for (const z of PLACES) {
    const w = met(onDeck(z));
    w.run(25, () => facing(w));
    const gap = distXZ(w.sorcerers[0].pos, w.player.pos);
    console.log(`[deck] a player on the deck at z ${z.toFixed(1)}, 25 s: ${warnings(w)} spells begun (he is ${w.sorcerers[0].awareness()}, ${gap.toFixed(1)} m away)`);
    expect(distXZ(w.player.pos, onDeck(z))).toBeLessThan(0.5);
    expect(distXZ(w.player.pos, CAMP)).toBeLessThan(SORCERER.leash); // (it is the deck that shelters him, not the distance)
    expect(w.sorcerers[0].awareness()).toBe('alert');
    expect(warnings(w)).toBe(0);
  }
});

it('a jump against the parapet, and a touch on its top, do not change that', () => {
  const top = DECK + RAIL.high;
  const inner = MID + HALF - RAIL.thick; // (x of the parapet's near face)
  const stand = inner - BODY_SIZE.player.radius - 0.1;
  for (const z of [0, 0.7 - END]) {
    const w = met(at(stand, DECK, z));
    let [touches, jumps, touching] = [0, 0, false];
    let since = 0; // (steps since his last jump began)
    w.run(25, () => {
      const p = w.player.pos;
      const v = w.player.vel;
      since++;
      if (since >= 180 && w.player.view().grounded) {
        since = 0;
        jumps++;
        return going(w, 0.5, 0, 'press'); // (straight at the parapet)
      }
      // (in the air he steers on to the parapet, his weight on the deck's side of it; then back to where he stood)
      const over = !w.player.view().grounded && since < 90 && !touching;
      const x = over ? inner - 0.12 : stand;
      return going(w, clamp((x - p.x) * 0.9 - v.x * 0.08, -0.5, 0.5), clamp((z - p.z) * 0.5, -0.3, 0.3), over && since < 20 ? 'hold' : null);
    }, () => {
      const p = w.player.pos;
      const now = since > 15 && Math.abs(p.y - top) < 0.05 && p.x + BODY_SIZE.player.radius > inner; // (not on his way up)
      if (now && !touching) touches++;
      touching = now || (touching && !w.player.view().grounded);
      expect(p.x).toBeLessThan(MID + HALF); // (he is still on the bridge)
      expect(p.y).toBeGreaterThan(DECK - 0.05);
      return false;
    });
    console.log(`[deck] ${jumps} jumps against the parapet at z ${z.toFixed(1)}, ${touches} touches on its top, 25 s: ${warnings(w)} spells begun`);
    expect(jumps).toBeGreaterThan(3);
    expect(touches).toBeGreaterThan(0);
    expect(w.sorcerers[0].awareness()).toBe('alert');
    expect(warnings(w)).toBe(0);
  }
});

it('one step off the deck on to his bank, and he casts', () => {
  const w = met(onDeck(0.7 - END));
  w.run(6, () => facing(w));
  expect(warnings(w)).toBe(0);
  // (off its end, until he stands on the ground)
  expect(w.run(5, () => going(w, 0, -0.3), () => w.player.view().grounded && w.player.pos.y < 0.1)).toBe(true);
  const off = -END - w.player.pos.z;
  const t = w.sim.time;
  const cast = w.run(12, () => facing(w), () => warnings(w) > 0);
  console.log(`[deck] ${off.toFixed(2)} m off the deck's end: his first charge ${cast ? `${(w.sim.time - t).toFixed(2)} s later` : 'never came'}`);
  expect(off).toBeLessThan(1.5);
  expect(cast).toBe(true);
});

it("hit from the deck's dry end he answers with exactly one spell a hit", () => {
  const w = met(onDeck(0.7 - END));
  const s = w.sorcerers[0];
  w.run(4, () => facing(w));
  const after: number[] = [];
  for (let hits = 1; hits <= 3; hits++) {
    s.receiveHit(makeHit(w.player, s, { kind: 'shuriken', damage: 1, knockback: 2.5 }), w.ctx());
    w.run(9, () => facing(w));
    after.push(warnings(w));
  }
  console.log(`[deck] hit three times from the deck's dry end, 9 s apart: ${after.join(', ')} spells begun after each`);
  expect(after).toEqual([1, 2, 3]);
});

it('without fightAt a player on such a deck is a target as before', () => {
  for (const z of [0, 0.7 - END]) {
    const w = arena([spawn(301, { ...CAMP }, 0)], onDeck(z), { level: brook(), maxHp: 500 });
    w.step();
    w.rig.pitch = -0.1;
    w.alertAll();
    w.run(15, () => facing(w));
    console.log(`[deck] without fightAt, a player on the deck at z ${z.toFixed(1)}, 15 s: ${warnings(w)} spells begun`);
    expect(distXZ(w.player.pos, onDeck(z))).toBeLessThan(0.5);
    expect(warnings(w)).toBeGreaterThan(0);
  }
});

it('water 0.15 m deep does not part two banks, 0.3 m does', () => {
  const sides = (deep: number) => {
    const level = flat({
      height: (_, z) => (Math.abs(z) < 3 ? -deep : 0),
      extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [4, 4], surfaceY: [0, 0], flow: 0 }] },
    });
    const w = arena([spawn(301, at(0, 0, -8))], at(0, 0, -20), { level });
    const G = new Ground(level, at(0, 0, -8));
    expect(w.sim.physics.waterAt(0, 0)!.depth).toBeCloseTo(deep, 6);
    const [near, far] = [-6, 6].map((z) => G.at(w.ctx(), 0, z));
    console.log(`[deck] water ${deep} m deep (two banks from ${FLIGHT.bank} m):`
      + ` his own side ${near === null ? 'shut' : 'open'}, the far side ${far === null ? 'shut' : 'open'}`);
    return { near: near !== null, far: far !== null };
  };
  expect(sides(0.15)).toEqual({ near: true, far: true });
  expect(sides(0.3)).toEqual({ near: true, far: false });
});
