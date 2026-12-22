// THE HUNT's DEAD (HUNT_CORPSE; the Mechanics Lead's ruling): a dead hunt member at rest on the terrain itself for 30 steps
// takes no further update, at any distance; on or over a solid, in water or moving it is updated in full; anything that
// moves it, pushes it or hits it has it updated again on that step. Nothing seen or judged changes: every dead body's whole
// view, every living hunter's trace and every hunt event are identical with activation on and off, and with the hold off.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { HUNT_CORPSE } from './hunt';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const REST0 = HUNT_CORPSE.restTicks;
afterEach(() => void (HUNT_CORPSE.restTicks = REST0));
const ctxOf = (w: B) => w.sim.context(scriptedInput(), FIXED_DT);
const kill = (w: B, h: B, knockback = 6) => deliverHit(ctxOf(w), h, makeHit(w.player, h, { kind: 'swipe' as never, damage: 999, knockback }));
/** counts each hunter's update calls */
function countUpdates(H: B[]): Map<number, number> {
  const n = new Map<number, number>();
  for (const h of H) {
    n.set(h.id, 0);
    const u = h.update.bind(h);
    h.update = (c: B) => {
      n.set(h.id, n.get(h.id)! + 1);
      u(c);
    };
  }
  return n;
}

/** the real player runs and sprints among the scatter, killing the nearest hunter he may hit every 20 steps, 25 times */
function fight(activation: boolean) {
  const f = huntField();
  const w = huntWorldReal(f.level, at(6, 0, -60), 0, { activation }) as B;
  const p = w.player;
  p.health.hp = p.health.max = 1e6;
  const H = w.hunters as B[];
  const updates = countUpdates(H);
  const events: string[] = [], frames: string[] = [];
  let step = 0, kills = 0;
  for (const t of ['hunt', 'huntTruce', 'ambush', 'enemyTelegraph', 'teleport', 'swipe']) w.sim.events.on(t as never, (e: B) => events.push(`${step} ${t} ${JSON.stringify(e)}`));
  const N = 1500;
  let lastKill = -1;
  let updatedAtEnd = 0, living = 0, deadUpdatedAtEnd = 0;
  for (step = 0; step < N; step++) {
    if (step > 10 && step % 20 === 0 && kills < 25) {
      const near = H.filter((h) => h.alive() && !h.isDead()).sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z));
      for (const h of near) if (kill(w, h).killed) {
        kills++;
        lastKill = step;
        break;
      }
    }
    const before = new Map(updates);
    w.step(scriptedInput(step % 240 < 160 ? ['forward', 'sprint'] : ['forward'], [], [], Math.sin(step / 90) * 2.4));
    frames.push(`${traceOf(H.filter((h) => !h.isDead()))}#${H.filter((h) => h.isDead()).map((h) => JSON.stringify(h.view())).join('')}`);
    if (step === N - 1) {
      living = H.filter((h) => !h.isDead()).length;
      for (const h of H) if (updates.get(h.id)! > before.get(h.id)!) {
        updatedAtEnd++;
        if (h.isDead()) deadUpdatedAtEnd++;
      }
    }
  }
  return { frames, events, kills, lastKill, updatedAtEnd, deadUpdatedAtEnd, living };
}
const firstDiff = (a: string[], b: string[]) => a.findIndex((x, i) => x !== b[i]);

describe("the hunt's dead at rest on the terrain are not updated", () => {
  it('a 25-kill fight: views, poses and hunt events identical on every step with activation on and off, and with the hold off; afterwards no dead hunter is updated', () => {
    const on = fight(true), off = fight(false);
    HUNT_CORPSE.restTicks = Infinity;
    const noHold = fight(true);
    console.log(`[corpse] kills ${on.kills} (last at step ${on.lastKill}) · updated on the last step: ${on.updatedAtEnd} (${on.deadUpdatedAtEnd} dead) with the hold, ${noHold.updatedAtEnd} (${noHold.deadUpdatedAtEnd} dead) without · living ${on.living} · first differing step: on/off ${firstDiff(on.frames, off.frames)}, hold/no hold ${firstDiff(on.frames, noHold.frames)} · ${on.events.length} hunt events`);
    expect(on.kills).toBe(25);
    expect(firstDiff(on.frames, off.frames)).toBe(-1);
    expect(firstDiff(on.frames, noHold.frames)).toBe(-1);
    expect(on.events).toEqual(off.events);
    expect(on.events).toEqual(noHold.events);
    expect(noHold.deadUpdatedAtEnd).toBe(25);
    expect(on.deadUpdatedAtEnd).toBe(0);
    expect(on.updatedAtEnd).toBeLessThanOrEqual(on.living);
  }, 600_000);

  it('held 30 steps after it comes to rest, right beside him; a push has it updated on that very step, then it is held again; a (refused) hit has it updated on that step', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 60), at(60, 0, -60)] });
    const w = huntWorldReal(f.level, at(0, 0, 57), 0, { activation: true }) as B;
    w.player.health.hp = w.player.health.max = 1e6;
    const h = w.hunters[0];
    const n = countUpdates(w.hunters);
    w.step(scriptedInput());
    expect(kill(w, h).killed).toBe(true);
    const updated = () => {
      const b = n.get(h.id)!;
      w.step(scriptedInput());
      return n.get(h.id)! > b;
    };
    let steps = 0;
    while (updated() && steps < 600) steps++;
    expect(steps).toBeLessThan(300);
    for (let k = 0; k < 60; k++) expect(updated()).toBe(false);
    const x = h.pos.x;
    h.vel.x = 3;
    expect(updated()).toBe(true);
    expect(h.pos.x).toBeGreaterThan(x);
    let again = 0;
    while (updated() && again < 600) again++;
    console.log(`[corpse push] held ${steps} steps after its death; pushed ${(h.pos.x - x).toFixed(2)} m; held again after ${again}`);
    expect(again).toBeGreaterThanOrEqual(29);
    expect(again).toBeLessThan(300);
    expect(kill(w, h).applied).toBe(false);
    expect(updated()).toBe(true);
    h.pos.z += 0.5; // (a displacement)
    expect(updated()).toBe(true);
  }, 120_000);

  it('on a solid, over the edge of one, or in water: updated in full as before', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(20, 1, 0), at(40, 0, 0), at(-20, 0, 0), at(-40, 0, 0)] });
    f.level.solids.push({ id: 9201, box: box3(18, 0, -2, 22, 1, 2), material: 'stone' } as never); // the first lies on it
    f.level.solids.push({ id: 9202, box: box3(40.3, 0, -1, 41, 0.1, 1), material: 'stone' } as never); // the second is laid over this kerb's edge, below
    f.level.rivers.push({ points: [{ x: -20, y: -8 }, { x: -20, y: 8 }], widths: [6, 6], surfaceY: [0.4, 0.4], flow: 0 } as never); // the third lies in shallow water
    const w = huntWorldReal(f.level, at(0, 0, 60), 0, { activation: true }) as B;
    const n = countUpdates(w.hunters);
    w.step(scriptedInput());
    for (const h of w.hunters) expect(kill(w, h, 0).killed).toBe(true);
    for (let k = 0; k < 100; k++) w.step(scriptedInput());
    Object.assign(w.hunters[1].pos, { x: 40.1, y: 0.101, z: 0 }); // (physics pushes a body clear of a kerb it overlaps: laid ON its edge instead, one side of the footprint over it, the rest over open ground)
    for (let k = 0; k < 300; k++) w.step(scriptedInput());
    const b = new Map(n);
    for (let k = 0; k < 10; k++) w.step(scriptedInput());
    const kerb = w.hunters[1].pos;
    console.log(`[corpse kerb] the second body lies at x ${kerb.x.toFixed(4)}, y ${kerb.y.toFixed(4)}: its footprint reaches x ${(kerb.x + 0.35).toFixed(4)}, the kerb (top 0.1) starts at 40.3`);
    expect(kerb.x + 0.35).toBeGreaterThan(40.3);
    const per = w.hunters.map((h: B) => n.get(h.id)! - b.get(h.id)!);
    console.log(`[corpse solid] updates in 10 steps, 5 s after death: on a box ${per[0]}, over a kerb ${per[1]}, in water ${per[2]}, on bare terrain ${per[3]}`);
    expect(per).toEqual([10, 10, 10, 0]);
  }, 120_000);
});
