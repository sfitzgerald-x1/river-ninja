import { Camera } from '../../core/camera';
import { createCanvas, pocOverlay, screenSpace } from '../../core/canvas';
import type { CharacterView, GameEvents, HudView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { Loop } from '../../core/loop';
import { clamp, norm, type Vec2 } from '../../core/math';
import { InkVfx } from '../../render/vfx';
import { InkHud, shuriken } from '../../ui';
import { dummy, paintStudy, reflection } from './study';

const canvas = createCanvas(), c = canvas.ctx;
const cam = new Camera();
const events = new EventBus<GameEvents>();
const vfx = new InkVfx(), hud = new InkHud();
vfx.attach(events); hud.attach(events);
pocOverlay('Ink & shadow', [
  '<b>J</b> Swipe · hold to spin', '<b>K</b> Throw at cursor',
  '<b>Shift</b> Dodge', '<b>V</b> Perfect dodge',
  '<b>Space</b> Jump · J in air', '<b>F</b> Step · W splash',
  '<b>X</b> Hit · Z deflect', '<b>D</b> Take damage',
  '<b>1–3</b> Awareness', '<b>T</b> Telegraph',
  '<b>C</b> Hide · Q finish', '<b>B</b> Shogun',
  '<b>P</b> Pause · R reset', '<b>L</b> Wall contact',
]);

function actor(id: number, x: number): CharacterView {
  return {
    id, kind: id ? 'ninja' : 'player', pos: { x, y: 0 }, vel: { x: 0, y: 0 }, facing: id ? -1 : 1,
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallSide: 0,
    height: 46, hp: 5, maxHp: 5, invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null,
  };
}
const player = actor(0, -56), enemy = actor(1, 46), guard = actor(2, 168);
const cast = [player, enemy, guard];
const view: HudView = {
  hp: 5, maxHp: 5, shuriken: 5, shurikenMax: 5, charge: 0, boss: null,
  hidden: false, prompt: null, paused: false, dead: false,
};
const center = (a: CharacterView) => ({ x: a.pos.x, y: a.pos.y - a.height * 0.5 });
let paper: HTMLCanvasElement;
canvas.onResize((w, h) => {
  cam.resize(w, h);
  cam.zoomMul = Math.min(2.24, w / h * 1.43);
  cam.pos.y = -0.136 * h / cam.zoom;
  paper = paintStudy(w + 40, h + 40, h * 0.636 + 20);
});

let time = 0, held = -1, swingTime = -1, lastThrow = 0, combo = 0, jump = -1, dodge = -1;
let cursor: Vec2 | null = null;
canvas.canvas.addEventListener('pointermove', e => { cursor = { x: e.clientX, y: e.clientY }; });
let serial = 0;
const shots: { id: number; pos: Vec2; vel: Vec2; life: number }[] = [];
function launch() {
  if (view.shuriken <= 0) return;
  const pos = center(player);
  const target = cursor ? cam.screenToWorld(cursor) : center(enemy);
  const dir = norm({ x: target.x - pos.x, y: target.y - pos.y });
  const vel = { x: 715 * (dir.x || (dir.y ? 0 : 1)), y: dir.y * 715 };
  const id = ++serial;
  shots.push({ id, pos, vel, life: 0.65 });
  events.emit('throw', { ownerId: player.id, projectileId: id, pos, vel });
  view.shuriken--; lastThrow = time;
}

function strike(a: CharacterView, heavy = false, killed = false) {
  const hurt = a === player;
  a.hitFlash = 1;
  events.emit('hit', { attackerId: hurt ? enemy.id : player.id, targetId: a.id, pos: center(a), damage: 1,
    kind: hurt ? 'enemySlash' : killed ? 'assassination' : 'swipe', dir: { x: hurt ? -1 : 1, y: -0.3 }, killed, heavy });
  if (a === guard && view.boss) view.boss.hp = view.boss.hp > 1 ? view.boss.hp - 1 : view.boss.maxHp;
}
function cancelAttack() {
  held = -1; player.charge = view.charge = 0;
  if (player.anim === 'chargeWindup') player.anim = 'idle';
}
function release() {
  if (held < 0 || view.paused || view.dead) return;
  const pos = center(player), ownerId = player.id;
  if (player.anim === 'chargeWindup') {
    events.emit('chargeRelease', { pos, ownerId, radius: 77 + 23 * player.charge, charge: player.charge });
    player.anim = 'chargeSpin';
  } else {
    combo = time - swingTime < 0.6 ? (combo + 1) % 3 : 0;
    const air = jump >= 0;
    const a = air ? -1.41 : combo === 1 ? 1.16 : -1.83;
    const b = air ? 2.47 : combo === 1 ? -1.7 : 1.08;
    events.emit('swipe', { ownerId, pos, facing: 1, radius: 70, arcStart: a, arcEnd: b, comboIndex: combo, air });
    player.anim = air ? 'airSwipe' : 'swipe';
  }
  held = -1; swingTime = time; player.charge = view.charge = 0;
}
function reset() {
  view.dead = false; view.paused = false; view.hp = player.hp = view.maxHp;
  view.shuriken = view.shurikenMax; view.boss = null;
  guard.kind = 'ninja'; guard.height = 46;
  for (const a of cast) { a.awareness = 'unaware'; a.hitFlash = 0; }
  cancelAttack(); combo = 0;
  jump = dodge = swingTime = -1; player.pos.x = -56; player.pos.y = 0;
  player.anim = 'idle'; player.hidden = view.hidden = false; view.prompt = null;
  shots.length = 0;
  events.emit('playerRespawn', { pos: player.pos });
}
function toggleBoss() {
  if (view.boss) {
    events.emit('bossDefeated', { enemyId: guard.id, fortId: 1 });
    guard.kind = 'ninja'; guard.height = 46; view.boss = null;
  } else {
    guard.kind = 'shogun'; guard.height = 90;
    view.boss = { name: 'Shogun of the Silent Ford', hp: 14, maxHp: 17 };
    events.emit('bossEngaged', { enemyId: guard.id, fortId: 1, name: view.boss.name });
  }
}
window.addEventListener('keydown', e => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyH') return;
  if (e.code === 'KeyR' || view.dead) { reset(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    view.paused = !view.paused;
    if (view.paused) cancelAttack();
    return;
  }
  if (view.paused) return;
  const target = view.boss ? guard : enemy;
  const id = player.id, pos = player.pos;
  switch (e.code) {
    case 'KeyJ': held = time; break;
    case 'KeyK': launch(); break;
    case 'KeyW': events.emit('splash', { pos, size: 1.3 }); break;
    case 'KeyF': events.emit('footstep', { id, pos, run: true, surface: 'earth' }); break;
    case 'KeyL': events.emit('wallContact', { id, pos: { x: pos.x + 24, y: pos.y - 25 }, side: 1 }); break;
    case 'KeyZ': events.emit('deflect', { targetId: target.id, attackerId: id, pos: center(target) }); break;
    case 'KeyV':
    case 'ShiftLeft':
    case 'ShiftRight':
      if (e.code === 'KeyV') events.emit('perfectDodge', { id, pos });
      events.emit('dodge', { id, pos, dir: { x: 1, y: 0 }, air: jump >= 0 });
      dodge = time; break;
    case 'Space':
      events.emit('jump', { id, pos, kind: jump < 0 ? 'ground' : 'double' });
      jump = time; break;
    case 'KeyX': strike(target, true); break;
    case 'KeyD':
      strike(player); player.hp = --view.hp;
      events.emit('playerDamaged', { hp: view.hp, maxHp: view.maxHp, amount: 1 });
      if (view.hp <= 0) { view.dead = true; cancelAttack(); events.emit('playerDied', { pos }); }
      break;
    case 'KeyQ':
      events.emit('assassinate', { attackerId: id, targetId: enemy.id, pos: center(enemy), facing: 1 });
      strike(enemy, true, true); break;
    case 'KeyC':
      player.hidden = view.hidden = !view.hidden;
      view.prompt = view.hidden ? 'Q    Assassinate' : null; break;
    case 'Digit1': case 'Digit2': case 'Digit3':
      enemy.awareness = e.code === 'Digit1' ? 'suspicious' : e.code === 'Digit2' ? 'alert' : 'unaware';
      events.emit('awareness', { enemyId: enemy.id, pos: enemy.pos, level: enemy.awareness }); break;
    case 'KeyT':
      events.emit('enemyTelegraph', { enemyId: target.id, pos: center(target), duration: 0.84, kind: view.boss ? 'slam' : 'slash' }); break;
    case 'KeyB': toggleBoss(); break;
  }
});
window.addEventListener('keyup', e => { if (e.code === 'KeyJ') release(); });
window.addEventListener('blur', cancelAttack);

function step(dt: number) {
  if (view.paused || view.dead) return;
  time += dt;
  for (const a of cast) a.hitFlash = Math.max(0, a.hitFlash - dt * 7);
  if (jump >= 0) {
    const t = clamp((time - jump) / 0.71, 0, 1);
    player.pos.y = -4 * t * (1 - t) * 91;
    if (t === 1) {
      events.emit('land', { id: 0, pos: player.pos, impact: 668 });
      events.emit('shake', { trauma: 0.34 }); jump = -1;
    }
  }
  if (dodge >= 0) {
    const t = clamp((time - dodge) / 0.47, 0, 1);
    player.pos.x = -56 + 50 * Math.sin(Math.PI * t);
    if (t === 1) dodge = -1;
  }
  if (held >= 0 && time - held > 0.23) {
    if (player.anim !== 'chargeWindup') events.emit('chargeStart', { ownerId: 0, pos: center(player) });
    player.anim = 'chargeWindup';
    player.charge = view.charge = clamp((time - held - 0.23) / 0.71, 0, 1);
  } else if (time - swingTime > 0.24) player.anim = dodge >= 0 ? 'dodge' : 'idle';
  if (view.shuriken < view.shurikenMax && time - lastThrow > 1.3) { view.shuriken++; lastThrow = time; }
  for (let i = shots.length - 1; i >= 0; i--) {
    const shot = shots[i], p = shot.pos;
    p.x += shot.vel.x * dt; p.y += shot.vel.y * dt; shot.life -= dt;
    const target = Math.abs(enemy.pos.x - p.x) < 10 ? enemy : guard;
    const hit = Math.abs(target.pos.x - p.x) < 10 && p.y <= 0 && p.y > -target.height;
    if (p.y >= 0 || hit || shot.life <= 0) {
      events.emit('projectileImpact', { projectileId: shot.id, pos: p, normal: { x: 0, y: -1 }, onEntity: hit });
      if (hit) strike(target);
      shots.splice(i, 1);
    }
  }
  vfx.update(dt, cast);
}

function render(alpha: number, dt: number) {
  hud.update(view.paused ? 0 : dt, view);
  document.body.classList.toggle('interlude', view.paused || view.dead);
  cam.shake = vfx.shakeOffset();
  screenSpace(c, canvas.dpr);
  c.drawImage(paper, -20 - cam.shake.x * cam.zoom, -20 - cam.shake.y * cam.zoom);
  cam.apply(c, canvas.dpr);
  for (const a of cast) reflection(c, a, time);
  vfx.drawUnder(c, time);
  for (const a of cast) dummy(c, a, time);
  c.fillStyle = '#101012';
  for (const s of shots) shuriken(c, s.pos.x, s.pos.y, 7, time * 27);
  vfx.drawOver(c, time);
  screenSpace(c, canvas.dpr);
  vfx.drawScreen(c, canvas.width, canvas.height, time);
  hud.draw(c, canvas.width, canvas.height, time);
}
new Loop({ step, render }).start();
