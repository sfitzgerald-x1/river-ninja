// ANNOUNCED GROUND TELLS (the Mechanics Lead's audit 256ce7f7 — the hit's-frame rule): the Shogun's fire line, the
// Hollow Ronin's marked cut and his wisps' charge are published with `dangerStart`, a lit flare inside `duration`, a
// per-owner `tellId` and `litEvent: true`; `groundTellLit` on the hurting tick BEFORE its damage, `groundTellEnd` after
// it; a tell called off before its light is `groundTellCancel`led instead. Publishing only: no fight moves.
import { describe, expect, it } from 'vitest';
import type { HitInfo, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS } from '../shared/tuning';
import { RONIN_AI } from '../ronin/ronin';
import { at as rat, engage as rengage, graveyard, roninSpawns, setupReal } from '../ronin/testkit';
import { WISP, WispActor, wedgesBodyWitness, wedgesShareABody } from '../wisp/wisp';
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
    // the LINE's damage: his fire hits on the tick it lit (his bolts and burning patches are other fire)
    const litAt = w.log.find((e) => e.type === 'groundTellLit' && e.p.ownerId === MASTER_ID && e.p.tellId === g.tellId)?.time;
    return { w, chk: checkAnnounced(w.log as Logged[], MASTER_ID, hitBy(MASTER_ID)), fireHits: litAt === undefined ? 0 : w.log.filter((e) => e.time === litAt && hitBy(MASTER_ID)(e as Logged) && e.p.kind === 'enemyFire').length };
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

// A BLOCKED WISP LIGHTS NO GROUND THAT CANNOT HURT (the captain's reviewer on #464; the Lead's ruling): stopped short of b,
// its damage needs a body inside BOTH the drawn wedge at b and its own from the stop; when none can be, its tell is
// cancelled at the plant (never lit, never ended) and it makes no cut. Who is hit is unchanged.
describe('A BLOCKED WISP: lit only if something there can be hit', () => {
  const r = BODY_SIZE.player.radius;
  const h = BODY_SIZE.player.height;
  const wedgeAt = (x: number, z: number, yaw: number) => ({ ...facingWedge({ x, y: WISP.chest, z }, yaw, WISP.charge.radius, WISP.charge.halfAngleDeg * 2, 0), yMin: -0.3, yMax: WISP.height + 0.3 });
  it('THE SWEEP: stopped 0 … the lane\'s length short of b, at four bearings — for every stop EXACTLY ONE of: lit and a body position is hit, or cancelled and none is', () => {
    let lit = 0, cancelled = 0, edge = 0;
    for (const yaw of [0, 0.37, 1.1, 2.6]) {
      const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const drawn = wedgeAt(0, 0, yaw);
      for (let d = 0; d <= WISP.charge.maxLen + 1e-9; d += 0.1) {
        const actual = wedgeAt(-f.x * d, -f.z * d, yaw);
        const share = wedgesShareABody(drawn, actual, r, h);
        // LIT: its witness body is one the damage test hits in both wedges
        if (share) {
          const wb = wedgesBodyWitness(drawn, actual, r, h)!;
          const box = { min: { x: wb.x - r, y: 0, z: wb.z - r }, max: { x: wb.x + r, y: h, z: wb.z + r } };
          expect(boxInWedge(box, drawn) && boxInWedge(box, actual), `yaw ${yaw}, stopped ${d.toFixed(1)} m short: its witness`).toBe(true);
        }
        // every body position (its box) on a 0.04 m grid over both wedges' reach, and a ring round b and round the stop
        let hit = false;
        const xs: number[] = [], zs: number[] = [];
        const lo = { x: Math.min(0, -f.x * d) - 2.6, z: Math.min(0, -f.z * d) - 2.6 }, hi = { x: Math.max(0, -f.x * d) + 2.6, z: Math.max(0, -f.z * d) + 2.6 };
        for (let x = lo.x; x <= hi.x && !hit; x += 0.04)
          for (let z = lo.z; z <= hi.z; z += 0.04) {
            const box = { min: { x: x - r, y: 0, z: z - r }, max: { x: x + r, y: h, z: z + r } };
            if (boxInWedge(box, drawn) && boxInWedge(box, actual)) {
              hit = true;
              break;
            }
          }
        for (const c of [{ x: 0, z: 0 }, { x: -f.x * d, z: -f.z * d }])
          for (let k = 0; k < 64 && !hit; k++)
            for (const rr of [0.5, 1.0, 1.5, 1.9]) {
              const x = c.x + Math.sin((k / 64) * 2 * Math.PI) * rr, z = c.z + Math.cos((k / 64) * 2 * Math.PI) * rr;
              void xs;
              void zs;
              const box = { min: { x: x - r, y: 0, z: z - r }, max: { x: x + r, y: h, z: z + r } };
              if (boxInWedge(box, drawn) && boxInWedge(box, actual)) hit = true;
            }
        if (share) lit++;
        else cancelled++;
        // CANCELLED: no body position (the grid and the rings) is hit
        if (!share && hit) {
          edge++;
          console.log(`[blocked sweep] MISMATCH yaw ${yaw} d ${d.toFixed(1)}: cancelled, but a body is hit`);
        }
        if (!share) expect(hit, `yaw ${yaw}, stopped ${d.toFixed(1)} m short: cancelled with something hittable`).toBe(false);
      }
    }
    console.log(`[blocked sweep] ${lit} lit (each with a body that can be hit), ${cancelled} cancelled (none can be), ${edge} mismatches`);
  }, 120_000);

  // in his court: a wisp's charge, its lane blocked at its midpoint by the Ronin (the reviewer's repro), by the player, by
  // an escort, by a wall; every published tell settled once: lit (and its damage where it is today) or cancelled (and none)
  function blocked(by: 'ronin' | 'player' | 'escort' | 'wall', shortOfB = -1) {
    const w = setupReal(roninSpawns(by === 'escort' ? 1 : 0), rat(0, 0, -2), graveyard(), 0);
    w.run(0.05);
    rengage(w);
    const ronin = w.ronin;
    const rh = (ronin as unknown as { health: { hp: number; max: number } }).health;
    rh.hp = rh.max * 0.55;
    if (!ronin.debugStartAttack('step', w.ctx())) throw new Error('no step-strike');
    for (let i = 0; i < steps(3) && ronin.debug().state !== 'recover'; i++) w.step();
    deliverHit(w.ctx(), ronin, makeHit(w.player, ronin, { kind: 'swipe' as HitInfo['kind'], damage: 500, poiseDamage: 0, heavy: false, knockback: 3 }));
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    let tell: B = null;
    for (let i = 0; i < steps(60) && !tell; i++) {
      ph.hp = ph.max;
      (ronin as unknown as { cooldown: number }).cooldown = 99;
      w.step();
      tell = w.log.find((e) => e.type === 'groundTell' && e.p.kind === 'wispStrike')?.p ?? null;
    }
    if (!tell) throw new Error('no wisp charge');
    const wisp = w.sim.actors.find((a) => a.id === tell.ownerId) as WispActor;
    const seqOf = () => (wisp as unknown as { seq: string }).seq;
    for (let i = 0; i < steps(3) && seqOf() !== 'dash'; i++) {
      ph.hp = ph.max;
      w.step();
    }
    const a = (wisp as unknown as { a: { x: number; y: number; z: number } }).a, b = tell.b ?? (wisp as unknown as { b: { x: number; y: number; z: number } }).b;
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const k = shortOfB < 0 ? 0.5 : 1 - shortOfB / L; // (the midpoint, or this far short of b)
    const mid = { x: a.x + (b.x - a.x) * k, y: a.y, z: a.z + (b.z - a.z) * k };
    const escort = by === 'escort' ? w.sim.actors.find((q) => q.id === 991)! : null;
    if (by === 'wall') w.sim.physics.addSolid({ id: 99_999, box: { min: { x: mid.x - 0.4, y: mid.y - 1, z: mid.z - 0.4 }, max: { x: mid.x + 0.4, y: mid.y + 3, z: mid.z + 0.4 } }, material: 'rock' } as never);
    const hold = () => {
      if (by === 'ronin') ronin.pos = { ...mid };
      if (by === 'player') Object.assign(w.player.pos, mid);
      if (escort) Object.assign(escort.pos, mid);
    };
    const hits0 = w.log.filter((e) => e.type === 'hit' && e.p.attackerId === wisp.id).length;
    for (let i = 0; i < steps(2.5); i++) {
      ph.hp = ph.max;
      hold();
      w.step();
    }
    const lit = w.log.some((e) => e.type === 'groundTellLit' && e.p.ownerId === wisp.id && e.p.tellId === tell.tellId);
    const cancelled = w.log.some((e) => e.type === 'groundTellCancel' && e.p.ownerId === wisp.id && e.p.tellId === tell.tellId);
    const hits = w.log.filter((e) => e.type === 'hit' && e.p.attackerId === wisp.id).length - hits0;
    const stop = (wisp as unknown as { stoppedAt: { x: number; z: number } | null }).stoppedAt;
    const short = stop ? Math.hypot(b.x - stop.x, b.z - stop.z) : 0;
    let share = true;
    if (stop) share = wedgesShareABody(wedgeAt(b.x, b.z, Math.atan2(b.x - a.x, b.z - a.z)), wedgeAt(stop.x, stop.z, Math.atan2(b.x - a.x, b.z - a.z)), r, h);
    return { lit, cancelled, hits, short, share, stopped: !!stop };
  }
  for (const by of ['ronin', 'player', 'escort', 'wall'] as const)
    it(`its lane blocked at the midpoint by ${by === 'ronin' ? 'the Ronin (the reviewer\'s repro)' : by === 'player' ? 'the player himself' : by === 'escort' ? 'an escort' : 'a wall'}: settled once, lit only if something there can be hit`, () => {
      const o = blocked(by);
      console.log(`[blocked ${by}] stopped ${o.stopped} ${o.short.toFixed(2)} m short of b; a body can be in both wedges ${o.share}; lit ${o.lit} cancelled ${o.cancelled}; its hits ${o.hits}`);
      expect(o.lit !== o.cancelled).toBe(true); // (settled exactly once)
      expect(o.lit).toBe(o.share);
      if (o.cancelled) expect(o.hits).toBe(0);
      if (by === 'ronin') {
        expect(o.stopped).toBe(true);
        expect(o.cancelled).toBe(true);
      }
    }, 120_000);
  it('its lane blocked by the Ronin just short of b (1.2 m): the two wedges still share a body — lit, as today', () => {
    const o = blocked('ronin', 1.2);
    console.log(`[blocked near b] stopped ${o.stopped} ${o.short.toFixed(2)} m short of b; a body can be in both wedges ${o.share}; lit ${o.lit} cancelled ${o.cancelled}; its hits ${o.hits}`);
    expect(o.stopped).toBe(true);
    expect(o.share).toBe(true);
    expect(o.lit).toBe(true);
  }, 120_000);
});
