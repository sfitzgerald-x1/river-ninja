// THE FORECOURT SHRINE IS A PLACE TO REST (the lead's condition for its spot, FORECOURT.shrine): 60 s there and nobody comes, 20 runs of
// 20, however he came to it — he walked in and stopped; a death put him back; a page reload did — with the reds at the ruined gate
// alive, and with them dead and the whites still down. On the built level (seed 1) with the real player, the real five and the stair's
// squad behind the west wall, and the barred gates stepping. (The fight that starts once he sets off is the bench's, not this file's.)
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../../../core/barredGates';
import type { Actor, EnemySpawn } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Rng, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { dropInFlightProjectiles, previousShrinePos, resolveResumePose, resumePlayer, resumePoint, shrinesOf } from '../../../game/resume';
import type { Player } from '../../../mechanics/player';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { ownGates } from './flood.testkit';
import { courtStands } from './templeCourt';

const T = { timeout: 1_800_000 };
const RUNS = 20, REST = 60;
const REDS = 513, WHITES = 514, STAIR = 512;
const BUILT = ownGates(buildJourney(1));
type Foe = Actor & { groupId?: number };
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

function world(at: Vec3, yaw: number, groups: number[]) {
  const L = structuredClone(BUILT);
  L.spawns.player = { ...at };
  L.spawns.playerYaw = yaw;
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Player;
  const gates = new BarredGates(sim, { warn: () => undefined });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: EnemySpawn) => groups.includes(e.groupId)));
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => { const c = raw(input, dt); gates.step(); return c; };
  const foes = () => (sim.actors as Foe[]).filter((a) => a.groupId !== undefined && groups.includes(a.groupId) && a.hp() > 0);
  const still = () => {
    const i = emptyInput(), y = player.view().yaw, p = player.pos;
    i.cameraYaw = y;
    i.cameraPos = { x: p.x - 5 * Math.sin(y), y: p.y + 2.2, z: p.z - 5 * Math.cos(y) };
    i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
    return i;
  };
  const log: string[] = [];
  let t0 = 0;
  const note = (s: string) => void log.push(`${s} at ${(sim.time - t0).toFixed(1)} s`);
  sim.events.on('ambush', (e) => note(`cue of ${e.groupId}`));
  sim.events.on('teleport', (e) => note(`teleport ${e.phase} ${e.actorId}`));
  sim.events.on('enemyTelegraph', (e) => note(`warning by ${e.enemyId}`));
  sim.events.on('playerDamaged', (e) => note(`hurt ${e.amount}`));
  const wait = (s: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) sim.step(still(), FIXED_DT); };
  /** the seconds he stands there; what happened, or '' */
  const rest = (s: number): string => {
    log.length = 0;
    t0 = sim.time;
    for (let n = Math.round(s / FIXED_DT); n > 0; n--) {
      sim.step(still(), FIXED_DT);
      const up = foes().filter((a) => a.awareness() !== 'unaware');
      if (up.length) note(`${up.map((a) => `${a.id} (group ${a.groupId}) ${a.awareness()} at ${show(a.pos)}`).join(', ')}`);
      if (log.length) return log.slice(0, 3).join('; ');
    }
    return '';
  };
  const slay = (g: number) => { for (const a of foes().filter((q) => q.groupId === g)) deliverHit(sim.context(emptyInput(), FIXED_DT), a, makeHit(player as unknown as Actor, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true })); };
  return { L, sim, player, wait, rest, slay, foes };
}

describe('the Forecourt shrine: 60 s of rest, 20 of 20', () => {
  const cp = shrinesOf(BUILT).find((c) => c.name === 'Forecourt shrine')!;
  const pt = resumePoint(BUILT, cp.id, { pos: cp.pos, yaw: 0 });
  /** where a death or a reload puts him: the game's own resolution */
  const back = (w: ReturnType<typeof world>) => resolveResumePose(w.sim.physics, pt, null, cp.pos, previousShrinePos(w.L, pt.shrineId));
  const far = { x: BUILT.spawns.player.x, y: BUILT.spawns.player.y, z: BUILT.spawns.player.z };
  /** each run differs: how far into their rounds the enemies are, and the way he faces (the whites arrive out of his view) */
  const phase = (n: number) => 0.5 + n * 0.45, facing = (n: number) => pt.yaw + (n * 2 * Math.PI) / RUNS;

  /** the way he comes: up the great stair out of the temple's garden; without the garden by the west gap, past the last stair's dead squad */
  const way = courtStands(BUILT) ? [{ x: 0, z: 907 }, { x: 0, z: 913.5 }] : [{ x: -25, z: 910.5 }, { x: -20.5, z: 910.3 }];
  const foot = () => { const y = new Sim(structuredClone(BUILT)).physics.groundHeight(way[0].x, way[0].z, cp.pos.y + 1.5).y; return { ...way[0], y: y + 0.05 }; };

  const ways: Record<string, (n: number, dead: boolean) => ReturnType<typeof world>> = {
    // he walks in and stops at the shrine; for the dead reds, they fall while he rests there
    // (a player who kills them on his feet in the court has his fight at once: the whites rise, as they should)
    'he comes to it and rests': (n, dead) => {
      const w = dead ? world(cp.pos, facing(n), [REDS, WHITES]) : world(foot(), courtStands(BUILT) ? 0 : Math.PI / 2, [REDS, WHITES]);
      w.wait(phase(n));
      if (dead) w.slay(REDS);
      else expect(driveRoute(w.sim, w.player, [...way, { x: cp.pos.x, z: cp.pos.z }], { legTimeout: 10, arrive: 0.25 }).failure).toBeNull();
      return w;
    },
    'a death puts him back': (n, dead) => {
      const w = world(far, 0, dead ? [WHITES, STAIR] : [REDS, WHITES, STAIR]);
      w.wait(phase(n));
      dropInFlightProjectiles(w.sim);
      resumePlayer(w.player, back(w).pos, w.sim.context(emptyInput(), FIXED_DT));
      return w;
    },
    'a page reload does': (n, dead) => world(cp.pos, facing(n), dead ? [WHITES, STAIR] : [REDS, WHITES, STAIR]),
  };

  // Trial 0 proves each distinct route on PRs; Nightly also runs every original phase/facing from 1 to 19.
  const batches = [[0, 1, ''], [1, RUNS, ' (19 repeat trials)']] as const;
  for (const [way, make] of Object.entries(ways))
    for (const dead of [false, true]) for (const [start, end, label] of batches)
      it(`${way}, the reds ${dead ? 'dead' : 'alive'}${label}`, T, () => {
        const bad: string[] = [];
        let off = 0;
        for (let n = start; n < end; n++) {
          const w = make(n, dead);
          expect(w.foes().filter((a) => a.groupId === REDS).length, 'reds standing').toBe(dead ? 0 : 2);
          expect(w.foes().filter((a) => a.groupId === WHITES).length, 'whites standing').toBe(3);
          const what = w.rest(REST);
          off = Math.max(off, Math.hypot(w.player.pos.x - cp.pos.x, w.player.pos.z - cp.pos.z));
          if (what) bad.push(`run ${n}: ${what}`);
        }
        const count = end - start;
        console.log(`FORECOURT REST ${way}, reds ${dead ? 'dead' : 'alive'}: ${count - bad.length} of ${count} quiet for ${REST} s; at most ${off.toFixed(2)} m from the shrine's spot${bad.length ? ` | ${bad.slice(0, 3).join(' | ')}` : ''}`);
        expect(off).toBeLessThan(0.6);
        expect(bad).toEqual([]);
      });

  // (with the reds dead his first 4 m from the spot raise the whites, by the contract: that row is his fight, not his rest)
  for (const [start, end, label] of batches) it(`put back there, the reds alive, he walks the shrine's open ground (3 m round it) for ${REST} s: none of the five notices him${label}`, T, () => {
    const bad: string[] = [];
    let steps = 0, reach = 0;
    for (let n = start; n < end; n++) {
      const w = world(far, 0, [REDS, WHITES, STAIR]), rng = new Rng(0x5e17 + n * 977), ph = w.sim.physics;
      w.wait(phase(n));
      resumePlayer(w.player, back(w).pos, w.sim.context(emptyInput(), FIXED_DT));
      const seen = () => w.foes().filter((a) => a.awareness() !== 'unaware');
      const t0 = w.sim.time;
      while (w.sim.time - t0 < REST && !seen().length) {
        const a = rng.next() * 2 * Math.PI, d = 3 * Math.sqrt(rng.next()), q = { x: cp.pos.x + d * Math.sin(a), z: cp.pos.z + d * Math.cos(a) };
        // (ground he can walk straight to, on the court's floor)
        if (ph.raycast({ ...cp.pos, y: cp.pos.y + 0.6 }, { x: q.x, y: cp.pos.y + 0.6, z: q.z }) || Math.abs(ph.groundHeight(q.x, q.z, cp.pos.y + 1).y - cp.pos.y) > 0.4) { w.wait(FIXED_DT); continue; }
        driveRoute(w.sim, w.player, [{ x: w.player.pos.x, z: w.player.pos.z }, q], { legTimeout: 1.5, arrive: 0.4, onStep: () => { steps++; reach = Math.max(reach, Math.hypot(w.player.pos.x - cp.pos.x, w.player.pos.z - cp.pos.z)); return seen().length ? 'seen' : null; } });
      }
      if (seen().length) bad.push(`run ${n}: ${(w.sim.time - t0).toFixed(1)} s in, he at ${show(w.player.pos)}, by ${seen().map((a) => `${a.id} (group ${a.groupId})`).join(', ')}`);
    }
    const count = end - start;
    console.log(`FORECOURT REST walking the open ground, reds alive: ${count - bad.length} of ${count} unnoticed for ${REST} s; ${steps} steps walked, up to ${reach.toFixed(2)} m off${bad.length ? ` | ${bad.slice(0, 4).join(' | ')}` : ''}`);
    expect(reach).toBeGreaterThan(2);
    expect(bad).toEqual([]);
  });
});
