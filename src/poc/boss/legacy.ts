// POC: Shogun boss fight in the test range's fort "Test Keep", on the REAL game stack:
//   createPlayer (parkour motor) + createCombatKit (swipes, charge spin, lock-on, shurikens, drop attack),
//   the shogun via spawnEnemies, ink characters (InkCharacterRenderer), InkVfx and InkHud over the greybox world.
// B swaps to greybox characters + this POC's own bars / event log; F1 toggles the debug layer (attack volumes, state).
// All controls are left-hand keys or mouse clicks (user rule).
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { GameEvents, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer, type Player } from '../../mechanics/player';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { box3, forwardFromYaw } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createShogun, type Shogun } from '../../mechanics/boss';
import { buildHudView, isBossActor, spawnEnemies } from '../../mechanics/shared/enemy';
import { SHOGUN, AMBUSH } from '../../mechanics/shared/tuning';

// POC teleport points in the test range fort "Test Keep" (the StubPlayer cannot climb). T cycles them in this order:
// wall top → plunge point over his head (he is still dormant: press E while falling) → courtyard → outside the gate →
// the south wall west of the gate (a thrust bait spot).
interface Teleport {
  name: string;
  pos: Vec3;
  yaw: number;
}

const PLAYER_START: Vec3 = { x: 0, y: 0, z: 138 }; // outside the gate, facing the fort

const TELEPORTS: readonly Teleport[] = [
  { name: 'south wall top', pos: { x: -8, y: 8.02, z: 150.75 }, yaw: 0 },
  { name: 'plunge (falling over his head — press E)', pos: { x: 0, y: 8.5, z: 176.2 }, yaw: Math.PI },
  { name: 'courtyard', pos: { x: 0, y: 0.02, z: 158 }, yaw: 0 },
  { name: 'outside the gate', pos: { ...PLAYER_START }, yaw: 0 },
  { name: 'south wall, west of the gate (phase 2+: bait a thrust into the wall, roll aside)', pos: { x: -10, y: 0.02, z: 152.4 }, yaw: 0 },
];

const stage = createStage();
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
const world = new GreyboxWorld();
const chars = new GreyboxCharacters();
chars.init(stage.scene);
const ink = new InkCharacterRenderer();
ink.init(stage.scene);
const vfx = new InkVfx();
vfx.init(stage.scene, stage.camera);
// the game's REUSED VFX sampler (src/game/main.ts): one result object, valid until the next call — the VFX copies y /
// normal at once, and the opening ring samples every frame, so the page's allocation profile stays honest
const vfxGround = { y: 0, normal: { x: 0, y: 1, z: 0 } };
const vfxGroundHit: { y: number; solid: Solid | null } = { y: 0, solid: null };
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5, vfxGroundHit);
  vfxGround.y = g.y;
  if (g.solid) {
    vfxGround.normal.x = 0;
    vfxGround.normal.y = 1;
    vfxGround.normal.z = 0;
  } else sim.physics.terrain.normalInto(x, z, vfxGround.normal);
  return vfxGround;
});
const hud = new InkHud();


let level: Level;
let sim: Sim;
let player: Player;
let boss: Shogun;
let ghost = false;
let debug = true; // F1: attack volumes on the ground + state text
let greybox = false; // B: greybox characters + the POC bars / event log instead of the ink characters
let tpIndex = 0;
let gates: GateController;
/** The Test Keep's gate opening (between the jambs, below the lintel) — POC-local: the test level defines no Fort.gate. */
const TEST_KEEP_GATE = box3(-3, 0, 150, 3, 4, 151.5);
const gateMesh = new THREE.Mesh(
  new THREE.BoxGeometry(TEST_KEEP_GATE.max.x - TEST_KEEP_GATE.min.x, TEST_KEEP_GATE.max.y - TEST_KEEP_GATE.min.y, TEST_KEEP_GATE.max.z - TEST_KEEP_GATE.min.z),
  new THREE.MeshLambertMaterial({ color: 0x4a3426 }),
);
gateMesh.position.set((TEST_KEEP_GATE.min.x + TEST_KEEP_GATE.max.x) / 2, (TEST_KEEP_GATE.min.y + TEST_KEEP_GATE.max.y) / 2, (TEST_KEEP_GATE.min.z + TEST_KEEP_GATE.max.z) / 2);
gateMesh.visible = false;
const log: { text: string; t: number }[] = [];
const prevPos = new Map<number, Vec3>();
let slowT = 0;
let slowScale = 1;

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 9) log.shift();
}

function reset(): void {
  level = makeTestLevel();
  if (level.forts[0] && !level.forts[0].gate) level.forts[0].gate = TEST_KEEP_GATE;
  sim = new Sim(level);
  gates = new GateController(sim); // closes on bossEngaged (once the opening is clear), opens on bossDisengaged / bossDefeated
  gateMesh.visible = false;
  const kit = createCombatKit(); // one per Sim
  player = createPlayer({ spawn: PLAYER_START, yaw: 0, combat: kit.combat });
  sim.add(player); // player FIRST
  spawnEnemies(level, { shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a)); // only the shogun (no ninja factory here)
  vfx.attach(sim.events);
  hud.attach(sim.events);
  boss = sim.actors.find(isBossActor) as unknown as Shogun;
  boss.debug.ignorePlayer = ghost;
  prevPos.clear();
  tpIndex = 0;
  log.length = 0;
  cam.snap(player.pos, 0);
  sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
    slowScale = e.scale;
    slowT = e.duration;
  });
  sim.events.on('perfectDodge', () => {
    slowScale = 0.35;
    slowT = 0.25;
  });
  sim.events.onAny((type, e) => {
    const p = e as Record<string, unknown>;
    switch (type) {
      case 'bossEngaged':
        say(`⚔ ${p.name} engaged`);
        break;
      case 'bossDefeated':
        say('☗ Shogun defeated');
        break;
      case 'bossDisengaged':
        say('⚑ Shogun disengaged (leash / death / ghost) → walks home');
        break;
      case 'gate':
        gateMesh.visible = !!p.closed;
        say(p.closed ? '▮ the gate slams shut' : '▯ the gate opens');
        break;
      case 'enemyTelegraph':
        say(`telegraph: ${p.kind} (${(p.duration as number).toFixed(2)} s)`);
        break;
      case 'hit':
        say(`hit ${p.attackerId === player.id ? '→ boss' : '→ you'}: ${(p.damage as number).toFixed(1)} (${p.kind})`);
        break;
      case 'perfectDodge':
        say('perfect dodge!');
        break;
      case 'assassinate':
        say('AMBUSH');
        break;
      case 'playerDied':
        say('you died');
        break;
    }
  });
}

reset();
world.init(level!, stage.scene, stage.renderer); // the level geometry is identical after a reset (Z)

// ---------------------------------------------------------------- POC keys (left hand)
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const ctx = sim.context(emptyInput(), FIXED_DT);
  switch (e.code) {
    case 'KeyT': // scene: back to the Shogun master in the temple hall
      location.search = '?scene=master';
      break;
    case 'Digit1':
    case 'Digit2':
    case 'Digit3': {
      const p = Number(e.code.slice(5)) as 1 | 2 | 3;
      boss.debugForcePhase(p, ctx);
      say(`forced phase ${p}`);
      break;
    }
    case 'KeyG':
      ghost = !ghost;
      boss.debug.ignorePlayer = ghost;
      say(ghost ? 'ghost ON (he ignores you)' : 'ghost OFF');
      break;
    case 'Tab': {
      e.preventDefault();
      const tp = TELEPORTS[tpIndex++ % TELEPORTS.length];
      player.body.reset(tp.pos, tp.pos.y > 0.5 ? null : sim.physics, tp.yaw); // the plunge point stays in the air
      prevPos.delete(player.id);
      cam.snap(player.pos, tp.yaw);
      say(`teleport: ${tp.name}`);
      break;
    }
    case 'KeyB': // greybox characters + POC bars / log  ⇄  ink characters + InkHud
      greybox = !greybox;
      say(greybox ? 'greybox view' : 'ink view');
      break;
    case 'Digit4':
      boss.debugStartAttack('thrust', ctx);
      say('demo: thrust now');
      break;
    case 'Digit5':
      boss.debugStartAttack('upSlash', ctx);
      say('demo: anti-air now');
      break;
    case 'KeyV':
      boss.debugStartAttack('slam', ctx);
      say('demo: slam now');
      break;
    case 'KeyZ':
      reset();
      say('reset');
      break;
  }
});

pocOverlay('Shogun Boss — the legacy brute (old fort)', [
  'T: scene → the Shogun master in the temple hall (the run\'s final boss). This is the legacy brute of the old valley.',
  'Real player + combat kit, ink characters / VFX / HUD over the greybox fort. Click the view to capture the mouse; Esc releases it.',
  'W A S D move (camera-relative) · Space jump — jump the sweep and the shockwave ring · run at the fort wall and JUMP onto it to climb · Space on a wall = wall jump',
  'Shift tap: dodge roll (i-frames: roll THROUGH his attacks and his body) · in the air: air dash · Shift held: sprint',
  `Left click: sword (tap = swipe combo; hold, then release = charge spin; sprinting: rush slash; sliding: leg sweep) · E: throw a shuriken (× ${SHOGUN.shurikenTakenMul} on him) · Q: lock-on · X: Berserk, R: Fire, F: Phase (when unlocked)`,
  `He is a MAJOR enemy — never assassinated. AMBUSH instead: your first hit from behind him (or a drop attack onto him) while he is still dormant deals × ${AMBUSH.damageMul} damage and × ${AMBUSH.bossPoiseMul} poise, once. C or Ctrl: sneak (left click when an Assassinate prompt shows — never on him)`,
  `Tab: teleport (wall top → plunge over his head, still unaware → courtyard → outside → by the south wall to bait a thrust) · 1 / 2 / 3: force phase · G: ghost · Z: reset`,
  'The gate closes behind you when he engages and opens again when he is defeated or disengages (Tab to outside → 6 s leash → he walks home, the gate opens).',
  `Demo attacks now: V slam (${SHOGUN.slam.damage} pips, ${SHOGUN.slam.damageEnraged} when telegraphed in phase 3) · 4 thrust (phase 2+ at ${SHOGUN.thrust.rangeMin}–${SHOGUN.thrust.rangeMax} m; bait him into a wall → wall stun) · 5 anti-air (phase 2+ vs a player above him)`,
  'F1: debug layer — attack volumes on the ground (red outline = wind-up, filled = active; dark ring = shockwave) + boss state / timers · B: greybox characters + POC bars ⇄ ink + HUD',
]);

// ---------------------------------------------------------------- telegraph volumes in the scene
const fx = new THREE.Group();
stage.scene.add(fx);
stage.scene.add(gateMesh);
const outlineMat = new THREE.LineBasicMaterial({ color: 0xc8231c });
const fillMat = new THREE.MeshBasicMaterial({ color: 0xc8231c, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
const ringMat = new THREE.MeshBasicMaterial({ color: 0x151515, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
const LIFT = 0.07;

function clearFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Mesh).geometry.dispose();
  }
}
const pt = (c: Vec3, yaw: number, r: number): THREE.Vector3 => {
  const f = forwardFromYaw(yaw);
  return new THREE.Vector3(c.x + f.x * r, c.y + LIFT, c.z + f.z * r);
};
/** Ground outline + optional fill for a sector (full circle when arc ≥ 2π). */
function sector(c: Vec3, yaw: number, arc: number, r: number, filled: boolean): void {
  const n = Math.max(12, Math.ceil(arc / 0.08));
  const full = arc >= Math.PI * 2 - 1e-6;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) pts.push(pt(c, yaw - arc / 2 + (arc * i) / n, r));
  const center = new THREE.Vector3(c.x, c.y + LIFT, c.z);
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(full ? pts : [center, ...pts, center]), outlineMat));
  if (!filled) return;
  const pos: number[] = [];
  for (let i = 0; i < n; i++) pos.push(center.x, center.y, center.z, pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fx.add(new THREE.Mesh(g, fillMat));
}
function ring(c: Vec3, r: number, thick: number): void {
  const n = 64;
  const ri = Math.max(0, r - thick / 2);
  const ro = r + thick / 2;
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = pt(c, (i / n) * Math.PI * 2, ri);
    const a1 = pt(c, ((i + 1) / n) * Math.PI * 2, ri);
    const b0 = pt(c, (i / n) * Math.PI * 2, ro);
    const b1 = pt(c, ((i + 1) / n) * Math.PI * 2, ro);
    pos.push(a0.x, a0.y, a0.z, b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, a0.x, a0.y, a0.z, b1.x, b1.y, b1.z, a1.x, a1.y, a1.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fx.add(new THREE.Mesh(g, ringMat));
}

/** Ground outline (+ fill) of a capsule lane a→b of half-width r (thrust). */
function lane(a: Vec3, b: Vec3, r: number, filled: boolean): void {
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  const y = boss.pos.y;
  const A = { x: a.x, y, z: a.z };
  const B = { x: b.x, y, z: b.z };
  const pts: THREE.Vector3[] = [];
  const n = 12;
  for (let i = 0; i <= n; i++) pts.push(pt(B, yaw - Math.PI / 2 + (Math.PI * i) / n, r)); // far cap
  for (let i = 0; i <= n; i++) pts.push(pt(A, yaw + Math.PI / 2 + (Math.PI * i) / n, r)); // near cap
  pts.push(pts[0].clone());
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), outlineMat));
  if (!filled) return;
  const pos: number[] = [];
  const c = new THREE.Vector3((A.x + B.x) / 2, y + LIFT, (A.z + B.z) / 2);
  for (let i = 0; i < pts.length - 1; i++) pos.push(c.x, c.y, c.z, pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fx.add(new THREE.Mesh(g, fillMat));
}

function drawFx(): void {
  clearFx();
  const d = boss.debugInfo();
  const a = d.attack;
  if (a?.wedge) {
    const w = a.wedge;
    const feet = { x: w.center.x, y: boss.pos.y, z: w.center.z };
    sector(feet, Math.atan2(w.dir.x, w.dir.z), w.arc, w.radius, a.active);
    if (!a.active) sector(feet, Math.atan2(w.dir.x, w.dir.z), w.arc, w.radius * a.progress, false); // wind-up fills in
  }
  if (a?.sphere) {
    sector(a.sphere.center, 0, Math.PI * 2, a.sphere.radius, a.active);
    if (!a.active) sector(a.sphere.center, 0, Math.PI * 2, a.sphere.radius * a.progress, false);
  }
  if (a?.lane) lane(a.lane.a, a.lane.b, a.lane.radius, a.active);
  for (const r of d.rings) ring(r.center, r.radius, r.thickness);
}

// ---------------------------------------------------------------- overlay
function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, f: number, fg: string, bg = 'rgba(21,21,21,0.25)'): void {
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fg;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, f)), h);
  ctx.strokeStyle = '#151515';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function drawOverlay(ctx: CanvasRenderingContext2D): void {
  const W = stage.width;
  const H = stage.height;
  const hud = buildHudView(sim.actors, player, false);
  const d = boss.debugInfo();
  const info = boss.bossInfo();
  // boss bar (bottom centre): always shown in the POC; dimmed while not engaged
  const bw = Math.min(560, W * 0.6);
  const bx = (W - bw) / 2;
  const by = H - 92;
  ctx.globalAlpha = hud.boss ? 1 : 0.55;
  ctx.fillStyle = '#151515';
  ctx.font = '600 17px "Iowan Old Style", Palatino, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${info.name} — phase ${info.phase}${boss.alive() ? '' : ' — defeated'}${hud.boss ? '' : boss.alive() ? ' (not engaged)' : ''}`, W / 2, by - 8);
  bar(ctx, bx, by, bw, 14, boss.hp() / boss.maxHp(), '#c8231c');
  bar(ctx, bx, by + 19, bw, 7, d.poise / d.poiseMax, '#e3b21c');
  for (const f of [0.6, 0.3]) {
    ctx.fillStyle = '#151515';
    ctx.fillRect(bx + bw * f - 1, by - 2, 2, 18);
  }
  ctx.font = '12px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`HP ${boss.hp().toFixed(1)} / ${boss.maxHp()}`, bx, by + 42);
  ctx.textAlign = 'right';
  const stateText = d.state === 'stun' ? `WALL STUN (× ${SHOGUN.staggerDamageMul} damage)` : d.state === 'stagger' ? `STAGGERED (× ${SHOGUN.staggerDamageMul} damage)` : d.attack?.chained ? 'telegraph (chained sweep)' : d.state;
  ctx.fillText(`poise ${d.poise.toFixed(0)} / ${d.poiseMax}   state ${stateText}`, bx + bw, by + 42);
  ctx.globalAlpha = 1;
  // player pips (top left)
  for (let i = 0; i < hud.maxHp; i++) {
    ctx.beginPath();
    ctx.arc(28 + i * 26, 30, 9, 0, Math.PI * 2);
    ctx.fillStyle = i < hud.hp ? '#c8231c' : 'rgba(21,21,21,0.15)';
    ctx.fill();
    ctx.strokeStyle = '#151515';
    ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#151515';
  ctx.font = '13px monospace';
  const flags = [player.motor.sneaking ? 'SNEAK' : '', player.motor.dodgeInvulnerable ? 'I-FRAMES' : '', ghost ? 'GHOST' : '', hud.charge > 0 ? `charge ${(hud.charge * 100).toFixed(0)}%` : ''].filter(Boolean).join('  ');
  ctx.fillText(flags, 18, 58);
  if (hud.prompt) {
    ctx.font = '600 22px "Iowan Old Style", Palatino, Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c8231c';
    ctx.fillText(hud.prompt, W / 2, H * 0.62);
  }
  if (hud.dead) {
    ctx.font = '600 40px serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#151515';
    ctx.fillText('Fallen', W / 2, H / 2);
  }
  // event log (left)
  ctx.textAlign = 'left';
  ctx.font = '13px monospace';
  const now = performance.now();
  log.forEach((l, i) => {
    ctx.globalAlpha = Math.max(0.25, 1 - (now - l.t) / 8000);
    ctx.fillStyle = '#151515';
    ctx.fillText(l.text, 18, 90 + i * 17);
  });
  ctx.globalAlpha = 1;
}

/** F1 debug layer text (both views): boss state, timers, positions, his anim over his head, the event log. */
function drawDebug(ctx: CanvasRenderingContext2D): void {
  const d = boss.debugInfo();
  const H = stage.height;
  const state = d.state === 'stun' ? `WALL STUN (× ${SHOGUN.staggerDamageMul} dmg)` : d.state === 'stagger' ? `STAGGERED (× ${SHOGUN.staggerDamageMul} dmg)` : d.attack?.chained ? 'telegraph (chained sweep)' : d.state;
  const lines = [
    `boss ${state} t=${d.stateTime.toFixed(2)} phase ${d.phase} hp ${boss.hp().toFixed(0)} poise ${d.poise.toFixed(0)} awareness ${boss.awareness()}${ghost ? '  GHOST' : ''}`,
    `outside courtyard ${d.outside.toFixed(1)} s (leash ${6} s) · player out of reach overhead ${d.unreachable.toFixed(1)} s${d.unreachable >= 4 ? ' → waiting below' : ''}`,
    `player ${player.motor.mode} hp ${player.hp()} pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}`,
  ];
  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#151515';
  ctx.font = '12px monospace';
  lines.forEach((l, k) => ctx.fillText(l, 18, H - 170 + k * 15));
  if (!greybox) {
    const now = performance.now();
    log.slice(-6).forEach((l, k) => {
      ctx.globalAlpha = Math.max(0.25, 1 - (now - l.t) / 8000);
      ctx.fillText(l.text, 18, 120 + k * 15);
    });
    ctx.globalAlpha = 1;
  }
  const p = stage.project({ x: boss.pos.x, y: boss.pos.y + 3.4, z: boss.pos.z });
  if (p.visible) {
    ctx.textAlign = 'center';
    ctx.fillText(boss.view().anim, p.x, p.y);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- loop
const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    sim.step(i, FIXED_DT * scale);
    gates.step();
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    const t = sim.time;
    cam.shake = vfx.shakeOffset(); // InkVfx turns `shake` events into the camera offset (render-only)
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const projectiles = sim.projectiles.map((p) => p.view());
    if (greybox) {
      chars.sync(views);
      chars.syncProjectiles(projectiles);
      ink.sync([], frameDt, t);
      ink.syncProjectiles([], frameDt, t);
    } else {
      chars.sync([]);
      chars.syncProjectiles([]);
      ink.sync(views, frameDt, t);
      ink.syncProjectiles(projectiles, frameDt, t);
    }
    vfx.update(frameDt, views, t);
    fx.visible = debug;
    if (debug) drawFx();
    world.update();
    hud.update(frameDt, buildHudView(sim.actors, player, false));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    if (greybox) drawOverlay(ctx);
    else hud.draw(ctx, stage.width, stage.height, t, stage.project);
    if (debug) drawDebug(ctx);
  },
});
loop.start();
