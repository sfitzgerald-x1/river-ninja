// ONLY THE RIM OF HIS BODY CARRIES HIM (bandit.ts, overEdge): he jumps onto a stair from its open side and comes down with his middle beside it. Every direction began over the
// drop then, the one back onto the stair too, all were refused, and he stood there for good (spring's lieutenant, start 13: 194 s, and the fight had no end).
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type NinjaClass } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { BANDIT_TEST } from './bandit';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

afterEach(() => void (BANDIT_TEST.edge = true));

/** The court's stair as built: 15 steps of 0.24 x 0.42 m, 3 m wide, its long sides open; it climbs along -x onto a deck 3.6 m up. */
const RISE = 0.24, TREAD = 0.42, N = 15;
const stair = (): Level => flatLevel([...Array.from({ length: N }, (_, k) => solid(box3(0, -0.6, 0, (N - k) * TREAD, (k + 1) * RISE, 3))), solid(box3(-10, 3.25, -0.5, 0, 3.6, 3.5))]);
const topAt = (x: number) => (N - Math.floor(x / TREAD)) * RISE;
const HE = at(-18, 0, 2);

interface Out { left: number; nearer: number; fell: number; ends: Vec3 }
/** He stands at `p`, the player at `he` never moves and is known. s until he is 1 m from there, s until he is 2 m nearer to the player or within his reach, the deepest he ever came down at once. */
function play(edge: boolean, level: Level, p: Vec3, he: Vec3, cls: NinjaClass, secs: number): Out {
  BANDIT_TEST.edge = edge;
  const w = setupReal([spawn(900, p, Math.atan2(he.x - p.x, he.z - p.z), { hpMul: 50 }, cls)], he, level);
  const b = w.bandits()[0], player = w.player as unknown as { pos: Vec3; vel: Vec3; health: { hp: number; max: number; invuln: number } };
  const from = distXZ(p, he), out: Out = { left: Infinity, nearer: Infinity, fell: 0, ends: p };
  let top = p.y;
  b.notice(w.ctx(), { ...he }, 'group');
  for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
    Object.assign(player.pos, he);
    Object.assign(player.vel, at(0, 0, 0));
    Object.assign(player.health, { hp: player.health.max, invuln: 5 });
    if (i % 60 === 0) b.relay(w.ctx(), { ...he }, w.sim.time);
    if (i < 6) Object.assign(b.pos, p);
    w.step();
    const t = (i + 1) * FIXED_DT;
    if (b.view().grounded) {
      out.fell = Math.max(out.fell, top - b.pos.y);
      top = b.pos.y;
    }
    if (out.left === Infinity && distXZ(b.pos, p) > 1) out.left = t;
    if (out.nearer === Infinity && (distXZ(b.pos, he) < from - 2 || distXZ(b.pos, he) < 3)) out.nearer = t;
  }
  out.ends = { ...b.pos };
  return out;
}
const say = (o: Out) => `off the spot ${o.left.toFixed(2)} s, 2 m nearer ${o.nearer.toFixed(2)} s, down at once ${o.fell.toFixed(2)} m, ends (${o.ends.x.toFixed(1)}, ${o.ends.y.toFixed(1)}, ${o.ends.z.toFixed(1)})`;

describe('with his middle beside a stair, and only his body on it', () => {
  it.each(['lieutenant', 'bandit'] as const)('%s, 0.05 to 0.3 m outside, 1.7 to 3.1 m up: away within 1.5 s', (cls) => {
    // RED IF: the first points of every direction count although they lie over the drop he already stands over (BANDIT_TEST.edge off), or, up to 0.2 m outside, he takes a direction that leads off the stair's open side.
    const wrong: string[] = [];
    for (const x of [1.1, 2.4, 3.2]) for (const out of [0.05, 0.11, 0.2, 0.3]) for (const far of [false, true]) {
      const p = at(x, topAt(x - 0.3) + 0.001, far ? 3 + out : -out), r = play(true, stair(), p, HE, cls, 10);
      console.log(`[over the edge] ${cls} x ${x}, ${out} m outside at z ${p.z.toFixed(2)}, ${p.y.toFixed(2)} m up: ${say(r)}`);
      if (r.left > 1.5) wrong.push(`${x} / ${p.z.toFixed(2)}: off the spot ${r.left}`);
      if (r.nearer > 9.3) wrong.push(`${x} / ${p.z.toFixed(2)}: nearer ${r.nearer}`);
      // (0.3 m outside 5 cm of him are on it: he may slip off as he turns)
      if (out < 0.3 && r.fell > 1.84) wrong.push(`${x} / ${p.z.toFixed(2)}: down ${r.fell} m at once`);
    }
    expect(wrong).toEqual([]);
    const c = play(false, stair(), at(2.4, topAt(2.1) + 0.001, -0.11), HE, cls, 10);
    console.log(`[over the edge] ${cls} CONTROL: ${say(c)}`);
    // (a bandit who finds ways of his own asks for one after 1.5 s and is off by it; the lieutenant never does)
    if (cls === 'lieutenant') expect(c.left, 'THE CONTROL: without it he stands there').toBe(Infinity);
    else expect(c.left, 'THE CONTROL: without it he stands there until he has a way').toBeGreaterThan(1.2);
  }, 240_000);
  it("the court's stair in the palace, where spring's lieutenant stood", () => {
    // RED IF: as above.
    const all = [TEMPLE_COURT_ON, TEMPLE_COURT_GROUND_ON, HALL_FIRST_ON], shipped = all.map((q) => q.on);
    for (const q of all) q.on = true;
    let level: Level;
    try {
      level = buildJourney(1);
    } finally {
      all.forEach((q, i) => void (q.on = shipped[i]));
    }
    level.spawns.enemies = [];
    level.battles = [];
    const P = at(87.24, 82.161, 884.39), he = at(65.7, 80, 886.2), step = level.solids.find((s) => s.tag === 'court-stair' && Math.abs(s.box.max.y - 82.16) < 0.02 && s.box.min.x < P.x && s.box.max.x > P.x - 0.35 && Math.abs(s.box.min.z - P.z) < 0.35);
    expect(step?.box.min.z, 'the stair is where it was').toBeCloseTo(884.5, 1);
    const r = play(true, level, P, he, 'lieutenant', 12), c = play(false, level, P, he, 'lieutenant', 12);
    console.log(`[over the edge] the court: ${say(r)} | CONTROL: ${say(c)}`);
    expect(r.left).toBeLessThanOrEqual(1.5);
    expect(r.nearer).toBeLessThanOrEqual(9.3);
    expect(c.left, 'THE CONTROL: without it he stands there').toBe(Infinity);
  }, 240_000);
});
