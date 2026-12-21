// AN ARCHER WITH A LEGAL SHOT SHOOTS (the lead's ruling on the shrine alley, #455) — the loops it fixes, each a fixture:
// (1) FLEEING INTO BLINDNESS: it sees him, retreats to a point with no line of fire, turns cornered unseen, searches,
//     returns, sees him, retreats … (0 arrows). Now a retreat only goes to a point that keeps a line of fire to his chest;
//     with none, it holds and draws. The alley's own case: #124 and the player hanging from the east wall's south end.
// (2) A RETREAT THAT NEVER ARRIVES (its way blocked): no more than ARCHER_AI.retreatDrawAfter s in retreat without arriving
//     or drawing — then a legal shot is taken.
// (3) A LOOKOUT's WATCH DWELL after two draws lost to sight is for a target it has LOST: one it sees again is drawn on.
// (4) CORNERED beyond its jab: cornered.test.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { Sim } from '../../core/sim';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import MAIN_FUZZ from './legalshot.fuzz.main.json';
import { components } from '../../game/registry';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { PRESSURE, turnsInUse } from './pressure';
import { box3 } from '../../core/math';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid } from './testkit';

type A = { id: number; role: string; shot: string; pos: Vec3 };
/** Hold the (stub) player at `p` every step (a body hanging from a ledge does not move). */
const holdAt = (w: ReturnType<typeof arena>, p: Vec3) => {
  Object.assign(w.player.pos, p);
  w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
  (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
};

describe('(1) the alley: #124 and a player hanging from the east wall\'s south end — it shoots, it does not flee into blindness', () => {
  for (const x of [-35.9, -35.7, -35.5])
    it(`hang at x ${x} (feet 17.68, z −92.41; journey seed 1): an arrow within 2 s, no retreat to a blind point`, { timeout: 120_000 }, () => {
      const L = buildJourney(1);
      const s124 = L.spawns.enemies.find((e) => e.id === 124)!;
      const hang = { x, y: 17.68, z: -92.41 };
      const w = arena([{ ...s124 }], { ...hang }, { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A;
      holdAt(w, hang);
      w.step();
      w.alertAll();
      const roles = new Set<string>();
      const t0 = w.sim.time;
      w.run(4, w.input(), () => {
        holdAt(w, hang);
        roles.add(a.role);
      });
      const rel = w.releases(124).map((e) => e.time - t0);
      console.log(`[legalshot] (1) hang x ${x}: roles ${[...roles].join(',')}; releases at +${rel.map((t) => t.toFixed(2)).join(', +') || '—'}`);
      expect(rel.length, 'an arrow').toBeGreaterThan(0);
      expect(rel[0], 'within 2 s').toBeLessThanOrEqual(2.0);
      expect(roles.has('search'), 'no flee-into-blindness loop (it never lost him and searched)').toBe(false);
    });
});

describe('(2) a retreat that does not arrive: after retreatDrawAfter s without arriving or drawing, a legal shot', () => {
  it('its way north along a 1.2 m wall top slowed by two sentries of another group standing on it: it stops and draws within retreatDrawAfter of starting its retreat', { timeout: 120_000 }, () => {
    const L = flatLevel([solid(box3(-0.6, 0, -6, 0.6, 3, 10)), solid(box3(3, 0, -1.5, 5, 2, 1.5))]);
    const w = arena([archerSpawn(10, at(0, 3, 0), Math.PI / 2), bladeSpawn(20, at(0, 3, 1.4), Math.PI, { groupId: 9 }), bladeSpawn(21, at(0, 3, -1.4), 0, { groupId: 9 })], at(4, 2, 0), { level: L, player: 'stub' });
    const a = w.archers[0] as unknown as A & { notice(c: unknown, p: Vec3, r: string): void };
    w.run(0.05);
    a.notice(w.ctx(), { ...w.player.pos }, 'group'); // (the archer alone: the sentries stay unaware at their posts)
    let retreatFrom = -1;
    let drawAt = -1;
    w.run(4, w.input(), () => {
      holdAt(w, { x: 4, y: 2, z: 0 });
      if (retreatFrom < 0 && a.role === 'retreat') retreatFrom = w.sim.time;
      if (drawAt < 0 && a.shot === 'draw') drawAt = w.sim.time;
    });
    console.log(`[legalshot] (2) a slowed retreat: retreat from ${retreatFrom.toFixed(2)} s, first draw ${drawAt.toFixed(2)} s, at (${a.pos.x.toFixed(2)}, ${a.pos.z.toFixed(2)})`);
    expect(retreatFrom, 'it retreats').toBeGreaterThanOrEqual(0);
    expect(drawAt, 'it draws').toBeGreaterThan(0);
    expect(drawAt - retreatFrom, 'within retreatDrawAfter (+ a step) of starting its retreat').toBeLessThanOrEqual(ARCHER_AI.retreatDrawAfter + 0.2);
  });
});

describe("(3) a lookout's watch dwell is for a target it has LOST: one it sees again is drawn on", () => {
  it('after two draws lost to sight, the player in plain view 15 m away: a draw within 1 s (not after the 12 s dwell)', { timeout: 120_000 }, () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 15), { level: flatLevel(), player: 'stub' });
    const a = w.archers[0] as unknown as A & { setWatch(p: Vec3[]): void; sightAborts: number; cooldown: number };
    a.setWatch([at(0, 0, 20)]);
    w.run(0.05);
    w.alertAll();
    a.sightAborts = 2; // (two draws in a row lost to sight: the lookout's watch dwell starts on its next combat step)
    const t0 = w.sim.time;
    let drawAt = -1;
    w.run(3, w.input(), () => {
      holdAt(w, { x: 0, y: 0, z: 15 });
      if (drawAt < 0 && a.shot === 'draw') drawAt = w.sim.time - t0;
    });
    console.log(`[legalshot] (3) watch dwell (${ARCHER.watchDwell} s): first draw +${drawAt.toFixed(2)} s`);
    expect(drawAt, 'a draw').toBeGreaterThanOrEqual(0);
    expect(drawAt, 'within 1 s').toBeLessThanOrEqual(1.0);
  });
});

describe("(3) on the road: the village watchtower's lookout #2209 (journey g263) — a policy regression pin (the archer reviewer's approach policy, run closed-loop: its inputs are regenerated from the live player each step, so this is NOT its retained-input paired replay)", () => {
  it('the policy (17 m from it toward the nearest checkpoint, aiming at it, a shuriken every 3 s, strafing, dodging; seed 1): in its watch dwell it sees him again and draws — a full tell — where main idles out the dwell', { timeout: 300_000 }, () => {
    const original = buildJourney(1);
    const mines = original.spawns.enemies.filter((s) => s.groupId === 263 && s.class === 'archer');
    const c = { x: mines[0].pos.x, y: mines[0].pos.y, z: mines[0].pos.z };
    const nearby = original.spawns.enemies.filter((s) => s.groupId === 263 || Math.hypot(s.pos.x - c.x, s.pos.z - c.z) < 42);
    const L = { ...original, spawns: { ...original.spawns, enemies: nearby } };
    const sim = new Sim(L);
    const gates = new GateController(sim, { swing: true } as never);
    const player = components.createPlayer(sim, L) as unknown as { pos: Vec3; respawn(p: Vec3, c: unknown): void; autoRespawn: boolean; health: { heal(n: number): void } };
    components.spawnEnemies(sim, L);
    for (let k = 0; k < 8; k++) {
      sim.step(emptyInput(), 1 / 60);
      gates.step();
    }
    const cp = original.checkpoints.map((p) => p.pos).filter((p) => Math.hypot(p.x - c.x, p.z - c.z) > 12).sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z))[0];
    const d = Math.hypot(cp.x - c.x, cp.z - c.z);
    const P = { x: c.x + ((cp.x - c.x) / d) * 17, y: 0, z: c.z + ((cp.z - c.z) / d) * 17 };
    P.y = sim.physics.groundHeight(P.x, P.z, Math.max(c.y, cp.y) + 4).y + 0.001;
    player.respawn(P, sim.context(emptyInput(), 1 / 60));
    player.autoRespawn = false;
    const a = sim.actors.find((x) => x.id === 2209) as unknown as { shot: string; watchLastUntil: number };
    const draws: { t: number; dwell: boolean }[] = [];
    const rel: number[] = [];
    sim.events.on('enemyTelegraph', (e) => {
      const x = e as { enemyId: number; kind: string };
      if (x.enemyId === 2209 && x.kind === 'shoot') draws.push({ t: sim.time, dwell: a.watchLastUntil > sim.time });
    });
    sim.events.on('throw', (e) => {
      const x = e as { ownerId: number; kind: string };
      if (x.ownerId === 2209 && x.kind === 'arrow') rel.push(sim.time);
    });
    for (let k = 0; k < 1800; k++) {
      const p = player.pos;
      const from = { x: p.x, y: p.y + 1, z: p.z };
      const dl = { x: c.x - from.x, y: c.y + 1 - from.y, z: c.z - from.z };
      const len = Math.hypot(dl.x, dl.y, dl.z) || 1;
      const u = { x: dl.x / len, y: dl.y / len, z: dl.z / len };
      const down = k < 360 ? [] : k % 360 < 180 ? ['right'] : ['left'];
      const inp = scriptedInput(down as never, (k % 240 === 200 ? ['dodge'] : k % 180 === 150 ? ['throw'] : []) as never, [], yawOf(u));
      inp.aimDir = u;
      inp.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
      sim.step(inp, 1 / 60);
      gates.step();
      player.health.heal(100);
    }
    const inDwell = draws.filter((x) => x.dwell);
    // each release paired with the LATEST draw at or before it (a same-tick release is never skipped)
    const tells = rel.map((r) => {
      const d = draws.filter((x) => x.t <= r + 1e-9).at(-1);
      return d ? r - d.t : -Infinity;
    });
    console.log(`[legalshot] (3) the watchtower policy pin: ${draws.length} draws (${inDwell.length} in its watch dwell, first at ${inDwell[0]?.t.toFixed(2)} s), shortest tell ${Math.min(...tells.filter(Number.isFinite)).toFixed(3)} s`);
    expect(inDwell.length, 'a draw in its watch dwell (main: none — it idles out the dwell)').toBeGreaterThan(0);
    for (const t of tells) expect(t, 'every release after its draw\'s full tell').toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
  });
});

describe('(5) a refused draw never freezes it (Sol on #467): it leaves its retreat or draws — never stands more than ~2 s', () => {
  type R = A & { cooldown: number };
  /** the longest stretch it stands still (< 0.1 m/s) in retreat / cornered with no shot of its own under way and its own
   *  cooldown done — i.e. held by a REFUSED draw (between its own shots it is cooling down, not frozen) */
  const frozenMeter = (w: ReturnType<typeof arena>, a: R) => {
    let run = 0, worst = 0, drew = false;
    let last = { ...a.pos };
    const each = () => {
      const v = Math.hypot(a.pos.x - last.x, a.pos.z - last.z) / (1 / 60);
      last = { ...a.pos };
      if (a.shot !== 'none') drew = true;
      if ((a.role === 'retreat' || a.role === 'cornered') && a.shot === 'none' && a.cooldown <= 0 && v < 0.1) run += 1 / 60;
      else run = 0;
      worst = Math.max(worst, run);
    };
    return { each, result: () => ({ worst, drew, role: a.role }) };
  };
  it("Sol's repro: a shrine at (0, 0, −16), he runs at it 1.5 s into the shrine's disc, then stands: it resumes its retreat", { timeout: 120_000 }, () => {
    const L = flatLevel();
    L.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: -16 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 6.5), { level: L });
    const a = w.archers[0] as unknown as R;
    w.step();
    w.alertAll();
    w.setCamera(Math.PI);
    const m = frozenMeter(w, a);
    w.run(1.5, () => w.input(['forward']), m.each);
    w.run(32, () => w.input(), m.each);
    const r = m.result();
    console.log(`[legalshot] (5) shrine: longest frozen ${r.worst.toFixed(2)} s, drew ${r.drew}, ended ${r.role} at z ${a.pos.z.toFixed(2)}`);
    expect(r.worst, 'never frozen more than ~2 s').toBeLessThanOrEqual(2.0);
    expect(r.role !== 'retreat' || r.drew, 'it left its retreat (or drew)').toBe(true);
  });
  it("the budget full (two archers of other groups drawing at him by turns): it never stands frozen more than ~2 s", { timeout: 120_000 }, () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0), archerSpawn(20, at(-18, 0, 14), Math.PI / 2, { groupId: 7 }), archerSpawn(21, at(18, 0, 14), -Math.PI / 2, { groupId: 8 })], at(0, 0, 6.5), { level: flatLevel(), player: 'stub' });
    const a = w.archers[0] as unknown as R;
    w.step();
    w.alertAll();
    const m = frozenMeter(w, a);
    // he keeps 6.5 m from it (inside its retreat distance) for 8 s — then stands (the spec level ends at z −80)
    let stand: Vec3 | null = null;
    w.run(20, () => w.input(), () => {
      if (w.sim.time < 8) holdAt(w, { x: a.pos.x, y: 0, z: a.pos.z + 6.5 });
      else holdAt(w, (stand ??= { ...w.player.pos }));
      m.each();
    });
    const r = m.result();
    console.log(`[legalshot] (5) budget full: longest frozen ${r.worst.toFixed(2)} s, drew ${r.drew}, ended ${r.role}; 20 / 21 released ${w.releases(20).length} / ${w.releases(21).length}`);
    expect(r.worst, 'never frozen more than ~2 s').toBeLessThanOrEqual(2.0);
  });
  it("he stands in its blind down-cone (at the foot of its 1.9 m platform, 0.8 m out): it never stands frozen more than ~2 s", { timeout: 120_000 }, () => {
    const L = flatLevel([solid(box3(-6, 0, -12, 6, 1.9, 0))]);
    const w = arena([archerSpawn(10, at(0, 1.9, -0.6), 0)], at(0, 0, 0.8), { level: L, player: 'stub' });
    const a = w.archers[0] as unknown as R;
    w.step();
    w.alertAll();
    const m = frozenMeter(w, a);
    w.run(20, () => w.input(), () => {
      holdAt(w, { x: 0, y: 0, z: 0.8 });
      m.each();
    });
    const r = m.result();
    console.log(`[legalshot] (5) blind down-cone: longest frozen ${r.worst.toFixed(2)} s, drew ${r.drew}, ended ${r.role} at (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)})`);
    expect(r.worst, 'never frozen more than ~2 s').toBeLessThanOrEqual(2.0);
  });
});

describe("(5b) Sol's second freeze: the line-keeping search finds only a point beyond ±90° (reach 0) — main's retreat is saved and taken", () => {
  const SOLIDS = () => [solid(box3(-0.3, 0, -1.2, 0.3, 3, -1.1)), solid(box3(0.65, 0, 1.0, 0.85, 3, 3.0)), solid(box3(-0.85, 0, 1.0, -0.65, 3, 3.0))];
  const run = (zone: 'shrine' | 'ambush') => {
    const L = flatLevel(SOLIDS());
    if (zone === 'shrine') L.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: 3 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
    else L.spawns.enemies = [bladeSpawn(50, at(30, 0, 30), 0, { groupId: 7, ambush: { at: at(0, 0, 3), radius: 2 } })]; // another group's ambush ground (its trigger here; the blade far off, not in the fight)
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 3), { level: L, player: 'stub' });
    const a = w.archers[0] as unknown as A & { cooldown: number };
    w.step();
    w.alertAll();
    let run = 0, worst = 0;
    let last = { ...a.pos };
    w.run(6, () => w.input(), () => {
      holdAt(w, { x: 0, y: 0, z: 3 });
      const v = Math.hypot(a.pos.x - last.x, a.pos.z - last.z) * 60;
      last = { ...a.pos };
      // frozen = in retreat / cornered, still, no shot of its own, its cooldown done (out of retreat, holding at a target in a
      // no-draw zone, it stands as main does)
      if ((a.role === 'retreat' || a.role === 'cornered') && a.shot === 'none' && a.cooldown <= 0 && v < 0.1) run += 1 / 60;
      else run = 0;
      worst = Math.max(worst, run);
    });
    return { worst, z: a.pos.z, role: a.role };
  };
  for (const zone of ['shrine', 'ambush'] as const)
    it(`he stands in a${zone === 'ambush' ? "nother group's ambush ground" : " shrine's disc"} 3 m in front of it, three thin solids about it: it never stands frozen over 2 s; it retreats as main does`, () => {
      const r = run(zone);
      console.log(`[legalshot] (5b) ${zone}: longest frozen ${r.worst.toFixed(2)} s; ended ${r.role} at z ${r.z.toFixed(2)} (main: retreats to z −10.93)`);
      expect(r.worst, 'never frozen over 2 s').toBeLessThanOrEqual(2.0);
      expect(r.z, 'it retreated').toBeLessThan(-5);
    });
});

describe("(5c) Sol's third freeze: the line-keeping retreat strands it on its perch's far corner — the backstop takes main's route", () => {
  it('a 1.9 m block, two walls hugging its top, him still at a shrine below (0.45, 0, 4.5): never frozen over ~1 s; it reaches a hold as main does', () => {
    const L = flatLevel([solid(box3(-2.1, 0, -12.5, 2.1, 1.9, 1.6)), solid(box3(-0.45, 1.9, -2.5, 1.6, 4.5, -2.35)), solid(box3(-0.7, 1.9, 0.6, -0.55, 4.5, 3.5))]);
    L.checkpoints = [{ id: 1, pos: { x: 0.45, y: 0, z: 4.5 }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
    const yaw = Math.atan2(0.45, 4.5);
    const w = arena([archerSpawn(10, at(0, 1.9, 0), yaw)], at(0.45, 0, 4.5), { level: L });
    const a = w.archers[0] as unknown as A & { cooldown: number };
    w.step();
    w.alertAll();
    let run = 0, worst = 0, holdAt_ = -1;
    let last = { ...a.pos };
    w.run(12, () => w.input(), () => {
      const v = Math.hypot(a.pos.x - last.x, a.pos.z - last.z) * 60;
      last = { ...a.pos };
      if ((a.role === 'retreat' || a.role === 'cornered') && a.shot === 'none' && a.cooldown <= 0 && v < 0.1) run += 1 / 60;
      else run = 0;
      worst = Math.max(worst, run);
      if (holdAt_ < 0 && a.role === 'hold') holdAt_ = w.sim.time;
    });
    console.log(`[legalshot] (5c) the perch: longest frozen ${worst.toFixed(2)} s; first hold at ${holdAt_.toFixed(2)} s; ended ${a.role} at (${a.pos.x.toFixed(2)}, ${a.pos.y.toFixed(2)}, ${a.pos.z.toFixed(2)}) (main: hold at (−0.98, 1.90, −4.28) by ~2 s; 297aa7a6: cornered at (1.64, 1.90, −1.80) for 10.73 s)`);
    expect(worst, 'never frozen over the backstop (1 s) + a step').toBeLessThanOrEqual(1.0 + 2 / 60);
    expect(a.role, 'out of retreat / cornered').not.toBe('cornered');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// (6) THE DIFFERENTIAL FUZZ AGAINST MAIN (the lead, after two freezes): NEVER IDLER THAN MAIN, AND NEVER IDLE WITH A LEGAL
// SHOT. FUZZ_N seeded fixtures (default 600; seeds 401–600 are PERCH fixtures, below): 400 flat ones — one archer at the origin (a random facing); the stub player 3–25 m away
// standing, walking past, or closing to 2 m; 0–2 no-draw discs about his path (a shrine's, another group's ambush ground);
// 0–4 thin solids within 6 m of the archer; in a third of them a FULL BUDGET (two archers of other groups 18 m from him,
// drawing by turns). 20 s each. Measured per fixture: IDLE = aware of him (alert), not moving (< 0.1 m/s), no shot of its
// own under way (no draw, release or jab) and its own cooldown done — held only by a refused draw (between its own shots
// it is cooling, not idle) — except HOLDING (not in retreat or cornered) at him inside a no-draw zone: no archer has a
// legal shot there (main and branch both stand; their retreats differ in length, so the stands do by a fraction of a
// second) — or while the budget is full (both turns at him held by other archers: the approved budget, not its refusal). A retreat or cornered archer standing still counts whatever the reason: that is the freeze. MAIN's numbers are a RECORDED TABLE (legalshot.fuzz.main.json: this same generator run on
// main 02b1f6aa's archer, FUZZ_RECORD=1 prints it): per fixture the branch's longest COMPLETED idle stretch ≤ max(main's
// longest stretch, completed or terminal, + the backstop's 1 s; 2 s), its total idle ≤ main's + 2 s, and a stretch still running at the end (a terminal hold) only where main ends in one
// too (else ≤ 2 s). The worst fixture's seed is in the failure message.
// THE GENERATOR's WEIGHTING IS LOAD-BEARING: a first, unweighted generator (300 fixtures, the player anywhere 3–25 m,
// zones anywhere along his path, walls anywhere within 6 m) MISSED BOTH FREEZES (07ac8174, 645166b5). It catches them
// only with half the fixtures putting him INSIDE THE RETREAT DISTANCE (3–9 m), half the zones covering WHERE HE ENDS UP,
// and half the walls CROWDING THE ARCHER (0.6–3.5 m). Keep those weights when changing it.
const FUZZ_ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
/** per fixture: the longest and total idle (s); main's MOVING ticks (recorded, for reference) and the branch's ticks STILL
 *  > 1 s in retreat / cornered while main from there would move, as [from, to] runs */
type FuzzRow = { seed: number; longest: number; total: number; terminal?: number; moving?: number[][]; stillLong?: number[][] };
const runsOf = (ticks: boolean[]) => {
  const out: number[][] = [];
  for (let i = 0; i < ticks.length; i++) if (ticks[i]) (out.length && out[out.length - 1][1] === i - 1 ? (out[out.length - 1][1] = i) : out.push([i, i]));
  return out;
};
function fuzzFixture(seed: number): FuzzRow {
  const r = new Rng(seed * 7919 + 17);
  const solids: ReturnType<typeof solid>[] = [];
  // (half the fixtures crowd the archer: thin walls 0.6–3.5 m from it, where they cut its retreats and its lines)
  const crowd = r.next() < 0.5;
  const nSolid = Math.floor(r.range(0, 5));
  for (let i = 0; i < nSolid; i++) {
    const sr = crowd ? r.range(0.6, 3.5) : r.range(1.2, 6), sb = r.range(-Math.PI, Math.PI);
    const cx = Math.sin(sb) * sr, cz = Math.cos(sb) * sr, len = r.range(1, 4), along = r.next() < 0.5;
    if (Math.hypot(cx, cz) < 1.2) continue; // (not through the archer)
    solids.push(along ? solid(box3(cx - 0.1, 0, cz - len / 2, cx + 0.1, 3, cz + len / 2)) : solid(box3(cx - len / 2, 0, cz - 0.1, cx + len / 2, 3, cz + 0.1)));
  }
  const L = flatLevel(solids);
  const yaw = r.range(-Math.PI, Math.PI);
  const kind = ['stand', 'past', 'close'][Math.floor(r.range(0, 3))];
  // (half the fixtures put him inside its retreat distance: 3–9 m)
  const bearing = r.range(-Math.PI, Math.PI), dist = r.next() < 0.5 ? r.range(3, 9) : r.range(3, 25);
  const start = { x: Math.sin(bearing) * dist, y: 0, z: Math.cos(bearing) * dist };
  // walking past: along the tangent at 1.5 m/s; closing: toward the archer at 1.5 m/s to 2 m
  const tang = { x: Math.cos(bearing), z: -Math.sin(bearing) };
  const at_ = (t: number) => {
    if (kind === 'stand') return { ...start };
    if (kind === 'past') return { x: start.x + tang.x * 1.5 * (t - 10), y: 0, z: start.z + tang.z * 1.5 * (t - 10) };
    const k = Math.max(2, dist - 1.5 * t) / dist;
    return { x: start.x * k, y: 0, z: start.z * k };
  };
  const nZone = Math.floor(r.range(0, 3));
  const enemiesInLevel: EnemySpawn[] = [];
  for (let i = 0; i < nZone; i++) {
    // (half the zones cover him where he ends up: a target the archer may not draw at, inside its retreat distance)
    const p = r.next() < 0.5 ? at_(20) : at_(r.range(0, 20));
    const c = { x: p.x + r.range(-2, 2), y: 0, z: p.z + r.range(-2, 2) };
    if (r.next() < 0.5) (L.checkpoints = L.checkpoints ?? []).push({ id: 100 + i, pos: c, shrine: true, name: 'shrine' } as Level['checkpoints'][number]);
    else enemiesInLevel.push(bladeSpawn(60 + i, at(70, 0, 70), 0, { groupId: 30 + i, ambush: { at: c, radius: r.range(2, 4) } }));
  }
  L.spawns.enemies = enemiesInLevel;
  const budget = r.next() < 1 / 3;
  const spawns: EnemySpawn[] = [archerSpawn(10, at(0, 0, 0), yaw)];
  if (budget) {
    const p0 = at_(0);
    spawns.push(archerSpawn(20, at(p0.x + 18, 0, p0.z), -Math.PI / 2, { groupId: 7 }), archerSpawn(21, at(p0.x - 18, 0, p0.z), Math.PI / 2, { groupId: 8 }));
  }
  // PERCH FIXTURES (seeds > 400; Sol's third freeze): the archer on a raised block 0.5–3 m high, 0–3 thin walls hugging it
  // on the block's top, the player standing still on the ground below 0.5–4 m out from the block's edge, in 70 % of them
  // a no-draw zone (a shrine's or another group's ambush ground) AT HIS FEET; a full budget in a quarter
  let Lx = L, spawnsX = spawns, atX = at_;
  if (seed > 400) {
    const q = new Rng(seed * 104729 + 3);
    const h = q.range(0.5, 3), bx = q.range(1, 3), bz = q.range(1, 3);
    const ps = [solid(box3(-bx, 0, -bz, bx, h, bz))];
    const nw = Math.floor(q.range(0, 4));
    for (let i = 0; i < nw; i++) {
      const sb = q.range(-Math.PI, Math.PI), sr = q.range(0.6, 1.6), len = q.range(1, 3), along = q.next() < 0.5;
      const cx = Math.sin(sb) * sr, cz = Math.cos(sb) * sr;
      ps.push(along ? solid(box3(cx - 0.08, h, cz - len / 2, cx + 0.08, h + 2.6, cz + len / 2)) : solid(box3(cx - len / 2, h, cz - 0.08, cx + len / 2, h + 2.6, cz + 0.08)));
    }
    Lx = flatLevel(ps);
    const pb = q.range(-Math.PI, Math.PI), pd = Math.max(bx, bz) + q.range(0.5, 4);
    const P = { x: Math.sin(pb) * pd, y: 0, z: Math.cos(pb) * pd };
    if (q.next() < 0.7) {
      const c = { x: P.x + q.range(-0.5, 0.5), y: 0, z: P.z + q.range(-0.5, 0.5) };
      if (q.next() < 0.5) Lx.checkpoints = [{ id: 100, pos: c, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
      else Lx.spawns.enemies = [bladeSpawn(60, at(70, 0, 70), 0, { groupId: 30, ambush: { at: c, radius: q.range(1, 3) } })];
    }
    spawnsX = [archerSpawn(10, at(0, h, 0), q.range(-Math.PI, Math.PI))];
    if (q.next() < 0.25) spawnsX.push(archerSpawn(20, at(P.x + 18, 0, P.z), -Math.PI / 2, { groupId: 7 }), archerSpawn(21, at(P.x - 18, 0, P.z), Math.PI / 2, { groupId: 8 }));
    atX = () => ({ ...P });
  }
  const w = arena(spawnsX, atX(0), { level: Lx, player: 'stub' });
  const a = w.archers[0] as unknown as A & { cooldown: number; aware: string };
  w.step();
  w.alertAll();
  let run = 0, longest = 0, total = 0;
  let last = { ...a.pos };
  const moving: boolean[] = [], stillLong: boolean[] = [];
  w.run(20, () => w.input(), () => {
    holdAt(w, atX(w.sim.time));
    const v = Math.hypot(a.pos.x - last.x, a.pos.z - last.z) * 60;
    last = { ...a.pos };
    // (holding — not in retreat or cornered — at a target inside a no-draw zone is no idle: there is no legal shot for any
    // archer; a retreat or cornered archer standing still counts whatever the reason: that is the freeze)
    const inZone = (a as unknown as { inNoDrawZone(c: unknown, p: unknown): boolean }).inNoDrawZone(w.ctx(), w.player.pos);
    // (…and holding while the budget is full — both turns at him held by other archers: waiting for a turn is the approved
    // budget, not a refused draw of its own)
    const turns = turnsInUse(w.sim.physics, w.sim.actors, w.player.id);
    const budgetFull = turns.length >= PRESSURE.k && !turns.includes(10);
    const held = (inZone || budgetFull) && a.role !== 'retreat' && a.role !== 'cornered';
    const idle = a.aware === 'alert' && v < 0.1 && a.shot === 'none' && a.cooldown <= 0 && !held;
    if (idle) {
      run += 1 / 60;
      total += 1 / 60;
    } else {
      longest = Math.max(longest, run); // (a COMPLETED stretch; the one still running at 20 s is the terminal hold, below)
      run = 0;
    }
    moving.push(v >= 0.1);
    // THE INVARIANT's own test: still > 1 s (+ a step) in retreat / cornered while MAIN, FROM WHERE IT STANDS, would move on
    // a usable retreat (main's own planner, keepLine off — the decision main's code takes at this step)
    let mainMoves = false;
    if (run > 1 + 1.5 / 60 && (a.role === 'retreat' || a.role === 'cornered')) {
      const x = a as unknown as { planRetreat(c: unknown, p: Vec3, k?: boolean): { to: Vec3 | null; reach: number }; perceivedTarget(c: unknown): Vec3 | null };
      const P = x.perceivedTarget(w.ctx());
      const mp = P ? x.planRetreat(w.ctx(), P, false) : { to: null, reach: 0 };
      mainMoves = !!mp.to && mp.reach >= ARCHER_AI.cornerMin;
    }
    stillLong.push(mainMoves);
  });
  return { seed, longest: +longest.toFixed(3), total: +total.toFixed(3), terminal: +run.toFixed(3), moving: runsOf(moving), stillLong: runsOf(stillLong) };
}
describe('(6) the differential fuzz against main: never idler than main, never idle with a legal shot', () => {
  it('FUZZ_N seeded fixtures (default 600: 400 flat, 200 perches), 20 s each, against the recorded table from main 02b1f6aa', { timeout: 1_800_000 }, () => {
    const N = Number(FUZZ_ENV.FUZZ_N ?? 600);
    const rows: FuzzRow[] = [];
    for (let s = 1; s <= N; s++) rows.push(fuzzFixture(s));
    if (FUZZ_ENV.FUZZ_RECORD) {
      console.log(`FUZZTABLE ${JSON.stringify(rows)}`);
      return;
    }
    const main = new Map((MAIN_FUZZ as FuzzRow[]).map((m) => [m.seed, m]));
    let worst: { seed: number; over: number; row: FuzzRow; main: FuzzRow } | null = null;
    // THE INVARIANT, directly: at no step is the branch still (idle) in retreat / cornered for more than 1 s while MAIN's
    // decision at that step, from where it stands, is to move. (Compared with main's RECORDED steps instead, the branch's
    // one second of standing shifts every later step of main's own cycle — cornered, search, return — by that second:
    // seed 551 reads 2.17 s of 'still while main moves' though it is main's cycle one backstop late.)
    let worstOverlap = { seed: 0, ticks: 0 };
    const strip = (x: FuzzRow) => ({ seed: x.seed, longest: x.longest, total: x.total });
    for (const row of rows) {
      const m = main.get(row.seed)!;
      // (a stretch still running at 20 s — the TERMINAL hold — is compared as a hold, not a length: one that main ends in too
      // is main's own hold, however soon either reaches it; one main does not end in must be within 2 s)
      const term = (m.terminal ?? 0) > 0 ? 0 : (row.terminal ?? 0) - 2;
      // (+ ARCHER_AI.backstopAfter: the rule's one allowed second of standing can delay main's own clocks — he was seen during
      // it, so main's lose-sight timer in the blind corner main also reaches starts that much later: seed 465, 2.78 s against
      // main's 2.33 s for the same corner stand)
      const over = Math.max(row.longest - Math.max((Math.max(m.longest, m.terminal ?? 0)) + ARCHER_AI.backstopAfter, 2), row.total - (m.total + 2), term);
      if (!worst || over > worst.over) worst = { seed: row.seed, over, row: strip(row), main: strip(m) };
      let ticks = 0;
      for (const [a0, a1] of row.stillLong ?? []) ticks += a1 - a0 + 1;
      if (ticks > worstOverlap.ticks) worstOverlap = { seed: row.seed, ticks };
    }
    console.log(`[legalshot] (6) the invariant: still > 1 s while main moves — worst ${(worstOverlap.ticks / 60).toFixed(2)} s (seed ${worstOverlap.seed})`);
    expect(worstOverlap.ticks, `still > 1 s while main moves: seed ${worstOverlap.seed}, ${(worstOverlap.ticks / 60).toFixed(2)} s`).toBe(0);
    const lMax = Math.max(...rows.map((x) => x.longest)), mMax = Math.max(...(MAIN_FUZZ as FuzzRow[]).slice(0, N).map((x) => x.longest));
    console.log(`[legalshot] (6) fuzz ${N} fixtures: longest idle ${lMax.toFixed(2)} s (main ${mMax.toFixed(2)} s); worst margin ${worst!.over.toFixed(2)} s at seed ${worst!.seed} (branch ${JSON.stringify(worst!.row)} · main ${JSON.stringify(worst!.main)})`);
    expect(worst!.over, `never idler than main: worst fixture seed ${worst!.seed} — branch ${JSON.stringify(worst!.row)}, main ${JSON.stringify(worst!.main)}`).toBeLessThanOrEqual(1e-9);
  });
});
