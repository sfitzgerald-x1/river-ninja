// THE AUDIENCE HALL BEFORE THE ARROW WALK (`hallFirst.ts`, `HALL_FIRST_ON`): drill yard, G-D, hall, lane.
// THREE LEVELS: `off` and `moved`, the palace before the Garden of the Four Seasons with the hall in its old place and in its new one, show what the move
// itself does; `L` is the level as it ships, the garden built behind the hall, and everything about the hall is asked of it.
//  - AS THE GAME SHIPS the switch is on; WITH IT OFF nothing of it stands; WITH IT ON every listed piece stands exactly once and no other solid changes;
//  - THE GATES: gate 5 closes the hall's new way out, gate 14 is gone, every other bar is where it was;
//  - ON FOOT he gets from the drill yard through the hall into the lane and back. With gate 5's bar down he gets no further: the wall across the hall keeps
//    him from the garden, the wall across the lane from walking past the hall, straight from gate 2 into the lane (each taken away: he does);
//  - AN ENEMY finds the hall, the lane and the garden behind the hall to be three floors, and the first two one once gate 5 is lifted.
// Seed 1; that the hall can be built, with the same gate, on seeds 2 and 3 as well.
import { describe, expect, it } from 'vitest';
import { courtFloor } from '../../../core/barredGates';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { driveRoute } from '../../../poc/world/routeDriver';
import { HEAVY } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { realPlayer } from '../../realTries.testkit';
import { slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { COPING } from './copings';
import { GARDEN, HALL_EDGE } from './garden';
import { flightOf, HALL_FIRST as H, HALL_FIRST_ON, hallIsFirst } from './hallFirst';
import { type HallPart, type HallPlan, onPlan } from './hallIsFirst';
import { LADDER, PALACE_BY } from './kit';
import { asBuilt } from './lift.testkit';
import { HALL_WAY } from './palace';
import { buriedUnder, ladder } from './stage.testkit';
import { courtStands, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000;
/** as the game ships: read before any `built` switches it */
const SHIPPED = HALL_FIRST_ON.on;
/** the palace without the garden (its court brings the hall's move along, `palace.ts`: with it there is no level to compare with) */
function built(on: boolean, seed = 1): Level {
  const court = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
  HALL_FIRST_ON.on = on;
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = false;
  // (at the palace's own heights, `HALL_FIRST`'s: that the valley raises it in one piece is `lift.test.ts`)
  try { return asBuilt(() => buildJourney(seed)); } finally { HALL_FIRST_ON.on = SHIPPED; [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = court; }
}
/** what the garden took of the move's own pieces: the lane's wall behind the gallery is cut there for autumn's gate, the west wall's north part stood in winter, and
 *  the fill of side gate 14's door goes down to the floor now, one piece (`templeCourt.test.ts`) */
const TAKEN = ['court-wall, east part', 'hall west wall, north part', 'fill of side gate 14\'s door'];
const near = (a: number, b: number) => Math.abs(a - b) <= H.near;
const on = (L: Level, q: HallPlan) => L.solids.filter((s) => onPlan(s, q));

/** every piece as it stands in the end */
const PARTS: HallPart[] = [...H.cuts.flatMap((c) => c.parts), { ...H.deck.was, name: H.deck.name, x: H.deck.x, top: 70.5 }, ...H.added, H.cheek];
/** the solids of one row: the piece, and its coping where it has one */
function row(L: Level, q: HallPart): { body: Solid[]; cap: Solid[] } {
  const body = on(L, { ...q, top: q.coped ? q.top - COPING.high : q.top }).filter((s) => q.foot === undefined || near(s.box.min.y, q.foot));
  return { body, cap: q.coped ? on(L, { ...q, tag: COPING.tag }) : [] };
}
/** what the two walls that are cut were before: each wall and its coping */
const WHOLES: HallPlan[] = H.cuts.flatMap(({ whole }) => [{ ...whole, tag: 'court-wall', top: whole.top - COPING.high }, { ...whole, tag: COPING.tag }]);

/** nobody in the level, and only these gates' bars down */
function gated(L: Level, down: (id: number) => boolean): Level {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).filter((g) => down(g.id)).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  return { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } };
}

type XZ = { x: number; z: number };
type Way = [name: string, points: XZ[]];
const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
/** in the lane (past gate 5, or past the wall across the lane), or past the wall across the hall */
const isOut = (p: Vec3) => (p.x > H.laneFrom && p.z > H.mark.z[0] && p.z < H.wayOut.z[0]) || p.z > H.stairHall[1];
/** ten starts for each way, round its first point; walked by the real player, who has to end on the floor of its last. `out`: how many came past `isOut` */
function walk(l: Level, ways: Way[]): { runs: number; out: number; longest: number; jumps: number; bad: string[] } {
  const sim = new Sim(l), { p } = realPlayer(sim), r = { runs: 0, out: 0, longest: 0, jumps: 0, bad: [] as string[] };
  // (asked from over the terrace and the landing, under every lintel but the doors', which no point lies in)
  const floor = (q: XZ) => sim.physics.groundHeight(q.x, q.z, 74).y;
  sim.events.on('jump', (e) => { if (e.id === p.id) r.jumps++; });
  for (const [name, way] of ways) for (let n = 0; n < 10; n++) {
    // (0.15 to 0.6 m off the first point)
    const off = 0.15 * (1 + (n % 4)), a = (n * 2 * Math.PI) / 10, from = { x: way[0].x + off * Math.sin(a), z: way[0].z + off * Math.cos(a) }, end = way[way.length - 1];
    p.respawn({ ...from, y: floor(from) + 0.02 }, sim.context(emptyInput(), FIXED_DT));
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    let out = false;
    const d = driveRoute(sim, p, [from, ...way.slice(1)], { legTimeout: 10, arrive: 0.6, onStep: (_, q) => { if (isOut(q.pos)) out = true; } });
    r.runs++;
    if (out) r.out++;
    r.longest = Math.max(r.longest, d.steps);
    const why = d.failure ?? (Math.abs(p.pos.y - floor(end)) > 0.6 ? `he ends on another floor, ${show(p.pos)}` : null);
    if (why !== null) r.bad.push(`${name} from (${from.x.toFixed(2)}, ${from.z.toFixed(2)}): ${why}`);
  }
  return r;
}
const told = (r: ReturnType<typeof walk>) => `${r.runs - r.bad.length} of ${r.runs}, the longest ${(r.longest * FIXED_DT).toFixed(1)} s, ${r.jumps} jumps, ${r.out} came out${r.bad.length ? `; not: ${r.bad.slice(0, 3).join(' | ')}` : ''}`;

describe('the audience hall before the lane', () => {
  const off = built(false), moved = built(true), L = asBuilt(() => buildJourney(1));

  it('as the game ships the switch is on; with it off no piece of it stands', () => {
    expect(SHIPPED).toBe(true);
    expect([off, moved, L].map(hallIsFirst)).toEqual([false, true, true]);
    expect([off, moved, L].map(courtStands), 'the garden').toEqual([false, false, true]);
    expect(PARTS.length).toBe(25);
    expect(PARTS.filter((q) => { const r = row(off, q); return r.body.length + r.cap.length > 0; }).map((q) => q.name)).toEqual([]);
  }, T);

  it('with it on every piece of the list stands exactly once, what goes is gone, every other solid is as it was, and the rules for slide-off tops hold', () => {
    const wrong = (l: Level, parts: HallPart[]) => parts.flatMap((q) => { const r = row(l, q), caps = q.coped ? 1 : 0; return r.body.length === 1 && r.cap.length === caps ? [] : [`${q.name}: ${r.body.length} pieces, ${r.cap.length} copings`]; });
    expect(wrong(moved, PARTS)).toEqual([]);
    // (and with the garden built: each but the three it took, and those are nowhere)
    expect(wrong(L, PARTS.filter((q) => !TAKEN.includes(q.name)))).toEqual([]);
    expect(wrong(L, PARTS.filter((q) => TAKEN.includes(q.name)))).toEqual(TAKEN.map((name) => `${name}: 0 pieces, 0 copings`));
    const before = [...H.removed, ...WHOLES, H.deck.was];
    expect(before.map((q) => on(off, q).length), 'each stood once before').toEqual(before.map(() => 1));
    expect([moved, L].map((l) => before.filter((q) => on(l, q).length > 0)), 'and stands no more').toEqual([[], []]);
    const steps = H.flights.map((q) => flightOf(off, q));
    expect(steps.map((f) => f.length), 'the steps of the two flights').toEqual([9, 9]);
    expect([moved, L].map((l) => H.flights.flatMap((q) => flightOf(l, q))), 'no step of them is left').toEqual([[], []]);

    const touched = new Set([...before.flatMap((q) => on(off, q)), ...steps.flat()].map((s) => s.id)), last = Math.max(...off.solids.map((s) => s.id));
    const kept = moved.solids.filter((s) => s.id <= last && touched.has(s.id)), added = moved.solids.filter((s) => s.id > last);
    expect(moved.solids.filter((s) => s.id <= last && !touched.has(s.id))).toEqual(off.solids.filter((s) => !touched.has(s.id)));
    // (three keep their number: the two cut walls and the gallery's deck)
    const caps = PARTS.filter((q) => q.coped).length;
    expect([kept.length, added.length]).toEqual([3, PARTS.length - 3 + caps]);
    const mine = new Set(PARTS.flatMap((q) => { const r = row(moved, q); return [...r.body, ...r.cap].map((s) => s.id); }));
    expect(added.filter((s) => !mine.has(s.id)).map((s) => `${s.tag} #${s.id}`), 'nothing that is not on the list').toEqual([]);

    const rec = (STRETCH_OF.get(moved)?.replaced ?? []).filter((r) => r.kind === 'solid' && r.by === PALACE_BY);
    const listed = (how: 'added' | 'removed') => new Set(rec.filter((r) => r[how]).map((r) => r.id));
    const [news, gone] = [listed('added'), listed('removed')], stands = new Set(moved.solids.map((s) => s.id));
    expect(added.filter((s) => !news.has(s.id)).map((s) => s.id)).toEqual([]);
    expect([...touched].filter((id) => !stands.has(id) && !gone.has(id))).toEqual([]);
    expect([slideTopProblems(moved), slideTopProblems(L)]).toEqual([[], []]);
    console.log(`HALL FIRST: ${PARTS.length} rows, ${added.length} new solids (${caps} copings), ${touched.size - kept.length} gone, ${kept.length} changed, ${off.solids.length - touched.size} as they were`);
  }, T);

  it('the fill of gate 14\'s old door is the foot of the wall over it, and the ladder passes no low wall for one: bare, half covered, under a gap or under a low lintel it is found', () => {
    const q = H.added.find((p) => p.name.startsWith('fill of side gate 14'))!, fill = on(moved, q)[0], over = buriedUnder(moved, fill)!;
    expect([over.tag, over.box.min.y]).toEqual(['lintel', fill.box.max.y]);
    const lane = { x0: H.laneFrom, z0: 823.5, x1: 40, z1: 831.5 }, round = { x0: -29.5, z0: 833.2, x1: -27.5, z1: 836 };
    /** is the fill found too low, with the solid over it as given (null: taken away)? */
    const found = (b: Solid['box'] | null) => {
      const l: Level = { ...moved, solids: moved.solids.flatMap((s) => (s !== over ? [s] : b ? [{ ...s, box: b }] : [])) };
      // (the record of what the palace built hangs on the level itself)
      STRETCH_OF.set(l, STRETCH_OF.get(moved)!);
      return ladder(l, lane, round).low.some((t) => t.startsWith(`#${fill.id} `));
    };
    const { min, max } = over.box, mid = (fill.box.min.z + fill.box.max.z) / 2;
    expect(found(over.box), 'as built').toBe(false);
    expect({ bare: found(null), half: found({ min, max: { ...max, z: mid } }), gap: found({ min: { ...min, y: min.y + 0.1 }, max }), low: found({ min, max: { ...max, y: min.y + 1 } }) }).toEqual({ bare: true, half: true, gap: true, low: true });
    // (as it ships that door is walled up from the floor: there too no wall round it is low)
    const now = ladder(L, lane, round);
    expect([now.barriers > 0, now.low]).toEqual([true, []]);
  }, T);

  it('the ground in the way in is level with both floors, to a step', () => {
    const ph = new PhysicsWorld(L), W = H.wayIn, ys: number[] = [];
    for (let x = W.x[0] + 0.1; x < W.x[1]; x += 0.2) for (let z = W.z[0] - 0.5; z <= W.z[1] + 0.5; z += 0.1) ys.push(ph.groundHeight(x, z, W.y[1] - 0.5).y);
    console.log(`HALL FIRST: the ground in the way in ${Math.min(...ys).toFixed(2)} to ${Math.max(...ys).toFixed(2)} at ${ys.length} places`);
    expect(ys.length).toBeGreaterThan(300);
    expect(Math.max(...ys.map((y) => Math.abs(y - LADDER.floor)))).toBeLessThanOrEqual(0.4);
  }, T);

  it('the gates: 5 closes the new way out and ends the hall\'s court, 14 is gone, every other bar is where it was', () => {
    const gates = (l: Level) => new Map((l.barredGates ?? []).map((g) => [g.id, g])), was = gates(off), now = gates(moved), ships = gates(L);
    expect(was.size).toBeGreaterThanOrEqual(12);
    expect(was.has(14)).toBe(true);
    expect([...now.keys()].sort((a, b) => a - b)).toEqual([...was.keys()].filter((id) => id !== 14).sort((a, b) => a - b));
    const five = now.get(5)!, bar = five.bar[0], O = H.wayOut;
    console.log(`HALL FIRST: gate 5's bar ${show(bar.min)} to ${show(bar.max)}, its court ${show(five.court.min)} to ${show(five.court.max)}`);
    for (const [is, want] of [[bar.min.x, O.x[0]], [bar.max.x, O.x[1]], [bar.min.y, O.y[0]], [bar.max.y, O.y[1]]]) expect(is).toBeCloseTo(want, 2);
    expect(bar.min.z).toBeGreaterThanOrEqual(O.z[0]);
    expect(bar.max.z).toBeLessThanOrEqual(O.z[1]);
    expect([five.look, five.groups]).toEqual(['doors', [508, 521]]);
    expect([five.court.min.x, five.court.min.z, five.court.max.x, five.court.max.z]).toEqual([H.hall[0], bar.max.z, H.hall[2], H.hall[3]]);
    expect(now.get(3)!.court.min.x).toBe(H.laneFrom);
    for (const [id, g] of now) if (id !== 5) expect(g.bar, `gate ${id}`).toEqual(was.get(id)!.bar);
    // (the control: gate 5 itself did move)
    expect(five.bar).not.toEqual(was.get(5)!.bar);
    // AS IT SHIPS: 6 and 15 went with the alleys, 4 is the garden's grille, and gate 3's bar stands on the raised way in; gate 5 and all the others are the same
    expect([...ships.keys()].sort((a, b) => a - b)).toEqual([...now.keys()].filter((id) => id !== 6 && id !== 15).sort((a, b) => a - b));
    expect(ships.get(5)).toEqual(five);
    expect(ships.get(3)!.court.min.x).toBe(H.laneFrom);
    for (const [id, g] of ships) if (id !== 3 && id !== 4) expect(g.bar, `gate ${id}, as it ships`).toEqual(now.get(id)!.bar);
  }, T);

  it('its two: the heavy reaches all of the floor from his post, his ground ends at the wall across it; the red looks across it and keeps to it; everybody else is as before', () => {
    const of = (l: Level) => new Map(l.spawns.enemies.map((e) => [e.id, e])), was = of(off), now = of(moved), ships = of(L), heavy = now.get(H.heavy.id)!, red = now.get(H.red.id)!, [x0, z0, x1, z1] = H.hall;
    const far = Math.max(...[x0 + 0.5, x1 - 0.5].flatMap((x) => [z0 + 0.5, z1 - 0.5].map((z) => Math.hypot(x - heavy.pos.x, z - heavy.pos.z))));
    console.log(`HALL FIRST: the heavy at ${show(heavy.pos)}, the farthest corner ${far.toFixed(2)} m off, the red ${Math.hypot(red.pos.x - heavy.pos.x, red.pos.z - heavy.pos.z).toFixed(2)} m`);
    expect(far).toBeLessThanOrEqual(HEAVY.guardLeash);
    // (he wakes when the player is within 6 m of him: the red's fight begins outside that)
    expect(Math.hypot(red.pos.x - heavy.pos.x, red.pos.z - heavy.pos.z)).toBeGreaterThan(7);
    expect([heavy.ambush!.leash!.max.z, was.get(heavy.id)!.ambush!.leash!.max.z]).toEqual([z1, 869]);
    expect([red.guardBox, was.get(red.id)!.guardBox]).toEqual([box3(x0, 60, z0, x1, 90, z1), undefined]);
    // (he looks at the new way in, the red neither at it nor away from it)
    const door = Math.atan2((H.wayIn.x[0] + H.wayIn.x[1]) / 2 - heavy.pos.x, H.hall[1] - heavy.pos.z);
    expect(Math.abs(heavy.yaw - door)).toBeLessThan(0.1);
    expect(Math.abs(Math.cos(red.yaw))).toBeLessThan(0.1);
    expect([...now.keys()]).toEqual([...was.keys()]);
    for (const [id, e] of now) if (id !== heavy.id && id !== red.id) expect(e, `enemy ${id}`).toEqual(was.get(id));
    // (and with the garden behind them the two are the very same)
    expect([ships.get(heavy.id), ships.get(red.id)]).toEqual([heavy, red]);
  }, T);

  // (from the drill yard before G-D to 18 m down the lane)
  const way: XZ[] = [...HALL_WAY.slice(4, 11).map(([x, z]) => ({ x, z })), { x: -12, z: 825.8 }];
  /** from inside the hall north, where the wall across it stands: into the garden now, to the stair before it */
  const north: XZ[] = [{ x: -37.5, z: 838 }, { x: -36.5, z: 856 }, { x: -36.5, z: 860 }];

  it('on foot, gates open: from the drill yard through the hall into the lane, and back, 20 of 20, without a jump', () => {
    const r = walk(gated(L, () => false), [['in', way], ['back', [...way].reverse()]]);
    console.log(`HALL FIRST: through the hall ${told(r)}`);
    expect(r.runs).toBe(20);
    expect(r.bad).toEqual([]);
    expect(r.jumps).toBe(0);
  }, T);

  /** from gate 2's passage straight on into the lane, past the hall */
  const past: XZ[] = [{ x: -34, z: 825.8 }, { x: -28.4, z: 825.4 }, { x: -12, z: 825.8 }];

  it('with gate 5\'s bar down he gets neither into the garden nor into the lane, through the hall or past it; without the wall across the hall the garden is open, without the wall across the lane the lane', () => {
    const shut = gated(L, (id) => id === 5), r = walk(shut, [['to the lane', way], ['to the garden', north], ['past the hall', past]]);
    console.log(`HALL FIRST: gate 5 shut: ${told(r)}`);
    expect([r.runs, r.bad.length, r.out]).toEqual([30, 30, 0]);
    // THE CONTROLS: one wall and its coping taken away, and he walks the way it closes
    for (const [name, to] of [['wall across the hall', north], ['wall across the lane', past]] as const) {
      const { x, z, tag } = H.added.find((q) => q.name === name)!;
      const bare = { ...shut, solids: shut.solids.filter((s) => !onPlan(s, { x, z, tag }) && !onPlan(s, { x, z, tag: COPING.tag })) };
      expect(shut.solids.length - bare.solids.length, name).toBe(2);
      const c = walk(bare, [[`without the ${name}`, to]]);
      console.log(`HALL FIRST: without the ${name}: ${told(c)}`);
      expect([c.runs, c.out, c.bad], name).toEqual([10, 10, []]);
    }
  }, T);

  it('for an enemy (`courtFloor`) the hall, the lane and the garden behind the hall are three floors with every bar down, and hall and lane are one with gate 5 lifted', () => {
    const at = { hall: { x: -35, y: 68, z: 843 }, lane: { x: -12, y: 68, z: 825.8 }, garden: { x: -35, y: 68, z: 857 } };
    /** `hop` absent: an enemy's own easy hop */
    const floors = (l: Level, hop?: number) => {
      const f = courtFloor(new PhysicsWorld(l), box3(-42, 67.4, 823.6, 40, 75, 864), LADDER.floor, hop), hall = f(at.hall), lane = f(at.lane), garden = f(at.garden);
      const joined = (a: ReadonlySet<number>, b: ReadonlySet<number>) => [...a].some((k) => b.has(k));
      return { found: [hall, lane, garden].every((s) => s.size > 0), hallLane: joined(hall, lane), hallGarden: joined(hall, garden), laneGarden: joined(lane, garden) };
    };
    // (shut: asked with the hop; lifted: with a stair's step only, the harder question each time)
    const shut = floors(gated(L, () => true)), lifted = floors(gated(L, (id) => id !== 5), LADDER.riser + 0.01);
    console.log(`HALL FIRST: floors, every bar down ${JSON.stringify(shut)}; gate 5 lifted ${JSON.stringify(lifted)}`);
    expect(shut).toEqual({ found: true, hallLane: false, hallGarden: false, laneGarden: false });
    expect(lifted).toEqual({ found: true, hallLane: true, hallGarden: false, laneGarden: false });
  }, T);

  it('the floor is level up to the hall\'s east wall, in both orders of the courts, and whoever creeps along it walks away from it; without the strip there (`HALL_EDGE`) it sinks and holds him', () => {
    const G = GARDEN.hall;
    for (const [name, l] of [['the lane first', off], ['the hall first', moved], ['the hall first, as it ships', L]] as const) {
      // (as it ships the hall ends at the wall across it: the garden's ground begins behind that)
      const z1 = courtStands(l) ? H.hall[3] : G.z1, strip = l.solids.filter((s) => s.tag === HALL_EDGE.tag), open = gated(l, () => false), bare = { ...open, solids: open.solids.filter((s) => s.tag !== HALL_EDGE.tag) };
      expect(strip.map((s) => s.box.max.y), name).toEqual([HALL_EDGE.top]);
      /** places at the wall that lie more than a step under the floor */
      const sunk = (q: Level) => {
        const ph = new PhysicsWorld(q);
        let n = 0;
        for (let x = HALL_EDGE.x0 - 0.5; x < G.x1; x += 0.1) for (let z = HALL_EDGE.z0 + 0.05; z < z1; z += 0.25) if (ph.groundHeight(x, z, LADDER.floor + 0.5).y < LADDER.floor - 0.1) n++;
        return n;
      };
      /** set down at the wall every 2 m he creeps west for 3 s and never jumps: how many are not 2 m further on */
      const held = (q: Level) => {
        const sim = new Sim(q), { p } = realPlayer(sim), out: string[] = [];
        for (let z = 838; z < 851; z += 2) {
          p.respawn({ x: G.x1 - 0.4, y: sim.physics.groundHeight(G.x1 - 0.4, z, LADDER.floor + 0.5).y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 200; k++) {
            const i = emptyInput();
            sim.step(k < 20 ? i : { ...i, move: { x: 0, y: 1 }, cameraYaw: -Math.PI / 2, down: { ...i.down, forward: true, sneak: true } }, FIXED_DT);
          }
          if (p.pos.x > G.x1 - 2.4) out.push(show(p.pos));
        }
        return out;
      };
      const [s1, s0, h1, h0] = [sunk(open), sunk(bare), held(open), held(bare)];
      console.log(`HALL FIRST: the floor at the east wall, ${name}: ${s1} sunk places, ${s0} without the strip; held ${h1.length} of 7, ${h0.length} without it (${h0.slice(0, 2).join(' ')})`);
      expect([s1, h1], name).toEqual([0, []]);
      if (!courtStands(l)) {
        expect(s0, name).toBeGreaterThan(200);
        expect(h0.length, name).toBeGreaterThan(3);
      }
    }
  }, T);

  it.each([2, 3])('seed %i: it is built there too, every piece once, gate 5 in the same door', (seed) => {
    const l = built(true, seed), was = built(false, seed), five = (q: Level) => q.barredGates!.find((g) => g.id === 5)!.bar;
    expect(hallIsFirst(l)).toBe(true);
    // (by plan and top: a foot goes down to that seed's ground)
    // (and the long wall's first part begins where the rock does)
    const there = (q: HallPart) => l.solids.filter((s) => onPlan(s, { ...q, x: q === PARTS[0] ? [s.box.min.x, q.x[1]] : q.x, top: q.coped ? q.top - COPING.high : q.top }));
    expect(PARTS[0].x[0]).toBe(H.cuts[0].whole.x[0]);
    const long = was.solids.filter((s) => onPlan(s, { tag: 'court-wall', x: [s.box.min.x, H.cuts[0].whole.x[1]], z: H.cuts[0].whole.z, top: H.cuts[0].whole.top - COPING.high }));
    expect(there(PARTS[0])[0].box.min.x, 'its west end is the old wall\'s').toBe(long[0].box.min.x);
    expect(PARTS.filter((q) => there(q).length !== 1).map((q) => q.name)).toEqual([]);
    const steps = H.flights.map((q) => flightOf(was, q).length);
    expect(Math.min(...steps)).toBeGreaterThan(2);
    expect(H.flights.flatMap((q) => flightOf(l, q))).toEqual([]);
    console.log(`HALL FIRST: seed ${seed}: the two old flights had ${steps.join(' and ')} steps; the long wall begins at x ${there(PARTS[0])[0].box.min.x}`);
    expect(five(l)).toEqual(five(moved));
    expect(slideTopProblems(l)).toEqual([]);
  }, T);
});
