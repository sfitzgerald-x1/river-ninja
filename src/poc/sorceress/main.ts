// POC page: THE SORCERESS on the real game stack (the real player and combat kit, ink characters / VFX / HUD) on a plain ground with the court's measures
// (level.ts, one table). Scenes: 1 the duel, she is on her ground · 2 she starts on the balcony. N starts the scene again, T changes it.
// Until VFX has drawn them, simple shapes made here show her ward, her lights and her burst in every state (G: with or without them). THE WAVE is drawn
// here always (`WaveSign`, a crimson and silver stand-in) until VFX's woodblock wave takes its place.
// URL options: ?chars=grey (the simple stand-in) · ?shapes=1 (simple ward and lights) · ?scene=1|2 · ?alert=1 · ?hp=<hearts> · ?hand=<shurikens> · ?debug=1 · ?comeback=0 (her lights go out where
// they stop) · ?freeze=charge|out|hang|draw|down|glide|swell|roll (screenshots: stops there)
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, GameEvents, ProjectileView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { lerp } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies, type EnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { COMBAT, PLAYER } from '../../mechanics/shared/tuning';
import { WARP } from '../../mechanics/sorcerer/warp';
import { createSorceress, isSorceress, SORCERESS } from '../../mechanics/sorceress';
import { leavesAt } from '../../mechanics/sorceress/spells';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { buildCourt, COURT_SCENES } from './level';

const params = new URLSearchParams(location.search);
if (params.get('comeback') === '0') (SORCERESS.lights as { comeBack: boolean }).comeBack = false;
const stage = createStage();
const level = buildCourt();
const sim = new Sim(level);
let scene = params.get('scene') === '2' ? 1 : 0;

// (the user: the player starts with three shurikens. This page only, until the game itself does)
(COMBAT as { shurikenMax: number }).shurikenMax = Number(params.get('hand')) || 3;
const kit = createCombatKit();
const player = createPlayer({ spawn: COURT_SCENES[scene].start, yaw: COURT_SCENES[scene].yaw, combat: kit.combat, maxHp: Number(params.get('hp')) || PLAYER.hearts.start });
sim.add(player);
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
let enemies: EnemyActor[] = [];
const her = () => enemies.find(isSorceress);
const now = () => sim.context(emptyInput(), FIXED_DT);
function startScene(n: number): void {
  scene = n;
  const s = COURT_SCENES[scene];
  for (const e of enemies) e.retire?.(now());
  sim.actors = sim.actors.filter((a) => !enemies.includes(a as EnemyActor));
  sim.projectiles = [];
  player.respawn(s.start, now());
  level.spawns.enemies = [s.spawn];
  enemies = spawnEnemies(level, { ninja: byClass({ blade: createNinja, sorceress: createSorceress }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  cam.snap(player.pos, s.yaw);
}
const alertAll = () => enemies.forEach((e) => e.notice(now(), { ...player.pos }, 'group'));

new GreyboxWorld().init(level, stage.scene, stage.renderer);
const chars = new InkCharacterRenderer();
chars.init(stage.scene);
chars.attach?.(sim.events, () => sim.time);
let inkHer = params.get('chars') !== 'grey';
const vfx = new InkVfx();
vfx.attach(sim.events);
vfx.init(stage.scene, stage.camera);
vfx.setPhysics?.(sim.physics);
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
hud.attach(sim.events);
startScene(scene);

// ------------------------------------------------------------------ the stand-in figure
class StandIn {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly robe = new THREE.MeshLambertMaterial({ color: 0x3f3a6b });
  constructor() {
    const dark = new THREE.MeshLambertMaterial({ color: 0x14110f });
    const skin = new THREE.MeshLambertMaterial({ color: 0xefe3d2 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      this.body.add(o);
      return o;
    };
    add(new THREE.ConeGeometry(0.46, 1.5, 14), this.robe, 0, 0.65, 0);
    add(new THREE.SphereGeometry(0.16, 12, 10), skin, 0, 1.44, 0.03);
    add(new THREE.SphereGeometry(0.19, 12, 10), dark, 0, 1.5, -0.04);
    add(new THREE.CylinderGeometry(0.07, 0.12, 0.9, 8), dark, 0, 1.1, -0.2);
    // her right is −X (yaw 0 faces +Z): the hand mirror there, held out
    add(new THREE.BoxGeometry(0.42, 0.09, 0.1), this.robe, -0.24, SORCERESS.mirror.up - 0.12, 0.05);
    add(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 20), new THREE.MeshBasicMaterial({ color: 0xf6efd8 }), -SORCERESS.mirror.side, SORCERESS.mirror.up, 0.02).rotation.x = Math.PI / 2;
    this.root.add(this.body);
    stage.scene.add(this.root);
  }
  show(v: CharacterView): void {
    this.root.visible = (v.presence ?? 1) > 0.25;
    this.root.position.set(v.pos.x, v.pos.y, v.pos.z);
    this.root.rotation.y = v.yaw;
    const lying = v.anim === 'dead' && v.grounded;
    const struck = v.anim === 'hurt' || v.anim === 'stagger';
    this.body.rotation.x = lying ? -Math.PI / 2 : v.anim === 'dead' ? -2.4 : struck ? -0.4 : 0;
    this.body.position.y = lying ? 0.25 : 0;
    this.body.scale.setScalar(Math.max(0.05, v.presence ?? 1));
    this.robe.color.setHex(v.hitFlash > 0 ? 0xffffff : 0x3f3a6b);
  }
}
const standIn = new StandIn();

// ------------------------------------------------------------------ simple shapes for her ward, her lights and her burst
class Signs {
  private readonly root = new THREE.Group();
  private readonly ring: THREE.Mesh[] = [];
  private readonly whole: THREE.Mesh;
  private readonly thin: THREE.Mesh;
  private readonly gathered: THREE.Mesh[] = [];
  private readonly ball: THREE.Mesh;
  private readonly lights = new Map<number, THREE.Group>();
  private readonly ink = new THREE.MeshBasicMaterial({ color: 0x1b2440 });
  private readonly glow = new THREE.MeshBasicMaterial({ color: 0xff5fae });
  private readonly pale = new THREE.MeshBasicMaterial({ color: 0xff5fae, transparent: true, opacity: 0.25, depthWrite: false });
  private readonly shell = new THREE.MeshBasicMaterial({ color: 0xff5fae, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  private bursts = 0;
  private burstAt = -Infinity;
  private readonly burstPos = new THREE.Vector3();
  static readonly PIECES = 12;
  constructor() {
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const o = new THREE.Mesh(g, m);
      this.root.add(o);
      return o;
    };
    const flat = (o: THREE.Mesh) => {
      o.rotation.x = Math.PI / 2;
      return o;
    };
    this.whole = flat(add(new THREE.TorusGeometry(1.15, 0.07, 8, 48), this.ink));
    this.thin = flat(add(new THREE.TorusGeometry(1.15, 0.015, 6, 48), this.ink));
    // (in pieces, hanging broken: her ward is down, throws land)
    for (let i = 0; i < Signs.PIECES; i++) {
      const o = flat(add(new THREE.TorusGeometry(1.15, 0.05, 6, 6, (Math.PI * 2 * 0.55) / Signs.PIECES), this.ink));
      o.rotation.z = (i * Math.PI * 2) / Signs.PIECES;
      this.ring.push(o);
    }
    for (let i = 0; i < 2 * SORCERESS.lights.count; i++) this.gathered.push(add(new THREE.SphereGeometry(0.13, 10, 8), this.glow));
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), this.shell);
    stage.scene.add(this.root, this.ball);
  }
  show(v: CharacterView | undefined, ps: readonly ProjectileView[], t: number, on: boolean): void {
    const ward = on && v && v.anim !== 'dead' && (v.presence ?? 1) > 0.25 ? v.ward : undefined;
    this.root.visible = ward !== undefined;
    const draws = v?.castPattern === 'burst';
    if (v && ward) {
      this.root.position.set(v.pos.x, v.pos.y, v.pos.z);
      this.root.rotation.y = v.yaw;
      // the drawing-in: the ring shrinks on her from the size of the burst
      const size = draws ? lerp(SORCERESS.burst.radius / 1.15, 0.3, v.castT ?? 0) : 1;
      for (const o of [this.whole, this.thin]) {
        o.position.y = 0.9;
        o.scale.set(size, size, 1);
      }
      this.whole.visible = ward === 'up' || draws;
      this.thin.visible = ward === 'drawn' && !draws;
      this.ring.forEach((o, i) => {
        o.visible = ward === 'down';
        o.position.y = 0.55 + 0.12 * (i % 3);
        o.rotation.x = Math.PI / 2 + 0.5 * (i % 2 ? 1 : -1);
        o.scale.setScalar(0.85);
      });
    }
    // the lights at her mirror, one after another in the charge, and one less with each that leaves (of six: the second three over the first)
    const L = SORCERESS.lights;
    const s = her()?.debug();
    const six = v?.lightCount === 6;
    const all = six ? 2 * L.count : L.count;
    let at = 0;
    if (v?.castPattern === 'lights' && v.castPhase === 'charge') at = Math.min(all, 1 + Math.floor((v.castT ?? 0) * all));
    else if (v?.castPattern === 'lights') for (let i = 0; i < all; i++) if (leavesAt(i, six) > (s?.actT ?? 0) + 1e-6) at++;
    this.gathered.forEach((o, i) => {
      o.visible = i < at;
      o.position.set(-SORCERESS.mirror.side + ((i % L.count) - 1 + (i < L.count ? 0 : 0.5)) * 0.3, SORCERESS.mirror.up + (i < L.count ? 0.35 : 0.65), 0.15);
    });
    // … and in the air: hanging, a pale ball round it shrinks with the time left
    const seen = new Set<number>();
    for (const p of ps) {
      if (p.kind !== 'light' || !on) continue;
      seen.add(p.id);
      let g = this.lights.get(p.id);
      if (!g) {
        g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.SphereGeometry(L.radius, 12, 10), this.glow), new THREE.Mesh(new THREE.SphereGeometry(L.radius * 3, 14, 10), this.pale));
        this.lights.set(p.id, g);
        stage.scene.add(g);
      }
      g.position.set(p.pos.x, p.pos.y, p.pos.z);
      g.children[1].visible = p.hangLeft !== undefined;
      g.children[1].scale.setScalar(Math.max(0.35, (p.hangLeft ?? 0) / L.hang));
    }
    for (const [id, g] of this.lights)
      if (!seen.has(id)) {
        g.removeFromParent();
        for (const c of g.children) (c as THREE.Mesh).geometry.dispose();
        this.lights.delete(id);
      }
    // the burst itself: a ball out to its reach in a tenth of a second, gone in a third
    const n = her()?.stats.casts.burst ?? 0;
    if (n > this.bursts && v) {
      this.burstAt = t;
      this.burstPos.set(v.pos.x, v.pos.y + v.height / 2, v.pos.z);
    }
    this.bursts = n;
    const a = t - this.burstAt;
    this.ball.visible = on && a >= 0 && a < 0.33;
    this.ball.position.copy(this.burstPos);
    this.ball.scale.setScalar(SORCERESS.burst.radius * Math.min(1, 0.3 + a * 7));
    this.shell.opacity = 0.4 * Math.max(0, 1 - a / 0.33);
  }
}
const signs = new Signs();

// ------------------------------------------------------------------ the wave, until VFX has drawn it
/** Every strip of it as it is in the mechanics: a crimson wall with a silver crest and foot, as high and as thick as what hurts. Each stands along the
 *  crescent, from the first moment of the swelling, and is gone as soon as it has broken: the ends first. */
class WaveSign {
  private readonly root = new THREE.Group();
  private readonly strips: { wall: THREE.Mesh; crest: THREE.Mesh; foot: THREE.Mesh }[] = [];
  constructor() {
    const crimson = new THREE.MeshLambertMaterial({ color: 0xa3162e });
    const silver = new THREE.MeshLambertMaterial({ color: 0xdfe3e8 });
    const W = SORCERESS.wave;
    const box = new THREE.BoxGeometry(1, 1, 1);
    const add = (m: THREE.Material) => {
      const o = new THREE.Mesh(box, m);
      this.root.add(o);
      return o;
    };
    for (let i = 0; i < Math.round(W.width / W.strip); i++) this.strips.push({ wall: add(crimson), crest: add(silver), foot: add(silver) });
    this.root.visible = false;
    stage.scene.add(this.root);
  }
  show(): void {
    const w = her()?.tsunami() ?? null;
    this.root.visible = w !== null;
    if (!w) return;
    const W = SORCERESS.wave;
    const front = w.front();
    // (as it hurts: from its front back to its thickness, never behind the line it rose from; while it warns, a low swell along that line)
    const deep = w.warns() ? W.thick / 2 : Math.max(0.2, Math.min(W.thick, front));
    const high = Math.max(0.05, w.height());
    const half = w.width() / 2;
    const wide = w.width() / w.strips.length;
    w.strips.forEach((s, i) => {
      const o = this.strips[i];
      for (const m of [o.wall, o.crest, o.foot]) m.visible = s.live;
      const p = w.point(s.at, front + w.ahead(s.u) - deep / 2);
      // (how the curve slants here: the strip is turned along it, longer by as much, and as thick as before straight through)
      const slant = Math.atan((2 * W.lead * s.u) / half);
      const put = (m: THREE.Mesh, y: number, h: number, d: number) => {
        m.position.set(p.x, s.floor + y + h / 2, p.z);
        m.scale.set(wide / Math.cos(slant), h, d * Math.cos(slant));
        m.rotation.y = w.yaw + slant;
      };
      const crest = Math.min(0.3, high / 3);
      put(o.wall, 0, high - crest, deep * 0.9);
      put(o.crest, high - crest, crest, deep);
      put(o.foot, 0, Math.min(0.12, high / 4), deep);
    });
  }
}
const waveSign = new WaveSign();
let showSigns = params.get('shapes') === '1'; // (VFX draws her ward and her lights; ?shapes=1 or G: the simple shapes instead)

// ------------------------------------------------------------------ keys, feel, readouts
let debug = params.get('debug') === '1';
let frozen = false;
const freeze = params.get('freeze');
let alertPending = params.get('alert') === '1';
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyT') startScene((scene + 1) % COURT_SCENES.length);
  else if (e.code === 'KeyN') startScene(scene);
  else if (e.code === 'KeyV') alertAll();
  else if (e.code === 'KeyB') inkHer = !inkHer;
  else if (e.code === 'KeyG') showSigns = !showSigns;
  else if (e.code === 'KeyZ') frozen = !frozen;
});
let slowT = 0;
let slowScale = 1;
let trauma = 0;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});
sim.events.on('shake', (e: GameEvents['shake']) => (trauma = Math.min(1, trauma + e.trauma)));

function drawOverlay(ctx: CanvasRenderingContext2D): void {
  const s = her();
  if (!s) return;
  const v = s.view();
  const d = s.debug();
  if (debug && s.alive()) {
    const head = stage.project({ x: v.pos.x, y: v.pos.y + 2.4, z: v.pos.z });
    if (head.visible) {
      ctx.textAlign = 'center';
      ctx.font = '12px monospace';
      ctx.fillStyle = '#151515';
      ctx.fillText(`${d.awareness} ${d.stage} ${d.gone ? 'gone' : d.act} rest ${d.restLeft.toFixed(1)}${d.waiting ? ` (waits: ${d.waiting})` : ''}`, head.x, head.y - 8);
    }
  }
  ctx.textAlign = 'left';
  ctx.font = '15px serif';
  const y = stage.height - 70;
  ctx.fillStyle = 'rgba(242,238,228,0.88)';
  ctx.fillRect(10, y, 560, 60);
  ctx.fillStyle = '#151515';
  ctx.fillText(`Scene ${COURT_SCENES[scene].name}. ${s.alive() ? '' : 'She has fallen. '}N: again, T: other scene${frozen ? ' (frozen, Z)' : ''}`, 20, y + 18);
  const ward = d.ward === 'up' ? 'UP: throws glance off, your sword breaks it' : `BROKEN for ${d.wardLeft.toFixed(1)} s more: one hit of any kind lands`;
  ctx.fillText(`Her shield is ${ward}. Health ${Math.ceil(v.hp)} of ${v.maxHp}`, 20, y + 36);
  ctx.fillText(`Spells: ${s.stats.casts.lights} of lights, ${s.stats.casts.burst} bursts, ${s.stats.casts.wave} waves. You broke ${s.stats.broken}. She warped ${s.stats.slips.blows + s.stats.slips.hider} times`, 20, y + 54);
}

const panel = pocOverlay('The Sorceress', [
  'Click the view to capture the mouse; Esc releases it. W A S D move, Space jump, Shift tap: dodge roll, hold: sprint, C / Ctrl: sneak. Left click: sword, E: shuriken, Q: lock on. You start with three shurikens; one comes back every 2.5 seconds.',
  `HER SHIELD is up as the fight begins, and turns every shuriken and Ink Fire. BREAK IT WITH YOUR SWORD: one jump and a swing reach her. That blow hurts her and does not move her. Then she is open for ${SORCERESS.ward.open} seconds.`,
  `THE NEXT HIT, shuriken or sword, lands and SHE WARPS, 4 to ${WARP.most} m to another place in your picture, with her shield up again. If you land none in time, it comes up again where she is. She has ${SORCERESS.hp} health: about five such rounds.`,
  `THE PETAL TSUNAMI, ${SORCERESS.wave.first} seconds into the fight, then every ${SORCERESS.wave.every} at the most: a crescent ${SORCERESS.wave.width} m wide swells for ${SORCERESS.wave.swell} seconds, stands up ${SORCERESS.wave.high} m high and rolls ${SORCERESS.wave.travel} m at where you stood, its ends ahead: ${SORCERESS.wave.damage} hearts, and it carries you along. It is FASTER THAN YOUR SPRINT. DOUBLE JUMP over its crest (a single jump is too low, a roll does not get you through); or sprint STRAIGHT AWAY at the FIRST PETAL, not when it rolls; or go through it in Berserk (X, once you have it); or RUN IN UNDER THE SWELLING, past its line before it rolls. Her shield stays up through it and after it: then your sword breaks it, as always.`,
  'THREE LIGHTS gather at her fan. The first and the third fly to where you are as they leave; THE SECOND FLIES AHEAD OF YOU, to where you are running. Go sideways, turn back as the second leaves, or roll through it. Each hangs where it stops (the pale ball shrinks with the time left) and flies back to her: go round it. A pillar or a wall stops it.',
  `SIX LIGHTS: at ${SORCERESS.hp * SORCERESS.lights.sixAt} health or less every other cast is two fans of three, the second ${SORCERESS.lights.secondGap} seconds after the first and through its gaps. One step to the side, between two of them, and stay there. Each three can hit you once.`,
  'THE BURST: stand under her and the ring draws in on her. Roll out from under it, or hit her with the sword before it closes.',
  'What breaks her charge: a sword blow with weight (third stroke, heavy stroke, drop attack); it puts out her lights too. If she warps in a charge it runs on from where she arrives. A wave that rolls goes on without her.',
  `Struck between two spells she begins the next one as soon as she has arrived. Hide for ${SORCERESS.hider.unseen} seconds, and she warps to where she sees you.`,
  'Scene 2: she casts from the balcony, her shield up: no throw from below harms her. Go up the stair, or strike her there with the sword, and she comes down for good, in 2 seconds.',
  'T: other scene, N: start again, V: alert her, G: simple shapes on / off, B: simple figure, F1: what she is thinking, Z: freeze. In the address: ?comeback=0, her lights go out where they stop.',
]);
// (all of it in the picture: wider and smaller than other pages' panels, and it scrolls where the window is too low for it)
Object.assign(panel.style, { boxSizing: 'border-box', maxWidth: 'min(620px, calc(100vw - 24px))', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', fontSize: '12px', lineHeight: '1.3' });

// ------------------------------------------------------------------ loop
const prev = new Map<number, Vec3>();
const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    if (alertPending && sim.time > 0.3) {
      alertPending = false;
      alertAll();
    }
    if (frozen) return;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prev.set(a.id, { ...a.pos });
    sim.step(i, FIXED_DT * scale);
    const s = her();
    if (!freeze || !s) return;
    const d = s.debug();
    if (freeze === 'charge' && d.act === 'charge' && d.actT > 0.9) frozen = true;
    if (freeze === 'out' && d.act === 'cast' && d.actT > 0.6) frozen = true;
    if (freeze === 'hang' && sim.projectiles.some((p) => p.view().hangLeft !== undefined)) frozen = true;
    if (freeze === 'draw' && d.act === 'draw' && d.actT > 0.4) frozen = true;
    if (freeze === 'swell' && s.tsunami()?.phase() === 'swell' && s.tsunami()!.t > SORCERESS.wave.swell * 0.75) frozen = true;
    if (freeze === 'roll' && s.tsunami()?.phase() === 'roll' && s.tsunami()!.front() > 3) frozen = true;
    if (freeze === 'down' && d.ward === 'down' && d.act === 'none' && d.awareness === 'alert') frozen = true;
    if (freeze === 'glide' && d.stage === 'down' && s.pos.y < 4.5) frozen = true;
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views = sim.actors
      .filter((a) => !(a as { corpseExpired?(): boolean }).corpseExpired?.())
      .map((a) => {
        const v = a.view();
        const p = prev.get(v.id);
        // (a warp is no way flown: nothing is drawn between its two places)
        if (p && !frozen && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < 2) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
        return v;
      });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const k = trauma * trauma * 0.35;
    const vs = vfx.shakeOffset();
    if (!frozen) stage.camera.position.add(new THREE.Vector3((Math.random() * 2 - 1) * k + vs.x, (Math.random() * 2 - 1) * k + vs.y, (Math.random() * 2 - 1) * k + vs.z));
    const t = sim.time;
    const dt = frozen ? 0 : frameDt;
    const ps = sim.projectiles.map((p) => p.view());
    const she = views.find((v) => v.ninjaClass === 'sorceress');
    chars.sync(inkHer ? views : views.filter((v) => v !== she), dt, t);
    // (her lights are drawn by the shapes above while those are on)
    chars.syncProjectiles(showSigns ? ps.filter((p) => p.kind !== 'light') : ps, dt, t);
    if (she && !inkHer) standIn.show(she);
    else standIn.root.visible = false;
    signs.show(she, ps, t, showSigns);
    if (showSigns) waveSign.show();
    vfx.update(dt, views, t, ps, fireField(sim.physics).views());
    hud.update(frameDt, buildHudView(sim.actors, player, false));
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx);
  },
});
loop.start();
