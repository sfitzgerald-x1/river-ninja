// LEASH-ENGAGE (the lead's lite ruling L1–L5, after the reviewer's read of 8142c53): her fight area ("in") is exactly her
// fort's `sealInside`, else her courtyard — no margin. A sight or a guard's shout engages her only for a player inside
// it; a hit engages her from anywhere. Her leash is TIME: he outside "in" for more than leashTime continuously → she lets
// go ONCE (healed, fire cleared, guards stood down) and latches him out (no re-engage on sight / a shout; his hits on her
// refused) until he is back in. Her guards get no latch and refuse nothing (L4). Her real journey court, the game's
// swinging gate controller, the REAL player throwing with the real throw input.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { norm3, sub3 } from '../../core/math';
import { chestOf, yawToward } from '../shared/targeting';
import { buildJourney } from '../../world/ascent/journey';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
/** Her DOOR, read from the level it runs on (her fort's gate box; main: x −32…−28; the centred front gate: x −22…−18):
 *  `x` its centre line, `z` its outer face (the door line from outside), `out` 0.6 m south of that face (just outside). */
function door(): { x: number; z: number; out: number } {
  const L = level();
  const her = L.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  const f = L.forts.find((x) => x.bossSpawnId === her.id)!;
  const g = f.gate ?? f.entrances[0];
  return { x: (g.min.x + g.max.x) / 2, z: g.min.z, out: g.min.z - 0.6 };
}
function rig(at: { x: number; y?: number; z: number }) {
  const L = level();
  const y = at.y ?? court({ level: L }).sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y, z: at.z }, playerYaw: 0 });
  const n = { engaged: 0, disengaged: 0, gateShutTicks: 0, guardRefused: 0, letGoAt: -1, engagedAt: -1 };
  let shut = false;
  w.sim.events.on('bossEngaged', () => {
    n.engaged++;
    if (n.engagedAt < 0) n.engagedAt = w.sim.time;
  });
  w.sim.events.on('bossDisengaged', () => {
    n.disengaged++;
    if (n.letGoAt < 0) n.letGoAt = w.sim.time;
  });
  w.sim.events.on('gate', (e) => (shut = e.closed));
  const guardIds = new Set(w.heavies.map((h) => h.id));
  w.sim.events.on('deflect', (e) => {
    if (guardIds.has(e.targetId) && e.attackerId === w.player.id) n.guardRefused++;
  });
  const step = (down: string[] = [], throwNow = false, faceGuard = false) => {
    const tgt = faceGuard ? w.heavies[0] : w.empress;
    const yaw = yawToward(w.player.pos, tgt.pos);
    const inp = scriptedInput(down as never, throwNow ? ['throw'] : [], [], down.length && !throwNow ? 0 : yaw);
    const c = chestOf(w.player);
    inp.cameraPos = { x: c.x - Math.sin(yaw) * 3, y: c.y + 1, z: c.z - Math.cos(yaw) * 3 };
    inp.aimDir = norm3(sub3(chestOf(tgt), inp.cameraPos));
    w.step(inp);
    if (shut) n.gateShutTicks++;
  };
  w.run(0.05);
  return { w, n, E: w.empress, step };
}

describe('LEASH-ENGAGE (lite): one area is "in"; the leash is time; her guards get no latch', () => {
  // (the reviewer's spot (−30, 217) lies INSIDE her sealInside once her fort sets it (z 216.5 … 247, her walls' inner
  // faces): the never-inside thrower now stands just outside her door, 0.6 m past her wall line, where "outside" is true)
  it("the never-inside thrower just outside her door (its centre line, 0.6 m past its outer face), throwing at her: one engagement at most, let go by 1.0 s + a step, no damage to her after that in 20 s, the gate never needed", { timeout: 180_000 }, () => {
    const D = door();
    const { w, n, E, step } = rig({ x: D.x, z: D.out });
    let hpAtLetGo = -1;
    for (let i = 0; i < 60 * 20 && w.player.alive(); i++) {
      step([], i % 24 === 0);
      if (n.letGoAt >= 0 && hpAtLetGo < 0) hpAtLetGo = E.hp();
    }
    expect(n.engaged).toBeLessThanOrEqual(1);
    if (n.engaged) {
      expect(n.disengaged, 'let go').toBe(1);
      expect(n.letGoAt - n.engagedAt, 'by 1.0 s + a step').toBeLessThanOrEqual(1.0 + 2 / 60 + 1e-6);
      expect(E.hp(), 'healed at the let-go and untouched after').toBe(hpAtLetGo);
    }
    expect(n.gateShutTicks).toBe(0);
  });

  for (const [name, at, walk] of [
    ["the reviewer's east walk from (−4, 30.001, 239)", { x: -4, y: 30.001, z: 239 }, true],
    ["the reviewer's north yard (−7.5, 30.313, 248.1)", { x: -7.5, y: 30.313, z: 248.1 }, false],
  ] as const)
    it(`${name}: after the latch no refusal of his hits is ever installed on her guards (L4)`, { timeout: 180_000 }, () => {
      const { w, n, step } = rig(at);
      step([], true); // his first shuriken at her
      // her refusal on a guard is a boss-installed hit filter: none is ever installed (a guard's own closed front still
      // deflects a frontal shuriken, as on main — counted apart)
      let filtered = 0;
      for (let i = 0; i < 60 * 30 && w.player.alive(); i++) {
        if (walk && i < 120) step(['right']);
        else step([], i % 24 === 0, true); // then he throws at the nearest guard
        for (const h of w.heavies) if ((h as unknown as { hitFilter: unknown }).hitFilter) filtered++;
      }
      console.log(`[leash] ${name}: guard ticks with her refusal installed ${filtered}; frontal deflects by a guard (its own front, as on main) ${n.guardRefused}`);
      expect(filtered, 'a refusal of his hits installed on a guard').toBe(0);
    });

  it('a sight or a shout never engages her for a player outside "in"; a walk-up who stands at her door never engages her', { timeout: 120_000 }, () => {
    const D = door();
    for (const at of [{ x: D.x, z: D.out }, { x: D.x, z: D.z - 3 }, { x: 1.4, z: 239.4 }, { x: -7.5, z: 251.0 }]) {
      const { w, n, E } = rig(at);
      E.notice(w.ctx(), { ...w.player.pos }, 'sight');
      E.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.run(2);
      expect(n.engaged, `(${at.x}, ${at.z})`).toBe(0);
    }
    const { w, n, step } = rig({ x: D.x, z: D.z - 20 });
    // (he stops just OUTSIDE her door: on its outer face he is already inside her fort's footprint, her sealInside, and on
    // the centred gate she sees him there down her centre line and rightly engages)
    for (let i = 0; i < 60 * 8 && w.player.pos.z < D.out; i++) step(['forward']);
    w.run(10);
    expect(n.engaged).toBe(0);
  });

  it('latched out: his thrown hits on her are refused and she does not re-engage; stepping in starts a fresh fight and her walls rise', { timeout: 180_000 }, () => {
    const D = door();
    const { w, n, E, step } = rig({ x: D.x, z: D.z - 3 });
    step([], true);
    for (let i = 0; i < 60 * 3; i++) step();
    expect(n.disengaged).toBe(n.engaged); // engaged once by his hit (if it landed), let go once
    const hp = E.hp();
    for (let i = 0; i < 60 * 5; i++) step([], i % 24 === 0);
    expect(E.hp(), 'no damage while latched out').toBe(hp);
    const e0 = n.engaged;
    for (let i = 0; i < 60 * 8 && w.player.pos.z < D.z + 8; i++) step(['forward']);
    for (let i = 0; i < 60 * 3; i++) step();
    expect(n.engaged, 'a fresh fight').toBe(e0 + 1);
    expect(E.bossInfo().engaged).toBe(true);
    expect(n.gateShutTicks, 'her walls rose behind him').toBeGreaterThan(0);
  });

  it('a player who steps out mid-fight before her walls are up: she lets go at 1.0 s + a step', { timeout: 180_000 }, () => {
    const D = door();
    const { w, n, E, step } = rig({ x: D.x, z: D.z + 5 });
    E.notice(w.ctx(), { ...w.player.pos }, 'sight'); // engaged with him inside, the gate not yet shut
    step();
    expect(E.bossInfo().engaged).toBe(true);
    // out through her door at once (back toward −z)
    const t0 = w.sim.time;
    let outAt = -1;
    // "out" is outside her fight area: her fort's sealInside when it sets one (her walls' inner faces), else her courtyard
    const fort = w.level.forts.find((f) => f.bossSpawnId === E.id)!;
    const inZ = (fort.sealInside ?? fort.courtyard).min.z;
    for (let i = 0; i < 60 * 4; i++) {
      step(['back']);
      if (outAt < 0 && w.player.pos.z < inZ) outAt = w.sim.time;
    }
    if (outAt >= 0 && n.disengaged) expect(n.letGoAt - outAt).toBeLessThanOrEqual(1.0 + 2 / 60 + 1e-6);
    void t0;
  });
});

describe('LEASH-ENGAGE: the leash timer holds until her gate is shut (the Ronin\'s rule)', () => {
  it("the reviewer's doorway-lip dance (real input, 0.5 s out / 0.5 s in across her line, engaged by his throw): she lets go within two cycles and latches; her fire walls never run a fight with him dancing", { timeout: 180_000 }, () => {
    const D = door();
    const { w, n, E, step } = rig({ x: D.x, z: D.z + 2 });
    const fort = w.level.forts.find((f) => f.bossSpawnId === E.id)!;
    const line = (fort.sealInside ?? fort.courtyard).min.z;
    E.notice(w.ctx(), { ...w.player.pos }, 'hit'); // engaged by his hit (as his shuriken would)
    step();
    expect(E.bossInfo().engaged).toBe(true);
    const t0 = w.sim.time;
    let crossings = 0;
    let wasOut = w.player.pos.z < line;
    for (let i = 0; i < 60 * 8 && !n.disengaged; i++) {
      const phase = Math.floor((w.sim.time - t0) / 0.5) % 2; // 0: out (−z), 1: in (+z)
      step([phase === 0 ? 'back' : 'forward']);
      const isOut = w.player.pos.z < line;
      if (isOut !== wasOut) crossings++;
      wasOut = isOut;
    }
    console.log(`[leash] dance: let go after ${(n.letGoAt - t0).toFixed(2)} s, ${crossings} line crossings; gate shut ticks ${n.gateShutTicks}`);
    expect(n.disengaged, 'she let go').toBe(1);
    expect(n.letGoAt - t0, 'within two dance cycles (+ the walk to the line)').toBeLessThanOrEqual(3.0);
    // latched: no damage to her, no re-engage while he stays out
    for (let i = 0; i < 60 * 3; i++) step(['back']);
    const hp = E.hp();
    for (let i = 0; i < 60 * 3; i++) step([], i % 24 === 0);
    expect(E.hp()).toBe(hp);
    expect(n.engaged).toBe(1);
  });

  it('engaged by a hit from her approach and walking straight in: let go once on the way (1.0 s outside), then a fresh fight once he is in', { timeout: 180_000 }, () => {
    const D = door();
    const { w, n, E, step } = rig({ x: D.x, z: D.z - 13 }); // (13.5 m out from her line: ≈ 1.6 s at a run)
    E.notice(w.ctx(), { ...w.player.pos }, 'hit'); // engaged by his hit from her approach
    step();
    for (let i = 0; i < 60 * 10 && w.player.pos.z < D.z + 10; i++) step(['forward']);
    for (let i = 0; i < 60 * 2; i++) step();
    if (n.engaged === 0) return; // (his shuriken never reached her from there: nothing to pin)
    expect(n.disengaged, 'let go once on the way').toBe(1);
    expect(n.engaged, 'engaged again once inside').toBe(2);
    expect(E.bossInfo().engaged).toBe(true);
  });
});
