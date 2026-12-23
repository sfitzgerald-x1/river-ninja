// THE ENTRANCE SHRINE (23) BEHIND THE LANE's CLOSED WALL. It stands 10.1 m from archer 3013 and 13.6 m from red 3011, whom the lead lets off his 16 m by number:
// through a closed wall the line and the way decide. So: no line, nobody notices, no way round, and nobody arms it from their side.
// The court's own eight, on his side of the wall, do not notice him there either. Seed 1, both switches on.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { previousShrinePos, resolveResumePose, resumePlayer, resumePoint, SHRINE_RADIUS, shrineInReach, validReturnPose } from '../../../game/resume';
import type { Player } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { fortGraph } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { COURT_WAY } from './palace';
import { COURT_POSTS, ENTRANCE_SHRINE, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000, RUNS = 20, STAND = 10;
const LANE = [503, 504], COURTS = [...new Set(COURT_POSTS.map((p) => p.group))], BEHIND = [3011, 3012, 3013];
type Foe = Actor & { groupId?: number };
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

for (const hall of [false, true]) describe(`shrine 23 in the covered way, the lane alive behind its wall, ${hall ? 'the hall before the lane' : 'the hall where it was'}`, () => {
  let L: Level, ph: PhysicsWorld;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    HALL_FIRST_ON.on = hall;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
  }, T);
  const S = ENTRANCE_SHRINE;
  /** the places he can stand at on his side of the wall, within `r` of the shrine */
  const places = (r: number): Vec3[] => {
    const out: Vec3[] = [];
    for (let x = S.x - r; x <= S.x + r; x += 0.5) for (let z = Math.max(833.3, S.z - r); z <= S.z + r; z += 0.5) {
      if (Math.hypot(x - S.x, z - S.z) > r) continue;
      const g = ph.groundHeight(x, z, S.y + 0.6);
      if (g.solid?.slideTop || g.y < 67.5 || !ph.isFree(box3(x - 0.35, g.y + 0.05, z - 0.35, x + 0.35, g.y + 1.75, z + 0.35))) continue;
      out.push({ x, y: g.y, z });
    }
    return out;
  };
  /** eyes 1.55 m up everywhere on the lane's floor and on the gallery */
  const eyes = (): Vec3[] => {
    const out: Vec3[] = [];
    for (const s of fortGraph(L).spaces) if (s.id === 'K3' || s.id === 'W3') for (const b of s.parts ?? [s.box])
      for (let x = b.min.x + 0.5; x < b.max.x; x += 1.5) for (let z = b.min.z + 0.5; z < b.max.z; z += 1) {
        const g = ph.groundHeight(x, z, b.max.y - 0.2);
        if (g.y >= b.min.y - 0.1 && z < 832 && ph.isFree(box3(x - 0.35, g.y + 0.05, z - 0.35, x + 0.35, g.y + 1.75, z + 0.35))) out.push({ x, y: g.y + 1.55, z });
      }
    return out;
  };
  const sees = (e: Vec3, p: Vec3) => [0.4, 1, 1.6].some((u) => ph.lineOfSight(e, { x: p.x, y: p.y + u, z: p.z }));

  it('no line from anywhere in the lane or on its gallery to any place within 5 m of it', () => {
    const E = eyes(), Q = places(5), bad: string[] = [];
    expect([E.length > 250, Q.length > 60], `${E.length} eyes, ${Q.length} places`).toEqual([true, true]);
    for (const e of E) for (const q of Q) if (sees(e, q)) bad.push(`${show(e)} sees ${show(q)}`);
    console.log(`SHRINE 23: ${E.length} eyes, ${Q.length} places, ${bad.length} lines`);
    expect(bad.slice(0, 5)).toEqual([]);
    // THE CONTROL: the same eyes see somebody at the red's own post in the lane
    expect(E.filter((e) => sees(e, { x: 12, y: 68, z: 826 })).length).toBeGreaterThan(150);
  }, T);

  it('while the red behind the wall lives, gate 3 waits for him: there is no way round to it', () => {
    const red = L.spawns.enemies.find((e) => e.id === 3011)!, gate = (L.barredGates ?? []).find((q) => q.id === 3)!;
    expect([red.groupId, gate.groups.includes(red.groupId)]).toEqual([503, true]);
  });

  it('a run saved at the Terrace shrine, which goes with the court, starts here', () => {
    expect(L.retiredShrines).toContainEqual({ id: 24, to: S.id });
    expect(L.checkpoints.filter((q) => q.id === 24)).toEqual([]);
    expect(L.checkpoints.filter((q) => q.id === S.id && q.shrine).length).toBe(1);
  });

  it('nobody arms it from the lane or the gallery', () => {
    const c = L.checkpoints.find((q) => q.id === S.id)!, theirs = fortGraph(L).spaces.filter((s) => s.id === 'K3' || s.id === 'W3'), bad: string[] = [];
    let own = 0;
    for (let x = S.x - SHRINE_RADIUS - 1; x <= S.x + SHRINE_RADIUS + 1; x += 0.25) for (let z = S.z - SHRINE_RADIUS - 6; z <= S.z + SHRINE_RADIUS + 1; z += 0.25) for (const y of [ph.terrainHeight(x, z), ...L.solids.filter((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z).map((s) => s.box.max.y)]) {
      if (!validReturnPose(ph, { x, y, z }) || !shrineInReach({ x, y, z }, c, ph)) continue;
      if (z < 832 || theirs.some((s) => (s.parts ?? [s.box]).some((b) => x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y && z >= b.min.z && z <= b.max.z))) bad.push(`(${x}, ${y.toFixed(1)}, ${z})`);
      else own++;
    }
    expect(own).toBeGreaterThan(50);
    expect(bad.slice(0, 5)).toEqual([]);
  }, T);

  /** `groups` (the lane's people, unless told otherwise) at their rounds; put back at `at` (else where the game puts him), `STAND` s standing, then along `way`: whatever anyone did about it */
  const run = (n: number, way: readonly { x: number; z: number }[], sprint: boolean, at?: Vec3, groups: readonly number[] = LANE): string => {
    const M = structuredClone(L);
    const sim = new Sim(M, { activation: true }), player = components.createPlayer(sim, M) as unknown as Player, log: string[] = [];
    components.spawnSome(sim, M, M.spawns.enemies.filter((e: EnemySpawn) => groups.includes(e.groupId)));
    const foes = () => (sim.actors as Foe[]).filter((a) => a.groupId !== undefined && groups.includes(a.groupId));
    const there = groups === LANE ? BEHIND : COURT_POSTS.map((p) => p.id);
    expect(there.every((id) => foes().some((a) => a.id === id && a.hp() > 0)), 'all of them alive').toBe(true);
    const c = M.checkpoints.find((q) => q.id === S.id)!, pt = resumePoint(M, c.id, { pos: c.pos, yaw: 0 });
    const still = () => { const i = emptyInput(); i.cameraYaw = player.view().yaw; return i; };
    for (let k = Math.round((0.5 + n * 0.45) / FIXED_DT); k > 0; k--) sim.step(still(), FIXED_DT);
    resumePlayer(player, at ?? resolveResumePose(sim.physics, pt, null, c.pos, previousShrinePos(M, pt.shrineId)).pos, sim.context(emptyInput(), FIXED_DT));
    const t0 = sim.time, note = (s: string) => void log.push(`${s} after ${(sim.time - t0).toFixed(1)} s`);
    sim.events.on('enemyTelegraph', (e) => note(`warning by ${e.enemyId}`));
    sim.events.on('playerDamaged', () => note('hurt'));
    const look = () => { for (const a of foes()) if (a.awareness() !== 'unaware') note(`${a.id} ${a.awareness()} at ${show(a.pos)}, he at ${show(player.pos)}`); return log.length > 0; };
    for (let k = Math.round(STAND / FIXED_DT); k > 0 && !look(); k--) sim.step(still(), FIXED_DT);
    if (!log.length && way.length) {
      const raw = sim.step.bind(sim);
      if (sprint) sim.step = (given, dt) => { const i = given ?? emptyInput(); return raw({ ...i, down: { ...i.down, sprint: true }, held: { ...i.held, sprint: 1 } }, dt); };
      const r = driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, ...way], { legTimeout: 10, arrive: 0.6, onStep: () => (look() ? 'noticed' : null) });
      if (!log.length && r.failure) note(`the way failed: ${r.failure}`);
    }
    return log.slice(0, 2).join('; ');
  };
  for (const sprint of [false, true]) it(`put back there ${RUNS} times, ${STAND} s standing, then ${sprint ? 'a sprint' : 'a run'} into the court: nobody behind the wall notices`, () => {
    const from = COURT_WAY.findIndex(([x, z]) => x < S.x - 0.5 && z > 833), way = COURT_WAY.slice(from).filter(([, z]) => z < 862).map(([x, z]) => ({ x, z })), bad: string[] = [];
    expect(way.length).toBeGreaterThan(2);
    for (let n = 0; n < RUNS; n++) { const what = run(n, way, sprint); if (what) bad.push(`run ${n}: ${what}`); }
    console.log(`SHRINE 23 ${sprint ? 'sprint' : 'run'}: ${RUNS - bad.length} of ${RUNS} quiet${bad.length ? ` | ${bad.slice(0, 3).join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
  }, T);
  // (standing only: once he walks on into the court they are meant to see him)
  it(`put back there ${RUNS} times, ${STAND} s standing: none of the court's own eight notices`, () => {
    const bad: string[] = [];
    for (let n = 0; n < RUNS; n++) { const what = run(n, [], false, undefined, COURTS); if (what) bad.push(`run ${n}: ${what}`); }
    expect(bad).toEqual([]);
    // THE CONTROL: put down on the ice, 6.7 m before the ronin's face, he is noticed
    expect(run(3, [], false, { x: -8.3, y: 67.75, z: 867.9 }, COURTS)).not.toBe('');
  }, T);
  it('THE CONTROL: put down in the lane in front of the red, he is noticed', () => {
    expect(run(3, [], false, { x: 16, y: 68.05, z: 826 })).not.toBe('');
  }, T);
});
