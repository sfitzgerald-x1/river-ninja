// POC: THE HOLLOW RONIN on the REAL game stack (createPlayer + createCombatKit, ink characters / VFX / HUD) in a 32 × 32 m
// graveyard: low grave stones, two broken walls. Scene 1: the Ronin alone. Scene 2 (T): the Ronin with his three
// phantoms. All controls are left-hand keys or mouse clicks (user rule). F1 shows his POISED / EXPOSED state and timer,
// the last evade's candidate points, the real and fake portals, the iai dash line, and the squad's teleport lock.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { GameEvents, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja, squadFor } from '../../mechanics/enemies';
import { createPhantom, teleportLockHolder } from '../../mechanics/phantom';
import { createPlayer, type Player } from '../../mechanics/player';
import { createHollowRonin, isHollowRonin, type HollowRonin } from '../../mechanics/ronin';
import { RONIN_HP } from '../../mechanics/ronin/ronin';
import { graveyard, GROUP, roninSpawns } from '../../mechanics/ronin/testkit';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { RONIN } from '../../mechanics/shared/tuning';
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

/** Screenshot aid: ?freeze=step|dash|feint|evade starts it at you and pauses mid-tell (evade: mid-teleport, then exposed). */
type Freeze = 'step' | 'dash' | 'feint' | 'evade';
const FREEZE = new URLSearchParams(location.search).get('freeze') as Freeze | null;
let frozen = false;
let freezeArmed = !!FREEZE;

const SCENES = [
  { name: 'the Hollow Ronin alone', phantoms: 0 },
  { name: 'the Hollow Ronin with his three phantoms', phantoms: 3 },
];
let scene = 0;

let level: Level;
let sim: Sim;
let player: Player;
let ronin: HollowRonin;
let debug = true;
let greybox = false;
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
let slowT = 0;
let slowScale = 1;
let slowMo = false;

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 10) log.shift();
}

function reset(): void {
  level = graveyard();
  level.spawns.enemies = roninSpawns(SCENES[scene].phantoms);
  sim = new Sim(level);
  const kit = createCombatKit();
  const start = FREEZE === 'dash' ? { x: 0, y: 0.02, z: -5 } : FREEZE ? { x: 0, y: 0.02, z: -1.5 } : { x: 0, y: 0.02, z: -12 };
  player = createPlayer({ spawn: start, yaw: 0, combat: kit.combat });
  sim.add(player);
  spawnEnemies(level, { shogun: createHollowRonin, ninja: byClass({ blade: createNinja, phantom: createPhantom }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  ronin = sim.actors.find(isHollowRonin) as HollowRonin;
  vfx.attach(sim.events);
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  frozen = false;
  freezeArmed = !!FREEZE;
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
    switch (type as string) {
      case 'enemyTelegraph':
        if (p.enemyId === ronin.id) say(`RONIN: ${p.kind === 'leap' ? (ronin.debug().attack === 'feint' ? 'FEINT (three portals)' : 'STEP-STRIKE') : 'IAI DASH'} (${(p.duration as number).toFixed(2)} s)`);
        else say(`${p.enemyId}: ${p.kind} (${(p.duration as number).toFixed(2)} s)`);
        break;
      case 'teleport':
        if (p.actorId === ronin.id && p.phase === 'vanish' && ronin.debug().state === 'evade') say('RONIN: EVADES — now he is EXPOSED');
        break;
      case 'hit':
        if (p.attackerId === player.id && p.targetId === ronin.id) say(`you hit the Ronin: ${(p.damage as number).toFixed(1)}`);
        else if (p.targetId === player.id) say(`hit → you: ${p.damage} (${p.kind})`);
        if (p.killed && p.attackerId === player.id) say(`${p.targetId === ronin.id ? 'THE HOLLOW RONIN' : p.targetId} falls`);
        break;
      case 'bossEngaged':
        say('The Hollow Ronin draws');
        break;
      case 'bossPhase':
        say('phase 2: his FEINTS begin');
        break;
      case 'perfectDodge':
        say('perfect dodge! — hit him now');
        break;
      case 'playerDied':
        say('you died');
        break;
    }
  });
  say(`scene: ${SCENES[scene].name}`);
}

reset();
world.init(level!, stage.scene, stage.renderer);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const ctx = () => sim.context(input.sample(0), FIXED_DT);
  switch (e.code) {
    case 'KeyT':
      scene = (scene + 1) % SCENES.length;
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
    case 'Digit2':
      ronin.debugSetPhase(ctx(), 2);
      break;
    case 'Digit4':
      if (!ronin.debugStartAttack('step', ctx())) say('(step-strike not possible now)');
      break;
    case 'Digit5':
      if (!ronin.debugStartAttack('dash', ctx())) say('(dash not possible now: needs ≥ ' + RONIN.iaiDash.minRange + ' m and the squad spacing)');
      break;
    case 'Digit6':
      ronin.debugSetPhase(ctx(), 2);
      if (!ronin.debugStartAttack('feint', ctx())) say('(feint not possible now)');
      break;
  }
});

pocOverlay('The Hollow Ronin', [
  'Real player + combat kit, ink characters / VFX / HUD in a graveyard (grave stones, two broken walls). Click the view to capture the mouse; Esc releases it.',
  `He is POISED: any hit that would land (sword, spin, shuriken, drop, a burst) makes him EVADE untouched — a ${RONIN.evade.time} s teleport ${RONIN.evade.distanceMin}–${RONIN.evade.distanceMax} m away. For ${RONIN.exposed} s after ANY teleport of his own, and in every recovery, he is EXPOSED: no evade, damage × ${RONIN.exposedDamageMul}. Two quick hits work: one forces the evade, the next (a shuriken at his arrival, a sprint to him) lands. Careful: right after an evade he counter-attacks.`,
  `STEP-STRIKE: he vanishes, a portal opens behind / beside you (${RONIN.stepStrike.tell} s tell), one cut (${RONIN.stepStrike.damage} hearts) — roll, then hit him. IAI DASH from ≥ ${RONIN.iaiDash.minRange} m: a sheathed ${RONIN.iaiDash.telegraph} s tell, then a ${RONIN.iaiDash.distance} m line (${RONIN.iaiDash.damage} hearts) — roll sideways. Below ${Math.round(RONIN.feint.belowHpFrac * 100)} % HP: FEINTS — three portals, only the real one fills with ink.`,
  'W A S D move (camera-relative) · Space jump · Shift tap: dodge roll (i-frames) · Shift held: sprint · Ctrl hold / C toggle: sneak · jump onto walls to climb',
  'Left click: sword (tap = swipe combo; hold, then release = charge spin; sprinting: rush slash; sliding: leg sweep) · E: throw a shuriken · Q: lock-on · X / R / F: abilities (when unlocked)',
  'T: scene (alone ⇄ with three phantoms) · Z: reset · 2: phase 2 · 4: step-strike now · 5: iai dash now · 6: feint now · B: greybox ⇄ ink · G: (debug) slow motion × 0.2 · F1: debug (poised / exposed, evade candidates, portals, dash line, squad lock)',
]);

// ---------------------------------------------------------------- debug layer (scene)
const fx = new THREE.Group();
stage.scene.add(fx);
const lineMat = (color: number, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
const MAT = { real: lineMat(0x1d3f8a), fake: lineMat(0x8aa0c8, 0.7), dash: lineMat(0xc8231c), ok: lineMat(0x2e8b3a, 0.8), bad: lineMat(0xc8231c, 0.45), evade: lineMat(0x1d3f8a) };

function clearFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Line).geometry.dispose();
  }
}
function polyline(pts: Vec3[], mat: THREE.LineBasicMaterial): void {
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z))), mat));
}
function ring(c: Vec3, r: number, mat: THREE.LineBasicMaterial, n = 32): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    pts.push({ x: c.x + Math.sin(t) * r, y: c.y + 0.06, z: c.z + Math.cos(t) * r });
  }
  polyline(pts, mat);
}
function drawFx(): void {
  clearFx();
  if (!ronin.alive()) return;
  const d = ronin.debug();
  for (const c of d.evadeCandidates) ring(c.pos, 0.12, c.ok ? MAT.ok : MAT.bad, 8);
  if (d.evadeTo) ring(d.evadeTo, 0.6, MAT.evade);
  if (d.portal) ring(d.portal, 0.7, MAT.real);
  for (const f of d.fakePortals) ring(f, 0.7, MAT.fake);
  if (d.dashLine) {
    const { a, b } = d.dashLine;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const s = { x: (dz / l) * RONIN.iaiDash.halfWidth, z: (-dx / l) * RONIN.iaiDash.halfWidth };
    const y = a.y + 0.06;
    polyline(
      [
        { x: a.x + s.x, y, z: a.z + s.z },
        { x: b.x + s.x, y, z: b.z + s.z },
        { x: b.x - s.x, y, z: b.z - s.z },
        { x: a.x - s.x, y, z: a.z - s.z },
        { x: a.x + s.x, y, z: a.z + s.z },
      ],
      MAT.dash,
    );
  }
}

function drawDebugText(ctx: CanvasRenderingContext2D): void {
  const Hh = stage.height;
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'left';
  const d = ronin.debug();
  const holder = teleportLockHolder(squadFor(sim.physics, GROUP));
  const lines = [
    `RONIN ${ronin.alive() ? d.state : 'DEAD'} ${d.stateT.toFixed(2)} s · ${d.exposed ? `EXPOSED ${d.exposedT > 0 ? d.exposedT.toFixed(2) + ' s' : '(recovery)'}` : d.poised ? 'POISED' : '—'} · hp ${ronin.hp().toFixed(0)}/${RONIN_HP} · poise ${d.poise.toFixed(0)}/${RONIN.poise} · phase ${d.phase} · evades ${d.evades}${d.lostPlayer ? ' · LOST YOU (phased)' : ''}`,
    `squad teleport lock: ${holder === null ? 'free' : holder === ronin.id ? 'RONIN' : `phantom ${holder}`}`,
    `player ${player.motor.mode} hp ${player.hp()}${slowMo ? ' · SLOW × 0.2' : ''}`,
  ];
  const p = stage.project({ x: ronin.pos.x, y: ronin.pos.y + 2.25, z: ronin.pos.z });
  if (p.visible && ronin.alive()) {
    ctx.textAlign = 'center';
    ctx.fillStyle = d.exposed ? '#c8231c' : '#1d3f8a';
    ctx.fillText(d.exposed ? `EXPOSED${d.exposedT > 0 ? ' ' + d.exposedT.toFixed(2) : ''}` : d.poised ? 'POISED' : d.state, p.x, p.y);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#151515';
  }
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
    if (FREEZE && ronin.alive()) {
      const c = sim.context(i, FIXED_DT);
      if (freezeArmed && sim.time > 0.6) {
        if (FREEZE === 'evade') {
          ronin.notice(c, { ...player.pos }, 'boss');
          sim.step(i, FIXED_DT);
          // a shuriken-like hit on him: he evades
          const res = ronin.receiveHit({ attackerId: player.id, kind: 'shuriken', damage: 6, knockback: { x: 0, y: 0, z: 0 }, pos: { ...ronin.pos }, heavy: false }, c);
          freezeArmed = !(res as { evaded?: boolean }).evaded;
        } else {
          if (FREEZE === 'feint') ronin.debugSetPhase(c, 2);
          freezeArmed = !ronin.debugStartAttack(FREEZE, c);
        }
        if (!freezeArmed) say(`(freeze) ${FREEZE}`);
      }
      const st = ronin.debug();
      const mid =
        (FREEZE === 'evade' && st.state === 'evade' && st.stateT >= RONIN.evade.time * 0.6) ||
        (FREEZE === 'dash' && st.state === 'dashWindup' && st.stateT >= RONIN.iaiDash.telegraph * 0.5) ||
        ((FREEZE === 'step' || FREEZE === 'feint') && st.state === 'stepTell' && st.stateT >= (FREEZE === 'feint' ? RONIN.feint.tell : RONIN.stepStrike.tell) * 0.6);
      if (!freezeArmed && mid) {
        frozen = true;
        cam.snap(player.pos, Math.atan2(ronin.pos.x - player.pos.x, ronin.pos.z - player.pos.z) - 0.9);
        say(`frozen mid-${FREEZE} — reload without ?freeze to play`);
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
