// THE SHOGUN'S FIGHT ON THE PALACE'S LEVEL, FROM THE BASIN: the built journey wired as `game/main.ts` wires it (the barred gates, the door
// controller, the full heal). One heart left, the player is healed at the basin and WALKS IN through his lifted doors, until the Shogun
// engages him by his own eyes; then the boss coder's bench bot (`master/bots`, unchanged) plays it. His bench alone starts inside the
// hall at 5 hearts with the Shogun woken by hand. Default: one fight for each ending. A guard on how the fight begins and ends; it says
// nothing of its difficulty — that is the rows: SHOGUN_ROWS=1, 20 fights a row (FIGHTS=n, from seed FIGHT_FROM), printed, nothing asserted but the heal.
// SHOGUN_DOORWAY=1: the same skilled bot fighting from his DOORWAY against walking in (FIGHTS, FIGHT_FROM as above), one DUEL line a fight; printed only.
import { describe, expect, it, vi } from 'vitest';
import type { InputState } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import { GateController } from '../../../core/gates';
import { emptyInput } from '../../../core/input';
import { Rng, yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { BossFights } from '../../../game/resume';
import { ThresholdHeal } from '../../../game/threshold';
import { makeHit } from '../../../mechanics/shared/damage';
import { buildJourney } from '../../../world/ascent/journey';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const hook = vi.hoisted(() => ({ world: null as unknown }));
vi.mock('../../../mechanics/boss/master/testkit', async (orig) => {
  const real = (await orig()) as B;
  return { ...real, setupReal: (...a: B[]) => (hook.world as B) ?? real.setupReal(...a), engage: (w: B) => (w.prepared ? undefined : real.engage(w)) };
});
import { masterFight } from '../../../mechanics/boss/master/bots';

const ENV = {'SHOGUN_DOORWAY': '1', 'FIGHTS': '20', 'FIGHT_FROM': '1'} as Record<string, string | undefined>; // (a generated piece, never merged)
const ROWS = ENV.SHOGUN_ROWS === '1';
const ALL = { berserk: true, fire: true, phase: true }, NONE = { berserk: false, fire: false, phase: false };
const BUILT = buildJourney(1);
const GUARDS_SRC = Object.values(import.meta.glob(['../../../mechanics/enemies/*.ts', '../../../mechanics/heavy/*.ts', '../../../mechanics/shared/*.ts', '!../../../**/*.test.ts'], { query: '?raw', import: 'default', eager: true })).map(String);
/** the squads he had to beat to stand at the doors; everyone else on the palace's ground is alive */
const BEATEN = new Set([500, 501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 513, 514, 521]);
const at = (p: B) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;

/** the built journey, wired as the game wires it, every gate lifted, with the player at `from` */
function wired(from: (ph: PhysicsWorld) => { x: number; y: number; z: number }, hearts: number, hp: number, edit?: (L: B) => void, alive: number[] = []) {
  const L = structuredClone(BUILT) as B, fort = L.forts.find((f: B) => L.spawns.enemies.some((e: B) => e.id === f.bossSpawnId && (e.boss ?? 'shogun') === 'shogun'));
  const spawn = L.spawns.enemies.find((e: B) => e.id === fort.bossSpawnId), notes: string[] = [];
  edit?.(L);
  const ph = new PhysicsWorld(L);
  L.spawns.player = from(ph);
  L.spawns.playerYaw = 0;
  const sim = new Sim(L, { activation: true }) as B;
  const barred = new BarredGates(sim, { opened: L.barredGates.map((g: B) => g.id), warn: (m) => notes.push(m) });
  const gates = new GateController(sim, { swing: true, extraSolids: () => barred.solids() as B });
  barred.composeWith(() => gates.refresh());
  const player = components.createPlayer(sim, L) as B;
  player.health.max = hearts;
  player.health.hp = hp;
  const heal = new ThresholdHeal(L, sim.events, sim.physics), fights = new BossFights();
  const log: { type: string; p: B; time: number }[] = [];
  sim.events.onAny((type: string, p: B) => log.push({ type, p, time: sim.time }));
  sim.events.on('bossEngaged', (e: B) => fights.engage(e.fortId, e.enemyId));
  sim.events.on('bossDisengaged', (e: B) => fights.disengage(e.fortId));
  sim.events.on('bossDefeated', (e: B) => fights.defeat(e.fortId));
  barred.restore();
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: B) => e.id === spawn.id || e.groupId === spawn.groupId || (e.groupId >= 500 && e.groupId <= 522 && (!BEATEN.has(e.groupId) || alive.includes(e.groupId)))));
  const master = sim.actors.find((a: B) => a.id === spawn.id) as B;
  const others = sim.actors.filter((a: B) => a !== player && a !== master) as B[];
  const joined = new Set<string>();
  const raw = sim.step.bind(sim);
  const step = (input: InputState = emptyInput(), dt = FIXED_DT) => {
    const c = raw(input, dt);
    gates.step();
    barred.step();
    heal.step(player, { grounded: player.view().grounded, spawning: false, inFight: fights.inFight(player.pos, L.forts, () => true), beaten: fights.beaten });
    for (const a of others) if (a.awareness() !== 'unaware') joined.add(`${a.id} (group ${a.groupId}) ${a.awareness()} at ${at(a.pos)}`);
    return c;
  };
  return { L, fort, spawn, sim, barred, gates, player, master, others, joined, fights, notes, log, step };
}

function walkIn(seed: number, hearts: number) {
  const rng = new Rng(0x7e11 + seed * 6113), x0 = rng.range(-9, 9), z0 = rng.range(929.4, 932.6), pause = rng.range(0, 1.2);
  const { L, fort, spawn, sim, player, master, others, joined, fights, notes, log, step } = wired((ph) => ({ x: x0, y: ph.groundHeight(x0, z0, 79).y, z: z0 }), hearts, 1);
  const go = (tx: number, tz: number, s: number, until: () => boolean) => {
    for (let n = 0; n < s / FIXED_DT && !until(); n++) {
      const p = player.pos, i = emptyInput(), yaw = yawOf({ x: tx - p.x, y: 0, z: tz - p.z });
      if (Math.hypot(tx - p.x, tz - p.z) < 0.5) return;
      i.down.forward = true;
      i.move = { x: 0, y: 1 };
      i.cameraYaw = yaw;
      i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
      i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      step(i);
    }
  };
  for (let n = 0; n < pause / FIXED_DT + 20; n++) step();
  const healed = player.hp(), pool = master.hp(), dormant = !fights.engaged.size;
  const inX = Math.max(-3.5, Math.min(3.5, x0 * 0.35)), on = () => fights.engaged.size > 0;
  go(inX, 932.8, 8, on);
  go(inX, 938, 8, on);
  go(inX, 950, 8, on);
  const w = { prepared: true, sim, log, player, master, step, ctx: () => sim.context(emptyInput(), FIXED_DT), run: (s: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) step(); }, events: (t: string, f: (p: B) => boolean = () => true) => log.filter((e) => e.type === t && f(e.p)) };
  return { w, L, fort, spawn, sim, player, master, others, joined, fights, notes, healed, pool, dormant, from: `(${x0.toFixed(1)}, ${z0.toFixed(1)})`, engagedAt: sim.time as number, engagedPos: at(player.pos), hisPos: at(master.pos) };
}
type In = ReturnType<typeof walkIn>;

/** one fight; and what the bots' record does not hold */
function fight(kind: 'decent' | 'skilled', seed: number, abilities: typeof ALL, hearts = 7, maxTime = 300) {
  const r = walkIn(seed, hearts);
  const x = { r, breakAt: -1, low: hearts, pool1: r.master.hp(), pool2: 0, out: 0, byOthers: 0, t0: r.sim.time as number, outside: 0 };
  r.sim.events.on('hit', (e: B) => { if (e.targetId === r.player.id && e.damage > 0 && r.others.some((a) => a.id === e.attackerId)) x.byOthers += e.damage; });
  hook.world = r.w;
  try {
    const f = masterFight(kind, seed, { abilities, maxTime, onStep: (m: B, p: B) => {
      if (x.breakAt < 0 && m.stageNow() === 2) { x.breakAt = r.sim.time - x.t0; x.pool2 = m.maxHp(); }
      x.low = Math.min(x.low, p.hp());
      if (!m.inArena(p.pos)) x.outside += FIXED_DT;
    } });
    return { f, x };
  } finally { hook.world = null; }
}
const after = (r: In, s: number) => { const n = r.w.log.length; r.w.run(s); return r.w.log.slice(n); };

describe('the Shogun on the palace level', () => {
  const ends = (r: In, types: string[]) => r.w.log.filter((e) => types.includes(e.type) && e.time >= r.engagedAt - 1.5 * FIXED_DT) /* (an event carries the time its step began) */;
  /** healed at the basin, asleep until he goes in, woken by his own sight in his own hall, his health as the user set it */
  const begins = (r: In) => {
    expect(r.healed, 'hearts after the basin').toBe(7);
    expect(r.w.log.filter((e) => e.type === 'gateHeal').map((e) => e.p.amount), 'one heal').toEqual([6]);
    expect(r.dormant, 'he sleeps while the player stands at the basin').toBe(true);
    expect(ends(r, ['bossEngaged']).length, `he wakes by himself as the player comes in: the player is at ${r.engagedPos}`).toBe(1);
    expect([r.pool, r.master.stagePool(1), r.master.stagePool(2)], 'his health: 340 and a tenth more, then 420').toEqual([374, 374, 420]);
  };
  const alone = (r: In, byOthers = 0) => {
    expect(r.others.length, 'the stairwell and the upper ward are alive').toBeGreaterThan(8);
    expect([...r.joined], 'who else woke').toEqual([]);
    expect(byOthers, 'hearts lost to anyone else').toBe(0);
    expect(r.notes, 'warnings from the gates').toEqual([]);
  };

  it.skip('from the basin to his fall: the doors shut behind the player, nobody joins, he breaks at 374 and falls at 420, the doors open', { timeout: 900_000 }, () => {
    // (the first of three seeds the skilled bot wins: a change to the fight may lose it one, not the ending this step is for)
    let got: ReturnType<typeof fight> | null = null;
    for (const seed of [1, 2, 3]) { got = fight('skilled', seed, ALL); if (got.f.won) break; }
    const { f, x } = got!, r = x.r;
    expect(f.won, 'none of three fights won by the skilled bot').toBe(true);
    begins(r);
    expect([x.pool1, x.pool2], 'his health in each half, in the fight').toEqual([374, 420]);
    expect(x.outside, 'seconds the player spent outside the hall').toBe(0);
    r.w.run(3);
    alone(r, x.byOthers);
    expect(ends(r, ['bossDefeated']).length).toBe(1);
    expect(ends(r, ['bossDisengaged', 'playerDied']).length).toBe(0);
    expect(ends(r, ['gate']).map((e) => e.p.closed), 'his doors: swinging, shut, open again').toEqual([false, true, false]);
    expect(r.master.alive()).toBe(false);
    console.log(`SHOGUN won in ${f.t.toFixed(1)} s, armour broken at ${x.breakAt.toFixed(1)} s, hearts lost ${f.damageEvents}`);
  });

  it.skip('from the basin to the player’s death: the doors open, the Shogun goes home whole, nobody joins', { timeout: 900_000 }, () => {
    const r = walkIn(2, 7);
    begins(r);
    for (let n = 0; r.player.alive() && n < 180 / FIXED_DT; n++) r.w.step();
    expect(r.player.alive(), 'standing still, he dies').toBe(false);
    r.w.run(8);
    alone(r);
    expect(ends(r, ['playerDied']).length).toBe(1);
    expect(ends(r, ['bossDisengaged']).length).toBe(1);
    expect(ends(r, ['bossDefeated']).length).toBe(0);
    expect(ends(r, ['gate']).at(-1)?.p.closed, 'his doors').toBe(false);
    expect(r.fights.engaged.size).toBe(0);
    expect([r.master.hp(), r.master.maxHp()], 'whole again').toEqual([374, 374]);
    expect(Math.hypot(r.master.pos.x - r.spawn.pos.x, r.master.pos.z - r.spawn.pos.z), 'metres from his post').toBeLessThan(1);
    // and the player who comes back hurt is healed at the doors again
    r.player.respawn({ ...r.L.spawns.player }, r.sim.context(emptyInput(), FIXED_DT)); // (as the game does, here at the basin)
    r.w.run(0.5);
    expect(r.player.alive(), 'he is back, at the basin').toBe(true);
    r.player.health.hp = 2;
    r.w.run(0.5);
    expect(r.player.hp(), 'hearts after the basin, a second time').toBe(7);
  });

  // (the review, 2026-12-22: his doors must not be a way to wear him down heart by heart. They are none, because he keeps no wound: whoever
  // he lets go meets him whole. The player is PUT outside: whether he can get out by himself is another question.)
  it.skip('wounded, with the player outside: no heal while he is engaged; he lets him go and is whole again, and only then do his doors heal', { timeout: 900_000 }, () => {
    const r = walkIn(3, 7), heals = () => r.w.log.filter((e) => e.type === 'gateHeal'), H = r.L.barredGates.find((g: B) => g.heal).heal;
    begins(r);
    r.master.health.hp = 200;
    const x = (H.min.x + H.max.x) / 2, z = (H.min.z + H.max.z) / 2;
    Object.assign(r.player.pos, { x, y: r.sim.physics.groundHeight(x, z, H.max.y).y, z });
    r.player.health.hp = 2;
    let n = 0;
    for (; r.fights.engaged.size && n < 60 / FIXED_DT; n++) {
      expect([heals().length, r.player.hp() <= 2], 'engaged: no heal').toEqual([1, true]);
      r.w.step();
    }
    expect(r.fights.engaged.size, 'he has let him go').toBe(0);
    expect(n * FIXED_DT, 'seconds outside before he does').toBeGreaterThan(3);
    expect([r.master.hp(), r.master.maxHp()], 'whole again').toEqual([374, 374]);
    r.w.run(1);
    expect([heals().length, r.player.hp()], 'then the doors heal').toEqual([2, 7]);
  });

  // THE STAIR'S SQUAD NEVER GETS IN WITH HIM (the lead): `guardBox` keeps its two reds (3031, 3032) on their stair; its heavy (3030) has no
  // box, only his own 14 m. From beside the heavy, so that he has risen, with all three awake and told where he is twice a second, he makes
  // for the doors, walking or sprinting, and LEADS them: at every turn he waits up to 3 s for one of them to come within 3 m. None of the
  // three is in the hall when the doors shut (or at any time), none in the doors' sweep while they are open (a leaf's length to each side of
  // the bar), and no red is ever off its ground. (CHASE_FREE=1 takes the boxes away and still measures against them: it must fail. On
  // 909d5fe8, before the code that keeps them, the reds came right into the hall with him.)
  const REDS = [3031, 3032], HEAVY = 3030, FREE = ENV.CHASE_FREE === '1', stair = (L: B) => L.spawns.enemies.filter((e: B) => e.groupId === 512 || e.groupId === 522);
  const GUARDED = [...REDS, 3047].every((id) => BUILT.spawns.enemies.some((e: B) => e.id === id && !!e.guardBox)) && GUARDS_SRC.some((t) => /\bguardBox\b/.test(t));
  const CHASES = 'from the stair with its squad after him, straight to the doors, 20 times: none of them in with him, none in the doors’ sweep, no red off its ground';
  if (!GUARDED && !FREE) it.todo(`${CHASES} — WAITS FOR the code that keeps guardBox`);
  else it.skip(CHASES, { timeout: 900_000 }, () => {
    const reach: { x: number; y: number; z: number }[] = [], bad: string[] = [], said: string[] = [], N = Number(ENV.CHASES ?? 20);
    for (let seed = 1; seed <= N; seed++) {
      const rng = new Rng(0x51a1 + seed * 7717), x0 = rng.range(-26.8, -25.2), z0 = rng.range(926.4, 927.8), sprint = seed % 2 === 0;
      const r = wired((ph) => ({ x: x0, y: ph.groundHeight(x0, z0, 78).y, z: z0 }), 7, 7, (L) => { if (FREE) for (const e of stair(L)) delete e.guardBox; });
      const squad = r.others.filter((a) => a.groupId === 512 || a.groupId === 522), box = new Map<number, B>(stair(BUILT).map((e: B) => [e.id, e.guardBox])), g = r.fort.gate, leaf = Math.max(g.max.x - g.min.x, g.max.z - g.min.z) / 2, hall = r.fort.courtyard;
      expect(squad.length, 'the stair’s squad').toBe(3);
      let n = 0, shut = -1, awake = 0, heavyUp = 0, nearest = Infinity, led = -Infinity, deep = { x: -Infinity, y: 0, z: 0 };
      const inside = (a: B) => a.pos.x > hall.min.x && a.pos.x < hall.max.x && a.pos.z > hall.min.z && a.pos.z < hall.max.z, name = (a: B) => `run ${seed}: ${a.id} (${a.class ?? a.constructor.name})`;
      r.sim.events.on('gate', (e: B) => { if (e.fortId === r.fort.id && e.closed && shut < 0) shut = r.sim.time; });
      const tick = (i: InputState) => {
        r.player.health.hp = 7; // (he is not to die on the way: where they get to is the question)
        if (n++ % 30 === 0 && shut < 0) for (const a of squad) a.notice?.(r.sim.context(emptyInput(), FIXED_DT), { ...r.player.pos }, 'group');
        r.step(i);
        for (const a of squad) if (a.alive()) {
          const b = a.bounds(), d = Math.max(g.min.z - b.max.z, b.min.z - g.max.z, g.min.x - b.max.x, b.min.x - g.max.x);
          if (a.awareness() === 'alert') { awake++; if (a.id === HEAVY) heavyUp++; }
          if (a.id === HEAVY && a.pos.x > deep.x) deep = { ...a.pos };
          nearest = Math.min(nearest, d);
          const once = (t: string) => { if (!bad.some((q) => q.startsWith(t.split(' at (')[0]))) bad.push(t); }; // (the first of each kind, each enemy, each run)
          if (inside(a)) once(`${name(a)} is in the hall at ${at(a.pos)}, the doors ${shut < 0 ? 'open' : 'shut'}`);
          else if (d < leaf && shut < 0) once(`${name(a)} is in the doors' sweep at ${at(a.pos)}`);
          const q = box.get(a.id);
          if (q && (a.pos.x < q.min.x - 1e-6 || a.pos.x > q.max.x + 1e-6 || a.pos.z < q.min.z - 1e-6 || a.pos.z > q.max.z + 1e-6)) once(`${name(a)} is off its ground at ${at(a.pos)}`);
        }
      };
      for (let k = 0; k < 20 + (seed % 5) * 12; k++) tick(emptyInput());
      for (const [tx, tz] of [[-25, 922], [-25, 912.6], [-20.6, 910.5], [-8, 922], [0, 931], [0, 938], [0, 945]])
        for (let k = 0; k < 8 / FIXED_DT; k++) {
          const p = r.player.pos, i = emptyInput(), yaw = yawOf({ x: tx - p.x, y: 0, z: tz - p.z });
          if (Math.hypot(tx - p.x, tz - p.z) < 0.7) break;
          i.down.forward = true;
          if (sprint) i.down.sprint = true;
          i.move = { x: 0, y: 1 };
          i.cameraYaw = yaw;
          i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
          i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
          tick(i);
          // (at the turn, and in front of the doors: he lets them come up)
          if (Math.hypot(tx - r.player.pos.x, tz - r.player.pos.z) < 0.7 && tz < 935) {
            const close = () => squad.some((a) => a.alive() && Math.hypot(a.pos.x - r.player.pos.x, a.pos.z - r.player.pos.z) < 3);
            for (let q = 0; q < 3 / FIXED_DT && !close(); q++) tick(emptyInput());
            if (close()) led = Math.max(led, r.player.pos.z);
          }
        }
      const there = at(r.player.pos), t0 = r.log.find((e) => e.type === 'bossEngaged')?.time ?? -1;
      for (let k = 0; k < 12 / FIXED_DT && shut < 0; k++) tick(emptyInput());
      for (let k = 0; k < 1 / FIXED_DT; k++) tick(emptyInput());
      if (t0 < 0) bad.push(`run ${seed}: the Shogun never woke, with him at ${there}`);
      else if (shut < 0) bad.push(`run ${seed}: the doors never shut, with him at ${there}`);
      if (!awake) bad.push(`run ${seed}: the squad never woke`);
      if (!heavyUp) bad.push(`run ${seed}: the heavy never rose`);
      reach.push(deep);
      said.push(`${shut < 0 ? '-' : (shut - t0).toFixed(2)}/${nearest.toFixed(1)}${FREE ? ` (with him as far as z ${led.toFixed(0)}; at the end ${squad.map((a) => `${a.id} ${at(a.pos)} ${a.awareness()}`).join(', ')})` : ''}`);
    }
    console.log(`SHOGUN CHASE${FREE ? ' [no guard boxes]' : ''}: ${N} runs, seconds from his waking to the doors shut / the squad's nearest to the doors in metres: ${said.join(' ')}; the heavy came farthest east to ${at(reach.reduce((a, c) => (c.x > a.x ? c : a)))}, into the forecourt (x over -21.4) in ${reach.filter((c) => c.x > -21.4).length}; ${bad.length} faults${bad.length ? `: ${bad.slice(0, 16).join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
  });

  // …NOR DOES THE RISEN HEAVY JOIN THE FORECOURT'S FIGHT (the lead): its five are alive (two reds, then the three whites), he has raised 3030 and
  // comes up the stair with the squad after him, and stands and is fought at places all over the court: the heavy comes to him only where
  // that is within 14 m of his post, and never more than five are up and on the court's floor with him at once
  const FIGHTS: [string, number, number][] = [['by the west gap', -17, 912.5], ['before the ruined gate', 0, 915], ['the middle', 0, 924], ['before the doors, west', -12.5, 929.5], ['the east side', 14, 922], ['the north-west corner', -19.5, 931.5]];
  const JOINS = 'the risen heavy of the last stair leaves the forecourt’s five to their fight, unless it is within 14 m of his post; never more than five at once';
  if (!GUARDED && !FREE) it.todo(`${JOINS} — WAITS FOR the code that keeps guardBox`);
  else it.skip(JOINS, { timeout: 900_000 }, () => {
    const post = BUILT.spawns.enemies.find((e: B) => e.id === HEAVY)!.pos, bad: string[] = [], said: string[] = [];
    for (const [where, fx, fz] of FIGHTS) for (const seed of [1, 2]) {
      const r = wired((ph) => ({ x: -26 + seed * 0.3, y: ph.groundHeight(-26, 927, 76).y, z: 927 }), 7, 7, undefined, [513, 514]);
      const squad = r.others.filter((a) => a.groupId === 512 || a.groupId === 522), five = r.others.filter((a) => a.groupId === 513 || a.groupId === 514), heavy = squad.find((a) => a.id === HEAVY) as B;
      expect([squad.length, five.length]).toEqual([3, 5]);
      const near = Math.hypot(fx - post.x, fz - post.z) <= 14, onFloor = (a: B) => a.pos.x > -21.4 && a.pos.x < 22 && a.pos.z > 905 && a.pos.z < 935 && a.pos.y > 77;
      let up = 0, most = 0, who = '', closest = Infinity, struck = 0, n = 0;
      r.sim.events.on('hit', (e: B) => { if (e.targetId === r.player.id && e.attackerId === HEAVY && e.damage > 0 && onFloor(r.player)) struck++; });
      const tick = (i: InputState) => {
        r.player.health.hp = 7;
        r.step(i);
        n++;
        if (heavy.awareness() === 'alert') up++;
        const on = [...squad, ...five].filter((a) => a.alive() && a.awareness() !== 'unaware' && onFloor(a));
        if (on.length > most) { most = on.length; who = on.map((a) => a.id).join(' '); }
      };
      const to = (tx: number, tz: number, s: number, near_ = 0.7) => {
        for (let k = 0; k < s / FIXED_DT; k++) {
          const p = r.player.pos, i = emptyInput(), yaw = yawOf({ x: tx - p.x, y: 0, z: tz - p.z });
          if (Math.hypot(tx - p.x, tz - p.z) < near_) return;
          i.down.forward = true;
          i.move = { x: 0, y: 1 };
          i.cameraYaw = yaw;
          i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
          i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
          tick(i);
        }
      };
      for (let k = 0; k < 40; k++) tick(emptyInput());
      const raised = up > 0;
      for (const a of squad) a.notice?.(r.sim.context(emptyInput(), FIXED_DT), { ...r.player.pos }, 'group');
      for (const [x, z] of [[-25, 922], [-25, 912.6], [-20.6, 910.5]]) to(x, z, 6);
      to(fx, fz, 8);
      // 12 s among the two reds, then they fall and 12 s among the whites; a blow moves him: he comes back to his place
      for (const half of [0, 1]) {
        if (half) for (const a of five.filter((q) => q.groupId === 513)) a.receiveHit(makeHit(r.player, a, { kind: 'swipe', heavy: true, damage: 9999, knockback: 0 }), r.sim.context(emptyInput(), FIXED_DT));
        for (let t = 0; t < 12 / FIXED_DT; t += 30) {
          to(fx, fz, 0.5, 1.2);
          for (let k = 0; k < 30; k++) tick(emptyInput());
          if (onFloor(heavy)) closest = Math.min(closest, Math.hypot(heavy.pos.x - r.player.pos.x, heavy.pos.z - r.player.pos.z));
        }
      }
      const name = `${where}, run ${seed}`;
      if (!raised) bad.push(`${name}: the heavy never rose`);
      if (!near && (closest < 6 || struck)) bad.push(`${name}: the heavy joined: ${closest.toFixed(1)} m from him, ${struck} blows`);
      if (most > 5) bad.push(`${name}: ${most} at once: ${who}`);
      said.push(`${name} (${Math.hypot(fx - post.x, fz - post.z).toFixed(0)} m from his post): heavy ${closest < Infinity ? `within ${closest.toFixed(1)} m` : 'not on the floor'}, ${struck} blows; most at once ${most}`);
    }
    console.log(`SHOGUN FORECOURT with the stair's heavy risen: ${said.join(' | ')}`);
    expect(bad).toEqual([]);
  });

  const med = (a: number[]) => { const q = [...a].sort((m, n) => m - n); return q.length ? (q.length % 2 ? q[(q.length - 1) / 2] : (q[q.length / 2 - 1] + q[q.length / 2]) / 2) : NaN; };
  const N = Number(ENV.FIGHTS ?? 20), FROM = Number(ENV.FIGHT_FROM ?? 1);
  for (const kind of ['decent', 'skilled'] as const)
    for (const [label, abilities] of [['no powers', NONE], ['all three powers', ALL]] as const)
      it.runIf(ROWS)(`${kind}, ${label}: ${N} fights at 7 hearts`, { timeout: 3_000_000 }, () => {
        type F = ReturnType<typeof fight>;
        const rows: { seed: number; f: F['f']; x: F['x']; r: F['x']['r']; clean: boolean; nudges: number; end: ReturnType<typeof after> }[] = [];
        for (let seed = FROM; seed < FROM + N; seed++) {
          const { f, x } = fight(kind, seed, abilities), r = x.r;
          const end = after(r, 1), over = r.w.log.filter((e) => e.time >= r.engagedAt);
          const clean = f.won ? over.filter((e) => e.type === 'bossDefeated').length === 1 && over.filter((e) => e.type === 'gate').at(-1)?.p.closed === false : f.died ? over.some((e) => e.type === 'bossDisengaged') : false;
          rows.push({ seed, f, x, r, clean, nudges: over.filter((e) => e.type === 'gateNudge').length, end });
          console.log(`ROWFIGHT ${kind} | ${label} | ${seed}: ${f.won ? 'won' : f.died ? 'died' : 'timeout'} ${f.t.toFixed(1)} s, lost ${f.damageEvents}, lowest ${x.low}, left ${Math.max(0, 7 - f.pipsLost)}, armour broken ${x.breakAt < 0 ? 'no' : x.breakAt.toFixed(1)}, his health left ${f.hpLeft.toFixed(0)}, healed to ${r.healed}, pools ${x.pool1}/${x.pool2 || '-'}, others ${x.byOthers}, joined ${r.joined.size}, killer ${f.killer ?? '-'}, clean end ${clean}`);
        }
        const won = rows.filter((q) => q.f.won), died = rows.filter((q) => q.f.died);
        const all = (g: (q: (typeof rows)[number]) => number, of = rows) => of.map(g), kill: Record<string, number> = {}, by: Record<string, number> = {};
        for (const q of died) kill[q.f.killer ?? '?'] = (kill[q.f.killer ?? '?'] ?? 0) + 1;
        for (const q of rows) for (const [k, v] of Object.entries(q.f.byAttack)) by[k] = (by[k] ?? 0) + v;
        console.log(`ROW ${kind} | ${label}: won ${won.length}, died ${died.length} (${died.filter((q) => q.x.breakAt < 0).length} in his first half, ${died.filter((q) => q.x.breakAt >= 0).length} in his second), timeouts ${rows.length - won.length - died.length} of ${rows.length} | win seconds median ${med(all((q) => q.f.t, won)).toFixed(1)} (${Math.min(...all((q) => q.f.t, won)).toFixed(0)}–${Math.max(...all((q) => q.f.t, won)).toFixed(0)}) | death seconds median ${med(all((q) => q.f.t, died)).toFixed(1)} | hearts lost in all fights median ${med(all((q) => q.f.damageEvents))}, in wins median ${med(all((q) => q.f.damageEvents, won))} max ${Math.max(...all((q) => q.f.damageEvents, won))} | hearts left on a win median ${med(all((q) => 7 - q.f.pipsLost, won))} | armour broken in ${rows.filter((q) => q.x.breakAt >= 0).length}, median ${med(all((q) => q.x.breakAt, rows.filter((q) => q.x.breakAt >= 0))).toFixed(1)} s | killers ${JSON.stringify(kill)} | hearts by attack ${JSON.stringify(by)} | healed to 7 in ${rows.filter((q) => q.r.healed === 7).length}, engaged by himself in ${rows.filter((q) => q.r.fights.engaged.size + q.r.fights.beaten.size > 0 || q.f.died).length}, clean ends ${rows.filter((q) => q.clean).length}, fights with others joining ${rows.filter((q) => q.r.joined.size || q.x.byOthers).length}, door nudges ${rows.reduce((a, q) => a + q.nudges, 0)}, outside the hall ${Math.max(...all((q) => q.x.outside)).toFixed(2)} s at most, distinct fights ${new Set(rows.map((q) => `${q.f.t.toFixed(3)}/${q.f.damageEvents}/${q.f.hpLeft.toFixed(2)}`)).size}`);
        expect(rows.every((q) => q.r.healed === 7)).toBe(true);
      });
});

// ——— THE DOORWAY AGAINST THE HALL (the lead's condition: his doorway must not be both more often won and cheaper in hearts) ———
// The bot's own dodges, blows and powers; while the doors are open a routine decides only where he stands: in or before the doorway,
// with a step over the hall's edge every few seconds, so that the Shogun does not let go. Shut in, the bot has the fight to itself.
// He is INSIDE where the door controller says so: his middle in `sealInside ?? courtyard`. A STRETCH: from the Shogun's waking (or the doors'
// opening) until they shut, he lets go, or the fight ends; health lost in it is counted by where the player stood when the blow landed.
interface Doorway { stand: number; every: number }
interface Stretch { loss: number; outside: number; last: number; from: number; end: string }
function duel(seed: number, way: Doorway | null) {
  const r = walkIn(seed, 7), p = r.player, m = r.master, sim = r.sim, raw = r.w.step, t0 = sim.time as number, F = r.fort, box = F.sealInside ?? F.courtyard, edge = box.min.z as number;
  const shut = (): boolean => sim.physics.dynamicSolids().some((s: B) => s.tag === 'gate' && s.group === F.id), within = (q: B): boolean => q.x >= box.min.x && q.x <= box.max.x && q.z >= box.min.z && q.z <= box.max.z;
  const x = { seed, end: 'unfinished', t: 0, lost: 0, shutAt: -1, letGo: 0, inside: 0, outside: 0, stretches: [] as Stretch[], bench: '' };
  let hp = p.hp(), since = 0, going = false, swinging = false, n = 0, now: Stretch | null = { loss: 0, outside: 0, last: 0, from: 0, end: '' };
  const close = (end: string) => { if (now) { now.end = end; x.stretches.push(now); now = null; } };
  sim.events.on('gate', (e: B) => { if (e.fortId === F.id) swinging = !!e.closeIn; });
  sim.events.on('bossDisengaged', () => { x.letGo++; close('lets go'); });
  sim.events.on('bossEngaged', () => { now ??= { loss: 0, outside: 0, last: 0, from: sim.time - t0, end: '' }; });
  /** the routine's word on this step's input: `pin` is the bot's */
  const place = (pin: InputState, w: Doorway) => {
    since += FIXED_DT;
    const q = p.pos, sn = Math.sin(pin.cameraYaw), cs = Math.cos(pin.cameraYaw), acts = pin.pressed as Record<string, boolean>;
    let dx = sn * pin.move.y - cs * pin.move.x, dz = cs * pin.move.y + sn * pin.move.x; // (his own move, in the world)
    if (acts.dodge || acts.ability3) { if (dz > 0.05 && q.z > edge - 2.5) dz = -dz; } // a dodge is his own, never one that carries him into the hall
    else if (p.motor.mode !== 'dodge') {
      if (q.z >= edge + 0.06) { going = false; since = 0; } else if (since >= w.every) going = true;
      const chase = pin.move.y > 0.5 && !!pin.down.sprint && m.pos.z < edge + 2.5 && !swinging; // an opening within reach of the doorway: he takes it
      if (!chase) {
        if (going || q.z > w.stand + 0.15 || (swinging && q.z > edge - 1.4)) { dx = Math.max(-1, Math.min(1, -q.x * 0.3)); dz = (going ? edge + 0.4 : w.stand) > q.z ? 1 : -1; }
        else if (q.z < w.stand - 1.5) { dx = 0; dz = 1; }
        else if (Math.abs(q.x) > 3.2) { dx = -Math.sign(q.x); dz = 0; }
        else if (!acts.attack && !acts.ability2 && !acts.ability1) { dz = Math.min(0, dz); if (Math.abs(q.x + dx) > 3.4) dx = 0; }
      }
      if (!acts.attack && !acts.ability2 && Math.hypot(m.pos.x - q.x, m.pos.z - q.z) > 4 && n % 40 === 0) acts.throw = true;
    }
    const l = Math.hypot(dx, dz), ux = l > 0.05 ? dx / l : 0, uz = l > 0.05 ? dz / l : 0, mv = { x: -cs * ux + sn * uz, y: sn * ux + cs * uz };
    pin.move = mv;
    Object.assign(pin.down, { forward: mv.y > 0.3, back: mv.y < -0.3, right: mv.x > 0.3, left: mv.x < -0.3 });
    if (l > 0.05 && (q.z > edge || swinging)) pin.down.sprint = true;
  };
  r.w.step = (pin: InputState = emptyInput()) => {
    n++;
    const was = shut();
    if (way && !was && p.alive()) place(pin, way);
    const h0 = m.hp(), s0 = m.stageNow(), inside = within(p.pos), c = raw(pin), h1 = m.hp(), s1 = m.stageNow(), d = s1 > s0 ? h0 : s1 === s0 && h1 < h0 ? h0 - h1 : 0;
    if (d > 0) { x[inside ? 'inside' : 'outside'] += d; if (now && !was) { now.loss += d; if (!inside) now.outside += d; now.last = sim.time - t0 - now.from; } }
    if (p.hp() < hp) x.lost += hp - p.hp();
    hp = p.hp();
    if (shut()) { close('shut'); if (x.shutAt < 0) x.shutAt = sim.time - t0; }
    return c;
  };
  hook.world = r.w;
  // (the bench throws after a fight in which one of its searches never found a point, as it may outside the hall; the fight itself is whole)
  try { masterFight('skilled', seed, { abilities: ALL, maxTime: 300 }); } catch (e) { x.bench = String((e as Error).message).slice(0, 80); } finally { hook.world = null; }
  x.end = !m.alive() ? 'won' : !p.alive() ? 'died' : 'unfinished';
  x.t = sim.time - t0;
  close(x.end);
  return x;
}
describe('the Shogun from his doorway', () => {
  const N = Number(ENV.FIGHTS ?? 20), FROM = Number(ENV.FIGHT_FROM ?? 1), g = (v: number, d = 0) => v.toFixed(d), med = (v: number[]) => { const q = [...v].sort((a, b) => a - b); return (q[(q.length - 1) >> 1] + q[q.length >> 1]) / 2; };
  for (const [name, way] of [['walks in', null], ['doorway z 934.2', { stand: 934.2, every: 4.5 }], ['doorway z 932.5', { stand: 932.5, every: 4 }]] as [string, Doorway | null][])
    it.runIf(ENV.SHOGUN_DOORWAY === '1' && name === 'doorway z 934.2')(`${name}: the skilled bot, all three powers, 7 hearts`, { timeout: 3_000_000 }, () => {
      const all: ReturnType<typeof duel>[] = [];
      for (let seed = FROM; seed < FROM + N; seed++) {
        const q = duel(seed, way), top = q.stretches.reduce((a, b) => (b.loss > a.loss ? b : a), q.stretches[0]);
        all.push(q);
        console.log(`DUEL ${name} | ${seed}: ${q.end} ${g(q.t, 1)} s, hearts lost ${q.lost}, most health lost in one stretch with the doors open ${g(top.loss)} (${g(top.outside)} from outside, ${g(top.loss - top.outside)} from inside; over ${g(top.last, 1)} s, then ${top.end}); in the whole fight ${g(q.outside)} from outside, ${g(q.inside)} from inside; ${q.shutAt < 0 ? 'never shut' : `first shut at ${g(q.shutAt, 1)} s`}, let go ${q.letGo}${q.bench ? ` | bench: ${q.bench}` : ''}`);
      }
      const of = (e: string) => all.filter((q) => q.end === e).length, st = all.flatMap((q) => q.stretches), sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
      console.log(`DUEL TOTAL ${name}: won ${of('won')}, died ${of('died')}, unfinished ${of('unfinished')} of ${N}; hearts lost, median ${med(all.map((q) => q.lost))}; most health lost in one stretch with the doors open ${g(Math.max(...st.map((q) => q.loss)))}, from outside ${g(Math.max(...st.map((q) => q.outside)))}; all health lost from outside ${g(sum(all.map((q) => q.outside)))}, from inside ${g(sum(all.map((q) => q.inside)))}; never shut in ${all.filter((q) => q.shutAt < 0).length}`);
      expect(all.length).toBe(N);
    });
});
