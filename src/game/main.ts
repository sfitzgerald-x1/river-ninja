// Integrated game entry (3D). Owned by the captain. Wires every merged component together:
//   world (Level) + mechanics (player, enemies, boss) + renderers (world, characters, VFX, HUD, ink post).
// Components that have not landed yet fall back to stubs (see ./registry.ts), so this page always runs.
import { ThirdPersonCamera } from '../core/camera';
import { pocOverlay } from '../core/canvas';
import type { CharacterView, GameEvents, GroundSampler, HudView } from '../core/contract';
import type { Vec3 } from '../core/math';
import { FIXED_DT } from '../core/contract';
import { angleDiff, yawOf } from '../core/math';
import { Input, emptyInput } from '../core/input';
import { GateController } from '../core/gates';
import { Loop } from '../core/loop';
import { Sim } from '../core/sim';
import { createStage } from '../core/three';
import { createTouchControls } from '../ui/touch';
import { prepareNav } from '../mechanics/enemies';
import { fireField } from '../mechanics/shared/fire';
import { frames, warmUp, type WarmExtra, type WarmVariant } from '../perf/warmup';
import { components } from './registry';
import { EndClock, RunTracker, formatRunTime, levelLink } from './run';
import { applyDebugStart, debugSections, resolveDebugStart } from './debugStart';
import { Pickups } from './pickups';
import { ShrineBells, type BellPlayer } from './shrines';

(window as unknown as { __rnBooted?: boolean }).__rnBooted = true; // game.html's boot watchdog: the module loaded
const stage = createStage();
const level = components.buildLevel();
const sim = new Sim(level);
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
// phone / tablet: floating joystick, tap-to-strike, minimal ink buttons (inactive on desktop)
const touch = createTouchControls(input, stage.canvas);
input.camera = cam;

// Debug starts (user: "test the other sections without having to play linearly while debugging locally"): ?at=<section>
// moves the player spawn, skips the bosses behind it and opens their seals. Must run before the player / enemies exist.
const params = new URLSearchParams(location.search);
const DEBUG_UI = import.meta.env.DEV || params.has('debug');
const debugStart = resolveDebugStart(params, level, sim.physics);
if (debugStart) applyDebugStart(level, debugStart);
// after the debug start: the controller snapshots the arena seals into solids at construction
// fort gates close while a shogun is engaged: behind the player, never on him or between him and the camera
const camSeg = { from: cam.target, to: { x: 0, y: 0, z: 0 } };
const gates = new GateController(sim, {
  swing: true,
  camera: () => {
    camSeg.from = cam.target;
    cam.idealEye(camSeg.to);
    return camSeg;
  },
});

// --- mechanics ---------------------------------------------------------------------------------
const player = components.createPlayer(sim, level);
const pickups = Pickups.of(level);
// shrine bells: each mini-boss's bell arms when it falls; ringing it unlocks that boss's ability and fully restores
// the player. A practice start is granted the abilities of the bosses it skipped.
const bells = new ShrineBells(level, sim.events);
if (debugStart) bells.skip(debugStart.fortsBefore, player as BellPlayer);
components.spawnEnemies(sim, level);
// build the enemies' pursuit navigation graph now (≈ 250–350 ms) instead of inside the first chase (a visible hitch)
prepareNav(sim.physics);
// burning ground (boss fire, the player's Fire ability): one registry per Sim; the game passes its views to the VFX
const fire = fireField(sim.physics);
// The run (user: "You defeat the following bosses in a run without dying."): timer + kills + bosses; a death ends it.
// The leaderboard is descoped: the end screen offers "Share on X" with the score + a link to the game. The public link
// is the published River artifact: set VITE_GAME_URL at build time (defaults to this page).
// A scored ascent run links to the ascent (and its seed), so a reader plays the same level; practice params never travel.
const GAME_URL = levelLink((import.meta.env.VITE_GAME_URL as string | undefined) || location.origin + location.pathname, params);
// Death beat (user: "you should watch your character fall / ragdoll from the final hit and then 'Fallen' comes over the
// screen"): after the killing blow the world keeps running for FALL_BEAT s (sim time) and the camera follows the body;
// only then does the run end and the end screen fade in.
const FALL_BEAT = 2.2;
const run = new RunTracker(sim.events, () => player.id, () => GAME_URL, undefined, FALL_BEAT);
const shareLink = document.createElement('a');
shareLink.className = 'rn-share';
shareLink.target = '_blank';
shareLink.rel = 'noopener noreferrer';
// X logo (inline SVG, no external asset) + label
shareLink.innerHTML =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23 22h-6.2l-4.9-6.4L6.3 22H3.2l7.3-8.3L1 2h6.4l4.4 5.8L18.9 2Zm-1.1 18.1h1.7L6.3 3.8H4.5l13.3 16.3Z"/></svg><span>Share your run</span>';
shareLink.setAttribute('aria-label', 'Share your run on X');
shareLink.hidden = true;
document.body.appendChild(shareLink);
// At the run's end: free the mouse (share link clickable), stop pointer-lock capture clicks, retire the touch layer, and
// let a fresh tap / click anywhere on the view restart (the DOM share link sits outside the canvas, so it never restarts).
let runEnded = false;
// A restart needs a FRESH press made after a short guard (the killing blow's own click / a press latched before the
// guard ends must not restart): listeners are attached only once the guard has passed, so only new events count.
const RESTART_GUARD_MS = 400;
const RESTART_KEYS = new Set(['KeyR', 'KeyE', 'Space']);
const endClock = new EndClock();
// the share link appears with the end screen's score (HUD fade ≈ 0.55–1 s after runEnd), not before: hidden = not focusable.
// Same clock as the HUD's fade (the render frame deltas), so a stalled frame can't show the link before the score.
sim.events.on('runEnd', ({ result }) => {
  runEnded = true;
  world.endRun?.(result.completed);
  input.dispose(); // stop capturing keys (Tab focuses the share link again); restart has its own listeners below
  input.pointerLock = false;
  if (document.pointerLockElement) document.exitPointerLock();
  touch.dispose();
  // a NEW press after the end screen is up (the killing blow's own click / tap must not restart instantly)
  setTimeout(() => {
    stage.canvas.addEventListener('pointerdown', () => location.reload(), { once: true });
    window.addEventListener('keydown', (e) => {
      if (RESTART_KEYS.has(e.code) && !e.repeat) location.reload();
    });
  }, RESTART_GUARD_MS);
});
cam.snap(player.pos, level.spawns.playerYaw);

// --- renderers ---------------------------------------------------------------------------------
const world = components.createWorldRenderer();
world.init(level, stage.scene, stage.renderer, sim.events);
sim.events.on('gate', ({ fortId, closed, seal, closeIn }) =>
  seal ? world.setSealOpen?.(fortId) : closeIn !== undefined ? world.setGateClosing?.(fortId, closeIn, sim.time) : world.setGateClosed?.(fortId, closed),
);
const chars = components.createCharacterRenderer();
chars.init(stage.scene);
// the sim time an in-step event belongs to (the end of that step; slow-motion steps are shorter than FIXED_DT)
let stepDt = FIXED_DT;
chars.attach?.(sim.events, () => sim.time + stepDt); // teleport / abilityUsed: the Phase launch and the Fire release, for the player's pose
const vfx = components.createVfx();
vfx?.attach(sim.events, () => sim.time + stepDt); // same event clock as the characters: the Berserk eruption peaks on the brace frame
vfx?.init(stage.scene, stage.camera);
const groundSampler: GroundSampler = (x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
};
// VFX samples the ground on hot frames (hit spills, charge scuffs, the Empress's charge mark): give it an allocation-free
// sampler that REUSES its result object, valid until the next call (the VFX copies y / normal at once and keeps no
// reference). Characters keep the plain sampler above.
const vfxGround = { y: 0, normal: { x: 0, y: 1, z: 0 } };
const vfxGroundHit: { y: number; solid: import('../core/contract').Solid | null } = { y: 0, solid: null };
const vfxGroundSampler: GroundSampler = (x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5, vfxGroundHit);
  vfxGround.y = g.y;
  if (g.solid) {
    vfxGround.normal.x = 0;
    vfxGround.normal.y = 1;
    vfxGround.normal.z = 0;
  } else sim.physics.terrain.normalInto(x, z, vfxGround.normal);
  return vfxGround;
};
vfx?.setGroundSampler?.(vfxGroundSampler);
vfx?.setLevel?.(level); // weather: falling snow by altitude (Backdrop.snow)
vfx?.setPhysics?.(sim.physics); // live occlusion for area effects (the Fire burst draws only where it can hit)
vfx?.setWeatherCover?.(world.weatherCover?.() ?? []); // drawn roofs and eaves: no snow under them
chars.setGroundSampler?.(groundSampler);
const hud = components.createHud();
hud?.attach(sim.events);
const post = components.createPost();
stage.onResize((w, h, dpr) => post?.setSize(w, h, dpr));

let slowT = 0;
let slowScale = 1;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  if (run.falling || deathSlowT > 0) return; // the death beat owns time
  slowScale = e.scale;
  slowT = e.duration;
});
// the killing blow lands in slow motion so the fall reads (real seconds at 0.4×), then the beat plays at full speed.
// Its own timer: combat's hit-stop `timeScale` for the same lethal hit is emitted AFTER playerDied and must not replace it.
let deathSlowT = 0;
sim.events.on('playerDied', () => {
  deathSlowT = 0.6;
  slowT = 0;
});
// the killing blow's direction, so the body falls away from it (CharacterView.deathDir)
let deathDir: Vec3 | undefined;
sim.events.on('hit', (e) => {
  if (e.killed && e.targetId === player.id) deathDir = { ...e.dir };
});
sim.events.on('playerRespawn', () => (deathDir = undefined));

// Ink-swipe entrance (user: "When you spawn in, you spawn in via an ink swipe"): at game start and after every
// checkpoint respawn the player fades in (CharacterView.presence 0 → 1) while VFX draws the swipe; input is held.
const SPAWN_DURATION = 0.85;
let spawnT = 0;
function hideBootVeil(): void {
  const v = document.getElementById('boot-veil');
  if (!v) return;
  v.style.opacity = '0';
  v.style.pointerEvents = 'none';
  setTimeout(() => v.remove(), 700);
}
let awaitingStart = true; // until the character models have loaded: hold input, keep the player invisible
function playerSpawn(reason: 'start' | 'respawn'): void {
  if (reason === 'start') {
    // the run clock starts as the player steps out of the ink swipe; a practice start counts the bosses it skipped,
    // so beating the next one (e.g. the Shogun from ?at=arena4) still reaches the victory screen
    run.start(debugStart?.fortsBefore ?? 0);
    hideBootVeil();
  }
  awaitingStart = false;
  spawnT = SPAWN_DURATION;
  sim.events.emit('playerSpawn', { pos: { ...player.pos }, yaw: level.spawns.playerYaw, reason, duration: SPAWN_DURATION });
}
sim.events.on('playerRespawn', () => playerSpawn('respawn'));

let paused = false;
const prevPos = new Map<number, { x: number; y: number; z: number }>();

// The controls are taught in-game by the HUD's contextual ink cues and listed on its pause sheet (Tab / P); the old
// top-right banner only remains as a fallback when no HUD is wired (greybox stand-in builds).
if (!hud) pocOverlay('River Ninja — integrated build', [
  ...components.status(),
  'Click the view to capture the mouse (look around); Esc releases it.',
  'Move: W A S D · Jump: Space · Shift: dodge roll (keep holding to sprint out of it) · Sneak: hold Ctrl, or tap C to toggle · C / Ctrl while running: slide',
  'Climb: jump onto a wall or tree (W/S/A/D on the wall) — running into one just stops you · run into plain walls to wall-run (never on trees)',
  'Water: sprint onto the river to run on it · swim in deep water (Space jumps out)',
  'Sword: left click (hold to charge spin; strike from behind, unseen, to assassinate) · Shuriken: E (auto-aims) · Abilities: X Berserk · R Fire · F Phase',
  'Lock-on: Q · Pause: Tab or P · Mouse wheel: camera distance',
  'Add ?test=1 to the URL for the greybox test range instead of the river valley.',
]);

// Camera follow: over-the-shoulder chase that swings in behind the player while he runs forward-ish and the mouse
// has been idle (always when the mouse is not captured), so you see where you are going without fighting the mouse.
// It never chases sideways / backward runs (that would spiral camera-relative movement).
function followYaw(pv: CharacterView): { yaw: number; weight: number } | null {
  const p = sim.player;
  if (!p || paused) return null;
  const speed = Math.hypot(p.vel.x, p.vel.z);
  if (speed < 2) return null;
  const heading = yawOf({ x: p.vel.x, y: 0, z: p.vel.z });
  if (Math.abs(angleDiff(cam.yaw, heading)) > 1.3) return null; // strafing / running at the camera
  const idleMs = performance.now() - input.lastLookAt;
  const locked = input.locked() || touch.active; // touch look-drag counts as an active camera like a captured mouse
  if (locked && idleMs < 700) return null; // the player is steering the camera right now
  const w = (locked ? 1.6 : 3.2) * Math.min(1, speed / 8);
  return { yaw: heading, weight: w };
}

const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    // the projection the HUD marks with, so mechanics' auto-target only picks enemies the player can see marked
    i.fovY = (stage.camera.fov * Math.PI) / 180;
    i.aspect = stage.camera.aspect;
    if (!run.running && !awaitingStart) {
      // run over (victory or death): the world holds still behind the end screen; R / Space / click restarts
      // input keeps being sampled and discarded; restart comes only from the fresh-event listeners armed on runEnd
      return;
    }
    if (i.pressed.pause && !run.falling) paused = !paused; // no pause sheet over the fall
    if (paused) return;
    let scale = 1;
    if (deathSlowT > 0) {
      deathSlowT -= dt;
      scale = 0.4;
    } else if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    prevPos.clear(); // actors can leave the sim (gone()); keep only this frame's roster
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    // still loading (character models, the streamed forest, the GPU warm-up): render and pose the scene, but no
    // gameplay or scoring may advance before the player steps out of the ink swipe (playerSpawn('start') starts the
    // run clock). Without this an enemy could act — even kill — during a slow load.
    if (awaitingStart) return;
    let si = i;
    if (spawnT > 0 || run.falling) {
      spawnT = Math.max(0, spawnT - dt);
      // stepping out of the swipe: no player input yet (the camera still looks around)
      si = { ...emptyInput(), cameraYaw: i.cameraYaw, cameraPitch: i.cameraPitch, cameraPos: i.cameraPos, aimDir: i.aimDir };
    }
    stepDt = FIXED_DT * scale;
    sim.step(si, stepDt);
    pickups.step(player, sim.events); // ink caches: heal one pip on touch (Level.pickups rule)
    bells.step(player as BellPlayer, () => sim.context(si, FIXED_DT * scale)); // shrine bells: ability + full restore
    run.step(FIXED_DT * scale);
    gates.step();
  },
  render(alpha, frameDt) {
    const t = sim.time;
    const look = input.takeLook(frameDt);
    const wheel = input.takeWheel();
    if (!runEnded) {
      cam.look(look.x, look.y); // the frozen end-of-run view ignores look / zoom
      cam.zoom(wheel);
    }
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p && !paused && !runEnded) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    const pv = views.find((v) => v.id === player.id);
    if (pv && deathDir && pv.anim === 'dead') pv.deathDir = deathDir;
    if (pv && (spawnT > 0 || awaitingStart)) pv.presence = awaitingStart ? 0 : Math.min(pv.presence ?? 1, 1 - spawnT / SPAWN_DURATION);
    if (vfx) cam.shake = vfx.shakeOffset();
    if (pv && !runEnded) cam.follow(pv.pos, frameDt, sim.physics, { autoYaw: followYaw(pv) });
    stage.applyCamera(cam);

    const dt = paused || runEnded ? 0 : frameDt;
    chars.sync(views, dt, t);
    const projectiles = sim.projectiles.map((p) => p.view());
    chars.syncProjectiles(projectiles, dt, t);
    vfx?.update(dt, views, t, projectiles, fire.views());
    world.update(stage.camera, t, dt, views);
    const hv: HudView = components.hudView(sim, paused);
    hv.mouseLocked = touch.active ? undefined : input.locked(); // undefined = no mouse at all: suppresses the Click / Esc hints on touch
    hv.run = run.view(); // before the touch layer: it hides its buttons on the end screens
    if (pv) hv.player = pv; // before the touch layer: its first-encounter hints read the player and nearby actors
    if (!runEnded) touch.update(hv, views);
    if (touch.active) hv.affordances = []; // after the touch layer read them: desktop key lessons would overlap the buttons
    hud?.update(frameDt, hv);
    if (runEnded) endClock.tick(frameDt);
    if (hv.run.shareUrl && !debugStart) { // a practice (debug) start is not a real run: no share link
      if (shareLink.href !== hv.run.shareUrl) shareLink.href = hv.run.shareUrl;
      if (endClock.shareVisible) shareLink.hidden = false;
    }

    if (post) post.render(stage.renderer, stage.scene, stage.camera, t);
    else stage.renderer.render(stage.scene, stage.camera);

    const ctx = stage.beginOverlay();
    if (!hud && !input.locked() && !paused) {
      ctx.save();
      ctx.font = '15px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(21,21,21,0.62)';
      ctx.fillText('Click the view to look around with the mouse — or just run: the camera follows you', stage.width / 2, stage.height - 26);
      ctx.restore();
    }
    vfx?.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    // run over and the HUD does not draw HudView.run yet (`drawsRun`): the fallback end screen INSTEAD of the HUD (its
    // old "Defeated — press to respawn" card must not show behind it)
    const rv = hv.run;
    if (rv.state !== 'running' && !hud?.drawsRun) drawRunEnd(ctx, rv);
    else hud?.draw(ctx, stage.width, stage.height, t, stage.project);
    if (paused && !hud) {
      ctx.fillStyle = 'rgba(242,238,228,0.6)';
      ctx.fillRect(0, 0, stage.width, stage.height);
      ctx.fillStyle = '#151515';
      ctx.font = '48px serif';
      ctx.textAlign = 'center';
      ctx.fillText('Paused', stage.width / 2, stage.height / 2);
    }
  },
});
loop.start();
if (debugStart || DEBUG_UI) mountDebugMenu();
// step out of the ink swipe once the character models and the streamed forest are in (VFX is attached above) and every
// shader program + GPU pipeline is warm (perf: first-sight compiles stalled up to 267 ms mid-run in the ascent; the
// warm-up costs ≈ 90 ms of load). Hold input until then.
const charsReady = (chars as { ready?: Promise<void> }).ready;
const worldReady = (world as { ready?: Promise<void> }).ready;
const warmDraw = () => (post ? post.render(stage.renderer, stage.scene, stage.camera, sim.time) : stage.renderer.render(stage.scene, stage.camera));
// every wait is bounded: a stalled asset request must never leave the player stuck in the ink swipe (the forest has its
// own 15 s abort; character GLBs get the same ceiling here). Startup proceeds with whatever has loaded.
const LOAD_CAP_MS = 15000;
const bounded = (p: Promise<void> | undefined): Promise<void> =>
  p ? Promise.race([p.catch(() => undefined), new Promise<void>((r) => setTimeout(r, LOAD_CAP_MS))]) : Promise.resolve();
void Promise.all([bounded(charsReady), bounded(worldReady)])
  .then(() => frames(2)) // one chars.sync builds the actors
  // off-scene render paths (the ponds' mirror scenes into their own targets) are warmed too
  // material variants a fight switches into later (the cleaver's thrown material, Phase's translucent body): perf found
  // first-use compiles of 67 ms (first cleaver throw) and 22–92 ms (first Phase) mid-run; the renderers that have them
  // offer `warmVariants()` (optional, duck-typed like `warmExtras`)
  .then(() =>
    warmUp(
      stage.renderer,
      stage.scene,
      stage.camera,
      warmDraw,
      (world as { warmExtras?(): WarmExtra[] }).warmExtras?.() ?? [],
      (chars as { warmVariants?(): WarmVariant[] }).warmVariants?.() ?? [],
    ),
  )
  .catch((e) => console.warn('GPU warm-up skipped:', e))
  .then(() => frames(3)) // let the GPU drain the warm-up draw (everything unculled) before the run clock starts
  .then(() => playerSpawn('start'));

/** Minimal run-end screen (the ink HUD replaces it once it draws HudView.run); the DOM share link sits below it. */
function drawRunEnd(ctx: CanvasRenderingContext2D, rv: NonNullable<HudView['run']>): void {
  const w = stage.width;
  const h = stage.height;
  ctx.save();
  ctx.fillStyle = 'rgba(242,238,228,0.78)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'center';
  ctx.font = '44px Georgia, serif';
  ctx.fillText(rv.state === 'won' ? 'The Shogun has fallen' : 'You have fallen', w / 2, h * 0.28, w - 32);
  ctx.font = '20px Georgia, serif';
  const r = rv.result;
  if (r) {
    const line = r.completed ? `Time ${formatRunTime(r.time)} · ${r.kills} kills · no deaths` : `Reached boss ${Math.min(r.bosses + 1, 4)} of 4 · ${formatRunTime(r.time)} · ${r.kills} kills`;
    ctx.fillText(line, w / 2, h * 0.28 + 44, w - 32);
  }
  ctx.fillStyle = '#151515';
  ctx.fillText('R · Space · click — run again', w / 2, h * 0.9, w - 32);
  ctx.restore();
}

/** Debug section menu: backquote (`) toggles a list of jump targets; picking one reloads the page with ?at=<id>.
 *  Also shows a small "practice start" tag while a debug start is active. Dev server, or any build with ?debug. */
function mountDebugMenu(): void {
  if (debugStart) {
    const tag = document.createElement('div');
    tag.className = 'rn-debug-tag';
    tag.textContent = `Practice start: ${debugStart.name} — not a scored run (\` for sections)`;
    tag.style.cssText = 'position:fixed;left:50%;bottom:6px;transform:translateX(-50%);font:12px Georgia,serif;color:rgba(21,21,21,.7);background:rgba(242,238,228,.7);padding:2px 10px;border-radius:3px;pointer-events:none;z-index:20';
    document.body.appendChild(tag);
  }
  if (!DEBUG_UI) return;
  const panel = document.createElement('div');
  panel.className = 'rn-debug-menu';
  panel.hidden = true;
  panel.style.cssText = 'position:fixed;top:12px;left:12px;max-height:80vh;overflow:auto;z-index:30;background:rgba(242,238,228,.96);border:1px solid #151515;padding:10px 12px;font:14px Georgia,serif;color:#151515;min-width:260px';
  const title = document.createElement('div');
  title.textContent = 'Jump to section ( ` closes )';
  title.style.cssText = 'font-weight:bold;margin-bottom:6px';
  panel.appendChild(title);
  // probe the pristine level: a debug start has already moved the spawn, so read the sections from the URL-less level
  for (const s of debugSections(level, sim.physics)) {
    const a = document.createElement('a');
    const q = new URLSearchParams(location.search);
    if (s.id === 'start') q.delete('at');
    else q.set('at', s.id);
    q.delete('yaw');
    a.href = `${location.pathname}?${q.toString()}`;
    a.textContent = `${s.id} — ${s.name}`;
    a.style.cssText = 'display:block;padding:3px 0;color:#151515;text-decoration:none' + (debugStart?.id === s.id ? ';font-weight:bold' : '');
    panel.appendChild(a);
  }
  const hint = document.createElement('div');
  hint.textContent = 'Or type ?at=x,z (world metres) in the URL.';
  hint.style.cssText = 'margin-top:6px;font-size:12px;opacity:.7';
  panel.appendChild(hint);
  document.body.appendChild(panel);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.repeat) return;
    panel.hidden = !panel.hidden;
    if (!panel.hidden && document.pointerLockElement) document.exitPointerLock();
  });
}
