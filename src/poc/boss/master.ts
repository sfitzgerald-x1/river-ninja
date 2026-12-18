// POC scene: THE SHOGUN, REDESIGNED — the run's final boss — on the REAL game stack (createPlayer + createCombatKit,
// ink characters / VFX / HUD) in the temple hall (36 × 24 m, pillars, beams, braziers; the door closes behind you while
// he is engaged). The player's three abilities are not in the kit on main yet: this page gives STAND-INS (key 1 grants
// them; then X Berserk, R Fire, F Phase work as described in src/mechanics/boss/master/bots.ts). Left-hand keys only.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { GameEvents, HitInfo, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { distXZ, forwardFromYaw } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createShogunMaster, isShogunMaster, MASTER_AI, type MasterAttack, type ShogunMaster } from '../../mechanics/boss';
import { masterSpawn, templeHall } from '../../mechanics/boss/master/testkit';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer, type Player } from '../../mechanics/player';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { buildHudView, spawnEnemies } from '../../mechanics/shared/enemy';
import { ABILITY, AMBUSH, SHOGUN_MASTER as M } from '../../mechanics/shared/tuning';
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

/** Screenshot aid: ?freeze=chain|rush|fire|step|counter starts it at you and pauses mid-tell; ?phase=2|3 first. */
const params = new URLSearchParams(location.search);
const FREEZE = params.get('freeze') as MasterAttack | null;
const START_PHASE = Number(params.get('phase') ?? '1') as 1 | 2 | 3;
let frozen = false;
let freezeArmed = !!FREEZE;
/** The "video": ?motion=1&t=<s> fast-forwards a seeded scene (an untouchable player standing at the hall's centre, no
 *  input) to t and freezes it under a fixed high camera — 12 headless shots 0.5 s apart make the motion strip. */
const MOTION = params.get('motion') === '1';
const MOTION_T = Number(params.get('t') ?? '0');

let level: Level;
let sim: Sim;
let gates: GateController;
let player: Player;
let master: ShogunMaster;
let debug = !MOTION;
let greybox = false;
const prevPos = new Map<number, Vec3>();
const log: { text: string; t: number }[] = [];
let slowT = 0;
let slowScale = 1;
let slowMo = false;

// ---- stand-in abilities (until the combat kit has them)
let granted = false;
let berserkUntil = -Infinity;
let berserkReady = 0;
let fireCharges: number = ABILITY.fire.charges;
let fireRecharge = 0;
let phaseReady = 0;
const bursts: { at: number; aim: Vec3 }[] = [];

function say(text: string): void {
  log.push({ text, t: performance.now() });
  if (log.length > 10) log.shift();
}

const hall = templeHall();
const gateBox = hall.forts[0].gate!;
const gateMesh = new THREE.Mesh(
  new THREE.BoxGeometry(gateBox.max.x - gateBox.min.x, gateBox.max.y - gateBox.min.y, gateBox.max.z - gateBox.min.z),
  new THREE.MeshLambertMaterial({ color: 0x2a2116 }),
);
gateMesh.position.set((gateBox.min.x + gateBox.max.x) / 2, (gateBox.min.y + gateBox.max.y) / 2, (gateBox.min.z + gateBox.max.z) / 2);
gateMesh.visible = false;
stage.scene.add(gateMesh);

function reset(): void {
  level = templeHall();
  // the motion strip shows the motion: no ceiling slab or beams between the camera and the fight
  if (MOTION) level.solids = level.solids.filter((sd) => sd.tag !== 'ceiling' && sd.tag !== 'beam');
  level.spawns.enemies = [masterSpawn()];
  sim = new Sim(level);
  gates = new GateController(sim);
  const kit = createCombatKit();
  const start = MOTION ? { x: 0, y: 0.02, z: -2 } : FREEZE ? (FREEZE === 'rush' ? { x: 0, y: 0.02, z: -1 } : { x: 0, y: 0.02, z: 3.4 }) : { x: 0, y: 0.02, z: -17 };
  player = createPlayer({ spawn: start, yaw: 0, combat: kit.combat });
  sim.add(player);
  spawnEnemies(level, { shogun: createShogunMaster }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  master = sim.actors.find(isShogunMaster) as ShogunMaster;
  // stand-ins wrap the player
  const realHit = player.receiveHit.bind(player);
  (player as unknown as { receiveHit: (h: HitInfo, c: unknown) => unknown }).receiveHit = (h: HitInfo, c: unknown) => (MOTION || sim.time < berserkUntil ? { applied: false, damage: 0, killed: false } : realHit(h, c as never));
  const realView = player.view.bind(player);
  (player as unknown as { view: () => unknown }).view = () => ({ ...realView(), ...(sim.time < berserkUntil ? { berserk: true } : {}) });
  berserkUntil = -Infinity;
  berserkReady = 0;
  fireCharges = ABILITY.fire.charges;
  phaseReady = 0;
  bursts.length = 0;
  vfx.attach(sim.events);
  hud.attach(sim.events);
  prevPos.clear();
  log.length = 0;
  frozen = false;
  freezeArmed = !!FREEZE;
  gateMesh.visible = false;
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
      case 'enemyTelegraph': {
        const d = master.debug();
        const name = p.kind === 'rush' ? 'RUSH' : p.kind === 'fire' ? 'FIRE (break it: 3 shurikens, a drop attack or your Fire)' : p.kind === 'leap' ? 'SHADOW STEP' : d.attack === 'counter' ? 'COUNTER' : d.attack === 'antiAir' ? 'ANTI-AIR' : d.state === 'chain' ? `cut ${d.chainCut + 2}` : 'CHAIN';
        say(`SHOGUN: ${name} (${(p.duration as number).toFixed(2)} s)`);
        break;
      }
      case 'hit':
        if (p.attackerId === player.id && p.targetId === master.id) say(`you hit him: ${(p.damage as number).toFixed(1)}`);
        else if (p.targetId === player.id && (p.damage as number) > 0) say(`hit → you: ${p.damage} (${p.kind})`);
        break;
      case 'deflect':
        if (p.targetId === player.id) say('deflected (Berserk)');
        break;
      case 'bossEngaged':
        say('The Shogun draws — the door closes');
        break;
      case 'bossPhase':
        say(p.phase === 2 ? 'phase 2: he adds FIRE' : 'phase 3: he adds the SHADOW STEP');
        break;
      case 'bossDefeated':
        say('THE SHOGUN FALLS');
        break;
      case 'gate':
        gateMesh.visible = !!p.closed;
        break;
      case 'playerDied':
        say('you died');
        break;
    }
  });
  say('scene: the Shogun master in the temple hall');
}

reset();
world.init(level!, stage.scene, stage.renderer);
if (MOTION) {
  // deterministic fast-forward to t (no input), then frozen
  while (sim!.time < MOTION_T - 1e-9) {
    for (const a of sim!.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    // the player strolls a slow seeded figure (untouchable), so the strip shows him following, circling and cutting
    const tt = sim!.time;
    sim!.step({ ...emptyInput(), move: { x: Math.sin(tt * 0.7) * 0.6, y: Math.cos(tt * 0.45) * 0.5 }, cameraYaw: 0 }, FIXED_DT);
    gates!.step();
  }
  frozen = true;
  say(`motion strip: t = ${MOTION_T.toFixed(1)} s`);
}

function useBerserk(): void {
  if (!granted || sim.time < berserkReady) return;
  berserkUntil = sim.time + ABILITY.berserk.duration;
  berserkReady = berserkUntil + ABILITY.berserk.cooldown;
  say('BERSERK (stand-in): 5 s invincible');
}
function useFire(): void {
  if (!granted || fireCharges <= 0 || !master.alive()) return;
  fireCharges--;
  const from = { x: player.pos.x, y: player.pos.y + 1.1, z: player.pos.z };
  const aim = { x: master.pos.x, y: master.pos.y + 1, z: master.pos.z };
  const d = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z) || 1;
  if (d > ABILITY.fire.range) return;
  const k = ABILITY.fire.boltSpeed / d;
  sim.events.emit('throw', { ownerId: player.id, projectileId: 99999, pos: from, vel: { x: (aim.x - from.x) * k, y: (aim.y - from.y) * k, z: (aim.z - from.z) * k }, kind: 'fireBolt' });
  bursts.push({ at: sim.time + ABILITY.fire.startup + d / ABILITY.fire.boltSpeed, aim });
  say(`FIRE (stand-in): ${fireCharges} charges left`);
}
function usePhase(i: InputState): void {
  if (!granted || sim.time < phaseReady) return;
  const yaw = i.cameraYaw ?? cam.yaw;
  const mvx = (i.down.right ? 1 : 0) - (i.down.left ? 1 : 0);
  const mvz = (i.down.forward ? 1 : 0) - (i.down.back ? 1 : 0);
  const f = forwardFromYaw(yaw);
  const r = { x: f.z, z: -f.x };
  let dir = { x: f.x * mvz + r.x * mvx, z: f.z * mvz + r.z * mvx };
  if (Math.hypot(dir.x, dir.z) < 0.1) dir = { x: -f.x, z: -f.z };
  const l = Math.hypot(dir.x, dir.z);
  for (const s of [1, 0.6]) {
    const to = { x: player.pos.x + (dir.x / l) * ABILITY.phase.distance * s, y: player.pos.y + 0.05, z: player.pos.z + (dir.z / l) * ABILITY.phase.distance * s };
    if (sim.physics.isFree(bodyBox({ pos: to, radius: 0.35, height: 1.7 }))) {
      player.pos.x = to.x;
      player.pos.z = to.z;
      prevPos.delete(player.id);
      phaseReady = sim.time + ABILITY.phase.recharge;
      say('PHASE (stand-in): 6 m');
      return;
    }
  }
}
function tickAbilities(): void {
  if (fireCharges < ABILITY.fire.charges) {
    fireRecharge += FIXED_DT;
    if (fireRecharge >= ABILITY.fire.recharge) {
      fireCharges++;
      fireRecharge = 0;
    }
  }
  for (let i = bursts.length - 1; i >= 0; i--) {
    if (sim.time < bursts[i].at) continue;
    const b = bursts.splice(i, 1)[0];
    if (master.alive() && distXZ(master.pos, b.aim) <= ABILITY.fire.burstRadius) {
      const h = makeHit(player, master, { kind: 'fire', damage: ABILITY.fire.damage, poiseDamage: ABILITY.fire.poise, knockback: 0 });
      h.pos = { ...b.aim };
      deliverHit(sim.context(emptyInput(), FIXED_DT), master, h);
    }
  }
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const ctx = sim.context(emptyInput(), FIXED_DT);
  const force = (k: MasterAttack, label: string) => say(master.debugStartAttack(k, ctx) ? `demo: ${label} now` : `(${label} not possible now)`);
  switch (e.code) {
    case 'KeyT':
      location.search = '?scene=legacy';
      break;
    case 'Digit1':
      granted = !granted;
      say(granted ? 'stand-in abilities GRANTED: X Berserk · R Fire · F Phase' : 'stand-in abilities revoked');
      break;
    case 'Digit2':
      master.debugSetPhase(ctx, 2);
      break;
    case 'Digit3':
      master.debugSetPhase(ctx, 3);
      break;
    case 'Digit4':
      force('chain', 'chain');
      break;
    case 'Digit5':
      force('rush', 'rush');
      break;
    case 'Digit6':
      force('fire', 'fire');
      break;
    case 'KeyV':
      force('step', 'shadow step');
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

pocOverlay('The Shogun — the final boss', [
  'Real player + combat kit, ink characters / VFX / HUD in the temple hall. Walk in through the door (it closes behind you). Click the view to capture the mouse; Esc releases it.',
  `A master, not a brute: ${M.hp} HP, poise ${M.poise}. PHASE 1 — the CHAIN (three cuts; the THIRD comes LATE: do not panic-roll), the COUNTER (two light hits on him within ${M.counter.within} s → he sidesteps and cuts back: hit him once, or in his recovery), the RUSH from ≥ ${M.rush.minRange} m (roll sideways).`,
  `PHASE 2 (${Math.round(M.phases[0] * 100)} %) adds FIRE: he levitates and casts three bolts that burn the ground — break the cast with ${M.fire.breakShurikens} shurikens, a drop attack from a beam, or your Fire. PHASE 3 (${Math.round(M.phases[1] * 100)} %) adds the SHADOW STEP: a portal behind you, then he is EXPOSED for ${M.step.exposed} s.`,
  'W A S D move (camera-relative) · Space jump · Shift tap: dodge roll · Shift held: sprint · C or Ctrl: sneak · jump onto the pillars to wall-kick up to the beams; drop attack from there',
  `Left click: sword (hold, then release = charge spin) · E: throw a shuriken · Q: lock-on · X: Berserk · R: Fire · F: Phase (stand-ins: press 1 first). AMBUSH while he is dormant: × ${AMBUSH.damageMul} damage, once.`,
  'Debug: 1 grant / revoke the stand-in abilities · 2 / 3 phase · 4 chain · 5 rush · 6 fire · V shadow step · Z reset · G slow motion · B greybox ⇄ ink · F1 overlay (state, poise, counter, fire coverage, step candidates) · T: scene → the legacy brute',
]);

// ---------------------------------------------------------------- debug layer
const fx = new THREE.Group();
stage.scene.add(fx);
const lineMat = (color: number, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
const MAT = { rush: lineMat(0xc8231c), portal: lineMat(0x1d1d1d), chain: lineMat(0xc9a23a) };
function clearFx(): void {
  for (const c of [...fx.children]) {
    fx.remove(c);
    (c as THREE.Line).geometry.dispose();
  }
}
function polyline(pts: Vec3[], mat: THREE.LineBasicMaterial): void {
  fx.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z))), mat));
}
function ring(c: Vec3, r: number, mat: THREE.LineBasicMaterial): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = (i / 32) * Math.PI * 2;
    pts.push({ x: c.x + Math.sin(t) * r, y: c.y + 0.06, z: c.z + Math.cos(t) * r });
  }
  polyline(pts, mat);
}
function drawFx(): void {
  clearFx();
  if (!master.alive()) return;
  const d = master.debug();
  if (d.portal) ring(d.portal, 0.7, MAT.portal);
  if (d.rushLine) {
    const { a, b } = d.rushLine;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const s = { x: (dz / l) * M.rush.halfWidth, z: (-dx / l) * M.rush.halfWidth };
    const y = a.y + 0.06;
    polyline([{ x: a.x + s.x, y, z: a.z + s.z }, { x: b.x + s.x, y, z: b.z + s.z }, { x: b.x - s.x, y, z: b.z - s.z }, { x: a.x - s.x, y, z: a.z - s.z }, { x: a.x + s.x, y, z: a.z + s.z }], MAT.rush);
  }
  if (d.state === 'chainWindup' || d.state === 'chain' || d.state === 'counterWindup') {
    const f = forwardFromYaw(master.yaw);
    const pts: Vec3[] = [{ x: master.pos.x, y: master.pos.y + 0.06, z: master.pos.z }];
    const base = Math.atan2(f.x, f.z);
    const arc = (M.chain.arcDeg * Math.PI) / 180;
    for (let i = 0; i <= 20; i++) {
      const t = base - arc / 2 + (arc * i) / 20;
      pts.push({ x: master.pos.x + Math.sin(t) * M.chain.range, y: master.pos.y + 0.06, z: master.pos.z + Math.cos(t) * M.chain.range });
    }
    pts.push(pts[0]);
    polyline(pts, MAT.chain);
  }
}
function drawDebugText(ctx: CanvasRenderingContext2D): void {
  const Hh = stage.height;
  ctx.save();
  ctx.font = '12px monospace';
  ctx.fillStyle = '#151515';
  const d = master.debug();
  const lines = [
    `SHOGUN ${master.alive() ? d.state : 'DEAD'} ${d.stateT.toFixed(2)} s${d.attack ? ` (${d.attack})` : ''} · phase ${d.phase} · hp ${master.hp().toFixed(0)}/${M.hp} · poise ${d.poise.toFixed(0)}/${M.poise}${d.exposed ? ' · EXPOSED' : ''}${d.berserkAnswer ? ' · giving ground (you are berserk)' : ''}${d.lostPlayer ? ' · LOST YOU (phased)' : ''}`,
    `counter: ${d.counterHits} light hit(s) in the window${d.counterArmed ? '' : ' (not armed now)'} · fire coverage ${(d.fireCoverage * 100).toFixed(0)} % (cap ${Math.round(MASTER_AI.fireCoverageCap * 100)} %) · ${d.firePatches} patch(es) · levitation ${d.levitation.toFixed(1)} m · break shurikens ${d.breakShurikens}/${M.fire.breakShurikens}`,
    `cooldowns fire ${d.cooldowns.fire.toFixed(1)} · rush ${d.cooldowns.rush.toFixed(1)} · step ${d.cooldowns.step.toFixed(1)} · combos ${d.combos} · last step search rejects: ground ${d.stepCandidates.ground} · spot ${d.stepCandidates.spot} · line ${d.stepCandidates.line}`,
    `you: ${player.motor.mode} hp ${player.hp()}${granted ? ` · berserk ${sim.time < berserkUntil ? 'ON' : sim.time < berserkReady ? `${(berserkReady - sim.time).toFixed(0)} s` : 'ready'} · fire ${fireCharges} · phase ${sim.time < phaseReady ? `${(phaseReady - sim.time).toFixed(0)} s` : 'ready'}` : ' · (press 1 for the stand-in abilities)'}${slowMo ? ' · SLOW × 0.2' : ''}`,
  ];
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
    if (i.pressed.ability1) useBerserk();
    if (i.pressed.ability2) useFire();
    if (i.pressed.ability3) usePhase(i);
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    if (frozen) return;
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    sim.step(i, FIXED_DT * scale * (slowMo ? 0.2 : 1));
    gates.step();
    tickAbilities();
    if (FREEZE && master.alive()) {
      const c = sim.context(i, FIXED_DT);
      if (freezeArmed && sim.time > 0.6) {
        if (START_PHASE > 1) master.debugSetPhase(c, START_PHASE as 2 | 3);
        if (master.debug().state === 'roar') return;
        freezeArmed = !master.debugStartAttack(FREEZE, c);
        if (!freezeArmed) say(`(freeze) ${FREEZE}`);
      }
      const st = master.debug();
      const mid =
        (FREEZE === 'chain' && st.state === 'chainWindup' && st.stateT >= M.chain.telegraph * 0.6) ||
        (FREEZE === 'rush' && st.state === 'rushWindup' && st.stateT >= M.rush.telegraph * 0.5) ||
        (FREEZE === 'fire' && (st.state === 'cast' || (st.state === 'levitate' && st.stateT >= M.fire.charge * 0.8))) ||
        (FREEZE === 'step' && st.state === 'stepTell' && st.stateT >= M.step.tell * 0.6) ||
        (FREEZE === 'counter' && st.state === 'counterWindup' && st.stateT >= M.counter.telegraph * 0.5);
      if (!freezeArmed && mid) {
        frozen = true;
        cam.snap(player.pos, Math.atan2(master.pos.x - player.pos.x, master.pos.z - player.pos.z) - 0.8);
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
    if (MOTION) {
      // one fixed high camera ANGLE, centred on the pair (both stay in the middle of the frame); no HUD in the strip
      const mv = views.find((v) => v.id === master.id);
      const mid = pv && mv ? { x: (pv.pos.x + mv.pos.x) / 2, y: 0, z: (pv.pos.z + mv.pos.z) / 2 } : { x: 0, y: 0, z: 0 };
      cam.target = { x: mid.x, y: 1.0, z: mid.z };
      // inside the hall (no wall between the camera and the pair), looking steeply down
      cam.position = { x: Math.max(-16, Math.min(16, mid.x)), y: 12.5, z: Math.max(-11, mid.z - 5.5) };
    } else if (pv) cam.follow(pv.pos, frameDt, sim.physics);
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
    if (!MOTION) hud.update(frameDt, buildHudView(sim.actors, player, false));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    if (!MOTION) hud.draw(ctx, stage.width, stage.height, t, stage.project);
    if (debug) drawDebugText(ctx);
  },
});
loop.start();
