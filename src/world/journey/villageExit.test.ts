// THE SUMMER VILLAGE's WAY OUT (`villageExit` in summerRoad.ts; the user, 2026-12-26: "that wall is the exit of the summer village, which should be on lockdown
// until you clear the village"): barred gate 24, on the level the game builds (seed 1, built once), with the real player, the real enemies and the game's own gates.
import { beforeAll, describe, expect, it } from 'vitest';
import { barredGateProblems, BarredGates, LIFT_CLEAR_S } from '../../core/barredGates';
import { FIXED_DT, type Actor, type BarredGate, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { resumePointsOf } from '../../game/resume';
import { buildJourney } from '../../world';
import { gateJointProblems } from '../gateJoints';
import { CHAINS, chainStep, realPlayer } from '../realTries.testkit';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD, villageExit } from './summerRoad';
import { SUMMER_TOWN } from './summerTown';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const X = TOWN_FIGHTS.exit;
const E = SUMMER_TOWN.exit;
const ID = 24;
const T = 300_000;
let L: Level;
beforeAll(() => { L = buildJourney(1); }, T);
const members = (e: EnemySpawn) => (X.members as readonly number[]).includes(e.id);
const say = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
/** past the wall that closes the village to the north and east, on the road's far side */
const beyond = (p: Vec3) => p.z > SUMMER_TOWN.back.z + 0.5 || (p.x < E.x - 0.5 && p.z > SUMMER_TOWN.river.z + 0.5);

/** the page's order: the bars, the dead out, the player, who stands, the gates */
function world(at: { x: number; z: number }, dead: readonly number[] = [], opened: number[] = [], level = L) {
  const l = structuredClone(level);
  const ph = new PhysicsWorld(l);
  l.spawns.player = { x: at.x, y: ph.groundHeight(at.x, at.z, 27).y, z: at.z };
  l.spawns.enemies = l.spawns.enemies.filter((e) => members(e) && !dead.includes(e.id));
  const sim = new Sim(l, { activation: true });
  const gates = new BarredGates(sim, { opened, warn: () => {}, error: () => {} });
  const player = components.createPlayer(sim, l) as unknown as Actor & B;
  components.spawnEnemies(sim, l);
  const heard: { restored?: boolean }[] = [];
  sim.events.on('barredGate', (e) => { if (e.gateId === ID) heard.push(e); });
  gates.restore();
  const step = (i: InputState) => { sim.step(i, FIXED_DT); gates.step(); };
  const wait = (s: number) => { for (let k = 0; k < s / FIXED_DT; k++) step(emptyInput()); };
  const kill = (id: number) => { const a = sim.actors.find((q) => q.id === id)!; a.receiveHit({ attackerId: player.id, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); };
  const left = () => X.members.filter((id) => sim.actors.some((a) => a.id === id && a.hp() > 0));
  return { l, sim, gates, player, step, wait, kill, left, heard };
}
/** he follows the village's road out, from the berserker's square to the cliff road's checkpoint */
function out(w: ReturnType<typeof world>, sprint: boolean): Vec3 {
  let i = TOWN_ROAD.findIndex(([x, z]) => x < w.player.pos.x && z > 145);
  for (let n = 0; n < 12 / FIXED_DT && i < TOWN_ROAD.length; n++) {
    const [dx, dz] = [TOWN_ROAD[i][0] - w.player.pos.x, TOWN_ROAD[i][1] - w.player.pos.z];
    if (Math.hypot(dx, dz) < 1.2) { i++; continue; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz); inp.move = { x: 0, y: 1 }; inp.down.forward = true;
    if (sprint) { inp.down.sprint = true; inp.held.sprint = n * FIXED_DT; }
    if (n % 50 === 25) inp.pressed.jump = inp.down.jump = true;
    w.step(inp);
  }
  return { ...w.player.pos };
}
const SQUARE = { x: -13.2, z: 146.4 };

describe("the summer village's exit", () => {
  it('is barred by gate 24, held by the nine whose posts are inside the ring; its bar closes the whole gateway; nothing else of the level knows of it', () => {
    const g = L.barredGates!.find((q) => q.id === ID)! as BarredGate & { openFrom?: number };
    expect(g, 'the exit has a barred gate').toBeDefined();
    const [x0, z0, x1, z1] = X.court;
    const inside = L.spawns.enemies.filter((e) => e.pos.x > x0 && e.pos.x < x1 && e.pos.z > z0 && e.pos.z < z1);
    expect(inside.map((e) => e.id).sort()).toEqual([2005, 2007, 2008, 2010, 2020, 2021, 2022, 2023, 2024]);
    expect([...g.only!].sort()).toEqual(inside.map((e) => e.id).sort());
    expect([g.keepers, g.look, g.courtName, g.openFrom]).toEqual([true, 'doors', 'the village', 10]);
    expect(barredGateProblems(L).filter((q) => q.includes(`gate ${ID}`))).toEqual([]);
    expect(gateJointProblems(L, new PhysicsWorld(L)).filter((q) => q.includes(`gate ${ID}`))).toEqual([]);
    // the first resume point past it, and none between the village's shrine and that one
    const points = resumePointsOf(L);
    const k = points.findIndex((c) => c.id === g.openFrom);
    expect([beyond(points[k].pos), beyond(points[k - 1].pos), points[k - 1].id]).toEqual([true, false, 94]);
    // no line through the shut gateway, from under the sill to over the head
    const l = structuredClone(L);
    l.solids = [...l.solids, ...g.bar.map((box, i) => ({ id: 990_000 + i, box, material: 'wood' as const, tag: 'gate', slideTop: true }))];
    const ph = new PhysicsWorld(l);
    const gaps: string[] = [];
    for (let z = E.z0 - 0.3; z <= E.z1 + 0.3; z += 0.1) for (let y = Math.max(ph.terrainHeight(E.x - 0.7, z), ph.terrainHeight(E.x + 0.7, z)) + 0.02; y < E.head + 0.4; y += 0.1) if (ph.lineOfSight({ x: E.x - 0.7, y, z }, { x: E.x + 0.7, y, z })) gaps.push(`z ${z.toFixed(1)}, y ${y.toFixed(1)}`);
    expect(gaps).toEqual([]);
    // the step that adds it changes nothing else
    const { barredGates: _a, ...was } = structuredClone(L);
    const again = structuredClone(L);
    again.barredGates = again.barredGates!.filter((q) => q.id !== ID);
    villageExit(again);
    const { barredGates, ...now } = again;
    expect(JSON.stringify(now)).toBe(JSON.stringify(was));
    expect(barredGates).toEqual(L.barredGates);
  }, T);

  it('nobody gets out while one of the nine lives; the last one down, it opens and he walks out (the control: without the gate he walks out past all nine)', () => {
    for (const sprint of [false, true]) {
      const w = world(SQUARE);
      const at = out(w, sprint);
      expect(w.left().length, 'all nine live').toBe(9);
      expect(at.x, `${sprint ? 'sprinting' : 'running'}, he stands at ${say(at)}`).toBeGreaterThan(E.x);
      const free = world(SQUARE, [], [], { ...L, barredGates: L.barredGates!.filter((q) => q.id !== ID) });
      const there = out(free, sprint);
      expect(there.x, `the control: ${say(there)}`).toBeLessThan(E.x - 3);
      expect(free.left().length).toBe(9);
      console.log(`EXIT ${sprint ? 'sprinting' : 'running'} with all nine alive: with the gate he stands at ${say(at)}, without it at ${say(there)}; the gateway is at x ${E.x}`);
    }
    const w = world({ x: -27, z: 131 });
    for (const [k, id] of X.members.entries()) {
      expect([w.gates.isOpen(ID), w.left().length], `before ${id}`).toEqual([false, 9 - k]);
      w.kill(id);
      if (k < 8) { w.wait(LIFT_CLEAR_S + 0.5); expect(w.gates.isOpen(ID), `${8 - k} left`).toBe(false); }
    }
    expect(w.heard).toEqual([]);
    w.wait(LIFT_CLEAR_S + 0.1);
    expect([w.gates.isOpen(ID), w.heard.length, !!w.heard[0]?.restored], 'open, told once, seen to open').toEqual([true, 1, false]);
    const p = w.player.pos;
    Object.assign(p, { x: SQUARE.x, y: w.sim.physics.groundHeight(SQUARE.x, SQUARE.z, 27).y, z: SQUARE.z });
    const at = out(w, false);
    expect(beyond(at), `he stands at ${say(at)}`).toBe(true);
  }, T);

  it('saves: all nine dead, it is open from the load; one of them alive, it is shut, and a save cannot hold it open', () => {
    const cleared = world(SQUARE, X.members);
    expect([cleared.gates.isOpen(ID), !!cleared.heard[0]?.restored]).toEqual([true, true]);
    for (const alive of X.members) {
      const w = world(SQUARE, X.members.filter((id) => id !== alive), [ID]);
      w.wait(LIFT_CLEAR_S + 1);
      expect(w.gates.isOpen(ID), `only ${alive} lives`).toBe(false);
    }
  }, T);

  // THE WAY ROUND: over the walls and the gate from the ground and from every roof he can stand on near it, with all the moves he has here (no Phase before the Ronin)
  it('no way round it over the walls or the roofs: the best chains of moves, from the ground and from every roof within 45 m', () => {
    const l = structuredClone(L);
    l.spawns.enemies = [];
    l.checkpoints = [];
    const g = l.barredGates!.find((q) => q.id === ID)!;
    const sim = new Sim(l);
    sim.physics.setDynamicSolids(g.bar.map((box, i) => ({ id: 990_000 + i, box, material: 'wood' as const, tag: 'gate', slideTop: true })));
    const { p } = realPlayer(sim);
    const ph = sim.physics;
    const near = (x: number, z: number) => Math.hypot(x - E.x, z - (E.z0 + E.z1) / 2) < 45;
    const roofs = l.solids.filter((s) => s.leg === 2 && /roof|porch|farm|deck|stand|lookout/.test(s.tag ?? '') && near((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) && s.box.max.z < 156 && s.box.min.x > -36);
    const starts: { at: Vec3; from: string }[] = [];
    const add = (x: number, y: number, z: number, from: string) => { if (ph.isFree(box3(x - 0.35, y + 0.1, z - 0.35, x + 0.35, y + 1.75, z + 0.35))) starts.push({ at: { x, y: y + 0.02, z }, from }); };
    for (const s of roofs) for (const u of [0.1, 0.5, 0.9]) for (const v of [0.1, 0.5, 0.9]) add(s.box.min.x + (s.box.max.x - s.box.min.x) * u, s.box.max.y, s.box.min.z + (s.box.max.z - s.box.min.z) * v, `${s.tag}${s.slideTop ? ' (sheds him)' : ''}`);
    const ground = starts.length;
    for (let x = -36; x <= 12; x += 3) for (let z = 128; z <= 155; z += 3) { const y = ph.groundHeight(x, z, 26).y; if (!beyond({ x, y, z })) add(x, y, z, 'the ground'); }
    expect([ground > 20, starts.length - ground > 60], 'starts on roofs, on the ground').toEqual([true, true]);
    const rng = new Rng(0x24e1);
    const [over, highest]: [string[], Record<string, number>] = [[], {}];
    let tries = 0;
    for (const { at, from } of starts) for (const chain of CHAINS) for (let a = 0; a < 3; a++) {
      // (at the gate, at the back wall, at the wall south of the gate)
      const to = [{ x: E.x - 3, z: 149.6 }, { x: at.x + rng.range(-12, 12), z: 158 }, { x: rng.range(-36, -23), z: 149 }][a];
      const yaw = Math.atan2(to.x - at.x, to.z - at.z) + rng.range(-0.15, 0.15);
      p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
      tries++;
      for (let k = 0; k < 170; k++) {
        chainStep(sim, p, yaw, k, chain);
        highest[from] = Math.max(highest[from] ?? 0, p.pos.y);
        if (beyond(p.pos)) { over.push(`from ${from} ${say(at)} to ${say(p.pos)}`); break; }
      }
    }
    console.log(`EXIT the way round: ${tries} tries from ${ground} places on roofs and ${starts.length - ground} on the ground; over ${over.length}; highest feet ${Object.entries(highest).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}; the walls ${SUMMER_TOWN.top + SUMMER_TOWN.higher} and ${SUMMER_TOWN.back.top}${over.length ? `\n${over.slice(0, 20).join('\n')}` : ''}`);
    expect(over.slice(0, 5)).toEqual([]);
  }, 1_200_000);
});
