// THE USER'S RULE AT ITS WORD (the lead's four bars): who stands in a small flame of the sorcerer's is hit or burned, and who is outside every flame is
// not hit, at any height. `drawn` = the disc, and the streak from its beginning to the landing place, as `groundTell` announces them.
import { expect, it } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, distXZ, Rng } from '../../core/math';
import { MARK, placesOf, type Mark } from './mark';
import { Fire, SORCERER } from './spells';
import { arena, at, flat, solid, spawn, type Arena, type Logged } from './testkit';

const HIM = 301;
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const TRIES = Number(env.MARKS_TRIES ?? 60);
const facing = (w: Arena): InputState => scriptedInput([], [], [], Math.atan2(w.sorcerers[0].pos.x - w.player.pos.x, w.sorcerers[0].pos.z - w.player.pos.z));
const flying = (w: Arena) => w.sim.projectiles.map((p) => p.view()).filter((v) => v.kind === 'fireBolt' && !v.stuck);
const discs = (w: Arena): Logged[] => w.events('groundTell', (p) => p.ownerId === HIM && p.kind === 'fireDisc');
const centre = (tell: Logged): Vec3 => tell.p.a as Vec3;
const his = (w: Arena) => new Set(w.events('throw', (p) => p.ownerId === HIM && p.kind === 'fireBolt').map((e) => e.p.projectileId as number));
/** m that `p` lies outside what is drawn of this mark (below 0: inside). */
const outside = (t: Logged | null, p: Vec3): number => {
  if (!t) return Infinity;
  const [a, b] = [centre(t), t.p.b as Vec3 | undefined];
  const disc = distXZ(a, p) - (t.p.radius as number);
  if (!b) return disc;
  // (the streak has square ends: before its beginning there are no flames)
  const l = distXZ(a, b);
  const [ux, uz] = [(a.x - b.x) / l, (a.z - b.z) / l];
  const along = (p.x - b.x) * ux + (p.z - b.z) * uz;
  const [ahead, aside] = [Math.max(-along, along - l), Math.abs((p.x - b.x) * uz - (p.z - b.z) * ux) - (t.p.halfWidth as number)];
  return Math.min(disc, ahead <= 0 && aside <= 0 ? Math.max(ahead, aside) : Math.hypot(Math.max(0, ahead), Math.max(0, aside)));
};

const clear = (tells: Logged[], p: Vec3) => Math.min(...tells.map((t) => outside(t, p)));
/** One fan at a player 8 to 12 m off; as it leaves he is put somewhere outside every mark, and jumps once while it flies. */
function leaps(where: 'anywhere' | 'under the path', run: boolean, tries: number) {
  const r = { n: 0, hits: 0, far: 0, top: 0, highest: 0, flares: 0 };
  const rng = new Rng(77);
  for (let k = 0; r.n < tries && k < tries * 3; k++) {
    const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at(((k % 5) - 2) * 1.5, 0, -8 - (k % 5)), { level: flat(), yaw: 0, maxHp: 500 });
    w.step();
    w.alertAll();
    const s = w.sorcerers[0];
    if (!w.run(20, () => facing(w), () => discs(w).length === 3 && s.stats.casts.fan === 1)) continue;
    const tells = discs(w);
    const mid = centre(tells[0]);
    let q: Vec3 | null = null;
    for (let i = 0; i < 60 && !q; i++) {
      const a = rng.next() * Math.PI * 2;
      const d = 6 * Math.sqrt(rng.next());
      // (under the path: on the line from him to where a bolt comes down, up to 3 m before its streak begins, at most 0.5 m to the side)
      const t = tells[i % 3];
      const [b, c] = [(t.p.b as Vec3 | undefined) ?? centre(t), centre(t)];
      const l = Math.hypot(b.x - s.pos.x, b.z - s.pos.z) || 1;
      const [ux, uz] = [(b.x - s.pos.x) / l, (b.z - s.pos.z) / l];
      const back = 0.86 + rng.next() * 3;
      const aside = rng.next() - 0.5;
      const p = where === 'anywhere' ? { x: mid.x + Math.sin(a) * d, y: 0, z: mid.z + Math.cos(a) * d } : { x: b.x - ux * back + uz * aside, y: 0, z: b.z - uz * back - ux * aside };
      if (clear(tells, p) > 0.251 && c) q = p;
    }
    if (!q) continue;
    Object.assign(w.player.pos, q);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    const way = rng.next() * Math.PI * 2;
    const jumpAt = w.sim.time + rng.next() * 1.1;
    let [jumped, met] = [false, false];
    let off = false;
    const known = his(w);
    w.sim.events.on('projectileImpact', (e) => {
      if (!e.onEntity || !known.has(e.projectileId)) return;
      if (e.harmless) return void r.flares++;
      const far = clear(tells, w.player.pos);
      r.far = Math.max(r.far, far);
      if (far > 0.251) met = true;
      else off = true; // (he has come to a mark: not this row's)
    });
    w.run(2, () => {
      const go = !jumped && w.sim.time >= jumpAt;
      if (go) jumped = true;
      return scriptedInput([...(run ? (['forward'] as Action[]) : []), ...(jumped ? (['jump'] as Action[]) : [])], go ? ['jump'] : [], [], way);
    }, () => ((r.highest = Math.max(r.highest, w.player.pos.y)), (r.top += w.player.pos.y > 0.5 && flying(w).length ? FIXED_DT : 0), flying(w).length === 0));
    if (off) continue;
    r.n++;
    if (met) r.hits++;
  }
  return r;
}
it('who jumps outside every mark while a fan is in the air is not hit, right under a bolt\'s way too: it goes out on him', { timeout: 300_000 }, () => {
  let flares = 0;
  for (const where of ['anywhere', 'under the path'] as const)
    for (const run of [false, true]) {
      const r = leaps(where, run, TRIES);
      flares += r.flares;
      console.log(`[jump] ${where}, ${run ? 'at a run' : 'standing'}: hit ${r.hits} of ${r.n}, ${r.flares} bolts went out on him without harm; the farthest a hit lay outside the flames ${r.far.toFixed(2)} m`);
      expect(r.n).toBeGreaterThan(0.6 * TRIES);
      expect(r.top / r.n).toBeGreaterThan(0.2); // (s in the air while bolts fly: he does jump)
      expect(r.hits).toBe(0);
    }
  expect(flares).toBeGreaterThan(0.1 * TRIES); // (and bolts do meet him there)
});

const WALL = (): Level => flat({ solids: [solid(box3(-40, 0, -14, 40, 8, -13))] });
const PLANKS = (): Level => flat({ height: () => -0.25, solids: [solid(box3(-60, -0.25, -60, 60, 0, 60), { material: 'wood' })] });
it('who stands anywhere in a flame, on ground that burns or on planks, is hit by the bolt or burned by the fire that is lit there', { timeout: 300_000 }, () => {
  for (const [floor, level] of [['ground that burns', () => flat()], ['planks', PLANKS], ['a wall behind him', WALL], ['crouching', () => flat()], ['rolling', () => flat()]] as [string, () => Level][]) {
    const r = { n: 0, rim: 0, spared: [] as string[] };
    const rng = new Rng(78);
    for (let k = 0; r.n < 2 * TRIES && k < 12 * TRIES; k++) {
      const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at(((k % 5) - 2) * 1.5, 0, -8 - (k % 5)), { level: level(), yaw: 0, maxHp: 500 });
      w.step();
      w.alertAll();
      const s = w.sorcerers[0];
      if (!w.run(20, () => facing(w), () => s.stats.casts.fan === 1)) continue;
      const t = discs(w)[k % 3];
      if (!t) continue; // (that bolt has no mark)
      const [a, b] = [centre(t), (t.p.b as Vec3 | undefined) ?? centre(t)];
      const l = distXZ(a, b) || 1;
      const [ux, uz] = [(a.x - b.x) / l, (a.z - b.z) / l];
      // by turns anywhere in the streak and anywhere in the disc
      const inDisc = k % 2 === 0 || !t.p.b;
      const [turn, d] = [rng.next() * Math.PI * 2, (t.p.radius as number) * Math.sqrt(rng.next())];
      const [along, off] = inDisc ? [l + Math.cos(turn) * d, Math.sin(turn) * d] : [rng.next() * l, (rng.next() * 2 - 1) * (t.p.halfWidth as number)];
      const q = { x: b.x + ux * along - uz * off, y: a.y, z: b.z + uz * along + ux * off };
      if (level === WALL && q.z < -12.6) continue; // (he does not fit in there)
      q.y = w.sim.physics.groundHeight(q.x, q.z, q.y + 3).y;
      Object.assign(w.player.pos, q);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      let harmed = false;
      w.sim.events.on('hit', (e) => void (e.targetId === w.player.id && e.attackerId === HIM && (harmed = true)));
      const until = t.time + (t.p.dangerStart as number) + 0.55;
      // (crouching or rolling as it comes he may be passed over, or not be touched: a dodge, only printed)
      const rollAt = t.time + (t.p.dangerStart as number) - 0.1 - 0.3 * rng.next();
      let rolled = false;
      w.run(3, () => {
        const yaw = Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z);
        if (floor === 'crouching') return scriptedInput(['sneak'], [], [], yaw);
        if (floor !== 'rolling' || rolled || w.sim.time < rollAt) return facing(w);
        rolled = true;
        return scriptedInput(['left'], ['dodge'], [], yaw);
      }, () => harmed || w.sim.time > until);
      r.n++;
      if (inDisc && d > 0.45) r.rim++;
      if (!harmed) r.spared.push(`${(along - l).toFixed(2)} past the place, ${off.toFixed(2)} aside${inDisc ? ' (disc)' : ''}`);
    }
    console.log(`[in] ${floor}: ${r.n} stood in a flame, ${r.rim} of them in a disc's rim; spared ${r.spared.length}${r.spared.length ? ': ' + r.spared.slice(0, 12).join('; ') : ''}`);
    expect(r.n).toBeGreaterThan(1.8 * TRIES);
    // (the lead's bar: 49 of 50; at the very edge of a streak's beginning a bolt may miss him by a hand)
    if (floor !== 'crouching' && floor !== 'rolling') expect(r.spared.length).toBeLessThanOrEqual(0.02 * r.n);
  }
});

/** One fan thrown by him 0 to 3 m from over the player, who jumps at him up to 0.4 s after it left, or stands; on the ground, or on a block of `floor` m
 *  beside which he hangs. How long had the flames stood when a bolt hit him? */
function under(jumps: boolean, floor: number, tries: number) {
  const r = { n: 0, hits: 0, flares: 0, ages: [] as number[] };
  const rng = new Rng(79);
  for (let k = 0; r.n < tries && k < tries * 3; k++) {
    const level = flat(floor ? { solids: [solid(box3(-3, 0, -14, 3, floor, -7))] } : {});
    const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at((k % 5) - 2, floor, -8 - (k % 5)), { level, yaw: 0, maxHp: 500 });
    w.step();
    w.alertAll();
    const s = w.sorcerers[0];
    const [turn, d] = [rng.next() * Math.PI * 2, 3 * rng.next()];
    // (from 0.12 s before it leaves on: over his head, or beside the block, so that the fan is thrown from there)
    const over = floor ? { x: (rng.chance(0.5) ? 1 : -1) * (3.4 + rng.next()), z: w.player.pos.z } : { x: w.player.pos.x + Math.sin(turn) * d, z: w.player.pos.z + Math.cos(turn) * d };
    if (!w.run(20, () => facing(w), () => {
      const q = s.debug();
      if (q.act === 'charge' && q.spell === 'fan' && q.actT > SORCERER.charge - 0.12) {
        if (floor) Object.assign(w.player.pos, { x: Math.sign(over.x) * 2.5, y: floor });
        Object.assign(s.pos, over);
      }
      return s.stats.casts.fan === 1;
    })) continue;
    const left = discs(w)[0]?.time ?? NaN; // (the step in which the flames appear)
    const jumpAt = left + rng.next() * 0.4;
    let hit = NaN;
    const known = his(w);
    w.sim.events.on('projectileImpact', (e) => {
      if (!e.onEntity || !known.has(e.projectileId)) return;
      if (e.harmless) r.flares++;
      else if (Number.isNaN(hit)) hit = w.sim.time - left;
    });
    let was = false;
    w.run(2, () => {
      const go = jumps && !was && w.sim.time >= jumpAt;
      was ||= go;
      return was ? scriptedInput(['jump'], go ? ['jump'] : [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z)) : facing(w);
    }, () => flying(w).length === 0);
    r.n++;
    if (!Number.isNaN(hit)) r.hits++, r.ages.push(hit);
  }
  r.ages.sort((x, y) => x - y);
  return r;
}
it('nobody is hit before the flames that told him have stood for half a second, in a jump right at him neither; and who stands there is still hit', { timeout: 300_000 }, () => {
  const P = MARK as { stood: number };
  const kept: number = P.stood;
  for (const stood of env.MARKS_TRIES ? [0, 0.5, 0.6, 0.7] : [kept]) {
    P.stood = stood;
    for (const [how, jumps, floor] of [['jumps', true, 0], ['stands', false, 0], ['stands on a block of 1.8 m', false, 1.8]] as [string, boolean, number][]) {
      const r = under(jumps, floor, TRIES);
      console.log(`[early] flames must stand ${stood} s; 0 to 3 m from under him, ${how}: hit ${r.hits} of ${r.n}, the earliest ${r.ages[0]?.toFixed(2)} s after they appeared, one in ten before ${r.ages[Math.floor(r.ages.length / 10)]?.toFixed(2)} s; ${r.flares} bolts went out on him`);
      if (stood !== kept) continue;
      expect(r.n).toBeGreaterThan(0.6 * TRIES);
      expect(r.ages.filter((x) => x < 0.5 - 1e-6)).toEqual([]);
      if (!jumps && !floor) expect(r.hits).toBeGreaterThan(0.9 * r.n);
    }
  }
  P.stood = kept;
});

it('a bolt spent on somebody before it lands: where nothing would burn its mark goes on that very step, where it burns it stays till it is due', () => {
  for (const [floor, level] of [['planks', PLANKS], ['ground that burns', () => flat()]] as [string, () => Level][]) {
    const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at(0, 0, -10), { level: level(), yaw: 0, maxHp: 500 });
    w.step();
    w.alertAll();
    const s = w.sorcerers[0];
    w.run(20, () => facing(w), () => s.stats.casts.fan === 1);
    const all = discs(w);
    expect(all.length).toBeGreaterThan(0);
    const known = [...his(w)];
    // (0.2 s after the throw he is put into the way of the middle bolt, high in the air: it goes out on him, its mark is too young)
    w.run(0.2, () => facing(w));
    const bolt = w.sim.projectiles.find((p) => p.id === known[1])!.view();
    let met = NaN;
    w.sim.events.on('projectileImpact', (e) => void (e.projectileId === known[1] && e.onEntity && (met = w.sim.time)));
    Object.assign(w.player.pos, { x: bolt.pos.x + bolt.vel.x * 0.03, y: bolt.pos.y - 0.9, z: bolt.pos.z + bolt.vel.z * 0.03 });
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    w.run(2, () => facing(w));
    expect(met, floor).not.toBeNaN();
    const tell = all[1];
    const ends = w.log.filter((e) => ['groundTellLit', 'groundTellCancel'].includes(e.type) && e.p.ownerId === HIM && e.p.tellId === tell.p.tellId);
    console.log(`[spent] ${floor}: met him ${(met - tell.time).toFixed(2)} s after the throw; then ${ends.map((e) => `${e.type} at ${(e.time - tell.time).toFixed(2)} s`).join(', ')}, due at ${(tell.p.dangerStart as number).toFixed(2)} s`);
    expect(ends).toHaveLength(1);
    if (floor === 'planks') {
      expect(ends[0].type).toBe('groundTellCancel');
      expect(Math.abs(ends[0].time - met)).toBeLessThan(0.02);
    } else {
      expect(ends[0].type).toBe('groundTellLit');
      expect(Math.abs(ends[0].time - tell.time - (tell.p.dangerStart as number))).toBeLessThan(0.05);
    }
  }
});

it('a leaf that shuts right across the way of a bolt: on the next step only the places before it are left, and its mark goes as it is stopped; one far off changes nothing', () => {
  const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at(0, 0, -10), { level: PLANKS(), yaw: 0, maxHp: 500 });
  w.step();
  w.alertAll();
  w.run(20, () => facing(w), () => w.sorcerers[0].stats.casts.fan === 1);
  const tell = discs(w)[1];
  const [a, b, first] = [centre(tell), tell.p.b as Vec3, tell.p.places as number[]];
  expect(a.z).toBeLessThan(b.z - 1); // (it flies toward -z)
  const told = () => w.events('groundTellPlaces', (p) => p.ownerId === HIM && p.tellId === tell.p.tellId);
  Object.assign(w.player.pos, { x: 40, y: 0, z: 40 });
  w.run(0.2, () => facing(w));
  const far = solid(box3(30, 0, -20, 30.1, 4, -10));
  w.sim.physics.setDynamicSolids([far]);
  w.run(0.05, () => facing(w));
  expect(told()).toHaveLength(0);
  const z = (a.z + b.z) / 2;
  w.sim.physics.setDynamicSolids([far, solid(box3(-4, 0, z - 0.05, 4, 4, z + 0.05))]);
  const shut = w.sim.time;
  w.step(facing(w));
  expect(told()).toHaveLength(1);
  const left = told()[0].p.places as number[];
  const key = (q: number[], i: number) => q.slice(i, i + 3).join();
  const was = new Set(first.map((_, i) => (i % 3 ? '' : key(first, i))));
  console.log(`[leaf] right across the way: ${left.length / 3} of ${first.length / 3} places left`);
  expect(left.length).toBeGreaterThan(0);
  expect(left.length).toBeLessThan(0.8 * first.length);
  for (let i = 0; i < left.length; i += 3) {
    expect(was.has(key(left, i))).toBe(true);
    expect(left[i + 2]).toBeGreaterThan(z - 0.05);
  }
  w.run(1.5, () => facing(w));
  const ends = w.log.filter((e) => ['groundTellLit', 'groundTellCancel'].includes(e.type) && e.p.ownerId === HIM && e.p.tellId === tell.p.tellId);
  expect(ends.map((e) => e.type)).toEqual(['groundTellCancel']);
  expect(ends[0].time - shut).toBeLessThan(tell.p.dangerStart as number);
});

// (Sol's case: 6 of 480 spared on a stair. The streak begins half a body sooner, there on the step below, and the bolt's height was counted from that step)
it('up a stair a place keeps its word too, above all where a streak begins: who stands on it is harmed', { timeout: 300_000 }, () => {
  for (const rise of [0.15, 0.3]) {
    const r = { n: 0, spared: [] as string[] };
    const level = flat({ solids: Array.from({ length: 12 }, (_, k) => solid(box3(-40, 0, k === 11 ? -40 : -7 - k, 40, rise * (k + 1), -6 - k))) });
    const rng = new Rng(80);
    for (let k = 0; r.n < 4 * TRIES && k < 12 * TRIES; k++) {
      const z = -8 - rng.next() * 6;
      const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at((rng.next() - 0.5) * 4, 0, z), { level, yaw: 0, maxHp: 500 });
      w.player.pos.y = w.sim.physics.groundHeight(w.player.pos.x, z, 10).y;
      w.step();
      w.alertAll();
      const s = w.sorcerers[0];
      if (!w.run(20, () => facing(w), () => s.stats.casts.fan === 1)) continue;
      const t = discs(w)[k % 3];
      const q = t?.p.places as number[] | undefined;
      if (!q || !t.p.b) continue;
      const [a, b] = [centre(t), t.p.b as Vec3];
      const l = distXZ(a, b);
      const along = (i: number) => ((q[i] - b.x) * (a.x - b.x) + (q[i + 2] - b.z) * (a.z - b.z)) / l;
      // every other one within the first metre of the streak, the others anywhere
      const of = Array.from({ length: q.length / 3 }, (_, i) => 3 * i).filter((i) => k % 2 === 0 || along(i) < 1);
      const i = of[Math.floor(rng.next() * of.length)];
      if (i === undefined) continue;
      const p = { x: q[i], y: q[i + 1], z: q[i + 2] };
      Object.assign(w.player.pos, p);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      let harmed = false;
      w.sim.events.on('hit', (e) => void (e.targetId === w.player.id && e.attackerId === HIM && (harmed = true)));
      w.run(3, () => facing(w), () => harmed);
      r.n++;
      if (!harmed) {
        const e = w.player.pos;
        let [d, y] = [Infinity, 0];
        for (let j = 0; j < q.length; j += 3) if (Math.abs(q[j + 1] - e.y) < 0.35 && Math.hypot(q[j] - e.x, q[j + 2] - e.z) < d) [d, y] = [Math.hypot(q[j] - e.x, q[j + 2] - e.z), q[j + 1]];
        r.spared.push(`${along(i).toFixed(2)} of ${l.toFixed(2)} m along, ${(1 + (p.z % 1)).toFixed(2)} m before the next step; he ended ${Math.hypot(e.x - p.x, e.z - p.z).toFixed(2)} m from it, ${(e.y - p.y).toFixed(2)} m higher, ${(1 + (e.z % 1)).toFixed(2)} m before the next step, ${d.toFixed(2)} m from the nearest place on his floor (${(y - e.y).toFixed(2)})`);
      }
    }
    console.log(`[stair] steps of ${rise} m: ${r.n} stood at a place, spared ${r.spared.length}${r.spared.length ? ': ' + r.spared.slice(0, 10).join('; ') : ''}`);
    expect.soft(r.n).toBeGreaterThan(3 * TRIES);
    expect.soft(r.spared.length).toBeLessThanOrEqual(0.005 * r.n);
  }
});

// (Sol's two throws, exactly: the bolt stops on the edge of a step, nothing burns there, and the far half of its landing place lies on the tread behind)
it('where a bolt ends on the edge of a step, who stands on any place of its landing is harmed: none is marked on the tread behind, where it never comes', { timeout: 300_000 }, () => {
  const level = flat({ solids: Array.from({ length: 12 }, (_, k) => solid(box3(-40, 0, k === 11 ? -40 : -7 - k, 40, 0.3 * (k + 1), -6 - k))) });
  for (const [x, z, n] of [[-1.0541878817602992, -11.997361846733838, 0], [0.4804707756265998, -10.167082970030606, 1]]) {
    const thrown = () => {
      const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at(x, 0, z), { level, yaw: 0, maxHp: 500 });
      w.player.pos.y = w.sim.physics.groundHeight(x, z, 10).y;
      w.step();
      w.alertAll();
      expect(w.run(20, () => facing(w), () => w.sorcerers[0].stats.casts.fan === 1)).toBe(true);
      const t = discs(w)[n];
      const q = t.p.places as number[];
      const a = centre(t);
      return { w, t, on: Array.from({ length: q.length / 3 }, (_, i) => ({ x: q[3 * i], y: q[3 * i + 1], z: q[3 * i + 2] })).filter((p) => distXZ(p, a) <= (t.p.radius as number)) };
    };
    const first = thrown();
    expect(first.t.p.burns).toBe(false);
    let [stood, pushed] = [0, 0];
    const spared: string[] = [];
    for (let i = 0; i < first.on.length; i++) {
      const { w, on } = thrown();
      const p = on[i];
      Object.assign(w.player.pos, p);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      let harmed = false;
      let moved = 0;
      w.sim.events.on('hit', (e) => void (e.targetId === w.player.id && e.attackerId === HIM && (harmed = true)));
      w.run(2, () => facing(w), () => (harmed ? true : ((moved = Math.max(moved, distXZ(w.player.pos, p))), false)));
      // (where he cannot stand, against the next step, the step pushes him off it)
      if (moved > 0.05) pushed++;
      else if (harmed) stood++;
      else spared.push(`${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`);
    }
    console.log(`[edge] he starts at ${x.toFixed(2)}, ${z.toFixed(2)}, bolt ${n + 1}: ${first.on.length} places in its landing; ${stood} who stood on one were harmed, ${pushed} were pushed off by the step, spared ${spared.length}${spared.length ? ': ' + spared.slice(0, 6).join('; ') : ''}`);
    expect.soft(stood).toBeGreaterThan(5);
    expect.soft(spared).toEqual([]);
  }
});

// (The review's two throws, exactly: his body juts out over the lip he stands on, and the bolt strikes him on its way down to the floor below. A mark that
// asked only about the bolt's low end had no place under him, and it went out on him without harm)
it('who stands on the lip of a step or a deck and is struck on the way down is harmed: a flame stood at his feet', () => {
  const step = [solid(box3(-2, -1, -8, 8, 1.5, 9)), solid(box3(8, -1, -8, 14, 2, 9))];
  const deck = [solid(box3(-8, -1, -8, -2, 4, 3)), solid(box3(-2, -1, -8, 8, 1.5, 9))];
  for (const [name, solids, p, palm, chest, n] of [
    ['a step of 0.5 m', step, at(8.060702950411837, 2, 4.55277114617105), at(0, 4.27767975628376, 0), at(5.847873616181763, 4.067764225974679, -4.346989217603153), 0],
    ['a deck 2.5 m up', deck, at(-2.021691834232877, 4, -2.7174930569497877), at(0, 4.095876578241587, 0), at(4.1829113850824795, -0.7846956480294465, -0.5450708446938413), 2],
  ] as const) {
    const w = arena([], p, { level: flat({ height: () => -1, solids: [...solids] }) });
    for (let i = 0; i < 3; i++) w.step();
    const fire = new Fire(301);
    const bolt = fire.castFan(w.ctx(), palm, chest, at(0, 0, 0), 0, { shuriken: w.kit.shuriken }, 0, palm)[n];
    const q = w.events('groundTell')[n].p.places as number[];
    let near = Infinity;
    for (let i = 0; i < q.length; i += 3) if (Math.abs(q[i + 1] - p.y) < MARK.storey) near = Math.min(near, Math.hypot(q[i] - p.x, q[i + 2] - p.z));
    for (let i = 0; bolt.alive() && i < 130; i++) {
      fire.update(w.ctx());
      w.step();
    }
    const hits = w.events('hit', (e) => e.targetId === w.player.id && e.attackerId === 301).length;
    console.log(`[lip] ${name}: struck by bolt ${n + 1}, harmed ${hits} times; the nearest place on his floor ${near.toFixed(2)} m from his feet`);
    expect.soft(hits).toBe(1);
    expect.soft(near).toBeLessThanOrEqual(MARK.beside);
  }
});

// (He hangs right over the player's head and throws straight down: the bolt covers no ground at all, and its mark was lost for that)
it('a bolt that falls straight down, or nearly so, marks every place of its landing', () => {
  const world = arena([spawn(HIM, at(0, 0, 40), Math.PI)], at(0, 0, 50), { level: flat(), yaw: 0 }).sim.physics;
  const a = at(3, 0, -2);
  const m: Mark = { a, radius: 0.6, burns: false, since: 0, places: [] };
  const all = placesOf(world, m);
  expect(all.length / 3).toBeGreaterThan(30);
  for (const lean of [0, 1e-9, 1e-7, 1e-5, 0.001, 0.05, 0.2, 0.5]) for (const turn of [0, 0.7, 2, 4]) {
    const path = Array.from({ length: 12 }, (_, i) => ({ x: a.x + Math.cos(turn) * lean * (1 - i / 11), y: 2.8 * (1 - i / 11), z: a.z + Math.sin(turn) * lean * (1 - i / 11) }));
    expect(placesOf(world, { ...m, path }), `lean ${lean}, turn ${turn}`).toEqual(all);
  }
});

it('the places of a mark are the same whether every river of the level is asked or only those near it', () => {
  const bend = (): Level => flat({
    height: (x, z) => (Math.abs(z - 6 * Math.sin(x / 9)) < 4 ? -0.9 : 0),
    extra: { rivers: [0, 60, -60].map((dz) => ({ points: Array.from({ length: 21 }, (_, i) => ({ x: -100 + i * 10, y: dz + 6 * Math.sin((-100 + i * 10) / 9) })), widths: Array.from({ length: 21 }, (_, i) => 6 + (i % 3)), surfaceY: Array.from({ length: 21 }, () => -0.25), flow: 0 })) as never },
  });
  const world = arena([spawn(HIM, at(0, 0, 40), Math.PI)], at(0, 0, 50), { level: bend(), yaw: 0 }).sim.physics;
  const rng = new Rng(81);
  let [wet, dry] = [0, 0];
  for (let k = 0; k < 300; k++) {
    const [x, z, turn, l] = [(rng.next() - 0.5) * 120, (rng.next() - 0.5) * 40, rng.next() * Math.PI * 2, 1 + 3 * rng.next()];
    const stand = (u: number, v: number): Vec3 => ({ x: u, y: Math.max(world.groundHeight(u, v, 50).y, world.waterAt(u, v)?.surfaceY ?? -Infinity), z: v });
    const m: Mark = { a: stand(x, z), radius: k % 2 ? 0.6 : 0.75, b: stand(x + Math.cos(turn) * l, z + Math.sin(turn) * l), halfWidth: 0.6, since: 0, places: [] };
    const near = placesOf(world, m);
    expect(near).toEqual(placesOf(world, m, true));
    for (let i = 1; i < near.length; i += 3) if (near[i] < -0.1) wet++; else dry++;
  }
  expect(wet).toBeGreaterThan(500);
  expect(dry).toBeGreaterThan(500);
});

/** One fan from `d` m at a player who runs straight at him, with the rule or with every bolt harming whoever it meets; `gone`: he is taken out of the way,
 *  and the bolts fly on to the ground; `place`: he is put on one of the published places, and stands. */
function fromAfar(d: number, k: number, o: { rule: boolean; gone?: boolean; place?: boolean }) {
  const w = arena([spawn(HIM, at(0, 0, 30), Math.PI)], at((k % 5) - 2, 0, 20), { level: flat(), yaw: 0, maxHp: 500 });
  w.step();
  w.alertAll();
  const s = w.sorcerers[0];
  const runs = () => scriptedInput(['forward'], [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z));
  if (!w.run(20, () => facing(w), () => s.debug().act === 'charge' && s.debug().spell === 'fan' && s.debug().actT > SORCERER.charge - 0.3)) return null;
  const up = s.pos.y;
  if (!w.run(0.6, runs, () => {
    if (s.stats.casts.fan) return true;
    const a = Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z);
    Object.assign(s.pos, { x: w.player.pos.x + Math.sin(a) * d, y: up, z: w.player.pos.z + Math.cos(a) * d });
    return false;
  })) return null;
  const known = his(w);
  if (!o.rule) for (const p of w.sim.projectiles) if (known.has(p.id)) (p as unknown as { spec: { harms?: unknown } }).spec.harms = undefined;
  if (o.gone) Object.assign(w.player.pos, { x: 60, y: 0, z: -40 });
  let stood: Vec3 | null = null;
  if (o.place) {
    const q = discs(w)[k % 3]?.p.places as number[] | undefined;
    if (!q) return null;
    const i = 3 * Math.floor(((k * 0.61803) % 1) * (q.length / 3));
    Object.assign(w.player.pos, { x: q[i], y: q[i + 1], z: q[i + 2] });
    stood = { x: q[i], y: q[i + 1], z: q[i + 2] };
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  }
  const r = { hit: false, out: 0, low: 0, streak: 0, at: '' };
  // (stood at a place that takes fire he may be burned there instead)
  if (o.place) w.sim.events.on('hit', (e) => void (e.targetId === w.player.id && e.attackerId === HIM && (r.hit = true)));
  w.sim.events.on('projectileImpact', (e) => void (e.onEntity && known.has(e.projectileId) && (e.harmless ? r.out++ : (r.hit = true))));
  const from = new Map<number, Vec3>();
  const last = new Map<number, Vec3>();
  w.run(o.place ? 3.2 : 3, o.gone || o.place ? () => facing(w) : runs, () => {
    for (const v of flying(w)) {
      if (v.pos.y <= MARK.reach && !from.has(v.id)) from.set(v.id, { ...v.pos });
      last.set(v.id, { ...v.pos });
    }
    return o.place ? r.hit : flying(w).length === 0;
  });
  for (const [id, p] of from) r.low = Math.max(r.low, distXZ(p, last.get(id)!));
  if (stood && !r.hit) {
    const [a, b] = [centre(discs(w)[k % 3]), discs(w)[k % 3].p.b as Vec3 | undefined];
    const l = b ? distXZ(a, b) : 1;
    r.at = `bolt ${(k % 3) + 1}, ${distXZ(a, stood).toFixed(2)} m from its landing${b ? `, ${(((stood.x - b.x) * (a.x - b.x) + (stood.z - b.z) * (a.z - b.z)) / l).toFixed(2)} of ${l.toFixed(2)} m along, ${(((stood.x - b.x) * (a.z - b.z) - (stood.z - b.z) * (a.x - b.x)) / l).toFixed(2)} aside` : ''}`;
  }
  for (const q of discs(w)) if (q.p.b) r.streak = Math.max(r.streak, distXZ(centre(q), q.p.b as Vec3));
  return r;
}
it('from afar as from near: the rule spares nobody who runs straight at him or stands at a place, and the streak is as long as the stretch on which a bolt flies low', { timeout: 300_000 }, () => {
  const tries = Math.max(12, Math.round(TRIES / 3));
  for (const d of [8, 12, 20, 40, 60]) {
    const hits = [true, false].map((rule) => Array.from({ length: tries }, (_, k) => fromAfar(d, k, { rule })).filter((q) => q !== null));
    const stood = Array.from({ length: 3 * tries }, (_, k) => fromAfar(d, k, { rule: true, place: true })).filter((q) => q !== null);
    const harmed = stood.filter((q) => q.hit).length;
    const flown = [0, 1, 2].map((k) => fromAfar(d, k, { rule: true, gone: true })).filter((q) => q !== null);
    const [low, streak] = [Math.max(...flown.map((q) => q.low)), Math.max(...flown.map((q) => q.streak))];
    const n = hits.map((q) => q.filter((v) => v.hit).length);
    console.log(`[afar] ${d} m, runs straight at him: hit by ${n[0]} of ${hits[0].length} fans with the rule, ${n[1]} of ${hits[1].length} without; ${hits[0].reduce((x, q) => x + q.out, 0)} bolts went out on him; stands at a place of the marks: harmed ${harmed} of ${stood.length}${harmed < stood.length ? ` (not: ${stood.filter((q) => !q.hit).slice(0, 5).map((q) => q.at).join('; ')})` : ''}; a bolt flies low for ${low.toFixed(1)} m at most, the longest streak ${streak.toFixed(1)} m`);
    expect.soft(hits[0].length).toBeGreaterThan(0.8 * tries);
    expect.soft(n[0] / hits[0].length).toBeGreaterThanOrEqual(n[1] / hits[1].length - 0.05);
    // (from beyond his ground's reach the fan is not aimed yet at who runs in: there only who stands at a place says anything)
    if (d <= 20) expect.soft(n[1]).toBeGreaterThan(0.8 * tries);
    expect.soft(harmed).toBeGreaterThanOrEqual(0.98 * stood.length); // (the lead's 49 of 50)
    expect.soft(streak).toBeGreaterThanOrEqual(low);
  }
});
