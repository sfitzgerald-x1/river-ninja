// POC page: the ARCHER ninja class (plan §9.2) on the real game stack — real player (createPlayer) + real combat kit
// (swipes cut arrows, dodge rolls, shurikens, assassinations), ink characters / VFX / HUD over the greybox test range.
// Scenes (T cycles): 0 one archer at 20 m in the open · 1 an archer on a 6 m rock perch covering the climbable cliff ·
// 2 an archer on the hill + two blades · 3 two archers on the fort wall.
// URL options (screenshots): ?scene=0..3 · ?alert=1 alert every enemy at load · ?freeze=draw|release freeze the sim
// mid-draw / with an arrow in flight · ?chars=grey greybox characters · ?debug=0 hide the F1 layer · ?view=side side camera ·
// ?view=archer a camera ≈ 6 m from the scene's archer, over its shoulder.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, EnemySpawn, GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { box3, lerp } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { ArcherActor, createArcher, flightPath, solveShot } from '../../mechanics/archer';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja, NinjaActor } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { ARCHER } from '../../mechanics/shared/tuning';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';

const params = new URLSearchParams(location.search);
const stage = createStage();
const level = makeTestLevel();
// a 6 m rock perch in front of the 12 m climbable cliff (face at z 80): its archer covers the climb
level.solids.push({ id: 9001, box: box3(16, 0, 62, 22, 6, 68), material: 'rock', tag: 'rock', climbable: true });
const PI = Math.PI;
const A = (id: number, pos: Vec3, yaw: number, groupId: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos, yaw, groupId, class: 'archer', ...extra });
const B = (id: number, pos: Vec3, yaw: number, groupId: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos, yaw, groupId, ...extra });
level.spawns.enemies = [
  // scene 0: one archer, open meadow (west)
  A(500, { x: -34, y: 0, z: 26 }, PI, 20),
  // scene 1: the perch archer, facing the cliff foot
  A(510, { x: 19, y: 6, z: 67.4 }, 0, 21),
  // scene 2: archer on the hill (≈ 6 m) + two blades below it
  A(520, { x: 35, y: 6, z: 21 }, -PI / 2, 22),
  B(521, { x: 22, y: 0, z: 14 }, -PI / 2, 22),
  B(522, { x: 23, y: 0, z: 19 }, -PI / 2, 22),
  // scene 3: two archers on the fort's south wall walk (y 8)
  A(530, { x: -10, y: 8, z: 150.75 }, PI, 23),
  A(531, { x: 10, y: 8, z: 150.75 }, PI, 23),
];

const SCENES: { name: string; pos: Vec3; yaw: number; group: number }[] = [
  { name: '1 · one archer at 20 m in the open', pos: { x: -34, y: 0, z: 6 }, yaw: 0, group: 20 },
  { name: '2 · archer on a 6 m perch covering the climbable cliff', pos: { x: 8, y: 0, z: 76 }, yaw: 0.9, group: 21 },
  { name: '3 · archer on the hill + two blades', pos: { x: 6, y: 0, z: 10 }, yaw: PI / 2, group: 22 },
  { name: '4 · two archers on the fort wall', pos: { x: 0, y: 0, z: 128 }, yaw: 0, group: 23 },
];

const sim = new Sim(level);
const kit = createCombatKit();
let scene = Math.min(SCENES.length - 1, Math.max(0, Math.trunc(Number(params.get('scene') ?? 0)) || 0));
const player = createPlayer({ spawn: SCENES[scene].pos, yaw: SCENES[scene].yaw, combat: kit.combat });
sim.add(player);
spawnEnemies(level, { ninja: byClass({ blade: createNinja, archer: createArcher }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
const archers = sim.actors.filter((a): a is ArcherActor => a instanceof ArcherActor);
const blades = sim.actors.filter((a): a is NinjaActor => a instanceof NinjaActor);

const cam = new ThirdPersonCamera();
const input = new Input(stage.canvas);
input.camera = cam;
cam.snap(player.pos, SCENES[scene].yaw);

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
const freeze = params.get('freeze'); // 'draw' | 'release'
let frozen = false;
const applyGhost = () => (sim.player = ghost ? null : player);
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyB') inkMode = !inkMode;
  else if (e.code === 'KeyG') {
    ghost = !ghost;
    applyGhost();
  } else if (e.code === 'KeyT') {
    scene = (scene + 1) % SCENES.length;
    const s = SCENES[scene];
    player.respawn(s.pos, sim.context(emptyInput(), FIXED_DT));
    cam.snap(player.pos, s.yaw);
  } else if (e.code === 'KeyV') alertScene();
  else if (e.code === 'KeyZ') frozen = !frozen;
});
let alertPending = params.get('alert') === '1';
function alertScene(): void {
  const c = sim.context(emptyInput(), FIXED_DT);
  const g = SCENES[scene].group;
  for (const a of [...archers, ...blades]) if (a.groupId === g && a.alive()) a.notice(c, { ...player.pos }, 'group');
}

// feel: hit-stop + shake
let slowT = 0;
let slowScale = 1;
let trauma = 0;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});
sim.events.on('shake', (e: GameEvents['shake']) => (trauma = Math.min(1, trauma + e.trauma)));

// ------------------------------------------------------------------ debug: aim lines + range rings (3D lines)
const lineMat = (c: number) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthTest: false });
const pool: THREE.Line[] = [];
let used = 0;
function line(points: Vec3[], color: number, loop = false): void {
  let l = pool[used];
  if (!l) {
    l = loop ? new THREE.LineLoop(new THREE.BufferGeometry(), lineMat(color)) : new THREE.Line(new THREE.BufferGeometry(), lineMat(color));
    l.frustumCulled = false;
    l.renderOrder = 10;
    stage.scene.add(l);
    pool.push(l);
  }
  used++;
  // a fresh geometry each time: a pooled line reused with fewer points must not keep stale vertices (a stray segment)
  l.geometry.dispose();
  l.geometry = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
  (l.material as THREE.LineBasicMaterial).color.setHex(color);
  l.visible = true;
}
function ring(c: Vec3, r: number, color: number): void {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * PI * 2;
    const x = c.x + Math.sin(a) * r;
    const z = c.z + Math.cos(a) * r;
    pts.push({ x, y: sim.physics.groundHeight(x, z, c.y + 3).y + 0.08, z });
  }
  line(pts, color);
}
function updateDebug(): void {
  used = 0;
  if (debug) {
    for (const a of archers) {
      if (!a.alive()) continue;
      const d = a.debug();
      if (d.shot === 'draw' && d.bow && d.aimAt) {
        // the aim: white while tracking, red once locked; the locked flight path in red
        if (d.locked) {
          const s = solveShot(d.bow, d.aimAt);
          line(flightPath(d.bow, s.vel, s.flight), 0xd01818);
        } else line([d.bow, d.aimAt], 0xffffff);
      }
      if (d.awareness === 'alert' && d.perceived && a.groupId === SCENES[scene].group) {
        ring(d.perceived, ARCHER.preferMin, 0x3a7a3a);
        ring(d.perceived, ARCHER.preferMax, 0x3a7a3a);
        ring(d.perceived, ARCHER.retreatWithin, 0xc08a10);
      }
      if (d.retreatTo && d.role === 'retreat') line([{ ...a.pos, y: a.pos.y + 0.1 }, { ...d.retreatTo, y: d.retreatTo.y + 0.1 }], 0xc08a10);
      if (d.goal && d.role === 'reposition') line([{ ...a.pos, y: a.pos.y + 0.1 }, { ...d.goal, y: d.goal.y + 0.1 }], 0x2a4ab0);
    }
  }
  for (let i = used; i < pool.length; i++) pool[i].visible = false;
}

const AW: Record<string, string> = { unaware: '#2f6b2f', suspicious: '#c08a10', alert: '#c21d1d', searching: '#d0701a' };
function drawOverlay(ctx: CanvasRenderingContext2D): void {
  ctx.textAlign = 'center';
  for (const a of [...archers, ...blades]) {
    if (!a.alive()) continue;
    const v = a.view();
    const head = stage.project({ x: v.pos.x, y: v.pos.y + 2.15, z: v.pos.z });
    if (!head.visible || Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z) > 50) continue;
    const mark = v.awareness === 'alert' ? '!' : v.awareness === 'suspicious' ? '?' : v.awareness === 'searching' ? '?!' : '';
    if (mark) {
      ctx.font = 'bold 22px serif';
      ctx.fillStyle = AW[v.awareness];
      ctx.fillText(mark, head.x, head.y - 16);
    }
    if (v.telegraph === 'shoot' || v.anim === 'windup') {
      ctx.strokeStyle = v.telegraph === 'shoot' ? 'rgba(210,20,20,0.9)' : 'rgba(120,20,20,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(head.x, head.y + 14, 10 + 8 * v.animProgress, 0, PI * 2 * v.animProgress);
      ctx.stroke();
    }
    if (!debug || !(a instanceof ArcherActor)) continue;
    const d = a.debug();
    ctx.font = '11px monospace';
    ctx.fillStyle = '#151515';
    ctx.fillText(`${d.awareness} · ${d.shot !== 'none' ? d.shot : d.role}${d.perched ? ' (perch)' : ''}${d.cooldown > 0 ? ` · cd ${d.cooldown.toFixed(1)}` : ''}`, head.x, head.y + 4);
    if (d.predicted) {
      const q = stage.project(d.predicted);
      if (q.visible) {
        ctx.strokeStyle = '#d01818';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 9, 0, PI * 2);
        ctx.moveTo(q.x - 13, q.y);
        ctx.lineTo(q.x + 13, q.y);
        ctx.moveTo(q.x, q.y - 13);
        ctx.lineTo(q.x, q.y + 13);
        ctx.stroke();
      }
    }
  }
  if (!debug) return;
  // shot-spacing reservations of the current scene's squad
  const a0 = archers.find((a) => a.groupId === SCENES[scene].group);
  const res = a0 ? a0.debug().reservations : [];
  ctx.textAlign = 'left';
  ctx.font = '14px serif';
  const y0 = stage.height - 76;
  ctx.fillStyle = 'rgba(242,238,228,0.85)';
  ctx.fillRect(10, y0, 520, 66);
  ctx.fillStyle = '#151515';
  ctx.fillText(`Scene ${SCENES[scene].name} (T next · V alert scene)${ghost ? ' · GHOST' : ''}${frozen ? ' · FROZEN (Z)' : ''}`, 20, y0 + 20);
  const now = sim.time;
  const r = res.filter(([, t]) => t > now - 0.5).map(([id, t]) => `#${id} lands ${t - now >= 0 ? 'in ' : ''}${(t - now).toFixed(2)} s`);
  ctx.fillText(`Shot spacing (≥ ${ARCHER.shotSpacing} s): ${r.length ? r.join(' · ') : 'no arrows reserved'}`, 20, y0 + 40);
  ctx.fillText(`Aim: white = tracking, red = locked (${ARCHER.aimLock} s before release) · rings ${ARCHER.preferMin} / ${ARCHER.preferMax} m band, ${ARCHER.retreatWithin} m retreat · ${inkMode ? 'ink' : 'greybox'} (B)`, 20, y0 + 60);
}

pocOverlay('Archer Ninja', [
  'Real player + real combat on the greybox range. Click the view to capture the mouse; Esc releases it.',
  'W A S D move · Space jump · Shift tap: dodge roll (i-frames) / hold Shift or X: sprint · Ctrl hold / C toggle: sneak',
  'Left click or F: sword — a swipe CUTS an arrow out of the air (time it on the arrow) · R or right click: shuriken · E: assassinate · Q: lock-on',
  'The archer draws for 0.9 s (red ring + "shoot" telegraph), its aim freezes 0.25 s before release: sidestep, sprint-carve or roll then. Standing still is hit.',
  'Close to 7 m and it breaks off (slower than your run — catch it); on a perch ≥ 2 m above you it holds until you climb up. Cornered: a telegraphed dagger jab.',
  'T next scene: 20 m in the open → 6 m perch over the cliff → hill archer + 2 blades → two archers on the fort wall · V alert the scene · G ghost',
  'F1 debug: aim line (white tracking / red locked flight path), predicted impact (red cross), band rings, retreat (orange) / reposition (blue) targets, shot-spacing reservations · Z freeze · B ink / greybox',
]);

// ------------------------------------------------------------------ loop
const prevPos = new Map<number, Vec3>();
let releasedAt = -1;
sim.events.on('throw', (e: GameEvents['throw']) => {
  if (e.kind === 'arrow' && releasedAt < 0) releasedAt = sim.time;
});
const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (i.pressed.debug) debug = !debug;
    if (alertPending) {
      alertScene();
      alertPending = false;
    }
    if (frozen) return;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    sim.step(i, FIXED_DT * scale);
    // ?freeze=draw: hold the scene ~60 % into the first draw; ?freeze=release: 0.2 s after the first arrow left
    if (freeze === 'draw' && archers.some((a) => { const v = a.view(); return v.anim === 'bowDraw' && v.animProgress > 0.6 && a.debug().locked === false; })) frozen = true;
    if (freeze === 'release' && releasedAt >= 0 && sim.time - releasedAt >= 0.2) frozen = true;
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views: CharacterView[] = sim.actors
      .filter((a) => !((a instanceof ArcherActor || a instanceof NinjaActor) && a.corpseExpired()))
      .map((a) => {
        const v = a.view();
        const p = prevPos.get(v.id);
        if (p && !frozen) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
        return v;
      });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    if (params.get('view') === 'archer') {
      // over the archer's shoulder, ≈ 6 m from it: the bow pose reads (screenshots)
      const a = archers.find((x) => x.groupId === SCENES[scene].group);
      if (a) {
        const f = { x: Math.sin(a.yaw), z: Math.cos(a.yaw) };
        stage.camera.position.set(a.pos.x - f.x * 3.5 - f.z * 4.5, a.pos.y + 2.6, a.pos.z - f.z * 3.5 + f.x * 4.5);
        stage.camera.lookAt(a.pos.x + f.x * 1.5, a.pos.y + 1.3, a.pos.z + f.z * 1.5);
      }
    } else if (params.get('view') === 'side') {
      const a = archers.find((x) => x.groupId === SCENES[scene].group);
      if (a) {
        stage.camera.position.set((a.pos.x + player.pos.x) / 2 + 14, Math.max(a.pos.y, player.pos.y) + 5, (a.pos.z + player.pos.z) / 2);
        stage.camera.lookAt((a.pos.x + player.pos.x) / 2, (a.pos.y + player.pos.y) / 2 + 1, (a.pos.z + player.pos.z) / 2);
      }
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
    vfx.update(frozen ? 0 : frameDt, views, t, ps);
    hud.update(frameDt, buildHudView(sim.actors, sim.player ?? player, false));
    updateDebug();
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx);
  },
});
loop.start();
