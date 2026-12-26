// #470 round 7: THE SCAN. Every place in the mechanics sources that emits `land`, sets an actor `grounded`, or writes a
// body's position directly is listed below by file::function with its count and a CATEGORY from a fixed list; a new
// occurrence anywhere — or a changed count — fails this test until it is classified. Gate-B and gate-C rows name the test
// that fails when that site's one call is deleted (the round's mutation check). The SUPPORT list names every "is it
// supported / may it rest here" predicate: each must call the shared cap probe in its own body.
import { describe, expect, it } from 'vitest';

type Cat = 'physics-copy' | 'restore' | 'clears-grounded' | 'arc-step' | 'not-a-body' | 'never-grounds' | 'constructor' | 'gate-A' | 'gate-B' | 'gate-C' | 'water-surface';
const CATS: readonly Cat[] = ['physics-copy', 'restore', 'clears-grounded', 'arc-step', 'not-a-body', 'never-grounds', 'constructor', 'gate-A', 'gate-B', 'gate-C', 'water-surface'];
interface Row { n: number; cats: Cat[]; why?: string }

/** file::function → its occurrences (land emits + grounded assignments + direct position writes) and categories. */
const TABLE: Record<string, Row> = {
  'archer/archer.ts::constructor': { n: 1, cats: ["constructor"] },
  'archer/archer.ts::integrate': { n: 5, cats: ["physics-copy", "restore", "clears-grounded"] }, // (the fifth: shoved by another body while she evades a star, she stays where she was rather than cross a battle's edge or stand in deep water)
  'archer/archer.ts::receiveHit': { n: 1, cats: ["clears-grounded"] },
  'bandit/bandit.ts::constructor': { n: 1, cats: ["constructor"] },
  'bandit/bandit.ts::integrate': { n: 1, cats: ["physics-copy"] },
  'bandit/bandit.ts::runAction': { n: 4, cats: ["gate-B", "arc-step"], why: "capArrive.test.ts › a henchman's vault" },
  'bandit/bandit.ts::setPos': { n: 3, cats: ["restore"] },
  'bandit/bandit.ts::vaultIn': { n: 1, cats: ["arc-step"], why: "arc ends at bandit/bandit.ts::runAction" },
  'bandit/king.ts::constructor': { n: 1, cats: ["constructor"] },
  'bandit/king.ts::integrate': { n: 3, cats: ["physics-copy", "clears-grounded"] },
  'bandit/king.ts::runCharge': { n: 2, cats: ["gate-A"], why: "capSites.test.ts › supportedAt (each step's footing)" },
  'bandit/king.ts::runLeap': { n: 6, cats: ["gate-B", "arc-step", "clears-grounded"], why: "capArrive.test.ts › the Bandit King's chop leap" },
  'bandit/king.ts::stepForward': { n: 1, cats: ["gate-A"], why: "capSites.test.ts › supportedAt (each step's footing)" },
  'bandit/king.ts::stepIn': { n: 1, cats: ["gate-A"], why: "capSites.test.ts › supportedAt (each step's footing)" },
  'bandit/king.ts::walkHome': { n: 1, cats: ["gate-B"], why: "capSites.test.ts › the bandits and the King: standable (the home spot is chosen and placed on the same tick)" },
  'berserker/berserker.ts::constructor': { n: 1, cats: ["constructor"] },
  'berserker/berserker.ts::integrate': { n: 4, cats: ["physics-copy", "restore"] },
  'berserker/berserker.ts::runLeap': { n: 5, cats: ["gate-B", "arc-step", "clears-grounded"], why: "berserker/landing.test.ts › the chop leap and the hop onto a slide-off top" },
  'berserker/berserker.ts::runRush': { n: 2, cats: ["gate-A", "physics-copy", "restore"], why: "capSites.test.ts › supportedAt (each step's footing)" },
  'boss/master/echo.ts::constructor': { n: 1, cats: ["not-a-body"] },
  'boss/master/master.ts::breakCast': { n: 1, cats: ["clears-grounded"] },
  'boss/master/master.ts::cancelAttack': { n: 2, cats: ["gate-B", "restore"], why: "capSites.test.ts › blinkSpotOk (safePoint; else his own vanish pose)" },
  'boss/master/master.ts::constructor': { n: 1, cats: ["constructor"] },
  'boss/master/master.ts::disengage': { n: 2, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (safePoint; else bodyless at his post); capArrive2.test.ts › GROUP › the master" },
  'boss/master/master.ts::glide': { n: 2, cats: ["arc-step"], why: "arc ends at boss/master/master.ts::run (its descend)" },
  'boss/master/master.ts::integrate': { n: 9, cats: ["restore", "physics-copy", "clears-grounded", "gate-B"], why: "capArrive2.test.ts › GROUP › the master (the portal pose, then moveAndCollide the same tick)" },
  'boss/master/master.ts::openPortal': { n: 1, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (spotOk); capArrive2.test.ts › GROUP › the master" },
  'boss/master/master.ts::run': { n: 12, cats: ["gate-B", "gate-A", "arc-step", "never-grounds"], why: "capSites.test.ts › blinkSpotOk (home / portal: safePoint, spotOk on the arrival tick); capSites2.test.ts › 14 dashFoot (foot steps); capArrive2.test.ts › GROUP › the master" },
  'boss/master/master.ts::rushStep': { n: 1, cats: ["physics-copy"] },
  'boss/master/master.ts::tryLeaveLimbo': { n: 1, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (safePoint, the arrival tick); capArrive2.test.ts › GROUP › the master" },
  'boss/shared/stepguard.ts::restoreStep': { n: 3, cats: ["restore"] },
  'boss/shogun.ts::constructor': { n: 1, cats: ["constructor"] },
  'boss/shogun.ts::move': { n: 1, cats: ["physics-copy"] },
  'combat/shuriken.ts::constructor': { n: 1, cats: ["not-a-body"] },
  'combat/shuriken.ts::update': { n: 16, cats: ["not-a-body"] },
  'empress/empress.ts::breakCast': { n: 1, cats: ["gate-B"], why: "capArrive2.test.ts › breakCast on the floor over a chip" },
  'empress/empress.ts::castStep': { n: 1, cats: ["never-grounds"], why: "levitating to cast" },
  'empress/empress.ts::constructor': { n: 1, cats: ["constructor"] },
  'empress/empress.ts::dashStep': { n: 1, cats: ["gate-A"], why: "capSites2.test.ts › 27 footSafe (every dash step)" },
  'empress/empress.ts::depenetrate': { n: 2, cats: ["gate-B", "clears-grounded"], why: "capArrive2.test.ts › GROUP › the Empress (pushed to a free point, ungrounded; physics the next tick)" },
  'empress/empress.ts::descendStep': { n: 4, cats: ["gate-B", "arc-step"], why: "capArrive2.test.ts › a descent whose column gets a chip on its COMPLETION tick (touchOk on the arrival tick); capSites2.test.ts › 25 touchOk" },
  'empress/empress.ts::dropFall': { n: 6, cats: ["gate-B", "arc-step"], why: "capSites2.test.ts › 26 dropColumnOk (the touchdown is validated on the arrival tick)" },
  'empress/empress.ts::dropRecover': { n: 1, cats: ["clears-grounded"] },
  'empress/empress.ts::glideStep': { n: 2, cats: ["arc-step"], why: "arc ends at empress/empress.ts::descendStep" },
  'empress/empress.ts::hopStep': { n: 6, cats: ["gate-B", "arc-step", "clears-grounded"], why: "capArrive.test.ts › the Dragon Empress's hop onto her pillar" },
  'empress/empress.ts::hover': { n: 3, cats: ["never-grounds"], why: "her hover" },
  'empress/empress.ts::integrate': { n: 2, cats: ["physics-copy", "clears-grounded"] },
  'empress/empress.ts::resetFight': { n: 1, cats: ["gate-B"], why: "capArrive2.test.ts › GROUP › the Empress (she comes down where she hovered; her integrate runs moveAndCollide the next tick)" },
  'empress/empress.ts::startAirStun': { n: 1, cats: ["clears-grounded"] },
  'empress/empress.ts::update': { n: 1, cats: ["never-grounds"], why: "the air stun: she hovers 1 m up" },
  'enemies/edge.ts::keepOnSide': { n: 3, cats: ["physics-copy", "restore"], why: "enemies/ninja.ts::keepOnSide for a body of any class: the step physics made, held on its side of the edge where the body is free, or the pose the step began at; `grounded` is not touched and the next tick's physics decides" },
  'enemies/ninja.ts::applyPush': { n: 3, cats: ["physics-copy"] },
  'enemies/ninja.ts::commitLink': { n: 5, cats: ["gate-B", "clears-grounded"], why: "capArrive2.test.ts › GROUP › blade (put at the climb's foot ungrounded; physics the next tick)" },
  'enemies/ninja.ts::constructor': { n: 1, cats: ["constructor"] },
  'enemies/ninja.ts::integrate': { n: 22, cats: ["restore", "physics-copy", "clears-grounded"] },
  'enemies/ninja.ts::keepInBox': { n: 3, cats: ["physics-copy", "restore"], why: "a guard box: the step physics made, held at the box's edge where the body is free, or the pose the step began at; `grounded` is not touched and the next tick's moveAndCollide decides (guardBox.test.ts)" },
  'enemies/battle.ts::clearRoom': { n: 1, cats: ["gate-B"], why: "enemies/battleActs.test.ts › clearRoom skips a slide-off top in the first direction" },
  'enemies/ninja.ts::keepOnSide': { n: 3, cats: ["physics-copy", "restore"], why: "the edge of a heart battle's ground: the step physics made, held on its side of the edge where the body is free, or the pose the step began at; `grounded` is not touched and the next tick's physics decides" },
  'enemies/ninja.ts::knockOff': { n: 3, cats: ["gate-B", "clears-grounded"], why: "capArrive2.test.ts › GROUP › blade (put at the climb's foot ungrounded; physics the next tick)" },
  'enemies/ninja.ts::launch': { n: 1, cats: ["clears-grounded"] },
  'enemies/ninja.ts::receiveHit': { n: 1, cats: ["clears-grounded"] },
  'enemies/ninja.ts::runAction': { n: 17, cats: ["gate-B", "arc-step", "clears-grounded"], why: "capArrive2.test.ts › a climb's mantle whose top gets a chip; a hop onto a 1 m block" },
  'enemies/tideFan.ts::fit': { n: 1, cats: ["not-a-body"], why: "the mark one of a tide's four is sent to round the player; he walks there himself" },
  'enemies/wallWave.ts::pin': { n: 2, cats: ["never-grounds"], why: "his sign on the wall top, rising from behind the coping: wallWave.test.ts › holds the wave standing on a slideTop wall top for the full 2 s sign, then leaps and lands cleanly" },
  'heavy/heavy.ts::airStep': { n: 2, cats: ["arc-step", "clears-grounded"], why: "heavy/leap.test.ts › parabolic vertical leap arc between tower platforms" },
  'heavy/heavy.ts::climbIn': { n: 1, cats: ["physics-copy"] },
  'heavy/heavy.ts::comeDown': { n: 2, cats: ["gate-B"], why: "heavy/leap.test.ts › mid-leap callOff drops cleanly to groundHeight below" },
  'heavy/heavy.ts::constructor': { n: 1, cats: ["constructor"] },
  'heavy/heavy.ts::fly': { n: 1, cats: ["gate-B"], why: "heavy/leap.test.ts › vertical leap landing (verified on Battle.ground, >= 2.5 m ledge, arriveOnCap, body clearance)" },
  'heavy/heavy.ts::integrate': { n: 10, cats: ["physics-copy", "restore", "clears-grounded"] },
  'heavy/heavy.ts::lungeStep': { n: 4, cats: ["physics-copy", "restore"] },
  'heavy/heavy.ts::restart': { n: 2, cats: ["restore"], why: "heavy/entrance.test.ts › restart puts him back at his post behind the door, whole" },
  'heavy/heavy.ts::riposteStep': { n: 4, cats: ["physics-copy", "restore"] },
  'heavy/heavy.ts::runEntrance': { n: 1, cats: ["physics-copy"] },
  'heavy/heavy.ts::setDown': { n: 2, cats: ["gate-B"], why: "heavy/entrance.test.ts › blue knight's entrance (authored start/skip; checks groundHeight and arriveOnCap)" },
  'heavy/heavy.ts::swingStep': { n: 4, cats: ["physics-copy", "restore"] },
  'phantom/appear.ts::leapSweep': { n: 1, cats: ["not-a-body"], why: "a probe pose inside the sweep" },
  'phantom/phantom.ts::areaLeave': { n: 1, cats: ["not-a-body"], why: "phased out (gone, presence 0) at its post until the player enters its area again" },
  'phantom/phantom.ts::cancelSequence': { n: 1, cats: ["clears-grounded"] },
  'phantom/phantom.ts::constructor': { n: 1, cats: ["constructor"] },
  'phantom/phantom.ts::huntArrivalExists': { n: 1, cats: ["not-a-body"], why: "a stand-in player in a probe's own simulation; nobody in play is moved" },
  'phantom/phantom.ts::huntDraw': { n: 2, cats: ["not-a-body"], why: "a drawing only, while phased; it turns solid through materialize (huntcap.test.ts › a drawn shadow that answers turns solid where a body fits)" },
  'phantom/phantom.ts::integrate': { n: 17, cats: ["physics-copy", "restore", "clears-grounded"] }, // barredStep rejects a separation shove across the stretched leash: restore the full pre-shove XYZ, not a new landing; moveAndCollide checks walls and footing this same tick.
  'phantom/phantom.ts::leapStep': { n: 2, cats: ["gate-B", "arc-step"], why: "capArrive.test.ts › the phantom's leap (landingPoseFree at the landing)" },
  'phantom/phantom.ts::materialize': { n: 2, cats: ["gate-B", "clears-grounded"], why: "capSites.test.ts › appear standable (findRestSpot → spotOk, same tick); capArrive2.test.ts › GROUP › phantom" },
  'phantom/phantom.ts::receiveHit': { n: 4, cats: ["clears-grounded"] },
  'phantom/phantom.ts::updateBody': { n: 2, cats: ["gate-A"], why: "the sleeper held at its rest spot (huntRestSpot, picked through placeOnGround: never on a cap): capSites.test.ts › placeOnGround" },
  'phantom/phantom.ts::rehide': { n: 1, cats: ["not-a-body"], why: "hidden (no body) at its post until it materializes" },
  'phantom/phantom.ts::restart': { n: 2, cats: ["restore", "clears-grounded"], why: "resets to its authored spawn post (firstPost) with placed = grounded = false, so next update places it as at spawn" },
  'phantom/phantom.ts::runSequence': { n: 1, cats: ["not-a-body"], why: "withdrawn (no body) at its post until it materializes" },
  'phantom/phantom.ts::startLeap': { n: 1, cats: ["clears-grounded"] },
  'phantom/phantom.ts::startTell': { n: 2, cats: ["gate-B"], why: "capSites.test.ts › appear standable (spotOk re-checks the mark on the arrival tick, every branch)" },
  'phantom/phantom.ts::turnWhileGone': { n: 1, cats: ["not-a-body"], why: "phased out (seq === 'gone', presence 0) while waiting for the battle's turn; pos holds the planned spot for visibility checks until startTell/materialize" },
  'player/enclosure.ts::openHeadings': { n: 1, cats: ["not-a-body"], why: "a probe body" },
  'player/motor.ts::abortMantle': { n: 4, cats: ["restore", "clears-grounded"] },
  'player/motor.ts::centreOnNarrow': { n: 2, cats: ["clears-grounded"], why: "attached to a narrow face (climb): not standing" },
  'player/motor.ts::climbStep': { n: 4, cats: ["restore"] },
  'player/motor.ts::constructor': { n: 1, cats: ["constructor"] },
  'player/motor.ts::eaveHang': { n: 3, cats: ["clears-grounded"], why: "an eave hang: not standing" },
  'player/motor.ts::enterClimb': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::enterClimbZone': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::enterSwim': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::hurt': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::jump': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::kick': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::land': { n: 1, cats: ["physics-copy"], why: "emitted from a physics landing (core never grounds on a cap)" },
  'player/motor.ts::ledgeHangStep': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::mantleStep': { n: 10, cats: ["gate-B", "arc-step", "clears-grounded"], why: "capArrive.test.ts › a mantle onto a 1.6 m terrace" },
  'player/motor.ts::move': { n: 7, cats: ["gate-B", "physics-copy", "clears-grounded"], why: "capArrive2.test.ts › motor move: the steep-ground override (core's capStop and the slide-top branch after it)" },
  'player/motor.ts::prepare': { n: 1, cats: ["gate-B"], why: "capArrive2.test.ts › his first placement (prepare → resolveSupport)" },
  'player/motor.ts::reset': { n: 6, cats: ["gate-B"], why: "capArrive.test.ts › Motor.reset never LEAVES him at a pose on a cap" },
  'player/motor.ts::resolveSupport': { n: 1, cats: ["gate-B"], why: "capArrive2.test.ts › his first placement (prepare → resolveSupport)" },
  'player/motor.ts::skimStep': { n: 11, cats: ["water-surface", "physics-copy", "clears-grounded"], why: "grounded on the WATER surface, or from the step's moveAndCollide" },
  'player/motor.ts::skimStepUp': { n: 4, cats: ["gate-B"], why: "capSites2.test.ts › 5 the motor's own step-up" },
  'player/motor.ts::snugToCylinder': { n: 2, cats: ["clears-grounded"], why: "attached to a pole (climb): not standing" },
  'player/motor.ts::startAirDash': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::startSkim': { n: 2, cats: ["water-surface"], why: "grounded on the WATER surface; no solid is the support" },
  'player/motor.ts::startWallRun': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::step': { n: 5, cats: ["gate-B", "clears-grounded"], why: "capArrive2.test.ts › GROUP › the player (a relocation: the same tick's moveAndCollide decides; Phase ends: capSites2.test.ts › 4 phaseEnd)" },
  'player/motor.ts::tryHang': { n: 4, cats: ["clears-grounded"], why: "a ledge hang: not standing" },
  'player/motor.ts::tryMantle': { n: 1, cats: ["clears-grounded"] },
  'player/motor.ts::wallJump': { n: 1, cats: ["clears-grounded"] },
  'player/player.ts::revealOut': { n: 3, cats: ["gate-B"], why: "capArrive2.test.ts › GROUP › the player (revealed, then the same tick's moveAndCollide decides)" },
  'player/player.ts::separate': { n: 7, cats: ["restore"] },
  'ronin/ronin.ts::constructor': { n: 1, cats: ["constructor"] },
  'ronin/ronin.ts::dashStep': { n: 1, cats: ["physics-copy"] },
  'ronin/ronin.ts::disengage': { n: 2, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (safePoint; else bodyless at his post); capArrive2.test.ts › GROUP › the Ronin" },
  'ronin/ronin.ts::endStringEarly': { n: 1, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (handoffAt); capArrive2.test.ts › GROUP › the Ronin" },
  'ronin/ronin.ts::integrate': { n: 2, cats: ["physics-copy", "clears-grounded"] },
  'ronin/ronin.ts::openPortal': { n: 1, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (spotOk); capArrive2.test.ts › GROUP › the Ronin" },
  'ronin/ronin.ts::run': { n: 4, cats: ["gate-B"], why: "ronin/capEvade.test.ts › the reviewer's (c) (spotOk on the evade / portal arrival tick); capArrive2.test.ts › GROUP › the Ronin" },
  'ronin/ronin.ts::runBeat': { n: 2, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (safePoint / handoffAt, the arrival tick); capArrive2.test.ts › GROUP › the Ronin" },
  'ronin/ronin.ts::tryLeaveLimbo': { n: 1, cats: ["gate-B"], why: "capSites.test.ts › blinkSpotOk (safePoint); capArrive2.test.ts › GROUP › the Ronin" },
  'shared/kinematics.ts::offTrunkTop': { n: 5, cats: ["gate-A", "clears-grounded"], why: "the shared exit: a collision-free step off the top; home through placeOnGround" },
  'shared/kinematics.ts::onCapAt': { n: 3, cats: ["not-a-body"], why: "the probe body" },
  'shared/kinematics.ts::placeOnGround': { n: 3, cats: ["gate-A"], why: "capSites.test.ts › shared placeOnGround" },
  'sorcerer/sorcerer.ts::arrive': { n: 1, cats: ["never-grounds"], why: "in the air: warp arrival on dry ground via shared warp.ts" },
  'sorcerer/sorcerer.ts::admit': { n: 3, cats: ["gate-B"], why: "sorcerer/post.test.ts › a post on a top nobody can stand on (moved off it before his first step)" },
  'sorcerer/sorcerer.ts::climbTo': { n: 1, cats: ["never-grounds"], why: "in the air: his height on the crossing from a perch" },
  'sorcerer/sorcerer.ts::constructor': { n: 1, cats: ["constructor"] },
  'sorcerer/sorcerer.ts::fall': { n: 1, cats: ["water-surface"], why: "dead: he comes to rest on the water's surface" },
  'sorcerer/sorcerer.ts::fly': { n: 2, cats: ["never-grounds"], why: "in the air, or his calm walk: `level` follows the ground (never over a cap: sorcerer/post.test.ts › his calm walk)" },
  'sorcerer/sorcerer.ts::glide': { n: 3, cats: ["never-grounds", "restore"], why: "in the air: his crossing from a perch to his fighting ground" },
  'sorcerer/sorcerer.ts::idle': { n: 2, cats: ["never-grounds"], why: "back home, over his post: the last 5 cm in x and z, still aloft" },
  'sorcerer/sorcerer.ts::level': { n: 1, cats: ["never-grounds"], why: "his height over the ground" },
  'sorceress/sorceress.ts::admit': { n: 1, cats: ["gate-B"], why: "sorceress/sorceress.test.ts › post lift on admission" },
  'sorceress/sorceress.ts::constructor': { n: 1, cats: ["constructor"] },
  'sorceress/sorceress.ts::fall': { n: 1, cats: ["water-surface"], why: "dead: she comes to rest on the water's surface" },
  'sorceress/sorceress.ts::fly': { n: 3, cats: ["never-grounds"], why: "in the air: hover height follows her ground" },
  'sorceress/sorceress.ts::glide': { n: 2, cats: ["never-grounds", "restore"], why: "in the air: her 2 s descent from the balcony to her duel ground" },
  'sorceress/sorceress.ts::planSpell': { n: 2, cats: ["restore"], why: "asks what she would cast from a place she may warp to: her own place is put back in the same call" },
  'sorceress/sorceress.ts::startAgain': { n: 1, cats: ["restore"], why: "battle restart: returns to her post" },
  'sorceress/sorceress.ts::stepSlip': { n: 1, cats: ["never-grounds"], why: "in the air: warp arrival on dry ground via shared warp.ts" },
  'sorceress/sorceress.ts::enter': { n: 1, cats: ["never-grounds"], why: "in the air: Act 4 float entrance start at balcony" },
  'sorceress/sorceress.ts::skipEnter': { n: 1, cats: ["never-grounds", "restore"], why: "in the air: Act 4 entrance skipped straight to duel ground" },
  'sorceress/sorceress.ts::stepEntrance': { n: 2, cats: ["never-grounds"], why: "in the air: smooth 2 s float down from balcony to duel ground" },
  'sorceress/spells.ts::constructor': { n: 1, cats: ["constructor"] },
  'sorceress/spells.ts::touch': { n: 1, cats: ["never-grounds"], why: "flying peony light stops at solid hit point" },
  'sorceress/spells.ts::update': { n: 2, cats: ["never-grounds"], why: "flying peony light advances along its path" },
  'wanderer/leap.ts::stepMotion': { n: 3, cats: ["gate-B", "arc-step", "clears-grounded"], why: "wanderer/leap.test.ts › parabolic marked leap flight across the Watch collapsed stair (isFree every step, arriveOnCap on landing)" },
  'wanderer/wanderer.ts::constructor': { n: 1, cats: ["constructor"] },
  'wanderer/wanderer.ts::integrate': { n: 7, cats: ["physics-copy", "restore"] },
  'wanderer/wanderer.ts::leapHost': { n: 3, cats: ["gate-B", "arc-step", "clears-grounded"], why: "wanderer/leap.test.ts › host accessor forwarding pos & grounded writes for WandererLeaper.stepMotion (isFree + arriveOnCap)" },
  'wanderer/wanderer.ts::runEntrance': { n: 1, cats: ["physics-copy"] },
  'wanderer/wanderer.ts::runLeap': { n: 4, cats: ["gate-B", "arc-step", "clears-grounded"], why: "wanderer/wanderer.test.ts › his leap back onto a chip that came under it after take-off" },
  'wanderer/wanderer.ts::runLunge': { n: 4, cats: ["gate-A", "physics-copy", "restore"], why: "capSites.test.ts › supportedAt (each step's footing)" },
  'wanderer/wanderer.ts::setDown': { n: 4, cats: ["gate-B"], why: "wanderer/wanderer.test.ts › KEEPER ENTRANCE (authored entrance start/skip; checks isFree and arriveOnCap)" },
  'wisp/wisp.ts::constructor': { n: 1, cats: ["never-grounds"], why: "a wisp hovers" },
  'wisp/wisp.ts::drift': { n: 3, cats: ["never-grounds"], why: "a wisp hovers" },
  'wisp/wisp.ts::runDash': { n: 5, cats: ["never-grounds"], why: "a wisp hovers" },
  'wisp/wraith.ts::constructor': { n: 1, cats: ["never-grounds"], why: "a wisp hovers" },
  'wisp/wraith.ts::runReturn': { n: 6, cats: ["never-grounds"], why: "a wisp hovers (returns to authored post)" },
  'wisp/wraith.ts::beginRise': { n: 3, cats: ["never-grounds"], why: "a wisp hovers (rise spot checked by ghostSpotOk)" },
  'wisp/wraith.ts::drift': { n: 3, cats: ["never-grounds"], why: "a wisp hovers" },
  'wisp/wraith.ts::runDash': { n: 5, cats: ["never-grounds"], why: "a wisp hovers" },
};

/** Gate C: every "is it supported / may it rest here" predicate, and the test that fails when its cap call is deleted. */
const SUPPORT: [string, string][] = [
  ['bandit/bandit.ts::holdSupport', "capArrive.test.ts › Sol's (4)"],
  ['bandit/bandit.ts::staticSupport', "capArrive.test.ts › Sol's (4)"],
  ['bandit/common.ts::supportedAt', 'capSites.test.ts › supportedAt'],
  ['bandit/common.ts::standable', 'capSites.test.ts › bandit standable'],
  ['bandit/groundPath.ts::sampleCell', 'capSites2.test.ts › 19 cell()'],
  ['enemies/ninja.ts::staticSupport', "capArrive2.test.ts › the blades' staticSupport"],
  ['enemies/steer.ts::safeFooting', "capArrive2.test.ts › steer's safeFooting"],
  ['enemies/nav.ts::supportAt', 'capSites.test.ts › nav supportAt'],
  ['heavy/heavy.ts::supported', 'capSites.test.ts › the heavy: supported'],
  ['archer/archer.ts::footingOk', 'capSites.test.ts › the archer: footingOk'],
  ['phantom/appear.ts::standable', 'capSites.test.ts › appear standable'],
  ['phantom/appear.ts::landingPoseFree', "capArrive.test.ts › the phantom's leap"],
  ['ronin/blink.ts::blinkSpotOk', 'capSites.test.ts › blinkSpotOk; ronin/capEvade.test.ts'],
  ['wisp/wisp.ts::ghostSpotOk', 'capSites2.test.ts › 30 ghostSpotOk'],
  ['boss/master/master.ts::footOk', 'capSites.test.ts › the master: footOk'],
  ['boss/master/master.ts::dashFoot', 'capSites2.test.ts › 14 dashFoot'],
  ['empress/empress.ts::landingOk', 'capSites2.test.ts › 24 landingOk'],
  ['empress/empress.ts::touchOk', 'capSites2.test.ts › 25 touchOk'],
  ['empress/empress.ts::dropColumnOk', 'capSites2.test.ts › 26 dropColumnOk'],
  ['empress/empress.ts::footSafe', 'capSites2.test.ts › 27 footSafe'],
  ['player/motor.ts::settles', 'capSites.test.ts › placedSafe'],
  ['player/motor.ts::safePose', 'capSites.test.ts › safePose'],
  ['player/motor.ts::capUnderFootprint', 'capArrive2.test.ts › his first placement (prepare → resolveSupport)'],
  ['shared/kinematics.ts::placeOnGround', 'capSites.test.ts › shared placeOnGround'],
];
/** Support QUERIES that return a height or a shape, not a verdict: every predicate built on them is gated above. */
export const SUPPORT_HEIGHTS: Record<string, string> = {
  'bandit/bandit.ts::supported': 'calls supportedAt (gated)',
  'wanderer/wanderer.ts::supported': 'calls supportedAt (gated)',
  'berserker/berserker.ts::supported': 'calls supportedAt (gated)',
  'bandit/king.ts::footSupport': "a height; the King's steps are judged by supportedAt (gated)",
  'player/motor.ts::standable': "a shape query; the poses it blesses are settled through settles / resolveSupport (gated)",
  'player/motor.ts::supportUnder': 'a height; as standable',
  'enemies/steer.ts::groundTop': 'a height; safeFooting and nav supportAt are gated',
  'enemies/steer.ts::innerSupport': 'a height; as groundTop',
  'phantom/appear.ts::supportAt': 'a height; standable and landingPoseFree are gated',
  'combat/playerCombat.ts::supportedRun': "an attack path's length; the motor moves him through physics (core reports capStop; the shed)",
  'shared/support.ts::supportKind': 'on the corpse branch: joins when it merges',
};

// ---------------------------------------------------------------- the scan (the same rules as the table was built by)
type FS = { readdirSync(p: string, o: { recursive: boolean }): string[]; readFileSync(p: string, e: string): string };
const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;
const ROOT = decodeURIComponent(new URL('../', import.meta.url).pathname);
const EXCL = /(\.test\.ts$|testkit|\/testing\/|probekit|botkit\.ts$|kingkit\.ts$|huntkit\.ts$|review-sleep-kit\.ts$|reviewer-fair-kit\.ts$|bandit\/bots\.ts$|heavy\/reviewer-slice-court-kit\.ts$|wanderer\/bench\.ts$)/;
const MEMBER = /^  (?:(?:private|public|protected|static|async|readonly|override|get|set)\s+)*(\w+)\s*(?:<[^>]*>)?\(/;
const TOPFN = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)/;
const CLS = /^(?:export\s+)?(?:abstract\s+)?class\s+(\w+)/;
const DECL = /^  (?:(?:private|public|protected|readonly|static|declare)\s+)*\w+[!?]?\s*(?::[^=(]+)?=[^=>]/;
const COMMENT = /^\s*(\*|\/\*|\/\/)/;
const PATS: RegExp[] = [/emit\('land'/, /\bgrounded\s*=[^=]/, /(this\.pos|\bpos|body\.pos)(\.[xyz])?\s*[-+*]?=[^=]/, /Object\.assign\((this\.pos|[\w.]*\bpos)\s*,/];
const SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'super', 'constructor_']);

function scan(): { counts: Map<string, number>; bodies: Map<string, string[]> } {
  const counts = new Map<string, number>();
  const bodies = new Map<string, string[]>();
  const files = fs.readdirSync(ROOT, { recursive: true }).filter((f) => f.endsWith('.ts') && !EXCL.test(f)).sort();
  for (const rel of files) {
    let fn = '(top)';
    for (const l of fs.readFileSync(ROOT + rel, 'utf8').split('\n')) {
      const m = MEMBER.exec(l) ?? TOPFN.exec(l);
      if (m && !SKIP.has(m[1])) fn = m[1];
      else if (CLS.test(l)) fn = '(class)';
      const key = `${rel}::${fn}`;
      let b = bodies.get(key);
      if (!b) bodies.set(key, (b = []));
      b.push(l);
      if (DECL.test(l) || COMMENT.test(l)) continue;
      const code = l.split('//')[0];
      for (const p of PATS) if (p.test(code) && !/\b(const|let|var)\b/.test(code.split('=')[0])) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return { counts, bodies };
}

describe('#470 round 7: every land / grounded / position write in the mechanics is classified', () => {
  const { counts, bodies } = scan();
  it('the scan finds every row of the table, with its count, and nothing the table does not name', () => {
    const bad: string[] = [];
    for (const [k, n] of counts) if (!TABLE[k]) bad.push(`UNCLASSIFIED ${k} (${n})`);
    else if (TABLE[k].n !== n) bad.push(`COUNT ${k}: the table says ${TABLE[k].n}, the source has ${n}`);
    for (const k of Object.keys(TABLE)) if (!counts.has(k)) bad.push(`STALE ${k}: no longer in the source`);
    expect(bad).toEqual([]);
  });
  it('every row has categories from the fixed list; gate-B / gate-C / arc-step rows say what covers them', () => {
    const bad: string[] = [];
    for (const [k, r] of Object.entries(TABLE)) {
      if (!r.cats.length || r.cats.some((c) => !CATS.includes(c))) bad.push(`${k}: ${r.cats.join(',')}`);
      if ((r.cats.includes('gate-B') || r.cats.includes('gate-C') || r.cats.includes('arc-step')) && !r.why) bad.push(`${k}: names no test / arrival`);
    }
    expect(bad).toEqual([]);
  });
  it('every gate-C support predicate calls the shared cap probe in its own body', () => {
    const bad: string[] = [];
    for (const [k] of SUPPORT) {
      const b = bodies.get(k);
      if (!b) bad.push(`${k}: not found`);
      else if (!b.some((l) => /\b(onCap|onCapAt|supportOnCap|arriveOnCap|capUnderFootprint|capAtSettle|nearestOffCap)\(/.test(l.split('//')[0]))) bad.push(`${k}: no cap probe`);
    }
    expect(bad).toEqual([]);
  });
});
