// Integration row: use the real camera and screen-edge warnings as well as signs on the bodies.
// This lives outside mechanics so the simulation never imports the renderer.
import { beforeAll, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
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
import { BladeCover } from '../../render/vfx/bladeCover';
import { OffscreenTells } from '../../render/vfx/offscreen';
import { buildJourney } from '../../world';

const T = 600_000;
let built: Level;
beforeAll(() => { built = buildJourney(1); }, T);

// Standable spots only. The stable roof now sheds the player; yardRoof covers it.
const spots = [
  ['SW', -38.6, 80, 817.6], ['NE', 60.8, 80, 792.7], ['SE', 60.8, 80, 817.8],
  ['racks', 43.5, 80, 817.4], ['well', -24.4, 80, 804],
  ['NW-walk', -35.8, 82.5, 790.3], ['N-walk', -10, 82.5, 790.3], ['NE-walk', 60.8, 82.5, 790.3],
  ['sanmon-W', 23.4, 82.5, 790.3], ['sanmon-E', 34, 82.5, 790.3],
  ['SW-walk', -30.3, 82.5, 820.3], ['S-walk', 10, 82.5, 820.3], ['SE-walk', 55.3, 82.5, 820.3],
  ['dais-NW', 3.6, 81, 802.6], ['dais', 8.5, 81, 805],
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
  expect(guards).toHaveLength(36);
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
  const hud = new OffscreenTells(), cover = new BladeCover();
  hud.readButtons = () => 0;
  hud.attach(sim.events);
  hud.bladeCovered = (id, eye, p, sign) => {
    const a = guards.find(g => g.id === id);
    return a ? cover.covered(sim.physics, eye, a.view(), p, sign) : sign;
  };
  // Reaching the walks (including the sanmon) can take 100 m by the stairs.
  // The low dais, like the rest of the floor, has no such detour.
  const raised = spot.endsWith('-walk') || spot.startsWith('sanmon-');
  const warnSec = raised ? 10 : 4, bladeSec = raised ? 24 : 12;
  let tick = 0, drift = 0, heightError = 0, warning = Infinity, blade = Infinity;
  let firstHit = '', firstSign = '', bladeId = 0;
  const east = spot === 'sanmon-E', edgeAt = new Map<number, number>();
  const seconds = (t: number) => (t * FIXED_DT).toFixed(3);
  const distance = (a: typeof guards[number]) => Math.hypot(a.pos.x - x, a.pos.z - z);
  const sources: string[] = [];
  sim.events.on('enemyTelegraph', e => {
    if (!isFinite(warning)) sources.push(`${e.enemyId}:${e.kind}@${seconds(tick)}`);
  });
  let firstNear = '', firstClear = '';
  // A leap can miss and a star can cover for a stranded blade. Count only actual sword contacts.
  player.receiveHit = hit => {
    if ((hit as MechanicsHitInfo).conditional) return { applied: false, killed: false, damage: 0, withheld: true };
    if (!firstHit) firstHit = `${hit.attackerId}:${hit.kind}@${seconds(tick)}`;
    if (hit.kind === 'enemySlash' && !isFinite(blade)) { blade = tick; bladeId = hit.attackerId; }
    return { applied: true, killed: false, damage: 0 };
  };
  follow();
  const red = guards.find(g => g.id === 3004)!;
  expect(deliverHit(ctx(), red, makeHit(player, red, { kind: 'shuriken', damage: 4, knockback: 0 })).applied).toBe(true);
  shell();
  for (tick = 1; tick <= bladeSec / FIXED_DT && !(isFinite(warning) && isFinite(blade)); tick++) {
    follow();
    battles.prepare(ctx());
    sim.step(input, FIXED_DT);
    battles.step(ctx());
    if (!isFinite(warning) || east) {
      const p = player.view(), views = guards.map(g => g.view());
      hud.update(FIXED_DT, [p, ...views], sim.projectiles.map(a => a.view()));
      hud.layout(1280, 720, view, p);
      // Match the edge sign to the actual attacker, not another warning in the same frame.
      if (east) for (const tell of hud['order']) {
        if (!tell.over && !edgeAt.has(tell.id)) edgeAt.set(tell.id, tick);
      }
      // Distinguish arriving within the pressing radius from having a clear, level approach.
      if (spot === 'SW-walk' && !firstClear) for (const a of guards) {
        const d = distance(a);
        if (d > 6) continue;
        const near = `${a.id}@${seconds(tick)} d=${d.toFixed(2)} dy=${(a.pos.y - y).toFixed(2)}`;
        firstNear ||= near;
        if (Math.abs(a.pos.y - y) < 0.5 && sim.physics.lineOfSight(chestOf(a), chestOf(player))) {
          firstClear = near;
          break;
        }
      }
      const sign = views.find((v, i) => v.telegraph && inPicture(ctx(), chestOf(guards[i])));
      if (!isFinite(warning) && (hud.shown || sign)) {
        warning = tick;
        firstSign = sign ? `${sign.id}:${sign.telegraph}` : 'HUD';
      }
    }
    drift = Math.max(drift, Math.hypot(player.pos.x - x, player.pos.z - z));
    heightError = Math.max(heightError, Math.abs(player.pos.y - y));
    player.pos.x = x;
    player.pos.z = z;
  }
  console.log('yard pressure', spot, `warning=${seconds(warning)} (${firstSign}) hit=${firstHit || 'none'} blade=${seconds(blade)} (#${bladeId})`);
  if (east) {
    console.log('east edge marks', [...edgeAt].map(([id, t]) => `${id}@${seconds(t)}`).join(' '));
    expect(edgeAt.get(bladeId) ?? Infinity, 'east: edge warning before blade contact').toBeLessThan(blade);
  }
  if (spot === 'SW-walk') console.log('SW approach', firstNear, firstClear, 'tells', sources.join(' '));
  if (!isFinite(blade)) console.log(spot, 'below the walk (id, distance, height)', guards
    .filter(a => a.pos.y < y - 0.5).sort((a, b) => distance(a) - distance(b))
    .map(a => `${a.id}:${distance(a).toFixed(1)}m@${a.pos.y.toFixed(1)}`).join(' '));
  expect(drift).toBeLessThan(0.6);
  expect(heightError).toBeLessThan(0.1);
  expect(battles.list().find(b => b.groupId === group)?.state).toBe('fighting');
  expect.soft(warning, `${spot}: first warning`).toBeLessThanOrEqual(warnSec / FIXED_DT);
  expect(blade, `${spot}: first blade contact`).toBeLessThanOrEqual(bladeSec / FIXED_DT);
}, T);
