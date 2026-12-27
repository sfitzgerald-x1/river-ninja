// THE SORCERESS IN A HEART BATTLE (Level.battles): the shared turn in one lane and in two, being called off and started over, the edge of its ground, standing
// by on her balcony, and her entrance as the keeper of the garden's act 4 (`enter`, `skipEnter`). Real reds, whites and wisps, the real player on his spot and
// the game's camera on her. What reaches him is read where all of it arrives, his receiveHit, so that a blow his mercy refuses counts too.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type HitInfo, type HitKind, type Level, type NinjaClass, type SimContext } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { CALLS, buildCourt, COURT, herSpawn, PERCH } from '../../poc/sorceress/level';
import { PRESSURE } from '../archer/pressure';
import { createNinja, squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { createPhantom } from '../phantom';
import { battleProblems, onGround, setCompanyWaits } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { byClass, spawnEnemies } from '../shared/enemy';
import { SharedTurn, TURN } from '../shared/turn';
import { SORCERER } from '../sorcerer';
import { wholeOnScreen } from '../sorcerer/spells';
import { arena, solid, spawn } from '../sorcerer/testkit';
import { GardenWisps } from '../wisp';
import { createSorceress, SorceressActor } from './index';
import { SORCERESS } from './spells';
import { at, duel, flat, unsigned, waving, type Duel, type DuelOptions } from './testkit';

const G = 90, HER = 9004, GAP = 0.4;
const GROUND = [box3(-20, 0, -20, 20, 0, 20)];
const say = (s: string) => console.log(`[sorceress battle] ${s}`);
const clean = (t: SharedTurn, why = '') => expect(t.stats, why).toMatchObject({ overran: 0, clashes: 0 });
const casts = (s: SorceressActor): number => s.stats.casts.lights + s.stats.casts.burst + s.stats.casts.wave;
/** The step's context as the game has it, with the player's camera. */
const eye = (w: Duel['w'], yaw: number): SimContext => w.sim.context({ ...emptyInput(), cameraYaw: yaw, cameraPitch: w.rig.pitch, cameraPos: { ...w.rig.position }, aimDir: w.rig.forward() }, FIXED_DT);

// ---------------------------------------------------------------- several of them, the player on his spot
type Rules = Partial<Omit<Battle, 'groupId' | 'gap'>>;
const one = (id: number, pos: Vec3, cls: NinjaClass, extra: Partial<EnemySpawn> = {}): EnemySpawn => spawn(id, pos, Math.PI, { groupId: G, ...extra }, cls);
function build(enemies: EnemySpawn[], rules: Rules, he: Vec3, solids: Level['solids'] = []) {
  const level = flat({ solids, extra: { battles: [{ groupId: G, gap: GAP, ...rules }] } });
  const w = arena([], he, { level, maxHp: 500 });
  level.spawns.enemies = enemies;
  const all = spawnEnemies(level, { ninja: byClass({ blade: createNinja, phantom: createPhantom, sorceress: createSorceress }) }, { shuriken: w.kit.shuriken }, (a) => w.sim.add(a));
  const hers = all.filter((a): a is SorceressActor => a instanceof SorceressActor);
  /** whatever of an enemy's has reached him, taken or refused */
  const blows: { t: number; by: number }[] = [];
  const p = w.player, own = p.receiveHit.bind(p);
  p.receiveHit = (hit: HitInfo, c: SimContext) => {
    if (hit.attackerId !== p.id) blows.push({ t: c.time, by: hit.attackerId });
    return own(hit, c);
  };
  const look = () => {
    const near = hers.filter((s) => s.alive()).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    return near ? Math.atan2(near.pos.x - p.pos.x, near.pos.z - p.pos.z) : 0;
  };
  const f = {
    w, all, hers, blows, level,
    ctx: () => eye(w, look()),
    turn: () => squadFor(w.sim.physics, G).turn!,
    wake: () => all.forEach((a) => a.notice(f.ctx(), { ...p.pos }, 'group')),
    /** her turn is hers for as long as anything of hers is under way, and for no more than a step after it */
    unheld: 0,
    kept: 0,
    step(): void {
      Object.assign(p.pos, he);
      p.health.hp = p.health.max;
      w.step(scriptedInput([], [], [], look()));
      for (const s of hers) {
        const holds = f.turn().holds(s.id);
        if (s.casting() && !holds) f.unheld++;
        late.set(s.id, holds && !s.casting() ? (late.get(s.id) ?? 0) + 1 : 0);
        f.kept = Math.max(f.kept, late.get(s.id)!);
      }
    },
    run(secs: number, each: () => void = () => {}): void {
      for (let n = Math.round(secs / FIXED_DT); n > 0; n--) {
        f.step();
        each();
      }
    },
  };
  const late = new Map<number, number>();
  f.step();
  return f;
}
/** Blows of two different enemies within `sep` s of each other. */
const twice = (blows: readonly { t: number; by: number }[], sep: number): string[] =>
  blows.flatMap((a, i) => blows.slice(i + 1).filter((b) => b.by !== a.by && b.t - a.t < sep - 1e-6).map((b) => `${a.by} at ${a.t.toFixed(2)}, ${b.by} at ${b.t.toFixed(2)}`));

describe('the shared turn', { timeout: 180_000 }, () => {
  it('outside a battle no function of the turn is ever called; in one they are', () => {
    const proto = SharedTurn.prototype as unknown as Record<string, () => void>;
    const spies = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor' && typeof Object.getOwnPropertyDescriptor(proto, n)?.value === 'function').map((n) => vi.spyOn(proto, n));
    const calls = () => spies.reduce((n, s) => n + s.mock.calls.length, 0);
    try {
      const d = duel(at(0, 0, 0), at(0, 0, 9));
      d.until(() => false, 12);
      expect(casts(d.she)).toBeGreaterThan(1);
      expect(calls()).toBe(0);
      battling().until(() => false, 3);
      expect(calls()).toBeGreaterThan(0);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
  const parties: [string, () => EnemySpawn[], number[]][] = [
    ['with a red', () => [one(HER, at(0, 0, 2), 'sorceress'), one(9041, at(4, 0, 0), 'blade')], [HER]],
    ['two of her and a red', () => [one(HER, at(-5, 0, 2), 'sorceress'), one(9014, at(5, 0, 2), 'sorceress'), one(9041, at(0, 0, 0), 'blade')], [HER, 9014]],
  ];
  for (const [name, who, far] of parties)
    for (const lanes of [undefined, { far }])
      it(`${name}, ${lanes ? 'two lanes' : 'one lane'}: never two attacks at once, and no turn overrun`, () => {
        for (let k = 0; k < 3; k++) {
          const f = build(who(), { ground: GROUND, ...(lanes ? { lanes } : {}) }, at(k - 1, 0, -7));
          f.wake();
          f.run(40);
          say(`${name}, ${lanes ? 'two lanes' : 'one lane'}, ${k + 1}: she cast ${f.hers.map(casts).join(' and ')}, ${f.blows.length} blows reached him, ${f.turn().stats.turns} turns`);
          expect(twice(f.blows, lanes ? TURN.laneSepSec : GAP)).toEqual([]);
          expect([f.unheld, f.kept <= 1]).toEqual([0, true]);
          clean(f.turn());
          for (const s of f.hers) expect(casts(s), `${s.id} casts`).toBeGreaterThan(0);
          expect(f.blows.some((b) => b.by === 9041), 'the red gets his turn').toBe(true);
        }
      });

  it('ACT 4 as the game runs it: she enters, and with three wisps, two whites and two reds no two attacks land together', () => {
    const [whites, reds] = [[9042, 9043], [9044, 9045]];
    const tower = solid(box3(-2, 0, 12, 2, 5, 16));
    const f = build(
      [one(HER, at(0, 5.6, 12.5), 'sorceress', { fightAt: at(0, 0, 2) }), ...whites.map((id, i) => one(id, at(i * 16 - 8, 0, 6), 'phantom')), ...reds.map((id, i) => one(id, at(i * 12 - 6, 0, 4), 'blade'))],
      { ground: GROUND, acts: [{ keeper: HER, company: whites }], waves: [{ ids: reds }], lanes: { far: [HER] }, pressing: { ...TURN.pressing } },
      at(0, 0, -8),
      [tower],
    );
    const runner = new Battles(f.level), she = f.hers[0];
    const wisps = new GardenWisps(f.level, { groupId: G, spots: [at(-8, 0, 3), at(0, 0, 6), at(8, 0, 3)], members: [...whites, ...reds], keeper: HER });
    const out = runner.step(f.ctx());
    expect(out.entrance).toEqual([{ groupId: G, act: 1, keeper: HER }]);
    runner.holdEntrance(f.ctx(), G);
    const secs = she.enter(f.ctx(), { ...she.pos }, at(0, 0, 2));
    f.run(secs, () => void runner.step(f.ctx()));
    expect([f.blows.length, casts(she), she.view().invulnerable]).toEqual([0, 0, false]);
    runner.releaseEntrance(f.ctx(), G);
    wisps.start(f.ctx());
    f.run(60, () => {
      runner.step(f.ctx());
      wisps.step(f.ctx());
    });
    say(`act 4, 60 s: she cast ${casts(she)}, wisps risen ${wisps.counts().risen}, ${f.blows.length} blows of ${new Set(f.blows.map((b) => b.by)).size} reached him, ${f.turn().stats.turns} turns`);
    expect(wisps.counts().risen).toBe(3);
    expect(twice(f.blows, TURN.laneSepSec)).toEqual([]);
    expect([f.unheld, f.kept <= 1]).toEqual([0, true]);
    clean(f.turn());
    expect(casts(she)).toBeGreaterThan(1);
    expect(f.blows.some((b) => b.by !== HER), 'the others get their turns').toBe(true);
  });

  it.each(['charge', 'draw', 'wave'] as const)('her %s run, she lets nothing go until the turn says that it may land', (act) => {
    const d = MOMENTS[act === 'wave' ? 'in the swelling of the wave' : act === 'draw' ? 'in the drawing-in' : 'in the charge']({});
    const may = vi.spyOn(turnOf(d), 'mayRelease').mockReturnValue(false);
    const [lights, hits] = [d.lights.length, d.hits().length];
    const runs = () => (act === 'wave' ? d.she.tsunami()?.warns() === true : d.she.debug().act === act);
    const [warning, before] = [act === 'wave' ? SORCERESS.wave.swell + SORCERESS.wave.rise : act === 'draw' ? SORCERESS.burst.draw : SORCERESS.charge, may.mock.calls.length];
    expect(d.until(() => may.mock.calls.length > before, warning + 0.1), 'she asks as her warning is over').toBe(true);
    d.until(() => false, 0.15);
    expect([runs(), d.lights.length, d.hits().length], 'held').toEqual([true, lights, hits]);
    may.mockReturnValue(true);
    d.step();
    expect(runs(), 'let go').toBe(false);
    may.mockRestore();
  });

  it('with the caster\'s share due the archers\' budget does not refuse her; without it, it does', () => {
    const had = PRESSURE.k;
    PRESSURE.k = 0;
    try {
      const n = [false, true].map((due) => {
        const d = battling();
        vi.spyOn(turnOf(d), 'farDue').mockReturnValue(due);
        d.until(() => false, 6);
        return casts(d.she);
      });
      expect(n[0]).toBe(0);
      expect(n[1]).toBeGreaterThan(0);
    } finally {
      PRESSURE.k = had;
      vi.restoreAllMocks();
    }
  });

  it('on the blades\' lane (outside lanes.far), the archers\' budget does not refuse her even without caster\'s share', () => {
    const had = PRESSURE.k;
    PRESSURE.k = 0;
    try {
      const d = battling({ lanes: { far: [999], sep: 1 } });
      vi.spyOn(turnOf(d), 'farDue').mockReturnValue(false);
      d.until(() => false, 6);
      expect(casts(d.she)).toBeGreaterThan(0);
    } finally {
      PRESSURE.k = had;
      vi.restoreAllMocks();
    }
  });
});

// ---------------------------------------------------------------- she alone in a battle
const inBattle = (rules: Rules = {}, group = 1): Level => flat({ extra: { battles: [{ groupId: group, gap: GAP, ground: GROUND, ...rules }] } });
const battling = (rules: Rules = {}, he = at(0, 0, 0), her = at(0, 0, 9), o: DuelOptions = {}): Duel => duel(he, her, { level: inBattle(rules), ...o });
const turnOf = (d: Duel): SharedTurn => squadFor(d.w.sim.physics, d.she.groupId).turn!;
const land = (d: Duel, kind: HitKind, damage: number, heavy = false) => deliverHit(eye(d.w, d.look()), d.she, makeHit(d.w.player, d.she, { kind, damage, knockback: 3, heavy }));
const ports = (d: Duel, phase: 'vanish' | 'appear') => d.w.events('teleport', (p) => p.actorId === d.she.id && p.phase === phase);
const cancelled = (d: Duel) => d.w.events('teleportCancelled', (p) => p.actorId === d.she.id).length;

const MOMENTS: Record<string, (rules: Rules) => Duel> = {
  'in the charge': (r) => {
    const d = battling(r);
    expect(d.until(() => d.she.debug().act === 'charge' && d.she.debug().actT > 0.5, 10)).toBe(true);
    return d;
  },
  'with lights out': (r) => {
    const d = battling(r);
    expect(d.until(() => d.lights.length === 3, 10, () => d.side())).toBe(true);
    expect(d.flying()).toBeGreaterThan(0);
    return d;
  },
  'in the swelling of the wave': (r) => {
    const d = waving(at(0, 0, 0), at(0, 0, 9), { level: inBattle(r) })!;
    expect(d).not.toBeNull();
    d.until(() => false, 0.4);
    return d;
  },
  'with the wave rolling': (r) => {
    const d = waving(at(0, 0, 0), at(0, 0, 9), { level: inBattle(r) })!;
    expect(d).not.toBeNull();
    d.until(() => false, SORCERESS.wave.swell + SORCERESS.wave.rise + 0.2);
    expect(d.she.tsunami()?.phase()).toBe('roll');
    return d;
  },
  'in the drawing-in': (r) => {
    const d = battling(r, at(0, 0, 0), at(0, 0, 3));
    expect(d.until(() => d.she.debug().act === 'draw', 10, () => d.toHer())).toBe(true);
    d.until(() => false, 0.2);
    return d;
  },
  'in a warp, her charge waiting': (r) => {
    const d = MOMENTS['in the charge'](r);
    land(d, 'swipe', 5);
    land(d, 'shuriken', 5);
    expect([d.she.debug().gone, d.she.debug().act]).toEqual([true, 'charge']);
    return d;
  },
};
/** Nothing of hers is left now, and the turn is free. */
const nothingLeft = (d: Duel, why: string): void => {
  expect([d.she.debug().act, d.flying(), d.she.tsunami(), d.she.debug().gone, d.she.view().telegraph, turnOf(d).holds(d.she.id)], why).toEqual(['none', 0, null, false, undefined, false]);
};

describe('called off, and started over', { timeout: 120_000 }, () => {
  it.each(Object.keys(MOMENTS))('%s: in that very step nothing of hers is left and the turn is free', (when) => {
    for (const how of ['callOff', 'restart'] as const) {
      const d = MOMENTS[when]({});
      const [warned, hits, warps] = [d.she.view().telegraph === 'fire', d.hits().length, cancelled(d)];
      const gone = d.she.debug().gone;
      expect(turnOf(d).holds(d.she.id)).toBe(true);
      d.she[how](eye(d.w, d.look()));
      nothingLeft(d, `${when}, ${how}`);
      expect(cancelled(d) - warps).toBe(gone ? 1 : 0);
      if (warned) expect(d.tells().at(-1)!.p.duration).toBe(0);
      if (how === 'restart') expect([d.she.pos, d.she.awareness(), d.she.debug().ward, d.she.debug().stage]).toEqual([at(0, 0, when === 'in the drawing-in' ? 3 : 9), 'unaware', 'up', 'ground']);
      // (her next spell is not due yet: whatever hit him now would be left over)
      d.until(() => false, 0.9);
      expect(d.hits().length, `${when}, ${how}: nothing lands afterwards`).toBe(hits);
      clean(turnOf(d));
    }
  });
  it('restart: back at her post, on the balcony too, and whole; wounded still where the battle keeps its wounds', () => {
    for (const keeps of [false, true])
      for (const high of [false, true]) {
        const post = high ? at(0, 5.6, 12.5) : at(0, 0, 9);
        const d = high ? balcony({ keeps }) : battling({ keeps });
        if (high) d.she.enter(eye(d.w, d.look()), { ...d.she.pos }, TO);
        d.until(() => false, 3);
        d.she.health.hp = 40;
        d.she.restart(eye(d.w, d.look()));
        nothingLeft(d, 'restart');
        expect([d.she.pos, d.she.debug().stage, d.she.debug().ward, d.she.hp()]).toEqual([post, high ? 'perch' : 'ground', 'up', keeps ? 40 : SORCERESS.hp]);
      }
  });
  it('in a battle (keeps or not), off the ground 8 s and back: her own 6 s clock never heals her — only battle restart does', () => {
    for (const keeps of [false, true]) {
      const d = battling({ keeps });
      d.until(() => false, 1);
      d.she.health.hp = 40;
      Object.assign(d.w.player.pos, at(0, 0, -26));
      d.until(() => false, 8);
      Object.assign(d.w.player.pos, at(0, 0, 0));
      d.until(() => false, 0.5);
      expect([d.she.keepsWounds(), d.she.hp()]).toEqual([keeps, 40]);
    }
  });
  it('sorceressSeason passthrough: spawn.sorceressSeason appears on CharacterView and every launched light ProjectileView (absent when unset)', () => {
    const plain = battling({});
    expect(plain.she.view().sorceressSeason).toBeUndefined();
    const autumn = battling({});
    autumn.she.retire(autumn.w.ctx());
    const sp = { ...autumn.w.sim.level.spawns.enemies.find((e) => e.class === 'sorceress')!, id: 9991, groupId: 0, sorceressSeason: 'autumn' as const };
    const she = new SorceressActor(sp);
    autumn.w.sim.add(she);
    she.notice(autumn.w.ctx(), { ...autumn.w.player.pos }, 'group');
    expect(she.view().sorceressSeason).toBe('autumn');
    expect(autumn.until(() => autumn.w.sim.projectiles.some((l) => l.view().sorceressSeason === 'autumn'), 10)).toBe(true);
    const hers = autumn.w.sim.projectiles.filter((l) => l.view().sorceressSeason === 'autumn');
    expect(hers.length).toBeGreaterThan(0);
    for (const l of hers) expect(l.view().sorceressSeason).toBe('autumn');
  });
});

// ---------------------------------------------------------------- the edge
describe('the edge of the ground', { timeout: 120_000 }, () => {
  const inside = (b: Box3, p: Vec3, by = 0) => p.x >= b.min.x + by - 1e-6 && p.x <= b.max.x - by + 1e-6 && p.z >= b.min.z + by - 1e-6 && p.z <= b.max.z - by + 1e-6;
  it('struck and thrown at again and again she never leaves it, and every warp ends 1.5 m inside', () => {
    const small = box3(-9, 0, -9, 9, 0, 9);
    let warps = 0;
    for (let k = 0; k < 6; k++) {
      const d = duel(at(Math.sin(k) * 3, 0, Math.cos(k) * 3), at(Math.sin(k) * 8, 0, Math.cos(k) * 8), { level: inBattle({ ground: [small] }) });
      let n = 0;
      d.until(() => {
        d.she.health.hp = d.she.health.max;
        if (++n % 40 === 0) land(d, n % 80 ? 'swipe' : 'shuriken', 1, n % 120 === 0);
        expect(inside(small, d.she.pos), `run ${k}: ${d.she.pos.x.toFixed(2)}, ${d.she.pos.z.toFixed(2)}`).toBe(true);
        return false;
      }, 20);
      const ends = ports(d, 'appear').map((e) => e.p.to as Vec3);
      for (const to of ends) expect(inside(small, to, SORCERESS.edge), `run ${k}: a warp to ${to.x.toFixed(2)}, ${to.z.toFixed(2)}`).toBe(true);
      warps += ends.length;
    }
    say(`edge: ${warps} warps, all ${SORCERESS.edge} m inside`);
    expect(warps).toBeGreaterThan(5);
  });
  it('her wave carries him no farther than the edge', () => {
    const b = box3(-14, 0, -1, 14, 0, 14);
    const d = waving(at(0, 0, 0), at(0, 0, 9), { level: inBattle({ ground: [b] }) })!;
    expect(d).not.toBeNull();
    let least = 0;
    d.until(() => ((least = Math.min(least, d.w.player.pos.z)), false), 4);
    expect(d.hits().length).toBeGreaterThan(0);
    expect(least, 'he is carried').toBeLessThan(-0.05);
    expect(least).toBeGreaterThanOrEqual(-1);
  });
  it('across it she neither sees nor hears him and begins nothing, and his blow costs her nothing', () => {
    const d = duel(at(0, 0, 0), at(0, 0, 9), { level: inBattle({ ground: [box3(-12, 0, 2, 12, 0, 16)] }), alert: false });
    // (he runs to and fro before it, in her sight and hearing but for the edge)
    let n = 0;
    d.until(() => false, 8, () => ({ x: n++ % 60 < 30 ? 1 : -1, z: 0 }));
    expect([d.she.awareness(), d.tells().length]).toEqual(['unaware', 0]);
    expect([land(d, 'swipe', 10).applied, d.she.hp()]).toEqual([false, SORCERESS.hp]);
  });
  /** (she is in BATTLE_READY, shared/battle.ts, only with the captain's last commit: until then an outsider of her class keeps to no edge) */
  const ready = ((): boolean => {
    const l = inBattle();
    l.spawns.enemies = [spawn(HER, at(0, 0, 0), 0, {}, 'sorceress')];
    return !battleProblems(l).some((p) => p.includes('has no part of its own'));
  })();
  it.runIf(ready)('one who is no member casts nothing at a player on its ground and never comes over it', () => {
    const b = box3(-12, 0, -14, 12, 0, 14);
    const f = build([one(9041, at(8, 0, -10), 'blade'), one(HER, at(0, 0, 24), 'sorceress', { groupId: 91 })], { ground: [b] }, at(0, 0, 10));
    f.run(25, () => expect(onGround([b], f.hers[0].pos.x, f.hers[0].pos.z)).toBe(false));
    expect(casts(f.hers[0])).toBe(0);
  });
});

describe('before her act', () => {
  it('standing by on her balcony she is neither called down nor hurt, and casts nothing; her act come, he calls her down', () => {
    const level: Level = { ...buildCourt(), battles: [{ groupId: 20, gap: GAP }] };
    const he = { x: COURT.stair.x, y: COURT.pagoda.high + 0.02, z: COURT.stair.z - COURT.stair.sz / 2 + 0.2 };
    expect(CALLS.some((b) => onGround([b], he.x, he.z)), 'he stands where he calls her down').toBe(true);
    const d = duel(he, PERCH, { level, extra: herSpawn(true), with: (sim) => setCompanyWaits(sim.physics, herSpawn(true).id, true) });
    for (let k = 0; k < 10; k++) {
      d.until(() => false, 0.5);
      for (const kind of ['swipe', 'shuriken', 'drop'] as const) expect(land(d, kind, 20, true).applied).toBe(false);
      // (and not by anything that is not his either)
      expect(d.she.receiveHit(makeHit({ id: 999, pos: at(0, 0, 0) }, d.she, { kind: 'hazard', damage: 20, knockback: 0 }), d.w.ctx()).applied).toBe(false);
    }
    expect([d.she.debug().stage, d.she.pos, d.she.hp(), d.tells().length, d.she.debug().ward]).toEqual(['perch', PERCH, SORCERESS.hp, 0, 'up']);
    setCompanyWaits(d.w.sim.physics, d.she.id, false);
    expect(d.until(() => d.she.debug().stage === 'down', 1)).toBe(true);
  });
});

// ---------------------------------------------------------------- her entrance
const TO = at(0, 0, 2);
const OVER = at(TO.x, SORCERER.height, TO.z);
/** She on a tower of her battle's ground, he 10 m from where she will fight (or at `he`), with `solids` besides. */
function balcony(rules: Rules = {}, he = at(0, 0, -8), solids: Level['solids'] = []): Duel {
  const level = inBattle(rules);
  level.solids.push(solid(box3(-2, 0, 12, 2, 5, 16)), ...solids);
  return duel(he, at(0, 5.6, 12.5), { level, extra: { fightAt: { ...TO } }, alert: false });
}
const enter = (d: Duel): number => d.she.enter(eye(d.w, d.look()), { ...d.she.pos }, TO);
const ready = (d: Duel, why: string): void => {
  for (const k of ['x', 'y', 'z'] as const) expect(d.she.pos[k], `${why}: ${k}`).toBeCloseTo(OVER[k], 6);
  expect([d.she.debug().stage, d.she.debug().ward, d.she.awareness(), d.she.view().invulnerable, d.she.noBodyContact], why).toEqual(['ground', 'up', 'alert', false, false]);
  expect(Math.cos(d.she.yaw - Math.atan2(d.w.player.pos.x - d.she.pos.x, d.w.player.pos.z - d.she.pos.z)), `${why}: she faces him`).toBeGreaterThan(0.999);
  nothingLeft(d, why);
};

describe('her entrance', { timeout: 60_000 }, () => {
  it('floats down smoothly in just the time it says (no warps), fan open, harmless and unharmed; she hangs where it leads, and fights', () => {
    const d = balcony();
    const secs = enter(d), steps = Math.round(secs / FIXED_DT);
    expect(secs).toBeCloseTo(SORCERESS.down.time, 9);
    const blow = () => d.she.receiveHit(makeHit(d.w.player, d.she, { kind: 'swipe', damage: 20, knockback: 3, heavy: true }), d.w.ctx());
    let prevY = d.she.pos.y;
    for (let n = 0; n < steps; n++) {
      expect([d.she.view().invulnerable, d.she.noBodyContact, turnOf(d).holds(d.she.id), d.she.debug().act, d.she.debug().stage], `step ${n}`).toEqual([true, true, false, 'none', 'down']);
      expect(blow()).toMatchObject({ applied: false, evaded: true });
      d.step();
      expect(d.she.pos.y).toBeLessThanOrEqual(prevY + 1e-6);
      prevY = d.she.pos.y;
    }
    ready(d, 'at its end');
    expect([d.she.hp(), d.tells().length, d.hits().length, cancelled(d), ports(d, 'vanish').length, ports(d, 'appear').length]).toEqual([SORCERESS.hp, 0, 0, 0, 0, 0]);
    const t = d.w.sim.time;
    expect(d.until(() => casts(d.she) > 0 && d.lights.length > 0, 8), 'she casts').toBe(true);
    say(`entrance: ${secs.toFixed(2)} s smooth float, her first light ${(d.w.sim.time - t).toFixed(2)} s after it`);
  });
  it('begun in the middle of a spell or a warp, it leaves nothing of that', () => {
    for (const [when, make] of Object.entries(MOMENTS)) {
      const d = make({}), hits = d.hits().length;
      const secs = enter(d);
      expect([d.she.debug().act, d.flying(), d.she.tsunami(), turnOf(d).holds(d.she.id)], when).toEqual(['none', 0, null, false]);
      for (let n = Math.round(secs / FIXED_DT); n > 0; n--) d.step();
      ready(d, when);
      expect(d.hits().length, when).toBe(hits);
    }
  });
  it.each([0.1, 0.45, 0.7, 1.3])('skipped %s s into it she is where it leads at once, nothing left half done; skipped again, nothing happens; then she fights', (after) => {
    const d = balcony();
    enter(d);
    d.until(() => false, after);
    expect(d.she.debug().stage).toBe('down');
    d.she.skipEnter(eye(d.w, d.look()));
    ready(d, 'skipped');
    expect(cancelled(d)).toBe(0);
    const n = d.w.log.length;
    d.she.skipEnter(eye(d.w, d.look()));
    expect([d.w.log.length, d.she.pos]).toEqual([n, OVER]);
    const warps = ports(d, 'vanish').length;
    d.until(() => false, 1.6);
    expect(ports(d, 'vanish').length, 'no warp of it still to come').toBe(warps);
    expect(d.until(() => d.lights.length > 0, 8), 'she casts').toBe(true);
    clean(turnOf(d));
  });
  it('autumn balcony: turns away for three seconds, then the entire charge has a mark', () => {
    const level = inBattle({ sorceressCastsUp: true, indoorRooms: [box3(-3, 0, -16, 3, 4, -10)] });
    level.solids.push(solid(box3(-2, 0, 12, 2, 5, 16)), solid(box3(-4, 0, -16, 4, 5, -7.2)));
    const d = duel(at(0, 5, -7.6), at(0, 5.6, 12.5), { level, extra: { fightAt: { ...TO }, sorceressSeason: 'autumn' }, alert: false });
    const duration = enter(d);
    for (let n = Math.round(duration / FIXED_DT); n > 0; n--) d.step();
    const start = d.w.sim.time;
    let charged = 0, moved = 0;
    for (let n = 0; n < 8 * 60; n++) {
      const i = scriptedInput([], [], [], d.look() + Math.PI);
      i.aspect = 16 / 9;
      i.fovY = Math.PI / 3;
      i.cameraPos = { ...d.w.player.pos, y: 6.5 };
      d.w.step(i);
      moved = Math.max(moved, distXZ(TO, d.she.pos));
      if (d.she.view().telegraph === 'fire') {
        expect(d.she.view().signHidden).toBe(true);
        expect(d.she.debug().act).toBe('charge');
        charged++;
      }
    }
    expect(moved).toBeGreaterThan(1);
    expect(d.tells()[0]?.time - start).toBeGreaterThanOrEqual(3 - FIXED_DT);
    expect(charged).toBe(Math.round(SORCERESS.charge / FIXED_DT));
  });
  it('casts up: with sorceressCastsUp, and only then, her lights reach him on a roof over her, after their whole warning; never through a wall', () => {
    /** He on a roof as high as her balcony's floor, 0.4 m from its rim, she come down to TO: `z` is where he stands. */
    const under = (rules: Rules, z: number, solids: Level['solids'] = []): Duel => {
      // (300: `duel`'s own id for her)
      const d = balcony({ lanes: { far: [300] }, ...rules }, at(0, 5, z), [solid(box3(-4, 0, z - 8, 4, 5, z + 0.4)), ...solids]);
      for (let n = Math.round(enter(d) / FIXED_DT); n > 0; n--) d.step();
      ready(d, 'come down');
      expect([d.w.player.view().grounded, d.w.player.pos.y > d.she.pos.y, d.tells().length]).toEqual([true, true, 0]);
      expect(d.w.player.pos.y).toBeCloseTo(5, 1);
      return d;
    };
    const d = under({ sorceressCastsUp: true }, -7.6);
    d.she.health.hp = SORCERESS.hp * SORCERESS.lights.sixAt;
    expect(d.until(() => d.tells().length > 0, 4), 'she warns').toBe(true);
    expect(d.she.view().lightCount, 'one fan only, even when six are due').toBe(SORCERESS.lights.count);
    expect([d.she.debug().act, d.tells()[0].p.duration, turnOf(d).holds(d.she.id)]).toEqual(['charge', SORCERESS.charge, true]);
    expect(d.until(() => {
      if (!d.lights.length) expect(wholeOnScreen(eye(d.w, d.look()), d.she.pos), 'whole in his picture while she warns').toBe(true);
      return d.hits().length > 0;
    }, 4), 'a light hits him').toBe(true);
    const thrown = d.w.events('throw', (p) => p.ownerId === d.she.id)[0];
    expect(thrown.time - d.tells()[0].time).toBeGreaterThanOrEqual(SORCERESS.charge - 1e-6);
    expect((thrown.p.vel as Vec3).y, 'it comes from below').toBeGreaterThan(0);
    expect([d.tells().length, d.lights[0].struck, unsigned(d)]).toEqual([1, 'out', 0]);
    expect(d.until(() => !turnOf(d).holds(d.she.id), 8), 'her turn ends').toBe(true);
    clean(turnOf(d));
    // (so near that on the ground it would be her burst: lights all the same)
    const near = under({ sorceressCastsUp: true }, -1);
    expect(near.dist()).toBeLessThan(SORCERESS.burst.within);
    expect(near.until(() => near.tells().length > 0, 4)).toBe(true);
    expect(near.she.debug().act).toBe('charge');
    // No opt-in, deck outside the battle, or a wall between them: not even a warning.
    const wall = solid(box3(-20, 0, -4, 20, 14, -3.5));
    for (const [why, c] of [
      ['not allowed', under({}, -7.6)],
      ['outside', under({ sorceressCastsUp: true, ground: [box3(-20, 0, -5, 20, 0, 20)] }, -7.6)],
      ['no line', under({ sorceressCastsUp: true }, -7.6, [wall])],
    ] as const) {
      c.until(() => false, 10);
      expect([c.tells().length, casts(c.she), c.lights.length, c.hits().length], why).toEqual([0, 0, 0, 0]);
    }
  });
  it('arrived while the game still shows it (she stands by) she stays in the air and begins nothing', () => {
    const d = balcony();
    setCompanyWaits(d.w.sim.physics, d.she.id, true);
    const secs = enter(d);
    for (let n = Math.round((secs + 3) / FIXED_DT); n > 0; n--) d.step();
    expect(d.she.pos.y).toBeCloseTo(SORCERER.height, 6);
    expect(casts(d.she) + d.tells().length).toBe(0);
    setCompanyWaits(d.w.sim.physics, d.she.id, false);
    expect(d.until(() => d.lights.length > 0, 8)).toBe(true);
  });
});

// ---------------------------------------------------------------- outside a battle
/** Everything she does and everything that is told in 40 s of one duel, as one number. */
function digest(level: Level, each: (d: Duel) => void = () => {}): string {
  const d = duel(at(0, 0, 0), at(0, 0, 9), { level });
  let h = 0x811c9dc5;
  const eat = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  };
  for (let n = 1; n <= 40 * 60; n++) {
    d.step(n % 600 < 300 ? d.side() : n % 600 < 400 ? d.toHer() : null);
    if (n % 210 === 0) land(d, 'swipe', 6, n % 420 === 0);
    if (n % 210 === 25) land(d, 'shuriken', 3);
    each(d);
    const { pos, vel, yaw, hp, anim, ward } = d.she.view();
    eat(JSON.stringify([pos, vel, yaw, hp, anim, ward, d.she.debug(), d.w.player.pos]));
  }
  eat(JSON.stringify(d.w.log));
  expect(casts(d.she)).toBeGreaterThan(3);
  return h.toString(16);
}
/** `digest(flat())` at 72871c6ff. To take it: put this file onto that commit, run the row 'step for step', and copy the number it prints. null: not taken yet. */
const BASE_DIGEST: string | null = null;

describe('outside a battle', { timeout: 120_000 }, () => {
  it('step for step: the same duel twice, with `skipEnter` on every step, and in a level whose list of battles is empty', () => {
    const plain = digest(flat(), d => {
      expect((d.she as unknown as { balcony: boolean }).balcony).toBe(false);
    });
    say(`digest of her duel outside a battle: ${plain}`);
    expect(digest(flat()), 'the digest itself is steady').toBe(plain);
    expect(digest(flat(), (d) => d.she.skipEnter?.(eye(d.w, d.look())))).toBe(plain);
    expect(digest(flat({ extra: { battles: [] } }))).toBe(plain);
  });
  it.skipIf(BASE_DIGEST === null)('… and the same as at 72871c6ff', () => {
    expect(digest(flat())).toBe(BASE_DIGEST);
  });
});
