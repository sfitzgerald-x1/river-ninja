// POC: BANDITS and THE BANDIT KING on the REAL game stack (createPlayer + createCombatKit, ink characters / VFX / HUD)
// in the toll camp — a 30 × 30 m palisaded camp with crate stacks and two clear 16 m lanes ending in the palisade.
// Scenes (T cycles, 1–3 pick): (1) four bandits sitting at the cook fire; (2) the Bandit King alone; (3) the full fight
// with his henchmen. All POC keys are left-hand keys (user rule). F1: debug overlay (swing wedges, charge lane + lock,
// landing ring, squad reservations / tokens, state labels).
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { EnemySpawn, GameEvents, InputState, Level } from '../../core/contract';
import { BOSS_NAMES, FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createShogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja, squadsOf } from '../../mechanics/enemies';
import { ascentCampLevel } from '../../mechanics/bandit/ascent';
import { CAMP, campfireBandits, campLevel, createBandit, isBandit, kingSpawn, type BanditActor } from '../../mechanics/bandit';
import { isKing, makeBanditKing, withBanditKing, type BanditKing } from '../../mechanics/bandit/king';
import { createPlayer, type Player } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { BANDIT, BANDIT_KING } from '../../mechanics/shared/tuning';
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

const params = new URLSearchParams(location.search);
/** Screenshot aids: ?scene=1|2|3 picks the scene; ?at=x,z puts the player there; ?force=charge|flurry|chop|throw makes
 *  the King start that attack at once; ?freeze=0.5 pauses the sim that many seconds after it began (screenshots). */
const START_SCENE = Math.max(0, Math.min(2, Number(params.get('scene') ?? '1') - 1));
const AT = params.get('at')?.split(',').map(Number) ?? null;
const FORCE = params.get('force') as 'charge' | 'flurry' | 'chop' | 'throw' | null;
const FREEZE_AFTER = params.has('freeze') ? Number(params.get('freeze')) : null;
/** ?camp=ascent: the ascent's camp (the river bank east, open north, the 3.5 m deck); ?king=x,z,yawDeg places the King. */
const ASCENT_CAMP = params.get('camp') === 'ascent';
const KING_AT = params.get('king')?.split(',').map(Number) ?? null;
/** ?yaw=deg: the player's starting facing (screenshots). */
const PLAYER_YAW = params.has('yaw') ? (Number(params.get('yaw')) * Math.PI) / 180 : null;

interface Scene {
  name: string;
  player: Vec3;
  yaw: number;
  spawns: () => EnemySpawn[];
  henchmen: boolean;
}
const SCENES: Scene[] = [
  { name: 'four bandits sitting at the cook fire (sneak up: C / Ctrl, attack from behind)', player: { x: 8.5, y: 0, z: -11 }, yaw: Math.atan2(-10.5, 5), spawns: () => campfireBandits(), henchmen: false },
  { name: 'the Bandit King alone', player: { x: 0, y: 0, z: -9 }, yaw: 0, spawns: () => [kingSpawn()], henchmen: false },
  { name: 'the full fight: the Bandit King + henchmen', player: { x: 0, y: 0, z: -9 }, yaw: 0, spawns: () => [kingSpawn()], henchmen: true },
];
let scene = START_SCENE;

let level: Level;
let sim: Sim;
let gates: GateController;
let player: Player;
let debug = true;
let greybox = false;
let slowMo = false;
let frozen = false;
let paused = false; // Tab: the HUD's pause card (frozen alone = a screenshot freeze, no card)
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
let slowT = 0;
let slowScale = 1;
let forced = false;

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 10) log.shift();
}

function reset(): void {
  const sc = SCENES[scene];
  const spawns = sc.spawns().map((s) => (KING_AT && s.kind === 'shogun' ? { ...s, pos: { x: KING_AT[0], y: 0, z: KING_AT[1] }, yaw: ((KING_AT[2] ?? 0) * Math.PI) / 180 } : s));
  level = ASCENT_CAMP ? ascentCampLevel({ enemies: spawns }) : campLevel({ enemies: spawns });
  sim = new Sim(level);
  gates = new GateController(sim);
  const kit = createCombatKit();
  const start = AT ? { x: AT[0], y: 0, z: AT[1] } : sc.player;
  player = createPlayer({ spawn: start, yaw: PLAYER_YAW ?? sc.yaw, combat: kit.combat });
  sim.add(player);
  const shogun = withBanditKing(createShogun, { henchmen: sc.henchmen });
  spawnEnemies(level, { ninja: byClass({ blade: createNinja, bandit: createBandit }), shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  vfx.attach(sim.events);
  vfx.setLevel(level); // as the game does: VFX reads the level (the King's slam ring is clipped by its cover)
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  forced = false;
  frozen = false;
  paused = false; // a reset from the pause card resumes (Tab → Z left the card up)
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
        say(`${p.enemyId}: ${String(p.kind).toUpperCase()} tell (${(p.duration as number).toFixed(2)} s)`);
        break;
      case 'hit':
        say(`hit ${p.attackerId === player.id ? '→ enemy' : '→ you'}: ${(p.damage as number).toFixed(1)} (${p.kind})`);
        if (p.killed && p.attackerId === player.id) say(`${p.targetId} down`);
        break;
      case 'awareness':
        if (p.level === 'alert') say(`${p.enemyId}: ALERT (${p.reason})`);
        break;
      case 'bossEngaged':
        say(`${p.name} ENGAGED`);
        break;
      case 'bossDefeated':
        say('THE BANDIT KING IS DEFEATED');
        break;
      case 'bossDisengaged':
        say('the King gives up — the camp resets');
        break;
      case 'gate':
        say(`gate ${p.closed ? 'closed' : 'open'}`);
        break;
      case 'perfectDodge':
        say('perfect dodge!');
        break;
      case 'playerDied':
        say('you died (Z resets)');
        break;
    }
  });
  say(`scene ${scene + 1}: ${sc.name}`);
}

reset();
world.init(level!, stage.scene, stage.renderer);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  switch (e.code) {
    case 'KeyT':
      scene = (scene + 1) % SCENES.length;
      reset();
      break;
    case 'Digit1':
    case 'Digit2':
    case 'Digit3':
      scene = Number(e.code.slice(5)) - 1;
      reset();
      break;
    case 'KeyG':
      slowMo = !slowMo;
      say(slowMo ? 'slow motion × 0.2' : 'normal speed');
      break;
    case 'KeyB':
      greybox = !greybox;
      say(greybox ? 'greybox characters' : 'ink characters');
      break;
    case 'KeyZ':
      reset();
      break;
    case 'KeyV': {
      // debug: make the King do his next attack now (cycles charge → flurry → chop → throw)
      const k = sim.actors.find(isKing) as BanditKing | undefined;
      if (k) say(`(debug) King: ${k.debugCycleAttack(sim.context(input.sample(0), FIXED_DT))}`);
      break;
    }
  }
});

pocOverlay(`${BOSS_NAMES.banditKing} & bandits`, [
  'Real player + combat kit, ink characters / VFX / HUD in the toll camp (greybox world). Click the view to capture the mouse; Esc releases it.',
  `BANDITS: ${BANDIT.hp} HP cleaver brawlers — a wide swing (${BANDIT.swing.telegraph} s tell, ${BANDIT.swing.arcDeg}°, 1 heart); a hit makes them flinch (then they shrug off light hits for ${BANDIT.flinchImmunity} s), a swing past ${BANDIT.commitFrac * 100} % of its tell trades; they sit at camp fires (dull senses, slow to stand) and fall over to a slide attack.`,
  `THE BANDIT KING: ${BANDIT_KING.hp} HP, poise ${BANDIT_KING.poise}, never assassinated. CHARGE (${BANDIT_KING.charge.telegraph} s snort): sidestep or roll through — bait him into a wall or crate stack and he is STUNNED ${BANDIT_KING.charge.wallStun} s; at the river bank he TEETERS (a shorter opening). FLURRY: three swings at blade reach, stepping in between them — BACK OFF or roll back as it starts (rolling THROUGH him only works from farther out), then punish his recovery. LEAP: leave the landing ring. CLEAVER THROW: dodge or cut it. Henchmen join at 66 % and 33 %; they never START a swing while he is stunned, teetering or recovering — his openings are a duel. Below 33 % he charges twice.`,
  'W A S D move · Space jump · Shift: tap = dodge roll, hold = sprint · C / Ctrl: sneak · Left click: attack (hold, release = charge spin; assassinate when prompted) · E: shuriken · Q: lock-on',
  'POC keys: T next scene · 1 / 2 / 3 pick a scene · Z reset · V (debug) King attacks now · B greybox ⇄ ink characters · G slow motion · Tab pause · F1 debug overlay',
]);

// ---------------------------------------------------------------- debug layer (scene)
const fx = new THREE.Group();
stage.scene.add(fx);
const lineMat = new THREE.LineBasicMaterial({ color: 0xc8231c });
const laneMat = new THREE.LineBasicMaterial({ color: 0x8a3b12 });
const ringMat = new THREE.LineBasicMaterial({ color: 0x151515 });
const activeMat = new THREE.MeshBasicMaterial({ color: 0xc8231c, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });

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
  const pos: number[] = [];
  for (let i = 1; i + 1 < pts.length; i++) pos.push(pts[0].x, pts[0].y, pts[0].z, pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fx.add(new THREE.Mesh(g, activeMat));
}
function wedgeOutline(c: Vec3, dir: Vec3, radius: number, arc: number, y: number): Vec3[] {
  const base = Math.atan2(dir.x, dir.z);
  const out: Vec3[] = [{ x: c.x, y, z: c.z }];
  for (let i = 0; i <= 24; i++) {
    const t = base - arc / 2 + (arc * i) / 24;
    out.push({ x: c.x + Math.sin(t) * radius, y, z: c.z + Math.cos(t) * radius });
  }
  return out;
}
function circle(c: Vec3, r: number, mat: THREE.LineBasicMaterial): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    pts.push({ x: c.x + Math.sin(t) * r, y: c.y + 0.06, z: c.z + Math.cos(t) * r });
  }
  polyline(pts, mat);
}
function drawFx(): void {
  clearFx();
  for (const a of sim.actors) {
    if (!a.alive()) continue;
    if (isBandit(a)) {
      const d = (a as BanditActor).debug();
      if (d.wedge) {
        const o = wedgeOutline(d.wedge.center, d.wedge.dir, d.wedge.radius, d.wedge.arc, a.pos.y + 0.06);
        polyline([...o, o[0]], lineMat);
        if (d.action === 'active') filled(o);
      }
    } else if (isKing(a)) {
      const d = (a as BanditKing).debugInfo();
      if (d.lane) {
        const { from, to, halfWidth } = d.lane;
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const l = Math.hypot(dx, dz) || 1;
        const s = { x: (dz / l) * halfWidth, z: (-dx / l) * halfWidth };
        const y = from.y + 0.08;
        const o = [
          { x: from.x + s.x, y, z: from.z + s.z },
          { x: to.x + s.x, y, z: to.z + s.z },
          { x: to.x - s.x, y, z: to.z - s.z },
          { x: from.x - s.x, y, z: from.z - s.z },
        ];
        polyline([...o, o[0]], laneMat);
        if (d.lane.locked) filled(o);
      }
      if (d.ring) circle(d.ring.center, d.ring.radius, ringMat);
      if (d.wedge) {
        const o = wedgeOutline(d.wedge.center, d.wedge.dir, d.wedge.radius, d.wedge.arc, a.pos.y + 0.06);
        polyline([...o, o[0]], lineMat);
        if (d.striking) filled(o);
      }
    }
  }
}

function drawDebugText(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'center';
  for (const a of sim.actors) {
    if (!a.alive()) continue;
    const top = a.bounds().max.y + 0.3;
    const p = stage.project({ x: a.pos.x, y: top, z: a.pos.z });
    if (!p.visible) continue;
    if (isBandit(a)) {
      const d = (a as BanditActor).debug();
      ctx.fillText(`${d.awareness} ${d.action}${d.holdsMelee ? ' ●token' : ''}${d.seated ? ' (sitting)' : ''}`, p.x, p.y);
    } else if (isKing(a)) {
      const d = (a as BanditKing).debugInfo();
      ctx.fillText(`KING ${d.state}${d.attack ? ` ${d.attack}` : ''} · poise ${d.poise.toFixed(0)} · phase ${d.phase}${d.enraged ? ' ENRAGED' : ''}`, p.x, p.y);
    }
  }
  ctx.textAlign = 'left';
  const lines: string[] = [];
  for (const sq of squadsOf(sim.physics)) {
    const res = sq.melee.size ? [...sq.melee].join(', ') : '–';
    lines.push(`squad ${sq.groupId}: melee tokens [${res}] · members ${[...sq.members.keys()].filter((id) => id > 0).length}`);
  }
  lines.push(`player ${player.motor.mode} hp ${player.hp()} · ${slowMo ? 'SLOW × 0.2 · ' : ''}scene ${scene + 1}`);
  lines.forEach((l, k) => ctx.fillText(l, 18, stage.height - 30 - (lines.length - k) * 15));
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
    if (i.pressed.pause) frozen = paused = !paused;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    if (frozen) return;
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    sim.step(i, FIXED_DT * scale * (slowMo ? 0.2 : 1));
    gates.step();
    if (FORCE && !forced && sim.time > 0.05) {
      const k = sim.actors.find(isKing) as BanditKing | undefined;
      if (k) forced = k.debugStartAttack(FORCE, sim.context(i, FIXED_DT));
    }
    if (FREEZE_AFTER !== null && sim.time >= FREEZE_AFTER) frozen = true;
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
    vfx.update(frameDt, views, t, projectiles, []); // the projectile snapshots (the thrown cleaver's ghost trail); this page has no fire field
    fx.visible = debug;
    if (debug) drawFx();
    world.update();
    hud.update(frameDt, buildHudView(sim.actors, player, paused));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    if (debug) drawDebugText(ctx);
  },
});
loop.start();
void CAMP;
void makeBanditKing;
