// BACK AT ITS POST (withdrawnMax) AND HE IS BESIDE IT: a court's white that found no arrival spot for 30 s comes back on foot. Here the
// arrival search finds nothing by decree (and nothing else is changed), beside every white's post on the built palace.
import { afterEach, describe, expect, it, vi } from 'vitest';
const NO_ARRIVAL = vi.hoisted(() => ({ on: false }));
vi.mock('./appear', async (orig) => {
  const m = (await orig()) as B;
  return { ...m, searchAppearPoint: (...a: B[]) => (NO_ARRIVAL.on ? { ...m.searchAppearPoint(...a), chosen: null } : m.searchAppearPoint(...a)) };
});
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { bodyFree } from './appear';
import { setupReal } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const COURTS = [502, 507, 514, 517], T = { timeout: 600_000 };
const L = buildJourney(1), ph = new PhysicsWorld(L);
afterEach(() => void (NO_ARRIVAL.on = false));

describe('a court’s white back at its post on foot', () => {
  // HE WAITS FOR IT AT ITS POST: the easiest target it will ever have (the Mechanics Lead). Every white of the four courts, alone, he
  // 1.2, 2 and 3 m from its post; no arrival spot anywhere while it lasts (as the level stands there always is one: then it never needs
  // its post at all, and cuts him within 5 s of withdrawing).
  it('back at its post with him beside it: every court white strikes him within 2.5 s of standing there, with its full warning', T, () => {
    const slow: string[] = [];
    let worst = 0, soonest = Infinity, n = 0, usual = 0;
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
        for (let k = 0; k < 40 * 60 && cut < 0; k++) {
          step();
          if (back < 0 && !h.withdrawn() && h.seq === 'none') back = w.sim.time;
        }
        if (!none) {
          usual = Math.max(usual, cut < 0 ? Infinity : cut - t0);
          continue;
        }
        n++;
        worst = Math.max(worst, tell < 0 ? Infinity : tell - back);
        if (cut >= 0) soonest = Math.min(soonest, cut - cue);
        if (tell < 0 || cut < 0 || tell - back > 2.5 || cut - tell < 0.8 - 1e-6) slow.push(`#${e.id} ${d} m, ${f * 90}°: back ${(back - t0).toFixed(1)}, warning +${(tell - back).toFixed(2)}, cut +${(cut - tell).toFixed(2)}`);
      }
    console.log(`[beside] ${n} stands beside the nine posts with no arrival spot: its warning begins at most ${worst.toFixed(2)} s after it stands there, its cut at least ${soonest.toFixed(2)} s after its cue; as the level is, the cut comes at most ${usual.toFixed(2)} s after it withdrew; faults ${slow.length}: ${slow.slice(0, 8).join(' · ')}`);
    expect(slow).toEqual([]);
    expect(usual).toBeLessThan(6);
  });
});
