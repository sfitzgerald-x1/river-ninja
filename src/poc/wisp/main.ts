// POC: WISPS — the Hollow Ronin's ghost ninjas, on the real game stack (createPlayer + createCombatKit, ink characters /
// VFX / HUD) in his graveyard. He and his three phantoms; 3 takes him to his half (the real beat): after its breath the
// escorts you killed rise as wisps (one free wisp if you killed none), each marked on the ground first. A wisp hangs back
// 7–10 m and CHARGES: a marked lane and cut wedge, a harmless dash, one cut at the lane's end. One shuriken in its windup
// calls the charge off. All controls are left-hand keys or mouse clicks (user rule).
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { GameEvents, InputState, Level, SimContext, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPhantom, type PhantomActor } from '../../mechanics/phantom';
import { createPlayer, type Player } from '../../mechanics/player';
import { createHollowRonin, isHollowRonin, type HollowRonin } from '../../mechanics/ronin';
import { graveyard, roninSpawns } from '../../mechanics/ronin/testkit';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { isWisp, WISP, type WispActor } from '../../mechanics/wisp';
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

/** Screenshot aid: ?scene=charge starts at his half with two escorts already dead and freezes on the first wisp's windup. */
const SCENE = new URLSearchParams(location.search).get('scene');
let frozen = false;

let level: Level;
let sim: Sim;
let player: Player;
let ronin: HollowRonin;
let debug = true;
let greybox = false;
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
const tells = new Map<number, { a: Vec3; b: Vec3; yaw: number; until: number }>();

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 10) log.shift();
}
const ctxNow = (): SimContext => sim.context(input.sample(0), FIXED_DT);
const phantoms = (): PhantomActor[] => sim.actors.filter((a) => (a as { isDead?: () => boolean }).isDead !== undefined) as unknown as PhantomActor[];
const wisps = (): WispActor[] => sim.actors.filter(isWisp);

function reset(): void {
  level = graveyard();
  level.spawns.enemies = roninSpawns(3);
  sim = new Sim(level);
  const kit = createCombatKit();
  player = createPlayer({ spawn: { x: 0, y: 0.02, z: SCENE ? -2 : -12 }, yaw: 0, combat: kit.combat });
  sim.add(player);
  spawnEnemies(level, { shogun: createHollowRonin, ninja: byClass({ blade: createNinja, phantom: createPhantom }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  ronin = sim.actors.find(isHollowRonin) as HollowRonin;
  vfx.attach(sim.events);
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  tells.clear();
  frozen = false;
  cam.snap(player.pos, 0);
  sim.events.on('groundTell', (e: GameEvents['groundTell']) => {
    if (e.kind === 'wispStrike' && e.b) tells.set(e.ownerId, { a: { ...e.a }, b: { ...e.b }, yaw: e.yaw ?? 0, until: sim.time + e.duration });
    if (e.kind === 'wispRise') say(`a WISP rises (marked ${e.duration.toFixed(1)} s)`);
  });
  sim.events.on('groundTellCancel', (e: GameEvents['groundTellCancel']) => {
    tells.delete(e.ownerId);
    say('wisp charge CALLED OFF');
  });
  sim.events.onAny((type, e) => {
    const p = e as Record<string, unknown>;
    switch (type as string) {
      case 'enemyTelegraph':
        if (wisps().some((w) => w.id === p.enemyId)) say(`wisp CHARGE (${(p.duration as number).toFixed(2)} s to its cut)`);
        break;
      case 'hit':
        if (p.targetId === player.id) say(`hit → you: ${p.damage} (${wisps().some((w) => w.id === p.attackerId) ? 'wisp' : p.attackerId === ronin.id ? 'Ronin' : 'phantom'})`);
        if (p.attackerId === player.id && wisps().some((w) => w.id === p.targetId)) say('a wisp dissolves');
        break;
      case 'bossPhase':
        say(p.beat ? 'HIS HALF: the beat — the wisps rise after it' : `phase ${p.phase}`);
        break;
      case 'playerDied':
        say('you died');
        break;
    }
  });
  if (SCENE === 'charge') {
    sim.step(input.sample(0), FIXED_DT);
    ronin.notice(ctxNow(), { ...player.pos }, 'boss');
    for (const ph of phantoms().slice(0, 2)) (ph as unknown as { die(c: SimContext, silent: boolean): void }).die(ctxNow(), false);
    ronin.debugBeat(ctxNow());
  }
  say('3: his half now · 4: kill an escort phantom');
}

reset();
world.init(level!, stage.scene, stage.renderer);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  switch (e.code) {
    case 'Digit3':
      ronin.notice(ctxNow(), { ...player.pos }, 'boss');
      if (!ronin.debugBeat(ctxNow())) say('(already past his half)');
      break;
    case 'Digit4': {
      const ph = phantoms().find((x) => !x.isDead());
      if (ph) (ph as unknown as { die(c: SimContext, silent: boolean): void }).die(ctxNow(), false);
      say(ph ? `escort ${ph.id} killed` : '(no escort left)');
      break;
    }
    case 'Digit5':
      ronin.coven.maxAlive = ronin.coven.maxAlive === 2 ? 1 : 2;
      say(`at most ${ronin.coven.maxAlive} wisp(s) at once`);
      break;
    case 'KeyZ':
      reset();
      break;
    case 'KeyB':
      greybox = !greybox;
      break;
  }
});

pocOverlay('Wisps — the Hollow Ronin\'s ghost ninjas', [
  'Real player + combat kit in his graveyard, with his three escort phantoms. Click the view to capture the mouse; Esc releases it.',
  `3: his half now (the real beat). After its breath every escort you killed rises as a WISP from where it fell (one free wisp if you killed none); a later kill rises ${WISP.coven.laterDelay} s after it; at most ${WISP.coven.maxAlive} at once. Each rise is marked ${WISP.rise.time} s first.`,
  `A wisp hangs back ${WISP.hover.min}–${WISP.hover.max} m. Its CHARGE: a ${WISP.charge.windup} s windup with the lane and the cut wedge marked on the ground, a harmless dash, one cut at the lane's end (${WISP.charge.damage} heart). Step out of the wedge or roll through; one shuriken in its windup calls it off. It recovers ${WISP.charge.recover} s where it stopped: an easy kill.`,
  'W A S D move · Space jump · Shift tap: dodge roll · Shift held: sprint · Left click: sword · E: throw a shuriken · Q: lock-on',
  '3: his half now · 4: kill an escort phantom (debug) · 5: at most 1 ⇄ 2 wisps · Z: reset · B: greybox ⇄ ink · F1: debug (lanes, wedges, the hang-back band)',
]);

// ---------------------------------------------------------------- debug layer
const fx = new THREE.Group();
stage.scene.add(fx);
const lineMat = (color: number, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
const MAT = { lane: lineMat(0x5d7b9b), wedge: lineMat(0xc8231c), band: lineMat(0x8aa0c8, 0.5) };
function clearFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Line).geometry.dispose();
  }
}
function polyline(pts: Vec3[], mat: THREE.LineBasicMaterial): void {
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y + 0.07, p.z))), mat));
}
function ring(c: Vec3, r: number, mat: THREE.LineBasicMaterial, n = 48): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= n; i++) pts.push({ x: c.x + Math.sin((i / n) * Math.PI * 2) * r, y: c.y, z: c.z + Math.cos((i / n) * Math.PI * 2) * r });
  polyline(pts, mat);
}
function drawFx(): void {
  clearFx();
  ring(player.pos, WISP.hover.min, MAT.band);
  ring(player.pos, WISP.hover.max, MAT.band);
  for (const [id, t] of tells) {
    if (sim.time > t.until) {
      tells.delete(id);
      continue;
    }
    polyline([t.a, t.b], MAT.lane);
    const pts: Vec3[] = [t.b];
    const h = (WISP.charge.halfAngleDeg * Math.PI) / 180;
    for (let k = 0; k <= 12; k++) {
      const a = t.yaw - h + (2 * h * k) / 12;
      pts.push({ x: t.b.x + Math.sin(a) * WISP.charge.radius, y: t.b.y, z: t.b.z + Math.cos(a) * WISP.charge.radius });
    }
    pts.push(t.b);
    polyline(pts, MAT.wedge);
  }
}
function drawDebugText(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  const ws = wisps();
  const lines = [
    `RONIN ${ronin.alive() ? ronin.debug().state : 'DEAD'} · hp ${ronin.hp().toFixed(0)} · phase ${ronin.debug().phase} · wisps risen ${ronin.coven.stats.risen} (free ${ronin.coven.stats.free}) · at most ${ronin.coven.maxAlive}`,
    `escorts dead ${phantoms().filter((p) => p.isDead()).length}/3 · wisps now: ${ws.map((w) => w.currentSeq()).join(', ') || '—'}`,
    `player hp ${player.hp()}`,
  ];
  lines.forEach((l, k) => ctx.fillText(l, 18, stage.height - 30 - (lines.length - k) * 15));
  const now = performance.now();
  log.forEach((l, k) => {
    ctx.globalAlpha = Math.max(0.25, 1 - (now - l.t) / 8000);
    ctx.fillText(l.text, 18, 110 + k * 15);
  });
  ctx.restore();
}

const loop = new Loop({
  step(dt) {
    const i: InputState = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    if (frozen) return;
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    sim.step(i, FIXED_DT);
    if (SCENE === 'charge' && wisps().some((w) => w.currentSeq() === 'windup' && w.view().animProgress > 0.6)) {
      frozen = true;
      say('frozen on a wisp windup — reload without ?scene to play');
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
