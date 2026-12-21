// AN ARCHER WITH A LEGAL SHOT SHOOTS (the lead's ruling on the shrine alley, #455) — the loops it fixes, each a fixture:
// (1) FLEEING INTO BLINDNESS: it sees him, retreats to a point with no line of fire, turns cornered unseen, searches,
//     returns, sees him, retreats … (0 arrows). Now a retreat only goes to a point that keeps a line of fire to his chest;
//     with none, it holds and draws. The alley's own case: #124 and the player hanging from the east wall's south end.
// (2) A RETREAT THAT NEVER ARRIVES (its way blocked): no more than ARCHER_AI.retreatDrawAfter s in retreat without arriving
//     or drawing — then a legal shot is taken.
// (3) A LOOKOUT's WATCH DWELL after two draws lost to sight is for a target it has LOST: one it sees again is drawn on.
// (4) CORNERED beyond its jab: cornered.test.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { Sim } from '../../core/sim';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { components } from '../../game/registry';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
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
