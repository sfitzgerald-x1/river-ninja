// THE ENTRANCE SHRINE (23) IS A PLACE TO REST. It stands on the terrace he comes in over, outside the battle's ground. On the other side of the south wall runs the
// lane, whose gallery's archer 3013 stands 20 m off: no line, nobody notices, no way round, and nobody arms it from their side. The garden's own eight, the nearest
// archer 33 m off on the balcony, do not notice him there either, though he stands 2.4 m over their floor. Seed 1, garden, ground and the hall before the lane on. Heights are written as the palace is built; `UP` (`palaceLift`) carries them to the finished level.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, Rng, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { previousShrinePos, resolveResumePose, resumePlayer, resumePoint, SHRINE_RADIUS, shrineInReach, validReturnPose } from '../../../game/resume';
import { shutGates } from '../../../game/shrineBarriers';
import type { Player } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARROW_WALK } from './arrowWalk';
import { sorceressFightsAt } from './courtBattle';
import { GARDEN_PLAN as P } from './gardenPlan';
import { fortGraph, palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { COURT_POSTS, ENTRANCE_SHRINE, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000, RUNS = 20;
/** s he stands there: after a death, and for a rest */
const STAND = 10, REST = 30;
/** m a keeper or an archer of the garden may stand off his post and still be at it */
const AT_POST = 1;
const LANE = [503, 504], GARDEN = [...new Set(COURT_POSTS.map((p) => p.group))];
/** who must be there, alive, for a run to count */
const BEHIND = [3011, 3012, 3013], EIGHT = COURT_POSTS.map((p) => p.id);
type Foe = Actor & { groupId?: number };
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

describe("shrine 23 at the garden's entrance, the lane alive behind its wall, the hall before the lane", () => {
  /** `ph`: every gate open; `shut`: every gate shut, as they are while anybody of the lane's floor lives */
  let L: Level, ph: PhysicsWorld, shut: PhysicsWorld, UP: number, S: Vec3;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    // (her battle is not placed here: its floor for her is, or her class puts her down under the balcony at once, 4.8 m off her post)
    L.spawns.enemies.find((e) => e.id === 3084)!.fightAt = sorceressFightsAt(L);
    ph = new PhysicsWorld(L);
    shut = new PhysicsWorld(L);
    shut.setDynamicSolids(shutGates(L));
    UP = palaceLift(L);
    S = { x: ENTRANCE_SHRINE.x, y: ENTRANCE_SHRINE.y + UP, z: ENTRANCE_SHRINE.z };
  }, T);
  /** the places he can stand at on the terrace, within `r` of the shrine; the passage behind the gatehouse's face is not the garden */
  const places = (r: number): Vec3[] => {
    const out: Vec3[] = [], G = ARROW_WALK.g3;
    for (let x = S.x - r; x <= S.x + r; x += 0.5) for (let z = Math.max(P.bounds.z0 + 0.3, S.z - r); z <= S.z + r; z += 0.5) {
      if (Math.hypot(x - S.x, z - S.z) > r || (z < G.z1 && x > G.x0 && x < G.x1)) continue;
      const g = ph.groundHeight(x, z, S.y + 0.6);
      if (g.solid?.slideTop || g.y < S.y - 0.5 || !ph.isFree(box3(x - 0.35, g.y + 0.05, z - 0.35, x + 0.35, g.y + 1.75, z + 0.35))) continue;
      out.push({ x, y: g.y, z });
    }
    return out;
  };
  /** eyes 1.55 m up everywhere in one of the lane's two spaces */
  const eyes = (space: 'K3' | 'W3'): Vec3[] => {
    const out: Vec3[] = [];
    for (const s of fortGraph(L).spaces) if (s.id === space) for (const b of s.parts ?? [s.box])
      for (let x = b.min.x + 0.5; x < b.max.x; x += 1.5) for (let z = b.min.z + 0.5; z < b.max.z; z += 1) {
        const g = ph.groundHeight(x, z, b.max.y - 0.2);
        if (g.y >= b.min.y - 0.1 && z < 832 && ph.isFree(box3(x - 0.35, g.y + 0.05, z - 0.35, x + 0.35, g.y + 1.75, z + 0.35))) out.push({ x, y: g.y + 1.55, z });
      }
    return out;
  };
  const sees = (w: PhysicsWorld, e: Vec3, p: Vec3) => [0.4, 1, 1.6].some((u) => w.lineOfSight(e, { x: p.x, y: p.y + u, z: p.z }));

  // (the gallery's archers don't hold gate 3, so they may live with it open: for them it is; whoever lives on the lane's floor holds it shut)
  it('no line from anywhere in the lane or on its gallery to any place within 5 m of it', () => {
    const floor = eyes('K3'), gallery = eyes('W3'), Q = places(5), bad: string[] = [];
    expect([floor.length > 100, gallery.length > 40, floor.length + gallery.length > 250, Q.length > 60], `${floor.length} and ${gallery.length} eyes, ${Q.length} places`).toEqual([true, true, true, true]);
    for (const [E, w] of [[floor, shut], [gallery, ph]] as const) for (const e of E) for (const q of Q) if (sees(w, e, q)) bad.push(`${show(e)} sees ${show(q)}`);
    console.log(`SHRINE 23: ${floor.length} and ${gallery.length} eyes, ${Q.length} places, ${bad.length} lines`);
    expect(bad.slice(0, 5)).toEqual([]);
    // THE CONTROL: the same eyes see somebody at the red's own post in the lane
    expect([...floor, ...gallery].filter((e) => sees(shut, e, { x: 12, y: P.floor + UP, z: 826 })).length).toBeGreaterThan(150);
  }, T);

  it('while the red behind the wall lives, gate 3 waits for him: there is no way round to it', () => {
    const red = L.spawns.enemies.find((e) => e.id === 3011)!, gate = (L.barredGates ?? []).find((q) => q.id === 3)!;
    expect([red.groupId, gate.groups.includes(red.groupId)]).toEqual([503, true]);
  });

  it('a run saved at the Terrace shrine, which goes with the garden, starts here', () => {
    expect(L.retiredShrines).toContainEqual({ id: 24, to: ENTRANCE_SHRINE.id });
    expect(L.checkpoints.filter((q) => q.id === 24)).toEqual([]);
    expect(L.checkpoints.filter((q) => q.id === ENTRANCE_SHRINE.id && q.shrine).length).toBe(1);
  });

  it('nobody arms it from the lane or the gallery', () => {
    const c = L.checkpoints.find((q) => q.id === ENTRANCE_SHRINE.id)!, theirs = fortGraph(L).spaces.filter((s) => s.id === 'K3' || s.id === 'W3'), bad: string[] = [];
    const zoned = (p: Vec3) => (c.activateZones ?? []).some((b) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z);
    let own = 0;
    for (let x = S.x - SHRINE_RADIUS - 1; x <= S.x + SHRINE_RADIUS + 1; x += 0.25) for (let z = S.z - SHRINE_RADIUS - 6; z <= S.z + SHRINE_RADIUS + 1; z += 0.25) for (const y of [ph.terrainHeight(x, z), ...L.solids.filter((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z).map((s) => s.box.max.y)]) {
      if (!validReturnPose(ph, { x, y, z }) || !(shrineInReach({ x, y, z }, c, ph) || zoned({ x, y, z }))) continue;
      if (z < 832 || theirs.some((s) => (s.parts ?? [s.box]).some((b) => x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y && z >= b.min.z && z <= b.max.z))) bad.push(`(${x}, ${y.toFixed(1)}, ${z})`);
      else own++;
    }
    expect(own).toBeGreaterThan(50);
    expect(bad.slice(0, 5)).toEqual([]);
  }, T);

  interface Run { groups: readonly number[]; /** who must be alive */ there: readonly number[]; /** s he stands */ stand: number; /** put down here; else where the game puts him after a death */ at?: Vec3; way?: readonly { x: number; z: number }[]; sprint?: boolean; /** s he then strolls about, anywhere within 3 m of the shrine */ wander?: number }
  /** `groups` at their rounds, every gate shut; he is put back, stands, then goes along `way`: whatever anyone did about it. While he stands the garden's eight stay
   *  at their posts (the lane's people have rounds to walk) */
  const run = (n: number, { groups, there, stand, at, way = [], sprint = false, wander = 0 }: Run): string => {
    const M = structuredClone(L);
    const sim = new Sim(M, { activation: true }), player = components.createPlayer(sim, M) as unknown as Player, log: string[] = [];
    sim.physics.setDynamicSolids(shutGates(M));
    components.spawnSome(sim, M, M.spawns.enemies.filter((e: EnemySpawn) => groups.includes(e.groupId)));
    const foes = () => (sim.actors as Foe[]).filter((a) => a.groupId !== undefined && groups.includes(a.groupId));
    expect(there.every((id) => foes().some((a) => a.id === id && a.hp() > 0)), 'all of them alive').toBe(true);
    const c = M.checkpoints.find((q) => q.id === ENTRANCE_SHRINE.id)!, pt = resumePoint(M, c.id, { pos: c.pos, yaw: 0 });
    const still = () => { const i = emptyInput(); i.cameraYaw = player.view().yaw; return i; };
    for (let k = Math.round((0.5 + n * 0.45) / FIXED_DT); k > 0; k--) sim.step(still(), FIXED_DT);
    resumePlayer(player, at ?? resolveResumePose(sim.physics, pt, null, c.pos, previousShrinePos(M, pt.shrineId)).pos, sim.context(emptyInput(), FIXED_DT));
    const t0 = sim.time, note = (s: string) => void log.push(`${s} after ${(sim.time - t0).toFixed(1)} s`);
    sim.events.on('enemyTelegraph', (e) => note(`warning by ${e.enemyId}`));
    sim.events.on('playerDamaged', () => note('hurt'));
    const look = () => { for (const a of foes()) if (a.awareness() !== 'unaware') note(`${a.id} ${a.awareness()} at ${show(a.pos)}, he at ${show(player.pos)}`); return log.length > 0; };
    // (off it to a side, or fallen from it: the sorceress may hover over hers)
    const strayed = () => { for (const p of COURT_POSTS) { const a = foes().find((q) => q.id === p.id), off = a ? Math.max(Math.hypot(a.pos.x - p.at[0], a.pos.z - p.at[2]), p.at[1] + UP - a.pos.y) : 0; if (off > AT_POST) note(`${p.id} ${off.toFixed(1)} m off his post`); } return log.length > 0; };
    for (let k = Math.round(stand / FIXED_DT); k > 0 && !look() && !strayed(); k--) sim.step(still(), FIXED_DT);
    if (!log.length && !at) { const off = Math.hypot(player.pos.x - S.x, player.pos.z - S.z); if (off > 0.6) note(`he stands ${off.toFixed(2)} m from the shrine`); }
    if (!log.length && wander) {
      const t1 = sim.time, rng = new Rng(0x5e17 + n * 977), spots = places(3);
      let far = 0;
      while (!log.length && sim.time - t1 < wander) {
        const q = spots[Math.floor(rng.next() * spots.length)];
        driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, q], { legTimeout: 1.5, arrive: 0.4, onStep: () => { far = Math.max(far, Math.hypot(player.pos.x - S.x, player.pos.z - S.z)); return look() || strayed() ? 'noticed' : null; } });
      }
      if (!log.length && far < 2) note(`he strolled only ${far.toFixed(1)} m from the shrine: this shows nothing`);
    }
    if (!log.length && way.length) {
      const raw = sim.step.bind(sim);
      if (sprint) sim.step = (given, dt) => { const i = given ?? emptyInput(); return raw({ ...i, down: { ...i.down, sprint: true }, held: { ...i.held, sprint: 1 } }, dt); };
      const r = driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, ...way], { legTimeout: 10, arrive: 0.6, onStep: () => (look() ? 'noticed' : null) });
      if (!log.length && r.failure) note(`the way failed: ${r.failure}`);
    }
    return log.slice(0, 2).join('; ');
  };
  for (const sprint of [false, true]) it(`after a death he wakes there ${RUNS} times, stands ${STAND} s, then ${sprint ? 'sprints' : 'runs'} down into the garden: nobody behind the wall notices`, () => {
    // (the plan's path, from past the shrine down the steps to before the bridge)
    const way = P.path.filter(([, z]) => z > ENTRANCE_SHRINE.z && z < P.bridge.z0).map(([x, z]) => ({ x, z })), bad: string[] = [];
    expect(way.length).toBeGreaterThan(2);
    for (let n = 0; n < RUNS; n++) { const what = run(n, { groups: LANE, there: BEHIND, stand: STAND, way, sprint }); if (what) bad.push(`run ${n}: ${what}`); }
    console.log(`SHRINE 23 ${sprint ? 'sprint' : 'run'}: ${RUNS - bad.length} of ${RUNS} quiet${bad.length ? ` | ${bad.slice(0, 3).join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
  }, T);
  // (standing only: once he walks on into the garden they are meant to see him)
  it(`after a death he wakes on the terrace with the garden's eight and the lane's people alive: ${RUNS} of ${RUNS} unnoticed for ${STAND} s`, () => {
    const c = L.checkpoints.find((q) => q.id === ENTRANCE_SHRINE.id)!, pose = resolveResumePose(shut, resumePoint(L, c.id, { pos: c.pos, yaw: 0 }), null, c.pos, previousShrinePos(L, c.id));
    expect([pose.source, Math.abs(pose.pos.y - UP - P.terrace.top) < 0.05], `he wakes at ${show(pose.pos)}`).toEqual(['point', true]);
    const bad: string[] = [];
    for (let n = 0; n < RUNS; n++) { const what = run(n, { groups: [...LANE, ...GARDEN], there: [...BEHIND, ...EIGHT], stand: STAND }); if (what) bad.push(`run ${n}: ${what}`); }
    console.log(`SHRINE 23 after a death: ${RUNS - bad.length} of ${RUNS} quiet for ${STAND} s${bad.length ? ` | ${bad.join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
  }, T);
  it(`a rest at shrine 23 before the garden has begun: he stands ${STAND} s and strolls ${STAND} s within 3 m of it, the garden's eight and the lane's people alive: ${RUNS} of ${RUNS} nobody notices`, () => {
    const bad: string[] = [];
    for (let n = 0; n < RUNS; n++) { const what = run(n, { groups: [...LANE, ...GARDEN], there: [...BEHIND, ...EIGHT], stand: STAND, wander: STAND }); if (what) bad.push(`run ${n}: ${what}`); }
    console.log(`SHRINE 23 stroll: ${RUNS - bad.length} of ${RUNS} quiet${bad.length ? ` | ${bad.join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
  }, T);
  it(`he rests there ${REST} s, the garden's eight at their posts, the lane's people at their rounds: ${RUNS} of ${RUNS} nobody notices`, () => {
    // WHO HAS A CLEAR LINE to him there, and from where: told, not forbidden, as long as nobody notices
    for (const p of COURT_POSTS) {
      const e = L.spawns.enemies.find((q) => q.id === p.id)!, eye = { x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z };
      console.log(`SHRINE 23: ${p.id}, ${p.class}, at ${show(e.pos)}, ${Math.hypot(e.pos.x - S.x, e.pos.z - S.z).toFixed(1)} m off, ${sees(ph, eye, S) ? 'HAS A CLEAR LINE to him' : 'has no line to him'}`);
    }
    const bad: string[] = [];
    for (let n = 0; n < RUNS; n++) { const what = run(n, { groups: [...LANE, ...GARDEN], there: [...BEHIND, ...EIGHT], stand: REST }); if (what) bad.push(`run ${n}: ${what}`); }
    console.log(`SHRINE 23 rest: ${RUNS - bad.length} of ${RUNS} quiet for ${REST} s${bad.length ? ` | ${bad.join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
    // THE CONTROL: put down on the ice, 6 m before the ronin's face, he is noticed
    const { pos: ronin, yaw } = L.spawns.enemies.find((e) => e.id === 3080)!, x = ronin.x + 6 * Math.sin(yaw), z = ronin.z + 6 * Math.cos(yaw);
    expect(run(3, { groups: GARDEN, there: EIGHT, stand: STAND, at: { x, y: ph.groundHeight(x, z, ronin.y + 0.5).y + 0.05, z } }), 'somebody noticed him, not only left his post').toMatch(/ at \(/);
  }, T);
  it('THE CONTROL: put down in the lane in front of the red, he is noticed', () => {
    expect(run(3, { groups: LANE, there: BEHIND, stand: STAND, at: { x: 16, y: P.floor + UP + 0.05, z: 826 } })).not.toBe('');
  }, T);
});
