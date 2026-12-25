// Start at the end of the approach, beside the player, not at the top of the tower.
// Pin both versions of the stones so the narrow control survives a wider summer.
import { beforeAll, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import * as palaceGround from '../../world/palaceGround';
import { setActiveActGround, setStandsBy } from '../shared/battle';
import { inPicture } from '../shared/perception';
import { H, HEAVY_AI } from './heavy';
import { alertOn, at, setup } from './testkit';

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

const stones = [
  { x: 80.6, z: 847, rise: 1.3, narrow: [80, 846.4, 81.2, 847.6], wide: [80, 845.75, 81.5, 848.25] },
  { x: 83.4, z: 844.24, rise: 4.8, narrow: [82.8, 843.64, 84, 844.84], wide: [82.8, 843.3, 84.3, 845.8] },
  { x: 90.74, z: 851.3, rise: 8.3, narrow: [90.14, 850.65, 91.34, 851.85], wide: [89.9, 850.4, 92.4, 851.85] },
];
let level: Level;
beforeAll(() => {
  if (NO_COURT) return;
  const built = buildCourt();
  level = built.level;
  // Already pursuing: measure the first warning, not the time stationed on the tower.
  level.battles = [{ ...built.battle, towerHold: undefined }];
}, 120_000);

function tower(width: 'narrow' | 'wide', lawn: number) {
  const solids = level.solids.map(s => {
    if (s.tag !== 'garden-ledge') return s;
    const stone = stones.find(({ x, z }) => s.box.min.x <= x && x <= s.box.max.x && s.box.min.z <= z && z <= s.box.max.z);
    if (!stone) return s;
    const [x0, z0, x1, z1] = stone[width], y = lawn + stone.rise;
    return { ...s, box: box3(x0, y - 0.35, z0, x1, y, z1) };
  });
  return { ...level, solids };
}

function camera(p: Vec3, h: Vec3) {
  const dx = h.x - p.x, dz = h.z - p.z, dy = h.y - p.y - 0.2;
  const flat = Math.hypot(dx, dz), d = Math.hypot(flat, dy);
  return { ...emptyInput(), aspect: 16 / 9, fovY: Math.PI / 3,
    cameraYaw: Math.atan2(dx, dz), cameraPitch: -Math.asin(dy / d),
    cameraPos: at(p.x - 4 * dx / flat, p.y + 2.2, p.z - 4 * dz / flat), aimDir: at(dx / d, dy / d, dz / d) };
}

for (const orbit of [false, true]) it.skipIf(NO_COURT).each([
  ['narrow', 0, 80.69, 849.15], ['narrow', 1, 82.43, 846.31], ['narrow', 2, 88.56, 851],
  ['wide', 0, 80.54, 849.21], ['wide', 1, 82.43, 846.31], ['wide', 2, 88.61, 850.97],
  ['south', 3, 46.72, 874.26], ['north', 4, 46.72, 881.74],
] as const)(`first warning, ${orbit ? 'tracking' : 'fixed'} camera: %s %i`, (width, index, x, z) => {
  const post = level.spawns.enemies.find(s => s.id === 3110)!;
  const b = level.battles![0], lawn = b.leaps![0].low.y;
  const q = stones[index] ?? { x: 45.45, z: index === 3 ? 872.5 : 883.5, rise: 2.7 };
  const player = at(q.x, lawn + q.rise + 0.001, q.z);
  const start = at(x, lawn + (index < 3 ? index * 3.5 : 3.6) + 0.001, z);
  const world = width === 'wide' || width === 'narrow' ? tower(width, lawn) : level;
  const w = setup([{ ...post, pos: { ...start }, yaw: Math.atan2(q.x - x, q.z - z) }], { ...player }, world);
  const h = w.heavies[0], physics = w.sim.physics;
  expect(physics.groundHeight(q.x, q.z, player.y + 0.1).y).toBeCloseTo(player.y, 2);
  setActiveActGround(physics, b.groupId, b.acts![1].ground!);
  setStandsBy(physics, h.id, true);
  w.step();
  setStandsBy(physics, h.id, false);
  const fixed = camera(player, start), t0 = w.sim.time;
  let warning = Infinity, hit = Infinity, walked = 0, distanceAtWarning = 0;
  const progress = [0];
  let leastGain = Infinity;
  for (let k = 0; k < 30 / FIXED_DT; k++) {
    Object.assign(w.player.pos, player);
    Object.assign(w.player.vel, at(0, 0, 0));
    w.player.health.hp = w.player.health.max;
    if (k % 30 === 0) alertOn(w, h);
    const input = orbit ? camera(player, h.pos) : fixed;
    const prev = { ...h.pos };
    w.step(input);
    if (!Number.isFinite(warning)) {
      walked += distXZ(prev, h.pos);
      // No credit for pacing back and forth: a four-second wait needs two
      // metres of net movement, even before the stricter deadline below.
      const distance = distXZ(start, h.pos);
      if (h.view().telegraph) {
        distanceAtWarning = distance;
        warning = w.sim.time - t0;
        for (const dy of [0.15, H - 0.1]) expect(inPicture({ ...w.ctx(), input }, { ...prev, y: prev.y + dy })).toBe(true);
      } else {
        const earlier = progress[progress.length - Math.round(4 / FIXED_DT)];
        if (earlier !== undefined) leastGain = Math.min(leastGain, distance - earlier);
        progress.push(distance);
      }
    }
    if (w.events('hit', e => e.attackerId === h.id && e.targetId === w.player.id).length) { hit = w.sim.time - t0; break; }
  }
  console.log('FOOT', width, index + 1, orbit ? 'tracking' : 'fixed', 'warn', warning.toFixed(2), 'hit', hit.toFixed(2), 'walked', walked.toFixed(2), 'net', distanceAtWarning.toFixed(2));
  expect(warning).toBeGreaterThanOrEqual(HEAVY_AI.joinHold - 1e-8);
  expect(warning).toBeLessThanOrEqual(4);
  expect(hit).toBeLessThanOrEqual(30);
  expect(leastGain).toBeGreaterThanOrEqual(2);
}, 60_000);
