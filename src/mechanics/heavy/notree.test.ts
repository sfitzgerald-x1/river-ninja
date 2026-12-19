// NOTREE (the trees PR #286): a heavy knocked onto a 1.8 m trunk's top does not stay there — it slides off by a clear,
// safe exit (shared offTrunkTop) within 0.5 s, never into a kill volume.
import { describe, expect, it } from 'vitest';
import type { Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import type { HeavyActor } from './heavy';
import { at, flatLevel, setup, spawn } from './testkit';

let nextId = 9000;
const trunk = (x: number, z: number, r = 0.3): Solid => ({ id: nextId++, box: box3(x - r, 0, z - r, x + r, 1.8, z + r), material: 'wood', shape: 'cylinder', tag: 'trunk' }) as Solid;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function onTop(solids: Solid[], zones: Zone[] = [], yaw = 0, home = at(0, 0, -6)) {
  const lvl = flatLevel(solids);
  (lvl as unknown as { zones: Zone[] }).zones = zones;
  const w = setup([spawn(301, home, yaw)], at(home.x, 0, home.z * 2.3), lvl); // (spawned clear of the test's kill volumes)
  w.step();
  const h = w.heavies[0] as HeavyActor;
  // knocked up onto the top: placed 0.2 m above it, at rest (as a knock or a launch would leave it)
  Object.assign(h.pos, { x: 0.05, y: 2.0, z: 0 });
  Object.assign((h as unknown as Any).vel, { x: 0, y: 0, z: 0 });
  (h as unknown as Any).grounded = false;
  return { w, h };
}
/** `off`: the first time his footprint no longer overlaps the trunk's top (he has slid off it); `ground`: back on the
 *  ground below. */
function run(w: ReturnType<typeof onTop>['w'], h: HeavyActor, ticks: number) {
  let off = -1;
  let ground = -1;
  let killed = false;
  const R = (h.bounds().max.x - h.bounds().min.x) / 2;
  for (let i = 1; i <= ticks; i++) {
    w.step();
    if (!h.alive()) killed = true;
    if (off < 0 && Math.hypot(h.pos.x, h.pos.z) > 0.3 + R) off = i / 60;
    if (ground < 0 && h.pos.y < 0.05 && (h as unknown as Any).grounded) ground = i / 60;
  }
  return { off, ground, killed };
}

describe('NOTREE: a heavy on a trunk top slides off', () => {
  it('knocked onto a 1.8 m trunk on open ground: back on the ground within 0.5 s', () => {
    const { w, h } = onTop([trunk(0, 0)]);
    const r = run(w, h, 60);
    console.log(`[notree] heavy off the trunk top after ${r.off.toFixed(2)} s, on the ground at ${r.ground.toFixed(2)} s, at (${h.pos.x.toFixed(2)}, ${h.pos.z.toFixed(2)})`);
    expect(r.ground).toBeGreaterThan(0);
    expect(r.off).toBeGreaterThan(0);
    expect(r.off).toBeLessThanOrEqual(0.5);
    expect(r.killed).toBe(false);
  });
  it('a kill volume on three sides (south, east, west — the way he slid on open ground is closed): he leaves by the north, never into it', () => {
    const kv = (x0: number, z0: number, x1: number, z1: number): Zone => ({ id: nextId++, kind: 'killVolume', box: box3(x0, -1, z0, x1, 0.6, z1) }) as Zone;
    // kill volumes 1.5 m from the trunk to the south, east and west; the north is clear
    const zones = [kv(-6, -6, 6, -1.5), kv(1.5, -1.5, 6, 6), kv(-6, -1.5, -1.5, 6)];
    const { w, h } = onTop([trunk(0, 0)], zones, 0, at(0, 0, 8));
    const r = run(w, h, 60);
    console.log(`[notree] boxed in on three sides: off after ${r.off.toFixed(2)} s, on the ground at ${r.ground.toFixed(2)} s, at (${h.pos.x.toFixed(2)}, ${h.pos.z.toFixed(2)}), killed ${r.killed}`);
    expect(r.killed).toBe(false);
    expect(r.off).toBeGreaterThan(0);
    expect(r.off).toBeLessThanOrEqual(0.5);
    expect(h.pos.z).toBeGreaterThan(0);
  });
  it('an untagged post of the same size is still ground he may stand on (control)', () => {
    const post = { ...trunk(0, 0), tag: undefined } as unknown as Solid;
    delete (post as unknown as Any).tag;
    const { w, h } = onTop([post]);
    for (let i = 0; i < 30; i++) w.step();
    expect(h.pos.y).toBeGreaterThan(1.7);
  });
});

describe('NOTREE + v2: nothing of his starts while he slides off a trunk top (the reviewer\'s case: a queued riposte)', () => {
  it('two deflects on the 1.8 m trunk queue the riposte: its tell starts only once he has real ground under him', () => {
    const { w, h } = onTop([trunk(0, 0)]);
    const any = h as unknown as Any;
    // he is alert, the player squared up in front of him; the riposte is queued (two deflects inside its window)
    any.notice?.(w.ctx(), { ...w.player.pos }, 'group');
    any.flourish = 0;
    any.cooldown = 99;
    // the player stands where he will come down (he slides south off the top), inside the riposte's reach
    Object.assign(w.player.pos, { x: 0, y: 0, z: -2.0 });
    any.yaw = Math.PI;
    any.wantYaw = Math.PI;
    any.shoveUntil = w.sim.time + 1.2;
    let tellAt = -1;
    let groundAt = -1;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (tellAt < 0 && e.enemyId === h.id) tellAt = w.sim.time;
    });
    for (let i = 1; i <= 90; i++) {
      w.step();
      if (groundAt < 0 && any.grounded && !any.topExit && h.pos.y < 0.05) groundAt = w.sim.time;
    }
    console.log(`[notree] queued riposte on a trunk top: tell at ${tellAt.toFixed(3)} s, on real ground at ${groundAt.toFixed(3)} s`);
    expect(groundAt).toBeGreaterThan(0);
    if (tellAt >= 0) expect(tellAt).toBeGreaterThanOrEqual(groundAt - 1e-9);
  });
});
