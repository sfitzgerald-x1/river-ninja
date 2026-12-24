// POC page: THE SORCERER on the real game stack: the real player and combat kit, ink characters / VFX / HUD, on the
// greybox range. Scenes: 1 one sorcerer · 2 the same sorcerer with two red ninjas. N starts the scene again, T changes it.
// He is drawn by the characters renderer; ?chars=grey (or B) shows the simple stand-in made here instead.
// ?ground=journey: the same two scenes on the real ground of the journey.
// URL options (screenshots): ?scene=1|2 · ?alert=1 · ?freeze=charge|ring|cagewarn|cage|fan|hit|fall|splash (&after=<s from his landing>) · ?view=side · ?chase=run|sprint|round · ?near=1 · ?turn=1 · ?debug=1 · ?hp=500
// ?far=1: the way he moved before (SORCERER.close = false: 15 to 18 m away, and no warp).
// ?warp=0: he takes every blow, as before (SORCERER.warp.on = false).
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, EnemySpawn, GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { lerp } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies, type EnemyActor } from '../../mechanics/shared/enemy';
import { makeHit } from '../../mechanics/shared/damage';
import { fireField } from '../../mechanics/shared/fire';
import { COMBAT, PLAYER } from '../../mechanics/shared/tuning';
import { createSorcerer, Ground, isSorcerer, SORCERER } from '../../mechanics/sorcerer';
import { InkCharacterRenderer } from '../../render/characters';
import { InkPost } from '../../render/ink';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkHud } from '../../ui';
import { buildJourney } from '../../world';

const params = new URLSearchParams(location.search);
if (params.get('far') === '1') (SORCERER as { close: boolean }).close = false; // (before anything is spawned)
if (params.get('warp') === '0') (SORCERER.warp as { on: boolean }).on = false;
const stage = createStage();
// ?ground=journey: the REAL ground of the journey, drawn as in the game, with his spawns alone on it (this page only: he is
// placed in no level). SPOT: open road after the first boss with room for his flight (`Ground`).
const REAL = params.get('ground') === 'journey';
const SPOT = { x: -25, z: 10 }; // the forest road of leg 2, 79 m from the nearest shrine
const level = REAL ? buildJourney(1) : makeTestLevel();
const sim = new Sim(level);
/** Where the player starts from: the longest way over open, dry, level ground from his post (the sorcerer's own test). */
const YAW = (() => {
  if (!REAL) return 0;
  const post = { x: SPOT.x, y: sim.physics.terrainHeight(SPOT.x, SPOT.z), z: SPOT.z };
  const g = new Ground(level, post);
  const c = sim.context(emptyInput(), FIXED_DT);
  let best = 0;
  let most = -1;
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24;
    const l = g.reach(c, post, { x: Math.sin(a), z: Math.cos(a) }, 21.5);
    if (l > most) [best, most] = [a, l];
  }
  return best + Math.PI; // (he looks back along it at the post)
})();
const O = REAL ? { x: SPOT.x, z: SPOT.z } : { x: -34, z: 22 };
/** `ahead` m past his post along the way the player looks, `left` m aside */
const place = (ahead: number, left = 0) => {
  const x = O.x + Math.sin(YAW) * ahead + Math.cos(YAW) * left;
  const z = O.z + Math.cos(YAW) * ahead - Math.sin(YAW) * left;
  return { x, y: 0, z };
};
const START = place(params.get('near') === '1' ? -16 : -21); // (?near=1: a screenshot need not wait for the approach)
const S = (id: number, ahead: number, left: number, cls: EnemySpawn['class']): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: place(ahead, left), yaw: YAW + Math.PI, groupId: 20 });
const SCENES: { name: string; spawns: EnemySpawn[] }[] = [
  { name: '1: one sorcerer', spawns: [S(501, 0, 0, 'sorcerer')] },
  { name: '2: a sorcerer and two red ninjas', spawns: [S(501, 2, 0, 'sorcerer'), S(502, -2, 3, 'blade'), S(503, -2, -3, 'blade')] },
];
let scene = params.get('scene') === '2' ? 1 : 0;

for (const q of [START, ...SCENES.flatMap((c) => c.spawns.map((e) => e.pos))]) q.y = sim.physics.groundHeight(q.x, q.z, sim.physics.terrainHeight(q.x, q.z) + 1).y;
// (the user: the player starts with three shurikens. This page only, until the game itself does; ?hand=5 for the old five)
(COMBAT as { shurikenMax: number }).shurikenMax = Number(params.get('hand')) || 3;
const kit = createCombatKit();
const player = createPlayer({ spawn: START, yaw: YAW, combat: kit.combat, maxHp: Number(params.get('hp')) || PLAYER.hearts.start });
sim.add(player);
const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
let enemies: EnemyActor[] = [];
const now = () => sim.context(emptyInput(), FIXED_DT);
function startScene(n: number): void {
  scene = n;
  for (const e of enemies) e.retire?.(now());
  sim.actors = sim.actors.filter((a) => !enemies.includes(a as EnemyActor));
  sim.projectiles = [];
  player.respawn(START, now());
  level.spawns.enemies = SCENES[scene].spawns;
  enemies = spawnEnemies(level, { ninja: byClass({ blade: createNinja, sorcerer: createSorcerer }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  cam.snap(player.pos, YAW + (params.get('turn') === '1' ? Math.PI : 0)); // (?turn=1: looking away from him, so he uses the ring)
}
const alertAll = () => enemies.forEach((e) => e.notice(now(), { ...player.pos }, 'group'));

const world = REAL ? new InkWorldRenderer() : null;
if (world) world.init(level, stage.scene, stage.renderer, sim.events, () => sim.time);
else new GreyboxWorld().init(level, stage.scene, stage.renderer);
const post = REAL ? new InkPost() : null;
if (post) stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
const chars = new InkCharacterRenderer();
chars.init(stage.scene);
chars.attach?.(sim.events, () => sim.time);
let inkHim = params.get('chars') !== 'grey';
const vfx = new InkVfx();
vfx.attach(sim.events);
vfx.init(stage.scene, stage.camera);
vfx.setPhysics?.(sim.physics);
if (REAL) {
  vfx.setLevel?.(level);
  vfx.setWeatherCover?.(world!.weatherCover?.() ?? []);
}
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
  private readonly flame: THREE.Mesh;
  private readonly robe = new THREE.MeshLambertMaterial({ color: 0xb8862f });
  constructor() {
    const dark = new THREE.MeshLambertMaterial({ color: 0x1a1410 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x5a4326 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      this.body.add(o);
      return o;
    };
    add(new THREE.ConeGeometry(0.44, 1.5, 12), this.robe, 0, 0.6, 0);
    add(new THREE.SphereGeometry(0.17, 12, 10), dark, 0, 1.42, 0.04);
    add(new THREE.ConeGeometry(0.27, 0.62, 12), this.robe, 0, 1.68, -0.04).rotation.x = -0.18;
    const eye = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
    for (const x of [-0.06, 0.06]) add(new THREE.SphereGeometry(0.025, 6, 6), eye, x, 1.44, 0.2);
    // his left is +X (yaw 0 faces +Z): the staff there, the open palm on the right
    add(new THREE.CylinderGeometry(0.03, 0.04, 1.75, 6), wood, 0.48, 0.9, 0.12);
    add(new THREE.TorusGeometry(0.15, 0.035, 6, 12, 4.4), wood, 0.48, 1.87, 0.12);
    add(new THREE.BoxGeometry(0.42, 0.1, 0.12), this.robe, 0.3, 1.12, 0.1);
    add(new THREE.BoxGeometry(0.12, 0.1, 0.5), this.robe, -0.36, 1.12, 0.22);
    this.flame = add(new THREE.ConeGeometry(0.13, 0.4, 10), new THREE.MeshBasicMaterial({ color: 0x3b1466 }), -0.36, 1.4, 0.45);
    this.root.add(this.body);
    stage.scene.add(this.root);
  }
  show(v: CharacterView): void {
    this.root.visible = true;
    this.root.position.set(v.pos.x, v.pos.y, v.pos.z);
    this.root.rotation.y = v.yaw;
    const lying = ['dead', 'assassinated', 'knockdown', 'finished'].includes(v.anim) && v.grounded;
    const struck = v.anim === 'hurt' || v.anim === 'stagger';
    // struck he tumbles once over; killed he falls head down; flying he leans into the way he goes
    const f = { x: Math.sin(v.yaw), z: Math.cos(v.yaw) };
    const ahead = (v.vel.x * f.x + v.vel.z * f.z) * 0.06;
    const aside = (v.vel.x * f.z - v.vel.z * f.x) * 0.06;
    this.body.rotation.set(lying ? -Math.PI / 2 : struck && !v.grounded ? -Math.PI * 2 * v.animProgress : v.anim === 'dead' ? -2.4 : ahead, 0, struck || v.anim === 'dead' ? 0 : -aside);
    this.body.position.y = lying ? 0.25 : 0;
    this.robe.color.setHex(v.hitFlash > 0 ? 0xffffff : 0xb8862f);
    const flame = v.castPhase === 'charge' ? 0.5 + 1.8 * (v.castT ?? 0) : v.anim === 'cast' || struck || v.anim === 'dead' || lying ? 0 : 0.35;
    this.flame.visible = flame > 0;
    this.flame.scale.setScalar(Math.max(0.01, flame));
  }
}
const standIn = new StandIn();

// ------------------------------------------------------------------ keys, feel, readouts
let debug = params.get('debug') === '1';
let frozen = false;
let landedAt = 0;
const freeze = params.get('freeze');
const chase = params.get('chase'); // run | sprint (at him) | round (round him, the camera on him: he answers it with his cage)
let alertPending = params.get('alert') === '1';
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyT') startScene((scene + 1) % SCENES.length);
  else if (e.code === 'KeyN') startScene(scene);
  else if (e.code === 'KeyV') alertAll();
  else if (e.code === 'KeyB') inkHim = !inkHim;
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
  const s = enemies.find(isSorcerer);
  ctx.textAlign = 'center';
  for (const a of enemies) {
    if (!a.alive()) continue;
    const v = a.view();
    const head = stage.project({ x: v.pos.x, y: v.pos.y + 2.4, z: v.pos.z });
    if (!head.visible) continue;
    if (!debug) continue;
    ctx.font = '12px monospace';
    ctx.fillStyle = '#151515';
    if (isSorcerer(a)) {
      const d = a.debug();
      ctx.fillText(`${d.awareness} ${d.struck ?? (d.warping ? 'warps' : d.darting ? 'darts' : d.act)}${d.spell ? ` ${d.spell}` : ''} ${v.hp} hp${d.waiting ? ` (waits: ${d.waiting})` : ''}`, head.x, head.y - 8);
    }
  }
  ctx.textAlign = 'left';
  ctx.font = '15px serif';
  const y = stage.height - 52;
  ctx.fillStyle = 'rgba(242,238,228,0.88)';
  ctx.fillRect(10, y, 490, 42);
  ctx.fillStyle = '#151515';
  const cleared = enemies.every((e) => !e.alive());
  ctx.fillText(`Scene ${SCENES[scene].name}${cleared ? '. Cleared: N again, T other scene' : '. N: again, T: other scene'}${frozen ? ' (frozen, Z)' : ''}`, 20, y + 18);
  if (s) ctx.fillText(`Spells: ${s.stats.casts.fan} throws (${s.stats.storms} sky-rains), ${s.stats.casts.ring} rings, ${s.stats.cages} cages. Warps: ${s.stats.warps}. Health: ${s.hp()} of ${s.maxHp()}`, 20, y + 36);
}

pocOverlay('The Sorcerer', [
  'Click the view to capture the mouse; Esc releases it. W A S D move, Space jump, Shift tap: dodge roll, hold: sprint, C / Ctrl: sneak',
  'Left click: sword, E: shuriken, Q: lock on. You start with four hearts, as in the game.',
  'Outside a cast he warps away in violet smoke before any blow, shuriken or fire lands, as often as you like: no cooldown, no charges, during the ring of fire and right after a storm too.',
  'Mid-cast (from the pale star that flashes in the light of his staff, 1.7 seconds of warning, until the last fireball has left his hand) ONE shuriken a cast lands, and the spell goes on. A sword mid-cast makes him warp and finish casting from the new spot.',
  'No recharge: after a spell he neither hangs still nor charges his staff. He flies on, free to warp. Where he comes out of a warp he begins his next spell at once, but never sooner than 1.5 seconds after his last fireball left him.',
  'Six shurikens fell him, one a cast. You start with three (?hand=5 for five), and one comes back every 2.5 seconds, even in a fight.',
  'He takes off when he sees you and keeps 10 to 12 m away. While he stands calm at his post and has not seen you, a throw counts double and he can be assassinated.',
  'TWELVE FIREBALLS, his usual attack from full health on: 1.7 seconds of warning, then four threes. They sink slowly and turn a little after you. Nothing is marked on the ground: watch the balls. In the last 3 m they fly straight, so step aside or roll late, or keep running across. One heart at most for a three, two for all twelve. If you stand nearer than about 9 m he makes room before he throws.',
  'A ball that meets the ground leaves flames for 3 seconds: one heart for standing in them.',
  'THE SKY-RAIN STORM, at half his health or less (22 of 44): a longer warning (2.2 seconds), then twenty-four fireballs climb to 14 m, spread out and hang there for a moment. Each will fall straight down from where it hangs, eight at a time: one is right over you, so walk out from under it into the nearest gap. Two hearts at most. His first cast below half, then every third at most, never with the ring or the cage.',
  'A roof, a tree, anything solid stops the rain and nothing burns under it. While you stand under a roof he throws the twelve instead. He rains only where at most three of his group are alive.',
  'Ring, if you stand still: a marked circle where you stood closes in, so run or roll out of it.',
  'THE CAGE, if you keep running: a circle of small flames goes along with you, then stops. Roll back at once and you are out. Otherwise it rises to a ring of fire round you for 4.5 seconds. Inside, only his fireballs hurt: six of them, in two threes, and never the rain. Out again: roll through the fire, double jump, Phase, or wait.',
  'All the while the cage stands and he still has fireballs to throw into it, he is mid-cast: a shuriken reaches him. He never cages a player who runs at him, nor while others of his are alive (scene 2).',
  'He never begins a throw from outside your view.',
  '?warp=0 in the address: he takes every blow, as before. ?far=1: the way he moved before that (15 to 18 m away, always out of reach).',
  'T: other scene, N: start again, V: alert them, F1: what he is thinking, Z: freeze, B: simple figure.',
]);

// ------------------------------------------------------------------ loop
const prev = new Map<number, Vec3>();
const loop = new Loop({
  step(dt) {
    if (chase) {
      // (to watch: the camera on him, running straight at him all the time)
      const h = enemies.find(isSorcerer);
      if (h?.alive()) cam.yaw = Math.atan2(h.pos.x - player.pos.x, h.pos.z - player.pos.z);
    }
    const i = input.sample(dt);
    if (chase && !frozen) {
      i.down[chase === 'round' ? 'right' : 'forward'] = true;
      i.move = chase === 'round' ? { x: 1, y: 0 } : { x: 0, y: 1 };
      if (chase === 'sprint') i.down.sprint = true;
    }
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
    const d = enemies.find(isSorcerer)?.debug();
    if (!freeze || !d) return;
    if (freeze === 'charge' && d.act === 'charge' && d.actT > 0.8) frozen = true;
    if (freeze === 'hit' && enemies.some((e) => isSorcerer(e) && e.view().hitFlash > 0)) frozen = true;
    if (freeze === 'fall' && enemies.some((e) => isSorcerer(e) && e.isDead() && e.pos.y > 1 && e.pos.y < 5)) frozen = true;
    if (freeze === 'splash') {
      // (a screenshot: he is struck down over the nearest deep water 15 m off, the camera on him, and stopped as he lands)
      const h = enemies.find(isSorcerer)!;
      if (!h.isDead() && sim.time > 2) {
        for (let k = 0; k < 72; k++) {
          const a = YAW + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 36);
          const q = { x: player.pos.x + Math.sin(a) * 15, z: player.pos.z + Math.cos(a) * 15 };
          if ((sim.physics.waterAt(q.x, q.z)?.depth ?? 0) < 0.4) continue;
          Object.assign(h.pos, q);
          cam.yaw = a;
          (SORCERER.warp as { on: boolean }).on = false; // (a set-up death, wherever he is in his rhythm)
          h.receiveHit(makeHit(player, h, { kind: 'shuriken', damage: 99, knockback: 0, heavy: false }), now());
          break;
        }
      }
      if (h.isDead() && h.view().grounded && (landedAt ||= sim.time) <= sim.time - Number(params.get('after') ?? 0.2)) frozen = true;
    }
    if (freeze === 'ring' && d.act === 'charge' && d.spell === 'ring' && d.actT > 0.8) frozen = true;
    if (d.act === 'charge' && d.spell === 'cage' && ((freeze === 'cagewarn' && d.actT > 0.9) || (freeze === 'cage' && d.actT > SORCERER.charge + 1.4))) frozen = true;
    if (freeze === 'fan' && d.act === 'cast' && d.actT > 0.3) frozen = true;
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
        // (a warp is a jump: he is never drawn on the way between its two ends)
        if (p && !frozen && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < 2) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
        return v;
      });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const him = views.find((v) => v.ninjaClass === 'sorcerer');
    if (params.get('view') === 'side' && him) {
      const mid = { x: (him.pos.x + player.pos.x) / 2, z: (him.pos.z + player.pos.z) / 2 };
      const y = sim.physics.terrainHeight(mid.x, mid.z);
      stage.camera.position.set(mid.x + 15 * Math.cos(YAW), y + 5, mid.z - 15 * Math.sin(YAW));
      stage.camera.lookAt(mid.x, y + 4, mid.z);
    }
    const k = trauma * trauma * 0.35;
    const vs = vfx.shakeOffset();
    if (!frozen) stage.camera.position.add(new THREE.Vector3((Math.random() * 2 - 1) * k + vs.x, (Math.random() * 2 - 1) * k + vs.y, (Math.random() * 2 - 1) * k + vs.z));
    const t = sim.time;
    const dt = frozen ? 0 : frameDt;
    const ps = sim.projectiles.map((p) => p.view());
    chars.sync(inkHim ? views : views.filter((v) => v !== him), dt, t);
    chars.syncProjectiles(ps, dt, t);
    if (him && !inkHim) standIn.show(him);
    else standIn.root.visible = false;
    vfx.update(dt, views, t, ps, fireField(sim.physics).views());
    const hv = buildHudView(sim.actors, player, false);
    hud.update(frameDt, hv);
    trace.frames++;
    trace.hudHp = hv.hp;
    trace.eye = stage.camera.position.toArray();
    world?.update(stage.camera, t, dt, views);
    if (post) post.render(stage.renderer, stage.scene, stage.camera, t);
    else stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx);
  },
});
// (?trace=1: the page's own numbers, for the film script)
const trace = { frames: 0, hudHp: -1, eye: [0, 0, 0] };
if (params.get('trace') === '1') {
  (window as unknown as { sorc: unknown }).sorc = () => ({ t: sim.time, frozen, ...trace, at: player.pos, hp: player.view().hp, anim: player.view().anim, cam: cam.position, him: enemies.map((e) => ({ at: e.pos, alive: e.alive() })) });
  const seen: Record<string, number> = {};
  sim.events.onAny((n, e) => (seen[n] = (seen[n] ?? 0) + 1) <= 4 && console.log('TRACE', sim.time.toFixed(2), n, JSON.stringify(e).slice(0, 160)));
}
loop.start();
