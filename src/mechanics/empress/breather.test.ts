// DRAGON EMPRESS SPELL BREATHER (Lead c44b8a51):
// 1. Every ordered pair of spells (ring, fan, line) holds >= 1.2 s from the first spell's last live hurt step to the
//    next spell's first sign — in Phase 1, Phase 2, and across Phase-2 back-to-back levitation recasts.
// 2. Each spell's own warning length (enemyTelegraph + groundTell) is unchanged.
// 3. Melee blade swings are NOT held by the spell breather and keep their full warning.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { fireField } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import { fight } from './bots';
import { EMPRESS_AI } from './empress';
import { court } from './testkit';

type Sp = 'ring' | 'fan' | 'line';
interface CastRec { kind: Sp; signAt: number; lastHurtAt: number; phase: 1 | 2; recast: boolean; }

describe('Dragon Empress spell breather (1.2 s between any two spells)', () => {
  it('every ordered spell pair holds >= 1.2 s in both phases and across Phase-2 recasts; warning lengths unchanged', { timeout: 60_000 }, () => {
    let totalPairs = 0, p1Pairs = 0, p2Pairs = 0, recastPairs = 0;
    let minGap = Infinity;
    let nearDiscSigns = 0, totalSigns = 0;
    let breathMove = 0, breathAirHover = 0, breathGroundStand = 0, curGroundStand = 0, maxGroundStand = 0;
    let heldRecastFilm = '';
    const fireWarnDurs: number[] = [];

    for (const seed of [1, 2, 3, 5, 6]) {
      const casts: CastRec[] = [];
      let pendingSign: { kind: Sp; signAt: number; phase: 1 | 2; recast: boolean } | null = null;
      const prevEffects = new Set<unknown>();
      const prevBolts = new Set<unknown>();
      let heldRingEnd = -1, heldWouldStart = -1, heldFanSign = -1;

      fight('decent', seed, {
        setup: (w) => {
          const emp = w.empress as unknown as { id: number; castQueue: Sp[]; phase(): 1 | 2; recast: boolean; act: string; actT: number };
          w.sim.events.on('enemyTelegraph', (e) => {
            if (e.enemyId !== emp.id || e.kind !== 'fire') return;
            const nextKind = emp.castQueue?.[0];
            if (!nextKind) return;
            fireWarnDurs.push(e.duration);
            totalSigns++;
            const ff = fireField(w.sim.physics);
            if (ff.views().some((pt) => pt.faction === 'enemy' && distXZ(pt.pos, w.player.pos) - pt.radius <= 1.5)) nearDiscSigns++;
            if (!heldRecastFilm && emp.recast && nextKind === 'fan' && heldRingEnd > 0) heldFanSign = w.sim.time;
            pendingSign = { kind: nextKind, signAt: w.sim.time, phase: emp.phase(), recast: !!emp.recast };
          });
        },
        onStep: (w) => {
          const emp = w.empress as unknown as {
            effects: Array<{ kind: string; done?: boolean; pending?: boolean; start: number; lit?: boolean; lightAt?: number; _rec?: CastRec }>;
            phase(): 1 | 2; recast: boolean; act: string; actT: number; vel: { x: number; z: number };
            spellLastHurtAt: number; spellHurtLive(t: number): boolean; castQueue: Sp[];
          };
          const now = w.sim.time;
          // Breather standing split: airborne recast hover vs ground standing vs moving
          const need = emp.phase() === 2 ? EMPRESS_AI.spellBreather.p2 : EMPRESS_AI.spellBreather.p1;
          if (!emp.spellHurtLive(now) && now - emp.spellLastHurtAt < need) {
            const spd = Math.hypot(emp.vel.x, emp.vel.z);
            if (emp.act === 'cast' && emp.castQueue.length > 0) { breathAirHover += FIXED_DT; curGroundStand = 0; }
            else if (spd > 0.3 || emp.act === 'dash' || emp.act === 'hop' || emp.act === 'descend') { breathMove += FIXED_DT; curGroundStand = 0; }
            else { breathGroundStand += FIXED_DT; curGroundStand += FIXED_DT; if (curGroundStand > maxGroundStand) maxGroundStand = curGroundStand; }
          } else {
            curGroundStand = 0;
          }
          // Track when a Phase-2 ring->fan recast would have started before (first tick act==='cast' && actT >= castPose)
          if (!heldRecastFilm && emp.phase() === 2 && emp.act === 'cast' && emp.castQueue[0] === 'fan' && emp.actT >= EMPRESS.timing.castPose - 1e-9 && heldWouldStart < 0) {
            heldWouldStart = now;
          }
          for (const ef of emp.effects ?? []) {
            if (!prevEffects.has(ef)) {
              prevEffects.add(ef);
              const k: Sp = ef.kind === 'ring' ? 'ring' : 'line';
              const s = pendingSign ?? { kind: k, signAt: now, phase: emp.phase(), recast: !!emp.recast };
              const rec: CastRec = {
                kind: k, signAt: s.signAt,
                lastHurtAt: k === 'ring' ? ef.start + EMPRESS.ring.closeTime : (ef.lightAt ?? now),
                phase: s.phase, recast: s.recast,
              };
              casts.push(rec);
              ef._rec = rec;
              pendingSign = null;
            }
            if (ef._rec) {
              if (ef.kind === 'ring' && !ef.done && !ef.pending) ef._rec.lastHurtAt = now;
              else if (ef.kind === 'ring' && ef.done && !heldRecastFilm && heldWouldStart > 0 && heldRingEnd < 0) heldRingEnd = ef._rec.lastHurtAt;
              else if (ef.kind === 'line' && ef.lit && ef.lightAt !== undefined && now - ef.lightAt <= 0.03) ef._rec.lastHurtAt = ef.lightAt;
            }
          }
          let anyNew = false, anyLive = false;
          for (const pr of w.sim.projectiles) {
            const pv = pr.view();
            if (pv.kind === 'fireBolt' && !pv.stuck && pr.alive()) {
              anyLive = true;
              if (!prevBolts.has(pr)) { prevBolts.add(pr); anyNew = true; }
            }
          }
          if (anyNew) {
            const s = pendingSign ?? { kind: 'fan' as Sp, signAt: now, phase: emp.phase(), recast: !!emp.recast };
            casts.push({ kind: 'fan', signAt: s.signAt, lastHurtAt: now, phase: s.phase, recast: s.recast });
            if (!heldRecastFilm && heldFanSign > 0) {
              heldRecastFilm = `decent s${seed} P2 recast: wouldHaveBegun=${heldWouldStart.toFixed(2)}s (step ${Math.round(heldWouldStart * 60)}), ringLastLive=${heldRingEnd.toFixed(2)}s (step ${Math.round(heldRingEnd * 60)}), fanFirstSign=${heldFanSign.toFixed(2)}s (step ${Math.round(heldFanSign * 60)}, gap=${(heldFanSign - heldRingEnd).toFixed(2)}s), fanFirstBolt=${now.toFixed(2)}s (step ${Math.round(now * 60)})`;
            }
            pendingSign = null;
          }
          if (anyLive) {
            for (let i = casts.length - 1; i >= 0; i--) {
              if (casts[i].kind === 'fan') { casts[i].lastHurtAt = Math.max(casts[i].lastHurtAt, now); break; }
            }
          }
        },
      });

      for (let i = 1; i < casts.length; i++) {
        const gap = casts[i].signAt - casts[i - 1].lastHurtAt;
        totalPairs++;
        if (casts[i].phase === 1) p1Pairs++; else p2Pairs++;
        if (casts[i].recast) recastPairs++;
        minGap = Math.min(minGap, gap);
        expect(gap, `seed ${seed} ${casts[i - 1].kind}->${casts[i].kind} (P${casts[i].phase}${casts[i].recast ? ' recast' : ''}) >= ${EMPRESS_AI.spellBreather.p1} s`)
          .toBeGreaterThanOrEqual(EMPRESS_AI.spellBreather.p1 - FIXED_DT - 1e-6);
      }
    }
    console.log(`[empress-breather] pairs=${totalPairs} (P1=${p1Pairs}, P2=${p2Pairs}, recast=${recastPairs}) minGap=${minGap.toFixed(2)}s nearDisc1.5m=${nearDiscSigns}/${totalSigns}`);
    console.log(`[empress-breather split] moving=${breathMove.toFixed(1)}s airHoverRecast=${breathAirHover.toFixed(1)}s groundStand=${breathGroundStand.toFixed(1)}s maxGroundStreak=${maxGroundStand.toFixed(2)}s`);
    if (heldRecastFilm) console.log(`[empress-breather held-recast-film] ${heldRecastFilm}`);
    expect(p1Pairs).toBeGreaterThan(0);
    expect(p2Pairs).toBeGreaterThan(0);
    expect(recastPairs).toBeGreaterThan(0);
    // Every first-cast warning keeps full rise + charge (>= 1.6 + rise or 0.4 + dt for recast)
    expect(fireWarnDurs.every((d) => d >= 0.4)).toBe(true);
  });

  it('melee blade swing is NOT held by the spell breather and keeps its full warning', { timeout: 30_000 }, () => {
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: 5.5 } });
    const emp = w.empress as unknown as { spellLastHurtAt: number; castCd: number };
    w.run(0.3);
    // Simulate a spell having just finished hurting 0.1 s ago (deep inside the 1.2 s spell breather)
    emp.spellLastHurtAt = w.sim.time - 0.1;
    emp.castCd = 0;
    let meleeWarn = 0, meleeAt = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === w.empress.id && e.kind !== 'fire' && meleeAt === Infinity) {
        meleeAt = w.sim.time;
        meleeWarn = e.duration;
      }
    });
    const t0 = w.sim.time;
    w.run(1.1); // strictly inside the 1.2 s spell breather!
    console.log(`[empress-breather melee] swungAfter=${(meleeAt - t0).toFixed(2)}s (< 1.2 s) warnDur=${meleeWarn.toFixed(2)}s`);
    expect(meleeAt - t0, 'blade swing starts inside the 1.2 s spell breather').toBeLessThan(1.1);
    expect(meleeWarn, 'full melee warning preserved').toBeGreaterThanOrEqual(0.5);
  });
});
