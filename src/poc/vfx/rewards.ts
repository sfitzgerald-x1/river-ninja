// Abilities v2 and the kill rewards, for captures: pages/vfx.html?rewards=<mode>&after=<seconds>
//  HUD: streak (tier 2, just after a tier-up, a ×1.5 kill) · heal (a finisher's pip brushed in) · spill (the dials ticked)
//       · hearts4 (the 4-pip start, 7 / 10 kills) · hearts5 (the 10th kill: the 5th pip blooms in, with its line)
//       · hearts6 (6 pips, 41 / 60) · hearts7 (all seven, the counter gone; a boss bar up beside them)
//       · charge (Fire held at level 2) · finish (the Finish prompt) · end (the victory screen with the best streak)
//       · board1 (a first clear: one entry, New best) · boardmid (placing 4th of 8) · boardout (a full board, unplaced)
//  World: burst1 / burst3 (a plain and a level-3 Fire burst in the open) · wall (level 3 with a wall 2 m east)
//         · returned (a safety return: wedged at 3 m off, put back on safe ground — the short ink swipe, ink where he stood)
//         · siphon (a kill's ink drawn into the player)
// Sets <body data-done> once the frame `after` seconds past the events is on screen.
import * as T from 'three';
import type { AbilityView, CharacterView, GameEvents, HudView, RunResult } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { v3 } from '../../core/math';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { HeartTracker } from '../../game/hearts';
import { PLAYER } from '../../mechanics/shared/tuning';

const q = new URLSearchParams(location.search);
const mode = q.get('rewards') ?? 'streak', after = Number(q.get('after') ?? 0.15);
const stage = createStage();
const { scene, camera, renderer } = stage;
scene.background = new T.Color('#efe9dc');
scene.add(new T.HemisphereLight('#ffffff', '#b9b0a0', 2.2));
const ground = new T.Mesh(new T.PlaneGeometry(80, 80), new T.MeshLambertMaterial({ color: '#d9d1c1' }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
const wall = new T.Mesh(new T.BoxGeometry(0.4, 2.4, 6), new T.MeshLambertMaterial({ color: '#7d6f62' }));
wall.position.set(2.2, 1.2, -10); wall.visible = mode === 'wall'; scene.add(wall);

const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), hud = new InkHud('rewards.fixture'), chars = new InkCharacterRenderer();
vfx.attach(bus); vfx.init(scene, camera); hud.attach(bus); chars.init(scene);
const view = (id: number, kind: CharacterView['kind'], x: number, z: number, yaw: number): CharacterView => ({
  id, kind, pos: v3(x, 0, z), vel: v3(0, 0, 0), yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
  grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5, invulnerable: false, hitFlash: 0,
  awareness: 'alert', hidden: false, aim: null, targetId: null,
} as CharacterView);
const player = view(1, 'player', 0, -6, Math.PI);
const views = [player];
const world = mode.startsWith('burst') || mode === 'wall' || mode === 'siphon' || mode === 'returned';
if (world) { camera.position.set(0, 7.5, -1); camera.lookAt(0, 0, -10); }
else { camera.position.set(0, 2.5, 2); camera.lookAt(0, 1, -6); }
camera.updateMatrixWorld();

const abilities: AbilityView[] = [
  { id: 'berserk', unlocked: true, cooldown: 14, cooldownMax: 30 },
  { id: 'fire', unlocked: true, cooldown: 2.4, cooldownMax: 6, charges: 2, chargesMax: 3 },
  { id: 'phase', unlocked: true, cooldown: 1.5, cooldownMax: 4, charges: 0.5, chargesMax: 1 },
];
const hv: HudView = { hp: 4, maxHp: 5, shuriken: 4, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null,
  paused: false, dead: false, lockOn: null, abilities, mouseLocked: true,
  run: { state: 'running', time: 128, kills: 14, bosses: 1 }, streak: { count: 0, tier: 0, best: 0 } };

let time = 0;
const step = (dt: number) => {
  time += dt; chars.sync(views, dt, time); vfx.update(dt, views, time); hud.update(dt, hv);
};

(async () => {
  await chars.ready;
  for (let i = 0; i < 20; i++) step(1 / 60);
  const at = v3(0, 0.3, -10);
  if (mode === 'streak') {
    bus.emit('streak', { count: 5, tier: 1 }); hv.streak = { count: 5, tier: 1, best: 5 }; step(1);
    bus.emit('playerKill', { targetId: 9, weight: 1.5, tier: 2, streak: 6, how: 'hit' });
    bus.emit('streak', { count: 6, tier: 2 }); hv.streak = { count: 6, tier: 2, best: 6 };
  } else if (mode.startsWith('hearts')) {
    // The game's own rule says it all (HeartTracker with PLAYER.hearts): no threshold is written here.
    const n = Number(mode.slice(6)) || 4, rule = PLAYER.hearts, tracker = new HeartTracker(rule), last = rule.kills[n - rule.start - 1] ?? 0;
    const kills = n === 4 ? Math.round(rule.kills[0] * 0.7) : n === 5 ? last : n === 6 ? last + 16 : last + 4;
    if (n === 5) {
      bus.emit('maxHealthUp', tracker.sync(kills - 1)); hv.maxHp = 4; hv.hp = 4; step(0.3);
      bus.emit('playerKill', { targetId: 40, weight: 1, tier: 0, streak: 1, how: 'hit' });
      bus.emit('maxHealthUp', tracker.onKills(kills)!); hv.maxHp = 5; hv.hp = 5;
    } else {
      bus.emit('maxHealthUp', tracker.sync(kills)); hv.maxHp = n; hv.hp = n === 4 ? 4 : n - 1;
    }
    if (hv.run) hv.run.kills = kills;
    if (n === 7) hv.boss = { name: 'The Dragon Empress', hp: 70, maxHp: 120, id: 'dragonEmpress' } as HudView['boss'];
  } else if (mode === 'heal') {
    hv.hp = 3; step(0.2); bus.emit('heal', { amount: 1, source: 'finisher' }); hv.hp = 4;
  } else if (mode === 'spill') {
    bus.emit('inkSpill', { pos: at, tier: 2, fire: 1.5, phase: 0.5, berserk: 3 });
  } else if (mode === 'charge') {
    hv.fireCharge = { level: 2, progress: 0.55, holding: true }; abilities[1].charges = 3; abilities[1].cooldown = 0;
    hv.affordances = ['fireCharge'];
  } else if (mode === 'finish') {
    hv.affordances = ['attack', 'finish'];
  } else if (mode.startsWith('board')) {
    // The local leaderboard on the victory screen (the game's RunView.leaderboard / rank / result).
    const day = Date.UTC(2026, 11, 20, 12), at = (d: number) => day - d * 86_400_000;
    const entry = (time: number, kills: number, deaths: number, d: number): RunResult =>
      ({ time, kills, deaths, bosses: 4, completed: true, at: at(d) });
    const others = [entry(1302.4, 58, 0, 6), entry(1344.9, 52, 1, 9), entry(1391.0, 61, 0, 2), entry(1455.7, 47, 2, 12),
      entry(1502.3, 66, 1, 4), entry(1567.8, 39, 3, 15), entry(1611.2, 55, 0, 20), entry(1689.5, 44, 4, 22),
      entry(1744.0, 50, 2, 25), entry(1802.6, 49, 5, 30)];
    const mine = mode === 'board1' ? entry(1385.42, 61, 0, 0) : mode === 'boardmid' ? entry(1420.18, 57, 1, 0) : entry(1950.73, 63, 3, 0);
    let board: RunResult[], rank: number | null;
    if (mode === 'board1') { board = [mine]; rank = 1; }
    else if (mode === 'boardmid') { board = [...others.slice(0, 3), mine, ...others.slice(3, 7)]; rank = 4; }
    else { board = others; rank = null; }
    hv.run = { state: 'won', time: mine.time, kills: mine.kills, bosses: 4, deaths: mine.deaths, rank, result: mine, leaderboard: board };
    hv.streak = { count: 0, tier: 0, best: 9 };
  } else if (mode === 'end') {
    hv.run = { state: 'won', time: 1385.42, kills: 61, bosses: 4, rank: null, deaths: 0,
      result: { time: 1385.42, kills: 61, bosses: 4, completed: true, at: 0, deaths: 0 } };
    hv.streak = { count: 0, tier: 0, best: 14 };
  } else if (mode === 'returned') {
    player.pos = v3(3.5, 0, -11); step(0.3); // wedged where he was
    player.pos = v3(0, 0, -8);
    bus.emit('playerReturned', { pos: v3(0, 0, -8), reason: 'unstuck' });
  } else if (mode === 'siphon') {
    views.push(view(5, 'ninja', 3.5, -11, 0));
    bus.emit('inkSpill', { pos: v3(3.5, 0, -11), tier: 2, fire: 1.5, phase: 0.5, berserk: 3 });
  } else {
    const level = mode === 'burst1' ? 1 : 3, radius = level === 3 ? 5 : 3.5;
    const reach = Array.from({ length: 96 }, (_, i) => { const a = i * 3.75; return mode === 'wall' && (a <= 32 || a >= 328) ? 1.9 : radius; });
    bus.emit('throw', { ownerId: 1, projectileId: 77, pos: v3(0, 1, -6.5), vel: v3(0, 0, -20), kind: 'fireBolt' });
    bus.emit('projectileImpact', { projectileId: 77, pos: at, normal: v3(0, 1, 0), onEntity: false,
      ...(mode === 'burst1' ? {} : { level, radius, reach }) });
  }
  const frames = Math.max(1, Math.round(after * 60));
  for (let i = 0; i < frames; i++) step(1 / 60);
  renderer.render(scene, camera);
  const c = stage.beginOverlay();
  vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  hud.draw(c, stage.width, stage.height, time, stage.project);
  document.body.dataset.done = '1';
})();
