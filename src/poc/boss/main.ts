// POC: Shogun boss fight (3D greybox) in the test range's fort "Test Keep".
// Player = StubPlayer + a POC-local test attack (./testCombat). Boss = createShogun via spawnEnemies.
// All controls are left-hand keys or mouse clicks (user rule).
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { GameEvents, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { forwardFromYaw } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createShogun, type Shogun } from '../../mechanics/boss';
import { buildHudView, isBossActor, spawnEnemies } from '../../mechanics/shared/enemy';
import { stubShuriken, StubPlayer } from '../../mechanics/shared/testing/stubs';
import { PLAYER_START, TELEPORTS } from './teleports';
import { createTestCombat } from './testCombat';

const stage = createStage();
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
const world = new GreyboxWorld();
const chars = new GreyboxCharacters();
chars.init(stage.scene);


let level: Level;
let sim: Sim;
let player: StubPlayer;
let boss: Shogun;
let ghost = false;
let debug = false;
let tpIndex = 0;
const log: { text: string; t: number }[] = [];
const prevPos = new Map<number, Vec3>();
let slowT = 0;
let slowScale = 1;
let trauma = 0;

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 9) log.shift();
}

function reset(): void {
  level = makeTestLevel();
  sim = new Sim(level);
  player = new StubPlayer({ spawn: PLAYER_START, yaw: 0, combat: createTestCombat() });
  sim.add(player); // player FIRST
  spawnEnemies(level, { shogun: createShogun }, { shuriken: stubShuriken }, (a) => sim.add(a)); // only the shogun (no ninja factory here)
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
  sim.events.on('shake', (e) => (trauma = Math.min(1, trauma + e.trauma)));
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
    case 'KeyT': {
      const tp = TELEPORTS[tpIndex++ % TELEPORTS.length];
      player.pos.x = tp.pos.x;
      player.pos.y = tp.pos.y;
      player.pos.z = tp.pos.z;
      player.vel.x = player.vel.y = player.vel.z = 0;
      player.yaw = tp.yaw;
      prevPos.delete(player.id);
      cam.snap(player.pos, tp.yaw);
      say(`teleport: ${tp.name}`);
      break;
    }
    case 'KeyQ': // left-hand alternative to F1 (this POC has no lock-on)
      debug = !debug;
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

pocOverlay('Shogun Boss', [
  'Click the view to capture the mouse (look around); Esc releases it.',
  'W A S D move · Space jump (jump the sweep and the shockwave ring)',
  'Shift tap: dodge roll (i-frames pass through attacks) · Shift hold or X: sprint',
  'Left click or F: attack (hold ≥ 0.6 s + release = heavy)',
  'C or Ctrl: sneak, then E behind him — or from the wall top / a plunge — before he notices = ambush (30 %)',
  'T: teleport (wall top → plunge over his head, still unaware: press E while falling → courtyard → outside → by the south wall to bait a thrust) · 1 / 2 / 3: force phase · G: ghost · Z: reset',
  'Demo attacks now: V slam · 4 thrust (phase 2+ at 5–13 m; bait him into a wall → wall stun) · 5 anti-air (phase 2+ vs a player above him)',
  'Red outline = telegraph (wind-up), filled = active: sweep wedge, slam circle, thrust dash lane, anti-air sphere (drawn at its height); dark ring = shockwave. F1 or Q: debug text',
]);

// ---------------------------------------------------------------- telegraph volumes in the scene
const fx = new THREE.Group();
stage.scene.add(fx);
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

function drawOverlay(): void {
  const ctx = stage.beginOverlay();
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
  const stateText = d.state === 'stun' ? 'WALL STUN (× 1.5 damage)' : d.state === 'stagger' ? 'STAGGERED (× 1.5 damage)' : d.attack?.chained ? 'telegraph (chained sweep)' : d.state;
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
  const flags = [player.sneaking ? 'SNEAK' : '', player.dodgeInvulnerable ? 'I-FRAMES' : '', ghost ? 'GHOST' : '', hud.charge > 0 ? `charge ${(hud.charge * 100).toFixed(0)}%` : ''].filter(Boolean).join('  ');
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
  if (debug) {
    const lines = [
      `boss state ${d.state} t=${d.stateTime.toFixed(2)} outside=${d.outside.toFixed(1)}s awareness=${boss.awareness()}`,
      `boss pos ${boss.pos.x.toFixed(1)}, ${boss.pos.y.toFixed(1)}, ${boss.pos.z.toFixed(1)} yaw ${boss.yaw.toFixed(2)}`,
      `player pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)} mode ${player.mode} hp ${player.hp()}`,
    ];
    ctx.font = '12px monospace';
    lines.forEach((s, i) => ctx.fillText(s, 18, H - 150 + i * 15));
  }
  // marker over the boss when off-screen-ish: show his anim
  const s = stage.project({ x: boss.pos.x, y: boss.pos.y + 3.4, z: boss.pos.z });
  if (s.visible) {
    ctx.textAlign = 'center';
    ctx.font = '12px monospace';
    ctx.fillStyle = '#151515';
    ctx.fillText(boss.view().anim, s.x, s.y);
  }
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
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const k = trauma * trauma * 0.45;
    cam.shake = { x: (Math.random() * 2 - 1) * k, y: (Math.random() * 2 - 1) * k, z: (Math.random() * 2 - 1) * k };
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    chars.sync(views);
    drawFx();
    world.update();
    stage.renderer.render(stage.scene, stage.camera);
    drawOverlay();
  },
});
loop.start();
