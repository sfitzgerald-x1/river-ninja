// THE LIEUTENANT AND THE PLAYER'S BERSERK (shared/berserkRespect.ts): he gives ground and begins nothing; once it has cost him more than half his
// health he leaps away and keeps his distance until it ends. The word is put on the list here, by hand, before he is made; Berserk is the player's
// view saying so while a flag is up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type CharacterView, type Fort, type HitInfo, type InputState, type Level, type River } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3, distXZ, forwardFromYaw, Rng, type Vec3 } from '../../core/math';
import { decentBot, hintFor } from '../combat/bench';
import { GameEye, senseFor } from '../combat/fighter';
import { BERSERK_RESPECT, type Respect } from '../shared/berserkRespect';
import { yawToward } from '../shared/targeting';
import { BANDIT, BANDIT_KING } from '../shared/tuning';
import { aimedAt } from './botkit';
import { setup as kingSetup } from './kingkit';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

vi.setConfig({ testTimeout: 120_000 });

const DT = FIXED_DT;
const ID = 900;
const WORDS = BERSERK_RESPECT.classes as Set<string>;
// (every row begins without it, whether the shared list has it by now or not, and leaves the list as it was)
const listed = WORDS.has('lieutenant');
beforeEach(() => void WORDS.delete('lieutenant'));
afterEach(() => void (listed ? WORDS.add('lieutenant') : WORDS.delete('lieutenant')));

type Peek = { action: string; actionT: number; reaping: boolean; respect: { state(): Respect; cost(): number } };
const peek = (l: LieutenantActor) => l as unknown as Peek;
const deg = (r: number) => (Math.abs(r) * 180) / Math.PI;

/** The player's view says Berserk while `on`. */
function rageOf(p: { view(): CharacterView }): { on: boolean } {
  const rage = { on: false };
  const view = p.view.bind(p);
  p.view = () => (rage.on ? { ...view(), berserk: true } : view());
  return rage;
}

interface Stage {
  he?: Vec3;
  foe?: Vec3;
  level?: Level;
  extra?: Parameters<typeof spawn>[3];
  /** The way he looks at his post; absent: at the player. */
  yaw?: number;
  /** Not alerted. */
  asleep?: boolean;
}
/** Him alone, alert, the player (a stand-in, never hurt) before him. */
function stage(o: Stage = {}) {
  WORDS.add('lieutenant');
  const he = o.he ?? at(0, 0, 0);
  const foe = o.foe ?? at(0, 0, 3);
  const w = setup([spawn(ID, he, o.yaw ?? yawToward(he, foe), o.extra ?? {}, 'lieutenant')], foe, o.level ?? flatLevel(), yawToward(foe, he), { check: false });
  const p = w.player;
  const rage = rageOf(p);
  const l = w.sim.actors.find(isLieutenant)!;
  const step = (input: InputState = emptyInput()) => {
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    w.step(input);
  };
  /** One step with the player moved toward him by hand at `speed` m/s, no nearer than `near`. */
  const press = (speed: number, near = 1.2) => {
    const d = distXZ(p.pos, l.pos);
    const go = Math.min(speed * DT, Math.max(0, d - near));
    const f = forwardFromYaw(yawToward(p.pos, l.pos));
    Object.assign(p.pos, at(p.pos.x + f.x * go, p.pos.y, p.pos.z + f.z * go));
    Object.assign(p.vel, at(0, 0, 0));
    step();
  };
  /** A light cut of the player's sword that costs him `damage` and pushes him nowhere. */
  const cut = (damage: number) =>
    l.receiveHit({ attackerId: p.id, damage, kind: 'swipe', pos: { ...l.pos }, knockback: at(0, 0, 0), heavy: false } as HitInfo, w.ctx());
  const tells = () => w.events('enemyTelegraph', (e) => e.enemyId === ID);
  const state = () => peek(l).respect.state();
  const off = () => deg(angleDiff(l.yaw, yawToward(l.pos, p.pos)));
  step();
  if (!o.asleep) l.notice(w.ctx(), { ...p.pos }, 'group');
  /** Berserk on, and more than half his health gone to it: he breaks away. */
  const drive = () => {
    rage.on = true;
    for (let i = 0; i < 30 && state() !== 'wary'; i++) step();
    step();
    const had = l.hp();
    expect(cut(LIEUTENANT.hp / 2 + 1).applied).toBe(true);
    expect(had - l.hp()).toBe(LIEUTENANT.hp / 2 + 1);
    step();
    expect(state()).toBe('away');
  };
  /** Do the player's eyes see his chest? */
  const seen = () => w.sim.physics.lineOfSight({ x: p.pos.x, y: p.pos.y + 1.55, z: p.pos.z }, { x: l.pos.x, y: l.pos.y + 1.2, z: l.pos.z });
  return { w, p, l, rage, step, press, cut, tells, state, off, drive, seen };
}
type S = ReturnType<typeof stage>;

/** His leaps, told step by step: call it after every step. */
function leapsOf(s: S) {
  const all: { length: number; off: number; from: number; to: number }[] = [];
  let was = s.l.view().grounded;
  let last = { ...s.l.pos };
  let i = 0;
  let open: { at: Vec3; from: number; off: number } | null = null;
  const look = () => {
    i++;
    const now = s.l.view().grounded;
    if (was && !now) open = { at: last, from: i, off: 0 };
    if (open && !now) open.off = Math.max(open.off, s.off());
    if (open && now) {
      all.push({ length: distXZ(open.at, s.l.pos), off: open.off, from: open.from * DT, to: i * DT });
      open = null;
    }
    was = now;
    last = { ...s.l.pos };
  };
  const gaps = () => all.slice(1).map((q, k) => q.from - all[k].to);
  return { all, look, gaps };
}

/** Everything that can be told of every body, on one step. */
const picture = (sim: { actors: readonly { id: number; pos: Vec3 }[] }): string =>
  JSON.stringify(sim.actors.map((a) => {
    const v = (a as unknown as { view(): CharacterView }).view();
    return [a.id, a.pos, v.yaw, v.hp, v.anim, (a as unknown as { action?: string }).action ?? null];
  }));
/** The first step on which two tellings differ; -1: none. */
const differs = (a: string[], b: string[]): number => (a.length === b.length ? a.findIndex((q, i) => q !== b[i]) : Math.min(a.length, b.length));

describe('without his word on the list', () => {
  /** 30 s with his two men, Berserk in the player's view from 5 to 10 s or never. */
  const fight = (berserk: boolean, bot: boolean) => {
    const w = setupReal([spawn(ID, at(0, 0, 9), Math.PI, {}, 'lieutenant'), spawn(901, at(-3, 0, 8), Math.PI), spawn(902, at(3, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0, { check: false, autoRespawn: false });
    const rage = rageOf(w.player as unknown as { view(): CharacterView });
    const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
    const foes = w.sim.actors.filter((a) => (a as unknown) !== w.player);
    const eye = new GameEye(w.sim.physics, w.player, 0);
    const play = decentBot(hintFor())(new Rng(11));
    const l = w.sim.actors.find(isLieutenant)!;
    w.step();
    for (const a of foes) (a as unknown as { notice(c: unknown, q: Vec3, why: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
    const told: string[] = [];
    let mark = 0;
    let hpAt5 = 0;
    let raged = 0;
    for (let i = 0; i < 30 / DT; i++) {
      const t = i * DT;
      rage.on = berserk && t >= 5 && t < 10;
      if (rage.on) raged++;
      if (t < 5) hpAt5 = l.hp();
      health.hp = health.max;
      const s = senseFor(w.sim, w.player, foes, w.log.slice(mark));
      mark = w.log.length;
      w.step(eye.see(bot ? play(s) : null));
      told.push(picture(w.sim));
    }
    return { told, hpAt5, raged, tells: w.events('enemyTelegraph', (e) => e.enemyId === ID).length, state: peek(l).respect.state() };
  };
  it.each([['the decent bot', true], ['a player who stands still', false]] as const)('1. Berserk in the view changes nothing on any step of 30 s, against %s', (name, bot) => {
    const a = fight(false, bot);
    const b = fight(true, bot);
    console.log(`[berserk 1] ${name}: ${a.told.length} steps, first difference ${differs(a.told, b.told)}; his warnings ${a.tells}, his health at 5 s ${a.hpAt5}`);
    expect(b.raged).toBeGreaterThan(290);
    expect(a.hpAt5, 'alive when it begins').toBeGreaterThan(0);
    expect(a.tells).toBeGreaterThan(0);
    expect(differs(a.told, b.told)).toBe(-1);
  });
});

describe('wary', () => {
  it('2. he gives ground from a player who walks at him, facing him, and begins nothing; one who runs catches him', () => {
    const s = stage({ foe: at(0, 0, 3) });
    s.rage.on = true;
    const from = { ...s.l.pos };
    let fast = 0;
    let off = 0;
    for (let i = 0; i < 5 / DT; i++) {
      s.press(3);
      fast = Math.max(fast, Math.hypot(s.l.vel.x, s.l.vel.z));
      if (i * DT > 0.5) off = Math.max(off, s.off());
      expect(s.state()).toBe('wary');
      expect(s.l.view().guard).toBe('open');
    }
    const went = distXZ(from, s.l.pos);
    const r = stage({ foe: at(0, 0, 6) });
    r.rage.on = true;
    let caught = Infinity;
    for (let i = 0; i < 5 / DT && caught === Infinity; i++) {
      r.press(8.5);
      if (distXZ(r.p.pos, r.l.pos) < 1.4) caught = i * DT;
    }
    console.log(`[berserk 2] went ${went.toFixed(1)} m, at most ${fast.toFixed(2)} m/s, ${off.toFixed(0)} degrees off the player; warnings ${s.tells().length}; a runner has him after ${caught.toFixed(2)} s`);
    expect(went).toBeGreaterThan(5);
    expect(fast).toBeGreaterThan(2.5);
    expect(fast).toBeLessThanOrEqual(BERSERK_RESPECT.giveGround + 0.05);
    expect(off).toBeLessThan(20);
    expect(s.tells()).toHaveLength(0);
    expect(r.state()).toBe('wary');
    expect(distXZ(at(0, 0, 0), r.l.pos), 'he gave ground before the runner too').toBeGreaterThan(1);
    expect(caught).toBeLessThan(5);
  });
});

describe('how much it has cost him', () => {
  it('3. half his health: still wary; one point more: away', () => {
    const s = stage();
    s.rage.on = true;
    for (let i = 0; i < 40; i++) s.step();
    expect(s.cut(65)).toMatchObject({ applied: true, damage: 65 });
    for (let i = 0; i < 30; i++) s.step();
    const half = s.state();
    expect(s.cut(1)).toMatchObject({ applied: true, damage: 1 });
    s.step();
    console.log(`[berserk 3] at 65 of 130: ${half}; at 66: ${s.state()}; cost ${peek(s.l).respect.cost()}, left ${s.l.hp()}`);
    expect(half).toBe('wary');
    expect(s.state()).toBe('away');
    expect(s.l.hp()).toBe(LIEUTENANT.hp - 66);
  });
  it('3. a blow into the warning of his reaping swing, which stops nothing, counts too', () => {
    const s = stage({ foe: at(0, 0, 2.2) });
    const reaps = () => peek(s.l).reaping && peek(s.l).action === 'windup' && peek(s.l).actionT > 0.1;
    for (let i = 0; i < 40 / DT && !reaps(); i++) {
      Object.assign(s.p.pos, at(0, s.p.pos.y, 2.2));
      s.step();
    }
    expect(reaps()).toBe(true);
    s.rage.on = true;
    s.step();
    expect(s.cut(66)).toMatchObject({ applied: true, damage: 66 });
    expect(reaps(), 'it did not stop the swing').toBe(true);
    s.step();
    console.log(`[berserk 3] in the reaping swing's warning: cost ${peek(s.l).respect.cost()}, ${s.state()}`);
    expect(peek(s.l).respect.cost()).toBe(66);
    expect(s.state()).toBe('away');
  });
});

describe('away', () => {
  it('4. on open floor: 9 m off within 3 s of a player who runs after him for 1 s, and held until it ends', () => {
    const s = stage();
    s.drive();
    const L = leapsOf(s);
    let there = Infinity;
    let near = Infinity;
    for (let i = 0; i < 4.8 / DT; i++) {
      const t = i * DT;
      if (t < 1) s.press(8.5);
      else s.step();
      L.look();
      const d = distXZ(s.l.pos, s.p.pos);
      if (d >= BERSERK_RESPECT.keep && t >= 1 && there === Infinity) there = t;
      if (there < Infinity) near = Math.min(near, d);
    }
    console.log(`[berserk 4] 9 m after ${there.toFixed(2)} s, then never under ${near.toFixed(2)} m; leaps ${L.all.map((q) => `${q.length.toFixed(2)} m (${q.off.toFixed(0)} deg)`).join(', ')}; on his feet between ${L.gaps().map((g) => g.toFixed(2)).join(' ')} s`);
    expect(there).toBeLessThanOrEqual(3);
    expect(near).toBeGreaterThanOrEqual(BERSERK_RESPECT.keep - 0.05);
    expect(L.all.length).toBeGreaterThan(0);
    for (const q of L.all) {
      expect(q.length).toBeGreaterThan(2.5);
      expect(q.length).toBeLessThanOrEqual(7);
      expect(q.off).toBeLessThan(20);
    }
    for (const g of L.gaps()) expect(g).toBeGreaterThanOrEqual(0.45 - 1e-6);
    expect(s.tells()).toHaveLength(0);
    expect(s.off()).toBeLessThan(20);
  });

  it('4. from a player who never stops running after him: leap after leap, at least 0.45 s on his feet between', () => {
    const s = stage();
    s.drive();
    const L = leapsOf(s);
    for (let i = 0; i < 4.8 / DT; i++) {
      s.press(8.5);
      L.look();
    }
    console.log(`[berserk 4] chased: ${L.all.length} leaps, ${L.all.map((q) => q.length.toFixed(2)).join(', ')} m; on his feet between ${L.gaps().map((g) => g.toFixed(2)).join(', ')} s`);
    expect(L.all.length).toBeGreaterThan(1);
    for (const q of L.all) expect(q.length).toBeLessThanOrEqual(7);
    for (const g of L.gaps()) expect(g).toBeGreaterThanOrEqual(0.45 - 1e-6);
    expect(s.tells()).toHaveLength(0);
  });

  it('4. breaking away ends the stagger he is in, once in a Berserk: he is off the ground at once', () => {
    const s = stage();
    s.rage.on = true;
    for (let i = 0; i < 40; i++) s.step();
    const reels = () => ['stagger', 'hurt'].includes(peek(s.l).action);
    expect(s.cut(66)).toMatchObject({ applied: true, damage: 66 });
    expect(reels(), 'the cut staggers him').toBe(true);
    let up = Infinity;
    for (let i = 1; i <= 30 && up === Infinity; i++) {
      s.step();
      if (!s.l.view().grounded) up = i;
    }
    expect(up, 'steps until he leaps').toBeLessThanOrEqual(3);
    for (let i = 0; i < 90 && !s.l.view().grounded; i++) s.step();
    expect(s.cut(3)).toMatchObject({ applied: true, damage: 3 });
    expect(reels()).toBe(true);
    for (let i = 0; i < 3; i++) s.step();
    console.log(`[berserk 4] off the ground ${up} steps after the cut; the next one staggers him as ever: ${peek(s.l).action}`);
    expect(reels(), 'the second time he reels as ever').toBe(true);
  });

  it('4. he does not leap into a dead end behind him while there is a way beside it', () => {
    // a lane 4 m wide (narrower than the 5 m that must lead on) and 8 m deep, shut at its end, begins a step behind him; to both sides of its mouth the floor is open
    const lane = [solid(box3(-2.5, 0, -9.5, -2, 4, -1.5)), solid(box3(2, 0, -9.5, 2.5, 4, -1.5)), solid(box3(-2, 0, -9.5, 2, 4, -9))];
    const s = stage({ he: at(0, 0, 0), foe: at(0, 0, 3), level: flatLevel(lane) });
    s.drive();
    const L = leapsOf(s);
    let inside = 0;
    for (let i = 0; i < 4 / DT; i++) {
      if (i * DT < 2) s.press(8.5);
      else s.step();
      L.look();
      if (s.l.view().grounded && Math.abs(s.l.pos.x) < 2 && s.l.pos.z < -3 && s.l.pos.z > -9) inside++;
    }
    console.log(`[berserk 4] a dead end behind him: ${L.all.length} leaps, ${(inside * DT).toFixed(2)} s in it, ends at (${s.l.pos.x.toFixed(1)}, ${s.l.pos.z.toFixed(1)}), ${distXZ(s.l.pos, s.p.pos).toFixed(1)} m from the player`);
    expect(L.all.length).toBeGreaterThan(0);
    expect(inside, 'steps on his feet in the dead end').toBe(0);
    expect(distXZ(s.l.pos, s.p.pos)).toBeGreaterThanOrEqual(BERSERK_RESPECT.keep - 0.05);
  });

  it('5. after it: nothing for half a second, then a warning of full length within 8 s, and no health comes back', () => {
    const s = stage();
    s.drive();
    for (let i = 0; i < 4.5 / DT; i++) s.step();
    expect(s.tells()).toHaveLength(0);
    expect(s.state()).toBe('away');
    const hp = s.l.hp();
    s.rage.on = false;
    const from = s.w.sim.time;
    let shown = 0;
    let most = hp;
    for (let i = 0; i < 10 / DT; i++) {
      // (from the first step of it the player stands right before him: he could strike)
      const f = forwardFromYaw(s.l.yaw);
      if (!s.tells().length) Object.assign(s.p.pos, at(s.l.pos.x + f.x * 1.8, s.p.pos.y, s.l.pos.z + f.z * 1.8));
      s.step();
      most = Math.max(most, s.l.hp());
      if (peek(s.l).action === 'windup') shown += DT;
      else if (shown) break;
    }
    const e = s.tells()[0];
    const full = e?.p.kind === 'sweep' ? LIEUTENANT.reap.telegraph : BANDIT.swing.telegraph;
    console.log(`[berserk 5] first warning ${e ? (e.time - from).toFixed(2) : 'never'} s after it (${e?.p.kind}), ${shown.toFixed(2)} of ${full} s; health ${hp}, at most ${most} after`);
    expect(e).toBeDefined();
    expect(e.time - from).toBeGreaterThanOrEqual(0.5 - 1e-6);
    expect(e.time - from).toBeLessThan(8);
    expect(e.p.duration).toBe(full);
    expect(Math.abs(shown - full)).toBeLessThan(2.5 * DT);
    expect(most).toBe(hp);
  });

  it('6. the next Berserk counts from nothing', () => {
    const s = stage();
    s.rage.on = true;
    for (let i = 0; i < 40; i++) s.step();
    expect(s.cut(60)).toMatchObject({ applied: true, damage: 60 });
    for (let i = 0; i < 20; i++) s.step();
    const first = [s.state(), peek(s.l).respect.cost()];
    s.rage.on = false;
    for (let i = 0; i < 20; i++) s.step();
    const between = s.state();
    s.rage.on = true;
    for (let i = 0; i < 20; i++) s.step();
    const fresh = peek(s.l).respect.cost();
    expect(s.cut(60)).toMatchObject({ applied: true, damage: 60 });
    s.step();
    const second = [s.state(), peek(s.l).respect.cost()];
    expect(s.cut(6)).toMatchObject({ applied: true, damage: 6 });
    s.step();
    console.log(`[berserk 6] first ${first.join(' ')}, between ${between}, second from ${fresh}: ${second.join(' ')}, then ${s.state()}; left ${s.l.hp()}`);
    expect(first).toEqual(['wary', 60]);
    expect(between).toBe('none');
    expect(fresh).toBe(0);
    expect(second).toEqual(['wary', 60]); // (120 in all, but 60 of this one)
    expect(s.state()).toBe('away');
  });

  it('7. cornered in a room of 4 x 4 m: his guard, no attack, and blows from behind land', () => {
    const room = [solid(box3(-2.5, 0, -2.5, -2, 4, 2.5)), solid(box3(2, 0, -2.5, 2.5, 4, 2.5)), solid(box3(-2, 0, -2.5, 2, 4, -2)), solid(box3(-2, 0, 2, 2, 4, 2.5))];
    const s = stage({ he: at(0, 0, 0.8), foe: at(0, 0, -1.2), level: flatLevel(room) });
    s.drive();
    let up = 0;
    let n = 0;
    let out = 0;
    let slow = 0;
    for (let i = 0; i < 4.5 / DT; i++) {
      s.step();
      const { x, y, z } = s.l.pos;
      expect([x, y, z, s.l.yaw, s.l.vel.x, s.l.vel.z].every(Number.isFinite)).toBe(true);
      out = Math.max(out, Math.abs(x), Math.abs(z));
      if (i * DT < 2) continue;
      n++;
      if (s.l.view().guard === 'deflect') up++;
      if (Math.hypot(s.l.vel.x, s.l.vel.z) < 0.1) slow++;
    }
    for (let i = 0; i < 2 / DT && s.l.view().guard !== 'deflect'; i++) s.step();
    expect(s.l.view().guard).toBe('deflect');
    const front = s.cut(3);
    const f = forwardFromYaw(s.l.yaw);
    const stood = { ...s.p.pos };
    Object.assign(s.p.pos, at(s.l.pos.x - f.x * 0.8, s.l.pos.y, s.l.pos.z - f.z * 0.8)); // (behind him for this blow only)
    const back = s.cut(3);
    Object.assign(s.p.pos, stood);
    console.log(`[berserk 7] guard up ${((100 * up) / n).toFixed(0)} % and standing ${((100 * slow) / n).toFixed(0)} % of the time after 2 s; never past ${out.toFixed(2)} m; a cut from the front ${front.applied ? 'lands' : 'is turned'}, from behind ${back.applied ? 'lands' : 'is turned'}`);
    expect(up / n).toBeGreaterThan(0.6);
    expect(slow / n).toBeGreaterThan(0.8);
    expect(out).toBeLessThan(2 - 0.35 + 0.02);
    expect(front).toMatchObject({ applied: false, deflected: true });
    expect(back).toMatchObject({ applied: true, damage: 3 });
    expect(s.tells()).toHaveLength(0);
  });
});

describe('8. he stays where he may be, 5 s of it with the player after him', () => {
  /** 5 s away, the player pressing him toward -z. */
  const pressed = (o: Stage, each: (s: S) => void) => {
    const s = stage(o);
    s.drive();
    let back = 0;
    for (let i = 0; i < 5 / DT; i++) {
      s.press(8.5);
      back = Math.min(back, s.l.pos.z);
      expect(s.state()).toBe('away');
      each(s);
    }
    expect(s.tells()).toHaveLength(0);
    expect(s.l.alive()).toBe(true);
    return { s, back };
  };
  it('a ledge 3 m deep behind him', () => {
    let low = 0;
    const { back } = pressed({ level: flatLevel([], [], (_x, z) => (z <= -6 ? -3 : 0)) }, (s) => (low = Math.min(low, s.l.pos.y)));
    console.log(`[berserk 8] ledge from z -5: as far as z ${back.toFixed(2)}, never lower than ${low.toFixed(2)} m`);
    expect(back).toBeLessThan(-2);
    expect(low).toBeGreaterThan(-0.5);
  });
  it('water 1.5 m deep behind him', () => {
    // (the bed falls 1 in 5 from z = -5: no ledge, so only the water can stop him)
    const bed = (_x: number, z: number) => Math.max(-1.5, Math.min(0, (z + 5) * 0.2));
    const river: River = { points: [{ x: -60, y: -30 }, { x: 60, y: -30 }], widths: [50, 50], surfaceY: [0, 0], flow: 0 };
    let deep = 0;
    const { back } = pressed({ level: { ...flatLevel([], [], bed), rivers: [river] } }, (s) => {
      if (!s.l.view().grounded) return;
      const h = s.w.sim.physics.waterAt(s.l.pos.x, s.l.pos.z);
      if (h) deep = Math.max(deep, h.surfaceY - s.l.pos.y);
    });
    console.log(`[berserk 8] water: as far as z ${back.toFixed(2)}, at most ${deep.toFixed(2)} m deep`);
    expect(back).toBeLessThan(-2);
    expect(deep).toBeLessThanOrEqual(BANDIT_KING.pursuit.wadeDepth + 0.05);
  });
  it('a shut gate behind him', () => {
    const gate = box3(-1.5, 0, -5.4, 1.5, 4, -5);
    const fort: Fort = { id: 5, name: 'gate', bounds: box3(-60, 0, -60, 60, 10, 60), courtyard: box3(-60, 0, -60, 60, 10, -6), entrances: [], bossSpawnId: 9999, seal: [gate] };
    const level = { ...flatLevel([solid(box3(-60, 0, -5.4, -1.5, 4, -5)), solid(box3(1.5, 0, -5.4, 60, 4, -5))]), forts: [fort] };
    const { s, back } = pressed({ level }, () => undefined);
    console.log(`[berserk 8] shut gate, its face at z -5: as far as z ${back.toFixed(2)}`);
    expect(s.w.sim.physics.isFree(box3(-0.2, 1, -5.3, 0.2, 2, -5.1)), 'the gate is shut').toBe(false);
    expect(back).toBeLessThan(-2);
    expect(back).toBeGreaterThan(-5 + 0.35 - 0.02);
  });
  it('the border of letGo', () => {
    let far = 0;
    pressed({ extra: { letGo: { post: 8, gap: 6 } } }, (s) => (far = Math.max(far, distXZ(s.l.pos, at(0, 0, 0)))));
    console.log(`[berserk 8] border 8 m: at most ${far.toFixed(2)} m from his post`);
    expect(far).toBeGreaterThan(3);
    expect(far).toBeLessThanOrEqual(8);
  });
});

describe('the picture', () => {
  it.each([0, 1.5, -2.5])('9. a wall 6 m wide behind him, %f m off its middle: never out of the picture for more than 1 s', (x) => {
    const s = stage({ he: at(x, 0, 0), foe: at(x, 0, 3), level: flatLevel([solid(box3(-3, 0, -4.4, 3, 4, -4))]) });
    s.drive();
    const L = leapsOf(s);
    let dark = 0;
    let longest = 0;
    let most = 0;
    for (let i = 0; i < 4.8 / DT; i++) {
      // (the player on his own legs: he does not run through the wall either)
      s.step(i * DT < 2.5 ? aimedAt(s.p, s.l, ['forward']) : emptyInput());
      L.look();
      dark = s.seen() ? 0 : dark + DT;
      longest = Math.max(longest, dark);
      most = Math.max(most, distXZ(s.l.pos, s.p.pos));
    }
    console.log(`[berserk 9] ${x} m off the middle: out of the picture ${longest.toFixed(2)} s at most; ${L.all.length} leaps, up to ${most.toFixed(1)} m from the player`);
    expect(s.state()).toBe('away');
    expect(L.all.length).toBeGreaterThan(0);
    expect(most).toBeGreaterThan(6);
    expect(longest).toBeLessThanOrEqual(BERSERK_RESPECT.unseen);
  });
});

describe('when it begins', () => {
  it('10. a warning that is open runs out: the swing comes, and nothing after it', () => {
    const s = stage({ foe: at(0, 0, 1.8) });
    const open = () => peek(s.l).action === 'windup' && peek(s.l).actionT >= 0.2 - 1e-9;
    for (let i = 0; i < 20 / DT && !open(); i++) {
      Object.assign(s.p.pos, at(0, s.p.pos.y, 1.8));
      s.step();
    }
    expect(open()).toBe(true);
    const swings = () => s.w.events('swipe', (e) => e.ownerId === ID).length;
    const [told, swung] = [s.tells().length, swings()];
    s.rage.on = true;
    let far = 0;
    for (let i = 0; i < 5 / DT; i++) {
      s.press(3);
      far = Math.max(far, distXZ(s.l.pos, at(0, 0, 0)));
    }
    console.log(`[berserk 10] swings after it began ${swings() - swung}, warnings ${s.tells().length - told}; then he went ${far.toFixed(1)} m`);
    expect(swings() - swung).toBe(1);
    expect(s.tells().length - told).toBe(0);
    expect(s.state()).toBe('wary');
    expect(far).toBeGreaterThan(3);
  });

  it('11. he does not know of the player: nothing changes', () => {
    const run = (on: boolean) => {
      // (behind his back, standing still)
      const s = stage({ he: at(0, 0, 0), foe: at(0, 0, -10), yaw: 0, asleep: true });
      s.rage.on = on;
      const told: string[] = [];
      for (let i = 0; i < 5 / DT; i++) {
        s.step();
        told.push(picture(s.w.sim));
        expect(s.l.awareness()).toBe('unaware');
        expect(s.state()).toBe('none');
      }
      return told;
    };
    const first = differs(run(false), run(true));
    console.log(`[berserk 11] unaware: first difference ${first}`);
    expect(first).toBe(-1);
  });
});

describe('not the others', () => {
  /** 20 s with Berserk on from 3 to 8 s, his word on the list or not. */
  const run = (word: boolean, king: boolean) => {
    if (word) WORDS.add('lieutenant');
    else WORDS.delete('lieutenant');
    const w = king
      ? kingSetup([{ id: ID, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 8), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { check: false })
      : setup([spawn(901, at(0, 0, 6), Math.PI), spawn(902, at(3, 0, 6), Math.PI)], at(0, 0, 0), flatLevel(), 0, { check: false });
    const rage = rageOf(w.player);
    w.step();
    for (const b of w.bandits()) b.notice(w.ctx(), { ...w.player.pos }, 'group');
    const told: string[] = [];
    let bodies = 0;
    for (let i = 0; i < 20 / DT; i++) {
      rage.on = i * DT >= 3 && i * DT < 8;
      w.player.health.hp = w.player.health.max;
      w.step();
      told.push(picture(w.sim));
      bodies = Math.max(bodies, w.sim.actors.length - 1);
    }
    return { told, bodies, tells: w.events('enemyTelegraph').length };
  };
  it.each([['ordinary bandits', false], ['the Bandit King and his men', true]] as const)('12. %s: the same on every step with his word on the list and without', (name, king) => {
    const out = run(false, king);
    const inn = run(true, king);
    console.log(`[berserk 12] ${name}: ${out.bodies} bodies, ${out.tells} warnings, first difference ${differs(out.told, inn.told)}`);
    expect(out.bodies).toBeGreaterThan(1);
    expect(out.tells).toBeGreaterThan(0);
    expect(differs(out.told, inn.told)).toBe(-1);
  });
});
