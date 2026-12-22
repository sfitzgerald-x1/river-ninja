// THE BROKEN TORII IS SOLID WHERE IT IS DRAWN (`breakTorii`; the final review's find: air was solid over the snapped west post, and the
// crossbeam and the cap could be passed through). Seeds 1–3: the solids against the drawing itself; what is built before it keeps its ids; nobody comes to
// rest on it, let fall on it from 1.2 m (the shared drop test); nobody gets up by it; and on the floor
// the reds' fight goes step for step as without it, and the whites may arrive at exactly the same places. (WHICH of those they take can
// differ: their search looks at every top up to 6 m over the floor, so the crossbeam's, never allowed, costs it one more random draw.)
import { describe, expect, it } from 'vitest';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import type { Actor, EnemySpawn, Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { box3, Rng } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { createPlayer, type Player } from '../../../mechanics/player';
import { inp } from '../../../mechanics/player/testkit';
import { searchAppearPoint } from '../../../mechanics/phantom/appear';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { forecourt } from '../../../render/world/forecourt';
import { buildJourney } from '../../ascent/journey';
import { capDrops, capStops, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { FORECOURT, TORII_TAG } from './forecourt';
import { PALACE_STAGES } from './palace';

const T = { timeout: 1_800_000 };
const SEEDS = [1, 2, 3];
const cache = new Map<string, Level>();
function built(seed: number, on: boolean): Level {
  const k = `${seed}${on}`;
  if (!cache.has(k)) {
    PALACE_STAGES.torii = on;
    try { cache.set(k, buildJourney(seed)); } finally { PALACE_STAGES.torii = true; }
  }
  return cache.get(k)!;
}
const F = FORECOURT, TZ = F.torii.z;
const pieces = (L: Level) => L.solids.filter((s) => s.tag === 'forecourt-gate-pier' || s.tag === TORII_TAG);
const show = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

for (const seed of SEEDS)
  describe(`the broken torii, seed ${seed}`, () => {
    it('moves no id of what is built before it, and changes nothing else but the west post; all of it slides off, inside the fence, with a way off; the picture is the same', T, () => {
      const L = built(seed, true), was = built(seed, false), mine = L.solids.filter((s) => s.tag === TORII_TAG), others = L.solids.filter((s) => s.tag !== TORII_TAG);
      expect(mine.length).toBe(1 + F.torii.cap.pieces.length);
      // (the copings and what else is built after it take later ids, their pieces are the same)
      const first = L.solids.indexOf(mine[0]), bare = (s: Solid) => JSON.stringify({ ...s, id: 0 });
      expect(first).toBeGreaterThan(2000);
      expect(L.solids.slice(0, first).map((s) => s.id)).toEqual(was.solids.slice(0, first).map((s) => s.id));
      expect(others.length).toBe(was.solids.length);
      expect(others.filter((s, i) => bare(s) !== bare(was.solids[i])).map((s) => [s.tag, s.box.max.y])).toEqual([['forecourt-gate-pier', F.torii.post]]);
      expect(pieces(L).every((s) => s.slideTop === true)).toBe(true);
      expect(slideTopProblems(L)).toEqual([]);
      expect(capExitProblems(L, new PhysicsWorld(L))).toEqual([]);
      const art = (l: Level) => forecourt(l)!, a = art(L), b = art(was);
      expect(mine.every((s) => a.handled.has(s)), 'the renderer skips the new pieces').toBe(true);
      const ga = a.art.geometry(), gb = b.art.geometry();
      expect(ga.attributes.position.array).toEqual(gb.attributes.position.array);
      expect(ga.attributes.color.array).toEqual(gb.attributes.color.array);
    });

    it('DRAWN AGAINST SOLID, seen from the front every 0.1 m: before and after', T, () => {
      const D = 0.1, X0 = -4.4, Y0 = 78.1, nx = 101, ny = 78;
      const mesh = new Mesh(forecourt(built(seed, true))!.art.geometry(), new MeshBasicMaterial({ side: DoubleSide }));
      mesh.updateMatrixWorld();
      const ray = new Raycaster(new Vector3(), new Vector3(0, 0, 1), 0, 4.2);
      const at = (i: number, j: number) => [X0 + i * D, Y0 + j * D] as const;
      const drawn = new Uint8Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = at(i, j); ray.ray.origin.set(x, y, 914.7); drawn[j * nx + i] = ray.intersectObject(mesh, false).length ? 1 : 0; }
      const mask = (l: Level) => { const s = pieces(l), m = new Uint8Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = at(i, j); m[j * nx + i] = s.some((q) => x >= q.box.min.x && x <= q.box.max.x && y >= q.box.min.y && y <= q.box.max.y) ? 1 : 0; } return m; };
      /** the cells of `a` with none of `b` within `r` cells */
      const alone = (a: Uint8Array, b: Uint8Array, r: number) => { const out: [number, number][] = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (!a[j * nx + i]) continue; let near = false; for (let v = Math.max(0, j - r); v <= Math.min(ny - 1, j + r) && !near; v++) for (let u = Math.max(0, i - r); u <= Math.min(nx - 1, i + r) && !near; u++) near = !!b[v * nx + u]; if (!near) out.push([...at(i, j)]); } return out; };
      // (named, not solid by intent: the rope with its papers, the hanging tablet, the east post's bracket under the cap, the tips of
      // the splinters on the west post and at the cap's broken end)
      const trim = ([x, y]: [number, number]) => (Math.abs(x) < 3.1 && y < 82.2) || (x > -0.8 && x < 1.1 && y > 82.4 && y < 84.6) || (x > 2.3 && x < 4.9 && y > 83.4 && y < 84.3) || (x < -3 && y > 83.55) || (x > -1.75 && x < -1.4 && y > 84);
      const rows = [false, true].map((on) => { const s = mask(built(seed, on)); return { air: alone(s, drawn, 2), through: alone(drawn, s, 2).filter((q) => !trim(q)) }; });
      for (const [k, q] of rows.entries()) console.log(`TORII seed ${seed} ${k ? 'after' : 'before'}: solid with nothing drawn within 0.2 m ${(q.air.length * D * D).toFixed(2)} m2${q.air[0] ? ` (e.g. x ${q.air[0][0].toFixed(1)}, y ${q.air[0][1].toFixed(1)})` : ''}; drawn with nothing solid within 0.2 m ${(q.through.length * D * D).toFixed(2)} m2${q.through[0] ? ` (e.g. x ${q.through[0][0].toFixed(1)}, y ${q.through[0][1].toFixed(1)})` : ''}`);
      expect(rows[0].through.length).toBeGreaterThan(50);
      expect(rows[1].air).toEqual([]);
      expect(rows[1].through).toEqual([]);
      // the review's two points
      const solidAt = (l: Level, x: number, y: number) => pieces(l).some((q) => x >= q.box.min.x && x <= q.box.max.x && y >= q.box.min.y && y <= q.box.max.y);
      expect([false, true].map((on) => [solidAt(built(seed, on), -3.6, 83.78), solidAt(built(seed, on), 0, 82.49)])).toEqual([[true, false], [false, true]]);
    });

    it('THE SHARED DROP TEST (`capDrops`: from 1.2 m, a real touch, then every air move he has left) on the west post and the cap: no foothold, no rest, no move given back', T, () => {
      const L = structuredClone(built(seed, true));
      L.spawns.enemies = []; L.barredGates = [];
      const sim = new Sim(L), P = pieces(L).filter((s) => !(s.tag === 'forecourt-gate-pier' && s.box.min.x > 0)); // (the east post stands under the cap; the crossbeam does too: the next row)
      const beam = P.find((s) => s.tag === TORII_TAG && s.box.max.y < 83)!, caps = P.filter((s) => s !== beam);
      expect(caps.length).toBe(1 + F.torii.cap.pieces.length);
      const r = capDrops(sim, realPlayer(sim).p, caps.map((s) => s.box), 13, (q) => q.y > 80, { grid: 0.6 });
      console.log(`TORII seed ${seed} DROPS: ${r.touched} of ${r.drops} touched, ${r.unplaced} with no clear start, ${r.moves} air moves, ${r.doubles} double jumps; ${r.footholds.length} footholds, ${r.rescued} put back, at rest at y ${r.rest.y.toFixed(2)} at the highest; ${r.faults.length} faults`);
      expect(r.faults.slice(0, 8)).toEqual([]);
      expect(r.touched).toBeGreaterThan(r.drops * 0.7);
      expect(r.rescued).toBe(0);
      expect(r.rest.y).toBeLessThan(79.2);
    });

    it('THE CROSSBEAM under the cap: nobody can fall on it, but the cap rises over its east end and he fits in there from the side: every such arrival that touches it slides off, without a tick on his feet or hanging', T, () => {
      const L = structuredClone(built(seed, true));
      L.spawns.enemies = []; L.barredGates = [];
      const sim = new Sim(L), { p } = realPlayer(sim), B = pieces(L).find((s) => s.tag === TORII_TAG && s.box.max.y < 83)!.box, stops = capStops(sim, p);
      const ways: { x: number; z: number; yaw: number }[] = [];
      for (let x = B.min.x - 0.2; x <= B.max.x + 0.21; x += 0.1) for (const side of [-1, 1]) ways.push({ x, z: side, yaw: side > 0 ? Math.PI : 0 });
      for (const dz of [-0.6, -0.3, 0, 0.3, 0.6]) ways.push({ x: NaN, z: dz, yaw: -Math.PI / 2 }, { x: NaN, z: dz, yaw: Math.PI / 2 });
      let tries = 0, touched = 0;
      const bad: string[] = [];
      for (const w of ways) for (const off of [1.3, 1.5, 1.8, 2.1, 2.4]) for (const speed of [3, 6, 10]) for (const high of [0.9, 1.2]) {
        const from = Number.isNaN(w.x) ? { x: w.yaw > 0 ? B.min.x - off : B.max.x + off, y: B.max.y + high, z: TZ + w.z } : { x: w.x, y: B.max.y + high, z: TZ + w.z * off };
        if (!sim.physics.isFree(box3(from.x - 0.35, from.y, from.z - 0.35, from.x + 0.35, from.y + 1.7, from.z + 0.35))) continue;
        p.respawn(from, sim.context(inp(), FIXED_DT));
        if (Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z) > 0.02) continue; // (moved: a placement, no arrival)
        Object.assign(p.vel, { x: Math.sin(w.yaw) * speed, y: 0, z: Math.cos(w.yaw) * speed });
        stops(); tries++;
        let on = false, down = false;
        for (let t = 0; t < 240 && !down; t++) {
          sim.step(inp({ yaw: w.yaw, down: ['forward'] }), FIXED_DT);
          if (stops().includes(B)) on = true;
          if (p.pos.y > 80 && (p.body.grounded || p.body.mode === 'ledgeHang')) { bad.push(`from ${show(from)} at ${speed} m/s: ${p.body.mode} at ${show(p.pos)}`); break; }
          down = p.pos.y < 79.2 && p.body.grounded;
        }
        if (on) touched++;
        if (!down && !bad.length) bad.push(`from ${show(from)}: not down after 4 s, at ${show(p.pos)}`);
      }
      console.log(`TORII seed ${seed} CROSSBEAM: ${tries} arrivals from the side, ${touched} touched it, ${bad.length} with a foothold or not down`);
      expect(touched).toBeGreaterThan(40);
      expect(bad.slice(0, 6)).toEqual([]);
    });
  });

describe('the broken torii and play, seed 1', () => {
  it('no way up: 600 tries at it with every jump he has, and he never stands or hangs over the floor', T, () => {
    const L = structuredClone(built(1, true));
    L.spawns.enemies = []; L.barredGates = [];
    const up: string[] = [];
    let best = 0;
    for (let n = 0; n < 600; n++) {
      const rng = new Rng(0x70f1 + n * 7919), side = rng.next() < 0.5 ? -1 : 1, aim = { x: -4.5 + rng.next() * 10, z: TZ };
      const at = { x: aim.x + (rng.next() - 0.5) * 4, y: 78, z: TZ + side * (2 + rng.next() * 4) };
      const sim = new Sim(L);
      if (!sim.physics.isFree(box3(at.x - 0.35, 78.45, at.z - 0.35, at.x + 0.35, 79.7, at.z + 0.35))) continue;
      const yaw0 = Math.atan2(aim.x - at.x, aim.z - at.z), p = createPlayer({ spawn: at, yaw: yaw0 });
      sim.add(p);
      const j1 = 5 + Math.floor(rng.next() * 45), j2 = j1 + 8 + Math.floor(rng.next() * 30), j3 = j2 + 6 + Math.floor(rng.next() * 30), dash = rng.next() < 0.4 ? j1 + Math.floor(rng.next() * 40) : -1, turn = (rng.next() - 0.5) * 2;
      for (let t = 0; t < 260; t++) {
        const press = t === j1 || t === j2 || t === j3 || p.motor.mode === 'ledgeHang';
        sim.step(inp({ yaw: yaw0 + (t > j2 ? turn : 0), down: ['forward', 'sprint', ...(t >= j1 && t < j3 + 25 ? (['jump'] as const) : [])], pressed: [...(press ? (['jump'] as const) : []), ...(t === dash ? (['dodge'] as const) : [])] }), FIXED_DT);
        best = Math.max(best, p.pos.y);
        if (p.pos.y > 79.2 && (p.motor.grounded || p.motor.mode === 'ledgeHang')) { up.push(`try ${n}: ${p.motor.mode} at ${show(p.pos)}`); break; }
      }
    }
    console.log(`TORII: his feet reach ${best.toFixed(2)} at most; ${up.length} stand or hang over the floor${up[0] ? `: ${up.slice(0, 3).join(' | ')}` : ''}`);
    expect(up).toEqual([]);
  });

  /** a fight of 40 s on the floor under and round it, the same presses and rolls each time; `whites`: the reds are beaten early and the
   *  whites rise, else the reds never fall and the whites stand by */
  const play = (on: boolean, n: number, whites: boolean) => {
    const L = structuredClone(built(1, on)), rng = new Rng(0xf1fe + n * 104729);
    L.spawns.player = { x: [0, -5, 5, 0][n % 4], y: 78, z: [913, 915, 916.5, 920][n % 4] };
    const sim = new Sim(L, { activation: true }), player = components.createPlayer(sim, L) as unknown as Player;
    components.spawnSome(sim, L, L.spawns.enemies.filter((e: EnemySpawn) => e.groupId === 513 || e.groupId === 514));
    Object.assign(player.health, { max: 9999, hp: 9999 });
    type Foe = Actor & { groupId?: number; health: { hp: number; max: number }; notice(c: unknown, p: unknown, w: string): void };
    const five = (sim.actors as unknown as Foe[]).filter((a) => a.groupId !== undefined);
    expect(five.length).toBe(5);
    const white = new Set(five.filter((a) => a.groupId === 514).map((a) => a.id));
    let hurt = 0, tells = 0, arrivals = 0, inside = 0;
    const by = new Map([...white].map((id) => [id, 0]));
    sim.events.on('enemyTelegraph', (e) => void (by.has(e.enemyId) && by.set(e.enemyId, by.get(e.enemyId)! + 1)));
    sim.events.on('playerDamaged', () => void hurt++);
    sim.events.on('enemyTelegraph', (e) => void (tells += white.has(e.enemyId) === whites ? 1 : 0));
    sim.events.on('teleport', (e) => void (arrivals += e.phase === 'appear' ? 1 : 0));
    const trace: number[] = [];
    let yaw = 0, down: ('forward' | 'left' | 'right')[] = ['forward'], press = '';
    let ticks = 0;
    for (let t = 0; t < 40 / FIXED_DT; t++, ticks++) {
      // (a stray throw of his wakes the whites: from there on it is no longer the reds' fight alone)
      if (!whites && five.some((a) => white.has(a.id) && a.awareness?.() !== 'unaware')) break;
      if (t === 30) for (const a of five) if (!white.has(a.id)) a.notice(sim.context(inp(), FIXED_DT), { ...player.pos }, 'group');
      for (const a of five) if (whites ? white.has(a.id) : true) a.health.hp = a.health.max; // (nobody of those he fights falls: every fight runs its 40 s)
      if (whites && t === 60) for (const a of five) if (!white.has(a.id)) deliverHit(sim.context(inp(), FIXED_DT), a, makeHit(player as unknown as Actor, a, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true }));
      if (t % 20 === 0) {
        const near = five.filter((a) => a.alive()).sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z))[0];
        const to = near && rng.next() < 0.7 ? near.pos : { x: (rng.next() - 0.5) * 8, z: 912 + rng.next() * 9 };
        yaw = Math.atan2(to.x - player.pos.x, to.z - player.pos.z) + (rng.next() - 0.5) * 0.6;
        down = [(['forward', 'left', 'right'] as const)[Math.floor(rng.next() * 3)]];
        press = ['attack', 'attack', 'dodge', 'throw', 'heavy', ''][Math.floor(rng.next() * 6)];
      }
      sim.step(inp({ yaw, down, pressed: t % 20 === 0 && press ? [press as 'attack'] : [] }), FIXED_DT);
      if (whites) for (const a of five) if (white.has(a.id) && a.alive() && !sim.physics.isFree(box3(a.pos.x - 0.25, a.pos.y + 0.5, a.pos.z - 0.25, a.pos.x + 0.25, a.pos.y + 1.6, a.pos.z + 0.25))) inside++;
      if (t % 6 === 0) for (const a of [player as unknown as Actor, ...five]) trace.push(a.pos.x, a.pos.y, a.pos.z);
    }
    return { trace, hurt, tells, arrivals, inside, ticks, least: Math.min(...by.values()) };
  };

  it('THE REDS fight as before: 12 fights of 40 s, step for step the same with it and without', T, () => {
    const parts: string[] = [];
    let hurt = 0, tells = 0, ticks = 0;
    for (let n = 0; n < 12; n++) {
      const a = play(true, n, false), b = play(false, n, false), at = a.trace.findIndex((v, i) => v !== b.trace[i]);
      hurt += a.hurt; tells += a.tells; ticks += a.ticks;
      if (a.ticks !== b.ticks) parts.push(`fight ${n}: ${a.ticks} / ${b.ticks} steps`);
      if (at >= 0 || a.hurt !== b.hurt) parts.push(`fight ${n} parts at ${((Math.floor(at / 18) * 6) * FIXED_DT).toFixed(1)} s`);
    }
    console.log(`TORII REDS: ${12 - parts.length} of 12 fights step for step the same (${(ticks * FIXED_DT).toFixed(0)} s, ${tells} attacks, ${hurt} hits on him)`);
    expect(ticks * FIXED_DT).toBeGreaterThan(300);
    expect(tells).toBeGreaterThan(50);
    expect(parts).toEqual([]);
  });

  it('THE WHITES: from everywhere he can stand in the court the places they may arrive at are the same with it and without, and a body set down on any of them is not pushed', T, () => {
    for (const seed of SEEDS) {
      const at = (on: boolean) => { const L = structuredClone(built(seed, on)); L.spawns.enemies = []; L.barredGates = []; const sim = new Sim(L), p = createPlayer({ spawn: { x: 0, y: 78, z: 913 }, yaw: 0 }); sim.add(p); sim.step(inp(), FIXED_DT); return { sim, p, ctx: sim.context(inp(), FIXED_DT) }; };
      const a = at(true), b = at(false), box = FORECOURT.court, leash = (q: { x: number; z: number }) => q.x >= box.x0 && q.x <= box.x1 && q.z >= box.z0 && q.z <= 934.7;
      let searches = 0, places = 0, under = 0, extra = 0, pushed = 0, most = 0;
      const bad: string[] = [];
      for (let x = -12; x <= 12; x += 1.5) for (let z = 908; z <= 930; z += 1.5) {
        const y = a.sim.physics.groundHeight(x, z, 78.6).y;
        if (!a.sim.physics.isFree(box3(x - 0.35, y + 0.05, z - 0.35, x + 0.35, y + 1.7, z + 0.35))) continue;
        for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          const found = [a, b].map((w) => { Object.assign(w.p.pos, { x, y, z }); Object.defineProperty(w.p, 'yaw', { value: yaw, configurable: true }); return searchAppearPoint(w.ctx, null, w.p as never, { x, y, z }, 7, leash); });
          const ok = found.map((f) => f.candidates.filter((c) => c.ok));
          searches++; places += ok[0].length; extra += found[0].candidates.length - found[1].candidates.length;
          if (JSON.stringify(ok[0]) !== JSON.stringify(ok[1])) bad.push(`he at (${x}, ${z}) facing ${yaw.toFixed(1)}: ${ok[0].length} / ${ok[1].length} places`);
          for (const { pos: q } of ok[0]) {
            const B = F.torii.beam;
            if (q.x > B.x0 - 1 && q.x < B.x1 + 1 && Math.abs(q.z - TZ) < 1.5) under++;
            const body = { pos: { ...q }, vel: { x: 0, y: -1, z: 0 }, radius: 0.35, height: 1.7 } as Parameters<PhysicsWorld['moveAndCollide']>[0];
            for (let i = 0; i < 2; i++) { body.vel.x = body.vel.z = 0; body.vel.y = -1; a.sim.physics.moveAndCollide(body, FIXED_DT); }
            const d = Math.hypot(body.pos.x - q.x, body.pos.z - q.z);
            most = Math.max(most, d);
            if (d > 0.05) pushed++;
          }
        }
      }
      console.log(`TORII seed ${seed} ARRIVALS: ${searches} searches, ${places} allowed places the same with it and without in ${searches - bad.length} of them (${extra} more tops looked at and refused); ${under} under or beside the crossbeam; ${pushed} pushed over 5 cm (at most ${(most * 100).toFixed(1)} cm)`);
      expect(searches).toBeGreaterThan(500);
      expect(under).toBeGreaterThan(100);
      expect(bad.slice(0, 5)).toEqual([]);
      expect(pushed).toBe(0);
    }
  });

  it('THE WHITES in 8 fights of 40 s round it: each of the three attacks, and none is ever inside a solid', T, () => {
    const rows = Array.from({ length: 8 }, (_, n) => play(true, n, true));
    console.log(`TORII WHITES: attacks a fight ${rows.map((v) => v.tells).join(', ')}; arrivals ${rows.map((v) => v.arrivals).join(', ')}; the fewest by one white ${Math.min(...rows.map((v) => v.least))}; steps inside a solid ${rows.reduce((q, v) => q + v.inside, 0)}`);
    expect(Math.min(...rows.map((v) => v.least))).toBeGreaterThan(0);
    expect(rows.every((v) => v.inside === 0)).toBe(true);
  });
});
