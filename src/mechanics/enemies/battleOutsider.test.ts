// WHOEVER CAN HURT HIM, HE CAN HURT (the Lead's rule, shared/battle.ts hitCrossesEdge): a battle's edge turns the player's hits only for an enemy who
// himself keeps to it. Here every class a level may author is staged as an OUTSIDER; as MEMBERS only the reds. A member of a class without its part
// could strike across the edge while the answer is turned: that such a battle cannot be placed is battleProblems' doing (BATTLE_READY), and these rows
// rely on it. Nobody lifts the one without the other.
import { describe, expect, it } from 'vitest';
import { BOSS_ORDER, FIXED_DT, type Actor, type HitKind, type Level, type SimContext } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { arena, at, bladeSpawn, flatLevel, ROSTER } from '../archer/testkit';
import type { Player } from '../player';
import { battleProblems, hitCrossesEdge, setBattleAsleep, setBattleWon } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { canSee, findAssassinationTarget } from '../shared/perception';
import { isWisp } from '../wisp';
import { Battles } from './battle';
import { squadFor } from './squad';

const PI = Math.PI, G = 78, OUT = 7901, IN = 7801;
type Cls = keyof typeof ROSTER;
const CLASSES = Object.keys(ROSTER) as Cls[];
/** Has this class its part (BATTLE_READY)? Asked of the level check, so that a class which joins the list changes sides here by itself. */
const hasPart = (cls: Cls): boolean => {
  const l: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4 }] };
  l.spawns.enemies = [bladeSpawn(IN, at(0, 0, 0), 0, { groupId: G, class: cls })];
  return !battleProblems(l).some((p) => p.includes('no part of its own'));
};
const READY = CLASSES.filter(hasPart), OTHERS = CLASSES.filter((c) => !hasPart(c));

/** The ground is x -12 … 12, z 0 … 22, its one member far back at z 20; an outsider of `cls` at `e`, the player at `he`. `known` false: the level has no spawn
 *  of his, so nobody knows his class, and he keeps to no edge (shared/battle.ts keepsToEdge). */
const build = (cls: Cls, e: Vec3, he: Vec3, wisps = false, known = true) => {
  const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground: [box3(-12, 0, 0, 12, 0, 22)], ...(wisps ? { wisps: { from: at(0, 0, 12) } } : {}) }] };
  const spawns = [bladeSpawn(OUT, e, he.z < e.z ? PI : 0, { groupId: 79, class: cls }), bladeSpawn(IN, at(0, 0, 20), 0, { groupId: G })];
  level.spawns.enemies = known ? spawns : spawns.slice(1);
  const w = arena(spawns, he, { level, player: 'real' });
  return { w, player: w.player as Player, out: w.enemies[0], member: w.enemies[1] };
};
type Stage = ReturnType<typeof build>;
/** Everybody held where the row wants him, he whole, for up to `secs`; `each` may end it. */
const held = (s: Stage, he: Vec3, e: Vec3 | null, secs: number, each: () => boolean | void) => {
  for (let i = 0; i < Math.round(secs * 60); i++) {
    s.player.health.hp = s.player.health.max;
    Object.assign(s.player.pos, he);
    if (e) Object.assign(s.out.pos, e);
    s.w.step();
    Object.assign(s.player.pos, he);
    if (e) Object.assign(s.out.pos, e);
    if (each() === true) return true;
  }
  return false;
};
/** Third-person chase camera behind `he` looking at `target` (needed for classes like sorceress that require wholeOnScreen). */
const eyeAt = (he: Vec3, target: Vec3, move?: { x: number; y: number }) => {
  const yaw = Math.atan2(target.x - he.x, target.z - he.z);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  return { ...emptyInput(), ...(move ? { move } : {}), cameraYaw: yaw, cameraPitch: -0.1, cameraPos: { x: he.x - sy * 6, y: he.y + 2.4, z: he.z - cy * 6 }, aimDir: { x: sy, y: 0, z: cy } };
};
const hit = (s: Stage, target: Actor, kind: HitKind, damage: number, from?: Vec3) =>
  deliverHit(s.w.ctx(), target, { ...makeHit(s.player, target, { kind, damage, knockback: 0 }), ...(from ? { thrownFrom: { ...from } } : {}) });

describe.each(OTHERS)('an outsider of a class without its part: %s', (cls) => {
  it.each([['both on the ground', at(0, 0, 3), at(0, 0, 5)], ['he just inside, it a step outside', at(0, 0, 0.7), at(0, 0, -0.9)]] as const)('%s: his blows and throws count, 20 of 20', (_n, he, e) => {
    // GUARDS shared/battle.ts hitCrossesEdge(): `keepsToEdge(...)`
    for (let k = 0; k < 20; k++) for (const kind of ['swipe', 'shuriken'] as const) {
      const x = -10 + k, s = build(cls, at(x, e.y, e.z), at(x, he.y, he.z));
      // (tried each step: a white between two portals has no body, a heavy's guard answers `deflected`, which an edge never does)
      const counts = held(s, at(x, he.y, he.z), at(x, e.y, e.z), 3, () => {
        const hp = s.out.hp(), r = hit(s, s.out, kind, 5, kind === 'shuriken' ? s.player.pos : undefined);
        return r.applied || r.deflected === true || s.out.hp() < hp;
      });
      expect(counts, `run ${k}, ${kind}`).toBe(true);
    }
  });
  it('on the ground it can be killed', () => {
    const s = build(cls, at(0, 0, 5), at(0, 0, 3));
    const dead = held(s, at(0, 0, 3), at(0, 0, 5), 8, () => {
      for (const kind of ['swipe', 'shuriken', 'fire', 'spin'] as const) hit(s, s.out, kind, 999);
      return s.out.hp() <= 0;
    });
    expect(dead).toBe(true);
  });
});

describe.each(OTHERS)('beside a battle he answers as anywhere: %s', (cls) => {
  // GUARDS shared/battle.ts edgeBetween(): `keepsToEdge(...)`. Without it he does not see the player who stands just inside the edge and throws at him (the Lead 859f8e5e).
  /** Posted 8 m outside, turned to him; the player just inside with a clear line, a star every 3 s for 20 s. Nobody else is there, so that only the edge can make a difference. */
  const beside = (k: number, battle: boolean) => {
    const x = k - 10, he = at(x, 0, 0.7), level: Level = { ...flatLevel(), ...(battle ? { battles: [{ groupId: G, gap: 0.4, ground: [box3(-12, 0, 0, 12, 0, 22)] }] } : {}) };
    const spawns = [bladeSpawn(OUT + k, at(x + (k % 5) - 2, 0, -8), 0, { groupId: 79, class: cls })];
    level.spawns.enemies = spawns;
    const w = arena(spawns, he, { level, player: 'real' }), e = w.enemies[0], player = w.player as Player, trace: string[] = [];
    let alert = Infinity, warned = Infinity, hits = 0;
    for (let i = 0; i < 20 * 60; i++) {
      player.health.hp = player.health.max;
      Object.assign(player.pos, he);
      if (i % 180 === 0) { const r = deliverHit(w.ctx(), e, { ...makeHit(player, e, { kind: 'shuriken', damage: 1, knockback: 0 }), thrownFrom: { ...he } }); if (r.applied || r.deflected) hits++; }
      w.step(cls === 'sorceress' ? eyeAt(player.pos, e.pos) : undefined);
      const v = e.view(), t = (i + 1) / 60;
      if (e.awareness?.() === 'alert') alert = Math.min(alert, t);
      if (v.telegraph) warned = Math.min(warned, t);
      trace.push(JSON.stringify([e.pos, e.hp(), v.anim, e.awareness?.(), !!v.telegraph]));
    }
    return { alert, warned, hits, trace };
  };
  it('the player just inside the edge, a star every 3 s: he knows him and warns as soon as without a battle, step for step, 20 of 20', () => {
    const rows = Array.from({ length: 20 }, (_, k) => ({ with: beside(k, true), without: beside(k, false) }));
    const say = (f: (r: (typeof rows)[0]) => number) => { const v = rows.map(f).sort((a, b) => a - b); return `${v[10].toFixed(1)} / ${v[19].toFixed(1)} s`; };
    const same = rows.filter((r) => r.with.trace.every((l, i) => l === r.without.trace[i])).length;
    console.log(`EDGE beside, ${cls}: alert ${say((r) => r.with.alert)} (without a battle ${say((r) => r.without.alert)}), first warning ${say((r) => r.with.warned)} (${say((r) => r.without.warned)}), warned within 3 s in ${rows.filter((r) => r.with.warned <= 3).length} (${rows.filter((r) => r.without.warned <= 3).length}) of 20, stars that landed ${rows.reduce((n, r) => n + r.with.hits, 0)} (${rows.reduce((n, r) => n + r.without.hits, 0)}), the same step for step ${same} of 20`);
    expect(rows.every((r) => r.with.hits > 0), 'the first star lands').toBe(true);
    expect(same).toBe(20);
  }, 120_000);
});

describe.each(CLASSES)('a member of a sleeping battle neither notices him nor is hit: %s', (cls) => {
  it.each([['with a ground', true], ['without one', false]] as const)('%s', (_n, ground) => {
    // GUARDS shared/battle.ts edgeBetween(): the sleep is asked apart from keepsToEdge (a battle without a ground can sleep too: the boss coder 9563a1ba)
    const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ...(ground ? { ground: [box3(-12, 0, 0, 12, 0, 22)] } : {}) }] };
    const spawns = [bladeSpawn(IN, at(0, 0, 12), PI, { groupId: G, class: cls })];
    level.spawns.enemies = spawns;
    const w = arena(spawns, at(0, 0, 4), { level, player: 'real' }), e = w.enemies[0], player = w.player as Player;
    const eyes = { range: 20, halfAngleDeg: 180, upDeg: 80, downDeg: 80, eyeHeight: 1.6 };
    const sees = () => canSee(w.ctx(), e as Actor & { yaw: number }, player, eyes).seen;
    expect(sees(), 'awake he sees').toBe(true);
    setBattleAsleep(w.sim.physics, G, true);
    expect(sees(), 'asleep he does not').toBe(false);
    for (const kind of ['swipe', 'shuriken'] as const) expect(hit({ w, player, out: e, member: e }, e, kind, 5, player.pos).applied, `asleep, ${kind}`).toBe(false);
  });
});

describe('whoever goes in the middle of his warning gives the shared turn back in that same step', () => {
  // GUARDS each class's own way of letting go: `turn.drop` in its retire (the red and the ronin: Squad.leave) and its settleTurn once it is dead. Without it nobody else begins until
  // the attack's latest end (Sol on the sorcerer; the Lead 294fb69d). A class that joins BATTLE_READY is asked by itself; the knight has his part and is not listed yet.
  // (Only in the WARNING, before anything of his flies: what is already in the air may keep the turn until it is down.)
  const PARTS = [...new Set<Cls>([...READY, 'heavy'])], NEXT = IN + 1, GAP = 0.4;
  it.each(PARTS.flatMap((cls) => (['taken out by the game', 'killed by the player'] as const).map((how) => ({ cls, how }))))('$cls, $how: the turn is free, and the next one warns after the usual gap', ({ cls, how }) => {
    const he = at(0, 0, 0), level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: GAP }] };
    const spawns = [bladeSpawn(IN, at(0, 0, 8), PI, { groupId: G, class: cls }), bladeSpawn(NEXT, at(4, 0, 9), PI, { groupId: G })];
    level.spawns.enemies = spawns;
    const w = arena(spawns, he, { level, player: 'real' }), e = w.enemies[0], s: Stage = { w, player: w.player as Player, out: e, member: e }, turn = squadFor(w.sim.physics, G).turn!;
    w.alertAll();
    expect(held(s, he, null, 25, () => turn.current() === IN && !!e.view().telegraph && (how !== 'killed by the player' || e.alive())), 'he warns, and the turn is his').toBe(true);
    const t = w.sim.time;
    if (how === 'killed by the player') {
      for (const kind of ['shuriken', 'swipe', 'fire', 'spin'] as const) if (e.hp() > 0) hit(s, e, kind, 999, he);
      expect(e.hp(), 'dead').toBeLessThanOrEqual(0);
    } else {
      (e as unknown as { retire(ctx: SimContext): void }).retire(w.ctx());
      w.sim.actors.splice(w.sim.actors.indexOf(e), 1);
    }
    held(s, he, null, FIXED_DT, () => {});
    expect(turn.current(), 'free in that same step').not.toBe(IN);
    const next = () => w.events('enemyTelegraph', (p) => p.enemyId === NEXT).map((l) => l.time).filter((x) => x > t - 1e-9)[0];
    expect(held(s, he, null, 8, () => next() !== undefined), 'the next one goes on').toBe(true);
    expect(next(), 'after the usual gap').toBeGreaterThanOrEqual(t + GAP - FIXED_DT - 1e-6);
    expect(turn.stats).toMatchObject({ overran: 0, clashes: 0 });
  });
});

describe('a class may have its part only if its own looks ask for it', () => {
  // GUARDS BATTLE_READY against a class that hands canSee a bare place instead of its actor (as king.ts does): nobody knows it there, so it would see across every
  // edge while a hit on it is turned (Perf cbb0f941, the Lead 8f3684f7). Played with its own AI, not asked of canSee.
  it.each(READY)('%s, an outsider 8 m off with him in full view just inside: blind to him for 6 s AND untouchable; without the battle he is seen, and hit', (cls) => {
    for (const battle of [true, false]) {
      const he = at(0, 0, 0.7), post = at(0, 0, -8), level: Level = { ...flatLevel(), ...(battle ? { battles: [{ groupId: G, gap: 0.4, ground: [box3(-12, 0, 0, 12, 0, 22)] }] } : {}) };
      const spawns = [bladeSpawn(OUT, post, 0, { groupId: 79, class: cls })];
      level.spawns.enemies = spawns;
      const w = arena(spawns, he, { level, player: 'real' }), s: Stage = { w, player: w.player as Player, out: w.enemies[0], member: w.enemies[0] };
      const noticed = held(s, he, null, 6, () => w.enemies[0].awareness?.() === 'alert');
      expect(noticed, battle ? 'beside the battle' : 'the control').toBe(!battle);
      if (!battle && cls === 'sorcerer') held(s, he, null, 8, () => !!s.out.view().telegraph);
      const r = hit(s, s.out, 'shuriken', 5, he);
      expect(r.applied || r.deflected === true, battle ? 'beside the battle' : 'the control').toBe(!battle);
    }
  });
  it('no boss has one yet', () => {
    const ready = BOSS_ORDER.filter((boss) => {
      const l: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4 }] };
      l.spawns.enemies = [{ id: IN, kind: 'shogun', boss, pos: at(0, 0, 0), yaw: 0, groupId: G }];
      return !battleProblems(l).some((p) => p.includes('no part of its own'));
    });
    expect(ready, 'a boss with a part: stage him in the row above first (the Bandit King hands canSee { pos, yaw }: he has to pass his actor)').toEqual([]);
  });
});

describe('those who keep to it are spared across it, as before', () => {
  it('one of another group whose class has its part, and a member, he on the other side: every blow and throw is turned; on the same side it counts', () => {
    expect(READY).toContain('blade');
    for (const cls of READY) for (const kind of ['swipe', 'shuriken', 'fire'] as const) {
      const s = build(cls, at(0, 0, -0.9), at(0, 0, 0.7)), counts = (r: ReturnType<typeof hit>) => r.applied || r.deflected === true;
      held(s, at(0, 0, 0.7), at(0, 0, -0.9), 0.2, () => {});
      expect(counts(hit(s, s.out, kind, 5)), `the outsider, ${cls}, ${kind}`).toBe(false);
      Object.assign(s.player.pos, at(0, 0, -2));
      Object.assign(s.out, { yaw: PI }); // A frontal hit isolates the edge from a rear dodge or warp.
      expect(counts(hit(s, s.out, kind, 5)), `${cls}, ${kind}, both outside`).toBe(true);
      expect(hit(s, s.member, kind, 5), `the member, ${kind}`).toMatchObject({ applied: false });
      Object.assign(s.player.pos, at(0, 0, 18));
      expect(hit(s, s.member, kind, 5).applied, 'both on it').toBe(true);
    }
  });
  it('a wisp the battle has raised is its own: he outside, it on the ground, his throw is turned; from inside it counts', () => {
    // GUARDS keepsToEdge(): the first line (a wisp has no spawn in the level)
    const s = build('blade', at(0, 0, -30), at(0, 0, 14), true), b = new Battles(s.w.sim.level);
    const wisp = () => s.w.sim.actors.find((a) => isWisp(a) && a.alive());
    s.member.notice(s.w.ctx(), { ...s.player.pos }, 'group');
    held(s, at(0, 0, 14), at(0, 0, -30), 15, () => { b.step(s.w.ctx()); return !!wisp(); });
    const w = wisp()!;
    expect(w, 'one has risen').toBeDefined();
    held(s, at(0, 0, 14), at(0, 0, -30), 1.5, () => void b.step(s.w.ctx()));
    Object.assign(s.player.pos, at(0, 0, -2));
    expect(hitCrossesEdge(s.w.ctx(), w, s.player.id, { ...s.player.pos })).toBe(true);
    expect(hit(s, w, 'shuriken', 5, s.player.pos).applied, 'from outside').toBe(false);
    Object.assign(s.player.pos, at(0, 0, 14));
    expect(hitCrossesEdge(s.w.ctx(), w, s.player.id, { ...s.player.pos }), 'from inside').toBe(false);
  });
});

describe('an arrow across the edge', () => {
  it('an archer outside looses at him outside, he steps onto the ground: it lands there, and his answer from the ground is turned (archer keeps to the edge)', () => {
    // GUARDS shared/battle.ts hitCrossesEdge(): `keepsToEdge(...)`, for the class whose hits cross an edge most easily
    let arrows = 0;
    for (let k = 0; k < 10; k++) {
      const x = k - 5, bow = at(x, 0, -14), s = build('archer', bow, at(x, 0, -1.5));
      let he = at(x, 0, -1.5);
      s.out.notice(s.w.ctx(), { ...s.player.pos }, 'group');
      for (let i = 0; i < 12 * 60; i++) {
        s.player.health.hp = s.player.health.max;
        Object.assign(s.player.pos, he);
        Object.assign(s.out.pos, bow);
        s.w.step();
        if (s.w.releases(OUT).length) he = at(x, 0, 0.6); // (it is in the air: he goes on, over the edge)
        if (!s.w.arrowHits().length) continue;
        arrows++;
        expect(s.player.pos.z, `run ${k}: on the ground`).toBeGreaterThan(0);
        expect(hit(s, s.out, 'shuriken', 5, s.player.pos).applied, `run ${k}: his answer is turned`).toBe(false);
        break;
      }
    }
    console.log(`EDGE arrows from outside that landed on him on the ground: ${arrows} of 10`);
    expect(arrows).toBeGreaterThan(0);
  }, 60_000);
});

describe('once it is won', () => {
  it('nothing remembered from before spares anyone: a red from outside and a member are hit across it as anywhere', () => {
    // GUARDS keepsToEdge(): that only WHO he is is kept, not whether an edge is there
    const s = build('blade', at(0, 0, -0.9), at(0, 0, 0.7)), sides = [[s.out, at(0, 0, 0.7)], [s.member, at(0, 0, -2)]] as const;
    held(s, at(0, 0, 0.7), at(0, 0, -0.9), 0.1, () => {});
    for (const won of [false, true]) {
      setBattleWon(s.w.sim.physics, G, won);
      for (const [target, he] of sides) {
        Object.assign(s.player.pos, he);
        for (const kind of ['swipe', 'shuriken'] as const) expect(hit(s, target, kind, 1).applied, `${target.id}, ${kind}, ${won ? 'won' : 'not won'}`).toBe(won);
      }
    }
  });
});

describe('the assassination asks the same question', () => {
  it('across the edge: an ordinary enemy can be, a red of another group and a member cannot', () => {
    // GUARDS shared/perception.ts findAssassinationTarget(): hitCrossesEdge
    // (he sneaks up from behind: `z` his place, its back to him 1.2 m on; the member's side is z > 0)
    const found = (cls: Cls, member: boolean, z: number, known = true) => {
      const e = at(0, 0, member ? z + 1.2 : z - 1.2), he = at(0, 0, z), s = build(cls, member ? at(0, 0, -30) : e, he, false, known), t = member ? s.member : s.out;
      for (let i = 0; i < 30; i++) {
        Object.assign(s.player.pos, he);
        Object.assign(t.pos, e);
        Object.assign(t, { yaw: member ? 0 : PI });
        s.w.step(s.w.input(['sneak']));
      }
      Object.assign(s.player.pos, he);
      Object.assign(t.pos, e);
      return findAssassinationTarget(s.w.ctx(), s.player)?.target.id ?? null;
    };
    expect(found('blade', false, -1), 'the control, both outside').toBe(OUT);
    expect(found('blade', true, 2), 'the control, both on the ground').toBe(IN);
    // (every class that can be assassinated has its part by now: the ordinary enemy is one the level does not know)
    expect(found('blade', false, 0.6, false), 'an ordinary enemy, across it').toBe(OUT);
    expect(found('bandit', false, 0.6), 'a bandit, across it').toBeNull();
    expect(found('blade', false, 0.6), 'a red of another group, across it').toBeNull();
    expect(found('blade', true, -0.6), 'a member, across it').toBeNull();
  });
});

describe('THE RULE', () => {
  it('every class, staged at an edge from both sides: in no step does its hit land on him while his on it would be turned', () => {
    const landed: Record<string, number> = {};
    const stages: [string, Vec3, Vec3][] = [
      ['he just inside, it just outside', at(0, 0, 0.6), at(0, 0, -1.4)],
      ['he just inside, it far outside', at(0, 0, 0.6), at(0, 0, -9)],
      ['he just outside, it on the ground', at(0, 0, -0.6), at(0, 0, 1.4)],
      ['both on it', at(0, 0, 3), at(0, 0, 6)],
      // (nobody from outside sees him ON the ground, wherever he stands himself: an archer looses only at him outside it)
      ['he just outside, it on the ground 14 m off (an archer shoots)', at(0, 0, -1), at(0, 0, 13)],
    ];
    for (const cls of CLASSES) for (const [name, he, e] of stages) {
      const s = build(cls, e, he);
      let seen = 0;
      for (let i = 0; i < 12 * 60; i++) {
        // (the archer once, and held at his distance: called anew every second he would never finish his draw)
        const shoots = name.includes('archer');
        if (shoots) Object.assign(s.out.pos, e);
        if (shoots ? i === 0 : i % 60 === 0) s.out.notice(s.w.ctx(), { ...s.player.pos }, 'group');
        s.player.health.hp = s.player.health.max;
        Object.assign(s.player.pos, he); // (he runs on the spot along the edge: they hear him)
        // (but he stands still for the archer: it aims ahead of one who runs, and he is held to his place)
        s.w.step(cls === 'sorceress' ? eyeAt(s.player.pos, s.out.pos, shoots ? undefined : { x: i % 120 < 60 ? 1 : -1, y: 0 }) : shoots ? emptyInput() : { ...emptyInput(), move: { x: i % 120 < 60 ? 1 : -1, y: 0 } });
        const hits = s.w.events('hit', (h) => h.targetId === s.player.id && h.attackerId !== s.player.id);
        for (const h of hits.slice(seen)) {
          const by = s.w.sim.actors.find((a) => a.id === h.p.attackerId);
          if (!by) continue;
          landed[cls] = (landed[cls] ?? 0) + 1;
          expect(hitCrossesEdge(s.w.ctx(), by, s.player.id), `${cls}, ${name}, step ${i}: he may answer`).toBe(false);
        }
        seen = hits.length;
      }
    }
    console.log('EDGE hits landed on him, per class:', JSON.stringify(landed));
    for (const c of OTHERS) expect(landed[c] ?? 0, `${c} does strike him here: the row asks something`).toBeGreaterThan(0);
  }, 120_000);
});
