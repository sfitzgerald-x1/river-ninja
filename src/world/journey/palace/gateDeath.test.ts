// HE DIES MID-FIGHT IN A BARRED COURT and comes back at the shrine he last lit, on the built palace (journey, seed 1) with the real
// enemies: the gate must still be winnable. (`fullWalk.test.ts` has the deaths BEFORE a fight, the reloads, and enemies lost.)
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { BarredGates, LIFT_CLEAR_S, memberIds } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { dropInFlightProjectiles, previousShrinePos, resolveResumePose, resumePlayer, resumePoint, shrinesOf } from '../../../game/resume';
import type { Player } from '../../../mechanics/player';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { PALACE_SHRINES } from './shrines';

const T = { timeout: 1_800_000 };
const BUILT = buildJourney(1);
type Foe = Actor & { groupId?: number };
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

/** Each court with a shrine to come back to, its squads in the order they fight. */
const COURTS: { gate: number; name: string; shrine: string; first: number[]; whites: number[]; on?: [number, number][] }[] = [
  { gate: 2, name: 'the drill yard', shrine: 'SANMON', first: [501], whites: [502] },
  { gate: 4, name: 'the garden', shrine: 'GARDEN GATE', first: [506], whites: [507] },
  { gate: 6, name: 'the alleys', shrine: 'TERRACE', first: [510, 511], whites: [] },
  // (its whites rise within 14 m of (0, 928): he has to walk on toward the doors, which is his way)
  { gate: 8, name: 'the forecourt', shrine: 'FORECOURT', first: [513], whites: [514], on: [[0, 913], [0, 919]] },
];

function start(c: (typeof COURTS)[number]) {
  const L = structuredClone(BUILT);
  const g = L.barredGates!.find((q) => q.id === c.gate)!;
  const s = PALACE_SHRINES.find((q) => q.key === c.shrine)!;
  const cp = shrinesOf(L).find((q) => Math.hypot(q.pos.x - s.x, q.pos.z - s.z) <= 3)!;
  const spawn = { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw };
  L.spawns.player = { ...cp.pos };
  const sim = new Sim(L, { activation: true });
  const warnings: string[] = [];
  const player = components.createPlayer(sim, L) as unknown as Player;
  const gates = new BarredGates(sim, { warn: (m) => warnings.push(m) });
  const all = [...c.first, ...c.whites];
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: EnemySpawn) => all.includes(e.groupId)));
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
    const target = Math.max(0, left(groups).length - n);
    return wait(25, () => {
      const ctx = sim.context(emptyInput(), FIXED_DT);
      for (const a of left(groups)) if (left(groups).length > target) deliverHit(ctx, a, makeHit(player as unknown as Actor, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
      return left(groups).length <= target;
    });
  };
  const die = () => {
    mortal = true;
    wait(5, () => {
      if (player.alive()) player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: 0 }, pos: { ...player.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
      return !player.alive();
    });
    expect(player.alive()).toBe(false);
    wait(2.2); // the death beat
    const pt = resumePoint(L, cp.id, spawn);
    const pose = resolveResumePose(sim.physics, pt, null, spawn.pos, previousShrinePos(L, pt.shrineId));
    dropInFlightProjectiles(sim);
    resumePlayer(player, pose.pos, sim.context(emptyInput(), FIXED_DT));
    mortal = false;
    wait(1.5);
    expect(player.alive()).toBe(true);
    expect(Math.hypot(player.pos.x - cp.pos.x, player.pos.z - cp.pos.z)).toBeLessThan(4);
  };
  const up = (groups: number[]) => left(groups).filter((a) => a.awareness() !== 'unaware').length;
  /** he walks from the shrine the way it faces, until the whites are out */
  const walkOn = () => void driveRoute(sim, player, [{ x: player.pos.x, z: player.pos.z }, { x: s.toward[0], z: s.toward[1] }, ...(c.on ?? []).map(([x, z]) => ({ x, z }))], { legTimeout: 20, arrive: 0.6, onStep: () => (up(c.whites) ? 'up' : null) });
  return { L, g, sim, player, gates, warnings, wait, slay, die, left, up, walkOn, open: () => gates.isOpen(c.gate) };
}

for (const c of COURTS)
  describe(`gate ${c.gate}, ${c.name}: he dies mid-fight and comes back at ${c.shrine}`, () => {
    const finish = (r: ReturnType<typeof start>, what: string) => {
      expect(r.open(), `${what}: open with ${r.left([...c.first, ...c.whites]).length} still alive`).toBe(false);
      expect(r.slay(c.first), `${what}: the first squad`).toBe(true);
      let rose = 'no whites here';
      if (r.left(c.whites).length) {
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
      console.log(`[death] gate ${c.gate} ${what}: ${rose}; ${lifted ? `gate open ${(r.sim.time - t1).toFixed(1)} s after the last death` : 'GATE SHUT'}; warnings ${JSON.stringify(r.warnings)}`);
      expect(lifted, `${what}: the gate`).toBe(true);
      expect(r.warnings).toEqual([]);
    };

    it('with half the first squad dead', T, () => {
      const r = start(c);
      expect(memberIds(r.L, r.g).size).toBe(r.left([...c.first, ...c.whites]).length);
      r.wait(1);
      r.slay(c.first, Math.ceil(r.left(c.first).length / 2));
      r.wait(6); // the rest come for him
      r.die();
      r.wait(20); // they walk home
      finish(r, 'half the first squad dead');
    });

    if (c.whites.length)
      it('with the whites out and one of them dead', T, () => {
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
        finish(r, 'one white dead');
      });
  });
