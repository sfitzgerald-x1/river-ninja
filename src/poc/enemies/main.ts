// POC page: Enemy Ninjas & Stealth (3D) on the REAL game stack: the real player (createPlayer) with the real combat kit
// (createCombatKit: swipes, spin, lock-on, shurikens, sneak / plunge assassinations), ink characters (InkCharacterRenderer),
// ink VFX (InkVfx) and the ink HUD (InkHud) over the greybox test range; the level's ninja groups + a 4-ninja squad near the
// spawn + a pair at the cliff foot + a squad by the fort wall. ?level=ascent: the game's level (buildAscent, seed 1) with
// its own squads. F1 debug layer (cones, noise ring, labels, slots, tokens, PURSUIT routes with their link kinds).
// URL options (screenshots): ?level=ascent · ?spot=0..n start at a teleport spot · ?alert=<groupId> alert a group at load ·
// ?view=high raise the camera · ?view=cliff side camera on the cliff face ·
// ?mode=garden&act=1..4 THE GARDEN BATTLE from that act on (acts, companies, entrances: mechanics/enemies/battle.ts) ·
// ?view=wall camera on the fort wall-walk · ?ghost=1 ghost mode · ?sneak=1 hold sneak · ?chars=grey greybox.
import * as THREE from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { Battle, CharacterView, EnemySpawn, GameEvents, Level, NinjaClass, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../../mechanics/combat';
import { createArcher } from '../../mechanics/archer';
import { createBandit, createLieutenant } from '../../mechanics/bandit';
import { createBerserker } from '../../mechanics/berserker';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { buildHudView, byClass, spawnEnemies, type EnemyActor } from '../../mechanics/shared/enemy';
import { createSorcerer } from '../../mechanics/sorcerer';
import { createWanderer } from '../../mechanics/wanderer';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { InkHud } from '../../ui';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import { box3, distXZ, forwardFromYaw, lerp, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { buildAscent } from '../../world';
import { createStage } from '../../core/three';
import { createNinja, isNinja, NinjaActor, prepareNav, squadsOf } from '../../mechanics/enemies';
import { Battles, GARDEN, warpPost, type BattleStep, type GardenAct, type Member } from '../../mechanics/enemies/battle';
import { parseSpot, renderableViews } from './views';

const params = new URLSearchParams(location.search);
const stage = createStage();
const gardenMode = params.get('mode') === 'garden';
/** The act it starts with, 1 to 4 (?act=); those before it are left out. */
const gardenAct = Math.min(4, Math.max(1, Math.floor(Number(params.get('act') ?? '1')) || 1));
const ascent = !gardenMode && params.get('level') === 'ascent';
const GARDEN_GROUP = 92;
const GARDEN_WALL_H = 11;
const GARDEN_TOWER_H = 14;
const GARDEN_K2 = 9202, GARDEN_K3 = 9203, GARDEN_K4 = 9204, GARDEN_CASTER = 9236;
const GARDEN_ARCHERS = [9205, 9206, 9207];
const GARDEN_TITLES = ['Act 1 (the walls)', 'Act 2 (the Berserker)', 'Act 3 (the Ronin)', 'Act 4 (the Sorceress)'];
const run = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);
/** Who comes with each act: down the walls, and by the gate or by a warp. (Act 4's three wisps are not here yet: Brief D.) */
const GARDEN_WALL: readonly number[][] = [run(9210, GARDEN.act1WaveSize), [], run(9230, GARDEN.act3.reds + GARDEN.act3.whites), run(9240, GARDEN.act4.whites + GARDEN.act4.reds)];
const GARDEN_ACTS: readonly GardenAct[] = [
  {},
  { keeper: GARDEN_K2, company: run(9220, GARDEN.act2.bandits + GARDEN.act2.lieutenants + GARDEN.act2.archers) },
  { keeper: GARDEN_K3, company: [GARDEN_CASTER], caster: GARDEN_CASTER },
  { keeper: GARDEN_K4 },
];
const GARDEN_CLASS = new Map<number, NinjaClass>([
  ...run(9220, 4).map((id): [number, NinjaClass] => [id, 'bandit']), [9224, 'lieutenant'], [9225, 'archer'], [9226, 'archer'],
  [9234, 'phantom'], [9235, 'phantom'], [GARDEN_CASTER, 'sorcerer'], [9240, 'phantom'], [9241, 'phantom'],
]);
/** Where the act's sorcerer may warp in: the corners of the floor and the foot of the wall. */
const GARDEN_WARPS: readonly Vec3[] = [[0, 16], [-14, 15], [14, 15], [-17, -14], [17, -14], [0, -15]].map(([x, z]) => ({ x, y: 0, z }));
function makeGardenLevel(): Level {
  const acts = GARDEN_ACTS.slice(gardenAct - 1);
  const battle: Battle = {
    groupId: GARDEN_GROUP,
    gap: 0.4,
    // (the floor ends 1.5 m before the wall, so whoever stands on the wall is not down yet; the three towers belong to it)
    ground: [box3(-22, 0, -18, 22, 0, 18.5), box3(-26, 0, 6, -22, 0, 10), box3(22, 0, 6, 26, 0, 10), box3(-3, 0, 18.5, 3, 0, 23)],
    pressing: { max: GARDEN.maxPressing, within: GARDEN.pressWithin },
    lanes: { far: [...GARDEN_ARCHERS, 9225, 9226, GARDEN_CASTER, GARDEN_K4] },
    acts: [...acts],
    waves: GARDEN_WALL.slice(gardenAct - 1).map((ids) => ({ ids: [...ids] })),
  };
  const member = (id: number, cls: NinjaClass, x: number, y: number, z: number, yaw = Math.PI): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: { x, y, z }, yaw, groupId: GARDEN_GROUP });
  const keepers = [
    member(GARDEN_K2, 'berserker', -10, 0, 14),
    member(GARDEN_K3, 'wanderer', 10, 0, 14),
    member(GARDEN_K4, 'sorcerer', 0, GARDEN_TOWER_H, 21.5),
  ].filter((s) => acts.some((a) => a.keeper === s.id));
  return {
    name: 'Garden Battle POC',
    bounds: box3(-45, -5, -45, 45, 35, 45),
    terrain: terrainFromFn(-45, -45, 1, 91, 91, () => 0),
    solids: [
      { id: 1, box: box3(-20, 0, 20, 20, GARDEN_WALL_H, 21.5), material: 'stone' },
      { id: 2, box: box3(-26, 0, 6, -22, 8, 10), material: 'stone' },
      { id: 3, box: box3(22, 0, 6, 26, 8, 10), material: 'stone' },
      { id: 4, box: box3(-3, 0, 20, 3, GARDEN_TOWER_H, 23), material: 'stone' },
    ],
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
        ...keepers,
        member(GARDEN_ARCHERS[0], 'archer', -23, 8, 8, Math.PI / 2),
        member(GARDEN_ARCHERS[1], 'archer', 23, 8, 8, -Math.PI / 2),
        member(GARDEN_ARCHERS[2], 'archer', 2, GARDEN_TOWER_H, 20.6),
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
  { name: `Garden Battle — ${GARDEN_TITLES[gardenAct - 1]}`, pos: { x: 0, y: 0, z: -2 }, yaw: 0 },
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
const ninjaOf = byClass({ blade: createNinja, archer: createArcher, phantom: createPhantom, wanderer: createWanderer, sorcerer: createSorcerer, berserker: createBerserker, bandit: createBandit, lieutenant: createLieutenant });
spawnEnemies(level, { ninja: ninjaOf }, { shuriken: kit.shuriken }, (a) => sim.add(a));
const ninjas: NinjaActor[] = sim.actors.filter(isNinja);
const gardenBattles = gardenMode ? new Battles(level) : null;
let gardenStarted = false;
let gardenDeadT = 0;
// WHAT THE GAME DOES WITH A STEP OF THE GARDEN: it brings people in, shows a keeper's entrance and lets a broken company go.
/** On the wall, in plain view, until their pair is called (`t` null); then down its face in GARDEN_DROP s. */
const GARDEN_DROP = 1.8;
const wallStanders = new Map<number, { a: EnemyActor; x: number; t: number | null }>();
/** Who leaves: up and over the wall, or out by the gate, and is gone. */
const GARDEN_LEAVE = 1.6;
const leavers = new Map<number, { a: EnemyActor; from: Vec3; to: Vec3; t: number }>();
/** The sorcerer who has been called and looks for a post (s since then); the keeper whose entrance is shown. */
let warping: { id: number; t: number } | null = null;
let entering: { a: Member; from: Vec3; to: Vec3; own: boolean; t: number; secs: number } | null = null;
let actShown = gardenAct;
const stoodOnWall = new Set<number>();
const gardenTag = document.createElement('div');
function tagText(state = ''): void {
  gardenTag.textContent = `Garden Battle · ${GARDEN_TITLES[actShown - 1]}${state && ` · ${state}`} — ${gardenStarted ? '' : 'step forward to begin · '}N restart · H help · F1 debug`;
}
function gardenSpawn(id: number, pos: Vec3): EnemyActor {
  const a = ninjaOf({ id, kind: 'ninja', class: GARDEN_CLASS.get(id) ?? 'blade', pos, yaw: Math.PI, groupId: GARDEN_GROUP }, level, { shuriken: kit.shuriken });
  sim.add(a);
  if (isNinja(a)) ninjas.push(a);
  return a;
}
/** An act's people for the walls take their places on top, left and right of the tower. `act` counts from 1. */
function manWall(act: number): void {
  if (stoodOnWall.has(act)) return;
  stoodOnWall.add(act);
  GARDEN_WALL[act - 1].forEach((id, i) => {
    const x = (i % 2 ? 1 : -1) * (6 + Math.floor(i / 2) * 5);
    wallStanders.set(id, { a: gardenSpawn(id, { x, y: GARDEN_WALL_H, z: 20.5 }), x, t: null });
  });
}
function gardenRemove(ctx: SimContext, a: EnemyActor): void {
  (a as EnemyActor & { retire?(c: SimContext): void }).retire?.(ctx);
  sim.actors = sim.actors.filter((q) => q !== a);
  const i = ninjas.findIndex((n) => n.id === a.id);
  if (i >= 0) ninjas.splice(i, 1);
}
const place = (a: { pos: Vec3; vel: Vec3 }, x: number, y: number, z: number): void => {
  Object.assign(a.pos, { x, y, z });
  Object.assign(a.vel, { x: 0, y: 0, z: 0 });
};
/** After each step of the sim: whoever is on the wall, on his way down or out, or entering is where he should be. */
function gardenMoves(ctx: SimContext): void {
  for (const [id, st] of wallStanders) {
    if (st.a.hp() <= 0) {
      wallStanders.delete(id);
      continue;
    }
    if (st.t !== null) st.t += ctx.dt;
    const u = Math.min(1, (st.t ?? 0) / GARDEN_DROP);
    // (off the edge first, then down before the face, and onto the floor with the last step)
    const z = u < 0.2 ? lerp(20.5, 19, u / 0.2) : u > 0.9 ? lerp(19, 17.5, (u - 0.9) / 0.1) : 19;
    place(st.a, st.x, GARDEN_WALL_H * (1 - Math.max(0, (u - 0.2) / 0.8) ** 2), z);
    if (u >= 1) wallStanders.delete(id);
  }
  for (const [id, l] of leavers) {
    l.t += ctx.dt;
    const u = Math.min(1, l.t / GARDEN_LEAVE);
    place(l.a, lerp(l.from.x, l.to.x, u), lerp(l.from.y, l.to.y, u), lerp(l.from.z, l.to.z, u));
    if (u < 1) continue;
    leavers.delete(id);
    gardenRemove(ctx, l.a);
  }
  if (warping) {
    // (a post far enough off and in his picture; after 3 s without one the farthest will do)
    warping.t += ctx.dt;
    const far = (p: Vec3) => distXZ(p, player.pos), post = warpPost(ctx, GARDEN_WARPS) ?? (warping.t > 3 ? [...GARDEN_WARPS].sort((p, q) => far(q) - far(p))[0] : null);
    if (post) {
      gardenSpawn(warping.id, { ...post });
      warping = null;
    }
  }
  if (entering && gardenBattles) {
    entering.t += ctx.dt;
    const { a, from, to, own, t, secs } = entering, u = Math.min(1, t / secs);
    // (a class without an entrance of its own yet is simply brought to his place)
    if (!own) place(a, lerp(from.x, to.x, u), lerp(from.y, to.y, u * u), lerp(from.z, to.z, Math.min(1, u * 2)));
    if (u >= 1) {
      gardenBattles.releaseEntrance(ctx, GARDEN_GROUP);
      entering = null;
      tagText();
    }
  }
}
/** What the battle asks for in this step. */
function gardenAnswer(ctx: SimContext, out: BattleStep): void {
  const actOf = (n: number) => n + gardenAct - 1; // (the runner counts from the act this page starts with)
  for (const e of out.entrance ?? []) {
    actShown = actOf(e.act);
    manWall(actShown);
  }
  for (const w of out.waves ?? []) {
    manWall(actOf(w.wave));
    for (const id of w.ids) {
      const st = wallStanders.get(id);
      if (st) st.t = 0;
    }
  }
  for (const c of out.arrivals ?? []) {
    // (by the gate on the side he is farther from, in two files)
    const side = player.pos.x > 0 ? -1 : 1;
    c.ids.filter((id) => id !== c.caster).forEach((id, i) => gardenSpawn(id, { x: side * (20.5 - (i % 2) * 1.6), y: 0, z: -6 + Math.floor(i / 2) * 1.8 }));
    if (c.caster !== undefined) warping = { id: c.caster, t: 0 };
  }
  for (const { ids } of out.breakOff ?? []) for (const id of ids) {
    if (warping?.id === id) warping = null;
    wallStanders.delete(id);
    const a = sim.actors.find((q) => q.id === id) as EnemyActor | undefined;
    if (!a) continue;
    const { x, y, z } = a.pos, cls = GARDEN_CLASS.get(id), climbs = GARDEN_WALL.some((w) => w.includes(id));
    const to = y > 5 ? { x, y, z: z + 1 } : climbs ? { x, y: GARDEN_WALL_H, z: 19.4 } : { x: cls === 'sorcerer' ? x : x < 0 ? -21.5 : 21.5, y, z };
    leavers.set(id, { a, from: { x, y, z }, to, t: 0 });
  }
  for (const e of out.entrance ?? []) {
    const a = sim.actors.find((q) => q.id === e.keeper) as Member | undefined;
    if (!a || !gardenBattles) continue;
    const from = { ...a.pos }, to = e.keeper === GARDEN_K4 ? { x: 0, y: 0, z: 15 } : { ...a.pos };
    gardenBattles.holdEntrance(ctx, e.groupId);
    const secs = a.enter?.(ctx, from, to);
    entering = { a, from, to, own: secs !== undefined, t: 0, secs: Math.max(0.1, secs ?? 1.5) };
    tagText('enters');
  }
  if (out.won.length) tagText('WON');
}
if (gardenMode) manWall(gardenAct);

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
vfx.attach(sim.events);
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
// (the garden sleeps until his first step: nobody there knows of him before)
const applyGhost = () => (sim.player = ghost || (gardenMode && !gardenStarted) ? null : player);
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
    // ? / ! mark
    const mark = d.awareness === 'alert' ? '!' : d.awareness === 'suspicious' ? '?' : d.awareness === 'searching' ? '?!' : '';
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

const overlayEl = pocOverlay(gardenMode ? `Garden Battle — ${GARDEN_TITLES[gardenAct - 1]}` : 'Enemy Ninjas & Stealth', [
  'Real player + real combat on the greybox range. Click the view to capture the mouse (look around); Esc releases it.',
  'W A S D move · Space jump — climbs start by JUMPING onto a wall / crate; jump at a ledge to grab it · Shift: tap to dodge, HOLD to sprint',
  'Sneak: C (toggle) or Ctrl (hold) — sneaking inside the green grass volume hides you (seen only within 2.5 m)',
  'Left click: sword (hold: charge spin) — swipes cut ninja shurikens out of the air · E: shuriken · abilities X / R / F (Berserk / Fire / Phase, once unlocked)',
  'Left click assassinates when the prompt shows (sneak up behind, or drop onto a ninja from a crate / ledge / wall) · Q: lock-on',
  gardenMode
    ? 'Garden POC: take your first step to begin · N: restart · H: toggle help · F1: debug · ?mode=garden&act=1..4: start with the walls, the Berserker, the Ronin or the Sorceress; the acts after it follow'
    : ascent
      ? 'G ghost (enemies ignore you) · T teleport: the ascent start → beside its first squads · B ink / greybox characters · ?level=ascent (drop it for the test range)'
      : 'G ghost (enemies ignore you) · T teleport: start → behind the squad → meadow pair → plateau grass → gate guards → plateau edge (cliff pair climbs) → fort wall → behind a guard → crate stack · B ink / greybox · ?level=ascent: the game\'s level',
  'F1 debug: vision cones tinted by the detection meter, your noise ring, awareness / role labels, ring slots, token lines (red = melee, orange = thrower, blue = pursuer), last-known (red X) and noise (yellow X) markers, pursuit routes (link kinds: hop / ledge / climb / kickUp / drop)',
  'Ninjas: patrol → ? suspicious (meter ≥ 35 %, noise, or a squad-mate’s body) → ! alert (shouts after 0.5 s: kill the spotter first) → searching → back to post',
  'Pursuit: up to two per squad follow you onto roofs, wall tops and crates (hop, eave grab + pull-up, climb, wall kicks up a 2.5–4 m alley) by different routes while the rest throw from below; any hit — or a dodge roll through its hands — knocks a climber off; on arrival they need a moment to get their footing',
]);
if (gardenMode) {
  overlayEl.classList.add('hidden');
  gardenTag.style.cssText = 'position:fixed;top:10px;right:12px;padding:4px 10px;background:rgba(242,238,228,0.85);color:#151515;font:13px serif;border:1px solid rgba(20,20,20,0.2);z-index:20;pointer-events:none;';
  tagText();
  document.body.appendChild(gardenTag);
}

// ------------------------------------------------------------------ loop
const prevPos = new Map<number, Vec3>();
const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (stickySneak) i.down.sneak = true;
    if (i.pressed.debug) debug = !debug;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { ...a.pos });
    if (gardenMode) {
      if (!gardenStarted && (Math.hypot(i.move.x, i.move.y) > 0.1 || distXZ(player.pos, startSpot.pos) > 0.2)) {
        gardenStarted = true;
        applyGhost();
        tagText();
      }
      if (!player.alive()) {
        gardenDeadT += dt;
        if (gardenDeadT >= 1.5) location.reload();
      }
    }
    const ctx = sim.step(i, FIXED_DT * scale);
    if (gardenBattles) {
      gardenMoves(ctx);
      if (gardenStarted && !ghost) gardenAnswer(ctx, gardenBattles.step(ctx)); // (a ghost is no player: the battle would count him as dead)
    }
    if (alertAt !== null) {
      const g = Number(alertAt);
      const c = sim.context(i, FIXED_DT);
      for (const n of ninjas) if (n.groupId === g) n.notice(c, player.pos, 'group');
      alertAt = null;
    }
  },
  render(alpha, frameDt) {
    const look = input.takeLook(frameDt);
    cam.look(look.x, look.y);
    cam.zoom(input.takeWheel());
    const views: CharacterView[] = renderableViews(sim.actors).map((v) => {
      const p = prevPos.get(v.id);
      if (p) v.pos = { x: lerp(p.x, v.pos.x, alpha), y: lerp(p.y, v.pos.y, alpha), z: lerp(p.z, v.pos.z, alpha) };
      return v;
    });
    trauma = Math.max(0, trauma - frameDt * 1.6);
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, frameDt, sim.physics);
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
    hud.update(frameDt, buildHudView(sim.actors, sim.player ?? player, false));
    updateDebugMeshes();
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    vfx.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    hud.draw(ctx, stage.width, stage.height, t, stage.project);
    drawOverlay(ctx, views);
  },
});
loop.start();
