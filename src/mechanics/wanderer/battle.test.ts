// THE RONIN IN A BATTLE (Level.battles): the shared turn, his place near the player, the ground in place of his leash, and the ronin who stands
// by. Real ronin, reds and player, who is put back on his spot every step, stays whole, and looks at the ronin through the game's kind of
// camera (4 m behind him, before a wall if there is one). What anybody begins is read from the published events, where he stands from his position.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Battle, type EnemySpawn, type HitKind, type InputState, type Level, type Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, box3, dirFromYawPitch, distXZ, rightFromYaw, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { arena, flatLevel, solid } from '../archer/testkit';
import { NinjaActor, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { navFor } from '../enemies/nav';
import { battleProblems, inArena, setActiveActGround, setArrivedInAct, standsBy } from '../shared/battle';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { SharedTurn } from '../shared/turn';
import { WANDERER as W, WandererActor } from './index';

const PI = Math.PI;
const G = 78;
const GAP = 0.4;
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const P = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const sp = (id: number, x: number, z: number, cls: 'wanderer' | 'blade', extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: P(x, z), yaw: PI, groupId: G, ...extra });

function build(enemies: EnemySpawn[], rules: Rules | null, he: Vec3 = P(0, 0), solids: Solid[] = [], more: Partial<Level> = {}, runner = true) {
  const level: Level = { ...flatLevel(solids), ...more, ...(rules ? { battles: [{ groupId: G, gap: GAP, ...rules }] } : {}) };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level });
  const r = w.enemies.filter((e): e is WandererActor => e instanceof WandererActor);
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const thrownBy = new Map<number, number>();
  w.sim.events.on('throw', (e) => void thrownBy.set(e.projectileId, e.ownerId));
  const f = {
    w, r, reds: w.blades, b: new Battles(runner ? level : { ...level, battles: [] }), // (without the runner the row itself says which act is open and who has arrived)
    he: { ...he }, swing: false, look: (): Vec3 => r[0].pos, seen: scriptedInput(),
    /** The camera's tilt, radians up. */
    pitch: 0,
    aspect: 16 / 9,
    /** He runs by himself on these keys: nobody puts him back on `he`. */
    free: false, keys: [] as Action[],
    /** The groups whose battle the runner has reported as won. */
    won: [] as number[],
    /** Every warning: whose, when, and whether his whole figure was in the player's picture. */
    begun: [] as { id: number; t: number; shown: boolean; upper: boolean }[],
    turn: () => squadFor(w.sim.physics, G).turn!,
    tells: (id?: number) => w.events('enemyTelegraph', (p) => id === undefined || p.enemyId === id).map((e) => e.time),
    step(): void {
      health.hp = health.max;
      for (const n of w.blades) if (n.alive()) n.health.hp = n.health.max; // (his swings kill none of them: the row says who falls)
      if (!f.free) Object.assign(w.player.pos, f.he);
      const p = w.player.pos, yaw = yawToward(p, f.look()), i: InputState = scriptedInput(f.keys, f.swing ? ['attack'] : [], [], yaw);
      const aim = dirFromYawPitch(yaw, f.pitch), back = (m: number) => P(p.x - aim.x * m, p.z - aim.z * m, p.y + 2.2 - aim.y * m), wall = w.sim.physics.raycast(back(0), back(4));
      i.cameraPos = back(wall ? Math.max(0, wall.t * 4 - 0.2) : 4);
      i.aimDir = aim;
      i.cameraPitch = f.pitch;
      i.fovY = PI / 3;
      i.aspect = f.aspect;
      f.seen = i;
      w.sim.step(i, FIXED_DT);
      f.won.push(...f.b.step(w.ctx()).won);
    },
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
    /** In a warning or a strike, or a shuriken of his still on its way to the player. */
    live: (e: EnemyActor): boolean =>
      (e.alive() && (e instanceof NinjaActor ? (['windup', 'strike', 'throwWindup'] as string[]).includes(e.debug().action) : (['startup', 'active'] as string[]).includes(e.view().attackPhase ?? ''))) ||
      w.sim.projectiles.some((q) => {
        const v = q.view();
        return thrownBy.get(q.id) === e.id && q.alive() && !v.stuck && (w.player.pos.x - v.pos.x) * v.vel.x + (w.player.pos.z - v.pos.z) * v.vel.z > 0;
      }),
    hit: (e: EnemyActor, kind: HitKind, extra: Partial<MechanicsHitInfo> = {}) => deliverHit(w.ctx(), e, { ...makeHit(w.player, e, { kind, damage: 10, knockback: 3 }), ...extra }),
  };
  // (his feet, his head and both shoulders)
  w.sim.events.on('enemyTelegraph', (e) => {
    const c = w.sim.context(f.seen, FIXED_DT), right = rightFromYaw(f.seen.cameraYaw);
    const seen = (side: number, y: number) => inPicture(c, P(e.pos.x + right.x * side, e.pos.z + right.z * side, e.pos.y + y));
    const upper = seen(0, 1.8) && seen(0.35, 1.35) && seen(-0.35, 1.35);
    f.begun.push({ id: e.enemyId, t: w.sim.time, shown: upper && seen(0, 0.15), upper });
  });
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;
/** `secs` of fighting: steps with two attacks at once, the longest quiet (after 3 s), the longest wait, the longest time with more than `max` within 6 m. */
const watch = (f: Fight, secs: number, max = 9) => {
  const out = { two: 0, quiet: 0, waited: 0, crowd: 0 };
  let quiet = 0, crowd = 0, k = 0;
  f.run(secs, () => {
    const n = f.w.enemies.filter(f.live).length;
    if (n > 1) out.two++;
    quiet = n ? 0 : quiet + 1 / 60;
    if (++k > 180) out.quiet = Math.max(out.quiet, quiet);
    crowd = f.w.enemies.filter((e) => e.alive() && distXZ(e.pos, f.w.player.pos) < 6 - 1e-6).length > max ? crowd + 1 / 60 : 0;
    out.crowd = Math.max(out.crowd, crowd);
    if (f.w.sim.level.battles) for (const e of f.w.enemies) out.waited = Math.max(out.waited, f.turn().waited(e.id, f.w.sim.time));
  });
  return out;
};

describe('the ronin and the shared turn', () => {
  it('without a battle no function of the turn is ever called; in one they are', () => {
    // (fails if any new line asks before it has looked whether there is a turn at all)
    const names = Object.getOwnPropertyNames(SharedTurn.prototype).filter((n) => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(SharedTurn.prototype, n)?.value === 'function');
    const proto = SharedTurn.prototype as unknown as Record<string, (...a: unknown[]) => unknown>, own = names.map((n) => proto[n]);
    let calls = 0;
    names.forEach((n, k) => {
      proto[n] = function (this: unknown, ...a: unknown[]) {
        calls++;
        return own[k].apply(this, a);
      };
    });
    const fight = (rules: Rules | null, secs: number) => {
      const f = build([sp(7801, 0, 7, 'wanderer'), sp(7802, 4, 9, 'blade')], rules);
      f.w.alertAll();
      f.run(secs);
    };
    try {
      fight(null, 20);
      expect(calls).toBe(0);
      fight({}, 1);
      expect(calls).toBeGreaterThan(0);
    } finally {
      names.forEach((n, k) => (proto[n] = own[k]));
    }
  });
  it('alone in a battle he attacks as often as outside one', () => {
    // (fails if a refused ask costs him a pause, or a turn that nobody ended stands in his way)
    const count = (rules: Rules | null) => {
      let n = 0;
      for (let s = 0; s < 6; s++) {
        const f = build([sp(7801 + s * 10, (s % 3) - 1, 7, 'wanderer')], rules);
        f.w.alertAll();
        f.run(60);
        n += f.tells().length;
      }
      return n;
    };
    const on = count({}), off = count(null);
    console.log(`TURN wanderer alone: ${on} attacks in a battle, ${off} outside, 6 x 60 s`);
    expect(off).toBeGreaterThan(20);
    expect(Math.abs(on - off)).toBeLessThanOrEqual(off * 0.1);
  });
  it('beside a red: one warning at a time, both attack, nobody waits long', () => {
    // (fails without the ask: the two overlap; without the end: `overran`; with his manners left in: he only stands by)
    for (let s = 0; s < 5; s++) {
      const f = build([sp(7801 + s * 10, -2, 8, 'wanderer'), sp(7802 + s * 10, 3, 9, 'blade')], {});
      f.w.alertAll();
      const o = watch(f, 40), per = f.w.enemies.map((e) => f.tells(e.id).length * 1.5);
      console.log(`TURN wanderer seed ${s}: ${JSON.stringify({ ...o, ...f.turn().stats, perMinute: per })}`);
      expect(o.two, `seed ${s}`).toBe(0);
      expect(f.turn().stats, `seed ${s}`).toMatchObject({ overran: 0, clashes: 0 });
      expect(Math.min(...per), `seed ${s}: both attack`).toBeGreaterThan(0);
      expect(o.waited, `seed ${s}`).toBeLessThanOrEqual(12);
      expect(o.quiet, `seed ${s}`).toBeLessThanOrEqual(3);
    }
  });
  it('two ronin in one battle: one warning at a time, and both attack', () => {
    // (the player looks from one to the other: neither begins unseen)
    for (let s = 0; s < 3; s++) {
      const f = build([sp(7801 + s * 10, -3, 7, 'wanderer'), sp(7802 + s * 10, 3, 7, 'wanderer')], {});
      f.look = () => f.r[Math.floor(f.w.sim.time / 3) % 2].pos;
      f.w.alertAll();
      expect(watch(f, 40).two, `seed ${s}`).toBe(0);
      expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
      for (const e of f.r) expect(f.tells(e.id).length, `seed ${s}: ${e.id}`).toBeGreaterThan(0);
    }
  });
  const berserk = (f: Fight) => {
    const v = f.w.player.view.bind(f.w.player);
    f.w.player.view = () => ({ ...v(), berserk: true });
  };
  const ways: [string, 'tell' | 'strike', (f: Fight) => void][] = [
    ['staggered in his warning', 'tell', (f) => void f.hit(f.r[0], 'heavy', { heavy: true, pierce: true })],
    ['knocked down in his warning', 'tell', (f) => void f.hit(f.r[0], 'legSweep')],
    ['killed in his warning', 'tell', (f) => void f.hit(f.r[0], 'heavy', { damage: 999, heavy: true })],
    ['killed in his strike', 'strike', (f) => void f.hit(f.r[0], 'heavy', { damage: 999, heavy: true })],
    ['the player turns berserk', 'tell', berserk],
    ['taken out of the game', 'tell', (f) => f.r[0].retire(f.w.ctx())],
    ['taken back, because a solid blocked the line of his draw', 'tell', (f) => {
      const x = (f.r[0].pos.x + f.he.x) / 2, z = (f.r[0].pos.z + f.he.z) / 2;
      f.w.sim.physics.setDynamicSolids([solid(box3(x - 0.3, 0, z - 0.3, x + 0.3, 6, z + 0.3))]);
    }],
  ];
  it.each(ways)("%s: his turn is over, and the red's warning begins after the gap", (name, when, act) => {
    // (fails without settleTurn: the turn stands until `latest`, and `overran` counts it. Not so 'taken out of the game': there Squad.leave gives
    // the turn back)
    const back = name.startsWith('taken back');
    const f = build([sp(7801, 0, 6, 'wanderer'), sp(7802, 4, 9, 'blade')], {}), r = f.r[0], red = 7802;
    f.w.alertAll();
    const there = () => (back ? ['drawTell'] : when === 'tell' ? ['drawTell', 'cutTell'] : ['lunge', 'cut']).includes(r.debug().action);
    expect(f.run(25, there), 'he attacks').toBe(true);
    expect(f.turn().current()).toBe(r.id);
    act(f);
    // (a blocked line: as it is fixed; everything else within his next step)
    expect(f.run(back ? W.draw.tell : 1 / 60, () => f.turn().current() !== r.id), 'the turn is over').toBe(true);
    if (back) expect(f.w.events('swipe', (p) => p.ownerId === r.id).length, 'he never struck').toBe(0);
    const ended = f.w.sim.time - FIXED_DT;
    expect(f.run(8, () => (f.tells(red).at(-1) ?? -1) > ended), 'the red goes on').toBe(true);
    expect(f.tells(red).at(-1)!).toBeGreaterThanOrEqual(ended + GAP - FIXED_DT - 1e-6); // (one who is taken out has left it a step earlier)
    expect(f.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });
  it('one place within 6 m: never two there for longer than one needs to walk out, and both still attack', () => {
    // (fails without mayPress: he keeps his 4 to 6 m beside the red all the time, as the control shows)
    let without = 0;
    for (let s = 0; s < 3; s++) {
      const mk = (rules: Rules) => {
        const f = build([sp(7801 + s * 10, -3, 8, 'wanderer'), sp(7802 + s * 10, 3, 8, 'blade')], rules);
        f.w.alertAll();
        return { f, o: watch(f, 30, 1) };
      };
      const { f, o } = mk({ pressing: { max: 1, within: 6 } });
      without = Math.max(without, mk({}).o.crowd);
      console.log(`PRESS wanderer seed ${s}: ${JSON.stringify({ ...o, tells: f.w.enemies.map((e) => f.tells(e.id).length) })}`);
      expect(o.crowd, `seed ${s}`).toBeLessThanOrEqual(4); // (told to go he may first have to get up from his draw: TURN.backAway and a step)
      expect(o.two).toBe(0);
      for (const e of f.w.enemies) expect(f.tells(e.id).length, `seed ${s}: ${e.id}`).toBeGreaterThan(0);
    }
    expect(without, 'without the limit').toBeGreaterThan(4);
  });
  it('an opening: nothing of his in the quiet, and the first turn is his if the level says so', () => {
    // (fails if he begins without asking: his first draw would come within half a second)
    const f = build([sp(7801, 0, 8, 'wanderer'), sp(7802, 4, 9, 'blade')], { opening: { quiet: 1.5, first: 7801, alone: 5 } });
    f.w.alertAll();
    f.b.step(f.w.ctx());
    const t0 = f.w.sim.time;
    f.run(6);
    expect(f.tells()[0]).toBeGreaterThanOrEqual(t0 + 1.5 - 1e-6);
    expect(f.tells()[0]).toBe(f.tells(7801)[0]);
  });
  it('the player runs away, on a battle without a ground: he sprints after him, throws as he gets away, and the turn is his until the shuriken is past', () => {
    // (the camera looks ahead: his arrow warns. He throws where his 30 m end, as in wanderer.test.ts. Without turnShot in settleTurn the turn
    // ends as the shuriken leaves his hand; without settleTurn it outlasts it)
    let threw = 0;
    const h = PI / 4, from = P(-70, -70);
    for (let k = 0; k < 5; k++) {
      const gap = 4 + k, f = build([sp(7801 + k * 10, from.x - Math.sin(h) * gap, from.z - Math.cos(h) * gap, 'wanderer', { yaw: h })], {}, from), r = f.r[0];
      f.free = true;
      f.keys = ['forward', 'sprint'];
      f.look = () => P(f.w.player.pos.x + Math.sin(h) * 10, f.w.player.pos.z + Math.cos(h) * 10);
      f.w.alertAll();
      let over = 0, lost = 0, kept = 0;
      f.run(12, () => {
        const live = f.live(r), his = f.turn().current() === r.id;
        over = live ? 0 : over + 1;
        if (live && !his) lost++;
        if (his && over > 6) kept++; // (his turn ends 0.5 m behind the player: some 3 steps at 22 m/s after one who sprints)
      });
      expect(distXZ(f.w.player.pos, from), `gap ${gap}: he did run`).toBeGreaterThan(60);
      expect(r.stats.chases, `gap ${gap}`).toBeGreaterThan(0);
      expect({ lost, kept }, `gap ${gap}: steps`).toEqual({ lost: 0, kept: 0 });
      expect(f.turn().stats, `gap ${gap}`).toMatchObject({ overran: 0, clashes: 0 });
      if (r.stats.throws) threw++;
    }
    expect(threw, 'runs with a shuriken').toBeGreaterThanOrEqual(3);
  });
});

describe('the edge of the ground', () => {
  const ground = [box3(-14, 0, 0, 14, 0, 40)];
  it('struck toward it with a heavy blow again and again he stays on it and goes on fighting, 20 runs', () => {
    // (two hold him, `offGround` in `integrate` and keepOnSide after it: it fails only without both, then the first blow from 0.5 m carries him over)
    for (let k = 0; k < 20; k++) {
      const x = (k % 5) * 2 - 4, f = build([sp(7801 + k, x, 0.5 + (k % 4) * 0.4, 'wanderer', { yaw: 0 })], { ground }, P(x, 3)), r = f.r[0];
      const beside = () => {
        r.health.hp = r.health.max;
        Object.assign(f.he, { x: r.pos.x, z: Math.max(1, r.pos.z + 2.2) });
        expect(r.pos.z, `run ${k}`).toBeGreaterThanOrEqual(-1e-9);
      };
      f.w.alertAll();
      f.run(0.5, beside);
      for (let b = 0; b < 3; b++) {
        f.hit(r, 'heavy', { heavy: true, pierce: true, knockback: { x: 0, y: 0, z: -14 } });
        f.run(0.7 + (k % 3) * 0.3, beside);
      }
      const n = f.tells().length;
      expect(f.run(10, () => (beside(), f.tells().length > n)), `run ${k}: he attacks again`).toBe(true);
    }
  });
  it('the player steps out: he follows to the edge, not over it, and begins nothing from the first step on which the player is over it', () => {
    /** Warnings begun on steps on which the player stood across the edge. */
    const across = (f: Fight) => {
      const o = { n: 0, was: f.begun.length, look: (): void => {
        if (f.w.player.pos.z < 0) o.n += f.begun.length - o.was;
        o.was = f.begun.length;
      } };
      return o;
    };
    // (that he stays on it: `offGround` and keepOnSide, each alone would do)
    for (let k = 0; k < 10; k++) {
      const f = build([sp(7801 + k, k - 5, 9, 'wanderer')], { ground }, P(0, 4)), r = f.r[0], o = across(f);
      f.w.alertAll();
      f.run(1 + k * 0.1);
      let low = Infinity;
      f.run(1.5, () => (o.look(), void (f.he.z = Math.max(-4, f.he.z - 8 / 60))));
      f.run(5, () => (o.look(), void (low = Math.min(low, r.pos.z))));
      expect(o.n, `run ${k}`).toBe(0);
      expect(low, `run ${k}: on it`).toBeGreaterThanOrEqual(-1e-9);
      expect(low, `run ${k}: he came to the edge`).toBeLessThan(4);
    }
    // (THE GUARD OF edgeBetween IN `combat`: he owes the answer to two blocked cuts and knows where the player just stood, in his cut's reach.
    // Without it he cuts at that place, across the edge)
    for (let k = 0; k < 6; k++) {
      const x = k - 2.5, f = build([sp(7801 + k * 10, x, 2.1, 'wanderer')], { ground }, P(x, 0.2)), r = f.r[0], o = across(f);
      f.look = () => P(x, -20); // (nothing of his begins before)
      f.w.alertAll();
      expect(f.run(1, () => r.guard() === 'deflect'), `answer ${k}: on guard`).toBe(true);
      for (let b = 0; b < 2; b++) expect(f.hit(r, 'swipe').deflected, `answer ${k}: blocked`).toBe(true);
      f.look = () => r.pos;
      f.he.z = -0.4;
      f.run(3, o.look);
      expect(o.n, `answer ${k}`).toBe(0);
      expect(f.begun, `answer ${k}`).toEqual([]);
    }
  });
  it('put outside it he comes straight back in, begins nothing out there, and is neither blind nor untouchable: a shuriken hurts him', () => {
    // (fails without comeIn: his ring round the player may lie out there, and he stays. The hit fails if hitCrossesEdge asked where HE stands)
    for (let k = 0; k < 10; k++) {
      const f = build([sp(7801 + k, k - 5, 9, 'wanderer')], { ground }, P(0, 4)), r = f.r[0];
      f.w.alertAll();
      f.run(0.6 + k * 0.2);
      f.run(6, () => r.debug().action === 'none');
      Object.assign(r.pos, { x: k - 5, y: 0, z: -3 });
      r.yaw = PI; // (his back to the player: from the front his guard would stop it)
      const n = f.tells().length;
      expect(f.hit(r, 'shuriken').applied, `run ${k}: hit out there`).toBe(true);
      expect(f.run(1.5, () => (expect(r.awareness(), `run ${k}`).toBe('alert'), r.pos.z >= 0)), `run ${k}`).toBe(true);
      expect(f.tells().length, `run ${k}`).toBe(n);
    }
  });
  it("his own box only partly on the battle's ground: he never leaves the ground, and put into the rest of his box he comes back", () => {
    // (the way back fails if comeIn looked for it in his own box alone: he is in that already, and fights on from out there. That he stays on it: `offGround` and keepOnSide)
    for (let k = 0; k < 3; k++) {
      const f = build([sp(7801 + k * 10, k * 2 - 2, 4, 'wanderer', { ground: [box3(-14, 0, -6, 14, 0, 6)] })], { ground }, P(0, 1.5)), r = f.r[0];
      f.w.alertAll();
      let low = Infinity;
      f.run(15, () => void (low = Math.min(low, r.pos.z)));
      expect(low, `run ${k}: on it`).toBeGreaterThanOrEqual(-1e-9);
      expect(f.tells().length, `run ${k}: he fights`).toBeGreaterThan(0);
      f.run(6, () => r.debug().action === 'none');
      Object.assign(r.pos, { x: k * 2 - 2, y: 0, z: -3 });
      const n = f.tells().length;
      expect(f.run(1.5, () => r.pos.z >= 0), `run ${k}: back`).toBe(true);
      expect(f.tells().length, `run ${k}: nothing begun out there`).toBe(n);
    }
  });
  it('on a top nobody may stand on, right at the edge, he comes down on his own side; with every way off blocked he is at his post within 3 s', () => {
    // (without `shut` in his call of offTrunkTop he is sent off across the edge, keepOnSide holds him there, and he stays up. The far player leaves
    // him unaware: nothing but the top moves him)
    const post = P(0, 6);
    // (`half`: a wall 3 m long, and one of 20 m: along that he may run to its end, 3.3 s, as a red does, 3.6 s; but he comes down)
    for (const half of [1.5, 10]) for (const [z0, z1] of [[-0.3, 0.5], [-0.1, 0.7], [0, 0.6], [-1, 0.2]]) for (const x of [0, 1.4]) {
      const f = build([sp(7801, post.x, post.z, 'wanderer')], { ground }, P(0, 38), [{ ...solid(box3(-half, 0, z0, half, 1.5, z1)), slideTop: true }]), r = f.r[0];
      Object.assign(r.pos, P(x, Math.max(0.05, (z0 + z1) / 2), 1.51));
      let up = 0;
      f.run(half > 2 ? 5 : 3, () => void (up += r.pos.y > 1.4 ? 1 / 60 : 0));
      const why = `a wall ${half * 2} m long, z ${z0} to ${z1}, x ${x}`;
      expect(r.pos.y, `${why}: down from it`).toBeLessThan(0.1);
      expect(r.pos.z, `${why}: on his ground`).toBeGreaterThanOrEqual(-1e-6);
      expect(up, `${why}: s up there`).toBeLessThan(half > 2 ? 4 : 1.5);
    }
    const f = build([sp(7801, post.x, post.z, 'wanderer')], { ground }, P(0, 38), [solid(box3(-0.3, 0, 0, 0.3, 2, 0.6), 'wood', { tag: 'trunk' }), solid(box3(-1, 0, -0.5, -0.4, 4, 1.6)), solid(box3(0.4, 0, -0.5, 1, 4, 1.6)), solid(box3(-1, 0, 1, 1, 4, 1.6))]), r = f.r[0];
    Object.assign(r.pos, P(0, 0.5, 2.01));
    f.run(3);
    expect(r.pos.y, 'the trunk').toBeLessThan(0.1);
    expect(distXZ(r.pos, post), 'm from his post').toBeLessThan(1);
  });
  it('it takes the place of his 30 m; without a battle he turns back there; a box of his own wins', () => {
    // (fails if offGround still reads the limit, or if the ground replaced his own box too)
    const long = [box3(-14, 0, -5, 14, 0, 70)];
    const chase = (rules: Rules | null, extra: Partial<EnemySpawn> = {}) => {
      const f = build([sp(7801, 0, 0, 'wanderer', { yaw: 0, ...extra })], rules, P(0, 8)), r = f.r[0];
      let far = 0;
      const mark = () => void (far = Math.max(far, r.pos.z));
      f.w.alertAll();
      f.run(10, () => (mark(), void (f.he.z = Math.min(55, f.he.z + 5 / 60))));
      const n = f.tells().length;
      f.run(12, mark);
      return { far, late: f.tells().length - n };
    };
    const on = chase({ ground: long }), off = chase(null), box = chase({ ground: long }, { ground: [box3(-8, 0, -5, 8, 0, 14)] });
    expect(on.far).toBeGreaterThan(45);
    expect(on.late, 'and he fights there').toBeGreaterThan(0);
    expect(off.far).toBeLessThanOrEqual(W.chase.limit + 0.1);
    expect(box.far).toBeLessThanOrEqual(14 + 1e-6);
  });
  it('pushed across the edge in a warning and put back inside the picture behind a wall: the mark is up on that very step', () => {
    // (Sol on a3a9ff51. Fails if showSign runs before keepOnSide: the pushed-out pose is off-screen, so the arrow seems to carry it and no mark is set)
    const edge = [box3(0, 0, -2, 16, 0, 16)];
    const f = build([sp(7801, 0.08, 6, 'wanderer')], { ground: edge }, P(2.5, 0)), r = f.r[0];
    f.aspect = 9 / 19.5;
    f.w.alertAll();
    expect(f.run(12, () => r.debug().action === 'drawTell'), 'he begins a draw').toBe(true);
    Object.assign(r.pos, P(0.08, 6));
    f.look = () => P(2.5, 6);
    const wall = solid(box3(-0.5, 0, 2.8, 1.5, 6, 3.2));
    const gate = solid(box3(0.0, 0, 5.4, 0.9, 0.015, 6.6));
    f.w.sim.physics.setDynamicSolids([wall]);
    f.run(0.15);
    expect(r.debug().action, 'still in the draw').toBe('drawTell');
    expect(r.view().signHidden, 'the mark is up behind the wall').toBe(true);
    f.w.sim.physics.setDynamicSolids([wall, gate]);
    f.step();
    expect(r.debug().action, 'still in the draw after the edge').toBe('drawTell');
    expect(r.pos.x, 'put back on his side of the edge').toBeGreaterThanOrEqual(0);
    expect(r.view().signHidden, 'the mark is up at his final pose').toBe(true);
  });
});

describe('THE WAITING RONIN', () => {
  const S = 7801, post = P(0, 8);
  /** Two reds at the player, the ronin at his post; the battle has begun. `he`: where the player is. */
  const den = (k: number, he: Vec3, rules: Rules = {}) => {
    const f = build([sp(S, post.x, post.z, 'wanderer'), sp(7810 + k * 2, he.x - 3, he.z - 3, 'blade'), sp(7811 + k * 2, he.x + 3, he.z - 3, 'blade')], { standBy: [{ id: S, fallen: 1 }], ...rules }, he);
    f.w.alertAll();
    f.run(0.5);
    expect(standsBy(f.w.sim.physics, f.r[0])).toBe(true);
    return f;
  };
  /** Until his first warning: when it came. It is in the player's view, his whole figure. */
  const first = (f: Fight, max: number) => {
    const his = () => f.begun.find((q) => q.id === S);
    if (!his()) f.run(max, () => !!his());
    expect(his(), 'he warns, and in view').toMatchObject({ shown: true });
    return his()!.t;
  };
  it('never attacked he keeps his post, guard up, his eyes on the player, and starts nothing; one of the others down, he joins after 0.5 s, 20 of 20', () => {
    // (fails without keepPost: light feet take him off the well at once. That he starts nothing the held turn sees to as well. The player's
    // swings at the air beside the fight are near misses, and leave him waiting)
    for (let k = 0; k < 20; k++) {
      const a0 = PI + k * 0.7, place = (t: number) => P(post.x + Math.sin(a0 + t * 0.3) * 9, post.z + Math.cos(a0 + t * 0.3) * 9);
      const f = den(k, place(0)), r = f.r[0], t0 = f.w.sim.time;
      let step = 0;
      f.run(k ? 3 : 10, () => {
        Object.assign(f.he, place(f.w.sim.time - t0));
        f.swing = ++step % 40 === 0;
        expect(distXZ(r.pos, post), `run ${k}: at his post`).toBeLessThanOrEqual(0.3);
        expect(Math.abs(angleDiff(r.yaw, yawToward(r.pos, f.w.player.pos))), `run ${k}: facing him`).toBeLessThanOrEqual((10 * PI) / 180);
        expect(r.view(), `run ${k}`).toMatchObject({ guard: 'deflect', stance: 'guard', awareness: 'alert' });
      });
      f.swing = false;
      expect(f.w.events('swipe', (p) => p.ownerId === f.w.player.id).length, 'he did swing').toBeGreaterThan(0);
      expect(standsBy(f.w.sim.physics, r), 'near misses').toBe(true);
      expect(f.w.log.filter((e) => ['enemyTelegraph', 'throw', 'jump', 'swipe'].includes(e.type) && [e.p.enemyId, e.p.ownerId, e.p.id].includes(S))).toEqual([]);
      const fell = f.w.sim.time;
      expect(f.hit(f.reds[0], 'heavy', { damage: 999, heavy: true }).killed).toBe(true);
      expect(first(f, 20), `run ${k}`).toBeGreaterThanOrEqual(fell + 0.5 - 1e-6);
    }
  });
  const blows: [string, HitKind, Partial<MechanicsHitInfo>][] = [
    ['a sword blow', 'swipe', {}],
    ['a shuriken', 'shuriken', {}],
    ['a Fire bolt', 'fire', { thrown: true }],
    ['its splash', 'fire', { thrown: true, splash: true }],
    ['a circle that also hits another', 'spin', { heavy: true }],
    ['a shockwave', 'drop', { heavy: true }],
    ['burning ground', 'fire', {}],
  ];
  it.each(blows)('%s wakes him, 20 runs, five from each of four sides: turned once, nothing lost, the parry shown; then one attack at a time, two near (after the sword blow, in 2 runs: all three begin)', (name, kind, extra) => {
    // (fails if his own receiveHit turned it again: a second `deflect`, a block counted; without standWatch: no parry; if he began at once: under 0.5 s.
    // Of burning ground only the first touch is free: he stands in it and burns on, so his health is not looked at again after the 5 s)
    for (let k = 0; k < 20; k++) {
      const side = k % 4, off = (k >> 2) - 2; // (the player in five places, 6.5 to 8.9 m from the well)
      const f = den(k, P(off * 2, 0.6 * (k >> 2)), { pressing: { max: 2, within: 6 } }), r = f.r[0], hp = r.hp(), why = `run ${k}, side ${side}`;
      const turned = () => f.w.events('deflect', (p) => p.targetId === S);
      r.yaw += (side * PI) / 2;
      if (name === 'burning ground') {
        const fire = fireField(f.w.sim.physics);
        fire.ignite(f.w.ctx(), { ownerId: f.w.player.id, faction: 'player', pos: { ...r.pos }, radius: 2, duration: 3, hitKind: 'fire' });
        expect(f.run(3, () => (fire.update(f.w.ctx()), !standsBy(f.w.sim.physics, r))), why).toBe(true);
      } else {
        if (kind === 'spin') expect(f.hit(f.reds[0], kind, extra).applied).toBe(true);
        expect(f.hit(r, kind, extra), why).toMatchObject({ applied: false, damage: 0, deflected: true });
      }
      const struck = f.w.sim.time;
      expect(standsBy(f.w.sim.physics, r), why).toBe(false);
      f.step();
      expect(r.hp(), why).toBe(hp);
      expect(turned().length, why).toBe(1);
      expect(turned()[0].p).toMatchObject({ guard: true, kind });
      expect(r.stats.blocks, 'not counted as a block of his own').toBe(0);
      expect(r.view().parry, why).toBeDefined();
      expect(r.view().anim, why).toBe('recoil');
      const o = watch(f, 5, 2);
      if (name !== 'burning ground') expect(r.hp(), `${why}: after 5 s in which the player strikes nothing`).toBe(hp);
      expect(o.two, why).toBe(0);
      expect(o.crowd, why).toBeLessThanOrEqual(4);
      expect(first(f, 15), why).toBeGreaterThanOrEqual(struck + 0.5 - 1e-6);
      expect(f.hit(r, 'heavy', { heavy: true, pierce: true }).applied, 'the next blow hurts him').toBe(true);
      if (name !== 'a sword blow' || k > 1) continue;
      const all = () => f.w.enemies.every((e) => f.begun.some((q) => q.id === e.id && q.t >= struck));
      expect(f.run(25 - (f.w.sim.time - struck), all), `${why}: all three fight`).toBe(true);
    }
  });
  it('woken while the player looks away: no warning of his for 6 s; looked at, he begins, his whole figure in the picture: 8 sides', () => {
    // (`choose` and, for his first warning, `myTurn` ask for his whole figure: it fails without both. The camera keeps turning away from him as he
    // works round)
    for (let k = 0; k < 8; k++) {
      const a = (k * PI) / 4, f = den(k, P(post.x + Math.sin(a) * 6.5, post.z + Math.cos(a) * 6.5)), r = f.r[0];
      expect(f.hit(r, 'swipe').deflected, `side ${k}`).toBe(true);
      f.look = () => P(2 * f.he.x - r.pos.x, 2 * f.he.z - r.pos.z);
      f.run(6);
      expect(f.tells(S), `side ${k}: unseen`).toEqual([]);
      f.look = () => r.pos;
      first(f, 15);
    }
  });
  it('woken, the player with his back to a wall and the camera tilted up, so that close by his feet are not in the picture: he does not stand there for good, 8 runs', () => {
    // (fails if `unseen` in `combat` asked without his feet while `choose` asks for them, before his first warning: he walks up and stands. He
    // works round to where they are seen; where that takes him longer than W.first.still s, chest and head are enough: the lead's price for it)
    let whole = 0, most = 0;
    for (let k = 0; k < 8; k++) {
      const id = 7801 + k * 20, a = (k - 3.5) * 0.17, why = `run ${k}`;
      const f = build([sp(id, Math.sin(a) * 1.7, Math.cos(a) * 1.7, 'wanderer'), sp(id + 1, 0, 14, 'blade')], { standBy: [{ id, fallen: 1 }] }, P(0, 0), [solid(box3(-20, 0, -1.6, 20, 5, -1.2))]), r = f.r[0];
      f.pitch = 0.2;
      f.w.alertAll();
      f.run(0.5);
      const sees = (y: number) => inPicture(f.w.sim.context(f.seen, FIXED_DT), { ...r.pos, y: r.pos.y + y });
      expect([0.15, 1.2, 1.8].map(sees), `${why}: feet, chest, head at 1.7 m`).toEqual([false, true, true]);
      expect(f.hit(r, 'swipe').deflected, why).toBe(true);
      expect(f.hit(f.reds[0], 'heavy', { damage: 999, heavy: true }).killed, `${why}: only he is left`).toBe(true);
      let near = 0, longest = 0, n = 0;
      f.run(15, () => {
        near = f.begun.length === n && distXZ(r.pos, f.w.player.pos) <= 2.4 ? near + 1 / 60 : 0;
        n = f.begun.length;
        longest = Math.max(longest, near);
      });
      const his = f.begun.find((q) => q.id === id);
      expect(his, `${why}: he begins, chest and head in view`).toMatchObject({ upper: true });
      if (his!.shown) whole++;
      most = Math.max(most, longest);
      expect(longest, `${why}: s within 2.4 m without beginning anything`).toBeLessThanOrEqual(W.first.still + 0.5);
    }
    console.log(`BACK TO A WALL: his whole figure in view as he begins in ${whole} of 8, chest and head in all; at most ${most.toFixed(1)} s close by without beginning`);
  });
  /** Woken 1.7 m from a player whose camera, a wall behind it, cuts off his feet, on a strip 2.7 m deep; `sides`: solids beside him. */
  const strip = (k: number, sides: Solid[]) => {
    const id = 7801 + k * 20, x = (k - 1.5) * 0.3;
    const f = build([sp(id, x, 2.4, 'wanderer'), sp(id + 1, x + 6, 2.2, 'blade')], { ground: [box3(-14, 0, 0, 14, 0, 2.7)], standBy: [{ id, fallen: 1 }] }, P(x, 0.7), [solid(box3(-20, 0, -0.9, 20, 5, -0.5)), ...sides]), r = f.r[0];
    f.pitch = 0.2;
    f.w.alertAll();
    f.run(0.5);
    const sees = (y: number) => inPicture(f.w.sim.context(f.seen, FIXED_DT), { ...r.pos, y: r.pos.y + y });
    expect([0.15, 1.2, 1.8].map(sees), `run ${k}: feet, chest, head`).toEqual([false, true, true]);
    f.hit(r, 'swipe');
    expect(f.hit(f.reds[0], 'heavy', { damage: 999, heavy: true }).killed, `run ${k}: only he is left`).toBe(true);
    return { f, r, his: () => f.begun.find((q) => q.id === id) };
  };
  it('woken on a narrow strip at the edge, his feet out of the picture, the way free only straight to the side: he takes it, and he attacks, 4 runs', () => {
    // (Sol on f4211efe. Fails without 'flat' in lightFeet: back is the edge, circling slants into it, and he stays before the player for good)
    for (let k = 0; k < 4; k++) {
      // (a low wall between them: nor can he step toward the player and turn off from there)
      const { f, r, his } = strip(k, [solid(box3(-14, 0, 1.2, 14, 0.8, 1.5))]), x = r.pos.x;
      let aside = 0;
      f.run(3, () => void (aside = Math.max(aside, Math.abs(r.pos.x - x))));
      expect(aside, `run ${k}: m to the side in 3 s`).toBeGreaterThan(1);
      f.run(8, () => !!his());
      expect(his(), `run ${k}: he begins`).toMatchObject({ upper: true });
    }
  });
  it('woken in a pocket with no way out at all: after 3 s his feet need not be seen any more, as in any duel, and he attacks, 4 runs', () => {
    // (THE FLOOR, W.first.still. Fails without it: `fresh` asks for his feet for ever)
    for (let k = 0; k < 4; k++) {
      const x = (k - 1.5) * 0.3, { f, his } = strip(k, [solid(box3(x - 1.6, 0, 1.2, x - 0.6, 3, 3)), solid(box3(x + 0.6, 0, 1.2, x + 1.6, 3, 3))]), t0 = f.w.sim.time;
      f.run(8, () => !!his());
      expect(his(), `run ${k}: he begins, chest and head in the picture`).toMatchObject({ upper: true });
      expect(his()!.t - t0, `run ${k}`).toBeLessThan(6);
    }
  });
  it('unseen and hardly moved for 3 s he leaps: into the picture, 5 m from the player or more, on the ground, and nothing begins for 0.5 s after it, 6 runs', () => {
    // (the lead's limits on it. That he has stood is set here: on open ground his feet never let it come to that. Fails without the leap in notForGood)
    const ground = [box3(-14, 0, -14, 14, 0, 14)];
    for (let k = 0; k < 6; k++) {
      const side = k % 2 ? 1 : -1, f = build([sp(7801 + k * 10, side * (3 + (k >> 1) * 0.4), -1, 'wanderer')], { ground }), r = f.r[0], his = r as unknown as { decideIn: number; stuck: { at: { x: number; z: number }; t: number } };
      f.look = () => P(0, 20);
      f.w.alertAll();
      const leapt = f.run(2, () => {
        if (r.debug().action === 'leap') return true;
        his.decideIn = 0;
        his.stuck = { at: { x: r.pos.x, z: r.pos.z }, t: W.first.still };
      });
      expect(leapt, `run ${k}: he leaps`).toBe(true);
      expect(f.run(1, () => r.debug().action !== 'leap'), `run ${k}: he lands`).toBe(true);
      const c = f.w.sim.context(f.seen, FIXED_DT), landed = f.w.sim.time;
      expect([0.15, 1.2, 1.8].map((y) => inPicture(c, { ...r.pos, y: r.pos.y + y })), `run ${k}: in the picture`).toEqual([true, true, true]);
      expect(distXZ(r.pos, f.he), `run ${k}: m from the player`).toBeGreaterThanOrEqual(W.first.clear - 0.05);
      expect(Math.max(Math.abs(r.pos.x), Math.abs(r.pos.z)), `run ${k}: on the ground`).toBeLessThanOrEqual(14);
      expect(f.run(15, () => f.begun.length > 0), `run ${k}: then he begins`).toBe(true);
      expect(f.begun[0].t - landed, `run ${k}: s after he landed`).toBeGreaterThanOrEqual(W.first.calm - 0.02);
      expect(f.begun[0], `run ${k}`).toMatchObject({ shown: true });
    }
  });
  /** He stands at (0, 0) between low walls: his chest is hidden from the camera, he sees over them; every step of his light feet is closed, and
   *  one way out is open, straight along +z, 30 degrees off the way back from the player. (3.2 m from him: from 3.5 m on he would walk out
   *  through it and round to the player by himself; and 0.88 m wide: his light hop, 35 degrees off, goes out through a wider one.) */
  const stall = (k: number, more: Solid[] = []) => {
    const low = (x0: number, z0: number, x1: number, z1: number) => solid(box3(x0, 0, z0, x1, 1.5, z1));
    const f = build([sp(7801 + k * 10, 0, 0, 'wanderer')], {}, P(-1.6, -1.6 * Math.sqrt(3)), [low(-0.84, -1.2, -0.44, 0.9), low(0.44, -1.2, 0.84, 0.9), low(-0.84, -1.2, 0.84, -0.6), ...more]), r = f.r[0];
    f.w.alertAll();
    return { f, r, jumped: () => f.w.events('jump', (p) => p.id === r.id).length > 0 };
  };
  it('walled in and hidden from the player, one way out: after 3 s of that he leaps through it, and neither blade nor shuriken begins for 0.5 s after he has landed, 3 runs', () => {
    // (nothing is set by hand but that he would throw at once. Fails without the leap in notForGood; without quietTo the shuriken comes at once: Sol on 6c32463a)
    for (let k = 0; k < 3; k++) {
      const { f, r, jumped } = stall(k), t0 = f.w.sim.time;
      expect(f.run(8, jumped), `run ${k}: he leaps`).toBe(true);
      expect(f.w.sim.time - t0, `run ${k}: not before 3 s`).toBeGreaterThanOrEqual(W.first.still - 0.05);
      expect(f.begun, `run ${k}`).toEqual([]);
      (r as unknown as { mayThrow: () => boolean }).mayThrow = () => true;
      expect(f.run(1, () => r.debug().action !== 'leap' && r.pos.y < 0.01), `run ${k}: he lands`).toBe(true);
      const landed = f.w.sim.time;
      expect(r.pos.z, `run ${k}: through the way out`).toBeGreaterThan(2);
      expect(distXZ(r.pos, f.he), `run ${k}`).toBeGreaterThanOrEqual(W.first.clear - 0.05);
      expect(f.run(3, () => f.begun.length > 0), `run ${k}: he throws`).toBe(true);
      expect(f.begun[0].t - landed, `run ${k}: s after he landed`).toBeGreaterThanOrEqual(W.first.calm - 0.02);
    }
  });
  it('a beam over the way out, high enough to walk under and too low to leap under: he does not take off, 8 s', () => {
    // (Sol on 6c32463a. Fails without leapLands: the way was judged on foot, and he hung under the beam)
    const { f, r, jumped } = stall(0, [solid(box3(-3, 1.95, 1.6, 3, 2.3, 2.6))]);
    expect(f.run(8, jumped)).toBe(false);
    expect(Math.hypot(r.pos.x, r.pos.z), 'he stood there').toBeLessThan(1.5);
  });
  it('the player is berserk: at the well it moves him not at all; woken 3.5 m from him he gives ground and starts nothing', () => {
    // (at the well: keepPost comes before `combat` in `step`. Woken: fails without giveGround in `combat`, he fights as ever)
    const f = den(0, P(0, 4.5)), r = f.r[0], v = f.w.player.view.bind(f.w.player);
    f.w.player.view = () => ({ ...v(), berserk: true });
    f.run(3, () => expect(distXZ(r.pos, post)).toBeLessThanOrEqual(0.3));
    expect(standsBy(f.w.sim.physics, r)).toBe(true);
    f.hit(r, 'swipe');
    const start = distXZ(r.pos, f.he);
    let far = 0;
    f.run(3, () => void (far = Math.max(far, distXZ(r.pos, f.he))));
    expect(far - start, 'm farther from the player').toBeGreaterThanOrEqual(0.8);
    f.run(1);
    expect(f.tells(S)).toEqual([]);
  });
  it('the battle can be won: the two reds fall one after the other, he joins, and with him it is over', () => {
    // (fails if one who stood by were never counted as fallen, or if the mark of standing by still turned blows after he has joined)
    const f = den(0, P(0, 2)), r = f.r[0], kill = (e: EnemyActor) => expect(f.hit(e, 'heavy', { damage: 999, heavy: true, pierce: true }).killed).toBe(true);
    kill(f.reds[0]);
    expect(f.run(1, () => !standsBy(f.w.sim.physics, r)), 'he joins').toBe(true);
    f.run(1);
    kill(f.reds[1]);
    f.run(1);
    expect(f.won, 'not without him').toEqual([]);
    kill(r);
    f.run(0.1);
    expect(f.won).toEqual([G]);
    expect(f.b.reports()[0].state).toBe('won');
  });
  it('stealth attempt before it begins: he dodges it, alerts, and the reds come', () => {
    // Ronin cannot be assassinated; a rear stealth attempt is dodged (evaded), alerts him, and begins the battle.
    const f = build([sp(S, post.x, post.z, 'wanderer'), sp(7810, -3, 0, 'blade', { yaw: 0 }), sp(7811, 3, 0, 'blade', { yaw: 0 })], { standBy: [{ id: S, fallen: 1 }] }, P(0, 9.3)), r = f.r[0], hp = r.hp();
    expect(f.b.reports()[0].state).toBe('waiting');
    expect(r.canBeAssassinatedBy(f.w.player)).toBe(false);
    expect(f.hit(r, 'swipe')).toMatchObject({ applied: false, damage: 0, killed: false, evaded: true });
    expect(r.hp()).toBe(hp);
    expect(r.awareness()).toBe('alert');
    f.step();
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(f.run(3, () => f.reds.every((e) => e.awareness() === 'alert')), 'both reds are alert').toBe(true);
    expect(f.run(20, () => f.begun.length > 0), 'they fight').toBe(true);
    expect(f.b.reports()[0].state).toBe('fighting');
  });
  it('before the battle has begun a frontal blow hurts him as ever, and he does not stand by in it', () => {
    // (fails if anything here read Battle.standBy itself instead of asking standsBy)
    const f = build([sp(S, 0, 8, 'wanderer', { yaw: Math.PI }), sp(7802, -4, 14, 'blade', { yaw: 0 }), sp(7803, 4, 14, 'blade', { yaw: 0 })], { standBy: [{ id: S, fallen: 1 }] }, P(0, -10)), r = f.r[0], hp = r.hp();
    expect(f.b.reports()[0].state).toBe('waiting');
    expect(f.hit(r, 'swipe').applied).toBe(true);
    expect(r.hp()).toBeLessThan(hp);
    f.step();
    expect(f.b.reports()[0].state).toBe('fighting');
    expect(standsBy(f.w.sim.physics, r)).toBe(false);
  });
  // THE STEP ASIDE, on the Mourners' measures. All from his post, x and z as in the level (109.3, 562.5):
  const floor = P(-12.3, 9), own = [box3(-4.8, 0, -1.5, 1.2, 0, 4.5), box3(-21.3, 0, 3, -3.3, 0, 15)], yard = [box3(-40, 0, -40, 40, 0, 40)];
  const mourners = (he: Vec3, red: Vec3, rules: Rules = {}) => build([sp(S, 0, 0, 'wanderer', { ground: own, yaw: 2.2 }), sp(7802, red.x, red.z, 'blade')], { ground: yard, opening: { quiet: 1.5, first: 7802, alone: 5 }, ...rules }, he);
  const aside = (r: WandererActor) => (r as unknown as { aside: unknown }).aside;
  /** rad between his face and the player. */
  const off = (f: Fight) => Math.abs(angleDiff(f.r[0].yaw, yawToward(f.r[0].pos, f.w.player.pos)));
  it('THE STEP ASIDE as an opening wakes him: to his floor, guard up and his eyes on the player, clear of him, not round behind him in 3 s, nothing begun on the way: 24 openings', () => {
    // (why: the fight must not open with him inside the sword's reach. Fails without goAside: he stays by the grave; going straight he passes
    // a player at (-2.3, 7.5) at 4.7 m; without `flourish = 0` in planAside he stands with his guard down for 0.4 s)
    const comes = [P(-3.8, 15.5), P(-3.1, 11.5), P(-2.3, 7.5), P(-1.5, 5)]; // his way in, from the north
    let there = 0, slowest = 0, backs = 0, both = 0, floors = 0;
    const why: string[] = [];
    for (let k = 0; k < 24; k++) {
      // every other one opens with the player 1.3 to 3.5 m from the ronin, on any side of him; the one red is 3.2 m from the player
      const a = k * 1.9, he = k % 2 ? P(Math.sin(a) * (1.3 + (k % 5) * 0.55), Math.cos(a) * (1.3 + (k % 5) * 0.55)) : comes[(k / 2) % 4];
      const f = mourners(he, P(he.x + 2.5, he.z - 2)), r = f.r[0], from = { ...r.pos };
      const start = distXZ(r.pos, he), n = P((r.pos.x - he.x) / start, (r.pos.z - he.z) / start), least = Math.min(6, start) - 0.15;
      f.w.alertAll();
      const t0 = f.w.sim.time, end = { over: false, t: NaN, d: NaN, there: false, told: 0 };
      let near = Infinity, behind = Infinity, blind = 0, row = 0, longest = 0, open = 0, moved = 0, two = 0;
      f.step();
      f.run(6, () => {
        const t = f.w.sim.time - t0, d = distXZ(r.pos, he), away = t > 0.6 && off(f) > 0.6; // (0.6 s to turn to him)
        if (t <= 0.1 + 1e-6) moved = Math.max(moved, distXZ(r.pos, from));
        if (t <= 5 + 1e-6) {
          // (once he is done and the shared turn has given him the one place near the player, he may come: one of them within 6 m, not nobody)
          if (!end.over || !(r as unknown as { mayClose: boolean }).mayClose) near = Math.min(near, d);
          two = f.w.enemies.filter((e) => e.alive() && distXZ(e.pos, he) < 6 - 0.15).length > 1 && t > 1.5 ? two + 1 / 60 : two;
          longest = Math.max(longest, (row = away ? row + 1 : 0));
          if (r.debug().action === 'none' && r.guard() !== 'deflect') open++;
        }
        if (!end.over) {
          if (t < 3) behind = Math.min(behind, n.x * (r.pos.x - he.x) + n.z * (r.pos.z - he.z));
          if (away) blind++;
          if (aside(r) === null) Object.assign(end, { over: true, t, d, there: distXZ(r.pos, floor) <= 0.7, told: f.tells(S).length });
        }
        return end.over && t >= 5 - 1e-6;
      });
      backs += r.stats.startBacks;
      both = Math.max(both, two);
      if (end.there) {
        there++;
        slowest = Math.max(slowest, end.t);
      }
      const bad = [near < least && `${near.toFixed(1)} m from him within 5 s without the one place near him`, behind <= 0 && 'round behind him', blind > 6 && `${blind} steps without his eyes on him on the way`, longest > 6 && `${longest} such steps in a row within 5 s`,
        open > 0 && `${open} steps with his guard down`, moved < 0.05 && 'stood still for 0.1 s', !(end.d > 6 || end.d >= start + 3) && `ended ${end.d.toFixed(1)} m from him`, end.told > 0 && 'began something', !(end.t <= 5.1) && 'never ended'].filter(Boolean);
      if (bad.length) why.push(`run ${k}, from ${start.toFixed(1)} m: ${bad.join(', ')}`);
      expect(f.run(20, () => f.tells(S).length > 0), `run ${k}: then he fights`).toBe(true);
      floors += r.stats.floors ? 1 : 0;
    }
    console.log(`STEP ASIDE: on his floor in ${there} of 24, the slowest after ${slowest.toFixed(1)} s; the 3 m start back needed as well in ${backs} of 24; both within 6 m for ${both.toFixed(1)} s at the most, 1.5 to 5 s after the beginning; the floor (W.first.still) in ${floors} of 24`);
    expect(floors, 'openings in which nothing but the floor helped him').toBeLessThanOrEqual(2);
    expect(why).toEqual([]);
    expect(there).toBeGreaterThanOrEqual(12);
  });
  it('the player stands between him and his floor and walks after him: he never shows him his back, and then he fights: 6 openings', () => {
    // (fails if goAside left his face to `go`, which turns it the way he walks. Until his first warning: after a draw his back IS the opening)
    for (let k = 0; k < 6; k++) {
      const a = Math.atan2(floor.x, floor.z) + (k - 2.5) * 0.15, q = 2 + k * 0.5, he = P(Math.sin(a) * q, Math.cos(a) * q);
      const f = mourners(he, P(he.x + Math.cos(a) * 3, he.z - Math.sin(a) * 3)), r = f.r[0], t0 = f.w.sim.time;
      f.w.alertAll();
      f.step();
      expect(aside(r), `run ${k}: he steps aside`).not.toBeNull();
      let row = 0, longest = 0;
      const fights = f.run(20, () => {
        if (f.tells(S).length) return true;
        longest = Math.max(longest, (row = f.w.sim.time - t0 > 0.6 && off(f) > PI / 2 ? row + 1 : 0)); // (he stood with his back to him: 0.6 s to turn)
        const d = distXZ(f.he, r.pos), m = Math.min(5 / 60, Math.max(0, d - 1.2));
        f.he.x += ((r.pos.x - f.he.x) / d) * m;
        f.he.z += ((r.pos.z - f.he.z) / d) * m;
        return false;
      });
      expect(longest, `run ${k}: steps in a row with his back to him`).toBeLessThanOrEqual(6);
      expect(fights, `run ${k}: he fights`).toBe(true);
    }
  });
  it('one who stands by does not step aside, struck in the first second either: he joins where he is', () => {
    // (fails without `this.keeps` in planAside. The red notices the player first, as in the game: the battle has begun before the ronin is alert)
    const f = mourners(P(-2, 3), P(0.5, 1), { standBy: [{ id: S, fallen: 1 }] }), r = f.r[0], still = () => expect(aside(r)).toBeNull();
    f.reds[0].notice(f.w.ctx(), { ...f.w.player.pos }, 'group');
    f.run(0.5, still);
    expect(standsBy(f.w.sim.physics, r)).toBe(true);
    expect(f.hit(r, 'swipe').deflected).toBe(true);
    expect(f.run(20, () => (still(), f.tells(S).length > 0)), 'he fights').toBe(true);
  });
  it('the one who has the first turn does not step aside: he attacks first', () => {
    // (fails without `opening.first === this.id` in planAside: all the others would wait for one who walks away)
    const f = mourners(P(-2, 3), P(0.5, 1), { opening: { quiet: 1.5, first: S, alone: 5 } }), r = f.r[0];
    f.w.alertAll();
    expect(f.run(10, () => (expect(aside(r)).toBeNull(), f.begun.length > 0)), 'somebody begins').toBe(true);
    expect(f.begun[0].id).toBe(S);
  });
  it('the level check lets him into a battle', () => {
    // (fails without his entry in BATTLE_READY)
    const f = build([sp(S, 0, 8, 'wanderer'), sp(7802, 4, 9, 'blade')], { standBy: [{ id: S, fallen: 1 }] });
    expect(battleProblems(f.w.sim.level)).toEqual([]);
  });
});

describe('ACTS-SCOPED BRIDGE & PERCH THROW (Lead 43278862)', () => {
  // (acts without a `ground`: the runner's garden, which would make people wait, needs one. The ronin asks for `acts` alone)
  const ACTS: Rules = { acts: [{}] };
  const S = 7801;
  const wall = (x0: number, z0: number, x1: number, z1: number, top: number) => solid(box3(x0, 0, z0, x1, top, z1), 'stone', { slideTop: true });
  const RISE = 0.35, TREAD = 1.5, STEPS = 6, TOP = RISE * (STEPS + 1);
  /** (`hollow`: the deck is a slab 0.3 m thick with room under it, not a block) */
  const bridge = (hollow = false): Solid[] => [
    solid(box3(-20, -1, -20, 25, 0, 30)),
    ...Array.from({ length: STEPS }, (_, i) => solid(box3((STEPS - 1 - i) * TREAD, 0, -2, (STEPS - i) * TREAD, RISE * (i + 1), 2))),
    solid(box3(-4, hollow ? TOP - 0.3 : 0, -2, 0, TOP, 14)),
    wall(7.5, 2, 9, 2.4, 0.95), wall(0, 2, 7.5, 2.4, 6), wall(-4.4, -2.4, 9, -2, 6),
    wall(0, 2.4, 0.4, 14.4, 2.9), wall(-4.4, 14, 0, 14.4, 2.9), wall(-4.4, -2, -4, 14, 2.9),
  ];
  it('a bridge the planner does not know: in acts he walks up its ramp by the walk links, within 8 s; without acts the graph is never asked', () => {
    // (fails without walkLinks: he holds off below. The terrain lies 6 m under the basin's slab, so the planner, which knows floors up to 4.5 m over
    // it, has none here. Treads of 0.35 m, x 9 down to 0, then the deck, round the corner to the player. The solids beside ramp and deck leave no
    // room to hop or climb up from the slab, nobody stands on them (slideTop), and those along the deck hide him from the ronin's straight way)
    const cross = (rules: Rules) => {
      WandererActor.resetNavFallbacks();
      const f = build([sp(S, 10.3, 0, 'wanderer', { yaw: Math.atan2(-12.3, 11.5) })], rules, P(-2, 11.5, TOP), bridge(), { terrain: terrainFromFn(-80, -80, 1, 161, 161, () => -6) });
      expect(f.r[0].pos.y, 'he starts in the basin').toBeCloseTo(0, 1);
      f.w.alertAll();
      return { up: f.run(8, () => f.r[0].view().grounded && f.r[0].pos.y >= TOP - 0.05), n: WandererActor.navFallbacks };
    };
    try {
      const on = cross(ACTS), off = cross({});
      expect(on.n, 'ways by the graph').toBeGreaterThan(0);
      expect(on.up, 'on the deck').toBe(true);
      expect(off, 'without acts').toEqual({ up: false, n: 0 });
    } finally {
      WandererActor.resetNavFallbacks();
    }
  });
  /** The player on a perch 3 m high, the ronin 11 m off below it, and a mate up there who does nothing but what the row says of him. */
  const perched = (rules: Rules, awareness: 'alert' | 'unaware' = 'alert') => {
    const f = build([sp(S, 0, 11, 'wanderer'), sp(7802, 1.6, 0, 'blade', { pos: P(1.6, 0, 3) })], rules, P(0, 0, 3), [solid(box3(-2.3, 0, -1.2, 2.3, 3, 1.2))]);
    const red = f.reds[0], view = red.view.bind(red), mate = { warns: false };
    red.update = () => {};
    red.awareness = () => awareness;
    red.view = () => ({ ...view(), telegraph: mate.warns ? 'slash' : undefined });
    f.r[0].notice(f.w.ctx(), { ...f.w.player.pos }, 'group');
    return { f, mate, thrown: () => f.w.events('enemyTelegraph', (p) => p.enemyId === S && p.kind === 'throw').map((e) => e.time) };
  };
  it('the player on a perch, an alert mate beside him: in acts only a warning of the mate, open or up to 2 s old, holds the shuriken back; without acts his being there does', () => {
    // (the first part fails without the rule of acts in mayThrow: he never throws; the second without `mateWarnAt`: he throws as the warning ends)
    const idle = perched(ACTS);
    expect(idle.f.run(4, () => idle.thrown().length > 0), 'in acts, the mate idle: he throws').toBe(true);

    const busy = perched(ACTS);
    busy.mate.warns = true;
    busy.f.run(5);
    expect(busy.thrown(), 'the warning open').toEqual([]);
    const ended = busy.f.w.sim.time;
    busy.mate.warns = false;
    expect(busy.f.run(4, () => busy.thrown().length > 0), 'the warning long over: he throws').toBe(true);
    expect(busy.thrown()[0] - ended, 's after the warning').toBeGreaterThanOrEqual(2 - 2 * FIXED_DT);

    const plain = perched({});
    plain.f.run(8);
    expect(plain.thrown(), 'without acts, the mate idle but alert').toEqual([]);
    const alone = perched({}, 'unaware');
    expect(alone.f.run(4, () => alone.thrown().length > 0), 'without acts, the mate unaware: it was he who held it back').toBe(true);
  });
  it('walkLinks defers while a red ninja holds the shared nav search: 12 reds beside the ronin all finish their searches and the ronin still climbs', () => {
    WandererActor.resetNavFallbacks();
    const reds = Array.from({ length: 12 }, (_, i) => sp(7810 + i, 8 + (i % 4) * 1.2, -3 + Math.floor(i / 4) * 1.5, 'blade'));
    const f = build([sp(S, 10.3, 0, 'wanderer', { yaw: Math.atan2(-12.3, 11.5) }), ...reds], ACTS, P(-2, 11.5, TOP), bridge(), { terrain: terrainFromFn(-80, -80, 1, 161, 161, () => -6) });
    f.w.alertAll();
    const nav = navFor(f.w.sim.physics);
    let cleared = 0;
    const origRoute = nav.route.bind(nav);
    nav.route = (...args: Parameters<typeof nav.route>) => {
      if (nav.pendingAsker(f.w.sim.time) !== -1) cleared++;
      return origRoute(...args);
    };
    try {
      const up = f.run(10, () => f.r[0].view().grounded && f.r[0].pos.y >= TOP - 0.05 && f.reds.every((r) => r.pos.y >= TOP - 0.5));
      expect(cleared, 'nav.route never called while a red holds pending').toBe(0);
      expect(WandererActor.navFallbacks, 'ronin still took walkLinks once free').toBeGreaterThan(0);
      expect(f.r[0].pos.y, 'ronin climbed onto the deck').toBeGreaterThanOrEqual(TOP - 0.05);
      expect(f.reds.filter((r) => r.pos.y >= TOP - 0.5).length, 'all 12 reds reached the deck').toBe(12);
      void up;
    } finally {
      WandererActor.resetNavFallbacks();
    }
  });

  // THE ARENA (the Lead, 25 Dec): the open act's ground is x -10..10, its strip ends at x 14, and beyond it the next act's ground is still ground of
  // the battle, so that nothing but the arena holds him at 14
  const ACT = box3(-10, -5, -10, 10, 30, 10), NEXT = box3(10, -5, -10, 40, 30, 10), STRIP = 4, END = ACT.max.x + STRIP;
  const quarters = (id: number, at: Vec3, he: Vec3, arrived = true): Fight => {
    const f = build([sp(id, at.x, at.z, 'wanderer')], { ground: [ACT, NEXT], strip: STRIP, acts: [{ ground: [ACT] }, { ground: [NEXT] }] }, he, [], {}, false);
    setActiveActGround(f.w.sim.physics, G, [ACT]);
    if (arrived) setArrivedInAct(f.w.sim.physics, G, new Set([id]));
    return f;
  };
  it('the player on the outer edge of the strip for 30 s: he never leaves it, and warns and lands at least as often as one the arena does not hold, 4 pairs', () => {
    const fight = (id: number, arrived: boolean) => {
      const f = quarters(id, P(4, 0), P(END - 0.05, 0), arrived), r = f.r[0];
      let out = 0;
      f.w.alertAll();
      f.run(30, () => void (out += Math.abs(r.pos.x) > END + 1e-6 || Math.abs(r.pos.z) > END + 1e-6 ? 1 : 0));
      return { out, warned: f.tells(id).length, landed: f.w.events('hit', (p) => p.attackerId === id && p.targetId === f.w.player.id).length };
    };
    const held = { warned: 0, landed: 0 }, free = { out: 0, warned: 0, landed: 0 };
    for (let k = 0; k < 4; k++) {
      const a = fight(S + k * 10, true), b = fight(S + k * 10, false);
      expect(a.out, `pair ${k}: steps beyond the strip`).toBe(0);
      held.warned += a.warned;
      held.landed += a.landed;
      free.out += b.out;
      free.warned += b.warned;
      free.landed += b.landed;
    }
    expect(free.out, 'the control: without the arena he goes out there').toBeGreaterThan(0);
    expect(free.landed, 'the control: he lands').toBeGreaterThan(0);
    expect(held.warned, 'warnings').toBeGreaterThanOrEqual(free.warned);
    expect(held.landed, 'hits').toBeGreaterThanOrEqual(free.landed);
  });
  it('set 3 m beyond the strip, the player beside him out there or just inside its edge: no warning out there, and back within 3 s, 8 runs', () => {
    // (beside him the player is in his cut's reach, where `comeIn` leaves it to `combat`)
    for (let k = 0; k < 8; k++) {
      const id = S + k * 10, f = quarters(id, P(6, 0), P(END - 0.5, 0)), r = f.r[0], why = `run ${k}`;
      const inside = () => inArena(f.w.sim.physics, r, r.pos.x, r.pos.z, r.pos.y);
      f.w.alertAll();
      f.run(0.6 + k * 0.2);
      expect(f.run(6, () => r.debug().action === 'none' && r.view().grounded), `${why}: between two attacks`).toBe(true);
      Object.assign(r.pos, P(END + 3, 0));
      Object.assign(f.he, k % 2 ? P(END - 0.1, 1.5) : P(END + 3, 1.8));
      Object.assign(f.w.player.pos, f.he);
      f.w.alertAll(); // (he knows where the player is, across the edge too)
      expect(inside(), `${why}: he is out`).toBe(false);
      let begun = 0, n = f.tells(id).length;
      const back = f.run(3, () => {
        const m = f.tells(id).length;
        begun += m - n; // (the step on which he comes in counts too: it was decided out there)
        n = m;
        return inside();
      });
      expect(begun, `${why}: warnings out there`).toBe(0);
      expect(back, `${why}: back within 3 s`).toBe(true);
    }
  });
  it('on the deck, the player right under him: down the ramp by the walk links, within 8 s, whether the planner knows the floor below or not', () => {
    // (terrain 6 m under the slab: the planner has no floor there. 0.1 m under it: it has one, takes him for standing on it, and would call him arrived)
    try {
      for (const land of [-6, -0.1]) {
        WandererActor.resetNavFallbacks();
        const f = build([sp(S, -1.3, 0, 'wanderer', { pos: P(-1.3, 0, TOP) })], ACTS, P(-1, 0), bridge(true), { terrain: terrainFromFn(-80, -80, 1, 161, 161, () => land) }), r = f.r[0], why = `terrain at ${land}`;
        expect(r.pos.y, `${why}: he starts on the deck`).toBeCloseTo(TOP, 1);
        expect(distXZ(r.pos, f.w.player.pos), `${why}: m from the player, seen from above`).toBeLessThanOrEqual(0.5);
        // (told again and again where the player is, as the garden's runner does: through the deck he sees nobody)
        const down = f.run(8, () => (f.w.alertAll(), r.view().grounded && r.pos.y <= 0.5));
        expect(WandererActor.navFallbacks, `${why}: ways by the graph`).toBeGreaterThan(0);
        expect(down, `${why}: down`).toBe(true);
      }
    } finally {
      WandererActor.resetNavFallbacks();
    }
  });
});
