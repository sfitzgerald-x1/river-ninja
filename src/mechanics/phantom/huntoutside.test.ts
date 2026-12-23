// FROM OUTSIDE and THE GLADE's TRUCE (the Mechanics Lead's ruling 18303077): NO PLACE OUTSIDE THE BOUNDS LETS HIM HURT A
// HUNTER THAT CANNOT ANSWER HIM THERE. (a) a hunter he damages from outside starts no hunt: it and its group answer as
// main's ordinary leashed ambush (its cue and floors, marked arrivals and strikes, an ANSWER LEASH from its post); (b) one
// he hurt within the answer window before a LEFT end answers instead of going home; (c) a sleeper beyond its answer leash
// of him cannot be targeted or damaged while he is outside; (d) back inside mid-answer, it rejoins the hunt; (e) inside a
// glade he can target or damage no hunter, and nothing he throws wakes one.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { COMBAT, NINJA } from '../shared/tuning';
import { HUNT, HUNT_WAVES } from './hunt';
import { at, GLADE, huntField, huntWorld, Puppet } from './huntkit';
import type { PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const W0 = { ...HUNT_WAVES };
afterEach(() => Object.assign(HUNT_WAVES, W0));

/** One lone hunter at `post` (facing −Z, into the field); him at `him`, standing. */
function lone(post: Vec3, him: Vec3, solids: { id: number; box: { min: Vec3; max: Vec3 }; material: string }[] = []) {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: [post] });
  for (const b of solids) (f.level.solids as unknown[]).push(b);
  const pl = new Puppet(him);
  pl.hpNow = 999;
  pl.plan = () => ({ pos: { ...pl.pos } });
  const w = huntWorld(f.level, pl, { activation: true });
  w.run(0.2);
  const h = w.hunters[0] as PhantomActor;
  const throwAt = (q: PhantomActor) => q.receiveHit({ attackerId: pl.id, damage: 12, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...q.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
  return { f, pl, w, h, throwAt };
}

describe('THE HUNT: from outside the bounds', () => {
  it('(a) a hunter he damages from OUTSIDE starts no hunt: it answers as an ordinary leashed ambusher — its cue, a telegraph at him within 1.4–3 s of the hit, strikes; no kill without it having struck', () => {
    const s = lone(at(0, 0, 80), at(0, 0, 95)); // (5 m beyond the north edge; its post 15 m off)
    const hitAt: number[] = [];
    let killedBeforeStriking = false;
    for (let k = 0; k < 24 && !s.h.isDead(); k++) {
      if (s.h.view().untargetable !== true && s.h.alive()) {
        const r = s.throwAt(s.h) as B;
        if (r?.applied) hitAt.push(s.w.sim.time);
        if (s.h.isDead() && s.w.ev('enemyTelegraph').length === 0) killedBeforeStriking = true;
      }
      s.w.run(2.5);
    }
    const tells = s.w.ev('enemyTelegraph');
    const firstTell = tells[0]?.time ?? Infinity;
    console.log(`[outside a] hits ${hitAt.length} (first ${hitAt[0]?.toFixed(2)}), hunts ${s.w.ev('hunt').length}, ambush cues ${s.w.ev('ambush').length}, telegraphs ${tells.length} (first ${(firstTell - hitAt[0]).toFixed(2)} s after the first hit), his hits taken ${s.pl.hits.length}, dead ${s.h.isDead()}`);
    expect(hitAt.length).toBeGreaterThan(0);
    expect(s.w.ev('hunt').length).toBe(0);
    expect(s.w.ev('ambush').length).toBeGreaterThan(0);
    expect(firstTell - hitAt[0]).toBeGreaterThanOrEqual(1.4 - FIXED_DT - 1e-9);
    expect(firstTell - hitAt[0]).toBeLessThanOrEqual(3 + 1e-9);
    expect(s.pl.hits.length).toBeGreaterThan(0);
    expect(killedBeforeStriking).toBe(false);
  }, BACKSTOP);
  it('(a) …and when he walks beyond its ANSWER LEASH it lets go by main\'s rule: home, hidden, re-armed at its CURRENT health — a sleeping hunter again', () => {
    const s = lone(at(0, 0, 80), at(0, 0, 95));
    s.throwAt(s.h);
    s.w.run(4);
    const hp = s.h.hp();
    s.pl.pos = at(0, 0, 80 + HUNT.answerLeash + 8);
    s.w.run(8);
    console.log(`[outside a-letgo] role ${s.h.huntRole()} awareness ${s.h.awareness()} hp ${s.h.hp()} (was ${hp}) at its post ${Math.hypot(s.h.pos.x, s.h.pos.z - 80).toFixed(2)} m`);
    expect(s.h.huntRole()).toBe('asleep');
    expect(s.h.awareness()).toBe('unaware');
    expect(s.h.hp()).toBe(hp);
    expect(Math.hypot(s.h.pos.x, s.h.pos.z - 80)).toBeLessThan(0.5);
  }, BACKSTOP);
  it('(c) while he is outside, a SLEEPING hunter beyond its answer leash of him can be neither targeted nor damaged (no wake)', () => {
    const s = lone(at(0, 0, 50), at(0, 0, 95)); // (45 m: beyond the 32 m answer leash)
    s.w.run(0.1);
    const r = s.throwAt(s.h) as B;
    s.w.run(3);
    console.log(`[outside c] applied ${r?.applied}, untargetable ${s.h.view().untargetable}, role ${s.h.huntRole()}, cues ${s.w.ev('ambush').length}`);
    expect(r?.applied ?? false).toBe(false);
    expect(s.h.view().untargetable).toBe(true);
    expect(s.h.huntRole()).toBe('asleep');
    expect(s.w.ev('ambush').length).toBe(0);
  }, BACKSTOP);
  it('(c) the ANSWER RANGE is the phantom\'s own alert vision (derived), and covers the throw\'s auto-aim', () => {
    expect(HUNT.answerRange).toBe(NINJA.visionRangeAlert);
    expect(HUNT.answerRange).toBeGreaterThanOrEqual(COMBAT.throwAutoRange);
    expect(HUNT.answerLeash).toBeGreaterThanOrEqual(HUNT.answerRange + 7.5); // (the let-go leash: the answer range + the appear band)
  });
  // (c) BINDS ONLY BEYOND THE ANSWER RANGE; INSIDE IT NO DAMAGED HUNTER GOES UNANSWERED (the Lead's 0d7f2a4d / 7dccedfc: an
  // unaimed throw flies ~60 m; a sleeper 24.5 m off deflects it, one 23.5 m off answers at once) — him 1 m out, and well out
  for (const out of [1, 12] as const)
    for (const [d, answers] of [[HUNT.answerRange - 0.5, true], [HUNT.answerRange + 0.5, false]] as const)
      it(`(c) THE BOUNDARY: him ${out} m beyond the north edge, a sleeper ${d} m off: ${answers ? 'answers him (its cue, a telegraph within 1.4–3 s)' : 'deflects (no damage, no wake, no hunt event)'}`, () => {
        const him = at(0, 0, 90 + out);
        const s = lone(at(0, 0, him.z - d), him);
        s.w.run(0.1);
        const hp0 = s.h.hp();
        const t0 = s.w.sim.time;
        const r = s.throwAt(s.h) as B;
        s.w.run(4);
        const tell = s.w.ev('enemyTelegraph')[0]?.time ?? Infinity;
        console.log(`[outside c-boundary] out ${out} m, post ${d} m: applied ${r?.applied}, hp ${hp0} → ${s.h.hp()}, cues ${s.w.ev('ambush').length}, hunts ${s.w.ev('hunt').length}, first telegraph ${(tell - t0).toFixed(2)} s`);
        expect(s.w.ev('hunt').length).toBe(0);
        if (answers) {
          expect(r?.applied).toBe(true);
          expect(s.w.ev('ambush').length).toBeGreaterThan(0);
          expect(tell - t0).toBeGreaterThanOrEqual(1.4 - FIXED_DT - 1e-9);
          expect(tell - t0).toBeLessThanOrEqual(3 + 1e-9);
        } else {
          expect(r?.applied ?? false).toBe(false);
          expect(s.h.hp()).toBe(hp0);
          expect(s.w.ev('ambush').length).toBe(0);
          expect(s.h.huntRole()).toBe('asleep');
        }
      }, BACKSTOP);
  // (the Lead's e4438ed6) HIT-AND-RUN FROM OUTSIDE IS MAIN'S ORDINARY DISENGAGE: the rule is about PLACES — nowhere he can
  // STAND lets him hurt a hunter that cannot answer him there. A runner it cannot catch (chase 7.5 under his 8.5) is let
  // go by main's leash rule, and it goes home at its current health; a player who STOPS within its answer range is answered.
  it('(c) HIT AND RUN: hit at 23 m, backing straight off at a run — it lets go by main\'s leash rule about 2 s after the hit and goes home hidden at its current health', () => {
    const him = at(0, 0, 91);
    const post = at(0, 0, him.z - 23);
    const s = lone(post, him);
    s.w.run(0.1);
    const r = s.throwAt(s.h) as B;
    const t0 = s.w.sim.time;
    const hp = s.h.hp();
    s.pl.plan = (t: number) => ({ pos: at(0, 0, him.z + 8.5 * Math.max(0, t - t0)), vel: { x: 0, y: 0, z: 8.5 } });
    let letGoAt = -1;
    for (let k = 0; k < 10 * 60 && letGoAt < 0; k++) {
      s.w.step();
      if (s.h.huntRole() === 'asleep' && s.h.awareness() === 'unaware' && !s.h.huntAnswering()) letGoAt = s.w.sim.time;
    }
    s.w.run(6);
    console.log(`[outside c-runoff] applied ${r?.applied}; let go ${letGoAt < 0 ? 'never' : (letGoAt - t0).toFixed(2) + ' s'} after the hit; hp ${s.h.hp()} (was ${hp}); at its post ${Math.hypot(s.h.pos.x - post.x, s.h.pos.z - post.z).toFixed(2)} m, hidden ${s.h.huntRole() === 'asleep'}`);
    expect(r?.applied).toBe(true);
    expect(letGoAt).toBeGreaterThan(0);
    expect(letGoAt - t0).toBeLessThanOrEqual(3);
    expect(s.h.hp()).toBe(hp);
    expect(s.h.huntRole()).toBe('asleep');
    expect(Math.hypot(s.h.pos.x - post.x, s.h.pos.z - post.z)).toBeLessThan(0.5);
  }, BACKSTOP);
  it('(c) …but if he STOPS within its answer range he is answered: hit at 13 m, back off 10 m and stop — a telegraph at him within 3 s of his stop', () => {
    const him = at(0, 0, 91);
    const s = lone(at(0, 0, him.z - 13), him);
    s.w.run(0.1);
    const r = s.throwAt(s.h) as B;
    const t0 = s.w.sim.time;
    const stopAt = t0 + 10 / 8.5;
    s.pl.plan = (t: number) => (t < stopAt ? { pos: at(0, 0, him.z + 8.5 * Math.max(0, t - t0)), vel: { x: 0, y: 0, z: 8.5 } } : { pos: at(0, 0, him.z + 10) });
    s.w.run(6);
    const tell = s.w.ev('enemyTelegraph').find((e: B) => e.time >= t0)?.time ?? Infinity;
    console.log(`[outside c-stop] applied ${r?.applied}; stopped ${(stopAt - t0).toFixed(2)} s after the hit, 23 m from its post; first telegraph ${(tell - t0).toFixed(2)} s after the hit (${(tell - stopAt).toFixed(2)} s after the stop); his hits taken ${s.pl.hits.length}`);
    expect(r?.applied).toBe(true);
    expect(tell - t0).toBeGreaterThanOrEqual(1.4 - FIXED_DT - 1e-9);
    expect(tell - stopAt).toBeLessThanOrEqual(3 + 1e-9);
  }, BACKSTOP);
  // THE VILLAGE ROOF (the Lead's 9e819388): a top no hunter can reach (5.5 m over the ground, beyond the 2 m reach), outside
  // the bounds — the parked roof-perch class: he hits each sleeper within the answer range exactly ONCE and kills none; it
  // waits phased and untargetable until he comes down; nothing is ever stranded phased.
  const ROOF = { id: 9001, box: { min: at(-3, 0, 91), max: { x: 3, y: 5.5, z: 97 } }, material: 'roof' };
  function onRoof() {
    const s = lone(at(0, 0, 77), { x: 0, y: 5.5, z: 94 }, [ROOF]); // (the sleeper 17 m off; him on the roof, 4 m outside)
    s.w.run(0.3);
    const hp0 = s.h.hp();
    const r = s.throwAt(s.h) as B;
    const t0 = s.w.sim.time;
    let more = 0;
    for (let k = 0; k < 20; k++) {
      s.w.run(0.5);
      const q = s.throwAt(s.h) as B;
      if (q?.applied) more++;
    }
    return { s, hp0, r, t0, more };
  }
  it('(c) THE VILLAGE ROOF: one hit lands; the hunter phases; 20 more throws do no damage and wake nobody; it waits untargetable', () => {
    const { s, hp0, r, more } = onRoof();
    const v = s.h.view();
    console.log(`[outside roof] first hit ${r?.applied} (hp ${hp0} → ${s.h.hp()}), 20 more landed ${more}, untargetable ${v.untargetable}, presence ${(v.presence ?? 1).toFixed(2)}, seq ${(s.h.debug() as B).seq}, cues ${s.w.ev('ambush').length}, telegraphs ${s.w.ev('enemyTelegraph').length}, hunts ${s.w.ev('hunt').length}`);
    expect(r?.applied).toBe(true);
    expect(more).toBe(0);
    expect(s.h.hp()).toBe(hp0 - (r?.damage ?? 0));
    expect(v.untargetable).toBe(true);
    expect(s.w.ev('ambush').length).toBe(1);
    expect(s.w.ev('enemyTelegraph').length).toBe(0);
    expect(s.w.ev('hunt').length).toBe(0);
  }, BACKSTOP);
  // measured: on the forest side it sees him at once (1.43 s); behind the hut, out of its sight, main's search walks it round
  // the hut to his last-known spot and it finds him (6.78 s)
  for (const [side, z, lo, hi] of [['the forest side', 90.6, 1.4, 3], ['the far side, behind the hut', 99, 1.4, 8]] as const)
    it(`(c) THE VILLAGE ROOF: HE STEPS DOWN on ${side} (still outside) → it telegraphs at him within ${lo}–${hi} s of his landing`, () => {
      const { s } = onRoof();
      s.pl.plan = () => ({ pos: at(0, 0, z) });
      s.w.step();
      const landed = s.w.sim.time;
      const tr: string[] = [];
      for (let k = 0; k < 40 && !s.w.ev('enemyTelegraph').some((e: B) => e.time >= landed); k++) {
        s.w.run(0.5);
        const d = s.h.debug() as B;
        tr.push(`${(s.w.sim.time - landed).toFixed(1)}:${d.seq}/${s.h.awareness()}/${Math.hypot(s.h.pos.x, s.h.pos.z - z).toFixed(0)}m`);
      }
      const tell = s.w.ev('enemyTelegraph').find((e: B) => e.time >= landed)?.time ?? Infinity;
      console.log(`[outside roof-down ${side}] first telegraph ${(tell - landed).toFixed(2)} s after his landing · ${tr.filter((_, k) => k % 2 === 1).join(' ')}`);
      expect(tell - landed).toBeGreaterThanOrEqual(lo - FIXED_DT - 1e-9);
      expect(tell - landed).toBeLessThanOrEqual(hi + 1e-9);
    }, BACKSTOP);
  it('(c) THE VILLAGE ROOF: he walks off beyond its let-go leash while it waits → it goes home hidden at its current health, asleep: nothing stranded phased', () => {
    const { s } = onRoof();
    const hp = s.h.hp();
    s.pl.plan = () => ({ pos: at(0, 0, 77 + HUNT.answerLeash + 8) });
    s.w.run(10);
    const v = s.h.view();
    const all = s.w.hunters.map((h) => `#${h.id} ${(h as PhantomActor).huntRole()}/${(h as PhantomActor).huntAnswering() ? 'answering' : '-'}/${h.view().untargetable ? 'phased' : 'drawn'}`);
    console.log(`[outside roof-off] role ${s.h.huntRole()} answering ${s.h.huntAnswering()} aware ${s.h.awareness()} hp ${s.h.hp()} (was ${hp}) untargetable ${v.untargetable} seq ${(s.h.debug() as B).seq} phaseOut ${(s.h as B).phaseOut} presence ${v.presence} at its post ${Math.hypot(s.h.pos.x, s.h.pos.z - 77).toFixed(2)} m · every member: ${all.join(' ')}`);
    expect(s.h.huntRole()).toBe('asleep');
    expect(s.h.huntAnswering()).toBe(false);
    expect(s.h.awareness()).toBe('unaware');
    expect(s.h.hp()).toBe(hp);
    expect(Math.hypot(s.h.pos.x, s.h.pos.z - 77)).toBeLessThan(0.5);
    // nothing stranded PHASED: no member mid-sequence or phased out, every body fully present (its `untargetable` now is
    // rule (c) — he stands beyond the answer range — not a phase)
    for (const h of s.w.hunters as PhantomActor[]) {
      expect(h.huntRole()).toBe('asleep');
      expect(h.huntAnswering()).toBe(false);
      expect((h.debug() as B).seq).toBe('none');
      expect((h as B).phaseOut).toBe(false);
      expect(h.view().presence ?? 1).toBe(1);
    }
  }, BACKSTOP);
  it('(b) HIT, THEN STEP OUT: a striker he hurt within the answer window before the LEFT end answers him instead of going home', () => {
    HUNT_WAVES.wave = 1e9;
    const s = lone(at(0, 0, 70), at(0, 0, 76)); // (inside, 6 m from it: it notices him)
    s.pl.plan = (t) => ({ pos: at(0, 0, 76), vel: at(0, 0, t < 0.6 ? 2 : 0) });
    s.w.run(3, undefined, () => s.h.huntRole() === 'striker');
    expect(s.h.huntRole()).toBe('striker');
    // (it must have a body to hit: a striker between its portals has none)
    s.w.run(6, undefined, () => (s.h.view().presence ?? 1) >= 1 && !s.h.view().untargetable && (s.h as B).debug().seq === 'none');
    const r = s.throwAt(s.h) as B;
    expect(r?.applied).toBe(true);
    s.pl.plan = () => ({ pos: at(0, 0, 95) }); // (out, beyond the north edge)
    s.w.run(1.5);
    const ends = s.w.ev('hunt', (p) => p.state === 'ended');
    console.log(`[outside b] ends ${ends.map((e) => e.p.reason).join(',')}, role ${s.h.huntRole()}, answering ${(s.h as B).huntAnswering()}, awareness ${s.h.awareness()}`);
    expect(ends.map((e) => e.p.reason)).toContain('left');
    expect((s.h as B).huntAnswering()).toBe(true);
    expect(s.h.awareness()).not.toBe('unaware');
    const n0 = s.w.ev('enemyTelegraph').length;
    s.w.run(6);
    expect(s.w.ev('enemyTelegraph').length).toBeGreaterThan(n0); // (it answers: it strikes at him out there)
  }, BACKSTOP);
  it('(d) WALK BACK IN mid-answer: it rejoins the hunt as an awake member and the hunt starts by its ordinary rules', () => {
    HUNT_WAVES.wave = 1e9;
    const s = lone(at(0, 0, 80), at(0, 0, 95));
    s.throwAt(s.h);
    s.w.run(2);
    expect((s.h as B).huntAnswering()).toBe(true);
    s.pl.plan = () => ({ pos: at(0, 0, 70) }); // (back inside)
    s.w.run(1);
    const started = s.w.ev('hunt', (p) => p.state === 'started');
    console.log(`[outside d] answering ${(s.h as B).huntAnswering()}, role ${s.h.huntRole()}, hunt started ${started.length}`);
    expect((s.h as B).huntAnswering()).toBe(false);
    expect(['striker', 'shadow']).toContain(s.h.huntRole());
    expect(started.length).toBe(1);
  }, BACKSTOP);
  it('(e) THE GLADE\'s TRUCE: from inside the glade he can target or damage no hunter (asleep or awake), and nothing he throws wakes one', () => {
    const s = lone(at(0, 0, 60), { ...GLADE.pos }); // (a sleeper 15 m from the glade's centre)
    s.w.run(0.1);
    const r = s.throwAt(s.h) as B;
    s.w.run(3);
    console.log(`[outside e] applied ${r?.applied}, untargetable ${s.h.view().untargetable}, role ${s.h.huntRole()}, cues ${s.w.ev('ambush').length}, hunts ${s.w.ev('hunt').length}`);
    expect(r?.applied ?? false).toBe(false);
    expect(s.h.view().untargetable).toBe(true);
    expect(s.h.huntRole()).toBe('asleep');
    expect(s.w.ev('ambush').length + s.w.ev('hunt').length).toBe(0);
  }, BACKSTOP);
});
