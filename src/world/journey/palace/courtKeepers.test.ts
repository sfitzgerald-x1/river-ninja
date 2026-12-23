// THE KEEPERS OF THE TEMPLE's COURT, THEIR THREE GROUNDS AND THEIR GATE (`courtKeepers.ts`), seed 1, the court and its ground both on for this file's one
// build. Every post has its floor and its ground; he sees all three keepers as he comes in; the grounds keep their distances; nobody on the balcony sees
// the entrance shrine; the real player reaches each keeper on foot, and the grille opens when all three have fallen, in any order, and not before.
// WRITTEN FOR THE JOINED COURT: it needs World Terrain's pond at (-15.5, 871.5), brief 2's pagoda with its door, stair and balcony, and brief 1's barracks
// and stone lantern. Without them the tests that say so in brackets are red.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARCHERS_KEEP_TO, COURT_GATE, COURT_GROUNDS, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE, SORCERESS_CALLED, SORCERESS_DUEL } from './courtKeepers';
import { COURT, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
const RONIN = 3080, BERSERKER = 3081, SORCERESS = 3084, KEEPERS = [RONIN, BERSERKER, SORCERESS];
const POND = { x: -15.5, z: 871.5, r: 12 };
/** the pagoda's two rooms, out to their walls' outer faces */
const ROOMS = [box3(-22.42, 68, 845.15, -10.58, 72.27, 854.85), box3(-21.68, 72.765, 845.76, -11.32, 75.765, 854.24)];
const BODY = BODY_SIZE.ninja, EYE = 1.55;

const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const inside = (b: Box3, p: Vec3) => p.x >= b.min.x - EPS && p.x <= b.max.x + EPS && p.y >= b.min.y - EPS && p.y <= b.max.y + EPS && p.z >= b.min.z - EPS && p.z <= b.max.z + EPS;
/** the shortest way between two boxes, seen from above */
const apart = (a: Box3, b: Box3) => Math.hypot(Math.max(b.min.x - a.max.x, a.min.x - b.max.x, 0), Math.max(b.min.z - a.max.z, a.min.z - b.max.z, 0));
const fromPoint = (b: Box3, x: number, z: number) => apart(b, box3(x, 0, z, x, 0, z));
const at = (id: number): Vec3 => { const [x, y, z] = COURT_POSTS.find((p) => p.id === id)!.at; return { x, y, z }; };
const company = (keeper: number) => COURT_GROUNDS.find((c) => c.keeper === keeper)!;
/** the places `step` apart over a box seen from above, its edges too */
const grid = (b: Box3, step: number): [number, number][] => {
  const n = Math.ceil((b.max.x - b.min.x) / step), m = Math.ceil((b.max.z - b.min.z) / step), out: [number, number][] = [];
  for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) out.push([b.min.x + ((b.max.x - b.min.x) * i) / n, b.min.z + ((b.max.z - b.min.z) * k) / m]);
  return out;
};

describe("the keepers of the temple's court (seed 1)", () => {
  let L: Level, ph: PhysicsWorld;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
  }, T);
  const roomFor = (x: number, y: number, z: number) => ph.isFree(box3(x - BODY.radius, y + 0.02, z - BODY.radius, x + BODY.radius, y + BODY.height, z + BODY.radius));

  describe('every post has its floor, room for a body, and lies in the court and on its own company’s ground', () => {
    for (const { id, class: cls } of COURT_POSTS) it(`${id}, ${cls} (needs the pond, and the pagoda's balcony)`, () => {
      const p = at(id), floor = ph.groundHeight(p.x, p.z, p.y + 0.1).y;
      expect(Math.abs(floor - p.y), `the floor under him, ${floor.toFixed(3)}`).toBeLessThanOrEqual(0.1);
      expect(roomFor(p.x, floor, p.z), 'room for a body').toBe(true);
      const S = COURT_SPACE;
      expect(inside(box3(S.x0, S.y0, S.z0, S.x1, S.y1, S.z1), p), "in the court's space").toBe(true);
      const own = COURT_GROUNDS.filter((c) => c.ids.includes(id));
      expect(own.length, 'in one company').toBe(1);
      expect(own[0].ground.some((b) => inside(b, p)), 'on its ground').toBe(true);
    });
    it('the three companies are the three groups, and their keepers the gate’s', () => {
      expect(COURT_GROUNDS.map((c) => c.keeper)).toEqual(KEEPERS);
      expect(COURT_GROUNDS.map((c) => c.ids)).toEqual([530, 531, 532].map((g) => COURT_POSTS.filter((p) => p.group === g).map((p) => p.id)));
      expect([COURT_GATE.keepers, COURT_GATE.only]).toEqual([true, KEEPERS]);
      expect(at(SORCERESS).y + 1, 'the sorceress a metre over the balcony').toBeLessThan(COURT_SPACE.y1);
    });
    it('the archers’ posts lie where they may stand', () => {
      for (const id of [3085, 3086, 3087]) expect(ARCHERS_KEEP_TO.some((b) => inside(b, at(id))), `${id}`).toBe(true);
    });
  });

  it('the first look: from the camera he sees all three keepers, feet, chest and head (needs the pagoda)', () => {
    const eye = { x: 0, y: 75.5, z: 834 };
    const hidden = (p: Vec3) => [0.05, 1.2, BODY.height].flatMap((u) => { const hit = ph.raycast(eye, { x: p.x, y: p.y + u, z: p.z }); return hit ? [`${u} m up: ${hit.solid ? `#${hit.solid.id} ${hit.solid.tag}` : 'the ground'}`] : []; });
    // (the sorceress floats a metre over the balcony)
    for (const id of KEEPERS) { const p = at(id); expect(hidden(id === SORCERESS ? { ...p, y: p.y + 1 } : p), `${id}`).toEqual([]); }
    // THE CONTROL: whoever stood in the pond's middle would be behind the pagoda
    expect(hidden({ x: POND.x, y: 67.7, z: POND.z })).not.toEqual([]);
  });

  it('the three grounds keep their distances', () => {
    const S = ENTRANCE_SHRINE, ice = company(RONIN).ground, yard = company(BERSERKER).ground, [, ...hers] = company(SORCERESS).ground;
    expect(fromPoint(SORCERESS_DUEL, S.x, S.z), 'her duel, the entrance shrine').toBeGreaterThanOrEqual(15);
    expect(fromPoint(SORCERESS_DUEL, POND.x, POND.z) - POND.r, 'her duel, the ice').toBeGreaterThanOrEqual(1.9);
    for (const y of yard) expect(apart(SORCERESS_DUEL, y), "her duel, the berserker's yard").toBeGreaterThanOrEqual(2 - EPS);
    expect([ice.length, hers.length]).toEqual([10, 3]);
    for (const s of ice) for (const b of [...yard, ...hers]) expect(apart(s, b), `the strip from z ${s.min.z}, the ground from (${b.min.x}, ${b.min.z})`).toBeGreaterThanOrEqual(1.9);
    // (every strip whole on the ice: its corners lie in the circle; 1 mm for the rounding)
    for (const s of ice) for (const x of [s.min.x, s.max.x]) for (const z of [s.min.z, s.max.z]) expect(Math.hypot(x - POND.x, z - POND.z)).toBeLessThanOrEqual(POND.r + 0.001);
  });

  it('her duelling ground lies on her company’s ground and is level, dry and free but for the stone lantern (needs the lantern)', () => {
    const D = SORCERESS_DUEL, bad: string[] = [], lantern = L.solids.filter((s) => s.tag === 'court-lantern');
    expect(lantern.length).toBeGreaterThan(0);
    for (const s of lantern) expect(s.box.min.x >= D.min.x && s.box.max.x <= D.max.x && s.box.min.z >= D.min.z && s.box.max.z <= D.max.z, 'it stands inside').toBe(true);
    for (const [x, z] of grid(D, 0.5)) {
      if (!company(SORCERESS).ground.some((b) => inside(b, { x, y: 68, z }))) bad.push(`(${x}, ${z}) is not her company's`);
      if (Math.abs(ph.terrainHeight(x, z) - 68) > 0.02) bad.push(`(${x}, ${z}) at ${ph.terrainHeight(x, z).toFixed(2)}`);
      const w = ph.waterAt(x, z);
      if ((w && w.surfaceY > 68) || ph.inZone(box3(x - BODY.radius, 68, z - BODY.radius, x + BODY.radius, 69.7, z + BODY.radius), 'deepWater')) bad.push(`(${x}, ${z}) is wet`);
    }
    for (const s of ph.querySolids(box3(D.min.x, 68.05, D.min.z, D.max.x, D.max.y, D.max.z))) if (!lantern.includes(s)) bad.push(`#${s.id} ${s.tag} stands in it`);
    expect(bad).toEqual([]);
  });

  it('no line from where the archers may stand, or from any post, to him in the covered way within 5 m of the entrance shrine (needs the pagoda)', () => {
    const S = ENTRANCE_SHRINE, W = COURT.way, K = COURT.corridor, bad: string[] = [];
    // (the covered way's floor, and what of its stair is that near)
    const his: Vec3[] = [];
    for (const r of [W, K]) for (let x = r.x0; x <= r.x1; x += 0.25) for (let z = r.z0; z <= r.z1; z += 0.25) {
      const y = ph.groundHeight(x, z, S.y + 0.3).y;
      if (Math.hypot(x - S.x, z - S.z) <= 5 && y > 71 && roomFor(x, y, z)) his.push({ x, y, z });
    }
    const eyes: Vec3[] = [];
    for (const b of ARCHERS_KEEP_TO) for (const [x, z] of grid(b, 0.5)) {
      const y = ph.groundHeight(x, z, 73).y;
      expect(Math.abs(y - 72.765), `the balcony's floor at (${x.toFixed(2)}, ${z.toFixed(2)}), ${y.toFixed(3)}`).toBeLessThan(0.05);
      eyes.push({ x, y: y + EYE, z });
    }
    for (const p of COURT_POSTS) eyes.push({ x: p.at[0], y: p.at[1] + EYE, z: p.at[2] });
    expect([his.length > 100, eyes.length > 200], `${his.length} places, ${eyes.length} eyes`).toEqual([true, true]);
    const sees = (e: Vec3, p: Vec3) => [0.4, 1, 1.6].some((u) => ph.lineOfSight(e, { x: p.x, y: p.y + u, z: p.z }));
    for (const e of eyes) for (const q of his) if (sees(e, q)) bad.push(`${show(e)} sees ${show(q)}`);
    expect(bad.slice(0, 5)).toEqual([]);
    // THE CONTROL: on the open platform they do see him
    expect(eyes.filter((e) => sees(e, { x: 0, y: 73, z: 838 })).length).toBeGreaterThan(0);
  }, T);

  // THE LEAD's THREE CONDITIONS on the doorstep that calls her
  it('the doorstep that calls her lies on her company’s ground, more than 15 m from both shrines, and nobody is called by walking past', () => {
    const C = SORCERESS_CALLED, own = company(SORCERESS).ground;
    expect(grid(C, 0.25).filter(([x, z]) => !own.some((b) => inside(b, { x, y: 68, z })))).toEqual([]);
    for (const S of [ENTRANCE_SHRINE, COURT_HEAD_SHRINE]) expect(fromPoint(C, S.x, S.z), `shrine ${S.id}`).toBeGreaterThan(15);
    // (the open way to the gate, and the entrance stair)
    for (const way of [box3(-2, 68, 849, 2, 71, 894), box3(COURT.entrance.x0, 68, COURT.entrance.z0, COURT.entrance.x1, 73, COURT.entrance.z1)]) expect(apart(C, way)).toBeGreaterThanOrEqual(2);
  });
  it('on the stair inside no archer has a line to him, wherever on the balcony the archer may stand (needs the pagoda)', () => {
    const BOW = 1.35, CHEST = 1.02, his: Vec3[] = [], bad: string[] = [];
    for (let x = -19.6; x <= -13.2; x += 0.4) for (const z of [851.8, 852.67, 853.5]) his.push({ x, y: ph.groundHeight(x, z, 72.9).y, z });
    // (they are the stair's treads, not a floor over or under it)
    expect([Math.min(...his.map((p) => p.y)) < 68.6, Math.max(...his.map((p) => p.y)) > 72.3]).toEqual([true, true]);
    const bows: Vec3[] = [...ARCHERS_KEEP_TO.flatMap((b) => grid(b, 0.5).map(([x, z]) => ({ x, y: 72.765 + BOW, z }))), ...[3085, 3086, 3087].map((id) => ({ ...at(id), y: at(id).y + BOW }))];
    const sees = (e: Vec3, p: Vec3) => ph.lineOfSight(e, { x: p.x, y: p.y + CHEST, z: p.z });
    for (const e of bows) for (const q of his) if (sees(e, q)) bad.push(`${show(e)} sees ${show(q)}`);
    console.log(`FIRE INTO THE PAGODA: ${bad.length} lines of ${bows.length * his.length}`);
    expect(bad.slice(0, 8)).toEqual([]);
    // THE CONTROL: in the upper doorway he is seen
    expect(bows.some((e) => sees(e, { x: -10.9, y: 72.765, z: 847.7 }))).toBe(true);
  }, T);
  it('nobody waits inside the pagoda unseen: no post in its two rooms, no patrol through them, and none of the eight is hidden', () => {
    const bad: string[] = [];
    for (const e of L.spawns.enemies) {
      const pts = [e.pos, ...(e.patrol ?? [])], ends = e.patrol?.length ? [...pts, e.patrol[0]] : pts;
      for (let i = 0; i < ends.length; i++) {
        const a = ends[i], b = ends[Math.min(i + 1, ends.length - 1)], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
        for (let k = 0; k <= n; k++) {
          const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n + 0.05, z: a.z + ((b.z - a.z) * k) / n };
          if (ROOMS.some((r) => inside(r, p))) { bad.push(`${e.id} at ${show(p)}`); break; }
        }
      }
    }
    expect(bad).toEqual([]);
    for (const p of COURT_POSTS) expect(L.spawns.enemies.find((e) => e.id === p.id)!.ambush, `${p.id}`).toBeUndefined();
  });

  // ------------------------------------------------------------------------------------------------ the real player
  type Way = readonly (readonly [number, number])[];
  /** From the entrance to within a blow of each keeper: the ronin and the berserker from behind (the ronin's guard is in front), past the lantern on its
   *  north side; the sorceress by the pagoda's door, up the inner stair, round the stairwell and out by the upper door */
  const TO: Readonly<Record<number, Way>> = {
    [RONIN]: [[0, 851], [-4, 862], [-7.5, 875], [-11.5, 875.2]],
    [BERSERKER]: [[0, 851], [4, 864], [22, 870], [26, 867.8]],
    [SORCERESS]: [[0, 851], [-6, 852.67], [-20.7, 852.67], [-20.7, 847.7], [-9.2, 847.7], [-9.2, 856.6]],
  };
  const FROM: Vec3 = { x: 0, y: 73, z: 838 };
  /** the real player at the entrance; `eight`: the court's people stand at their posts and do nothing */
  const stage = (eight: boolean) => {
    const M: Level = { ...L, spawns: { ...L.spawns, player: { ...FROM }, playerYaw: 0, enemies: eight ? L.spawns.enemies : [] } };
    const sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), faults: string[] = [], lifts: { released?: number[] }[] = [];
    // (a level without its enemies has gates that wait for nobody: there the gates are left out)
    const gates = eight ? new BarredGates(sim, { warn: (m) => void faults.push(m), error: (m) => void faults.push(m) }) : null;
    if (eight) {
      components.spawnSome(sim, M, M.spawns.enemies.filter((e) => COURT_POSTS.some((q) => q.id === e.id)));
      for (const a of sim.actors) if (a !== (p as Actor)) a.update = () => {};
    }
    sim.events.on('barredGate', (e) => { if (e.gateId === COURT_GATE.id) lifts.push(e); });
    const step = (yaw: number, forward: boolean, strike = false) => {
      const i = emptyInput();
      if (forward) { i.move = { x: 0, y: 1 }; i.down.forward = true; }
      if (strike) i.pressed.attack = i.down.attack = true;
      i.cameraYaw = yaw;
      i.cameraPos = { x: p.pos.x - 4 * Math.sin(yaw), y: p.pos.y + 2.4, z: p.pos.z - 4 * Math.cos(yaw) };
      i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      sim.step(i, FIXED_DT);
      gates?.step();
    };
    const toward = (x: number, z: number) => yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z });
    const walk = (way: Way) => {
      for (const [x, z] of way) {
        let n = 0;
        for (; n < 1500 && Math.hypot(p.pos.x - x, p.pos.z - z) > 0.4; n++) step(toward(x, z), true);
        expect(n, `held at ${show(p.pos)} before (${x}, ${z})`).toBeLessThan(1500);
      }
    };
    const push = (s: number, yaw: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) step(yaw, true); };
    const wait = (s: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) step(0, false); };
    const foe = (id: number) => { const a = sim.actors.find((q) => q.id === id); expect(a, `${id} is there`).toBeDefined(); return a!; };
    /** at once, wherever he is */
    const slay = (id: number) => { const a = foe(id); deliverHit(sim.context(emptyInput(), FIXED_DT), a, makeHit(p, a, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true })); };
    /** by his sword: he walks to him, strikes until he falls (25 s at most), and walks back to the foot of the entrance stair */
    const fell = (id: number) => {
      walk(TO[id]);
      const a = foe(id);
      const whole = a.hp();
      for (let n = 0; n < 25 / FIXED_DT && a.hp() > 0 && !(id === SORCERESS && a.hp() < whole); n++) step(toward(a.pos.x, a.pos.z), Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) >= 1.5, n % 24 === 0);
      // (the sorceress's stand-in, held still for this test, takes one blow and no second: that his sword reaches her is shown, the rest is done for him)
      if (id === SORCERESS && a.hp() > 0) { expect(a.hp(), `${id} under his sword; he stands at ${show(p.pos)}`).toBeLessThan(whole); slay(id); }
      expect(a.hp(), `${id} under his sword; he stands at ${show(p.pos)}`).toBeLessThanOrEqual(0);
      walk([...TO[id]].reverse());
    };
    const bar = COURT_GATE.bar[0], mid = { x: (bar.min.x + bar.max.x) / 2, z: (bar.min.z + bar.max.z) / 2 };
    const solid = () => !sim.physics.isFree(box3(mid.x - 0.1, 69, mid.z - 0.1, mid.x + 0.1, 70, mid.z + 0.1));
    const gate = () => { expect(gates!.isOpen(COURT_GATE.id), 'its bars and its word agree').toBe(!solid()); return gates!.isOpen(COURT_GATE.id) ? 'open' : 'shut'; };
    return { p, walk, push, wait, foe, fell, slay, gate, lifts, faults };
  };

  describe('on foot from the entrance to each keeper, the court empty (needs the pond, the pagoda and the lantern)', () => {
    for (const id of KEEPERS) it(`${id}`, () => {
      const s = stage(false), post = at(id), way = TO[id];
      // (the last point is where he strikes from: here he goes on to the post itself)
      s.walk(way);
      s.walk([[post.x, post.z]]);
      expect(Math.abs(s.p.pos.y - post.y), `on his floor: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
    }, T);
    it('and his way to the sorceress leads over the doorstep that calls her', () => {
      const way = TO[SORCERESS], C = SORCERESS_CALLED, crossed = way.slice(1).some(([x1, z1], i) => {
        const [x0, z0] = way[i];
        for (let k = 0; k <= 100; k++) if (inside(C, { x: x0 + ((x1 - x0) * k) / 100, y: 68, z: z0 + ((z1 - z0) * k) / 100 })) return true;
        return false;
      });
      expect(crossed).toBe(true);
    });
  });

  describe('the gate: the real player, the eight standing still (needs the pond, the pagoda and the lantern)', () => {
    // (three orders, so that each of the three pairs is once the first two)
    for (const order of [[RONIN, BERSERKER, SORCERESS], [SORCERESS, RONIN, BERSERKER], [BERSERKER, SORCERESS, RONIN]]) it(`${order.join(', ')}: shut after two, open after the third, and he walks through to the great stair's head`, () => {
      const s = stage(true);
      expect(s.gate()).toBe('shut');
      s.fell(order[0]);
      s.fell(order[1]);
      s.wait(4);
      expect(s.gate(), `${order[2]} lives`).toBe('shut');
      expect(s.foe(order[2]).hp()).toBeGreaterThan(0);
      s.fell(order[2]);
      s.wait(4);
      expect(s.gate()).toBe('open');
      for (const id of [3082, 3083, 3085, 3086, 3087]) expect(s.foe(id).hp(), `${id} need not fall`).toBeGreaterThan(0);
      // (opened by their fall: no keeper was let go as lost, and the gate reported nothing)
      expect([s.lifts.length, s.lifts[0]?.released ?? []]).toEqual([1, []]);
      expect(s.faults.filter((m) => m.includes(`barred gate ${COURT_GATE.id}]`))).toEqual([]);
      const S = COURT_HEAD_SHRINE;
      s.walk([[0, 890], [0, 899], [S.x, S.z]]);
      expect(Math.abs(s.p.pos.y - S.y), `at the shrine: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
    }, T);
    it('THE CONTROL: all five of their people fall, no keeper does, and it stays shut', () => {
      const s = stage(true);
      for (const id of [3082, 3083, 3085, 3086, 3087]) s.slay(id);
      s.wait(4);
      for (const id of [3082, 3083, 3085, 3086, 3087]) expect(s.foe(id).hp(), `${id}`).toBeLessThanOrEqual(0);
      for (const id of KEEPERS) expect(s.foe(id).hp(), `${id}`).toBeGreaterThan(0);
      expect(s.gate()).toBe('shut');
      s.walk([[0, 851], [0, 890]]);
      s.push(3, 0);
      expect(s.p.pos.z, 'he stands before the bars').toBeLessThan(COURT_GATE.bar[0].min.z);
      expect(s.lifts).toEqual([]);
    }, T);
  });
});
