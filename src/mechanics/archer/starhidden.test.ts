// A HIDDEN THROWER (the lead, 52bb7e02): his opening lands, and after it no star from where she has no line to him hurts an archer while she is wary.
// Played at the real posts. JOURNEY_LONG=1: twenty places for each archer, else three.
// (The hit is given to her as the shuriken gives it: from a place without a line many a real throw does not arrive.)
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { angleDiff, box3, dist3, distXZ, Rng, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_GROUPS_ON } from '../../world/journey/palace/gardenGroups';
import { hitCrossesEdge } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { stealthOf } from '../shared/perception';
import { STAR_RULE_OFF } from '../shared/starGuard';
import { yawToward } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { ARCHER_AI, type ArcherActor } from './archer';
import { arena, archerSpawn, at, flatLevel, solid, type Arena } from './testkit';

const N = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.JOURNEY_LONG ? 20 : 3;
const T = { timeout: 1_800_000 };
const ONE = COMBAT.shurikenDamage;
const L = buildJourney(1);
/** (those of them this journey has: on the valley's map 2209 is gone) */
const ARCHERS = [124, 125, 2008, 2101, 2209, 3012, 3013, 3014, 113, 114, 115].filter((id) => L.spawns.enemies.some((e) => e.id === id));
const spawnOf = (id: number) => L.spawns.enemies.find((e) => e.id === id)!;
const say = (s: string) => console.log(`[hidden] ${s}`);
/** (without the field `shortBows`: for the control at the King's fort) */
const LONG_BOWS = { ...L, forts: L.forts.map((f) => ({ ...f, shortBows: undefined })) };
/** Her bow as she holds it toward `to` (archer.ts bowAt). */
const bowOf = (p: Vec3, to: Vec3): Vec3 => {
  const yaw = yawToward(p, to);
  return { x: p.x + Math.sin(yaw) * ARCHER_AI.bowForward, y: p.y + ARCHER_AI.bowHeight, z: p.z + Math.cos(yaw) * ARCHER_AI.bowForward };
};

const world = (id: number, place: Vec3, needLine = true): { w: Arena; a: ArcherActor } => {
  const w = arena([structuredClone(spawnOf(id))], place, { level: needLine ? L : LONG_BOWS });
  const a = w.archers[0];
  a.starsNeedLine = needLine;
  w.run(0.2);
  return { w, a };
};
const heal = (w: Arena) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
const sees = (a: ArcherActor) => (a as unknown as { seen: boolean }).seen;
const lineTo = (w: Arena, a: ArcherActor) => w.sim.physics.lineOfSight(bowOf(a.pos, w.player.pos), w.player.motor.center());
function star(w: Arena, a: ArcherActor) {
  const from = w.player.motor.center();
  const mul = a.awareness() === 'unaware' ? COMBAT.shurikenSneakMul : 1; // (shuriken.ts doubles it)
  return deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'shuriken', damage: ONE * mul, knockback: 2.5, lift: 0.2, poiseDamage: COMBAT.shurikenPoise, from }), thrownFrom: { ...from } });
}
/** `n` places on foot `lo` to `hi` m from her post: with a clear line from her bow, or with none from anywhere on her post. */
function places(id: number, n: number, line: boolean, lo: number, hi: number): Vec3[] {
  const post = spawnOf(id).pos;
  const { w } = world(id, { ...post });
  const ph = w.sim.physics;
  const y0 = w.archers[0].pos.y;
  const stands = [0, 1.2, 2.4].flatMap((r) => Array.from({ length: r ? 8 : 1 }, (_, k) => ({ x: post.x + r * Math.sin((k * Math.PI) / 4), y: y0, z: post.z + r * Math.cos((k * Math.PI) / 4) })));
  const rng = new Rng(id * 7 + (line ? 1 : 0));
  const out: Vec3[] = [];
  for (let t = 0; t < 40_000 && out.length < n; t++) {
    const yaw = rng.range(0, 2 * Math.PI), d = rng.range(lo, hi);
    const x = post.x + Math.sin(yaw) * d, z = post.z + Math.cos(yaw) * d;
    const g = ph.groundHeight(x, z, post.y + 6);
    if (ph.waterAt(x, z) || Math.abs(g.y - post.y) > 15) continue;
    const c = { x, y: g.y + 1.1, z };
    if (dist3(bowOf(stands[0], c), c) > hi || !ph.isFree({ min: { x: x - 0.35, y: g.y + 0.05, z: z - 0.35 }, max: { x: x + 0.35, y: g.y + 1.75, z: z + 0.35 } })) continue;
    if (line ? !ph.lineOfSight(bowOf(stands[0], c), c) : stands.some((s) => ph.lineOfSight(bowOf(s, c), c))) continue;
    if (hitCrossesEdge(w.ctx(), w.archers[0], w.player.id, c)) continue;
    out.push({ x, y: g.y, z });
  }
  return out;
}

afterEach(() => STAR_RULE_OFF.clear());

describe('a hidden thrower', () => {
  // When the garden is on, old palace posts 3012–3014 are replaced by the garden (leaving 7 non-battle posts; 10 when off).
  it('is played at ten real posts or more (seven once the garden replaces 3012–3014)', () =>
    expect(ARCHERS.length, `${ARCHERS}`).toBeGreaterThanOrEqual(GARDEN_GROUPS_ON.on ? 7 : 10));

  it('from hiding, no line: a star every 9 s and every 3.2 s for a minute: 16 lost, and she lives; without the rule she dies (the control)', T, () => {
    for (const id of ARCHERS) {
      const all = places(id, N, false, 20, 40);
      expect(all.length, `${id}: places`).toBeGreaterThan(0);
      for (const every of [9, 3.2]) {
        const minute = (place: Vec3, rule: boolean) => {
          const { w, a } = world(id, place, rule);
          const max = a.maxHp();
          let blind = 0; // stars that landed though she had no line to him, after the opening
          let lined = 0; // stars thrown while she had one
          let stars = 0;
          for (let s = 0; s < 3600 && a.alive(); s++) {
            if (s % Math.round(every * 60) === 0) {
              const line = lineTo(w, a) && sees(a);
              const was = `${a.awareness()}/${a.debug().role}/${a.debug().shot}, ${distXZ(a.pos, spawnOf(id).pos).toFixed(1)} m from her post`;
              const r = star(w, a);
              if (rule && !line && r.applied && stars) say(`${id}: BLIND star ${stars + 1} lands, she ${was}, he at (${place.x.toFixed(1)}, ${place.y.toFixed(1)}, ${place.z.toFixed(1)})`);
              if (line) lined++;
              else if (r.applied && stars) blind++;
              stars++;
            }
            w.run(FIXED_DT);
            heal(w);
          }
          return { lives: a.alive(), lost: max - Math.max(0, a.hp()), blind, lined, went: distXZ(a.pos, spawnOf(id).pos) };
        };
        const r = all.map((p) => minute(p, true));
        const c = all.slice(0, 3).map((p) => minute(p, false));
        const never = r.filter((q) => !q.lined);
        say(`${id}, a star every ${every} s, ${all.length} places without a line: lives ${r.filter((q) => q.lives).length}, lost ${[...new Set(r.map((q) => q.lost))].sort((p, q) => p - q).join(' / ')}; she never had a line in ${never.length}; without the rule dies in ${c.filter((q) => !q.lives).length} of ${c.length}`);
        for (const q of r) expect.soft(q.blind, `${id}, every ${every} s: none lands blind`).toBe(0);
        for (const q of never) expect.soft({ lives: q.lives, lost: q.lost }, `${id}, every ${every} s`).toEqual({ lives: true, lost: 2 * ONE });
        expect.soft(c.some((q) => !q.lives), `${id}: the control`).toBe(true);
      }
    }
  });

  it('from a place with a line she draws within 3 s of the first star, and a star into that draw lands', T, () => {
    let drew = 0, landed = 0, all = 0;
    for (const id of ARCHERS) {
      const spots = places(id, N, true, 14, (L.forts.some((f) => f.id === spawnOf(id).fortId && f.shortBows) ? 29 : 38));
      let d = 0, l = 0, inHiding = 0;
      const after: number[] = [];
      const short = L.forts.some((f) => f.id === spawnOf(id).fortId && f.shortBows);
      // (how she did before the star rule, for the King's fort: there a hit does not tell her where it was thrown from, Fort.shortBows)
      let before = 0;
      if (short) {
        STAR_RULE_OFF.add('archer');
        for (const p of spots) {
          const { w, a } = world(id, p);
          star(w, a);
          let s = 0;
          for (; s < 180 && a.debug().shot !== 'draw'; s++) {
            w.run(FIXED_DT);
            heal(w);
          }
          if (a.debug().shot === 'draw') before++;
        }
        STAR_RULE_OFF.clear();
      }
      for (const p of spots) {
        const { w, a } = world(id, p);
        star(w, a);
        let s = 0;
        for (; s < 180 && a.debug().shot !== 'draw'; s++) {
          w.run(FIXED_DT);
          heal(w);
        }
        if (a.debug().shot !== 'draw' && stealthOf(w.player).hidden) inHiding++; // (he stands in a hiding place: she cannot see him there, and no star of his lands)
        if (a.debug().shot !== 'draw') {
          const seen = () => sees(a);
          const eye = { x: a.pos.x, y: a.pos.y + 1.6, z: a.pos.z };
          const m = w.player.motor.center();
          const off = (Math.abs(angleDiff(a.yaw, yawToward(a.pos, w.player.pos))) * 180) / Math.PI;
          const pitch = (Math.atan2(m.y - eye.y, distXZ(m, eye)) * 180) / Math.PI;
          const why = `he is ${off.toFixed(0)} deg off her front, ${pitch.toFixed(0)} deg up, line from her eye ${w.sim.physics.lineOfSight(eye, m)}`;
          const c = w.player.motor.center();
          const at3 = `at 3 s she is ${a.awareness()}/${a.debug().role}, ${distXZ(a.pos, spawnOf(id).pos).toFixed(1)} m from her post, sees him ${seen()} (${why}, he in a hiding place ${stealthOf(w.player).hidden}), line from her bow ${lineTo(w, a)}, ${dist3(bowOf(a.pos, c), c).toFixed(1)} m, aborts ${JSON.stringify((a as unknown as { aborts: unknown }).aborts)}`;
          let t = 180;
          let sawAt = -1;
          let blindHit = false;
          for (; t < 900 && a.debug().shot !== 'draw'; t++) {
            w.run(FIXED_DT);
            heal(w);
            if (sawAt < 0 && seen()) sawAt = t / 60;
          }
          say(`${id}, no draw within 3 s at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}): ${at3}; first sees him after ${sawAt < 0 ? 'never' : sawAt.toFixed(1)}; draws ${t < 900 ? `after ${(t / 60).toFixed(1)} s` : 'not in 15 s'}; a star now ${(blindHit = !seen() && star(w, a).applied) ? 'LANDS' : 'does not land unseen'}`);
          expect.soft(blindHit, `${id}: hurt by one she does not see`).toBe(false);
          continue;
        }
        d++;
        after.push(s / 60);
        w.run(0.3);
        if (star(w, a).applied) l++;
      }
      say(`${id}, ${spots.length} places with a line: she draws within 3 s in ${d}${after.length ? `, after ${Math.min(...after).toFixed(2)} to ${Math.max(...after).toFixed(2)} s` : ''}; the star into that draw lands in ${l}; he stood in a hiding place in ${inHiding}${short ? `; with the star rule off she draws in ${before}` : ''}`);
      drew += d;
      landed += l;
      all += spots.length;
      // (the lead, 7b5ddeb7: accepted for this fort by name, at most 2 of 20 fewer than without the star rule, until it gets its long bows)
      if (short) expect.soft(d, `${id}: no slower to answer than without the star rule`).toBeGreaterThanOrEqual(before - Math.floor(0.1 * spots.length));
      else expect.soft(d, `${id}: she draws`).toBeGreaterThanOrEqual(Math.ceil(0.9 * (spots.length - inHiding)));
      expect.soft(l, `${id}: and is open in it`).toBe(d);
    }
    say(`all: ${drew} of ${all} draws within 3 s, ${landed} stars land in them`);
  });

  it('a dip in the water and back, no death: she stays wary, the next star from hiding only sparks (Sol); without the rule it kills her (the control)', T, () => {
    const dip = (rule: boolean) => {
      // (a wall between them, 12 m high; the kill volume lies beside him, on his side of it)
      const level = flatLevel([solid(box3(-40, 0, 12, 40, 12, 13))], [{ id: 900, kind: 'killVolume' as const, box: box3(6, -1, -2, 8, 4, 2) }]);
      const w = arena([archerSpawn(5900, at(0, 0, 25), Math.PI)], at(0, 0, 0), { level, player: 'real' });
      const a = w.archers[0];
      a.starsNeedLine = rule;
      w.run(0.3);
      expect(lineTo(w, a)).toBe(false);
      const first = star(w, a).applied;
      for (let s = 0; s < 60 * 60 && a.awareness() !== 'unaware'; s++) w.run(FIXED_DT);
      const pl = w.player as unknown as { hazardReturns: number };
      const n = pl.hazardReturns;
      w.player.pos.x = 7;
      for (let s = 0; s < 240 && pl.hazardReturns === n; s++) w.run(FIXED_DT);
      w.run(0.5);
      return { first, wet: pl.hazardReturns - n, aware: a.awareness(), line: lineTo(w, a), second: star(w, a).applied, lives: a.alive() };
    };
    expect(dip(true)).toEqual({ first: true, wet: 1, aware: 'unaware', line: false, second: false, lives: true });
    expect(dip(false)).toMatchObject({ first: true, wet: 1, aware: 'unaware', line: false, second: true, lives: false });
  });

  it('30 s after she has lost him the opening lands once again, not before; after his respawn at once', T, () => {
    for (const id of ARCHERS) {
      const [p] = places(id, 1, false, 20, 40);
      const lost = () => {
        const { w, a } = world(id, p);
        expect(star(w, a).applied, `${id}: the opening`).toBe(true);
        let s = 0;
        for (; s < 60 * 120 && a.awareness() !== 'unaware'; s++) {
          w.run(FIXED_DT);
          heal(w);
        }
        expect(a.awareness(), `${id}`).toBe('unaware');
        return { w, a, after: s / 60 };
      };
      const early = lost();
      early.w.run(ARCHER_AI.star.wary - 1);
      const e = lineTo(early.w, early.a) ? null : star(early.w, early.a).applied;
      const late = lost();
      late.w.run(ARCHER_AI.star.wary + 1);
      const l = star(late.w, late.a).applied;
      const dead = lost();
      dead.w.sim.events.emit('playerRespawn', { pos: { ...p } });
      dead.w.run(0.5);
      const r = star(dead.w, dead.a).applied;
      say(`${id}: loses him after ${early.after.toFixed(1)} s; 29 s later a star ${e === null ? '(she has a line)' : e ? 'LANDS' : 'sparks'}, 31 s later it ${l ? 'lands' : 'SPARKS'}, after his respawn it ${r ? 'lands' : 'SPARKS'}`);
      expect.soft(e, `${id}: 29 s`).not.toBe(true);
      expect.soft(l, `${id}: 31 s`).toBe(true);
      expect.soft(r, `${id}: respawn`).toBe(true);
    }
  });
});
