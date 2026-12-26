// HE DIES MID-FIGHT IN A BARRED COURT and comes back at the shrine he last lit, on the built palace (journey, seed 1) with the real
// enemies. The world goes back with him to that shrine (`game/worldReset.ts`): the whole court stands at its posts again, its whites hidden
// and its gate shut, and he must be able to win it from the start. (`fullWalk.test.ts` has the deaths BEFORE a fight, the reloads, and enemies lost.)
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, LIFT_CLEAR_S, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { shrinesOf } from '../../../game/resume';
import type { Player } from '../../../mechanics/player';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { worldRewind } from './rewind.testkit';
import { PALACE_SHRINES } from './shrines';
import { ownGates } from './flood.testkit';

const T = { timeout: 1_800_000 };
const BUILT = ownGates(buildJourney(1));
type Foe = Actor & { groupId?: number; inAmbush?(): boolean };
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

/** Each palace barred court with a shrine to come back to (the garden's gate 4 is run by gardenGroups.ts and tested in game/gardenGroups.test.ts; old alleys gate 6 is gone). */
const COURTS: { gate: number; name: string; shrine: string; first: number[]; whites: number[]; on?: [number, number][]; from?: [number, number] }[] = [
  // (all 23 stand in the open, none hidden; he strikes from inside the yard: the doorstep with the shrine is outside the battle)
  { gate: 2, name: 'the drill yard', shrine: 'SANMON', first: [501], whites: [], from: [27, 803] },
  // (its whites rise within 14 m of (0, 928): he has to walk on toward the doors, which is his way)
  { gate: 8, name: 'the forecourt', shrine: 'FORECOURT', first: [513], whites: [514], on: [[0, 913], [0, 919]] },
];

function start(c: (typeof COURTS)[number]) {
  const L = structuredClone(BUILT);
  const g = L.barredGates!.find((q) => q.id === c.gate)!;
  const s = PALACE_SHRINES.find((q) => q.key === c.shrine)!;
  const cp = shrinesOf(L).find((q) => q.id === s.id)!;
  const spawn = { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw };
  L.spawns.player = { ...cp.pos };
  const sim = new Sim(L, { activation: true });
  const warnings: string[] = [];
  const player = components.createPlayer(sim, L) as unknown as Player;
  const gates = new BarredGates(sim, { warn: (m) => warnings.push(m) });
  const all = [...c.first, ...c.whites];
  const posts = L.spawns.enemies.filter((e: EnemySpawn) => all.includes(e.groupId));
  components.spawnSome(sim, L, posts);
  // the save point: this shrine, reached before the fight
  const world = worldRewind({ sim, level: L, player, gates, spawns: posts, runSpawn: spawn });
  world.take();
  let mortal = false;
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => {
    if (!mortal && player.alive()) player.health.hp = player.health.max;
    const ctx = raw(input, dt);
    gates.step();
    return ctx;
  };
  const still = () => {
    const i = emptyInput(), yaw = player.view().yaw, p = player.pos;
    i.cameraYaw = yaw;
    i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
    return i;
  };
  const wait = (secs: number, until?: () => boolean) => {
    for (let n = Math.round(secs / FIXED_DT); n > 0 && !until?.(); n--) sim.step(still(), FIXED_DT);
    return until?.() ?? true;
  };
  const left = (groups: number[]) => (sim.actors as Foe[]).filter((a) => a.groupId !== undefined && groups.includes(a.groupId) && a.hp() > 0);
  const slay = (groups: number[], n = Infinity) => {
    if (c.from) player.teleport({ x: c.from[0], y: sim.physics.groundHeight(c.from[0], c.from[1], cp.pos.y + 1).y, z: c.from[1] }, sim.context(emptyInput(), FIXED_DT), 0);
    const target = Math.max(0, left(groups).length - n);
    return wait(25, () => {
      const ctx = sim.context(emptyInput(), FIXED_DT);
      for (const a of left(groups)) if (left(groups).length > target) deliverHit(ctx, a, makeHit(player as unknown as Actor, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
      return left(groups).length <= target;
    });
  };
  const up = (groups: number[]) => left(groups).filter((a) => a.awareness() !== 'unaware').length;
  /** who of the court is not as at the save point: alive and whole, at its post, a white in hiding */
  const amiss = () => posts.flatMap((e) => {
    const him = (sim.actors as Foe[]).filter((a) => a.id === e.id), a = him[0];
    if (him.length !== 1) return [`${e.id}: ${him.length} of him`];
    const off = Math.hypot(a.pos.x - e.pos.x, a.pos.y - e.pos.y, a.pos.z - e.pos.z);
    const why = [a.hp() !== a.maxHp() && `hp ${a.hp()} of ${a.maxHp()}`, off > 0.5 && `${off.toFixed(2)} m off his post`, a.awareness() !== 'unaware' && a.awareness(), c.whites.includes(e.groupId) && !a.inAmbush?.() && 'not hidden'].filter(Boolean);
    return why.length ? [`${e.id}: ${why.join(', ')}`] : [];
  });
  /** he dies; the world goes back to the shrine, and he with it */
  const die = () => {
    expect(world.point.killed, 'nobody of the court was dead at the save point').toEqual([]);
    mortal = true;
    wait(5, () => {
      if (player.alive()) player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: 0 }, pos: { ...player.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
      return !player.alive();
    });
    expect(player.alive()).toBe(false);
    wait(2.2); // the death beat
    const { back } = world.rewind(cp.id);
    expect([...back].sort((a, b) => a - b), 'who came back').toEqual(posts.map((e) => e.id).sort((a, b) => a - b));
    expect(amiss(), 'the court after his death').toEqual([]);
    expect(gates.isOpen(c.gate), 'the gate after his death').toBe(false);
    mortal = false;
    wait(1.5);
    expect(player.alive()).toBe(true);
    expect(Math.hypot(player.pos.x - cp.pos.x, player.pos.z - cp.pos.z)).toBeLessThan(4);
  };
  /** he walks from the shrine the way it faces, until the whites are out */
  const walkOn = () => void driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: s.toward[0], z: s.toward[1] }, ...(c.on ?? []).map(([x, z]) => ({ x, z }))], { legTimeout: 20, arrive: 0.6, onStep: () => (up(c.whites) ? 'up' : null) });
  return { L, g, sim, player, gates, warnings, wait, slay, die, left, up, walkOn, open: () => gates.isOpen(c.gate) };
}

for (const c of COURTS)
  describe(`gate ${c.gate}, ${c.name}: he dies mid-fight and comes back at ${c.shrine}`, () => {
    const finish = (r: ReturnType<typeof start>, what: string) => {
      expect(r.open(), `${what}: open with ${r.left([...c.first, ...c.whites]).length} still alive`).toBe(false);
      expect(r.left([...c.first, ...c.whites]).length, `${what}: the court is whole before he fights it again`).toBe(memberIds(r.L, r.g).size);
      expect(r.up(c.whites), `${what}: whites up before the first squad is dead again`).toBe(0);
      expect(r.slay(c.first), `${what}: the first squad`).toBe(true);
      let rose = 'no whites here';
      if (c.whites.length) {
        const t0 = r.sim.time;
        r.wait(3, () => r.up(c.whites) > 0);
        const there = r.up(c.whites) > 0;
        if (!there) r.walkOn();
        r.wait(2, () => r.up(c.whites) > 0);
        rose = r.up(c.whites) ? `whites out ${(r.sim.time - t0).toFixed(1)} s later${there ? ', with him still at the shrine' : `, once he walked to ${show(r.player.pos)}`}` : `WHITES STILL HIDDEN with him at ${show(r.player.pos)}`;
        expect(r.up(c.whites), `${what}: ${rose}`).toBeGreaterThan(0);
        expect(r.open(), `${what}: open over living whites`).toBe(false);
        expect(r.slay(c.whites), `${what}: the whites`).toBe(true);
      }
      const t1 = r.sim.time;
      const lifted = r.wait(LIFT_CLEAR_S + 1, r.open);
      console.log(`[death] gate ${c.gate} ${what}, the whole court fought again: ${rose}; ${lifted ? `gate open ${(r.sim.time - t1).toFixed(1)} s after the last death` : 'GATE SHUT'}; warnings ${JSON.stringify(r.warnings)}`);
      expect(lifted, `${what}: the gate`).toBe(true);
      expect(r.warnings).toEqual([]);
    };

    it('with half the first squad dead: the whole court is back, and he wins it from the start', T, () => {
      const r = start(c);
      expect(memberIds(r.L, r.g).size).toBe(r.left([...c.first, ...c.whites]).length);
      r.wait(1);
      r.slay(c.first, Math.ceil(r.left(c.first).length / 2));
      r.wait(6); // the rest come for him
      r.die();
      r.wait(20); // he rests at the shrine: nobody of the last life comes for him
      finish(r, 'after a death with half the first squad dead');
    });

    if (c.whites.length)
      it('with the whites out and one of them dead: the whole court is back, and he wins it from the start', T, () => {
        const r = start(c);
        r.wait(1);
        expect(r.slay(c.first)).toBe(true);
        if (!r.wait(3, () => r.up(c.whites) > 0)) r.walkOn();
        expect(r.wait(2, () => r.up(c.whites) > 0), 'the whites never came out the first time').toBe(true);
        r.wait(2);
        r.slay(c.whites, 1);
        r.wait(1);
        r.die();
        r.wait(20);
        finish(r, 'after a death with one white dead');
      });
  });
