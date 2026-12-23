// THE FOUR GATEKEEPERS AND THEIR GATE on the built journey (`addGatekeepers`, switched on here), seeds 1–3: the record, the gate, a death,
// the sorcerer who is never caught, the quiet shrine, the way back to it, and the south edge of the sunlit floor. The real player, the real
// classes as the game makes them, the real `BarredGates`; of the level's enemies only the four are in the sim.
//
// TODAY THE RONIN STANDS BY with his guard up until the other three are down (`standBy`, src/mechanics/wanderer); the shared turns are not
// built yet. So the last part only logs who strikes.
//
// AFTER A DEATH the world goes back to its last save point by the game's own rule (`resetWorld`, src/game/worldReset.ts): all four stand at
// their posts, whole, and the gate is as it was at that shrine — shut, unless it was open when he reached the next one.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { BarredGates, barredGateProblems } from '../../core/barredGates';
import { emptyInput } from '../../core/input';
import { yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { fortGroups } from '../../game/runSave';
import { resetWorld, takeWorldPoint, type WorldPoint } from '../../game/worldReset';
import { dropInFlightProjectiles, previousShrinePos, replaceGroups, resolveResumePose, resumePlayer, resumePoint, searchReturnPose, SHRINE_RADIUS } from '../../game/resume';
import { forgetSquads, squadsOf } from '../../mechanics/enemies';
import type { Player } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { isEnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { isSorcerer, SORCERER } from '../../mechanics/sorcerer';
import { isWanderer, roninPostProblems } from '../../mechanics/wanderer';
import { buildJourney } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';
import { GATEKEEPERS, GATEKEEPERS_ON, gateLeaves } from './gatekeepers';
import { groundAt, STABLES } from './stables';

const T = 1_800_000;
const G = GATEKEEPERS;
const NAME = new Map<number, string>(Object.entries(G.posts).map(([who, p]) => [p.id, who]));
const IDS = [...NAME.keys()];
const r1 = (v: number) => Math.round(v * 10) / 10;
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const named = (m: ReadonlyMap<number, number>) => IDS.map((id) => `${NAME.get(id)} ${m.get(id) ?? 0}`).join(', ');

function build(seed: number, on: boolean): Level {
  const shipped = GATEKEEPERS_ON.on;
  GATEKEEPERS_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    GATEKEEPERS_ON.on = shipped;
  }
}
const shrineOf = (L: Level) => L.checkpoints.find((c) => c.shrine && c.name === STABLES.names.shrine[1])!;

/** The game's sim on a copy of the level, with the player at (x, z), the four, and their gate. He is kept whole unless he is to die. */
function start(built: Level, x: number, z: number) {
  const L = structuredClone(built);
  const runSpawn = { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw };
  const loadSpawns: EnemySpawn[] = structuredClone(L.spawns.enemies.filter((e) => IDS.includes(e.id)));
  L.barredGates = L.barredGates!.filter((g) => g.id === G.gate.id);
  const sim = new Sim(L, { activation: true });
  const y = sim.physics.groundHeight(x, z, sim.physics.terrainHeight(x, z) + 1.5).y;
  L.spawns.player = { x, y, z };
  L.spawns.playerYaw = 0;
  const player = components.createPlayer(sim, L) as unknown as Player;
  const warnings: string[] = [];
  let putBacks = 0;
  const context = () => sim.context(emptyInput(), FIXED_DT);
  /** out with these and in with fresh ones, as main.ts does it (`respawnUnbeatenGroups`, `putKeeperBack`) */
  const swap = (ids: readonly number[], at: (s: EnemySpawn) => Vec3 = (s) => s.pos) => {
    const squads = squadsOf(sim.physics);
    replaceGroups<SimContext, Actor>(sim, new Set(ids), new Set(), [], context(), {
      release: (id) => {
        for (const q of squads) {
          q.release(id);
          q.members.delete(id);
        }
      },
      emitDisengage: () => undefined,
      spawnFresh: () => components.spawnSome(sim, L, loadSpawns.filter((s) => ids.includes(s.id)).map((s) => ({ ...s, pos: { ...at(s) } }))),
    });
  };
  const gates = new BarredGates(sim, {
    warn: (m) => warnings.push(m),
    putBack: (id, woken) => {
      putBacks++;
      const s = loadSpawns.find((e) => e.id === id)!, pos = searchReturnPose(sim.physics, s.pos);
      if (!pos) return false;
      swap([id], () => pos);
      const back = sim.actors.find((a) => a.id === id);
      if (back && isEnemyActor(back) && (woken || flat(player.pos, pos) <= 20)) back.notice(context(), { ...player.pos }, 'group');
      return !!back;
    },
  });
  components.spawnSome(sim, L, loadSpawns);
  /** what each of the four began, and what of it met him */
  const began = new Map<number, number>(), struck = new Map<number, number>();
  let hisBlows = 0;
  const count = (m: Map<number, number>, id: number) => void (IDS.includes(id) && m.set(id, (m.get(id) ?? 0) + 1));
  sim.events.on('enemyTelegraph', (e) => { if (e.duration > 0) count(began, e.enemyId); }); // (0 = a charge taken back)
  sim.events.on('hit', (e) => { if (e.targetId === player.id) count(struck, e.attackerId); else if (e.attackerId === player.id) hisBlows++; });
  let mortal = false;
  /** one step, his camera 5 m behind him along `yaw` */
  const step = (yaw: number, down: Action[] = [], pressed: Action[] = []) => {
    if (!mortal && player.alive()) player.health.hp = player.health.max;
    const i = inp({ yaw, down, pressed }), p = player.pos;
    i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const wait = (secs: number, until?: () => boolean, yaw: () => number = () => 0) => {
    for (let n = Math.round(secs / FIXED_DT); n > 0 && !until?.(); n--) step(yaw());
    return until?.() ?? true;
  };
  /** he runs toward a point, and jumps at whatever stops him */
  let still = 0, was = { ...player.pos };
  const runTo = (to: { x: number; z: number }, sprint: boolean) => {
    still = flat(player.pos, was) < 0.02 ? still + 1 : 0;
    was = { ...player.pos };
    const jump = still > 8 && player.motor.grounded;
    if (jump) still = 0;
    const rising = !player.motor.grounded && player.vel.y > 0;
    step(yawOf({ x: to.x - player.pos.x, y: 0, z: to.z - player.pos.z }), ['forward', ...(sprint ? ['sprint' as const] : []), ...(jump || rising ? ['jump' as const] : [])], jump ? ['jump'] : []);
  };
  const four = () => sim.actors.filter((a) => IDS.includes(a.id));
  const living = () => four().filter((a) => a.hp() > 0);
  const wake = () => { for (const a of living()) if (isEnemyActor(a) && a.awareness() !== 'alert') a.notice(context(), { ...player.pos }, 'group'); };
  const slay = (id: number) => wait(10, () => {
    const a = living().find((q) => q.id === id);
    if (a) deliverHit(context(), a, makeHit(player, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
    return !living().some((q) => q.id === id);
  });
  const open = () => gates.isOpen(G.gate.id);
  /** real rays from 1 m before the leaves to 1 m behind them, all over the opening: how many meet a leaf, how many meet anything */
  const rays = () => {
    const [a, b] = L.barredGates![0].bar, z0 = a.min.z - 1, z1 = a.max.z + 1;
    let all = 0, leaf = 0, any = 0;
    for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const up of [0.6, 1.6, 3.5]) {
      const rx = a.min.x + (b.max.x - a.min.x) * k;
      const ry = Math.max(...[z0, (z0 + z1) / 2, z1].map((q) => sim.physics.terrainHeight(rx, q))) + up;
      const hit = sim.physics.raycast({ x: rx, y: ry, z: z0 }, { x: rx, y: ry, z: z1 });
      all++;
      if (hit) any++;
      if (hit?.solid?.tag === 'gate') leaf++;
    }
    return { all, leaf, any };
  };
  const expectShut = (what: string) => {
    expect(open(), `${what}: the gate`).toBe(false);
    const q = rays();
    expect(q.leaf, `${what}: rays stopped by the leaves`).toBe(q.all);
  };
  const die = () => {
    mortal = true;
    wait(5, () => {
      if (player.alive()) player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: 0 }, pos: { ...player.pos }, heavy: true }, context());
      return !player.alive();
    });
    expect(player.alive(), 'he is dead').toBe(false);
    wait(2.2); // the death beat
  };
  /** the world as at a shrine: the Stables shrine as he set out (nobody fallen, the gate shut), until `reach` takes a later one */
  let point: WorldPoint = { killed: [], opened: [], spent: [] };
  const groups = fortGroups(L);
  const reach = () => { point = takeWorldPoint(sim.actors, IDS.filter((id) => !living().some((a) => a.id === id)), groups, new Set(), gates.openedIds(), new Set()); };
  /** he comes back as in the game (main.ts `resumeAfterDeath`; the order is worldReset.test.ts's `page`), at the Stables shrine. The ids back */
  const resume = (): number[] => {
    const cp = shrineOf(L), pt = resumePoint(L, cp.id, runSpawn);
    const back = resetWorld<SimContext, Actor>(sim, point, loadSpawns, groups, new Set(), [], context(), {
      forget: () => { forgetSquads(sim.physics); dropInFlightProjectiles(sim); fireField(sim.physics).clear(context()); },
      shut: (o) => gates.reset(o),
      refill: () => [],
      spawn: (q) => components.spawnSome(sim, L, q),
      settle: () => gates.restore(),
    });
    components.forgetKills(back);
    const pose = resolveResumePose(sim.physics, pt, null, runSpawn.pos, previousShrinePos(L, pt.shrineId));
    resumePlayer(player, pose.pos, context());
    mortal = false;
    expect(player.alive(), 'he is back').toBe(true);
    expect(flat(player.pos, cp.pos), 'at the shrine').toBeLessThan(SHRINE_RADIUS);
    return back;
  };
  return { L, sim, player, gates, warnings, step, wait, runTo, four, living, wake, slay, open, rays, expectShut, die, reach, resume, began, struck, putBacks: () => putBacks, hisBlows: () => hisBlows };
}

for (const seed of [1, 2, 3])
  describe(`the four gatekeepers, seed ${seed}`, () => {
    let on: Level;
    let shrine: Vec3;
    const constants = JSON.stringify(GATEKEEPERS);
    beforeAll(() => {
      on = build(seed, true);
      shrine = shrineOf(on).pos;
    }, T);

    it('the record is sound, everything else is as with the switch off, and a second build gives the same numbers', () => {
      const off = build(seed, false), again = build(seed, true);
      const mine = (L: Level) => ({ four: L.spawns.enemies.filter((e) => IDS.includes(e.id)), gate: (L.barredGates ?? []).filter((g) => g.id === G.gate.id) });
      const A = mine(on), B = mine(again);
      expect(mine(off), 'switched off: none of it').toEqual({ four: [], gate: [] });
      expect(barredGateProblems(on)).toEqual([]);
      expect(roninPostProblems(on).filter((p) => p.startsWith(`ronin ${G.posts.ronin.id}:`))).toEqual([]);

      // the four: once each, alone in their group, on the finished ground at their posts, facing the road
      expect(A.four.map((e) => [e.id, e.class])).toEqual([[2250, 'wanderer'], [2251, 'sorcerer'], [2252, 'blade'], [2253, 'blade']]);
      expect(on.spawns.enemies.filter((e) => e.groupId === G.group).map((e) => e.id)).toEqual(IDS);
      expect(new Set(on.spawns.enemies.map((e) => e.id)).size, 'an id used twice').toBe(on.spawns.enemies.length);
      const ground = groundAt(on), [fx, fz] = G.comesIn[0];
      for (const e of A.four) {
        const [x, z] = Object.values(G.posts).find((p) => p.id === e.id)!.at;
        expect(e.pos).toEqual({ x, y: ground(x, z), z });
        expect(Math.sin(e.yaw) * (fx - x) + Math.cos(e.yaw) * (fz - z), `${NAME.get(e.id)} faces the road`).toBeCloseTo(Math.hypot(fx - x, fz - z), 6);
      }
      const his = A.four[0].ground!;
      expect(his.map((b) => ({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z }))).toEqual(G.roninGround);
      for (const b of his) for (let x = b.min.x; x <= b.max.x; x += 1) for (let z = b.min.z; z <= b.max.z; z += 1) if (ground(x, z) < b.min.y || ground(x, z) > b.max.y) throw new Error(`the ronin's ground does not hold (${x}, ${z})`);

      // the gate
      expect(A.gate.length).toBe(1);
      const g = A.gate[0];
      expect({ ...g, court: null }).toEqual({ id: 20, bar: gateLeaves(on, ground), court: null, groups: [270], keepers: true, look: 'doors' });
      expect({ x0: g.court.min.x, x1: g.court.max.x, z0: g.court.min.z, z1: g.court.max.z }).toEqual(G.court);
      for (const e of A.four) expect(e.pos.y > g.court.min.y && e.pos.y < g.court.max.y, `${NAME.get(e.id)} in the court's band`).toBe(true);

      // the stretch's record
      const listed = (L: Level) => (STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.by === 'the gatekeepers');
      expect(listed(on)).toEqual(IDS.map((id) => ({ kind: 'enemy', id, by: 'the gatekeepers', added: true })));
      expect(listed(off)).toEqual([]);

      // everything else, record by record
      const same = (what: string, a: readonly unknown[], b: readonly unknown[]) => {
        const bad = a.length === b.length ? a.flatMap((q, i) => (JSON.stringify(q) === JSON.stringify(b[i]) ? [] : [i])) : [];
        expect([a.length, bad.length], `${what}: count, differing (first at ${bad[0]})`).toEqual([b.length, 0]);
      };
      same('solids', on.solids, off.solids);
      same('decor', on.decor, off.decor);
      same('zones', on.zones, off.zones);
      same('checkpoints', on.checkpoints, off.checkpoints);
      same('pickups', on.pickups ?? [], off.pickups ?? []);
      same('the other enemies', on.spawns.enemies.filter((e) => !IDS.includes(e.id)), off.spawns.enemies);
      same('the other gates', (on.barredGates ?? []).filter((q) => q.id !== G.gate.id), off.barredGates ?? []);

      // two builds in one process: number by number, nothing shared with each other or with the constants
      expect(B).toEqual(A);
      expect(JSON.stringify(GATEKEEPERS), 'the constants').toBe(constants);
      for (const [a, b] of [[A.gate[0].court, B.gate[0].court], [A.gate[0].bar[0], B.gate[0].bar[0]], [A.four[0].ground![0], B.four[0].ground![0]], [A.four[0].pos, B.four[0].pos]]) expect(a).not.toBe(b);
      console.log(`GATEKEEPERS seed ${seed} record: posts y ${A.four.map((e) => `${NAME.get(e.id)} ${e.pos.y.toFixed(2)}`).join(', ')}; leaves x ${g.bar[0].min.x.toFixed(2)} … ${g.bar[1].max.x.toFixed(2)}, y ${g.bar[0].min.y.toFixed(2)} … ${g.bar[0].max.y.toFixed(2)}; court y ${g.court.min.y.toFixed(2)} … ${g.court.max.y.toFixed(2)}; the ronin's ground y ${his[0].min.y.toFixed(2)} … ${his[0].max.y.toFixed(2)}`);
    }, T);

    it('the gate opens with the fourth, in any order', () => {
      const log: string[] = [];
      for (const order of [[2250, 2251, 2252, 2253], [2253, 2252, 2251, 2250], [2251, 2250, 2253, 2252], [2252, 2253, 2250, 2251]]) {
        const r = start(on, shrine.x, shrine.z), what = order.map((id) => NAME.get(id)).join(' → ');
        r.wait(2);
        r.expectShut(`${what}: all four alive`);
        for (const [i, id] of order.slice(0, 3).entries()) {
          expect(r.slay(id), `${what}: ${NAME.get(id)} falls`).toBe(true);
          r.wait(4);
          expect(r.living().length).toBe(3 - i);
          r.expectShut(`${what}: ${i + 1} fallen`);
        }
        expect(r.slay(order[3])).toBe(true);
        const t0 = r.sim.time;
        expect(r.wait(3, r.open), `${what}: open within 3 s of the fourth`).toBe(true);
        expect(r.rays().any, `${what}: rays stopped in the open gate`).toBe(0);
        expect(r.warnings).toEqual([]);
        log.push(`${what}: ${(r.sim.time - t0).toFixed(1)} s`);
      }
      console.log(`GATEKEEPERS seed ${seed} order: open after the fourth: ${log.join('; ')}`);
    }, T);

    it('after a death all four are back, whole, at their posts, and the gate is shut: with none, one, three or all four fallen; once he has reached the next shrine it stays open', () => {
      const log: string[] = [];
      for (const fallen of [[], [2252], [2250, 2251, 2252], [2253, 2252, 2251, 2250]]) {
        const r = start(on, G.posts.red1.at[0] - 4, G.floor.z1), what = `${fallen.length} fallen`;
        r.wait(0.5);
        for (const id of fallen) expect(r.slay(id)).toBe(true);
        if (fallen.length < 4) {
          // (one of the living is hurt as well)
          const last = r.living().at(-1)!;
          deliverHit(r.sim.context(emptyInput(), FIXED_DT), last, makeHit(r.player, last, { kind: 'swipe', damage: 5, knockback: 0, heavy: true }));
          r.wake();
          r.wait(4);
          r.expectShut(`${what}, before he dies`);
        } else {
          // (THE GATE IS OPEN, he goes through and dies behind it)
          expect(r.wait(3, r.open), `${what}: open`).toBe(true);
          const x = (G.court.x0 + G.court.x1) / 2, leaves = r.L.barredGates![0].bar, mid = (leaves[0].min.x + leaves[1].max.x) / 2;
          r.player.teleport({ x: mid, y: r.sim.physics.groundHeight(mid, G.gate.z1 + 3).y + 0.03, z: G.gate.z1 + 3 }, r.sim.context(emptyInput(), FIXED_DT), 0);
          r.wait(1);
          expect(r.player.pos.z, `${what}: behind the gate (the court's middle is x ${x})`).toBeGreaterThan(G.gate.z1);
          expect(r.open()).toBe(true);
        }
        r.die();
        expect(r.resume().sort((a, b) => a - b), `${what}: who came back`).toEqual(IDS);
        r.wait(5);
        r.expectShut(`${what}, after he is back`);
        expect(r.living().map((a) => a.id).sort((a, b) => a - b), what).toEqual(IDS);
        expect(r.living().filter((a) => a.hp() >= a.maxHp()).length, `${what}: with full health`).toBe(4);
        for (const a of r.living()) {
          const p = r.L.spawns.enemies.find((e) => e.id === a.id)!.pos;
          expect(flat(a.pos, p), `${what}: ${NAME.get(a.id)} at his post`).toBeLessThan(0.6);
          expect(a.awareness(), `${what}: ${NAME.get(a.id)}`).toBe('unaware');
        }
        // (and it can still be won)
        for (const id of IDS) expect(r.slay(id)).toBe(true);
        expect(r.wait(3, r.open), `${what}: open once all four have fallen again`).toBe(true);
        expect(r.warnings).toEqual([]);
        log.push(`${what}: 4 of 4 back, whole, the gate shut`);
      }
      // the gate open, the next shrine reached, then a death: it stays open and nobody comes back
      const r = start(on, G.posts.red1.at[0] - 4, G.floor.z1);
      r.wait(0.5);
      for (const id of IDS) expect(r.slay(id)).toBe(true);
      expect(r.wait(3, r.open)).toBe(true);
      r.reach();
      r.die();
      expect(r.resume(), 'after the next shrine nobody comes back').toEqual([]);
      r.wait(5);
      expect([r.open(), r.living().length]).toEqual([true, 0]);
      expect(r.warnings).toEqual([]);
      log.push('the next shrine reached: the gate stays open, nobody back');
      console.log(`GATEKEEPERS seed ${seed} death: ${log.join('; ')}`);
    }, T);

    it('the sorcerer, chased for 180 s without a blow, stays aloft and away; the gate stays shut and nobody is let go or put back', () => {
      const r = start(on, 22, 712);
      const him = r.four().find(isSorcerer)!;
      r.wait(0.5);
      r.wake();
      const d: number[] = [];
      let aloft = 0, n = 0, opened = 0;
      for (let k = 0; k < Math.round(180 / FIXED_DT); k++) {
        if (him.awareness() !== 'alert') him.notice(r.sim.context(emptyInput(), FIXED_DT), { ...r.player.pos }, 'group'); // (awake all through)
        r.runTo(him.pos, false);
        if (r.open()) opened++;
        if (k < 3 / FIXED_DT) continue; // (he takes off)
        n++;
        if (him.aloft()) aloft++;
        d.push(flat(him.pos, r.player.pos));
      }
      d.sort((a, b) => a - b);
      const median = d[Math.floor(d.length / 2)];
      console.log(`GATEKEEPERS seed ${seed} chase: aloft ${((100 * aloft) / n).toFixed(1)} % of 177 s; from him ${r1(d[0])} m at the nearest, ${r1(median)} at the median, ${r1(d[d.length - 1])} at the farthest; darts ${him.stats.darts}, spells ${him.stats.casts.fan} + ${him.stats.casts.ring}; put back ${r.putBacks()}; warnings ${JSON.stringify(r.warnings)}`);
      expect(r.hisBlows(), 'he never struck').toBe(0);
      expect(opened, 'steps with the gate open').toBe(0);
      r.expectShut('after 180 s');
      expect(r.warnings).toEqual([]);
      expect(r.putBacks()).toBe(0);
      expect(r.gates.facts().map((f) => [f.def.id, [...f.released]])).toContainEqual([G.gate.id, []]);
      expect(r.living().length).toBe(4);
      expect(r.four().find(isSorcerer), 'the same sorcerer').toBe(him);
      expect(aloft / n, 'aloft').toBeGreaterThan(0.9);
      expect(median, 'he keeps away').toBeGreaterThan(SORCERER.dart.within);
    }, T);

    it('the shrine is quiet: 60 s on 8 places round it, and none of the four turns alert', () => {
      const ph = new PhysicsWorld(on);
      const alert: string[] = [], stood: string[] = [], noRoom: number[] = [];
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4, x = shrine.x + Math.sin(a) * (SHRINE_RADIUS - 0.2), z = shrine.z + Math.cos(a) * (SHRINE_RADIUS - 0.2);
        const at = searchReturnPose(ph, { x, y: ph.groundHeight(x, z, shrine.y + 1.5).y, z }, 1);
        if (!at) { noRoom.push(k * 45); continue; }
        const r = start(on, at.x, at.z);
        const woke = new Set<number>();
        r.sim.events.on('awareness', (e) => { if (e.level === 'alert' && IDS.includes(e.enemyId)) woke.add(e.enemyId); });
        r.wait(60, undefined, () => yawOf({ x: 24 - r.player.pos.x, y: 0, z: 712 - r.player.pos.z }));
        stood.push(`${k * 45}°`);
        if (woke.size) alert.push(`${k * 45}°: ${[...woke].map((id) => NAME.get(id)).join(', ')}`);
      }
      console.log(`GATEKEEPERS seed ${seed} shrine: 60 s each at ${stood.join(' ')}; no room to stand at ${noRoom.join(', ') || 'none'}; alert: ${alert.join('; ') || 'nobody'}`);
      expect(stood.length).toBeGreaterThanOrEqual(6);
      expect(alert).toEqual([]);
    }, T);

    it('coming up from the gorge he sees all four and the lock before any of them notices him, running and sprinting', () => {
      // the trail from the bridge's landing, then the road into the yard, as they lie on the level
      // (leg 2's village has a road of the same name)
      const line = (id: string) => on.paths!.find((p) => p.id === id && p.leg === 4)!.points;
      const way = [...line('forest-trail-L0-X1').filter((_, i) => i % 4 === 0), ...line('village-road').filter((p) => p.z > 680 && p.z < 706)];
      expect(way.slice(-3).map((p) => [p.x, p.z]), 'up the road into the yard').toEqual([[0, 685], [8, 694], [20, 704]]);
      const [a] = on.barredGates!.find((g) => g.id === G.gate.id)!.bar;
      const lock = { x: a.max.x, y: a.min.y + G.gate.lock.up * (a.max.y - a.min.y), z: a.min.z - G.gate.lock.off };
      const bad: string[] = [];
      for (const sprint of [false, true]) {
        const r = start(on, way[0].x, way[0].z);
        type Mark = { t: number; at: string; who?: string };
        const now = (who?: string): Mark => ({ t: r1(r.sim.time), at: `(${r1(r.player.pos.x)}, ${r1(r.player.pos.z)})`, who });
        let saw: Mark | undefined, first: Mark | undefined;
        r.sim.events.on('awareness', (e) => { if (!first && e.level !== 'unaware' && IDS.includes(e.enemyId)) first = now(`${NAME.get(e.enemyId)} ${e.level}`); });
        const eye = () => ({ ...r.player.pos, y: r.player.pos.y + 1.6 });
        const inView = () => [lock, ...r.four().map((q) => ({ ...q.pos, y: q.pos.y + 1.2 }))].every((m) => r.sim.physics.lineOfSight(eye(), m));
        expect(r.four().length).toBe(4);
        let reached = 0;
        for (const to of way.slice(1)) {
          for (let n = 0; n < 900 && flat(r.player.pos, to) > 1.2 && !first; n++) {
            r.runTo(to, sprint);
            if (!saw && inView()) saw = now();
          }
          if (first || flat(r.player.pos, to) > 1.2) break;
          reached++;
        }
        const how = sprint ? 'sprinting' : 'running';
        console.log(`GATEKEEPERS seed ${seed} coming up, ${how}: sees all four and the lock at ${saw ? `${saw.at}, ${saw.t} s` : 'no place'}; first noticed at ${first ? `${first.at}, ${first.t} s, by the ${first.who}` : 'no place'}; ${reached} of ${way.length - 1} points of the way`);
        if (!saw) bad.push(`${how}: he never has all four and the lock in view`);
        else if (first && first.t <= saw.t) bad.push(`${how}: the ${first.who} at ${first.at}, ${first.t} s; he sees them at ${saw.at}, ${saw.t} s`);
        // (a walk that got stuck proves nothing)
        if (!first && reached < way.length - 1) bad.push(`${how}: stuck at (${r1(r.player.pos.x)}, ${r1(r.player.pos.z)})`);
      }
      expect(bad).toEqual([]);
    }, T);

    it('the way back, 20 of 20: all four awake, he sprints to the shrine from anywhere on the floor; nobody is drawn there, and nothing of theirs hurts him there', () => {
      const F = G.floor, bad: string[] = [], runs: number[] = [];
      const near = new Map<number, number>(IDS.map((id) => [id, Infinity])), onTheWay = new Map<number, number>();
      for (let n = 0; n < 20; n++) {
        const from = { x: F.x0 + 1 + ((F.x1 - F.x0 - 2) * (n % 5)) / 4, z: F.z0 + 0.8 + ((F.z1 - F.z0 - 1.6) * Math.floor(n / 5)) / 3 }, what = `from (${r1(from.x)}, ${r1(from.z)})`;
        const r = start(on, from.x, from.z);
        r.wait(0.5);
        r.wake();
        r.wait(1);
        if (!r.living().every((a) => a.awareness() === 'alert')) bad.push(`${what}: not all four awake`);
        const t0 = r.sim.time, way = [...[...G.comesIn].reverse().map(([x, z]) => ({ x, z })), shrine];
        let i = 0;
        while (flat(r.player.pos, shrine) > SHRINE_RADIUS && r.sim.time - t0 < 25) {
          if (i < way.length - 1 && flat(r.player.pos, { ...way[i], y: 0 }) < 2) i++;
          r.runTo(way[i], true);
        }
        if (flat(r.player.pos, shrine) > SHRINE_RADIUS) { bad.push(`${what}: he did not reach the shrine`); continue; }
        runs.push(r.sim.time - t0);
        for (const [id, k] of r.struck) onTheWay.set(id, (onTheWay.get(id) ?? 0) + k);
        r.struck.clear();
        const nearest = new Map<number, number>(IDS.map((id) => [id, Infinity]));
        // (from half a second after he is there: a blow already in the air may still land)
        r.wait(0.5);
        r.struck.clear();
        r.wait(n ? 8 : 20, () => { for (const a of r.living()) nearest.set(a.id, Math.min(nearest.get(a.id)!, flat(a.pos, shrine))); return false; }, () => yawOf({ x: 24 - r.player.pos.x, y: 0, z: 712 - r.player.pos.z }));
        for (const id of IDS) {
          near.set(id, Math.min(near.get(id)!, nearest.get(id)!));
          if (nearest.get(id)! < G.shrine.quiet) bad.push(`${what}: ${NAME.get(id)} came within ${r1(nearest.get(id)!)} m of the shrine`);
          if (r.struck.get(id)) bad.push(`${what}: ${NAME.get(id)} struck him at the shrine ${r.struck.get(id)} times`);
        }
      }
      console.log(`GATEKEEPERS seed ${seed} way back: ${runs.length} of 20 at the shrine in ${r1(Math.min(...runs))} to ${r1(Math.max(...runs))} s; hits on the way, all 20: ${named(onTheWay)}; nearest to the shrine: ${IDS.map((id) => `${NAME.get(id)} ${r1(near.get(id)!)} m`).join(', ')}`);
      expect(bad).toEqual([]);
    }, T);

    it('the south edge of the sunlit floor, 60 s on three places with all four awake: who strikes him there', () => {
      const log: string[] = [], safe: number[] = [];
      for (const x of [16, 22, 28]) {
        const r = start(on, x, G.floor.z0);
        r.wait(0.5);
        r.wake();
        const ronin = r.four().find(isWanderer)!;
        let by = 0, n = 0;
        r.wait(60, () => { n++; if (ronin.debug().waiting) by++; return false; }, () => {
          const q = r.living();
          return yawOf({ x: q.reduce((m, a) => m + a.pos.x, 0) / q.length - r.player.pos.x, y: 0, z: q.reduce((m, a) => m + a.pos.z, 0) / q.length - r.player.pos.z });
        });
        log.push(`x ${x}: attacks begun ${named(r.began)}; hits on him ${named(r.struck)}; the ronin stood by ${((100 * by) / n).toFixed(0)} % of the time; he ended ${r1(flat(r.player.pos, { x, y: 0, z: G.floor.z0 }))} m off`);
        if (![...r.began.values(), ...r.struck.values()].some((v) => v > 0)) safe.push(x);
      }
      console.log(`GATEKEEPERS seed ${seed} south edge: ${log.join(' | ')}`);
      expect(safe, 'places where none of the four attacks him').toEqual([]);
    }, T);
  });
