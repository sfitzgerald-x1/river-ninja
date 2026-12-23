// THE HEAVY SAMURAI DOES NOT WALK INTO DEEP WATER (the Mechanics Lead's ruling; heavy.ts WADE / tooDeep / supported / holdPointOk and his
// Steering's `tooDeep`): water more than 0.9 m over where his feet would stand is a wall to his walk, his lunge, the step into a sweep or a
// cleave and his way home; a bridge over it is dry; one who stands in it already walks out. The real player and the real heavy in small levels.
// The CONTROL beside every "never" is the same run on the same bed with `rivers: []`: there he must go in, or the row tests nothing.
//
// Two depths are read, both against the surface the river has (or would have, in a control):
//   feet — the surface over his feet (the Lead's words). On a bank his box rests on its uphill corners, so this reads less than the bed's.
//   bed  — the surface over the ground under his centre: how far in he has gone. On a steep bank only this shows a short step.
import { describe, expect, it } from 'vitest';
import type { InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { aimed } from './bots';
import type { HeavyActor, HeavyAttack } from './heavy';
import { alertOn, at, flatLevel, setupReal, solid, spawn } from './testkit';

const SURFACE = -0.1;
/** m: the Lead's 0.9 and a tenth for the step he is in (written out, not read from WADE: the row holds the number too). */
const LIMIT = 0.9 + 0.1;
const LEASH = 14;

/** A bed along x from -long to +long: flat at the bottom, up over `run` m to dry ground at `half` m from its middle line. */
interface Bed {
  long: number;
  half: number;
  run: number;
  depth: number; // of the water in its middle
  cell: number; // of the terrain grid
}
const RIVER: Bed = { long: 50, half: 6, run: 4, depth: 1.5, cell: 1 }; // 12 m wide, a bank of 22 degrees
const SHALLOW: Bed = { ...RIVER, depth: 0.6 };
// The narrow one: 45 degree banks, the water 3.4 m across, deeper than 0.9 m over its middle 1.6 m. (He begins a thrust only if his blade
// reaches the player from the last place he may stand: 2.65 m and the player's 0.35. No wider deep part leaves him a thrust to begin.)
const CHANNEL: Bed = { long: 50, half: 1.8, run: 1.5, depth: 1.4, cell: 0.25 };
const POND: Bed = { long: 1, half: 4, run: 3, depth: 1.5, cell: 0.5 };

/** m from the bed's middle line. */
const offLine = (b: Bed, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x) - b.long), z);
function levelOf(b: Bed, wet: boolean, solids: Solid[] = []): Level {
  const n = Math.round(120 / b.cell) + 1;
  return {
    ...flatLevel(solids),
    terrain: terrainFromFn(-60, -60, b.cell, n, n, (x, z) => (SURFACE - b.depth) * Math.min(1, Math.max(0, (b.half - offLine(b, x, z)) / b.run))),
    rivers: wet ? [{ points: [{ x: -b.long, y: 0 }, { x: b.long, y: 0 }], widths: [2 * b.half, 2 * b.half], surfaceY: [SURFACE, SURFACE], flow: 0 }] : [],
  };
}

type World = ReturnType<typeof setupReal>;
/** One heavy (his post where he starts), the player at (px, pz), nobody alerted yet. */
function scene(level: Level, id: number, from: Vec3, px: number, pz: number) {
  const yaw = Math.atan2(px - from.x, pz - from.z);
  const w = setupReal([spawn(id, from, yaw)], at(px, 0, pz), level, yaw + Math.PI);
  const h = w.heavies[0];
  w.step();
  return { w, h };
}
/** The player stands at (x, z) whatever hits him, his health full. */
function hold(w: World, x: number, z: number): void {
  const p = w.player as unknown as { pos: Vec3; health: { hp: number; max: number } };
  const ph = w.sim.physics;
  let y = ph.terrainHeight(x, z);
  for (const sx of [-0.35, 0.35]) for (const sz of [-0.35, 0.35]) y = Math.max(y, ph.terrainHeight(x + sx, z + sz));
  p.pos.x = x;
  p.pos.y = y + 0.002;
  p.pos.z = z;
  p.health.hp = p.health.max;
}
const inside = (b: Bed, p: Vec3) => offLine(b, p.x, p.z) <= b.half;
const feetUnder = (b: Bed, h: HeavyActor) => (inside(b, h.pos) ? SURFACE - h.pos.y : 0);
const bedUnder = (w: World, b: Bed, h: HeavyActor) => (inside(b, h.pos) ? SURFACE - w.sim.physics.terrainHeight(h.pos.x, h.pos.z) : 0);
const tells = (w: World, h: HeavyActor, kind?: string) => w.events('enemyTelegraph', (p) => p.enemyId === h.id && (kind === undefined || p.kind === kind));
const f2 = (n: number) => n.toFixed(2);

describe('the heavy and deep water', () => {
  it('1: a player across the river, twelve places along the bank: he comes to the water and stays out of the deep', () => {
    // without the rule (the control): he walks through along the bottom, 1.5 m under
    const run = (wet: boolean, x: number) => {
      const { w, h } = scene(levelOf(RIVER, wet), 710, at(0, 0, -6.5), x, 6.5);
      expect(distXZ(h.pos, w.player.pos), 'the player is inside his leash').toBeLessThanOrEqual(LEASH);
      alertOn(w, h);
      let feet = 0, bed = 0, nearest = -Infinity;
      w.run(20, undefined, () => {
        hold(w, x, 6.5);
        feet = Math.max(feet, feetUnder(RIVER, h));
        bed = Math.max(bed, bedUnder(w, RIVER, h));
        nearest = Math.max(nearest, h.pos.z);
      });
      return { feet, bed, nearest };
    };
    const rows: string[] = [];
    for (let k = 0; k < 12; k++) {
      const x = -5 + (k * 10) / 11;
      const r = run(true, x), c = run(false, x);
      rows.push(`x ${x.toFixed(1)}: ${f2(r.feet)} (bed ${f2(r.bed)}; no river ${f2(c.feet)})`);
      expect(c.feet, `x ${x.toFixed(1)}, control: no river, he goes in`).toBeGreaterThan(1.3);
      expect(r.feet, `x ${x.toFixed(1)}`).toBeLessThanOrEqual(LIMIT);
      expect(r.nearest, `x ${x.toFixed(1)}: he did set out for the player (his post is at z -6.5)`).toBeGreaterThan(-5.5);
    }
    console.log(`[water] 1 across the river, deepest over his feet: ${rows.join(' · ')}`);
  }, 300_000);

  it('2a: the thrust at a player 5 m off across a narrow deep channel: begun, and it ends at the edge', () => {
    // without the rule (the control): the lunge runs down one bank and up the other
    const run = (wet: boolean, k: number) => {
      const { w, h } = scene(levelOf(CHANNEL, wet), 720 + k, at(0, 0, -3.1), 0, 1.9);
      alertOn(w, h);
      let feet = 0, bed = 0, any = 0, reach = -Infinity;
      w.run(8, undefined, () => {
        hold(w, 0, 1.9);
        any = Math.max(any, feetUnder(CHANNEL, h));
        if (h.debug().attack !== 'thrust') return;
        feet = Math.max(feet, feetUnder(CHANNEL, h));
        bed = Math.max(bed, bedUnder(w, CHANNEL, h));
        reach = Math.max(reach, h.pos.z);
      });
      return { feet, bed, any, reach, begun: tells(w, h, 'thrust').length };
    };
    const r = Array.from({ length: 8 }, (_, k) => run(true, k));
    const c = Array.from({ length: 8 }, (_, k) => run(false, k));
    const max = (a: number[]) => Math.max(...a);
    const begun = r.reduce((n, q) => n + q.begun, 0);
    console.log(`[water] 2a thrusts at the channel: ${begun} begun in 8 runs, deepest feet ${f2(max(r.map((q) => q.feet)))} bed ${f2(max(r.map((q) => q.bed)))}, farthest z ${f2(max(r.map((q) => q.reach)))}; no river: ${c.reduce((n, q) => n + q.begun, 0)} begun, feet ${f2(max(c.map((q) => q.feet)))} bed ${f2(max(c.map((q) => q.bed)))}`);
    expect(begun).toBeGreaterThanOrEqual(5);
    expect(max(r.map((q) => q.reach)), 'the lunge did carry him to the bank (he starts at z -3.1)').toBeGreaterThan(-1.5);
    expect(max(c.map((q) => q.bed)), 'control: no river, the thrust carries him in').toBeGreaterThan(1.2);
    for (const [k, q] of r.entries()) {
      expect(q.feet, `run ${k}: feet in a thrust`).toBeLessThanOrEqual(LIMIT);
      expect(q.bed, `run ${k}: bed in a thrust`).toBeLessThanOrEqual(LIMIT);
      expect(q.any, `run ${k}: feet at any time`).toBeLessThanOrEqual(LIMIT);
    }
  }, 120_000);

  it('2b: the step into a sweep and into an overhead cut, begun 0.3 m from the deep: cut short at the edge', () => {
    // without the rule (the control): the whole step, 0.65 m / 0.80 m, down the bank. He stands on the bank already, so his FEET stay
    // under the limit either way (his box rests uphill): the bed under his centre is what tells the two apart
    const run = (wet: boolean, id: HeavyAttack) => {
      const { w, h } = scene(levelOf(CHANNEL, wet), 730, at(0, -0.3, -1.1), 0, 1.9);
      const z0 = h.pos.z;
      expect(h.debugStartAttack(id, w.ctx()), `${id} begins`).toBe(true);
      let feet = 0, bed = 0;
      w.run(1.1, undefined, () => {
        hold(w, 0, 1.9);
        if (h.debug().attack !== id) return;
        feet = Math.max(feet, feetUnder(CHANNEL, h));
        bed = Math.max(bed, bedUnder(w, CHANNEL, h));
      });
      return { feet, bed, step: h.pos.z - z0 };
    };
    for (const id of ['sweep', 'cleave'] as const) {
      const r = run(true, id), c = run(false, id);
      console.log(`[water] 2b ${id}: step ${f2(r.step)} m, feet ${f2(r.feet)} bed ${f2(r.bed)}; no river: step ${f2(c.step)} m, feet ${f2(c.feet)} bed ${f2(c.bed)}`);
      expect(c.bed, `${id}, control: no river, the step goes in`).toBeGreaterThan(1.1);
      expect(r.step, `${id}: he does step`).toBeGreaterThan(0.1);
      expect(r.feet, `${id}: feet`).toBeLessThanOrEqual(LIMIT);
      expect(r.bed, `${id}: bed`).toBeLessThanOrEqual(LIMIT);
    }
  }, 60_000);

  it('2c: pushed on a steep bank, the ground under his centre too deep already and his feet not: he gets no deeper', () => {
    // without "no step may lead deeper": where he stands does not count as footing, so nothing is refused him, and the push carries him to the bottom
    const run = (wet: boolean) => {
      const { w, h } = scene(levelOf(CHANNEL, wet), 735, at(0, 0, -3.1), 0, 1.9);
      Object.assign(h.pos, { x: 0, y: -0.565, z: -0.73 });
      const from = bedUnder(w, CHANNEL, h);
      expect(from, 'the ground under his centre: too deep').toBeGreaterThan(0.9);
      expect(feetUnder(CHANNEL, h), 'his feet: not').toBeLessThan(0.9);
      let bed = 0;
      for (let n = 0; n < 30; n++) {
        Object.assign(h.vel, { x: 0, z: 3 });
        w.step();
        bed = Math.max(bed, bedUnder(w, CHANNEL, h));
      }
      return { from, bed };
    };
    const r = run(true), c = run(false);
    console.log(`[water] 2c pushed on the bank: the ground under his centre from ${f2(r.from)} to ${f2(r.bed)} m; no river: to ${f2(c.bed)}`);
    expect(c.bed, 'control: no river, the push carries him down').toBeGreaterThan(1.2);
    expect(r.bed).toBeLessThanOrEqual(r.from + 0.03);
  }, 60_000);

  it('3: a bridge 3 m wide over the deep river: he crosses it to the player, and thrusts on it', () => {
    // with a rule that asked the river alone, not the height of his feet, he would stop at its end as in row 1
    const { w, h } = scene(levelOf(RIVER, true, [solid(box3(-1.5, -0.3, -6.3, 1.5, 0.1, 6.3), 'wood', 'bridge')]), 740, at(0, 0, -7), 0, 7.5);
    alertOn(w, h);
    let feet = 0, far = -Infinity, lunged = 0;
    w.run(20, undefined, () => {
      hold(w, 0, 7.5);
      feet = Math.max(feet, feetUnder(RIVER, h));
      far = Math.max(far, h.pos.z);
      // (over the part of the river that is too deep for him: 3.5 m either side of its middle)
      if (h.debug().attack === 'thrust' && Math.abs(h.pos.z) < 3.5) lunged = Math.max(lunged, h.debug().lunged);
    });
    const over = tells(w, h, 'thrust').filter((e) => Math.abs((e.p.pos as Vec3).z) < 3.5).length;
    console.log(`[water] 3 the bridge: he came to z ${f2(far)} (the player at 7.5), ${over} thrusts begun over the deep, ${f2(lunged)} m lunged there, deepest feet ${f2(feet)}`);
    expect(far, 'past the deep part').toBeGreaterThan(4);
    expect(over, 'a thrust begun on the bridge').toBeGreaterThan(0);
    expect(lunged, 'and run on it').toBeGreaterThan(1);
    expect(feet, 'on the bridge, not under it').toBeLessThanOrEqual(0);
  }, 60_000);

  it('4: water 0.6 m deep: he walks through it to the player as fast as over the same ground dry', () => {
    // with a rule that took any water for a wall he would never come
    const run = (wet: boolean) => {
      const { w, h } = scene(levelOf(SHALLOW, wet), 750, at(0, 0, -6.5), 0, 6.5);
      alertOn(w, h);
      const t0 = w.sim.time;
      let t = Infinity, feet = 0;
      w.run(20, undefined, () => {
        hold(w, 0, 6.5);
        feet = Math.max(feet, feetUnder(SHALLOW, h));
        if (t === Infinity && distXZ(h.pos, w.player.pos) <= 3) t = w.sim.time - t0;
      });
      return { t, feet };
    };
    const r = run(true), c = run(false);
    console.log(`[water] 4 shallow water: within 3 m of the player after ${f2(r.t)} s, dry ${f2(c.t)} s; deepest feet ${f2(r.feet)}`);
    expect(c.t, 'dry: he arrives').toBeLessThan(20);
    expect(r.feet, 'he was in the water').toBeGreaterThan(0.4);
    expect(Math.abs(r.t - c.t)).toBeLessThanOrEqual(0.1 * c.t);
  }, 60_000);

  it('5: put into the middle of the deep river, he is out within 12 s on the side of the player, and fights on', () => {
    // without "one who is in it already may walk out" every step would be refused and he would stand there for good
    const rows: string[] = [];
    for (const side of [1, -1])
      for (const x of [-3, 0, 4]) {
        const { w, h } = scene(levelOf(RIVER, true), 760, at(0, 0, -7), 0, 7.5 * side);
        alertOn(w, h);
        hold(w, 0, 7.5 * side);
        Object.assign(h.pos, { x, y: SURFACE - RIVER.depth + 0.01, z: 0.3 });
        expect(feetUnder(RIVER, h), 'he starts in the deep').toBeGreaterThan(1.4);
        const t0 = w.sim.time;
        let out = Infinity, again = 0;
        w.run(24, undefined, () => {
          hold(w, 0, 7.5 * side);
          const d = feetUnder(RIVER, h);
          if (out === Infinity && d <= 0.3) out = w.sim.time - t0;
          if (out < Infinity) again = Math.max(again, d);
        });
        const after = tells(w, h).filter((e) => e.time - t0 > out).length;
        rows.push(`x ${x} to z ${7.5 * side}: ${f2(out)} s, then ${after} attacks`);
        expect(out, `from x ${x} to z ${7.5 * side}`).toBeLessThanOrEqual(12);
        expect(after, `from x ${x} to z ${7.5 * side}: he fights on`).toBeGreaterThan(0);
        expect(again, `from x ${x} to z ${7.5 * side}: not in again`).toBeLessThanOrEqual(LIMIT);
      }
    console.log(`[water] 5 out of the deep: ${rows.join(' · ')}`);
  }, 120_000);

  it('6: led round a pond to the edge of his leash and left there: home in 40 s or on the bank, never in the pond', () => {
    // without the rule (the control): the straight way home, through the middle of the pond
    const POST = at(0, 0, -7);
    const ROUTE = [[3, -6.5], [7, -4], [7.5, 2], [5.5, 6], [0, 7]];
    const legs = ROUTE.slice(1).map((q, i) => Math.hypot(q[0] - ROUTE[i][0], q[1] - ROUTE[i][1]));
    const total = legs.reduce((a, b) => a + b, 0);
    const along = (s: number): number[] => {
      for (let i = 0; i < legs.length; i++) {
        if (s <= legs[i]) return [0, 1].map((k) => ROUTE[i][k] + ((ROUTE[i + 1][k] - ROUTE[i][k]) * s) / legs[i]);
        s -= legs[i];
      }
      return ROUTE[ROUTE.length - 1];
    };
    const run = (wet: boolean) => {
      const { w, h } = scene(levelOf(POND, wet), 770, POST, ROUTE[0][0], ROUTE[0][1]);
      alertOn(w, h);
      let s = 0, led = false, ledFeet = 0;
      for (let n = 0; n < 60 / FIXED_DT && !led; n++) {
        const [x, z] = along(s);
        hold(w, x, z);
        w.step();
        // (4.5 m ahead of him, waiting whenever he stops to strike)
        if (distXZ(h.pos, w.player.pos) < 4.5) s = Math.min(total, s + 5 * FIXED_DT);
        ledFeet = Math.max(ledFeet, feetUnder(POND, h));
        led = s >= total && h.pos.z > 4 && Math.abs(h.pos.x) < 4;
      }
      const t0 = w.sim.time;
      let home = Infinity, feet = 0, bed = 0;
      w.run(40, undefined, () => {
        hold(w, 50, 50);
        feet = Math.max(feet, feetUnder(POND, h));
        bed = Math.max(bed, bedUnder(w, POND, h));
        if (home === Infinity && distXZ(h.pos, POST) < 1) home = w.sim.time - t0;
      });
      return { led, ledFeet, home, feet, bed, end: { ...h.pos }, endFeet: feetUnder(POND, h) };
    };
    const r = run(true), c = run(false);
    const onBank = r.endFeet <= LIMIT && offLine(POND, r.end.x, r.end.z) < POND.half + 2;
    console.log(`[water] 6 the pond: ${r.home < Infinity ? `home in ${f2(r.home)} s` : `${onBank ? 'he stands on the bank' : 'LOST'} at (${f2(r.end.x)}, ${f2(r.end.z)})`}, deepest feet ${f2(r.feet)} bed ${f2(r.bed)} (led there ${f2(r.ledFeet)}); no river: ${f2(c.home)} s, feet ${f2(c.feet)}`);
    expect(r.led, 'he was led to the far side').toBe(true);
    expect(c.led, 'control: he was led to the far side').toBe(true);
    expect(c.feet, 'control: no river, he goes home through it').toBeGreaterThan(1.2);
    expect(Math.max(r.ledFeet, r.feet)).toBeLessThanOrEqual(LIMIT);
    expect(r.home <= 40 || onBank, 'home, or on the bank').toBe(true);
  }, 120_000);

  it('7: a minute of shurikens from across the river: his front turns them, he loses at most 3 of his 180', () => {
    // the control (no river): he does not stand for it, he comes over to the player
    const run = (wet: boolean, secs: number) => {
      const { w, h } = scene(levelOf(RIVER, wet), 780, at(0, 0, -6.5), 0, 6.5);
      alertOn(w, h);
      let near = Infinity, walked = 0, faced = 0, n = 0, feet = 0;
      let last = { ...h.pos };
      // (the button every step: the kit throws when its cooldown and the hand allow)
      w.run(secs, () => aimed(w.player, h, [], ['throw']), () => {
        hold(w, 0, 6.5);
        n++;
        near = Math.min(near, distXZ(h.pos, w.player.pos));
        walked += distXZ(h.pos, last);
        last = { ...h.pos };
        if (h.inFront(w.player.pos)) faced++;
        feet = Math.max(feet, feetUnder(RIVER, h));
      });
      const mine = (p: Record<string, unknown>) => p.attackerId === w.player.id && p.targetId === h.id;
      return { lost: h.maxHp() - h.hp(), near, walked, faced: faced / n, feet, thrown: w.events('throw', (p) => p.ownerId === w.player.id).length, turned: w.events('deflect', mine).length, hits: w.events('hit', mine).length, aware: h.awareness(), begun: tells(w, h).length };
    };
    const r = run(true, 60), c = run(false, 15);
    console.log(`[water] 7 a minute of throwing: ${r.thrown} thrown, ${r.turned} turned, ${r.hits} hit, ${r.lost.toFixed(1)} of 180 lost; he walked ${r.walked.toFixed(1)} m, faced the player ${(100 * r.faced).toFixed(0)} % of it, came to ${f2(r.near)} m, began ${r.begun} attacks, ends ${r.aware}; no river: he came to ${f2(c.near)} m`);
    expect(r.thrown, 'the kit threw').toBeGreaterThan(20);
    expect(r.turned + r.hits, 'and they reached him').toBeGreaterThan(10);
    expect(c.near, 'control: no river, he comes over').toBeLessThan(3);
    expect(r.near, 'the river is between them the whole minute').toBeGreaterThan(7);
    expect(r.feet).toBeLessThanOrEqual(LIMIT);
    expect(r.lost).toBeLessThanOrEqual(3);
  }, 120_000);

  it('8: no river, no change: a minute of the fight on flat ground, step by step the same with no river and with one 200 m away', () => {
    // a rule that touched his rng, his steering or his footing away from water would part the two; the control parts them by 1 cm
    const far: Level = { ...flatLevel(), rivers: [{ points: [{ x: 200, y: -50 }, { x: 200, y: 50 }], widths: [12, 12], surfaceY: [SURFACE, SURFACE], flow: 0 }] };
    const fight = (level: Level, px = 0) => {
      const { w, h } = scene(level, 790, at(0, 0, 5), px, 0);
      alertOn(w, h);
      const p = w.player as unknown as { health: { hp: number; max: number } };
      let n = 0, seen = 0;
      const steps: string[] = [];
      // he walks in, rolls aside from every tell and cuts when the heavy recovers (and now and then into his guard)
      const play = (): InputState => {
        n++;
        const d = h.debug();
        if (d.action === 'windup' && d.actionT > 0.4 && n % 6 === 0) return aimed(w.player, h, [n % 4 ? 'right' : 'left'], ['dodge']);
        if (distXZ(w.player.pos, h.pos) > 1.9) return aimed(w.player, h, ['forward']);
        return aimed(w.player, h, [], n % (d.action === 'recover' ? 9 : 50) === 0 ? ['attack'] : []);
      };
      w.run(60, play, () => {
        // (both kept alive for the whole minute, by the same rule in every run)
        if (p.health.hp <= 2) p.health.hp = p.health.max;
        if (h.health.hp <= 60) h.health.hp = h.health.max;
        const a = w.player.pos, b = h.pos, d = h.debug();
        steps.push(JSON.stringify([a.x, a.y, a.z, w.player.view().yaw, p.health.hp, b.x, b.y, b.z, h.yaw, h.hp(), h.poise, d.action, d.attack, w.log.slice(seen).map((e) => [e.type, e.p])]));
        seen = w.log.length;
      });
      const by = (from: number, to: number) => w.events('hit', (e) => e.attackerId === from && e.targetId === to).length;
      return { steps, tells: tells(w, h).length, dealt: by(w.player.id, h.id), taken: by(h.id, w.player.id) };
    };
    const parts = (a: string[], b: string[]) => a.findIndex((s, i) => s !== b[i]);
    const none = fight(flatLevel()), away = fight(far), moved = fight(flatLevel(), 0.01);
    console.log(`[water] 8 no river, no change: ${none.steps.length} steps, ${none.tells} attacks begun, ${none.dealt} hits on him, ${none.taken} on the player; first difference with a river 200 m off: ${parts(none.steps, away.steps)}, with the player 1 cm aside: ${parts(none.steps, moved.steps)}`);
    expect(none.tells, 'it was a fight').toBeGreaterThanOrEqual(8);
    expect(none.dealt, 'he was hit').toBeGreaterThan(0);
    expect(parts(none.steps, moved.steps), 'control: the fingerprint sees 1 cm').toBeGreaterThanOrEqual(0);
    expect(away.steps.length).toBe(none.steps.length);
    expect(parts(none.steps, away.steps), 'the first step that differs (-1: none)').toBe(-1);
  }, 120_000);
});
