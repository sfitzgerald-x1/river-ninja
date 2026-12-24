// HOW HIGH ABOVE THE PLAYER HE MAY HANG (SORCERER.near). Over ground higher than the player's he used to hang up to 6.4 m above him,
// and from close by no throw found him. REAL player and REAL combat kit. In the first two he is held over one place while his own
// `level` sets his height; in the last two he fights freely over gentle waves.
import { expect, it, vi } from 'vitest';
import type { InputState, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { clamp, distXZ } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { chestOf } from '../shared/targeting';
import { SORCERER } from './spells';
import { arena, at, flat, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 600_000 });
const THROWS = 12;
const APART = 0.45; // s at least between two throws
const FAR = [3, 5, 8, 11, 14, 17];

/** How the player looks at him. aimed: the camera on his chest, as far up as it goes · locked: that, and locked on to him ·
 *  resting: only turned toward him, at the pitch it rests at (as a player has it who has not looked up) */
const WAYS = ['aimed', 'locked', 'resting'] as const;
type Way = (typeof WAYS)[number];

/** The camera turned toward him, at its resting pitch. */
const facing = (w: Arena, down: string[] = [], pressed: string[] = []): InputState => {
  const s = w.sorcerers[0].pos;
  const p = w.player.pos;
  return scriptedInput(down as never, pressed as never, [], Math.atan2(s.x - p.x, s.z - p.z));
};
/** The camera on his chest: the lens, the point it turns about and his chest in one line, within the pitch the game allows. */
const aiming = (w: Arena, pressed: string[] = []): InputState => {
  const c = chestOf(w.sorcerers[0]);
  const o = w.rig.target;
  w.rig.pitch = clamp(Math.atan2(c.y - o.y, Math.hypot(c.x - o.x, c.z - o.z)), w.rig.minPitch, w.rig.maxPitch);
  return scriptedInput([], pressed as never, [], Math.atan2(c.x - o.x, c.z - o.z));
};

/** He is held `d` m from the player over ground `rise` m higher; the player throws twelve times. He is MID-CAST all the while (outside a cast he would be gone
 *  before any of them landed), and each throw meets a cast in which none has landed yet: only the first in a cast costs him health. */
function throwAt(rise: number, d: number, way: Way): { thrown: number; hits: number; height: number } {
  const w = arena([spawn(301, at(0, 0, d))], at(0, 0, 0), { level: flat({ height: (_, z) => (z >= 2 ? rise : 0) }), maxHp: 500 });
  w.step(); // (he sets himself up on his own first step)
  const s = w.sorcerers[0];
  const self = s as unknown as { level(c: SimContext): void; aware: string; lift: number; act: string; castHits: number };
  s.update = (c: SimContext) => {
    s.health.hp = s.health.max;
    self.aware = 'alert';
    self.lift = SORCERER.height;
    Object.assign(s.pos, { x: 0, z: d });
    Object.assign(s.vel, { x: 0, z: 0 }); // (a hit's shove does not move him here, so no throw may lead it)
    // (in a warning he keeps the height he has: it is found first, as between two casts)
    self.act = 'none';
    self.level(c);
    self.act = 'charge';
    self.castHits = 0;
  };
  let [thrown, hits, last, locked] = [0, 0, -Infinity, -1];
  w.sim.events.on('throw', (e) => {
    if (e.ownerId !== w.player.id) return;
    thrown++;
    last = w.sim.time;
  });
  w.sim.events.on('hit', (e) => {
    if (e.targetId === 301 && e.kind === 'shuriken') hits++;
  });
  w.sim.events.on('lockOn', (e) => (locked = e.targetId ?? -1));
  const look = (pressed: string[] = []) => (way === 'resting' ? facing(w, [], pressed) : aiming(w, pressed));
  w.run(3, () => look());
  const height = s.pos.y;
  if (way === 'locked') {
    w.step(look(['lock']));
    expect(locked).toBe(301);
  }
  // (a press with an empty hand throws nothing: pressed until the shuriken has really left him)
  w.run(60, (t) => look(t - last >= APART ? ['throw'] : []), () => thrown >= THROWS);
  w.run(1.7, () => look()); // (the last one's whole flight)
  if (way === 'locked') expect(locked).toBe(301);
  expect(thrown).toBe(THROWS);
  return { thrown, hits, height };
}

it('every throw reaches him, from 3 to 17 m, over level ground and over ground up to 1.7 m higher than the player stands on', () => {
  const missed: string[] = [];
  // (the higher ground begins 2 m before the player: from behind a bank of 1.7 m, higher than his eyes, he does not see one who hangs low
  // over it 11 m off or more, and has no throw at him; nor has the sorcerer a line to him (bank.test.ts). That is cover, and it holds for both)
  for (const rise of [0, 1.0, 1.7])
    for (const way of WAYS) {
      const rows = FAR.filter((d) => rise < 1.5 || d < 11).map((d) => ({ d, ...throwAt(rise, d, way) }));
      console.log(`[sorcerer] ground ${rise.toFixed(1)} m higher, camera ${way}, hits / throws: ${rows.map((r) => `${r.d} m ${r.hits}/${r.thrown} (he at ${r.height.toFixed(2)} m)`).join(', ')}`);
      for (const r of rows) if (r.hits !== r.thrown) missed.push(`${rise} m higher, ${way}, ${r.d} m: ${r.hits}/${r.thrown}`);
    }
  expect(missed).toEqual([]);
});

/** Gentle waves, from 0 to 1.7 m high and 24 m from crest to crest. */
const waves = (x: number, z: number) => 0.85 * (1 + Math.sin((x * Math.PI) / 12) * Math.cos((z * Math.PI) / 12));
interface Moment {
  /** in the last half second of a charge */
  settled: boolean;
  /** m from his feet to the ground under him, and to where the player last stood */
  overGround: number;
  overFooting: number;
  dip: number;
  /** he came out of a warp in this step: he is in another place, and has not moved there */
  arrived: boolean;
}
/** 40 s against a player who runs him down at a sprint, with pauses; every step of it. */
function fight(): Moment[] {
  const w = arena([spawn(301, at(0, waves(0, 11), 11))], at(0, waves(0, 0), 0), { level: flat({ height: waves }), maxHp: 500 });
  // (his fire does not throw the player about: where the player stands changes only by his own running)
  w.player.receiveHit = () => NO_HIT;
  w.step();
  w.alertAll();
  const s = w.sorcerers[0];
  const steps: Moment[] = [];
  let foot = w.player.pos.y;
  let near = 0;
  let charges = 0;
  let was = 'none';
  let arrived = false;
  w.sim.events.on('teleport', (e) => {
    if (e.actorId === s.id && e.phase === 'appear') arrived = true;
  });
  w.run(40, (t) => facing(w, t % 8 < 6 ? ['forward', 'sprint'] : []), () => {
    if (w.player.view().grounded) foot = w.player.pos.y;
    if (distXZ(s.pos, w.player.pos) < SORCERER.near.within) near++;
    const c = s.debug();
    if (c.act === 'charge' && was !== 'charge') charges++;
    was = c.act;
    steps.push({
      settled: c.act === 'charge' && SORCERER.charge - c.actT <= 0.5,
      overGround: s.pos.y - w.sim.physics.terrainHeight(s.pos.x, s.pos.z),
      overFooting: s.pos.y - foot,
      dip: (s as unknown as { dip: number }).dip,
      arrived,
    });
    arrived = false;
    return false;
  });
  const low = steps.filter((m) => m.dip > 0.05);
  const secs = (n: number) => `${(n * FIXED_DT).toFixed(1)} s`;
  const deepest = Math.max(...steps.map((m) => m.dip)).toFixed(2);
  console.log(`[sorcerer] 40 s over waves: ${charges} charges, the player within ${SORCERER.near.within} m for ${secs(near)}; he hung lower for ${secs(low.length)} `
    + `(by at most ${deepest} m), ${secs(low.filter((m) => m.settled).length)} of it in the last half second of a charge`);
  // (else the fight says nothing about the rule)
  expect(charges).toBeGreaterThan(3);
  expect(low.length).toBeGreaterThan(0);
  return steps;
}
/** The most `of` changes from one step to the next, over the steps `when` picks. */
const most = (steps: Moment[], of: (m: Moment) => number, when: (m: Moment) => boolean): number =>
  steps.reduce((a, m, i) => (i > 0 && when(m) ? Math.max(a, Math.abs(of(m) - of(steps[i - 1]))) : a), 0);

it('in the last half second of a charge his height over the ground under him does not change', () => {
  const steps = fight();
  expect(steps.some((m) => m.settled)).toBe(true);
  expect(most(steps, (m) => m.overGround, (m) => m.settled)).toBeLessThanOrEqual(1e-6);
});

it('at all other times he eases from one height to the other: no step moves him by more than 0.25 m against the player\'s footing', () => {
  const steps = fight();
  // (but for the one step in which he comes out of a warp somewhere else)
  const step = most(steps, (m) => m.overFooting, (m) => !m.settled && !m.arrived);
  console.log(`[sorcerer] over waves, the most his height above the player's footing changes in one step: ${step.toFixed(3)} m (${steps.filter((m) => m.arrived).length} warps left out)`);
  expect(step).toBeLessThanOrEqual(0.25);
});
