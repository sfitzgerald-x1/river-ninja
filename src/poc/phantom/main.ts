// POC: the PHANTOM ninja class on the REAL game stack (createPlayer + createCombatKit, ink characters / VFX / HUD over
// the greybox test range). Two phantoms and a blade share one squad on the meadow. After spotting you a phantom vanishes
// in an ink swipe and leaps out of a portal from somewhere you are not looking. All controls are left-hand keys or mouse
// clicks (user rule). F1 shows the appear-point search: every candidate (green = valid, coloured = rejected by reason),
// the view cone the search used and the chosen point.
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
import { createPhantom, isPhantom, playerView, type AppearReject, type PhantomActor } from '../../mechanics/phantom';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { PHANTOM } from '../../mechanics/shared/tuning';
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

/** Where T puts the player (cycles). */
const TELEPORTS: { name: string; pos: Vec3; yaw: number }[] = [
  { name: 'meadow', pos: { x: 0, y: 0.02, z: 10 }, yaw: 0 },
  { name: 'by the crates', pos: { x: 6.5, y: 0.02, z: 28 }, yaw: 0 },
  { name: 'fort courtyard', pos: { x: 0, y: 0.02, z: 165 }, yaw: 0 },
  { name: 'tower roof', pos: { x: 17, y: 12.62, z: 187 }, yaw: Math.PI },
];
/** Debug / screenshot aid: ?freeze=tell|leap pauses the sim with the camera on the first phantom to reach the middle of that
 *  phase (the player starts near the squad so it is spotted at once). */
const FREEZE = new URLSearchParams(location.search).get('freeze') as 'tell' | 'leap' | null;
let frozen = false;
const PLAYER_START: Vec3 = FREEZE ? { x: 0, y: 0.02, z: 13 } : { x: 0, y: 0.02, z: 4 };

/** Two phantoms and a blade, one squad, on the meadow ahead of the start. */
const SQUAD: EnemySpawn[] = [
  { id: 601, kind: 'ninja', class: 'phantom', pos: { x: -4, y: 0, z: 22 }, yaw: Math.PI, groupId: 60, patrol: [{ x: -4, y: 0, z: 22 }, { x: -8, y: 0, z: 30 }] },
  { id: 602, kind: 'ninja', class: 'phantom', pos: { x: 5, y: 0, z: 24 }, yaw: Math.PI, groupId: 60 },
  { id: 603, kind: 'ninja', class: 'blade', pos: { x: 1, y: 0, z: 26 }, yaw: Math.PI, groupId: 60 },
];

let level: Level;
let sim: Sim;
let player: Player;
let lastInput: InputState | null = null;
let debug = true;
let greybox = false;
let tpIndex = 0;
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
  level = makeTestLevel();
  level.spawns.enemies = SQUAD.map((s) => ({ ...s, pos: { ...s.pos } }));
  sim = new Sim(level);
  const kit = createCombatKit();
  player = createPlayer({ spawn: PLAYER_START, yaw: 0, combat: kit.combat });
  // POC shim: publish the camera of the last input (PlayerActor.camera?, read by perception.inPlayerView) — the real
  // Player does not implement it yet; without it the phantom's "out of view" test falls back to the body's yaw.
  (player as unknown as { camera(): { pos: Vec3; yaw: number } | null }).camera = () => (lastInput ? { pos: { ...lastInput.cameraPos }, yaw: lastInput.cameraYaw } : null);
  sim.add(player);
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, phantom: createPhantom }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  vfx.attach(sim.events);
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  tpIndex = 0;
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
      case 'teleport':
        say(`${p.actorId}: ${p.phase} (${(p.duration as number).toFixed(2)} s)`);
        break;
      case 'enemyTelegraph':
        say(`${p.enemyId}: telegraph ${p.kind} (${(p.duration as number).toFixed(2)} s)`);
        break;
      case 'hit':
        say(`hit ${p.attackerId === player.id ? '→ enemy' : '→ you'}: ${(p.damage as number).toFixed(0)} (${p.kind})`);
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
}

reset();
world.init(level!, stage.scene, stage.renderer);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyT': {
      const tp = TELEPORTS[tpIndex++ % TELEPORTS.length];
      player.body.reset(tp.pos, sim.physics, tp.yaw);
      prevPos.delete(player.id);
      cam.snap(player.pos, tp.yaw);
      say(`teleport: ${tp.name}`);
      break;
    }
    case 'KeyV': {
      // debug aid: turn the camera toward the active phantom's chosen appear point (it is chosen OUT of view, so you
      // would normally not see the portal open; the point is fixed at the vanish, so looking at it changes nothing)
      const ph = (sim.actors.filter(isPhantom) as PhantomActor[]).find((a) => a.debug().seq !== 'none' && a.debug().appearAt);
      const to = ph?.debug().appearAt;
      if (to) {
        cam.snap(player.pos, Math.atan2(to.x - player.pos.x, to.z - player.pos.z));
        say(`camera → phantom ${ph!.id}'s portal`);
      }
      break;
    }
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

pocOverlay('Phantom Ninja', [
  'Real player + combat kit, ink characters / VFX / HUD over the greybox test range: two PHANTOMS and a blade in one squad on the meadow. Click the view to capture the mouse; Esc releases it.',
  `After spotting you a phantom vanishes (${PHANTOM.vanishTime} s), is gone (${PHANTOM.unseenTime} s), then an ink portal opens OUT OF YOUR VIEW (behind you, on your flank, or ≥ ${PHANTOM.appearAboveMin} m above you) — ${PHANTOM.appearTell} s tell — and it leaps out at you (${PHANTOM.leapTime} s): dodge-roll in the last moment. Then it is open for ${PHANTOM.recover} s: punish it (${PHANTOM.hp} HP).`,
  'W A S D move (camera-relative) · Space jump · Shift tap: dodge roll (i-frames) · Shift held: sprint · Ctrl hold / C toggle: sneak (assassinate an unaware phantom — or any phantom while you are Phased: left click when the prompt shows) · jump onto walls to climb',
  'Left click: sword (tap = swipe combo; hold, then release = charge spin; sprinting: rush slash — pushes it back; sliding: leg sweep — knocks it down, even mid-leap) · E: throw a shuriken · Q: lock-on · X: Berserk, R: Fire, F: Phase (when unlocked) — a swipe or a shuriken during the tell interrupts the leap',
  'T: teleport (meadow → by the crates → fort courtyard → tower roof) · Z: reset · B: greybox characters ⇄ ink · V: (debug) turn the camera to the next portal · G: (debug) slow motion × 0.2',
  'F1: debug — every appear candidate of each phantom\'s last search (green valid; red in view, orange no line, purple leap blocked, grey floor / edge / slope / bounds, brown solid / body, blue hazard, indigo leash / closed-gate side), the view cone the search used (red lines, ± 60°) and the chosen point (ring)',
]);

// ---------------------------------------------------------------- debug layer (scene)
const fx = new THREE.Group();
stage.scene.add(fx);
const REASON_COLOR: Record<AppearReject | 'ok' | 'unseen', number> = {
  ok: 0x2e9e3e,
  unseen: 0xe4e0d6, // not looked at: a better one was good
  view: 0xc8231c,
  los: 0xe08a1e,
  leap: 0x8a3fc4,
  floor: 0x8a8a8a,
  edge: 0x8a8a8a,
  slope: 0x8a8a8a,
  solid: 0x6b4a2a,
  body: 0x6b4a2a,
  hazard: 0x2a6fc4,
  dist: 0xbbbbbb,
  leash: 0x4a4a8a,
  shrine: 0xd4a017,
  bounds: 0xbbbbbb,
};
const lineMat = new THREE.LineBasicMaterial({ color: 0xc8231c });
const chosenMat = new THREE.LineBasicMaterial({ color: 0x151515 });
const pointsMat = new THREE.PointsMaterial({ size: 0.35, vertexColors: true, depthTest: false });

function clearFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Mesh).geometry.dispose();
  }
}
function circle(c: Vec3, r: number, mat: THREE.LineBasicMaterial): void {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    pts.push(new THREE.Vector3(c.x + Math.sin(a) * r, c.y + 0.08, c.z + Math.cos(a) * r));
  }
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
}
function drawFx(): void {
  clearFx();
  const phantoms = sim.actors.filter(isPhantom) as PhantomActor[];
  // the view cone the search reads (camera if published, else the body)
  const v = playerView(player);
  const base = { x: v.from.x, y: player.pos.y + 0.1, z: v.from.z };
  for (const s of [-1, 0, 1]) {
    const f = forwardFromYaw(v.yaw + (s * PHANTOM.appearViewHalfDeg * Math.PI) / 180);
    const len = s === 0 ? 3 : 10;
    fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(base.x, base.y, base.z), new THREE.Vector3(base.x + f.x * len, base.y, base.z + f.z * len)]), lineMat));
  }
  for (const ph of phantoms) {
    const d = ph.debug();
    if (!d.search) continue;
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (const k of d.search.candidates) {
      pos.push(k.pos.x, k.pos.y + 0.15, k.pos.z);
      c.setHex(REASON_COLOR[k.ok ? 'ok' : (k.reason ?? 'unseen')]);
      col.push(c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    fx.add(new THREE.Points(g, pointsMat));
    if (d.search.chosen) {
      circle(d.search.chosen.pos, 0.6, chosenMat);
      circle(d.search.chosen.pos, 0.75, chosenMat);
    }
    if (d.leapTo && d.appearAt) {
      fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(d.appearAt.x, d.appearAt.y + 0.1, d.appearAt.z), new THREE.Vector3(d.leapTo.x, d.leapTo.y + 0.1, d.leapTo.z)]), chosenMat));
    }
  }
}

function drawDebugText(ctx: CanvasRenderingContext2D): void {
  const H = stage.height;
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'left';
  const lines: string[] = [];
  for (const a of sim.actors) {
    if (!isPhantom(a)) continue;
    const d = a.debug();
    const s = d.search;
    const ok = s ? s.candidates.filter((c) => c.ok).length : 0;
    const why = s ? Object.entries(s.candidates.reduce<Record<string, number>>((m, c) => ((m[c.ok ? 'ok' : c.reason ?? 'not looked at'] = (m[c.ok ? 'ok' : c.reason ?? 'not looked at'] ?? 0) + 1), m), {})).map(([k, n]) => `${k} ${n}`).join(' ') : '';
    lines.push(`phantom ${a.id}: ${d.awareness} ${d.role} ${d.seq}${d.seq !== 'none' ? ` ${d.seqT.toFixed(2)} s` : ''} presence ${d.presence.toFixed(2)} hp ${a.hp()} cooldown ${d.cooldown.toFixed(1)}${d.fallback ? ' FALLBACK (no point)' : ''}`);
    if (s) lines.push(`   last search: ${ok}/${s.candidates.length} valid (${why}); ${s.checks} checks; chosen ${s.chosen ? `category ${s.chosen.category}` : 'none'}`);
    const p = stage.project({ x: a.pos.x, y: a.pos.y + 2.1, z: a.pos.z });
    if (p.visible) {
      ctx.textAlign = 'center';
      ctx.fillText(`${a.view().anim}${d.presence < 1 ? ` ${d.presence.toFixed(2)}` : ''}`, p.x, p.y);
      ctx.textAlign = 'left';
    }
  }
  lines.push(`player ${player.motor.mode} hp ${player.hp()} pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}`);
  lines.forEach((l, k) => ctx.fillText(l, 18, H - 30 - (lines.length - k) * 15));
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
    const i = input.sample(dt);
    lastInput = i;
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
      const mid = FREEZE === 'tell' ? PHANTOM.appearTell * 0.6 : PHANTOM.leapTime * 0.5;
      const ph = (sim.actors.filter(isPhantom) as PhantomActor[]).find((a) => a.debug().seq === FREEZE && a.debug().seqT >= mid);
      if (ph) {
        frozen = true;
        cam.snap(player.pos, Math.atan2(ph.pos.x - player.pos.x, ph.pos.z - player.pos.z));
        say(`frozen: phantom ${ph.id} ${FREEZE} (${ph.debug().seqT.toFixed(2)} s) — reload without ?freeze to play`);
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
      // a teleport is a jump, not a slide: no interpolation across it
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
