// THE BLUE KNIGHT's BAY, row 5: THICK GROWTH BEFORE THE GAP. How deep it is along the way out; then the knight at the end of his leash and the decent
// player in the growth, and the stands of row 2 from inside it. `grown` (the kit) says which growth it is: the built level's own, which
// every row has, or a test patch. Lines on a test patch begin with "[bay] test growth".
import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { PLAYER } from '../shared/tuning';
import { bay, begin, press, clearLine, counts, D5, decent, depthAt, grown, KNIGHT_POST, LOSS_BAR, med, ON, say, show, stand, standText, type Stats, T, wayAt, wayPoints, WEAPONS, type XZ } from './dugoutbay.testkit';

const TRIES = 20;
const LIMIT = 60;
const LEASH_END: XZ = { x: -47.5, z: 648 };
const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

interface Try { seed: number; away: boolean; died: boolean; t: number; at: string; s: Stats }

describe.runIf(ON)('the blue knight’s bay, row 5: thick growth before the gap', () => {
  it('(a) nobody gets stuck in it, (b) and nobody shoots him down from it', () => {
    const { full, level, knight, ground } = bay();
    const g = grown();
    const row = (r: string) => (g.own ? r : `test growth ${r}`);
    const ph = new PhysicsWorld(g.level);
    // HOW DEEP, along the way out: as built, on the copy without hunts, and with the growth of this row
    for (const [name, L] of [['the level as built', full], ['the copy (rows 1 to 4)', level], ['the copy with growth (this row)', g.level]] as const)
      say(L === g.level ? row('r5') : 'r5', `${name}: ${wayPoints(1).map((q) => `x ${q.x.toFixed(1)} ${depthAt(L, ph, q).toFixed(1)} m`).join(', ')}`);
    say(row('r5'), g.how);
    const deep = (q: XZ) => depthAt(g.level, ph, q);

    // (a) he starts in the growth, about 3 m from the knight, on the way out
    const from = wayPoints(0.25).filter((q) => q.x > LEASH_END.x && deep(q) > 0.5 && ground.free(q.x, q.z)).sort((a, b) => Math.abs(apart(a, LEASH_END) - 3) - Math.abs(apart(b, LEASH_END) - 3))[0];
    expect(from, 'a place in the growth on the way out').toBeDefined();
    const run = (seed: number, fights: number): Try => {
      const place = new Rng(0x05ab + seed * 7919);
      const b = begin({ level: g.level, knight, ground, at: ground.near(from, place, 0.3), knightAt: ground.near(LEASH_END, place, 0.15), awake: true });
      const bot = decent(b, new Rng(0x7e57 + seed * 977));
      // (while he fights he keeps to the growth)
      bot.stay = (q) => deep(q) > 0;
      let away = false;
      while (b.t() < LIMIT && b.p.alive() && !away) {
        if (b.t() >= fights) bot.goal = D5;
        b.step(bot.act());
        away = b.p.alive() && apart(b.p.pos, D5) < 1;
      }
      return { seed, away, died: !b.p.alive(), t: b.t(), at: show(b.p.pos), s: b.s };
    };
    const stuck: string[] = [];
    for (const [name, what, fights] of [['r5a', 'he leaves at once', 0], ['r5a2', 'he fights there for 15 s, then leaves', 15]] as const) {
      const rs = Array.from({ length: TRIES }, (_, i) => run(i + 1, fights));
      say(row(name), `${what}; he starts at ${show(from)}, ${deep(from).toFixed(1)} m deep, the knight awake at ${show(LEASH_END)}`);
      for (const r of rs) {
        const held = [...r.s.stuckPlayer.map((q) => `the player at ${q}`), ...r.s.stuckKnight.map((q) => `the knight at ${q}`)];
        if (held.length) stuck.push(`${name} seed ${r.seed}: ${held.join(', ')}`);
        if (!r.away || held.length) say(row(name), `seed ${r.seed} ${r.away ? 'away' : `NOT AWAY: ${r.died ? 'died' : 'time up'}`} at ${r.t.toFixed(1)} s, ${r.at}, ${r.s.hearts} hearts lost, he began ${r.s.blows} blows and lost ${r.s.lost.toFixed(0)}${held.length ? `; STUCK: ${held.join(', ')}` : ''}${r.s.returned.length ? `; put back: ${r.s.returned.join(', ')}` : ''}`);
      }
      const n = (f: (r: Try) => boolean) => rs.filter(f).length;
      say(row(name), `away ${n((r) => r.away)} of ${TRIES}, died ${n((r) => r.died)}, hearts ${med(rs.map((r) => r.s.hearts))} at the median (of ${PLAYER.hearts.start}; each try: ${rs.map((r) => r.s.hearts).join(' ')}), ${med(rs.map((r) => r.t)).toFixed(1)} s, he began ${med(rs.map((r) => r.s.blows))} blows, lost ${med(rs.map((r) => r.s.lost)).toFixed(0)}, saw him for ${med(rs.map((r) => r.s.saw)).toFixed(1)} s (medians); stuck: the player in ${n((r) => r.s.stuckPlayer.length > 0)}, the knight in ${n((r) => r.s.stuckKnight.length > 0)} tries`);
    }

    // (b) the stands, at the places of row 2 that lie in the growth, on the way and wherever on the same x the line to his post is clear
    const at: XZ[] = [];
    for (const x of [-46, -44, -42, -40]) {
      const col = Array.from({ length: 57 }, (_, i) => ({ x, z: 642 + i * 0.25 })).filter((q) => ground.free(q.x, q.z) && deep(q) > 0);
      const line = col.filter(clearLine).sort((a, b) => Math.abs(a.z - wayAt(x).z) - Math.abs(b.z - wayAt(x).z))[0];
      const near = col.sort((a, b) => Math.abs(a.z - wayAt(x).z) - Math.abs(b.z - wayAt(x).z))[0];
      if (!near) say(row('r5b'), `x ${x}: no free ground in the growth`);
      else if (!line) say(row('r5b'), `x ${x}: no place in the growth with a clear line to his post; ${show(near)} without one is taken`);
      if (line ?? near) at.push(line ?? near);
    }
    const over: string[] = [];
    let shots = 0;
    for (const q of at)
      for (const weapon of WEAPONS)
        for (const awake of [true, false]) {
          const r = stand(g.level, q, weapon, awake);
          const label = `${show(q)}, ${deep(q).toFixed(1)} m deep, ${apart(q, KNIGHT_POST).toFixed(1)} m from his post, ${weapon}, ${awake ? 'awake' : 'asleep'}`;
          shots += r.shots;
          if (r.s.lost > LOSS_BAR) over.push(`${label}: ${r.s.lost.toFixed(1)}`);
          for (const k of r.s.stuckKnight) stuck.push(`r5b ${label}: the knight at ${k}`);
          say(row('r5b'), `${label}: the player hidden for ${r.s.hid.toFixed(1)} of ${r.t.toFixed(0)} s; ${standText(r)}; what he does (s): ${counts(r.s.doing, 1)}${r.s.lost > LOSS_BAR ? '; OVER THE BAR' : ''}`);
        }
    say(row('r5b'), `${at.length} places, ${over.length} stands over ${LOSS_BAR}${over.length ? `: ${over.join(' | ')}` : ''}`);
    say(row('r5'), `stuck: ${stuck.length ? stuck.join(' | ') : 'nobody'}`);
    expect(shots, 'shots from the growth').toBeGreaterThan(0);
    expect(over).toEqual([]);
    expect(stuck).toEqual([]);
  }, T);

  // (the captain's wish: an enemy who follows him must not be held in the thick canes)
  it('(c) the knight follows him to the end of his leash, is not held at the first canes, and goes home', () => {
    const { knight, ground } = bay();
    const g = grown();
    const row = g.own ? 'r5c' : 'test growth r5c';
    const bad: string[] = [];
    let nearest = Infinity, tries = 0;
    for (const x of [-46.5, -46, -45, -44, -43]) {
      const q = wayAt(x);
      if (!ground.free(q.x, q.z)) {
        say(row, `${show(q)}: no free ground`);
        continue;
      }
      tries++;
      const b = begin({ level: g.level, knight, ground, at: q, knightAt: { x: -55, z: 648 }, awake: true, hearts: 99 });
      // 12 s on the spot (knocked away he comes back), then to the maze's dead end, and he stays there
      const back = ground.field(q, null), off = ground.field(D5, null);
      while (b.t() < 12 && b.p.alive()) b.step(press(b, apart(b.p.pos, q) > 0.6 ? ground.way(b.p.pos, q, back, null).dir : null));
      const east = { ...b.s.eastFeet };
      let home = NaN;
      while (b.t() < 60 && b.p.alive() && Number.isNaN(home)) {
        b.step(press(b, apart(b.p.pos, D5) > 0.8 ? ground.way(b.p.pos, D5, off, null).dir : null));
        if (apart(b.h.pos, KNIGHT_POST) < 1) home = b.t() - 12;
      }
      nearest = Math.min(nearest, apart(east, LEASH_END));
      for (const k of b.s.stuckKnight) bad.push(`from ${show(q)}: held at ${k}`);
      if (Number.isNaN(home)) bad.push(`from ${show(q)}: not home 48 s after the player left, he is at ${show(b.h.pos)}`);
      say(row, `the player at ${show(q)}: he comes to ${show(east)}, ${apart(east, LEASH_END).toFixed(1)} m from the end of his leash; hidden for ${b.s.hid.toFixed(1)} s; ${Number.isNaN(home) ? 'NOT HOME' : `home ${home.toFixed(1)} s after the player left`}; what he does (s): ${counts(b.s.doing, 1)}`);
    }
    say(row, `${tries} places, ${bad.length ? bad.join(' | ') : 'never held, always home'}; nearest to the end of his leash ${nearest.toFixed(1)} m`);
    expect(tries).toBeGreaterThan(2);
    expect(nearest, 'he comes to the canes at all').toBeLessThan(1.5);
    expect(bad).toEqual([]);
  }, T);
});
