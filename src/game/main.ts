import '../render/fastShapes'; // (first: three's own loops over a shape's points, faster)
import { awaitGardenChunk, canHideBootVeil } from './bootVeil';
// Integrated game entry (3D). Owned by the captain. Wires every merged component together:
//   world (Level) + mechanics (player, enemies, boss) + renderers (world, characters, VFX, HUD, ink post).
// Components that have not landed yet fall back to stubs (see ./registry.ts), so this page always runs.
import { PauseControl } from './pauseControl';
import { installLookPreview, look as activeLook, prepareLook } from '../render/look/state';
import { createTierWatch } from '../render/look/tierFallback';
import { chooseLook, phoneChoice } from '../render/look/choice';
import { InkPost } from '../render/ink/post';
import { cemeterySolids } from '../render/world/cemetery';
import { CemeteryWisps } from '../mechanics/wisp/cemeteryWisps';
import { windStartsAt } from '../render/vfx/wind';
import { ThirdPersonCamera, cameraPasses, tunnelHeadroom } from '../core/camera';
import { pocOverlay } from '../core/canvas';
import type { Actor, CharacterView, EnemySpawn, GameEvents, GroundSampler, HudView, InputState, RunView, SimContext, Solid } from '../core/contract';
import type { Vec2, Vec3 } from '../core/math';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../core/contract';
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
import { concealment } from '../mechanics/shared/perception';
import { bodyBox } from '../core/physics';
import { frames, warmUp, type WarmExtra, type WarmVariant } from '../perf/warmup';
import { components } from './registry';
import { EndClock, RunTracker, formatRunTime, levelLink } from './run';
import { HeartTracker, enterWithHearts } from './hearts';
import { HeartBattles } from './battles';
import type { InkCharacterRenderer, UpcomingCharacter } from '../render/characters';
import type { GardenBattle } from './gardenGroups';
import type { GardenGroupsBattle } from './gardenGroups';
import type { GardenSeason } from './gardenSeasonSave';
import { courtStands } from '../world/journey/palace/courtData';
import { PLAYER } from '../mechanics/shared/tuning';
import { LocalLeaderboard, boardKey } from './leaderboard';
import { atDoor, chapterEnd } from './chapter';
import { loadLevel } from './prebuiltLevel';
import { BOOT, fillTarget, type BootStep } from './bootProgress';
import { waitBootVideo, yieldFrame } from './bootYield';
/** Prebuilt level assets by level id (vite.config.ts prebuiltLevels; absent in the dev server and tests). */
declare const __PREBUILT_LEVELS__: Record<string, string> | undefined;
const PREBUILT_LEVELS: Record<string, string> = typeof __PREBUILT_LEVELS__ === 'undefined' ? {} : __PREBUILT_LEVELS__;
import { applyDebugStart, debugSections, onlyLastWave, resolveDebugStart } from './debugStart';
import { Pickups } from './pickups';
import { Finds } from './finds';
import { ThresholdHeal } from './threshold';
import { GateKeepers, sealsOf, sealSpeaks } from './gateKeepers';
import { BossPowers } from './bossPowers';
import { DoorScreens } from './doorScreens';
import { CrossingHints, footing, pursued } from './crossingHints';
import { BossFights, ShrineTracker, dropInFlightProjectiles, gatesPassed, previousShrinePos, healAtShrine, reachedToday, replaceGroups, resolveResumePose, resumePlayer, resumePoint, resumePointsOf, searchReturnPose, resumeAt, routeFacts, type ResumePoint } from './resume';
import { comeBack, pointOf, resetWorld, takeWorldPoint } from './worldReset';
import { debugAllowed, gatedParams, gatedSearch } from './debugGate';
import { atStandstill } from '../perf/standstill';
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
/** THE TEMPLE's GARDEN, loaded late and only for a level in which the court stands: these files lead to the level builder, which no ordinary
 *  visit downloads (levelImports.test.ts, gardenBundle.test.ts). By name, so that those tests can follow them. */
async function loadGarden() {
  const { SceneOnlyEntrance, createGardenGroupsBattle, prepareGardenGroupDoors } = await import('./gardenGroups');
  const { GARDEN_OPENING_ID, OPENING_TIMES, createGardenOpening, openingFromPlan, openingShogunWalk, overTrigger } = await import('./gardenOpening');
  const { GARDEN_SEAL_XZ, gardenOpeningSeenBySave, gardenResumePose } = await import('./gardenSeasonSave');
  const { GardenIntroShogun } = await import('../mechanics/boss/master/gardenIntro');
  const { GARDEN_BATTLE_GROUP, GARDEN_GATE_HELD, GARDEN_GROUPS_ON, GARDEN_IDS, classOfGroups, placeGardenGroups } = await import('../world/journey/palace/gardenGroups');
  const { COURT_GATE, COURT_HEAD_SHRINE } = await import('../world/journey/palace/courtKeepers');
  const { gardenWeight, insideGarden } = await import('../render/world/gardenSeasons');
  return {
    SceneOnlyEntrance, createGardenGroupsBattle, prepareGardenGroupDoors,
    GARDEN_OPENING_ID, OPENING_TIMES, createGardenOpening, openingFromPlan, openingShogunWalk, overTrigger,
    GARDEN_SEAL_XZ, gardenOpeningSeenBySave, gardenResumePose, GardenIntroShogun,
    GARDEN_BATTLE_GROUP, GARDEN_GATE_HELD, GARDEN_GROUPS_ON, GARDEN_IDS, classOfGroups, placeGardenGroups, COURT_GATE, COURT_HEAD_SHRINE, gardenWeight, insideGarden,
  };
}
/** Null on a level without the court: then nothing of the garden below runs. */
const court = courtStands(level) ? await loadGarden() : null;
/** The temple's gate. (Asked only where the court stands: without it number 4 is the drawbridge's.) */
const courtGate = court ? level.barredGates?.find((g) => g.id === court.COURT_GATE.id) : undefined;
// (read here already: the garden's battle has to know of a practice start before the Sim is built)
const params = gatedParams(location.search);
// Practice starts in the garden (debug builds only). Without an ?at= they choose the place themselves:
// &opening=1: at the foot of the steps, where the Shogun's opening scene begins
// &spring=1: the same place, but the scene counts as seen, so the first season opens at once
// &summer=1, &autumn=1, &winter=1: the seasons before it won, on the seal, facing that season's gate
const gardenStart = debugAllowed() ? (['winter', 'autumn', 'summer', 'spring', 'opening'] as const).find((k) => params.get(k) === '1') : undefined;
if (gardenStart && !courtGate) console.warn(`[debug start] &${gardenStart}=1: this level has no temple court gate (TEMPLE_COURT_ON); starting normally`);
const seasonsSkipped = gardenStart && courtGate ? ({ opening: 0, spring: 0, summer: 1, autumn: 2, winter: 3 } as const)[gardenStart] : 0;
const openingSkipped = !!gardenStart && !!courtGate && gardenStart !== 'opening';
if (gardenStart && court && courtGate && !params.has('at')) {
  const { seal, trigger } = court.openingFromPlan(level);
  const { pos, yaw } = seasonsSkipped ? court.gardenResumePose(seasonsSkipped, seal.y) : { pos: boxCenter(trigger), yaw: 0 }; // (0: toward the seal)
  params.set('at', `${pos.x},${pos.y},${pos.z}`);
  if (!params.has('yaw')) params.set('yaw', String((yaw * 180) / Math.PI)); // (?yaw= is in degrees)
}
// In four seasons (gardenGroups.ts) it has a switch of its own, off as well: then that battle takes the place of the first one, and all four doors' leaves leave the level.
const gardenPeople = !!court && level.spawns.enemies.some((e) => e.groupId === court.GARDEN_BATTLE_GROUP);
const inSeasons = !!court && court.GARDEN_GROUPS_ON.on && gardenPeople;
if (openingSkipped && !inSeasons) console.warn(`[debug start] &${gardenStart}=1: the garden is not fought in seasons here (GARDEN_GROUPS_ON); no season opens`);
if (court && inSeasons) court.placeGardenGroups(level);
// &wave=last beside &autumn=1: only autumn's last wave is still to come, and its sign shows at once
if (court && inSeasons && gardenStart === 'autumn' && params.get('wave') === 'last') onlyLastWave(level, court.GARDEN_BATTLE_GROUP, 3);
const seasonsSetup = court && inSeasons ? court.prepareGardenGroupDoors(level) : null;
/** The leaves that stand shut until the battle is made; null: this level has none. */
const gardenLeaves: Solid[] | null = seasonsSetup ? [...Object.values(seasonsSetup.doorSolids).flat(), ...seasonsSetup.shutterSolids, ...seasonsSetup.hallSolids] : null;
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
const PRACTICE = !!debugStart || isPractice(params);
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
const NOBODY_HOLDS: readonly number[] = [];
// (a gate that was built after he had passed there stands open for him: BarredGate.openFrom)
const passedGates = savedRun ? gatesPassed(level, savedRun) : [];
const barred = level.barredGates?.length ? new BarredGates(sim, { opened: savedRun ? [...(savedRun.opened ?? []), ...passedGates] : undefined, putBack: (id, woken) => putKeeperBack(id, woken),
  // (the fortress's rooms: the door behind him shuts at the alarm. `battles` is made further down and asked from the first step on)
  alarm: (id) => battles.roomAlarm(id), waits: (id) => !!seasons?.waitsAway(id),
  // the temple's gate waits until the garden is won, not only for its four by name; a run that has it open already keeps it
  held: (id) => (court && id === courtGate?.id && court.GARDEN_GROUPS_ON.on && !gardenWon() ? court.GARDEN_GATE_HELD : NOBODY_HOLDS), staysOpen: [...passedGates, ...(courtGate && court?.GARDEN_GROUPS_ON.on ? [courtGate.id] : [])],
}) : null;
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
const cemetery = CemeteryWisps.forLevel(level);
// the heart battles and their wells (Level.battles): before the save takes the members of a battle he has won out of the level
const battles = new HeartBattles(level, saved, {
  sim,
  spawn: (spawns) => components.spawnSome(sim, level, spawns),
  placed: (id) => prevPos.delete(id),
  onStep: (out, ctx) => garden?.onStep(out, ctx),
  onReset: (groupId) => garden?.onReset(groupId),
  onRewind: () => garden?.rewind(),
});
/** Seasons of the garden's battle won in this run. Only the battle in seasons raises it (`onSeasonWon`); otherwise it is carried as it was loaded. */
let gardenSeasons = (seasonsSkipped || (saved?.gardenSeasons ?? 0)) as 0 | GardenSeason;
/** Is this resume point beyond the temple's gate? */
function pastGarden(id: number | null): boolean {
  if (!court || id === null) return false;
  const order = resumePointsOf(level).map((c) => c.id), first = order.indexOf(court.COURT_HEAD_SHRINE.id);
  return first >= 0 && order.indexOf(id) >= first;
}
/** With a season won he resumes on the garden's seal, looking at the next season's door, until he has reached a point beyond the temple's gate. */
function sealPoint(): ResumePoint | null {
  if (!court || !gardenLeaves || gardenSeasons === 0 || pastGarden(shrineTracker.last)) return null;
  const { x, z } = court.GARDEN_SEAL_XZ;
  return { ...court.gardenResumePose(gardenSeasons, sim.physics.groundHeight(x, z, court.openingFromPlan(level).seal.y + 1).y), shrineId: shrineTracker.last };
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
const startMenu = (window as unknown as { __rnMenu?: { ready(): void; entered: Promise<void> } }).__rnMenu; // (game.html: the start menu, where there is one)
await bootStage('planting the forest…', BOOT.scene);
prepareNav(sim.physics);
startMenu?.ready(); // (from here on nothing holds the page up for longer than about half a second, on a phone either: a click is answered at once)
await yieldFrame();
// and the ways on foot round every barred court (≈ 0.1 s each), instead of just after the first blow in it
if (barred) for (const _ of barred.prepareWays()) await yieldFrame();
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
let fullClear = false;
// A restart needs a FRESH press made after a short guard (the killing blow's own click / a press latched before the
// guard ends must not restart): listeners are attached only once the guard has passed, so only new events count.
const RESTART_GUARD_MS = 400, WON_GUARD_MS = 2000; // (a win: long enough for whoever is still striking)
const RESTART_KEYS = new Set(['KeyR', 'KeyE', 'Space']);
const endClock = new EndClock();
// the share link appears with the end screen's score (HUD fade ≈ 0.55–1 s after runEnd), not before: hidden = not focusable.
// Same clock as the HUD's fade (the render frame deltas), so a stalled frame can't show the link before the score.
sim.events.on('runEnd', ({ result }) => {
  if (result.completed) store.finish(); // a completed run is over (only if this tab still owns it): the next visit starts fresh
  runEnded = true;
  fullClear = result.completed && result.bosses === 4 && !!hud?.drawsRun;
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
  }, fullClear ? 0 : result.completed ? WON_GUARD_MS : RESTART_GUARD_MS); // the victory screen swallows every press itself for its first 2 s (victoryActions.ts)
});
cam.snap(player.pos, level.spawns.playerYaw);

// --- renderers ---------------------------------------------------------------------------------
// the sim time an in-step event belongs to (the end of that step; slow-motion steps are shorter than FIXED_DT)
let stepDt = FIXED_DT;
/** s of all entrances so far. The sim stands still in them, but the scenery (snow, leaves, water, fires) does not: the world is drawn at `sim.time` plus these,
 *  and hears its events at the same clock, or a gate's swing would be over as it begins. 0 without an entrance: then it is the sim's own time. */
let entranceT = 0;
if (loadingLook) await loadingLook;
const world = components.createWorldRenderer();
if (gardenLeaves) level.solids.push(...gardenLeaves); // (the world draws the garden's doors from the level, so they are in it for this one call)
world.init(level, stage.scene, stage.renderer, sim.events, () => sim.time + stepDt + entranceT); // same event clock as chars / VFX
if (gardenLeaves) level.solids.splice(level.solids.length - gardenLeaves.length);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (court && seasonsSetup) {
  garden = seasons = court.createGardenGroupsBattle({
    sim,
    setup: seasonsSetup,
    battles,
    spawn: (spawns) => components.spawnSome(sim, level, spawns),
    placed: (id) => prevPos.delete(id),
    onDoorChange: (group, state) => world.setGardenDoorOpen?.(group, state),
    onShutterChange: (state) => world.setGardenShutterOpen?.(state),
    onMapleHallOpen: (open) => world.setMapleHallOpen?.(open),
    onPagodaLit: (lit) => world.setPagodaLit?.(lit),
    wonSeasons: gardenSeasons,
    onSeasonWon: (won) => {
      gardenSeasons = won;
      saveDue = true; // (he is healed: written at the end of this very step)
    },
    seen: saved?.seenEntrances,
    reducedMotion,
  });
}
// THE SHOGUN's OPENING SCENE (gardenOpening.ts). He sits on the seal and the temple's gate is told to stand open, until the player stands at the foot of the steps. Then Shots A to D play
// while time stands still, and the battle opens its first act in the step after them. He is a picture (GardenIntroShogun): no actor of the sim, no bar, no target.
const openingPlaces = court && courtGate ? court.openingFromPlan(level) : null;
const gardenState = () => (court ? battles.list().find((b) => b.groupId === court.GARDEN_BATTLE_GROUP)?.state : undefined);
const gardenWon = () => !!court && battles.held.won.has(court.GARDEN_BATTLE_GROUP);
const openingPast = openingSkipped || !!court?.gardenOpeningSeenBySave(saved) || gardenWon() || (!!courtGate && !!saved?.opened?.includes(courtGate.id)) || pastGarden(shrineTracker.last);
const introShogun = court && openingPlaces && !openingPast
  ? new court.GardenIntroShogun({ seal: openingPlaces.seal, gate: openingPlaces.gate, walk: court.openingShogunWalk(openingPlaces.gate), times: { endAt: court.OPENING_TIMES.d } })
  : null;
/** The garden's entrances: the battle's own controller, or one for the Shogun's scene alone in a garden without a battle (after it the camera is back behind the player, and no gate opens). */
const sceneEntrance = garden?.entrance ?? (court && openingPlaces ? new court.SceneOnlyEntrance({ seen: saved?.seenEntrances, reducedMotion }) : null);
/** Does the Shogun's scene play now? */
const inOpening = () => !!court && sceneEntrance?.current?.id === court.GARDEN_OPENING_ID;
/** Only the picture: the bars themselves are solid throughout (BarredGates). */
function tellCourtGate(e: Pick<GameEvents['barredGateShut'], 'state' | 'shutIn' | 'restored'>): void {
  if (courtGate) sim.events.emit('barredGateShut', { gateId: courtGate.id, pos: boxCenter(courtGate.bar[0]), ...e });
}
const gardenOpening = court && sceneEntrance && openingPlaces
  ? court.createGardenOpening(sceneEntrance, {
      trigger: openingPlaces.trigger,
      shots: openingPlaces.shots,
      shogunId: introShogun?.id,
      alreadyPast: openingPast, // (its id goes into the seen ones, and so into the save)
      onLookUp: () => sim.events.emit('bossEntranceCue', { id: court.GARDEN_OPENING_ID, cue: 'grunt', pos: { ...openingPlaces.seal } }),
      onGateShut: () => tellCourtGate({ state: 'shutting', shutIn: 0.6 }),
      // (with a battle its first season opens in the step after this; without one nothing follows)
      onStartSpring: (skipped) => {
        if (skipped) sim.events.emit('bossEntranceCue', { id: court.GARDEN_OPENING_ID, cue: 'skipped', pos: { ...openingPlaces.seal } });
        introShogun?.skip(sim.events); // (gone, also when it was cut short)
      },
    })
  : null;
/** He sits on the seal, and the scene may begin. */
let openingDue = false;
/** At the load, and again after a death that came before the scene. */
function armOpening(): void {
  gardenOpening?.resetAttempt();
  openingDue = !!court && !!introShogun && !!sceneEntrance && !sceneEntrance.seen.has(court.GARDEN_OPENING_ID) && !gardenWon();
  if (!openingDue) return;
  introShogun?.reset();
  tellCourtGate({ state: 'open', restored: true });
}
armOpening();
/** Once per step, before the battles': does the scene begin? `held`: the battles wait in this step, for it begins, or he is over the foot of the steps and not on his feet yet. */
function stepOpening(dt: number, free: boolean): { begins: boolean; held: boolean } {
  if (!openingDue || !court || !openingPlaces || !gardenOpening) return { begins: false, held: false };
  introShogun?.step(dt, null, sim.events);
  if (!court.overTrigger(openingPlaces.trigger, player.pos)) return { begins: false, held: false };
  const { grounded } = player.view();
  const ready = !garden || gardenState() === 'waiting';
  const begins = free && player.alive() && ready && gardenOpening.checkTrigger(player.pos, grounded);
  if (begins) openingDue = false;
  return { begins, held: begins || !free || !grounded };
}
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
  seal ? world.setSealOpen?.(fortId) : closeIn !== undefined ? world.setGateClosing?.(fortId, closeIn, sim.time + entranceT) : world.setGateClosed?.(fortId, closed),
);
const chars = components.createCharacterRenderer();
let nextPeople: readonly UpcomingCharacter[] | undefined, toPrepare: readonly UpcomingCharacter[] | undefined; // the garden's next people, and those whose figures are not all built yet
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
chars.setGroundSampler?.(groundSampler);
const hud = components.createHud();
hud?.attach(sim.events, () => sim.time + stepDt, () => sim.time); // events stamp the step's end; renders measure on committed sim time
let drawn: readonly CharacterView[] = []; // everybody as in the picture now drawn: a knight's blow from above and his steps are heard from it
// only listens; opens the device once this stretch of the boot is done (≈ 0.3 s of main thread, better spent while the driver links
// the shaders started below); fetches nothing before load() (after the first picture, at the end of the boot)
/** THE GARDEN'S SEASONS, HEARD: spring, summer, autumn, winter at equal power, by the map its ground is coloured with (its channels: summer, autumn, spring, winter); null outside its walls. */
const gardenShares = [0, 0, 0, 0];
const gardenSeason = (x: number, z: number): readonly number[] | null => {
  const field = court && world.gardenSeasons?.();
  if (!court || !field || !court.insideGarden(x, z)) return null;
  gardenShares[0] = Math.sqrt(court.gardenWeight(field, x, z, 2));
  gardenShares[1] = Math.sqrt(court.gardenWeight(field, x, z, 0));
  gardenShares[2] = Math.sqrt(court.gardenWeight(field, x, z, 1));
  gardenShares[3] = Math.sqrt(court.gardenWeight(field, x, z, 3));
  return gardenShares;
};
const sound = createAudio({ season: gardenSeason, seen: (id) => { for (const v of drawn) if (v.id === id) return v; return undefined; }, garden: () => !!seasons && player.pos.z >= 521, events: sim.events, level, physics: sim.physics, playerId: () => player.id, hides: (p) => concealment(sim.physics, bodyBox({ pos: p, radius: BODY_SIZE.player.radius, height: CROUCH_HEIGHT }), true, denseDepth(sim, p)) !== null, overWater: () => (player.view().motorAnim ?? player.view().anim) === 'waterSkim', snowOn: (x, y, z) => world.snowOnSurface?.(x, y, z) ?? false, winter: (x, z) => (court ? court.gardenWeight(world.gardenSeasons?.(), x, z, 3) : 1), openLater: true });
const post = components.createPost();
stage.onResize((w, h, dpr) => post?.setSize(w, h, dpr));
// PARALLEL SHADER COMPILE (perf, load time: the first frames behind the boot veil compiled every program synchronously,
// ≈ 0.5 s of main-thread link waits in three's getUniforms). Start every program the scene has now (world, characters,
// VFX) with compileAsync: it issues the compiles and, where the browser has KHR_parallel_shader_compile, lets the driver
// link them on its own threads while the boot goes on; elsewhere it still resolves once they are done. Until the
// warm-up is through, and only while the veil is up (awaitingStart), the loop skips the scene draw (the sim, world.update and the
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
/** Every program is ready: true once the warm-up below is through (the world and its people arrive long after the compile here; the first picture with them linked 80 programs in one go). */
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
  .catch((e) => console.warn('parallel shader compile failed:', e));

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
    seenEntrances: sceneEntrance?.seenIds() ?? saved?.seenEntrances, // (the same; the Shogun's scene in a garden without a battle too)
    ...(r.assassinations !== undefined ? { assassinations: r.assassinations } : {}),
    ...(r.splits !== undefined ? { splits: r.splits } : {}),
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
function stepShrines(ctx: SimContext): void {
  const v = player.view();
  const inFight = inBossFight();
  const before = resumedAt;
  const cp = shrineTracker.step({ pos: player.pos, alive: player.alive(), grounded: v.grounded }, inFight);
  cemetery?.step(ctx, inFight, fights.beaten, !!cp);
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
// a computer that stays slow in the high look opens in `medium` from the next load on, for a day (tierFallback.ts)
const tierWatch = createTierWatch({
  query: new URLSearchParams(location.search),
  activeTier: activeLook && !activeLook.fx.medium && !touchFirst ? 'high' : 'other',
  phone: touchFirst,
  nowMs: () => Date.now(),
  storage,
});
// (a hidden tab draws no pictures: without these the slow streak would run on over the gap)
document.addEventListener('visibilitychange', () => tierWatch.sample(0, false));
window.addEventListener('blur', () => tierWatch.sample(0, false));
let openingHudAlpha = 1; // the HUD fades out for the Shogun's opening scene, and back in as he has his will again
let entranceReturnHold = false; // the one picture between an entrance's end and the next sim step
let entranceSince = 0; // (`entranceT` when it began: how long he has been standing there)
let debugTag: HTMLDivElement | null = null;
const prevPos = new Map<number, { x: number; y: number; z: number }>();
/** A finger on the screen skips an entrance that may be skipped, with the next step. */
let tapSkip = false;
if (sceneEntrance) window.addEventListener('pointerdown', (e) => {
  if ((e.target as Element | null)?.closest?.('.rn-touch-pause')) return; // (the Menu button opens the menu, and skips nothing)
  if (e.pointerType !== 'mouse' && sceneEntrance.skippable) tapSkip = true;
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
    // (written over in place: a new object for everybody in every step filled the old heap, and its clean-up held a picture for 60 to 94 ms)
    if (prevPos.size !== sim.actors.length) prevPos.clear(); // actors can leave the sim (gone()) or be placed anew; keep only this frame's roster
    for (const a of sim.actors) {
      const p = prevPos.get(a.id);
      if (p) { p.x = a.pos.x; p.y = a.pos.y; p.z = a.pos.z; } else prevPos.set(a.id, { x: a.pos.x, y: a.pos.y, z: a.pos.z });
    }
    // still loading (character models, the streamed forest, the GPU warm-up): render and pose the scene, but no
    // gameplay or scoring may advance before the player steps out of the ink swipe (playerSpawn('start') starts the
    // run clock). Without this an enemy could act — even kill — during a slow load.
    if (awaitingStart) return;
    // an entrance plays: time stands still for him and for everybody else, only those who come in move
    if (sceneEntrance) {
      const opening = inOpening();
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
          const t = sceneEntrance.progress * (sceneEntrance.current?.duration ?? 0); // (without a battle it is longer by the camera's way back)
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
        if (player.view().grounded) player.vel.x = player.vel.z = 0; // (he has stopped to watch: no run goes on by itself afterwards)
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
    const stepped = sim.step(si, stepDt);
    const scene = stepOpening(stepDt, spawnT <= 0 && !run.falling); // (before the battles: his first step onto their ground begins the scene, not the fight)
    if (scene.begins) swing?.stop();
    const waits = scene.held || (!!garden && (spawnT > 0 || run.falling)); // (the garden's opens only for one who has his own will; without it all battles are stepped as ever)
    if (garden && spawnT > 0 && !run.falling && battles.any) battles.prepare(sim.context(si, stepDt)); // (he appears after a load, and no battle is stepped yet: only the enemies' ways are prepared)
    if (!waits && battles.any && battles.step(sim.context(si, stepDt))) saveDue = true; // a battle won: saved in this very step
    lapseOpening();
    pickups.step(player, sim.events); // ink caches: heal one pip on touch (Level.pickups rule)
    const couldCarry = finds.max;
    if (finds.step(player, sim.physics, sim.events, killedIds, toast)) {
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
    stepShrines(stepped); // village shrines: the resume point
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
    const t = sim.time;
    const look = input.takeLook(frameDt);
    const wheel = input.takeWheel();
    const entering = !!sceneEntrance && (sceneEntrance.active || sceneEntrance.chaining);
    if (!entering && !entranceReturnHold) entranceSince = entranceT;
    if (entering && !paused && !runEnded) entranceT += frameDt;
    // (at a held 30 pictures a second every one is slow by design: that says nothing about the machine)
    tierWatch.sample(frameDt * 1000, !paused && !awaitingStart && !entering && !runEnded && !loop.pace && !document.hidden && document.hasFocus());
    const worldT = t + entranceT;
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
    // while an entrance holds the camera, and in the one picture after it, he is drawn whole: no stealth or spawn fade (the picture only, not his state)
    if ((entering || entranceReturnHold) && pv) {
      pv.hidden = false;
      pv.invulnerable = false;
      pv.presence = 1;
      // time stands still, but his legs are drawn on: on the ground he stops and stands, whatever he was doing when it began (user 2026-12-26)
      if (pv.grounded && pv.anim !== 'dead') {
        pv.anim = pv.anim === 'sneak' || pv.anim === 'crouch' ? 'crouch' : 'idle';
        pv.animTime = entranceT - entranceSince; // (the sim's clock stands still)
        pv.animProgress = 0;
        pv.vel = { x: 0, y: 0, z: 0 };
      }
    }
    if (vfx) cam.shake = vfx.shakeOffset();
    if (entering) sceneEntrance?.applyCamera(cam, sim.physics, level.bounds);
    else if (pv && !runEnded) cam.follow(pv.pos, frameDt, sim.physics, { autoYaw: followYaw(pv, frameDt), passes: lensPasses, headroom: lensHeadroom, screens: doorScreens.screens() });
    stage.applyCamera(cam);
    stage.camera.userData.cinematic = entering;

    const dt = paused || runEnded ? 0 : frameDt;
    const hv: HudView = components.hudView(sim, paused);
    stage.scene.userData.fireCharge = !runEnded && !awaitingStart && spawnT <= 0 && pv && pv.anim !== 'chargeWindup' && !hv.dead && hv.fireCharge?.holding ? hv.fireCharge : undefined;
    chars.sync(views, dt, t);
    const projectiles = sim.projectiles.map((p) => p.view());
    chars.syncProjectiles(projectiles, dt, t);
    if (battles.any) { // (before either draws: a well found open after a load is open and glows in the first picture)
      const list = battles.list();
      world.setBattles?.(list);
      vfx?.setBattles?.(list);
    }
    const burning = fire.views();
    if (vfx && 'setWeatherTime' in vfx && typeof vfx.setWeatherTime === 'function') vfx.setWeatherTime(worldT);
    vfx?.update(dt, views, t, projectiles, burning);
    world.update(stage.camera, worldT, dt, views, projectiles);
    hv.mouseLocked = touch.active ? undefined : input.locked(); // undefined = no mouse at all: suppresses the Click / Esc hints on touch
    hv.run = run.view(); // before the touch layer: it hides its buttons on the end screens
    hv.secrets = finds.secrets(battles.wellsFound); // (the pause menu's count)
    if (keepers.any) hv.keepers = runEnded || entering ? null : keepers.view(views);
    if (battles.any && !runEnded && !entering) {
      hv.keepers = battles.line(player, hv.keepers ?? null, views); // (one line: the nearest of gate, seal and well)
      hv.battleAway = battles.away(); // (takes precedence over `keepers` in the UI while outside an active battle's ground)
      if (seasons) hv.battleReturn = seasons.returnToSealFor(cam.position, worldT); // ("Return to the seal", from a restart while he lives until he steps on the mark)
    }
    const openingCinematic = !!sceneEntrance && (sceneEntrance.chaining || inOpening());
    const openingSkip = openingCinematic ? (sceneEntrance?.hudView(touch.active ? 'Tap to skip' : 'Space to skip') ?? null) : null;
    if (entering) {
      hv.affordances = [];
      hv.lockOn = null;
      hv.prompt = null;
    }
    if (sceneEntrance) {
      const target = openingCinematic ? 0 : 1, step = frameDt * 4; // (about 0.25 s each way)
      openingHudAlpha = openingHudAlpha < target ? Math.min(target, openingHudAlpha + step) : Math.max(target, openingHudAlpha - step);
      if (debugTag) debugTag.style.opacity = String(openingHudAlpha);
      hv.bossEntrance = openingCinematic ? null : sceneEntrance.hudView(touch.active ? 'Tap: skip' : undefined);
    }
    if (pv) hv.player = pv; // before the touch layer: its first-encounter hints read the player and nearby actors
    if (openingCinematic) hv.bossEntrance = openingSkip; // (for the touch layer alone, whose buttons hide during an entrance: the HUD draws the scene's cue itself, below)
    if (!runEnded) touch.update(hv, views);
    if (openingCinematic) hv.bossEntrance = null;
    if (touch.active) hv.affordances = []; // after the touch layer read them: desktop key lessons would overlap the buttons
    if (views.some(v => v.ninjaClass === 'sorceress')) hv.sorceresses = views.filter(v => v.ninjaClass === 'sorceress');
    hud?.update(frameDt, hv);
    if (runEnded) endClock.tick(frameDt);
    // hidden while a boss bar is drawn (and its ~1 s end flourish): under ~1070 px wide its left end reaches the cue (VFX)
    if (hv.boss) bossBarHold = 1.2;
    const showMenuCue = !paused && !runEnded && !awaitingStart && !touch.active && !run.falling && bossBarHold <= 0 && !openingCinematic;
    menu.frame({ cue: showMenuCue, paused, runEnded, canStartNew: store.active, touch: touch.active, width: stage.width, height: stage.height, secrets: hv.secrets });
    // a practice start (any ?at= / ?skip=) is not a real run: no share link
    links.frame({ runEnded, shareVisible: fullClear || endClock.shareVisible, shareUrl: PRACTICE ? undefined : hv.run.shareUrl });

    // (behind the boot veil, no scene draw until the warm-up has every program ready)
    if (sceneCompiled || !awaitingStart) {
      if (post) post.render(stage.renderer, stage.scene, stage.camera, worldT);
      else stage.renderer.render(stage.scene, stage.camera);
      // the garden's next people: their figures are built ahead, one a picture (six to eight at once held an entrance up for 45 to 55 ms on a phone)
      // (not behind the veil, where one of each kind is warmed up below; and the first empty list, far from the garden, does not let go of those)
      const people = awaitingStart ? undefined : seasons?.upcoming();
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
    else if (openingHudAlpha < 1) {
      ctx.save();
      ctx.globalAlpha *= openingHudAlpha;
      if (openingHudAlpha > 0.005) hud.draw(ctx, stage.width, stage.height, t, stage.project);
      ctx.restore();
    }
    else hud?.draw(ctx, stage.width, stage.height, t, stage.project);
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
  ? await import('../perf/mobile/meter').then((m) => m.mountMeter({ pacing, stage, post: post ?? null, chars, world, vfx: vfx ?? null, hud: hud ?? null, speed: () => Math.hypot(player.vel.x, player.vel.z), at: () => player.pos, playing: () => !paused && !runEnded && !awaitingStart })).catch(() => null)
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
// own abort; character GLBs get the same ceiling here). Startup proceeds with whatever has loaded. The 15 s are of
// standstill, not of loading: on a slow phone the world is still being built then, and trees would come up in play.
const LOAD_CAP_MS = 16000; // (a second more than the forest's own: it must have settled for its fallback before the start stops waiting for it)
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
  p ? new Promise<void>((go) => { const off = atStandstill(LOAD_CAP_MS, go); void p.catch(() => undefined).then(() => { off(); go(); }); }) : Promise.resolve();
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
  .then(() => bounded(worldReady)) // (a chunk that came late has only now let the garden be planted)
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
          16, // (in sixteen parts to the graphics chip: clicks are answered in between, and each part's drawing holds memory of its own until it is done. Four made a peak of 2.1 GB in Safari's engine, sixteen 1.85: a phone ends a page at about 2)
        ),
      ),
    ),
  )
  .finally(() => {
    compileTarget?.dispose(); // its last use was the warm-up's compile
    sceneCompiled = true; // (also after a warm-up that failed)
  })
  .catch((e) => console.warn('GPU warm-up skipped:', e))
  // the garden: the first figure of a kind costs 30 to 45 ms on a phone, so each kind is built once here, and those who open the next season are kept. (The leaders of whom one stands in the level as well: once he has fallen, his kind's programs are gone)
  .then(() => {
    if (!gardenChunk || !court || !seasons || gardenSeasons >= 4) return;
    const cast = chars as Partial<InkCharacterRenderer>;
    const kinds = [...new Set(court.GARDEN_IDS.map((id) => court.classOfGroups(id)))].filter((c) => !!c).map((variant): UpcomingCharacter => ({ kind: 'ninja', variant, armoured: false, guardian: variant === 'wisp' }));
    cast.warmFirstOfKind?.([...kinds, { kind: 'ninja', variant: 'wisp', armoured: false, guardian: false }], stage.renderer); // (the last: the ghosts the Lady calls herself)
    cast.prepare?.(seasons.openers(), stage.renderer);
  })
  .catch((e) => console.warn("the garden's figures are not warmed up:", e))
  .then(() => frames(3)) // let the GPU drain the warm-up draw (everything unculled) before the run clock starts
  .then(() => answered) // the map-update card, when there is one
  .then(() => startMenu?.entered)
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
