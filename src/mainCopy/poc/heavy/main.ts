// POC: the HEAVY SAMURAI on the REAL game stack (createPlayer + createCombatKit, ink characters / VFX / HUD over the
// greybox test range). Scenario 1: one heavy alone on the meadow. Scenario 2 (T): the fort's front gate guarded by two
// heavies and two blades in one squad. All controls are left-hand keys or mouse clicks (user rule). F1 shows each
// heavy's attack volume during its wind-up (outline) and strike (solid), its poise, its anti-spam counter and leash.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { EnemySpawn, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { forwardFromYaw } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy, isHeavy, type HeavyActor, type HeavyAttack } from '../../mechanics/heavy';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { HEAVY, AMBUSH } from '../../mechanics/shared/tuning';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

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
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();

/** Screenshot aid: ?freeze=cleave|sweep|thrust starts that strike at you and pauses half-way through its wind-up. */
const FREEZE = new URLSearchParams(location.search).get('freeze') as HeavyAttack | null;
let frozen = false;
let freezeArmed = !!FREEZE;

interface Scenario {
  name: string;
  player: Vec3;
  yaw: number;
  spawns: EnemySpawn[];
}
const S = (id: number, cls: 'heavy' | 'blade', x: number, z: number, yaw: number): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: { x, y: 0, z }, yaw, groupId: 70 });
const SCENARIOS: Scenario[] = [
  { name: 'one heavy on the meadow', player: { x: 0, y: 0.02, z: 8 }, yaw: 0, spawns: [S(701, 'heavy', 0, 20, Math.PI)] },
  {
    name: 'the fort gate: two heavies + two blades',
    player: { x: 0, y: 0.02, z: 128 },
    yaw: 0,
    spawns: [S(701, 'heavy', -1.8, 146.5, Math.PI), S(702, 'heavy', 1.8, 146.5, Math.PI), S(711, 'blade', -5, 143, Math.PI), S(712, 'blade', 5, 143, Math.PI)],
  },
];
let scenario = 0;

let level: Level;
let sim: Sim;
let player: Player;
let debug = true;
let greybox = false;
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
let slowT = 0;
let slowScale = 1;
let slowMo = false; // G: debug slow motion (sim × 0.2)

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 9) log.shift();
}

function reset(): void {
  const sc = SCENARIOS[scenario];
  level = makeTestLevel();
  level.spawns.enemies = sc.spawns.map((s) => ({ ...s, pos: { ...s.pos } }));
  sim = new Sim(level);
  const kit = createCombatKit();
  const start = FREEZE ? { x: 0, y: 0.02, z: 20 - (FREEZE === 'thrust' ? 5 : 2.3) } : sc.player;
  player = createPlayer({ spawn: start, yaw: sc.yaw, combat: kit.combat });
  sim.add(player);
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, heavy: createHeavy }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  vfx.attach(sim.events);
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  frozen = false;
  freezeArmed = !!FREEZE;
  cam.snap(player.pos, sc.yaw);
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
      case 'enemyTelegraph':
        say(`${p.enemyId}: ${p.kind === 'slam' ? 'CLEAVE' : p.kind === 'slash' ? 'SHOVE' : String(p.kind).toUpperCase()} (${(p.duration as number).toFixed(2)} s)`);
        break;
      case 'hit':
        say(`hit ${p.attackerId === player.id ? '→ enemy' : '→ you'}: ${(p.damage as number).toFixed(1)} (${p.kind}${p.attackerId === player.id ? '' : (p.damage as number) === 0 ? ', shoved' : ''})`);
        if (p.killed && p.attackerId === player.id) say(`${p.targetId} down`);
        break;
      case 'awareness':
        if (p.level === 'alert') say(`${p.enemyId}: ALERT (${p.reason})`);
        break;
      case 'perfectDodge':
        say('perfect dodge!');
        break;
      case 'playerDied':
        say('you died');
        break;
    }
  });
  say(`scenario: ${sc.name}`);
}

reset();
world.init(level!, stage.scene, stage.renderer);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyT':
      scenario = (scenario + 1) % SCENARIOS.length;
      reset();
      break;
    case 'KeyG':
      slowMo = !slowMo;
      say(slowMo ? 'slow motion × 0.2' : 'normal speed');
      break;
    case 'KeyB':
      greybox = !greybox;
      say(greybox ? 'greybox view' : 'ink view');
      break;
    case 'KeyZ':
      reset();
      say('reset');
      break;
  }
});

pocOverlay('Heavy Samurai', [
  'Real player + combat kit, ink characters / VFX / HUD over the greybox test range. Click the view to capture the mouse; Esc releases it.',
  `The HEAVY: slow (walks ${HEAVY.walkSpeed} m/s, turns slowly), armoured (damage × ${HEAVY.damageTaken}, shuriken × ${HEAVY.shurikenTaken}), never flinches, ${HEAVY.hp} HP, poise ${HEAVY.poise}. Every strike costs ${HEAVY.damage} hearts: CLEAVE (${HEAVY.cleave.telegraph} s tell, a narrow overhead line — sidestep), SWEEP (${HEAVY.sweep.telegraph} s, waist-high ${HEAVY.sweep.arcDeg}° — roll through or jump), THRUST (${HEAVY.thrust.telegraph} s, a ${HEAVY.thrust.lunge} m lunge from ${HEAVY.thrust.minRange}–${HEAVY.thrust.maxRange} m — roll sideways).`,
  `Mashing does not work: swipes during its wind-up do not break its poise, and ${HEAVY.spamHits} light hits in ${HEAVY.spamWindow} s get you SHOVED out (${HEAVY.shove.telegraph} s tell, dodgeable). Punish its long recoveries, break its poise with a charge spin (stagger ${HEAVY.staggerTime} s, damage × ${HEAVY.staggeredTaken}), get behind it (it turns slowly), or AMBUSH it while it is unaware (your first hit from behind, or a drop attack: double damage and a stagger).`,
  `W A S D move (camera-relative) · Space jump · Shift tap: dodge roll (i-frames) · Shift held: sprint · Ctrl hold / C toggle: sneak (left click when an Assassinate prompt shows; the heavy is a MAJOR: never assassinated — your first hit from behind, or a drop attack, while it is unaware is an AMBUSH: × ${AMBUSH.damageMul} damage + a poise break) · jump onto walls to climb`,
  'Left click: sword (tap = swipe combo; hold, then release = charge spin; sprinting: rush slash; sliding: leg sweep — buckles it unless it is winding up) · E: throw a shuriken · Q: lock-on · X: Berserk, R: Fire, F: Phase (when unlocked)',
  'T: scenario (one heavy ⇄ the fort gate: two heavies + two blades) · Z: reset · B: greybox characters ⇄ ink · G: (debug) slow motion × 0.2 · F1: debug (attack volumes, poise / spam counter / leash)',
]);

// ---------------------------------------------------------------- debug layer (scene)
const fx = new THREE.Group();
stage.scene.add(fx);
const windMat = new THREE.LineBasicMaterial({ color: 0xc8231c });
const leashMat = new THREE.LineBasicMaterial({ color: 0x2a5fa8, transparent: true, opacity: 0.45 });
const activeMat = new THREE.MeshBasicMaterial({ color: 0xc8231c, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });

function clearFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Mesh).geometry.dispose();
  }
}
function polyline(pts: Vec3[], mat: THREE.LineBasicMaterial): void {
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z))), mat));
}
function filled(pts: Vec3[]): void {
  // a fan from the first point (convex outlines only)
  const pos: number[] = [];
  for (let i = 1; i + 1 < pts.length; i++) pos.push(pts[0].x, pts[0].y, pts[0].z, pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fx.add(new THREE.Mesh(g, activeMat));
}
function drawFx(): void {
  clearFx();
  for (const a of sim.actors) {
    if (!isHeavy(a) || !a.alive()) continue;
    const h = a as HeavyActor;
    const d = h.debug();
    const gy = h.pos.y + 0.06;
    // leash around its post
    const ring: Vec3[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      ring.push({ x: d.post.x + Math.sin(t) * HEAVY.guardLeash, y: d.post.y + 0.05, z: d.post.z + Math.cos(t) * HEAVY.guardLeash });
    }
    polyline(ring, leashMat);
    if (!d.volume) continue;
    let outline: Vec3[] = [];
    if (d.volume.wedge) {
      const w = d.volume.wedge;
      const base = Math.atan2(w.dir.x, w.dir.z);
      outline.push({ x: w.center.x, y: gy, z: w.center.z });
      for (let i = 0; i <= 24; i++) {
        const t = base - w.arc / 2 + (w.arc * i) / 24;
        outline.push({ x: w.center.x + Math.sin(t) * w.radius, y: gy, z: w.center.z + Math.cos(t) * w.radius });
      }
    } else if (d.volume.line) {
      const l = d.volume.line;
      const dx = l.b.x - l.a.x;
      const dz = l.b.z - l.a.z;
      const len = Math.hypot(dx, dz) || 1;
      const side = { x: (dz / len) * l.radius, z: (-dx / len) * l.radius };
      outline = [
        { x: l.a.x + side.x, y: gy, z: l.a.z + side.z },
        { x: l.b.x + side.x, y: gy, z: l.b.z + side.z },
        { x: l.b.x - side.x, y: gy, z: l.b.z - side.z },
        { x: l.a.x - side.x, y: gy, z: l.a.z - side.z },
      ];
    }
    if (outline.length) {
      polyline([...outline, outline[0]], windMat);
      if (d.action === 'active') filled(outline);
    }
    void forwardFromYaw;
  }
}

function drawDebugText(ctx: CanvasRenderingContext2D): void {
  const Hh = stage.height;
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'left';
  const lines: string[] = [];
  for (const a of sim.actors) {
    if (!isHeavy(a)) continue;
    const h = a as HeavyActor;
    const d = h.debug();
    lines.push(
      `heavy ${a.id}: ${a.alive() ? d.awareness : 'DEAD'} ${d.action}${d.attack ? ` ${d.attack}` : ''}${d.action !== 'none' ? ` ${d.actionT.toFixed(2)} s` : ''} · hp ${a.hp().toFixed(0)}/${HEAVY.hp} · poise ${d.poise.toFixed(0)}/${HEAVY.poise} · spam ${d.spam}/${HEAVY.spamHits} · cooldown ${d.cooldown.toFixed(1)} · leash ${d.leashOut > 0 ? `OUT ${d.leashOut.toFixed(1)} s` : 'in'}${d.holdsMelee ? ' · melee token' : ''}`,
    );
    // a poise bar over its head
    const p = stage.project({ x: a.pos.x, y: a.pos.y + HEAVY.height + 0.35, z: a.pos.z });
    if (p.visible && a.alive()) {
      ctx.fillStyle = 'rgba(21,21,21,0.25)';
      ctx.fillRect(p.x - 30, p.y, 60, 5);
      ctx.fillStyle = d.action === 'stagger' ? '#c8231c' : '#2a5fa8';
      ctx.fillRect(p.x - 30, p.y, (60 * d.poise) / HEAVY.poise, 5);
      ctx.fillStyle = '#151515';
      ctx.textAlign = 'center';
      ctx.fillText(`${a.view().anim}${a.view().telegraph ? ` (${a.view().telegraph})` : ''}${d.spam ? ` spam ${d.spam}` : ''}`, p.x, p.y - 4);
      ctx.textAlign = 'left';
    }
  }
  lines.push(`player ${player.motor.mode} hp ${player.hp()} pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}${slowMo ? ' · SLOW × 0.2' : ''}`);
  lines.forEach((l, k) => ctx.fillText(l, 18, Hh - 30 - (lines.length - k) * 15));
  const now = performance.now();
  log.forEach((l, k) => {
    ctx.globalAlpha = Math.max(0.25, 1 - (now - l.t) / 8000);
    ctx.fillText(l.text, 18, 110 + k * 15);
  });
  ctx.restore();
}

// ---------------------------------------------------------------- loop
const loop = new Loop({
  step(dt) {
    const i: InputState = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    if (frozen) return;
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    sim.step(i, FIXED_DT * scale * (slowMo ? 0.2 : 1));
    if (FREEZE) {
      const h = sim.actors.find(isHeavy) as HeavyActor | undefined;
      if (h && freezeArmed && sim.time > 0.5) {
        freezeArmed = !h.debugStartAttack(FREEZE, sim.context(i, FIXED_DT));
        if (!freezeArmed) say(`(freeze) ${h.id}: ${FREEZE}`);
      }
      const def = { cleave: HEAVY.cleave, sweep: HEAVY.sweep, thrust: HEAVY.thrust, shove: HEAVY.shove }[FREEZE];
      if (h && !freezeArmed && h.debug().action === 'windup' && h.debug().actionT >= def.telegraph * 0.5) {
        frozen = true;
        // look across the two of them from the side, so the player's body does not hide the heavy
        cam.snap(player.pos, Math.atan2(h.pos.x - player.pos.x, h.pos.z - player.pos.z) - 1.0);
        say(`frozen mid-${FREEZE} wind-up — reload without ?freeze to play`);
      }
    }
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
    const t = sim.time;
    cam.shake = vfx.shakeOffset();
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
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    if (debug) drawDebugText(ctx);
  },
});
loop.start();
