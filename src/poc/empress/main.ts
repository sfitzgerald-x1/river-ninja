// POC page: THE DRAGON EMPRESS (boss 2; plan §11.4) on the real game stack — real player (createPlayer) + real combat
// kit, ink characters / VFX / HUD — in her Crimson Court: a 34 × 30 m court, six crimson pillars (2.5–4.5 m), a 3 m-wide
// ankle-deep water channel across it (fire never lights there: your refuge), and her two heavy samurai.
// Scenes (T cycles): 0 the Empress with her two heavies · 1 the Empress alone.
// URL options (screenshots): ?scene=0|1 · ?engage=1 engage at load · ?force=fan|line|ring her only pattern ·
// ?freeze=charge|guard|band|bandfire|edge|line|recast|ring|fan freeze the sim at that moment · ?chars=grey · ?debug=0 · ?view=side|high.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { lerp } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createDragonEmpress, EmpressActor, empressCourt, type Pattern } from '../../mechanics/empress';
import { createHeavy } from '../../mechanics/heavy';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies, type EnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { EMPRESS } from '../../mechanics/shared/tuning';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

const params = new URLSearchParams(location.search);
const stage = createStage();
const level = empressCourt({ heavies: true });
const PI = Math.PI;

const sim = new Sim(level);
const kit = createCombatKit();
const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
sim.add(player);
const enemies = spawnEnemies(level, { ninja: byClass({ blade: createNinja, heavy: createHeavy }), shogun: createDragonEmpress }, { shuriken: kit.shuriken }, (a) => sim.add(a));
const empress = enemies.find((e): e is EmpressActor => e instanceof EmpressActor)!;
const heavies: EnemyActor[] = enemies.filter((e) => e !== empress);
const force = params.get('force') as Pattern | null;
if (force) empress.force = force;
// ?phase=2 (screenshots): start her below half health — a levitation casts two patterns back to back
if (params.get('phase') === '2') empress.health.damage(empress.health.max / 2 + 1);
const fire = fireField(sim.physics);

let scene = params.get('scene') === '1' ? 1 : 0;
const SCENES = ['1 · the Empress with her two heavy samurai', '2 · the Empress alone'];
function applyScene(): void {
  // scene 1: the heavies leave the court (removed from the sim); scene 0: they are back at their posts
  sim.actors = sim.actors.filter((a) => !heavies.includes(a as EnemyActor));
  if (scene === 0) for (const h of heavies) sim.actors.push(h);
  // ?near=1 (screenshots): start beside her guards instead of at the gate
  player.respawn(params.get('near') === '1' ? { x: 0, y: 0, z: 3.6 } : level.spawns.player, sim.context(emptyInput(), FIXED_DT));
  cam.snap(player.pos, 0);
}

const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
cam.snap(player.pos, 0);
applyScene();

new GreyboxWorld().init(level, stage.scene, stage.renderer);
const greyChars = new GreyboxCharacters();
greyChars.init(stage.scene);
const inkChars = new InkCharacterRenderer();
inkChars.init(stage.scene);
let inkMode = params.get('chars') !== 'grey';
const vfx = new InkVfx();
vfx.attach(sim.events);
vfx.init(stage.scene, stage.camera);
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
hud.attach(sim.events);

let debug = params.get('debug') !== '0';
let ghost = false;
const freeze = params.get('freeze');
let frozen = false;
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyB') inkMode = !inkMode;
  else if (e.code === 'KeyG') {
    ghost = !ghost;
    sim.player = ghost ? null : player;
  } else if (e.code === 'KeyT') {
    scene = (scene + 1) % SCENES.length;
    applyScene();
  } else if (e.code === 'KeyV') engage();
  else if (e.code === 'KeyZ') frozen = !frozen;
  else if (e.code === 'Digit1') empress.force = 'fan';
  else if (e.code === 'Digit2') empress.force = 'line';
  else if (e.code === 'Digit3') empress.force = 'ring';
  else if (e.code === 'Digit4') empress.force = null;
});
let engagePending = params.get('engage') === '1';
function engage(): void {
  empress.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'hit');
}

let slowT = 0;
let slowScale = 1;
let trauma = 0;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});
sim.events.on('shake', (e: GameEvents['shake']) => (trauma = Math.min(1, trauma + e.trauma)));

// ------------------------------------------------------------------ the line / ring tells (drawn here until VFX has an event for them) + F1 debug
const lineMat = (c: number) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.95, depthTest: false });
const pool: THREE.Line[] = [];
let used = 0;
function line(points: Vec3[], color: number): void {
  let l = pool[used];
  if (!l) {
    l = new THREE.Line(new THREE.BufferGeometry(), lineMat(color));
    l.frustumCulled = false;
    l.renderOrder = 10;
    stage.scene.add(l);
    pool.push(l);
  }
  used++;
  l.geometry.dispose();
  l.geometry = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
  (l.material as THREE.LineBasicMaterial).color.setHex(color);
  l.visible = true;
}
function ring(c: Vec3, r: number, color: number, y = 0.08): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * PI * 2;
    pts.push({ x: c.x + Math.sin(a) * r, y: c.y + y, z: c.z + Math.cos(a) * r });
  }
  line(pts, color);
}
function updateLines(): void {
  used = 0;
  for (const e of empress.effects) {
    if (e.kind === 'line') {
      // the 0.5 s ground tell: a double stroke along the whole wall-to-be
      const dx = e.b.x - e.a.x;
      const dz = e.b.z - e.a.z;
      const l = Math.hypot(dx, dz) || 1;
      const nx = (-dz / l) * EMPRESS.line.halfWidth;
      const nz = (dx / l) * EMPRESS.line.halfWidth;
      line([{ x: e.a.x + nx, y: e.a.y + 0.08, z: e.a.z + nz }, { x: e.b.x + nx, y: e.b.y + 0.08, z: e.b.z + nz }], 0xe0602b);
      line([{ x: e.a.x - nx, y: e.a.y + 0.08, z: e.a.z - nz }, { x: e.b.x - nx, y: e.b.y + 0.08, z: e.b.z - nz }], 0xe0602b);
    } else {
      const r = empress.ringRadius(e, sim.time);
      ring(e.centre, r + EMPRESS.ring.thickness / 2, 0xd0301a);
      ring(e.centre, Math.max(0, r - EMPRESS.ring.thickness / 2), 0xe0602b);
    }
  }
  if (debug) {
    // the always-a-path grid: burning cells (red) and the cells reached from the player (green), sparse
    const g = empress.debug().grid;
    if (g) {
      for (let r = 0; r < g.rows; r += 1)
        for (let c = 0; c < g.cols; c += 1) {
          const v = g.cells[r * g.cols + c];
          if (v !== 1 && !(v === 3 && (r + c) % 3 === 0)) continue;
          const x = g.x0 + (c + 0.5) * g.size;
          const z = g.z0 + (r + 0.5) * g.size;
          line([{ x: x - 0.15, y: 0.06, z }, { x: x + 0.15, y: 0.06, z }], v === 1 ? 0xb02010 : 0x2f6b2f);
        }
    }
  }
  for (let i = used; i < pool.length; i++) pool[i].visible = false;
}

function drawOverlay(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'center';
  for (const a of [empress, ...heavies]) {
    if (!a.alive() || !sim.actors.includes(a)) continue;
    const v = a.view();
    const head = stage.project({ x: v.pos.x, y: v.pos.y + (v.height ?? 1.8) + 0.35, z: v.pos.z });
    if (!head.visible) continue;
    if (v.telegraph) {
      ctx.strokeStyle = v.telegraph === 'fire' ? 'rgba(224,96,43,0.95)' : 'rgba(160,20,20,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(head.x, head.y + 14, 10 + 8 * v.animProgress, 0, PI * 2 * Math.max(0.05, v.animProgress));
      ctx.stroke();
    }
    if (!debug || a !== empress) continue;
    const d = empress.debug();
    ctx.font = '11px monospace';
    ctx.fillStyle = '#151515';
    ctx.fillText(`${d.act}${d.cast.length ? ` · next ${d.cast.join('+')}` : ''}${d.shurikenHits ? ` · ${d.shurikenHits}/${EMPRESS.levitate.breakShurikens} shuriken` : ''} · poise ${d.poise.toFixed(0)}`, head.x, head.y + 4);
  }
  if (!debug) return;
  const d = empress.debug();
  ctx.textAlign = 'left';
  ctx.font = '14px serif';
  const y0 = stage.height - 96;
  ctx.fillStyle = 'rgba(242,238,228,0.88)';
  ctx.fillRect(10, y0, 620, 86);
  ctx.fillStyle = '#151515';
  ctx.fillText(`Scene ${SCENES[scene]} (T next · V engage)${ghost ? ' · GHOST' : ''}${frozen ? ' · FROZEN (Z)' : ''} · phase ${d.phase}`, 20, y0 + 20);
  ctx.fillText(`Cast: ${d.lastChoice ? `${d.lastChoice.wanted} → ${d.lastChoice.chosen ?? 'held'} (${d.lastChoice.reason})` : '—'}${empress.force ? ` · forced ${empress.force} (1 fan · 2 line · 3 ring · 4 mix)` : ' · 1 fan · 2 line · 3 ring · 4 mix'}`, 20, y0 + 40);
  ctx.fillText(`Burning: ${(d.coverage * 100).toFixed(0)} % of the court (cap ${EMPRESS.maxBurnFrac * 100} %) · path grid: red burning, green reached from you`, 20, y0 + 60);
  const now = sim.time;
  ctx.fillText(`Squad reservations (her landings): ${d.reservations.filter((t) => t > now).map((t) => `in ${(t - now).toFixed(2)} s`).join(' · ') || 'none'} · ${inkMode ? 'ink' : 'greybox'} (B)`, 20, y0 + 80);
}

pocOverlay('The Dragon Empress', [
  'Real player + real combat in her Crimson Court. Click the view to capture the mouse; Esc releases it.',
  'W A S D move · Space jump · Shift tap: dodge roll (i-frames) / hold Shift: sprint · C / Ctrl: sneak',
  'Left click: sword (hold: charge spin) — assassinate when prompted · E: shuriken · Q: lock-on · X / R / F: abilities when unlocked',
  'She LEVITATES to charge fire (orange ring): 3 shurikens in one levitation, a drop attack from a pillar or a fire burst break it — she drops, stunned.',
  'FAN: five bolts (roll sideways, or cut one) · LINE: a 0.5 s ground tell, then a wall of fire — step off it · RING: closes on you — roll out through the thin flame.',
  'Burning ground costs a pip a second after 0.35 s · fire never burns in the water channel · after every cast she lands and recovers 1.2 s: punish then.',
  'T: with / without her two heavies · V engage · 1 fan / 2 line / 3 ring / 4 mixed · G ghost · Z freeze · B ink / greybox · F1 debug (cast choice, coverage, path grid, reservations)',
]);

// ------------------------------------------------------------------ loop
const prevPos = new Map<number, Vec3>();
let lastIgnite = -1;
const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    if (engagePending) {
      engage();
      engagePending = false;
    }
    // ?engage=1: keep her engaged through the opening respawn (a respawn resets her encounter by design)
    if (params.get('engage') === '1' && sim.time < 10 && !empress.debug().engaged && empress.debug().act === 'dormant') engage();
    if (frozen) return;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    sim.step(i, FIXED_DT * scale);
    const d = empress.debug();
    if (freeze === 'charge' && d.act === 'charge' && d.actT > 0.6) frozen = true;
    // a guard holding off in its 5–6.5 m band while she casts (escort footwork)
    if (freeze === 'band' && (d.act === 'charge' || d.act === 'cast') && heavies.some((h) => h.alive() && sim.actors.includes(h) && Math.hypot(h.pos.x - player.pos.x, h.pos.z - player.pos.z) >= 4.8 && Math.hypot(h.pos.x - player.pos.x, h.pos.z - player.pos.z) <= 6.7 && h.view().anim !== 'windup')) frozen = true;
    // ?ignite=1 (screenshots): a patch of her fire lit under the player every 3 s (the edge case without waiting for a cast)
    if (params.get('ignite') === '1' && empress.debug().engaged && Math.floor(sim.time / 3) !== lastIgnite && !fire.burns(sim.context(emptyInput(), FIXED_DT), player.pos, 'player')) {
      lastIgnite = Math.floor(sim.time / 3);
      fire.ignite(sim.context(emptyInput(), FIXED_DT), { ownerId: empress.id, faction: 'enemy', pos: { ...player.pos }, radius: 1.6, duration: 4, hitKind: 'enemyFire' });
    }
    // the player inside burning ground, a guard waiting at its edge
    if (freeze === 'edge' && fire.burns(sim.context(emptyInput(), FIXED_DT), player.pos, 'player')) {
      // a guard holding within 7 m of the burning ground's edge (outside it) while the player stands inside
      const zones = fire.views().filter((z) => z.faction === 'enemy');
      const edgeDist = (q: Vec3) => Math.min(...zones.map((z) => Math.hypot(q.x - z.pos.x, q.z - z.pos.z) - z.radius));
      if (heavies.some((h) => h.alive() && sim.actors.includes(h) && edgeDist(h.pos) > 0 && edgeDist(h.pos) <= 7)) frozen = true;
    }
    // levitating with a guard mid-strike (R2 still allows one before her release − 0.6 s)
    if (freeze === 'guard' && (d.act === 'rise' || d.act === 'charge') && heavies.some((h) => h.alive() && sim.actors.includes(h) && (h.view().anim === 'attack' || (h.view().anim === 'windup' && h.view().animProgress > 0.6)))) frozen = true;
    if (freeze === 'line' && empress.effects.some((e) => e.kind === 'line')) frozen = true;
    // phase two: the second charge (its tell) while the first line's ground tell is still live
    if (freeze === 'recast' && d.act === 'charge' && (empress as unknown as { recast: boolean }).recast && d.actT > 0.08 && empress.effects.some((e) => e.kind === 'line' && !e.lit)) frozen = true;
    // a guard holding off in its band while her bolts are in the air
    if (freeze === 'bandfire' && empress.boltIds().length > 0 && heavies.some((h) => h.alive() && sim.actors.includes(h) && Math.hypot(h.pos.x - player.pos.x, h.pos.z - player.pos.z) >= 4.5 && h.view().anim !== 'windup' && h.view().anim !== 'attack')) frozen = true;
    if (freeze === 'ring' && empress.effects.some((e) => e.kind === 'ring' && empress.ringRadius(e, sim.time) < 5)) frozen = true;
    if (freeze === 'fan' && empress.boltIds().length > 0 && d.act === 'cast' && d.actT > 0.2) frozen = true;
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(v.id);
      if (p && !frozen) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
      return v;
    });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    const view = params.get('view');
    if (view === 'side' || view === 'high') {
      const c = { x: (empress.pos.x + player.pos.x) / 2, y: 0, z: (empress.pos.z + player.pos.z) / 2 };
      if (view === 'side') stage.camera.position.set(c.x + 15, 7, c.z - 2);
      else stage.camera.position.set(c.x + 2, 22, c.z - 14);
      stage.camera.lookAt(c.x, 1.2, c.z);
    }
    const s = trauma * trauma * 0.35;
    const vs = vfx.shakeOffset();
    if (!frozen && (s > 0 || vs.x || vs.y || vs.z)) stage.camera.position.add(new THREE.Vector3((Math.random() * 2 - 1) * s + vs.x, (Math.random() * 2 - 1) * s + vs.y, (Math.random() * 2 - 1) * s + vs.z));
    const t = sim.time;
    const ps = sim.projectiles.map((p) => p.view());
    if (inkMode) {
      greyChars.sync([]);
      greyChars.syncProjectiles([]);
      inkChars.sync(views, frozen ? 0 : frameDt, t);
      inkChars.syncProjectiles(ps, frozen ? 0 : frameDt, t);
    } else {
      inkChars.sync([], frameDt, t);
      inkChars.syncProjectiles([], frameDt, t);
      greyChars.sync(views);
      greyChars.syncProjectiles(ps);
    }
    vfx.update(frozen ? 0 : frameDt, views, t, ps, fire.views());
    hud.update(frameDt, buildHudView(sim.actors, sim.player ?? player, false));
    updateLines();
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx);
  },
});
loop.start();
