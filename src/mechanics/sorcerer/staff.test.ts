// THE STAFF. The user, having fought him: "He shouldnt sink down, he should charge his staff". One height in the whole fight, where an
// ordinary jump brings the sword to him; from one spell to the next he charges, the first CLOSE.staff.still of it without stirring; a
// light blow or a shuriken sets the charge back, a heavy stroke or Ink Fire breaks it. The rows and their bars are the lead's.
import { expect, it, vi } from 'vitest';
import type { Action, InputState, SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { distXZ, Rng } from '../../core/math';
import { makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { CLOSE, SORCERER } from './spells';
import { arena, at, flat, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 1_200_000 });
const WHOLE = SORCERER.rest + SORCERER.charge;
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const gap = (w: Arena) => distXZ(w.sorcerers[0].pos, w.player.pos);
const casts = (w: Arena) => w.sorcerers[0].stats.casts.fan + w.sorcerers[0].stats.casts.ring;
const facing = (w: Arena, down: Action[] = [], pressed: Action[] = []): InputState => {
  const [s, p] = [w.sorcerers[0].pos, w.player.pos];
  return scriptedInput(down, pressed, [], Math.atan2(s.x - p.x, s.z - p.z));
};
const meet = (from: number, a = Math.PI, id = 301, maxHp = 5000): Arena => {
  const w = arena([spawn(id, at(0, 0, 0), a)], at(Math.sin(a) * from, 0, Math.cos(a) * from), { level: flat(), yaw: a + Math.PI, maxHp });
  w.step();
  w.alertAll();
  return w;
};
/** Runs at him and strikes from one ordinary jump. */
const striker = (w: Arena) => {
  let swung = -1;
  return (t: number): InputState => {
    const d = gap(w);
    const up = w.sorcerers[0].pos.y - w.player.pos.y;
    if (w.player.view().grounded) return d < 3.6 ? facing(w, ['forward', 'jump'], ['jump']) : facing(w, ['forward']);
    const reach = d < 2.6 && up < 2.1 && t - swung > 0.2;
    if (reach) swung = t;
    return facing(w, [...(d > 0.8 ? (['forward'] as Action[]) : []), 'jump'], reach ? ['attack'] : []);
  };
};

it('he keeps one height through his whole rhythm, whoever is before him', () => {
  for (const [name, play] of [['stands 10 m off', (w: Arena) => facing(w)], ['runs at him', (w: Arena) => facing(w, ['forward'])]] as [string, (w: Arena) => InputState][]) {
    const w = meet(10);
    const s = w.sorcerers[0];
    w.run(4, () => play(w));
    let [low, high] = [Infinity, -Infinity];
    w.run(40, () => play(w), () => ((low = Math.min(low, s.pos.y)), (high = Math.max(high, s.pos.y)), false));
    console.log(`[staff] a player who ${name}, 40 s: his feet ${low.toFixed(2)} to ${high.toFixed(2)} m up, ${casts(w)} spells`);
    expect(high - low).toBeLessThanOrEqual(0.1);
    expect(casts(w)).toBeGreaterThan(5);
  }
});

it('from spell to spell it takes him at least as long as before; what the staff holds grows all the while, and only its end is a warning', () => {
  const w = meet(10);
  const s = w.sorcerers[0];
  const left: number[] = [];
  let [known, was, back, moved, warned] = [0, 0, 0, 0, Infinity];
  let place: Vec3 | null = null;
  w.run(60, () => facing(w), () => {
    const v = s.view();
    if (casts(w) > known) {
      known = casts(w);
      left.push(w.sim.time);
      was = 0;
      place = null;
    }
    const since = w.sim.time - (left.at(-1) ?? Infinity);
    if (since > 0.6 && since < CLOSE.staff.still - 0.02) (place ??= { ...s.pos }), (moved = Math.max(moved, distXZ(place, s.pos)));
    if (v.castPhase === 'charge') {
      if (v.castT! < was - 1e-9) back++;
      was = v.castT!;
      if (v.telegraph && known > 0) warned = Math.min(warned, v.castT!);
    }
    return false;
  });
  // (the first is begun with a shorter rest, SORCERER.ready)
  const apart = left.slice(1).map((t, i) => t - left[i]);
  console.log(`[staff] ${left.length} spells in 60 s, ${Math.min(...apart).toFixed(2)} to ${Math.max(...apart).toFixed(2)} s apart; in his opening he moves ${moved.toFixed(2)} m; the warning begins at ${warned.toFixed(2)} of the charge; it went back ${back} times`);
  expect(Math.min(...apart)).toBeGreaterThanOrEqual(WHOLE - 0.02);
  expect(moved).toBeLessThan(0.05);
  expect(back).toBe(0);
  expect(warned).toBeGreaterThan(0.6);
});

it('a light blow and a shuriken set the charge back, never by more than 1.2 s in one; a heavy stroke and Ink Fire break it', () => {
  const strike = (kind: 'swipe' | 'shuriken' | 'heavy' | 'fire', when: 'open' | 'warning', times: number, away = false) => {
    const w = meet(10);
    const s = w.sorcerers[0];
    const face = () => (away ? scriptedInput([], [], [], Math.atan2(w.player.pos.x - s.pos.x, w.player.pos.z - s.pos.z)) : facing(w));
    w.run(20, face, () => casts(w) === 1);
    const t0 = w.sim.time;
    if (when === 'warning') w.run(20, face, () => s.debug().act === 'charge');
    w.run(0.5, face);
    for (let i = 0; i < times; i++) {
      s.receiveHit(makeHit(w.player, s, { kind, damage: 0.01, knockback: 2, heavy: kind === 'heavy' }), w.ctx());
      w.run(0.25, face);
    }
    w.run(20, face, () => casts(w) === 2);
    return { later: w.sim.time - t0 - WHOLE, broken: s.stats.broken, w };
  };
  // (a fan: a ring that is struck begins its whole warning anew, so any light blow costs it all it had gathered)
  const inDuel = SORCERER.ringFor as { on: boolean };
  inDuel.on = false;
  try {
    for (const when of ['open', 'warning'] as const) {
      const r = { one: strike('swipe', when, 1).later, thrown: strike('shuriken', when, 1).later, many: strike('swipe', when, 5).later, heavy: strike('heavy', when, 1).later, fire: strike('fire', when, 1).later };
      console.log(`[staff] struck in ${when === 'open' ? 'the opening' : 'the warning'}, the next spell comes later by: a light blow ${r.one.toFixed(2)} s, a shuriken ${r.thrown.toFixed(2)}, five light blows ${r.many.toFixed(2)}, a heavy stroke ${r.heavy.toFixed(2)}, Ink Fire ${r.fire.toFixed(2)}`);
      expect(r.one).toBeGreaterThan(0.4);
      expect(r.one).toBeLessThanOrEqual(0.7);
      expect(r.thrown).toBeGreaterThan(0.2);
      expect(r.thrown).toBeLessThanOrEqual(0.4);
      expect(r.many).toBeLessThanOrEqual(CLOSE.staff.most + 0.15);
      // (broken early in the opening, little is lost; broken in the warning, nearly all of it)
      expect(r.heavy).toBeGreaterThan(when === 'open' ? 0.4 : r.many);
      expect(r.fire).toBeGreaterThan(when === 'open' ? 0.4 : r.many);
    }
  } finally {
    inDuel.on = true;
  }
  // (a ring, for a player who looks away: whatever strikes him, it never burns on less warning than 1.2 s)
  let least = Infinity;
  let rings = 0;
  for (const kind of ['swipe', 'shuriken'] as const) for (const times of [1, 2, 5]) {
    const { w } = strike(kind, 'warning', times, true);
    const lit = w.events('groundTellLit');
    for (const e of w.events('groundTell', (p) => p.kind === 'fireRing')) {
      const l = lit.find((q) => q.p.tellId === e.p.tellId);
      if (l) (least = Math.min(least, l.time - e.time)), rings++;
    }
  }
  console.log(`[staff] ${rings} rings burned while he was struck, the shortest warning ${least.toFixed(2)} s`);
  expect(rings).toBeGreaterThan(5);
  expect(least).toBeGreaterThanOrEqual(SORCERER.charge - 0.02);
});

it('a blow with weight breaks the charge every time it lands, a light one never does', () => {
  // (in the air the heavy stroke does not exist: what has weight there is a drop attack and Ink Fire)
  for (const [kind, heavy, breaks] of [['drop', true, true], ['fire', false, true], ['swipe', false, false], ['shuriken', false, false]] as const) {
    let broke = 0;
    for (let i = 0; i < 10; i++) {
      const w = meet(10, i * 0.6, 301 + i);
      const s = w.sorcerers[0];
      w.run(20, () => facing(w), () => casts(w) === 1 && s.debug().act === 'charge' && s.debug().actT > 0.1 + i * 0.1);
      const was = s.view().castT!;
      s.receiveHit(makeHit(w.player, s, { kind, damage: 0.01, knockback: 2, heavy }), w.ctx());
      if (s.debug().act !== 'charge' && (s.view().castT ?? 0) < was / 3) broke++;
    }
    console.log(`[staff] ${kind} in the warning: broke the charge ${broke} of 10 times`);
    expect(broke).toBe(breaks ? 10 : 0);
  }
});

it('a blow in his opening hurts and shows, but does not move him or end it', () => {
  const w = meet(10);
  const s = w.sorcerers[0];
  w.run(20, () => facing(w), () => casts(w) === 1);
  w.run(0.7, () => facing(w));
  const place = { ...s.pos };
  const hp = s.health.hp;
  s.receiveHit(makeHit(w.player, s, { kind: 'swipe', damage: 5, knockback: 6 }), w.ctx());
  let off = 0;
  w.run(0.8, () => facing(w), () => ((off = Math.max(off, distXZ(place, s.pos))), false));
  expect(s.health.hp).toBe(hp - 5);
  expect(off).toBeLessThan(0.02);
  expect(s.inOpening()).toBe(true);
});

it('nor does a blow with weight or Ink Fire: they empty his staff, but his opening lasts as long as it would have and nothing pushes him', () => {
  const len = CLOSE.staff.still;
  for (const [kind, heavy] of [['swipe', false], ['drop', true], ['heavy', true], ['fire', false]] as const) for (const knockback of [0, 6]) for (const at of [0.5, 1.2]) {
    const w = meet(10);
    const s = w.sorcerers[0];
    w.run(20, () => facing(w), () => casts(w) === 1);
    const t0 = w.sim.time;
    w.run(at, () => facing(w));
    const place = { ...s.pos };
    s.receiveHit(makeHit(w.player, s, { kind, damage: 0.01, knockback, heavy }), w.ctx());
    let off = 0;
    w.run(5, () => facing(w), () => (s.inOpening() ? ((off = Math.max(off, distXZ(place, s.pos))), false) : true));
    const lasted = w.sim.time - t0;
    console.log(`[staff] ${kind}, knockback ${knockback}, ${at} s into his opening: it lasted ${lasted.toFixed(2)} s, he moved ${off.toFixed(2)} m`);
    expect(Math.abs(lasted - len)).toBeLessThan(0.06);
    expect(off).toBeLessThan(0.02);
  }
});

it('at his feet: who stands there and does nothing is hit by 8 fans in 10; who rolls 0.33 s after the throw gets out of it in 4 of 5', () => {
  const row = (rolls: boolean) => {
    let [n, hits, seen] = [0, 0, 0];
    for (let i = 0; i < 40; i++) {
      // (put under him as his warning ends)
      const w = meet(9, i * 0.4, 301 + i);
      const s = w.sorcerers[0];
      if (!w.run(20, () => facing(w), () => s.debug().act === 'charge' && s.debug().spell === 'fan' && s.debug().actT > SORCERER.charge - 0.12)) continue;
      const a = i * 1.7;
      const d = (i % 4) * 0.9;
      Object.assign(s.pos, { x: w.player.pos.x + Math.sin(a) * d, y: s.pos.y, z: w.player.pos.z + Math.cos(a) * d });
      if (!w.run(0.4, () => facing(w), () => casts(w) === 1)) continue;
      const left = w.sim.time;
      n++;
      w.run(1.7, (t) => {
        const q = t - left;
        return facing(w, rolls && q >= 0.33 && q < 0.8 ? [i % 2 ? 'left' : 'right'] : [], rolls && q >= 0.33 && q < 0.35 ? ['dodge'] : []);
      });
      if (w.events('hit', (p) => p.targetId === w.player.id && p.attackerId === s.id).length) hits++;
      if (w.events('groundTell', (p) => p.kind === 'fireDisc').length) seen++;
    }
    return { n, hits, seen };
  };
  const [stays, rolls] = [row(false), row(true)];
  console.log(`[staff] 0 to 2.7 m from under him as the fan leaves: standing still, hit by ${stays.hits} of ${stays.n}; rolling, by ${rolls.hits} of ${rolls.n}`);
  expect(stays.n).toBeGreaterThan(20);
  expect(stays.hits / stays.n).toBeGreaterThanOrEqual(0.8);
  expect(rolls.hits / rolls.n).toBeLessThanOrEqual(0.2);
});

it('alone against a player who only runs at him and strikes he falls no sooner than in his second charge, in 18 of 20', () => {
  const rows: { spells: number; time: number; hearts: number }[] = [];
  for (let i = 0; i < 20; i++) {
    const w = meet(10 + (i % 4) * 3, i * 1.3, 301 + i, 500);
    const play = striker(w);
    const start = w.sim.time;
    w.run(90, play, () => w.sorcerers[0].isDead());
    rows.push({ spells: casts(w), time: w.sim.time - start, hearts: w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0) });
  }
  console.log(`[staff] only runs and strikes, 20 fights: he falls after ${med(rows.map((r) => r.time)).toFixed(1)} s at the median, spells before it ${rows.map((r) => r.spells).join(' ')}, hearts lost ${med(rows.map((r) => r.hearts))} at the median (most ${Math.max(...rows.map((r) => r.hearts))})`);
  expect(rows.filter((r) => r.spells >= 1).length).toBeGreaterThanOrEqual(18);
  // (8.4 s when the user said "A felt fine"; the lead accepts 6.1: alone he is the light one, by the user's own word)
  expect(med(rows.map((r) => r.time))).toBeGreaterThanOrEqual(5.8);
});

it('alone against a player who throws all he has he gets a spell off in 9 of 10, with a hand of 3, of 7 and of none', () => {
  const C = COMBAT as { shurikenMax: number };
  const was = C.shurikenMax;
  try {
    for (const hand of [3, 7, 0]) {
      C.shurikenMax = hand;
      const rows: { spells: number; time: number; hearts: number; begun: number }[] = [];
      for (let i = 0; i < 40; i++) {
        const r = new Rng(300 + i);
        const a = i * 0.7;
        // (he walks up to him, in his sight, and throws as soon as he is in reach, as fast as a hand does)
        const w = arena([spawn(301 + i, at(0, 0, 0), a)], at(Math.sin(a) * 26, 0, Math.cos(a) * 26), { yaw: a + Math.PI, maxHp: 500 });
        const s = w.sorcerers[0];
        const play = striker(w);
        let last = -9;
        let every = 0.4;
        let begun = 0;
        let was_ = 'none';
        w.step();
        const start = w.sim.time;
        w.run(90, (t) => {
          if (!hand) return play(t); // (nothing to throw: he goes in with the sword)
          if (gap(w) > 14) return facing(w, ['forward']);
          if (t - last > every) {
            [last, every] = [t, 0.35 + r.next() * 0.25];
            return facing(w, [], ['throw']);
          }
          return facing(w);
        }, () => {
          const act = s.debug().act;
          if (act === 'charge' && was_ !== 'charge') begun++;
          was_ = act;
          return s.isDead();
        });
        rows.push({ spells: casts(w), begun, time: w.sim.time - start, hearts: w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0) });
      }
      const some = rows.filter((q) => q.spells > 0).length;
      expect(some).toBeGreaterThanOrEqual(36);
      console.log(`[staff] alone, a hand of ${hand}: a spell off in ${some} of 40 (median ${med(rows.map((q) => q.spells))}), ${rows.reduce((x, q) => x + q.spells, 0)} spells of ${rows.reduce((x, q) => x + q.begun, 0)} warnings begun, he falls after ${med(rows.map((q) => q.time)).toFixed(1)} s, hearts lost ${med(rows.map((q) => q.hearts))} at the median`);
    }
  } finally {
    C.shurikenMax = was;
  }
});

it('set back in his warning by one, two or five light blows, he tells it anew: the sign is lit without a break until the spell leaves him', () => {
  for (const blows of [1, 2, 5]) for (let i = 0; i < 6; i++) {
    const w = meet(10, i * 0.9, 301 + i);
    const s = w.sorcerers[0];
    let ends = -Infinity;
    let hitAt = -Infinity;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === s.id) ends = w.sim.time + e.duration;
    });
    w.run(20, () => facing(w), () => s.debug().act === 'charge' && s.debug().actT > 0.4 + i * 0.1);
    const n = casts(w);
    let dark = 0;
    let given = 0;
    w.run(5, () => facing(w), () => {
      if (given < blows && s.debug().act === 'charge' && (given === 0 || w.sim.time - hitAt > 0.2)) {
        s.receiveHit(makeHit(w.player, s, { kind: 'swipe', damage: 2, knockback: 0, heavy: false }), w.ctx());
        given++;
        hitAt = w.sim.time;
      }
      if (casts(w) > n) return true;
      if (s.view().telegraph !== 'fire' || w.sim.time > ends + 1e-6) dark++;
      return false;
    });
    expect(given).toBe(blows);
    expect(dark).toBe(0);
    expect(casts(w)).toBe(n + 1);
    expect(Math.abs(ends - w.sim.time)).toBeLessThan(0.05);
    if (i === 0 && blows === 1) {
      // (and a light blow as it leaves him does not hide the throw)
      const w2 = meet(10, 0.4, 311);
      const s2 = w2.sorcerers[0];
      w2.run(20, () => facing(w2), () => casts(w2) === 1);
      s2.receiveHit(makeHit(w2.player, s2, { kind: 'swipe', damage: 2, knockback: 0, heavy: false }), w2.ctx());
      w2.step(facing(w2));
      expect(s2.view().anim).toBe('cast');
    }
  }
});

it('a charge that is called off leaves nothing of what set it back: the next can be set back by the full 1.2 s again', () => {
  const w = meet(10);
  const s = w.sorcerers[0];
  const q = s as unknown as { setBack: number; breakOff(c: SimContext): void };
  w.run(20, () => facing(w), () => s.debug().act === 'charge' && s.debug().actT > 0.9);
  for (let k = 0; k < 4; k++) s.receiveHit(makeHit(w.player, s, { kind: 'swipe', damage: 1, knockback: 0, heavy: false }), w.ctx());
  expect(q.setBack).toBeGreaterThan(0.5);
  q.breakOff(w.ctx());
  expect(q.setBack).toBe(0);
});

it('a ring or a fan set back by a light blow takes its booked time with his mates along: none of them may strike as it lands', () => {
  const HER = 999;
  type Sq = { canSlash(id: number, at: number, now?: number): boolean; reserveInterval(key: string, id: number, from: number, to: number, now?: number): void };
  for (const spell of ['ring', 'fan'] as const) for (const promised of [false, true]) {
    const w = meet(10, 0.7, 301);
    const s = w.sorcerers[0];
    const q = s as unknown as { squad: Sq; fire: { ring: { litAt: number | null } | null } };
    // (the ring for a player who looks away from him)
    const look = () => (spell === 'fan' ? facing(w) : scriptedInput([], [], [], Math.atan2(w.player.pos.x - s.pos.x, w.player.pos.z - s.pos.z)));
    const got = w.run(30, look, () => s.debug().act === 'charge' && s.debug().spell === spell && s.debug().actT > 0.8);
    expect(got).toBe(true);
    const was = w.sim.time + SORCERER.charge - s.debug().actT;
    const later = was + (spell === 'ring' ? s.debug().actT : CLOSE.staff.light);
    const lands = (t: number) => (spell === 'ring' ? t + SORCERER.ring.closeTime / 2 : t + CLOSE.flight);
    expect(q.squad.canSlash(HER, lands(was), w.sim.time)).toBe(false);
    if (promised) q.squad.reserveInterval('hers', HER, lands(later), lands(later), w.sim.time);
    s.receiveHit(makeHit(w.player, s, { kind: 'swipe', damage: 2, knockback: 0, heavy: false }), w.ctx());
    const now = w.sim.time + SORCERER.charge - s.debug().actT;
    console.log(`[staff] a ${spell} set back${promised ? ', a mate\'s blow promised for its new moment' : ''}: it comes ${(now - was).toFixed(2)} s later`);
    if (promised) expect(now).toBeGreaterThan(later + 0.05);
    else expect(Math.abs(now - later)).toBeLessThan(0.02);
    expect(q.squad.canSlash(HER + 1, lands(now), w.sim.time)).toBe(false);
    if (spell === 'fan') expect(q.squad.canSlash(HER + 1, lands(was) - 0.3, w.sim.time)).toBe(true);
    const n = casts(w);
    w.run(3, look, () => casts(w) > n);
    expect(casts(w)).toBe(n + 1);
    expect(Math.abs(w.sim.time - now)).toBeLessThan(0.05);
  }
});

it('set back, and waiting for a mate who then does not strike: a second light blow does not bring the spell sooner than he has told it anew', () => {
  const HER = 999;
  type Sq = { reserveInterval(key: string, id: number, from: number, to: number, now?: number): void; releaseInterval(key: string): void };
  for (const spell of ['ring', 'fan'] as const) for (const kind of ['swipe', 'shuriken'] as const) {
    const w = meet(10, 0.7, 301);
    const s = w.sorcerers[0];
    const { squad } = s as unknown as { squad: Sq };
    const look = () => (spell === 'fan' ? facing(w) : scriptedInput([], [], [], Math.atan2(w.player.pos.x - s.pos.x, w.player.pos.z - s.pos.z)));
    const early = spell === 'ring' ? 0.8 : 0.5; // (a fan set back by 0.6 s from 0.5 is at its beginning again, and waits from there)
    expect(w.run(30, look, () => s.debug().act === 'charge' && s.debug().spell === spell && s.debug().actT > early)).toBe(true);
    const back = spell === 'ring' ? s.debug().actT : Math.min(CLOSE.staff.light, s.debug().actT);
    const lands = w.sim.time + SORCERER.charge - s.debug().actT + back + (spell === 'ring' ? SORCERER.ring.closeTime / 2 : CLOSE.flight);
    squad.reserveInterval('hers', HER, lands, lands, w.sim.time);
    const blow = (k: 'swipe' | 'shuriken') => s.receiveHit(makeHit(w.player, s, { kind: k, damage: 0.01, knockback: 0, heavy: false }), w.ctx());
    blow('swipe');
    expect(s.debug().actT).toBeLessThan(-0.2); // (he waits for her)
    squad.releaseInterval('hers'); // (she has broken off)
    w.run(0.1, look);
    const told = w.sim.time + SORCERER.charge - s.debug().actT;
    const n = casts(w);
    blow(kind);
    blow(kind);
    w.run(4, look, () => casts(w) > n);
    console.log(`[staff] a ${spell} that waits, struck twice more by a ${kind}: it comes ${(w.sim.time - told).toFixed(2)} s after the time he had told`);
    expect(casts(w)).toBe(n + 1);
    expect(w.sim.time - told).toBeGreaterThan(-0.05);
    expect(w.sim.time - told).toBeLessThan(0.05);
  }
});
