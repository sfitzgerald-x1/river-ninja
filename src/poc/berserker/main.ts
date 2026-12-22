// POC: THE BERSERKER on the REAL game stack (createPlayer + createCombatKit, VFX and HUD) in greybox test grounds.
// Scenes: (1) one alone in a 12 × 12 m clearing, (2) a pair in a pillared hall, (3) one with two bandits on open ground.
// The player starts as at the sakura wood: 4 hearts, no powers. All POC keys are left-hand keys (user rule).
// ?scene=1|2|3 · ?hp=80 · ?chop=1 (the two numbers still being measured) · screenshots: ?at=x,z ?yaw=deg ?look=deg (camera only) ?force=rush|chop|combo ?freeze=s
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createBandit } from '../../mechanics/bandit';
import { BERSERKER, createBerserker, isBerserker, type BerserkerAttack } from '../../mechanics/berserker';
import { ARENA_START, arenaLevel, type ArenaName } from '../../mechanics/berserker/arena';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

const params = new URLSearchParams(location.search);
const num = (k: string): number | null => (params.has(k) && Number.isFinite(Number(params.get(k))) ? Number(params.get(k)) : null);
// the two numbers the Lead leaves to measurement, switchable here so both can be felt
const table = BERSERKER as unknown as { hp: number; chop: { damage: number } };
table.hp = num('hp') ?? table.hp;
table.chop.damage = num('chop') ?? table.chop.damage;
const AT = params.get('at')?.split(',').map(Number) ?? null;
const YAW = num('yaw');
const FORCE = params.get('force') as BerserkerAttack | null;
const FREEZE = num('freeze');

const SCENES: { name: string; arena: ArenaName }[] = [
  { name: 'one berserker in a clearing', arena: 'duel' },
  { name: 'a pair in a pillared hall', arena: 'hall' },
  { name: 'one berserker with two bandits', arena: 'yard' },
];
let scene = Math.max(0, Math.min(SCENES.length - 1, (num('scene') ?? 1) - 1));

const stage = createStage();
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
const chars = new GreyboxCharacters();
chars.init(stage.scene);
const ink = new InkCharacterRenderer();
ink.init(stage.scene);
let greybox = params.has('greybox');
const vfx = new InkVfx();
vfx.init(stage.scene, stage.camera);
const hud = new InkHud();

let world: GreyboxWorld | null = null;
let level: Level;
let sim: Sim;
let player: Player;
let debug = false; // F1
let slowMo = false;
let paused = false;
let frozen = false;
let forced = false;
let slowT = 0;
let slowScale = 1;
let startedAt = 0;
let over = false;
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 9) log.shift();
}
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});

function reset(): void {
  const sc = SCENES[scene];
  level = arenaLevel(sc.arena);
  world?.dispose();
  world = new GreyboxWorld();
  world.init(level, stage.scene, stage.renderer);
  sim = new Sim(level);
  const kit = createCombatKit();
  const start = AT ? { x: AT[0], y: 0, z: AT[1] } : ARENA_START[sc.arena];
  const yaw = YAW !== null ? (YAW * Math.PI) / 180 : 0;
  player = createPlayer({ spawn: start, yaw, combat: kit.combat, autoRespawn: false, maxHp: 4 });
  sim.add(player);
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, bandit: createBandit, berserker: createBerserker }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  vfx.attach(sim.events);
  vfx.setLevel(level);
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  forced = frozen = paused = over = false;
  startedAt = 0;
  cam.snap(player.pos, num('look') !== null ? (num('look')! * Math.PI) / 180 : yaw);
  sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
    slowScale = e.scale;
    slowT = e.duration;
  });
  sim.events.on('perfectDodge', () => {
    slowScale = 0.35;
    slowT = 0.25;
    say('perfect dodge!');
  });
  sim.events.on('enemyTelegraph', (e) => {
    if (!startedAt) startedAt = sim.time;
    say(`${e.enemyId}: ${e.kind.toUpperCase()} tell (${e.duration.toFixed(2)} s)`);
  });
  sim.events.on('hit', (e) => {
    say(`hit ${e.attackerId === player.id ? `→ ${e.targetId}` : '→ YOU'}: ${e.damage.toFixed(1)} (${e.kind})`);
    if (e.killed && e.targetId !== player.id) say(`${e.targetId} down`);
  });
  sim.events.on('wallContact', (e) => {
    const a = sim.actors.find((x) => x.id === e.id);
    if (a && isBerserker(a)) say(`${e.id} ran into a wall: STUNNED, takes × ${BERSERKER.stunDamageMul}`);
  });
  sim.events.on('playerDied', () => say('you died (Z resets)'));
  say(`scene ${scene + 1}: ${sc.name}`);
}
reset();

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyT') scene = (scene + 1) % SCENES.length;
  else if (/^Digit[123]$/.test(e.code)) scene = Number(e.code.slice(5)) - 1;
  else if (e.code === 'KeyG') {
    slowMo = !slowMo;
    return say(slowMo ? 'slow motion × 0.2' : 'normal speed');
  } else if (e.code === 'KeyB') {
    greybox = !greybox;
    return;
  } else if (e.code !== 'KeyZ') return;
  reset();
});

pocOverlay('The Berserker', [
  `Real player, combat, bodies and warnings on plain test ground, 4 hearts, no powers. The real sakura glade: game.html?at=56,-269&yaw=0&berserker=1 (or pair, or bandits). Click the view to capture the mouse; Esc releases it.`,
  `He has ${BERSERKER.hp} health and teaches the Bandit King's moves. RUSH: sidestep or roll; bait him into a wall, trunk or pillar and he is stunned ${BERSERKER.rush.wallStun} s. LEAPING CHOP (${table.chop.damage} heart${table.chop.damage === 1 ? '' : 's'}): get out of the ring. TWO-SWING COMBO: back off or roll. After every one he is wide open: hit him then.`,
  'He cannot be assassinated; hit him first while he is unaware and that blow does double damage. The pair take turns: one attacks, the other waits.',
  'W A S D move · Space jump · Shift: tap = dodge roll, hold = sprint · C / Ctrl: sneak · Left click: attack (hold, release = charge spin) · Right click: heavy stroke · E: shuriken · Q: lock-on',
  'Test keys: 1 alone · 2 pair · 3 with two bandits · T next · Z reset · G slow motion · Tab pause · B plain figures · F1 debug text and drawing',
]);

// ---------------------------------------------------------------- debug drawing: his lane, landing ring and swing
const fx = new THREE.Group();
stage.scene.add(fx);
const mats = { tell: new THREE.LineBasicMaterial({ color: 0x8a3b12 }), live: new THREE.LineBasicMaterial({ color: 0xc8231c }) };
function outline(pts: Vec3[], live: boolean): void {
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([...pts, pts[0]].map((p) => new THREE.Vector3(p.x, p.y + 0.07, p.z))), live ? mats.live : mats.tell));
}
function arcPts(c: Vec3, r: number, mid: number, arc: number, y: number): Vec3[] {
  return Array.from({ length: 33 }, (_, i) => ({ x: c.x + Math.sin(mid - arc / 2 + (arc * i) / 32) * r, y, z: c.z + Math.cos(mid - arc / 2 + (arc * i) / 32) * r }));
}
function drawFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Line).geometry.dispose();
  }
  if (!debug) return;
  for (const a of sim.actors) {
    if (!isBerserker(a) || !a.alive()) continue;
    const d = a.debug();
    if (d.lane) {
      const { from, to, halfWidth: w } = d.lane;
      const l = Math.hypot(to.x - from.x, to.z - from.z) || 1;
      const sx = ((to.z - from.z) / l) * w;
      const sz = (-(to.x - from.x) / l) * w;
      outline([{ x: from.x + sx, y: from.y, z: from.z + sz }, { x: to.x + sx, y: from.y, z: to.z + sz }, { x: to.x - sx, y: from.y, z: to.z - sz }, { x: from.x - sx, y: from.y, z: from.z - sz }], d.lane.locked);
    }
    if (d.ring) outline(arcPts(d.ring.center, d.ring.radius, 0, Math.PI * 2, d.ring.center.y), true);
    if (d.wedge) outline([{ x: d.wedge.center.x, y: a.pos.y, z: d.wedge.center.z }, ...arcPts(d.wedge.center, d.wedge.radius, Math.atan2(d.wedge.dir.x, d.wedge.dir.z), d.wedge.arc, a.pos.y)], d.striking);
  }
}
function drawText(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'center';
  for (const a of sim.actors) {
    if (!isBerserker(a) || !a.alive()) continue;
    const p = stage.project({ x: a.pos.x, y: a.pos.y + 2.3, z: a.pos.z });
    const d = a.debug();
    if (p.visible) ctx.fillText(`${a.id} ${Math.ceil(a.hp())} · ${d.waiting ? 'waiting' : d.action === 'none' ? d.awareness : `${d.attack ?? ''} ${d.action}`}`, p.x, p.y);
  }
  ctx.textAlign = 'left';
  const now = performance.now();
  log.forEach((l, k) => {
    ctx.globalAlpha = Math.max(0.25, 1 - (now - l.t) / 8000);
    ctx.fillText(l.text, 18, stage.height - 40 - (log.length - k) * 15);
  });
  ctx.restore();
}

const loop = new Loop({
  step(dt) {
    const i: InputState = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    if (i.pressed.pause) paused = !paused;
    let scale = slowMo ? 0.2 : 1;
    if (slowT > 0) {
      slowT -= dt;
      scale *= slowScale;
    }
    if (paused || frozen) return;
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    sim.step(i, FIXED_DT * scale);
    if (FORCE && !forced && sim.time > 0.1) {
      const b = sim.actors.find(isBerserker);
      if (b) forced = b.debugStart(sim.context(i, FIXED_DT), FORCE);
    }
    if (!over && player.alive() && sim.actors.every((a) => a === player || !a.alive())) {
      over = true;
      say(`cleared in ${(sim.time - startedAt).toFixed(1)} s, ${player.hp()} of 4 hearts left (Z resets)`);
    }
    if (FREEZE !== null && sim.time >= FREEZE) frozen = true;
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < 3) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    cam.shake = vfx.shakeOffset();
    const me = views.find((v) => v.id === player.id);
    if (me) cam.follow(me.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const projectiles = sim.projectiles.map((p) => p.view());
    chars.sync(greybox ? views : []);
    chars.syncProjectiles(greybox ? projectiles : []);
    ink.sync(greybox ? [] : views, frameDt, sim.time);
    ink.syncProjectiles(greybox ? [] : projectiles, frameDt, sim.time);
    vfx.update(frameDt, views, sim.time, projectiles, []);
    drawFx();
    hud.update(frameDt, buildHudView(sim.actors, player, paused));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, sim.time, stage.project);
    hud.draw(ctx, stage.width, stage.height, sim.time, stage.project);
    if (debug) drawText(ctx);
  },
});
loop.start();
