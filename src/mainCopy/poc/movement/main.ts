// POC page: Movement & Parkour (3D). Third-person build on the 3D test range with the real player motor
// (src/mechanics/player), the real combat kit (sword + shurikens), the ink character rig, ink VFX and the ink HUD.
// B toggles back to greybox characters + the movement debug HUD. Three training dummies spar so dodges / hits /
// perfect dodges can be felt.
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { Action, CharacterRenderer, CharacterView, GameEvents, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import { dampAngle, distXZ, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer } from '../../mechanics/player';
import { buildHudView } from '../../mechanics/shared/enemy';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { DENSE_FULL_DEPTH, denseDepth } from '../../mechanics/shared/growth';
import { denseLevel, plantCanes } from './denseDemo';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { TrainingDummy } from '../../mechanics/shared/testing/stubs';
import { FLOW_START, flowLevel, flowScript } from '../../mechanics/player/flowline';
import { KICK_DEMO_START, kickDemoLevel, kickDemoScript } from '../../mechanics/player/kickkit';
import { FEEL, MOVE, PLAYER } from '../../mechanics/shared/tuning';

const stage = createStage();
const level = makeTestLevel();
// ?demo=flow runs the FLOW LINE (fence → shed roof → alley wall-run chain → 6 m building → roof gap) on its own level
const flowDemo = new URLSearchParams(location.search).get('demo') === 'flow';
if (flowDemo) flowLevel(level);
// ?demo=kick: a 3 m alley of 6 m walls and a 4 m-walled courtyard (wall kicks: two close walls make a ladder)
const kickDemo = new URLSearchParams(location.search).get('demo') === 'kick';
if (kickDemo) kickDemoLevel(level);
// ?demo=dense: a grove of thick canes (dense growth) with a trail through it; Phase is granted
const denseDemo = new URLSearchParams(location.search).get('demo') === 'dense';
if (denseDemo) denseLevel(level);
const sim = new Sim(level);
const kit = createCombatKit();
if (denseDemo) kit.combat.ab.grant('phase');
const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
sim.add(player);

// --- sparring dummies: telegraph 0.45 s, then a 1-pip slash if the player is still in reach --------
const dummies = [
  new TrainingDummy({ id: 50, pos: { x: -8, y: 0, z: 6 }, yaw: Math.PI, reviveAfter: 3 }),
  new TrainingDummy({ id: 51, pos: { x: -12, y: 0, z: 9 }, yaw: Math.PI, reviveAfter: 3 }),
  new TrainingDummy({ id: 52, pos: { x: 12, y: 0, z: 14 }, yaw: Math.PI, reviveAfter: 3 }),
];
if (denseDemo) dummies.length = 0;
for (const d of dummies) sim.add(d);
const spar = new Map<number, { cd: number; wind: number }>(dummies.map((d) => [d.id, { cd: 1 + (d.id - 50) * 0.3, wind: -1 }]));
const REACH = 2.2;
const WINDUP = 0.45;

const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
cam.snap(player.pos, level.spawns.playerYaw);

const world = new GreyboxWorld();
world.init(level, stage.scene, stage.renderer);
if (denseDemo) plantCanes(stage.scene, sim);
// characters: the ink rig (default) or greybox capsules (B); VFX + HUD only in ink mode
let ink = true;
let chars: CharacterRenderer = new InkCharacterRenderer();
chars.init(stage.scene);
const vfx = new InkVfx();
vfx.attach(sim.events);
const beforeVfx = new Set(stage.scene.children);
vfx.init(stage.scene, stage.camera);
/** The meshes InkVfx added to the scene: hidden in greybox mode (it keeps simulating, so nothing freezes). */
const vfxObjects = stage.scene.children.filter((o) => !beforeVfx.has(o));
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
hud.attach(sim.events);
function setInk(on: boolean) {
  ink = on;
  chars.dispose();
  chars = on ? new InkCharacterRenderer() : new GreyboxCharacters();
  chars.init(stage.scene);
  debug = !on;
  for (const o of vfxObjects) o.visible = on;
  if (!on) cam.shake = { x: 0, y: 0, z: 0 };
}

// --- feature teleports (T) and respawn (G) -------------------------------------------------------
const FEATURES: { name: string; pos: Vec3; yaw: number }[] = [
  { name: 'meadow', pos: { x: 0, y: 0, z: 2 }, yaw: 0 },
  { name: 'vault wall (1 m)', pos: { x: 4, y: 0, z: 12 }, yaw: 0 },
  { name: 'stream (sprint across: water run)', pos: { x: 20, y: 0, z: 34 }, yaw: 0 },
  { name: 'ford (wade)', pos: { x: 35, y: 0, z: 40 }, yaw: 0 },
  { name: 'cliff (12 m, climbable)', pos: { x: 15, y: 0, z: 72 }, yaw: 0 },
  { name: 'wall-run wall (east face)', pos: { x: 38, y: 0, z: 58 }, yaw: -0.3 },
  { name: 'wall-jump shaft', pos: { x: -42.5, y: 0, z: 74 }, yaw: Math.PI / 2 },
  { name: 'plateau tunnel (slide)', pos: { x: 4, y: 12, z: 90 }, yaw: Math.PI / 2 },
  { name: 'fort wall (8 m, climbable)', pos: { x: -10, y: 0, z: 142 }, yaw: 0 },
];
let featureIdx = 0;
let pending: 'teleport' | 'respawn' | null = null;
window.addEventListener('keydown', (e) => {
  if (e.repeat || !player.alive()) return; // no auto-repeat; dead: wait for the respawn
  if (e.code === 'KeyT') pending = 'teleport';
  if (e.code === 'KeyG') pending = 'respawn';
  if (e.code === 'KeyB') setInk(!ink);
});

// --- events: hit-stop / slow-mo, event log --------------------------------------------------------
let slowT = 0;
let slowScale = 1;
const slow = (scale: number, duration: number) => {
  if (duration <= 0) return;
  slowScale = Math.min(slowT > 0 ? slowScale : 1, scale);
  slowT = Math.max(slowT, duration);
};
sim.events.on('timeScale', (e) => slow(e.scale, e.duration));
sim.events.on('perfectDodge', () => slow(FEEL.perfectDodge.scale, FEEL.perfectDodge.duration));
const eventLog: { t: number; text: string }[] = [];
const fmt = (v: Vec3) => `${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`;
sim.events.onAny((type, p) => {
  if (type === 'footstep') return;
  const e = p as GameEvents[keyof GameEvents];
  let text = String(type);
  if (type === 'jump') text += ` ${(e as GameEvents['jump']).kind}`;
  if (type === 'land') text += ` ${(e as GameEvents['land']).impact.toFixed(1)} m/s`;
  if (type === 'dodge') text += (e as GameEvents['dodge']).air ? ' (air dash)' : ' (roll)';
  if (type === 'wallContact') text += ` n=${fmt((e as GameEvents['wallContact']).normal)}`;
  if (type === 'playerDamaged') text += ` hp ${(e as GameEvents['playerDamaged']).hp}`;
  if (type === 'checkpoint') text += ` #${(e as GameEvents['checkpoint']).id}`;
  eventLog.push({ t: sim.time, text });
  if (eventLog.length > 8) eventLog.shift();
});

let debug = false;
const trail: { pos: Vec3; t: number }[] = [];
const prevPos = new Map<number, Vec3>();
const telegraphs: { id: number; until: number }[] = [];

pocOverlay('Movement & Parkour', [
  'Click the view to capture the mouse (look around); Esc releases it',
  'W A S D: move (camera-relative; two keys = a crisp diagonal)',
  'Sword: left click (hold: charge the spin) · assassinate: left click when the prompt shows · shuriken: E · lock-on: Q (or middle click) · abilities when unlocked: X Berserk · R Fire · F Phase',
  'Space: jump · double jump · wall jump · climb leap · mantle from a hang · long jump out of a slide',
  'Shift: tap = dodge roll / air dash (i-frames) · hold = sprint (out of the roll; only while held)',
  'Sneak: hold Left Ctrl or tap C to toggle · press while running to slide · release a wall / ledge',
  'Jump onto a wall or tree to climb (blue-edged faces; W/S/A/D on the wall) · running into a climbable face just stops you · run into plain walls to wall-run (along or up; along climbable ones only at an angle; never on trees)',
  'Ledges: grabbed automatically, W or Space mantles, S + Space jumps away · low walls vault at speed',
  'Water: wade in the shallows · sprint onto a river to run on the water (≤ 1.6 s per trip from dry ground; Shift = air dash off it) · swim in deep water, Space jumps out — in deep water you cannot dodge: get out',
  'B: ink rig + VFX + HUD ⇄ greybox + debug HUD · F1: debug HUD · T: teleport to the next feature · G: respawn at start · H or `: hide this panel',
  'Flow: vault fences and low walls at speed without slowing · run at a ledge with W held to pull straight over it · jump head-on into a plain wall to run up it · vines climb faster · chained moves keep their speed',
  'Jump into a wall and press Space again to kick off it — two close walls make a ladder; tall sheer walls need a vine',
  'Scripted demos: add ?demo=flow, kick, sprint, wallrun, climb, cliffstop, vault, slide, water or swim to the URL (&amp;at=&lt;s&gt; freezes at a sim time); &amp;pause=&lt;anim&gt;[:seconds] (e.g. &amp;pause=wallRun:0.4) freezes once that anim has played that long',
  'Thick canes: ?demo=dense — a trail through growth that slows every gait; try a sprint, a roll and Phase (F) off the trail',
  'The red dummies near the start swing at you (watch for the red ring): dodge through for a perfect dodge',
]);

function teleport(pos: Vec3, yaw: number) {
  player.teleport(pos, sim.context(emptyInput(), FIXED_DT), yaw);
  cam.snap(player.pos, yaw);
  prevPos.clear();
  trail.length = 0;
}

function sparStep(dt: number) {
  const ctx = sim.context(emptyInput(), dt);
  for (const d of dummies) {
    const s = spar.get(d.id)!;
    if (!d.alive() || !player.alive()) continue;
    const near = distXZ(d.pos, player.pos) < REACH && Math.abs(d.pos.y - player.pos.y) < 1.5;
    if (s.wind >= 0) {
      s.wind += dt;
      if (s.wind >= WINDUP) {
        s.wind = -1;
        s.cd = 1.6;
        if (near) deliverHit(ctx, player, makeHit(d, player, { kind: 'enemySlash', damage: 1, knockback: 6 }));
      }
      continue;
    }
    s.cd -= dt;
    if (s.cd <= 0 && near) {
      s.wind = 0;
      d.yaw = Math.atan2(player.pos.x - d.pos.x, player.pos.z - d.pos.z);
      telegraphs.push({ id: d.id, until: sim.time + WINDUP });
      sim.events.emit('enemyTelegraph', { enemyId: d.id, pos: { ...d.pos }, kind: 'slash', duration: WINDUP });
    }
  }
}

// --- ?demo=wallrun | climb | shaft | slide | vault: a scripted autopilot (same scripts as the unit tests) ----------
type Demo = { start: { pos: Vec3; yaw: number }; drive(i: InputState): void };
const demoName = new URLSearchParams(location.search).get('demo');
const press = (i: InputState, a: Action) => {
  i.down[a] = true;
  i.pressed[a] = true;
};
const hold = (i: InputState, ...as: Action[]) => {
  for (const a of as) i.down[a] = true;
  i.move = { x: 0, y: 1 };
};
let demoJumped = false;
let demoRan = false;
const flowDrive = flowScript();
const kickDrive = kickDemoScript();
const DEMOS: Record<string, Demo> = {
  kick: {
    // the wall-kick ladder: jump at the west wall, Space on every wall contact, up onto the 6 m roof
    start: { pos: { ...KICK_DEMO_START }, yaw: 0 },
    drive(i) {
      const m = player.motor;
      const s = kickDrive({ pos: player.pos, grounded: m.grounded, mode: m.mode, modeTime: m.modeTime });
      i.move = s.move;
      i.down.jump = s.press || (!m.grounded && player.motor.vel.y > 0);
      i.pressed.jump = s.press;
      i.cameraYaw = 0;
    },
  },
  flow: {
    // the flow line with sprint held (the same script as the flow-line unit test)
    start: { pos: { ...FLOW_START }, yaw: 0 },
    drive(i) {
      const m = player.motor;
      const s = flowDrive({ pos: player.pos, grounded: m.grounded, mode: m.mode, modeTime: m.modeTime });
      Object.assign(i.down, s.down);
      Object.assign(i.pressed, s.pressed);
      i.held.sprint = s.held.sprint;
      i.move = { ...s.move };
      i.cameraYaw = s.cameraYaw;
    },
  },
  sprint: {
    // a slalom on the meadow: X held, the stick swinging ± 45° every 0.3 s (carved turns keep the speed)
    start: { pos: { x: -20, y: 0, z: -8 }, yaw: 0 },
    drive(i) {
      i.down.sprint = true;
      const side = Math.floor(sim.time / 0.3) % 2 === 0 ? 1 : -1;
      i.move = { x: side * Math.SQRT1_2, y: Math.SQRT1_2 };
      i.cameraYaw = 0;
    },
  },
  swim: {
    start: { pos: { x: -6, y: -1.4, z: 50 }, yaw: 0 },
    drive(i) {
      hold(i, 'forward');
      i.cameraYaw = 0;
    },
  },
  water: {
    start: { pos: { x: 20, y: 0, z: 34 }, yaw: 0 },
    drive(i) {
      hold(i, 'forward', 'sprint');
      i.cameraYaw = 0;
    },
  },
  wallrun: {
    start: { pos: { x: 38, y: 0, z: 58 }, yaw: -0.25 },
    drive(i) {
      hold(i, 'forward', 'sprint');
      if (player.motor.mode === 'wallRun') demoRan = true;
      i.cameraYaw = demoRan ? 0 : yawOf({ x: 33.5 - player.pos.x, y: 0, z: 74 - player.pos.z });
      if (!demoJumped && player.pos.z > 67 && player.motor.grounded) {
        demoJumped = true;
        press(i, 'jump');
      }
    },
  },
  climb: {
    // walk at the cliff (you just stop against it), then jump onto it → climb
    start: { pos: { x: 15, y: 0, z: 76 }, yaw: 0 },
    drive(i) {
      hold(i, 'forward');
      i.cameraYaw = 0;
      if (!demoJumped && sim.time > 1.2 && player.motor.grounded) {
        demoJumped = true;
        press(i, 'jump');
      }
    },
  },
  cliffstop: {
    // walking into the climbable cliff on the ground: no climb, the body stops at the face
    start: { pos: { x: 15, y: 0, z: 76 }, yaw: 0 },
    drive(i) {
      hold(i, 'forward');
      i.cameraYaw = 0;
    },
  },
  vault: {
    start: { pos: { x: 4, y: 0, z: 12 }, yaw: 0 },
    drive(i) {
      hold(i, 'forward', 'sprint');
      i.cameraYaw = 0;
    },
  },
  slide: {
    start: { pos: { x: 4, y: 12, z: 90 }, yaw: Math.PI / 2 },
    drive(i) {
      hold(i, 'forward', 'sprint');
      i.cameraYaw = Math.PI / 2;
      if (!demoJumped && player.pos.x > 11) {
        demoJumped = true;
        press(i, 'sneak');
      }
    },
  },
};
const demo = demoName && Object.hasOwn(DEMOS, demoName) ? DEMOS[demoName] : undefined;
/** `&amp;pause=&lt;anim&gt;[:seconds]` freezes the sim once the player's anim has played that long (deterministic screenshots). */
const pauseSpec = new URLSearchParams(location.search).get('pause');
const [pauseAnim, pauseAfter] = pauseSpec ? [pauseSpec.split(':')[0], Number(pauseSpec.split(':')[1] ?? 0.2)] : [null, 0];
/** `&amp;at=&lt;seconds&gt;` freezes the sim at that sim time. */
const pauseAt = Number(new URLSearchParams(location.search).get('at') ?? NaN);
if (demo) {
  player.teleport(demo.start.pos, sim.context(emptyInput(), FIXED_DT), demo.start.yaw);
  cam.snap(player.pos, demo.start.yaw);
}

const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (demo) {
      demo.drive(i);
      // wallrun / water: the camera swings out to watch from the side
      const side = demoName === 'wallrun' || demoName === 'flow' ? -0.9 : demoName === 'water' || demoName === 'swim' ? 0.9 : i.cameraYaw;
      cam.yaw = dampAngle(cam.yaw, side, 3, FIXED_DT);
    }
    if (i.pressed.debug) debug = !debug;
    if (!player.alive()) pending = null;
    if (pending === 'teleport') {
      featureIdx = (featureIdx + 1) % FEATURES.length;
      const f = FEATURES[featureIdx];
      teleport(f.pos, f.yaw);
    } else if (pending === 'respawn') {
      featureIdx = 0;
      player.respawn(level.spawns.player, sim.context(emptyInput(), FIXED_DT));
      cam.snap(player.pos, level.spawns.playerYaw);
      prevPos.clear();
    }
    pending = null;
    let scale = 1;
    if (slowT > 0) {
      slowT -= FIXED_DT;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    sim.step(i, FIXED_DT * scale);
    sparStep(FIXED_DT * scale);
    if (Number.isFinite(pauseAt) && sim.time >= pauseAt) loop.paused = true;
    if (pauseAnim) {
      const v = player.view();
      if (v.anim === pauseAnim && v.animTime >= pauseAfter) loop.paused = true;
    }
    const sp = player.body.speedXZ();
    if (sp > MOVE.runSpeed * 0.8 || player.motor.mode !== 'ground') trail.push({ pos: { ...player.pos }, t: sim.time });
    while (trail.length && sim.time - trail[0].t > 0.35) trail.shift();
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    const pv = views.find((v) => v.id === player.id)!;
    const t = sim.time;
    const dt = loop.paused ? 0 : frameDt;
    cam.shake = ink ? vfx.shakeOffset() : { x: 0, y: 0, z: 0 };
    cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    chars.sync(views, dt, t);
    chars.syncProjectiles(sim.projectiles.map((p) => p.view()), dt, t);
    vfx.update(dt, views, t); // always simulated (effects expire normally); only drawn in ink mode
    if (!ink) for (const o of vfxObjects) o.visible = false; // the batches re-show themselves on flush
    hud.update(frameDt, buildHudView(sim.actors, player, false));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    if (ink) {
      vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
      hud.draw(ctx, stage.width, stage.height, t, stage.project);
    }
    drawOverlay(ctx, pv);
    if (denseDemo) {
      // (bottom left: the ink HUD has the top)
      const depth = denseDepth(sim, player.pos);
      const line = (text: string, y: number, font: string) => {
        ctx.font = font;
        ctx.textAlign = 'left';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(244,239,226,0.95)';
        ctx.strokeText(text, 32, y);
        ctx.fillStyle = '#17150f';
        ctx.fillText(text, 32, y);
      };
      line(`${player.body.speedXZ().toFixed(1)} m/s`, stage.height - 62, '700 34px system-ui, sans-serif');
      line(depth > 0 ? `${depth.toFixed(1)} m into the canes${depth >= DENSE_FULL_DEPTH ? ': full effect' : ''}` : 'Clear ground', stage.height - 32, '600 18px system-ui, sans-serif');
    }
  },
});
loop.start();

// --- overlay: speed trail, telegraph rings, HP pips, debug HUD ------------------------------------
function drawOverlay(ctx: CanvasRenderingContext2D, pv: CharacterView) {
  const W = stage.width;
  const H = stage.height;
  // speed trail: fading ink dots at the chest along the last 0.35 s
  for (const s of trail) {
    const p = stage.project({ x: s.pos.x, y: s.pos.y + 0.9, z: s.pos.z });
    if (!p.visible) continue;
    const a = 1 - (sim.time - s.t) / 0.35;
    ctx.fillStyle = `rgba(20,20,20,${(0.35 * a).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3 + 5 * a, 0, Math.PI * 2);
    ctx.fill();
  }
  // telegraph rings over sparring dummies
  for (let i = telegraphs.length - 1; i >= 0; i--) {
    const t = telegraphs[i];
    if (sim.time > t.until) {
      telegraphs.splice(i, 1);
      continue;
    }
    const d = dummies.find((x) => x.id === t.id)!;
    const p = stage.project({ x: d.pos.x, y: d.pos.y + 2.2, z: d.pos.z });
    if (!p.visible) continue;
    ctx.strokeStyle = '#c8231c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8 + 22 * ((t.until - sim.time) / WINDUP), 0, Math.PI * 2);
    ctx.stroke();
  }
  // HP pips (bottom left; the ink HUD draws its own)
  for (let i = 0; i < (ink ? 0 : PLAYER.maxHp); i++) {
    ctx.fillStyle = i < player.hp() ? '#c8231c' : 'rgba(20,20,20,0.2)';
    ctx.beginPath();
    ctx.arc(28 + i * 22, H - 28, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!player.alive()) {
    ctx.fillStyle = 'rgba(20,20,20,0.7)';
    ctx.font = '32px serif';
    ctx.textAlign = 'center';
    ctx.fillText('…', W / 2, H / 2);
  }
  if (!debug) return;
  const m = player.body;
  const n = m.wallNormal;
  const lines = [
    `mode ${m.mode}  anim ${pv.anim}  t ${pv.animTime.toFixed(2)}  progress ${pv.animProgress.toFixed(2)}`,
    `speed ${m.speedXZ().toFixed(1)} m/s  vy ${m.vel.y.toFixed(1)}  ${m.grounded ? 'grounded' : 'airborne'}  height ${m.height.toFixed(2)}`,
    `flow ${m.flowT > 0 ? m.flowT.toFixed(2) + ' s' : '—'}  sprint ${m.sprinting ? 'ON' : 'off'}  held ${m.sprintHeld ? 'yes' : 'no'}  air jump ${m.airJumpAvailable ? '1' : '0'}  air dash ${m.airDashAvailable ? '1' : '0'}`,
    `coyote ${(m.coyoteLeft() * 1000).toFixed(0)} ms  buffer ${(m.bufferLeft() * 1000).toFixed(0)} ms  dodge cd ${(m.dodgeCd * 1000).toFixed(0)} ms`,
    `i-frames ${m.dodgeInvulnerable ? 'YES' : 'no'}  wall n ${n ? fmt(n) : '—'}  climbDir ${pv.climbDir ? `${pv.climbDir.x.toFixed(1)},${pv.climbDir.y.toFixed(1)}` : '—'}`,
    `HP ${player.hp()}/${player.maxHp()}  pos ${fmt(m.pos)}  next T: ${FEATURES[(featureIdx + 1) % FEATURES.length].name}`,
    ...eventLog
      .slice()
      .reverse()
      .map((e) => `  ${e.t.toFixed(2)}s ${e.text}`),
  ];
  ctx.font = '12px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'left';
  const w = 470;
  const h = 16 * lines.length + 12;
  ctx.fillStyle = 'rgba(242,238,228,0.82)';
  ctx.fillRect(10, H - 50 - h, w, h);
  ctx.fillStyle = '#151515';
  lines.forEach((l, i) => ctx.fillText(l, 18, H - 50 - h + 18 + i * 16));
}
