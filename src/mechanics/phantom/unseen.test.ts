// THE UNSEEN WHITES (EnemySpawn.ambush.unseen; the Lead's conditions, one named test each): until its group rises a member
// is not there at all — not drawn, not hit, not found, not locked, no body — yet it holds its gate; it rises through its
// portal at its post, or beside it, and its first cut comes after that with its own full warning.
import { describe, expect, it } from 'vitest';
import { BarredGates, STALL_ALERT_S } from '../../core/barredGates';
import type { EnemySpawn, HitKind, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { PHANTOM } from '../shared/tuning';
import { at, flatLevel, setup as rawSetup, setupReal, solid, spawn } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
/** A world whose player ENTERS: outside the court on the first step (where a group first sees him is where he resumed),
 *  then at `playerAt`. */
const setup: typeof rawSetup = (spawns, playerAt, level, yaw = 0) => {
  const w = rawSetup(spawns, at(0, 0, -58), level, yaw);
  w.step();
  Object.assign((w.player as unknown as { pos: object }).pos, playerAt);
  return w;
};
const REDS = 13;
const WHITES = 14;
const COURT = box3(-20, -1, -20, 20, 4, 20);
const white = (id: number, x: number, z: number, unseen = true): EnemySpawn => spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: WHITES, ambush: { at: at(0, 0, 0), radius: 30, armAfter: [REDS], leash: COURT, ...(unseen ? { unseen: true } : {}) } });
const red = (): EnemySpawn => spawn(131, at(18, 0, 18), 0, 'blade', { groupId: REDS });
const pair = (unseen = true) => [white(141, -3, 6, unseen), white(142, 3, 6, unseen)];
const court = (s: EnemySpawn[], over: Partial<Level> = {}): Level => {
  const l = { ...flatLevel(), ...over };
  l.spawns = { ...l.spawns, enemies: s };
  return l;
};
const by = (w: B, id: number): B => w.enemies.find((e: B) => e.id === id);
const cues = (w: B): number => w.events('ambush', (p: B) => p.groupId === WHITES).length;
const put = (w: B, x: number, z: number) => (Object.assign(w.player.pos, { x, y: 0, z }), Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }));
const heal = (w: B) => Object.assign(w.player.health, { max: 999, hp: 999 });
const killRed = (w: B) => deliverHit(w.ctx(), by(w, 131), makeHit(w.player, by(w, 131), { kind: 'swipe', damage: 999, knockback: 0 }));
/** The red kept still and blind in his corner. */
const pin = (w: B) => by(w, 131).hp() > 0 && Object.assign(by(w, 131), { aware: 'unaware', meter: 0 }) && Object.assign(by(w, 131).pos, at(18, 0, 18));
const absent = (a: B) => {
  const v = a.view();
  return v.presence === 0 && v.untargetable === true && v.invulnerable === true && v.awareness === 'unaware' && !v.telegraph && !a.alive() && a.noBodyContact === true;
};

describe('ambush.unseen: not there until they rise', () => {
  it('EVERY WEAPON: no kind of hit damages, wakes or stops on an unseen member', () => {
    const s = [...pair(), red()];
    const w = setup(s, at(0, 0, -5), court(s));
    w.run(0.2);
    const kinds: HitKind[] = ['swipe', 'spin', 'shuriken', 'assassination', 'drop', 'hazard', 'rush', 'fire', 'sprintSlash', 'legSweep', 'heavy', 'launcher', 'finisher'];
    const a = by(w, 141);
    const hp = a.hp();
    for (const kind of kinds) {
      const r = a.receiveHit(makeHit(w.player, a, { kind, damage: 999, knockback: 5 }), w.ctx());
      expect([kind, r.applied]).toEqual([kind, false]);
      w.step();
      expect([kind, a.hp(), absent(a), cues(w)]).toEqual([kind, hp, true, 0]);
    }
    put(w, -3, 7);
    expect(a.canBeAssassinatedBy(w.player)).toBe(false);
  });

  it('THE REAL PLAYER’S BLADE, SHURIKEN, FIRE AND LOCK-ON: nothing lands, nothing locks, a shuriken flies through; with the option off the same inputs do', () => {
    const play = (unseen: boolean) => {
      const s = [white(141, 0, 3, unseen), red()];
      const w = setupReal(s, at(0, 0, 1.4), court(s)) as B;
      heal(w);
      const press = (a: string, t = 0.6) => {
        w.step(scriptedInput([], [a] as B, [], 0));
        w.run(t, () => (pin(w), scriptedInput([], [], [], 0)));
      };
      press('lock');
      const locked = w.events('lockOn', (p: B) => p.targetId === 141).length;
      press('throw');
      press('attack');
      press('heavy', 1);
      press('ability1', 1);
      return { locked, hits: w.events('hit', (p: B) => p.targetId === 141).length, cues: cues(w) };
    };
    const off = play(false);
    const on = play(true);
    console.log(`[unseen] real inputs: visible ${JSON.stringify(off)}, unseen ${JSON.stringify(on)}`);
    expect(off.hits).toBeGreaterThan(0);
    expect(on).toEqual({ locked: 0, hits: 0, cues: 0 });
  });

  it('COLLISION: he runs straight through where one waits, and does not find it', () => {
    const run = (s: EnemySpawn[]) => {
      const w = setupReal(s, at(-3, 0, 2), court(s)) as B;
      heal(w);
      const path: number[] = [];
      w.run(1.2, (): InputState => (pin(w), scriptedInput(['forward', 'sprint'], [], [], 0)), () => path.push(+w.player.pos.x.toFixed(4), +w.player.pos.z.toFixed(4)));
      return { w, path };
    };
    const { w, path } = run([...pair(), red()]);
    const none = run([red()]);
    expect(path.at(-1)!).toBeGreaterThan(8);
    expect(path).toEqual(none.path); // (the same run as in an empty court)
    expect(by(w, 141).found).toBe(false);
    expect(cues(w)).toBe(0);
  });

  it('THE GATE: they hold it shut the whole time they are unseen, and its own 90 s stall alert makes them rise', () => {
    const s = pair();
    const l = court(s, { barredGates: [{ id: 3, bar: [box3(-21, 0, -21, -20, 4, -20)], court: box3(-20, -0.5, -20, 20, 3, 20), groups: [REDS, WHITES] }] });
    const w = rawSetup(s, at(0, 0, -15), l) as B; // (the level begins with him inside: a reload, so nothing rises by itself)
    const gates = new BarredGates(w.sim, { warn: () => undefined });
    let steps = 0;
    let bad = 0;
    const each = () => {
      heal(w);
      put(w, 0, -15);
      gates.step();
      steps++;
      if (gates.isOpen(3) || (cues(w) === 0 && !(absent(by(w, 141)) && absent(by(w, 142))))) bad++;
    };
    w.run(STALL_ALERT_S - 1, undefined, each);
    expect([steps, bad, cues(w)]).toEqual([Math.round((STALL_ALERT_S - 1) / FIXED_DT), 0, 0]);
    w.run(2, undefined, each); // (the gate's alert falls in here)
    console.log(`[unseen] the gate shut through ${steps} steps, ${bad} wrong; cues after its alert ${cues(w)}`);
    expect([bad, cues(w)]).toEqual([0, 1]);
    // (each came up at its post; by now one may be away again on its first attack)
    const rose = (w.events('teleport', (p: B) => p.phase === 'appear') as B[]).slice(0, 2);
    expect(rose.map((e) => e.p.actorId).sort()).toEqual([141, 142]);
    for (const e of rose) expect(Math.hypot(e.p.to.x - by(w, e.p.actorId).post.x, e.p.to.z - by(w, e.p.actorId).post.z)).toBeLessThan(0.05);
    expect(gates.isOpen(3)).toBe(false);
  });

  it('THE RISE: one cue; each through its portal AT ITS POST with the full mark, no warning lit by the arrival; the first cut later, with ≥ 0.8 s of its own; the marker agrees on every frame', () => {
    const s = [...pair(), red()];
    const w = setup(s, at(0, 0, -5), court(s)) as B;
    let wrong = 0;
    const each = () => {
      heal(w);
      put(w, 0, -5);
      if (cues(w) === 0) for (const q of w.phantoms as B[]) if (!absent(q)) wrong++;
    };
    w.run(2, undefined, () => (pin(w), each()));
    expect(cues(w)).toBe(0);
    killRed(w);
    const t0 = w.sim.time;
    w.step();
    expect(cues(w)).toBe(1);
    const ap = w.events('teleport', (p: B) => p.phase === 'appear');
    expect(ap.map((e: B) => e.p.actorId).sort()).toEqual([141, 142]);
    for (const e of ap as B[]) {
      expect(e.p.duration).toBe(PHANTOM.appearTell);
      expect(Math.hypot(e.p.to.x - by(w, e.p.actorId).post.x, e.p.to.z - by(w, e.p.actorId).post.z)).toBeLessThan(0.05);
      expect(by(w, e.p.actorId).view().untargetable).toBeUndefined();
    }
    w.run(0.45, undefined, each);
    expect(w.events('enemyTelegraph')).toHaveLength(0);
    w.run(8, undefined, each);
    const hits = w.events('hit', (p: B) => p.targetId === w.player.id);
    const warn = hits.map((h: B) => h.time - Math.max(...w.events('enemyTelegraph', (p: B) => p.enemyId === h.p.attackerId).filter((t: B) => t.time < h.time).map((t: B) => t.time)));
    console.log(`[unseen] first warning ${(w.events('enemyTelegraph')[0].time - t0).toFixed(2)} s after the last red, first cut ${(hits[0].time - t0).toFixed(2)} s; shortest warning ${Math.min(...warn).toFixed(3)} s`);
    expect(hits.length).toBeGreaterThan(1);
    expect(Math.min(...warn)).toBeGreaterThanOrEqual(0.8 - 1e-6);
    expect(wrong).toBe(0);
  });

  it('HE STANDS ON THE POST: it rises at the nearest valid point ≥ 4.5 m from him, inside the box, on no slide-off top', () => {
    const s = [white(141, 0, 17), white(142, 3, 17), red()];
    const cap = { ...solid(box3(-7, 0, 13, -4, 0.5, 20), 'stone', 'cap'), slideTop: true };
    const w = setup(s, at(0, 0, 17), court(s, { solids: [cap] })) as B;
    w.run(0.3, undefined, () => (pin(w), heal(w), put(w, 0, 17)));
    killRed(w);
    w.step();
    const ap = w.events('teleport', (p: B) => p.phase === 'appear') as B[];
    console.log(`[unseen] he stands on the post: they rise at ${ap.map((e) => `(${e.p.to.x.toFixed(1)}, ${e.p.to.z.toFixed(1)})`).join(' ')}`);
    expect(ap).toHaveLength(2);
    for (const e of ap) {
      const q = e.p.to;
      expect(Math.hypot(q.x - 0, q.z - 17)).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 1e-6);
      expect(q.x >= COURT.min.x && q.x <= COURT.max.x && q.z >= COURT.min.z && q.z <= COURT.max.z).toBe(true);
      expect(q.x > -7.35 && q.x < -3.65 && q.z > 12.65).toBe(false);
      expect(Math.hypot(q.x - by(w, e.p.actorId).post.x, q.z - by(w, e.p.actorId).post.z)).toBeLessThan(7);
    }
    expect(Math.hypot(ap[0].p.to.x - ap[1].p.to.x, ap[0].p.to.z - ap[1].p.to.z)).toBeGreaterThan(1);
    w.run(0.6, undefined, () => (heal(w), put(w, 0, 17)));
    for (const q of w.phantoms as B[]) expect(q.alive()).toBe(true);
  });

  it('LET GO and RESPAWNED: unseen again from that step, no portal called off, and they rise again', () => {
    const s = [...pair(), red()];
    const w = setup(s, at(0, 0, -5), court(s)) as B;
    w.run(0.2);
    killRed(w);
    w.run(1.5, undefined, () => heal(w));
    expect(cues(w)).toBe(1);
    put(w, 0, -25);
    w.run(1.1, undefined, () => (heal(w), put(w, 0, -25)));
    for (const q of w.phantoms as B[]) expect(absent(q)).toBe(true);
    const off = w.events('teleportCancelled').length;
    w.sim.events.emit('playerRespawn', { pos: at(0, 0, -25) });
    w.run(1, undefined, () => heal(w));
    for (const q of w.phantoms as B[]) expect(absent(q)).toBe(true);
    expect(w.events('teleportCancelled').length).toBe(off);
    put(w, 0, -5);
    w.run(2 * FIXED_DT);
    expect(cues(w)).toBe(2);
    w.run(0.6, undefined, () => heal(w));
    for (const q of w.phantoms as B[]) expect(q.alive()).toBe(true);
  });

  it('ASLEEP far from him: at rest, as a visible one is', () => {
    for (const unseen of [true, false]) {
      const s = pair(unseen);
      const l = court(s);
      const w = setup(s, at(0, 0, -25), l) as B;
      w.run(0.3);
      expect([unseen, (w.phantoms as B[]).every((q) => q.atRest())]).toEqual([unseen, true]);
    }
  });
});
