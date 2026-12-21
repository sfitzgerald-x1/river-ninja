// Phantom behaviour (plan §9.2): sequence timings and events, the strike and how to avoid / interrupt / punish it,
// unaware behaviour, squad fairness, no-point fallback, player death, determinism, cost. StubPlayer unless noted.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildRiverValley } from '../../world';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { COMBAT, MOVE, PHANTOM, PLAYER } from '../shared/tuning';
import { squadFor } from '../enemies';
import { PHANTOM_AI, type PhantomActor } from './phantom';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn, type World } from './testkit';

type AnyWorld = World | ReturnType<typeof setupReal>;

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const TELL = PHANTOM.appearTell + PHANTOM.leapTime;
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

const phantomHits = (w: AnyWorld, id?: number) => w.events('hit', (p) => (id === undefined ? w.phantoms.some((ph) => ph.id === p.attackerId) : p.attackerId === id) && p.targetId === w.player.id);
/** One phantom 8 m in front of a player facing +Z on open ground, alerted at once. */
function duel(opts: { yaw?: number } = {}) {
  const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), opts.yaw ?? 0);
  w.run(0.05);
  alertOn(w, w.phantoms[0]);
  return w;
}
/** Run until the phantom's tell starts (its 'appear' event); returns the step index of it. */
function untilTell(w: AnyWorld, ph: PhantomActor, max = 8): boolean {
  for (let i = 0; i < steps(max); i++) {
    w.step();
    if (ph.debug().seq === 'tell') return true;
  }
  return false;
}
const playerHit = (w: World, p: PhantomActor, spec: { kind: HitInfo['kind']; damage: number; heavy?: boolean }) => deliverHit(w.ctx(), p, makeHit(w.player, p, { kind: spec.kind, damage: spec.damage, heavy: spec.heavy ?? false, knockback: 3 }));

describe('the teleport sequence', () => {
  it('timings and events: first vanish firstVanishDelay after alert; vanish → gone → appear tell → strike exactly TELL later', () => {
    const w = duel();
    const ph = w.phantoms[0];
    const alertAt = w.events('awareness', (p) => p.enemyId === ph.id && p.level === 'alert')[0].time;
    w.run(4);
    const tp = w.events('teleport', (p) => p.actorId === ph.id);
    expect(tp.length).toBeGreaterThanOrEqual(2);
    const [vanish, appear] = tp;
    expect(vanish.p.phase).toBe('vanish');
    expect(vanish.p.duration).toBe(PHANTOM.vanishTime);
    expect(vanish.time - alertAt).toBeCloseTo(PHANTOM.firstVanishDelay, 1);
    expect(appear.p.phase).toBe('appear');
    expect(appear.p.duration).toBe(PHANTOM.appearTell);
    expect(appear.time - vanish.time).toBeCloseTo(PHANTOM.vanishTime + PHANTOM.unseenTime, 6);
    expect(appear.p.from).toEqual(vanish.p.from);
    expect(appear.p.to).toEqual(vanish.p.to);
    const tele = w.events('enemyTelegraph', (p) => p.enemyId === ph.id)[0];
    expect(tele.time).toBe(appear.time);
    expect(tele.p.kind).toBe('leap');
    expect(tele.p.duration).toBeCloseTo(TELL, 9);
    expect(tele.p.duration).toBeGreaterThanOrEqual(0.4);
    const hit = phantomHits(w, ph.id)[0];
    expect(hit).toBeDefined();
    expect(hit.time - tele.time).toBeCloseTo(TELL, 6); // the telegraph ends on the hit
    const swipe = w.events('swipe', (p) => p.ownerId === ph.id)[0];
    expect(swipe.time).toBe(hit.time);
  });

  it('presence: 1 → 0 over the vanish, 0 while gone (no body), 0 → 1 over the tell; hittable only from hittablePresence', () => {
    const w = duel();
    const ph = w.phantoms[0];
    const trace: { seq: string; presence: number; alive: boolean; view: number }[] = [];
    w.run(3.2, undefined, () => {
      const d = ph.debug();
      trace.push({ seq: d.seq, presence: d.presence, alive: ph.alive(), view: ph.view().presence ?? 1 });
    });
    const vanish = trace.filter((t) => t.seq === 'vanish');
    const gone = trace.filter((t) => t.seq === 'gone');
    const tell = trace.filter((t) => t.seq === 'tell');
    expect(vanish.length).toBe(steps(PHANTOM.vanishTime)); // the step it starts + the steps until presence reaches 0
    for (let i = 1; i < vanish.length; i++) expect(vanish[i].presence).toBeLessThan(vanish[i - 1].presence);
    for (const g of gone) {
      expect(g.presence).toBe(0);
      expect(g.alive).toBe(false);
    }
    for (let i = 1; i < tell.length; i++) expect(tell[i].presence).toBeGreaterThan(tell[i - 1].presence);
    for (const t of [...vanish, ...tell]) expect(t.alive).toBe(t.presence >= PHANTOM.hittablePresence - 1e-9);
    for (const t of trace) expect(t.view).toBeCloseTo(t.presence, 9);
    expect(ph.view().ninjaClass).toBe('phantom');
  });

  it('view: anims portal (vanish / gone / tell), leapStrike, recover; telegraph \'leap\' through the whole tell + leap (S5)', () => {
    const w = duel();
    const ph = w.phantoms[0];
    const seen = new Map<string, Set<string>>();
    w.run(4, undefined, () => {
      const d = ph.debug();
      const v = ph.view();
      if (!seen.has(d.seq)) seen.set(d.seq, new Set());
      seen.get(d.seq)!.add(`${v.anim}|${v.telegraph ?? '-'}`);
    });
    expect([...seen.get('vanish')!]).toEqual(['portal|-']);
    expect([...seen.get('tell')!]).toEqual(['portal|leap']);
    expect([...seen.get('leap')!]).toEqual(['leapStrike|leap']);
    expect([...seen.get('recover')!]).toEqual(['recover|-']);
  });

  it('a player who does nothing is hit (1 pip, knockback)', () => {
    const w = duel();
    w.run(4);
    expect(phantomHits(w)).toHaveLength(1);
    expect(w.player.hp()).toBe(PLAYER.maxHp - PHANTOM.strikeDamage);
  });

  it('it appears out of the player\'s view (behind a player facing +Z) and 4.5–7.5 m from the perceived position', () => {
    const w = duel();
    w.run(2.5);
    const appear = w.events('teleport', (p) => p.phase === 'appear')[0];
    const to = appear.p.to as { x: number; z: number };
    const d = Math.hypot(to.x, to.z);
    expect(d).toBeGreaterThanOrEqual(PHANTOM.appearDistMin - 1e-6);
    expect(d).toBeLessThanOrEqual(PHANTOM.appearDistMax + 1e-6);
    expect(to.z).toBeLessThan(0);
  });
});

describe('answers: dodge, interrupt, punish', () => {
  it('a dodge roll pressed anywhere in the i-frame window before the strike (every offset) is not hit', () => {
    const first = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1; // i-frames already on at the strike
    const last = Math.floor(MOVE.dodgeIFrameEnd / DT) - 1; // …and still on
    expect(last * DT).toBeLessThanOrEqual(PHANTOM.leapTime + PHANTOM.appearTell);
    const misses: number[] = [];
    for (let k = first; k <= last; k++) {
      const w = duel();
      const ph = w.phantoms[0];
      expect(untilTell(w, ph)).toBe(true);
      const press = steps(TELL) - k; // k steps before the strike
      for (let i = 0; i < steps(TELL) + 6; i++) w.step(i === press ? scriptedInput(['left'], ['dodge']) : undefined);
      if (phantomHits(w).length) misses.push(k);
    }
    expect(misses).toEqual([]);
  });

  it('the real player: a roll in the last 0.3 s of the telegraph is not hit; standing still is', () => {
    const roll = (doIt: boolean) => {
      const w = setupReal([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      alertOn(w, w.phantoms[0]);
      expect(untilTell(w, w.phantoms[0])).toBe(true);
      const press = steps(TELL) - Math.ceil(MOVE.dodgeIFrameStart / DT) - 4;
      for (let i = 0; i < steps(TELL) + 6; i++) w.step(doIt && i === press ? scriptedInput(['left'], ['dodge']) : undefined);
      return phantomHits(w).length;
    };
    expect(roll(false)).toBe(1);
    expect(roll(true)).toBe(0);
  });

  for (const kind of ['swipe', 'shuriken'] as const) {
    it(`a ${kind} during the tell (presence ≥ ${PHANTOM.hittablePresence}) interrupts it: stagger, no strike`, () => {
      const w = duel();
      const ph = w.phantoms[0];
      expect(untilTell(w, ph)).toBe(true);
      // before it is hittable the hit passes through
      expect(playerHit(w, ph, { kind, damage: 1 }).applied).toBe(false);
      while (ph.debug().presence < PHANTOM.hittablePresence) w.step();
      const r = playerHit(w, ph, { kind, damage: kind === 'swipe' ? COMBAT.swipes[0].damage : COMBAT.shurikenDamage });
      expect(r.applied).toBe(true);
      expect(r.staggered).toBe(true);
      expect(ph.debug().seq).toBe('none');
      expect(ph.view().anim === 'stagger' || ph.debug().react === 'stagger').toBe(true);
      w.run(1.5);
      expect(phantomHits(w)).toHaveLength(0);
    });
  }

  it('a hit during the vanish (presence ≥ 0.5) cancels the teleport and staggers it', () => {
    const w = duel();
    const ph = w.phantoms[0];
    for (let i = 0; i < steps(3) && ph.debug().seq !== 'vanish'; i++) w.step();
    const r = playerHit(w, ph, { kind: 'swipe', damage: COMBAT.swipes[0].damage });
    expect(r.applied).toBe(true);
    expect(ph.debug().seq).toBe('none');
    expect(ph.debug().presence).toBe(1);
    w.run(1.5);
    expect(w.events('teleport', (p) => p.phase === 'appear')).toHaveLength(0);
  });

  it('the recovery is punishable: a full combo (10 + 10 + 14) kills it', () => {
    const w = duel();
    const ph = w.phantoms[0];
    for (let i = 0; i < steps(4) && ph.debug().seq !== 'recover'; i++) w.step();
    expect(ph.debug().seq).toBe('recover');
    let killed = false;
    for (const s of COMBAT.swipes) {
      killed = playerHit(w, ph, { kind: 'swipe', damage: s.damage }).killed;
      w.step();
    }
    expect(killed).toBe(true);
    expect(ph.alive()).toBe(false);
  });

  it('every light hit flinches it (no immunity window)', () => {
    const w = duel();
    const ph = w.phantoms[0];
    w.run(0.2);
    for (let k = 0; k < 3; k++) {
      expect(playerHit(w, ph, { kind: 'swipe', damage: 1 }).applied).toBe(true);
      expect(ph.debug().react).toBe('hurt');
      w.step();
    }
  });
});

describe('unaware', () => {
  it('assassinated from behind while sneaking, and by a plunge; never teleports when unaware', () => {
    const w = setup([spawn(101, at(0, 0, 8), 0)], at(0, 0, 6.9), flatLevel(), 0); // behind it (it faces +Z)
    const ph = w.phantoms[0];
    w.run(0.3, scriptedInput(['sneak']));
    expect(ph.awareness()).toBe('unaware');
    expect(ph.canBeAssassinatedBy(w.player)).toBe(true);
    // a plunge (falling onto it from above) opens it too
    w.player.pos = { x: 0, y: 2.6, z: 8.2 };
    w.player.vel = { x: 0, y: -5, z: 0 };
    expect(ph.canBeAssassinatedBy(w.player)).toBe(true);
    w.player.pos = { x: 0, y: 0, z: 6.9 };
    w.player.vel = { x: 0, y: 0, z: 0 };
    const r = playerHit(w, ph, { kind: 'assassination', damage: COMBAT.assassinDamage, heavy: true });
    expect(r.killed).toBe(true);
    expect(w.events('teleport')).toHaveLength(0);
  });

  it('patrols on foot, identical run to run, without ever teleporting', () => {
    const run = () => {
      const w = setup([spawn(101, at(0, 0, 8), 0, 'phantom', { patrol: [at(0, 0, 8), at(10, 0, 14), at(-6, 0, 20)] })], at(0, 0, -40), flatLevel(), Math.PI);
      const track: string[] = [];
      w.run(30, undefined, () => track.push(`${w.phantoms[0].pos.x.toFixed(4)},${w.phantoms[0].pos.z.toFixed(4)}`));
      expect(w.events('teleport')).toHaveLength(0);
      expect(w.phantoms[0].awareness()).toBe('unaware');
      return track;
    };
    const a = run();
    expect(new Set(a).size).toBeGreaterThan(100); // it walked
    expect(run()).toEqual(a);
  });

  it('perceives like a blade: a player in its view goes from unaware to alert (with a reason)', () => {
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 2), flatLevel(), 0);
    w.run(2);
    const aw = w.events('awareness', (p) => p.enemyId === 101);
    expect(aw.some((e) => e.p.level === 'alert' && e.p.reason === 'sight')).toBe(true);
  });
});

describe('squad fairness', () => {
  it('two phantoms in one squad never overlap their sequences', () => {
    const w = setup([spawn(101, at(-3, 0, 8), Math.PI), spawn(102, at(3, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    for (const p of w.phantoms) alertOn(w, p);
    const active: number[] = [];
    let overlap = 0;
    w.run(25, undefined, () => {
      const busy = w.phantoms.filter((p) => ['vanish', 'gone', 'tell', 'leap'].includes(p.debug().seq)).length;
      active.push(busy);
      if (busy > 1) overlap++;
    });
    expect(overlap).toBe(0);
    for (const p of w.phantoms) expect(w.events('teleport', (e) => e.actorId === p.id && e.phase === 'appear').length).toBeGreaterThanOrEqual(1);
  });

  it(`a phantom + two blades: no two hits on the player within ${PHANTOM_AI.strikeSpacing} s around a phantom strike`, () => {
    const w = setup([spawn(101, at(0, 0, 8), Math.PI), spawn(201, at(-3, 0, 6), Math.PI, 'blade'), spawn(202, at(3, 0, 6), Math.PI, 'blade')], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    for (const e of w.enemies) (e as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...w.player.pos }, 'group');
    w.run(30);
    const hits = w.events('hit', (p) => p.targetId === w.player.id);
    const ph = hits.filter((h) => h.p.attackerId === 101);
    expect(ph.length).toBeGreaterThanOrEqual(1);
    for (const a of ph) for (const b of hits) if (b !== a) expect(Math.abs(a.time - b.time)).toBeGreaterThanOrEqual(PHANTOM_AI.strikeSpacing - 1e-6);
  });
});

describe('slash-landing reservation (Squad.canSlash / reserveSlash)', () => {
  it('a squad-mate slash reserved where the strike would land holds the portal shut; the strike lands ≥ 0.25 s clear of it', () => {
    const w = duel();
    const ph = w.phantoms[0];
    for (let i = 0; i < steps(3) && ph.debug().seq !== 'gone'; i++) w.step();
    expect(ph.debug().seq).toBe('gone');
    const sq = squadFor(w.sim.physics, 1);
    const mate = { id: 4242, pos: { x: 30, y: 0, z: 30 }, alive: () => true };
    sq.join(mate);
    const planned = w.sim.time + (PHANTOM.unseenTime - ph.debug().seqT) + TELL;
    sq.reserveSlash(mate.id, planned);
    w.run(4);
    const appear = w.events('teleport', (p) => p.phase === 'appear')[0];
    expect(appear).toBeDefined();
    const hit = phantomHits(w)[0];
    expect(hit).toBeDefined();
    expect(Math.abs(hit.time - planned)).toBeGreaterThanOrEqual(PHANTOM_AI.strikeSpacing - 1e-6);
    expect(hit.time - appear.time).toBeCloseTo(TELL, 6); // still the full tell before the hit
  });
});

describe('no valid appear point', () => {
  it('player in a sealed 3 × 3 m room: it never perceives him there, so it never teleports', () => {
    const room = [solid(box3(-2, 0, -2, 2, 4, -1.5)), solid(box3(-2, 0, 1.5, 2, 4, 2)), solid(box3(-2, 0, -1.5, -1.5, 4, 1.5)), solid(box3(1.5, 0, -1.5, 2, 4, 1.5)), solid(box3(-2, 4, -2, 2, 4.4, 2), 'wood')];
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(room), 0);
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    w.run(10);
    expect(w.events('teleport')).toHaveLength(0);
  });

  it('player in a 3 × 3 m pen with chest-high walls (seen, but no line to his chest from 4.5–7.5 m): tries run out; with no strike of any kind it phases out ONCE (no free kills) and holds, retrying every second — no arrival, no jitter', () => {
    const pen = [solid(box3(-2, 0, -2, 2, 1.25, -1.5)), solid(box3(-2, 0, 1.5, 2, 1.25, 2)), solid(box3(-2, 0, -1.5, -1.5, 1.25, 1.5)), solid(box3(1.5, 0, -1.5, 2, 1.25, 1.5))];
    const w = setup([spawn(101, at(0, 0, 8), Math.PI)], at(0, 0, 0), flatLevel(pen), 0);
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    const ph = w.phantoms[0];
    const seqs = new Set<string>();
    const searches = new Set<unknown>();
    w.run(10, undefined, () => {
      seqs.add(ph.debug().seq);
      if (ph.debug().search) searches.add(ph.debug().search);
    });
    expect(w.events('teleport', (e) => e.phase === 'appear')).toHaveLength(0); // (no arrival)
    expect(w.events('teleport', (e) => e.phase === 'vanish')).toHaveLength(1); // (its one vanish: the phase-out)
    expect((ph as unknown as { perchOuts: number }).perchOuts).toBe(1);
    expect(ph.debug().search?.chosen ?? null).toBeNull();
    // PHANTOM.maxTries every tryGap, then one per fallbackRetry: ≈ 3 + (10 − 0.6 − 0.8) / 1 searches in 10 s
    expect(searches.size).toBeGreaterThanOrEqual(PHANTOM.maxTries + 6);
    expect(searches.size).toBeLessThanOrEqual(PHANTOM.maxTries + 10);
    // no flicker: the one phase-out (vanish → gone) and nothing begun and aborted
    expect([...seqs].sort()).toEqual(['gone', 'none', 'vanish']);
  });

  it('player on a 0.7 m perch 6 m up: no ARRIVAL (no landing can reach him); with no strike of any kind it phases out (no free kills)', () => {
    const w = setup([spawn(101, at(0, 0, 12), Math.PI)], at(0, 6.02, 0), flatLevel([solid(box3(-0.35, 0, -0.35, 0.35, 6, 0.35))]), 0);
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    w.run(6);
    expect(w.events('teleport', (e) => e.phase === 'appear')).toHaveLength(0);
    expect((w.phantoms[0] as unknown as { perchOuts: number }).perchOuts).toBeGreaterThan(0); // (its only vanish: the phase-out)
  });
});

describe('abort and death', () => {
  it('player death while it is gone: it re-appears where it vanished, presence 1, no strike', () => {
    const w = duel();
    const ph = w.phantoms[0];
    for (let i = 0; i < steps(3) && ph.debug().seq !== 'gone'; i++) w.step();
    const from = { ...ph.pos };
    deliverHit(w.ctx(), w.player, { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...w.player.pos }, heavy: false });
    w.step();
    expect(ph.debug().seq).toBe('none');
    expect(ph.debug().presence).toBe(1);
    expect(ph.alive()).toBe(true);
    expect(Math.hypot(ph.pos.x - from.x, ph.pos.z - from.z)).toBeLessThan(0.3); // back where it vanished
    w.run(2);
    expect(phantomHits(w)).toHaveLength(0);
  });

  it('its own death mid-vanish leaves the body where it was', () => {
    const w = duel();
    const ph = w.phantoms[0];
    for (let i = 0; i < steps(3) && ph.debug().seq !== 'vanish'; i++) w.step();
    const where = { ...ph.pos };
    expect(playerHit(w, ph, { kind: 'spin', damage: 99, heavy: true }).killed).toBe(true);
    w.run(1);
    expect(ph.view().anim).toBe('dead');
    expect(Math.hypot(ph.pos.x - where.x, ph.pos.z - where.z)).toBeLessThan(0.5);
    expect(ph.view().presence ?? 1).toBe(1);
  });
});

describe('leaps never end in geometry, a hazard or another body (per tick, real valley)', () => {
  it('20 alerted phantoms near the player at seeded valley spots', () => {
    const level = buildRiverValley();
    const spots = [
      [62, 40],
      [-40, 80],
      [20, -60],
      [100, 100],
      [122, 112],
      [-80, -20],
      [0, 0],
      [40, 140],
      [-120, 60],
      [150, -40],
    ];
    let leaps = 0;
    const bad: string[] = [];
    for (const [k, [x, z]] of spots.entries()) {
      for (const yaw of [0, Math.PI]) {
        const g = level.terrain;
        void g;
        const w0 = setup([], at(x, 0, z), level);
        const y = w0.sim.physics.groundHeight(x, z, 200).y + 0.02;
        const w = setup([spawn(900 + k, at(x + 5, y, z + 5), yawToward(at(x + 5, y, z + 5), at(x, y, z)))], at(x, y, z), level, yaw);
        w.run(0.05);
        alertOn(w, w.phantoms[0]);
        const ph = w.phantoms[0];
        let prev = 'none';
        w.run(6, undefined, () => {
          const seq = ph.debug().seq;
          if (seq === 'recover' && prev === 'leap') leaps++; // completed sequences (leap → recover), not leap frames
          prev = seq;
          if (seq !== 'leap' && seq !== 'recover') return;
          const b = bodyBox({ pos: { x: ph.pos.x, y: ph.pos.y + 0.05, z: ph.pos.z }, radius: R, height: H - 0.08 });
          if (!w.sim.physics.isFree(b)) bad.push(`#${k} inside geometry at ${ph.pos.x.toFixed(2)},${ph.pos.y.toFixed(2)},${ph.pos.z.toFixed(2)}`);
          if (w.sim.physics.inZone(b, 'deepWater') || w.sim.physics.inZone(b, 'killVolume')) bad.push(`#${k} in a hazard`);
          // the recovery only counts on the ground
          if (seq === 'recover' && ph.debug().seqT > 0 && !ph.view().grounded) bad.push(`#${k} recovering in the air`);
          // real body separation (cylinders; the stub player never rolls)
          for (const a of w.sim.actors) {
            if (a === ph || !a.alive()) continue;
            const ab = a.bounds();
            if (ab.max.y <= ph.pos.y || ab.min.y >= ph.pos.y + H) continue;
            const dd = Math.hypot(a.pos.x - ph.pos.x, a.pos.z - ph.pos.z);
            if (dd < R + (ab.max.x - ab.min.x) / 2 - 0.02) bad.push(`#${k} overlaps actor ${a.id} (${dd.toFixed(2)} m)`);
          }
        });
      }
    }
    expect(bad).toEqual([]);
    expect(leaps).toBeGreaterThan(0);
  }, 120_000);
});

describe('determinism and cost', () => {
  it('two runs produce identical event logs', () => {
    const run = () => {
      const w = setup([spawn(101, at(-3, 0, 8), Math.PI), spawn(102, at(3, 0, 8), Math.PI), spawn(201, at(0, 0, 9), Math.PI, 'blade')], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      alertOn(w, w.phantoms[0]);
      w.run(15);
      return JSON.stringify(w.log.map((e) => [e.type, e.time, e.p]));
    };
    expect(run()).toEqual(run());
  });

  it('per-step cost with 3 phantoms alerted', () => {
    const w = setup([spawn(101, at(-4, 0, 8), Math.PI), spawn(102, at(4, 0, 8), Math.PI), spawn(103, at(0, 0, 10), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    for (const p of w.phantoms) alertOn(w, p);
    const t0 = performance.now();
    w.run(10);
    const ms = (performance.now() - t0) / steps(10);
    console.log(`[phantom] 3 alerted phantoms: ${ms.toFixed(3)} ms per sim step (incl. the player), ${w.events('teleport').length} teleport events in 10 s`);
    expect(ms).toBeLessThan(4);
  });

  it('variance: classVariance scales cooldown per spawn', () => {
    const w = setup([spawn(101, at(-3, 0, 8), Math.PI), spawn(157, at(3, 0, 8), Math.PI)], at(0, 0, 40), flatLevel(), 0);
    const cd = w.phantoms.map((p) => {
      alertOn(w, p);
      return p;
    });
    w.run(0.05);
    // force the end of a sequence through an interrupted vanish and read the cooldown each one starts
    const out: number[] = [];
    for (const p of cd) {
      (p as unknown as { endSequence(c: unknown, d: boolean): void; seq: string }).seq = 'recover';
      (p as unknown as { endSequence(c: unknown, d: boolean): void }).endSequence(w.ctx(), true);
      out.push(p.debug().cooldown);
    }
    expect(out[0]).not.toBeCloseTo(out[1], 3);
    for (const c of out) {
      expect(c).toBeGreaterThan(PHANTOM.cooldown * 0.84);
      expect(c).toBeLessThan(PHANTOM.cooldown * 1.16);
    }
  });
});
