// TWO GATES, ONE COURT, on the built palace: the last member stands right behind one gate's bars, where the gates give him up.
// When the first gate lifts, its bars no longer hide him: the second must not take him for a member again and stay shut.
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, memberIds, STRANDED_S } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { WAYS_HOP } from '../../../core/walkAreas';
import { GateKeepers } from '../../../game/gateKeepers';
import { components } from '../../../game/registry';
import { buildJourney } from '../../ascent/journey';
import { ownGates } from './flood.testkit';
import { placeGardenGroups } from './gardenGroups';

const BUILT = ownGates(buildJourney(1));
const ALL = BUILT.barredGates ?? [];
const same = (a: BarredGate, b: BarredGate) => [...a.groups].sort().join() === [...b.groups].sort().join();
const COURTS = ALL.filter((g, i) => ALL.findIndex((o) => same(g, o)) === i).map((g) => ALL.filter((o) => same(g, o))).filter((c) => c.length > 1);
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const LIMIT = 200;

/** Free standing places `d` m beyond the bar, on the side away from the court's middle. */
function behind(sim: Sim, g: BarredGate, d: number): Vec3 | null {
  for (const b of g.bar) {
    const k = b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z', o = k === 'x' ? 'z' : 'x';
    const out = (b.min[k] + b.max[k]) / 2 > (g.court.min[k] + g.court.max[k]) / 2 ? 1 : -1;
    for (const s of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const p = { x: 0, y: 0, z: 0 };
      p[k] = (out > 0 ? b.max[k] : b.min[k]) + out * d;
      p[o] = b.min[o] + (b.max[o] - b.min[o]) * s;
      p.y = sim.physics.groundHeight(p.x, p.z, b.min.y + 1).y + 0.01;
      if (Math.abs(p.y - b.min.y) < 1.2 && sim.physics.isFree({ min: { x: p.x - 0.3, y: p.y + 0.05, z: p.z - 0.3 }, max: { x: p.x + 0.3, y: p.y + 1.6, z: p.z + 0.3 } })) return p;
    }
  }
  return null;
}

describe('two gates of one court (palace, seed 1)', () => {
  it('which gates share a court', () => {
    console.log(`[pairs] ${COURTS.map((c) => `${c.map((g) => g.id).join(' + ')} (groups ${c[0].groups.join()}, one box: ${c.every((g) => JSON.stringify(g.court) === JSON.stringify(c[0].court))})`).join(' | ')}`);
    expect(COURTS.length).toBeGreaterThan(0);
  });

  // (not behind a door that shuts behind him: it stands open while a member is outside, and he walks back in)
  it.each(COURTS.flatMap((c) => c.filter((g) => !g.shutsBehind).map((g) => ({ at: g.id, g, court: c, ids: c.map((x) => x.id).join('+') }))))('court of gates $ids, its last member behind gate $at', { timeout: 1_800_000 }, ({ g, court }) => {
    const L = structuredClone(BUILT) as Level;
    const members = [...memberIds(L, court[0])], m = members[0];
    const his = L.spawns.enemies.find((e) => e.id === (members[1] ?? m))!; // (the player stands where another of them was posted)
    L.spawns.player = { ...his.pos };
    const sim = new Sim(L, { activation: true });
    const player = components.createPlayer(sim, L);
    const said: string[] = [];
    const gates = new BarredGates(sim, { warn: (t) => said.push(t), error: () => undefined });
    components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.id === m));
    const at = [0.6, 0.9, 1.3].map((d) => behind(sim, g, d)).find((p) => p);
    if (!at) { console.log(`[pair] behind gate ${g.id}: no room to stand`); return; }
    const a = sim.actors.find((q) => q.id === m) as Actor;
    const when = new Map<number, number>();
    const tick = (pin: boolean) => {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      player.restore?.(ctx);
      Object.assign(player.pos, his.pos);
      if (pin) { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }
      gates.step();
      for (const c of court) if (gates.isOpen(c.id) && !when.has(c.id)) when.set(c.id, sim.time);
    };
    while (sim.time < LIMIT && when.size < court.length) tick(true);
    const times = court.map((c) => `gate ${c.id} ${when.has(c.id) ? `open after ${when.get(c.id)!.toFixed(1)} s` : `SHUT after ${LIMIT} s`}`).join(', ');
    let then = '';
    if (when.size < court.length) {
      // does it open once he is dead?
      const t = sim.time;
      for (let i = 0; i < 20 && a.hp() > 0; i++) { a.receiveHit({ attackerId: player.id, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); tick(true); }
      while (sim.time < t + 5 && when.size < court.length) tick(false);
      then = `; ${when.size === court.length ? `${(sim.time - t).toFixed(1)} s after his death all are open` : 'STILL SHUT after his death'}`;
    }
    console.log(`[pair] enemy ${m} behind gate ${g.id} at ${show(at)}: ${times}${then}; said: ${said.map((x) => x.slice(0, 150)).join(' / ')}`);
    expect([...when.values()].every((x) => x < 40) && when.size === court.length, times).toBe(true);
  });
});

describe('a keeper of the garden who has lost his way', () => {
  it('alive at the west end of the Arrow Walk, behind the garden\u2019s wall and cut off from his post: he holds the grille, is marked while the player is in the garden, is put back on his post, and the grille lifts when he is dead', { timeout: 1_800_000 }, () => {
    const L = structuredClone(BUILT) as Level;
    placeGardenGroups(L); // (as the game does: the gate waits for the four seasons' leaders, by name)
    const garden = L.barredGates!.find((g) => g.id === 4)!, members = [...memberIds(L, garden)], [m] = members;
    expect(members).toEqual([3081, 3110, 3084, 3080]);
    const post = { ...L.spawns.enemies.find((e) => e.id === m)!.pos };
    const sim = new Sim(L, { activation: true });
    L.spawns.player = { x: 0, y: sim.physics.groundHeight(0, 890, garden.court.min.y + 2).y + 0.01, z: 890 }; // (before the grille)
    const player = components.createPlayer(sim, L), home = { ...player.pos };
    const said: string[] = [], back: number[] = [];
    let pin = true;
    const at = { x: -27.5, y: sim.physics.groundHeight(-27.5, 827.6, 72).y + 0.01, z: 827.6 };
    const gates = new BarredGates(sim, {
      opened: [1, 2, 3, 5, 11, 12, 13], warn: (t) => said.push(t), error: () => undefined, // (the way he came)
      putBack: (id) => { back.push(id); pin = false; Object.assign(a.pos, post); return true; }, // (the game sets a fresh one there: `main.ts`)
    });
    components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.id === m));
    const keepers = new GateKeepers(gates.facts(), () => sim.actors, sim.physics, [4]);
    const a = sim.actors.find((q) => q.id === m) as Actor;
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
        player.restore?.(sim.step(emptyInput(), FIXED_DT));
        Object.assign(player.pos, home);
        if (pin) { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }
        gates.step();
        keepers.step({ pos: player.pos, alive: player.alive() }, FIXED_DT);
      }
    };
    const marks = () => { const v = keepers.view([]); return v && [v.gateId, v.total, v.living.map((q) => q.id)]; };
    const over = (p: Vec3) => p.x >= garden.court.min.x && p.x <= garden.court.max.x && p.z >= garden.court.min.z && p.z <= garden.court.max.z;
    run(STRANDED_S - 10);
    expect([over(at), over(player.pos)], 'he outside the garden, the player in it').toEqual([false, true]);
    expect([gates.isOpen(4), back, marks()]).toEqual([false, [], [4, 4, [m]]]);
    const inside = { ...home };
    Object.assign(home, BUILT.spawns.player); // (far from the garden: a keepers' gate has nothing to say there, and stays shut)
    run(1);
    expect([over(player.pos), gates.isOpen(4), marks()]).toEqual([false, false, null]);
    Object.assign(home, inside);
    run(14);
    console.log(`[lost] keeper ${m} at ${show(at)}; gate 4 ${gates.isOpen(4) ? 'OPEN' : 'shut'}; put back ${back.join()}; said: ${said.join(' / ').slice(0, 300)}`);
    expect([back, gates.isOpen(4), marks()], 'back on his post, once').toEqual([[m], false, [4, 4, [m]]]);
    a.receiveHit({ attackerId: player.id, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
    expect(a.hp()).toBe(0);
    run(2);
    expect(gates.isOpen(4)).toBe(true);
  });
});

describe('the ways on foot between the palace\u2019s courts, searched once at the load', () => {
  type Inside = { gates: { def: BarredGate; home: readonly number[]; sides: readonly number[]; open: boolean; shut: boolean }[]; joined: { of(k: number): number }; rebuild(): void; search(): void };
  it('with every bar down no court is open to another; with all lifted each is joined to the next; and how long the search takes', { timeout: 1_800_000 }, () => {
    const sim = new Sim(structuredClone(BUILT) as Level);
    const b = new BarredGates(sim, { warn: () => undefined, error: () => undefined }) as unknown as Inside;
    const took = [0, 1, 2].map(() => { const t = performance.now(); b.search(); return performance.now() - t; });
    b.rebuild();
    const courts = b.gates.filter((g, i) => !g.def.keepers && b.gates.findIndex((o) => same(o.def, g.def)) === i);
    const meet = (x: readonly number[], y: readonly number[]) => x.some((k) => y.some((q) => b.joined.of(k) === b.joined.of(q)));
    const pairs = () => courts.flatMap((x, i) => courts.slice(i + 1).filter((y) => meet(x.home, y.home)).map((y) => `${x.def.id}-${y.def.id}`));
    const shut = pairs();
    const both = b.gates.map((g) => `${g.def.id}: ${new Set(g.sides.map((k) => b.joined.of(k))).size}`);
    for (const g of b.gates) { g.open = true; g.shut = false; }
    b.rebuild();
    const open = pairs();
    console.log(`[ways] search ${took.map((t) => t.toFixed(0)).join(', ')} ms; courts ${courts.map((g) => `${g.def.id} (${g.home.length} areas)`).join(', ')}; joined with every bar down: ${shut.join(', ') || 'none'}; areas beside each gate: ${both.join(', ')}; joined with all lifted: ${open.join(', ')}`);
    // (gate 13, W2's door: behind it the floor lies more than one jump lower, so nobody walks back up and it joins nothing)
    const drop = (g: BarredGate) => {
      const bar = g.bar[0], k = bar.max.x - bar.min.x < bar.max.z - bar.min.z ? 'x' : 'z';
      const floor = (v: number) => {
        const p = { x: (bar.min.x + bar.max.x) / 2, z: (bar.min.z + bar.max.z) / 2 };
        p[k] = v;
        return sim.physics.groundHeight(p.x, p.z, bar.min.y + WAYS_HOP).y;
      };
      return Math.abs(floor(bar.min[k] - 1) - floor(bar.max[k] + 1));
    };
    expect(drop(ALL.find((g) => g.id === 13)!), 'm between the floors on either side of gate 13').toBeGreaterThan(WAYS_HOP);
    // (a keepers' gate far from every court is let off: the search doesn't reach its bar, and it has no floor rule to need it)
    expect(b.gates.filter((g) => g.def.id !== 13 && !(g.def.keepers && !g.sides.length) && new Set(g.sides).size < 2).map((g) => g.def.id), 'a gate that joins nothing').toEqual([]);
    // (let off are only gates outside the palace; one of its own must be reached: the palace owner 852c8410. It begins at z 752, its first bar is at z 785.8; the four gatekeepers' gate at z 750 is the valley's)
    const far = b.gates.filter((g) => g.def.keepers && !g.sides.length).map((g) => g.def.id);
    console.log(`[ways] keepers' gates the search doesn't reach: ${far.join(', ') || 'none'}`);
    expect(far.filter((id) => ALL.some((g) => g.id === id && g.bar[0].min.z > 760)), 'a keepers\u2019 gate of the palace that joins nothing').toEqual([]);
    expect(open.length, 'every pair of courts').toBe((courts.length * (courts.length - 1)) / 2);
  });
});
