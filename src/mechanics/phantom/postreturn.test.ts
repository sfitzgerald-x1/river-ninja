// BACK AT ITS POST (withdrawnMax) AND HE IS BESIDE IT: a court's white that found no arrival spot for 30 s comes back on foot. Here the
// arrival search finds nothing by decree (and nothing else is changed), beside every white's post on the built palace.
import { afterEach, describe, expect, it, vi } from 'vitest';
const NO_ARRIVAL = vi.hoisted(() => ({ on: false }));
vi.mock('./appear', async (orig) => {
  const m = (await orig()) as B;
  return { ...m, searchAppearPoint: (...a: B[]) => (NO_ARRIVAL.on ? { ...m.searchAppearPoint(...a), chosen: null } : m.searchAppearPoint(...a)) };
});
import { courtFloorOf } from '../../core/barredGates';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { bodyFree, searchAppearPoint } from './appear';
import { setupReal, upOf } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const COURTS = [502, 507, 514, 517], T = { timeout: 600_000 };
const L = buildJourney(1), ph = new PhysicsWorld(L), UP = upOf(L);
afterEach(() => void (NO_ARRIVAL.on = false));
/** on its feet in its court: he can meet it */
const back = (h: B) => h.alive() && !h.withdrawn() && h.seq === 'none' && !h.view().untargetable;

describe('a court’s white back at its post on foot', () => {
  // HE WAITS FOR IT AT ITS POST: the easiest target it will ever have (the Mechanics Lead). Every white of the four courts, alone, he
  // 1.2, 2 and 3 m from its post; no arrival spot anywhere while it lasts (as the level stands there always is one: then it never needs
  // its post at all, and cuts him within 5 s of withdrawing).
  it('back at its post with him beside it: every court white is on its feet again 31.3 s after it withdrew, no cut without its full warning (as the level stands it cuts him within 5 s)', T, () => {
    const slow: string[] = [], steps = new Map<string | null, number>();
    let uncut = 0, worst = 0, soonest = Infinity, n = 0, usual = 0;
    for (const e of L.spawns.enemies.filter((q) => COURTS.includes(q.groupId!)))
      for (const d of [1.2, 2, 3]) for (const f of [0, 1, 2, 3]) for (const none of [true, false]) {
        NO_ARRIVAL.on = false;
        const yaw = (f * Math.PI) / 2, w = setupReal([e], { x: e.pos.x, y: e.pos.y + 0.01, z: e.pos.z - 12 }, L, yaw) as B, h = w.phantoms[0], cam = new ThirdPersonCamera(), at = { x: e.pos.x + d * Math.cos(yaw), z: e.pos.z + d * Math.sin(yaw) };
        const g = ph.groundHeight(at.x, at.z, e.pos.y + 1), box = e.ambush!.leash!;
        if (at.x < box.min.x || at.x > box.max.x || at.z < box.min.z || at.z > box.max.z) continue; // (outside its court it lets him go)
        if (Math.abs(g.y - e.pos.y) > 0.4 || !bodyFree({ physics: ph, actors: [], level: L } as B, { ...at, y: g.y + 0.01 }, []) || (!none && d !== 2)) continue;
        Object.assign(w.player.health, { max: 999, hp: 999 });
        let there = false;
        const step = () => {
          const i = scriptedInput([], [], [], yaw);
          cam.yaw = yaw;
          if (there) Object.assign(w.player.pos, at);
          cam.follow(w.player.pos, FIXED_DT, w.sim.physics);
          Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
          w.step(i);
        };
        cam.snap(w.player.pos, yaw);
        step();
        h.notice(w.ctx(), { ...w.player.pos }, 'group');
        for (let k = 0; k < 600 && !(h.alive() && h.seq === 'none' && !h.view().untargetable && h.awareness() === 'alert'); k++) step();
        Object.assign(w.player.pos, at, { y: g.y + 0.01 });
        there = true;
        step();
        h.perchOut(w.ctx());
        NO_ARRIVAL.on = none; // (the arrival search alone: its leaps on foot land as they would)
        const t0 = w.sim.time;
        let cue = -1, back = -1, tell = -1, cut = -1;
        w.sim.events.on('ambush', () => cue < 0 && (cue = w.sim.time));
        w.sim.events.on('enemyTelegraph', () => tell < 0 && (tell = w.sim.time));
        w.sim.events.on('hit', (q: B) => q.targetId === w.player.id && cut < 0 && (cut = w.sim.time));
        for (let k = 0; k < 60 * 60 && cut < 0; k++) {
          step();
          if (back < 0 && !h.withdrawn() && h.seq === 'none') back = w.sim.time;
        }
        if (!none) {
          usual = Math.max(usual, cut < 0 ? Infinity : cut - t0);
          continue;
        }
        n++;
        if (cut >= 0) worst = Math.max(worst, cut - t0);
        steps.set(h.returnStep, (steps.get(h.returnStep) ?? 0) + 1);
        if (cut >= 0) soonest = Math.min(soonest, cut - cue);
        if (cut < 0) uncut++;
        if (back < 0 || back - t0 > 31.6 || (cut >= 0 && cut - tell < 0.8 - 1e-6)) slow.push(`#${e.id} ${d} m, ${f * 90}°: back ${(back - t0).toFixed(1)}, warning +${(tell - back).toFixed(2)}, cut +${(cut - tell).toFixed(2)}`);
      }
    console.log(`[beside] ${n} stands beside the nine posts with no arrival spot: back by ${[...steps].map(([q, k]) => `${q} ${k}`).join(', ')}; not cut in 60 s ${uncut}, the others at most ${worst.toFixed(2)} s after it withdrew, its cut at least ${soonest.toFixed(2)} s after its cue; as the level is, the cut comes at most ${usual.toFixed(2)} s after it withdrew; faults ${slow.length}: ${slow.slice(0, 8).join(' · ')}`);
    expect(slow).toEqual([]);
    expect(usual).toBeLessThan(6);
  });

  it('wherever he stands in the four courts, floor or deck, there is a way back for each of their whites; and never its post in his line where it needs one (facing any way of eight, no arrival spot)', T, () => {
    let lasts = 0;
    const steps = new Map<string, number>(), last: string[] = [], none: string[] = [], ms: number[] = [];
    for (const g of COURTS) {
      const es = L.spawns.enemies.filter((q) => q.groupId === g), box = es[0].ambush!.leash!, w = setupReal(es, { x: es[0].pos.x, y: es[0].pos.y + 0.01, z: es[0].pos.z - 6 }, L) as B;
      w.step();
      const c = L.barredGates!.find((q) => q.groups.includes(g))?.court;
      if (c) courtFloorOf(w.sim.physics, c); // (made at load in the game)
      for (let x = box.min.x + 0.75; x < box.max.x; x += 2.5) for (let z = box.min.z + 0.75; z < box.max.z; z += 2.5) {
        const seen = new Set<number>();
        for (const from of [1, 5, 12]) {
          const y = ph.groundHeight(x, z, es[0].pos.y + from).y, him = { x, y: y + 0.01, z };
          if (seen.has(y) || y < es[0].pos.y - 1 || !bodyFree({ physics: ph, actors: [], level: L } as B, him, [])) continue;
          seen.add(y);
          Object.assign(w.player.pos, him);
          for (const h of w.phantoms as B[]) {
            const t = performance.now(), r = h.postReturn(w.ctx(), him), k = r ? h.returnStep : 'none';
            ms.push(performance.now() - t);
            steps.set(k, (steps.get(k) ?? 0) + 1);
            const needs = () => {
              h.know({ ...him }, { x: 0, y: 0, z: 0 }, w.sim.time);
              for (let f = 0; f < 8; f++) {
                Object.defineProperty(w.player, 'yaw', { configurable: true, get: () => (f * Math.PI) / 4 });
                if (!searchAppearPoint(w.ctx(), h, w.player, him, h.id * 1000 + f, h.appearFilter()).chosen) return true;
              }
              return false;
            };
            if (k === 'last') lasts++;
            if (k === 'last' && needs()) last.push(`#${h.id} from (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
            if (k === 'none' && Math.hypot(x - h.post.x, z - h.post.z) > 1.2) none.push(`#${h.id} from (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
          }
        }
      }
    }
    ms.sort((p, q) => p - q);
    console.log(`[ways back] ${[...steps].map(([q, k]) => `${q} ${k}`).join(', ')}; the search took ${ms[ms.length >> 1].toFixed(2)} ms (median), ${ms[Math.floor(ms.length * 0.99)].toFixed(1)} (99 %), ${ms[ms.length - 1].toFixed(1)} at most | its post in his line ${lasts} times, needed ${last.length}: ${last.slice(0, 12).join(' · ')} | none: ${none.slice(0, 12).join(' · ')}`);
    expect(none).toEqual([]);
    expect(last).toEqual([]);
  });

  // HE GOES LOOKING FOR IT (the Captain): the gate's call changes nothing for one that holds its place, so walking up to it must.
  it('he rests on W2’s west stair top, both whites back and holding out of his sight; he walks up to one: it strikes him before he is at it, with its full warning', T, () => {
    const es = L.spawns.enemies.filter((q) => q.groupId === 502), top = { x: -29.25, y: 70.24 + UP, z: 817.25 }, out: string[] = [];
    for (const which of [0, 1]) {
      NO_ARRIVAL.on = false;
      const w = setupReal(es, { x: -29.25, y: 68.02 + UP, z: 806 }, L, 0) as B, p = w.player, W = w.phantoms as B[], cam = new ThirdPersonCamera(), h = W[which];
      Object.assign(p.health, { max: 999, hp: 999 });
      let yaw = 0;
      const step = (at?: B) => {
        const i = scriptedInput([], [], [], yaw);
        if (at) (Object.assign(p.pos, at), Object.assign(p.vel, { x: 0, y: 0, z: 0 }));
        cam.yaw = yaw;
        cam.follow(p.pos, FIXED_DT, w.sim.physics);
        Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
        w.step(i);
      };
      cam.snap(p.pos, yaw);
      step();
      W[0].notice(w.ctx(), { ...p.pos }, 'group');
      for (let k = 0; k < 900 && !W.every((q) => q.alive() && q.seq === 'none' && q.awareness() === 'alert'); k++) step();
      NO_ARRIVAL.on = true; // (as from up there: but down on the floor too, so that only its strikes on foot are left)
      step(top);
      for (const q of W) q.perchOut(w.ctx());
      for (let k = 0; k < 45 * 60 && !W.every((q) => q.holding); k++) step(top);
      expect(W.map((q) => q.holding), 'both hold their places').toEqual([true, true]);
      for (let k = 0; k < 10 * 60; k++) step(top);
      expect(W.map((q) => q.holding && !q.withdrawn()), 'and still do 10 s later').toEqual([true, true]);
      // (from its post, on the yard's floor, straight to where it holds, at a walk)
      const from = { ...h.post }, to = { ...h.pos }, d = Math.hypot(to.x - from.x, to.z - from.z);
      const t0 = w.sim.time;
      let tell = -1, cut = -1, gone = -1;
      w.sim.events.on('enemyTelegraph', () => tell < 0 && (tell = w.sim.time - t0));
      w.sim.events.on('hit', (q: B) => q.targetId === p.id && cut < 0 && (cut = w.sim.time - t0));
      yaw = Math.atan2(to.x - from.x, to.z - from.z);
      for (let k = 0; k < 12 * 60 && cut < 0; k++) {
        const s = Math.min(1, (k * FIXED_DT * 3) / d), x = from.x + (to.x - from.x) * s, z = from.z + (to.z - from.z) * s;
        step({ x, y: ph.groundHeight(x, z, from.y + 1).y + 0.01, z });
        if (gone < 0 && h.withdrawn()) gone = w.sim.time - t0;
      }
      out.push(`#${h.id} held at (${to.x.toFixed(1)}, ${to.y.toFixed(1)}, ${to.z.toFixed(1)}), ${d.toFixed(1)} m to walk: warning after ${tell.toFixed(2)} s, cut after ${cut.toFixed(2)} s, it withdrew ${gone < 0 ? 'never' : `after ${gone.toFixed(2)} s`}`);
      console.log(`[walk up] ${out[out.length - 1]}`);
      expect(tell, out[out.length - 1]).toBeGreaterThanOrEqual(0);
      expect(cut - tell, out[out.length - 1]).toBeGreaterThanOrEqual(0.8 - 1e-6);
      expect(cut, out[out.length - 1]).toBeLessThanOrEqual(9);
    }
  });

  // TWO OF THEM, ONE HIDING PLACE (the combat coder's rest, 1 of 162 in the drill yard on a4e3aa8d): both withdrew 0.4 s apart, both
  // announced (−31.0, 68, 816.6), the second was turned away as its portal should have opened and was gone for 60.8 s.
  // The garden's one late rest of 323 (the palace owner, a4e3aa8d): the same 60.8 s, on the moat's bank; his facing not given: all eight.
  for (const [group, spot, yaw] of [
    [502, { x: 46.75, y: 69.52 + UP, z: 814.75 }, 2.514204],
    ...Array.from({ length: 8 }, (_, k) => [507, { x: -22.9, y: 67.12 + UP, z: 858.4 }, (k * Math.PI) / 4] as const),
  ] as const)
  it(`the whites of ${group} withdraw while he rests at (${spot.x}, ${spot.y}, ${spot.z}) facing ${yaw.toFixed(2)}: no two returns announced at one place; none is away for over 34.6 s (30, one retry of 3, the 1.6 of its warning), and one of them is back within 40 s; never more than two cues in a row without an arrival`, T, () => {
    const es = L.spawns.enemies.filter((q) => q.groupId === group);
    const w = setupReal(es, spot, L, yaw) as B, p = w.player, W = w.phantoms as B[], cam = new ThirdPersonCamera(), cues: B[] = [], since = new Map<number, number>();
    Object.assign(p.health, { max: 999, hp: 999 });
    let most = 0, clash = 0, none = 0, alone = 0, row = 0;
    const empty = new Map<number, number>();
    w.sim.events.on('ambush', (e: B) => {
      if (cues.some((c) => w.sim.time - c.t < 2 && Math.hypot(c.x - e.pos.x, c.z - e.pos.z) < 0.7)) clash++;
      cues.push({ t: w.sim.time, ...e.pos });
    });
    cam.snap(p.pos, yaw);
    for (let k = 0; k < 215 * 60; k++) {
      const i = scriptedInput([], [], [], yaw);
      if (Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z) > 0.5 || Math.abs(p.pos.y - spot.y) > 0.8) (Object.assign(p.pos, spot), Object.assign(p.vel, { x: 0, y: 0, z: 0 }));
      cam.yaw = yaw;
      cam.follow(p.pos, FIXED_DT, w.sim.physics);
      Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
      w.step(i);
      if (k === 5) W[0].notice(w.ctx(), { ...p.pos }, 'group');
      none = W.some((h) => back(h)) ? 0 : none + FIXED_DT;
      alone = Math.max(alone, none);
      for (const h of W) (back(h) && empty.set(h.id, h.emptyCues), (row = Math.max(row, h.emptyCues - (empty.get(h.id) ?? 0))));
      for (const h of W)
        if (!h.withdrawn()) since.delete(h.id);
        else {
          if (!since.has(h.id)) since.set(h.id, w.sim.time);
          most = Math.max(most, w.sim.time - since.get(h.id)!);
        }
    }
    console.log(`[two] ${group} facing ${yaw.toFixed(2)}: ${cues.length} cues, ${clash} at a place a mate had just announced; the longest one was away ${most.toFixed(1)} s, both at once ${alone.toFixed(1)} s; cues without an arrival ${W.map((h) => h.emptyCues).join(' + ')}, ${row} in a row`);
    expect([clash, most <= 34.6, alone <= 40, row <= 2]).toEqual([0, true, true, true]);
  });
});
