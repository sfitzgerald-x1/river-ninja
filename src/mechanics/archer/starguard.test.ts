// STRUCK BY A STAR, SHE MOVES (docs/mechanics/star-guard.md): the archer under the shared rule (shared/starGuard.ts). The user: "archers are too easily
// dispatched with a spam of 3 shurikens". Real player, real throw and real archers wherever a throw's rhythm or flight matters; where only the
// moment of the hit does, the star is given to her as the shuriken gives it (thrownFrom), so that every run has it. Lines start with [star].
import { afterEach, describe, expect, it } from 'vitest';
import type { EnemySpawn, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, dist3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { hitCrossesEdge, setBattleAsleep } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { STAR_RULE_OFF } from '../shared/starGuard';
import { chestOf } from '../shared/targeting';
import { ARCHER, COMBAT, MOVE, STAR } from '../shared/tuning';
import { ARCHER_AI, type ArcherActor } from './archer';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid, type Arena } from './testkit';

const PI = Math.PI;
const T = { timeout: 600_000 };
const say = (s: string): void => console.log(`[star] ${s}`);
const ONE = COMBAT.shurikenDamage;

afterEach(() => STAR_RULE_OFF.clear());
/** Plays with the rule off for the archers (the switch is for tests only). */
function ruleOff<R>(play: () => R): R {
  STAR_RULE_OFF.add('archer');
  try {
    return play();
  } finally {
    STAR_RULE_OFF.delete('archer');
  }
}

// ---------------------------------------------------------------- what every run is watched for
/** Over all runs of this file: her draws, those whose length an evasion changed or that ended with neither arrow nor a reason of their own,
 *  and the steps on which a draw or a jab ran together with an evasion. */
const TALLY = { runs: 0, draws: 0, evasions: 0, changed: 0, cancelled: 0, together: 0 };
type Inner = { cooldown: number; post: Vec3; aborts: Record<string, number>; zoneStats: { answers: number } };
const inner = (a: ArcherActor): Inner => a as unknown as Inner;
const heal = (w: Arena): void => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(99);
const step = (w: Arena, i?: InputState): void => {
  w.step(i);
  heal(w);
  for (const a of w.archers) if (a.evadesNow() && a.debug().shot !== 'none') TALLY.together++;
};
const pass = (w: Arena, seconds: number, i?: () => InputState): void => {
  for (let k = Math.round(seconds / FIXED_DT); k > 0; k--) step(w, i?.());
};
const drawsOf = (w: Arena, a: ArcherActor) => w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'shoot');
function count(w: Arena): void {
  TALLY.runs++;
  for (const a of w.archers) {
    const draws = drawsOf(w, a), loosed = w.releases(a.id);
    TALLY.draws += draws.length;
    TALLY.evasions += a.starGuard.n;
    for (const r of loosed) {
      const begun = draws.filter((d) => d.time <= r.time).at(-1);
      if (!begun || Math.abs(r.time - begun.time - ARCHER.drawTelegraph) > 1e-6) TALLY.changed++;
    }
    const called = Object.values(inner(a).aborts).reduce((s, n) => s + n, 0);
    TALLY.cancelled += Math.abs(draws.length - loosed.length - called - (a.debug().shot === 'draw' ? 1 : 0));
  }
}

// ---------------------------------------------------------------- stars
/** An input that looks at her; beyond the auto-target's range (which leads her and flies straight) it leads her and allows for the drop. */
function look(w: Arena, a: ArcherActor, press: boolean): InputState {
  const c = w.player.motor.center();
  const g = chestOf(a);
  const d = dist3(c, g);
  if (d > COMBAT.throwAutoRange) {
    const t = d / COMBAT.shurikenSpeed;
    g.x += a.vel.x * (t + COMBAT.throwStartup);
    g.z += a.vel.z * (t + COMBAT.throwStartup);
    g.y += 0.5 * COMBAT.shurikenGravity * Math.max(0, t - COMBAT.shurikenFlatTime) ** 2;
  }
  const v = { x: g.x - c.x, y: g.y - c.y, z: g.z - c.z };
  const l = Math.hypot(v.x, v.y, v.z);
  w.setCamera(yawOf(v));
  const i = w.input([], press ? ['throw'] : []);
  i.cameraPos = { ...c };
  i.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
  return i;
}
const thrown = (w: Arena): number => w.events('throw', (p) => p.ownerId === w.player.id).length;
const starHits = (w: Arena, a: ArcherActor) => w.events('hit', (p) => p.targetId === a.id && p.kind === 'shuriken');
/** A star given to her now, thrown from `from` (default: his chest). */
function star(w: Arena, a: ArcherActor, from: Vec3 = w.player.motor.center()): HitResultEx {
  return deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'shuriken', damage: ONE, knockback: 2.5, lift: 0.2, poiseDamage: COMBAT.shurikenPoise, from }), thrownFrom: { ...from } });
}
const cut = (w: Arena, a: ArcherActor, damage: number = COMBAT.swipes[0].damage): HitResultEx => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage, knockback: 3 }));
/** On guard from now, as after a star. */
const guard = (w: Arena, a: ArcherActor): void => void (a.starGuard.until = w.sim.time + STAR.guard);
const alerted = (id: number, d: number, extra: Partial<EnemySpawn> = {}): { w: Arena; a: ArcherActor } => {
  const w = arena([archerSpawn(id, at(0, 0, d), PI, extra)], at(0, 0, 0));
  pass(w, 0.1);
  w.alertAll();
  return { w, a: w.archers[0] };
};
const posted: Partial<EnemySpawn> = { watch: [at(0, 1.2, 0)] };

/** He throws `n` stars at her as fast as the game lets him, beginning at moment `k` of her clock. */
function spam(n: number, d: number, k: number, unaware = false) {
  const w = arena([archerSpawn(5000 + k, at(0, 0, d), unaware ? 0 : PI, !unaware && k % 2 ? posted : {})], at(0, 0, 0));
  const a = w.archers[0];
  w.kit.combat.setShurikenMax(n, false);
  pass(w, 0.1);
  if (!unaware) w.alertAll();
  pass(w, (unaware ? 0.2 : 0.5) + k * 0.2);
  const began: string[] = []; // (what she was at as each star reached her)
  const real = a.receiveHit.bind(a);
  a.receiveHit = (hit, ctx) => {
    if (hit.kind === 'shuriken') began.push(a.debug().shot);
    return real(hit, ctx);
  };
  for (let s = 0; s < 10 / FIXED_DT && thrown(w) < n; s++) step(w, look(w, a, true));
  pass(w, 1.5, () => look(w, a, false));
  count(w);
  const hits = starHits(w, a);
  // (a later star that found her in a draw or a release begun under fire: the rule's own opening, counted apart)
  const open = hits.filter((_, i) => i > 0 && began[i] !== 'none').reduce((s, h) => s + (h.p.damage as number), 0);
  return { thrown: thrown(w), damage: hits.reduce((s, h) => s + (h.p.damage as number), 0) - open, open, evaded: a.starGuard.n };
}

describe('spam', () => {
  for (const unaware of [false, true])
    it(`${unaware ? 'from hiding: the double, and no more' : "alert: one star's worth"}, with 3 and with 7, at 10, 20 and 30 m, 20 moments each`, T, () => {
      const want = unaware ? ONE * COMBAT.shurikenSneakMul : ONE;
      const rows = [3, 7].flatMap((n) => [10, 20, 30].map((d) => {
        const runs = Array.from({ length: 20 }, (_, k) => spam(n, d, k, unaware));
        return { n, d, runs, right: runs.filter((r) => r.damage === want).length, open: runs.filter((r) => r.open > 0).length };
      }));
      for (const r of rows) say(`${unaware ? 'from hiding' : 'alert'}, ${r.n} stars at ${r.d} m: damage ${r.runs.map((x) => x.damage).join(' ')}; ${want} in ${r.right} of 20; evaded ${r.runs.reduce((s, x) => s + x.evaded, 0)}; runs in which a star found her in a draw begun under fire ${r.open} (${r.runs.map((x) => x.open).join(' ')})`);
      for (const r of rows) {
        expect(r.runs.every((x) => x.thrown === r.n), `${r.n} at ${r.d} m: all were thrown`).toBe(true);
        expect(r.right, `${r.n} at ${r.d} m`).toBeGreaterThanOrEqual(19);
      }
    });

  it('(with the rule off the same throws do more than one star: the bench can tell)', T, () => {
    const runs = ruleOff(() => Array.from({ length: 10 }, (_, k) => spam(3, 10, k)));
    const more = runs.filter((r) => r.damage + r.open > ONE).length;
    say(`rule off, 3 stars at 10 m: damage ${runs.map((r) => r.damage + r.open).join(' ')}`);
    expect(more).toBeGreaterThanOrEqual(8);
  });
});

describe('a hand of seven (the lead, 2026-12-23)', () => {
  it('stars alone never kill her while she is alert, 60 of 60; one that lands after the first finds her in an attack she has begun', T, () => {
    const runs = [10, 20, 30].flatMap((d) => Array.from({ length: 20 }, (_, k) => spam(7, d, k)));
    const most = Math.max(...runs.map((r) => r.damage + r.open));
    say(`a hand of 7 at an alert archer, 60 runs: at most ${most} of her ${ARCHER.hp} health; a second star landed in ${runs.filter((r) => r.open > 0).length}, on her while she was free in ${runs.filter((r) => r.damage > ONE).length}`);
    expect(runs.every((r) => r.damage === ONE), 'free, only the first one lands').toBe(true);
    expect(most, 'she lives').toBeLessThan(ARCHER.hp);
  });
});

describe('what kills her', () => {
  it('one star and two cuts do; three stars do not', () => {
    const { w, a } = alerted(5100, 20);
    expect(a.maxHp()).toBe(28);
    expect(star(w, a).applied).toBe(true);
    pass(w, 0.8);
    cut(w, a);
    expect(a.alive()).toBe(true);
    pass(w, 0.2);
    expect(cut(w, a, COMBAT.swipes[1].damage).killed).toBe(true);
    count(w);
    const v = alerted(5101, 20);
    const hits = [0, 1, 2].map(() => ruleOff(() => star(v.w, v.a)));
    expect(hits.every((h) => h.applied)).toBe(true);
    expect(v.a.alive()).toBe(true);
    expect(v.a.hp()).toBe(28 - 3 * ONE);
  });
});

describe('she moves', () => {
  it('after the first star within 0.25 s, 2 m across the line; thrown from within 4 m she ducks where she stands', () => {
    const rows = [20, 3.5].flatMap((d) => [0, 1, 2, 3].map((k) => {
      const { w, a } = alerted(5110 + k, 20);
      inner(a).cooldown = 9;
      pass(w, 0.6);
      inner(a).post = { ...a.pos }; // (she has walked: the way is measured with her post's whole circle round her)
      const from = { x: a.pos.x, y: a.pos.y + 1, z: a.pos.z - d };
      star(w, a, from);
      const t0 = w.sim.time;
      while (!a.evadesNow() && w.sim.time - t0 < 1) step(w);
      const after = w.sim.time - FIXED_DT - t0; // (the step on which she began)
      const p0 = { ...a.pos };
      const shown: { n: number; kind: string; t: number; fromYaw: number }[] = [];
      let s = 0;
      while (a.evadesNow() && s < 60) {
        const v = a.view().starEvade;
        if (v) shown.push({ ...v });
        step(w);
        s++;
      }
      pass(w, 0.05);
      const gone = a.view().starEvade === undefined;
      count(w);
      return { d, after, across: Math.abs(a.pos.x - p0.x), way: distXZ(a.pos, p0), lasted: s * FIXED_DT, s, shown, gone };
    }));
    for (const r of rows) say(`struck from ${r.d} m: she begins after ${r.after.toFixed(3)} s, ${r.across.toFixed(2)} m across, ${r.way.toFixed(2)} m in all, ${r.lasted.toFixed(2)} s`);
    for (const r of rows) {
      // (the first move is in her view on every step of it, and `n` does not count it)
      expect(r.shown.length, 'shown on every step').toBe(r.s);
      expect(r.shown.every((v) => v.n === 0 && v.kind === (r.d > STAR.near ? 'step' : 'duck') && Math.abs(Math.abs(v.fromYaw) - PI) < 0.1)).toBe(true);
      expect(r.shown.every((v, i) => i === 0 || v.t > r.shown[i - 1].t) && r.shown[0].t < 0.1 && r.shown.at(-1)!.t > 0.85, `t runs: ${r.shown.map((v) => v.t.toFixed(2)).join(' ')}`).toBe(true);
      expect(r.gone, 'and gone after it').toBe(true);
      expect(r.after).toBeLessThanOrEqual(STAR.react + 1e-6);
      expect(r.lasted).toBeLessThanOrEqual(STAR.evade + FIXED_DT + 1e-6);
      if (r.d > STAR.near) expect(r.across).toBeGreaterThanOrEqual(STAR.step - 0.1); // (her first step of it is already behind her here)
      else expect(r.way, 'what is left of the knockback, no step').toBeLessThan(0.4);
    }
  });

  it('an evaded star is in her view and on the bus, leaves her health and her draw rights alone, and tells her where he threw from', () => {
    const { w, a } = alerted(5120, 20);
    inner(a).cooldown = 9;
    star(w, a);
    pass(w, 1);
    const hp = a.hp();
    const from = { x: 9, y: 1, z: 20 };
    expect(star(w, a, from)).toMatchObject({ applied: false, deflected: true });
    expect(a.hp()).toBe(hp);
    expect(a.view().starEvade).toMatchObject({ n: 1, kind: 'step' });
    expect(a.debug().perceived!.x).toBeCloseTo(9, 6);
    expect(w.events('deflect', (p) => p.targetId === a.id && p.guard === true && p.kind === 'shuriken')).toHaveLength(1);
    const ts: number[] = [];
    for (let s = 0; s < 60 && a.view().starEvade; s++) {
      ts.push(a.view().starEvade!.t);
      step(w);
    }
    expect(ts.every((t, i) => i === 0 || t >= ts[i - 1])).toBe(true);
    expect(ts[0]).toBeLessThan(0.1);
    expect(ts.at(-1)!).toBeGreaterThan(0.9);
    expect(ts.length).toBeLessThanOrEqual(Math.round(STAR.evade / FIXED_DT) + 3); // (a view shows her last step: one behind the clock)
    // his respawn: nothing of it is left
    star(w, a);
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, 0) });
    expect(a.evadesNow()).toBe(false);
    expect(a.view().starEvade).toBeUndefined();
    expect(star(w, a).applied, 'a first star again').toBe(true);
    count(w);
  });
});

describe('open to a star', () => {
  it('in her draw it lands, 20 moments of 20, and breaks it as today', T, () => {
    const rows = Array.from({ length: 20 }, (_, k) => {
      const { w, a } = alerted(5300 + k, 20);
      for (let s = 0; s < 480 && a.debug().shot !== 'draw'; s++) step(w);
      for (let s = Math.floor(k * 2.7); s > 0; s--) step(w);
      const was = a.debug().shot, t = a.debug().shotT, broken = inner(a).aborts.hit;
      guard(w, a);
      const r = star(w, a);
      const shots = a.shotsFired;
      const after = a.debug().shot;
      pass(w, ARCHER.drawTelegraph);
      count(w);
      return { was, t, applied: r.applied, damage: r.damage, broken: inner(a).aborts.hit - broken, after, arrows: a.shotsFired - shots };
    });
    say(`a star into her draw at ${rows.map((r) => r.t.toFixed(2)).join(' ')} s: lands ${rows.filter((r) => r.applied).length} of 20, breaks it ${rows.filter((r) => r.broken === 1).length} of 20`);
    for (const r of rows) expect(r).toMatchObject({ was: 'draw', applied: true, damage: ONE, broken: 1, after: 'none', arrows: 0 });
  });

  it('a heavy star, out of Phase, sends her reeling: the three thrown right after it only spark; the next cut lands, and the star after the cut too', T, () => {
    const rows = Array.from({ length: 20 }, (_, k) => {
      const { w, a } = alerted(5380 + k, 20);
      inner(a).cooldown = 9; // (no draw: what is asked is the stagger alone)
      pass(w, 0.6);
      const from = w.player.motor.center();
      const heavy = deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'shuriken', damage: ONE, knockback: 2.5, lift: 0.2, poiseDamage: COMBAT.shurikenPoise, from, heavy: true }), thrownFrom: { ...from } });
      step(w);
      const reels = a.view().anim;
      const n = a.starGuard.n;
      const three = [0, 1, 2].map(() => {
        const r = star(w, a);
        step(w);
        return r;
      });
      const evasions = a.starGuard.n - n;
      const c = cut(w, a, 1);
      step(w);
      const after = star(w, a);
      count(w);
      return { heavy: heavy.applied, reels, sparked: three.filter((r) => r.deflected && !r.applied).length, evasions, cut: c.applied, after: after.applied };
    });
    say(`reeling from a heavy star: ${rows.reduce((s, r) => s + r.sparked, 0)} of 60 stars only spark; the cut lands ${rows.filter((r) => r.cut).length} of 20, the star after it ${rows.filter((r) => r.after).length} of 20 (her pose: ${rows[0].reels})`);
    for (const r of rows) expect(r).toMatchObject({ heavy: true, sparked: 3, evasions: 0, cut: true, after: true });
  });

  it('0.1 to 0.5 s after a cut it lands, 20 of 20; 0.7 s after it is evaded', T, () => {
    const after = (steps: number, id: number): HitResultEx => {
      const { w, a } = alerted(id, 20);
      inner(a).cooldown = 9; // (no draw: what is asked is the cut alone)
      pass(w, 0.6);
      guard(w, a);
      expect(cut(w, a, 1).applied).toBe(true);
      for (let s = 0; s < steps; s++) step(w);
      const r = star(w, a);
      count(w);
      return r;
    };
    const lands = Array.from({ length: 20 }, (_, k) => after(6 + Math.round((k * 24) / 19), 5330 + k));
    const late = Array.from({ length: 20 }, (_, k) => after(42, 5360 + k));
    say(`after a cut: 0.1 to 0.5 s ${lands.filter((r) => r.applied).length} of 20 land; 0.7 s ${late.filter((r) => r.deflected).length} of 20 are evaded`);
    expect(lands.every((r) => r.applied)).toBe(true);
    expect(late.every((r) => r.deflected && !r.applied)).toBe(true);
  });
});

describe('pacing', () => {
  it('one star every 3.2 s for a minute: each lands, and she looses at least 80 % of the arrows she looses with the rule off', T, () => {
    const minute = (id: number, d: number) => {
      const { w, a } = alerted(id, d, posted);
      let next = w.sim.time + 1;
      for (let s = 0; s < 60 / FIXED_DT; s++) {
        const n = thrown(w);
        step(w, look(w, a, w.sim.time >= next));
        if (thrown(w) > n) next = w.sim.time + 3.2;
        a.health.heal(99);
      }
      const n = thrown(w);
      pass(w, 1.5);
      count(w);
      return { n, hits: starHits(w, a).length, evaded: a.starGuard.n, arrows: a.shotsFired };
    };
    const all = [15, 20].flatMap((d) => [0, 1, 2, 3].map((k) => [5400 + k, d] as const));
    const on = all.map(([id, d]) => minute(id, d));
    const off = ruleOff(() => all.map(([id, d]) => minute(id, d)));
    const sum = (l: typeof on, key: keyof (typeof on)[number]) => l.reduce((s, r) => s + r[key], 0);
    say(`one star every 3.2 s, 8 minutes: ${sum(on, 'n')} thrown, ${sum(on, 'hits')} land, ${sum(on, 'evaded')} evaded; arrows ${on.map((r) => r.arrows).join(' ')} = ${sum(on, 'arrows')}, rule off ${off.map((r) => r.arrows).join(' ')} = ${sum(off, 'arrows')} (of ${sum(off, 'n')} stars ${sum(off, 'hits')} land)`);
    expect(sum(on, 'n')).toBeGreaterThan(100);
    expect(sum(on, 'evaded')).toBe(0);
    expect(sum(on, 'hits'), 'each lands').toBe(sum(on, 'n'));
    expect(sum(off, 'arrows')).toBeGreaterThan(0);
    expect(sum(on, 'arrows')).toBeGreaterThanOrEqual(0.8 * sum(off, 'arrows'));
  });
  it('a hand of seven thrown as fast as it fills, for a minute: she begins at least 80 % of the draws she begins with no star thrown (the lead, e807a420)', T, () => {
    const minute = (id: number, d: number, throws: boolean) => {
      const { w, a } = alerted(id, d, posted);
      w.kit.combat.setShurikenMax(7, false);
      for (let i = 0; i < 60 / FIXED_DT; i++) {
        step(w, look(w, a, throws));
        a.health.heal(99);
      }
      const n = thrown(w);
      pass(w, 1.5);
      count(w);
      return { n, hits: starHits(w, a).length, evaded: a.starGuard.n, draws: w.events('enemyTelegraph', (e) => e.enemyId === a.id && e.kind === 'shoot').length, arrows: a.shotsFired };
    };
    const all = [15, 20].flatMap((d) => [0, 1, 2, 3].map((k) => [5500 + k, d] as const));
    const stars = all.map(([id, d]) => minute(id, d, true)), none = all.map(([id, d]) => minute(id, d, false));
    const before = ruleOff(() => all.map(([id, d]) => minute(id, d, true)));
    const sum = (l: typeof stars, key: keyof (typeof stars)[number]) => l.reduce((q, r) => q + r[key], 0);
    const told = (l: typeof stars) => `${sum(l, 'n')} thrown, ${sum(l, 'hits')} land, ${sum(l, 'evaded')} evaded, ${sum(l, 'draws')} draws begun, ${sum(l, 'arrows')} arrows loosed`;
    say(`a hand of 7 as fast as it fills, 8 minutes: with the rule ${told(stars)} | rule off ${told(before)} | nobody throws ${told(none)}`);
    expect(sum(stars, 'n')).toBeGreaterThan(100);
    expect(sum(stars, 'draws')).toBeGreaterThanOrEqual(0.8 * sum(none, 'draws'));
  });
});

// ---------------------------------------------------------------- where she stands
/** 20 stars from 20 sides, each evaded, one at a time; what is wrong with any step of any evasion. */
function allRound(w: Arena, a: ArcherActor, level: boolean) {
  const R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;
  const out = { step: 0, duck: 0, turned: 0, way: 0, bad: [] as string[] };
  pass(w, 0.3);
  const home = { ...a.pos }, roams = (a as unknown as { route: Vec3[] | null }).route !== null;
  for (let k = 0; k < 20; k++) {
    for (let s = 0; s < 72; s++) {
      inner(a).cooldown = 9; // (she draws at nobody: every star finds her free)
      step(w);
    }
    if (!roams && distXZ(a.pos, inner(a).post) > ARCHER_AI.postRadius) {
      Object.assign(a.pos, home); // (her own rules took her from her post: it is the post that is asked about)
      Object.assign(a.vel, at(0, 0, 0));
      pass(w, 0.1);
    }
    const p0 = { ...a.pos }, post = inner(a).post, d0 = distXZ(p0, post), n = a.starGuard.n, b = (2 * PI * k) / 20;
    guard(w, a);
    star(w, a, { x: p0.x + Math.sin(b) * 12, y: p0.y + 1, z: p0.z + Math.cos(b) * 12 });
    if (a.starGuard.n === n) {
      out.turned++; // (thrown across an unwon battle's edge, or she was in the air)
      continue;
    }
    const kind = a.starGuard.last!.kind;
    for (let s = 0; s < 40 && a.evadesNow(); s++) {
      inner(a).cooldown = 9;
      step(w);
      const p = a.pos, where = `star ${k}, a ${kind}: (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
      // (stepping down on uneven ground she leaves it for a few steps, a hand high: what is asked is that she never falls)
      // (by what her body rests on, as the game asks it: on a sill her middle may be over the lower side)
      if (!a.view().grounded && Math.abs(a.pos.y - (a as unknown as { supportY: number }).supportY) > MOVE.stepHeight) out.bad.push(`${where}: in the air`);
      if (Math.abs(p.y - p0.y) > (level ? 0.05 : ARCHER_AI.stepDown)) out.bad.push(`${where}: off her surface, she stood at ${p0.y.toFixed(2)}`);
      if (!roams && d0 <= ARCHER_AI.postRadius && distXZ(p, post) > ARCHER_AI.postRadius + 0.02) out.bad.push(`${where}: ${distXZ(p, post).toFixed(2)} m from her post`);
      if (!w.sim.physics.isFree(bodyBox({ pos: { x: p.x, y: p.y + 0.1, z: p.z }, radius: R * 0.95, height: H - 0.2 }))) out.bad.push(`${where}: in a solid`);
    }
    if (kind === 'step') {
      out.step++;
      out.way += distXZ(a.pos, p0);
    } else out.duck++;
  }
  count(w);
  return out;
}
const told = (name: string, r: ReturnType<typeof allRound>): void => say(`${name}: step ${r.step}, duck ${r.duck}${r.turned ? `, not the rule's ${r.turned}` : ''}, mean way ${(r.way / Math.max(1, r.step)).toFixed(2)} m${r.bad.length ? `; WRONG ${r.bad.length}: ${r.bad.slice(0, 3).join('; ')}` : ''}`);

describe('on her platform', () => {
  it('a tower of 3 x 3 m, 8 m high, and a wall 1.2 m wide and 12 m long, with and without a railing: never off it', T, () => {
    const places: { name: string; solids: () => ReturnType<typeof solid>[]; y: number }[] = [
      { name: 'tower', y: 8, solids: () => [solid(box3(-1.5, 0, -1.5, 1.5, 8, 1.5))] },
      { name: 'tower, railing', y: 8, solids: () => [solid(box3(-1.5, 0, -1.5, 1.5, 8, 1.5)), solid(box3(-1.5, 8, 1.4, 1.5, 9, 1.5), 'wood')] },
      { name: 'wall', y: 6, solids: () => [solid(box3(-6, 0, -0.6, 6, 6, 0.6))] },
      { name: 'wall, railing', y: 6, solids: () => [solid(box3(-6, 0, -0.6, 6, 6, 0.6)), solid(box3(-6, 6, 0.5, 6, 7, 0.6), 'wood')] },
    ];
    const rows = places.flatMap((p) => [true, false].map((watches) => {
      const w = arena([archerSpawn(5500, at(0, p.y, 0), 0, watches ? { watch: [at(0, 1.2, 20)] } : {})], at(0, 0, 25), { level: flatLevel(p.solids()) });
      return { name: `${p.name}${watches ? ', a lookout' : ''}`, r: allRound(w, w.archers[0], true) };
    }));
    for (const x of rows) told(x.name, x.r);
    for (const { name, r } of rows) {
      expect(r.bad, name).toEqual([]);
      expect(r.step + r.duck, name).toBe(20);
      expect(r.step, `${name}: there is room for a step`).toBeGreaterThanOrEqual(10);
    }
  });

  it('nor does another body shove her over it while she evades: a battle\'s edge, a brook; without them it does (the control)', T, () => {
    const G = 77;
    /** She ducks (he is near), and a man of another group stands half in her for all of it, on the side away from the edge: how far past x -0.8 she gets. */
    const shoved = (what: 'edge' | 'brook' | 'nothing', id: number): number => {
      const level: Level = { ...flatLevel() };
      if (what === 'edge') level.battles = [{ groupId: G, gap: 0.4, ground: [box3(-40, 0, -40, -0.8, 0, 60)] }];
      if (what === 'brook') level.rivers = [{ points: [{ x: -0.88, y: -70 }, { x: -0.88, y: 70 }], widths: [0.16, 0.16], surfaceY: [1.2, 1.2], flow: 0 }] as Level['rivers'];
      const w = arena([archerSpawn(id, at(0, 0, 3), Math.PI), bladeSpawn(id + 500, at(30, 0, 30), 0, { groupId: 5 })], at(0, 0, 0), { level });
      const a = w.archers[0];
      const b = w.blades[0];
      w.run(0.05);
      a.notice(w.ctx(), { ...w.player.pos }, 'group');
      inner(a).cooldown = 9;
      a.pos.x = -0.7;
      a.pos.z = 3;
      a.vel.x = a.vel.z = 0;
      guard(w, a);
      star(w, a);
      let most = -Infinity;
      for (let s = 0; s < 18; s++) {
        b.pos.x = a.pos.x + 0.25;
        b.pos.y = a.pos.y;
        b.pos.z = a.pos.z;
        b.vel.x = b.vel.z = 0;
        step(w);
        most = Math.max(most, -0.8 - a.pos.x);
      }
      return most;
    };
    const rows = (['nothing', 'edge', 'brook'] as const).map((what) => ({ what, most: Array.from({ length: 10 }, (_, k) => shoved(what, 5800 + k)) }));
    for (const r of rows) say(`shoved by another body while she ducks, ${r.what}: past the line by ${Math.max(...r.most).toFixed(3)} m at most, ${Math.min(...r.most).toFixed(3)} m at least`);
    for (const m of rows[0].most) expect(m, 'he does shove her').toBeGreaterThan(0.1);
    for (const r of rows.slice(1)) for (const m of r.most) expect(m, r.what).toBeLessThanOrEqual(1e-6);
  });

  it("on the way too: another group's battle wakes while she steps, and a brook narrower than her samples: she stops at the edge", T, () => {
    // (thrown from -z, she steps along x: the edge lies 0.8 m from her on both sides; whichever step it wakes on, she is never beyond it)
    const G = 77;
    const over: number[] = [];
    let steps = 0;
    for (let wake = -1; wake <= 24; wake++)
      for (const id of [5700, 5701]) {
        const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground: [box3(-40, 0, -40, -0.8, 0, 60), box3(0.8, 0, -40, 40, 0, 60)] }] };
        const w = arena([archerSpawn(id, at(0, 0, 20), Math.PI)], at(0, 0, 0), { level });
        const a = w.archers[0];
        setBattleAsleep(w.sim.physics, G, wake >= 0);
        w.run(0.05);
        a.notice(w.ctx(), { ...w.player.pos }, 'group');
        inner(a).cooldown = 9;
        a.pos.x = 0;
        a.pos.z = 20;
        a.vel.x = a.vel.z = 0;
        guard(w, a);
        star(w, a);
        let woke = wake < 0;
        let most = 0;
        for (let s = 0; s < 40; s++) {
          if (!woke && s === wake) {
            woke = true;
            if (Math.abs(a.pos.x) > 0.8) break; // (it woke with her already on it: that is not this rule's)
            setBattleAsleep(w.sim.physics, G, false);
          }
          step(w);
          if (woke) most = Math.max(most, Math.abs(a.pos.x) - 0.8);
        }
        if (Math.abs(a.pos.x) > 0.05) steps++;
        over.push(most);
      }
    // (a brook 0.1 m wide and 1.2 m deep, on both sides of her, at every place between two samples)
    const wet: number[] = [];
    for (let k = 0; k < 20; k++) {
      const x = 0.3 + 0.05 * k;
      const brook = (at: number) => ({ points: [{ x: at, y: -70 }, { x: at, y: 70 }], widths: [0.1, 0.1], surfaceY: [1.2, 1.2], flow: 0 });
      const w = arena([archerSpawn(5750 + k, at(0, 0, 20), Math.PI)], at(0, 0, 0), { level: { ...flatLevel(), rivers: [brook(x), brook(-x)] as Level['rivers'] } });
      const a = w.archers[0];
      w.run(0.05);
      a.notice(w.ctx(), { ...w.player.pos }, 'group');
      inner(a).cooldown = 9;
      a.pos.x = 0;
      a.pos.z = 20;
      guard(w, a);
      star(w, a);
      let most = 0;
      for (let s = 0; s < 40; s++) {
        step(w);
        most = Math.max(most, Math.abs(a.pos.x) - (x - 0.05));
      }
      wet.push(most);
    }
    say(`a battle waking on each of 25 steps of her move: farthest over its edge ${Math.max(...over).toFixed(3)} m, she did step in ${steps} of ${over.length} runs; a brook of 0.1 m at 20 places: farthest into it ${Math.max(...wet).toFixed(3)} m`);
    expect(steps, 'she does step').toBeGreaterThan(20);
    for (const m of over) expect(m).toBeLessThanOrEqual(1e-6);
    for (const m of wet) expect(m).toBeLessThanOrEqual(1e-6);
  });

  it('no room at all: she ducks', () => {
    const w = arena([archerSpawn(5510, at(0, 8, 0), 0)], at(0, 0, 25), { level: flatLevel([solid(box3(-0.5, 0, -0.5, 0.5, 8, 0.5))]) });
    const r = allRound(w, w.archers[0], true);
    told('a pillar 1 m wide', r);
    expect(r.bad).toEqual([]);
    expect(r.duck).toBe(20);
  });

  it("every archer's real post of the journey (seed 1)", T, () => {
    const L = buildJourney(1);
    const rows = L.spawns.enemies.filter((e) => e.class === 'archer').map((e) => {
      const w = arena([structuredClone(e)], { ...L.spawns.player }, { level: L, player: 'stub' });
      return { id: e.id, r: allRound(w, w.archers[0], false) };
    });
    for (const x of rows) told(`post of ${x.id}`, x.r);
    expect(rows.length).toBeGreaterThan(0);
    for (const { id, r } of rows) {
      expect(r.bad, `${id}`).toEqual([]);
      expect(r.step + r.duck, `${id}: stars that asked the rule`).toBeGreaterThan(0);
    }
  });
});

describe('her other rules', () => {
  describe("the King's fort, whose archers keep the 30 m bow: no star from beyond it hurts them (the lead)", () => {
    const L = buildJourney(1);
    /** (the same level without the field: what the row is for) */
    const LONG_BOWS: Level = { ...L, forts: L.forts.map((f) => ({ ...f, shortBows: undefined })) };
    const shrine = L.checkpoints.find((c) => c.name === 'Fort shrine')!.pos;
    const post = (level: Level, id: number) => {
      const w = arena([structuredClone(L.spawns.enemies.find((e) => e.id === id)!)], { ...shrine }, { level, player: 'real' });
      w.run(0.1);
      return { w, a: w.archers[0] };
    };
    /** A place `d` m from her bow, on the bearing `yaw`, at the height of the fort's court. */
    const from = (a: ArcherActor, d: number, yaw: number): Vec3 => {
      const bow = { x: a.pos.x + Math.sin(yaw) * ARCHER_AI.bowForward, y: a.pos.y + ARCHER_AI.bowHeight, z: a.pos.z + Math.cos(yaw) * ARCHER_AI.bowForward };
      const y = 7;
      const flat = Math.sqrt(d * d - (bow.y - y) ** 2);
      return { x: bow.x + Math.sin(yaw) * flat, y, z: bow.z + Math.cos(yaw) * flat };
    };

    const RING = (k: number) => 31 + (9 * k) / 19;
    /** A minute of stars at her from `at(a)`: one every 3.2 s, or a hand of seven as fast as he throws and then as it fills. */
    const minute = (level: Level, id: number, k: number, o: { seen: boolean; fast?: boolean; where: 'shrine' | 'ring'; every?: number }) => {
      const { w, a } = post(level, id);
      if (level === LONG_BOWS) a.starsNeedLine = false; // (the control: neither of the two rules)
      w.run(0.05 * k);
      if (o.seen) a.notice(w.ctx(), { ...w.player.pos }, 'group');
      const max = a.maxHp();
      let stars = 0;
      let landed = 0;
      for (let s = 0; s < 3600 && a.alive(); s++) {
        const due = o.fast ? (s < 7 * 18 ? s % 18 === 0 : s % 156 === 0) : s % Math.round((o.every ?? 3.2) * 60) === 0;
        if (due) {
          stars++;
          // (he keeps his distance: she steps about on her post, and from within 30 m a star lands as at any other archer)
          let place = o.where === 'shrine' ? w.player.motor.center() : from(a, RING(k), k * 0.7);
          if (o.where === 'ring') for (let rot = 1; rot <= 12 && hitCrossesEdge(w.ctx(), a, w.player.id, place); rot++) place = from(a, RING(k), k * 0.7 + rot * 0.5);
          // (from hiding the shuriken itself doubles: shuriken.ts, shurikenSneakMul)
          const mul = a.awareness() === 'unaware' ? COMBAT.shurikenSneakMul : 1;
          const r = deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'shuriken', damage: ONE * mul, knockback: 2.5, lift: 0.2, poiseDamage: COMBAT.shurikenPoise, from: place }), thrownFrom: { ...place } });
          if (r.applied) landed++;
        }
        step(w);
      }
      return { lives: a.alive(), lost: max - Math.max(0, a.hp()), stars, landed };
    };

    it('seen, from the Fort shrine and from 31 to 40 m round each of the three: a star every 3.2 s for a minute, and a hand of seven thrown fast: no health lost', T, () => {
      for (const id of [113, 114, 115])
        for (const where of ['ring', 'shrine'] as const) {
          if (where === 'shrine' && id === 115) continue; // (20 m from the shrine: within her bow, she answers)
          for (const fast of [false, true]) {
            const r = Array.from({ length: 20 }, (_, k) => minute(L, id, k, { seen: true, fast, where }));
            say(`short bows, ${id}, seen, from ${where === 'ring' ? '31 to 40 m' : 'the Fort shrine'}, ${fast ? 'seven fast and on as they fill' : 'one every 3.2 s'}: lives ${r.filter((q) => q.lives).length} of 20, health lost at most ${Math.max(...r.map((q) => q.lost))}, stars ${r[0].stars} a run`);
            for (const q of r) expect(q).toMatchObject({ lives: true, lost: 0 });
          }
        }
    });

    it('from hiding the first star still lands with its double, 16, and she lives through the rest of the minute, 20 of 20; without the field she dies (the control)', T, () => {
      for (const id of [113, 114, 115]) {
        const r = Array.from({ length: 20 }, (_, k) => minute(L, id, k, { seen: false, where: 'ring' }));
        const c = Array.from({ length: 5 }, (_, k) => minute(LONG_BOWS, id, k, { seen: false, where: 'ring' }));
        // (how long until she no longer knows of him, if he throws once and is gone: the price of a second opening)
        const loses = Array.from({ length: 5 }, (_, k) => {
          const { w, a } = post(L, id);
          star(w, a, from(a, RING(4 * k), k * 1.3));
          let s = 0;
          for (; s < 60 * 180 && a.awareness() !== 'unaware'; s++) step(w);
          return a.awareness() === 'unaware' ? s / 60 : Infinity;
        });
        say(`short bows, ${id}, from hiding, 31 to 40 m, one every 3.2 s: lives ${r.filter((q) => q.lives).length} of 20, lost ${[...new Set(r.map((q) => q.lost))].join(' / ')}; without the field dies in ${c.filter((q) => !q.lives).length} of 5, by star ${c.map((q) => q.stars).join(' ')}; struck once and he gone, she is unaware again after ${loses.map((t) => t.toFixed(1)).join(' ')} s`);
        for (const q of r) expect(q).toMatchObject({ lives: true, lost: 2 * ONE, landed: 1 });
        expect(c.every((q) => !q.lives)).toBe(true);
      }
    });

    it('his opening from beyond her bow counts once: a star every 9 s, she unaware again each time, takes 16 and no more; after his death it lands once again', T, () => {
      for (const id of [113, 114, 115]) {
        for (const where of ['shrine', 'ring'] as const) {
          if (where === 'shrine' && id === 115) continue; // (within her bow)
          const r = Array.from({ length: 20 }, (_, k) => minute(L, id, k, { seen: false, where, every: 9 }));
          say(`short bows, ${id}, a star every 9 s from hiding, from ${where === 'ring' ? '31 to 40 m' : 'the Fort shrine'}: lives ${r.filter((q) => q.lives).length} of 20, lost ${[...new Set(r.map((q) => q.lost))].join(' / ')}`);
          for (const q of r) expect(q).toMatchObject({ lives: true, lost: 2 * ONE, landed: 1 });
        }
        const { w, a } = post(L, id);
        const far = () => from(a, 35, 0.4);
        const lands = [star(w, a, far()).applied];
        pass(w, 9);
        lands.push(star(w, a, far()).applied);
        w.sim.events.emit('playerRespawn', { pos: { ...shrine } });
        pass(w, 1);
        const again = a.awareness();
        lands.push(star(w, a, far()).applied);
        pass(w, 9);
        lands.push(star(w, a, far()).applied);
        expect({ lands, again }, `${id}`).toEqual({ lands: [true, false, true, false], again: 'unaware' });
      }
    });

    it('from 29 m all is as at any other archer: seen, the first lands and the next is evaded', T, () => {
      for (const id of [113, 114, 115])
        for (let k = 0; k < 20; k++) {
          const { w, a } = post(L, id);
          a.notice(w.ctx(), { ...w.player.pos }, 'group');
          inner(a).cooldown = 9;
          let p29 = from(a, 29, k * 0.7);
          for (let rot = 1; rot <= 12 && hitCrossesEdge(w.ctx(), a, w.player.id, p29); rot++) p29 = from(a, 29, k * 0.7 + rot * 0.5);
          expect(star(w, a, p29).applied, `${id}, first`).toBe(true);
          pass(w, 0.7);
          const next = star(w, a, p29);
          expect({ applied: next.applied, deflected: next.deflected }, `${id}, next`).toEqual({ applied: false, deflected: true });
        }
    });
  });

  it('two quick stars from inside a shrine: the first lands, the second is evaded, exactly one draw answers', () => {
    const L: Level = flatLevel();
    L.checkpoints = [{ id: 1, pos: at(0, 0, 40), shrine: true, name: 'test shrine' }];
    const w = arena([archerSpawn(5600, at(0, 0, 0), 0)], at(4, 0, 30), { level: L });
    const a = w.archers[0];
    pass(w, 0.1);
    w.alertAll();
    pass(w, 3);
    const quiet = drawsOf(w, a).length;
    const first = star(w, a);
    pass(w, COMBAT.throwCooldown);
    const second = star(w, a);
    pass(w, 12);
    count(w);
    say(`from a shrine: draws before ${quiet}, first ${first.applied ? 'lands' : 'does not land'}, second ${second.deflected ? 'evaded' : 'not evaded'}, draws after ${drawsOf(w, a).length - quiet}`);
    expect(quiet).toBe(0);
    expect(first.applied).toBe(true);
    expect(second).toMatchObject({ applied: false, deflected: true });
    expect(drawsOf(w, a).length).toBe(1);
    expect(inner(a).zoneStats.answers).toBe(1);
  });

  it('nobody throws: a minute of a fight, cuts and arrows, is the same step for step with the rule on and off', T, () => {
    const fight = () => {
      const w = arena([archerSpawn(5700, at(0, 0, 16), PI), archerSpawn(5701, at(8, 0, 18), PI), archerSpawn(5702, at(-14, 0, 12), PI, { groupId: 2 }), bladeSpawn(5703, at(5, 0, 14), PI)], at(0, 0, 0));
      pass(w, 0.1);
      w.alertAll();
      const steps: string[] = [];
      for (let s = 0; s < 60 / FIXED_DT; s++) {
        const near = w.archers.filter((e) => e.alive()).sort((p, q) => distXZ(p.pos, w.player.pos) - distXZ(q.pos, w.player.pos))[0];
        if (near) w.setCamera(yawOf({ x: near.pos.x - w.player.pos.x, y: 0, z: near.pos.z - w.player.pos.z }));
        const d = near ? distXZ(near.pos, w.player.pos) : Infinity;
        const chase = s % 360 < 240; // (he comes, and lets them be for a while)
        step(w, w.input(chase && d > 1.6 ? ['forward'] : [], chase && d < 2.4 && s % 18 === 0 ? ['attack'] : []));
        for (const e of w.enemies) if (e.alive()) (e as unknown as { health: { heal(n: number): void } }).health.heal(99); // (nobody dies of it: a whole minute)
        steps.push(JSON.stringify([w.player.pos, ...w.enemies.map((e) => [e.view(), e.awareness()]), ...w.archers.map((a) => [a.debug().shot, a.debug().shotT, a.debug().goal])]));
      }
      count(w);
      return { steps, stars: thrown(w), cuts: w.archers.reduce((n, a) => n + w.events('hit', (p) => p.targetId === a.id && p.attackerId === w.player.id).length, 0), arrows: w.releases().length };
    };
    const on = fight(), off = ruleOff(fight);
    const differs = on.steps.findIndex((s, i) => s !== off.steps[i]);
    say(`nobody throws: ${on.steps.length} steps, ${on.cuts} cuts on archers, ${on.arrows} arrows; first step that differs ${differs} (-1: none)`);
    expect(on.stars).toBe(0);
    expect(on.cuts).toBeGreaterThan(0);
    expect(on.arrows).toBeGreaterThan(0);
    expect(on.steps.length).toBe(off.steps.length);
    expect(differs).toBe(-1);
  });

  it('no trick: over all the runs above not one draw is cancelled, delayed or shortened by an evasion, and none runs together with one', () => {
    say(`all runs: ${JSON.stringify(TALLY)}`);
    expect(TALLY.runs).toBeGreaterThan(0);
    expect(TALLY.changed).toBe(0);
    expect(TALLY.cancelled).toBe(0);
    expect(TALLY.together).toBe(0);
  });
});
