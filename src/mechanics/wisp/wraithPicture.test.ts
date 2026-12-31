import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { flatLevel } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { inPicture } from '../shared/perception';
import { WISP } from './wisp';
import { createWraith, WraithActor } from './wraith';

function makeSim(opts: { inActs: boolean; isMain: boolean; spawnId: number; post: Vec3; patrol?: Vec3[] }) {
  const ground = [box3(-30, -2, -30, 30, 10, 30)];
  const L = flatLevel();
  L.spawns.player = { x: 0, y: 0, z: 0 };
  const sp: EnemySpawn = { id: opts.spawnId, kind: 'ninja', class: 'wisp', pos: opts.post, yaw: 0, groupId: opts.inActs ? 700 : 4010, ground, patrol: opts.patrol ?? [] };
  L.spawns.enemies = [sp];
  if (opts.inActs) {
    L.battles = [{
      groupId: 700,
      ground,
      gap: 0.4,
      pressing: { max: 2, within: 6 },
      acts: [{ ground, company: [opts.spawnId], mains: opts.isMain ? [opts.spawnId] : [9999] }],
    }];
  }
  const sim = new Sim(L);
  const player = components.createPlayer(sim, L);
  const battles = opts.inActs ? new Battles(L) : null;
  const wraith = createWraith(sp, L) as WraithActor;
  sim.add(wraith);
  const camInput = (yaw = 0) => {
    const inp = emptyInput();
    inp.cameraYaw = yaw;
    inp.cameraPos = { x: -Math.sin(yaw) * 4, y: 2.2, z: -Math.cos(yaw) * 4 };
    inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    inp.fovY = Math.PI / 3;
    inp.aspect = 16 / 9;
    return inp;
  };
  const step = (yaw = 0) => {
    (player as { heal?: (n: number) => void }).heal?.(99);
    const ctx = sim.step(camInput(yaw), FIXED_DT);
    battles?.step(ctx);
    return ctx;
  };
  return { sim, player, wraith, step };
}

describe('Winter main wraiths stay in player picture (Step 4)', () => {
  it('1. main wraith (#3365) with camera fixed away drifts back into picture within ~3.5 s, warns in picture, never warns outside, no edge flicker', () => {
    const { sim, wraith, step } = makeSim({ inActs: true, isMain: true, spawnId: 3365, post: { x: 0, y: 0, z: 8.5 } });
    // Rise in front of camera (yaw=0)
    step(0);
    wraith.notice(step(0), { x: 0, y: 0, z: 0 }, 'sight');
    for (let i = 0; i < Math.round(1.4 / FIXED_DT); i++) step(0);
    expect(wraith.view().presence ?? 1, 'wraith finished rising').toBe(1);

    // Fix camera 110 deg away (east-southeast) so wraith is out of picture; it must steer back in within ~3.5 s and warn ONLY in picture
    const fixedYaw = (110 * Math.PI) / 180;
    const tTurn = sim.time;
    let firstInPic = -1, firstWarn = -1, outOfPicWarns = 0, transitions = 0, wasIn = false;
    let lastCtx = step(fixedYaw);
    sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId !== 3365) return;
      if (firstWarn < 0) firstWarn = sim.time;
      if (!inPicture(lastCtx, { x: wraith.pos.x, y: wraith.pos.y + WISP.chest, z: wraith.pos.z })) outOfPicWarns++;
    });
    for (let i = 0; i < Math.round(8.0 / FIXED_DT); i++) {
      lastCtx = step(fixedYaw);
      const nowIn = inPicture(lastCtx, { x: wraith.pos.x, y: wraith.pos.y + WISP.chest, z: wraith.pos.z });
      if (nowIn && firstInPic < 0) firstInPic = sim.time;
      if (nowIn !== wasIn) transitions++;
      wasIn = nowIn;
    }
    console.log(`[STEP4-MAIN] backInPic=+${(firstInPic-tTurn).toFixed(2)}s firstWarn=+${(firstWarn-tTurn).toFixed(2)}s outOfPicWarns=${outOfPicWarns} transitions=${transitions}`);
    expect(firstInPic, 'returned to picture').toBeGreaterThan(tTurn);
    expect(firstInPic - tTurn, 'back in picture within 4.0 s from 110 deg away').toBeLessThanOrEqual(4.0);
    expect(firstWarn, 'warned after returning to picture').toBeGreaterThan(firstInPic);
    expect(outOfPicWarns, 'never opened a warning while out of picture').toBe(0);
    expect(transitions, 'no edge flickering').toBeLessThanOrEqual(3);
  });

  it('2. lake ghost (not in acts[].mains) keeps its fixed orbit', () => {
    // Lake ghost #3313: id is odd -> orbitDir = +1 (decreases theta); place at theta = -110 deg (camera yaw=0) so fixed orbit goes AWAY from picture
    const ghost = makeSim({ inActs: true, isMain: false, spawnId: 3313, post: { x: 0, y: 0, z: 8.5 } });
    ghost.step(0);
    ghost.wraith.notice(ghost.step(0), { x: 0, y: 0, z: 0 }, 'sight');
    for (let i = 0; i < Math.round(1.4 / FIXED_DT); i++) ghost.step(0);
    // Flip camera to -110 deg so fixed orbitDir=+1 drifts away from camera center (unlike main wraith which reverses)
    const dirBefore = (ghost.wraith as unknown as { orbitDir: number }).orbitDir;
    for (let i = 0; i < Math.round(2.5 / FIXED_DT); i++) ghost.step((-110 * Math.PI) / 180);
    expect((ghost.wraith as unknown as { orbitDir: number }).orbitDir, 'lake ghost orbitDir unchanged').toBe(dirBefore);
  });

  it('mausoleum #4010 comes back into view and warns after a fresh half second', () => {
    const { sim, wraith, step } = makeSim({ inActs: false, isMain: false, spawnId: 4010, post: { x: 0, y: 0, z: 8.5 } });
    step();
    const yaw = -110 * Math.PI / 180;
    let first = Infinity, streak = 0;
    const warnings: number[] = [];
    sim.events.on('enemyTelegraph', e => { if (e.enemyId === 4010) warnings.push(streak); });
    for (let i = 0; i < 60 * 60; i++) {
      const ctx = step(yaw);
      streak = inPicture(ctx, { ...wraith.pos, y: wraith.pos.y + WISP.chest }) ? streak + 1 : 0;
      if (streak) first = Math.min(first, sim.time);
    }
    console.log(`[mausoleum] back=${first.toFixed(2)}s warnings/min=${warnings.length} prior visible ticks=${warnings}`);
    expect(first).toBeLessThanOrEqual(4);
    expect(warnings.length).toBeGreaterThan(0);
    expect(Math.min(...warnings)).toBeGreaterThanOrEqual(29); // warning tick itself is the 30th
  });

  it('3. Lever 2: main wraith prefers 12 m grave over 8.5 m grave in picture; lake ghost keeps 8.5 m', () => {
    const g85: Vec3 = { x: 0, y: 0, z: 8.5 };
    const g12: Vec3 = { x: 0, y: 0, z: 12.0 };
    const mainW = makeSim({ inActs: true, isMain: true, spawnId: 3365, post: g85, patrol: [g12] });
    mainW.step(0);
    mainW.wraith.notice(mainW.step(0), { x: 0, y: 0, z: 0 }, 'sight');
    let ctxM = mainW.step(0);
    for (let i = 0; i < 10; i++) ctxM = mainW.step(0);
    expect(Math.hypot(mainW.wraith.pos.x - g12.x, mainW.wraith.pos.z - g12.z), 'main wraith picked 12 m grave').toBeLessThan(0.5);
    expect(inPicture(ctxM, { x: mainW.wraith.pos.x, y: mainW.wraith.pos.y + WISP.chest, z: mainW.wraith.pos.z }), '12 m rise is in picture').toBe(true);

    const ghostW = makeSim({ inActs: true, isMain: false, spawnId: 3313, post: g85, patrol: [g12] });
    ghostW.step(0);
    ghostW.wraith.notice(ghostW.step(0), { x: 0, y: 0, z: 0 }, 'sight');
    for (let i = 0; i < 10; i++) ghostW.step(0);
    expect(Math.hypot(ghostW.wraith.pos.x - g85.x, ghostW.wraith.pos.z - g85.z), 'lake ghost still picked 8.5 m grave').toBeLessThan(0.5);
  });
});
