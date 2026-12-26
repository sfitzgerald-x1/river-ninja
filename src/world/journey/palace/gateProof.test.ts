// THE GATES, PROVEN ON THE BUILT PALACE (journey, seed 1) with the real enemies: no gate can stay shut on the player, and none is
// given away. The layout half (every court can be reached and left with every bar shut) is `gates.test.ts`; this is the running game.
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, EnemySpawn, Level, Solid } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { AWAY_MAX_S, AWAY_S, BarredGates, EDGE_M, LIFT_CLEAR_S, OUT_S, STALL_ALERT_S, STALL_OPEN_S, barredGateProblems, courtFloor, courtFloorOf, holdsCourt, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { buildJourney } from '../../ascent/journey';
import { ownGates } from './flood.testkit';

const T = { timeout: 1_800_000 };
const BUILT = ownGates(buildJourney(1));
// The 5 static-garrison palace main gates (gate 6 old alleys is gone; gate 4 is the four-seasons garden run by gardenGroups.ts).
const MAIN = [1, 2, 3, 5, 8];
const GATES = (BUILT.barredGates ?? []).filter((g) => MAIN.includes(g.id));
const garrison = (L: Level) => L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 522);
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

function start(at: Vec3, spawns: (L: Level) => EnemySpawn[]) {
  const L = structuredClone(BUILT);
  L.spawns.player = { ...at };
  const sim = new Sim(L, { activation: true });
  const warnings: string[] = [];
  const player = components.createPlayer(sim, L);
  const gates = new BarredGates(sim, { warn: (m) => warnings.push(m), error: (m) => warnings.push(m) });
  components.spawnSome(sim, L, spawns(L));
  const run = (seconds: number, pin?: () => void, until?: () => boolean) => {
    const t0 = sim.time;
    while (sim.time - t0 < seconds - 1e-9 && !until?.()) {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      player.restore?.(ctx); // he survives: this is about the gate
      pin?.();
      gates.step();
    }
    return sim.time - t0;
  };
  return { L, sim, player, gates, warnings, run };
}
const by = (sim: Sim, id: number): Actor => sim.actors.find((a) => a.id === id)!;
/** Does he still hold the gate, and stand on ground that is joined to its court's through the gates that are open? */
function walksBack(gates: BarredGates, id: number, a: Actor): boolean {
  type Inside = { gates: { def: BarredGate; home: readonly number[]; holders: readonly Actor[] | null }[]; walks: { at(p: Vec3): number[] }; joined: { of(k: number): number } };
  const b = gates as unknown as Inside, g = b.gates.find((q) => q.def.id === id)!;
  return !!g.holders?.includes(a) && b.walks.at(a.pos).some((k) => g.home.some((q) => b.joined.of(k) === b.joined.of(q)));
}

/** The same by a search of its own, which knows nothing of the rule's map: can he walk from there to his post, past the bars as they
 *  are? Over 90 m to each side: the way round leads through other courts (`canWalkToPost` looks 30 m, too little for that). */
function walksTo(ph: Sim['physics'], from: Vec3, post: Vec3): boolean {
  const lo = (k: 'x' | 'y' | 'z', m: number) => Math.min(from[k], post[k]) - m, hi = (k: 'x' | 'y' | 'z', m: number) => Math.max(from[k], post[k]) + m;
  const ways = courtFloor(ph, { min: { x: lo('x', 90), y: lo('y', 12), z: lo('z', 90) }, max: { x: hi('x', 90), y: hi('y', 12), z: hi('z', 90) } }, post.y, 1.6);
  const home = ways(post);
  return [...ways(from)].some((k) => home.has(k));
}

/** WHICH WAY ROUND the two come back whose way is longer than 30 m: the main gate of a court they cannot do without. 3011, over the
 *  lane's south edge into the drill yard, through the yard's own gate; 3033, down before the forecourt, through that of the alleys. */
const ROUND: Record<number, number> = { 3011: 2 };

describe('the palace gates and their garrison', () => {
  it('seven main gates; no level fault', () => {
    expect(GATES.map((g) => g.id).sort((a, b) => a - b)).toEqual(MAIN);
    const problems = barredGateProblems(BUILT);
    console.log('[proof] barredGateProblems:', JSON.stringify(problems));
    expect(problems).toEqual([]);
  });

  it('none of the garrison is dropped at its own post in the first 35 s, and every gate is still shut', T, () => {
    const r = start(BUILT.spawns.player, garrison);
    const n = garrison(r.L).length;
    r.run(35);
    console.log(`[proof] ${n} posted; warnings after 35 s: ${JSON.stringify(r.warnings)}`);
    expect(n).toBe(25);
    expect(r.warnings).toEqual([]);
    expect(r.gates.openedIds().filter((id) => id !== 4)).toEqual([]);
    for (const g of r.L.barredGates!.filter((q) => q.id !== 4)) for (const id of memberIds(r.L, g)) expect(holdsCourt(r.sim, g.court, by(r.sim, id)), `gate ${g.id}, enemy ${id} at ${show(by(r.sim, id).pos)}`).toBe(true);
  });
});

describe.each(GATES.map((g) => ({ id: g.id, g })))('gate $id', ({ id, g }: { id: number; g: BarredGate }) => {
  const members = [...memberIds(BUILT, g)];
  const mid = { x: (g.court.min.x + g.court.max.x) / 2, z: (g.court.min.z + g.court.max.z) / 2 };
  const far = BUILT.spawns.player;
  /** where he stands inside the court, on its floor: the clock of a member outside runs only while he is in there */
  const inside = (() => {
    const { sim } = start(far, () => []), floor = courtFloorOf(sim.physics, g.court), c = g.court;
    let best: Vec3 | null = null, d = Infinity;
    for (let x = c.min.x + 1.2; x < c.max.x - 1; x += 0.6) for (let z = c.min.z + 1.2; z < c.max.z - 1; z += 0.6) {
      const e = Math.hypot(x - mid.x, z - mid.z), q = { x, y: sim.physics.groundHeight(x, z, c.max.y - 0.2).y, z };
      if (e < d && q.y > c.min.y && floor(q).size && sim.physics.isFree({ min: { x: x - 0.4, y: q.y + 0.15, z: z - 0.4 }, max: { x: x + 0.4, y: q.y + 1.75, z: z + 0.4 } })) (best = q), (d = e);
    }
    if (!best) throw new Error(`gate ${id}: no floor for him in its court`);
    return best;
  })();
  /** the ways on foot the gate itself follows: the court and 3 m round it, down into its moat, up onto its walks, one plain jump of 1.6 m */
  const ways = (() => {
    const c = g.court;
    return courtFloor(start(far, () => []).sim.physics, { min: { x: c.min.x - EDGE_M, y: c.min.y - 12, z: c.min.z - EDGE_M }, max: { x: c.max.x + EDGE_M, y: c.max.y + 12, z: c.max.z + EDGE_M } }, c.min.y + 0.5, 1.6);
  })();
  const his = ways(inside);
  /** can the player walk to it there? */
  const met = (p: Vec3) => [...ways(p)].some((k) => his.has(k));
  const only = (m: number) => (L: Level) => garrison(L).filter((e) => e.id === m);

  it('every member in turn, last one left and knocked out of the court alive, the player inside: he is back where the player can walk to him (when the gate calls it after 90 s at the latest), or he holds it from where he can walk back in (the other courts are empty here, so their gates are open), or it lifts after 30 s out there without a hit, 90 s at most', T, () => {
    const out: string[] = [];
    for (const m of members) {
      const r = start(inside, only(m));
      r.run(0.5);
      const a = by(r.sim, m);
      expect(r.gates.isOpen(id)).toBe(false);
      // over the nearest side of the court, 3 m past it, from 4 m up
      const p = a.pos, c = g.court;
      const side = [[c.min.x - 3, p.z, p.x - c.min.x], [c.max.x + 3, p.z, c.max.x - p.x], [p.x, c.min.z - 3, p.z - c.min.z], [p.x, c.max.z + 3, c.max.z - p.z]].sort((u, v) => u[2] - v[2])[0];
      Object.assign(a.pos, { x: side[0], y: c.max.y + 2, z: side[1] });
      let home = 0; // (3 s in all where he can walk to it, W2's deck past the edge included: it counts, and he can fight it; a white leaps too much for 3 s in a row)
      const t = r.run(STALL_ALERT_S + 30, () => void (home += met(a.pos) ? FIXED_DT : 0), () => r.gates.isOpen(id) || home >= 3);
      // (one that waits unaware just past the edge still counts: the gate's call after 90 s brings it back in)
      const open = r.gates.isOpen(id);
      const back = home >= 3;
      // (he may be in mid-leap just now: up to 3 s to land)
      const afar = () => walksBack(r.gates, id, a);
      if (!open && !back) r.run(3, undefined, afar);
      const way = !open && !back && afar();
      // (the rule's own map says so: a separate search, to his post, has to agree. The bars are as the gates left them just now)
      if (way) expect(walksTo(r.sim.physics, a.pos, garrison(r.L).find((e) => e.id === m)!.pos), `gate ${id}: ${m} at ${show(a.pos)}: the rule joins it to the court, the separate search does not`).toBe(true);
      if (way && ROUND[m]) {
        // one court's gates barred again at a time: without which is he cut off?
        const ph = r.sim.physics, open = [...ph.dynamicSolids()], post = garrison(r.L).find((e) => e.id === m)!.pos;
        const courts = GATES.filter((q) => q.id !== id).map((q) => r.L.barredGates!.filter((o) => o.groups.join() === q.groups.join()));
        const needs = courts.filter((mates) => {
          ph.setDynamicSolids([...open, ...mates.flatMap((o) => o.bar).map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true }))]);
          return !walksTo(ph, a.pos, post);
        }).map((mates) => Math.min(...mates.map((o) => o.id)));
        ph.setDynamicSolids(open);
        console.log(`[round] ${m} at gate ${id}: from ${show(a.pos)} back to ${show(post)} only through gate ${needs.join(' and gate ')}`);
        expect(needs, `${m}: the way round`).toContain(ROUND[m]);
      }
      if (open) expect(t, `gate ${id}: open too soon with ${m} alive outside`).toBeGreaterThan(AWAY_S), expect(t).toBeLessThan(AWAY_MAX_S + LIFT_CLEAR_S + 1);
      out.push(`${m}: ${open ? `open after ${t.toFixed(1)} s` : back ? `back where he can walk to it, at ${show(a.pos)}` : way ? `holds it from outside, with a way back in, at ${show(a.pos)}` : `SHUT, at ${show(a.pos)}`}`);
      expect(open || back || way, out[out.length - 1]).toBe(true);
    }
    console.log(`[proof] gate ${id}, knocked out: ${out.join('; ')}`);
  });

  it('a member stranded on a ledge (pinned there): off the reachable floor in the band it is let go within the times; higher up it holds the gate until the watchdog, unless it fights', T, () => {
    const probe = start(far, () => []);
    const floor = courtFloorOf(probe.sim.physics, g.court);
    let band: Vec3 | null = null;
    let above: Vec3 | null = null; // (no way up there on foot)
    let deck: Vec3 | null = null; // (a walk he can go up to)
    for (const s of probe.L.solids) {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2, y = s.box.max.y;
      if (s.slideTop || x < g.court.min.x + 0.5 || x > g.court.max.x - 0.5 || z < g.court.min.z + 0.5 || z > g.court.max.z - 0.5 || y < g.court.min.y + 1.5 || y > g.court.max.y + 8) continue;
      if (!probe.sim.physics.isFree({ min: { x: x - 0.3, y: y + 0.05, z: z - 0.3 }, max: { x: x + 0.3, y: y + 1.7, z: z + 0.3 } })) continue;
      const p = { x, y: y + 0.01, z };
      if (y <= g.court.max.y - 0.02 && !floor(p).size) band ??= p;
      if (y > g.court.max.y) { if (met(p)) deck ??= p; else above ??= p; }
    }
    const m = members[0];
    const res: string[] = [];
    for (const [what, at, limit] of [['in the floor band', band, OUT_S + LIFT_CLEAR_S]] as const) {
      if (!at) { res.push(`${what}: no such top in this court`); continue; }
      const r = start(far, only(m));
      r.run(0.5);
      const a = by(r.sim, m);
      const t = r.run(limit + 0.5, () => { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }, () => r.gates.isOpen(id));
      res.push(`${what} at ${show(at)}: ${r.gates.isOpen(id) ? `open after ${t.toFixed(1)} s` : 'SHUT'}`);
      expect(r.gates.isOpen(id), res[res.length - 1]).toBe(true);
      expect(t).toBeLessThanOrEqual(limit + 0.1);
    }
    if (deck) {
      const at = deck, r = start(inside, only(m));
      r.run(0.5);
      const a = by(r.sim, m);
      r.run(STALL_ALERT_S + STALL_OPEN_S + 35, () => { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }, () => r.gates.isOpen(id));
      res.push(`up on a walk at ${show(at)}: ${r.gates.isOpen(id) ? `OPEN after ${r.sim.time.toFixed(1)} s` : `still shut after ${r.sim.time.toFixed(0)} s`}`);
      expect(r.gates.isOpen(id), res[res.length - 1]).toBe(false);
    }
    if (!above) res.push('above it: no such top in this court');
    else {
      const at = above, r = start(inside, only(m));
      r.run(0.5);
      const a = by(r.sim, m);
      let last = -Infinity, attacks = 0;
      r.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === m) (last = r.sim.time), attacks++; });
      const pin = () => { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); };
      r.run(STALL_ALERT_S - 1, pin, () => r.gates.isOpen(id));
      expect(r.gates.isOpen(id), `gate ${id}: open ${r.sim.time.toFixed(1)} s in with ${m} alive at ${show(at)}`).toBe(false);
      r.run(STALL_OPEN_S + 5, pin, () => r.gates.isOpen(id));
      const fights = r.sim.time - last < STALL_OPEN_S;
      res.push(`above it at ${show(at)}: ${r.gates.isOpen(id) ? `open after ${r.sim.time.toFixed(1)} s` : `shut, ${attacks} attacks, the last ${(r.sim.time - last).toFixed(1)} s ago`}`);
      expect(r.gates.isOpen(id) || fights, res[res.length - 1]).toBe(true);
    }
    console.log(`[proof] gate ${id}, stranded (court middle ${mid.x.toFixed(0)}, ${mid.z.toFixed(0)}): ${res.join('; ')}`);
  });
});
