// ANNOUNCED GROUND TELLS (the Mechanics Lead's audit 256ce7f7 — the hit's-frame rule): the Shogun's fire line, the
// Hollow Ronin's marked cut and his wisps' charge are published with `dangerStart`, a lit flare inside `duration`, a
// per-owner `tellId` and `litEvent: true`; `groundTellLit` on the hurting tick BEFORE its damage, `groundTellEnd` after
// it; a tell called off before its light is `groundTellCancel`led instead. Publishing only: no fight moves.
//
// THE BLOCKED-WISP SWEEP has two sizes (the Mechanics Lead's 7c4dee1c: the full one outran its timeout on a CI runner):
//   default (CI)       — the same oracle and assertions on a sample: one axis bearing, two diagonals and one off-axis bearing
//                        (0, π/4, −3π/4, 2.6 rad), all three stop heights (−0.42, 0, +0.42 m), 0.01 m steps across the
//                        boundary band ±0.05 m of the touching distance (both sides), 0.5 m steps over the rest of the lane,
//                        and THE PINNED STOP (yaw 2.6, −0.42 m, 2.430673 m: 3 cm inside touching — the captain's reviewer
//                        on #477: the 4ce8e176 witness predicate cancels it with something hittable). It leaves out the
//                        off-axis bearings 0.37 and 1.1 rad, the band's outer ±0.05–0.15 m, and the 0.1 m lane steps.
//   GROUNDTELLS=full   — the whole sweep as #464 landed it: six bearings, ±0.15 m band, 0.1 m lane steps.
import { describe, expect, it } from 'vitest';
import type { HitInfo, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS } from '../shared/tuning';
import { RONIN_AI } from '../ronin/ronin';
import { at as rat, engage as rengage, graveyard, roninSpawns, setupReal } from '../ronin/testkit';
import { BLOCKED_GAP, BLOCKED_GATE, WISP, WispActor, WispCoven, wedgesProvablyApart } from '../wisp/wisp';
import { buildJourney } from '../../world/ascent/journey';
import type { Level } from '../../core/contract';
import { boxInWedge, facingWedge } from '../shared/hitbox';
import { BODY_SIZE } from '../../core/contract';
import { RONIN } from '../shared/tuning';
import { LIT_FLARE, nextTellId, WEDGE_PAD } from './groundTells';
import { checkAnnounced, type Logged } from './groundTells.testkit';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, setupReal as setupRealMaster, templeHall, type World } from './master/testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const steps = (s: number) => Math.round(s / FIXED_DT);
const hitBy = (owner: number) => (e: Logged) => e.type === 'hit' && e.p.attackerId === owner && (e.p.damage as number) > 0;

describe('the per-owner tell id', () => {
  it('is unique per OWNER ID for the run: a replacement instance continues the count; another sim starts its own', () => {
    const a = { physics: {} } as unknown as SimContext;
    const b = { physics: {} } as unknown as SimContext;
    expect([nextTellId(a, 7), nextTellId(a, 7), nextTellId(a, 8), nextTellId(a, 7)]).toEqual([1, 2, 1, 3]);
    expect(nextTellId(b, 7)).toBe(1);
  });
});

describe('THE SHOGUN\'s FIRE LINE, announced', () => {
  const priv = (w: World) => w.master as unknown as { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string; fireCd: number; breakCast(c: unknown): void; castPattern: string };
  function lineCast(where: 'on' | 'beside' | 'broken', hitStop: boolean) {
    const w = setup(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
    (w.player as unknown as { receiveHit: (h: HitInfo) => unknown }).receiveHit = () => ({ applied: true, damage: 1, killed: false });
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv(w).debugSetPhase(w.ctx(), 2);
    const until = (pred: () => boolean, s: number) => {
      for (let i = 0; i < steps(s) && !pred(); i++) w.step();
    };
    until(() => priv(w).state === 'idle', 4);
    priv(w).fireCd = 0;
    priv(w).debugStartAttack('fire', w.ctx()); // (bolts first in the cycle)
    until(() => priv(w).state === 'idle', 4);
    w.player.pos.x = 0;
    w.player.pos.z = -2;
    priv(w).fireCd = 0;
    expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
    const tells = () => w.events('groundTell', (p) => p.ownerId === MASTER_ID && p.kind === 'fireLine');
    // (hit-stop: every step at 0.4 × FIXED_DT from the cast to the light — the publish step's included)
    for (let i = 0; i < steps(3) && !tells().length; i++) (hitStop ? w.step(undefined, FIXED_DT * 0.4) : w.step());
    const g = tells()[0].p as { a: { x: number; z: number }; b: { x: number; z: number }; dangerStart: number; duration: number; tellId: number; litEvent: boolean };
    expect(g.dangerStart).toBe(EMPRESS.line.telegraph);
    expect(g.duration).toBeCloseTo(EMPRESS.line.telegraph + LIT_FLARE, 12);
    expect(g.litEvent).toBe(true);
    expect(g.tellId).toBeGreaterThan(0);
    if (where === 'beside') {
      const dx = g.b.x - g.a.x, dz = g.b.z - g.a.z, l = Math.hypot(dx, dz) || 1;
      w.player.pos.x += (-dz / l) * (EMPRESS.line.halfWidth + 0.6);
      w.player.pos.z += (dx / l) * (EMPRESS.line.halfWidth + 0.6);
    }
    if (where === 'broken') {
      w.step();
      priv(w).breakCast(w.ctx());
    }
    for (let i = 0; i < steps(2); i++) (hitStop ? w.step(undefined, FIXED_DT * 0.4) : w.step());
    // (the line's tells only: the discs his bolts announce have rows of their own, master/firedisc.test.ts)
    // the LINE's damage: his fire hits on the tick it lit (his bolts and burning patches are other fire)
    const litAt = w.log.find((e) => e.type === 'groundTellLit' && e.p.ownerId === MASTER_ID && e.p.tellId === g.tellId)?.time;
    return { w, chk: checkAnnounced(w.log.filter((e) => e.p.kind !== 'fireDisc') as Logged[], MASTER_ID, hitBy(MASTER_ID)), fireHits: litAt === undefined ? 0 : w.log.filter((e) => e.time === litAt && hitBy(MASTER_ID)(e as Logged) && e.p.kind === 'enemyFire').length };
  }
  for (const hitStop of [false, true])
    for (const where of ['on', 'beside', 'broken'] as const)
      it(`${where === 'on' ? 'ON the line: lit before its damage, ended after it' : where === 'beside' ? 'BESIDE it: lit (no damage), ended' : 'its cast BROKEN in the warning: cancelled, never lit, no damage'}${hitStop ? ' — under HIT-STOP (every step 0.4 × FIXED_DT)' : ''}`, () => {
        const r = lineCast(where, hitStop);
        console.log(`[tells line ${where}${hitStop ? ' hit-stop' : ''}] lit ${r.chk.lit} cancelled ${r.chk.cancelled} open ${r.chk.open} · fire hits ${r.fireHits} · ${r.chk.violations.join(' | ') || 'clean'}`);
        expect(r.chk.violations).toEqual([]);
        expect([r.chk.lit, r.chk.cancelled]).toEqual(where === 'broken' ? [0, 1] : [1, 0]);
        expect(r.fireHits).toBe(where === 'on' ? 1 : 0);
      }, 120_000);
});

describe('THE HOLLOW RONIN\'s MARKED CUT and HIS WISPS\' CHARGE, announced', () => {
  for (const hitStop of [false, true])
    it(`his phase 2 and 3 strings and feints, and his wisps\' charges, over a real fight: every announced tell settled once, lit on its hurting tick (never before its dangerStart, inside its drawn life), Lit before its damage, End after${hitStop ? ' — under HIT-STOP (every 5th step 0.4 × FIXED_DT)' : ''}`, () => {
      const rows: string[] = [];
      let litR = 0, litW = 0, cancels = 0;
      const padRows: number[] = [];
      for (const phase of [2, 3] as const) {
        const w = setupReal(roninSpawns(0), rat(0, 0, -2), graveyard(), 0);
        w.run(0.05);
        rengage(w);
        const r = w.ronin;
        const ctx = () => w.ctx();
        // to his half: the real beat (the wisp's own tests' path), then his phase
        const rh = (r as unknown as { health: { hp: number; max: number } }).health;
        rh.hp = rh.max * 0.55;
        if (!r.debugStartAttack('step', ctx())) throw new Error('no step-strike');
        for (let i = 0; i < steps(3) && r.debug().state !== 'recover'; i++) w.step();
        deliverHit(ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
        if (phase === 3) r.debugSetPhase(ctx(), 3);
        const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
        // (THE PAD) where his feet were on every hit of his or a wisp's on him
        const feetAt: { t: number; owner: number; x: number; z: number }[] = [];
        w.sim.events.on('hit', (e) => {
          if (e.targetId === w.player.id && e.damage > 0) feetAt.push({ t: w.sim.time, owner: e.attackerId, x: w.player.pos.x, z: w.player.pos.z });
        });
        let n = 0;
        const T = w.sim.time + RONIN_AI.beat.time + RONIN_AI.beat.breath + 40; // (game time: hit-stop steps are shorter)
        while (w.sim.time < T) {
          ph.hp = ph.max; // (he stands and takes it: every cut lands)
          if (hitStop && ++n % 5 === 0) w.step(undefined, FIXED_DT * 0.4);
          else w.step();
        }
        const wisps = [...new Set(w.log.filter((e) => e.type === 'groundTell' && e.p.kind === 'wispStrike').map((e) => e.p.ownerId as number))];
        // THE PAD across the fight: every hit's feet centre within `pad` of the wedge lit on that tick (the cut's own wedge)
        for (const f of feetAt) {
          const lit = w.log.find((e) => e.type === 'groundTellLit' && e.p.ownerId === f.owner && e.time === f.t);
          if (!lit) continue; // (a hit of his that is not a marked cut: his iai dash)
          const tell = w.log.find((e) => e.type === 'groundTell' && e.p.ownerId === f.owner && e.p.tellId === lit.p.tellId)!.p as B;
          expect(tell.pad).toBeCloseTo(WEDGE_PAD, 12);
          const apex = tell.kind === 'wispStrike' ? tell.b : tell.a;
          const d = sectorDist(f.x - apex.x, f.z - apex.z, tell.yaw ?? 0, tell.radius, ((tell.halfAngleDeg ?? 60) * Math.PI) / 180);
          padRows.push(d);
          expect(d, `${tell.kind} hit ${d.toFixed(3)} m outside its wedge`).toBeLessThanOrEqual(tell.pad + 1e-6);
        }
        for (const owner of [r.id, ...wisps]) {
          const c = checkAnnounced(w.log as Logged[], owner, hitBy(owner));
          rows.push(`${owner === r.id ? 'ronin' : 'wisp'} #${owner} p${phase}: lit ${c.lit} cancelled ${c.cancelled} open ${c.open}${c.violations.length ? ' ✗ ' + c.violations.slice(0, 3).join(' | ') : ''}`);
          expect(c.violations, `${owner} p${phase}`).toEqual([]);
          if (owner === r.id) litR += c.lit;
          else litW += c.lit;
          cancels += c.cancelled;
        }
        void WispActor;
      }
      console.log(`[tells ronin+wisps${hitStop ? ' hit-stop' : ''}] ${rows.join(' · ')} · pad: ${padRows.length} marked hits, the farthest feet centre ${padRows.length ? Math.max(...padRows).toFixed(3) : '-'} m outside its wedge`);
      expect(litR).toBeGreaterThan(3);
      // (under this hit-stop pattern a wisp rises but starts no charge — main's wisp does the same; its contact is timed on
      //  ctx.time, so its dangerStart is a lower bound by construction: the plain row covers its lit charges)
      if (!hitStop) expect(litW).toBeGreaterThan(0);
      void cancels;
    }, 240_000);
});

// THE FIGHT ENDS → every pending announced tell is SETTLED ON THAT TICK (the boss reviewer's read of 4e963f23): the
// player's death, a stand-down; not on the owner's next update (a held or removed owner may never get one).
/** At the tick of `ev` (the first one): every tell of `owner` published before it and not yet settled is cancelled ON
 *  that tick, after the event in the log and before any later event of that owner; opens = lits + cancels there. */
function settledAt(log: Logged[], owner: number, ev: (e: Logged) => boolean): { at: number; open: number; settledSameTick: number; late: string[] } {
  const k = log.findIndex(ev);
  if (k < 0) throw new Error('no end event');
  const at = log[k].time;
  // (the log records an event after its handlers ran: a cancel emitted INSIDE the end event's dispatch is logged just
  //  before it, on the same tick — so: open = published and unsettled before this tick; settled = on this tick)
  const open = new Set<number>();
  for (const e of log) {
    if (e.time >= at - 1e-12 || e.p.ownerId !== owner) continue;
    if (e.type === 'groundTell' && e.p.litEvent === true) open.add(e.p.tellId as number);
    if (e.type === 'groundTellLit' || e.type === 'groundTellCancel') open.delete(e.p.tellId as number);
  }
  const late: string[] = [];
  let same = 0;
  for (const id of open) {
    const j = log.findIndex((e) => e.time >= at - 1e-12 && e.p.ownerId === owner && (e.type === 'groundTellCancel' || e.type === 'groundTellLit') && e.p.tellId === id);
    if (j < 0) late.push(`tell ${id}: never settled`);
    else if (log[j].time !== at) late.push(`tell ${id}: ${log[j].type} at ${log[j].time.toFixed(4)}, the fight ended at ${at.toFixed(4)}`);
    else {
      // before any LATER event of its owner on that tick (its disengage, its portals' cancels): none of its own non-tell
      // events of this tick logged ahead of the settlement
      const other = log.findIndex((e, i) => i < j && e.time === at && (e.p.ownerId === owner || e.p.actorId === owner || e.p.enemyId === owner) && !e.type.startsWith('groundTell') && e.type !== 'playerDamaged');
      if (other >= 0) late.push(`tell ${id}: settled after an event of its owner on that tick (${log[other].type})`);
      else same++;
    }
  }
  return { at, open: open.size, settledSameTick: same, late };
}
/** The player dies INSIDE a step, after every owner has updated (the reviewer's case: a lethal hit late in the tick — an
 *  actor added last updates last): its step kills him once. */
function kill(w: { sim: { add(a: unknown): void }; player: unknown; step(): void }, from: unknown): void {
  let armed = true;
  const pos = { x: 0, y: -50, z: 0 };
  w.sim.add({
    id: 99_999, kind: 'ninja', faction: 'enemy', pos, vel: { x: 0, y: 0, z: 0 }, yaw: 0, noBodyContact: true,
    bounds: () => ({ min: { ...pos }, max: { ...pos } }), alive: () => false, hp: () => 0, maxHp: () => 1, awareness: () => 'unaware',
    receiveHit: () => ({ applied: false, damage: 0, killed: false }),
    update(ctx: SimContext) {
      if (!armed) return;
      armed = false;
      deliverHit(ctx, w.player as never, makeHit(from as never, w.player as never, { kind: 'enemySlash' as HitInfo['kind'], damage: 999, heavy: true, knockback: 1 }));
    },
    view: () => ({ id: 99_999, kind: 'ninja', pos: { ...pos }, yaw: 0, anim: 'idle', animTime: 0, hp: 0, maxHp: 1, faction: 'enemy', awareness: 'unaware' }),
  });
  w.step();
}

describe('THE FIGHT ENDS: pending announced tells settled ON ITS TICK', () => {
  function roninWithOpen(kind: 'cutWedge' | 'wispStrike') {
    const w = setupReal(roninSpawns(0), rat(0, 0, -2), graveyard(), 0);
    w.run(0.05);
    rengage(w);
    const r = w.ronin;
    const ctx = () => w.ctx();
    const rh = (r as unknown as { health: { hp: number; max: number } }).health;
    rh.hp = rh.max * 0.55;
    if (!r.debugStartAttack('step', ctx())) throw new Error('no step-strike');
    for (let i = 0; i < steps(3) && r.debug().state !== 'recover'; i++) w.step();
    deliverHit(ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    const open = () => {
      const tells = w.log.filter((e) => e.type === 'groundTell' && e.p.kind === kind && e.p.litEvent === true);
      return tells.some((t) => !w.log.some((e) => (e.type === 'groundTellLit' || e.type === 'groundTellCancel') && e.p.ownerId === t.p.ownerId && e.p.tellId === t.p.tellId));
    };
    for (let i = 0; i < steps(60) && !open(); i++) {
      ph.hp = ph.max;
      if (kind === 'wispStrike') (r as unknown as { cooldown: number }).cooldown = 99; // (his cuts off: a wisp's charge)
      w.step();
    }
    if (!open()) throw new Error(`no open ${kind}`);
    const owner = w.log.filter((e) => e.type === 'groundTell' && e.p.kind === kind).at(-1)!.p.ownerId as number;
    return { w, r, owner };
  }
  for (const kind of ['cutWedge', 'wispStrike'] as const)
    it(`the player DIES with ${kind === 'cutWedge' ? 'his wedge' : 'a wisp\'s charge'} open: cancelled on the tick of playerDied`, () => {
      const s = roninWithOpen(kind);
      kill(s.w, s.r);
      for (let i = 0; i < steps(2); i++) s.w.step();
      const c = settledAt(s.w.log as Logged[], s.owner, (e) => e.type === 'playerDied');
      console.log(`[settle ${kind} death] open ${c.open}, settled on the tick ${c.settledSameTick} · ${c.late.join(' | ') || 'clean'}`);
      expect(c.open).toBeGreaterThan(0);
      expect(c.late).toEqual([]);
      expect(c.settledSameTick).toBe(c.open);
    }, 120_000);
  it('a STAND-DOWN (his disengage) with his wedge open: cancelled on the tick of bossDisengaged', () => {
    const s = roninWithOpen('cutWedge');
    (s.r as unknown as { disengage(c: SimContext): void }).disengage(s.w.ctx());
    for (let i = 0; i < steps(2); i++) s.w.step();
    const c = settledAt(s.w.log as Logged[], s.owner, (e) => e.type === 'bossDisengaged');
    console.log(`[settle stand-down] open ${c.open}, settled on the tick ${c.settledSameTick} · ${c.late.join(' | ') || 'clean'}`);
    expect(c.open).toBeGreaterThan(0);
    expect(c.late).toEqual([]);
  }, 120_000);
  it('the player DIES with the SHOGUN\'s LINE in its warning: cancelled on the tick of playerDied', () => {
    const w = setupRealMaster(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
    const priv = w.master as unknown as { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string; fireCd: number };
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    priv.debugSetPhase(w.ctx(), 2);
    const until = (pred: () => boolean, sec: number) => {
      for (let i = 0; i < steps(sec) && !pred(); i++) w.step();
    };
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    until(() => priv.state === 'idle', 4);
    priv.fireCd = 0;
    priv.debugStartAttack('fire', w.ctx());
    until(() => {
      ph.hp = ph.max;
      return priv.state === 'idle';
    }, 4);
    priv.fireCd = 0;
    expect(priv.debugStartAttack('fire', w.ctx())).toBe(true);
    until(() => w.events('groundTell', (p) => p.kind === 'fireLine').length > 0, 3);
    kill(w, w.master);
    for (let i = 0; i < steps(2); i++) w.step();
    const c = settledAt(w.log as Logged[], MASTER_ID, (e) => e.type === 'playerDied');
    console.log(`[settle shogun line death] open ${c.open}, settled on the tick ${c.settledSameTick} · ${c.late.join(' | ') || 'clean'}`);
    expect(c.open).toBe(1);
    expect(c.late).toEqual([]);
  }, 120_000);
});

// THE PAD (#462): the hurt footprint of a box-overlap wedge cut is its wedge grown by the body box's half-diagonal.
/** XZ distance from `p` to the closed circular sector (apex `a`, bisector yaw, radius R, half-angle h). */
function sectorDist(px: number, pz: number, yaw: number, R: number, h: number): number {
  const d = Math.hypot(px, pz);
  let ang = Math.atan2(px, pz) - yaw;
  ang = Math.atan2(Math.sin(ang), Math.cos(ang));
  if (Math.abs(ang) <= h + 1e-12) return Math.max(0, d - R);
  // nearest of the two straight edges (segments from the apex)
  let best = Infinity;
  for (const e of [yaw - h, yaw + h]) {
    const ex = Math.sin(e), ez = Math.cos(e);
    const t = Math.max(0, Math.min(R, px * ex + pz * ez));
    best = Math.min(best, Math.hypot(px - ex * t, pz - ez * t));
  }
  return best;
}
describe('THE PAD (#462): the box-overlap wedge cuts publish pad = the body box\'s half-diagonal', () => {
  const r = BODY_SIZE.player.radius;
  for (const [name, R, arcDeg] of [['the Ronin\'s cutWedge', RONIN.stepStrike.range, RONIN.stepStrike.arcDeg], ['the wisp\'s wispStrike', WISP.charge.radius, WISP.charge.halfAngleDeg * 2]] as const)
    it(`${name}: every hit's feet centre is inside the wedge grown by ${WEDGE_PAD.toFixed(3)} m, tightly; the reviewer's points are inside`, () => {
      const h = (arcDeg * Math.PI) / 360;
      let hits = 0, worst = 0;
      for (const yaw of [0, 0.37, 1.1, 2.6, -2.2]) {
        const w = facingWedge({ x: 0, y: 1, z: 0 }, yaw, R, arcDeg, 2);
        for (let x = -R - 1; x <= R + 1; x += 0.02)
          for (let z = -R - 1; z <= R + 1; z += 0.02) {
            const box = { min: { x: x - r, y: 0, z: z - r }, max: { x: x + r, y: 1.8, z: z + r } };
            if (!boxInWedge(box, w)) continue;
            hits++;
            const d = sectorDist(x, z, yaw, R, h);
            worst = Math.max(worst, d);
            expect(d, `${name} hit at (${x.toFixed(2)}, ${z.toFixed(2)}) yaw ${yaw}`).toBeLessThanOrEqual(WEDGE_PAD + 1e-9);
          }
      }
      console.log(`[pad ${name}] ${hits} hits in the sweep; the farthest feet centre ${worst.toFixed(3)} m outside the wedge (pad ${WEDGE_PAD.toFixed(3)})`);
      expect(worst).toBeGreaterThanOrEqual(WEDGE_PAD - 0.05); // tight
      // the reviewer's points (yaw 0): 2.72 m on the Ronin's bisector; 1.62 m on the wisp's; 38.6° from the wisp's bisector near its apex
      if (name.includes('Ronin')) expect(sectorDist(0, 2.72, 0, R, h)).toBeLessThanOrEqual(WEDGE_PAD);
      else {
        expect(sectorDist(0, 1.62, 0, R, h)).toBeLessThanOrEqual(WEDGE_PAD);
        const a = (38.6 * Math.PI) / 180;
        expect(sectorDist(Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0, R, h)).toBeLessThanOrEqual(WEDGE_PAD);
      }
    }, 120_000);
  it('the published pad: on every cutWedge and wispStrike tell (and none on the Shogun\'s line, a feet-centre footprint)', () => {
    expect(WEDGE_PAD).toBeCloseTo(BODY_SIZE.player.radius * Math.SQRT2, 12);
  });
});

// A FINDING TO TRACE AFTER THE HUNT LANDS (the Mechanics Lead, 167dfbf7): under sustained hit-stop — every 5th step at
// 0.4 × FIXED_DT — a risen wisp starts no charge in 40 s of game time (4–5 charges at 1×); main's wisp does the same, so
// it is not this branch's. Probably a tick-quantised check in its windup (intervalAllows / plannedCuts / landingClear).
// Real hit-stop is short; kept here so it is not lost.
it.skip('(TO TRACE) a risen wisp still charges under sustained hit-stop (every 5th step 0.4 × FIXED_DT)', () => undefined);

// ORDER (the boss reviewer's read of 7a8f5e3e): a synchronous observer of `bossDisengaged` / `bossDefeated` sees ZERO open
// tells of the boss or of any helper of his (the Ronin's wisps), on every path that ends his fight.
function openTellWatch(w: { sim: { events: { on(t: string, f: (e: B) => void): unknown } } }, owners: (id: number) => boolean) {
  const open = new Set<string>();
  const seen: { ev: string; open: number }[] = [];
  w.sim.events.on('groundTell', (e: B) => e.litEvent === true && owners(e.ownerId) && open.add(`${e.ownerId}:${e.tellId}`));
  for (const t of ['groundTellLit', 'groundTellCancel']) w.sim.events.on(t, (e: B) => open.delete(`${e.ownerId}:${e.tellId}`));
  for (const t of ['bossDisengaged', 'bossDefeated']) w.sim.events.on(t, () => seen.push({ ev: t, open: open.size }));
  return { open, seen };
}
describe('THE FIGHT ENDS: no tell of his or his helpers is open when bossDisengaged / bossDefeated is published', () => {
  for (const kind of ['cutWedge', 'wispStrike'] as const)
    for (const path of ['retire', 'stand-down', 'his death', 'the player\'s death'] as const)
      it(`the Ronin, ${kind === 'cutWedge' ? 'his wedge' : 'a wisp\'s charge'} open: ${path}`, () => {
        const w = setupReal(roninSpawns(0), rat(0, 0, -2), graveyard(), 0);
        const wispIds = new Set<number>();
        w.sim.events.on('groundTell', (e: B) => (e.kind === 'wispStrike' || e.kind === 'wispRise') && wispIds.add(e.ownerId));
        const watch = openTellWatch(w as never, (id) => id === w.ronin.id || wispIds.has(id));
        w.run(0.05);
        rengage(w);
        const r = w.ronin;
        const rh = (r as unknown as { health: { hp: number; max: number } }).health;
        rh.hp = rh.max * 0.55;
        if (!r.debugStartAttack('step', w.ctx())) throw new Error('no step-strike');
        for (let i = 0; i < steps(3) && r.debug().state !== 'recover'; i++) w.step();
        deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
        const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
        for (let i = 0; i < steps(60) && ![...watch.open].some((k) => (kind === 'cutWedge' ? k.startsWith(`${r.id}:`) : !k.startsWith(`${r.id}:`))); i++) {
          ph.hp = ph.max;
          if (kind === 'wispStrike') (r as unknown as { cooldown: number }).cooldown = 99;
          w.step();
        }
        const openBefore = watch.open.size;
        if (path === 'retire') r.retire(w.ctx());
        else if (path === 'stand-down') (r as unknown as { disengage(c: SimContext): void }).disengage(w.ctx());
        else if (path === 'his death') (r as unknown as { die(c: SimContext): void }).die(w.ctx()); // (his death path itself: a lethal blow lands only in his opening)
        else kill(w as never, r);
        for (let i = 0; i < steps(2); i++) w.step();
        console.log(`[order ronin ${kind} ${path}] open before ${openBefore} · seen ${watch.seen.map((s) => `${s.ev}:${s.open}`).join(' ') || 'none'}`);
        expect(openBefore).toBeGreaterThan(0);
        expect(watch.seen.length).toBeGreaterThan(0);
        for (const s of watch.seen) expect(s.open, `${s.ev} published with ${s.open} tell(s) open`).toBe(0);
      }, 120_000);
  for (const path of ['retire', 'stand-down', 'his death', 'the player\'s death'] as const)
    it(`the Shogun, his line in its warning: ${path}`, () => {
      const w = setupRealMaster(at(0, 0, -2), masterSpawn(at(0, 0, 6)), templeHall());
      const watch = openTellWatch(w as never, (id) => id === MASTER_ID);
      const priv = w.master as unknown as { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string; fireCd: number; disengage(c: SimContext): void };
      w.run(0.05);
      engage(w);
      pastEngageBeat(w);
      priv.debugSetPhase(w.ctx(), 2);
      const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
      const until = (pred: () => boolean, sec: number) => {
        for (let i = 0; i < steps(sec) && !pred(); i++) {
          ph.hp = ph.max;
          w.step();
        }
      };
      until(() => priv.state === 'idle', 4);
      priv.fireCd = 0;
      priv.debugStartAttack('fire', w.ctx());
      until(() => priv.state === 'idle', 4);
      priv.fireCd = 0;
      expect(priv.debugStartAttack('fire', w.ctx())).toBe(true);
      until(() => watch.open.size > 0, 3);
      const openBefore = watch.open.size;
      if (path === 'retire') w.master.retire(w.ctx());
      else if (path === 'stand-down') priv.disengage(w.ctx());
      else if (path === 'his death') (w.master as unknown as { die(c: SimContext): void }).die(w.ctx()); // (his death path itself)
      else kill(w as never, w.master);
      for (let i = 0; i < steps(2); i++) w.step();
      console.log(`[order shogun ${path}] open before ${openBefore} · seen ${watch.seen.map((s) => `${s.ev}:${s.open}`).join(' ') || 'none'}`);
      expect(openBefore).toBe(1);
      expect(watch.seen.length).toBeGreaterThan(0);
      for (const s of watch.seen) expect(s.open, `${s.ev} published with ${s.open} tell(s) open`).toBe(0);
    }, 120_000);
});

// A BLOCKED WISP LIGHTS NO GROUND THAT CANNOT HURT — WHEN IT CAN PROVE IT (the captain's reviewer on #464; the Lead's
// rulings on it and on the boss reviewer's read of 4ce8e176): stopped short of b, its damage needs a body inside BOTH the
// drawn wedge at b and its own from the stop. Its tell is cancelled ONLY when the two are PROVABLY apart by BLOCKED_GAP;
// in every other case the plant is main's (lit, the damage check, ended). No hit can be lost.
describe('A BLOCKED WISP: cancelled only when nothing can provably be hit', () => {
  const r = BODY_SIZE.player.radius;
  const h = BODY_SIZE.player.height;
  /** the stated band's top: certainly recognised from (BLOCKED_GAP + R(1 − cos 1°)) / cos 1° (the separating normals at most
   *  1° off the true direction; R the wedge's radius) */
  const ONE = Math.PI / 180;
  const RECOGNISED = (BLOCKED_GAP + WISP.charge.radius * (1 - Math.cos(ONE))) / Math.cos(ONE);
  const wedgeAt = (p: { x: number; y: number; z: number }, yaw: number, top = p.y + WISP.height + 0.3) => ({ ...facingWedge({ x: p.x, y: p.y + WISP.chest, z: p.z }, yaw, WISP.charge.radius, WISP.charge.halfAngleDeg * 2, 0), yMin: p.y - 0.3, yMax: top });
  /** the damage test as the oracle: a body (its box) whose box both wedges accept, on a ≤ 5 mm grid over where the two
   *  box-grown wedges can meet, at the feet heights a body could stand at to reach both bands */
  function anyHit(dw: B, sw: B): boolean {
    const g = (w: B) => ({ x0: w.center.x - w.radius - r, x1: w.center.x + w.radius + r, z0: w.center.z - w.radius - r, z1: w.center.z + w.radius + r });
    const a = g(dw), c = g(sw);
    const x0 = Math.max(a.x0, c.x0), x1 = Math.min(a.x1, c.x1), z0 = Math.max(a.z0, c.z0), z1 = Math.min(a.z1, c.z1);
    if (x0 > x1 || z0 > z1) return false;
    const ys = [Math.max(dw.yMin, sw.yMin) - h + 1e-6, Math.min(dw.yMax, sw.yMax) - 1e-6, dw.yMin + 0.3, sw.yMin + 0.3];
    for (let x = x0; x <= x1 + 1e-9; x += 0.005)
      for (let z = z0; z <= z1 + 1e-9; z += 0.005)
        for (const y of ys) {
          const box = { min: { x: x - r, y, z: z - r }, max: { x: x + r, y: y + h, z: z + r } };
          if (boxInWedge(box, dw) && boxInWedge(box, sw)) return true;
        }
    return false;
  }
  const FULL = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env.GROUNDTELLS === 'full';
  it('THE SWEEP, the damage test the oracle: bearings incl. diagonals, stop heights ± 0.42 m, 0.01 m steps near the boundary — NEVER cancelled with something hittable; lit with nothing hittable only inside the margin\'s band', () => {
    let cancelled = 0, lit = 0, litEmpty = 0, worstBand = 0, cases = 0;
    let maxMs = 0;
    for (const yaw of FULL ? [0, 0.37, Math.PI / 4, 1.1, -3 * Math.PI / 4, 2.6] : [0, Math.PI / 4, -3 * Math.PI / 4, 2.6])
      for (const dy of [-0.42, 0, 0.42]) {
        const u = { x: Math.sin(yaw), z: Math.cos(yaw) };
        const edge = WISP.charge.radius + 2 * r * (Math.abs(u.x) + Math.abs(u.z)); // (where a box corner can just touch both)
        const ds: number[] = [];
        const band = FULL ? 0.15 : 0.05, lane = FULL ? 0.1 : 0.5;
        for (let d = 0; d <= WISP.charge.maxLen + 1e-9; d += lane) ds.push(d);
        for (let d = edge - band; d <= edge + band + 1e-9; d += 0.01) ds.push(d);
        if (yaw === 2.6 && dy === -0.42) ds.push(2.430673); // (the pinned stop: the captain's reviewer on #477)
        const b = { x: 0, y: 0, z: 0 };
        const dw = wedgeAt(b, yaw);
        for (const d of ds) {
          cases++;
          const stop = { x: -u.x * d, y: dy, z: -u.z * d };
          const sw = wedgeAt(stop, yaw, dw.yMax); // (its band from the stop up to the drawn wedge's top, as cutWedges)
          const t0 = performance.now();
          const apart = wedgesProvablyApart(dw, sw, r, h);
          maxMs = Math.max(maxMs, performance.now() - t0);
          const hit = anyHit(dw, sw);
          if (apart) {
            cancelled++;
            expect(hit, `yaw ${yaw.toFixed(2)} dy ${dy} stopped ${d.toFixed(3)} m short: CANCELLED WITH SOMETHING HITTABLE`).toBe(false);
          } else {
            lit++;
            if (!hit) {
              litEmpty++;
              worstBand = Math.max(worstBand, d - edge);
            }
          }
        }
      }
    console.log(`[blocked sweep${FULL ? ' FULL' : ' CI sample'}] ${cases} stops: ${cancelled} cancelled (none hittable), ${lit} lit (${litEmpty} with nothing hittable, at most ${(worstBand * 100).toFixed(2)} cm beyond the touching distance; the margin ${BLOCKED_GAP * 100} cm); the decision's worst cost ${maxMs.toFixed(3)} ms`);
    expect(worstBand).toBeLessThanOrEqual(RECOGNISED + 1e-9); // (lit-but-empty only inside the stated band)
  }, FULL ? 800_000 : 300_000); // (measured at one worker, load 30–40: the sample 39–47 s, the full sweep 248 s — 6.4× and 3.2×)
  it('THE BOSS REVIEWER\'s PROBE: a diagonal lane stopped 10.0005 mm beyond touching — LIT (the gap is not proven on a normal 1° off), harmless, inside the stated band', () => {
    const yaw = -3 * Math.PI / 4;
    const u = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const d = WISP.charge.radius + 2 * r * Math.SQRT2 + 0.0100005;
    const dw = wedgeAt({ x: 0, y: 0, z: 0 }, yaw), sw = wedgeAt({ x: -u.x * d, y: 0, z: -u.z * d }, yaw, dw.yMax);
    const apart = wedgesProvablyApart(dw, sw, r, h);
    const hit = anyHit(dw, sw);
    console.log(`[blocked probe] 10.0005 mm: provably apart ${apart} (lit ${!apart}), a body hittable ${hit}; the stated band up to ${(RECOGNISED * 1000).toFixed(2)} mm`);
    expect(apart).toBe(false);
    expect(hit).toBe(false);
    expect(0.0100005).toBeLessThan(RECOGNISED);
  });
  it('the decision\'s cost in its worst geometry < 0.1 ms a call (1,000 runs after 100 warm-ups each: overlapping, near the boundary, far)', () => {
    const b = { x: 0, y: 0, z: 0 };
    const yaw = -3 * Math.PI / 4;
    const edge = WISP.charge.radius + 2 * r * Math.SQRT2;
    for (const d of [1.3, edge - 0.0004, edge + 0.005, 6.28]) {
      const dw = wedgeAt(b, yaw), sw = wedgeAt({ x: -Math.sin(yaw) * d, y: 0, z: -Math.cos(yaw) * d }, yaw, dw.yMax);
      const xs: number[] = [];
      for (let k = 0; k < 1100; k++) {
        const t0 = performance.now();
        wedgesProvablyApart(dw, sw, r, h);
        if (k >= 100) xs.push(performance.now() - t0);
      }
      xs.sort((p, q) => p - q);
      console.log(`[blocked cost] stopped ${d.toFixed(4)} m short: median ${xs[500].toFixed(4)} ms, p95 ${xs[950].toFixed(4)} ms, p99 ${xs[990].toFixed(4)} ms, max ${xs[999].toFixed(4)} ms`);
      // (the bound is on the WORST GEOMETRY, not on timer noise or a GC pause under a loaded suite: its median call)
      expect(xs[500]).toBeLessThan(0.1);
    }
  }, 120_000);

  // THE REVIEWER's WALL CASE (its REPRO, live, seed-1 court): a wall stops a diagonal charge just inside the overlap
  // boundary — the real player standing where the damage test accepts him is HIT (lit, then ended), as on 7a8f5e3e.
  const L = buildJourney(1, { arenas: ['A3', 'A4'] } as never) as Level;
  const rs = L.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const fwd = (p: B, yaw: number, k: number) => ({ x: p.x + Math.sin(yaw) * k, y: p.y, z: p.z + Math.cos(yaw) * k });
  const put = (actor: B, p: B) => {
    Object.assign(actor.pos, p);
    Object.assign(actor.vel, { x: 0, y: 0, z: 0 });
  };
  function court() {
    const f = L.forts.find((x) => x.id === rs.fortId)!;
    const g = f.gate!;
    const pos = { ...rs.pos, x: (g.min.x + g.max.x) / 2, z: g.max.z + 4, y: g.min.y + 0.03 };
    const w = setupReal([rs], pos, L) as B;
    w.run(0.05);
    rengage(w);
    w.player.health.hp = w.player.health.max = 1000;
    return w;
  }
  function lane(w: B, yaw: number, len: number) {
    const boss = w.ronin;
    boss.cooldown = 99;
    for (const radius of [0, 1, 2, 3, 4, 5, 6, 7])
      for (let k = 0; k < (radius ? 16 : 1); k++) {
        const q = fwd({ x: 49, y: 52, z: 501 }, (k * 2 * Math.PI) / 16, radius);
        const b0 = { ...q, y: w.sim.physics.groundHeight(q.x, q.z, 53).y };
        const a0 = fwd(b0, yaw, -len), t0 = fwd(b0, yaw, WISP.charge.short);
        const a = { ...a0, y: w.sim.physics.groundHeight(a0.x, a0.z, 53).y }, t = { ...t0, y: w.sim.physics.groundHeight(t0.x, t0.z, 53).y };
        if (![a.y, t.y].every((y) => Number.isFinite(y) && Math.abs(y - 52) < 0.1) || Math.abs(b0.y - 52) > 0.1) continue;
        put(w.player, t);
        const co = new WispCoven(boss);
        const wp: B = new WispActor(7707, boss, a, co, null, w.player.pos);
        if (wp.tryWindup(w.ctx())) {
          w.sim.add(wp);
          return { wp, g: w.log.filter((e: B) => e.type === 'groundTell' && e.p.kind === 'wispStrike' && e.p.litEvent).at(-1), boss };
        }
      }
    throw new Error('no legal court lane');
  }
  const waits = (w: B, boss: B, fn: () => boolean, before = () => {}, n = 400) => {
    for (let i = 0; i < n && !fn(); i++) {
      before();
      boss.cooldown = 99;
      w.step();
    }
    expect(fn()).toBe(true);
  };
  function wallCase(short: number) {
    const w = court();
    const yaw = -3 * Math.PI / 4;
    const D = FIXED_DT;
    const len = short + Math.max(4, Math.ceil((WISP.charge.minLen - short + 0.35) / (D * WISP.charge.speed))) * D * WISP.charge.speed;
    const { wp, g, boss } = lane(w, yaw, len);
    const b = g.p.b;
    put(boss, fwd(g.p.a, yaw + Math.PI / 2, 4));
    waits(w, boss, () => wp.seq === 'dash');
    const q = fwd(b, yaw, -(short - D * WISP.charge.speed));
    waits(w, boss, () => Math.hypot(wp.pos.x - b.x, wp.pos.z - b.z) <= short + 1e-6);
    const ph = w.sim.physics;
    ph.setDynamicSolids([...ph.dynamicSolids(), { id: 987654, material: 'rock', box: { min: { x: q.x - 0.08, z: q.z - 0.08, y: q.y - 0.4 }, max: { x: q.x + 0.08, z: q.z + 0.08, y: q.y + 3 } } }]);
    boss.cooldown = 99;
    w.step();
    expect(wp.seq).toBe('cut');
    expect(wp.stoppedAt).not.toBeNull();
    const stop = wp.stoppedAt;
    const dw = wedgeAt(b, yaw), sw = wedgeAt(stop, yaw, dw.yMax);
    // the damage test's own extremal body: its box's corner at the diagonal (the reviewer's oracle), else a sub-mm scan
    const goal = fwd(b, yaw, -(r * Math.SQRT2 - 0.00005));
    goal.y = Math.max(b.y, Math.max(dw.yMin, sw.yMin) - h + 1e-7);
    const both = (p: B) => {
      const box = { min: { x: p.x - r, y: p.y, z: p.z - r }, max: { x: p.x + r, y: p.y + h, z: p.z + r } };
      return boxInWedge(box, dw) && boxInWedge(box, sw);
    };
    let oracle: B = both(goal) ? goal : null;
    for (let ix = -30; ix <= 30 && !oracle; ix++)
      for (let iz = -30; iz <= 30 && !oracle; iz++) {
        const p = { x: goal.x + ix * 0.001, y: b.y, z: goal.z + iz * 0.001 };
        if (both(p)) oracle = p;
      }
    if (oracle) put(w.player, oracle);
    const hits0 = w.log.filter((e: B) => e.type === 'hit' && e.p.attackerId === wp.id && e.p.damage > 0).length;
    waits(w, boss, () => wp.struck, () => oracle && put(w.player, oracle));
    w.step();
    const life = w.log.filter((e: B) => ['groundTellLit', 'groundTellEnd', 'groundTellCancel'].includes(e.type) && e.p.ownerId === wp.id && e.p.tellId === g.p.tellId).map((e: B) => e.type);
    const hits = w.log.filter((e: B) => e.type === 'hit' && e.p.attackerId === wp.id && e.p.damage > 0).length - hits0;
    return { short: Math.hypot(b.x - stop.x, b.z - stop.z), oracle: !!oracle, life, hits };
  }
  // THE PIN (the Lead's add to 2e337520): after a cancel the wisp's state timeline is tick-identical to main's — the same
  // states, recovery end and next charge start as with the gate off (main's plant: its cut made, lit, ended)
  it('a cancelled blocked charge: the wisp\'s state timeline after it is tick-identical to main\'s (gate off): same recovery end, same next charge start', () => {
    const run = (gate: boolean) => {
      BLOCKED_GATE.on = gate;
      try {
        const w = court();
        const yaw = -3 * Math.PI / 4;
        const D = FIXED_DT;
        const short = 5.7;
        const len = short + Math.max(4, Math.ceil((WISP.charge.minLen - short + 0.35) / (D * WISP.charge.speed))) * D * WISP.charge.speed;
        const { wp, g, boss } = lane(w, yaw, len);
        const b = g.p.b;
        put(boss, fwd(g.p.a, yaw + Math.PI / 2, 4));
        waits(w, boss, () => wp.seq === 'dash');
        waits(w, boss, () => Math.hypot(wp.pos.x - b.x, wp.pos.z - b.z) <= short + 1e-6);
        const q = fwd(b, yaw, -(short - D * WISP.charge.speed));
        const ph = w.sim.physics;
        ph.setDynamicSolids([...ph.dynamicSolids(), { id: 987654, material: 'rock', box: { min: { x: q.x - 0.08, z: q.z - 0.08, y: q.y - 0.4 }, max: { x: q.x + 0.08, z: q.z + 0.08, y: q.y + 3 } } }]);
        const tl: string[] = [];
        let nextCharge = -1, recoverEnd = -1, was = '';
        for (let i = 0; i < 15 * 60 && nextCharge < 0; i++) {
          boss.cooldown = 99;
          w.step();
          const v = wp.view();
          tl.push(`${wp.seq}|${v.anim}|${v.animProgress.toFixed(6)}|${v.telegraph ?? '-'}|${v.pos.x.toFixed(5)},${v.pos.z.toFixed(5)}`);
          if (was === 'recover' && wp.seq !== 'recover') recoverEnd = w.sim.time;
          if (was !== 'windup' && wp.seq === 'windup' && recoverEnd > 0) nextCharge = w.sim.time;
          was = wp.seq;
        }
        const life = w.log.filter((e: B) => ['groundTellLit', 'groundTellEnd', 'groundTellCancel'].includes(e.type) && e.p.ownerId === wp.id && e.p.tellId === g.p.tellId).map((e: B) => e.type);
        const swipes = w.log.filter((e: B) => e.type === 'swipe' && e.p.ownerId === wp.id).length;
        return { tl, recoverEnd, nextCharge, life, swipes };
      } finally {
        BLOCKED_GATE.on = true;
      }
    };
    const on = run(true), off = run(false);
    const first = on.tl.findIndex((x, k) => x !== off.tl[k]);
    console.log(`[blocked timeline] gate on: ${on.life.join(' → ')}, its swipes ${on.swipes}; gate off (main): ${off.life.join(' → ')}, its swipes ${off.swipes}; recovery end ${on.recoverEnd.toFixed(4)} / ${off.recoverEnd.toFixed(4)} s; next charge ${on.nextCharge.toFixed(4)} / ${off.nextCharge.toFixed(4)} s; first differing tick ${first}`);
    expect(on.life).toEqual(['groundTellCancel']);
    expect(off.life).toEqual(['groundTellLit', 'groundTellEnd']);
    expect(on.tl).toEqual(off.tl);
    expect(on.recoverEnd).toBe(off.recoverEnd);
    expect(on.nextCharge).toBe(off.nextCharge);
    expect(on.recoverEnd).toBeGreaterThan(0);
  }, 120_000);
  const edgeDiag = WISP.charge.radius + 2 * r * Math.SQRT2;
  for (const [label, short, want] of [['0.4 mm inside the boundary (the reviewer\'s lost hit)', edgeDiag - 0.0004, 'hit'], ['2 mm beyond it: inside the margin — main\'s plant, lit, nothing hittable', edgeDiag + 0.002, 'lit'], ['6.28 m short: provably apart — cancelled', 6.28, 'cancel']] as const)
    it(`THE REVIEWER's WALL CASE, a diagonal charge stopped by a wall ${label}`, () => {
      const o = wallCase(short);
      console.log(`[blocked wall] stopped ${o.short.toFixed(5)} m short; a body the damage test accepts in both ${o.oracle}; tell ${o.life.join(' → ') || '-'}; hits ${o.hits}`);
      if (want === 'hit') {
        expect(o.oracle).toBe(true);
        expect(o.life).toEqual(['groundTellLit', 'groundTellEnd']);
        expect(o.hits).toBe(1);
      } else if (want === 'cancel') {
        expect(o.life).toEqual(['groundTellCancel']);
        expect(o.hits).toBe(0);
      } else {
        expect(o.life).toEqual(['groundTellLit', 'groundTellEnd']);
        expect(o.hits).toBe(0);
      }
    }, 120_000);
});
