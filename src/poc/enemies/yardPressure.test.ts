// Integration row: use the real camera and screen-edge warnings as well as signs on the bodies.
// This lives outside mechanics so the simulation never imports the renderer.
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene } from 'three';
import { cameraPasses, ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import type { Player } from '../../mechanics/player';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../../mechanics/shared/damage';
import { inPicture } from '../../mechanics/shared/perception';
import { chestOf } from '../../mechanics/shared/targeting';
import { InkVfx } from '../../render/vfx';
import { buildJourney } from '../../world';

const T = 600_000;
let built: Level;
beforeAll(() => { built = buildJourney(1); }, T);
afterEach(() => vi.unstubAllGlobals());

// Use the game's visibility callbacks, including the mark over a bow hidden behind stone.
// Only the canvas used to paint the atlas is stubbed (as in render/vfx/index.test.ts).
function warnings(sim: Sim, camera: PerspectiveCamera) {
  const paint = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  });
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint }) });
  const fx = new InkVfx();
  fx.attach(sim.events);
  fx.init(new Scene(), camera);
  fx.setPhysics(sim.physics);
  fx.offscreen.readButtons = () => 0;
  return fx;
}

// Standable spots only. The stable roof now sheds the player; yardRoof covers it.
const spots = [
  ['SW', -38.6, 80, 817.6], ['NE', 60.8, 80, 792.7], ['SE', 60.8, 80, 817.8],
  ['racks', 43.5, 80, 817.4], ['well', -24.4, 80, 804],
  ['NW-walk', -35.8, 82.5, 790.3], ['N-walk', -10, 82.5, 790.3], ['NE-walk', 60.8, 82.5, 790.3],
  ['sanmon-W', 23.4, 82.5, 790.3], ['sanmon-E', 34, 82.5, 790.3],
  ['SW-walk', -30.3, 82.5, 820.3], ['S-walk', 10, 82.5, 820.3], ['SE-walk', 55.3, 82.5, 820.3],
] as const;

for (const [spot, x, y, z] of spots) it(`yard pressure: ${spot}`, () => {
  const group = 501, spec = built.battles!.find(b => b.groupId === group)!;
  const enemies = built.spawns.enemies.filter(e => e.groupId === group).map(e => ({ ...e, pos: { ...e.pos } }));
  const level = { ...built, spawns: { ...built.spawns, enemies }, battles: [spec], barredGates: built.barredGates!.filter(g => g.id === 2) };
  const sim = new Sim(level, { activation: true });
  const spawn = (s: typeof enemies) => components.spawnSome(sim, level, s);
  const battles = new HeartBattles(level, null, { sim, spawn });
  const player = components.createPlayer(sim, level) as Player;
  spawn(enemies);
  const guards = sim.actors.filter(a => a.faction === 'enemy');
  expect(guards).toHaveLength(spec.yard!.blocks.reduce((n, b) => n + 1 + b.ranks.length, 0));
  const input = emptyInput(), ctx = () => sim.context(input, FIXED_DT);
  const shell = () => { sim.time += FIXED_DT; battles.step(ctx()); };
  player.teleport({ x: 27, y: 80, z: 803 }, ctx(), 0);
  shell();
  player.teleport({ x, y, z }, ctx(), 0);
  const cam = new ThirdPersonCamera(), view = new PerspectiveCamera(cam.fov, 16 / 9, .05, 600);
  cam.yaw = Math.atan2(11 - x, 805.25 - z); // look at the centre, not the first attacker
  const follow = () => {
    cam.follow(player.pos, FIXED_DT, sim.physics, { passes: cameraPasses });
    Object.assign(input, { cameraPos: { ...cam.position }, aimDir: cam.forward(), cameraYaw: cam.yaw,
      cameraPitch: cam.pitch, fovY: cam.fov * Math.PI / 180, aspect: 16 / 9 });
    view.position.copy(cam.position);
    view.lookAt(cam.target.x, cam.target.y, cam.target.z);
    view.updateMatrixWorld();
  };
  const fx = warnings(sim, view), hud = fx.offscreen;
  // The spread-out formation leaves a long approach to the far corners as well as the walks.
  const deadline = 24 / FIXED_DT, east = spot === 'sanmon-E';
  const face = guards.find(a => a.id === 3421)!;
  let tick = 0, drift = 0, heightError = 0, warning = Infinity, arrival = Infinity, contact = Infinity, answer = Infinity;
  let visitor = 0, attacker = 0, responder = 0;
  const signAt = new Map<number, number>();
  const seconds = (t: number) => (t * FIXED_DT).toFixed(3);
  const distance = (a: typeof guards[number]) => Math.hypot(a.pos.x - x, a.pos.z - z);
  sim.events.on('enemyTelegraph', e => {
    signAt.delete(e.enemyId); // an earlier throw by the same attacker cannot warn of his cut
    if (tick > deadline && !isFinite(answer) && e.kind === 'slash' && (e.enemyId === face.id || e.enemyId === 3419)) {
      answer = tick - deadline;
      responder = e.enemyId;
    }
  });
  // A distant throw can hurt him but cannot prove the walk is reachable. Measure both independently.
  player.receiveHit = hit => {
    if ((hit as MechanicsHitInfo).conditional) return { applied: false, killed: false, damage: 0, withheld: true };
    if (!isFinite(contact) && (signAt.get(hit.attackerId) ?? Infinity) < tick) {
      contact = tick;
      attacker = hit.attackerId;
    }
    return { applied: true, killed: false, damage: 0 };
  };
  follow();
  const red = guards.find(g => g.id === 3004)!;
  expect(deliverHit(ctx(), red, makeHit(player, red, { kind: 'shuriken', damage: 4, knockback: 0 })).applied).toBe(true);
  shell();
  for (tick = 1; tick <= deadline + (east ? 4 / FIXED_DT : 0); tick++) {
    if (tick === deadline + 1) cam.yaw = Math.atan2(face.pos.x - x, face.pos.z - z);
    follow();
    battles.prepare(ctx());
    sim.step(input, FIXED_DT);
    battles.step(ctx());
    if (!isFinite(contact)) {
      const p = player.view(), views = guards.map(g => g.view());
      fx.update(FIXED_DT, [p, ...views], sim.time, sim.projectiles.map(a => a.view()));
      hud.layout(1280, 720, view, p);
      // A visible attacker needs no edge mark. Match his own warning, not another in the frame.
      views.forEach((v, i) => {
        if (!v.telegraph || signAt.has(v.id)) return;
        const marked = hud['order'].some(t => t.id === v.id && t.kind === v.telegraph && t.alpha > 0);
        if (marked || (!v.signHidden && inPicture(ctx(), chestOf(guards[i])))) {
          signAt.set(v.id, tick);
          warning = Math.min(warning, tick);
        }
      });
    }
    if (!isFinite(arrival)) {
      const near = guards.find(a => !spec.lanes!.far.includes(a.id) && a.alive() && distance(a) <= 3
        && Math.abs(a.pos.y - y) < .5 && a.view().grounded);
      if (near) { arrival = tick; visitor = near.id; }
    }
    drift = Math.max(drift, Math.hypot(player.pos.x - x, player.pos.z - z));
    heightError = Math.max(heightError, Math.abs(player.pos.y - y));
    player.pos.x = x;
    player.pos.z = z;
    if (east ? isFinite(answer) : isFinite(arrival) && isFinite(contact)) break;
  }
  fx.dispose();
  console.log('yard pressure', spot, `sign=${seconds(warning)} warned hit=${seconds(contact)} (#${attacker}) blade within 3 m=${seconds(arrival)} (#${visitor})`);
  if (east) console.log('east: blade warning after turn', seconds(answer), responder);
  expect(drift).toBeLessThan(0.6);
  expect(heightError).toBeLessThan(0.1);
  expect(battles.list().find(b => b.groupId === group)?.state).toBe('fighting');
  expect.soft(warning, `${spot}: first warning`).toBeLessThanOrEqual(10 / FIXED_DT);
  expect.soft(contact, `${spot}: warned hit`).toBeLessThanOrEqual(deadline);
  expect.soft(arrival, `${spot}: blade on his level`).toBeLessThanOrEqual(deadline);
  if (east) expect(answer).toBeLessThanOrEqual(4 / FIXED_DT);
}, T);
