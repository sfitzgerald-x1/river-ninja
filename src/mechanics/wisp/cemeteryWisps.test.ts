import { expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { at, flatLevel, setup, setupReal, solid, spawn } from '../enemies/testkit';
import { deliverHit, makeHit } from '../shared/damage';
import { cemeteryLock, CemeteryWisps, takeCemeteryWisps } from './cemeteryWisps';
import { isWisp, WISP, type WispActor } from './wisp';

function field() {
  const level = flatLevel([[-3, 10], [4, 12], [-15, 0], [15, 0], [8, -15]].map(([x, z]) =>
    ({ ...solid(box3(x - 0.25, 0, z + 0.75, x + 0.25, 1.3, z + 1.25)), tag: 'haka' })));
  const court = box3(30, 0, -10, 50, 4, 10);
  level.spawns.enemies.push(spawn(902, at(40, 0, 0), 0, { kind: 'shogun', boss: 'hollowRonin' }));
  level.forts.push({ id: 3, name: 'Ronin', bounds: court, courtyard: court, entrances: [], bossSpawnId: 902 });
  return level;
}

function walk(post = false) {
  const level = field(), g = CemeteryWisps.forLevel(level)!;
  const { sim, player, ninjas } = setup(post ? [spawn(71, at(-18, 0, 0), -Math.PI / 2)] : [], at(0, 0, 0), level);
  const beaten = new Set<number>();
  const input = { ...emptyInput(), fovY: Math.PI / 3, aspect: 1, aimDir: at(0, 0, 1), cameraPos: at(0, 1.5, -2) };
  const marks: number[] = [], hits: number[] = [], charges: number[] = [];
  sim.events.on('groundTell', e => {
    if (e.kind === 'wispStrike') charges.push(sim.time);
    if (e.kind !== 'wispRise') return;
    expect(distXZ(player.pos, e.a)).toBeGreaterThanOrEqual(8);
    expect(distXZ(player.pos, e.a)).toBeLessThanOrEqual(16);
    expect(e.a.z).toBeGreaterThan(0);
    expect(e.duration).toBe(WISP.rise.time);
    marks.push(sim.time);
  });
  sim.events.on('hit', e => { if (e.targetId === player.id) hits.push(sim.time); });
  const up = () => sim.actors.filter(isWisp).filter(w => w.active());
  const step = (rest = false, fight = false) => g.step(sim.step(input, 1 / 60), fight, beaten, rest);
  const run = (seconds: number, clear = false) => {
    for (let i = 0; i < seconds * 60; i++) {
      Object.assign(player.pos, at(0, 0, 0));
      Object.assign(player.vel, at(0, 0, 0));
      player.health.hp = player.health.max;
      step();
      if (clear) for (const w of up()) if (w.alive()) w.dissolve(sim.context(input, 1 / 60));
    }
  };
  return { sim, player, input, beaten, step, up, run, marks, hits, charges, ninjas };
}

it('marks only in the picture; two at most, cuts a second apart, and both return on leaving', () => {
  const a = walk();
  a.input.aimDir = at(0, 1, 0);
  a.run(5);
  expect(a.marks).toHaveLength(0);
  a.input.aimDir = at(0, 0, 1);
  a.run(42);
  expect(a.marks).toHaveLength(2);
  expect(a.up()).toHaveLength(2);
  expect(a.hits.length).toBeGreaterThan(3);
  for (let i = 1; i < a.hits.length; i++) expect(a.hits[i] - a.hits[i-1]).toBeGreaterThanOrEqual(1 - 1e-8);
  a.player.pos.x = 32;
  a.step();
  expect(a.up()).toHaveLength(0);
  for (let i = 0; i < 30; i++) a.step();
  expect(a.sim.actors.some(isWisp)).toBe(false);
});

it('waits behind him, yields to the wraith, and a hit raises no alarm 18 m away', () => {
  const a = walk(true);
  a.step();
  const lock = cemeteryLock(a.sim.context(a.input, 1 / 60))!;
  expect(lock.claim(88)).toBe(true);
  expect(lock.claim(89)).toBe(false);
  for (let i = 0; i < 19 * 60; i++) { lock.claim(88); a.step(); }
  expect(a.up()).toHaveLength(2);
  expect(a.charges).toHaveLength(0);
  lock.release(88);
  // Follow the empty arc as they circle. A turn, not a timeout, permits their next warning.
  const face = (angle: number) => {
    a.input.aimDir = at(Math.sin(angle), -0.1, Math.cos(angle));
    a.input.cameraPos = at(0, 1.5, 0);
  };
  function bearing(w: WispActor) { return Math.atan2(w.pos.x, w.pos.z); }
  for (let i = 0; i < 30 * 60; i++) {
    const [l, r] = a.up().map(bearing);
    face((l + r) / 2 + (Math.abs(l - r) > Math.PI ? 0 : Math.PI));
    a.step();
  }
  expect(a.charges).toHaveLength(0);
  for (let i = 0; i < 5 * 60 && !a.hits.length; i++) {
    face(bearing(a.up()[0]));
    a.step();
  }
  expect(a.charges.length).toBeGreaterThan(0);
  expect(a.hits).toHaveLength(1);
  expect(a.ninjas[0].awareness()).toBe('unaware');
});

it('a vanished holder cannot silence an available ghost for three seconds', () => {
  const a = walk();
  a.run(4);
  const lock = cemeteryLock(a.sim.context(a.input, 1 / 60))!;
  for (let i = 0; i < 180; i++) { lock.claim(88); a.step(); }
  const vanished = a.sim.time;
  for (let i = 0; i < 180 && !a.charges.length; i++) {
    const w = a.up()[0];
    a.input.aimDir = at(w.pos.x, -0.4, w.pos.z + 2);
    a.step();
  }
  expect(a.charges[0] - vanished).toBeGreaterThanOrEqual(1.98);
  expect(a.charges[0] - vanished).toBeLessThan(3);
});

it('six marks across visits; resting at a shrine or dying restores the six', () => {
  const a = walk();
  for (let life = 1; life <= 3; life++) {
    a.run(45, true);
    a.player.pos.x = 35;
    a.step();
    a.run(90, true);
    expect(a.marks).toHaveLength(life * 6);
    if (life === 1) a.step(true);
    if (life === 2) { a.player.health.hp = 0; a.step(); }
  }
});

it('a real sword hit dissolves it but awards neither kill credit nor ink', () => {
  const level = field(), g = CemeteryWisps.forLevel(level)!;
  const a = setupReal([], at(0, 0, 0), level), beaten = new Set<number>();
  for (let i = 0; i < 240; i++) g.step(a.sim.step(emptyInput(), 1 / 60), false, beaten, false);
  const w = a.sim.actors.find(isWisp) as WispActor;
  const hit = deliverHit(a.ctx(), w, makeHit(a.player, w, { kind: 'swipe', damage: 1, knockback: 0 }));
  expect(hit).toMatchObject({ applied: true, killed: false });
  expect(w.active()).toBe(false);
  a.run(1);
  expect(a.log.filter(e => ['playerKill', 'inkSpill', 'bossEngaged'].includes(e.type))).toEqual([]);
});

it('cannot refill on a trip out of the ring while either adopted ghost still lives', () => {
  const a = walk();
  a.run(18);
  const ctx = a.sim.context(a.input, 1 / 60);
  const pair = takeCemeteryWisps(ctx);
  expect(pair).toHaveLength(2);
  // Unseen entry: the boss has taken the ghosts but has not engaged. He checks every tick.
  a.step(false, true);
  expect(takeCemeteryWisps(ctx)).toHaveLength(0);
  a.run(20);
  expect(a.marks).toHaveLength(2);
  pair[0].dissolve(a.sim.context(a.input, 1 / 60));
  a.run(20);
  expect(takeCemeteryWisps(ctx)).toHaveLength(0);
  expect(a.marks).toHaveLength(2);
  pair[1].dissolve(a.sim.context(a.input, 1 / 60));
  a.run(100, true);
  expect(a.marks).toHaveLength(6); // four more, not a new allowance
});

it('hands both to the fight once, stays silent during it and after the Ronin falls', () => {
  const a = walk();
  a.run(18);
  const ctx = a.sim.context(a.input, 1 / 60), pair = a.up();
  expect(pair).toHaveLength(2);
  expect(takeCemeteryWisps(ctx)).toEqual(pair);
  expect(takeCemeteryWisps(ctx)).toEqual([]);
  for (const w of pair) w.dissolve(ctx);
  for (let i = 0; i < 1200; i++) a.step(false, true);
  a.beaten.add(3);
  a.step(true);
  a.run(40);
  expect(a.marks).toHaveLength(2);
});
