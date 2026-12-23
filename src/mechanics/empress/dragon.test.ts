// THE HUNTING DRAGON as the Empress casts it (DRAGON in empress.ts; the dragon's own rules: shared/huntDragon.test.ts): the real
// player in her real court on the journey. One printed `[her-dragon]` line per test. It is OFF in the game: every test that
// switches it on puts it back.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { InputState, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, distXZ, Rng, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { clearRuns, HUNT_DRAGON, twoWaysOut } from '../shared/huntDragon';
import { yawToward } from '../shared/targeting';
import { longForm } from '../../world/journey/mode';
import { EMPRESS, MOVE } from '../shared/tuning';
import { DragonRun, fight, huntDragonOf } from './bots';
import { DRAGON, TUNE, type Pattern } from './empress';
import { court, type Court } from './testkit';

const DT = FIXED_DT;
let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
afterEach(() => {
  DRAGON.on = false;
});

/** Her court, with or without her two guards. */
function level(guards = true): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => (guards ? s.groupId === her.groupId : s.id === her.id)).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
/** By her south wall, 18 m straight in front of her: exactly two ways out, east and west along the wall. */
const SPOT = { x: -20, z: 220 };
const PLINTH = { x: -28.75, z: 225.75 };

// her internals the tests read and drive
type Her = {
  force: Pattern | null;
  health: { hp: number; max: number };
  castCd: number;
  cutCd: number;
  dashCd: number;
  campT: number;
  prevPlayerPos: unknown;
  windowUntil: number;
  burningTop: unknown;
  openingActive(t: number): boolean;
  resetFight(ctx: SimContext): void;
  squad: { melee: Set<number> };
};
const her = (w: Court) => w.empress as unknown as Her;
const act = (w: Court): string => w.empress.debug().act;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
const half = (w: Court) => void (her(w).health.hp = her(w).health.max / 2);
const run = (yaw: number): InputState => scriptedInput(['forward'], [], [], yaw);
const idle = (): InputState => scriptedInput([], [], [], 0);

/** In her second phase, engaged, her cast ready (a fan), him standing at `at`. Every fire hit of hers on him is noted. */
function rig(at: { x: number; z: number } = SPOT, guards = true) {
  const L = level(guards);
  const y = L.spawns.enemies.find((s) => s.kind === 'shogun')!.pos.y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y, z: at.z }, playerYaw: 0 });
  const hits: { t: number; kind: string }[] = [];
  w.sim.events.on('hit', (e) => {
    if (e.targetId === w.player.id && e.attackerId === w.empress.id && e.damage > 0) hits.push({ t: w.sim.time, kind: e.kind });
  });
  w.run(0.05);
  w.engage();
  half(w);
  her(w).castCd = 0;
  her(w).force = 'fan';
  return { w, E: her(w), hits };
}
/** Step until she has cast one; the time of its cast. */
function castOne(w: Court): number {
  for (let i = 0; i < 120; i++) {
    const t = w.sim.time;
    w.step(idle());
    if (w.empress.stats.dragons > 0) return t;
  }
  throw new Error(`she cast no dragon: refused ${JSON.stringify(w.empress.stats.dragonRefused)}, act ${act(w)}`);
}
/** Put him somewhere (a placement, not a respawn). */
function place(w: Court, p: Vec3): void {
  Object.assign(w.player.pos, p);
  w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
  her(w).prevPlayerPos = { ...p };
}
const seconds = (w: Court, s: number, each?: () => void) => {
  for (let i = 0; i < Math.round(s / DT); i++) {
    w.step(idle());
    each?.();
  }
};
/** No longer than this from its cast to its end. */
const LIFE = Math.round((HUNT_DRAGON.coil + HUNT_DRAGON.hunt) / DT) + 5;

describe('the hunting dragon, her cast', () => {
  it('1: off by default; a 40 s fight in her second phase has none, and no view of hers names one', { timeout: 600_000 }, () => {
    expect(DRAGON.on).toBe(false);
    let named = 0;
    const r = fight('decent', 1, {
      arena: level(),
      berserk: true,
      maxTime: 40,
      setup: half,
      onStep: (w) => {
        half(w);
        heal(w);
        if ('huntDragon' in w.empress.view()) named++;
      },
    });
    console.log(`[her-dragon] 1 off: ${r.t.toFixed(1)} s, casts ${JSON.stringify(r.castsBy)}, dragons ${r.dragons}, views that name one ${named}`);
    expect(r.t).toBeGreaterThan(39);
    expect(r.casts).toBeGreaterThan(1);
    expect(r.dragons).toBe(0);
    expect(named).toBe(0);
  });

  it('2: every dragon of 4 seeded fights obeys every rule at the moment it is cast', { timeout: 600_000 }, () => {
    DRAGON.on = true;
    const rows: { seed: number; t: number; phase: number; dist: number; since: number; quiet: number; ways: boolean }[] = [];
    const refused: Record<string, number> = {};
    for (const seed of [1, 2, 3, 4]) {
      const rng = new Rng(0xd4a6 + seed * 7919);
      const guards = seed <= 2; // (two fights with her guards, two alone: guards near him close his ways)
      const spot = { x: SPOT.x + rng.range(-1.5, 1.5), y: 0, z: SPOT.z + rng.range(-0.2, 0.2) };
      const { w, E } = rig(spot, guards);
      const fire = fireField(w.sim.physics);
      E.force = null;
      E.castCd = 1.2;
      let endedAt = -Infinity;
      let fireAt = -Infinity;
      w.sim.events.on('enemyTelegraph', (e) => {
        if (e.enemyId !== w.empress.id || act(w) !== 'dragon') return;
        const ctx = w.ctx();
        const c = w.empress.courtRect;
        const inside = (p: Vec3): boolean =>
          p.x >= c.x0 && p.x <= c.x1 && p.z >= c.z0 && p.z <= c.z1 &&
          w.heavies.every((h) => !h.alive() || distXZ(h.pos, p) >= (h.bounds().max.x - h.bounds().min.x) / 2 + DRAGON.guardClear) &&
          !fire.burns(ctx, p, 'player');
        rows.push({ seed, t: ctx.time, phase: w.empress.bossInfo().phase, dist: distXZ(w.empress.pos, w.player.pos), since: ctx.time - endedAt, quiet: ctx.time - fireAt, ways: twoWaysOut(ctx, w.player.pos, w.empress.pos, { inside }) });
      });
      let cd = E.castCd;
      let lived = false;
      while (w.sim.time < 60) {
        const t = w.sim.time;
        if (w.empress.boltIds().length || w.empress.effects.length || act(w) === 'charge' || w.empress.meteorState() || E.burningTop) fireAt = t;
        // he stands his ground: knocked off it, he walks back
        w.step(distXZ(w.player.pos, spot) > 0.5 ? run(yawToward(w.player.pos, spot)) : idle());
        heal(w);
        half(w);
        const lives = huntDragonOf(w.empress) !== null;
        if (lived && !lives) endedAt = t;
        lived = lives;
        // (her next cast up to 3 s late, by the seed, as when he breaks one: so her decisions fall on every side of the rules)
        if (E.castCd > cd + 1) E.castCd += rng.range(0, 3);
        cd = E.castCd;
      }
      for (const [k, v] of Object.entries(w.empress.stats.dragonRefused)) refused[k] = (refused[k] ?? 0) + v;
    }
    console.log(`[her-dragon] 2 rules: ${rows.length} dragons in 4 fights of 60 s (${rows.map((r) => `seed ${r.seed} at ${r.t.toFixed(1)} s, ${r.dist.toFixed(1)} m, quiet ${r.quiet.toFixed(1)} s`).join('; ')}); refused ${JSON.stringify(refused)}`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      const at = `seed ${r.seed} at ${r.t.toFixed(2)} s`;
      expect(r.phase, at).toBe(2);
      expect(r.dist, at).toBeGreaterThanOrEqual(HUNT_DRAGON.minBirth);
      expect(r.since, at).toBeGreaterThanOrEqual(DRAGON.every - 1e-6);
      expect(r.quiet, at).toBeGreaterThanOrEqual(DRAGON.otherFire - 1e-6);
      expect(r.ways, at).toBe(true);
    }
  });

  // what tempts her: he runs from it; stands; is beside her, her cut ready and no dash; camps on a plinth, the meteor due
  for (const what of ['he runs', 'he stands', 'he is beside her', 'he is on a plinth'] as const)
    it(`3: while one lives she does nothing else and holds the turn; no hit before its warning is over: ${what}`, { timeout: 300_000 }, () => {
      DRAGON.on = true;
      const { w, E, hits } = rig();
      const told: { id: number; kind: string; duration: number }[] = [];
      w.sim.events.on('enemyTelegraph', (e) => void told.push({ id: e.enemyId, kind: e.kind, duration: e.duration }));
      const t0 = castOne(w);
      expect(told).toEqual([{ id: w.empress.id, kind: 'fire', duration: HUNT_DRAGON.coil }]);
      const casts = { ...w.empress.stats.casts };
      const runner = new DragonRun(w);
      let top = 0;
      for (const s of base.solids) if (PLINTH.x >= s.box.min.x && PLINTH.x <= s.box.max.x && PLINTH.z >= s.box.min.z && PLINTH.z <= s.box.max.z) top = Math.max(top, s.box.max.y);
      const bad: string[] = [];
      let steps = 0;
      for (let v = huntDragonOf(w.empress); v && steps < LIFE; v = huntDragonOf(w.empress), steps++) {
        const t = w.empress.tokens();
        if (!t.own || !t.second) bad.push(`tokens ${JSON.stringify(t)}`);
        if (!['dragon', 'move', 'dash'].includes(act(w))) bad.push(act(w));
        if ((w.empress.view().telegraph === 'fire') !== (v.phase === 'coil')) bad.push(`telegraph in the ${v.phase}`);
        if (v.phase === 'hunt' && what === 'he is beside her') {
          E.dashCd = 9;
          E.cutCd = 0;
          place(w, { x: w.empress.pos.x, y: w.empress.pos.y, z: w.empress.pos.z - 1.5 });
        }
        if (v.phase === 'hunt' && what === 'he is on a plinth') {
          E.campT = 9;
          place(w, { x: PLINTH.x, y: top, z: PLINTH.z });
        }
        w.step(what === 'he runs' ? run(runner.next(v.line[0])) : idle());
      }
      const first = hits.length ? hits[0].t - t0 : null;
      console.log(`[her-dragon] 3 ${what}: lived ${(steps * DT).toFixed(2)} s (${JSON.stringify(w.empress.stats.dragonEnds)}), first hit ${first === null ? 'none' : `${first.toFixed(2)} s after its warning began`}, tells ${told.length}, faults ${bad.length}`);
      expect(steps * DT).toBeGreaterThan(HUNT_DRAGON.coil);
      expect(bad).toEqual([]);
      expect(told.length, 'no tell of hers or of a guard but its own').toBe(1);
      expect(w.empress.stats.casts).toEqual(casts);
      expect(w.empress.stats.meteors).toBe(0);
      if (what === 'he stands') expect(first, 'it finds a player who stands').not.toBeNull();
      if (first !== null) expect(first).toBeGreaterThanOrEqual(HUNT_DRAGON.coil - 1e-6);
    });

  type Way = { name: string; phases: ('coil' | 'hunt')[]; end: (w: Court) => void; /** s watched after it (she may start afresh later) */ watch: number; /** of her two tokens, the fewest she then holds: 1 where she fights on or engages him afresh at once */ keeps: 0 | 1; staggered?: boolean };
  const strike = (w: Court, damage: number, poiseDamage: number) => void deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'swipe', damage, knockback: 0, heavy: true, poiseDamage }));
  const WAYS: Way[] = [
    { name: 'her death', phases: ['coil', 'hunt'], end: (w) => strike(w, 9999, 0), watch: 5, keeps: 0 },
    { name: 'a stagger', phases: ['coil'], end: (w) => strike(w, 1, 999), watch: EMPRESS.fireTail + 0.2, keeps: 1, staggered: true },
    { name: 'resetFight', phases: ['coil', 'hunt'], end: (w) => her(w).resetFight(w.ctx()), watch: 1, keeps: 0 },
    { name: 'his death', phases: ['coil', 'hunt'], end: (w) => void deliverHit(w.ctx(), w.player, makeHit({ id: -5, pos: { ...w.empress.pos } }, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 })), watch: 1, keeps: 0 },
    { name: 'his respawn', phases: ['coil', 'hunt'], end: (w) => w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } }), watch: 1, keeps: 1 },
    { name: 'retire', phases: ['coil', 'hunt'], end: (w) => w.empress.retire(w.ctx()), watch: 5, keeps: 0 },
  ];
  for (const way of WAYS)
    for (const phase of way.phases)
      it(`4: ${way.name} in the ${phase} takes it back on that step`, { timeout: 300_000 }, () => {
        DRAGON.on = true;
        const { w, E, hits } = rig();
        castOne(w);
        seconds(w, phase === 'coil' ? 0.4 : HUNT_DRAGON.coil + 0.2);
        expect(huntDragonOf(w.empress)?.phase).toBe(phase);
        const n0 = hits.length;
        way.end(w);
        expect('huntDragon' in w.empress.view(), 'gone on that step').toBe(false);
        if (way.staggered) expect(act(w)).toBe('stagger');
        const mine = [w.empress.id, 3_000_000 + w.empress.id];
        const held = () => mine.filter((id) => E.squad.melee.has(id)).length;
        const atOnce = held();
        let named = 0;
        let least = atOnce;
        seconds(w, way.watch, () => {
          if ('huntDragon' in w.empress.view()) named++;
          least = Math.min(least, held());
        });
        console.log(`[her-dragon] 4 ${way.name} in the ${phase}: ends ${JSON.stringify(w.empress.stats.dragonEnds)}, tokens held then ${atOnce}, least after ${least}, hits of hers in the ${way.watch.toFixed(1)} s after ${hits.length - n0}`);
        expect(w.empress.stats.dragonEnds).toEqual({ owner: 1 });
        expect(w.events('huntDragonEnd').map((e) => [e.p.ownerId, e.p.by]), 'told once').toEqual([[w.empress.id, 'owner']]);
        expect(named).toBe(0);
        expect(hits.length).toBe(n0);
        expect(least).toBe(way.keeps);
        if (way.staggered) expect(w.empress.tokens(), 'the second goes after the tail').toEqual({ own: true, second: false });
      });

  for (const what of ['it hits him', 'he runs from it'] as const)
    it(`5: once it is gone her opening opens on that step, and nothing of hers hits him in it: ${what}`, { timeout: 300_000 }, () => {
      DRAGON.on = true;
      const { w, E, hits } = rig();
      castOne(w);
      const runner = new DragonRun(w);
      let t = 0;
      for (let v = huntDragonOf(w.empress), i = 0; v && i < LIFE; v = huntDragonOf(w.empress), i++) {
        t = w.sim.time;
        w.step(what === 'he runs from it' ? run(runner.next(v.line[0])) : idle());
      }
      expect(huntDragonOf(w.empress)).toBeNull();
      expect(E.openingActive(t), 'open on the step it went').toBe(true);
      expect(E.castCd, 'her cooldown started').toBeGreaterThan(TUNE.castCooldown - 2 * DT);
      const n0 = hits.length;
      const until = E.windowUntil;
      let moved = 0;
      while (w.sim.time < until - 1e-9) {
        const p = { ...w.empress.pos };
        const settling = w.sim.time < t + 0.3; // (she brakes from her walk)
        w.step(idle());
        if (!settling) moved += distXZ(p, w.empress.pos);
      }
      console.log(`[her-dragon] 5 ${what}: ends ${JSON.stringify(w.empress.stats.dragonEnds)}, opening ${(until - t).toFixed(2)} s, she moved ${moved.toFixed(2)} m in it, hits of hers in it ${hits.length - n0}`);
      expect(until - t).toBeCloseTo(TUNE.punishWindow, 6);
      expect(hits.length).toBe(n0);
      expect(moved).toBeLessThan(0.1);
      if (what === 'it hits him') expect(w.empress.stats.dragonEnds).toEqual({ hit: 1 });
      expect(w.events('huntDragonEnd').map((e) => e.p.by), 'told once').toEqual(Object.keys(w.empress.stats.dragonEnds));
    });

  it('6: BAR 4: from 30 seeded places on her floor, a run from the first step of its warning is never hit', { timeout: 1_200_000 }, () => {
    DRAGON.on = true;
    const rng = new Rng(0xba4);
    const refused: Record<string, number> = {};
    const ends: Record<string, number> = {};
    const hit: string[] = [];
    let allowed = 0;
    const probe = court({ level: level() });
    const spawn = { ...probe.empress.pos };
    const c = probe.empress.courtRect;
    for (let n = 0; n < 30; n++) {
      // on free ground, at least 10 m from her
      let at: Vec3 | null = null;
      while (!at) {
        const p = { x: rng.range(c.x0 + 0.5, c.x1 - 0.5), y: spawn.y, z: rng.range(c.z0 + 0.5, c.z1 - 0.5) };
        const g = probe.sim.physics.groundHeight(p.x, p.z, spawn.y + 1).y;
        const free = probe.sim.physics.isFree(bodyBox({ pos: { ...p, y: g + 0.05 }, radius: 0.35, height: 1.7 }));
        if (free && Math.abs(g - spawn.y) < 0.4 && distXZ(p, spawn) >= HUNT_DRAGON.minBirth) at = p;
      }
      const { w } = rig(at);
      const s = w.empress.stats;
      for (let i = 0; i < 600 && !s.dragons && !Object.keys(s.dragonRefused).length; i++) w.step(idle());
      if (!s.dragons) {
        const why = Object.keys(s.dragonRefused)[0] ?? 'no cast in 10 s';
        refused[why] = (refused[why] ?? 0) + 1;
        continue;
      }
      allowed++;
      const runner = new DragonRun(w);
      for (let v = huntDragonOf(w.empress), i = 0; v && i < LIFE; v = huntDragonOf(w.empress), i++) w.step(run(runner.next(v.line[0])));
      const by = Object.keys(s.dragonEnds)[0] ?? 'none';
      ends[by] = (ends[by] ?? 0) + 1;
      if (by === 'hit') hit.push(`(${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    }
    console.log(`[her-dragon] 6 bar 4: ${allowed} of 30 places allowed, ${30 - allowed} refused ${JSON.stringify(refused)}; ends ${JSON.stringify(ends)}; hit ${hit.length}${hit.length ? ` from ${hit.join(' ')}` : ''}`);
    expect(allowed, 'the bar was played').toBeGreaterThan(0);
    expect(ends.none ?? 0, 'every one ended').toBe(0);
    expect(hit).toEqual([]);
  });

  it('5b: its hit that kills him is told as a hit, once, and nothing of hers follows', { timeout: 300_000 }, () => {
    DRAGON.on = true;
    const { w, hits } = rig();
    castOne(w);
    (w.player as unknown as { health: { hp: number } }).health.hp = 1;
    for (let i = 0; i < LIFE && huntDragonOf(w.empress); i++) w.step(idle());
    const n0 = hits.length;
    seconds(w, 1);
    const ends = w.events('huntDragonEnd').map((e) => e.p.by);
    console.log(`[her-dragon] 5b killed by it: he is ${w.player.alive() ? 'alive' : 'dead'}, told ${JSON.stringify(ends)}, ends ${JSON.stringify(w.empress.stats.dragonEnds)}, hits of hers in the second after ${hits.length - n0}`);
    expect(w.events('playerDied').length).toBe(1);
    expect(ends).toEqual(['hit']);
    expect(w.empress.stats.dragonEnds).toEqual({ hit: 1 });
    expect(hits.length).toBe(n0);
  });

  it("8b: never while a guard's blow is landing, though the blow shows no telegraph", { timeout: 300_000 }, () => {
    DRAGON.on = true;
    const out: string[] = [];
    for (const anim of ['slam', 'sweep', 'thrust', 'shove'] as const) {
      const { w } = rig();
      const g = w.heavies[0];
      const view = g.view.bind(g);
      g.view = () => ({ ...view(), anim, telegraph: undefined });
      const s = w.empress.stats;
      for (let i = 0; i < 120 && !s.dragons && !Object.keys(s.dragonRefused).length; i++) w.step(idle());
      out.push(`${anim} ${JSON.stringify(s.dragonRefused)}`);
      expect(s.dragons, anim).toBe(0);
      expect(Object.keys(s.dragonRefused), anim).toEqual(['guard']);
    }
    console.log(`[her-dragon] 8b a guard's blow under way: ${out.join(', ')}`);
  });

  it('7: it lights no fire zone between its birth and its end', { timeout: 300_000 }, () => {
    DRAGON.on = true;
    const out: string[] = [];
    for (const runs of [false, true]) {
      const { w } = rig();
      let zones = 0;
      w.sim.events.on('fireZone', () => void zones++);
      castOne(w);
      const runner = new DragonRun(w);
      for (let v = huntDragonOf(w.empress), i = 0; v && i < LIFE; v = huntDragonOf(w.empress), i++) w.step(runs ? run(runner.next(v.line[0])) : idle());
      expect(huntDragonOf(w.empress)).toBeNull();
      out.push(`${runs ? 'he runs' : 'he stands'} ${zones} (${JSON.stringify(w.empress.stats.dragonEnds)})`);
      expect(zones).toBe(0);
    }
    console.log(`[her-dragon] 7 fire zones lit: ${out.join(', ')}`);
  });

  it('8: her fire across one of his two ways out: the place that allows a dragon refuses it', { timeout: 300_000 }, () => {
    DRAGON.on = true;
    const seen = [false, true].map((burning) => {
      const { w } = rig();
      if (burning) {
        const pos = { x: SPOT.x - 6, y: w.player.pos.y, z: SPOT.z };
        const id = fireField(w.sim.physics).ignite(w.ctx(), { ownerId: w.empress.id, faction: 'enemy', pos, radius: 1.5, duration: 10, hitKind: 'enemyFire', grace: 0.5, hurtHeight: 0.6 });
        expect(id, 'lit').not.toBeNull();
      }
      const s = w.empress.stats;
      for (let i = 0; i < 120 && !s.dragons && !Object.keys(s.dragonRefused).length; i++) w.step(idle());
      return { dragons: s.dragons, refused: { ...s.dragonRefused }, act: act(w) };
    });
    console.log(`[her-dragon] 8 without fire ${JSON.stringify(seen[0])}, with it ${JSON.stringify(seen[1])}`);
    expect(seen[0]).toEqual({ dragons: 1, refused: {}, act: 'dragon' });
    expect(seen[1], 'she casts what she had picked').toEqual({ dragons: 0, refused: { ways: 1 }, act: 'rise' });
  });

  it('9: a roll buys its own 0.27 s and no more: still in its shape when the roll ends to protect him, he is hit', { timeout: 300_000 }, () => {
    DRAGON.on = true;
    const { w, hits } = rig();
    castOne(w);
    let pressed = -1;
    for (let v = huntDragonOf(w.empress), i = 0; v && i < LIFE; v = huntDragonOf(w.empress), i++) {
      const head = v.line[0];
      const now = w.sim.time;
      // far off until late in his roll's protection, then on its head on every step: a gate that held it back for 0.25 s after
      // the first touch would show here (0.45 s)
      if (v.phase === 'hunt' && pressed >= 0 && now - pressed > 0.2) place(w, { x: head.x, y: head.y, z: head.z });
      const press = v.phase === 'hunt' && pressed < 0;
      if (press) pressed = now;
      w.step(press ? scriptedInput([], ['dodge'], [], 0) : idle());
    }
    const after = hits.length ? hits[0].t - pressed : null;
    console.log(`[her-dragon] 9 rolled through: hits ${hits.length}, the first ${after === null ? 'never' : `${after.toFixed(3)} s after the roll began`} (protected to ${MOVE.dodgeIFrameEnd} s), ends ${JSON.stringify(w.empress.stats.dragonEnds)}`);
    expect(hits.length).toBe(1);
    expect(after!).toBeGreaterThan(MOVE.dodgeIFrameEnd - 0.02);
    expect(after!).toBeLessThan(MOVE.dodgeIFrameEnd + 0.1);
  });
});

// Report only, in the long form (JOURNEY_LONG=1): how much of her floor allows it, and how often it is cast in whole fights.
describe.runIf(longForm())('the hunting dragon, how often her court allows it', () => {
  it('10: the share of her floor with two ways out, by how long a way must be', { timeout: 1_200_000 }, () => {
    const w = court({ level: level() });
    const ctx = w.ctx();
    const c = w.empress.courtRect;
    const y = w.empress.pos.y;
    const homes = [{ ...w.empress.pos }];
    for (const fx of [0.25, 0.75]) for (const fz of [0.25, 0.75]) homes.push({ x: c.x0 + (c.x1 - c.x0) * fx, y, z: c.z0 + (c.z1 - c.z0) * fz });
    const guarded = (w.empress as unknown as { fire: unknown; dragonFloor(x: SimContext): (p: Vec3) => boolean });
    guarded.fire ??= fireField(w.sim.physics);
    const floor = guarded.dragonFloor(ctx);
    const inCourt = (p: Vec3) => p.x >= c.x0 && p.x <= c.x1 && p.z >= c.z0 && p.z <= c.z1;
    const NEEDS = [12, 10, 8, 6];
    const n: Record<string, number> = {};
    let places = 0;
    for (let x = c.x0 + 1; x < c.x1; x += 2)
      for (let z = c.z0 + 1; z < c.z1; z += 2) {
        const g = ctx.physics.groundHeight(x, z, y + 1).y;
        if (Math.abs(g - y) > 0.4 || !ctx.physics.isFree(bodyBox({ pos: { x, y: g + 0.05, z }, radius: 0.35, height: 1.7 }))) continue;
        const P = { x, y: g, z };
        const runs = { 'with guards': clearRuns(ctx, P, { inside: floor }), 'without guards': clearRuns(ctx, P, { inside: inCourt }) };
        for (const home of homes) {
          if (distXZ(home, P) < HUNT_DRAGON.minBirth + 1) continue;
          places++;
          const away = yawToward(home, P);
          for (const [who, rs] of Object.entries(runs))
            for (const need of NEEDS) {
              const ways = rs.map((r, i) => ({ r, yaw: (i / rs.length) * Math.PI * 2 })).filter((q) => q.r >= need - 1e-9 && Math.abs(angleDiff(away, q.yaw)) <= (100 * Math.PI) / 180 + 1e-9);
              if (ways.some((a) => ways.some((b) => Math.abs(angleDiff(a.yaw, b.yaw)) > Math.PI / 3 + 1e-9))) n[`${who}, ${need} m`] = (n[`${who}, ${need} m`] ?? 0) + 1;
            }
        }
      }
    const share = Object.entries(n).map(([k, v]) => `${k}: ${((100 * v) / places).toFixed(0)} %`);
    console.log(`[her-dragon] 10 court ${(c.x1 - c.x0).toFixed(1)} x ${(c.z1 - c.z0).toFixed(1)} m, ${places} pairs of places: ${share.join(' · ')}`);
    expect(places).toBeGreaterThan(100);
  });

  for (const kind of ['decent', 'skilled'] as const)
    it(`11: 10 whole fights with it on, ${kind}`, { timeout: 3_600_000 }, () => {
      DRAGON.on = true;
      const refused: Record<string, number> = {};
      const by = { fan: 0, line: 0, ring: 0 };
      const ends: Record<string, number> = {};
      let won = 0, dragons = 0, hits = 0, inWay = 0;
      for (let seed = 1; seed <= 10; seed++) {
        let e: Court['empress'] | null = null;
        const r = fight(kind, seed, { arena: level(), berserk: true, setup: (w) => void (e = w.empress) });
        for (const [k, v] of Object.entries((e as unknown as Court['empress']).stats.dragonRefused)) refused[k] = (refused[k] ?? 0) + v;
        for (const k of ['fan', 'line', 'ring'] as const) by[k] += r.castsBy[k];
        for (const [k, v] of Object.entries(r.dragonEnds)) ends[k] = (ends[k] ?? 0) + (v ?? 0);
        won += r.won ? 1 : 0;
        dragons += r.dragons;
        hits += r.dragonHits;
        inWay += r.guardInWay > 0 ? 1 : 0;
      }
      console.log(`[her-dragon] 11 ${kind}: won ${won}/10, dragons ${dragons}, pips lost to them ${hits}, ends ${JSON.stringify(ends)}, casts ${JSON.stringify(by)}, refused ${JSON.stringify(refused)}, fights with a guard in his way ${inWay}`);
      expect(by.fan + by.line + by.ring).toBeGreaterThan(10);
    });
});
