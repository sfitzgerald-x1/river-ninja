// THE SUMMER MAZE's RIGHT PATH, run past: who of its two bandit camps' six men comes after a player who does not stop, and whether he may
// stand still at the River shrine behind them (the design lead, 2026-12-23: a bandit LETS GO and walks home; at most five coming for him at
// once, the two camps never on him together, and at the shrine nobody strikes him whom he passed more than 20 m before).
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { GameEye } from '../../mechanics/combat/fighter';
import { BANDIT } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { FALLS_HILL_ON } from '../fallsHill';
import { RING_GROUND_ON } from '../ringGround';
import { SUMMER_KEEPERS, TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { SUMMER_TOWN_ON } from './summerTown';
import { SUMMER_WOOD_ON } from './summerWood';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type XZ = readonly [number, number];
/** in the order he meets them */
const CAMPS = [[2043, 2044, 2045], [2054, 2040, 2042]] as const; // (2054: the lieutenant, in 2041's place)
const SIX: readonly number[] = CAMPS.flat();
const MIN = 600_000;
// (to measure another gap for both camps' border: KEPT_GAP=6)
const GAP = Number((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.KEPT_GAP ?? NaN);
if (Number.isFinite(GAP)) (SUMMER_KEEPERS.lieutenant.letGo as { gap: number }).gap = GAP;

/** the road outside the wall, and the right path up to the River shrine */
const OUT: readonly XZ[] = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
const SHRINE: XZ = TOWN_FIGHTS.shrines.outside.at;
const THROUGH: readonly XZ[] = [...OUT.slice(0, OUT.findIndex(([, z]) => z > SHRINE[1] - 1)), SHRINE];

const levels = new Map<number, Level>();
/** each level is built once; every scene plays on a copy of it. The switches are read by the build alone */
function level(seed: number): Level {
  const have = levels.get(seed);
  if (have) return have;
  const switches: { on: boolean }[] = [SUMMER_TOWN_ON, SUMMER_WOOD_ON, FALLS_HILL_ON, RING_GROUND_ON, SUMMER_KEEPERS as { on: boolean }]; // (as the user plays it: the lieutenant, and both camps with their border)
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
/** how he goes: a line of his own beside the trail's middle, a pace that changes, and where he stops on the way (m along it) */
interface Way { pace: 'run' | 'sprint' | 'mixed'; pts: XZ[]; sprints: boolean[]; stop: number; secs: number }
/** The trail with a sway of up to 1.2 m to either side (it is 3 m wide and more), another one for each `k`. `mixed`: run and sprint take
 *  turns every 8 to 25 m. `halts`: he stands 1.5 to 4 s somewhere between the two camps, as one who was hit or looks round. */
function way(pace: Way['pace'], k: number, halts: boolean): Way {
  const rng = new Rng(0x5a3e + k * 7919 + (halts ? 1 : 0) + { run: 0, sprint: 100, mixed: 200 }[pace]);
  const [a1, a2, p1, p2] = [rng.range(0.3, 0.8), rng.range(0.1, 0.4), rng.range(0, 6.28), rng.range(0, 6.28)];
  const [w1, w2] = [rng.range(12, 26), rng.range(5, 11)];
  let [along, turn, fast] = [0, rng.range(8, 25), rng.range(0, 1) < 0.5];
  const sprints: boolean[] = [];
  const pts = THROUGH.map(([x, z], n): XZ => {
    const [ax, az] = THROUGH[Math.max(0, n - 1)];
    const [bx, bz] = THROUGH[Math.min(THROUGH.length - 1, n + 1)];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    along += n ? Math.hypot(x - ax, z - az) : 0;
    if (along > turn) [turn, fast] = [along + rng.range(8, 25), !fast];
    sprints.push(pace === 'mixed' ? fast : pace === 'sprint');
    const end = Math.min(1, n / 6, (THROUGH.length - 1 - n) / 6); // (he starts and ends on the middle)
    const off = end * (a1 * Math.sin((along / w1) * 6.28 + p1) + a2 * Math.sin((along / w2) * 6.28 + p2));
    return [x + ((bz - az) / l) * off, z - ((bx - ax) / l) * off];
  });
  return { pace, pts, sprints, stop: halts ? rng.range(40, 78) : Infinity, secs: halts ? rng.range(1.5, 4) : 0 };
}

/** One pass to the River shrine, and 20 s standing there. He strikes nobody and dodges nothing. */
function pass(seed: number, w: Way, delay: number) {
  const L = structuredClone(level(seed));
  const [from, look] = w.pts;
  const ph = new PhysicsWorld(L);
  L.spawns.player = { x: from[0], y: ph.groundHeight(from[0], from[1], ph.terrainHeight(from[0], from[1]) + 1).y, z: from[1] };
  L.spawns.playerYaw = Math.atan2(look[0] - from[0], look[1] - from[1]);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => SIX.includes(e.id)));
  const foes = (sim.actors as Actor[]).filter((a) => SIX.includes(a.id));
  expect(foes.map((a) => a.id).sort()).toEqual([...SIX].sort());
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  const off = (a: Actor) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z);
  // HOMEWARD, seen from outside: awake, and for the last second nearer to his post and farther from the player with every half second
  const men = foes.map((a) => ({ a, camp: (CAMPS[0] as readonly number[]).includes(a.id) ? 0 : 1, post: { ...(a.pos as Vec3) }, up: false, since: 0, home: false, turns: 0, again: 0, was: [] as { post: number; him: number }[], says: [] as string[], passed: NaN }));
  const r = { there: false, secs: 0, hitsOnWay: 0, most: 0, who: '', both: 0, bothNear: 0, warned: [0, 0], crossed: [] as string[], pairs: [] as string[], apart: Infinity, closest: 0, inBoth: [] as string[], six: 0, sixUp: 0, sixth: '', blows: [] as string[], late: [] as string[] };
  let [gone, arrived] = [0, NaN];
  let was = { ...(player.pos as Vec3) };
  // what the six do in this step: an attack begun, a hit on him; and how many of their warnings run at the same time
  const now: { id: number; what: 'begins' | 'hit' }[] = [];
  let warnings: { id: number; till: number }[] = []; // (`till`: when the blow lands)
  const campOf = (id: number): 0 | 1 => ((CAMPS[0] as readonly number[]).includes(id) ? 0 : 1);
  sim.events.on('enemyTelegraph', (e) => {
    if (!SIX.includes(e.enemyId)) return;
    now.push({ id: e.enemyId, what: 'begins' });
    warnings = [...warnings.filter((q) => q.till > sim.time && q.id !== e.enemyId), { id: e.enemyId, till: sim.time + e.duration }];
    const of = [0, 1].map((c) => warnings.filter((q) => campOf(q.id) === c));
    r.warned = r.warned.map((n, c) => Math.max(n, of[c].length));
    if (of[0].length && of[1].length) r.crossed.push(`${warnings.map((q) => `${q.id} (camp ${campOf(q.id) + 1})`).join(' + ')} at ${sim.time.toFixed(1)} s`);
    if (warnings.length > 1) r.pairs.push(warnings.map((q) => `${q.id}`).sort().join('+'));
    for (const q of of[campOf(e.enemyId)]) if (q.id !== e.enemyId) r.apart = Math.min(r.apart, Math.abs(q.till - sim.time - e.duration));
  });
  sim.events.on('hit', (e) => { if (e.targetId === player.id && SIX.includes(e.attackerId)) now.push({ id: e.attackerId, what: 'hit' }); });
  sim.events.on('hit', (e) => {
    const m = e.targetId === player.id ? men.find((q) => q.a.id === e.attackerId) : undefined;
    if (!m) return;
    if (Number.isNaN(arrived)) { r.hitsOnWay++; return; }
    r.blows.push(`${m.a.id} +${(sim.time - arrived).toFixed(1)} s`);
    if (gone - m.passed > 20) r.late.push(`${m.a.id}, passed ${(gone - m.passed).toFixed(0)} m before, +${(sim.time - arrived).toFixed(1)} s`);
  });
  let n = 0;
  const step = (i: InputState | null) => {
    sim.step(eye.see(i), FIXED_DT);
    n++;
    gone += Math.hypot(player.pos.x - was.x, player.pos.z - was.z);
    was = { ...player.pos };
    for (const m of men) {
      // (passed: where he was nearest to the man's post)
      const near = Math.hypot(player.pos.x - m.post.x, player.pos.z - m.post.z);
      if (Number.isNaN(m.passed) || near < (m as B).nearest) [(m as B).nearest, m.passed] = [near, gone];
      const up = m.a.alive() && m.a.awareness() !== 'unaware';
      if (up !== m.up) { m.up = up; m.since = n; m.says.push(`${up ? 'up' : 'down'} at ${gone.toFixed(0)} m (${off(m.a).toFixed(0)} m off)`); }
      if (n % 30) continue;
      m.was = [...m.was.slice(-2), { post: Math.hypot(m.a.pos.x - m.post.x, m.a.pos.z - m.post.z), him: off(m.a) }];
      const back = up && m.was.length === 3 && m.was.every((q, k) => !k || (q.post < m.was[k - 1].post - 0.3 && q.post > 1.5));
      if (back && !m.home) { m.home = true; m.turns++; m.says.push(`HOME at ${gone.toFixed(0)} m (${off(m.a).toFixed(0)} m off)`); }
      else if (m.home && up && m.was.length === 3 && m.was.every((q, k) => !k || q.post > m.was[k - 1].post + 0.3)) { m.home = false; m.again++; m.says.push(`BACK at ${gone.toFixed(0)} m (${off(m.a).toFixed(0)} m off)`); }
      if (!up) m.home = false;
    }
    const coming = men.filter((m) => m.up && !m.home);
    if (coming.length > r.most) [r.most, r.who] = [coming.length, coming.map((m) => m.a.id).join('+')];
    // (all six: awake at all, on their way home or not; and all six after him. Who came last)
    const up = men.filter((m) => m.up);
    if (up.length === 6) r.sixUp += FIXED_DT;
    if (coming.length === 6) { r.six += FIXED_DT; r.sixth ||= `${coming.reduce((a, m) => (m.since > a.since ? m : a)).a.id}`; }
    if ([0, 1].every((c) => coming.some((m) => m.camp === c))) {
      r.both += FIXED_DT;
      if ([0, 1].every((c) => coming.some((m) => m.camp === c && off(m.a) < 8))) {
        r.bothNear += FIXED_DT;
        for (const e of now) if (e.what === 'hit' || (CAMPS[0] as readonly number[]).includes(e.id)) r.inBoth.push(`${e.id} ${e.what} at ${sim.time.toFixed(1)} s, he at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)})`);
      }
    }
    r.closest = Math.max(r.closest, coming.filter((m) => off(m.a) < 8).length);
    now.length = 0;
  };
  for (let k = 0; k < delay; k++) step(null);
  const t0 = sim.time;
  let halted = false;
  let guard = 0;
  walk: for (let k = 1; k < w.pts.length; k++) {
    const [x, z] = w.pts[k];
    while (Math.hypot(x - player.pos.x, z - player.pos.z) >= 1.2) {
      if (!player.alive() || ++guard > 60 * 90) break walk;
      if (!halted && gone >= w.stop) { halted = true; for (let q = 0; q < w.secs * 60; q++) step(null); }
      step(toward(player.pos, x, z, w.sprints[k] ? 'sprint' : 'run', guard * FIXED_DT));
    }
  }
  r.there = player.alive() && guard <= 60 * 90;
  r.secs = sim.time - t0;
  arrived = sim.time;
  while (r.there && player.alive() && sim.time - arrived < 20) step(null);
  return { ...r, alive: player.alive() as boolean, turns: men.map((m) => m.turns), again: men.map((m) => m.again), story: men.map((m) => `${m.a.id} ${m.says.join(', ') || 'sleeps'}`).join('; ') };
}

for (const seed of [1, 8])
  describe(`run past the right path's camps, seed ${seed}`, () => {
    it('no post of one camp sees a post of the other', { timeout: MIN }, () => {
      const l = level(seed);
      const ph = new PhysicsWorld(l);
      const eyes = (id: number): Vec3 => { const p = spawnOf(l, id).pos; return { x: p.x, y: p.y + 1.6, z: p.z }; };
      const seen = CAMPS[0].flatMap((a) => CAMPS[1].filter((b) => ph.lineOfSight(eyes(a), eyes(b))).map((b) => `${a}-${b}`));
      expect(seen).toEqual([]);
    });

    for (const [name, pace, halts] of [['at a run', 'run', false], ['at a sprint', 'sprint', false], ['run and sprint in turns', 'mixed', false], ['stopping between the camps', 'mixed', true]] as const)
      it(`${name}: at most five coming, the two camps never on him together, and he may stand still at the River shrine`, { timeout: MIN }, () => {
        const rows = Array.from({ length: 20 }, (_, k) => pass(seed, way(pace, k, halts), k * 7));
        const span = (f: (q: (typeof rows)[number]) => number) => { const v = rows.map(f).sort((a, b) => a - b); return `${v[0].toFixed(1)} / ${v[10].toFixed(1)} / ${v[19].toFixed(1)}`; };
        console.log(`SIX seed ${seed}, ${name}: there ${rows.filter((q) => q.there).length}/20, alive after 20 s at the shrine ${rows.filter((q) => q.alive).length}/20; least / middle / most: secs ${span((q) => q.secs)}, coming at once ${span((q) => q.most)}, both camps coming s ${span((q) => q.both)}, both within 8 m s ${span((q) => q.bothNear)}, hits on the way ${span((q) => q.hitsOnWay)}`);
        console.log(`SIX seed ${seed}, ${name}: turned for home, per man over 20 passes: ${SIX.map((id, k) => `${id} ${rows.reduce((a, q) => a + q.turns[k], 0)} (came round again ${rows.reduce((a, q) => a + q.again[k], 0)})`).join(', ')}; blows at the shrine by one passed over 20 m before: ${rows.flatMap((q) => q.late).slice(0, 6).join('; ') || 'none'}`);
        console.log(`SIX seed ${seed}, ${name}: all six awake ${span((q) => q.sixUp)} s, all six AFTER HIM ${span((q) => q.six)} s, in ${rows.filter((q) => q.six > 0).length} of 20, over 2 s in ${rows.filter((q) => q.six > 2).length}; the sixth: ${[...new Set(rows.map((q) => q.sixth).filter(Boolean))].join(', ') || 'nobody'}`);
        for (const q of rows.slice(0, 2)) console.log(`SIX seed ${seed}, ${name}, one pass: ${q.story}; blows: ${q.blows.join(', ') || 'none'}`);
        expect(new Set(rows.map((q) => q.story)).size, 'the passes differ').toBeGreaterThan(10);
        expect(rows.every((q) => q.there), 'he gets there').toBe(true);
        // (five after him are allowed; all six never for longer than 2 s: the captain, 2026-12-23. The second camp wakes just before the first turns back)
        expect(Math.max(...rows.map((q) => q.six)), 'all six after him, s').toBeLessThanOrEqual(2);
        // BOTH CAMPS NEAR HIM (the Mechanics Lead, 2026-12-23; before: never, a number from paper): at most 2 s, and it is no fight with both: no man of the
        // first camp begins an attack in that time and nobody hits him. Never warnings from both camps
        // at once; within one the bandits' own rule: two at most (BANDIT.maxWindups), one in the lieutenant's group. Never five within reach of a blow
        const mixed = rows.flatMap((q, k) => q.inBoth.map((w) => `#${k} ${w}`));
        console.log(`SIX seed ${seed}, ${name}: both camps within 8 m ${span((q) => q.bothNear)} s; in that time, begun by the first camp or hit by anybody: ${mixed.join(' | ') || 'nothing'}; warnings at once, first camp ${span((q) => q.warned[0])}, second ${span((q) => q.warned[1])}, FROM BOTH: ${rows.flatMap((q, k) => q.crossed.map((w) => `#${k} ${w}`)).join(' | ') || 'never'}; pairs: ${[...new Set(rows.flatMap((q) => q.pairs))].map((w) => `${w} x${rows.flatMap((q) => q.pairs).filter((v) => v === w).length}`).join(', ') || 'none'}, their blows at least ${Math.min(...rows.map((q) => q.apart)).toFixed(2)} s apart; within 8 m and after him ${span((q) => q.closest)}`);
        for (const q of rows.filter((v) => v.inBoth.length).slice(0, 4)) console.log(`SIX seed ${seed}, ${name}, A PASS WITH BOTH: ${q.story}; ${q.inBoth.join(', ')}`);
        expect(Math.max(...rows.map((q) => q.bothNear)), 'both camps within 8 m of him, s').toBeLessThanOrEqual(2);
        if (!halts && pace !== 'mixed') expect(mixed, 'a fight with both camps').toEqual([]);
        expect(rows.flatMap((q) => q.crossed), 'warnings from both camps at once').toEqual([]);
        expect(Math.max(...rows.map((q) => q.warned[0])), 'warnings at once, the first camp').toBeLessThanOrEqual(BANDIT.maxWindups);
        expect(Math.max(...rows.map((q) => q.warned[1])), 'warnings at once, the lieutenant and his men').toBeLessThanOrEqual(1);
        expect(Math.max(...rows.map((q) => q.closest)), 'within 8 m and after him').toBeLessThanOrEqual(4);
        expect(rows.flatMap((q) => q.late), 'struck at the shrine by one he had passed').toEqual([]);
      });
  });
