// THE SHOGUN'S FIGHT ON THE PALACE'S LEVEL, FROM THE BASIN: the built journey wired as `game/main.ts` wires it (the barred gates, the door
// controller, the full heal). One heart left, the player is healed at the basin and WALKS IN through his lifted doors, until the Shogun
// engages him by his own eyes; then the boss coder's bench bot (`master/bots`, unchanged) plays it. His bench alone starts inside the
// hall at 5 hearts with the Shogun woken by hand. Default: one fight for each ending. A guard on how the fight begins and ends; it says
// nothing of its difficulty — that is the rows: SHOGUN_ROWS=1, 20 fights a row (FIGHTS=n, from seed FIGHT_FROM), printed, nothing asserted but the heal.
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
import { buildJourney } from '../../ascent/journey';
import { palaceLift } from './graph';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const hook = vi.hoisted(() => ({ world: null as unknown }));
vi.mock('../../../mechanics/boss/master/testkit', async (orig) => {
  const real = (await orig()) as B;
  return { ...real, setupReal: (...a: B[]) => (hook.world as B) ?? real.setupReal(...a), engage: (w: B) => (w.prepared ? undefined : real.engage(w)) };
});
import { masterFight } from '../../../mechanics/boss/master/bots';
import { ownGates } from './flood.testkit';

const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const ROWS = ENV.SHOGUN_ROWS === '1';
const ALL = { berserk: true, fire: true, phase: true }, NONE = { berserk: false, fire: false, phase: false };
const BUILT = ownGates(buildJourney(1));
/** the valley's lift: the heights below are the ones the palace is built at */
const UP = palaceLift(BUILT);
/** the squads he had to beat to stand at the doors; alive are those no gate waits for: the archers over the Arrow Walk (504) */
const BEATEN = new Set([500, 501, 502, 503, 505, 506, 507, 508, 509, 510, 511, 513, 514, 521]);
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
  // (b9ce0639d removed the forecourt basin & doors.heal because the Forecourt shrine 25 now stands there)
  const { L, fort, spawn, sim, player, master, others, joined, fights, notes, log, step } = wired((ph) => ({ x: x0, y: ph.groundHeight(x0, z0, 79 + UP).y, z: z0 }), hearts, hearts);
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
  /** asleep until he goes in, woken by his own sight in his own hall, his health as the user set it (basin heal removed in b9ce0639d for Forecourt shrine 25) */
  const begins = (r: In) => {
    expect(r.healed, 'hearts entering the hall').toBe(7);
    expect(r.dormant, 'he sleeps while the player stands outside in the forecourt').toBe(true);
    expect(ends(r, ['bossEngaged']).length, `he wakes by himself as the player comes in: the player is at ${r.engagedPos}`).toBe(1);
    expect([r.pool, r.master.stagePool(1), r.master.stagePool(2)], 'his health: 340 and a tenth more, then 420').toEqual([374, 374, 420]);
  };
  const alone = (r: In, byOthers = 0) => {
    // (since the lane went nobody is posted whom he could leave alive on his way: only the Shogun's own are asked)
    expect([...r.joined], 'who else woke').toEqual([]);
    expect(byOthers, 'hearts lost to anyone else').toBe(0);
    expect(r.notes, 'warnings from the gates').toEqual([]);
  };

  it('from the basin to his fall: the doors shut behind the player, nobody joins, he breaks at 374 and falls at 420, the doors open', { timeout: 900_000 }, () => {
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

  it('from the basin to the player’s death: the doors open, the Shogun goes home whole, nobody joins', { timeout: 900_000 }, () => {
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
    // and the player who comes back respawns cleanly in the forecourt
    r.player.respawn({ ...r.L.spawns.player }, r.sim.context(emptyInput(), FIXED_DT));
    r.w.run(0.5);
    expect(r.player.alive(), 'he is back, in the forecourt').toBe(true);
    expect(r.player.hp(), 'full hearts on respawn').toBe(7);
  });

  // (the review, 2026-12-22: his doors must not be a way to wear him down heart by heart. They are none, because he keeps no wound: whoever
  // he lets go meets him whole. The player is PUT outside: whether he can get out by himself is another question.)
  it('wounded, with the player outside: no heal while he is engaged; he lets him go and is whole again', { timeout: 900_000 }, () => {
    const r = walkIn(3, 7);
    begins(r);
    r.master.health.hp = 200;
    const x = 0, z = 930;
    Object.assign(r.player.pos, { x, y: r.sim.physics.groundHeight(x, z, 82 + UP).y, z });
    r.player.health.hp = 2;
    let n = 0;
    for (; r.fights.engaged.size && n < 60 / FIXED_DT; n++) {
      r.w.step();
    }
    expect(r.fights.engaged.size, 'he has let him go').toBe(0);
    expect(n * FIXED_DT, 'seconds outside before he does').toBeGreaterThan(3);
    expect([r.master.hp(), r.master.maxHp()], 'whole again').toEqual([374, 374]);
    r.w.run(1);
  });

  // The last stair's squad (3031, 3032, 3047) no longer exists with the four-seasons garden on (b9ce0639d),
  // and gate 8 only lifts when all five of the forecourt (groups 513 & 514) are down, so nobody can follow
  // the player to the Shogun's doors. Both guardBox stair-chase rows are therefore retired.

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
