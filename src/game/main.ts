import { awaitGardenChunk, canHideBootVeil } from './bootVeil';
// Integrated game entry (3D). Owned by the captain. Wires every merged component together:
//   world (Level) + mechanics (player, enemies, boss) + renderers (world, characters, VFX, HUD, ink post).
// Components that have not landed yet fall back to stubs (see ./registry.ts), so this page always runs.
import { PauseControl } from './pauseControl';
import { installLookPreview, prepareLook } from '../render/look/state';
import { chooseLook, phoneChoice } from '../render/look/choice';
import { InkPost } from '../render/ink/post';
import { cemeterySolids } from '../render/world/cemetery';
import { windStartsAt } from '../render/vfx/wind';
import { ThirdPersonCamera, cameraPasses, tunnelHeadroom } from '../core/camera';
import { pocOverlay } from '../core/canvas';
import type { Actor, CharacterView, EnemySpawn, GameEvents, GroundSampler, HudView, InputState, RunView, SimContext, Solid } from '../core/contract';
import type { Vec2, Vec3 } from '../core/math';
import { FIXED_DT } from '../core/contract';
import { angleDiff, boxCenter, yawOf } from '../core/math';
import { AttackSwing, swingTarget } from './attackSwing';
import { Input, emptyInput } from '../core/input';
import { BarredGates } from '../core/barredGates';
import { GateController } from '../core/gates';
import { Loop, type LoopHooks } from '../core/loop';
import { Sim } from '../core/sim';
import * as THREE from 'three';
import { createStage } from '../core/three';
import { createTouchControls } from '../ui/touch';
import { entrance as drawSkipCue } from '../ui/entrance';
import { createAudio, type FootDown } from '../audio';
import { forgetSquads, prepareNav, squadsOf } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import { isEnemyActor } from '../mechanics/shared/enemy';
import { rememberAuthoredZones } from '../mechanics/archer';
import { fireField } from '../mechanics/shared/fire';
import { denseDepth } from '../mechanics/shared/growth';
import { frames, warmUp, type WarmExtra, type WarmVariant } from '../perf/warmup';
import { components } from './registry';
import { EndClock, RunTracker, formatRunTime, levelLink } from './run';
import { HeartTracker, enterWithHearts } from './hearts';
import { HeartBattles } from './battles';
import type { InkCharacterRenderer, UpcomingCharacter } from '../render/characters';
import { createGardenBattle, prepareGardenGate, type GardenBattle } from './gardenBattle';
import { SceneOnlyEntrance, createGardenGroupsBattle, prepareGardenGroupDoors, type GardenGroupsBattle } from './gardenGroups';
import { GARDEN_OPENING_ID, OPENING_TIMES, createGardenOpening, openingFromPlan, openingShogunWalk, overTrigger } from './gardenOpening';
import { GARDEN_SEAL_XZ, gardenOpeningSeenBySave, gardenResumePose, type GardenSeason } from './gardenSeasonSave';
import { GardenIntroShogun } from '../mechanics/boss/master/gardenIntro';
import { GARDEN_BATTLE_GROUP, GARDEN_BATTLE_ON, placeGardenBattle } from '../world/journey/palace/gardenBattle';
import { GARDEN_GROUPS_ON, GARDEN_IDS, classOfGroups, placeGardenGroups } from '../world/journey/palace/gardenGroups';
import { COURT_GATE, COURT_HEAD_SHRINE } from '../world/journey/palace/courtKeepers';
import { PLAYER } from '../mechanics/shared/tuning';
import { LocalLeaderboard, boardKey } from './leaderboard';
import { atDoor, chapterEnd } from './chapter';
import { loadLevel } from './prebuiltLevel';
import { BOOT, fillTarget, type BootStep } from './bootProgress';
import { waitBootVideo, yieldFrame } from './bootYield';
/** Prebuilt level assets by level id (vite.config.ts prebuiltLevels; absent in the dev server and tests). */
declare const __PREBUILT_LEVELS__: Record<string, string> | undefined;
const PREBUILT_LEVELS: Record<string, string> = typeof __PREBUILT_LEVELS__ === 'undefined' ? {} : __PREBUILT_LEVELS__;
import { applyDebugStart, debugSections, resolveDebugStart } from './debugStart';
import { Pickups } from './pickups';
import { Finds } from './finds';
import { ThresholdHeal } from './threshold';
import { GateKeepers, sealsOf, sealSpeaks } from './gateKeepers';
import { BossPowers } from './bossPowers';
import { DoorScreens } from './doorScreens';
import { CrossingHints, footing, pursued } from './crossingHints';
import { BossFights, ShrineTracker, dropInFlightProjectiles, previousShrinePos, healAtShrine, reachedToday, replaceGroups, resolveResumePose, resumePlayer, resumePoint, resumePointsOf, searchReturnPose, resumeAt, routeFacts, type ResumePoint } from './resume';
import { comeBack, pointOf, resetWorld, takeWorldPoint } from './worldReset';
import { debugAllowed, gatedParams, gatedSearch } from './debugGate';
import { statsOn } from '../perf/mobile/statsOn';
import { PACE_30, paceOn } from '../perf/mobile/paceOn';
import { setTrueAmbush, trueAmbushFor } from './whiteAmbush';
import { carryOver, editionToSave, editionsOf, unseenEditions } from './mapEdition';
import { askUpdate } from './updateCard';
import { endLinks, pauseMenu } from './menuWiring';
import { RunStore, applySaveToLevel, bindPageLifecycle, fortGroups, isPractice, levelKey, levelShape, persistableKilled, provenWins, resumePoseOf, type BeatenFort, type LockManagerLike, type ReaderReason, type RunSave, type SavedPose, type SaveStorage } from './runSave';

(window as unknown as { __rnBooted?: boolean }).__rnBooted = true; // game.html's boot watchdog: the module loaded
const stage = createStage(undefined, undefined, false); // no canvas MSAA: InkPost only blits a fullscreen quad to it
// Give an already-started, visible #boot-scene <video> a bounded chance to present its first playing frame before heavy work begins.
await waitBootVideo(document);
await bootStage('shaping the valley…', BOOT.level);
// the prebuilt default level when the build shipped one (prebuiltLevel.ts), else built here as before
const loadingLevel = loadLevel(new URLSearchParams(gatedSearch()), components.buildLevel, PREBUILT_LEVELS);
const touchFirst = matchMedia('(pointer: coarse)').matches;
const useNewLook = chooseLook(new URLSearchParams(location.search), touchFirst);
const loadingLook = useNewLook ? prepareLook(stage.renderer, loadingLevel.then(({level}) => level), touchFirst) : undefined;
const { level, source: levelSource } = await loadingLevel;
await yieldFrame();
// the archers' no-draw zones use the AUTHORED ambush triggers (#423 review): snapshot them before a save reload or a
// debug start prunes level.spawns.enemies (applySaveToLevel / applyDebugStart below)
rememberAuthoredZones(level);
Object.assign(window, { __rnLevelSource: levelSource, __rnLevelAt: performance.now() }); // load diagnostics (perf, tests)
// the end of this build's route, if a later arena stands closed (chapter.ts); read BEFORE a debug start removes bosses
const chapter = chapterEnd(level);
// activation (contract ACTIVATION, Actor.canSleep): far, unaware actors that may sleep are thinned (60–120 m) or skipped
// (beyond 120 m); bosses, their guards, anything engaged or within 60 m update every step. Boss fights are unchanged
// (src/perf/activationTrace.test.ts compares them step by step with it off and on).
// (read here already: the garden's battle has to know of a practice start before the Sim is built. Any ?at= counts, so every debug start does)
const params = gatedParams(location.search);
// &opening=1 (debug builds only): a practice start for the Shogun's opening scene in the temple's garden. Without an ?at= he starts at the foot of the steps, where it begins
// &spring=1 (debug builds only): the same place, but the scene counts as seen, so the garden's first season opens at once
// &summer=1 (debug builds only): spring won, starts at the seal facing summer's gate so summer opens at once
// &autumn=1 (debug builds only): spring+summer won, starts at the seal facing autumn's gate so autumn opens at once
// &winter=1 (debug builds only): spring+summer+autumn won, starts at the seal facing winter's gate so winter opens at once
const springFirst = debugAllowed() && params.get('spring') === '1';
const summerFirst = debugAllowed() && params.get('summer') === '1';
const autumnFirst = debugAllowed() && params.get('autumn') === '1';
const winterFirst = debugAllowed() && params.get('winter') === '1';
if (debugAllowed() && (params.get('opening') === '1' || springFirst || summerFirst || autumnFirst || winterFirst) && !params.has('at')) {
  if (level.barredGates?.some((g) => g.id === COURT_GATE.id)) {
    if (summerFirst || autumnFirst || winterFirst) {
      const { y } = openingFromPlan(level).seal;
      const pose = gardenResumePose(winterFirst ? 3 : autumnFirst ? 2 : 1, y);
      params.set('at', `${pose.pos.x},${pose.pos.y},${pose.pos.z}`);
      if (!params.has('yaw')) params.set('yaw', String(pose.yaw));
    } else {
      const { x, y, z } = boxCenter(openingFromPlan(level).trigger);
      params.set('at', `${x},${y},${z}`);
      if (!params.has('yaw')) params.set('yaw', '0'); // (toward the seal)
    }
  } else console.warn('[debug start] &opening=1 / &spring=1 / &summer=1 / &autumn=1 / &winter=1: this level has no temple court gate (TEMPLE_COURT_ON); starting normally');
}
const PRACTICE = isPractice(params);
// the battle in the temple's garden (gardenBattle.ts), where the level has the garden's people. Its switch is off: then nothing here is touched and `garden` stays null.
// Its gate's leaves leave the level before the Sim takes the solids in: they open and shut as dynamic ones.
// &act=2, &act=3 and &act=4 (practice starts only) preview a later act: act 1 has no wave then, and `opensAt` passes over the acts between
const gardenAct = PRACTICE ? params.get('act') : null;
const noWave = gardenAct === '2' || gardenAct === '3' || gardenAct === '4';
if (/[?&]walk=1\b/.test(location.search)) level.spawns.enemies = level.spawns.enemies.filter((e) => !(e.pos.x > -66 && e.pos.x < 120 && e.pos.z > 833 && e.pos.z < 897)); // NEVER MERGE: &walk=1, the garden without anybody
// In four seasons (gardenGroups.ts) it has a switch of its own, off as well: then that battle takes the place of the first one, and all four doors' leaves leave the level.
const inSeasons = GARDEN_GROUPS_ON.on && level.spawns.enemies.some((e) => e.groupId === GARDEN_BATTLE_GROUP);
if ((springFirst || summerFirst) && !inSeasons) console.warn('[debug start] &spring=1 / &summer=1: the garden is not fought in seasons here (GARDEN_GROUPS_ON); no season opens');
if (inSeasons) placeGardenGroups(level);
else if (GARDEN_BATTLE_ON.acts && level.spawns.enemies.some((e) => e.groupId === GARDEN_BATTLE_GROUP)) placeGardenBattle(level, GARDEN_BATTLE_ON.acts, noWave);
const seasonsSetup = inSeasons ? prepareGardenGroupDoors(level) : null;
const gardenSetup = seasonsSetup ? null : prepareGardenGate(level); // (both battles have the same number: never the two of them)
/** The leaves that stand shut until the battle is made; null: this level has none. */
const gardenLeaves: Solid[] | null = seasonsSetup ? [...Object.values(seasonsSetup.doorSolids).flat(), ...seasonsSetup.shutterSolids, ...seasonsSetup.pagodaSolids] : (gardenSetup?.gateSolids ?? null);
let garden: GardenBattle | null = null; // (made once the world is there to show its gate)
let seasons: GardenGroupsBattle | null = null; // (the same one, where it is fought in seasons)
const sim = new Sim(level, { activation: true });
const cam = new ThirdPersonCamera();
/** The cemetery's three old trees are drawn as part of the graves and never fade: they stop the camera like a wall. */
const graveTrees = cemeterySolids(level.solids);
const lensPasses = (s: Solid): boolean => cameraPasses(s) && !graveTrees?.has(s);
/** Under the thousand gates the lens slips below their beams (drawn, not solid). */
const lensHeadroom = tunnelHeadroom(level.decor) ?? undefined;
const input = new Input(stage.canvas);
// phone / tablet: floating joystick, tap-to-strike, minimal ink buttons (inactive on desktop)
const touch = createTouchControls(input, stage.canvas);
input.camera = cam;

// Debug starts (user: "test the other sections without having to play linearly while debugging locally"): ?at=<section>
// moves the player spawn, skips the bosses behind it and opens their seals. Must run before the player / enemies exist.
// The deployed site ignores every debug parameter and never mounts the menu (debugGate.ts).
const DEBUG_UI = debugAllowed() && (import.meta.env.DEV || params.has('debug'));
const debugStart = resolveDebugStart(params, level, sim.physics);
if (debugStart) applyDebugStart(level, debugStart);

// The run save (user: "Resume from reached village shrines, timer keeps running" · "Reloading the site should start you
// back at the last checkpoint with the latest timer"). One save per level + seed in localStorage; practice starts never
// read or write it (on the public site ?at= and ?skip= are stripped from the address, so such a link is an ordinary run);
// ?newrun (or the pause screen's New run) clears it. Applied to the level like a debug start: BEFORE the
// player, enemies, gates and renderers exist (dead spawns removed, beaten forts' seals open, spent pickups gone).
setTrueAmbush(trueAmbushFor(PRACTICE, params)); // white ninjas unannounced, and arriving in view: off until the hunters come (whiteAmbush.ts)
const storage = ((): SaveStorage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
// one writer at a time (Web Locks): the tab holding `river-ninja.run.<level>.<seed>` saves; others play unsaved
const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks ?? null;
const store = new RunStore(storage, levelKey(params), PRACTICE, locks);
// a fresh run (the save is cleared once this tab is the writer) that saves as it goes; a reload then resumes it. Asked by the
// map-update card, it is for the save the card showed alone: false when another tab has saved since
const NEW_RUN = store.openNewRun(params.get('newrun'));
if (params.has('newrun')) {
  const q = new URLSearchParams(location.search);
  q.delete('newrun');
  history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`);
}
const loaded: RunSave | null = NEW_RUN ? null : store.load();
const savedRun = loaded && provenWins(loaded, level);
// barred gates (Level.barredGates): bars solid from here, so neither the shrine of a run carried onto today's map nor a resume
// pose is ever validated inside one; the saved run's lifted gates start open. Null on a level without any: nothing below runs.
const barred = level.barredGates?.length ? new BarredGates(sim, { opened: savedRun ? (savedRun.opened ?? []) : undefined, putBack: (id, woken) => putKeeperBack(id, woken) }) : null;
// the map has had a big update since this run was saved (mapEdition.ts): the level is built for "Continue" (the run carried
// onto today's map) while a card asks; play waits for the answer, and nothing is saved before it (runLive). "Continue" is saved
// before the card closes, as the run he accepted: else a reload before he appears, seconds later, would ask him again. He may press it
// before this page has the save's lock (it is asked for further down): the card waits for that
const editions = editionsOf(store.key.level);
const unseen = unseenEditions(savedRun, editions);
const route = routeFacts(level, sim.physics);
const saved: RunSave | null = savedRun && carryOver(savedRun, unseen, level, route);
// The world already draws behind the boot veil, before playerSpawn restores the run clock.
windStartsAt(saved?.time ?? 0);
// (no card where neither answer could be kept: the run just goes on, and this page writes nothing)
const answered: Promise<void> = unseen.length && store.canKeep() ? askUpdate(unseen[unseen.length - 1].news, () => playAgain(store.freshRequest()), () => store.keep(saved!)) : Promise.resolve();
// the run's own spawn (a death before any shrine resumes here) and the spawns as at load, for fort groups coming back fresh
const runSpawn = { pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw };
const loadSpawns: EnemySpawn[] = level.spawns.enemies.map((e) => ({ ...e }));
const groups = fortGroups(level, loadSpawns);
const shrineTracker = new ShrineTracker(resumePointsOf(level), sim.physics); // (the physics' dynamic solids: a shut gate blocks the reach)
const fights = new BossFights();
// the heart battles and their wells (Level.battles): before the save takes the members of a battle he has won out of the level
const battles = new HeartBattles(level, saved, {
  sim,
  spawn: (spawns) => components.spawnSome(sim, level, spawns),
  placed: (id) => prevPos.delete(id),
  onStep: (out, ctx) => garden?.onStep(out, ctx),
  onReset: (groupId) => garden?.onReset(groupId),
  onRewind: () => garden?.rewind(),
});
/** Seasons of the garden's battle won in this run. Only the battle in seasons raises it (`onSeasonWon`); with the first one it is carried as it was loaded. */
let gardenSeasons = (winterFirst ? 3 : autumnFirst ? 2 : summerFirst ? 1 : (saved?.gardenSeasons ?? 0)) as 0 | GardenSeason;
/** Is this resume point beyond the temple's gate? */
function pastGarden(id: number | null): boolean {
  const order = resumePointsOf(level).map((c) => c.id), first = order.indexOf(COURT_HEAD_SHRINE.id);
  return id !== null && first >= 0 && order.indexOf(id) >= first;
}
/** With a season won he resumes on the garden's seal, looking at the next season's door, until he has reached a point beyond the temple's gate. */
function sealPoint(): ResumePoint | null {
  if (!gardenLeaves || gardenSeasons === 0 || pastGarden(shrineTracker.last)) return null;
  const { x, z } = GARDEN_SEAL_XZ;
  return { ...gardenResumePose(gardenSeasons, sim.physics.groundHeight(x, z, openingFromPlan(level).seal.y + 1).y), shrineId: shrineTracker.last };
}
const beaten: BeatenFort[] = [];
const killedIds = new Set<number>();
const spentIds = new Set<number>();
let resumedAt: number | null = null; // the resume point `resumePose` belongs to
let point = pointOf(saved, battles.held); // the world at the last save point: what the save says of it, and where a death takes it back to
let pointDue = false; // a save point was reached in this step: the world as the step leaves it
let resumePose: SavedPose | null = null; // the validated pose of the current resume shrine
let spawnYaw = level.spawns.playerYaw; // facing of the next playerSpawn (start / resume)
const hiddenFinds = level.finds?.length ?? 0; // as built: the save takes out those he has
if (saved) {
  applySaveToLevel(level, saved);
  for (const b of saved.beaten) {
    beaten.push(b);
    fights.defeat(b.fortId);
  }
  for (const id of persistableKilled(saved.killed, groups, fights.beaten, battles.held)) killedIds.add(id); // (as applySaveToLevel reads it)
  for (const id of saved.spent) spentIds.add(id);
  shrineTracker.restore(resumeAt(level, saved, route), reachedToday(level, saved.shrines), saved.beaten); // (the same choice with and without a card)
  const pt = sealPoint() ?? resumePoint(level, shrineTracker.last, runSpawn);
  // a pose saved on a level of another shape (a reshaped / stretched journey) is not trusted: the shrine's own position
  const pose = resolveResumePose(sim.physics, pt, shrineTracker.last !== null && shrineTracker.last === saved.shrine ? resumePoseOf(saved, level) : null, runSpawn.pos, previousShrinePos(level, pt.shrineId));
  resumePose = shrineTracker.last !== null ? { ...pose.pos, yaw: pt.yaw } : null;
  resumedAt = shrineTracker.last;
  level.spawns.player = pose.pos;
  level.spawns.playerYaw = spawnYaw = pt.yaw;
}
// after the debug start: the controller snapshots the arena seals into solids at construction
// fort gates close while a shogun is engaged: behind the player, never on him or between him and the camera
const camSeg = { from: cam.target, to: { x: 0, y: 0, z: 0 } };
const gates = new GateController(sim, {
  swing: true,
  ...(barred || gardenLeaves ? { extraSolids: () => [...(barred?.solids() ?? []), ...(garden?.solids() ?? gardenLeaves ?? [])] } : {}),
  camera: () => {
    camSeg.from = cam.target;
    cam.idealEye(camSeg.to);
    return camSeg;
  },
});
barred?.composeWith(() => gates.refresh()); // one owner of the dynamic-solid list
// while the leaves shut they are not solid yet: the lens takes them as shut all the same, and glides in
const doorScreens = new DoorScreens(sim.events, level.forts);

// --- mechanics ---------------------------------------------------------------------------------
const player = components.createPlayer(sim, level);
player.deathPoint = () => resumePose ?? runSpawn.pos; // (the net asks where a death would put him; it keeps no copy)
const pickups = Pickups.of(level);
// the hidden shurikens: his at once and for the whole run, whatever a death takes back. Combat hears every maximum from here
const finds = Finds.of(level, saved, hiddenFinds);
sim.events.on('maxShurikenUp', (e) => components.setShurikenMax(e.shurikenMax, e.gained));
// each mini-boss's ability is the player's the moment the boss falls, with full hearts. A practice start has those of the
// bosses it skipped, a saved run those of every boss it has beaten; they stay granted across deaths and reloads.
const powers = new BossPowers(sim.events, () => sim.actors);
if (debugStart) powers.skip(level, debugStart.fortsBefore, player);
if (saved) powers.resume(saved, player);
// the full heal at the Shogun's doors (BarredGate.heal): it hears every lift, so it is built before barred.restore()
const thresholdHeal = new ThresholdHeal(level, sim.events, sim.physics);
// the hint at a crossing that needs a power (Level.crossings): when it shows, and which are crossed
const crossings = new CrossingHints(level.crossings ?? [], sim.events, saved?.crossed);
components.spawnEnemies(sim, level);
const worldSpawns: EnemySpawn[] = level.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } })); // everyone this page started with
// what opens the shut gate before him: its keepers with their marks, a court to clear, or the boss whose seal it is
const keepers = new GateKeepers(barred?.facts() ?? [], () => sim.actors, sim.physics, saved?.reached, sealsOf(level), sealSpeaks((fortId) => gates.isSealed(fortId), fights));
// build the enemies' pursuit navigation graph now (≈ 250–350 ms) instead of inside the first chase (a visible hitch)
await bootStage('planting the forest…', BOOT.scene);
prepareNav(sim.physics);
await yieldFrame();
// burning ground (boss fire, the player's Fire ability): one registry per Sim; the game passes its views to the VFX
const fire = fireField(sim.physics);
// The run (user: "You defeat the following bosses in a run without dying."): timer + kills + bosses; a death ends it.
// The leaderboard is descoped: the end screen offers "Share on X" with the score + a link to the game. The public link
// is the published River artifact: set VITE_GAME_URL at build time (defaults to this page).
// A scored run's link carries its seed, so a reader plays the same level; practice params never travel.
const GAME_URL = levelLink((import.meta.env.VITE_GAME_URL as string | undefined) || location.origin + location.pathname, params);
// Death beat (user: "you should watch your character fall / ragdoll from the final hit and then 'Fallen' comes over the
// screen"): after the killing blow the world keeps running for FALL_BEAT s (sim time) and the camera follows the body;
// only then does the run end and the end screen fade in.
const FALL_BEAT = 2.2;
// a death no longer ends the run: it is counted, the clock keeps running, and the player resumes at the last shrine
// the local leaderboard (user: "a self-leaderboard that gets stored locally on the users browser … track clear times,
// with # of kills and # of deaths"): one board per level + seed; a practice start is never recorded
const board = PRACTICE ? undefined : new LocalLeaderboard(storage, boardKey(levelKey(params)));
const run = new RunTracker(sim.events, () => player.id, () => GAME_URL, undefined, FALL_BEAT, { resumeOnDeath: true, board });
// the end screen's two links, Play again and Share (menuWiring.ts)
const links = endLinks({ playAgain: () => playAgain() });
/** A fresh run, never a resume: the ?newrun path (loads no save; a reader tab can't clear another tab's save, and doesn't). */
function playAgain(newrun = '1'): void {
  const q = new URLSearchParams(location.search);
  q.set('newrun', newrun);
  location.assign(`${location.pathname}?${q}${location.hash}`);
}
// his hearts (hearts.ts): four, one more for each well he has drunk from, and more from kills or from each mini-boss he has beaten, as its
// two switches say; a saved run keeps what kills had given it. Kills are the run's unique ones (RunTracker's counted spawn ids: a respawned
// enemy re-killed or a runtime actor never counts). The RunTracker's own `hit` listener runs first (it subscribed first), so `uniqueKills`
// already includes this kill.
const hearts = HeartTracker.of(PLAYER.hearts, saved, () => powers.count, { wells: () => battles.hearts });
// ?kills=N, a practice start only: he arrives with the heart pips N earlier kills would have earned (none with KILLS_GIVE_HEARTS off), full
const priorKills = debugStart ? Math.max(0, Math.floor(Number(params.get('kills'))) || 0) : 0;
sim.events.on('hit', (e) => {
  if (!e.killed || e.attackerId !== player.id) return;
  const up = hearts.onKills(run.uniqueKills + priorKills);
  if (up) sim.events.emit('maxHealthUp', up);
});
// At the run's end: free the mouse (share link clickable), stop pointer-lock capture clicks, retire the touch layer, and
// let a fresh tap / click anywhere on the view restart (the DOM share link sits outside the canvas, so it never restarts).
let runEnded = false;
// A restart needs a FRESH press made after a short guard (the killing blow's own click / a press latched before the
// guard ends must not restart): listeners are attached only once the guard has passed, so only new events count.
const RESTART_GUARD_MS = 400;
const RESTART_KEYS = new Set(['KeyR', 'KeyE', 'Space']);
const endClock = new EndClock();
// the share link appears with the end screen's score (HUD fade ≈ 0.55–1 s after runEnd), not before: hidden = not focusable.
// Same clock as the HUD's fade (the render frame deltas), so a stalled frame can't show the link before the score.
sim.events.on('runEnd', ({ result }) => {
  if (result.completed) store.finish(); // a completed run is over (only if this tab still owns it): the next visit starts fresh
  runEnded = true;
  world.endRun?.(result.completed);
  input.dispose(); // stop capturing keys (Tab focuses the share link again); restart has its own listeners below
  input.pointerLock = false;
  if (document.pointerLockElement) document.exitPointerLock();
  touch.dispose();
  // a NEW press after the end screen is up (the killing blow's own click / tap must not restart instantly)
  setTimeout(() => {
    stage.canvas.addEventListener('pointerdown', () => playAgain(), { once: true });
    window.addEventListener('keydown', (e) => {
      if (RESTART_KEYS.has(e.code) && !e.repeat) playAgain();
    });
  }, RESTART_GUARD_MS);
});
cam.snap(player.pos, level.spawns.playerYaw);

// --- renderers ---------------------------------------------------------------------------------
// the sim time an in-step event belongs to (the end of that step; slow-motion steps are shorter than FIXED_DT)
let stepDt = FIXED_DT;
if (loadingLook) await loadingLook;
const world = components.createWorldRenderer();
if (gardenLeaves) level.solids.push(...gardenLeaves); // (the world draws the garden's doors from the level, so they are in it for this one call)
world.init(level, stage.scene, stage.renderer, sim.events, () => sim.time + stepDt); // same event clock as chars / VFX
if (gardenLeaves) level.solids.splice(level.solids.length - gardenLeaves.length);
if (gardenSetup) {
  garden = createGardenBattle({
    sim,
    setup: gardenSetup,
    battles,
    spawn: (spawns) => components.spawnSome(sim, level, spawns),
    placed: (id) => prevPos.delete(id),
    onGateChange: (open) => world.setBerserkerGateOpen?.(open),
    onPagodaLit: (lit) => world.setPagodaLit?.(lit),
    seen: saved?.seenEntrances,
    opensAt: noWave ? Number(gardenAct) : undefined,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
}
if (seasonsSetup) {
  garden = seasons = createGardenGroupsBattle({
    sim,
    setup: seasonsSetup,
    battles,
    spawn: (spawns) => components.spawnSome(sim, level, spawns),
    placed: (id) => prevPos.delete(id),
    onDoorChange: (group, state) => world.setGardenDoorOpen?.(group, state),
    onShutterChange: (state) => (world as { setGardenShutterOpen?: (s: boolean | 'closing') => void }).setGardenShutterOpen?.(state),
    onPagodaOpen: (state) => (world as { setPagodaOpen?: (s: boolean | 'closing') => void }).setPagodaOpen?.(state),
    onPagodaLit: (lit) => world.setPagodaLit?.(lit),
    wonSeasons: gardenSeasons,
    onSeasonWon: (won) => {
      gardenSeasons = won;
      saveDue = true; // (he is healed: written at the end of this very step)
    },
    seen: saved?.seenEntrances,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  });
}
// THE SHOGUN's OPENING SCENE (gardenOpening.ts). He sits on the seal and the temple's gate is told to stand open, until the player stands at the foot of the steps. Then Shots A to D play
// while time stands still, and the battle opens its first act in the step after them. He is a picture (GardenIntroShogun): no actor of the sim, no bar, no target.
const courtGate = level.barredGates?.find((g) => g.id === COURT_GATE.id);
const openingPlaces = courtGate ? openingFromPlan(level) : null;
const openingPast = springFirst || summerFirst || autumnFirst || winterFirst || gardenOpeningSeenBySave(saved) || battles.held.won.has(GARDEN_BATTLE_GROUP) || !!saved?.opened?.includes(COURT_GATE.id) || pastGarden(shrineTracker.last);
const introShogun = openingPlaces && !openingPast
  ? new GardenIntroShogun({ seal: openingPlaces.seal, gate: openingPlaces.gate, walk: openingShogunWalk(openingPlaces.gate), times: { endAt: OPENING_TIMES.d } })
  : null;
/** Entrance controller for the garden: uses the battle's controller when active, or one for the Shogun's scene alone in a garden without a battle: after it the camera is back behind the player, and no gate opens. */
const sceneEntrance = garden?.entrance ?? (openingPlaces ? new SceneOnlyEntrance({ seen: saved?.seenEntrances, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches }) : null);
/** Only the picture: the bars themselves are solid throughout (BarredGates). */
function tellCourtGate(e: Pick<GameEvents['barredGateShut'], 'state' | 'shutIn' | 'restored'>): void {
  if (courtGate) sim.events.emit('barredGateShut', { gateId: courtGate.id, pos: boxCenter(courtGate.bar[0]), ...e });
}
const gardenOpening = sceneEntrance && openingPlaces
  ? createGardenOpening(sceneEntrance, {
      trigger: openingPlaces.trigger,
      shots: openingPlaces.shots,
      shogunId: introShogun?.id,
      alreadyPast: openingPast, // (its id goes into the seen ones, and so into the save)
      onGateShut: () => tellCourtGate({ state: 'shutting', shutIn: 0.6 }),
      // (with a battle its first season opens in the step after this; without one nothing follows)
      onStartSpring: () => introShogun?.skip(sim.events), // (gone, also when it was cut short)
    })
  : null;
/** He sits on the seal, and the scene may begin. */
let openingDue = false;
/** At the load, and again after a death that came before the scene. */
function armOpening(): void {
  gardenOpening?.resetAttempt();
  openingDue = !!introShogun && !!sceneEntrance && !sceneEntrance.seen.has(GARDEN_OPENING_ID) && !battles.held.won.has(GARDEN_BATTLE_GROUP);
  if (!openingDue) return;
  introShogun?.reset();
  tellCourtGate({ state: 'open', restored: true });
}
armOpening();
/** Once per step, before the battles': does the scene begin? `held`: the battles wait in this step, for it begins, or he is over the foot of the steps and not on his feet yet. */
function stepOpening(dt: number, free: boolean): { begins: boolean; held: boolean } {
  if (!openingDue || !openingPlaces || !gardenOpening) return { begins: false, held: false };
  introShogun?.step(dt, null, sim.events);
  if (!overTrigger(openingPlaces.trigger, player.pos)) return { begins: false, held: false };
  const { grounded } = player.view();
  const ready = !garden || gardenState() === 'waiting';
  const begins = free && player.alive() && ready && gardenOpening.checkTrigger(player.pos, grounded);
  if (begins) openingDue = false;
  return { begins, held: begins || !free || !grounded };
}
const gardenState = () => battles.list().find((b) => b.groupId === GARDEN_BATTLE_GROUP)?.state;
/** The battle has begun without the scene (he came in another way, or threw from the terrace): nobody meditates in the middle of a fight. */
function lapseOpening(): void {
  const state = openingDue ? gardenState() : undefined;
  if (state !== 'fighting' && state !== 'won') return;
  openingDue = false;
  introShogun?.skip(sim.events);
  tellCourtGate({ state: 'shut' });
}
await yieldFrame();
sim.events.on('gate', ({ fortId, closed, seal, closeIn }) =>
  seal ? world.setSealOpen?.(fortId) : closeIn !== undefined ? world.setGateClosing?.(fortId, closeIn, sim.time) : world.setGateClosed?.(fortId, closed),
);
const chars = components.createCharacterRenderer();
let nextPeople: readonly UpcomingCharacter[] | undefined, toPrepare: readonly UpcomingCharacter[] | undefined;
chars.init(stage.scene);
chars.attach?.(sim.events, () => sim.time + stepDt); // teleport / abilityUsed: the Phase launch and the Fire release, for the player's pose
await yieldFrame();
const vfx = components.createVfx();
/** The sim's events, without the alarm of whoever comes in with an entrance: no "!" is drawn for him. */
const vfxEvents = garden
  ? (Object.assign(Object.create(sim.events), {
      on: <K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): (() => void) =>
        sim.events.on(type, type !== 'awareness' ? fn : (e: GameEvents[K]) => {
          const { enemyId, level: now } = e as GameEvents['awareness'];
          if (now !== 'alert' || !garden?.entranceActors.has(enemyId)) fn(e);
        }),
    }) as typeof sim.events)
  : sim.events;
vfx?.attach(vfxEvents, () => sim.time + stepDt); // same event clock as the characters: the Berserk eruption peaks on the brace frame
vfx?.init(stage.scene, stage.camera);
await yieldFrame();
const groundSampler: GroundSampler = (x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5);
  return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
};
// VFX samples the ground on hot frames (hit spills, charge scuffs, the Empress's charge mark): give it an allocation-free
// sampler that REUSES its result object, valid until the next call (the VFX copies y / normal at once and keeps no
// reference). Characters keep the plain sampler above.
const vfxGround = { y: 0, normal: { x: 0, y: 1, z: 0 } };
const vfxGroundHit: { y: number; solid: import('../core/contract').Solid | null } = { y: 0, solid: null };
const vfxGroundSampler: GroundSampler = (x, z, nearY) => {
  const g = sim.physics.groundHeight(x, z, nearY + 0.5, vfxGroundHit);
  vfxGround.y = g.y;
  if (g.solid) {
    vfxGround.normal.x = 0;
    vfxGround.normal.y = 1;
    vfxGround.normal.z = 0;
  } else sim.physics.terrain.normalInto(x, z, vfxGround.normal);
  return vfxGround;
};
vfx?.setGroundSampler?.(vfxGroundSampler);
vfx?.setLevel?.(level); // weather: falling snow by altitude (Backdrop.snow)
vfx?.setPhysics?.(sim.physics); // live occlusion for area effects (the Fire burst draws only where it can hit)
vfx?.setWeatherCover?.(world.weatherCover?.() ?? [], world.snowOnSurface?.bind(world));
vfx?.setGardenSeasons?.(world.gardenSeasons?.());
chars.setGroundSampler?.(groundSampler);
const hud = components.createHud();
hud?.attach(sim.events, () => sim.time + stepDt, () => sim.time); // events stamp the step's end; renders measure on committed sim time
let drawn: readonly CharacterView[] = []; // everybody as in the picture now drawn: a knight's blow from above and his steps are heard from it
// only listens; opens the device once this stretch of the boot is done (≈ 0.3 s of main thread, better spent while the driver links
// the shaders started below); fetches nothing before load() (after the first picture, at the end of the boot)
const sound = createAudio({ seen: (id) => { for (const v of drawn) if (v.id === id) return v; return undefined; }, events: sim.events, level, physics: sim.physics, playerId: () => player.id, growth: (p) => denseDepth(sim, p), overWater: () => (player.view().motorAnim ?? player.view().anim) === 'waterSkim', snowOn: (x, y, z) => world.snowOnSurface?.(x, y, z) ?? false, openLater: true });
const post = components.createPost();
stage.onResize((w, h, dpr) => post?.setSize(w, h, dpr));
// PARALLEL SHADER COMPILE (perf, load time: the first frames behind the boot veil compiled every program synchronously,
// ≈ 0.5 s of main-thread link waits in three's getUniforms). Start every program the scene has now (world, characters,
// VFX) with compileAsync: it issues the compiles and, where the browser has KHR_parallel_shader_compile, lets the driver
// link them on its own threads while the boot goes on; elsewhere it still resolves once they are done. Until it
// resolves, and only while the veil is up (awaitingStart), the loop skips the scene draw (the sim, world.update and the
// overlay still run), so no frame blocks on a half-linked program. Bounded: a compile that never resolves stops gating
// after SCENE_COMPILE_CAP_MS, and any failure just falls back to drawing (today's behaviour).
// Programs are compiled for the render target bound at the time, and the ink post draws the scene into an off-screen
// target (linear output, no tone mapping: different programs from the canvas's), so both compiles here (this one and
// the warm-up's) run with an off-screen target bound whenever the post is on (asPostTarget).
const SCENE_COMPILE_CAP_MS = 8000;
const compileTarget = post ? new THREE.WebGLRenderTarget(1, 1) : null;
function asPostTarget<R>(fn: () => R): R {
  const prev = stage.renderer.getRenderTarget();
  stage.renderer.setRenderTarget(compileTarget);
  try {
    return fn();
  } finally {
    stage.renderer.setRenderTarget(prev);
  }
}
let sceneCompiled = false;
let sceneCompileTimedOut = false; // the driver never settled the early compile: the warm-up's own compile is then not awaited
/** `p`, or undefined after `ms` (whichever first): a compile that never settles must never hold the boot */
const capped = <T,>(p: Promise<T>, ms: number, onTimeout?: () => void): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>((r) => {
    timer = setTimeout(() => {
      onTimeout?.(); // only if `p` has not settled first (the timer is cleared when it does)
      r(undefined);
    }, ms);
  });
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer));
};
const sceneCompile: Promise<void> = (() => {
  try {
    const p = typeof stage.renderer.compileAsync === 'function' ? asPostTarget(() => stage.renderer.compileAsync(stage.scene, stage.camera)) : null;
    if (!p) return Promise.resolve();
    return capped(p, SCENE_COMPILE_CAP_MS, () => (sceneCompileTimedOut = true)).then(() => undefined);
  } catch (e) {
    console.warn('parallel shader compile skipped:', e);
    return Promise.resolve();
  }
})()
  .catch((e) => console.warn('parallel shader compile failed:', e))
  .finally(() => (sceneCompiled = true));

let slowT = 0;
let slowScale = 1;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  if (run.falling || deathSlowT > 0) return; // the death beat owns time
  slowScale = e.scale;
  slowT = e.duration;
});
// the killing blow lands in slow motion so the fall reads (real seconds at 0.4×), then the beat plays at full speed.
// Its own timer: combat's hit-stop `timeScale` for the same lethal hit is emitted AFTER playerDied and must not replace it.
let deathSlowT = 0;
sim.events.on('playerDied', () => {
  deathSlowT = 0.6;
  slowT = 0;
});
// the killing blow's direction, so the body falls away from it (CharacterView.deathDir)
let deathDir: Vec3 | undefined;
sim.events.on('hit', (e) => {
  if (e.killed && e.targetId === player.id) deathDir = { ...e.dir };
});
sim.events.on('playerRespawn', () => (deathDir = undefined));

// Ink-swipe entrance (user: "When you spawn in, you spawn in via an ink swipe"): at game start and after every
// checkpoint respawn the player fades in (CharacterView.presence 0 → 1) while VFX draws the swipe; input is held.
const SPAWN_DURATION = 0.85;
let spawnT = 0;
/**
 * BOOT PROGRESS on the veil (game.html's #boot-stage line): show what the next long step is, then let the browser paint
 * it before that step blocks the main thread (two animation frames: the first runs before the paint, the second after
 * it). A hidden tab gets no frames, so there it waits 50 ms at most; a visible one 1 s at most, so loading never stalls.
 * The steps: the level build (≈ 3 s), the scene and the enemies' paths (≈ 1.3 s), the character models, the GPU warm-up.
 * The ink stroke under the title (game.html #boot-fill) fills toward each step's share as the step starts, over its
 * typical length (bootProgress.ts), and completes when the player steps out of the ink swipe.
 */
function bootStage(text: string, step?: BootStep): Promise<void> {
  const line = document.getElementById('boot-stage');
  if (line) line.textContent = text;
  if (step) bootFill(step.to, step.ms);
  return new Promise((done) => {
    const t = setTimeout(done, document.visibilityState === 'hidden' ? 50 : 1000);
    requestAnimationFrame(() => requestAnimationFrame(() => (clearTimeout(t), done())));
  });
}
function bootFill(to: number, ms: number): void {
  const f = document.getElementById('boot-fill');
  if (!f) return;
  const next = fillTarget(Number(f.dataset.to), to); // forward only (game.html's first creep may land after a step)
  if (next === null) return;
  f.dataset.to = String(next);
  f.style.transitionDuration = `${ms}ms`;
  f.style.transform = `scaleX(${next})`;
}
function hideBootVeil(): void {
  bootFill(1, 250);
  const v = document.getElementById('boot-veil');
  if (!canHideBootVeil(v)) return;
  v.style.opacity = '0';
  v.style.pointerEvents = 'none';
  setTimeout(() => v.remove(), 700);
}
let awaitingStart = true; // until the character models have loaded: hold input, keep the player invisible
function playerSpawn(reason: 'start' | 'respawn'): void {
  if (reason === 'start') {
    // the run clock starts as the player steps out of the ink swipe; a practice start counts the bosses it skipped,
    // so beating the next one (e.g. the Shogun from ?at=arena4) still reaches the victory screen
    run.start(debugStart?.fortsBefore ?? 0);
    if (saved) {
      run.restore(saved); // the timer continues from the saved time; kills, deaths and bosses carry on
      const pt = sealPoint() ?? resumePoint(level, shrineTracker.last, runSpawn);
      if (pt.name) toast(pt.name);
    }
    if (saved) barred?.restore(); // behind the boot veil: gates opened at this load are drawn already open
    point = { ...point, opened: barred?.openedIds() ?? [] };
    runLive = true;
    if (unseen.length) saveDue = true; // "Continue" was chosen: the save is on today's edition from here, so the card is not shown again
    if (store.role === 'reader') readerNotice(store.readerReason);
    else if (store.refused) readerNotice('unsupported'); // (his "Continue" could not be stored: a full storage)
    hideBootVeil();
    menu.startCount(); // the live count joins once the game is running, never during the load
  }
  awaitingStart = false;
  spawnT = SPAWN_DURATION;
  sim.events.emit('playerSpawn', { pos: { ...player.pos }, yaw: spawnYaw, reason, duration: SPAWN_DURATION });
  // the hearts he has earned (a restored run's counted kills came back with run.restore above; a practice start brings its own count,
  // `?kills=`): full at a page's start
  enterWithHearts(hearts, run.uniqueKills + priorKills, reason, player, sim.events);
  sim.events.emit('maxShurikenUp', { shurikenMax: finds.max, gained: false }); // and his hand is full, with the finds he has
}
sim.events.on('playerRespawn', () => playerSpawn('respawn'));

// --- run save + resume -------------------------------------------------------------------------
let runLive = false; // the run clock has started (and a saved run is restored): only then may the save be written
let saveDue = false;
sim.events.on('bossEngaged', (e) => fights.engage(e.fortId, e.enemyId));
sim.events.on('bossDisengaged', (e) => fights.disengage(e.fortId));
sim.events.on('bossDefeated', (e) => {
  if (fights.beaten.has(e.fortId)) return;
  fights.defeat(e.fortId);
  beaten.push(e.boss ? { fortId: e.fortId, boss: e.boss } : { fortId: e.fortId });
  // his arena's exit is the resume point from this step on, whether or not the player outlives him (Checkpoint.bossExit)
  if (shrineTracker.fell(e.fortId)) {
    pointDue = true;
    savedNoteT = SAVED_NOTE_S;
  }
  saveDue = true;
});
sim.events.on('hit', (e) => {
  if (e.killed && e.targetId !== player.id && e.targetId < 10_000) killedIds.add(e.targetId);
});
sim.events.on('pickup', (e) => spentIds.add(e.id));
sim.events.on('playerDied', () => (saveDue = true)); // after the RunTracker counted it (it subscribed first)

/** A save point was reached: the world stands from here on (an enemy who fell in this very step stays dead). */
function takePoint(): void {
  if (!pointDue) return;
  pointDue = false;
  point = takeWorldPoint(sim.actors, [...killedIds, ...keepers.fallenIds()], groups, fights.beaten, barred?.openedIds() ?? [], spentIds, battles.held);
}

function buildSave(): RunSave {
  const r = run.snapshot();
  const k = store.key;
  return {
    v: 1,
    level: k.level,
    seed: k.seed,
    shrine: shrineTracker.last,
    shrines: shrineTracker.reached(),
    pose: resumePose,
    time: r.time,
    kills: r.kills,
    deaths: r.deaths,
    bosses: r.bosses,
    beaten: [...beaten],
    rung: [],
    abilities: powers.abilities(),
    killed: [...point.killed],
    counted: r.counted,
    spent: [...point.spent],
    ...hearts.saved(),
    ...(barred ? { opened: [...point.opened] } : {}),
    ...(keepers.reachedIds().length ? { reached: keepers.reachedIds() } : {}),
    savedAt: 0,
    shape: levelShape(level),
    edition: editionToSave(saved, editions),
    ...(crossings.crossedIds().length ? { crossed: crossings.crossedIds() } : {}), // (also those of a map without any)
    ...finds.saved(), // (as they are now, not as at the save point)
    ...battles.saved(), // (the same)
    seenEntrances: garden?.entrance.seenIds() ?? saved?.seenEntrances, // (the same)
    ...(gardenSeasons > 0 ? { gardenSeasons } : {}),
  };
}
function writeSave(): void {
  if (!runLive || !run.running) return; // never before the restore (it would save a zeroed clock), never after the end
  store.write(buildSave()); // deduped: an unchanged snapshot is not rewritten
}
// unload flushes always land when anything changed (no time throttle: a reload right after an event save must keep the
// newer clock, kills and pickups)
// pagehide: the final flush, then the lock goes (the next page becomes the writer); a bfcache restore reloads (never resumed)
bindPageLifecycle(window, store, () => writeSave(), () => location.reload());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') writeSave();
});
const readerNotice = (reason: ReaderReason | null) =>
  toast(
    reason === 'unsupported'
      ? 'Progress isn’t saved in this browser'
      : NEW_RUN
        ? 'A new run here, but another tab holds this run: progress here isn’t saved'
        : 'This run continues in another tab; progress here isn’t saved',
  );
// (the lock answers during loading, behind the boot veil: show the notice once the run starts)
store.onReader = (reason) => runLive && readerNotice(reason);
store.onConflict = () => {
  // the previous writer saved after this page read the save: start again from the newest one (before the run starts)
  if (!runLive) location.reload();
  else toast('This run moved on in another tab; progress here isn’t saved');
};
store.acquire().catch(() => undefined); // (never rejects: every lock failure turns read-only with the notice)

/** A resume point was reached: its validated pose goes into the save. */
function resumeFrom(id: number): void {
  resumedAt = id;
  const pt = resumePoint(level, id, runSpawn);
  const pose = resolveResumePose(sim.physics, pt, null, runSpawn.pos, previousShrinePos(level, pt.shrineId));
  resumePose = { ...pose.pos, yaw: pt.yaw };
}
/** s after a mini-boss's fall: the message of his power has gone by then. */
const SAVED_NOTE_S = 4;
let savedNoteT = 0;
/** "Run saved", once the power's message is gone; not where nothing is saved (a practice start, another tab's run) or while he
 *  is down (the resume says where he is). */
function stepSavedNote(dt: number): void {
  if (savedNoteT <= 0 || (savedNoteT -= dt) > 0) return;
  if (store.role === 'writer' && player.alive()) toast('Run saved');
}
const hasBoss = (fortId: number) => groups.some((g) => g.fortId === fortId && loadSpawns.some((s) => s.id === g.bossSpawnId));
const inBossFight = () => fights.inFight(player.pos, level.forts, hasBoss);

/** Reach check, once per step: a living, grounded player outside any boss fight, with a shrine in reach (`shrineInReach`:
 *  within 4 m, about level with it, no barrier between them) or inside one of its zones. */
function stepShrines(): void {
  const v = player.view();
  const inFight = inBossFight();
  const before = resumedAt;
  const cp = shrineTracker.step({ pos: player.pos, alive: player.alive(), grounded: v.grounded }, inFight);
  // the step's one choice: a shrine reached and any boss's exit alike, the last of them on the route
  if (shrineTracker.last !== null && shrineTracker.last !== before) resumeFrom(shrineTracker.last);
  if (!cp) return;
  sim.events.emit('checkpoint', { id: cp.id, pos: { ...cp.pos } });
  pointDue = true;
  const healed = healAtShrine(player, sim.events) > 0; // the first reach of each shrine in a run
  toast(`${cp.name ?? 'Shrine reached'}${healed ? ' · hearts restored' : ''}`);
  saveDue = true;
}

/** The world as it stood at the last save point (worldReset.ts), before he is put there. */
function rewind(si: SimContext['input']): void {
  const back = resetWorld<SimContext, Actor>(sim, point, worldSpawns, groups, fights.beaten, [...fights.engaged].map(([fortId, enemyId]) => ({ fortId, enemyId })), sim.context(si, FIXED_DT), {
    forget: () => {
      forgetSquads(sim.physics); // (a sprung ambush, held tokens, known bodies)
      forgetWhites(sim.physics); // (who pursues him, strikes kept for one another)
      dropInFlightProjectiles(sim); // nothing released in the previous life lands in this one
      fire.clear(sim.context(si, FIXED_DT)); // nor does its burning ground
      prevPos.clear(); // (drawn at their posts at once, not sliding there)
      keepers.forget(); // (a court's last one, hidden again, has his ten seconds again)
      battles.rewind(); // every battle not won starts anew
    },
    shut: (opened) => barred?.reset(opened) ?? [],
    refill: (spent) => pickups.reset(spent),
    spawn: (spawns) => components.spawnSome(sim, level, spawns),
    settle: () => {
      seasons?.settle(); // (first: the keepers of the seasons he has won hold no gate)
      barred?.restore();
    },
  }, battles.held);
  components.forgetKills(garden ? [...back, ...garden.latecomers] : back); // a stealth kill or a finisher on one who came back heals him again (score and hearts: never twice)
  killedIds.clear();
  for (const id of point.killed) killedIds.add(id);
  spentIds.clear();
  for (const id of point.spent) spentIds.add(id);
  armOpening();
}

/** A gate's keeper who is lost (fallen through the world, stuck, or cut off from his post) comes back to it, fresh, by the
 *  respawn a resume uses. Alert if he had been woken, or with the player within 20 m of the post; else asleep. */
function putKeeperBack(id: number, woken: boolean): boolean {
  const s = loadSpawns.find((e) => e.id === id);
  const pos = s && searchReturnPose(sim.physics, s.pos);
  if (!s || !pos) return false;
  const ctx = sim.context(emptyInput(), FIXED_DT);
  const squads = squadsOf(sim.physics);
  replaceGroups<SimContext, Actor>(sim, new Set([id]), new Set(), [], ctx, {
    release: (one) => {
      for (const sq of squads) {
        sq.release(one);
        sq.members.delete(one);
      }
    },
    emitDisengage: () => undefined,
    spawnFresh: () => components.spawnSome(sim, level, [{ ...s, pos: { ...pos } }]),
  });
  prevPos.delete(id); // (drawn at his post at once, not sliding there)
  const back = sim.actors.find((a) => a.id === id);
  if (back && isEnemyActor(back) && (woken || Math.hypot(player.pos.x - pos.x, player.pos.z - pos.z) <= 20)) back.notice(ctx, { ...player.pos }, 'group');
  return !!back;
}

/** After the death beat: the world of the last save point, and he at it (or at the run's spawn), abilities kept, fully restored. */
function resumeAfterDeath(si: SimContext['input']): void {
  rewind(si); // (first: his place is validated against the gates that are shut again)
  const pt = sealPoint() ?? resumePoint(level, shrineTracker.last, runSpawn);
  const stored = shrineTracker.last !== null ? resumePose : null;
  const pose = resolveResumePose(sim.physics, pt, stored, runSpawn.pos, previousShrinePos(level, pt.shrineId));
  if (shrineTracker.last !== null) resumePose = { ...pose.pos, yaw: pt.yaw };
  spawnYaw = pt.yaw;
  const ctx = sim.context(si, FIXED_DT);
  // respawn() emits `playerRespawn` with the resume pose on sim.events (enemies stand down on it; our handler above
  // starts the ink-swipe spawn facing spawnYaw); restore() refills HP, shurikens and ability charges; the hazard-return
  // anchors (shore, last safe ground, checkpoint) move to the resume pose
  resumePlayer(player, pose.pos, ctx, pt.pos);
  cam.snap(player.pos, pt.yaw);
  if (pt.name) toast(pt.name);
  saveDue = true;
}

/** Five seconds in stone and his net found no place: back as a death puts him back, but unhurt and with no death counted. */
function freeFromStone(si: SimContext['input']): void {
  const hp = player.hp();
  comeBack({ due: pointDue, gates: () => barred?.step(), point: takePoint, rewind: () => resumeAfterDeath(si) });
  player.keepHearts?.(hp); // (the way back fills them: he gains none by it)
  toast(shrineTracker.last !== null ? 'You were stuck · back at the last shrine' : 'You were stuck · back at the start');
}

// dev / ?debug only: drive a death and read the save from a headless check (window.__rnRun.kill() / .save())
if (DEBUG_UI)
  (window as unknown as { __rnRun?: unknown }).__rnRun = {
    kill: () =>
      player.receiveHit(
        { attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: -3 }, pos: { ...player.pos }, heavy: true },
        sim.context(emptyInput(), FIXED_DT),
      ),
    save: () => buildSave(),
    stored: () => new RunStore(storage, levelKey(params), false).load(),
    role: () => store.role,
    events: sim.events,
  };

// a brief game-side toast (shrine names); the ink HUD has no slot for it yet
const toastEl = document.createElement('div');
toastEl.className = 'rn-toast';
toastEl.style.cssText =
  'position:fixed;left:50%;top:16%;transform:translateX(-50%);font:italic 26px Georgia,serif;color:#151515;background:rgba(242,238,228,.72);padding:6px 22px;border-radius:3px;pointer-events:none;z-index:25;opacity:0;transition:opacity .5s';
document.body.appendChild(toastEl);
let toastTimer = 0;
function toast(text: string): void {
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.style.opacity = '0'), 2600);
}

// What lies over the pause sheet: New run, More games, the live count, and the menu cue (menuWiring.ts).
const menu = pauseMenu({
  newRun: () => {
    store.clear(); // closed: the reload's pagehide must not write this run back
    location.reload();
  },
  sound: sound.settings,
});
const colourMenu = document.querySelector<HTMLElement>('.rn-sound');
if (touchFirst && colourMenu && new URLSearchParams(location.search).has('look')) phoneChoice(colourMenu, useNewLook);
else if (loadingLook && post instanceof InkPost) post.installColours(stage.renderer, colourMenu);

let paused = false;
let visualTime = 0; // keeps snow, petals, leaves, water, smoke, fires, banners, and idle cloth/scarf breathing during every entrance (Captain 4e93e88f)
let openingHudAlpha = 1; // fades the HUD smoothly out during the Shogun's opening scene (A–E) and back in when control returns
let entranceReturnHold = false; // stays true for the single return frame after any entrance ends until the next sim step runs
let debugTag: HTMLDivElement | null = null;
const prevPos = new Map<number, { x: number; y: number; z: number }>();
/** A finger on the screen skips an entrance that may be skipped, with the next step. */
let tapSkip = false;
if (garden) window.addEventListener('pointerdown', (e) => {
  if ((e.target as Element | null)?.closest?.('.rn-touch-pause')) return; // (the Menu button opens the menu, and skips nothing)
  if (e.pointerType !== 'mouse' && garden?.entrance.skippable) tapSkip = true;
}, { capture: true });

// Esc opens the menu (user: "the esc menu"; "add a subtle, esc to see menu cue on the bottom left"). With the mouse
// captured, the browser spends Esc on releasing it (the page never sees that keypress), so losing the pointer lock
// mid-run opens the pause sheet: one Esc, menu up. Esc / Tab / P (or clicking back into the view) resumes.
// ONE place decides pause for the keys and the mouse lock alike (Sol, #418), whichever event arrives first:
// - the same lifecycle guard for both: no pause before the start, after the run, through the fall or the respawn swipe;
// - a lock change that pauses / resumes swallows the key toggle arriving with it (Esc's own keydown, a repeat, a queued
//   P), so the two never undo each other;
// - a menu opened by Tab / P frees the mouse so its links are clickable, and that release (like the debug picker's) is
//   ours: it doesn't count as another pause.
const pauseCtl = new PauseControl({
  allowed: () => !awaitingStart && !runEnded && !run.falling && spawnT <= 0,
  locked: () => !!document.pointerLockElement,
  exitLock: () => document.exitPointerLock(),
  now: () => performance.now(),
});
document.addEventListener('pointerlockchange', () => {
  if (touch.active) return;
  pauseCtl.lockChanged();
  paused = pauseCtl.paused;
});
// the HUD keeps drawing a boss bar ~1 s of SIM time after disengage (its end flourish; it holds while paused): the cue
// waits it out on the same clock, counted down in the fixed step only while the game runs (Sol, #418)
let bossBarHold = 0;

// The controls are taught in-game by the HUD's contextual ink cues and listed on its pause sheet (Tab / P); the old
// top-right banner only remains as a fallback when no HUD is wired (greybox stand-in builds).
if (!hud) pocOverlay('River Ninja — integrated build', [
  ...components.status(),
  'Click the view to capture the mouse (look around); Esc releases it.',
  'Move: W A S D · Jump: Space · Shift: dodge roll (keep holding to sprint out of it) · Sneak: hold Ctrl, or tap C to toggle · C / Ctrl while running: slide',
  'Climb: run up to a vine, or jump onto a wall or tree (W/S/A/D on the wall) — running into one just stops you · run into plain walls to wall-run (never on trees)',
  'Water: sprint onto the river to run on it · swim in deep water (Space jumps out)',
  'Sword: left click (hold to charge spin; strike from behind, unseen, to assassinate) · Shuriken: E (auto-aims) · Abilities: X Berserk · R Dragon’s Breath · F Phase',
  'Lock-on: Q · Pause: Tab or P · Mouse wheel: camera distance',
  'Add ?test=1 to the URL for the greybox test range instead of the river valley.',
]);

// Camera follow: over-the-shoulder chase that swings in behind the player while he runs forward-ish and the mouse
// has been idle (always when the mouse is not captured), so you see where you are going without fighting the mouse.
// It never chases sideways / backward runs (that would spiral camera-relative movement).
// An attack on an enemy he is not looking at turns the camera toward him first (attackSwing.ts); `?swing=0` leaves it out.
const swing = params.get('swing') === '0' ? null : new AttackSwing();
/** His keys as read in the current step, before any steering, and the camera's yaw in it: what a swing that starts there keeps. */
let keysNow: Vec2 = { x: 0, y: 0 };
let yawNow = 0;
sim.events.on('attackTurn', (e) => swing?.start(e.targetId, sim.time, keysNow, yawNow));
sim.events.on('swipe', (e) => { if (e.ownerId === player.id) swing?.stroke(sim.time); });
// a death or a return puts him elsewhere: nothing of a swing goes on there
sim.events.on('playerDied', () => swing?.stop());
sim.events.on('playerReturned', () => swing?.stop());
sim.events.on('playerRespawn', () => swing?.stop());
sim.events.on('bossEntrance', () => swing?.stop());
/** Where the swing's enemy stands, while he lives and can be seen: the camera never turns toward a wall. */
const enemyAt = (id: number): Vec3 | null => swingTarget(sim.actors, sim.physics, player, id);
/** Combat reads the stick to choose the stroke, so only his own running is steered. */
const RUNNING = new Set<string>(['idle', 'walk', 'run', 'sprint', 'skid', 'jump', 'doubleJump', 'fall', 'land', 'crouch', 'sneak']);
const PARKOUR = new Set<string>(['wallRun', 'wallRunUp', 'wallSlide', 'wallJump', 'wallCling', 'climb', 'ledgeHang', 'mantle', 'shimmy', 'vault', 'waterSkim', 'swim']);
/** On his feet, or in the air no higher than a double jump over the ground below: the camera may turn for him. */
const mayTurn = (pv: CharacterView): boolean => !PARKOUR.has(pv.anim) && sim.physics.groundHeight(pv.pos.x, pv.pos.z, pv.pos.y + 0.1).y > pv.pos.y - 4;
function followYaw(pv: CharacterView, dt: number): { yaw: number; weight: number } | null {
  const p = sim.player;
  if (!p || !p.alive() || paused) {
    swing?.stop(); // (nothing goes on after a pause or a death)
    return null;
  }
  const turned = swing?.frame(dt, cam.yaw, p.pos, enemyAt, input.lastLookAt, () => mayTurn(pv)) ?? null;
  if (turned !== null) return { yaw: turned, weight: 1e9 };
  if (swing?.active) return null;
  const speed = Math.hypot(p.vel.x, p.vel.z);
  if (speed < 2) return null;
  const heading = yawOf({ x: p.vel.x, y: 0, z: p.vel.z });
  if (Math.abs(angleDiff(cam.yaw, heading)) > 1.3) return null; // strafing / running at the camera
  const idleMs = performance.now() - input.lastLookAt;
  const locked = input.locked() || touch.active; // touch look-drag counts as an active camera like a captured mouse
  if (locked && idleMs < 700) return null; // the player is steering the camera right now
  const w = (locked ? 1.6 : 3.2) * Math.min(1, speed / 8);
  return { yaw: heading, weight: w };
}

const hooks: LoopHooks = {
  step(dt) {
    const i = input.sample(dt);
    // the projection the HUD marks with, so mechanics' auto-target only picks enemies the player can see marked
    i.fovY = (stage.camera.fov * Math.PI) / 180;
    i.aspect = stage.camera.aspect;
    if (!run.running && !awaitingStart) {
      // run over (victory or death): the world holds still behind the end screen; R / Space / click restarts
      // input keeps being sampled and discarded; restart comes only from the fresh-event listeners armed on runEnd
      return;
    }
    if (i.pressed.pause && !menu.asking) { // guarded: no sheet over the start, the fall, the respawn swipe; New run's question keeps its keys
      pauseCtl.key();
      paused = pauseCtl.paused;
    }
    if (paused) return;
    if (bossBarHold > 0) bossBarHold -= dt;
    let scale = 1;
    if (deathSlowT > 0) {
      deathSlowT -= dt;
      scale = 0.4;
    } else if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    prevPos.clear(); // actors can leave the sim (gone()); keep only this frame's roster
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    // still loading (character models, the streamed forest, the GPU warm-up): render and pose the scene, but no
    // gameplay or scoring may advance before the player steps out of the ink swipe (playerSpawn('start') starts the
    // run clock). Without this an enemy could act — even kill — during a slow load.
    if (awaitingStart) return;
    // an entrance plays: time stands still for him and for everybody else, only those who come in move
    if (sceneEntrance) {
      const opening = sceneEntrance.current?.id === GARDEN_OPENING_ID;
      const { still, ended, skipped } = garden
        ? { ...garden.stepEntrance(i, FIXED_DT, tapSkip), skipped: false }
        : (() => {
            const r = sceneEntrance.step(FIXED_DT, i, tapSkip);
            return { still: sceneEntrance.active || r.ended, ended: r.ended, skipped: r.skipped };
          })();
      tapSkip = false;
      if (opening) { // the Shogun's scene: its cues, and its end, whether it ran out or was skipped
        if (ended) gardenOpening?.finish(skipped);
        else {
          const t = sceneEntrance.progress * (sceneEntrance.current?.duration ?? OPENING_TIMES.d); // (without a battle it is longer by the camera's way back)
          introShogun?.step(FIXED_DT, t, sim.events);
          gardenOpening?.step(t);
        }
      }
      if (ended) {
        entranceReturnHold = !sceneEntrance.chaining;
        if (!sceneEntrance.chaining) sceneEntrance.applyCamera(cam, sim.physics, level.bounds); // (his own camera is back before he aims with it)
        saveDue = true; // (seen: written at the end of the next step)
      }
      if (still) {
        if (battles.any) battles.prepare(sim.context(i, FIXED_DT), true); // (no battle is stepped while it is shown: only the enemies' ways are prepared)
        return;
      }
    }
    entranceReturnHold = false;
    keysNow = i.move;
    yawNow = i.cameraYaw;
    if (swing?.holding) { // (the keys he holds through a swing keep his direction)
      const k = i.pressed;
      const use = k.dodge || k.ability1 || k.ability2 || k.ability3 || k.throw ? 'end' : k.attack || k.heavy || !RUNNING.has(player.view().anim) ? 'busy' : 'run';
      i.move = swing.steer(i.move, i.cameraYaw, dt, use);
    }
    let si: InputState = sceneEntrance ? sceneEntrance.filterInput(i) : i; // (the Space that skipped an entrance is no jump)
    if (spawnT > 0 || run.falling) {
      spawnT = Math.max(0, spawnT - dt);
      // stepping out of the swipe: no player input yet (the camera still looks around)
      si = { ...emptyInput(), cameraYaw: i.cameraYaw, cameraPitch: i.cameraPitch, cameraPos: i.cameraPos, aimDir: i.aimDir };
      if (battles.any) Object.assign(si, { fovY: i.fovY, aspect: i.aspect }); // (a battle opens by who is on his screen)
    }
    stepDt = FIXED_DT * scale;
    sim.step(si, stepDt);
    const scene = stepOpening(stepDt, spawnT <= 0 && !run.falling); // (before the battles: his first step onto their ground begins the scene, not the fight)
    if (scene.begins) swing?.stop();
    if (spawnT > 0 && !run.falling && battles.any) battles.prepare(sim.context(si, stepDt)); // (he appears after a load, and no battle is stepped yet: only the enemies' ways are prepared)
    if (!scene.held && spawnT <= 0 && !run.falling && battles.any && battles.step(sim.context(si, stepDt))) saveDue = true; // a battle won: saved in this very step
    lapseOpening();
    pickups.step(player, sim.events); // ink caches: heal one pip on touch (Level.pickups rule)
    const couldCarry = finds.max;
    if (finds.step(player, sim.physics, sim.events)) {
      saveDue = true; // hidden shurikens: saved in this very step
      if (finds.max === couldCarry) toast('Shurikens refilled'); // (an old run at the ceiling: the HUD's "one more" would be untrue)
    }
    // a well emptied: one heart more, saved in this very step (the key itself, not `si`: he must let go of it before the next)
    const kills = run.uniqueKills + priorKills;
    const most = hearts.maxHp;
    if (battles.any && battles.drink(player, i, stepDt, spawnT <= 0 && !run.falling, () => hearts.grown(kills, 'well') ?? hearts.sync(kills), touch.takeDrinkTap())) {
      saveDue = true;
      if (hearts.maxHp === most) toast('You already have all eight hearts'); // (the well is empty all the same: say why he has none more)
    }
    const heart = hearts.grown(kills, 'boss'); // a mini-boss fell this step: one heart more, if they give any, …
    if (heart) sim.events.emit('maxHealthUp', heart);
    powers.step(player, () => sim.context(si, FIXED_DT * scale)); // … then his ability + full hearts, the new one among them
    run.step(FIXED_DT * scale);
    // the chapter's end: every boss before the first closed arena beaten, and the player at its shut door
    if (chapter && run.running && !run.falling && run.view().bosses >= chapter.fortIndex && atDoor(player.pos, chapter.door)) run.completeChapter();
    stepShrines(); // village shrines: the resume point
    stepSavedNote(FIXED_DT);
    // (a boss who fell in this very step: the gates' step and the save point come before the world goes back)
    if (run.takeResume()) comeBack({ due: pointDue, gates: () => barred?.step(), point: takePoint, rewind: () => resumeAfterDeath(si) });
    else if (!runEnded && player.stuckInStone) freeFromStone(si);
    if (level.crossings?.length && crossings.step({ pos: player.pos, alive: player.alive(), ...footing(player.motor), pursued: () => pursued(sim.actors), has: (p) => powers.abilities().includes(p) })) saveDue = true;
    gates.step();
    barred?.step(); // after the resume, so it judges the roster as it now stands
    if (keepers.any && keepers.step({ pos: player.pos, alive: player.alive() }, stepDt)) saveDue = true; // (after the gates)
    // after the gates' lifts (`barredGate` is emitted before `gateHeal`); never in a spawn-in or the death beat
    if (barred) thresholdHeal.step(player, { grounded: player.view().grounded, spawning: spawnT > 0 || run.falling, inFight: inBossFight(), beaten: fights.beaten });
    takePoint(); // after the gates and the pickups: the whole step counts
    if (saveDue) {
      saveDue = false;
      writeSave();
    }
  },
  render(alpha, frameDt) {
    if (!paused && !runEnded) visualTime += frameDt;
    const t = sim.time;
    const look = input.takeLook(frameDt);
    const wheel = input.takeWheel();
    const entering = !!sceneEntrance && (sceneEntrance.active || sceneEntrance.chaining);
    if (!runEnded && !entering) {
      cam.look(look.x, look.y); // the frozen end-of-run view and an entrance ignore look / zoom
      cam.zoom(wheel);
    }
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p && !paused && !runEnded) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      const mourning = battles.any ? battles.mourning(a.id) : undefined;
      if (mourning !== undefined) v.mourning = mourning;
      garden?.pose(v);
      return v;
    });
    const seated = introShogun?.view();
    if (seated) views.push(seated); // (the Shogun of the opening scene: only drawn)
    const pv = views.find((v) => v.id === player.id);
    if (pv && deathDir && pv.anim === 'dead') pv.deathDir = deathDir;
    if (pv && (spawnT > 0 || awaitingStart)) pv.presence = awaitingStart ? 0 : Math.min(pv.presence ?? 1, 1 - spawnT / SPAWN_DURATION);
    // While any cinematic scene / entrance holds the camera (and on the single return frame before sim steps), draw the player whole
    // without stealth/spawn fade — render view only; his real simulation state stays untouched (World Art 2 e6cf4b94, Captain 76f7c4ae).
    if ((entering || entranceReturnHold) && pv) {
      pv.hidden = false;
      pv.invulnerable = false;
      pv.presence = 1;
    }
    if (vfx) cam.shake = vfx.shakeOffset();
    if (entering) sceneEntrance?.applyCamera(cam, sim.physics, level.bounds);
    else if (pv && !runEnded) cam.follow(pv.pos, frameDt, sim.physics, { autoYaw: followYaw(pv, frameDt), passes: lensPasses, headroom: lensHeadroom, screens: doorScreens.screens() });
    stage.applyCamera(cam);
    stage.camera.userData.cinematic = entering;

    const dt = paused || runEnded ? 0 : frameDt;
    const hv: HudView = components.hudView(sim, paused);
    stage.scene.userData.fireCharge = !runEnded && !awaitingStart && spawnT <= 0 && pv && !hv.dead && hv.fireCharge?.holding ? hv.fireCharge : undefined;
    chars.sync(views, dt, t);
    const projectiles = sim.projectiles.map((p) => p.view());
    chars.syncProjectiles(projectiles, dt, t);
    if (battles.any) { // (before either draws: a well found open after a load is open and glows in the first picture)
      const list = battles.list();
      world.setBattles?.(list);
      vfx?.setBattles?.(list);
    }
    const burning = fire.views();
    if (vfx && 'setWeatherTime' in vfx && typeof vfx.setWeatherTime === 'function') vfx.setWeatherTime(visualTime);
    vfx?.update(dt, views, t, projectiles, burning);
    world.update(stage.camera, visualTime, dt, views, projectiles);
    hv.mouseLocked = touch.active ? undefined : input.locked(); // undefined = no mouse at all: suppresses the Click / Esc hints on touch
    hv.run = run.view(); // before the touch layer: it hides its buttons on the end screens
    hv.secrets = finds.secrets(battles.wellsFound); // (the pause menu's count)
    if (keepers.any) hv.keepers = runEnded || entering ? null : keepers.view(views);
    if (battles.any && !runEnded && !entering) {
      hv.keepers = battles.line(player, hv.keepers ?? null); // (one line: the nearest of gate, seal and well)
      hv.battleAway = battles.away(); // (takes precedence over `keepers` in the UI while outside an active battle's ground)
      hv.battleReturn = seasons?.returnToSealFor(cam.position, visualTime) ?? null; // ("Return to the seal" after a live garden restart until stepping back on the mark; Garrison deb03081 / b3bc5310)
    }
    if (entering) {
      hv.keepers = null;
      hv.battleAway = null;
      hv.battleReturn = null;
      hv.affordances = [];
      hv.lockOn = null;
      hv.prompt = null;
    }
    const openingCinematic = !!sceneEntrance && (sceneEntrance.chaining || (sceneEntrance.active && sceneEntrance.current?.id === GARDEN_OPENING_ID));
    const targetAlpha = openingCinematic ? 0 : 1;
    if (openingHudAlpha !== targetAlpha) {
      const step = frameDt * 4; // ~0.25 s fade out / back in
      openingHudAlpha = openingHudAlpha < targetAlpha ? Math.min(targetAlpha, openingHudAlpha + step) : Math.max(targetAlpha, openingHudAlpha - step);
    }
    if (debugTag) debugTag.style.opacity = String(openingHudAlpha);
    const openingSkip = openingCinematic ? sceneEntrance!.hudView(touch.active ? 'Tap to skip' : 'Space to skip') : null;
    hv.bossEntrance = openingCinematic ? null : (sceneEntrance?.hudView(touch.active ? 'Tap: skip' : undefined) ?? null);
    if (pv) hv.player = pv; // before the touch layer: its first-encounter hints read the player and nearby actors
    if (openingCinematic) hv.bossEntrance = openingSkip; // (for the touch layer alone, whose buttons hide during an entrance: the HUD draws the scene's cue itself, below)
    if (!runEnded) touch.update(hv, views);
    if (openingCinematic) hv.bossEntrance = null;
    if (touch.active) hv.affordances = []; // after the touch layer read them: desktop key lessons would overlap the buttons
    hud?.update(frameDt, hv);
    if (runEnded) endClock.tick(frameDt);
    // hidden while a boss bar is drawn (and its ~1 s end flourish): under ~1070 px wide its left end reaches the cue (VFX)
    if (hv.boss) bossBarHold = 1.2;
    const showMenuCue = !paused && !runEnded && !awaitingStart && !touch.active && !run.falling && bossBarHold <= 0 && !openingCinematic;
    menu.frame({ cue: showMenuCue, paused, runEnded, canStartNew: store.active, touch: touch.active, width: stage.width, height: stage.height, secrets: hv.secrets });
    // a practice start (any ?at= / ?skip=) is not a real run: no share link
    links.frame({ runEnded, shareVisible: endClock.shareVisible, shareUrl: PRACTICE ? undefined : hv.run.shareUrl });

    // (behind the boot veil, no scene draw until the parallel compile above has finished: see SCENE_COMPILE_CAP_MS)
    if (sceneCompiled || !awaitingStart) {
      if (post) post.render(stage.renderer, stage.scene, stage.camera, visualTime);
      else stage.renderer.render(stage.scene, stage.camera);
      // the garden's next people: their figures are built ahead, one a picture (six to eight at once held an entrance up for 45 to 55 ms on a phone)
      // (not behind the veil, where one of each kind is warmed up below; and the first empty list, far from the garden, does not let go of those)
      const people = awaitingStart ? undefined : (garden as Partial<GardenGroupsBattle> | null)?.upcoming?.();
      if (people !== nextPeople && (people?.length || nextPeople?.length)) toPrepare = nextPeople = people;
      if (toPrepare && (chars as Partial<InkCharacterRenderer>).prepare?.(toPrepare, stage.renderer)) toPrepare = undefined;
    }
    // His feet that came down in this frame, as `chars.sync` posed them: his steps are heard then, not by a clock. No map (another renderer): by the events.
    const feet = stage.scene.userData.snowContacts as ReadonlyMap<number, readonly FootDown[]> | undefined;
    // after the draw, which brings matrixWorld up to date (the held charge is the HUD's field: the player's view has none)
    drawn = views;
    sound.frame(stage.camera.matrixWorld.elements, paused || runEnded, pv && Object.assign(pv, { fireCharge: hv.fireCharge }), burning, feet && (feet.get(player.id) ?? null), projectiles, feet);

    const ctx = stage.beginOverlay();
    if (!hud && !input.locked() && !paused) {
      ctx.save();
      ctx.font = '15px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(21,21,21,0.62)';
      ctx.fillText('Click the view to look around with the mouse — or just run: the camera follows you', stage.width / 2, stage.height - 26);
      ctx.restore();
    }
    vfx?.drawScreen(ctx, stage.width, stage.height, t, stage.project);
    // run over and the HUD does not draw HudView.run yet (`drawsRun`): the fallback end screen INSTEAD of the HUD (its
    // old "Defeated — press to respawn" card must not show behind it)
    const rv = hv.run;
    if (rv.state !== 'running' && !hud?.drawsRun) drawRunEnd(ctx, rv);
    else if (!hud) drawRunLine(ctx, rv);
    else if (openingHudAlpha > 0.005) {
      if (openingHudAlpha < 0.999) {
        ctx.save();
        ctx.globalAlpha *= openingHudAlpha;
        hud?.draw(ctx, stage.width, stage.height, t, stage.project);
        ctx.restore();
      } else hud?.draw(ctx, stage.width, stage.height, t, stage.project);
    }
    if (openingSkip) drawSkipCue(ctx, stage.width, stage.height, openingSkip, touch.active);
    if (paused && !hud) {
      ctx.fillStyle = 'rgba(242,238,228,0.6)';
      ctx.fillRect(0, 0, stage.width, stage.height);
      ctx.fillStyle = '#151515';
      ctx.font = '48px serif';
      ctx.textAlign = 'center';
      ctx.fillText('Paused', stage.width / 2, stage.height / 2);
    }
  },
};
// 30 even pictures a second on a phone, ?pace=off without them (src/perf/mobile/paceOn.ts); the phone display has a button for it
const pacing = { on: paceOn(location.search, touchFirst) !== null, set(on: boolean) { this.on = on; loop.pace = on ? PACE_30 : null; } };
// ?stats=1: the display for measuring on a phone (src/perf/mobile/meter.ts). Without it nothing of it is loaded
const stats = statsOn(location.search)
  ? await import('../perf/mobile/meter').then((m) => m.mountMeter({ pacing, stage, post: post ?? null, chars, world, vfx: vfx ?? null, hud: hud ?? null, speed: () => Math.hypot(player.vel.x, player.vel.z), playing: () => !paused && !runEnded && !awaitingStart })).catch(() => null)
  : null;
const loop = new Loop(stats ? stats.watch(hooks) : hooks);
if (pacing.on) loop.pace = PACE_30;
loop.start();
if (debugAllowed() && (debugStart || DEBUG_UI)) mountDebugMenu();
// step out of the ink swipe once the character models and the streamed forest are in (VFX is attached above) and every
// shader program + GPU pipeline is warm (perf: first-sight compiles stalled up to 267 ms mid-run in the ascent; the
// warm-up costs ≈ 90 ms of load). Hold input until then.
const charsReady = (chars as { ready?: Promise<void> }).ready;
const worldReady = (world as { ready?: Promise<void> }).ready;
const warmDraw = () => (post ? post.render(stage.renderer, stage.scene, stage.camera, sim.time) : stage.renderer.render(stage.scene, stage.camera));
// every wait is bounded: a stalled asset request must never leave the player stuck in the ink swipe (the forest has its
// own 15 s abort; character GLBs get the same ceiling here). Startup proceeds with whatever has loaded.
const LOAD_CAP_MS = 15000;
// warmUp awaits its own compileAsync with no deadline: during its synchronous call (where that compile is issued) the
// renderer's compileAsync is swapped for a bounded one, so a driver that never settles can't leave the veil up or a
// deferred warm-up running after spawn. If the early compile already timed out, the warm-up doesn't wait on it at all.
const WARM_COMPILE_CAP_MS = 4000;
function withCappedCompile<R>(fn: () => R): R {
  const r = stage.renderer as THREE.WebGLRenderer & { compileAsync?: THREE.WebGLRenderer['compileAsync'] };
  const orig = r.compileAsync;
  if (typeof orig !== 'function') return fn();
  r.compileAsync = ((s: THREE.Object3D, c: THREE.Camera, t?: THREE.Scene | null) =>
    capped(orig.call(r, s, c, t), sceneCompileTimedOut ? 0 : WARM_COMPILE_CAP_MS)) as typeof orig;
  try {
    return fn();
  } finally {
    r.compileAsync = orig;
  }
}
const bounded = (p: Promise<void> | undefined): Promise<void> =>
  p ? Promise.race([p.catch(() => undefined), new Promise<void>((r) => setTimeout(r, LOAD_CAP_MS))]) : Promise.resolve();
bootStage('grinding the ink…', BOOT.models);
const gardenChunk = (world as { gardenChunk?: Promise<void> }).gardenChunk;
const veilHost = {
  veil: () => document.getElementById('boot-veil'),
  bootFail: (msg: string) => (window as unknown as { __rnBootFail?: (m: string) => void }).__rnBootFail?.(msg),
  fill: bootFill,
};
void Promise.all([bounded(charsReady), bounded(worldReady), sceneCompile])
  .then(() => awaitGardenChunk(gardenChunk, veilHost, BOOT.models.to))
  .then((ok) => { if (!ok) return new Promise<never>(() => {}); })
  // the court's drawing is here: only now is there a map of its seasons (snow falls in winter's quarter alone). Before the warm-up, for it changes a shader
  .then(() => { if (gardenChunk) vfx?.setGardenSeasons?.(world.gardenSeasons?.()); })
  .then(() => bootStage('summoning the ninja…', BOOT.warm))
  .then(() => frames(2)) // one chars.sync builds the actors
  // off-scene render paths (the ponds' mirror scenes into their own targets) are warmed too
  // material variants a fight switches into later (the cleaver's thrown material, Phase's translucent body): perf found
  // first-use compiles of 67 ms (first cleaver throw) and 22–92 ms (first Phase) mid-run; the renderers that have them
  // offer `warmVariants()` (optional, duck-typed like `warmExtras`)
  // (warmUp's compile step runs synchronously inside this call, so it compiles for the post's kind of target too)
  .then(() =>
    asPostTarget(() =>
      withCappedCompile(() =>
        warmUp(
          stage.renderer,
          stage.scene,
          stage.camera,
          warmDraw,
          [...((world as { warmExtras?(): WarmExtra[] }).warmExtras?.() ?? []), ...((post as { warmExtras?(): WarmExtra[] } | null)?.warmExtras?.() ?? [])],
          [...((chars as { warmVariants?(): WarmVariant[] }).warmVariants?.() ?? []), ...((vfx as { warmVariants?(): WarmVariant[] } | null | undefined)?.warmVariants?.() ?? [])],
        ),
      ),
    ),
  )
  .finally(() => compileTarget?.dispose()) // its last use was the warm-up's compile
  .catch((e) => console.warn('GPU warm-up skipped:', e))
  // the garden: the first figure of a kind costs 30 to 45 ms on a phone, so each kind is built once here, and those who open the next season are kept. The leaders who stand in the level have theirs already
  .then(() => {
    if (!gardenChunk || !inSeasons || gardenSeasons >= 4) return;
    const cast = chars as Partial<InkCharacterRenderer>, inLevel = new Set<string>(['berserker', 'heavy', 'sorceress']);
    const kinds = [...new Set(GARDEN_IDS.map((id) => classOfGroups(id)))].filter((c) => !!c && !inLevel.has(c)).map((variant): UpcomingCharacter => ({ kind: 'ninja', variant, armoured: false, guardian: variant === 'wisp' }));
    cast.warmFirstOfKind?.([...kinds, { kind: 'ninja', variant: 'wisp', armoured: false, guardian: false }], stage.renderer); // (the last: the ghosts the Lady calls herself)
    cast.prepare?.((garden as Partial<GardenGroupsBattle> | null)?.openers?.() ?? [], stage.renderer);
  })
  .catch((e) => console.warn("the garden's figures are not warmed up:", e))
  .then(() => frames(3)) // let the GPU drain the warm-up draw (everything unculled) before the run clock starts
  .then(() => answered) // the map-update card, when there is one
  .then(installLookPreview)
  .then(() => playerSpawn('start'))
  .then(() => frames(2))
  .then(() => sound.load());

/** Minimal run-end screen (the ink HUD replaces it once it draws HudView.run); the DOM share link sits below it. */
function drawRunEnd(ctx: CanvasRenderingContext2D, rv: RunView): void {
  const w = stage.width;
  const h = stage.height;
  ctx.save();
  ctx.fillStyle = 'rgba(242,238,228,0.78)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#151515';
  ctx.textAlign = 'center';
  ctx.font = '44px Georgia, serif';
  ctx.fillText(rv.state === 'won' ? 'The Shogun has fallen' : 'You have fallen', w / 2, h * 0.28, w - 32);
  ctx.font = '20px Georgia, serif';
  const r = rv.result;
  if (r) {
    const d = r.deaths ?? rv.deaths ?? 0;
    const deaths = d ? `${d} ${d === 1 ? 'death' : 'deaths'}` : 'no deaths';
    const line = r.completed ? `Time ${formatRunTime(r.time)} · ${r.kills} kills · ${deaths}` : `Reached boss ${Math.min(r.bosses + 1, 4)} of 4 · ${formatRunTime(r.time)} · ${r.kills} kills · ${deaths}`;
    ctx.fillText(line, w / 2, h * 0.28 + 44, w - 32);
  }
  ctx.fillStyle = '#151515';
  ctx.fillText('R · Space · click — run again', w / 2, h * 0.9, w - 32);
  ctx.restore();
}

/** Fallback HUD's run line (no ink HUD wired): time · kills · deaths, top left. */
function drawRunLine(ctx: CanvasRenderingContext2D, rv: RunView): void {
  const d = rv.deaths ?? 0;
  ctx.save();
  ctx.font = '16px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(21,21,21,0.8)';
  ctx.fillText(`${formatRunTime(rv.time)} · ${rv.kills} ${rv.kills === 1 ? 'kill' : 'kills'} · ${d} ${d === 1 ? 'death' : 'deaths'}`, 14, 24);
  ctx.restore();
}

/** Debug section menu: backquote (`) toggles a list of jump targets; picking one reloads the page with ?at=<id>.
 *  Also shows a small "practice start" tag while a debug start is active. Dev server, or any build with ?debug. */
function mountDebugMenu(): void {
  if (debugStart) {
    const tag = document.createElement('div');
    tag.className = 'rn-debug-tag';
    tag.textContent = `Practice start: ${debugStart.name} — not a scored run (\` for sections)`;
    tag.style.cssText = 'position:fixed;left:50%;bottom:6px;transform:translateX(-50%);font:12px Georgia,serif;color:rgba(21,21,21,.7);background:rgba(242,238,228,.7);padding:2px 10px;border-radius:3px;pointer-events:none;z-index:20';
    debugTag = tag;
    document.body.appendChild(tag);
  }
  if (!DEBUG_UI) return;
  const panel = document.createElement('div');
  panel.className = 'rn-debug-menu';
  panel.hidden = true;
  panel.style.cssText = 'position:fixed;top:12px;left:12px;max-height:80vh;overflow:auto;z-index:30;background:rgba(242,238,228,.96);border:1px solid #151515;padding:10px 12px;font:14px Georgia,serif;color:#151515;min-width:260px';
  const title = document.createElement('div');
  title.textContent = 'Jump to section ( ` closes )';
  title.style.cssText = 'font-weight:bold;margin-bottom:6px';
  panel.appendChild(title);
  // probe the pristine level: a debug start has already moved the spawn, so read the sections from the URL-less level
  for (const s of debugSections(level, sim.physics)) {
    const a = document.createElement('a');
    const q = new URLSearchParams(location.search);
    if (s.id === 'start') q.delete('at');
    else q.set('at', s.id);
    q.delete('yaw');
    a.href = `${location.pathname}?${q.toString()}`;
    a.textContent = `${s.id} — ${s.name}`;
    a.style.cssText = 'display:block;padding:3px 0;color:#151515;text-decoration:none' + (debugStart?.id === s.id ? ';font-weight:bold' : '');
    panel.appendChild(a);
  }
  const hint = document.createElement('div');
  hint.textContent = 'Or type ?at=x,z (world metres) in the URL.';
  hint.style.cssText = 'margin-top:6px;font-size:12px;opacity:.7';
  panel.appendChild(hint);
  document.body.appendChild(panel);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.repeat) return;
    panel.hidden = !panel.hidden;
    if (!panel.hidden && document.pointerLockElement) {
      pauseCtl.ownUnlock(); // the picker's release is ours, not a pause
      document.exitPointerLock();
    }
  });
}
