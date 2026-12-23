// POC page: Combat & Weapons (3D). A playable third-person arena on the test range meadow:
// shadow-swipe combo, charge spin, shurikens, lock-on, sneak / plunge assassinations, enemy shurikens to dodge or cut.
// Player = the real parkour player (createPlayer, src/mechanics/player) + the real combat kit, on the greybox world.
// INK mode (default): the game's renderers — InkCharacterRenderer (rigged ink characters driven by CharacterView),
// InkVfx (swipe trails, charge ring, sparks from GameEvents) and InkHud (from buildHudView).
// GREYBOX mode (B): capsule characters + the POC's own sword-trail sectors, text HUD and shuriken markers.
// Both modes: F1 hit volumes / body boxes, floating damage numbers, the event log.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterRenderer, CharacterView, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import { cross3, norm3, sub3, type Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit, type CombatKitEx } from '../../mechanics/combat';
import { DEPTH, DEPTH_OFF } from '../../mechanics/combat/depth';
import { airUnder, APEX_VY, diveTarget, dropNumbers } from '../../mechanics/combat/drop';
import { createNinja } from '../../mechanics/enemies';
import { buildHudView, throwShuriken, type EnemyActor } from '../../mechanics/shared/enemy';
import { chestOf } from '../../mechanics/shared/targeting';
import { createPlayer, type Player } from '../../mechanics/player';
import { TrainingDummy } from '../../mechanics/shared/testing/stubs';
import { KnockdownDummy } from './knockdown';
import { ABILITY, ARCHER, NINJA } from '../../mechanics/shared/tuning';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

/** The controls as the game teaches them (main's key map, captain PR #37). */
const KEYS_LINE = `left click: sword (hold: charge; assassinate when prompted) · right click: heavy stroke (after two swipes: the launcher) · E: shuriken · Shift: dodge (hold: sprint) · C / Ctrl: sneak · Q: lock-on · X Berserk (5 s invincible; a press while staggered is dropped and does not lift a knockdown) · R Ink Fire (a bursting fireball, 3 charges) · F Phase (with a direction: a 6 m step; standing still: invisible up to ${ABILITY.phase.invisible} s, until you attack) — all unlocked here (?unlock=berserk,fire,phase / none)`;
const stage = createStage();
const level: Level = makeTestLevel();
/** Drop-attack platforms over the arena (4 m and 8 m), each with a dummy below its edge: T teleports onto them. */
const PLATFORMS = [
  { h: 4, x: -24, z: -8, dummy: { x: -24, z: -5.3 } },
  { h: 8, x: -14, z: -9, dummy: { x: -14, z: -6.3 } },
];
for (const [k, p] of PLATFORMS.entries()) level.solids.push({ id: 9800 + k, box: { min: { x: p.x - 1, y: 0, z: p.z - 1 }, max: { x: p.x + 1, y: p.h, z: p.z + 1 } }, material: 'wood', tag: 'crate' });
let platformAt = -1;
new GreyboxWorld().init(level, stage.scene, stage.renderer);
const greyChars = new GreyboxCharacters();
greyChars.init(stage.scene);
const inkChars = new InkCharacterRenderer();
inkChars.init(stage.scene);
const hud = new InkHud();
let vfx: InkVfx | null = null;
/** INK mode: the game's character / VFX / HUD renderers; GREYBOX mode (B): capsules + the POC's own HUD. */
let inkMode = true;
let paused = false;
/** V: sticky sneak (POC convenience: sneak without holding C / Ctrl). */
let stickySneak = false;
/** Digits 1–4: inspection slow motion (1×, ½×, ¼×, ⅒×) to check animations and VFX frame by frame. */
let slowmo = 1;
const SLOWMO: Record<string, number> = { Digit1: 1, Digit2: 0.5, Digit3: 0.25, Digit4: 0.1 };
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;

/**
 * Spawn presets for quick testing / headless screenshots: `?at=arena` starts 3 m from a dummy, `?at=behind` starts sneak-distance behind the unaware dummy
 * (hold C or toggle V for the prompt), `?at=crates` on top of the crate stack above the plunge dummy, `?at=ledge` on the
 * 6.4 m cliff ledge above the second plunge dummy. Default: the arena entrance.
 */
const PRESETS: Record<string, { x: number; y: number; z: number }> = {
  arena: { x: -16, y: 0, z: 0.6 },
  behind: { x: -27, y: 0, z: -4.6 },
  // on the top crate, toward its +X side: the overhead prompt shows from x ≈ 10.2 (head sight line, shared perception)
  crates: { x: 10.2, y: 5.01, z: 28 },
  ledge: { x: 0, y: 6.45, z: 79.1 },
  // on the drop platforms (facing their dummy: walk off the edge and attack while falling)
  drop4: { x: -24, y: 4.01, z: -8.3 },
  drop8: { x: -14, y: 8.01, z: -9.3 },
  // the centre of a ring of four real, alerted blades (createNinja): the depth bench's 4-squad, to feel the rhythm
  squad: { x: -12, y: 0, z: -5 },
  // 17.5 m south of the middle arena dummy: a run-up for the sprint attack / slide cut (?demo=sprint / slide)
  lane: { x: -16, y: 0, z: -14 },
};
const SQUAD = new URLSearchParams(location.search).get('at') === 'squad';
// the POC plays with every combat-depth rule on (rhythm is still off by default in the game until a cross-team test
// moves); `?depth=off` plays today's sword for comparison
Object.assign(DEPTH, new URLSearchParams(location.search).get('depth') === 'off' ? DEPTH_OFF : { whiffCost: true, rhythm: true, riposte: true });
const SPAWN = PRESETS[new URLSearchParams(location.search).get('at') ?? ''] ?? { x: -16, y: 0, z: -7 };
/** The enemy sentry that throws shurikens at you (dodge them with Shift or cut them out of the air with a swipe). */
const SENTRY_ID = 70;
/**
 * The ARROW TURRET: a stationary stand-in for an archer, 18 m north of the arena entrance. Every 3 s it draws for the
 * real ARCHER.drawTelegraph (0.9 s, `enemyTelegraph` with that duration), freezes its aim ARCHER.aimLock before the
 * release (the player's chest, the drop compensated) and looses an arrow with the ARCHER numbers through the real
 * kit factory — dodge it, sidestep inside the last quarter second, or cut it with a swipe.
 */
const TURRET_ID = 71;
const TURRET_PERIOD = 3;

interface World {
  sim: Sim;
  kit: CombatKitEx;
  player: Player;
  dummies: TrainingDummy[];
  /** `?at=squad`: four real blades around the player (alerted at once). */
  ninjas: EnemyActor[];
}

let W: World;
let sentryOn = true;
let sentryT = 2;
let turretOn = true;
let turretT = TURRET_PERIOD;
let turretDrawing = false;
let turretAim: Vec3 | null = null;
let debug = false;
let slowT = 0;
let slowScale = 1;
let trauma = 0;
const prevPos = new Map<number, Vec3>();
const floaters: { pos: Vec3; text: string; color: string; t: number }[] = [];
const eventLog: string[] = [];
const trails: { mesh: THREE.Mesh; t: number; life: number }[] = [];

function build(): World {
  const sim = new Sim(level);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: SPAWN, yaw: 0, combat: kit.combat });
  // DEV SWITCH (POC only): the boss abilities are unlocked here — `?unlock=` picks which (comma list of
  // berserk, fire, phase; `none` locks all; default: all three)
  const unlockParam = new URLSearchParams(location.search).get('unlock') ?? 'berserk,fire,phase';
  for (const id of ['berserk', 'fire', 'phase'] as const) if (unlockParam.split(',').includes(id)) kit.combat.grantAbility?.(id);
  sim.add(player); // the player first: enemies see this step's state
  // light dummies get the KNOCKDOWN reaction (a slide attack's leg cut puts them down); the gold shogun does not
  const ninja = (id: number, x: number, z: number) => new KnockdownDummy({ id, pos: { x, y: 0, z }, yaw: Math.PI, hp: 30, reviveAfter: 3 });
  const dummies = [
    ninja(50, -20, 2),
    ninja(51, -16, 3.5),
    ninja(52, -12, 2),
    new TrainingDummy({ id: 60, kind: 'shogun', pos: { x: -25, y: 0, z: 9 }, yaw: Math.PI, hp: 320, damageTakenMul: 0.5, reviveAfter: 5 }),
    // unaware, back turned to the spawn: sneak up behind it (C) and left click
    new TrainingDummy({ id: 61, pos: { x: -27, y: 0, z: -3 }, yaw: 0, hp: 30, reviveAfter: 4, awareness: 'unaware' }),
    // unaware at the foot of the crate stack (3 m + 2 m, climbable, at x 10, z 28): jump onto each crate, then drop on it
    new TrainingDummy({ id: 62, pos: { x: 12.4, y: 0, z: 28 }, yaw: Math.PI / 2, hp: 30, reviveAfter: 4, awareness: 'unaware' }),
    // unaware below the 6.4 m cliff ledge (z 79–80): jump onto the cliff and climb, hang under the ledge or stand on it, left click plunges
    new TrainingDummy({ id: 63, pos: { x: 0, y: 0, z: 77.4 }, yaw: Math.PI, hp: 30, reviveAfter: 4, awareness: 'unaware' }),
    // the sentry (throws enemy shurikens)
    new TrainingDummy({ id: SENTRY_ID, pos: { x: -8, y: 0, z: 13 }, yaw: Math.PI, hp: 30, reviveAfter: 5 }),
    // below the drop platforms
    ...PLATFORMS.map((p, k) => new TrainingDummy({ id: 64 + k, pos: { x: p.dummy.x, y: 0, z: p.dummy.z }, yaw: Math.PI, hp: 40, reviveAfter: 3 })),
    // the arrow turret (an archer stand-in: telegraphed arrows every 3 s, archer hp)
    new TrainingDummy({ id: TURRET_ID, pos: { x: -16, y: 0, z: 11 }, yaw: Math.PI, hp: ARCHER.hp, reviveAfter: 5 }),
  ];
  for (const d of dummies) sim.add(d);
  const ninjas: EnemyActor[] = [];
  if (SQUAD) {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const n = createNinja({ id: 900 + k, kind: 'ninja', pos: { x: SPAWN.x + Math.sin(a) * 4, y: 0, z: SPAWN.z + Math.cos(a) * 4 }, yaw: a + Math.PI, groupId: 10 }, level, { shuriken: kit.shuriken });
      ninjas.push(n);
      sim.add(n);
    }
    const ctx = sim.context(emptyInput(), FIXED_DT);
    for (const n of ninjas) n.notice(ctx, player.pos, 'group');
  }
  sim.events.onAny((t, p) => onEvent(t, p as never));
  return { sim, kit, player, dummies, ninjas };
}

function makeVfx(): InkVfx {
  const v = new InkVfx();
  v.attach(W.sim.events);
  v.init(stage.scene, stage.camera);
  v.setGroundSampler((x, z, nearY) => {
    const g = W.sim.physics.groundHeight(x, z, nearY + 0.5);
    return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : W.sim.physics.terrain.normal(x, z) };
  });
  return v;
}

/** B: switch between the ink renderers and the greybox + POC overlay. */
function setInkMode(on: boolean): void {
  inkMode = on;
  const t = W.sim.time;
  if (on) {
    greyChars.sync([]);
    greyChars.syncProjectiles([]);
    vfx = makeVfx();
  } else {
    inkChars.sync([], 0, t);
    inkChars.syncProjectiles([], 0, t);
    vfx?.dispose();
    vfx = null;
  }
}

function reset(): void {
  W = build();
  vfx?.attach(W.sim.events);
  hud.attach(W.sim.events);
  prevPos.clear();
  floaters.length = 0;
  eventLog.length = 0;
  slowT = 0;
  trauma = 0;
  turretT = TURRET_PERIOD;
  turretDrawing = false;
  turretAim = null;
  cam.snap(SPAWN, 0);
}

// ---------------------------------------------------------------------------------------------- events → POC feedback
const fmt = (v: Vec3) => `${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`;
let dropRing: { to: Vec3; radius: number; until: number } | null = null;
/**
 * `?demo=dive` (with ?at=drop4 / drop8): after 1.5 s the POC walks the player off the platform toward its dummy, dives
 * as soon as he falls and switches to ¼× slow motion — a hands-free look at the drop attack (headless screenshots).
 */
const DEMO = new URLSearchParams(location.search).get('demo');
const DEMO_DIVE = DEMO === 'dive';
let demoPhase: 'wait' | 'walk' | 'fall' | 'done' = DEMO_DIVE ? 'wait' : 'done';
/**
 * `?demo=sprint` / `?demo=slide` (with ?at=lane): after 1 s the POC sprints the player at the middle dummy; at 4.5 m it
 * sprint-attacks (sprint) — or at 6.5 m it slides and cuts its legs once the slide has lasted minSlideTime (slide) — and
 * switches to ¼× slow motion with F1 on (headless screenshots of the C3 moves).
 */
let specialPhase: 'wait' | 'run' | 'slide' | 'done' = DEMO === 'sprint' || DEMO === 'slide' ? 'wait' : 'done';
function demoSpecial(i: InputState): void {
  if (specialPhase === 'done') return;
  if (specialPhase === 'wait') {
    if (W.sim.time >= 1) specialPhase = 'run';
    return;
  }
  const target = W.dummies.find((d) => d.id === 51)!;
  const dist = Math.hypot(target.pos.x - W.player.pos.x, target.pos.z - W.player.pos.z);
  i.move = { x: 0, y: 1 };
  i.cameraYaw = 0;
  if (specialPhase === 'run') {
    i.down.sprint = true;
    if (DEMO === 'sprint' && dist <= 4.5) {
      i.pressed.attack = true;
      i.down.attack = true;
      slowmo = 0.25;
      debug = true;
      specialPhase = 'done';
    } else if (DEMO === 'slide' && dist <= 4.5) {
      i.pressed.sneak = true;
      i.down.sneak = true;
      specialPhase = 'slide';
    }
    return;
  }
  i.down.sneak = true;
  if (W.player.motor.mode === 'slide' && W.player.motor.modeTime >= 0.12) {
    i.pressed.attack = true;
    i.down.attack = true;
    slowmo = 0.25;
    debug = true;
    specialPhase = 'done';
  }
}
/**
 * `?demo=thrust` / `heavy` / `launcher` (with ?at=lane): after 1 s the POC walks at the middle dummy and plays the
 * stroke — the thrust from 5.5 m with the stick forward; the heavy at 2.2 m; the launcher as light, light, heavy —
 * then switches to ¼ speed and F1 (for headless screenshots of the V1 / V2 verbs).
 */
let strokeT = -1;
let launcherJumpAt = -1;
let launcherStage = 0;
let launcherWin = -1;
/** The rhythm window is open right now. */
const openWindow = () => {
  const r = W.kit.combat.rhythmDebug();
  return !!r.window && r.clock >= r.window.opens && r.clock <= r.window.closes;
};
/**
 * `?demo=berserk` / `fire` / `phase` (with ?at=lane): after 1 s the POC walks at the middle dummy and uses the ability —
 * Berserk at 4 m, Ink Fire at 9 m, a Phase step forward at 9 m — then ¼ speed and F1 (headless screenshots).
 */
let abilityDone = false;
function demoAbility(i: InputState): void {
  if (DEMO !== 'berserk' && DEMO !== 'fire' && DEMO !== 'phase') return;
  if (W.sim.time < 1 || abilityDone) return;
  const target = W.dummies.find((d) => d.id === 51)!;
  const dist = Math.hypot(target.pos.x - W.player.pos.x, target.pos.z - W.player.pos.z);
  i.cameraYaw = 0;
  const at = DEMO === 'berserk' ? 4 : 9;
  if (dist > at) {
    i.move = { x: 0, y: 1 };
    return;
  }
  const key = DEMO === 'berserk' ? 'ability1' : DEMO === 'fire' ? 'ability2' : 'ability3';
  (i.pressed as Record<string, boolean>)[key] = true;
  (i.down as Record<string, boolean>)[key] = true;
  if (DEMO === 'phase') i.move = { x: 0, y: 1 };
  slowmo = 0.25;
  debug = true;
  abilityDone = true;
}

function demoStrokes(i: InputState): void {
  if (DEMO !== 'thrust' && DEMO !== 'heavy' && DEMO !== 'launcher') return;
  if (W.sim.time < 1 || strokeT === -2) return;
  const target = W.dummies.find((d) => d.id === 51)!;
  const dist = Math.hypot(target.pos.x - W.player.pos.x, target.pos.z - W.player.pos.z);
  i.cameraYaw = 0;
  if (strokeT < 0) {
    const at = DEMO === 'thrust' ? 5.5 : 2.2;
    if (dist > at) {
      i.move = { x: 0, y: 1 };
      return;
    }
    strokeT = W.sim.time;
  }
  const t = W.sim.time - strokeT;
  const press = (a: 'attack' | 'heavy') => {
    i.pressed[a] = true;
    i.down[a] = true;
  };
  if (DEMO === 'thrust') {
    i.move = { x: 0, y: 1 };
    press('attack');
    slowmo = 0.25;
    debug = true;
    strokeT = -2;
  } else if (DEMO === 'heavy') {
    press('heavy');
    slowmo = 0.25;
    debug = true;
    strokeT = -2;
  } else {
    // light, light, launcher — then (once it has hit) jump-cancel toward the launched dummy and two air swipes
    // (threshold triggers: a headless frame may step the sim several times)
    const last = W.kit.combat.rhythmDebug().last;
    if (launcherStage === 0) {
      press('attack');
      launcherStage = 1;
    } else if (launcherStage === 1 && openWindow()) {
      press('attack'); // swipe 2, in swipe 1's timing window
      launcherWin = W.kit.combat.rhythmDebug().window!.opens;
      launcherStage = 2;
    } else if (launcherStage === 2 && openWindow() && W.kit.combat.rhythmDebug().window!.opens !== launcherWin) {
      press('heavy'); // the launcher, in swipe 2's window
      launcherStage = 3;
    } else if (launcherStage === 3 && last?.move === 'launcher' && W.player.motor.grounded && W.player.view().attackPhase === 'recovery') {
      i.pressed.jump = true;
      i.down.jump = true;
      i.move = { x: 0, y: 1 };
      launcherJumpAt = t;
      launcherStage = 4;
    } else if (launcherStage === 4 && t > launcherJumpAt) {
      i.move = { x: 0, y: 1 };
      press('attack');
      launcherStage = 5;
    } else if (launcherStage === 5 && t >= launcherJumpAt + 0.15) {
      i.move = { x: 0, y: 1 };
      press('attack');
      slowmo = 0.1;
      debug = true;
      strokeT = -2;
    } else if (launcherStage >= 4) i.move = { x: 0, y: 1 };
  }
}

function demoDive(i: InputState): void {
  if (demoPhase === 'done') return;
  if (demoPhase === 'wait') {
    if (W.sim.time >= 1.5) demoPhase = 'walk';
    return;
  }
  if (demoPhase === 'walk') {
    i.move = { x: 0, y: 1 };
    i.cameraYaw = 0;
    if (!W.player.motor.grounded) demoPhase = 'fall';
    return;
  }
  if (W.player.vel.y < 0) {
    i.pressed.attack = true;
    i.down.attack = true;
    slowmo = 0.25;
    debug = true;
    demoPhase = 'done';
  }
}
function onEvent<K extends keyof GameEvents>(type: K, e: GameEvents[K]): void {
  const any = e as Record<string, unknown>;
  if (type === 'dropStart') {
    const d = e as GameEvents['dropStart'];
    dropRing = { to: d.to, radius: d.radius, until: W.sim.time + d.duration + 0.6 };
  }
  switch (type) {
    case 'timeScale': {
      const ts = e as GameEvents['timeScale'];
      slowScale = ts.scale;
      slowT = Math.max(slowT, ts.duration);
      break;
    }
    case 'shake':
      trauma = Math.min(1, trauma + (e as GameEvents['shake']).trauma);
      break;
    case 'hit': {
      const h = e as GameEvents['hit'];
      floaters.push({ pos: { ...h.pos, y: h.pos.y + 0.6 }, text: `${Math.round(h.damage)}${h.killed ? '!' : ''}`, color: h.kind === 'enemyShuriken' || h.kind === 'enemyArrow' ? P.enemyRed : h.heavy ? P.sun : P.ink, t: 0 });
      break;
    }
    case 'deflect':
      floaters.push({ pos: { ...(e as GameEvents['deflect']).pos }, text: 'cut', color: P.wash, t: 0 });
      break;
    case 'swipe':
      if (!inkMode) addSwipeTrail(e as GameEvents['swipe']); // INK mode: InkVfx draws the trail
      break;
    case 'chargeRelease':
      if (!inkMode) addSpinTrail(e as GameEvents['chargeRelease']);
      break;
  }
  if (type === 'footstep' || type === 'shake' || type === 'timeScale' || type === 'land') return;
  const parts = Object.entries(any)
    .filter(([k]) => k !== 'pos' && k !== 'dir' && k !== 'planeNormal' && k !== 'vel' && k !== 'normal')
    .map(([k, v]) => `${k}=${typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : v && typeof v === 'object' ? fmt(v as Vec3) : String(v)}`);
  eventLog.push(`${W ? W.sim.time.toFixed(2) : '0.00'}  ${type}  ${parts.join(' ')}`);
  if (eventLog.length > 12) eventLog.shift();
}

// ---------------------------------------------------------------------------------------------- sword trails (POC only)
const trailMat = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });

/** A ring sector in the swipe plane: x-axis = bisector, z-axis = planeNormal. */
function addSwipeTrail(e: GameEvents['swipe']): void {
  const geo = new THREE.RingGeometry(e.radius * 0.45, e.radius, 32, 1, -e.arc / 2, e.arc);
  const mesh = new THREE.Mesh(geo, trailMat(e.comboIndex === 2 ? P.scarfRed : P.ink));
  const n = norm3(e.planeNormal);
  const u = norm3(sub3(e.dir, { x: n.x * (e.dir.x * n.x + e.dir.y * n.y + e.dir.z * n.z), y: n.y * (e.dir.x * n.x + e.dir.y * n.y + e.dir.z * n.z), z: n.z * (e.dir.x * n.x + e.dir.y * n.y + e.dir.z * n.z) }));
  const v = cross3(n, u);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.set(u.x, v.x, n.x, e.pos.x, u.y, v.y, n.y, e.pos.y, u.z, v.z, n.z, e.pos.z, 0, 0, 0, 1);
  stage.scene.add(mesh);
  trails.push({ mesh, t: 0, life: 0.18 });
}

function addSpinTrail(e: GameEvents['chargeRelease']): void {
  const geo = new THREE.RingGeometry(e.radius * 0.7, e.radius, 48);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, trailMat(e.charge >= 0.5 ? P.scarfRed : P.ink));
  mesh.position.set(e.pos.x, e.pos.y, e.pos.z);
  stage.scene.add(mesh);
  trails.push({ mesh, t: 0, life: 0.3 });
}

function updateTrails(dt: number): void {
  for (let i = trails.length - 1; i >= 0; i--) {
    const tr = trails[i];
    tr.t += dt;
    (tr.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.max(0, 1 - tr.t / tr.life);
    if (tr.t >= tr.life) {
      tr.mesh.removeFromParent();
      tr.mesh.geometry.dispose();
      (tr.mesh.material as THREE.Material).dispose();
      trails.splice(i, 1);
    }
  }
}

// ---------------------------------------------------------------------------------------------- F1 debug volumes
const debugLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff2200, depthTest: false, transparent: true }));
debugLines.renderOrder = 10;
debugLines.frustumCulled = false;
stage.scene.add(debugLines);

function boxLines(out: number[], b: { min: Vec3; max: Vec3 }): void {
  const xs = [b.min.x, b.max.x];
  const ys = [b.min.y, b.max.y];
  const zs = [b.min.z, b.max.z];
  for (const y of ys) {
    out.push(xs[0], y, zs[0], xs[1], y, zs[0], xs[1], y, zs[0], xs[1], y, zs[1], xs[1], y, zs[1], xs[0], y, zs[1], xs[0], y, zs[1], xs[0], y, zs[0]);
  }
  for (const x of xs) for (const z of zs) out.push(x, ys[0], z, x, ys[1], z);
}

function circleLines(out: number[], c: Vec3, r: number, a0: number, a1: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    out.push(c.x + Math.sin(t0) * r, c.y, c.z + Math.cos(t0) * r, c.x + Math.sin(t1) * r, c.y, c.z + Math.cos(t1) * r);
  }
}

function updateDebug(): void {
  debugLines.visible = debug;
  if (!debug) return;
  const out: number[] = [];
  for (const a of W.sim.actors) if (a.alive()) boxLines(out, a.bounds());
  const vol = W.kit.combat.activeVolume(W.player.motor);
  if (vol && 'wedge' in vol) {
    const w = vol.wedge;
    const mid = Math.atan2(w.dir.x, w.dir.z);
    for (const dy of [-w.halfHeight, 0, w.halfHeight]) {
      const c = { x: w.center.x, y: w.center.y + dy, z: w.center.z };
      circleLines(out, c, w.radius, mid - w.arc / 2, mid + w.arc / 2, 24);
      for (const a of [mid - w.arc / 2, mid + w.arc / 2]) out.push(c.x, c.y, c.z, c.x + Math.sin(a) * w.radius, c.y, c.z + Math.cos(a) * w.radius);
    }
  } else if (vol && 'sphere' in vol) {
    const s = vol.sphere;
    for (const dy of [-s.halfHeight, 0, s.halfHeight]) {
      const r = Math.sqrt(Math.max(0, s.radius * s.radius - dy * dy));
      circleLines(out, { x: s.center.x, y: s.center.y + dy, z: s.center.z }, r, 0, Math.PI * 2, 48);
    }
  }
  // shuriken flight: a short velocity tick per live projectile
  for (const p of W.sim.projectiles) {
    const v = p.view();
    if (v.stuck) continue;
    out.push(v.pos.x, v.pos.y, v.pos.z, v.pos.x - v.vel.x * 0.05, v.pos.y - v.vel.y * 0.05, v.pos.z - v.vel.z * 0.05);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  debugLines.geometry.dispose();
  debugLines.geometry = g;
}

// ---------------------------------------------------------------------------------------------- the sentry
function sentryStep(dt: number): void {
  const s = W.dummies.find((d) => d.id === SENTRY_ID)!;
  if (!sentryOn || !s.alive() || !W.player.alive()) return;
  const from = chestOf(s);
  const to = chestOf(W.player);
  const d = sub3(to, from);
  const dist = Math.hypot(d.x, d.y, d.z);
  if (dist > 16) return;
  sentryT -= dt;
  if (sentryT > 0) return;
  sentryT = 2.6;
  const dir = norm3(d);
  const ctx = W.sim.context(emptyInput(), FIXED_DT);
  W.sim.events.emit('enemyTelegraph', { enemyId: s.id, pos: { ...s.pos }, kind: 'throw', duration: 0 });
  throwShuriken(ctx, W.kit.shuriken, {
    ownerId: s.id,
    faction: 'enemy',
    pos: { x: from.x + dir.x * 0.6, y: from.y + dir.y * 0.6, z: from.z + dir.z * 0.6 },
    vel: { x: dir.x * NINJA.shurikenSpeed, y: dir.y * NINJA.shurikenSpeed, z: dir.z * NINJA.shurikenSpeed },
    damage: NINJA.shurikenDamage,
    hitKind: 'enemyShuriken',
  });
}

// ---------------------------------------------------------------------------------------------- the arrow turret
function turretStep(dt: number): void {
  const s = W.dummies.find((d) => d.id === TURRET_ID)!;
  if (!turretOn || !s.alive() || !W.player.alive()) {
    turretT = TURRET_PERIOD;
    turretDrawing = false;
    return;
  }
  const from = chestOf(s);
  const chest = chestOf(W.player);
  const dist = Math.hypot(chest.x - from.x, chest.z - from.z);
  if (dist > ARCHER.maxRange && !turretDrawing) return;
  turretT -= dt;
  if (!turretDrawing && turretT <= ARCHER.drawTelegraph) {
    turretDrawing = true;
    turretAim = null;
    W.sim.events.emit('enemyTelegraph', { enemyId: s.id, pos: { ...s.pos }, kind: 'throw', duration: ARCHER.drawTelegraph });
  }
  if (turretDrawing && turretAim === null && turretT <= ARCHER.aimLock) {
    // the aim freezes here: the player's chest now, raised by the arrow's drop over the distance
    const t = Math.max(0, dist / ARCHER.arrowSpeed - ARCHER.arrowFlatTime);
    turretAim = { x: chest.x, y: chest.y + 0.5 * ARCHER.arrowGravity * t * t, z: chest.z };
  }
  if (turretT > 0) return;
  const aim = turretAim ?? chest;
  turretT = TURRET_PERIOD;
  turretDrawing = false;
  turretAim = null;
  const dir = norm3(sub3(aim, from));
  throwShuriken(W.sim.context(emptyInput(), FIXED_DT), W.kit.shuriken, {
    kind: 'arrow',
    radius: ARCHER.arrowRadius,
    ownerId: s.id,
    faction: 'enemy',
    pos: { ...from }, // from the chest: the first swept segment starts there (the projectile never hits its owner)
    vel: { x: dir.x * ARCHER.arrowSpeed, y: dir.y * ARCHER.arrowSpeed, z: dir.z * ARCHER.arrowSpeed },
    damage: ARCHER.arrowDamage,
    hitKind: 'enemyArrow',
    gravity: ARCHER.arrowGravity,
    flatTime: ARCHER.arrowFlatTime,
    life: ARCHER.arrowLife,
  });
}

// ---------------------------------------------------------------------------------------------- overlay
function pips(ctx: CanvasRenderingContext2D, x: number, y: number, n: number, max: number, color: string, label: string): void {
  ctx.fillStyle = P.ink;
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y + 11);
  for (let i = 0; i < max; i++) {
    ctx.fillStyle = i < n ? color : 'rgba(21,21,21,0.15)';
    ctx.beginPath();
    ctx.arc(x + 90 + i * 20, y + 6, 7, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** `dt` = presentation delta (paused 0, × slow motion); `realDt` = wall-clock frame time (HUD feedback). */
function drawOverlay(dt: number, realDt: number): void {
  const ctx = stage.beginOverlay();
  const hv = buildHudView(W.sim.actors, W.player, paused);
  if (inkMode) {
    vfx?.drawScreen(ctx, stage.width, stage.height, W.sim.time, stage.project);
    hud.update(realDt, hv);
    hud.draw(ctx, stage.width, stage.height, W.sim.time, stage.project);
  } else drawGreyHud(ctx, hv);
  drawCommon(ctx, dt);
}

/** INK mode keeps a one-line status (combo / phase / toggles) above the event log. */
/** C4: the throw-target mark (hud.throwTarget) and, with F1, its data — drawn in both modes. */
function drawThrowMark(ctx: CanvasRenderingContext2D): void {
  // C4 throw auto-target: who a throw would hit now (hud.throwTarget) — a small diamond, its data in the F1 status line
  const tt = (W.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
  if (tt) {
    const s = stage.project(tt);
    if (s.visible) {
      ctx.strokeStyle = '#d8a63a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - 9);
      ctx.lineTo(s.x + 9, s.y);
      ctx.lineTo(s.x, s.y + 9);
      ctx.lineTo(s.x - 9, s.y);
      ctx.closePath();
      ctx.stroke();
    }
  }
  if (debug) {
    const pick = W.kit.combat.autoAim.target;
    ctx.fillStyle = '#d8a63a';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`throwTarget ${tt ? fmt(tt) : 'null'} · auto pick ${pick ? `#${pick.id} ${pick.awareness?.() ?? ''}` : '—'} · lock ${W.kit.combat.lock.target?.id ?? '—'}`, 12, stage.height - 70);
  }
}

function drawStatus(ctx: CanvasRenderingContext2D): void {
  drawThrowMark(ctx);
  const c = W.kit.combat;
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'left';
  const text = `${inkMode ? 'INK' : 'GREYBOX'} (B) · combo ${c.comboIndex() + 1}/3 · ${c.phase()}${W.player.motor.sneaking ? ' · SNEAK' : ''} · ${W.player.motor.mode}${stickySneak ? ' (V)' : ''} · sentry ${sentryOn ? 'on' : 'off'} (Z) · turret ${turretOn ? 'on' : 'off'} (5)${debug ? ' · F1 debug' : ''}${slowmo !== 1 ? ` · ${slowmo}×` : ''}${paused ? ' · PAUSED' : ''}`;
  const w = ctx.measureText(text).width;
  const x = (stage.width - w) / 2;
  ctx.fillStyle = 'rgba(242,238,228,0.78)';
  ctx.fillRect(x - 8, 8, w + 16, 20);
  ctx.fillStyle = P.ink;
  ctx.fillText(text, x, 22);
  // the abilities (X / R / F): active seconds, charges, cooldowns — a second line under the status
  const ab = (c.hud() as { abilities?: { id: string; unlocked: boolean; cooldown: number; charges?: number; active?: number }[] }).abilities ?? [];
  const keyOf: Record<string, string> = { berserk: 'X BERSERK', fire: 'R FIRE', phase: 'F PHASE' };
  const parts = ab.map((v) => {
    if (!v.unlocked) return `${keyOf[v.id]} locked`;
    if (v.active && v.active > 0) return `${keyOf[v.id]} ACTIVE ${v.active.toFixed(1)} s`;
    const ch = v.charges !== undefined ? ` ${v.charges}` : '';
    return `${keyOf[v.id]}${ch}${v.cooldown > 0.05 ? ` (${v.cooldown.toFixed(1)} s)` : ' ready'}`;
  });
  if (parts.length) {
    const t2 = parts.join(' · ');
    const w2 = ctx.measureText(t2).width;
    const x2 = (stage.width - w2) / 2;
    ctx.fillStyle = 'rgba(242,238,228,0.78)';
    ctx.fillRect(x2 - 8, 30, w2 + 16, 20);
    ctx.fillStyle = P.ink;
    ctx.fillText(t2, x2, 44);
  }
}

function drawGreyHud(ctx: CanvasRenderingContext2D, hud: ReturnType<typeof buildHudView>): void {
  const c = W.kit.combat;
  const x = 16;
  let y = stage.height - 130;
  ctx.fillStyle = 'rgba(242,238,228,0.82)';
  ctx.fillRect(x - 8, y - 10, 290, 124);
  pips(ctx, x, y, hud.hp, hud.maxHp, P.scarfRed, 'HP');
  y += 22;
  pips(ctx, x, y, hud.shuriken, hud.shurikenMax, P.ink, 'Shuriken');
  y += 22;
  ctx.fillStyle = P.ink;
  ctx.fillText('Charge', x, y + 11);
  ctx.strokeStyle = P.ink;
  ctx.strokeRect(x + 90, y, 150, 12);
  ctx.fillStyle = hud.charge >= 1 ? P.scarfRed : hud.charge >= 0.5 ? P.sun : P.inkSoft;
  ctx.fillRect(x + 90, y, 150 * hud.charge, 12);
  y += 22;
  ctx.fillStyle = P.ink;
  ctx.fillText(`Combo ${c.comboIndex() + 1}/3   ${c.phase()}`, x, y + 11);
  y += 20;
  ctx.fillText(`${W.player.motor.sneaking ? 'SNEAK ' : ''}${hud.lockOn ? 'LOCKED ' : ''}${sentryOn ? 'sentry on' : 'sentry off'}${debug ? '  [F1 debug]' : ''}`, x, y + 11);

  if (hud.prompt) {
    ctx.font = 'bold 24px serif';
    ctx.textAlign = 'center';
    const tx = stage.width / 2;
    const ty = stage.height * 0.68;
    ctx.fillStyle = 'rgba(21,21,21,0.8)';
    ctx.fillRect(tx - 150, ty - 26, 300, 38);
    ctx.fillStyle = P.paper;
    ctx.fillText(`E / click — ${hud.prompt}`, tx, ty);
  }
  // crosshair
  ctx.strokeStyle = 'rgba(21,21,21,0.6)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(stage.width / 2 - 6, stage.height / 2);
  ctx.lineTo(stage.width / 2 + 6, stage.height / 2);
  ctx.moveTo(stage.width / 2, stage.height / 2 - 6);
  ctx.lineTo(stage.width / 2, stage.height / 2 + 6);
  ctx.stroke();
  if (hud.lockOn) {
    const s = stage.project(hud.lockOn);
    if (s.visible) {
      ctx.strokeStyle = P.scarfRed;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(s.x + dx * 10, s.y + dy * 10);
        ctx.lineTo(s.x + dx * 22, s.y + dy * 22);
      }
      ctx.stroke();
    }
  }
}

/** F1: the rhythm bar (the timed window against the combat clock) and the last swipe's label above the player. */
function drawRhythm(ctx: CanvasRenderingContext2D): void {
  const r = W.kit.combat.rhythmDebug();
  const span = 0.6; // s shown: from 0.1 s ago to 0.5 s ahead
  const w = 360;
  const x0 = (stage.width - w) / 2;
  const y0 = stage.height - 64;
  const px = (t: number) => x0 + ((t - r.clock + 0.1) / span) * w;
  ctx.fillStyle = 'rgba(242,238,228,0.85)';
  ctx.fillRect(x0 - 10, y0 - 22, w + 20, 46);
  ctx.strokeStyle = P.ink;
  ctx.lineWidth = 1;
  ctx.strokeRect(x0, y0, w, 12);
  if (r.window && r.window.closes > r.clock - 0.1) {
    const a = Math.max(x0, px(r.window.opens));
    const b = Math.min(x0 + w, px(r.window.closes));
    const open = r.clock >= r.window.opens && r.clock <= r.window.closes;
    ctx.fillStyle = open ? P.sun : 'rgba(240,138,75,0.45)';
    if (b > a) ctx.fillRect(a, y0 + 1, b - a, 10);
  }
  ctx.fillStyle = P.scarfRed;
  ctx.fillRect(px(r.clock) - 1, y0 - 4, 2, 20); // now
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = P.ink;
  // the stroke by name: directional lights, the heavy / launcher and the sprint / slide attacks are not combo swipes
  const STROKE: Record<string, string> = { thrust: 'THRUST', back: 'BACK SLASH', wide: 'WIDE ARC', heavy: 'HEAVY', launcher: 'LAUNCHER', sprint: 'SPRINT ATTACK', slide: 'SLIDE CUT' };
  const what = r.last?.move ? STROKE[r.last.move] : null;
  const lab = r.last ? `${what ?? `${r.last.air ? 'air ' : ''}swipe ${r.last.index + 1}: ${r.last.rhythm === 'normal' ? 'normal' : r.last.rhythm}`}${r.last.whiffed ? ' · WHIFF' : ''}` : '—';
  const charging = W.kit.combat.phase() === 'windup' ? '   hold attack: charge — you can step slowly while holding it' : '';
  ctx.fillText(`timing window (orange) · now (red)   ${lab}${charging}${r.riposteLeft > 0 ? `   RIPOSTE ${(r.riposteLeft * 1000).toFixed(0)} ms` : ''}`, x0, y0 - 8);
  if (r.last) {
    const s = stage.project({ x: W.player.pos.x, y: W.player.pos.y + 2.3, z: W.player.pos.z });
    if (s.visible) {
      ctx.textAlign = 'center';
      ctx.fillStyle = r.last.whiffed ? P.inkSoft : r.last.rhythm === 'timed' || r.last.rhythm === 'riposte' ? P.scarfRed : P.ink;
      ctx.fillText(r.last.whiffed ? 'whiff' : r.last.rhythm === 'normal' ? '' : r.last.rhythm, s.x, s.y);
    }
  }
}

/** F1: the drop attack's predicted landing ring (while it is available, and during a dive) and the height factor. */
function drawDrop(ctx: CanvasRenderingContext2D): void {
  const p = W.player;
  let ring: { to: Vec3; radius: number; label: string } | null = null;
  if (dropRing && W.sim.time <= dropRing.until) ring = { to: dropRing.to, radius: dropRing.radius, label: 'DIVE' };
  else if (!p.motor.grounded && p.vel.y <= APEX_VY && (W.kit.combat.hud().affordances ?? []).includes('dropAttack')) {
    // the dive is available (combat's own rule: height advantage over the landing surface, or a wall kick)
    const g = airUnder(W.sim.context(emptyInput(), FIXED_DT), p, p.pos);
    const { to, surfaceY } = diveTarget(W.sim.context(emptyInput(), FIXED_DT), p, p.pos, g.below, W.kit.combat.lock.target);
    const n = dropNumbers(p.pos.y - surfaceY);
    ring = { to, radius: n.waveRadius, label: `drop ${(p.pos.y - surfaceY).toFixed(1)} m → ×${n.factor.toFixed(2)} (direct ${n.directDamage.toFixed(0)})` };
  }
  if (!ring) return;
  ctx.strokeStyle = P.scarfRed;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let k = 0; k <= 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const s = stage.project({ x: ring.to.x + Math.sin(a) * ring.radius, y: ring.to.y + 0.05, z: ring.to.z + Math.cos(a) * ring.radius });
    if (k === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  }
  ctx.stroke();
  const c = stage.project({ x: ring.to.x, y: ring.to.y + 0.05, z: ring.to.z });
  ctx.fillStyle = P.scarfRed;
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  if (c.visible) ctx.fillText(ring.label, c.x, c.y - 8);
}

function drawCommon(ctx: CanvasRenderingContext2D, dt: number): void {
  if (debug) {
    drawRhythm(ctx);
    drawDrop(ctx);
  }
  // floating damage numbers
  ctx.textAlign = 'center';
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.t += dt;
    if (f.t > 0.9) {
      floaters.splice(i, 1);
      continue;
    }
    const s = stage.project({ x: f.pos.x, y: f.pos.y + f.t * 1.2, z: f.pos.z });
    if (!s.visible) continue;
    ctx.globalAlpha = 1 - f.t / 0.9;
    ctx.font = 'bold 22px serif';
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, s.x, s.y);
    ctx.globalAlpha = 1;
  }
  // arrows (both modes; no renderer draws an arrow shaft yet): a 0.8 m shaft along the flight — a stuck arrow keeps the
  // direction it hit at (its view's vel is that direction × 1 mm/s), so it stands in the wall at its angle
  for (const p of W.sim.projectiles) {
    const v = p.view();
    if (v.kind !== 'arrow') continue;
    const l = Math.hypot(v.vel.x, v.vel.y, v.vel.z) || 1;
    const tip = stage.project(v.pos);
    const nock = stage.project({ x: v.pos.x - (v.vel.x / l) * 0.8, y: v.pos.y - (v.vel.y / l) * 0.8, z: v.pos.z - (v.vel.z / l) * 0.8 });
    if (!tip.visible || !nock.visible) continue;
    ctx.strokeStyle = v.stuck ? P.ink : P.enemyRed;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(nock.x, nock.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.fillStyle = P.enemyRed;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // live shurikens (greybox only): an ink dot + a short streak (the greybox star is tiny at camera distance)
  for (const p of inkMode ? [] : W.sim.projectiles) {
    const v = p.view();
    if (v.kind === 'arrow') continue;
    const s = stage.project(v.pos);
    if (!s.visible) continue;
    const color = v.owner === 'player' ? P.ink : P.enemyRed;
    if (!v.stuck) {
      const tail = stage.project({ x: v.pos.x - v.vel.x * 0.04, y: v.pos.y - v.vel.y * 0.04, z: v.pos.z - v.vel.z * 0.04 });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, v.stuck ? 3 : 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // enemy hp labels
  ctx.font = '11px monospace';
  for (const a of W.sim.actors) {
    if (a === W.player || !a.alive()) continue;
    const b = a.bounds();
    const s = stage.project({ x: (b.min.x + b.max.x) / 2, y: b.max.y + 0.35, z: (b.min.z + b.max.z) / 2 });
    if (!s.visible) continue;
    ctx.fillStyle = 'rgba(124,15,11,0.25)';
    ctx.fillRect(s.x - 22, s.y - 4, 44, 5);
    ctx.fillStyle = P.enemyRed;
    ctx.fillRect(s.x - 22, s.y - 4, (44 * a.hp()) / a.maxHp(), 5);
    ctx.fillStyle = P.ink;
    ctx.fillText(a.id === SENTRY_ID ? 'sentry' : a.id === TURRET_ID ? (turretDrawing ? 'turret: DRAWING' : 'turret') : a.awareness(), s.x, s.y - 8);
  }
  drawStatus(ctx);
  // event log
  ctx.font = '11px monospace';
  ctx.textAlign = 'left';
  const lx = stage.width - 470;
  const ly = stage.height - 16 - eventLog.length * 14;
  if (eventLog.length) {
    ctx.fillStyle = 'rgba(242,238,228,0.78)';
    ctx.fillRect(lx - 8, ly - 14, 470, eventLog.length * 14 + 10);
  }
  ctx.fillStyle = P.ink;
  eventLog.forEach((l, i) => ctx.fillText(l.slice(0, 74), lx, ly + i * 14));
}

// ---------------------------------------------------------------------------------------------- main loop
pocOverlay('Combat & Weapons', [
  KEYS_LINE,
  'Click the view to capture the mouse (look around); Esc releases it',
  'Swing in rhythm: press as the blade finishes for a timed strike · a perfect dodge opens a riposte · swinging at air leaves you open',
  'W A S D move · Space jump · Shift tap: dodge (i-frames) · hold Shift: sprint · hold Ctrl or toggle C: sneak',
  'Left click: shadow swipe (tap ×3 = combo); hold: charge — you can step slowly while holding it; release = charge spin',
  'E: shuriken (the lock target if locked, else at the screen centre)',
  'Q / middle click: lock nearest screen centre; aim nearer another target and press again to switch, otherwise unlock',
  'Parkour: jump onto a wall, crate or tree to climb (running into it does not start a climb)',
  'Left click when "Assassinate" shows: sneak up behind the unaware dummy (west); or get up the crates (north-east) or the cliff (far north, under its ledge) and plunge onto the one below — from a climb or a ledge hang, left click lets go and plunges',
  'Swipes cut the sentry\'s red shurikens out of the air · Z: sentry on / off',
  'Sprint (hold Shift) + left click: a rush slash that pushes the enemy back · slide (Ctrl / C while sprinting) + left click: a leg cut that knocks light enemies down (?at=lane&demo=sprint / slide)',
  'Fall from height and attack to dive: a drop attack hits hard where you land — miss and you are open. It needs a real height advantage (a roof, ledge, wall or a wall kick — never a jump from the same ground) · T: teleport onto the 4 m / 8 m platform (F1 shows the landing ring)',
  'Arrow turret (north, 18 m): draws for 0.9 s (telegraph), then looses an arrow every 3 s — dodge it, step aside in the last 0.25 s, or cut it with a swipe / spin · 5: turret on / off',
  'V: sticky sneak on / off (same as C) · 1 2 3 4: slow motion 1× ½× ¼× ⅒× (inspect animations; VFX and ink-mode shake slow down too)',
  'B: ink renderers (game characters, VFX, HUD) ⇄ greybox + POC overlay · Tab: pause',
  'F1: hit volumes + body boxes + the timing bar (timed / mash / late / riposte / whiff) · G: reset · page ?at=squad: inside a ring of four real blades · ?depth=off: today’s sword · ?at=drop4 / drop8: on a drop platform · ?at=arena / behind / crates / ledge: near the dummies / an assassination',
]);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return; // held B / V / T / G must not re-toggle
  if (e.code === 'KeyG') reset();
  if (e.code === 'KeyZ') sentryOn = !sentryOn;
  if (e.code === 'KeyT') {
    platformAt = (platformAt + 1) % PLATFORMS.length;
    const pl = PLATFORMS[platformAt];
    W.player.teleport({ x: pl.x, y: pl.h + 0.01, z: pl.z - 0.3 }, W.sim.context(emptyInput(), FIXED_DT), 0);
  }
  if (e.code === 'Digit5') turretOn = !turretOn;
  if (e.code === 'KeyB') setInkMode(!inkMode);
  if (e.code === 'KeyV') stickySneak = !stickySneak;
  if (SLOWMO[e.code] !== undefined) slowmo = SLOWMO[e.code];
});

reset();
setInkMode(true);

const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (stickySneak && !i.down.sneak) {
      i.down.sneak = true;
      i.held.sneak = Math.max(i.held.sneak, dt);
    }
    if (i.pressed.debug) debug = !debug;
    if (i.pressed.pause) paused = !paused;
    if (paused) return;
    demoDive(i);
    demoSpecial(i);
    demoStrokes(i);
    demoAbility(i);
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of W.sim.actors) prevPos.set(a.id, { ...a.pos });
    sentryStep(FIXED_DT * scale * slowmo);
    turretStep(FIXED_DT * scale * slowmo);
    W.sim.step(i, FIXED_DT * scale * slowmo);
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    // inspection clock: paused → freeze at the current pose (no interpolation drift) with zero presentation delta;
    // slow motion scales every presentation delta (characters, VFX, trails, damage numbers). The HUD's hit feedback stays
    // real-time. Screen shake: in INK mode it is InkVfx's (decayed by the VFX delta, so it follows the inspection clock
    // with the rest of the VFX); in GREYBOX mode it is the POC's own trauma, decayed in real time.
    const a = paused ? 1 : alpha;
    const views: CharacterView[] = W.sim.actors.map((actor) => {
      const v = actor.view();
      const p = prevPos.get(actor.id);
      if (p) v.pos = { x: p.x + (v.pos.x - p.x) * a, y: p.y + (v.pos.y - p.y) * a, z: p.z + (v.pos.z - p.z) * a };
      return v;
    });
    const pv = views.find((v) => v.id === W.player.id)!;
    const t = W.sim.time;
    const dt = paused ? 0 : frameDt * slowmo;
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const k = trauma * trauma * 0.35;
    cam.follow(pv.pos, frameDt, W.sim.physics);
    stage.applyCamera(cam);
    // shake only the rendered THREE camera: the gameplay rig (which Input samples for aim) stays steady
    const shake = vfx ? vfx.shakeOffset() : { x: (Math.random() * 2 - 1) * k, y: (Math.random() * 2 - 1) * k, z: (Math.random() * 2 - 1) * k };
    stage.camera.position.x += shake.x;
    stage.camera.position.y += shake.y;
    stage.camera.position.z += shake.z;
    const chars: CharacterRenderer = inkMode ? inkChars : greyChars;
    chars.sync(views, dt, t);
    chars.syncProjectiles(
      W.sim.projectiles.map((p) => p.view()),
      dt,
      t,
    );
    vfx?.update(dt, views, t);
    updateTrails(dt);
    updateDebug();
    stage.renderer.render(stage.scene, stage.camera);
    drawOverlay(dt, frameDt);
  },
});
loop.start();
