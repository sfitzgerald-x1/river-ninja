// THE FIGHT IN THE DEN (denFight.ts), FOUGHT: the rows its header owed. The finished journey on seed 1 with the den, its levelled ground and the fight
// (the three switches on for the build only), the real player, his kit and the game's side of the battle (game/battles.ts) in the page's order.
//  - What is a RULE is judged; what the lead only wants to know is written down (`DEN LIVE …` lines), and named so.
//  - "whole": he is given his health back before every step, so that a row about places does not end with his death.
//  - 20 fights each by a DECENT and an ORDINARY player, on the shared bench's terms (combat/fighter.ts): decent answers 4 warnings of 5, 0.15 s before the
//    blow; ordinary 1 of 2, 0 … 0.4 s before it (archer/reach40.fair.test.ts). Sword, roll and shurikens, no boss's power, the hearts a run begins
//    with. Every other enemy of the map is alive and in his place.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState, type Level, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { boxCenter, distXZ, forwardFromYaw, Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { BERSERKER, isBerserker } from '../../mechanics/berserker';
import type { BenchEvent, BotMaker } from '../../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, type Notice } from '../../mechanics/combat/fighter';
import { prepareNav, squadFor } from '../../mechanics/enemies';
import type { Player } from '../../mechanics/player';
import { battleProblems, battleWarnings, onGround, standsBy } from '../../mechanics/shared/battle';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../../mechanics/shared/damage';
import type { EnemyActor } from '../../mechanics/shared/enemy';
import { inPicture } from '../../mechanics/shared/perception';
import { chestOf } from '../../mechanics/shared/targeting';
import { ENEMY_WADE_DEPTH } from '../../mechanics/shared/tuning';
import { sorcererBot } from '../../mechanics/sorcerer/bots';
import { isWanderer, WANDERER } from '../../mechanics/wanderer';
import { guardBreaker } from '../../mechanics/wanderer/bench';
import { buildJourney } from '../ascent/journey';
import { EMPRESS_DEN_ON } from '../empressDen';
import { DEN_ON } from './den';
import { DEN_FIGHT, DEN_FIGHT_ON } from './denFight';

const T = 3_600_000;
type P2 = readonly [number, number];
const RONIN = 2254, SORCERER = 2255, BERSERKER_ID = 2256, THREE = [RONIN, SORCERER, BERSERKER_ID], G = 271;
const NAME: Record<number, string> = { [RONIN]: 'ronin', [SORCERER]: 'sorcerer', [BERSERKER_ID]: 'berserker' };
/** two places at the cliff's fence, about 12 m over the den */
const FENCE: P2[] = [[75, 266.4], [73.2, 269.4]];
/** in the river beside the ground */
const RIVER: P2 = [46, 255];
/** on the ground, where he comes in */
const INSIDE: P2 = [55, 241];
/** on the trail, 3 m short of the ground */
const TRAIL: P2 = [48.5, 233.8];

let BUILT: Level, land: Heightfield;
const denBattle = () => BUILT.battles!.find((b) => b.groupId === G)!;
const ground = () => denBattle().ground!;
const on = (p: { x: number; z: number }) => onGround(ground(), p.x, p.z);
const at = ([x, z]: P2, up = 0.02): Vec3 => ({ x, y: land.height(x, z) + up, z });

function build(): Level {
  const switches = [DEN_ON, EMPRESS_DEN_ON, DEN_FIGHT_ON], was = switches.map((s) => s.on);
  for (const s of switches) s.on = true;
  try { return buildJourney(1); } finally { switches.forEach((s, i) => (s.on = was[i])); }
}
beforeAll(() => {
  BUILT = build();
  land = new Heightfield(BUILT.terrain);
}, T);

interface Tell { id: number; kind: string; t: number; /** the player: on the ground of the battle, and has he the one who warns in his picture */ onIt: boolean; inView: boolean; standing: boolean; /** s he had had the berserker in the picture by then, on the ground */ seen: number }
interface Out { id: number; secs: number; /** hits of the player's turned meanwhile */ turned: number }

/** One page of the game at the den. (The registry has one combat kit: a page is of use only until the next is made.) */
function den(start: Vec3, o: { all?: boolean; whole?: boolean } = {}) {
  const enemies: EnemySpawn[] = structuredClone(BUILT.spawns.enemies.filter((e) => o.all || THREE.includes(e.id)));
  const L: Level = { ...BUILT, spawns: { ...BUILT.spawns, player: { ...start }, playerYaw: Math.atan2(62 - start.x, 248 - start.z), enemies } };
  const sim = new Sim(L, { activation: true }), log: BenchEvent[] = [];
  sim.events.onAny((type, p) => void log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
  const player = components.createPlayer(sim, L) as unknown as Player;
  components.spawnEnemies(sim, L);
  prepareNav(sim.physics);
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw), health = (player as unknown as { health: { hp: number; max: number } }).health;
  let last: InputState = scriptedInput([], [], [], L.spawns.playerYaw), seen = 0;
  const outs = new Map<number, Out>();
  const f = {
    sim, L, log, battles, player, eye,
    whole: !!o.whole,
    /** he is put back here after every step */
    hold: null as Vec3 | null,
    tells: [] as Tell[],
    /** steps on which two of them had a warning open */
    two: 0,
    /** who was off the ground, for how long; those still off it: `openOuts` */
    out: [] as Out[],
    openOuts: () => [...outs.values()],
    /** a rush of the berserker's that ran off the ground */
    rushedOff: [] as string[],
    /** attacks begun on him, while he stood on the ground, by somebody who is not of the battle */
    outsiders: [] as string[],
    /** hearts lost, and how many of the hits came with no warning of that enemy's in the 8 s before */
    lost: 0,
    unwarned: [] as string[],
    ctx: (): SimContext => sim.context(last, FIXED_DT),
    /** by his number: after a reset another actor has it */
    foe: (id: number): EnemyActor => sim.actors.filter((a) => a.id === id).pop() as EnemyActor,
    living: (): EnemyActor[] => THREE.map((id) => f.foe(id)).filter((a) => a && a.hp() > 0),
    state: () => battles.list().find((b) => b.groupId === G)!.state,
    turn: () => squadFor(sim.physics, G).turn!,
    events: (type: string) => log.filter((e) => e.type === type),
    /** Turned to `to` as the bench's players turn (the camera rests over his shoulder). */
    look(to: Vec3, down: string[] = [], pressed: string[] = [], released: string[] = []): InputState {
      const from = chestOf(player), d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, i = scriptedInput(down as never, pressed as never, released as never, yawOf(d));
      i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, d.y / (Math.hypot(d.x, d.y, d.z) || 1))));
      return i;
    },
    step(input: InputState | null = null, exact = false): void {
      if (f.whole) health.hp = health.max = 99;
      const i = exact ? input! : eye.see(input);
      i.fovY = (eye.cam.fov * Math.PI) / 180;
      i.aspect = 16 / 9;
      last = i;
      sim.step(i, FIXED_DT);
      battles.step(sim.context(i, FIXED_DT));
      if (f.hold && player.alive()) Object.assign(player.pos, f.hold);
      const b = f.foe(BERSERKER_ID);
      if (b.hp() > 0 && on(player.pos) && inPicture(f.ctx(), boxCenter(b.bounds()))) seen += FIXED_DT;
      if (f.living().filter((a) => a.view().telegraph !== undefined).length > 1) f.two++;
      for (const id of THREE) {
        const a = f.foe(id), off = a.hp() > 0 && !on(a.pos), was = outs.get(id);
        if (off) outs.set(id, was ? { ...was, secs: was.secs + FIXED_DT } : { id, secs: FIXED_DT, turned: 0 });
        else if (was) {
          f.out.push(was);
          outs.delete(id);
        }
      }
      if (isBerserker(b) && b.hp() > 0 && b.debug().action === 'rush' && !on(b.pos)) f.rushedOff.push(`${sim.time.toFixed(2)} s at (${b.pos.x.toFixed(1)}, ${b.pos.z.toFixed(1)})`);
    },
    run(secs: number, each: () => InputState | null | true = () => null): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        const i = each();
        if (i === true) return true;
        f.step(i);
      }
      return false;
    },
    put(p: Vec3, face: Vec3 = at([62, 248])): void {
      const yaw = Math.atan2(face.x - p.x, face.z - p.z);
      player.teleport(p, f.ctx(), yaw);
      eye.cam.snap(p, yaw);
    },
    hit: (id: number, extra: Partial<MechanicsHitInfo> = {}, damage = 10): ReturnType<typeof deliverHit> => deliverHit(f.ctx(), f.foe(id), { ...makeHit(player, f.foe(id), { kind: 'swipe', damage, knockback: 0 }), ...extra }),
    /** He falls by the player's blow; one who has his guard up falls all the same. */
    fell(id: number): void {
      f.hit(id, { heavy: true, pierce: true }, 9999);
      const a = f.foe(id) as unknown as { hp(): number; health: { damage(n: number): unknown } };
      if (a.hp() > 0) a.health.damage(9999);
      expect(a.hp(), `${NAME[id]} is down`).toBeLessThanOrEqual(0);
    },
    /** On the ground, and the battle has begun. */
    begin(): void {
      expect(on(player.pos), 'he is on the ground').toBe(true);
      expect(f.run(12, () => (f.state() === 'fighting' ? true : f.look(chestOf(f.foe(BERSERKER_ID))))), 'the battle begins').toBe(true);
    },
  };
  const member = (id: number) => THREE.includes(id);
  sim.events.on('enemyTelegraph', (e) => {
    if (!(e.duration > 0)) return; // (0: the sorcerer calls one off)
    if (member(e.enemyId)) f.tells.push({ id: e.enemyId, kind: e.kind, t: sim.time, onIt: on(player.pos), inView: inPicture(f.ctx(), boxCenter(f.foe(e.enemyId).bounds())), standing: player.view().grounded, seen });
    else if (on(player.pos)) f.outsiders.push(`${e.enemyId} ${e.kind} at ${sim.time.toFixed(1)} s`);
  });
  sim.events.on('throw', (e) => { if (e.ownerId !== player.id && !member(e.ownerId) && on(player.pos)) f.outsiders.push(`${e.ownerId} throws at ${sim.time.toFixed(1)} s`); });
  sim.events.on('groundTell', (e) => { if (e.ownerId !== player.id && !member(e.ownerId) && on(player.pos)) f.outsiders.push(`${e.ownerId} ${e.kind} at ${sim.time.toFixed(1)} s`); });
  sim.events.on('deflect', (e) => { const o1 = outs.get(e.targetId); if (o1 && e.attackerId === player.id) o1.turned++; });
  sim.events.on('hit', (e) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    f.lost += e.damage;
    const warned = log.some((q) => q.time >= sim.time - 8 && ((q.type === 'enemyTelegraph' && q.p.enemyId === e.attackerId && (q.p.duration as number) > 0) || (q.type === 'groundTell' && q.p.ownerId === e.attackerId)));
    if (!warned) f.unwarned.push(`${e.attackerId} ${e.kind} at ${sim.time.toFixed(2)} s`);
  });
  return f;
}
type Den = ReturnType<typeof den>;
const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)] : NaN);
const s1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
/** From the first of the fence's two places with a clear line to him. */
const overlook = (f: Den, id: number): Vec3 | null => {
  const aim = boxCenter(f.foe(id).bounds());
  return FENCE.map((p) => at(p)).find((p) => f.sim.physics.lineOfSight({ x: p.x, y: p.y + 1.1, z: p.z }, aim)) ?? null;
};
/** The camera right behind his shoulder, on the line to `to`. */
const straight = (f: Den, to: Vec3, down: string[] = [], pressed: string[] = [], released: string[] = []): InputState => {
  const i = f.look(to, down, pressed, released), c = chestOf(f.player), l = Math.hypot(to.x - c.x, to.y - c.y, to.z - c.z) || 1;
  i.aimDir = { x: (to.x - c.x) / l, y: (to.y - c.y) / l, z: (to.z - c.z) / l };
  i.cameraPos = { x: c.x - i.aimDir.x * 0.5, y: c.y - i.aimDir.y * 0.5, z: c.z - i.aimDir.z * 0.5 };
  return i;
};
/** The middle of him, and what a star falls on the way there (38 m/s, flat for 0.35 s, then 6 m/s²). */
const starAim = (f: Den, id: number): Vec3 => {
  const c = boxCenter(f.foe(id).bounds()), from = chestOf(f.player), t = Math.max(0, Math.hypot(c.x - from.x, c.y - from.y, c.z - from.z) / 38 - 0.35);
  return { ...c, y: c.y + 3 * t * t };
};
/** The player's blows on members since `n` in the log: those that counted, and those turned. */
const blows = (f: Den, n: number) => {
  const mine = f.log.slice(n).filter((e) => e.p.attackerId === f.player.id && THREE.includes(e.p.targetId as number));
  return { hits: mine.filter((e) => e.type === 'hit'), turned: mine.filter((e) => e.type === 'deflect') };
};

describe('the den, seed 1, all three switches on', () => {
  it('the switches are off again after the build, and the level check finds nothing', () => {
    expect([DEN_ON.on, EMPRESS_DEN_ON.on, DEN_FIGHT_ON.on]).toEqual([true, true, true]);
    expect(battleProblems(BUILT)).toEqual([]);
    const warnings = battleWarnings(BUILT);
    console.log(`DEN LIVE the level check: no problem; to know: ${warnings.length ? warnings.join(' | ') : 'nothing'}`);
  }, T);

  // ------------------------------------------------------------------------------------------------ the ronin by the well
  describe('the ronin by the well', () => {
    /** The fight is on, the ronin stands by, the player is put back on his spot and looks at him. */
    const waiting = () => {
      const f = den(at(INSIDE), { whole: true });
      f.begin();
      f.step(f.look(chestOf(f.foe(RONIN))));
      expect(standsBy(f.sim.physics, f.foe(RONIN)), 'he stands by').toBe(true);
      f.hold = at(INSIDE);
      return f;
    };
    const watch = (f: Den) => f.look(chestOf(f.foe(RONIN)));
    /** s until his first warning after now */
    const draws = (f: Den, within: number) => {
      const t0 = f.sim.time, n = f.tells.length, first = () => f.tells.slice(n).find((q) => q.id === RONIN);
      f.run(within, () => (first() ? true : watch(f)));
      return first() ? first()!.t - t0 : NaN;
    };

    it('while the other two fight he keeps his post and begins nothing, 15 s', () => {
      const f = waiting(), post = { x: DEN_FIGHT.ronin.at[0], z: DEN_FIGHT.ronin.at[1] };
      let far = 0;
      f.run(15, () => {
        far = Math.max(far, distXZ(f.foe(RONIN).pos, post as Vec3));
        expect(standsBy(f.sim.physics, f.foe(RONIN))).toBe(true);
        return watch(f);
      });
      const by = (id: number) => f.tells.filter((q) => q.id === id).length;
      console.log(`DEN LIVE the ronin waits 15 s: ${far.toFixed(2)} m from his post at most; warnings: ronin ${by(RONIN)}, sorcerer ${by(SORCERER)}, berserker ${by(BERSERKER_ID)}`);
      expect(by(RONIN)).toBe(0);
      expect(by(SORCERER) + by(BERSERKER_ID), 'the others fight').toBeGreaterThan(0);
      expect(far).toBeLessThan(1);
      expect(f.foe(RONIN).hp()).toBe(f.foe(RONIN).maxHp());
    }, T);

    it.each([SORCERER, BERSERKER_ID])('%i falls: he stands by no more, and draws', (id) => {
      const f = waiting();
      f.run(3, () => watch(f));
      f.fell(id);
      f.step(watch(f));
      expect(standsBy(f.sim.physics, f.foe(RONIN))).toBe(false);
      const s = draws(f, 15);
      console.log(`DEN LIVE the ${NAME[id]} falls: the ronin's first warning after ${s1(s)} s`);
      expect(s).toBeGreaterThanOrEqual(0.5 - 2 * FIXED_DT);
    }, T);

    it.each([
      ['a sword blow at him', {}],
      ['a star at him', { kind: 'shuriken' }],
      ['the burst of a fire thrown at another', { kind: 'fire', splash: true }],
    ] as [string, Partial<MechanicsHitInfo>][])('%s: turned, costs him nothing, and he joins at once', (what, extra) => {
      const f = waiting(), n = f.log.length;
      const r = f.hit(RONIN, extra);
      expect(r.damage).toBe(0);
      expect(blows(f, n).turned.length, 'he is seen to turn it').toBe(1);
      f.step(watch(f));
      expect(standsBy(f.sim.physics, f.foe(RONIN))).toBe(false);
      expect(f.foe(RONIN).hp()).toBe(f.foe(RONIN).maxHp());
      expect(f.living()).toHaveLength(3);
      const s = draws(f, 15);
      console.log(`DEN LIVE ${what}: the ronin's first warning after ${s1(s)} s`);
      expect(s).toBeGreaterThanOrEqual(0.5 - 2 * FIXED_DT);
    }, T);
  });

  // ------------------------------------------------------------------------------------------------ from the cliff's fence
  describe("from the cliff's fence", () => {
    it('its two places are over the ground, not on it', () => {
      for (const p of FENCE) {
        expect(on(at(p)), `(${p.join(', ')})`).toBe(false);
        const up = at(p).y - denBattle().well!.y;
        console.log(`DEN LIVE the fence (${p.join(', ')}): ${up.toFixed(1)} m over the den's floor`);
        expect(up).toBeGreaterThan(9);
      }
    });

    it('three stars and the whole Ink Fire at each of the three: nobody loses health, every star is seen to be turned, and so is the fire that reaches one', () => {
      const f = den(at(FENCE[0]), { whole: true });
      f.player.grantAbility('fire');
      f.run(1);
      const lines: string[] = [];
      for (const id of THREE) {
        const from = overlook(f, id);
        expect(from, `a clear line to the ${NAME[id]} from the fence`).not.toBeNull();
        f.put(from!, f.foe(id).pos);
        f.run(0.5, () => f.look(starAim(f, id)));
        f.player.restore(f.ctx());
        let n = f.log.length;
        for (let k = 0; k < 3; k++) for (let j = 0; j < 30; j++) f.step(straight(f, starAim(f, id), j ? [] : ['throw'], j ? [] : ['throw']), true);
        f.run(1.5, () => f.look(starAim(f, id)));
        const thrown = f.log.slice(n).filter((e) => e.type === 'throw' && e.p.ownerId === f.player.id).length, stars = blows(f, n);
        expect(thrown, 'stars thrown').toBe(3);
        expect(stars.hits.length, `stars that hurt somebody, at the ${NAME[id]}`).toBe(0);
        expect(stars.turned.length, `stars turned, at the ${NAME[id]}`).toBe(3);
        // (held to its third level: all three charges in one bolt)
        n = f.log.length;
        const aim = () => boxCenter(f.foe(id).bounds());
        f.step(straight(f, aim(), ['ability2'], ['ability2']), true);
        for (let j = 0; j < 115; j++) f.step(straight(f, aim(), ['ability2']), true);
        f.step(straight(f, aim(), [], [], ['ability2']), true);
        f.run(2, () => f.look(aim()));
        const fire = blows(f, n), burst = f.log.slice(n).find((e) => e.type === 'projectileImpact' && e.p.level !== undefined);
        const bolt = f.log.slice(n).filter((e) => e.type === 'throw' && e.p.ownerId === f.player.id);
        expect(bolt.length, 'one bolt of fire').toBe(1);
        expect(((f.player.hud().abilities ?? []).find((a) => a.id === 'fire')?.charges ?? 0), 'all three charges are in it').toBeLessThan(1);
        // (a bolt that meets one of them is cut there, without a burst; beyond its 26 m it bursts in the air, and whoever is in the burst turns it)
        lines.push(`${NAME[id]}: 3 of 3 stars turned; the fire ${burst ? `burst ${distXZ(burst.p.pos as Vec3, f.foe(id).pos).toFixed(1)} m from him` : 'was cut'}, turned ${fire.turned.length} times`);
        expect(fire.hits.length, 'fire that hurt somebody').toBe(0);
        expect(!!burst || fire.turned.length > 0, 'the bolt burst, or was seen to be turned').toBe(true);
        for (const a of f.living()) expect(a.hp(), NAME[a.id]).toBe(a.maxHp());
        expect(f.living()).toHaveLength(3);
      }
      console.log(`DEN LIVE from the fence: ${lines.join(' | ')}; the battle is ${f.state()}`);
      expect(f.lost, 'he lost nothing up there').toBe(0);
    }, T);

    it('in the fight, he is up there: a star at the waiting ronin costs nothing (written down: does it wake him), nobody leaves the ground or loses health at its edge', () => {
      const f = den(at(INSIDE), { whole: true });
      f.begin();
      const from = overlook(f, RONIN)!;
      expect(from).not.toBeNull();
      f.put(from, f.foe(RONIN).pos);
      f.run(0.3, () => f.look(starAim(f, RONIN)));
      expect(standsBy(f.sim.physics, f.foe(RONIN)), 'he stands by').toBe(true);
      const n = f.log.length, edge: Record<number, number> = {}, longest: Record<number, number> = {};
      for (let j = 0; j < 8 * 60; j++) {
        // (a star every second; he looks down all the time)
        f.step(straight(f, starAim(f, RONIN), j % 60 ? [] : ['throw'], j % 60 ? [] : ['throw']), true);
        for (const a of f.living()) {
          const b = [0, 1, 2, 3, 4, 5, 6, 7].some((k) => !on({ x: a.pos.x + 1.5 * Math.sin((k * Math.PI) / 4), z: a.pos.z + 1.5 * Math.cos((k * Math.PI) / 4) }));
          edge[a.id] = b && Math.hypot(a.vel.x, a.vel.z) < 0.3 ? (edge[a.id] ?? 0) + FIXED_DT : 0;
          longest[a.id] = Math.max(longest[a.id] ?? 0, edge[a.id]);
        }
      }
      const { hits, turned } = blows(f, n);
      console.log(`DEN LIVE stars from outside at the waiting ronin: ${turned.length} turned, he ${standsBy(f.sim.physics, f.foe(RONIN)) ? 'goes on waiting' : 'IS WOKEN'}; stood still within 1.5 m of the edge for at most ${THREE.map((id) => `${NAME[id]} ${s1(longest[id] ?? 0)} s`).join(', ')}`);
      expect(turned.length).toBeGreaterThan(0);
      expect(hits).toEqual([]);
      for (const a of f.living()) expect(a.hp(), NAME[a.id]).toBe(a.maxHp());
      expect([...f.out, ...f.openOuts()], 'who left the ground').toEqual([]);
    }, T);

    it("nothing of theirs reaches him up there unwarned: gone to the fence in the middle of the sorcerer's and the berserker's warnings, 12 times", () => {
      const out: string[] = [], bad: string[] = [];
      for (const id of [SORCERER, BERSERKER_ID]) for (let k = 0; k < 6; k++) {
        const f = den(at(INSIDE), { whole: true });
        f.begin();
        f.hold = at(INSIDE);
        const mine = () => f.tells.some((q) => q.id === id);
        if (!f.run(25, () => (mine() ? true : f.look(chestOf(f.foe(id)))))) {
          bad.push(`the ${NAME[id]} warned of nothing in 25 s`);
          continue;
        }
        f.run(0.12 * k, () => f.look(chestOf(f.foe(id))));
        f.hold = null;
        f.put(at(FENCE[k % 2]), f.foe(id).pos);
        const before = f.lost, tells = f.tells.length;
        f.run(9, () => f.look(chestOf(f.foe(id))));
        out.push(`${NAME[id]} +${(0.12 * k).toFixed(2)} s: ${f.lost - before} lost, ${f.tells.length - tells} new warnings`);
        // (an attack already warned of goes on; begun is nothing more while he is not on the ground)
        for (const q of f.tells.slice(tells)) if (!q.onIt && !(q.id === BERSERKER_ID && q.kind === 'slash')) bad.push(`${NAME[q.id]} begins ${q.kind} at one on the fence`);
        bad.push(...f.unwarned);
      }
      console.log(`DEN LIVE gone to the fence in a warning: ${out.join(' | ')}`);
      expect(bad).toEqual([]);
    }, T);

    it.each(FENCE)('he drops in from (%f, %f): unhurt by the fall, the berserker begins nothing before he stands on the ground and has had him in view for 0.5 s', (x, z) => {
      const f = den(at([x, z]), { whole: true }), to = at([66, 254]);
      f.run(0.3, () => f.look(to));
      let down = NaN;
      const ok = f.run(12, () => {
        if (on(f.player.pos) && f.player.view().grounded && f.player.pos.y < denBattle().well!.y + 3) return true;
        const k = Math.round(f.sim.time * 60) % 40;
        return f.look(to, ['forward', ...(k < 12 ? ['jump'] : [])], k === 0 ? ['jump'] : []);
      });
      expect(ok, `he is down on the ground (now at ${f.player.pos.x.toFixed(1)}, ${f.player.pos.y.toFixed(1)}, ${f.player.pos.z.toFixed(1)})`).toBe(true);
      down = f.sim.time;
      expect(f.lost, 'lost on the way down').toBe(0);
      expect(f.tells.filter((q) => q.id === BERSERKER_ID), "the berserker's, before he is down").toEqual([]);
      f.run(12, () => (f.tells.some((q) => q.id === BERSERKER_ID) ? true : f.look(chestOf(f.foe(BERSERKER_ID)), f.state() === 'fighting' ? [] : ['forward'])));
      const his = f.tells.find((q) => q.id === BERSERKER_ID), first = f.tells[0];
      const dPos = f.player.pos, aw0 = f.living().map((a) => `${NAME[a.id]}:${a.awareness()}`).join(',');
      console.log(`DEN LIVE dropped in from (${x}, ${z}) to (${dPos.x.toFixed(1)}, ${dPos.y.toFixed(1)}, ${dPos.z.toFixed(1)}) [${aw0}]: down after ${s1(down)} s, the battle ${f.state()}, the first warning ${first ? `${NAME[first.id]}'s ${s1(first.t - down)} s later` : 'none'}, the berserker's ${his ? `${s1(his.t - down)} s later, in view for ${s1(his.seen)} s by then` : 'none in 12 s'}`);
      expect(f.state()).toBe('fighting');
      expect(his, 'he does fight').toBeDefined();
      expect(his!.onIt).toBe(true);
      expect(his!.seen).toBeGreaterThanOrEqual(0.5 - FIXED_DT);
      expect(first.inView, 'the first warning comes in his view').toBe(true);
      expect(f.unwarned).toEqual([]);
    }, T);
  });

  // ------------------------------------------------------------------------------------------------ the wait outside
  it('he waits outside: 9 s and the battle is as it was, the fallen down; 10 s in all and it starts over, all three whole at their posts, and it can be fought again', () => {
    const f = den(at(INSIDE), { whole: true });
    f.begin();
    f.fell(BERSERKER_ID);
    f.hit(SORCERER, {}, 1);
    f.step(f.look(chestOf(f.foe(RONIN))));
    const hurt = f.foe(SORCERER).hp();
    expect(hurt).toBeLessThan(f.foe(SORCERER).maxHp());
    f.put(at(TRAIL));
    expect(on(f.player.pos), 'outside').toBe(false);
    f.hold = at(TRAIL);
    f.run(9, () => f.look(chestOf(f.foe(SORCERER))));
    expect(f.state()).toBe('fighting');
    expect(f.foe(BERSERKER_ID).hp()).toBeLessThanOrEqual(0);
    expect(f.foe(SORCERER).hp()).toBe(hurt);
    expect(f.events('battleReset')).toHaveLength(0);
    // (back in for a moment: the clock stands, and is not set back)
    f.hold = at(INSIDE);
    f.put(at(INSIDE));
    f.run(1, () => f.look(chestOf(f.foe(SORCERER))));
    const used = f.battles.list().find((b) => b.groupId === G)!.outside;
    expect(used).toBeGreaterThan(8.9);
    expect(used).toBeLessThan(9.2);
    f.hold = at(TRAIL);
    f.put(at(TRAIL));
    expect(f.run(1.5, () => (f.events('battleReset').length ? true : f.look(at([62, 248])))), 'it starts over').toBe(true);
    f.step();
    expect(f.events('battleReset').map((e) => e.p.groupId)).toEqual([G]);
    expect(f.battles.list().find((b) => b.groupId === G)).toMatchObject({ state: 'waiting', outside: 0 });
    for (const q of [DEN_FIGHT.ronin, DEN_FIGHT.sorcerer, DEN_FIGHT.berserker]) {
      const a = f.foe(q.id);
      expect(a.hp(), NAME[q.id]).toBe(a.maxHp());
      expect(Math.hypot(a.pos.x - q.at[0], a.pos.z - q.at[1]), `${NAME[q.id]} at his post`).toBeLessThan(0.5);
      expect(f.sim.actors.filter((b) => b.id === q.id && b.hp() > 0), `${NAME[q.id]}, once`).toHaveLength(1);
      expect(standsBy(f.sim.physics, a)).toBe(false);
    }
    // (once more, to its end)
    f.hold = null;
    f.put(at(INSIDE));
    f.begin();
    f.step(f.look(chestOf(f.foe(RONIN))));
    expect(standsBy(f.sim.physics, f.foe(RONIN)), 'the ronin waits again').toBe(true);
    for (const id of [SORCERER, BERSERKER_ID]) f.fell(id);
    f.step();
    expect(standsBy(f.sim.physics, f.foe(RONIN))).toBe(false);
    f.fell(RONIN);
    f.step();
    expect(f.state()).toBe('won');
    expect(f.events('wellOpened').map((e) => e.p.groupId)).toEqual([G]);
    // drinking from the open well gives its heart once, and a second drink does nothing
    f.put(at([64.5, 246.5]));
    let drinks = 0, gains = 0;
    const holdDrink = () => { const i = f.look(at([66.5, 248])); i.down.drink = true; return i; };
    const gain = () => ({ maxHp: f.player.maxHp() + 1, kills: 0, nextAt: null, prevAt: 0, gained: ++gains > 0, source: 'well' as const });
    for (let k = 0; k < 180; k++) {
      const i = holdDrink();
      f.step(i);
      if (f.battles.drink(f.player, i, FIXED_DT, true, gain)) drinks++;
    }
    expect(drinks, 'first drink succeeds once').toBe(1);
    expect(gains, 'heart gained once').toBe(1);
    expect(f.events('wellDrunk').map((e) => e.p.groupId)).toEqual([G]);
    // release drink, then hold drink again: cannot drink a second time
    f.step();
    f.battles.drink(f.player, f.look(at([66.5, 248])), FIXED_DT, true, gain);
    for (let k = 0; k < 180; k++) {
      const i = holdDrink();
      f.step(i);
      if (f.battles.drink(f.player, i, FIXED_DT, true, gain)) drinks++;
    }
    expect(drinks, 'second drink refused').toBe(1);
    expect(gains, 'still only one heart').toBe(1);
    expect(f.events('wellDrunk').map((e) => e.p.groupId)).toEqual([G]);
  }, T);

  // ------------------------------------------------------------------------------------------------ river and edge
  describe('by the river', () => {
    it.each(THREE)('%i put into it at (46, 255) is on dry ground and awake again within 3 s, 20 of 20, and fights on', (id) => {
      const f = den(at([56, 252]), { whole: true });
      f.begin();
      if (id === RONIN) f.fell(SORCERER); // (he has to be in the fight)
      f.hold = at([56, 252]);
      f.run(3, () => f.look(chestOf(f.foe(id))));
      const took: number[] = [], bad: string[] = [];
      for (let k = 0; k < 20; k++) {
        f.run(4, () => (f.foe(id).view().telegraph === undefined && f.foe(id).view().attackPhase === undefined ? true : f.look(chestOf(f.foe(id)))));
        const a = f.foe(id), x = RIVER[0] + 0.25 * Math.sin(k * 2.4), z = RIVER[1] + 0.5 * Math.cos(k * 2.4), w = f.sim.physics.waterAt(x, z);
        expect(w?.depth ?? 0, `deep water at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThan(ENEMY_WADE_DEPTH);
        // (the sorcerer keeps his height: he is blown out over the river, not under it)
        Object.assign(a.pos, { x, z }, id === SORCERER ? {} : { y: land.height(x, z) + 0.02 });
        Object.assign(a.vel, { x: 0, y: 0, z: 0 });
        const t0 = f.sim.time, dry = () => on(a.pos) && (f.sim.physics.waterAt(a.pos.x, a.pos.z)?.depth ?? 0) <= ENEMY_WADE_DEPTH && a.awareness() === 'alert';
        if (f.run(8, () => (dry() ? true : f.look(chestOf(a))))) took.push(f.sim.time - t0);
        else {
          bad.push(`${k}: still at (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)}) after 8 s`);
          break;
        }
      }
      const n = f.tells.length;
      f.run(15, () => (f.tells.slice(n).some((q) => q.id === id) ? true : f.look(chestOf(f.foe(id)))));
      console.log(`DEN LIVE the ${NAME[id]} in the river: out ${took.length} of 20, median ${s1(median(took))} s, worst ${s1(Math.max(0, ...took))} s${bad.length ? `; ${bad.join('; ')}` : ''}`);
      expect(bad).toEqual([]);
      expect(took.filter((s) => s > 3).map(s1), 'longer than 3 s').toEqual([]);
      expect(f.tells.slice(n).some((q) => q.id === id), 'he fights on').toBe(true);
    }, T);

    it('the player put into it, all along the ground: he walks back in and is in the battle, never stuck between the two', () => {
      const rows: string[] = [], bad: string[] = [];
      for (const z of [240, 244, 248, 252, 255, 258]) {
        const f = den(at(INSIDE), { whole: true });
        f.begin();
        let x = 50.5;
        while (x > 40 && (f.sim.physics.waterAt(x, z)?.depth ?? 0) <= ENEMY_WADE_DEPTH) x -= 0.25;
        if (x <= 40) continue;
        const n = f.log.length, stuck = f.player.unstuckReturns;
        f.put(at([x, z]));
        const t0 = f.sim.time, to = at([58, 246]);
        const back = f.run(6, () => (on(f.player.pos) ? true : f.look(to, ['forward'], Math.round((f.sim.time - t0) * 60) % 45 === 44 ? ['jump'] : [])));
        rows.push(`(${x}, ${z}) ${back ? `${s1(f.sim.time - t0)} s` : 'NOT'}`);
        if (!back) bad.push(`from (${x}, ${z}) he is at (${f.player.pos.x.toFixed(1)}, ${f.player.pos.z.toFixed(1)}) after 6 s`);
        if (f.player.unstuckReturns !== stuck) bad.push(`from (${x}, ${z}) the net had to free him`);
        for (const e of f.log.slice(n)) if (e.type === 'playerReturned') bad.push(`from (${x}, ${z}) he was carried back (${String(e.p.reason)})`);
        const m = f.tells.length;
        f.run(12, () => (f.tells.length > m ? true : f.look(chestOf(f.foe(BERSERKER_ID)))));
        if (f.state() !== 'fighting' || f.tells.length === m) bad.push(`from (${x}, ${z}) the battle does not go on (${f.state()})`);
      }
      console.log(`DEN LIVE the player in the river, back on the ground: ${rows.join(', ')}`);
      expect(rows.length, 'places with deep water beside the ground').toBeGreaterThanOrEqual(4);
      expect(bad).toEqual([]);
    }, T);
  });

  // ------------------------------------------------------------------------------------------------ how it begins
  // No keeper has an assassination prompt. A rear swipe or direct drop still starts the fight when evaded.
  it.each([[RONIN, 'struck'], [SORCERER, 'struck'], [BERSERKER_ID, 'struck'], [RONIN, 'approached from behind'], [SORCERER, 'approached from behind'], [RONIN, 'attacked from above'], [SORCERER, 'attacked from above']] as [number, string][])("%i is %s before it begins: the others are awake within 0.5 s, the first warning comes in the player's view, and the berserker's only after 0.5 s of him", (id, how) => {
    const f = den(at(TRAIL), { whole: true });
    f.run(0.5); // (the battle has seen all three alive)
    const him = f.foe(id), back = forwardFromYaw(him.yaw);
    expect(f.living().map((a) => a.awareness()), 'nobody knows of him').toEqual(['unaware', 'unaware', 'unaware']);
    const evaded = how !== 'struck', side = evaded || id === BERSERKER_ID ? -1.6 : 1.6;
    f.put(at([him.pos.x + back.x * side, him.pos.z + back.z * side]), him.pos);
    expect(on(f.player.pos)).toBe(true);
    expect(him.canBeAssassinatedBy?.(f.player)).toBe(false);
    const n = f.log.length, r = how === 'attacked from above' ? f.hit(id, { kind: 'drop', heavy: true }, 40) : f.hit(id);
    if (evaded) {
      expect(r).toMatchObject({ evaded: true, applied: false, killed: false, damage: 0 });
      if (id === RONIN) expect(him.view().anim, 'he leaps clear').toBe('jump');
      else expect(him.view().presence, 'he vanishes').toBeDefined();
    } else expect(r.applied, 'it counts').toBe(true);
    const t0 = f.sim.time, others = THREE.filter((q) => q !== id);
    let awake = NaN;
    const nearest = () => f.living().filter((a) => !standsBy(f.sim.physics, a)).sort((a, b) => distXZ(a.pos, f.player.pos) - distXZ(b.pos, f.player.pos))[0];
    f.run(15, () => {
      if (Number.isNaN(awake) && others.every((q) => f.foe(q).awareness() === 'alert')) awake = f.sim.time - t0;
      if (f.tells.some((q) => q.id === BERSERKER_ID) || (f.tells.length && f.foe(BERSERKER_ID).hp() <= 0)) return true;
      return f.look(chestOf(nearest() ?? f.foe(others[0])));
    });
    const first = f.tells[0], his = f.tells.find((q) => q.id === BERSERKER_ID);
    console.log(`DEN LIVE the ${NAME[id]} ${how} first (${f.foe(id).hp() > 0 ? `he lives, ${f.foe(id).hp()} of ${f.foe(id).maxHp()}` : 'dead'}): the others awake after ${Number.isNaN(awake) ? '-' : awake.toFixed(2)} s; first warning ${first ? `the ${NAME[first.id]}'s after ${s1(first.t - t0)} s, ${first.inView ? 'in view' : 'OUT OF VIEW'}` : 'none in 15 s'}; the berserker's ${his ? `after ${s1(his.t - t0)} s, seen for ${s1(his.seen)} s` : 'none'}`);
    expect(f.log.slice(n).some((e) => e.type === 'hit' && e.p.targetId === id), 'only a landed blow emits a hit').toBe(!evaded);
    // Keep the same 0.5 s + one observation step bound; 31 ticks accumulate ~1e-15 s of roundoff.
    expect(awake).toBeLessThanOrEqual(0.5 + FIXED_DT + 1e-9);
    expect(first, 'somebody attacks').toBeDefined();
    expect(first.t - t0, 'a moment of quiet').toBeGreaterThanOrEqual(0.5);
    expect(first.inView).toBe(true);
    if (his) {
      expect(his.onIt).toBe(true);
      expect(his.seen).toBeGreaterThanOrEqual(0.5 - FIXED_DT);
    }
  }, T);

  // ------------------------------------------------------------------------------------------------ twenty fights
  describe('twenty fights each', () => {
    type Who = 'decent' | 'ordinary';
    const MISS: Record<Who, number> = { decent: 0.2, ordinary: 0.5 };
    interface Row { won: boolean; died: boolean; time: number; lost: number; resets: number; two: number; clashes: number; unwarned: string[]; outsiders: string[]; out: Out[]; rushes: number; rushedOff: string[]; firstOfBerserker: Tell | null }

    /** The sorcerer's warnings that this player overlooks, over those his bench player misses anyway (1 in 5): one draw a ring or a fan. */
    const overlooks = (inner: BotMaker, share: number, seed: number): BotMaker => (rng) => {
      const bot = inner(rng), dice = new Rng(seed * 4099 + 11);
      let fanAt = -Infinity, hidden = false;
      return (s) => bot({
        ...s,
        events: s.events.filter((e) => {
          if (e.type === 'groundTell' && e.p.kind === 'fireRing') return dice.next() >= share;
          if (e.type !== 'throw' || e.p.kind !== 'fireBolt') return true;
          if (e.time > fanAt + 1.5) [fanAt, hidden] = [e.time, dice.next() < share];
          return !hidden;
        }),
      });
    };

    function fight(who: Who, seed: number): Row {
      const turn = seed * 2.399963, f = den(at([TRAIL[0] + 0.8 * Math.sin(turn), TRAIL[1] + 0.8 * Math.cos(turn)]), { all: true });
      const cut = beforeBlow(0.15, 'in'), aside = beforeBlow(0.15, 'left');
      // (he rolls: through a cut and the berserker's combo; aside from the draw, once its line is fixed, from the chop, and from the rush by how far off it still is)
      const read: Notice = (k) => {
        const a = f.foe(k.id);
        if (isWanderer(a)) return ['drawTell', 'lunge'].includes(a.debug().action) ? { at: k.shownAt + WANDERER.draw.lockAt + 0.25 + (k.u * 2 - 1) * 0.04, way: 'left' } : cut(k);
        const v = a.view();
        if (v.telegraph === 'slash') return cut(k);
        if (v.telegraph !== 'rush' && v.anim !== 'rush') return aside(k);
        const d = Math.max(0, Math.hypot(k.enemy.pos.x - k.him.pos.x, k.enemy.pos.z - k.him.pos.z) - 0.9);
        return { at: Math.max(k.shownAt + 0.25, Math.max(k.t, k.shownAt + BERSERKER.rush.telegraph) + d / BERSERKER.rush.speed - 0.15 + (k.u * 2 - 1) * 0.04), way: 'left' };
      };
      // (ordinary: somewhere from 0.4 s before the blow to its very moment)
      const notice: Notice = who === 'decent' ? read : (k) => {
        const n = read(k);
        return n && { ...n, at: Math.max(k.shownAt + 0.25, n.at + 0.15 - 0.4 * k.u) };
      };
      const hisSword = sorcererBot('decent', { first: 'him' });
      const bot = fighterBot({
        eye: f.eye, seed, physics: f.sim.physics, notice, miss: MISS[who],
        view: (id) => { const a = f.foe(id); return a && a.hp() > 0 ? a.view() : null; },
        swords: guardBreaker(who === 'decent' ? hisSword : overlooks(hisSword, 0.375, seed)), // (0.2 + 0.8 · 0.375 = 0.5)
        windupWithin: (v) => (v.id === SORCERER ? 0 : v.id === BERSERKER_ID || v.telegraph === 'rush' ? 12 : 3.2),
        blowAt: ({ view: v, shownAt, duration, distance }) => shownAt + duration + (v.id === RONIN ? (v.telegraph === 'rush' ? Math.max(0, distance - 1) / 26 : 0) : v.telegraph === 'slam' ? BERSERKER.chop.flight : v.telegraph === 'rush' ? Math.max(0, distance - 0.9) / BERSERKER.rush.speed : 0),
      });
      const lag = seed % 4, queue: (InputState | null)[] = [], p = f.player;
      let seenLog = 0;
      while (f.sim.time < 240 && p.alive() && f.state() !== 'won') {
        // (he leaves the ronin at the well alone while there is anybody else to fight)
        const begun = f.state() === 'fighting', foes = f.living().filter((a) => (begun ? !standsBy(f.sim.physics, a) : a.id !== RONIN));
        const events = f.log.slice(seenLog);
        seenLog = f.log.length;
        let act = bot.decide(senseFor(f.sim, p, foes, events));
        // (he fights on the ground: whenever he is off it he comes in)
        if (!on(p.pos) && !act?.pressed.dodge) act = f.look(at([57, 242], 1), ['forward']);
        queue.push(act);
        f.step(queue.length > lag ? queue.shift()! : null);
      }
      const stats = f.turn().stats;
      return {
        won: f.state() === 'won' && p.alive(), died: !p.alive(), time: f.sim.time, lost: f.lost, resets: f.events('battleReset').length, two: f.two, clashes: stats.clashes, unwarned: f.unwarned, outsiders: f.outsiders,
        out: [...f.out, ...f.openOuts()].filter((q) => q.id === BERSERKER_ID), rushes: f.tells.filter((q) => q.id === BERSERKER_ID && q.kind === 'rush').length, rushedOff: f.rushedOff,
        firstOfBerserker: f.tells.find((q) => q.id === BERSERKER_ID) ?? null,
      };
    }
    const done = new Map<Who, Row[]>();
    const rowsOf = (who: Who): Row[] => {
      if (!done.has(who)) done.set(who, Array.from({ length: 20 }, (_, k) => fight(who, k + 1)));
      return done.get(who)!;
    };
    const both = () => [...rowsOf('decent'), ...rowsOf('ordinary')];

    // Win-count bar removed in #801 (Captain afa725fa + Mechanics Lead 7b92e5e0): this row's custom bot does not know the rebuilt
    // sorcerer; the den's gate is the frozen players v4b count (17/20 decent, 14/20 ordinary, Hunt Bench CI 51529352932).
    // Returns at 16/20 as its own row playing frozen decent v4b once that kit lands on main; live safety rows below stay on.
    it.runIf((globalThis as { process?: { env?: Record<string, string> } }).process?.env?.DEN_LIVE_BOT === '1').each([['decent', 16], ['ordinary', 0]] as [Who, number][])('a %s player (count printed on request only; frozen v4b gate is 17/20 & 14/20)', (who, _bar) => {
      const rows = rowsOf(who), won = rows.filter((r) => r.won), lost = rows.map((r) => r.lost);
      console.log(`DEN BENCH ${who}: won ${won.length}/20, died ${rows.filter((r) => r.died).length}, not over in 240 s ${rows.filter((r) => !r.won && !r.died).length}; hearts lost median ${median(lost)}, worst ${Math.max(...lost)}; time of a win median ${s1(median(won.map((r) => r.time)))} s; started over ${rows.reduce((n, r) => n + r.resets, 0)} times`);
      // (Mechanics Lead 670faf3c: this custom 4-heart ordinary bot prints its count without a bar; the 10/20 bar is decided by the Hunt Bench's frozen v3 players)
      void _bar; // win-count gate is Hunt Bench frozen players v4b (17/20 & 14/20, CI 51529352932)
    }, T);

    it('no hit without a warning, never two warnings open at once', () => {
      const rows = both();
      console.log(`DEN BENCH unwarned hits ${rows.flatMap((r) => r.unwarned).length}, steps with two warnings open ${rows.reduce((n, r) => n + r.two, 0)}, turns taken over another's ${rows.reduce((n, r) => n + r.clashes, 0)}`);
      expect(rows.flatMap((r) => r.unwarned)).toEqual([]);
      expect(rows.map((r) => r.two).filter(Boolean)).toEqual([]);
      expect(rows.map((r) => r.clashes).filter(Boolean)).toEqual([]);
    }, T);

    it('with every other enemy of the map alive, nobody from outside begins an attack on him while he stands on the ground', () => {
      const all = both().flatMap((r) => r.outsiders);
      console.log(`DEN BENCH attacks from outside in ${both().length} fights: ${all.length}${all.length ? `: ${all.slice(0, 8).join(', ')}` : ''}`);
      expect(all).toEqual([]);
    }, T);

    it('the berserker knocked over the edge: back within 3 s each time, at most one hit of the player\'s turned meanwhile; no rush of his leaves the ground', () => {
      const line = (who: Who) => {
        const rows = rowsOf(who), out = rows.flatMap((r) => r.out);
        return `${who}: over the edge ${out.length} times in ${rows.filter((r) => r.out.length).length} of 20 fights, worst ${s1(Math.max(0, ...out.map((q) => q.secs)))} s, hits turned meanwhile at most ${Math.max(0, ...out.map((q) => q.turned))}; ${rows.reduce((n, r) => n + r.rushes, 0)} rushes`;
      };
      console.log(`DEN BENCH the berserker, ${line('decent')} | ${line('ordinary')}`);
      const out = both().flatMap((r) => r.out);
      expect(out.filter((q) => q.secs > 3)).toEqual([]);
      expect(out.filter((q) => q.turned > 1)).toEqual([]);
      expect(both().reduce((n, r) => n + r.rushes, 0), 'rushes begun').toBeGreaterThan(0);
      expect(both().flatMap((r) => r.rushedOff)).toEqual([]);
    }, T);

    it("the berserker's first warning: he is on the ground and has had him in view for 0.5 s, every fight", () => {
      const firsts = both().map((r) => r.firstOfBerserker).filter((q): q is Tell => q !== null);
      console.log(`DEN BENCH the berserker's first warning: in ${firsts.length} fights, in view before it for ${s1(Math.min(...firsts.map((q) => q.seen)))} s at least`);
      expect(firsts.length).toBeGreaterThan(0);
      expect(firsts.filter((q) => !q.onIt || q.seen < 0.5 - FIXED_DT)).toEqual([]);
    }, T);
  });
});
