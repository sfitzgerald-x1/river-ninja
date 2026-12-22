import * as T from 'three';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, GameEvents, HudView, ProjectileView } from '../../core/contract';
import { InkCharacterRenderer } from '../../render/characters';
import { EventBus } from '../../core/events';
import { Loop } from '../../core/loop';
import { clamp, forwardFromYaw, v3, yawOf } from '../../core/math';
import { createStage } from '../../core/three';
import { InkVfx } from '../../render/vfx';
import { InkPost } from '../../render/ink';
import { InkHud } from '../../ui';
import type { ControlCue } from '../../ui/cues';
import { rehearsal, contactShadows } from './study';
import { RunStudy } from './run';

const runMode = new URLSearchParams(location.search).has('run');

const controls = new AbortController(), listeners = { signal: controls.signal };
const stage = createStage(document.body, controls.signal), { scene, camera, canvas } = stage;
const post = new InkPost();
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
const events = new EventBus<GameEvents>(), vfx = new InkVfx(), hud = new InkHud('river-ninja.sandbox.lessons.v1');
rehearsal(stage); vfx.attach(events); vfx.init(scene, camera); hud.attach(events);
const characters = new InkCharacterRenderer();
characters.init(scene);
// ?warm: the game's load-time GPU warm-up of the VFX's late draw states (the enemy and Shogun tip trails), as the game
// runs it — apply, one draw, restore — so a capture can check the trails look the same after it.
if (new URLSearchParams(location.search).has('warm')) {
  for (const v of vfx.warmVariants()) { v.apply(); stage.renderer.render(scene, camera); v.restore(); }
}
pocOverlay(runMode ? 'The ascent · run study' : 'Ink & shadow', runMode ? [
  '<b>1–4</b> Choose boss', '<b>Click</b> Attack · repeat for cleaver throw / Shogun cycle', '<b>B</b> Defeat boss',
  '<b>Q</b> Next boss phase', '<b>Click</b> Strike the bell', '<b>X / R</b> Berserk · Fire', '<b>F</b> Phase · hold WASD to teleport',
  '<b>C / K</b> Victory / defeat', '<b>R</b> Restart after result', '<b>Mouse</b> Orbit · zoom',
  '<a href="vfx.html">Return to combat studies</a>',
] : [
  '<a href="?run">Rehearse the four bosses</a>',
  '<b>Click</b> Swipe on gold · hold to spin', '<b>E</b> Throw shuriken',
  '<b>Right click / J</b> Heavy · after two lights / L: launcher',
  '<b>U / I / O</b> Thrust · back · wide', '<b>9 / 0</b> Fire line · ring',
  '<b>Shift</b> Dodge', '<b>V</b> Perfect dodge', '<b>X / R</b> Sprint slash · slide cut',
  '<b>Space twice</b> Click on fall to dive', '<b>G</b> Hit · Z deflect',
  '<b>Q</b> Lock on', '<b>K</b> Take damage',
  '<b>1–3</b> Awareness', '<b>T</b> Tell · repeat for pair · G light hit',
  '<b>C</b> Hide · click to finish', '<b>B</b> Shogun',
  '<b>W</b> Splash · S step', '<b>D</b> Wall contact',
  '<b>5</b> Phantom · repeat to cancel', '<b>6</b> Rear portal',
  '<b>7</b> Ink respawn', '<b>8</b> Heavy · −2 pips',
  '<b>A</b> Arrow · stick', '<b>A then Z</b> Cut arrow',
  '<b>Tab / P</b> Pause · Z lessons', '<b>Mouse</b> Orbit · zoom',
  '<b>4</b> Restore health', '<b>W</b> Show movement',
], 'right', controls.signal).classList.add('hidden');

// Weather study: the game drives snow and pollen from Backdrop.snow and the player's height; here sliders do.
{
  const panel = document.createElement('div'), query = new URLSearchParams(location.search);
  panel.style.cssText = 'position:fixed;left:14px;bottom:12px;z-index:20;display:grid;grid-template-columns:auto auto 34px;gap:2px 8px;'
    + 'align-items:center;font:italic 15px "Iowan Old Style",Georgia,serif;color:#151515;background:#faf6edd9;padding:5px 10px;border-radius:3px';
  for (const [name, key, set] of [['Snow', 'snow', (v: number) => vfx.setSnowIntensity(v)], ['Pollen', 'pollen', (v: number) => vfx.setPollenIntensity(v)]] as const) {
    const slider = document.createElement('input'), value = document.createElement('span');
    slider.type = 'range'; slider.min = '0'; slider.max = '1'; slider.step = '0.05'; slider.name = key;
    slider.value = query.get(key) ?? '0';
    const apply = () => { set(Number(slider.value)); value.textContent = Number(slider.value).toFixed(2); };
    slider.addEventListener('input', apply, listeners);
    // Keys stay with the study; the sliders only take the pointer.
    slider.addEventListener('keydown', e => e.preventDefault(), listeners);
    panel.append(name, slider, value); apply();
  }
  document.body.append(panel);
  controls.signal.addEventListener('abort', () => panel.remove());
}

function actor(id: number, x: number, z: number): CharacterView {
  return {
    id, kind: id === 1 ? 'player' : 'ninja', pos: v3(x, 0, z), vel: v3(), yaw: id === 1 ? Math.PI : 0,
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null,
    climbDir: null, height: 1.7, hp: 5, maxHp: 5, invulnerable: false, hitFlash: 0, awareness: 'unaware',
    hidden: false, aim: null, targetId: null,
  };
}
const player = actor(1, -0.54, 1.34), enemy = actor(2, 0.45, -0.72), guard = actor(3, 2.24, -2.95);
const cast = [player, enemy, guard], withoutPhantom = [player, guard];
const home = new T.Vector3().copy(enemy.pos), exit = new T.Vector3();
const vanishTime = 0.35, appearTime = 0.5, leapTime = 0.3;
let vanish = -1, appear = -1, drawing = false, parry = false;
const arrow = { id: 0, kind: 'arrow', owner: 'enemy', pos: new T.Vector3(), vel: new T.Vector3(), spin: 0, stuck: false as boolean } satisfies ProjectileView;
let flight = -1;
// Sandbox shaft: the current shared character renderer treats arrows as shuriken.
const shaft = new T.Group(), arrowAxis = new T.Vector3();
const gravity = 12, flightTime = 0.55;
const wood = new T.MeshBasicMaterial({ color: 0x161317 });
const fletching = new T.MeshBasicMaterial({ color: 0xb62114 });
const rod = new T.Mesh(new T.CylinderGeometry(0.014, 0.014, 0.84, 6), wood);
const head = new T.Mesh(new T.ConeGeometry(0.044, 0.145, 4), wood);
const feather = new T.Mesh(new T.CylinderGeometry(0.013, 0.052, 0.19, 4), fletching);
rod.position.y = -0.45; head.position.y = -0.07; feather.position.y = -0.77;
shaft.add(rod, head, feather); scene.add(shaft);
const windupDuration = 0.87, spawnDuration = 0.85;
let spawnTime = -1, heavyTime = -1;
function stopWindup(a: CharacterView) {
  if (a.anim !== 'windup' && a.anim !== 'bowDraw') return;
  if (a.anim === 'windup' && a.ninjaClass !== 'heavy') a.telegraph = undefined;
  a.telegraphCommitted = undefined;
  a.anim = 'idle'; a.animTime = a.animProgress = 0;
}
if (runMode) cast.splice(1, 1);
const shadows = contactShadows(scene, cast);
function faceOff() {
  const direction = new T.Vector3();
  player.yaw = yawOf(direction.subVectors(enemy.pos, player.pos));
  for (const foe of [enemy, guard]) foe.yaw = yawOf(direction.subVectors(player.pos, foe.pos));
}
faceOff();
const view: HudView = {
  hp: 5, maxHp: 5, shuriken: 5, shurikenMax: 5, charge: 0, boss: null,
  hidden: false, prompt: null, paused: false, dead: false, lockOn: null, player, affordances: [],
};
const study = runMode ? new RunStudy(player, guard, view, events) : null;
// Widen the view on phones rather than backing into the surrounding canopy.
if (study) stage.onResize((w, h) => {
  camera.zoom = Math.min(1, 1.04 * w / h);
  camera.updateProjectionMatrix();
});
const playerAlone = [player];
const aim = new T.Vector3(), lock = new T.Vector3(), focus = new T.Vector3();
const normal = new T.Vector3(0, 1, 0), across = v3(1, 0, 0);
const chest = (a: CharacterView) => v3(a.pos.x, a.pos.y + a.height * 0.55, a.pos.z);
const target = () => view.boss ? guard : enemy;
let yaw = 0.23, pitch = 0.235, distance = 5.45;
let time = 0, held = -1, swingTime = -1, lastThrow = 0, jump = -1, dodge = -1;
// swingTime drives the pose for every stroke; only ground-light releases build a combo.
let lightCount = 0, lightUntil = -1;
function breakChain() { lightCount = 0; lightUntil = windowAt = -1; }
let serial = 10, framing = 0, aerial = 0, walkingUntil = 0, sprintUntil = 0;
const visibleShots: ProjectileView[] = [];
const shots = Array.from({ length: 5 }, () => ({ id: 0, kind: 'shuriken' as const, owner: 'player' as const,
  pos: new T.Vector3(), vel: new T.Vector3(), life: 0, spin: 0, stuck: false }));
function launch() {
  if (view.shuriken <= 0) return;
  const s = shots[serial++ % shots.length]; s.id = serial; s.life = 0.78;
  s.pos.copy(chest(player));
  s.vel.copy(view.lockOn ?? focus).sub(s.pos).normalize().multiplyScalar(13);
  events.emit('throw', { ownerId: player.id, projectileId: s.id, pos: s.pos, vel: s.vel });
  view.shuriken--; lastThrow = time;
}
function teleport(behind: boolean) {
  if (vanish >= 0 || appear >= 0) {
    events.emit('teleportCancelled', { actorId: enemy.id, pos: enemy.pos, reason: 'interrupted' });
    vanish = appear = -1; enemy.telegraph = enemy.presence = undefined;
    enemy.pos.y = 0; enemy.anim = 'idle'; faceOff(); return;
  }
  stopWindup(enemy); enemy.ninjaClass = 'phantom';
  vanish = time;
  if (behind) {
    exit.copy(camera.position).addScaledVector(origin, 2.8 / Math.max(0.01, origin.length()));
    exit.x += Math.cos(yaw) * 1.5; exit.z -= Math.sin(yaw) * 1.5; exit.y = 0;
  } else exit.set(enemy.pos.x > 0 ? -3.48 : 1.73, 0, -1.61);
  events.emit('teleport', { actorId: enemy.id, phase: 'vanish', from: enemy.pos, to: exit, duration: vanishTime });
}
function phantomStep() {
  if (vanish >= 0) {
    enemy.presence = clamp(1 - (time - vanish) / vanishTime, 0, 1);
    enemy.anim = 'portal'; enemy.animProgress = 1 - enemy.presence;
    if (time - vanish < vanishTime + 0.5) return;
    vanish = -1; appear = time;
    events.emit('teleport', { actorId: enemy.id, phase: 'appear', from: enemy.pos, to: exit, duration: appearTime });
    Object.assign(enemy.pos, exit); faceOff();
    enemy.telegraph = 'slash';
    events.emit('enemyTelegraph', { enemyId: enemy.id, pos: exit, kind: enemy.telegraph, duration: appearTime + leapTime });
  }
  if (appear < 0) return;
  const t = clamp((time - appear - appearTime) / leapTime, 0, 1);
  enemy.presence = clamp((time - appear) / appearTime, 0, 1);
  enemy.anim = 'portal'; enemy.animProgress = enemy.presence;
  if (t > 0) {
    enemy.anim = 'leapStrike'; enemy.animProgress = t;
    enemy.pos.x = exit.x + (player.pos.x + 0.78 - exit.x) * t;
    enemy.pos.z = exit.z + (player.pos.z - 0.84 - exit.z) * t;
    enemy.pos.y = 2.8 * t * (1 - t);
    if (t === 1) { appear = -1; enemy.telegraph = undefined; faceOff(); }
  }
}
function drawBow() {
  if (view.boss || drawing || flight >= 0) return;
  drawing = true; parry = false; guard.ninjaClass = 'archer';
  guard.pos.x = 3.89; guard.pos.z = -1.87; faceOff();
  guard.anim = 'bowDraw'; guard.telegraph = 'throw'; guard.animTime = guard.animProgress = 0;
  events.emit('enemyTelegraph', { enemyId: guard.id, pos: chest(guard), kind: 'throw', duration: windupDuration });
}
function arrowStep(dt: number) {
  if (drawing && guard.anim !== 'bowDraw') {
    drawing = false; guard.telegraph = undefined;
    if (guard.hitFlash || view.boss) return;
    flight = time; arrow.id = ++serial; arrow.stuck = false;
    arrow.pos.copy(guard.pos); arrow.pos.y += 1.31;
    // Slow the shot for inspection, without changing the game's projectile tuning.
    arrow.vel.set(-2.1, parry ? 0.87 : 0, 2.05).sub(arrow.pos).multiplyScalar(1 / flightTime);
    arrow.vel.y += 0.5 * gravity * flightTime;
    events.emit('throw', { kind: 'arrow', projectileId: arrow.id, ownerId: guard.id, pos: arrow.pos, vel: arrow.vel });
  }
  if (flight < 0) return;
  if (arrow.stuck) { if (time - flight > 1.8) flight = -1; return; }
  if (time - flight < 0.22) { guard.anim = 'bowRelease'; guard.animProgress = (time - flight) / 0.22; }
  arrow.pos.addScaledVector(arrow.vel, dt);
  arrow.pos.y -= 0.5 * gravity * dt * dt;
  arrow.vel.y -= gravity * dt;
  shaft.quaternion.setFromUnitVectors(normal, arrowAxis.copy(arrow.vel).normalize());
  if (parry && time - flight >= 0.27) {
    events.emit('deflect', { attackerId: player.id, targetId: arrow.id, pos: arrow.pos }); flight = -1;
    if (held < 0) { player.anim = 'swipe'; player.animTime = 0; swingTime = time - 0.08; }
  } else if (arrow.pos.y <= 0) {
    arrow.pos.y = 0; arrow.stuck = true;
    events.emit('projectileImpact', { projectileId: arrow.id, pos: arrow.pos, normal, onEntity: false });
  }
}
function strike(a: CharacterView, heavy = false, killed = false, damage = 1) {
  const hurt = a === player; a.hitFlash = 1;
  if (killed || (a.kind === 'ninja' && (heavy || !a.telegraphCommitted))) stopWindup(a);
  events.emit('hit', { attackerId: hurt ? enemy.id : player.id, targetId: a.id, pos: chest(a), damage,
    kind: hurt ? 'enemySlash' : killed ? 'assassination' : 'swipe', dir: hurt ? v3(-1, 0.31, 0.38) : v3(1, 0.36, -0.24), killed, heavy });
  if (a === guard && view.boss) view.boss.hp = view.boss.hp > 1 ? view.boss.hp - 1 : view.boss.maxHp;
}
function takeHit(amount: number) {
  view.hp = player.hp = Math.max(0, view.hp - amount);
  strike(player, amount === 2, !view.hp, amount);
  events.emit('playerDamaged', { hp: view.hp, maxHp: view.maxHp, amount });
  if (!view.hp) { view.dead = true; cancelAttack(); events.emit('playerDied', { pos: player.pos }); }
}
function entrance(reason: 'start' | 'respawn') {
  spawnTime = time; player.presence = 0;
  events.emit('playerSpawn', { reason, pos: player.pos, yaw: player.yaw, duration: spawnDuration });
}
function heavyStrike() {
  if (vanish >= 0 || appear >= 0 || heavyTime >= 0) return;
  enemy.ninjaClass = 'heavy'; enemy.height = 2; enemy.anim = 'windup';
  enemy.telegraph = 'slash'; enemy.animProgress = enemy.animTime = 0;
  heavyTime = time;
  events.emit('enemyTelegraph', { enemyId: enemy.id, pos: chest(enemy), duration: windupDuration, kind: enemy.telegraph });
}
function cancelAttack() {
  breakChain(); held = -1; player.charge = view.charge = 0;
  if (player.anim === 'chargeWindup') player.anim = 'idle';
}
// Scripted opportunities only; the game uses the combat motor's timings and geometry.
const windowLength = 0.15, diveTime = 0.36, diveRadius = 2.12;
let windowAt = -1, boosted = false, takeoff = 0, diveAt = -1, recoveryUntil = -1;
const diveFrom = new T.Vector3(), diveTo = new T.Vector3();
const canDive = () => boosted && jump >= 0 && time - jump >= 0.61 && player.pos.y >= 2.5;
function startDive() {
  cancelAttack(); jump = dodge = windowAt = -1; diveAt = time;
  diveFrom.copy(player.pos); diveTo.copy(player.pos).setY(0);
  if (view.lockOn) diveTo.lerp(view.lockOn, 0.64).setY(0);
  events.emit('dropStart', { ownerId: player.id, from: diveFrom, to: diveTo, duration: diveTime, radius: diveRadius });
}
function diveStep() {
  const t = clamp((time - diveAt) / diveTime, 0, 1);
  player.anim = 'dropAttack'; player.animTime = time - diveAt; player.animProgress = t;
  Object.assign(player.pos, aim.lerpVectors(diveFrom, diveTo, t * (0.36 + 0.64 * t)));
  if (t < 1) return;
  const foe = target(), hit = diveTo.distanceTo(foe.pos) <= diveRadius;
  if (hit) strike(foe, true);
  events.emit('dropImpact', { ownerId: player.id, pos: player.pos, radius: diveRadius, height: diveFrom.y, hit });
  player.grounded = true; player.anim = 'dropLand'; player.animTime = player.animProgress = 0;
  recoveryUntil = time + (hit ? 0.25 : 0.55); diveAt = -1;
}
function release() {
  if (held < 0 || view.paused || view.dead) return;
  const ownerId = player.id;
  if (player.anim === 'chargeWindup') {
    events.emit('chargeRelease', { pos: player.pos, ownerId, radius: 2.28 + 0.94 * player.charge, charge: player.charge });
    windowAt = -1; player.anim = 'chargeSpin';
  } else {
    const air = jump >= 0;
    const combo = !air && time < lightUntil ? lightCount : 0;
    lightCount = air ? 0 : (combo + 1) % 3;
    lightUntil = lightCount ? time + 0.64 : -1;
    player.yaw = yawOf(new T.Vector3().subVectors(target().pos, player.pos));
    const dir = forwardFromYaw(player.yaw);
    const lean = air ? -0.92 : combo === 1 ? -0.44 : 0.56;
    const planeNormal = new T.Vector3(-dir.z * lean, air ? 0.39 : 1, dir.x * lean).normalize();
    events.emit('swipe', { ownerId, pos: chest(player), dir, planeNormal, radius: 2.14,
      arc: air ? 3.92 : 2.98, comboIndex: combo, air, timed: windowAt >= 0 && held >= windowAt && held < windowAt + windowLength });
    windowAt = air || combo === 2 ? -1 : time + 0.23;
    player.anim = air ? 'airSwipe' : 'swipe'; player.comboIndex = combo;
  }
  held = -1; swingTime = time; player.charge = view.charge = 0; player.animTime = player.animProgress = 0;
}
type Style = NonNullable<GameEvents['swipe']['style']>;
const strokes = {
  heavy: ['heavyAttack', 2.7, 90, 80], launcher: ['launcher', 2.5, 100, 85],
  thrust: ['lunge', 3.2, 0, 0], back: ['backSlash', 2.2, 160, 18], wide: ['wideSlash', 2.4, 220, 9],
} as const;
let bladeAt = -1, cut: Style = 'heavy';
function bladeStudy(style: Style) {
  const [anim, radius, arc, tilt] = strokes[style];
  reset(); cut = style; bladeAt = swingTime = time;
  player.pos.x = -1.45; player.pos.z = 0.5;
  enemy.pos.x = 0.65; enemy.pos.z = -0.4; faceOff();
  enemy.awareness = 'alert';
  if (style === 'heavy') { enemy.ninjaClass = 'heavy'; enemy.height = 2; }
  player.anim = anim; player.animTime = player.animProgress = 0;
  const dir = forwardFromYaw(player.yaw);
  const planeNormal = normal.clone().applyAxisAngle(dir, tilt * Math.PI / 180);
  events.emit('swipe', { ownerId: player.id, pos: chest(player), dir, planeNormal, radius,
    arc: arc * Math.PI / 180, comboIndex: style === 'launcher' ? 2 : 0, air: false, style });
}
function bladeStep(dt: number) {
  const t = time - bladeAt, dir = forwardFromYaw(player.yaw);
  const impact = cut === 'heavy' ? 0.145 : 0.083;
  if (cut === 'back') {
    const hop = clamp((t - impact) / 0.2, 0, 1);
    player.pos.x = -1.45 - dir.x * hop; player.pos.z = 0.5 - dir.z * hop;
  }
  if (cut === 'launcher' && t >= impact) {
    const u = clamp((t - impact) / 0.6, 0, 1);
    enemy.grounded = u === 1; enemy.pos.y = 6.8 * u * (1 - u);
    enemy.anim = enemy.grounded ? 'getUp' : 'launched'; enemy.animProgress = u;
  }
  const juggle = cut === 'launcher' && t >= 0.4 && t - dt < 0.4;
  if (juggle || (t >= impact && t - dt < impact && (cut === 'heavy' || cut === 'launcher'))) {
    events.emit('hit', { attackerId: player.id, targetId: enemy.id, pos: chest(enemy), dir,
      killed: false, heavy: !juggle, kind: juggle ? 'swipe' : cut === 'heavy' ? 'heavy' : 'launcher', damage: 10 });
    enemy.hitFlash = 0.64;
  }
  if (t > 0.96) bladeAt = -1;
}
let specialAt = -1, lowCut = false;
const heading = new T.Vector3(1, 0, -0.46).normalize();
function footwork(dt: number) {
  const t = time - specialAt, contact = lowCut ? 0.07 : 0.13;
  const travel = lowCut ? 0.68 : 2.18;
  const step = clamp(t / (lowCut ? 0.09 : 0.19), 0, 1) * travel;
  player.pos.x = -1.8 + step * heading.x; player.pos.z = 0.62 + step * heading.z;
  player.anim = t >= 0.63 ? 'idle' : lowCut ? 'slideAttack' : 'sprintAttack';
  player.animProgress = clamp(t / 0.63, 0, 1); player.animTime = t;
  const dist = travel + 1.51 + (lowCut ? 0 : 1.58 * clamp((t - contact) / 0.26, 0, 1));
  enemy.pos.x = -1.8 + dist * heading.x; enemy.pos.z = 0.62 + dist * heading.z;
  enemy.yaw = player.yaw + Math.PI;
  if (t >= contact && t - dt < contact) {
    enemy.hitFlash = 1;
    events.emit('hit', { attackerId: player.id, targetId: enemy.id, damage: 1, kind: lowCut ? 'legSweep' : 'sprintSlash',
      pos: v3(enemy.pos.x, lowCut ? 0.35 : 0.94, enemy.pos.z), dir: heading, heavy: false, killed: false });
  }
  if (lowCut && t >= contact) enemy.anim = t < 0.77 ? 'knockdown' : t < 1.05 ? 'getUp' : 'idle';
  if (t >= 1.15) specialAt = -1;
}
function reset() {
  view.dead = false; view.paused = false; view.hp = player.hp = view.maxHp;
  bladeAt = specialAt = vanish = appear = flight = spawnTime = heavyTime = -1; drawing = false;
  enemy.grounded = true;
  player.presence = undefined; enemy.height = 1.7;
  enemy.presence = enemy.telegraph = guard.telegraph = guard.ninjaClass = enemy.ninjaClass = undefined;
  Object.assign(enemy.pos, home); guard.pos.x = 2.24; guard.pos.z = -2.95;
  view.shuriken = view.shurikenMax; view.boss = null; view.lockOn = null;
  guard.kind = 'ninja'; guard.height = 1.7;
  for (const a of cast) { stopWindup(a); a.awareness = 'unaware'; a.hitFlash = 0; }
  cancelAttack(); aerial = framing = player.comboIndex = 0; yaw = 0.23; pitch = 0.235; distance = 5.45;
  walkingUntil = sprintUntil = 0;
  diveAt = recoveryUntil = windowAt = jump = dodge = swingTime = -1; boosted = false;
  player.pos.x = -0.54; player.pos.y = 0; player.pos.z = 1.34; player.grounded = true;
  faceOff(); player.anim = 'idle'; player.hidden = view.hidden = false; view.prompt = null;
  for (const s of shots) s.life = 0;
  events.emit('playerRespawn', { pos: player.pos });
}
function toggleBoss() {
  stopWindup(guard); guard.ninjaClass = guard.telegraph = undefined; drawing = false;
  if (view.boss) {
    events.emit('bossDefeated', { enemyId: guard.id, fortId: 1 });
    guard.kind = 'ninja'; guard.height = 1.7; view.boss = null;
  } else {
    guard.kind = 'shogun'; guard.height = 2.9;
    view.boss = { name: 'Shogun of the Silent Ford', hp: 14, maxHp: 17 };
    events.emit('bossEngaged', { enemyId: guard.id, fortId: 1, name: view.boss.name });
  }
}
function action(code: string) {
  if (study) return study.key(code, yaw);
  if (code === 'KeyH' || code === 'Backquote') return;
  if (code === 'Digit4' || code === 'Digit7' || view.dead) {
    const respawn = view.dead || code === 'Digit7';
    reset(); if (respawn) entrance('respawn'); return;
  }
  if (code === 'Tab' || code === 'KeyP') {
    view.paused = !view.paused;
    if (view.paused) cancelAttack();
    return;
  }
  if (view.paused || diveAt >= 0 || time < recoveryUntil) return;
  if (heavyTime >= 0 && code !== 'Mouse2' && code !== 'KeyJ') return;
  if (code === 'KeyX' || code === 'KeyR') {
    reset(); specialAt = time; lowCut = code === 'KeyR'; player.yaw = yawOf(heading); footwork(0);
    events.emit('swipe', { ownerId: player.id, pos: v3(player.pos.x, lowCut ? 0.45 : 0.85, player.pos.z),
      dir: heading, planeNormal: normal, radius: lowCut ? 2.4 : 2.6, arc: Math.PI * (lowCut ? 200 : 100) / 180, comboIndex: 0, air: false });
    return;
  }
  if (specialAt >= 0) return;
  const a = target(), id = player.id, pos = player.pos;
  switch (code) {
    case 'Mouse2': {
      const launch = lightCount === 2 && time < lightUntil;
      breakChain(); bladeStudy(launch ? 'launcher' : 'heavy'); break;
    }
    case 'KeyJ': bladeStudy('heavy'); break;
    case 'KeyL': bladeStudy('launcher'); break;
    case 'KeyU': bladeStudy('thrust'); break;
    case 'KeyI': bladeStudy('back'); break;
    case 'KeyO': bladeStudy('wide'); break;
    case 'Digit9': case 'Digit0': {
      reset(); pitch = 0.6; distance = 6.25;
      const tell: GameEvents['groundTell'] = code === 'Digit9'
        ? { ownerId: guard.id, kind: 'fireLine', a: v3(-2.7, 0, 0.9), b: v3(2.7, 0, -1.55), halfWidth: 0.86, duration: 1.2, startTime: time }
        : { ownerId: guard.id, kind: 'fireRing', a: v3(0, 0, -0.37), radius: 3.2, halfWidth: 0.52, duration: 1.6, startTime: time };
      events.emit('groundTell', tell); break;
    }
    case 'Mouse0':
      if (view.prompt) {
        events.emit('assassinate', { attackerId: id, targetId: enemy.id, pos: chest(enemy), yaw: player.yaw });
        strike(enemy, true, true); view.prompt = null;
      } else if (canDive()) startDive();
      else if (held < 0) held = time;
      break;
    case 'KeyE': breakChain(); launch(); break;
    case 'Digit5': case 'Digit6': teleport(code === 'Digit6'); break;
    case 'Digit8': heavyStrike(); break;
    case 'KeyA': drawBow(); break;
    case 'KeyW': walkingUntil = time + 0.8; events.emit('splash', { pos, size: 1.3 }); break;
    case 'KeyS': events.emit('footstep', { id, pos, run: true, surface: 'earth' }); break;
    case 'KeyD': events.emit('wallContact', { id, pos: chest(player), normal: across }); break;
    case 'KeyZ':
      if (drawing || (flight >= 0 && !arrow.stuck)) parry = true;
      else events.emit('deflect', { targetId: a.id, attackerId: id, pos: chest(a) });
      break;
    case 'KeyV':
    case 'ShiftLeft':
      events.emit('dodge', { id, pos, dir: across, air: jump >= 0 });
      if (code === 'KeyV') events.emit('perfectDodge', { id, pos });
      else sprintUntil = time + 1.4;
      breakChain(); dodge = time; break;
    case 'Space':
      if (jump >= 0 && boosted) break;
      boosted = jump >= 0; takeoff = player.pos.y; windowAt = -1;
      events.emit('jump', { id, pos, kind: jump < 0 ? 'ground' : 'double' });
      breakChain(); jump = time; player.grounded = false; break;
    case 'KeyG': strike(a, a.telegraph !== 'slash'); break;
    case 'KeyK': takeHit(1); break;
    case 'KeyC':
      player.hidden = view.hidden = !view.hidden;
      view.prompt = view.hidden ? 'Assassinate' : null; break;
    case 'KeyQ':
      view.lockOn = view.lockOn ? null : lock.copy(chest(a));
      events.emit('lockOn', { targetId: view.lockOn ? a.id : null }); break;
    case 'Digit1': case 'Digit2': case 'Digit3':
      a.awareness = code === 'Digit1' ? 'suspicious' : code === 'Digit2' ? 'alert' : 'unaware';
      events.emit('awareness', { enemyId: a.id, pos: a.pos, level: a.awareness }); break;
    case 'KeyT': {
      if (vanish >= 0 || appear >= 0) break;
      const foe = !view.boss && a.anim === 'windup' ? guard : a;
      if (foe === guard && (drawing || flight >= 0)) break;
      foe.ninjaClass = undefined; foe.telegraph = view.boss ? 'slam' : 'slash';
      foe.anim = 'windup'; foe.animTime = foe.animProgress = 0; foe.telegraphCommitted = false;
      events.emit('enemyTelegraph', { enemyId: foe.id, pos: chest(foe), duration: windupDuration, kind: foe.telegraph }); break;
    }
    case 'KeyB': toggleBoss(); if (view.lockOn) lock.copy(chest(target())); break;
  }
}
window.addEventListener('keydown', e => {
  if (e.code === 'Tab') e.preventDefault();
  if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) action(e.code);
}, listeners);
window.addEventListener('keyup', e => study?.up(e.code), listeners);
window.addEventListener('blur', () => { cancelAttack(); study?.releaseDirections(); }, listeners);
canvas.addEventListener('contextmenu', e => e.preventDefault(), listeners);
let lockFailedAt = -Infinity;
const lockDenied = () => { lockFailedAt = performance.now(); };
document.addEventListener('pointerlockerror', lockDenied, listeners);
canvas.addEventListener('mousedown', e => {
  if (study && view.run?.state !== 'running') { study.key('KeyR'); return; }
  if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
    try { canvas.requestPointerLock()?.catch(lockDenied); }
    catch { lockDenied(); }
    // Mirror game input: capture first, but keep clicks playable during denials.
    if (performance.now() - lockFailedAt > 1500) return;
  }
  if (e.button <= 2) action(e.button === 2 ? 'Mouse2' : e.button === 1 ? 'KeyQ' : 'Mouse0');
}, listeners);
window.addEventListener('mouseup', e => { if (!e.button) release(); }, listeners);
document.addEventListener('pointerlockchange', cancelAttack, listeners);
document.addEventListener('mousemove', e => {
  if (document.pointerLockElement === canvas && !view.paused) {
    yaw -= e.movementX * 0.005; pitch = clamp(pitch + e.movementY * 0.004, -0.06, 1.28);
  }
}, listeners);
canvas.addEventListener('wheel', e => { distance = clamp(distance + e.deltaY * 0.01, 3.65, 6.25); }, listeners);

function step(dt: number) {
  if (view.paused || view.dead || view.run?.state === 'won') return;
  time += dt;
  if (study) { visibleShots.length = 0; study.step(dt, visibleShots); return; }
  for (const a of cast) {
    a.hitFlash = Math.max(0, a.hitFlash - dt * 7); a.animTime += dt;
    if (a.anim === 'windup' || a.anim === 'bowDraw') {
      if (a.animTime >= windupDuration) stopWindup(a);
      else {
        a.animProgress = a.animTime / windupDuration;
        a.telegraphCommitted = a.kind === 'ninja' && !a.ninjaClass && a.telegraph === 'slash' && a.animProgress >= 0.25;
      }
    } else if (a !== player) a.anim = a.hitFlash > 0 ? 'hurt' : 'idle';
  }
  if (specialAt >= 0) { footwork(dt); return; }
  if (bladeAt >= 0) bladeStep(dt);
  if (spawnTime >= 0) {
    player.presence = clamp((time - spawnTime) / spawnDuration, 0, 1);
    if (player.presence === 1) spawnTime = -1;
  }
  if (heavyTime >= 0) {
    const u = (time - heavyTime - windupDuration) / 0.42;
    if (u >= 0) {
      if (enemy.telegraph) { enemy.telegraph = undefined; takeHit(2); }
      enemy.anim = 'attack'; enemy.animProgress = u; enemy.animTime = 0.42 * u;
      if (u >= 1) { heavyTime = -1; enemy.anim = 'idle'; enemy.height = 1.7; enemy.ninjaClass = undefined; }
    }
  }
  phantomStep(); arrowStep(dt);
  if (jump >= 0) {
    const t = clamp((time - jump) / (boosted ? 1.3 : 0.74), 0, 1);
    player.pos.y = (1 - t) * (takeoff + (boosted ? 17.8 : 6.56) * t);
    if (t === 1) {
      player.grounded = true;
      events.emit('land', { id: 1, pos: player.pos, impact: 12.8 });
      events.emit('shake', { trauma: 0.34 }); jump = -1;
    }
  }
  if (dodge >= 0) {
    const t = clamp((time - dodge) / 0.62, 0, 1);
    player.pos.x = -0.54 + 2.28 * Math.sin(Math.PI * t);
    if (t === 1) dodge = -1;
  }
  if (windowAt >= 0 && time >= windowAt && time - dt < windowAt) {
    events.emit('swipeWindow', { ownerId: player.id, duration: windowLength });
  }
  if (diveAt >= 0) diveStep();
  else if (time < recoveryUntil) player.animProgress = player.animTime / (player.animTime + recoveryUntil - time);
  else if (held >= 0 && time - held > 0.23) {
    if (player.anim !== 'chargeWindup') { breakChain(); events.emit('chargeStart', { ownerId: 1, pos: player.pos }); }
    player.anim = 'chargeWindup';
    player.charge = view.charge = clamp((time - held - 0.23) / 0.71, 0, 1);
    player.animProgress = player.charge;
  } else {
    const duration = player.anim === 'chargeSpin' ? 0.48 : 0.3;
    player.animProgress = clamp((time - swingTime) / duration, 0, 1);
    if (player.animProgress === 1) {
      player.anim = dodge >= 0 ? 'dodge' : jump >= 0 ? (time - jump < (boosted ? 0.61 : 0.37) ? 'jump' : 'fall') : player.hidden ? 'crouch' : time < sprintUntil ? 'sprint' : time < walkingUntil ? 'run' : 'idle';
      player.animProgress = dodge >= 0 ? (time - dodge) / 0.62 : 0;
    }
  }
  if (view.shuriken < view.shurikenMax && time - lastThrow > 1.3) { view.shuriken++; lastThrow = time; }
  for (const s of shots) {
    if (s.life <= 0) continue;
    s.pos.addScaledVector(s.vel, dt); s.life -= dt; s.spin += dt * 27;
    const a = s.pos.distanceToSquared(enemy.pos) < s.pos.distanceToSquared(guard.pos) ? enemy : guard;
    const hit = Math.hypot(a.pos.x - s.pos.x, a.pos.z - s.pos.z) < 0.46 && s.pos.y <= a.height;
    if (s.pos.y <= 0 || hit || s.life <= 0) {
      events.emit('projectileImpact', { projectileId: s.id, pos: s.pos, normal, onEntity: hit });
      if (hit) strike(a);
      s.life = 0;
    }
  }
}
const origin = new T.Vector3();
// A sightline from the player's torso to the requested orbit. Lift the camera only
// across the arc occluded by a guard, with a shoulder of clearance on either side.
function clearOrbit(radius: number) {
  const x = aim.x + Math.sin(yaw) * radius * Math.cos(pitch) - player.pos.x;
  const z = aim.z + Math.cos(yaw) * radius * Math.cos(pitch) - player.pos.z;
  const len = Math.max(0.001, Math.hypot(x, z));
  let elevation = Math.max(pitch, 0.01 + 0.89 * aerial);
  for (let i = 1; i < cast.length; i++) {
    const foe = cast[i], dx = foe.pos.x - player.pos.x, dz = foe.pos.z - player.pos.z;
    if (foe.presence === 0) continue;
    const along = (x * dx + z * dz) / len;
    if (along < 0 || along > len + 1.6) continue;
    const clearance = foe.height * 0.48;
    const weight = clamp((clearance + 0.95 - Math.abs(x * dz - z * dx) / len) / 0.95, 0, 1);
    const high = Math.atan2(foe.height + 0.18, Math.max(0.3, along - clearance));
    elevation = Math.max(elevation, pitch + (high - pitch) * weight);
  }
  origin.setFromSphericalCoords(radius, Math.PI / 2 - elevation, yaw);
}
function render(alpha: number, dt: number) {
  const delta = view.paused || view.dead || view.run?.state === 'won' ? 0 : dt;
  // Rehearse learning with mock opportunities; sandbox progress never retires game lessons.
  view.mouseLocked = document.pointerLockElement === canvas;
  // Local union also supports the two labels while the core contract rolls out.
  const cues: ControlCue[] = view.affordances!; cues.length = 0;
  if (!study && spawnTime < 0 && diveAt < 0 && time >= recoveryUntil) {
    if (player.grounded) cues.push('move', 'jump', 'sprint', 'sneak');
    if (view.prompt) cues.push('assassinate');
    if (canDive()) cues.push('dropAttack');
    if (target().awareness === 'alert' || view.boss || view.lockOn) {
      cues.push('attack', 'charge');
      if (!view.lockOn) cues.push('lockOn');
      if (view.shuriken) cues.push('throw');
    }
    if (target().ninjaClass === 'heavy') cues.push('heavy');
    else if (!view.boss && enemy.awareness === 'alert' && enemy.grounded && player.grounded) cues.push('launcher');
    if (target().anim === 'windup') cues.push('dodge');
    if (flight >= 0 && !arrow.stuck) cues.push('cutArrow');
  }
  hud.update(delta, view);
  document.body.classList.toggle('interlude', view.paused || view.dead || view.run?.state === 'won');
  // Follow the player's shoulder; orbit freely without changing the event planes.
  // Ease back during windup to keep the whole shock front in frame at steep angles.
  // Rise above the trees on a boosted jump; hold both feet and landing ring in frame.
  const overhead = (boosted && jump >= 0) || diveAt >= 0 || time < recoveryUntil;
  aerial += (Number(overhead) - aerial) * (1 - Math.exp(-delta * 6));
  const wide = player.anim === 'chargeSpin' ? 1 : Math.max(aerial, player.charge);
  framing += (wide - framing) * (1 - Math.exp(-delta * 10));
  const radius = distance + framing * 1.24 + aerial * 1.5 + (study ? 1.05 : 0);
  aim.copy(player.pos); aim.x += 0.58 * (1 - framing); aim.y = 1.04 + player.pos.y * 0.56 - 0.32 * framing;
  aim.z -= 0.89 * (1 - framing);
  if (study) aim.set(0, 1.16, -1.56);
  clearOrbit(radius);
  camera.position.copy(aim).add(origin).add(vfx.shakeOffset()); camera.lookAt(aim);
  focus.copy(aim).addScaledVector(origin, -1.1 / radius);
  const visible = study && !guard.presence ? playerAlone : enemy.presence === 0 ? withoutPhantom : cast;
  characters.sync(visible, delta, time); shadows();
  if (!study) visibleShots.length = 0;
  for (const s of shots) if (s.life > 0) visibleShots.push(s);
  if (!study) characters.syncProjectiles(visibleShots, delta, time);
  shaft.visible = flight >= 0;
  if (shaft.visible) { shaft.position.copy(arrow.pos); visibleShots.push(arrow); }
  vfx.update(delta, cast, time, visibleShots, study?.zones);
  post.render(stage.renderer, scene, camera, time);
  const c = stage.beginOverlay();
  vfx.drawScreen(c, stage.width, stage.height, time, stage.project);
  hud.draw(c, stage.width, stage.height, time, stage.project);
}
const loop = new Loop({ step, render });
// Let the rig finish loading before the first brush stroke.
void Promise.resolve(characters.ready).catch(() => undefined).then(() => {
  if (controls.signal.aborted) return;
  if (study) study.enter(0); else entrance('start');
  loop.start();
});
if (import.meta.hot) import.meta.hot.dispose(() => {
  loop.stop(); controls.abort(); hud.dispose(); events.clear();
  vfx.dispose(); characters.dispose?.(); post.dispose();
  scene.traverse(node => {
    if (node instanceof T.DirectionalLight) node.shadow.dispose();
    if (node instanceof T.InstancedMesh) node.dispose();
    if (node instanceof T.Mesh) {
      node.geometry.dispose();
      if (Array.isArray(node.material)) node.material.forEach(m => m.dispose());
      else node.material.dispose();
    }
  });
  stage.renderer.dispose();
});
