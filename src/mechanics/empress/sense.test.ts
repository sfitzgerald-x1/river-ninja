// THE PLINTH STALL (the lead's ruling (a)): engaged, she KNOWS where he is within EMPRESS_AI.senseR (6 m) without line of
// sight — never while he is phased / untargetable or stealth-hidden — so a player who stands still behind a plinth is
// found by her ordinary loop instead of a stand-off. From the traced fight: journey seed 1, he at (−30.8, 225.4) west of
// the second plinth (x −30 … −27.5, z 224 … 227.5, floor to + 4.2), she at (−27.6, 228.9), 4.8 m apart, no line of sight.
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
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  // her alone: the guards would find him for her (this pins HER rule)
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const HIM = { x: -30.8, z: 225.4 };
const HER = { x: -27.6, z: 228.9 };

function rig(phased: boolean) {
  const L = level();
  const probe = court({ level: L, gates: true });
  const gy = probe.sim.physics.groundHeight(HIM.x, HIM.z, 60).y;
  const w = court({ level: L, gates: true, playerAt: { x: HIM.x, y: gy, z: HIM.z }, playerYaw: 0 });
  const E = w.empress;
  const her: { pos: { x: number; y: number; z: number }; lastKnown: unknown; lostRingDone: boolean; prevPlayerPos: unknown; perceived: unknown } = E as never;
  let herHits = 0;
  w.sim.events.on('hit', (e) => {
    if (e.targetId === w.player.id && e.attackerId === E.id) herHits++;
  });
  w.run(0.05);
  E.notice(w.ctx(), { ...w.player.pos }, 'sight');
  w.run(1.5); // engaged, her gate shut behind him
  // the stand-off as traced: she at his last known point, her lost ring spent, he still behind the plinth
  Object.assign(her.pos, { x: HER.x, y: gy, z: HER.z });
  Object.assign(w.player.pos, { x: HIM.x, y: gy, z: HIM.z });
  w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
  her.lastKnown = { x: HER.x, y: gy, z: HER.z };
  her.lostRingDone = true;
  her.prevPlayerPos = { ...w.player.pos };
  // her state as traced: grounded in her move state, nothing staged (she had landed from her last cast)
  const st = E as unknown as { act: string; actT: number; pendingRelease: unknown; supportY: number; levH: number; vel: { x: number; y: number; z: number } };
  st.act = 'move';
  st.actT = 0;
  st.pendingRelease = null;
  st.supportY = gy;
  st.vel.x = st.vel.y = st.vel.z = 0;
  if (phased) {
    const p = w.player as unknown as { stealth: () => unknown };
    p.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
  }
  const sees = canSee(w.ctx(), E as never, w.player, EMPRESS_AI.vision).seen;
  return { w, E, her, sees, hits: () => herHits };
}

describe('THE PLINTH STALL: engaged, she senses him within 6 m without line of sight (not phased, not hidden)', () => {
  it('he stands still behind the second plinth 4.8 m from her: she answers (moves, strikes or casts) within 2 s and strikes or casts at him within about 6 s', { timeout: 120_000 }, () => {
    const { w, E, her, sees, hits } = rig(false);
    expect(sees, 'the plinth hides him (the traced stand-off)').toBe(false);
    expect(E.bossInfo().engaged).toBe(true);
    const from = { ...her.pos };
    const casts0 = Object.values(E.stats.casts).reduce((a, b) => a + b, 0);
    let movedAt = -1;
    let actedAt = -1;
    const t0 = w.sim.time;
    for (let i = 0; i < 60 * 8 && actedAt < 0; i++) {
      w.step(scriptedInput([], [], [], 0));
      if (movedAt < 0 && Math.hypot(her.pos.x - from.x, her.pos.z - from.z) > 0.5) movedAt = w.sim.time - t0;
      const casts = Object.values(E.stats.casts).reduce((a, b) => a + b, 0);
      if (hits() > 0 || casts > casts0 || E.debug().act === 'cutTell' || E.debug().act === 'rise' || E.debug().act === 'cast') actedAt = w.sim.time - t0;
    }
    console.log(`[sense] moved at ${movedAt.toFixed(2)} s, struck / cast at ${actedAt.toFixed(2)} s`);
    const answeredAt = Math.min(...[movedAt, actedAt].filter((t) => t >= 0));
    expect(answeredAt, 'she answers within 2 s').toBeLessThanOrEqual(2);
    expect(actedAt, 'she strikes or casts at him').toBeGreaterThanOrEqual(0);
    expect(actedAt).toBeLessThanOrEqual(6.5);
  });

  it('a PHASED player 3 m from her behind the plinth is not sensed: she does not know where he is', { timeout: 120_000 }, () => {
    const { w, E, her } = rig(true);
    // 3 m from her, the plinth between
    Object.assign(her.pos, { x: -27.4, z: 228.0 });
    Object.assign(w.player.pos, { x: -30.4, z: 226.8 });
    her.prevPlayerPos = { ...w.player.pos };
    expect(Math.hypot(her.pos.x - w.player.pos.x, her.pos.z - w.player.pos.z)).toBeLessThanOrEqual(3.6);
    for (let i = 0; i < 60 * 3; i++) {
      w.step(scriptedInput([], [], [], 0));
      expect(her.perceived, 'never perceived while phased').toBeNull();
    }
    expect(E.bossInfo().engaged).toBe(true);
  });
});
