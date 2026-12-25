// A walkable deck over passable lawn: the one-floor planner saw only the lawn. Use the
// actual summer tower, west stair, rails and battle strip; only the knight is alive.
import { beforeAll, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type Level } from '../../core/contract';
import { dist3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import * as palaceGround from '../../world/palaceGround';
import { BATTLE } from '../enemies/battle';
import { setActiveActGround } from '../shared/battle';
import { alertOn, setup } from './testkit';

// The summer court and its groups land in other pieces: these rows are skipped until both files are here, then run by themselves.
const court = Object.values(import.meta.glob('../../world/journey/palace/courtBattle.testkit.ts', { eager: true }))[0] as { courtLevel(seed: number, groups: boolean): Level } | undefined;
const garden = Object.values(import.meta.glob('../../world/journey/palace/gardenGroups.ts', { eager: true }))[0] as { placeGardenGroups(level: Level): Battle } | undefined;
const templeCourt = Object.values(import.meta.glob('../../world/journey/palace/templeCourt.ts', { eager: true }))[0] as { TEMPLE_COURT_ON: { on: boolean } } | undefined;
const NO_COURT = !court || !garden;
/** The court is off as shipped: on while this level is built, then as it was. */
function buildCourt(): { level: Level; battle: Battle } {
  const switches = [HALL_FIRST_ON, templeCourt!.TEMPLE_COURT_ON, (palaceGround as unknown as { TEMPLE_COURT_GROUND_ON: { on: boolean } }).TEMPLE_COURT_GROUND_ON];
  const before = switches.map((s) => s.on);
  try {
    for (const s of switches) s.on = true;
    const level = court!.courtLevel(1, false);
    return { level, battle: garden!.placeGardenGroups(level) };
  } finally { switches.forEach((s, i) => { s.on = before[i]; }); }
}

let level: Level;
beforeAll(() => {
  if (NO_COURT) return;
  const built = buildCourt();
  level = built.level;
  // The 30 s budget starts on release. Keep the same unheld route as the original control.
  level.battles = [{ ...built.battle, towerHold: undefined }];
}, 120_000);

it.skipIf(NO_COURT).each([['west deck', 48.5, 877.75], ['south arm', 50.5, 868.75]] as const)(
  'the knight walks to spring’s %s and warns within 30 s', (name, x, z) => {
    const post = level.spawns.enemies.find(e => e.class === 'heavy' && e.id === 3110)!;
    const battle = level.battles![0], leaps = battle.leaps!;
    const top = leaps[leaps.length - 1].high, lawn = leaps[0].low.y;
    const y = new PhysicsWorld(level).groundHeight(x, z, lawn + 4).y;
    expect(y - lawn).toBeCloseTo(3.6, 1);
    const spot = { x, y: y + 0.001, z };
    const w = setup([{ ...post, pos: { ...top, y: top.y + 0.001 } }], spot, level);
    const h = w.heavies[0];
    const path = h as unknown as { climbRoute: Vec3[] | null; climbIdx: number };
    // Without an active act only the entrance mark counts, not the strip round summer.
    setActiveActGround(w.sim.physics, battle.groupId, battle.acts![1].ground!);
    w.step();
    const start = w.sim.time, window = Math.round(4 / FIXED_DT);
    let beside = Infinity, warned = Infinity, leastGain = Infinity, longest = 0;
    let nearest = Infinity, last = 0, straightGap = 0;
    let route: Vec3[] | null = null;
    const remaining: number[] = [];
    for (let i = 0; i < 30 / FIXED_DT; i++) {
      Object.assign(w.player.pos, spot);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      w.player.health.hp = w.player.health.max;
      if (i % Math.round(BATTLE.tellSec / FIXED_DT) === 0) alertOn(w, h);
      w.step();
      const t = w.sim.time - start, d = dist3(h.pos, spot);
      // Garrison's direct-distance counter can stall on the way round to a stair.
      if (d < nearest - 0.25) { nearest = d; last = t; }
      straightGap = Math.max(straightGap, t - last);
      // Compare every four-second window on the same route, not unrelated plans.
      if (path.climbRoute !== route) { route = path.climbRoute; remaining.length = 0; }
      if (route) {
        longest = Math.max(longest, route.length);
        let left = 0, from = h.pos;
        for (let j = path.climbIdx; j < route.length; j++) {
          left += dist3(from, route[j]);
          from = route[j];
        }
        if (remaining.length >= window) leastGain = Math.min(leastGain, remaining[remaining.length - window] - left);
        remaining.push(left);
      }
      if (distXZ(h.pos, spot) <= 3 && Math.abs(h.pos.y - y) < 0.5) beside = Math.min(beside, t);
      if (h.view().telegraph) warned = Math.min(warned, t);
      if (Number.isFinite(beside) && Number.isFinite(warned)) break;
    }
    console.log(`[${name}] beside ${beside.toFixed(2)} s, warned ${warned.toFixed(2)} s; ${longest} waypoints, least progress ${leastGain.toFixed(2)} m/4 s, straight-line gap ${straightGap.toFixed(2)} s`);
    expect(beside).toBeLessThanOrEqual(30);
    expect(warned).toBeLessThanOrEqual(30);
    expect(Number.isFinite(leastGain)).toBe(true);
    expect(leastGain).toBeGreaterThanOrEqual(2);
  }, 60_000,
);
