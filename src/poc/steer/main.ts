// POC page: STEERING CAMERA EXPERIMENT (standalone branch rn/steer — never merged into the game unless the user decides).
// User: "try a system where the mouse doesnt control the camera so it just chases you on wasd, this would also mean
// that turning on a/d is a bit more of a steering, rather than a hard 90 degree turn."
// Real ink world + characters + VFX + HUD (src/game/registry.ts components), the real player motor + combat + enemies,
// driven through src/steer (SteeringController + ChaseCamera).
// DEFAULT = stage 1.5 "hybrid" (user: "keep this movement and keep the mouse for looking"): steering movement, the
// mouse orbits the camera (pointer lock as in main), the camera recentres behind you once the mouse is idle and you move.
//   ?chase         stage 1: no mouse camera at all (the camera only chases; hold Z / Alt + mouse to peek)
//   ?valley        the river valley instead of the test range
//   ?bot=<name>    a scripted keyboard bot drives (headless captures; names in src/steer/metrics.ts SCENARIOS)
//   ?noenemies     no enemies
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { components } from '../../game/registry';
import { prepareNav } from '../../mechanics/enemies';
import { buildHudView } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { FEEL } from '../../mechanics/shared/tuning';
import { KeyBot } from '../../steer/bot';
import { SCENARIOS } from '../../steer/metrics';
import { SteerSession } from '../../steer/session';
import { buildRiverValley } from '../../world';

const params = new URLSearchParams(location.search);
const botName = params.get('bot');
const scenario = botName ? SCENARIOS.find((s) => s.name.split(' ')[0] === botName || s.name === botName) ?? null : null;
const useValley = scenario ? scenario.level === 'valley' : params.has('valley');

const stage = createStage();
const level: Level = useValley ? buildRiverValley() : makeTestLevel();
const chaseOnly = params.has('chase');
const session = new SteerSession({ level, spawn: scenario?.spawn, enemies: scenario ? !!scenario.enemies : !params.has('noenemies'), camera: chaseOnly ? 'chase' : 'hybrid' });
const { sim, player, cam } = session;
prepareNav(sim.physics);
const fire = fireField(sim.physics);

// --- input: keyboard / mouse / pad via core Input. Hybrid: click captures the pointer and the mouse looks (as in main).
// Chase (?chase): no pointer lock, the mouse is not a camera (hold Z / Alt + mouse peeks, springs back).
const input = new Input(stage.canvas);
input.pointerLock = !chaseOnly;
input.camera = cam;
// right click is reserved (heavy attack, later): keep it from reaching core Input's throw binding
window.addEventListener('mousedown', (e) => {
  if (e.button === 2) e.stopPropagation();
}, { capture: true });
let lookKey = false;
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyZ' || e.code === 'AltLeft' || e.code === 'AltRight') {
    e.preventDefault();
    if (chaseOnly) lookKey = true;
    else if (e.code === 'KeyZ' && !e.repeat) cam.snapBehind(); // Z: snap the camera behind you
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyZ' || e.code === 'AltLeft' || e.code === 'AltRight') lookKey = false;
});
window.addEventListener('blur', () => (lookKey = false));
window.addEventListener('mousemove', (e) => {
  if (chaseOnly && lookKey) cam.look(e.movementX, e.movementY);
});

// --- renderers (the real ones, via the game registry) ----------------------------------------------------------------
const world = components.createWorldRenderer();
world.init(level, stage.scene, stage.renderer, sim.events);
sim.events.on('gate', ({ fortId, closed, seal }) => (seal ? world.setSealOpen?.(fortId) : world.setGateClosed?.(fortId, closed)));
const chars = components.createCharacterRenderer();
chars.init(stage.scene);
const vfx = components.createVfx();
vfx?.attach(sim.events);
vfx?.init(stage.scene, stage.camera);
vfx?.setGroundSampler?.((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = components.createHud();
hud?.attach(sim.events);
const post = components.createPost();
stage.onResize((w, h, dpr) => post?.setSize(w, h, dpr));

// hit-stop / perfect-dodge slow-mo
let slowT = 0;
let slowScale = 1;
const slow = (scale: number, duration: number) => {
  slowScale = Math.min(slowT > 0 ? slowScale : 1, scale);
  slowT = Math.max(slowT, duration);
};
sim.events.on('timeScale', (e: GameEvents['timeScale']) => slow(e.scale, e.duration));
sim.events.on('perfectDodge', () => slow(FEEL.perfectDodge.scale, FEEL.perfectDodge.duration));

// --- feature teleports (T) / respawn (G) / debug (F1) ----------------------------------------------------------------
const FEATURES: { name: string; pos: Vec3; yaw: number }[] = useValley
  ? [{ name: 'spawn', pos: level.spawns.player, yaw: level.spawns.playerYaw }]
  : [
      { name: 'meadow', pos: { x: 0, y: 0, z: 2 }, yaw: 0 },
      { name: 'open field (arcs)', pos: { x: -30, y: 0, z: -20 }, yaw: 0 },
      { name: 'vault wall', pos: { x: 4, y: 0, z: 12 }, yaw: 0 },
      { name: 'red ninja pair (lock-on)', pos: { x: 6, y: 0, z: 26 }, yaw: 0 },
      { name: 'cliff (climb)', pos: { x: 15, y: 0, z: 74 }, yaw: 0 },
      { name: 'wall-run wall', pos: { x: 38, y: 0, z: 58 }, yaw: -0.25 },
      { name: 'wall-jump shaft', pos: { x: -42.5, y: 0, z: 66 }, yaw: 0 },
      { name: 'plateau tunnel (slide)', pos: { x: 4, y: 12, z: 90 }, yaw: Math.PI / 2 },
      { name: 'fort wall', pos: { x: -10, y: 0, z: 141 }, yaw: 0 },
    ];
let featureIdx = 0;
let pending: 'teleport' | 'respawn' | null = null;
let debug = params.has('debug');
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyT') pending = 'teleport';
  if (e.code === 'KeyG') pending = 'respawn';
  if (e.code === 'F1') {
    e.preventDefault();
    debug = !debug;
  }
});

const CONTROLS_COMMON = [
  '<b>W</b> run along your facing · <b>A / D</b> steer (a smooth arc — tighter when slow, wider at a sprint) · <b>A / D alone</b> turn on the spot',
  '<b>S</b> quick 180° pivot (keep holding to run back the way you came; the camera swings round behind)',
  'Shift: dodge (Shift + A/D = side-step roll) · hold Shift: sprint · Space: jump / wall jump / climb leap',
  'Ctrl / C: sneak, slide while running · climbing / ledges: W up, A/D shimmy, S + Space jump away',
];
if (!scenario || params.has('help'))
  pocOverlay(chaseOnly ? 'Steering camera — stage 1 (chase only)' : 'Steering + mouse-look (stage 1.5)', chaseOnly
    ? [
        '<b>The mouse does not move the camera.</b> It chases you: lags through turns, recentres behind you, tilts with the ground, pulls in on walls',
        ...CONTROLS_COMMON,
        'Left click: sword (hold: charge spin) · E: shuriken · <b>Q: lock-on</b> — camera frames you + the target; A/D circle-strafe, W/S close in / back off',
        '<b>Hold Z (or Alt) + move the mouse</b>: look around — springs back on release',
        'T: next feature · G: respawn · F1: steering debug · drop ?chase for mouse-look · ?valley: the river valley',
      ]
    : [
        '<b>Click the view to capture the mouse; the mouse looks around</b> (Esc frees it). Looking never changes where you run',
        'Let go of the mouse while moving and the camera eases back behind you · <b>Z</b> (or an S pivot): snap it behind you now',
        ...CONTROLS_COMMON,
        'Left click: sword (hold: charge spin) — toward where you face, or your lock target · E: shuriken (auto-aims) · right click: reserved',
        '<b>Q: lock-on</b> (the enemy nearest the screen centre) — camera frames you + the target, the mouse nudges it; A/D circle-strafe, W/S close in / back off',
        'T: next feature · G: respawn · F1: steering debug · ?chase: stage 1 (no mouse camera) · ?valley: the river valley · ?bot=…: watch the bot',
      ]);

// --- loop ---------------------------------------------------------------------------------------------------------------
const bot = scenario ? new KeyBot() : null;
const botState: Record<string, number | boolean> = {};
const prevPos = new Map<number, Vec3>();
let simT = 0;
let lastRaw: InputState | null = null;

const loop = new Loop({
  step(dt) {
    let raw = input.sample(dt);
    if (bot && scenario) {
      const c = { s: session, t: simT, st: botState };
      const running = simT < scenario.duration;
      raw = bot.sample(running ? scenario.keys(c) : []);
      const m = running ? scenario.mouse?.(c) : undefined;
      if (m) cam.look(m.x, m.y);
    }
    lastRaw = raw;
    if (pending === 'teleport') {
      featureIdx = (featureIdx + 1) % FEATURES.length;
      const f = FEATURES[featureIdx];
      session.teleport(f.pos, f.yaw);
      prevPos.clear();
    } else if (pending === 'respawn') {
      session.teleport(level.spawns.player, level.spawns.playerYaw);
      prevPos.clear();
    }
    pending = null;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    session.step(raw, FIXED_DT * scale);
    simT += FIXED_DT;
  },
  render(alpha, frameDt) {
    const t = sim.time;
    const look = input.takeLook(frameDt);
    if (!chaseOnly) cam.look(look.x, look.y); // hybrid: the mouse orbits the camera directly (chase: discarded)
    input.takeWheel();
    cam.lookHeld = lookKey;
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    const pv = views.find((v) => v.id === player.id);
    if (vfx) cam.shake = vfx.shakeOffset();
    session.updateCamera(frameDt, pv?.pos);
    stage.applyCamera(cam);
    chars.sync(views, frameDt, t);
    const projectiles = sim.projectiles.map((p) => p.view());
    chars.syncProjectiles(projectiles, frameDt, t);
    vfx?.update(frameDt, views, t, projectiles, fire.views());
    world.update(stage.camera, t, frameDt, views);
    const hv = buildHudView(sim.actors, player, false);
    if (pv) hv.player = pv;
    hv.affordances = []; // the main game's key lessons teach camera-relative WASD; not this scheme
    if (!chaseOnly) hv.mouseLocked = input.locked(); // "Click — look" / "Esc — free the mouse" hints
    hud?.update(frameDt, hv);
    if (post) post.render(stage.renderer, stage.scene, stage.camera, t);
    else stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx?.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud?.draw(ctx, stage.width, stage.height, t, stage.project);
    if (debug || scenario) drawDebug(ctx);
  },
});
loop.start();

function drawDebug(ctx: CanvasRenderingContext2D): void {
  const m = player.motor;
  const sp = Math.hypot(m.vel.x, m.vel.z);
  const deg = (r: number) => ((r * 180) / Math.PI).toFixed(0);
  const keys = lastRaw ? (['forward', 'left', 'back', 'right', 'sprint', 'jump', 'lock'] as const).filter((a) => lastRaw!.down[a]).map((a) => ({ forward: 'W', left: 'A', back: 'S', right: 'D', sprint: 'Sprint', jump: 'Space', lock: 'Q' })[a]) : [];
  const lines = [
    scenario ? `bot: ${scenario.name}  t=${simT.toFixed(1)}s` : 'steering debug (F1)',
    `keys: ${keys.join(' ') || '—'}`,
    `mode ${m.mode} · ${session.steer.state} · ${sp.toFixed(1)} m/s`,
    `heading ${deg(session.steer.heading)}° · body ${deg(m.yaw)}° · camera ${deg(cam.yaw)}° (want ${deg(cam.wantYaw)}°)`,
    `pitch ${deg(cam.pitch)}° tilt ${deg(cam.tilt)}° · pulled ${(cam.pulled * 100).toFixed(0)}% · fov ${cam.fov.toFixed(0)}`,
    `${cam.mode}${cam.mode === 'hybrid' ? ` · ${cam.auto ? 'auto (recentre / lock / snap)' : 'mouse'} · idle ${Math.min(cam.lookIdle, 99).toFixed(1)}s` : ''}`,
  ];
  ctx.save();
  ctx.font = '13px ui-monospace, Menlo, monospace';
  ctx.fillStyle = 'rgba(242,238,228,0.78)';
  ctx.fillRect(10, stage.height - 18 * lines.length - 18, 470, 18 * lines.length + 8);
  ctx.fillStyle = '#151515';
  lines.forEach((l, i) => ctx.fillText(l, 18, stage.height - 18 * (lines.length - i) - 2));
  ctx.restore();
}
