// THE SUMMER MAZE's RIGHT PATH, run past: how many of its two bandit camps' six men are awake at once behind a player who does not stop, and
// what it costs him. The camps keep apart by where they stand (the design lead: bandits get no ground of their own): a bandit follows
// until he loses the player from sight, looks for him for 5 s and goes home, so what counts between the camps is the broken line.
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { GameEye } from '../../mechanics/combat/fighter';
import { buildJourney } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD_ON } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type XZ = readonly [number, number];
/** in the order he meets them */
const CAMPS = [[2043, 2044, 2045], [2040, 2041, 2042]] as const;
const SIX: readonly number[] = CAMPS.flat();
const MIN = 600_000;

/** the road outside the wall, and the right path up to the River shrine */
const OUT: readonly XZ[] = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
const SHRINE: XZ = TOWN_FIGHTS.shrines.outside.at;
const THROUGH: readonly XZ[] = [...OUT.slice(0, OUT.findIndex(([, z]) => z > SHRINE[1] - 1)), SHRINE];

const levels = new Map<number, Level>();
/** each level is built once; every scene plays on a copy of it. The switches are read by the build alone */
function level(seed: number): Level {
  const have = levels.get(seed);
  if (have) return have;
  const switches: { on: boolean }[] = [SUMMER_TOWN_ON, SUMMER_WOOD_ON, FALLS_HILL_ON, RING_GROUND_ON];
  const were = switches.map((s) => s.on);
  try {
    for (const s of switches) s.on = true;
    const l = buildJourney(seed);
    levels.set(seed, l);
    return l;
  } finally {
    switches.forEach((s, k) => { s.on = were[k]; });
  }
}
const spawnOf = (l: Level, id: number) => l.spawns.enemies.find((e) => e.id === id)!;

/** forward toward (x, z), at his pace */
function toward(p: Vec3, x: number, z: number, pace: 'run' | 'sprint', t: number): InputState {
  const inp = emptyInput();
  inp.cameraYaw = Math.atan2(x - p.x, z - p.z);
  inp.move = { x: 0, y: 1 };
  inp.down.forward = true;
  if (pace === 'sprint') { inp.down.sprint = true; inp.held.sprint = t; }
  return inp;
}
/** One pass along the right path to the River shrine, `delay` steps after the start. He strikes nobody and dodges nothing. */
function pass(seed: number, pace: 'run' | 'sprint', delay: number) {
  const L = structuredClone(level(seed));
  const [from, look] = THROUGH;
  const ph = new PhysicsWorld(L);
  L.spawns.player = { x: from[0], y: ph.groundHeight(from[0], from[1], ph.terrainHeight(from[0], from[1]) + 1).y, z: from[1] };
  L.spawns.playerYaw = Math.atan2(look[0] - from[0], look[1] - from[1]);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => SIX.includes(e.id)));
  const foes = (sim.actors as Actor[]).filter((a) => SIX.includes(a.id));
  expect(foes.map((a) => a.id).sort()).toEqual([...SIX].sort());
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  const r = { there: false, secs: 0, hits: 0, lost: 0, most: 0, who: '', at: '', woke: new Set<number>(), together: 0, last: 0 };
  sim.events.on('playerDamaged', (e) => { r.hits++; r.lost += e.amount; });
  /** per man: m along his way where he woke, and where he gave him up; how near he was then */
  const story = new Map(SIX.map((id) => [id, { up: false, says: [] as string[] }]));
  let gone = 0;
  let was = { ...(player.pos as Vec3) };
  const step = (i: InputState | null) => {
    sim.step(eye.see(i), FIXED_DT);
    gone += Math.hypot(player.pos.x - was.x, player.pos.z - was.z);
    was = { ...player.pos };
    for (const a of foes) {
      const m = story.get(a.id)!;
      const up = a.alive() && a.awareness() !== 'unaware';
      if (up === m.up) continue;
      m.up = up;
      m.says.push(`${up ? 'up' : 'down'} at ${gone.toFixed(0)} m (${Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z).toFixed(0)} m off)`);
    }
    const up = foes.filter((a) => a.alive() && a.awareness() !== 'unaware').map((a) => a.id);
    for (const id of up) r.woke.add(id);
    if (CAMPS.every((c) => c.some((id) => up.includes(id)))) r.together += FIXED_DT; // (men of both camps at once)
    if (up.length) r.last = sim.time;
    if (up.length > r.most) [r.most, r.who, r.at] = [up.length, up.join('+'), `(${player.pos.x.toFixed(0)}, ${player.pos.z.toFixed(0)})`];
  };
  for (let k = 0; k < delay; k++) step(null);
  const t0 = sim.time;
  let n = 0;
  walk: for (const [x, z] of THROUGH.slice(1))
    while (Math.hypot(x - player.pos.x, z - player.pos.z) >= 1.6) {
      if (!player.alive() || ++n > 60 * 90) break walk;
      step(toward(player.pos, x, z, pace, n * FIXED_DT));
    }
  r.there = player.alive() && n <= 60 * 90;
  r.secs = sim.time - t0;
  const end = sim.time;
  while (r.there && player.alive() && sim.time - end < 20) step(null); // (at the shrine: who still comes, and for how long)
  return { ...r, woke: [...r.woke].sort(), after: Math.max(0, r.last - end), story: SIX.map((id) => `${id} ${story.get(id)!.says.join(', ') || 'sleeps'}`).join('; ') };
}

for (const seed of [1, 8])
  describe(`run past the right path's camps, seed ${seed}`, () => {
    it('no post of one camp sees a post of the other', { timeout: MIN }, () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const eyes = (id: number): Vec3 => { const p = spawnOf(l, id).pos; return { x: p.x, y: p.y + 1.6, z: p.z }; };
      const seen = CAMPS[0].flatMap((a) => CAMPS[1].filter((b) => ph.lineOfSight(eyes(a), eyes(b))).map((b) => `${a}-${b} ${Math.hypot(eyes(a).x - eyes(b).x, eyes(a).z - eyes(b).z).toFixed(1)} m`));
      const near = Math.min(...CAMPS[0].flatMap((a) => CAMPS[1].map((b) => Math.hypot(eyes(a).x - eyes(b).x, eyes(a).z - eyes(b).z))));
      console.log(`SIX seed ${seed}: nearest posts of the two camps ${near.toFixed(1)} m apart; lines between them: ${seen.join(', ') || 'none'}`);
      expect(seen).toEqual([]);
    });

    for (const pace of ['run', 'sprint'] as const)
      it(`at a ${pace}: he gets through, and never more than five are awake at once`, { timeout: MIN }, () => {
        const rows = Array.from({ length: 20 }, (_, k) => pass(seed, pace, k * 23));
        for (const r of rows) console.log(`SIX seed ${seed}, ${pace}: ${r.there ? 'there' : 'NOT THERE'} in ${r.secs.toFixed(1)} s, hits ${r.hits} (${r.lost} health), most awake at once ${r.most} (${r.who}) at ${r.at}, both camps at once for ${r.together.toFixed(1)} s, woken ${r.woke.length}, still awake ${r.after.toFixed(1)} s after the shrine`);
        for (const r of rows.slice(0, 3)) console.log(`SIX seed ${seed}, ${pace}, m along his way: ${r.story}`);
        expect(rows.every((r) => r.there)).toBe(true);
        expect(Math.max(...rows.map((r) => r.most)), 'awake at once').toBeLessThanOrEqual(5); // (the design lead's limit)
      });
  });
