// HUNT THE PLAYER (Lead be2f43db / hunt-the-player.md): locked in with her, she knows where he is.
// Engaged and out of sight (only Phase exempts), after EMPRESS_AI.huntAfter (1.5 s) without a line she moves
// toward him inside her court by her own obstacle-rounding walk until she regains sight.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { EMPRESS_AI } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);

function soloLevel(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}

const AUDIT_STARTS = [
  { name: 'her usual start', at: [-20, 30.02, 238] as const },
  { name: 'the south-east corner', at: [-7, 30, 220] as const },
  { name: 'the north-west corner', at: [-33, 30, 243] as const },
  { name: 'between the west plinths', at: [-31, 30, 226] as const },
];

const PLACES = [
  { cluster: 'west', at: [-36.15, 30.01, 220.85] as const },
  { cluster: 'west', at: [-33.5, 30.01, 220.5] as const },
  { cluster: 'east', at: [-5.5, 30.01, 217.5] as const },
  { cluster: 'east', at: [-11.5, 30.01, 218.5] as const },
];

describe('Dragon Empress: hunt the player in her sealed court', () => {
  it('west (2) and east (2) southern-plinth clusters × all 4 audit starts: moving within 1.5 s of losing him, never a > 4 s gap without attacking or closing >= 2 m over 30 s', { timeout: 300_000 }, () => {
    let worstGap = 0;
    for (const pl of PLACES) {
      for (const st of AUDIT_STARTS) {
        const L = soloLevel();
        const w = court({ level: L, gates: true, playerAt: { x: pl.at[0], y: pl.at[1], z: pl.at[2] }, playerYaw: 0 });
        const E = w.empress;
        const raw = E as unknown as { pos: { x: number; y: number; z: number }; lastKnown: unknown; lostRingDone: boolean; prevPlayerPos: unknown };
        w.run(0.05);
        E.notice(w.ctx(), { x: st.at[0], y: st.at[1], z: st.at[2] }, 'sight');
        w.run(0.5);
        // Set the exact audit start & player behind the southern lantern plinth
        Object.assign(raw.pos, { x: st.at[0], y: st.at[1], z: st.at[2] });
        Object.assign(w.player.pos, { x: pl.at[0], y: pl.at[1], z: pl.at[2] });
        w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
        raw.lastKnown = { x: st.at[0], y: st.at[1], z: st.at[2] };
        raw.lostRingDone = true;
        raw.prevPlayerPos = { ...w.player.pos };

        let lastActionT = w.sim.time;
        let refDist = distXZ(E.pos, w.player.pos);
        let maxGap = 0;
        let seenTells = w.events('enemyTelegraph', (p) => p.enemyId === E.id).length;
        const steps = 30 * 60;
        for (let i = 0; i < steps; i++) {
          Object.assign(w.player.pos, { x: pl.at[0], y: pl.at[1], z: pl.at[2] });
          w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
          (w.player as unknown as { health: { heal(n: number): void } }).health.heal(99);
          w.step();
          const tells = w.events('enemyTelegraph', (p) => p.enemyId === E.id).length;
          const d = distXZ(E.pos, w.player.pos);
          if (tells > seenTells || refDist - d >= 2.0 || d <= 2.8) {
            seenTells = tells;
            refDist = d;
            lastActionT = w.sim.time;
          } else {
            const gap = w.sim.time - lastActionT;
            if (gap > maxGap) maxGap = gap;
          }
        }
        if (maxGap > worstGap) worstGap = maxGap;
        expect(maxGap, `${pl.cluster} (${pl.at[0]},${pl.at[2]}) from ${st.name}: max gap ${maxGap.toFixed(2)} s`).toBeLessThanOrEqual(4.0 + 1e-6);
      }
    }
    console.log(`[empress-hunt] 16 audit pairs (2 west + 2 east × 4 starts, 30 s each): worst gap = ${worstGap.toFixed(2)} s (bar <= 4.0 s)`);
  });

  it('Phase: step-for-step identical to huntAfter = Infinity (she hovers at court centre, never hunts)', { timeout: 60_000 }, () => {
    const run = (huntAfter: number) => {
      const A = EMPRESS_AI as unknown as { huntAfter: number };
      const was = A.huntAfter;
      A.huntAfter = huntAfter;
      try {
        const L = soloLevel();
        const w = court({ level: L, gates: true, playerAt: { x: -36.15, y: 30.01, z: 220.85 }, playerYaw: 0 });
        const E = w.empress;
        w.run(0.05);
        E.notice(w.ctx(), { x: -20, y: 30.02, z: 238 }, 'sight');
        w.run(0.5);
        const p = w.player as unknown as { stealth: () => unknown };
        p.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
        const trace: string[] = [];
        for (let i = 0; i < 6 * 60; i++) {
          w.step();
          if (i % 30 === 0) trace.push(`${E.pos.x.toFixed(3)},${E.pos.y.toFixed(3)},${E.pos.z.toFixed(3)},${E.view().anim}`);
        }
        return trace;
      } finally {
        A.huntAfter = was;
      }
    };
    expect(run(1.5)).toEqual(run(Infinity));
  });

  it('stealth opening: a player who comes into her court unseen stays unseen until the fight begins', { timeout: 60_000 }, () => {
    const L = soloLevel();
    // Behind her wake cone (south-west behind lantern plinth), dormant
    const w = court({ level: L, gates: false, playerAt: { x: -36.15, y: 30.01, z: 220.85 }, playerYaw: 0 });
    const E = w.empress;
    w.run(5);
    expect(E.awareness(), 'stays unaware while unseen before fight begins').toBe('unaware');
    expect(w.events('bossEngaged')).toHaveLength(0);
  });

  it('open fight identity: when the player stays in sight, 15 s of fighting is step-for-step identical to huntAfter = Infinity', { timeout: 60_000 }, () => {
    const run = (huntAfter: number) => {
      const A = EMPRESS_AI as unknown as { huntAfter: number };
      const was = A.huntAfter;
      A.huntAfter = huntAfter;
      try {
        const L = soloLevel();
        const w = court({ level: L, gates: true, playerAt: { x: -20, y: 30.02, z: 226 }, playerYaw: 0 });
        const E = w.empress;
        w.run(0.05);
        E.notice(w.ctx(), { ...w.player.pos }, 'sight');
        const trace: string[] = [];
        for (let i = 0; i < 15 * 60; i++) {
          (w.player as unknown as { health: { heal(n: number): void } }).health.heal(99);
          w.step();
          if (i % 30 === 0) trace.push(`${E.pos.x.toFixed(3)},${E.pos.y.toFixed(3)},${E.pos.z.toFixed(3)},${E.view().anim}`);
        }
        return trace;
      } finally {
        A.huntAfter = was;
      }
    };
    expect(run(1.5)).toEqual(run(Infinity));
  });
});
