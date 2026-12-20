// THE SENSE LATCH (the lead's ruling on the reviewer's east-plinth stall): once acquired within senseR (6 m) she keeps the
// sense until she SEES him, he is phased / untargetable / hidden, he is beyond senseKeepR (10 m), or her fight ends; her
// walk has one target (his sensed position) and, stuck, goes round the other way once.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { canSee } from '../shared/perception';
import { buildJourney } from '../../world/ascent/journey';
import { court } from './testkit';
import { EMPRESS_AI } from './empress';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(guards: boolean): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  const keep = (s: { id: number; groupId?: number }) => (guards ? s.groupId === her.groupId : s.id === her.id);
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter(keep).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
type P2 = { x: number; z: number };
const PLINTHS = [
  { name: 'west', x0: -35.5, z0: 224, x1: -33, z1: 227.5 },
  { name: 'second', x0: -30, z0: 224, x1: -27.5, z1: 227.5 },
  { name: 'third', x0: -14.5, z0: 220.75, x1: -12, z1: 224.75 },
  { name: 'east', x0: -9, z0: 220.75, x1: -6.5, z1: 224.75 },
];
type Her = { pos: { x: number; y: number; z: number }; lastKnown: unknown; lostRingDone: boolean; prevPlayerPos: unknown; perceived: unknown; act: string; actT: number; pendingRelease: unknown; supportY: number; vel: { x: number; y: number; z: number }; stats: { casts: Record<string, number> } };

/** Her engaged, then the traced stand-off placed: she at HER (grounded, move, lastKnown hers, lost ring spent), he at HIM. */
function rig(him: P2, her: P2, o: { guards?: boolean } = {}) {
  const L = level(!!o.guards);
  const probe = court({ level: L, gates: true });
  const gy = probe.sim.physics.groundHeight(him.x, him.z, 60).y;
  const w = court({ level: L, gates: true, playerAt: { x: him.x, y: gy, z: him.z }, playerYaw: 0 });
  const E = w.empress;
  const h = E as unknown as Her;
  w.run(0.05);
  E.notice(w.ctx(), { ...w.player.pos }, 'sight');
  w.run(1.5);
  const place = () => {
    Object.assign(h.pos, { x: her.x, y: gy, z: her.z });
    Object.assign(w.player.pos, { x: him.x, y: gy, z: him.z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    h.lastKnown = { x: her.x, y: gy, z: her.z };
    h.lostRingDone = true;
    h.prevPlayerPos = { ...w.player.pos };
    h.act = 'move';
    h.actT = 0;
    h.pendingRelease = null;
    h.supportY = gy;
    h.vel.x = h.vel.y = h.vel.z = 0;
  };
  place();
  const acts = () => Object.values(h.stats.casts).reduce((a, b) => a + b, 0);
  const acting = () => h.act === 'cutTell' || h.act === 'rise' || h.act === 'cast';
  return { w, E, h, gy, acts, acting, sees: () => canSee(w.ctx(), E as never, w.player, EMPRESS_AI.vision).seen };
}
/** Seconds until she casts or cuts at him (−1: not within `limit`), the player stationary, optionally throwing. */
function untilActs(r: ReturnType<typeof rig>, limit: number, throwing = false): number {
  const a0 = r.acts();
  const t0 = r.w.sim.time;
  for (let i = 0; i < Math.round(limit * 60); i++) {
    const t = r.w.sim.time - t0;
    r.w.step(scriptedInput([], throwing && i % 30 === 0 ? ['throw'] : [], [], 0));
    if (r.acts() > a0 || r.acting()) return t;
  }
  return -1;
}
function sideSpots(pl: (typeof PLINTHS)[number], courtBox: { min: { x: number; z: number }; max: { x: number; z: number } }) {
  const cx = (pl.x0 + pl.x1) / 2;
  const cz = (pl.z0 + pl.z1) / 2;
  const w = pl.x1 - pl.x0;
  const dpt = pl.z1 - pl.z0;
  const off = (span: number, gapHim: number) => Math.min(Math.max(0.6, 5.9 - span - 0.8), gapHim);
  // the room on each side: to her court's wall line, and to the next plinth on that side (never inside another solid)
  const gapTo = (dir: 'e' | 'w' | 'n' | 's') => {
    let g = dir === 'e' ? courtBox.max.x + 1.5 - pl.x1 : dir === 'w' ? pl.x0 - (courtBox.min.x - 1.5) : dir === 'n' ? courtBox.max.z + 1.5 - pl.z1 : pl.z0 - (courtBox.min.z - 1.5);
    for (const q of PLINTHS) {
      if (q === pl) continue;
      const zo = q.z1 > pl.z0 && q.z0 < pl.z1;
      const xo = q.x1 > pl.x0 && q.x0 < pl.x1;
      if (dir === 'e' && zo && q.x0 >= pl.x1) g = Math.min(g, q.x0 - pl.x1);
      if (dir === 'w' && zo && q.x1 <= pl.x0) g = Math.min(g, pl.x0 - q.x1);
      if (dir === 'n' && xo && q.z0 >= pl.z1) g = Math.min(g, q.z0 - pl.z1);
      if (dir === 's' && xo && q.z1 <= pl.z0) g = Math.min(g, pl.z0 - q.z1);
    }
    return Math.max(0.6, g - 0.7);
  };
  // [name, him, her]: he on that side, she 0.8 m off the opposite face
  return [
    ['east', { x: pl.x1 + off(w, gapTo('e')), z: cz }, { x: pl.x0 - Math.min(0.8, gapTo('w')), z: cz }],
    ['west', { x: pl.x0 - off(w, gapTo('w')), z: cz }, { x: pl.x1 + Math.min(0.8, gapTo('e')), z: cz }],
    ['north', { x: cx, z: pl.z1 + off(dpt, gapTo('n')) }, { x: cx, z: pl.z0 - Math.min(0.8, gapTo('s')) }],
    ['south', { x: cx, z: pl.z0 - off(dpt, gapTo('s')) }, { x: cx, z: pl.z1 + Math.min(0.8, gapTo('n')) }],
  ] as [string, P2, P2][];
}

describe('THE SENSE LATCH: a stationary player behind a plinth is found', () => {
  for (const guards of [false, true])
    for (const throwing of [false, true])
      it(`the reviewer's east-plinth case (he at (−3.9, 222.75), she at (−9.8, 222.75)), guards ${guards ? 'on' : 'off'}, ${throwing ? 'throwing' : 'not throwing'}: she casts or cuts at him within 3 s`, { timeout: 120_000 }, () => {
        const r = rig({ x: -3.9, z: 222.75 }, { x: -9.8, z: 222.75 }, { guards });
        expect(r.sees(), 'the plinth hides him').toBe(false);
        const t = untilActs(r, 3, throwing);
        console.log(`[latch] east case guards ${guards} throwing ${throwing}: acts at ${t.toFixed(2)} s`);
        expect(t).toBeGreaterThanOrEqual(0);
      });

  it('all four plinths, the player on each of the four sides (16 spots), stationary: she acts within 3 s at every one', { timeout: 600_000 }, () => {
    const out: string[] = [];
    let bad = 0;
    for (const pl of PLINTHS) {
      const probe = rig({ x: -20, z: 230 }, { x: -20, z: 238 });
      const cb = probe.E.court;
      for (const [side, him, her] of sideSpots(pl, cb)) {
        const r = rig(him, her);
        const hidden = !r.sees();
        const t = untilActs(r, 3);
        out.push(`${pl.name}/${side}${hidden ? '' : '(seen)'} ${t.toFixed(2)}`);
        if (t < 0) bad++;
      }
    }
    for (let i = 0; i < out.length; i += 4) console.log(`[latch] spots: ${out.slice(i, i + 4).join(' · ')}`);
    expect(bad).toBe(0);
  });
});

describe('THE SENSE LATCH: a player circling a plinth to keep it between them is still struck', () => {
  for (const [pace, speed] of [['walking', 3.5], ['sprinting', 12.5]] as const)
    it(`${pace} (${speed} m/s) round the second plinth for 30 s, always opposite her: she casts or cuts at least once in every 6 s`, { timeout: 300_000 }, () => {
      const pl = PLINTHS[1];
      const c = { x: (pl.x0 + pl.x1) / 2, z: (pl.z0 + pl.z1) / 2 };
      const R = Math.hypot(pl.x1 - pl.x0, pl.z1 - pl.z0) / 2 + 1.0;
      const r = rig({ x: c.x - R, z: c.z }, { x: c.x + 2.3, z: c.z }); // (5.5 m apart: she has sensed him)
      let ang = Math.PI;
      let last = r.w.sim.time;
      let worstGap = 0;
      let a0 = r.acts();
      let wasActing = false;
      const t0 = r.w.sim.time;
      while (r.w.sim.time - t0 < 30 && r.w.player.alive()) {
        const herAng = Math.atan2(r.h.pos.z - c.z, r.h.pos.x - c.x);
        const want = herAng + Math.PI;
        let dA = Math.atan2(Math.sin(want - ang), Math.cos(want - ang));
        const maxStep = (speed / 60) / R;
        dA = Math.max(-maxStep, Math.min(maxStep, dA));
        ang += dA;
        Object.assign(r.w.player.pos, { x: c.x + Math.cos(ang) * R, y: r.gy, z: c.z + Math.sin(ang) * R });
        r.w.player.vel.x = r.w.player.vel.y = r.w.player.vel.z = 0;
        r.h.prevPlayerPos = { ...r.w.player.pos };
        r.w.step(scriptedInput([], [], [], 0));
        const isActing = r.acting();
        if (r.acts() > a0 || (isActing && !wasActing)) {
          worstGap = Math.max(worstGap, r.w.sim.time - last);
          last = r.w.sim.time;
          a0 = r.acts();
        }
        wasActing = isActing;
      }
      worstGap = Math.max(worstGap, r.w.sim.time - last);
      console.log(`[latch] circling ${pace}: worst gap between her casts / cuts ${worstGap.toFixed(2)} s over ${(r.w.sim.time - t0).toFixed(1)} s (alive ${r.w.player.alive()})`);
      expect(worstGap).toBeLessThanOrEqual(6);
    });
});

describe('THE SENSE LATCH never carries a sense across a Phase or into hiding', () => {
  for (const kind of ['phased', 'hidden'] as const)
    for (const dist of [3, 8])
      it(`${kind}, ${dist} m from her behind the second plinth, AFTER she had sensed him: never perceived over 3 s`, { timeout: 120_000 }, () => {
        const pl = PLINTHS[1];
        const cz = (pl.z0 + pl.z1) / 2;
        // first sensed at 4.5 m (he west of the plinth, she east of it)
        const r = rig({ x: pl.x0 - 1.2, z: cz }, { x: pl.x1 + 0.8, z: cz });
        r.w.step(scriptedInput([], [], [], 0));
        expect(r.h.perceived, 'sensed before he vanishes').not.toBeNull();
        // then he vanishes, dist m from her, still behind the plinth
        Object.assign(r.h.pos, { x: pl.x1 + 0.8, z: cz });
        Object.assign(r.w.player.pos, { x: pl.x1 + 0.8 - dist, z: cz });
        r.h.prevPlayerPos = { ...r.w.player.pos };
        const p = r.w.player as unknown as { stealth: () => unknown };
        p.stealth = () =>
          kind === 'phased'
            ? { sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 }
            : { sneaking: true, hidden: true, untargetable: false, noiseRadius: 0 };
        for (let i = 0; i < 60 * 3; i++) {
          const seenBefore = r.sees(); // her perception runs at the start of her update, from these positions
          r.w.step(scriptedInput([], [], [], 0));
          if (!seenBefore) expect(r.h.perceived, 'not perceived while unseen and ' + kind).toBeNull();
        }
      });
});

describe('THE SENSE LATCH is cleared at teardown on the very step (the reviewer: not by her next perception pass)', () => {
  for (const how of ['her reset', 'her death', 'his death', 'a resume (his respawn)', 'her retirement'] as const)
    it(`${how}: sensing and its walk are clear at once`, { timeout: 120_000 }, () => {
      const r = rig({ x: -3.9, z: 222.75 }, { x: -9.8, z: 222.75 });
      const h = r.E as unknown as { sensing: boolean; senseWalk: unknown; resetFight(ctx: unknown): void; die(ctx: unknown): void };
      r.w.step(scriptedInput([], [], [], 0));
      expect(h.sensing, 'sensing him behind the plinth').toBe(true);
      expect(h.senseWalk).not.toBeNull();
      const ctx = r.w.ctx();
      if (how === 'her reset') h.resetFight(ctx);
      else if (how === 'her death') h.die(ctx);
      else if (how === 'his death') r.w.sim.events.emit('playerDied', { playerId: r.w.player.id } as never);
      else if (how === 'a resume (his respawn)') r.w.sim.events.emit('playerRespawn', { playerId: r.w.player.id } as never);
      else r.E.retire(ctx);
      expect(h.sensing, 'sensing cleared').toBe(false);
      expect(h.senseWalk, 'walk cleared').toBeNull();
    });
});
