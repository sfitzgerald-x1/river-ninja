// POC page: Enemy Ninjas & Stealth (3D) on the REAL game stack: the real player (createPlayer) with the real combat kit
// (createCombatKit: swipes, spin, lock-on, shurikens, sneak / plunge assassinations), ink characters (InkCharacterRenderer),
// ink VFX (InkVfx) and the ink HUD (InkHud) over the greybox test range; the level's ninja groups + a 4-ninja squad near the
// spawn + a pair at the cliff foot + a squad by the fort wall. ?level=ascent: the game's level (buildAscent, seed 1) with
// its own squads. F1 debug layer (cones, noise ring, labels, slots, tokens, PURSUIT routes with their link kinds).
// URL options (screenshots): ?level=ascent · ?spot=0..n start at a teleport spot · ?alert=<groupId> alert a group at load ·
// ?view=high raise the camera · ?view=cliff side camera on the cliff face ·
// ?view=wall camera on the fort wall-walk · ?ghost=1 ghost mode · ?sneak=1 hold sneak · ?chars=grey greybox.
// ?mode=garden: the garden battle; &act=2 begins with the Berserker and his cinematic entrance (game/bossEntrance.ts), on the
// first step or, with &entrance=1, by itself. window.__rnEntrance() tells capture scripts how far it is.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { Battle, CharacterView, EnemySpawn, GameEvents, HudView, Level, ProjectileLike } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { terrainFromFn } from '../../core/terrain';
import { BossEntrance, ENTRANCE_GRACE_S, type BossEntranceSpec } from '../../game/bossEntrance';
import { createCombatKit } from '../../mechanics/combat';
import { createBerserker } from '../../mechanics/berserker';
import { createPlayer } from '../../mechanics/player';
import { buildHudView } from '../../mechanics/shared/enemy';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import { box3, clamp, forwardFromYaw, hash01, lerp, smoothstep, type Vec3 } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { buildAscent } from '../../world';
import { createStage } from '../../core/three';
import { createNinja, isNinja, NinjaActor, prepareNav, squadFor, squadsOf } from '../../mechanics/enemies';
import { Battles } from '../../mechanics/enemies/battle';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import { parseSpot, renderableViews } from './views';

const params = new URLSearchParams(location.search);
const stage = createStage();
const gardenMode = params.get('mode') === 'garden';
const gardenAct = Number(params.get('act') ?? '1');
const ascent = !gardenMode && params.get('level') === 'ascent';
const GARDEN_GROUP = 92;
const GARDEN_W1 = [9210, 9211, 9212, 9213, 9214, 9215];
const GARDEN_W2 = [9220, 9221, 9222, 9223, 9224, 9225];
const GARDEN_K2 = 9202;
const GARDEN_K3 = 9203;
const GARDEN_WALL_H = 11;
function makeGardenLevel(): Level {
  const battle: Battle = {
    groupId: GARDEN_GROUP,
    gap: 0.4,
    ground: [box3(-22, 0, -18, 22, 0, 22)],
    keeps: true,
    acts: gardenAct >= 2 ? [{ keeper: GARDEN_K2 }, { keeper: GARDEN_K3 }] : [{}, { keeper: GARDEN_K2 }, { keeper: GARDEN_K3 }],
    waves: gardenAct >= 2 ? [{ ids: GARDEN_W2 }] : [{ ids: GARDEN_W1 }, { ids: GARDEN_W2 }],
  };
  return {
    name: 'Garden Battle POC',
    bounds: box3(-45, -5, -45, 45, 35, 45),
    terrain: terrainFromFn(-45, -45, 2, 46, 46, () => 0), // (2 m cells over all of the bounds)
    solids: [{ id: 1, box: box3(-20, 0, 20, 20, GARDEN_WALL_H, 21.5), material: 'stone' }],
    zones: [],
    rivers: [],
    decor: [],
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
    battles: [battle],
    spawns: {
      player: { x: 0, y: 0, z: -2 },
      playerYaw: 0,
      enemies: [
        { id: GARDEN_K2, kind: 'ninja', class: 'berserker', pos: { x: -10, y: 0, z: 14 }, yaw: Math.PI, groupId: GARDEN_GROUP },
        { id: GARDEN_K3, kind: 'ninja', pos: { x: 10, y: 0, z: 14 }, yaw: Math.PI, groupId: GARDEN_GROUP },
      ],
    },
  };
}
const level = gardenMode ? makeGardenLevel() : ascent ? buildAscent(1) : makeTestLevel();
// extra 4-ninja squad near the spawn (group 10): two guards with their backs to the start, a patroller, a sentry
const extra: EnemySpawn[] = ascent || gardenMode ? [] : [
  { id: 960, kind: 'ninja', pos: { x: -12, y: 0, z: 12 }, yaw: 0, groupId: 10 },
  { id: 961, kind: 'ninja', pos: { x: -15.5, y: 0, z: 13 }, yaw: 0.5, groupId: 10 },
  { id: 962, kind: 'ninja', pos: { x: -18, y: 0, z: 17 }, yaw: Math.PI / 2, groupId: 10, patrol: [{ x: -18, y: 0, z: 17 }, { x: -10, y: 0, z: 17 }] },
  { id: 963, kind: 'ninja', pos: { x: -13, y: 0, z: 19 }, yaw: -Math.PI / 2, groupId: 10 },
];
if (!ascent && !gardenMode) {
  // a pair at the foot of the 12 m cliff (group 11): climb up after a player on the plateau
  extra.push(
    { id: 970, kind: 'ninja', pos: { x: 10, y: 0, z: 73 }, yaw: 0, groupId: 11 },
    { id: 971, kind: 'ninja', pos: { x: 15, y: 0, z: 72 }, yaw: 0, groupId: 11 },
  );
  // a squad outside the fort's south wall (group 12): chases a player onto the wall-walk (?spot=6&alert=12)
  for (const [i, x] of [6, 9, 13, 16].entries()) extra.push({ id: 980 + i, kind: 'ninja', pos: { x, y: 0, z: 140 }, yaw: 0, groupId: 12 });
}
level.spawns.enemies.push(...extra);

/** The ascent's teleport spots: its start, then beside each of its first squads (derived: the level is rebuilt often). */
function ascentSpots(): { name: string; pos: Vec3; yaw: number }[] {
  const out: { name: string; pos: Vec3; yaw: number }[] = [{ name: 'Ascent start', pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw }];
  const seen = new Set<number>();
  for (const e of level.spawns.enemies as EnemySpawn[]) {
    if (e.kind !== 'ninja' || e.groupId === undefined || seen.has(e.groupId) || e.boss !== undefined) continue;
    seen.add(e.groupId);
    out.push({ name: `Beside squad ${e.groupId} (?alert=${e.groupId})`, pos: { x: e.pos.x + 8, y: e.pos.y + 1, z: e.pos.z }, yaw: -Math.PI / 2 });
    if (out.length >= 6) break;
  }
  return out;
}
const RANGE_SPOTS: { name: string; pos: Vec3; yaw: number }[] = [
  { name: 'Start (squad of 4 ahead)', pos: { x: 0, y: 0, z: 0 }, yaw: -0.6 },
  { name: 'Behind the squad (sneak up: C + W)', pos: { x: -12, y: 0, z: 6 }, yaw: 0 },
  { name: 'Meadow patrol pair', pos: { x: 17, y: 0, z: 21 }, yaw: -0.45 },
  { name: 'Plateau grass field (hide: C)', pos: { x: -24, y: 12, z: 87 }, yaw: Math.PI / 2 },
  { name: 'Gate guards', pos: { x: 0, y: 0, z: 127 }, yaw: 0 },
  { name: 'Plateau edge above the cliff pair (they climb: ?alert=11)', pos: { x: 12, y: 12, z: 85 }, yaw: Math.PI },
  { name: 'Fort wall top (perch)', pos: { x: 12, y: 8, z: 150.75 }, yaw: Math.PI },
  { name: 'Right behind a gate guard (sneak: C, then E)', pos: { x: -2, y: 0, z: 146.3 }, yaw: Math.PI },
  { name: 'Crate stack top (3 m + 2 m: they hop, grab and follow)', pos: { x: 10.55, y: 5, z: 28.55 }, yaw: Math.PI },
];
const GARDEN_SPOTS: { name: string; pos: Vec3; yaw: number }[] = [
  { name: gardenAct >= 2 ? 'Garden Battle — Act 2 (Berserker)' : 'Garden Battle — Act 1 (Waves)', pos: { x: 0, y: 0, z: -2 }, yaw: 0 },
];
const SPOTS = gardenMode ? GARDEN_SPOTS : ascent ? ascentSpots() : RANGE_SPOTS;

const sim = new Sim(level);
prepareNav(sim.physics); // the pursuit nav graph is built at load, not in the first chase (S50)
const kit = createCombatKit(); // one per Sim: player combat + the shuriken factory share the live-shuriken registry
const startSpot = SPOTS[parseSpot(params.get('spot'), SPOTS.length)];
const player = createPlayer({ spawn: startSpot.pos, yaw: startSpot.yaw, combat: kit.combat, ...(gardenMode ? { maxHp: 5, autoRespawn: false } : {}) });
if (gardenMode) {
  kit.combat.grantAbility('berserk');
  kit.combat.grantAbility('fire');
  kit.combat.grantAbility('phase');
}
sim.add(player); // player first: enemies see this step's player state
spawnEnemies(level, { ninja: (s, l, d) => (s.class === 'berserker' ? createBerserker(s, l, d) : createNinja(s, l, d)) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
const ninjas: NinjaActor[] = sim.actors.filter(isNinja);
const gardenBattles = gardenMode ? new Battles(level) : null;
let gardenStarted = false;
let gardenDeadT = 0;
/** Wall-top standers for the garden POC: visible on the 11 m wall before descending 2 at a time onto the floor. */
const wallStanders = new Map<number, { ninja: NinjaActor; floor: Vec3; descending: boolean; t: number }>();
const GARDEN_ACT2_FLANKS: readonly [number, number][] = [[-14.2, 16.6], [-12.6, 17.4], [-11.4, 18.2], [-8.6, 18.2], [-7.4, 17.4], [-5.8, 16.6]];
const ENTRANCE_ACTORS = new Set<number>([GARDEN_K2, ...GARDEN_W2]);
if (gardenMode) {
  const waveIds = gardenAct >= 2 ? GARDEN_W2 : [...GARDEN_W1, ...GARDEN_W2];
  waveIds.forEach((id, i) => {
    const flank = gardenAct >= 2 ? GARDEN_ACT2_FLANKS[i % GARDEN_ACT2_FLANKS.length] : null;
    const x = flank ? flank[0] : -12.5 + (i % 6) * 5;
    const floorZ = flank ? flank[1] : 17.5;
    const n = new NinjaActor({ id, kind: 'ninja', pos: { x, y: GARDEN_WALL_H, z: 20.5 }, yaw: Math.PI, groupId: GARDEN_GROUP }, { shuriken: kit.shuriken }, level);
    sim.add(n);
    ninjas.push(n);
    wallStanders.set(id, { ninja: n, floor: { x, y: 0, z: floorZ }, descending: false, t: 0 });
  });
}

const cam = new ThirdPersonCamera();
if (params.get('view') === 'high') {
  cam.distance = 13;
  cam.pitch = -0.75;
}
// ?view=cliff: a fixed side camera off the 12 m cliff (face at z 80, x −30…30), looking along it at the cliff pair —
// shows a ninja ON the face (screenshots); the player rig keeps following for input
const viewCliff = params.get('view') === 'cliff';
const viewWall = params.get('view') === 'wall';
const input = new Input(stage.canvas);
input.camera = cam;
cam.snap(player.pos, startSpot.yaw);

new GreyboxWorld().init(level, stage.scene, stage.renderer);
const greyChars = new GreyboxCharacters();
greyChars.init(stage.scene);
const inkChars = new InkCharacterRenderer();
inkChars.init(stage.scene);
let inkMode = params.get('chars') !== 'grey';
const vfx = new InkVfx();
// Suppress alert `!` marks on actors who arrive via a battle entrance (Captain: noise in a battle).
const vfxBus = (gardenMode && gardenAct >= 2
  ? Object.assign(Object.create(sim.events), {
      on: <K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void) =>
        sim.events.on(type, (e) => {
          if (type === 'awareness' && (e as GameEvents['awareness']).level === 'alert' && ENTRANCE_ACTORS.has((e as GameEvents['awareness']).enemyId)) return;
          fn(e);
        }),
    })
  : sim.events) as typeof sim.events;
vfx.attach(vfxBus);
vfx.init(stage.scene, stage.camera);
vfx.setGroundSampler((x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
});
const hud = new InkHud();
hud.attach(sim.events);

// ------------------------------------------------------------------ state toggles
let ghost = params.get('ghost') === '1';
let debug = !gardenMode;
let spot = SPOTS.indexOf(startSpot);
const stickySneak = params.get('sneak') === '1';
const applyGhost = () => (sim.player = ghost ? null : player);
applyGhost();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (gardenMode && e.code === 'KeyN') {
    location.reload();
    return;
  }
  if (e.code === 'KeyB') inkMode = !inkMode;
  else if (e.code === 'KeyG') {
    ghost = !ghost;
    applyGhost();
  } else if (e.code === 'KeyT') {
    spot = (spot + 1) % SPOTS.length;
    const s = SPOTS[spot];
    player.respawn(s.pos, sim.context(emptyInput(), FIXED_DT));
    cam.snap(player.pos, s.yaw);
  }
});
let alertAt = params.get('alert');

// ------------------------------------------------------------------ feel: hit-stop + shake
let slowT = 0;
let slowScale = 1;
let trauma = 0;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});
sim.events.on('shake', (e: GameEvents['shake']) => (trauma = Math.min(1, trauma + e.trauma)));

// ------------------------------------------------------------------ debug meshes (vision cones, noise ring)
const SEG = 18;
const cones = new Map<number, THREE.Mesh>();
function coneMesh(): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 2) * 3), 3));
  const idx: number[] = [];
  for (let i = 0; i < SEG; i++) idx.push(0, i + 1, i + 2);
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x55aa55, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  stage.scene.add(m);
  return m;
}
const ringGeo = new THREE.BufferGeometry();
ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 3), 3));
const noiseRing = new THREE.LineLoop(ringGeo, new THREE.LineBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.7 }));
noiseRing.frustumCulled = false;
stage.scene.add(noiseRing);

const meterColor = (n: NinjaActor): THREE.Color => {
  const d = n.debug();
  if (d.awareness === 'alert') return new THREE.Color(0xd42020);
  if (d.awareness === 'searching') return new THREE.Color(0xe0802a);
  const t = d.meter;
  return new THREE.Color().setRGB(lerp(0.3, 0.95, t), lerp(0.7, 0.6, t) * (1 - t * 0.6), 0.25);
};

function updateDebugMeshes(): void {
  for (const n of ninjas) {
    let m = cones.get(n.id);
    if (!m) cones.set(n.id, (m = coneMesh()));
    m.visible = debug && n.alive();
    if (!m.visible) continue;
    const d = n.debug();
    const pos = (m.geometry.getAttribute('position') as THREE.BufferAttribute);
    const half = (d.halfAngleDeg * Math.PI) / 180;
    const ground = (x: number, z: number) => sim.physics.groundHeight(x, z, n.pos.y + 1.5).y + 0.07;
    pos.setXYZ(0, n.pos.x, n.pos.y + 0.07, n.pos.z);
    for (let i = 0; i <= SEG; i++) {
      const f = forwardFromYaw(d.yaw - half + (2 * half * i) / SEG);
      const x = n.pos.x + f.x * d.visionRange;
      const z = n.pos.z + f.z * d.visionRange;
      pos.setXYZ(i + 1, x, Math.max(ground(x, z), n.pos.y - 3), z);
    }
    pos.needsUpdate = true;
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.color = meterColor(n);
    mat.opacity = d.awareness === 'alert' ? (d.seen ? 0.16 : 0.1) : d.seen ? 0.34 : 0.2;
  }
  const r = player.stealth().noiseRadius;
  noiseRing.visible = debug && r > 0 && !ghost;
  if (noiseRing.visible) {
    const p = ringGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      p.setXYZ(i, player.pos.x + Math.sin(a) * r, player.pos.y + 0.1, player.pos.z + Math.cos(a) * r);
    }
    p.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ overlay (labels, slots, markers, HUD)
const AW_COLOR: Record<string, string> = { unaware: '#2f6b2f', suspicious: '#c08a10', alert: '#c21d1d', searching: '#d0701a' };
function drawOverlay(ctx: CanvasRenderingContext2D, views: CharacterView[]): void {
  if (debug) {
    for (const sq of squadsOf(sim.physics)) {
      for (const [id, s] of sq.slots) {
        if (!sq.ringers.has(id)) continue;
        const p = stage.project({ x: s.x, y: s.y + 0.05, z: s.z });
        if (!p.visible) continue;
        ctx.strokeStyle = 'rgba(30,30,120,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
        ctx.stroke();
        const n = ninjas.find((x) => x.id === id);
        if (n) {
          const q = stage.project({ x: n.pos.x, y: n.pos.y + 0.05, z: n.pos.z });
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(q.x, q.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      // pursuers (climb tokens): blue line to the player; their planned routes with the link kinds
      for (const id of sq.climbers) {
        const n = ninjas.find((x) => x.id === id);
        if (!n || !n.alive()) continue;
        const route = n.debug().pursuit ?? [];
        let from = { ...n.pos };
        for (const l of route) {
          const a = stage.project({ x: from.x, y: from.y + 0.15, z: from.z });
          const b = stage.project({ x: l.start.x, y: l.start.y + 0.15, z: l.start.z });
          const c = stage.project({ x: l.end.x, y: l.end.y + 0.15, z: l.end.z });
          ctx.strokeStyle = 'rgba(30,70,200,0.85)';
          ctx.lineWidth = 2;
          if (a.visible && b.visible) {
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          if (b.visible && c.visible) {
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(b.x, b.y);
            ctx.lineTo(c.x, c.y);
            ctx.stroke();
            ctx.font = 'bold 12px monospace';
            ctx.fillStyle = 'rgba(30,70,200,0.95)';
            ctx.textAlign = 'center';
            ctx.fillText(l.kind, (b.x + c.x) / 2, (b.y + c.y) / 2 - 6);
          }
          from = l.end;
        }
      }
      // token holders: line to the player
      const pc = stage.project({ x: player.pos.x, y: player.pos.y + 1, z: player.pos.z });
      for (const id of [...sq.melee, ...sq.throwers]) {
        const n = ninjas.find((x) => x.id === id);
        if (!n || !n.alive()) continue;
        const q = stage.project({ x: n.pos.x, y: n.pos.y + 1, z: n.pos.z });
        if (!q.visible || !pc.visible) continue;
        ctx.strokeStyle = sq.melee.has(id) ? 'rgba(200,20,20,0.85)' : 'rgba(230,130,20,0.85)';
        ctx.lineWidth = sq.melee.has(id) ? 3 : 2;
        if (!sq.melee.has(id)) ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(q.x, q.y);
        ctx.lineTo(pc.x, pc.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  ctx.textAlign = 'center';
  for (const v of views) {
    if (v.kind !== 'ninja') continue;
    const n = ninjas.find((x) => x.id === v.id);
    if (!n) continue;
    const d = n.debug();
    const head = stage.project({ x: v.pos.x, y: v.pos.y + 2.15, z: v.pos.z });
    if (!head.visible || Math.hypot(v.pos.x - cam.position.x, v.pos.y - cam.position.y, v.pos.z - cam.position.z) > 45) continue;
    if (!n.alive()) {
      if (debug) {
        ctx.fillStyle = 'rgba(20,20,20,0.6)';
        ctx.font = '11px monospace';
        ctx.fillText(v.anim, head.x, head.y);
      }
      continue;
    }
    // ? / ! mark (suppressed for enemies who arrive via a battle entrance)
    const hideMark = gardenMode && gardenAct >= 2 && ENTRANCE_ACTORS.has(v.id);
    const mark = hideMark ? '' : d.awareness === 'alert' ? '!' : d.awareness === 'suspicious' ? '?' : d.awareness === 'searching' ? '?!' : '';
    if (mark) {
      ctx.font = 'bold 22px serif';
      ctx.fillStyle = AW_COLOR[d.awareness];
      ctx.fillText(mark, head.x, head.y - 16);
    }
    if (v.anim === 'windup') {
      ctx.strokeStyle = 'rgba(210,20,20,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(head.x, head.y + 14, 10 + 10 * v.animProgress, 0, Math.PI * 2 * v.animProgress);
      ctx.stroke();
    }
    if (!debug) continue;
    // meter bar + label
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(head.x - 22, head.y - 6, 44, 5);
    ctx.fillStyle = AW_COLOR[d.awareness];
    ctx.fillRect(head.x - 22, head.y - 6, 44 * d.meter, 5);
    ctx.font = '11px monospace';
    ctx.fillStyle = '#151515';
    ctx.fillText(`${d.awareness} · ${d.action !== 'none' ? d.action : d.role}${d.unreachable ? ' (unreachable)' : ''}`, head.x, head.y + 10);
    if (d.shoutIn !== null || d.shoutFlash > 0) {
      ctx.font = 'bold 13px serif';
      ctx.fillStyle = '#c21d1d';
      ctx.fillText(d.shoutIn !== null ? `shout in ${d.shoutIn.toFixed(1)}s` : 'SHOUT!', head.x, head.y - 34);
    }
    for (const [pt, col] of [
      [d.lastKnown, '#c21d1d'],
      [d.stimulus, '#c08a10'],
    ] as [Vec3 | null, string][]) {
      if (!pt) continue;
      const q = stage.project({ x: pt.x, y: pt.y + 0.1, z: pt.z });
      if (!q.visible) continue;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(q.x - 7, q.y - 7);
      ctx.lineTo(q.x + 7, q.y + 7);
      ctx.moveTo(q.x + 7, q.y - 7);
      ctx.lineTo(q.x - 7, q.y + 7);
      ctx.stroke();
    }
  }
  // debug status (bottom-left; the ink HUD draws HP, shurikens, the prompt and the lock reticle)
  if (!debug) return;
  const st = player.stealth();
  ctx.textAlign = 'left';
  ctx.font = '14px serif';
  const y0 = stage.height - 76;
  ctx.fillStyle = 'rgba(242,238,228,0.85)';
  ctx.fillRect(10, y0, 430, 66);
  ctx.fillStyle = '#151515';
  ctx.fillText(`${st.hidden ? 'HIDDEN in grass' : st.sneaking ? 'Sneaking' : 'Visible'} · noise ${st.noiseRadius} m · ${inkMode ? 'ink' : 'greybox'} characters (B)`, 20, y0 + 20);
  ctx.fillText(`${ghost ? 'GHOST (enemies ignore you) · ' : ''}Spot: ${SPOTS[spot].name}`, 20, y0 + 40);
  const alive = ninjas.filter((n) => n.alive());
  const climbing = alive.filter((n) => n.manoeuvring()).length;
  ctx.fillText(`Ninjas ${alive.length}/${ninjas.length} · alert ${alive.filter((n) => n.awareness() === 'alert').length} · pursuing ${alive.filter((n) => n.debug().role === 'climb').length} (in a manoeuvre ${climbing}) · F1`, 20, y0 + 60);
}

const overlayEl = pocOverlay(gardenMode ? (gardenAct >= 2 ? 'Garden Battle — Act 2 (Berserker)' : 'Garden Battle — Act 1') : 'Enemy Ninjas & Stealth', [
  'Real player + real combat on the greybox range. Click the view to capture the mouse (look around); Esc releases it.',
  'W A S D move · Space jump — climbs start by JUMPING onto a wall / crate; jump at a ledge to grab it · Shift: tap to dodge, HOLD to sprint',
  'Sneak: C (toggle) or Ctrl (hold) — sneaking inside the green grass volume hides you (seen only within 2.5 m)',
  'Left click: sword (hold: charge spin) — swipes cut ninja shurikens out of the air · E: shuriken · abilities X / R / F (Berserk / Fire / Phase, once unlocked)',
  'Left click assassinates when the prompt shows (sneak up behind, or drop onto a ninja from a crate / ledge / wall) · Q: lock-on',
  gardenMode
    ? 'Garden POC: take your first step to trigger the wave · N: restart · H: toggle help · F1: debug · ?mode=garden (Act 1) · ?mode=garden&act=2 (Berserker, with his entrance: Space or a tap skips it from the second time on; &entrance=1 starts it by itself)'
    : ascent
      ? 'G ghost (enemies ignore you) · T teleport: the ascent start → beside its first squads · B ink / greybox characters · ?level=ascent (drop it for the test range)'
      : 'G ghost (enemies ignore you) · T teleport: start → behind the squad → meadow pair → plateau grass → gate guards → plateau edge (cliff pair climbs) → fort wall → behind a guard → crate stack · B ink / greybox · ?level=ascent: the game\'s level',
  'F1 debug: vision cones tinted by the detection meter, your noise ring, awareness / role labels, ring slots, token lines (red = melee, orange = thrower, blue = pursuer), last-known (red X) and noise (yellow X) markers, pursuit routes (link kinds: hop / ledge / climb / kickUp / drop)',
  'Ninjas: patrol → ? suspicious (meter ≥ 35 %, noise, or a squad-mate’s body) → ! alert (shouts after 0.5 s: kill the spotter first) → searching → back to post',
  'Pursuit: up to two per squad follow you onto roofs, wall tops and crates (hop, eave grab + pull-up, climb, wall kicks up a 2.5–4 m alley) by different routes while the rest throw from below; any hit — or a dodge roll through its hands — knocks a climber off; on arrival they need a moment to get their footing',
]);
if (gardenMode) {
  overlayEl.classList.add('hidden');
  const tag = document.createElement('div');
  tag.style.cssText = 'position:fixed;top:10px;right:12px;padding:4px 10px;background:rgba(242,238,228,0.85);color:#151515;font:13px serif;border:1px solid rgba(20,20,20,0.2);z-index:20;pointer-events:none;';
  tag.textContent = `${gardenAct >= 2 ? 'Garden Battle · Act 2 (Berserker)' : 'Garden Battle · Act 1'} — step forward to begin · N restart · H help · F1 debug`;
  document.body.appendChild(tag);
}

const prevPos = new Map<number, Vec3>();

// ------------------------------------------------------------------ the Berserker's entrance (garden, act 2)
// Knee-height camera 3.4 m in front of his landing spot, looking up so he fills >50% of the picture with his men flanking behind him.
const BERSERKER_ENTRANCE: BossEntranceSpec = {
  id: 'garden-berserker',
  keeperId: GARDEN_K2,
  name: 'The Iron Berserker',
  subtitle: 'Keeper of the Garden',
  camPos: { x: -10, y: 0.72, z: 10.6 },
  lookAt: { x: -10, y: 1.55, z: 14 },
  duration: 2.8,
};
/** Three beats: (1) leap against wall/sky while his men drop left & right, (2) heavy landing at 0.42 with jolt + dust, (3) stillness & name. */
const CAST = { men: { from: 0.08, to: 0.46, each: 0.24, hop: 1.3 }, keeper: { from: 0.06, to: 0.42, up: 0.62, height: 3.4 } } as const;
const SEEN_KEY = 'rn:poc-seen-entrances';
function loadSeen(): string[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}
/** How far p is on its way from a to b, 0..1. */
const share = (p: number, a: number, b: number): number => clamp((p - a) / (b - a), 0, 1);
/** When the man with this id drops. */
function dropOf(id: number): { from: number; to: number } {
  const { from, to, each } = CAST.men;
  const start = from + ((to - from - each) * GARDEN_W2.indexOf(id)) / (GARDEN_W2.length - 1);
  return { from: start, to: start + each };
}
/** Where each man stood on the wall as it began. */
const wallTop = new Map<number, Vec3>();
/** All of them on their posts, however far they were. Off `wallStanders`: the battle's own descent has nothing left to do. */
function landStanders(): void {
  for (const [id, { ninja, floor }] of wallStanders) {
    Object.assign(ninja.pos, floor);
    prevPos.set(id, { ...floor }); // (no smear from the wall over the next frame)
    wallStanders.delete(id);
  }
}
/** Nobody whose act or wave has come opens a warning before this sim time. */
let graceUntil = -Infinity;
const called = new Set<number>([GARDEN_K2]);
let keeperLanded = false;
const menLanded = new Set<number>();
const gardenEntrance: BossEntrance = new BossEntrance({
  seen: loadSeen(),
  reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  skipHint: window.matchMedia?.('(pointer: coarse)').matches ? 'Tap: skip' : 'Space: skip',
  nameFrom: 0.46, // Beat 3: the name sweeps in right after the landing jolt as he rises in stillness
  jolt: { at: 0.42, duration: 0.10, amount: 0.20 },
  hooks: {
    onStart() {
      keeperLanded = false;
      menLanded.clear();
      // (the battle has not begun and is not stepped meanwhile, so there is nothing to hold yet)
      for (const p of sim.projectiles) (p as ProjectileLike & { cut?(): void }).cut?.(); // (so that the kit's list drops them too)
      sim.projectiles = [];
      for (const [id, { ninja }] of wallStanders) wallTop.set(id, { ...ninja.pos });
    },
    onStep(_spec, progress) {
      if (!keeperLanded && progress >= CAST.keeper.to) {
        keeperLanded = true;
        trauma = Math.max(trauma, 0.42);
        sim.events.emit('land', { id: GARDEN_K2, pos: { x: -10, y: 0.05, z: 14 }, impact: 18 });
      }
      for (const [id, { ninja, floor }] of wallStanders) {
        const top = wallTop.get(id);
        if (!top) continue;
        const { from, to } = dropOf(id);
        const u = share(progress, from, to);
        // off the edge first, then down: he hops clear of the wall and falls faster and faster
        const out = 1 - (1 - u) ** 2;
        ninja.pos.x = lerp(top.x, floor.x, out);
        ninja.pos.y = lerp(top.y, floor.y, u * u) + 4 * CAST.men.hop * u * (1 - u);
        ninja.pos.z = lerp(top.z, floor.z, out);
        if (u >= 1 && !menLanded.has(id)) {
          menLanded.add(id);
          sim.events.emit('land', { id, pos: { ...floor, y: 0.05 }, impact: 10 });
        }
      }
    },
    onSkip: landStanders, // (the Berserker's leap is drawn only, see entranceView: he has never left his post)
    onEnd() {
      landStanders();
      graceUntil = sim.time + ENTRANCE_GRACE_S;
      try {
        sessionStorage.setItem(SEEN_KEY, JSON.stringify(gardenEntrance.seenIds()));
      } catch {
        /* no storage: the next one cannot be skipped */
      }
    },
  },
});
sim.events.on('bossEntrance', (ev) => gardenEntrance.trigger(ev));
/** ?entrance=1: it begins by itself, once everybody has settled on his feet. */
const autoEntrance = params.get('entrance') === '1' && gardenAct >= 2;
const AUTO_ENTRANCE_AT = 0.25;
let tapSkip = false;
stage.canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' && gardenEntrance.skippable) tapSkip = true; // (a mouse click only captures the pointer)
});
if (gardenMode) {
  (window as unknown as { __rnEntrance: () => unknown }).__rnEntrance = () => ({
    active: gardenEntrance.active,
    progress: gardenEntrance.progress,
    skippable: gardenEntrance.skippable,
    seen: gardenEntrance.seenIds(),
  });
}
/** How those in the entrance are drawn at `p`. The sim stands still, so their own animations do too: this poses the men as they
 *  fall, and gives the Berserker his leap. For the eye alone: he cuts nobody. */
function entranceView(v: CharacterView, p: number): CharacterView {
  const s = BERSERKER_ENTRANCE.duration;
  if (v.id === GARDEN_K2) {
    const { from, to, up, height } = CAST.keeper;
    const q = share(p, from, to);
    if (q > 0 && q < 1) {
      const rising = q < 0.5;
      return {
        ...v,
        pos: { ...v.pos, y: v.pos.y + 4 * height * q * (1 - q) },
        vel: { x: 0, y: (4 * height * (1 - 2 * q)) / ((to - from) * s), z: 0 },
        anim: rising ? 'jump' : 'slam',
        animTime: (rising ? q : q - 0.5) * (to - from) * s,
        animProgress: rising ? 2 * q : 2 * q - 1,
        grounded: false,
      };
    }
    return q === 1 && p < up ? { ...v, anim: 'recover', animTime: (p - to) * s, animProgress: share(p, to, up) } : v;
  }
  if (!GARDEN_W2.includes(v.id)) return v;
  const { from, to } = dropOf(v.id);
  const landed = to + 0.12;
  if (p <= from || p >= landed) return v;
  if (p < to) return { ...v, vel: { x: 0, y: -10, z: 0 }, anim: 'fall', animTime: (p - from) * s, animProgress: share(p, from, to), grounded: false };
  return { ...v, anim: 'land', animTime: (p - to) * s, animProgress: share(p, to, landed) };
}

/** Does InkHud draw HudView.bossEntrance itself? True once VFX's lettering (63242a77) is merged. */
const HUD_DRAWS_ENTRANCE: boolean = true;
/** Stand-in lettering: a pale brush stroke, the name in ink written from left to right, and a red seal. */
function drawEntranceBanner(ctx: CanvasRenderingContext2D, e: NonNullable<HudView['bossEntrance']>): void {
  const alpha = smoothstep(0.1, 0.24, e.progress) * (1 - smoothstep(0.84, 0.97, e.progress));
  if (alpha <= 0) return;
  const written = smoothstep(0.1, 0.42, e.progress);
  const size = Math.min(68, stage.width * 0.07);
  const face = '"Iowan Old Style", Georgia, serif';
  const cx = stage.width / 2;
  const cy = stage.height * 0.76;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic bold ${size}px ${face}`;
  const w = ctx.measureText(e.name).width;
  const left = cx - w / 2 - size * 1.2;
  const wide = (w + size * 2.4) * written;
  // a brush stroke with ragged edges, `half` high to each side of `y`
  const stroke = (y: number, half: number, color: string, seed: number): void => {
    const n = 36;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i <= 2 * n + 1; i++) {
      const lower = i > n;
      const k = lower ? 2 * n + 1 - i : i;
      const thick = half * (0.72 + 0.28 * hash01(seed + i)) * Math.min(1, 0.35 + 6 * Math.min(k / n, 1 - k / n));
      ctx.lineTo(left + (wide * k) / n, y + (lower ? thick : -thick));
    }
    ctx.closePath();
    ctx.fill();
  };
  stroke(cy, size * 0.95, 'rgba(242,238,228,0.82)', 11);
  stroke(cy + size * 0.62, size * 0.07, PALETTE.ink, 211);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, cy - size * 2, wide, size * 4);
  ctx.clip();
  ctx.fillStyle = PALETTE.ink;
  ctx.fillText(e.name, cx, cy);
  ctx.restore();
  if (e.subtitle) {
    ctx.globalAlpha = alpha * smoothstep(0.3, 0.46, e.progress);
    ctx.font = `italic ${Math.max(13, size * 0.34)}px ${face}`;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillText(e.subtitle, cx, cy + size * 1.2);
  }
  // the seal is pressed on once the name is written; its sign (three bars and an upright) is drawn, so no font is needed
  const pressed = smoothstep(0.4, 0.46, e.progress);
  if (pressed > 0) {
    ctx.save();
    ctx.globalAlpha = alpha * pressed;
    ctx.translate(cx + w / 2 + size * 0.75, cy - size * 0.1);
    ctx.rotate(-0.06);
    ctx.scale(1.35 - 0.35 * pressed, 1.35 - 0.35 * pressed);
    const r = size * 0.36;
    ctx.fillStyle = PALETTE.enemyRed;
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.strokeStyle = PALETTE.paper;
    ctx.lineWidth = r * 0.17;
    ctx.beginPath();
    for (const [y, half] of [[-0.55, 0.5], [0, 0.4], [0.55, 0.6]]) {
      ctx.moveTo(-half * r, y * r);
      ctx.lineTo(half * r, y * r);
    }
    ctx.moveTo(0, -0.55 * r);
    ctx.lineTo(0, 0.55 * r);
    ctx.stroke();
    ctx.restore();
  }
  if (e.skippable && e.skipHint) {
    ctx.globalAlpha = alpha * 0.8;
    ctx.textAlign = 'right';
    ctx.font = `italic 15px ${face}`;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillText(e.skipHint, stage.width - 22, stage.height - 24);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ loop
const loop = new Loop({
  step(dt) {
    const raw = input.sample(dt);
    if (stickySneak) raw.down.sneak = true;
    if (raw.pressed.debug) debug = !debug;
    if (gardenMode) {
      if (!gardenStarted && ((autoEntrance && sim.time >= AUTO_ENTRANCE_AT) || Math.hypot(raw.move.x, raw.move.y) > 0.1 || Math.hypot(player.pos.x - startSpot.pos.x, player.pos.z - startSpot.pos.z) > 0.2)) {
        gardenStarted = true;
        if (gardenAct >= 2) sim.events.emit('bossEntrance', BERSERKER_ENTRANCE);
      }
      // THE ENTRANCE: while it plays the sim and the battle are not stepped, so time stands still for everybody in them
      if (gardenEntrance.active) for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
      const { ended } = gardenEntrance.step(dt, raw, tapSkip);
      tapSkip = false;
      if (gardenEntrance.active || ended) {
        if (ended) gardenEntrance.applyCamera(cam, sim.physics, level.bounds); // (his own camera is back before he aims with it)
        return;
      }
    }
    const i = gardenEntrance.filterInput(raw);
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    if (gardenMode) {
      if (!player.alive()) {
        gardenDeadT += dt;
        if (gardenDeadT >= 1.5) location.reload();
      }
      if (gardenStarted && gardenBattles) {
        const res = gardenBattles.step(sim.context(i, FIXED_DT));
        for (const call of res.waves ?? []) {
          for (const id of call.ids) {
            called.add(id);
            const st = wallStanders.get(id);
            if (st) st.descending = true;
          }
        }
        for (const [id, st] of wallStanders) {
          if (!st.descending) continue;
          st.t += FIXED_DT;
          const u = Math.min(1, st.t / 1.8);
          st.ninja.pos.x = lerp(st.ninja.pos.x, st.floor.x, u);
          st.ninja.pos.y = lerp(GARDEN_WALL_H, st.floor.y, u);
          st.ninja.pos.z = lerp(20.5, st.floor.z, u);
          if (u >= 1) wallStanders.delete(id);
        }
        // the grace after an entrance. After the battle's own step, which lets each begin sooner as he joins; only those who have
        // joined, for whoever still waits is held without end
        if (sim.time < graceUntil) for (const id of called) squadFor(sim.physics, GARDEN_GROUP).turn?.hold(id, graceUntil);
      }
    }
    sim.step(i, FIXED_DT * scale);
    if (alertAt !== null) {
      const g = Number(alertAt);
      const c = sim.context(i, FIXED_DT);
      for (const n of ninjas) if (n.groupId === g) n.notice(c, player.pos, 'group');
      alertAt = null;
    }
  },
  render(alpha, frameDt) {
    // (taken in any case: a mouse moved during the entrance must not turn his camera afterwards)
    const look = input.takeLook(frameDt);
    const wheel = input.takeWheel();
    const entering = gardenEntrance.active;
    if (!entering) {
      cam.look(look.x, look.y);
      cam.zoom(wheel);
    }
    // (between the last two steps, as the positions are)
    const shownAt = Math.max(0, gardenEntrance.progress - ((1 - alpha) * FIXED_DT) / BERSERKER_ENTRANCE.duration);
    const views: CharacterView[] = renderableViews(sim.actors).map((v) => {
      const p = prevPos.get(v.id);
      if (p) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
      return entering ? entranceView(v, shownAt) : v;
    });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (entering) gardenEntrance.applyCamera(cam, sim.physics, level.bounds);
    else if (pv) cam.follow(pv.pos, frameDt, sim.physics);
    stage.applyCamera(cam);
    if (viewCliff) {
      stage.camera.position.set(26, 7, 70);
      stage.camera.lookAt(12, 6, 79.5);
    } else if (viewWall && !ascent) {
      const w = { x: 12, z: 150.75, y: 8 };
      stage.camera.position.set(w.x + 9, w.y + 4, w.z - 12);
      stage.camera.lookAt(w.x, w.y - 2, w.z);
    }
    // shake only the rendered THREE camera: the rig (and so Input.sample's camera fields) never sees it
    const s = trauma * trauma * 0.35;
    const vs = vfx.shakeOffset();
    if (s > 0 || vs.x || vs.y || vs.z) stage.camera.position.add(new THREE.Vector3((Math.random() * 2 - 1) * s + vs.x, (Math.random() * 2 - 1) * s + vs.y, (Math.random() * 2 - 1) * s + vs.z));
    const t = sim.time;
    const ps = sim.projectiles.map((p) => p.view());
    if (inkMode) {
      greyChars.sync([]);
      greyChars.syncProjectiles([]);
      inkChars.sync(views, frameDt, t);
      inkChars.syncProjectiles(ps, frameDt, t);
    } else {
      inkChars.sync([], frameDt, t);
      inkChars.syncProjectiles([], frameDt, t);
      greyChars.sync(views);
      greyChars.syncProjectiles(ps);
    }
    vfx.update(frameDt, views, t);
    const bossEntrance = gardenEntrance.hudView();
    hud.update(frameDt, { ...buildHudView(sim.actors, sim.player ?? player, false), bossEntrance });
    updateDebugMeshes();
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx, views);
    if (bossEntrance && !HUD_DRAWS_ENTRANCE) drawEntranceBanner(ctx, bossEntrance);
  },
});
loop.start();
