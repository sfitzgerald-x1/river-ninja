// OVER THE FORECOURT's SOUTH WALL, AND INTO THE HALL FROM ABOVE (the Mechanics Lead's conditions for leaving that wall as it is): the wall
// at z 906 (#370 on seed 1, a slide-off top at 81) stands 3 m over the Shogun's court and 13 m over the garden, so a double jump takes
// him over it and down into the garden: a way back, never a way on. It may stay while these hold, with the real player on the built level:
//   (1) in the middle of the forecourt's fight he goes over: nobody follows, the five let him go by their ordinary rules, no heart
//       comes back to him by waiting (#534), and no gate opens or shuts for it;
//   (2) into the audience hall, from its landing (W5) or by its south door, with its gate (5) shut and its fight not begun: the red and the waiting
//       heavy keep their rules, the gate opens when both are dead, and he is never shut in with nobody left to kill.
//   (3) he dies in the garden: he comes back at the shrine he last took, not at one he skipped.
// (That no standing place in the garden, his landing at z 901.3 among them, takes the Forecourt shrine is `shrines.test.ts`: "no palace
// shrine is within 5 m of the far side of a wall ... and no standing place of the last stairwell or the garden takes the Forecourt shrine".)
import { describe, expect, it } from 'vitest';
import { BarredGates, LIFT_CLEAR_S } from '../../../core/barredGates';
import type { Actor, EnemySpawn, InputState } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { previousShrinePos, resolveResumePose, resumePlayer, resumePoint, ShrineTracker, shrinesOf } from '../../../game/resume';
import type { Player } from '../../../mechanics/player';
import { inp } from '../../../mechanics/player/testkit';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { AMBUSH, REWARD } from '../../../mechanics/shared/tuning';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { palaceLift } from './graph';
import { ownGates } from './flood.testkit';

const T = { timeout: 1_800_000 };
const BUILT = ownGates(buildJourney(1));
/** the valley's lift: the heights below are the ones the palace is built at */
const UP = palaceLift(BUILT);
type Foe = Actor & { groupId?: number; notice(ctx: unknown, at: Vec3, why: string): void; maxHp?(): number };
const RUNS = 20;
const WALL_Z = 906;
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

function world(at: Vec3, yaw: number, groups: number[] | 'all', opened: number[]) {
  const L = structuredClone(BUILT);
  L.spawns.player = { ...at };
  L.spawns.playerYaw = yaw;
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Player;
  const warnings: string[] = [], moved: string[] = [];
  const gates = new BarredGates(sim, { opened, warn: (m) => warnings.push(m) });
  const palace = (e: EnemySpawn) => e.groupId >= 500 && e.groupId <= 522;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: EnemySpawn) => (groups === 'all' ? palace(e) : groups.includes(e.groupId))));
  // (a restored run: judged with its enemies in place, as the game does; a fresh one is never restored)
  if (opened.length) gates.restore();
  sim.events.on('barredGate', (e) => void moved.push(`gate ${e.gateId} at ${sim.time.toFixed(1)} s`));
  // (room to be hit in: what is measured is who comes and that no heart comes back by itself, not how he fares)
  Object.assign(player.health, { max: 99, hp: 97 });
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => { const c = raw(input, dt); gates.step(); return c; };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const of = (...g: number[]) => (sim.actors as unknown as Foe[]).filter((a) => a.groupId !== undefined && g.includes(a.groupId) && a.hp() > 0);
  const still = (): InputState => {
    const i = emptyInput(), y = player.view().yaw, p = player.pos;
    i.cameraYaw = y;
    i.cameraPos = { x: p.x - 5 * Math.sin(y), y: p.y + 2.2, z: p.z - 5 * Math.cos(y) };
    i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
    return i;
  };
  const wait = (s: number, until?: () => boolean): boolean => {
    for (let n = Math.round(s / FIXED_DT); n > 0; n--) { if (until?.()) return true; sim.step(still(), FIXED_DT); }
    return until?.() ?? true;
  };
  const kill = (a: Foe) => wait(5, () => { if (a.hp() > 0) deliverHit(ctx(), a as unknown as Actor, makeHit(player as unknown as Actor, a as unknown as Actor, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true })); return a.hp() <= 0; });
  return { L, sim, player, gates, warnings, moved, ctx, of, wait, kill };
}
type World = ReturnType<typeof world>;

/** He runs at the wall and jumps twice, again until he is over; the seconds it took, or null after 12 s. */
function over(w: World, x: number): number | null {
  const p = w.player, t0 = w.sim.time;
  let last = -99, first = -99;
  for (let k = 0; k < 720; k++) {
    if (p.pos.z < WALL_Z - 0.4) return w.sim.time - t0;
    const ground = p.motor.grounded, near = p.pos.z - WALL_Z < 2.2;
    const press = (ground && near && k - last > 30) || (!ground && k === first + 18) || p.motor.mode === 'ledgeHang';
    if (press) { if (ground) first = k; last = k; }
    const yaw = near ? Math.PI : Math.atan2(x - p.pos.x, WALL_Z + 1 - p.pos.z);
    w.sim.step(inp({ yaw, down: ['forward', 'sprint', ...(k - last < 20 ? (['jump'] as const) : [])], pressed: press ? ['jump'] : [] }), FIXED_DT);
  }
  return null;
}

const REDS = 513, WHITES = 514;
/** every barred gate on the main way before his doors, and the side doors that lift with them */
const BEFORE = (BUILT.barredGates ?? []).filter((g) => g.id !== 8).map((g) => g.id);

describe('(1) over the forecourt’s south wall in the middle of its fight', () => {
  for (const whites of [false, true])
    it(`all five alive, ${whites ? 'the whites up too' : 'the reds on him, the whites still standing by'}: nobody follows, they let him go, and no heart comes back by waiting`, T, () => {
      const bad: string[] = [], let_: number[] = [], took: number[] = [];
      for (let n = 0; n < RUNS; n++) {
        const x = -16 + (n % 5) * 1.5 + (n >= 10 ? 27 : 0); // (west and east of the dry garden)
        const w = world({ x, y: 78 + UP, z: 912.5 }, 0, [REDS, WHITES], BEFORE), five = w.of(REDS, WHITES);
        expect(five.length).toBe(5);
        w.wait(0.3 + n * 0.1);
        for (const r of w.of(REDS)) r.notice(w.ctx(), { ...w.player.pos }, 'group');
        // (the reds alive, only his own hit on one of them raises the whites)
        if (whites) { const q = w.of(WHITES)[0] as unknown as Actor; deliverHit(w.ctx(), q, makeHit(w.player as unknown as Actor, q, { kind: 'shuriken', damage: 1, knockback: 0 })); }
        if (w.gates.isOpen(8)) bad.push(`run ${n}: his doors are open before he goes`);
        w.wait(2 + (n % 4));
        const up = five.filter((a) => a.awareness() !== 'unaware').length;
        if (up !== (whites ? 5 : 2)) bad.push(`run ${n}: ${up} up when he goes`);
        const moved0 = w.moved.length, s = over(w, x);
        if (s === null) { bad.push(`run ${n}: he never got over, at ${show(w.player.pos)}`); continue; }
        took.push(s);
        const t0 = w.sim.time;
        w.player.health.hp = 97;
        let gone = -1, hp = 97;
        w.wait(45, () => {
          for (const a of five) if (a.pos.z < WALL_Z - 0.4 || a.pos.y < 77 + UP) bad.push(`run ${n}: ${a.id} follows, at ${show(a.pos)}`);
          const on = five.some((a) => a.awareness() !== 'unaware' || (a as { withdrawn?(): boolean }).withdrawn?.() === true);
          if (on) { if (gone >= 0) bad.push(`run ${n}: on him again`); gone = -1; } else if (gone < 0) gone = w.sim.time - t0;
          const h = w.player.health.hp;
          if (h > hp) bad.push(`run ${n}: a heart came back by itself after ${(w.sim.time - t0).toFixed(1)} s`); // (#534: hearts never come back by waiting)
          hp = h;
          // (longer than a heart took to come back when they still did)
          return (gone >= 0 && w.sim.time - t0 - gone > REWARD.regen.delay + REWARD.regen.interval + 1) || bad.length > 8;
        });
        if (five.some((a) => a.hp() <= 0)) bad.push(`run ${n}: one of the five died`);
        if (gone >= 0 && w.player.pos.y > 70 + UP) bad.push(`run ${n}: he is not in the garden but at ${show(w.player.pos)}`);
        if (gone < 0) bad.push(`run ${n}: they never let go`); else let_.push(gone);
        if (w.moved.length !== moved0 || w.gates.isOpen(8) || w.warnings.length) bad.push(`run ${n}: gates ${w.moved.slice(moved0).join(', ')}; warnings ${w.warnings.join(', ')}`);
      }
      const r = (v: number[]) => (v.length ? `${Math.min(...v).toFixed(1)}…${Math.max(...v).toFixed(1)}` : '—');
      console.log(`HOP ROW whites ${whites ? 'up' : 'down'}: ${took.length} of ${RUNS} over in ${r(took)} s; let go ${r(let_)} s after he is over`);
      expect([...new Set(bad)].slice(0, 10)).toEqual([]);
    });

  it('come by the slot gorge, every gate still shut and every court alive: he goes over, and in 30 s no gate opens or shuts and none of the five follows', T, () => {
    const bad: string[] = [];
    for (let n = 0; n < 6; n++) {
      const x = n < 3 ? -15 + n * 2 : 11 + (n - 3) * 2, w = world({ x, y: 78 + UP, z: 912.5 }, 0, 'all', []), five = w.of(REDS, WHITES);
      const open = () => BUILT.barredGates!.filter((g) => w.gates.isOpen(g.id)).map((g) => g.id);
      w.wait(0.5);
      for (const r of w.of(REDS)) r.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.wait(2);
      if (over(w, x) === null) { bad.push(`run ${n}: he never got over`); continue; }
      w.wait(30, () => { for (const a of five) if (a.pos.z < WALL_Z - 0.4 || a.pos.y < 77 + UP) bad.push(`run ${n}: ${a.id} follows, at ${show(a.pos)}`); w.player.health.hp = 97; return false; });
      if (w.moved.length || open().length) bad.push(`run ${n}: ${w.moved.join(', ')}; open ${open().join(', ')}`);
    }
    expect([...new Set(bad)].slice(0, 10)).toEqual([]);
  });
});

describe('(3) he dies down there', () => {
  it('having taken the Garden gate shrine and not the Forecourt’s: the hop, the landing and the garden take no shrine he skipped, and his death puts him back at the Garden gate', T, () => {
    const id = (name: string) => shrinesOf(BUILT).find((c) => c.name === name)!.id, garden = id('Garden gate shrine');
    const rows: string[] = [];
    for (const x of [-13.5, -11.5, 11, 14, 17]) {
      // (he came into the court by its east side: at the Forecourt shrine itself, or through the west gap, he would have taken it)
      const w = world({ x, y: 78 + UP, z: 912.5 }, 0, [REDS, WHITES], BEFORE), t = new ShrineTracker(shrinesOf(w.L), w.sim.physics), p = w.player;
      t.restore(garden, [id('Sanmon shrine'), garden]);
      const step = w.sim.step, took: string[] = [];
      w.sim.step = (input, dt) => { const c = step(input, dt), q = t.step({ pos: p.pos, alive: p.alive(), grounded: p.view().grounded }, false); if (q) took.push(`${q.name} at ${show(p.pos)}`); return c; };
      expect(over(w, x), `from x ${x}`).not.toBeNull();
      w.wait(3);
      const down = { ...p.pos };
      expect(down.y).toBeLessThan(70 + UP);
      // along the foot of the wall under the shrine and back, then he dies there
      const r = driveRoute(w.sim, p, [{ x: down.x, z: down.z }, { x: -18.4, z: 901 }, { x: -11, z: 899 }], { legTimeout: 15 });
      expect(r.failure).toBeNull();
      w.wait(3, () => { if (p.alive()) p.receiveHit({ attackerId: 0, kind: 'hazard', damage: 9999, knockback: { x: 0, y: 2, z: 0 }, pos: { ...p.pos }, heavy: true }, w.ctx()); return !p.alive(); });
      expect(p.alive()).toBe(false);
      expect([took, t.last]).toEqual([[], garden]);
      const pt = resumePoint(w.L, t.last, { pos: { ...BUILT.spawns.player }, yaw: 0 }), pose = resolveResumePose(w.sim.physics, pt, null, BUILT.spawns.player, previousShrinePos(w.L, pt.shrineId));
      resumePlayer(p, pose.pos, w.ctx());
      w.wait(0.5);
      expect([p.alive(), pose.source, pt.name]).toEqual([true, 'point', 'Garden gate shrine']);
      expect(flat(p.pos, shrinesOf(BUILT).find((c) => c.id === garden)!.pos)).toBeLessThan(0.5);
      rows.push(`from x ${x} down at ${show(down)}, back at ${show(p.pos)}`);
    }
    console.log(`HOP DEATH ${rows.join('; ')}`);
  });
});

describe('(2) from W5’s deck into the hall, its gate shut and its fight not begun', () => {
  const RED = 508, HEAVY = 521, GATE = 5, NEAR = 6;
  const DECKS: [string, Vec3, [number, number][]][] = [
    ['the south door', { x: -37.5, y: 68 + UP, z: 828.5 }, [[-37.5, 828.5], [-37.5, 838]]],
    // (down its own flight, west: off its open north side he would land within the heavy's 6 m)
    ['the landing', { x: -30.3, y: 70.5 + UP, z: 834.8 }, [[-30.3, 834.8], [-37.5, 834.75], [-37.5, 838]]],
  ];
  const enter = (deck: number, opened: number[]) => {
    const [, at, way] = DECKS[deck], w = world(at, Math.PI, [RED, HEAVY], opened), red = w.of(RED)[0], heavy = w.of(HEAVY)[0];
    expect([w.of(RED).map((a) => a.id), w.of(HEAVY).map((a) => a.id)]).toEqual([[3021], [3020]]);
    return { w, red, heavy, way };
  };
  /** the gate must be shut exactly while one of the two lives (a step's grace of the lift's own second) */
  const never = (w: World, red: Foe, heavy: Foe, bad: string[], what: string) => { if (w.gates.isOpen(GATE) && (red.hp() > 0 || heavy.hp() > 0)) bad.push(`${what}: the gate is open over ${red.hp() > 0 ? 'the red' : 'the heavy'}`); };

  it('gate 5 waits for exactly these two', () => {
    expect([...BUILT.barredGates!.find((g) => g.id === GATE)!.groups].sort()).toEqual([RED, HEAVY]);
  });

  for (const [k, name] of [[0, DECKS[0][0]], [1, DECKS[1][0]]] as [number, string][])
    for (const opened of [[], BEFORE.filter((g) => [1, 2, 11, 12, 13].includes(g))])
      it(`by ${name}, ${opened.length ? 'the gates before it open' : 'every gate shut'}: the heavy waits, rises at 6 m, and the gate opens when both are dead, whichever dies last; then he walks out`, T, () => {
        const bad: string[] = [];
        for (const last of ['heavy', 'red'] as const) {
          const { w, red, heavy, way } = enter(k, opened);
          // where he comes in, then onto the hall's floor
          w.wait(3, () => { if (heavy.awareness() !== 'unaware') bad.push(`${last}: the heavy is up before he goes in`); return false; });
          const r = driveRoute(w.sim, w.player, way.map(([x, z]) => ({ x, z })), { legTimeout: 8, onStep: () => { if (heavy.awareness() !== 'unaware' && flat(w.player.pos, heavy.pos) > NEAR + 0.1 && red.hp() > 0) return 'the heavy is up'; } });
          if (r.failure) bad.push(`${last}: onto the floor: ${r.failure}, at ${show(w.player.pos)}`);
          if (w.player.pos.y > 68.5 + UP) bad.push(`${last}: not on the hall's floor: ${show(w.player.pos)}`);
          never(w, red, heavy, bad, last);
          if (last === 'heavy') {
            if (!w.kill(red)) bad.push('the red does not die');
            w.wait(3);
            never(w, red, heavy, bad, 'the red dead');
          }
          // up to the heavy: the step he rises
          let rose = -1, before = Infinity;
          w.player.health.hp = 97;
          if (heavy.awareness() === 'unaware') {
            const at = { x: heavy.pos.x - 2.5, z: heavy.pos.z - 2 };
            driveRoute(w.sim, w.player, [{ x: w.player.pos.x, z: w.player.pos.z }, at], { legTimeout: 8, onStep: () => { const d = flat(w.player.pos, heavy.pos); if (heavy.awareness() !== 'unaware') { rose = d; return 'risen'; } before = d; } });
            if (!(rose >= 0 && rose <= NEAR + 0.05 && before > NEAR - 0.25)) bad.push(`${last}: he rises at ${rose.toFixed(2)} m (the step before, ${before.toFixed(2)} m)`);
          } else if (last === 'red') bad.push('the heavy is up already, the red alive');
          if (last === 'red') { if (!w.kill(heavy)) bad.push('the heavy does not die'); w.wait(3); never(w, red, heavy, bad, 'the heavy dead'); if (!w.kill(red)) bad.push('the red does not die'); }
          else if (!w.kill(heavy)) bad.push('the heavy does not die');
          const t0 = w.sim.time, lifted = w.wait(LIFT_CLEAR_S + 0.5, () => w.gates.isOpen(GATE)), s = w.sim.time - t0;
          if (!lifted) bad.push(`${last} last: SHUT IN, nobody left`);
          w.wait(2);
          const out = driveRoute(w.sim, w.player, [{ x: w.player.pos.x, z: w.player.pos.z }, { x: -37.5, z: 838 }, { x: -37.5, z: 834.75 }, { x: -30, z: 834.75 }, { x: -30, z: 825.8 }], { legTimeout: 12 });
          // (south through gate 5 and down the new flight, onto the lane's floor)
          if (out.failure || w.player.pos.y > 68.5 + UP || w.player.pos.z > 827) bad.push(`${last} last: the way out: ${out.failure}, at ${show(w.player.pos)}`);
          if (w.warnings.length) bad.push(`${last}: ${w.warnings.join(', ')}`);
          console.log(`HOP HALL ${name}, ${opened.length ? 'before it open' : 'all shut'}, ${last} last: the heavy rises at ${rose < 0 ? 'his circle (the red dead)' : `${rose.toFixed(2)} m`}; gate 5 opens ${lifted ? `${s.toFixed(1)} s after the last death` : 'NEVER'}; out at ${show(w.player.pos)}`);
        }
        expect([...new Set(bad)].slice(0, 10)).toEqual([]);
      });

  it('a hit from afar raises the heavy; a first blow from behind, before he is up, keeps its bonus and breaks his poise', T, () => {
    const hurt = (behind: boolean, up: boolean) => {
      const { w, heavy } = enter(0, []);
      w.wait(0.5);
      expect(heavy.awareness()).toBe('unaware');
      const s = behind ? -1 : 1, yaw = (heavy as unknown as { yaw: number }).yaw;
      // (set down there between two steps: on foot he rises at 6 m, before a blade reaches him)
      Object.assign(w.player.pos, { x: heavy.pos.x + s * Math.sin(yaw) * 1.4, y: heavy.pos.y, z: heavy.pos.z + s * Math.cos(yaw) * 1.4 });
      if (up) heavy.notice(w.ctx(), { ...w.player.pos }, 'group');
      const hp = heavy.hp();
      deliverHit(w.ctx(), heavy as unknown as Actor, makeHit(w.player as unknown as Actor, heavy as unknown as Actor, { kind: 'swipe', damage: 10, poiseDamage: 1, heavy: false, knockback: 0 }));
      w.wait(0.05);
      return { lost: hp - heavy.hp(), anim: (heavy as unknown as Actor).view().anim, awake: heavy.awareness() };
    };
    const first = hurt(true, false), ordinary = hurt(true, true);
    console.log(`HOP HALL a blow from behind: waiting ${first.lost.toFixed(2)} (${first.anim}), already up ${ordinary.lost.toFixed(2)} (${ordinary.anim})`);
    expect(first.lost).toBeCloseTo(ordinary.lost * AMBUSH.damageMul, 1);
    expect(first.anim).toBe('stagger');
    const { w, red, heavy } = enter(0, []);
    w.wait(0.5);
    expect(flat(w.player.pos, heavy.pos)).toBeGreaterThan(2 * NEAR);
    deliverHit(w.ctx(), heavy as unknown as Actor, makeHit(w.player as unknown as Actor, heavy as unknown as Actor, { kind: 'shuriken', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    w.wait(0.1);
    expect([heavy.awareness(), red.hp() > 0, w.gates.isOpen(GATE)]).toEqual(['alert', true, false]);
  });
});
