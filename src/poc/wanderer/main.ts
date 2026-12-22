// POC: THE RONIN (ninja class 'wanderer', an ordinary enemy; not the Hollow Ronin) on the real player, combat, VFX and
// HUD, over the greybox test range, with his own body and poses. T: one ronin → two → one with two red ninjas. The ground
// lane of his lunge is drawn here until VFX draws the published one. B shows his guard as a blue plate (a test mark: the
// pose alone must tell the player). The same fight on the real road: game.html?at=…&ronin=1|pair|reds.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { EnemySpawn, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { forwardFromYaw } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { createWanderer, isWanderer, WANDERER, WANDERER_ROW, type WandererActor } from '../../mechanics/wanderer';
import { RushLaneMark } from '../../game/roninLane';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

const stage = createStage();
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
const world = new GreyboxWorld();
const ink = new InkCharacterRenderer();
ink.init(stage.scene);
const vfx = new InkVfx();
vfx.init(stage.scene, stage.camera);
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
const lane = new RushLaneMark(stage.scene, (x, z, y) => sim.physics.groundHeight(x, z, y).y);

const q = new URLSearchParams(location.search);
/** Screenshot aid: ?show=guard|lane|lunge|open|block pauses on the first such moment (he fights a player who stands still;
 *  for `block` the player swings into his guard). */
const SHOW = q.get('show');
let frozen = false;

const S = (id: number, cls: 'wanderer' | 'blade', x: number, z: number): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: { x, y: 0, z }, yaw: Math.PI, groupId: 80 });
const SCENES: { name: string; spawns: EnemySpawn[] }[] = [
  { name: 'one ronin', spawns: [S(801, 'wanderer', -22, 22)] },
  { name: 'two ronin', spawns: [S(801, 'wanderer', -25, 22), S(802, 'wanderer', -19, 23)] },
  { name: 'one ronin with two red ninjas', spawns: [S(801, 'wanderer', -22, 24), S(811, 'blade', -26, 21), S(812, 'blade', -18, 21)] },
];
const START: Vec3 = { x: -22, y: 0.02, z: 10 }; // inside his sight (18 m): the fight starts by itself
const ROWS = [
  { hp: 70, drawDamage: 1 },
  { hp: 90, drawDamage: 1 },
  { hp: 70, drawDamage: 2 },
  { hp: 90, drawDamage: 2 },
];
let scene = Math.min(SCENES.length - 1, Math.max(0, Number(q.get('scene') ?? 1) - 1 || 0));
let row = 0;

let level: Level;
let sim: Sim;
let player: Player;
let debug = false;
let slowT = 0;
let slowScale = 1;
let slowMo = false;
let plate = false;
let overT = 0;
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 8) log.shift();
}

function reset(): void {
  Object.assign(WANDERER_ROW, ROWS[row]);
  level = makeTestLevel();
  level.spawns.enemies = SCENES[scene].spawns.map((s) => ({ ...s, pos: { ...s.pos } }));
  sim = new Sim(level);
  const kit = createCombatKit();
  player = createPlayer({ spawn: START, yaw: 0, combat: kit.combat, maxHp: 5 });
  sim.add(player);
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, wanderer: createWanderer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  vfx.attach(sim.events);
  hud.attach(sim.events);
  lane.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  overT = 0;
  frozen = false;
  cam.snap(player.pos, 0);
  sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
    slowScale = e.scale;
    slowT = e.duration;
  });
  sim.events.on('perfectDodge', () => {
    slowScale = 0.35;
    slowT = 0.25;
    say('perfect dodge: strike now, it breaks his guard');
  });
  sim.events.on('deflect', (e: GameEvents['deflect']) => {
    if (e.guard) say(e.kind === 'shuriken' ? 'he knocked your shuriken away' : 'BLOCKED: use the heavy attack (right click), or get behind him');
  });
  sim.events.on('hit', (e: GameEvents['hit']) => {
    if (e.attackerId !== player.id) say(`you lose ${e.damage} heart${e.damage === 1 ? '' : 's'}`);
    else if (e.killed) say('he is down');
  });
  sim.events.on('playerDied', () => say('you died: Z starts again'));
  say(`${SCENES[scene].name} · health ${ROWS[row].hp}, draw slash ${ROWS[row].drawDamage} heart${ROWS[row].drawDamage === 1 ? '' : 's'}`);
}
reset();
world.init(level!, stage.scene, stage.renderer);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyT') scene = (scene + 1) % SCENES.length;
  else if (e.code === 'KeyV') row = (row + 1) % ROWS.length;
  else if (e.code === 'KeyG') slowMo = !slowMo;
  else if (e.code === 'KeyB') plate = !plate;
  if (e.code === 'KeyT' || e.code === 'KeyV' || e.code === 'KeyZ') reset();
});

pocOverlay('The Ronin', [
  'Click the view to capture the mouse; Esc releases it.',
  'GUARD: while his blade is raised, light swings and shurikens from the front are blocked. Blade down = hit him. (B shows the guard as a blue plate, for checking.)',
  'Break his guard: heavy attack (right click), charged spin, sprint attack, drop attack, or strike right after a perfect dodge. The slide attack sweeps his legs. From the side or behind, everything lands.',
  `DRAW SLASH: he settles for ${WANDERER.draw.tell} s, a red lane shows where he will run, then he cuts past you. Step or roll out of the lane, then hit his back.`,
  'If you run away he throws a shuriken, twice at most.',
  'W A S D move · Space jump · Shift tap: roll, hold: sprint · Ctrl / C: sneak · Left click: sword (hold: charged spin) · Right click: heavy · E: shuriken · Q: lock on',
  'T: next scene (one ronin, two, one with two red ninjas) · V: next version (health 70 or 90, draw slash 1 or 2 hearts) · Z: again · G: slow motion · F1: debug text',
]);

// ---------------------------------------------------------------- the test mark for his guard (B)
const fx = new THREE.Group();
stage.scene.add(fx);
const guardMat = new THREE.MeshBasicMaterial({ color: 0x2a5fa8, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
const joltMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
function quad(p: Vec3[], mat: THREE.Material): void {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([p[0], p[1], p[2], p[0], p[2], p[3]].flatMap((v) => [v.x, v.y, v.z]), 3));
  fx.add(new THREE.Mesh(g, mat));
}
function drawFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Mesh).geometry.dispose();
  }
  for (const a of sim.actors) {
    if (!isWanderer(a) || !a.alive()) continue;
    const w = a as WandererActor;
    const d = w.debug();
    if (plate && d.guard === 'deflect') {
      const arc = (WANDERER.guard.arcDeg * Math.PI) / 180;
      const at = (k: number, y: number) => {
        const f = forwardFromYaw(w.yaw - arc + (2 * arc * k) / 8);
        return { x: w.pos.x + f.x * 0.75, y: w.pos.y + y, z: w.pos.z + f.z * 0.75 };
      };
      for (let k = 0; k < 8; k++) quad([at(k, 0.6), at(k + 1, 0.6), at(k + 1, 1.6), at(k, 1.6)], d.action === 'block' ? joltMat : guardMat);
    }
  }
}

function drawText(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.font = '14px monospace';
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'left';
  const now = performance.now();
  log.forEach((l, k) => {
    ctx.globalAlpha = Math.max(0.2, 1 - (now - l.t) / 7000);
    ctx.fillText(l.text, 18, stage.height - 200 + k * 18);
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const a of sim.actors) {
    if (!isWanderer(a) || !a.alive()) continue;
    const p = stage.project({ x: a.pos.x, y: a.pos.y + WANDERER.height + 0.45, z: a.pos.z });
    if (!p.visible) continue;
    ctx.fillStyle = 'rgba(21,21,21,0.25)';
    ctx.fillRect(p.x - 30, p.y, 60, 5);
    ctx.fillStyle = '#c8231c';
    ctx.fillRect(p.x - 30, p.y, (60 * a.hp()) / a.maxHp(), 5);
    ctx.fillStyle = '#151515';
    const d = (a as WandererActor).debug();
    if ((a as WandererActor).isOpen()) ctx.fillText('OPEN', p.x, p.y - 6);
    else if (debug) ctx.fillText(`${d.awareness} ${d.action} ${d.guard}${d.waiting ? ' waiting' : ''}`, p.x, p.y - 6);
  }
  ctx.restore();
}

/** ?show: has the wanted moment come? */
function showing(): boolean {
  const w = sim.actors.find(isWanderer) as WandererActor | undefined;
  const d = w?.debug();
  if (!w || !d) return false;
  return (SHOW === 'guard' && d.guard === 'deflect' && Math.hypot(w.pos.x - player.pos.x, w.pos.z - player.pos.z) < 7) || (SHOW === 'lane' && d.action === 'drawTell' && !!d.lane?.locked) || (SHOW === 'lunge' && d.action === 'lunge') || (SHOW === 'block' && d.action === 'block' && w.view().animProgress > 0.3) || (SHOW === 'open' && d.action === 'spent');
}

const loop = new Loop({
  step(dt) {
    const i: InputState = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    let scale = slowMo ? 0.25 : 1;
    if (slowT > 0) {
      slowT -= dt;
      scale *= slowScale;
    }
    if (frozen) return;
    const foe = SHOW === 'block' ? (sim.actors.find(isWanderer) as WandererActor | undefined) : undefined;
    if (foe && foe.guard() === 'deflect' && Math.hypot(foe.pos.x - player.pos.x, foe.pos.z - player.pos.z) < 2.6) {
      i.cameraYaw = Math.atan2(foe.pos.x - player.pos.x, foe.pos.z - player.pos.z);
      i.pressed.attack = i.down.attack = sim.time % 0.2 < FIXED_DT;
    }
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    sim.step(i, FIXED_DT * scale);
    if (SHOW && sim.time > 0.5 && showing()) {
      frozen = true;
      // from the side, both of them in view
      const w = sim.actors.find(isWanderer) as WandererActor;
      cam.snap({ x: (player.pos.x + w.pos.x) / 2, y: player.pos.y, z: (player.pos.z + w.pos.z) / 2 }, Math.atan2(w.pos.x - player.pos.x, w.pos.z - player.pos.z) - 1.1);
    }
    if (!sim.actors.some((a) => a.faction === 'enemy' && a.alive()) && (overT += dt) > dt * 1.5 && overT <= dt * 2.5) say(`won in ${sim.time.toFixed(0)} s with ${player.hp()} of ${player.maxHp()} hearts: Z again, T next scene`);
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p && !frozen && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < 3) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    const t = sim.time;
    cam.shake = vfx.shakeOffset();
    const pv = views.find((v) => v.id === player.id);
    if (pv && !frozen) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const projectiles = sim.projectiles.map((p) => p.view());
    ink.sync(views, frameDt, t);
    ink.syncProjectiles(projectiles, frameDt, t);
    vfx.update(frameDt, views, t);
    drawFx();
    lane.update();
    world.update();
    hud.update(frameDt, buildHudView(sim.actors, player, false));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawText(ctx);
  },
});
loop.start();
