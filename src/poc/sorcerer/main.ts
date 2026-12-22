// POC page: THE SORCERER on the real game stack: the real player and combat kit, ink characters / VFX / HUD, on the
// greybox range. Scenes: 1 one sorcerer · 2 the same sorcerer with two red ninjas. N starts the scene again, T changes it.
// Until Characters' model lands he is drawn by a stand-in made here (robe, pointed hood, crooked staff, a flame in his
// palm); ?chars=ink (or B) draws him with the ink renderer instead.
// URL options (screenshots): ?scene=1|2 · ?alert=1 · ?freeze=charge|ring|fan|cool · ?view=side · ?near=1 · ?debug=1 · ?hp=500
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, EnemySpawn, GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { lerp } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies, type EnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { PLAYER } from '../../mechanics/shared/tuning';
import { createSorcerer, isSorcerer, SORCERER } from '../../mechanics/sorcerer';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

const params = new URLSearchParams(location.search);
const stage = createStage();
const level = makeTestLevel();
const START = { x: -34, y: 0, z: params.get('near') === '1' ? 13 : 0 }; // (?near=1: a screenshot need not wait for the approach)
const S = (id: number, x: number, z: number, cls: EnemySpawn['class']): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: { x, y: 0, z }, yaw: Math.PI, groupId: 20 });
const SCENES: { name: string; spawns: EnemySpawn[] }[] = [
  { name: '1: one sorcerer', spawns: [S(501, -34, 22, 'sorcerer')] },
  { name: '2: a sorcerer and two red ninjas', spawns: [S(501, -34, 24, 'sorcerer'), S(502, -37, 20, 'blade'), S(503, -31, 20, 'blade')] },
];
let scene = params.get('scene') === '2' ? 1 : 0;

const sim = new Sim(level);
const kit = createCombatKit();
const player = createPlayer({ spawn: START, yaw: 0, combat: kit.combat, maxHp: Number(params.get('hp')) || PLAYER.hearts.start });
sim.add(player);
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
let enemies: EnemyActor[] = [];
const now = () => sim.context(emptyInput(), FIXED_DT);
function startScene(n: number): void {
  scene = n;
  for (const e of enemies) e.retire?.(now());
  sim.actors = sim.actors.filter((a) => !enemies.includes(a as EnemyActor));
  sim.projectiles = [];
  player.respawn(START, now());
  level.spawns.enemies = SCENES[scene].spawns;
  enemies = spawnEnemies(level, { ninja: byClass({ blade: createNinja, sorcerer: createSorcerer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  cam.snap(player.pos, 0);
}
const alertAll = () => enemies.forEach((e) => e.notice(now(), { ...player.pos }, 'group'));

new GreyboxWorld().init(level, stage.scene, stage.renderer);
const chars = new InkCharacterRenderer();
chars.init(stage.scene);
let inkHim = params.get('chars') === 'ink';
const vfx = new InkVfx();
vfx.attach(sim.events);
vfx.init(stage.scene, stage.camera);
vfx.setPhysics?.(sim.physics);
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
hud.attach(sim.events);
startScene(scene);

// ------------------------------------------------------------------ the stand-in figure
class StandIn {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly flame: THREE.Mesh;
  private readonly robe = new THREE.MeshLambertMaterial({ color: 0x6b3f96 });
  constructor() {
    const dark = new THREE.MeshLambertMaterial({ color: 0x1d1028 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x4d3a4f });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      this.body.add(o);
      return o;
    };
    add(new THREE.ConeGeometry(0.42, 1.25, 12), this.robe, 0, 0.72, 0);
    add(new THREE.SphereGeometry(0.17, 12, 10), dark, 0, 1.42, 0.04);
    add(new THREE.ConeGeometry(0.27, 0.62, 12), this.robe, 0, 1.68, -0.04).rotation.x = -0.18;
    const eye = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
    for (const x of [-0.06, 0.06]) add(new THREE.SphereGeometry(0.025, 6, 6), eye, x, 1.44, 0.2);
    // his left is +X (yaw 0 faces +Z): the staff there, the open palm on the right
    add(new THREE.CylinderGeometry(0.03, 0.04, 1.75, 6), wood, 0.48, 0.9, 0.12);
    add(new THREE.TorusGeometry(0.15, 0.035, 6, 12, 4.4), wood, 0.48, 1.87, 0.12);
    add(new THREE.BoxGeometry(0.42, 0.1, 0.12), this.robe, 0.3, 1.12, 0.1);
    add(new THREE.BoxGeometry(0.12, 0.1, 0.5), this.robe, -0.36, 1.12, 0.22);
    this.flame = add(new THREE.ConeGeometry(0.13, 0.4, 10), new THREE.MeshBasicMaterial({ color: 0x4fa8ff }), -0.36, 1.4, 0.45);
    this.root.add(this.body);
    stage.scene.add(this.root);
  }
  show(v: CharacterView): void {
    this.root.visible = true;
    this.root.position.set(v.pos.x, v.pos.y, v.pos.z);
    this.root.rotation.y = v.yaw;
    const down = ['dead', 'assassinated', 'knockdown', 'finished'].includes(v.anim);
    // spent: bent over his staff, no flame; lying when down
    this.body.rotation.x = down ? -Math.PI / 2 : v.exposed ? 0.55 : v.anim === 'hurt' ? -0.25 : v.anim === 'fall' ? 0.3 : 0;
    this.body.position.y = down ? 0.25 : 0;
    this.robe.color.setHex(v.hitFlash > 0 ? 0xffffff : 0x6b3f96);
    const charging = v.castPhase === 'charge' ? 0.5 + 1.6 * (v.castT ?? 0) : v.castPhase === 'rise' ? 0.5 : v.exposed || down || v.anim === 'fall' || v.anim === 'cast' ? 0 : 0.35;
    this.flame.visible = charging > 0;
    this.flame.scale.setScalar(Math.max(0.01, charging));
  }
}
const standIn = new StandIn();

// ------------------------------------------------------------------ keys, feel, readouts
let debug = params.get('debug') === '1';
let frozen = false;
const freeze = params.get('freeze');
let alertPending = params.get('alert') === '1';
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyT') startScene((scene + 1) % SCENES.length);
  else if (e.code === 'KeyN') startScene(scene);
  else if (e.code === 'KeyV') alertAll();
  else if (e.code === 'KeyB') inkHim = !inkHim;
  else if (e.code === 'KeyZ') frozen = !frozen;
});
let slowT = 0;
let slowScale = 1;
let trauma = 0;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});
sim.events.on('shake', (e: GameEvents['shake']) => (trauma = Math.min(1, trauma + e.trauma)));

function drawOverlay(ctx: CanvasRenderingContext2D): void {
  const s = enemies.find(isSorcerer);
  ctx.textAlign = 'center';
  for (const a of enemies) {
    if (!a.alive()) continue;
    const v = a.view();
    const head = stage.project({ x: v.pos.x, y: v.pos.y + 2.4, z: v.pos.z });
    if (!head.visible) continue;
    if (v.exposed) {
      // the opening, running down (VFX will draw its own)
      ctx.fillStyle = 'rgba(20,20,20,0.35)';
      ctx.fillRect(head.x - 26, head.y, 52, 6);
      ctx.fillStyle = '#e8b23a';
      ctx.fillRect(head.x - 26, head.y, 52 * Math.min(1, (v.exposedLeft ?? 0) / SORCERER.cool), 6);
    }
    if (!debug) continue;
    ctx.font = '12px monospace';
    ctx.fillStyle = '#151515';
    if (isSorcerer(a)) {
      const d = a.debug();
      ctx.fillText(`${d.awareness} ${d.act}${d.spell ? ` ${d.spell}` : ''} ${v.hp} hp${d.waiting ? ` (waits: ${d.waiting})` : ''}`, head.x, head.y - 8);
    }
  }
  ctx.textAlign = 'left';
  ctx.font = '15px serif';
  const y = stage.height - 52;
  ctx.fillStyle = 'rgba(242,238,228,0.88)';
  ctx.fillRect(10, y, 490, 42);
  ctx.fillStyle = '#151515';
  const cleared = enemies.every((e) => !e.alive());
  ctx.fillText(`Scene ${SCENES[scene].name}${cleared ? '. Cleared: N again, T other scene' : '. N: again, T: other scene'}${frozen ? ' (frozen, Z)' : ''}`, 20, y + 18);
  if (s) ctx.fillText(`Spells: ${s.stats.casts.fan} fans, ${s.stats.casts.ring} rings. Knocked out of the air: ${s.stats.broken}`, 20, y + 36);
}

pocOverlay('The Sorcerer', [
  'Click the view to capture the mouse; Esc releases it. W A S D move, Space jump, Shift tap: dodge roll, hold: sprint, C / Ctrl: sneak',
  'Left click: sword, E: shuriken, Q: lock on. You start with four hearts, as in the game.',
  'He keeps his distance, rises out of reach and charges a flame. Then he casts, drops, and is spent for two seconds (gold bar): run in and hit him.',
  'Fan: three bolts, sidestep or roll. Ring: a marked circle where you stood closes in, so walk out of it.',
  'Any hit while he is in the air (one shuriken, or a jump and a swipe) knocks him down stunned.',
  'He never throws a fan from outside your view; from there he only uses the ring, which is marked at your feet.',
  'T: other scene, N: start again, V: alert them, F1: what he is thinking, Z: freeze, B: ink figure. His body, flame and fire colours are stand-ins for now.',
]);

// ------------------------------------------------------------------ loop
const prev = new Map<number, Vec3>();
const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    if (alertPending && sim.time > 0.3) {
      alertPending = false;
      alertAll();
    }
    if (frozen) return;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prev.set(a.id, { ...a.pos });
    sim.step(i, FIXED_DT * scale);
    const d = enemies.find(isSorcerer)?.debug();
    if (!freeze || !d) return;
    if (freeze === 'charge' && d.act === 'charge' && d.actT > 0.8) frozen = true;
    if (freeze === 'ring' && d.act === 'charge' && d.spell === 'ring' && d.actT > 0.8) frozen = true;
    if (freeze === 'fan' && d.act === 'fall' && d.actT > 0.25) frozen = true;
    if (freeze === 'cool' && d.act === 'cool' && d.actT > 0.5) frozen = true;
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views = sim.actors
      .filter((a) => !(a as { corpseExpired?(): boolean }).corpseExpired?.())
      .map((a) => {
        const v = a.view();
        const p = prev.get(v.id);
        if (p && !frozen) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
        return v;
      });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const him = views.find((v) => v.ninjaClass === 'sorcerer');
    if (params.get('view') === 'side' && him) {
      const mid = { x: (him.pos.x + player.pos.x) / 2, z: (him.pos.z + player.pos.z) / 2 };
      stage.camera.position.set(mid.x + 11, 4.5, mid.z);
      stage.camera.lookAt(mid.x, 1.4, mid.z);
    }
    const k = trauma * trauma * 0.35;
    const vs = vfx.shakeOffset();
    if (!frozen) stage.camera.position.add(new THREE.Vector3((Math.random() * 2 - 1) * k + vs.x, (Math.random() * 2 - 1) * k + vs.y, (Math.random() * 2 - 1) * k + vs.z));
    const t = sim.time;
    const dt = frozen ? 0 : frameDt;
    const ps = sim.projectiles.map((p) => p.view());
    chars.sync(inkHim ? views : views.filter((v) => v !== him), dt, t);
    chars.syncProjectiles(ps, dt, t);
    if (him && !inkHim) standIn.show(him);
    else standIn.root.visible = false;
    vfx.update(dt, views, t, ps, fireField(sim.physics).views());
    hud.update(frameDt, buildHudView(sim.actors, player, false));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx);
  },
});
loop.start();
