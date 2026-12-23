# River Ninja — mechanics plan (3D)

Owner: mechanics lead (Fable). Coders: five Opus threads. Review: Astra. Integration: the captain.
Numbers live in [`src/mechanics/shared/tuning.ts`](../../src/mechanics/shared/tuning.ts); this document says what they mean.
Everything stays inside the 3D contract (`src/core/contract.ts`): meters and seconds, +Y up, yaw 0 faces +Z, `pos` = feet,
60 Hz fixed step, `GRAVITY` 32. The 2D prototype (tag `prototype-2d`) is reference only.

## 0. Design pillars

1. **Flow first.** The ninja never stops unless the player stops him. Every traversal move exits into another with speed
   kept (slide → jump, wall run → wall jump, mantle → sprint). No fall damage, no stamina.
2. **Left hand plays, right hand looks.** Every action is on WASD + Space, Shift, Ctrl/C, Q, E, R, F, X, Tab, or a mouse
   button. Mechanics read logical actions only (`core/input.ts` owns bindings). No action may need a right-hand key, a
   key chord beyond "hold a direction + one key", or precise mouse aim to work (soft targeting covers melee, aim assist
   covers throws).
3. **Camera-relative.** Movement is `moveDirWorld(input)`; the body turns to face where it moves. Combat and shurikens
   act toward the screen centre. Lock-on (Q) is optional — everything works without it.
4. **Fast in, fast out.** The sword starts on the press (4 frames to the first active frame). The dodge fires on the Shift press. Dodge cancels
   swipes. There is no block.
5. **Fragile.** 5 HP pips. A ninja slash is 1, a shogun hit 2–3. Survival = i-frames and positioning.
6. **Stealth is a shortcut, not a mode.** Unseen + sneaking behind, or plunging from above = instant kill. Being seen
   starts a short clock (the shout delay) before the squad knows.
7. **Shoguns are walls.** Slow, about a third of damage taken, never flinch from hits; beaten by reading long telegraphs, punishing
   long recoveries and breaking poise.

## 1. Architecture

```
core (captain)          contract, physics (heightfield + boxes), sim, input, camera, three stage, greybox renderers
mechanics/shared (lead) tuning · kinematics · player (seam) · damage · hitbox · targeting · perception · enemy · testing/stubs
mechanics/player        createPlayer(opts): PlayerActor                 — motor + health + (injected) combat
mechanics/combat        createCombatKit(): CombatKit                    — swipes, charge spin, lock-on, shuriken, assassination
mechanics/enemies       createNinja: EnemyFactory                       — perception, awareness FSM, squad tactics
mechanics/boss          createShogun: EnemyFactory                      — shogun FSM, attacks, poise, phases
world                   buildRiverValley(seed): Level, builders, validateLevel
```

Rules: mechanics never import `three`, `render`, `ui`, or another mechanics module's folder — only `core/**` (not
`core/three.ts`, `core/greybox.ts`) and `mechanics/shared/**`. Cross-module needs are injected by the page / game.
`src/world/**` imports only `core/**` (it copies the `REACH` numbers it needs; its POC page may import mechanics).
Integration convention for every body: semi-implicit Euler at `FIXED_DT` — gravity into `vel.y` first
(`kinematics.ts` `applyGravity`), then `physics.moveAndCollide(body, dt, { wasGrounded, stepHeight, snapDown })`.

Wiring (every POC page and `src/game/registry.ts`):

```ts
const sim = new Sim(level);
const kit = createCombatKit();                               // one per Sim
const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
sim.add(player);                                             // player FIRST: enemies see this step's player state
spawnEnemies(level, { ninja: createNinja, shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
// per step:  sim.step(input.sample(dt), FIXED_DT * timeScale)        per frame: buildHudView(sim.actors, sim.player, paused)
```

Actor ids: player = `PLAYER_ID` (1); enemies = their `EnemySpawn.id`; projectiles / runtime = `ctx.nextId()`.

### 1.1 The player seam (motor ↔ combat) — `shared/player.ts`

Per step, inside `PlayerActor.update(ctx)`:

1. timers (health, regen, respawn);
2. `directive = combat.update(ctx, self, motor)` — combat reads `ctx.input` and last step's `MotorView`, advances its
   attack and lock-on machines, delivers hits, and returns a `MotorDirective`;
3. the motor steps with that directive (it alone writes `pos` / `vel` / `yaw`);
4. `view()` = motor anim, replaced by `directive.anim` when present; `targetId` = `directive.targetId`.

`MotorDirective` is rebuilt every step (stateless), so nothing can leave the motor locked:

| Field | Meaning |
|---|---|
| `moveScale` | input authority 0..1; 0 removes input only (momentum still slides under friction) |
| `gravityScale` | air swipe / spin hang |
| `allowJump`, `allowDodge`, `allowTurn`, `allowParkour` | what the motor may start this step; a dodge that starts always cancels the combat action |
| `maxSpeed` | caps speed from input (no sprint while charging) |
| `faceYaw` | lock-on strafe: body turns toward this yaw, moves in any direction at `MOVE.strafeSpeed`; sprint, slide and all parkour modes ignore it |
| `snapYaw`, `setVelXZ`, `setVelY`, `snapTo` | one-shots: face now, replace horizontal / vertical velocity, teleport if the body fits |
| `invulnerable`, `noise`, `targetId`, `anim` | combat-granted i-frames, sword noise, lock target id for the view, animation override |

`FREE` = no constraint. `ROOTED` = `moveScale` 0 **and** `setVelXZ` (0,0) every step, no jump / dodge / turn / parkour —
the assassination strike uses `{ ...ROOTED, invulnerable: true, anim }`.

The Player calls `combat.interrupt(reason)` on `'hurt' | 'dead' | 'respawn' | 'dodge' | 'parkour'` (parkour = the motor
entered a mode where `canAttackIn(mode)` is false). `testing/stubs.ts` `StubPlayer` is the reference implementation;
`createPlayer` must pass the same seam tests (`shared.test.ts` › "player seam").

`receiveHit` on the player, in order: dead → `NO_HIT`; dodge i-frames → emit `perfectDodge` once per dodge, return
`EVADED`; mercy invulnerability or `directive.invulnerable` → `EVADED`; else damage, knockback, `playerDamaged`, hitstun
(`PLAYER.hitstun`, or `hitstunHeavy` for a `heavy` hit) + mercy window, `combat.interrupt('hurt')`; at 0 HP `playerDied`,
respawn after `PLAYER.respawnDelay` at the last checkpoint.

No stale state: while the motor is `hurt` or `dead`, right after a respawn, and from the step a dodge starts, the
directive in force is `FREE`. Death clears `hidden` and noise. Respawn resets every motor flag.

Hazards (`deepWater`, `killVolume`, falling below `level.bounds`) are not an instant kill: lose 1 pip, return to the last
safe ground with the mercy window; dead only at 0 HP.

### 1.2 Damage, poise, hit volumes — `shared/damage.ts`, `shared/hitbox.ts`

- Attackers always call `deliverHit(ctx, target, makeHit(attacker, target, spec))`. It emits `hit`, or `deflect` when
  armour / invulnerability stopped it (not when a dodge evaded it), plus `timeScale` hit-stop and `shake` from `FEEL`.
  Victims emit only their own events (`playerDamaged`, `playerDied`, `perfectDodge`, `bossDefeated`).
- Hit volumes are tested against the targets' body boxes (`Actor.bounds()`):
  `Wedge` (horizontal pie slice with thickness: `center`, bisector `dir`, `radius`, total `arc`, `halfHeight` or
  `yMin..yMax`) for swipes, slashes and the shogun's sweep; `targetsInSphere` (optional height band) for the spin, slam
  and anti-air; `targetsInCapsule` for thrusts; `targetsInRing` for the ground shockwave. `HitOnce` = one hit per target
  per swing.
- **Walls block melee**: every query requires `clearPath` (solids and terrain) from the attack origin to the body; opt
  out with `throughWalls` only for attacks meant to penetrate.
- Stagger and poise (captain decision, `contract.ts` `HitInfo.heavy`): a `heavy` hit always staggers ninjas and the
  player. Shoguns ignore hit-stagger and stagger only when their poise pool breaks. Poise damage travels on the hit as
  `MechanicsHitInfo.poiseDamage` (`HitSpec.poiseDamage` → `makeHit` → `deliverHit` → `receiveHit`; read with
  `poiseOf(hit)`), never scaled by HP resistance. Heavy player hits: finisher, spin at charge ≥ 0.5, assassination.
- Bodies are solid to each other (`shared/separation.ts`): each actor calls `applySeparation(ctx, self, body, grounded)`
  (passing its real `body` with `vel`) once per step before its own `moveAndCollide`. It removes the part of the
  actor's velocity that points into an overlapped body and resolves the overlap in one step, so nobody runs through
  anybody. Equal bodies share the correction; a shogun never yields (others slide around him); a dodging player passes
  through everyone — rolling through an enemy is the core defensive move.
- Projectiles resolve the earliest impact along each step's segment (`segmentBox` entry `t` on inflated body boxes vs.
  the `raycast` `t` for solids / terrain).

### 1.3 Targeting — `shared/targeting.ts`

- **Lock-on** (Q / middle mouse, toggle): `pickLockTarget` chooses the living hostile nearest the **screen centre**
  (smallest angle between the camera view direction and camera → chest), within 22 m of the player, within 30° of the
  view direction, visible from the player's chest. The lock drops when the target dies or passes 28 m, or after 2 s
  without line of sight; when the target dies it jumps to the best target within 10 m, else unlocks. **Q while locked
  switches** to the candidate nearest the screen centre other than the current target when it is at least 5° closer to
  the centre than the current one; otherwise Q unlocks (so Q is both "next target" and "release"). Combat owns the
  state, emits `lockOn`, reports `CombatHud.lockOn` (chest position) and `MotorDirective.targetId`, and sends `faceYaw`
  so the motor strafes. Sprinting or any parkour move keeps the lock but frees the body.
- **Soft target** (no lock): on every swipe start `pickSoftTarget(wantDir)` — `wantDir` = move input if held, else
  camera forward — picks the best enemy within 3.6 m (what the first swipe's step can actually reach) and 60°; the swipe `snapYaw`s to it and its forward step
  (`stepTowardTarget`) stops 1.3 m short. With no target the swipe goes along `wantDir`. This is what makes melee work
  with the mouse only loosely aimed.
- **Shuriken aim** (`throwDirection`): lock target's chest → else a hostile within 4° of the camera ray (aim assist) →
  else the point under the screen centre (`aimPoint`: camera ray vs. world, 60 m).

### 1.4 Perception and stealth — `shared/perception.ts`

- The player publishes `stealth(): { sneaking, hidden, noiseRadius }` each step. `hidden` = sneaking inside a `grass`
  zone and not attacking.
- Enemies sense only through `canSee` (range; horizontal cone ± 50° around yaw; vertical limits +30° / −60°, so perches
  and rooftops are blind spots; line of sight to head, chest or shins; `shadow` zones × 0.55 range; hidden → seen only
  within 2.5 m), `detectionRate` (meter fill per second) and `canHear` (noise radius, walls do not block).
- Assassination: `assassinationOpening(attacker, target)` is the rule. `'above'` — attacker's feet 0.6–8 m over the
  target's head within 2.5 m horizontally (falling, or standing on a wall, roof or ledge) — needs no sneak. `'behind'` —
  within 2.2 m, level (± 1 m), inside the 70° half-cone around the target's back — requires the attacker to be
  **sneaking** (`stealth().sneaking`, the motor state of the previous step; pressing sneak and attack together swipes).
  Enemies implement `canBeAssassinatedBy` = alive ∧ awareness ∈ {unaware, suspicious} ∧ `assassinationOpening`.
  Combat calls `findAssassinationTarget` every step.

### 1.5 Event conventions (agreed with VFX and the captain)

| Event | `pos` | Notes |
|---|---|---|
| `swipe` | attacker's chest (arc centre) | `dir` = BISECTOR of the arc (horizontal unit), `arc` = total swept angle, `radius` = reach, `planeNormal` = `swipePlaneNormal(dir, tiltDeg)`. Even `comboIndex` sweeps right-handed about `planeNormal`, odd sweeps back. Emitted at swipe start. Enemy slashes and the shogun's sweep emit it too. |
| `chargeStart` / `chargeRelease` | chest | `chargeRelease.radius` = actual hit radius |
| `hit` / `deflect` | contact point (default: target body centre) | emitted by `deliverHit` only (and by combat for a cut shuriken) |
| `jump` / `land` / `dodge` / `footstep` | feet | `footstep` every 0.32 s walking, 0.24 s running, 0.17 s sprinting; `surface` from the ground solid's material, `'terrain'`, `'grass'` (in a grass zone) or `'water'` |
| `wallContact` | contact point at chest height | on entering wall run / wall slide / climb, with the wall `normal` |
| `splash` | point on the water surface | size 0..1 |
| `awareness` / `enemyTelegraph` | enemy feet | every ninja slash and throw and every boss attack emits a telegraph at wind-up start; `duration` = real (phase-scaled) time until the strike is active; kinds: ninja `slash` / `throw`, boss `sweep` / `slam` / `thrust`, boss anti-air → `slash` |
| `assassinate` | target body centre | by player combat once per assassination / ambush, before its `hit`; `yaw` = attacker's yaw |
| `lockOn` | — | by player combat whenever the lock target changes (`null` = unlocked) |
| `throw` | spawn point | via `throwShuriken` only |

### 1.6 Animation sync (real rig: `public/models/clips.json`)

Characters are animated with the Quaternius Universal Animation Library. The contract is unchanged: the renderer maps
`CharacterView.anim` + `animTime` + `animProgress` to clips and time-scales them to our state durations. Two rules:

1. **Every timed state reports `animProgress` 0..1** over its full duration (swipe, airSwipe, chargeSpin, throw,
   assassinate, dodge, airDash, mantle, vault, land, hurt, stagger, windup, attack, sweep, slam, thrust, recover), so the
   renderer can scrub the clip by progress. Looping states (run, sprint, climb, wall run, slide loop) report 0 and use
   `animTime`. `chargeWindup` reports `charge`.
2. **State durations were sized against the clips** so nothing plays faster than about 2× unless gameplay needs it:

| State | Duration (s) | Clip | Clip length | Playback |
|---|---|---|---|---|
| swipe 1 / 2 / 3 | 0.30 / 0.32 / 0.50 | Sword_Light_A / B / C | 0.37 / 0.43 / 0.87 | 1.2× / 1.3× / 1.7× |
| air swipe | 0.30 | Sword_Aerial_A | 0.40 | 1.3× |
| charge spin (active + recovery) | 0.55 | Sword_Heavy_A | 0.73 | 1.3× |
| throw (overlay) | 0.45, release at 0.10 | OverhandThrow | 1.33 | 3× |
| dodge roll | 0.45 (cancellable from 0.32) | Roll | 1.47 | 3.3× — the renderer may trim the get-up |
| mantle / vault | 0.32 / 0.30 | ClimbLedge / SafetyVault | 0.63 / 0.73 | 2× / 2.4× |
| hurt / heavy hurt | 0.25 / 0.40 | Hit_Chest / Hit_Knockback | 0.33 / 0.83 | 1.3× / 2.1× |
| ninja slash (telegraph + lunge + active + recover) | ≈ 1.0 | Sword_Heavy_A or Sword_Light_C | 0.73 / 0.87 | ≈ 0.8× |
| shogun sweep / slam / thrust / anti-air (whole attack) | 1.76 / 2.32 / 1.8 / 1.22 | Sword_Heavy_D / Sword_GroundPound / Sword_Dash / Sword_UpperCut | 2.33 / 1.17 / 1.57 / 0.70 | windup, active and recover are separate anim states: the renderer splits the clip at the strike |

Gameplay windows (startup, active frames, i-frames, cancel points) are never stretched to fit a clip; if a clip cannot
keep up, the renderer trims or blends.

**Where the hit sits in `animProgress`** (measured on the rig by the combat coder; the renderer remaps each clip
piecewise so its blade swing covers this window — startup compressed before it, recovery after it):

| State | Our active window (progress) | Clip's blade swing (clip progress) |
|---|---|---|
| swipe 1 (comboIndex 0, Sword_Light_A) | 0.20–0.47 | 0.45–0.80, peak 0.49 |
| swipe 2 (comboIndex 1, Sword_Light_B) | 0.19–0.44 | 0.45–0.62, peak 0.59 |
| swipe 3 (comboIndex 2, Sword_Light_C) | 0.24–0.44 | 0.47–0.57, peak 0.54 |
| air swipe (Sword_Aerial_A) | 0.17–0.47 | 0.50–0.72, peak 0.61 |
| charge spin (Sword_Heavy_A) | 0–0.45 | 0.23–0.57 with the renderer's 0.35 + 0.65p mapping (reads fine) |
| throw (OverhandThrow) | release at 0.22 | 0.22 (matches) |
| assassinate (both variants) | **strike at exactly 0.30** — combat reports the plunge fall as 0 → 0.30 and starts a behind-kill at 0.30, then 0.30 → 1 over the strike pose | 0.30–0.35: the renderer plays the clip linearly |

## 2. Movement and parkour — `rn/movement` (top priority: game feel)

Files: `src/mechanics/player/**` (`motor.ts`, `player.ts`, `index.ts` exporting `createPlayer`, tests),
`pages/movement.html`, `src/poc/movement/**`.

### Controls (left hand + mouse)

| Input | Action |
|---|---|
| W A S D | move, camera-relative |
| Space | jump · double jump · wall jump · climb leap · mantle from a hang · long jump out of a slide · **jump onto a wall or tree to climb** |
| Shift (press) | dodge roll / air dash (i-frames) in the move direction (back-step with no direction) |
| Shift (hold) or X | sprint; latches while you keep moving |
| C / Ctrl | sneak (hold, slow and silent) · slide (press while running) · let go of a wall / ledge |
| mouse | look; the camera never needs to be aimed to traverse |

Parkour is contextual and automatic, with one deliberate exception (user rule): **a climb starts only from the air.**
Running or jumping into a wall wall-runs (faces at least 1.2 m wide — tree trunks and posts cannot be wall-run); walking or
running into a climbable face on the ground just stops you. To climb a cliff, fort wall or tree you JUMP onto it: a
climb attaches while airborne and holding toward the face, in an airtime that began with a jump of any kind or a real
fall (≥ 0.15 s) — at any speed: a jump into a climbable face while holding toward it (within 30° of its normal)
climbs rather than wall-runs; wall-running along a climbable cliff needs a glancing approach (≥ 30° off the normal).
On the ground, head-on contact with a climbable face never starts a wall run either (no unrequested run-up): you stop.
Non-climbable walls keep their grounded run-up; trees (solids tagged `trunk`) are never wall-run (bamboo has no solids);
a run aimed off a trunk's centre deflects around it. A wall run never turns into a climb by itself (it ends in a wall slide; Space wall-jumps, and jumping
back onto the face climbs). Ledges are grabbed automatically, low walls are vaulted or mantled, and a climbable face or
ledge can be grabbed from the water. Climbing enemy pursuers follow the same rule (they hop onto the face).

### State machine

```
ground ─Space→ air ─land→ ground                 ground ─C/Ctrl @≥6 m/s→ slide ─Space→ air (long jump)
air ─into wall, falling→ wallSlide ─Space→ air (wall jump)        slide ─timeout / slow→ ground (crawl if no headroom)
air/ground ─wall @≥6 m/s, mostly along it→ wallRun(along) ─1.1 s / wall ends→ air ; ─Space→ wall jump
air/ground ─wall ≥ 1.2 m wide @≥6 m/s, mostly into it→ wallRun(up) ─0.5 s→ ledgeHang | wallSlide (never → climb)
air (after a jump or a fall ≥ 0.15 s) / swim ─climbable face or 'climb' zone + toward→ climb ─top→ mantle → ground   (never from the ground, a wall run or a wall slide)
air/wallSlide/wallRun/climb ─ledge in reach→ ledgeHang ─W or Space→ mantle ; ─S+Space→ wall jump ; ─C→ drop
ground ─obstacle ≤ 1.25 m @≥5 m/s→ mantle(vault) → ground        ground ─Shift→ dodge → ground      air ─Shift→ airDash → air
any ─hit→ hurt (0.25 s, heavy 0.4 s) → ground/air                any ─0 HP→ dead → respawn at checkpoint
any ─deepWater / killVolume→ −1 pip, back to last safe ground    water ─speed ≥ 10.5 at the surface→ waterSkim, else wade / swim
```

`AnimState` mapping: ground → idle / walk / run / sprint / skid / land / crouch / sneak / waterSkim; air → jump /
doubleJump / fall / wallJump; `wallRun` (along; `wallNormal` set), `wallRunUp`, `wallSlide`, `climb` (`wallNormal` +
`climbDir`), `ledgeHang`, `mantle`, `vault`, `slide`, `dodge`, `airDash`, `swim`, `hurt`, `dead`.

### Tuning (`MOVE`, `PLAYER`)

| Group | Values |
|---|---|
| Ground | sneak 2.2, walk 3.5, run 8.5, sprint 12.5 m/s. Velocity steers toward `moveDirWorld(input)` × speed: accel 60, decel 70 m/s². Body yaw follows the velocity (16 rad/s, 9 while sprinting). Auto step 0.4 m, snap-down 0.3 m. Sprint: X, or Shift still held 0.2 s after its dodge; it latches while move input stays > 0.7 and survives 0.3 s of airtime / wall contact / slide. |
| Jump | gravity 32 rising, × 1.35 falling, × 0.6 at the apex while Space is held; terminal 38. Jump 12.1 m/s → 2.2 m apex; release cuts vy × 0.45. Double jump 10.4 m/s (+1.6 m), once per airtime; restored by ground, wall jump, wall run, climb, ledge. Air accel 22, air decel 4. |
| Forgiveness | coyote 0.10 s, jump buffer 0.12 s, wall coyote 0.10 s, wall stick 0.15 s, ledge re-grab delay 0.25 s. |
| Wall run | Any vertical solid face ≥ 1.5 m tall (steep terrain is not runnable). Contact at ≥ 6 m/s: velocity within 60° of the wall plane → run **along** it at max(entry speed, 10.5) for up to 1.1 s with gravity × 0.12 (≈ 11 m); otherwise run **up** it at 9.5 m/s decaying over 0.5 s (≈ 3 m), ending in a ledge grab or wall slide. Once per fresh wall (see Wall freshness). |
| Wall slide / jump | pressing into a wall while falling caps fall speed at 4 m/s. Wall jump: 7.5 m/s along the normal + 11.5 up, tangential speed kept, 0.14 s input lock toward the wall. |
| Wall freshness | Wall run (along or up), wall jump and the double-jump refill are granted only by a FRESH wall: any wall after touching the ground, a climb or a ledge hang — otherwise one that differs from the last wall used this airtime (another solid, or another face of the same solid). The wall just used is stale: it can still be slid down, nothing more. Alternating shaft walls are always fresh; a single wall gives one run + one jump, so plain walls keep their height limit (REACH.wallRunUpStep). The air dash is restored only by standing on the ground (or finishing a mantle). |
| Climb | `climbable` faces and `climb` zones. W / S = up 4.2 / down 5.5, A / D = sideways 3.5 as seen facing the wall. Space = climb leap (10 m/s along the held direction, default up; re-grabs; 0.25 s cooldown); S + Space = wall jump away; C = let go. Reaching the top mantles automatically. |
| Ledge | grab when a solid's top edge is within +0.45 / −0.3 m of the body top and there is room to stand on it. Mantle 0.32 s. Vault: grounded, ≥ 5 m/s, obstacle ≤ 1.25 m with room on top → 0.3 s, speed kept. |
| Slide | C / Ctrl at ≥ 6 m/s on the ground: speed × 1.15 (cap 15), friction 7, ≤ 0.8 s, body 1.05 m. Space = long jump (speed kept, 11 m/s up). Under a low ceiling it becomes a 3.5 m/s crawl until there is headroom. |
| Dodge | fires on the Shift press: roll 0.45 s, 12 → 5 m/s (≈ 3.8 m), i-frames 0.03–0.30 s, body 1.05 m; from 0.32 s a jump or an attack may cut its tail (`canStartAttack`: combat starts the action, the motor ends the roll when it sees the directive's `anim`); cooldown 0.6 s from start. Air dash 0.2 s at 16 m/s, gravity off, i-frames 0.02–0.17 s, one per airtime, exits at 60 % speed. |
| Water | `physics.waterAt`: depth < 0.8 m → wade (speed × 0.6, no slide, `splash`, noise × 2 even when sneaking). Reaching the surface at ≥ 10.5 m/s → run on the water: ONE 1.6 s budget per departure from dry ground (it keeps counting across surface jumps and re-landings; restored only by dry support or a finished mantle); the skim follows the surface only on gentle slopes (over a waterfall lip you fall; a bank ends it); Shift while skimming = air dash (ends the skim); combat drives are ignored while skimming. Deeper → swim 3.5 m/s at the surface (anim `swim`, Space jumps × 0.8, banks / rocks / ledges / climbable faces get you out; no dodge while swimming; attacks are the ground swipe chain without a step, no pogo). Water never restores the double jump or the air dash by contact: only dry ground, a finished mantle, a climb / ledge hang, or 0.5 s of continuous swimming do. A submerged body swims up, it never pops to the surface. `deepWater` ZONES are the hazard (one pip, return to the nearest safe shoreline within 3 m); plain deep water outside them is swimmable. |
| Health | 5 pips. Hitstun 0.25 s (heavy 0.4 s), mercy 0.8 s. Hearts never come back by waiting (the user, 2026-12-22). He is healed by a shrine the first time he reaches it in a run, a stealth kill, a finisher, an ink cache or bead, a boss's fall, the new heart at a kill threshold, and a resume after a death. Plain checkpoints set the respawn and never heal. |
| Stealth out | sneak on the ground: 2.2 m/s, body 1.05 m, noise 0. Noise radii: walk 3, run 7, sprint 10, hard landing 8 m (one step). |

Derived envelope (`REACH`, used by the world; measured values asserted in `shared.test.ts`): auto step 0.4, vault 1.25,
single jump 2.2 m (feet), double 3.8; ledges up to 3.6 m with a jump + grab, 4.5 m with a wall run up + grab; flat gap
6.2 m running, 9.1 m sprinting; ≈ 11 m along a wall.

### Acceptance

- Unit tests (scripted input on `makeTestLevel()`): jump apex 2.2 m ± 0.1; variable jump; coyote and buffer at their
  limits and one frame beyond; one double jump per airtime; camera-relative movement for four camera yaws; sprint via X
  and via held Shift (the Shift press still dodges first), latch and its release; wall jumps climb the test shaft
  (x −44…−41, z 70…78, 10 m) to the top; wall run along the long wall (x 32…34, z 70…100) covers ≥ 8 m without touching
  the ground; wall run up + ledge grab tops a 4 m wall; climbing + auto-mantle tops the 12 m cliff (z 80) and reaches
  the plateau; 4-way climbing moves sideways; ledge grab then mantle onto the 6 m ledge; vault over the 1 m wall at
  (4, 20) keeps ≥ 80 % speed; slide passes the 1.1 m tunnel (x 14…24, z 88…92, on the plateau) and cannot stand inside
  it; dodge travels 3.5–4.1 m with i-frames only inside the window and can be jump-cancelled from 0.32 s; air dash once per airtime; water skim crosses the
  10 m stream at sprint speed, walking wades; no tunnelling at 38 m/s; hazards cost a pip and return to safe ground;
  the `receiveHit` flow; the seam tests of `shared.test.ts` re-run against `createPlayer`.
- A scripted "flow run" test chains sprint → vault → jump → wall run → wall jump → ledge grab → mantle on the test range.
- Emits `jump`, `land`, `dodge`, `wallContact`, `footstep`, `splash`, `playerDamaged`, `playerDied`, `playerRespawn`,
  `checkpoint`, `perfectDodge` per §1.5.

### POC `pages/movement.html` (port 5174)

Third-person on the greybox test range: `createStage`, `GreyboxWorld`, `GreyboxCharacters`, `ThirdPersonCamera` (follow
with collision), `Input` (pointer lock), `Loop`, `Sim`. Three `TrainingDummy` targets. Debug HUD on the overlay (F1):
mode, speed, sprint latch, coyote / buffer timers, i-frame flag, wall normal, last events. T = teleport to the next
feature (meadow, vault wall, stream, cliff, wall-run wall, shaft, plateau tunnel, fort wall), G = respawn at start.
Controls listed with `pocOverlay`.

Dependencies: none (`noCombat()`). **Deliver v1 first** (run / sprint / jump / double jump, dodge + air dash, sneak +
slide, wall slide + wall jump, wall run along + up, climb, ledge + mantle, vault) then v2 (water, polish, feel notes).

## 3. Combat and weapons — `rn/combat`

Files: `src/mechanics/combat/**` (`playerCombat.ts`, `lockOn.ts`, `shuriken.ts`, `kit.ts`, `index.ts`, tests),
`pages/combat.html`, `src/poc/combat/**`. Exports: `createCombatKit(): CombatKit` (integration entry point), plus
`createPlayerCombat(deps)` and `createShuriken` (registry-less, for tests).

### Controls

| Input | Action |
|---|---|
| left mouse (gamepad X) | shadow swipe (tap ×3 = combo); keep held ≥ 0.3 s then release = circular charge spin; assassinate when the prompt shows |
| right mouse (gamepad RB) | the HEAVY stroke (§11.10) |
| E | throw a shuriken (lock target → auto-target → along the aim, §11.9) |
| Q / middle mouse | lock on to the enemy nearest the screen centre / unlock |
| Shift (gamepad B) | dodge (cancels a swipe) |

### State machine (inside `PlayerCombatModule`)

```
idle ─interact or attack pressed, assassination target→ assassinate (plunge if 'above' → strike → 0.6 s rooted) → idle
idle ─attack pressed→ swipe[i] (startup → active → recovery)     airborne → airSwipe (max 2 per airtime)
swipe[i] ─press buffered, from 0.16 s in→ swipe[i+1]  (i = 0,1,2; after 2 the combo ends)
swipe ─attack still held 0.30 s after the press and the swipe finished→ chargeWindup ─release→ chargeSpin → recover → idle
any (canThrowIn: ground, air, slide, wall run, swim — not climb / ledge hang / wall slide / mantle) ─throw pressed, ammo > 0→ throw (overlay: never slows a run; not during swipe active frames)
any ─interrupt(hurt | dead | dodge | parkour | respawn)→ idle (charge lost; lock kept except on dead / respawn)
lock: Q toggles; maintained every step per §1.3
```

### Tuning (`COMBAT`, `FEEL`)

| Move | Frames (s) | Volume | Damage / poise | Motor directive |
|---|---|---|---|---|
| Swipe 1 / 2 | 0.06 / 0.08 / 0.16 (0.18 for swipe 2) | wedge 2.1 m, 140°, ± 1.0 m | 10 / 8 | first step: `snapYaw` to the soft or locked target (else `wantDir`), `setVelXZ` = facing × step (≤ 9 m/s, `stepTowardTarget`; knockback 3 so light hits do not push the target out of the combo); then `moveScale` 0.6, `allowTurn` false, dodge always allowed |
| Swipe 3 (finisher, heavy) | 0.12 / 0.10 / 0.28 | wedge 2.5 m, 110°, ± 1.3 m | 14 / 16, knockback 9 | step ≤ 8 m/s |
| Air swipe | 0.05 / 0.09 / 0.16 | wedge 2.2 m, 200°, ± 1.3 m | 10 / 8 | `gravityScale` 0.5 while active; on hit pogo `setVelY` 6.5; two per airtime |
| Charge spin | windup from 0.30 s held, full at 1.0 s; 0.25 active, 0.30 recovery (dodge / jump cancel from 0.12) | sphere 3.0 → 3.8 m in a ± 1.1 m band | 22 → 40 / 30 → 55, knockback 11, heavy at charge ≥ 0.5 | windup: `moveScale` 0.45, `maxSpeed` run; spin: `setVelXZ` facing × 4.5 → 8, `gravityScale` 0.2 |
| Shuriken | released 0.10 s after the press, 0.30 s between throws, `throw` anim 0.45 s | 38 m/s, flat 0.35 s then gravity 6, life 1.6 s, radius 0.18 m | 8 / 2 (× 2 damage on an unaware target) | none (`anim: 'throw'` with `aim` only) |
| Assassination | plunge ≤ 0.7 s, then 0.6 s | `findAssassinationTarget` | 9999, heavy, kind `assassination` | 'behind': first step `snapTo` + `snapYaw` (`assassinationSnap`), then `{ ...ROOTED, invulnerable }`. 'above': each step `setVelXZ` toward the target + `setVelY` −22 + `invulnerable`, no jump / dodge / parkour, until the feet reach the target's head or the ground; then strike and `ROOTED` |

- `swipe` events per §1.5; `noise` 7 m in the directive while a swipe or spin is active.
- Ammo: 5 shurikens, +1 every 2.5 s below max. A shuriken sticks in solids / terrain for 4 s (`projectileImpact`;
  enemies treat it as a noise of radius 9 m at the impact point).
- Shuriken cutting: the kit's registry holds every live shuriken its factory made. During swipe / spin active frames
  combat tests each live, un-stuck, enemy-faction shuriken's position against the active volume and kills it, emitting
  `deflect { attackerId: player id, targetId: projectile id, pos }`. Dead projectiles are pruned every update.
- HUD: `hud()` → ammo, charge 0..1, prompt `'Assassinate'`, `lockOn` chest position.

### Acceptance

- Unit tests with `StubPlayer` + `TrainingDummy` + `scriptedInput`: tap = one swipe, hit only in active frames, once per
  target; 3 presses = `comboIndex` 0,1,2 and 34 applied on a ≥ 34 HP dummy, a 30 HP dummy dies on the third; 4th press
  starts a new combo; soft target: a swipe with the camera 40° off still turns to and hits the nearby dummy, and with
  two dummies the one along the held move direction is chosen; the step stops at strike distance; hold 1.0 s + release
  = spin charge 1, 40 damage, heavy; release at 0.2 s = no spin; dodge interrupts; hurt clears charge; lock-on picks the
  screen-centre enemy, emits `lockOn`, sends `faceYaw`, drops on death / range / lost sight, retargets; ammo and regen;
  shuriken hits the nearest body in line, sticks in walls and terrain, aims at the lock target / assisted target /
  screen-centre point, doubles on an unaware target; assassination from behind requires sneaking, from above does not,
  refused in front / alert; emits `assassinate`; the plunge lands on the target from a 6 m wall; ROOTED from a sprint;
  nothing hits through a wall; `poiseDamage` on every hit; `swipe` events carry bisector `dir`, `arc`, `planeNormal`.
- Works unchanged when `StubPlayer` is replaced by `createPlayer`.

### POC `pages/combat.html` (port 5175)

Third-person arena on the test range meadow: respawning dummies (30 HP), an armoured gold "shogun" dummy (320 HP, × 0.5),
an unaware dummy facing away (sneak assassination), an unaware dummy below the crate stack / a wall (plunge). Overlay:
HP, ammo pips, charge bar, combo index, prompt, lock reticle (`stage.project`), floating damage numbers, event log.
F1 draws the active hit volumes as wireframes. Honour `timeScale` and `shake`.

Dependencies: none for v1 (`StubPlayer`). After movement is on `main`: merge, swap to `createPlayer`.

## 4. Enemy ninjas and stealth — `rn/enemies`

Files: `src/mechanics/enemies/**` (`ninja.ts`, `squad.ts`, `steer.ts`, `index.ts` exporting `createNinja`, tests),
`pages/enemies.html`, `src/poc/enemies/**`.

### Awareness FSM (per ninja; emits `awareness` on every change)

```
unaware (walk the EnemySpawn.patrol loop at 2.2 m/s, pausing 1.5 s at each point; or stand guard facing spawn.yaw)
  ─meter ≥ 0.35 or noise heard→ suspicious (turn, pause 0.6 s, walk to the stimulus at 3.5 m/s, look around; 3 s) ─nothing→ unaware
  ─meter ≥ 1, a surviving hit, or the group shout→ alert (combat)
alert ─no sight 2.5 s→ searching (go to the last known position, sweep yaw, 5 s) ─seen→ alert ; ─timeout→ unaware (walk back)
```

Meter: `+detectionRate·dt` while `canSee`, `−0.4·dt` otherwise. Time to alert: 0.25 s at ≤ 5 m, 1.0 s at 16 m, doubled
against a sneaking player. Alert vision range 24 m. Shout: 0.5 s after a ninja goes alert by itself, every living member
of its `groupId` within 28 m gets `notice(…, 'group')`; killing it first prevents the alarm. Assassinations are silent.

### Movement (no navmesh in v1)

Steering on the heightfield: seek the goal in a straight line; probe 1.5 m ahead (`groundHeight`, a body-box `isFree`
check, and a wall contact from `moveAndCollide`) — a step ≤ 0.4 m is walked, a solid obstacle up to the usable jump apex (≈ 1.8 m) is jumped (11.5 m/s; continuous walkable slopes are simply walked), a
drop ≤ 6 m is taken, anything else makes it slide along the wall normal / try the other side for 1 s. Never enter
`deepWater` or `killVolume` — lunges included. A blocked ninja follows the wall in one direction until clear; an
investigation or return with no net progress for ≈ 6 s ends (look around, go back). Unreachable for 2 s (e.g. the player is on a roof) → hold position and throw. Chase 7.5 m/s.
v2: climbing pursuers on climbable faces.

### Combat (alert), coordinated by one `Squad` per `groupId` per Sim

- Tokens: at most 2 melee attackers and 1 thrower act at once. Others circle the player on a ring of radius 3.5 m,
  spread evenly around it (so the player is flanked from all sides in 3D), or hold a throw slot (8–18 m with sight).
- Melee: within 1.9 m → telegraph 0.42 s (`windup`, `enemyTelegraph` 'slash') → lunge 9 m/s for 0.12 s toward the
  player's position at telegraph end, wedge 2.0 m / 110° / ± 1.0 m active 0.10 s (`attack`, `swipe` event), damage 1,
  knockback 7 → `recover` 0.5 s (the punish window) → release the token, rejoin the ring.
- Throw: telegraph 0.45 s (`enemyTelegraph` 'throw') → shuriken 22 m/s, flat (no gravity), spawned AT the chest and
  aimed at the player's last observed chest position (no lead: strafing or a dodge avoids it); cooldown 2.2–3.4 s; needs
  a valid sighting at telegraph start and at release.
- Ninjas act only on what they perceive: pursuit and aiming use positions from `canSee` / `canHear` / `notice`, never
  the live position of an unperceived player (`trackGrace` only delays the lose-sight timer).
- A surviving hit alerts at once but teaches only where the blow came from: a melee attacker within 4 m and in line
  of sight gives its position; a projectile or unseen attacker gives a point 8 m back along the hit's knockback line
  from the contact point (clamped by a raycast, never beyond a wall). The group shout passes on that same point.
- A player respawn counts as target loss: offensive actions are interrupted and tokens released. No token is granted
  without a living target.
- Ninja bodies are solid on every step, lunges included: the lunge's travel is clipped at body contact (squad-mates
  and the player); the slash wedge reaches from there.
- Reactions: 40 HP (a 3-hit combo deals 34: the finisher knocks a sliver-health ninja away; a full-charge spin kills; five shurikens). Light hit → `hurt` 0.2 s with knockback (cancels a telegraph, releases the token) — but a light hit during an active flinch does not restart it, and for 0.5 s after a flinch ends light hits deal damage without interrupting (a telegraphed slash comes out through your combo: dodge, or use the finisher / spin). A stagger is a guaranteed punish window: light hits never shorten it and no immunity follows it; `heavy` → `stagger`
  0.6 s. A surviving hit alerts. Death: `dead` (or `assassinated`), corpse kept 3 s. `view().targetId` = the player's
  id while alert.

### Acceptance

- Unit tests with `StubPlayer` (player added to the Sim first): patrol follows its route; a player in the cone fills the
  meter in the tuned times, twice as slow when sneaking; behind, behind a wall, above the vertical limit, or hidden in
  grass beyond 2.5 m never alerts; noise → suspicious → investigates the spot; group alert after the shout delay, none
  if the spotter dies first; `canBeAssassinatedBy` per §1.4; assassination hit kills silently; melee telegraph → strike
  timing, damage through `deliverHit`, evaded by dodge i-frames (`perfectDodge`); never more than 2 melee tokens in a
  4-ninja squad; ring slots spread around the player; throws only with sight; a hit interrupts a telegraph; heavy
  staggers; alert → searching → unaware returns to post; steering jumps a 1 m block and refuses deep water; two Sims
  share no squad state. Deterministic (`Rng` seeded by spawn id).

### Pursuit through the parkour space (enemies v3 — user: "enemy assassins should be able to chase you onto roofs and such")

A ninja that has perceived the player on something it cannot walk to follows through the same parkour space, with a
reduced set of the player's moves. No shared motor: every move is a planned, swept, collision-checked manoeuvre like
the v2 climb (full body volume validated against solids, hazards and living bodies before and during the move; abort
safely when it stops being valid).

- **Nav graph** (`enemies/nav.ts`, built once per `PhysicsWorld` from `Level.solids` + terrain, cached, deterministic;
  no data from World needed): *surfaces* = the terrain and every solid top a ninja can stand on (footprint fits,
  headroom, not a hazard); *links* between surfaces, each a validated manoeuvre with a cost in seconds:
  | Link | Rule (same as the player where it makes sense) |
  |---|---|
  | step / walk | ≤ 0.4 m, existing steering |
  | hop-up | ledge ≤ hop apex − 0.15 m: jump onto it |
  | ledge grab + mantle | any solid's top edge within hop apex + reach (≈ 3.7 m above the feet): hop, hang, pull up (0.5 s) — house roofs (3.5 m), low walls, crates |
  | wall-run up | PLAIN (non-climbable) wall, edge up to ≈ 5 m: run at it, run up ≤ 3 m, grab the edge, mantle. Never on trees |
  | climb | `climbable` face of any height: hop ONTO it (climbs start in the air), climb, mantle (v2) |
  | leap | gap ≤ 5 m between two tops at run speed, landing not more than 1 m higher; ballistic arc swept |
  | drop | step off an edge onto a surface ≤ 10 m below, never into a hazard |
- **Who goes:** up to 2 pursuers in transit per squad (two `climb` tokens; they prefer different links, so the player
  is flanked), the others cover from below as throwers (perch rule) and follow one at a time as tokens free. With two
  ninjas on the player's surface the squad re-forms there: ring slots are clipped to that surface.
- **Fair:** a pursuer's commitment is visible and audible (hop `jump` event, 'wallRun' / 'climb' / 'mantle' anims; a
  short shout on the first commit of a chase); any hit knocks a ninja off a wall, a hang, a mantle or a leap (it falls,
  0.6 s stagger on landing); a dodge roll through a hanging / mantling ninja kicks it off without damage; a ninja that
  arrives on the player's surface needs 0.6 s to get its footing and no slash may be telegraphed on a surface until
  0.8 s after the first arrival there. Perception rules are unchanged: they chase what they perceived, search the
  surface when they lose you, and go home by links (they can always get back down).
- **Out of scope for v3:** tree perches (a 0.7 m trunk top fits one body — throwers handle it), the shogun.

### POC `pages/enemies.html` (port 5176)

Third-person on the test range with its ninja groups plus a 4-ninja squad near the spawn. Player = `StubPlayer` with a
tiny POC-local attack (left mouse = 10-damage wedge with soft target; E or attack on a `findAssassinationTarget`
result = assassination) until combat merges. Debug (F1, on by default): vision cones drawn on the ground, tinted by
meter; the player's noise ring; awareness labels (`stage.project`); ring slots and tokens; last-known-position marker.
G = ghost (enemies ignore the player), T = teleport between groups.

Dependencies: none for v1. Later: merge `main` for `createPlayer` and the combat kit.

## 5. Shogun boss — `rn/boss`

Files: `src/mechanics/boss/**` (`shogun.ts`, `attacks.ts`, `index.ts` exporting `createShogun`, tests),
`pages/boss.html`, `src/poc/boss/**`.

### State machine

```
dormant (stands in the courtyard, 'idle', unaware) ─player inside Fort.courtyard and seen (≤ 18 m), or hit→ engaged (bossEngaged)
engaged: approach (2.6 m/s; turns 2.6 rad/s) → choose attack by range / phase → telegraph (tracks 1.2 rad/s) → active (yaw locked) → recover → approach
any ─poise ≤ 0→ stagger 1.8 s (damage taken × 1.5) → approach            hp ≤ 0→ dead (bossDefeated)
player dead or outside the courtyard for 6 s → walk back to his post, refill poise (not HP), wait alert
```

| Attack | Use when | Telegraph | Hit | Damage | Recover | Answer |
|---|---|---|---|---|---|---|
| Sweep | player within 3.8 m, inside his front 160° | 0.70 s | wedge 4.4 m / 160°, only 1.1 m tall from his feet, 0.16 s | 1, knockback 11 | 0.9 s | jump over it, or roll through |
| Slam | within 3.4 m, or after a whiffed sweep | 0.90 s | sphere 2.8 m centred 2.6 m in front, then a ground ring expanding 12 m/s to 9 m (0.7 m tall, 0.8 m thick) | 1 in phases 1–2, 2 in phase 3 — fixed by the phase at the telegraph; the ring deals the same | 1.8 s | sidestep behind him; jump the ring |
| Thrust (phase 2+) | 5–9 m away, within 20° of his facing, clear line | 0.55 s | dash 15 m/s for 0.45 s along his yaw; capsule radius 1.2 m reaching 2.6 m ahead | 2, knockback 13 | 0.8 s; hitting a wall head-on (within 45°) stuns him 1.2 s with ×1.5 damage taken (poise not refilled); he stops at the courtyard boundary and before drops | dodge sideways or through; bait him into a wall |
| Anti-air (phase 2+) | player above him within 3.4 m | 0.40 s (telegraph kind `slash`) | sphere 3.4 m centred 3.2 m above his feet, 0.12 s; only bodies whose feet are ≥ 1 m above his | 1 | 0.7 s | air dash away |

- 480 HP; damage taken × 0.35 (shuriken × 0.40); knockback × 0.15. He hits harder than a ninja where it counts (thrust 2,
  enraged slam 2) but a sweep or an early slam costs one pip, so a mistake in phase 1 is survivable. Measured on the real
  player and kit: a frame-perfect bot wins in ≈ 60 s untouched; a decent one (0.3 s reactions, misses a quarter of the
  telegraphs) wins about a third of its fights in ≈ 68 s; shuriken-only from a safe perch takes ≈ 6 minutes. All his attacks: kind `shogunHeavy`, `heavy: true`.
- Poise 140, reduced by `poiseOf(hit)`; regenerates 12/s after 2 s without a hit. At 0: stagger 1.8 s (`staggered: true`
  on that hit), then poise refills. It is his only stagger.
- Phases by HP: 1 (> 60 %) sweep + slam; 2 (≤ 60 %) adds thrust, anti-air and sweep → sweep chains (50 %, mirrored, 0.60 s telegraph so it can be jumped again); 3 (≤ 30 %)
  telegraphs × 0.8 and a second ring 0.4 s after the first. Each phase change: 1 s roar, `shake`.
- Ambush: while dormant `canBeAssassinatedBy` follows `assassinationOpening`; that hit deals 30 % of max HP once,
  engages him and staggers him 1 s. Afterwards he cannot be assassinated.
- `bossInfo()` feeds the HUD boss bar via `buildHudView`. `view()`: kind `shogun`, height 2.9, `targetId` = player.

### Acceptance

- Unit tests with `StubPlayer` on a small courtyard level: dormant until the player is inside and seen; `bossEngaged`
  once; each attack's telegraph and active timing and its `enemyTelegraph` duration; sweep hits a standing player,
  misses a jumping one and one behind him; the ring misses a jumping player; a roll through the sweep gives
  `perfectDodge`; thrust wall-stun; damage and shuriken multipliers from `SHOGUN`; hits never interrupt a telegraph; poise break after
  the expected hits, stagger × 1.5 damage, poise regen; phases at 60 % / 30 %; ambush 30 % once; a player circling
  behind him at run speed out-turns him; `bossDefeated` once; boss bar only while engaged. Deterministic.

### POC `pages/boss.html` (port 5177)

Third-person fight in the test range fort (or a POC-local courtyard): climb the 8 m wall or use the gate, drop in.
Player = `StubPlayer` + a tiny POC-local attack (wedge 10 damage / 8 poise; hold = heavy sphere 40 / 55; E = ambush)
until combat merges. Overlay: boss HP + poise bars, phase, player pips; telegraph volumes drawn on the ground before
they turn active (always on); the ring. 1 / 2 / 3 force a phase, G = ghost, T = teleport into the courtyard.

Dependencies: none for v1. Later: merge `main` for the real player and combat.

## 6. World construction — `rn/world`

Files: `src/world/**` (`builder.ts`, `terrain.ts`, `fort.ts`, `riverValley.ts`, `metrics.ts`, `validate.ts`, `index.ts`,
tests), `pages/world.html`, `src/poc/world/**`.

`buildRiverValley(seed = 1): Level` — a 600 × 600 m valley on a 301 × 301 heightfield (2 m cells; far below the
4096 × 4096 budget), origin at the centre, the river flowing north → south through the middle:

| # | Region | Purpose | Contents |
|---|---|---|---|
| 1 | South meadow and village | start, teaches run / sprint / jump / vault | player spawn, checkpoint, houses (box solids with roofs to run on), torii, low walls, tall grass, ninja group 1 (3, patrol) |
| 2 | River and banks | water skim, bridges | meandering `River` 10–16 m wide carved 1.5–3 m into the terrain; shallow fords, stepping rocks, two bridges (box decks), `deepWater` pools, reeds |
| 3 | West pine terraces | jump / ledge grab / slide | terraced hillside (flat tops stepping 1.5–3.5 m, cliff faces as climbable boxes), fallen-trunk slide gaps (1.2 m), ninja group 2 with a perch above its patrol |
| 4 | East bamboo cliffs | wall run / wall jump / climb | 10–18 m climbable cliff boxes, a wall-run gallery along a gorge, two wall-jump shafts (3 m wide), `climb` vine zones, ninja group 3 |
| 5 | Heron Gate (outpost fort, east bank, mid-valley) | first fort to scale, shogun 1 | 8 m climbable walls, gate, corner tower, courtyard ≥ 30 × 30 m with `fortInterior`, `shadow` under roofs, ninja group 4 outside the gate |
| 6 | North gorge and waterfall | chained parkour at speed | river narrows between cliffs; ledges, sprint gaps ≤ 7 m, wall-run walls over the water, `killVolume` far below, checkpoint |
| 7 | High plateau | open combat | ninja groups 5 and 6 (4–5 each, crossing patrols), grass and shadow pockets, pines |
| 8 | Kurokawa Keep (north, on the plateau) | finale, shogun 2 | outer wall 10 m climbable, inner yard, tiered roofs, courtyard ≥ 36 × 36 m, wall guards |

Rules the data must satisfy (`validateLevel(level): string[]`, empty = valid; unit-tested with broken levels):

- Terrain: `cols × rows = heights.length`, both ≤ 4096; the walkable main route has slope ≤ 35° (physics blocks > 50°);
  valley rim rises steeply so the player cannot leave; `level.bounds` inside the terrain; a `killVolume` below.
- Traversal envelope (copy into `metrics.ts`): auto step ≤ 0.4 m; vault ≤ 1.25; single jump ≤ 1.7 (design), double
  ≤ 3.2, jump + ledge grab ≤ 3.6, wall run up + grab ≤ 4.5; flat gaps ≤ 4.5 (run), ≤ 7 (sprint), ≤ 11 (sprint + double),
  ≤ 8 along a wall; shafts 2–4.5 m wide; slide gaps ≥ 1.15 m, standing headroom ≥ 1.9 m; taller needs a `climbable`
  face, a `climb` zone or a shaft. A main route from the spawn through every region to both courtyards needs nothing
  beyond these.
- Cliffs, walls and anything climbable are box solids resting on (and sunk ≥ 0.5 m into) the terrain; box tops are the
  walkable surfaces of terraces and roofs. No box face may leave a gap < 0.8 m that a body could wedge into.
- Ids unique per kind; `EnemySpawn.id` unique in 2…9999; squads of 3–5 share a `groupId`; patrol points on walkable
  ground with a straight clear line between consecutive points; every `Fort.bossSpawnId` names a shogun spawn with that
  `fortId`; spawns, patrol points, checkpoints and the player start rest on ground (`groundHeight` ± 0.05) with headroom
  (shogun 1.7 × 1.7 × 2.9 m); `courtyard` inside `bounds`, covered by a `fortInterior` zone, flat (± 0.3 m), containing
  its shogun; every `entrance` box is free of solids; rivers: `points`, `widths`, `surfaceY` same length, terrain under
  the centreline below the surface.
- Decor is visual only (`pos` on the ground, seeded scatter): pines, bamboo groves, reeds, rocks, lanterns, torii,
  banners, blossoms, boats, mist. Trees the player can climb or run along are ALSO solids (`tag: 'trunk'`).
  Consistent `tag`s: `cliff`, `terrace`, `rock`, `trunk`, `bridge`, `house`, `roof`, `fort-wall`, `gate`, `tower`,
  `beam`, `pillar`, `ledge`; a fort's solids share `group` = fort id. Optional `terrain.paint` (0 earth, 1 grass, 2 rock,
  3 shore, 4 path) marks the main route as path.
- Same seed → deep-equal `Level` (no `Math.random`, no `Date`).

### Acceptance

- `validateLevel(buildRiverValley())` returns `[]`; determinism test; `makeTestLevel()` findings listed for the captain.
- Route test: walk a polyline of the main route sampling `groundHeight`: no step > the envelope between samples without
  a declared feature (bridge, cliff, shaft) at that spot.
- Counts: 2 forts, 2 shoguns, ≥ 6 ninja groups (≥ 20 ninjas), ≥ 6 checkpoints, ≥ 400 decor items, ≤ 1500 solids;
  `buildRiverValley()` runs in < 200 ms.

### POC `pages/world.html` (port 5178)

The valley in 3D with `GreyboxWorld`: a `FlyCamera` tour (WASD + mouse, Space / C up / down, Shift fast) and markers
for spawns, patrol routes, checkpoints, fort bounds / courtyards / entrances, zones (translucent boxes) and decor
(coloured posts by kind). 1–8 jump to each region, M = top-down overview, V = validator findings on the overlay,
Tab toggles a walking player (`DemoPlayer`-style or `createPlayer` once movement is on `main`) with the third-person camera.

Dependencies: none for v1 (regions 1–5 + validator), then regions 6–8 and the playable toggle.

## 7. Sequence

| Stage | movement | combat | enemies | boss | world |
|---|---|---|---|---|---|
| v1 | 3D motor + parkour POC | swipes, spin, soft target, lock-on, shuriken, assassination on `StubPlayer` | perception, awareness, steering, melee, squads on `StubPlayer` | dormant → sweep + slam → poise → death on `StubPlayer` | builders, regions 1–5, validator |
| v2 | water, polish from play notes | merge `main`, real player; shuriken cutting | merge `main`; real combat; throwers, climbing pursuers | phases 2–3, thrust, anti-air, ambush | regions 6–8, route test, playable toggle |
| v3 | tuning from the user's play notes | tuning | body discovery, better pathing | gate closes on engage, summons | set-dressing with the art team |

Each delivery: `npm run check`, dev server on the assigned port + `scripts/shot.mjs` in the same shell command,
screenshot viewed, commit, push own branch, report. Then an Astra review of `git diff main...<sha>`; blocking findings
fixed; the lead sends the captain `READY`.

## 8. Decisions in force

- Dodge fires on the Shift **press** (instant i-frames); keeping Shift held turns the exit into a sprint; X sprints
  without dodging. Sprint latches while moving, so no key needs to be held for long.
- Slide and sneak share C / Ctrl: fast = slide, slow = sneak.
- Parkour is automatic on contact — no "parkour key".
- Lock-on is optional; soft targeting and aim assist make the mouse a loose pointer, not a precision tool.
- Double jump: yes. Shogun assassination: a one-time 30 % ambush. Health: hearts never come back by waiting (the user, 2026-12-22); see the Health row.

## 9. Design pass 3 — lean into parkour, a believable valley, enemy classes

User feedback after playing the valley: the terrain is "a bit plain" and "some of the structures dont really make a
lot of sense"; "the parkour feeling is a bit limited … we should lean into it"; "why would a fort have ladders? We
could have vines or some other more natural climbing path that is guarded by ranged enemies you need to clear"; "the
bamboo forests should hide you when you enter them"; enemies need "variance and class differences" — one class that
teleports "after seeing you and leap[s] out at you from somewhere invisible (using an ink swipe as the area it spawns
from)", and some "ranged weapons to discourage just running up and slashing". Contract (main): `NinjaClass`,
`EnemySpawn.class`, `CharacterView.ninjaClass` / `presence`, `GameEvents.teleport`, projectile kind 'arrow',
material 'vine', zone 'thicket'.

### 9.1 Shared rules (`src/mechanics/shared`)

- **Thicket** (`perception.concealment`, `movementNoise`): a body inside a 'thicket' zone is hidden whether it sneaks
  or not; 'grass' hides only a sneaking one. Hidden = seen only within `STEALTH.hiddenRevealRange` (2.5 m). Attacking,
  throwing or taking a hit inside a thicket reveals for `thicketRevealTime` (1.5 s). Sprinting through a thicket
  rustles (`noiseThicketSprint` 13 m, louder than an open sprint); running 7 m; walking and sneaking as in the open.
  Enemies that saw the player enter keep the last perceived position and search the grove on foot.
- **Classes**: `byClass({ blade, archer, phantom })` builds the ninja factory (a missing class falls back to blade);
  `classVariance(spawnId)` gives every ninja ± 8 % speed and ± 15 % attack cooldown, stable per spawn.
- **Arrows**: `ShurikenSpec.kind: 'arrow'` through the combat kit's projectile factory — same rules as a shuriken
  (dodge i-frames, cut by a sword swipe, sticks in solids), own speed / gravity / radius (`ARCHER.arrow*`).
- **Out of view** (`perception.inPlayerView`): what the player's camera (`PlayerActor.camera()`) looks at; phantoms
  appear where it is false.

### 9.2 Enemy classes (`ARCHER`, `PHANTOM` in tuning.ts)

| | blade | archer | phantom |
|---|---|---|---|
| HP | 40 | 24 | 24 |
| Light hits | flinch + 0.5 s immunity | always flinch | always flinch |
| Role | melee tokens, ring, pincer, pursuit | ranged pressure from high ground | ambush from out of view |

- **Archer.** Holds a band 12–26 m from the perceived player (never draws beyond 30 m); the draw is a 0.9 s 'shoot'
  telegraph visible the whole time; the aim freezes 0.25 s before release and leads half the perceived velocity, so
  standing still is hit and a sidestep, a sprint-carve or a dodge in the last quarter second is not. Arrow: 34 m/s,
  light arc, 1 pip, dodgeable, cut by a swipe. 2.2–3.2 s between shots; arrows of one squad arrive ≥ 0.8 s apart.
  Player within 7 m → it breaks off and repositions at 6.5 m/s (slower than a run: you can catch it) — unless it is on
  a perch ≥ 2 m above the player, which it holds until the player is on its surface. Cornered: a 0.6 s telegraphed
  dagger jab, 1 pip, 1.0 s recovery. Archers never throw shurikens and never take melee tokens. An archer that cannot
  see the player does not shoot (perception rules as for blades); it can be assassinated like any ninja.
- **Phantom.** 0.6 s after going alert: vanish (0.35 s, `teleport` 'vanish', presence → 0) → 0.5 s gone → the ink-swipe
  portal opens at the appear point (`teleport` 'appear', 0.5 s tell, presence → 1, hittable from presence 0.5) → leap
  out of it (0.3 s) into a 2 m, 120° strike, 1 pip → 1.1 s recovery on the ground (the punish window) → 5 s cooldown,
  during which it keeps to the squad's ring and does not melee. The appear point is 4.5–7.5 m from the player's
  perceived position, on standable ground or a solid top with the body volume free, outside hazards, with a clear line
  to the player's chest, and out of view: outside ± 60° of the camera yaw, or occluded from the camera, or ≥ 2 m above
  the player. No valid point after 3 tries → it fights as a blade until one exists. One phantom per squad teleports at
  a time; its strike reserves the squad's slash spacing (0.25 s). Unaware phantoms are assassinated like any ninja.
- **Mixed squads** keep the existing fairness: melee tokens for blades (and a phantom's strike), shot spacing for
  archers, every hit preceded by a telegraph of its real duration.

### 9.3 Movement — parkour flow (movement v3)

Chained moves keep speed; nothing new needs a key (left hand + mouse rule).

| Move | Rule |
|---|---|
| Flow window | after any parkour move (vault, mantle, wall run, wall jump, ledge leap, slide, long jump) the overspeed bleed pauses for 0.8 s and resets with each further move: a chain keeps its top speed |
| Speed vault | obstacles ≤ 1.25 m at ≥ run speed: no slowdown at all; thin fences / rails (≤ 0.4 m thick) are cleared in one arc |
| Speed mantle | reaching a ledge with ≥ run speed toward it: 0.25 s pull-over (0.5 s standing), leaving at run speed |
| Wall-run chain | a wall jump onto another wall (opposite, or the next one along) starts a fresh run at full run time and keeps speed; alternating walls chain indefinitely (same wall twice needs ground, as today) |
| Wall run up after a jump | airborne, head-on (≤ 30°) into a PLAIN wall while rising or within 0.15 s of the apex: run straight up ≤ 2.5 m more, then ledge grab if an edge is in reach (edges up to ≈ 6 m). Climbable faces climb instead (unchanged); never on trees |
| Ledge shimmy | hanging: A / D move along the edge at 2.5 m/s and around outside corners; Space + A / D leaps sideways along the wall |
| Long jump | a sprint jump taken within 0.12 s of a roof / ledge edge: + 12 % horizontal speed and a flatter arc (≈ 7.5 m gap at sprint speed) |
| Vines | `material: 'vine'` solids are ordinary climbable faces (jump on, 4-way climb); climb speed on vines × 1.15 |

### 9.4 World — a believable, parkour-first valley (world v3)

- **Nothing abstract.** Every surface the player runs, jumps or climbs on is a recognisable thing: houses, sheds,
  garden walls, fences, drying racks, torii, watchtowers, bridges and their rails, ruins, rock faces, cliff ledges,
  boulders, fallen logs, trees. The free-standing wall-run walls in the rapids and the floating gorge ledges are
  replaced by such things or removed.
- **Routes.** Each region has a HIGH route (roofs, wall tops, ledges, branches, beams) and a LOW route (paths, grass,
  thickets, river bank); the high route is the fast one. Lines are built from the movement table: wall run → wall jump
  → ledge → speed mantle → long jump. The validator walks each declared line with the real player.
- **Forts are climbed into.** No ladders, lattices or trellises: vines on old walls and rock, rough stone, roots on
  cliffs. Every vine route is covered by 1–2 archers on wall-walks, towers or perches with a sight line to it and a
  stealth way to reach or bypass each archer.
- **Terrain variety.** Rock outcrops and boulders, stepped terraces, ravines and gullies, overhangs, natural arches,
  fallen-log bridges, varied slope bands, rapids with rocks. No flat empty meadow larger than ≈ 25 × 25 m.
- **Thickets.** Every bamboo grove ≥ 6 × 6 m is a 'thicket' zone sized to what is drawn.
- **Bamboo never blocks.** User: "The bamboo forrest sould never be so thick that you cant walk through it, and it
  should bend out of your way rather than hard blocking you". Canes are decor plus the 'thicket' zone — no solids in
  any level: bodies, projectiles and sight lines pass (the thicket rule alone decides who is seen); the renderer bends
  the drawn canes away from nearby bodies. No slow-down; sprinting through rustles. Density, validated per grove:
  cane centres ≥ 0.9 m apart (clump centres ≥ 1.4 m), ≤ 0.7 canes per m² over any 4 × 4 m window, a 1.6 m cane-free
  corridor on footpaths, one clearing ≥ 4 m. Tree trunks keep their round solids.
- **Spawns.** Squads of 3+ carry 1 archer (2 in squads of 5+) on their high ground; a few phantoms in groves, on
  village roofs and near the forts.

## 10. Design pass 4 — a designed level, the heavy samurai, combat with risk

User: "We should have a more inspired designed level. You start in a bamboo forrest that is within the valley, with a
winding path that is filled with enemies. You have to travel a bit more to approach the fort, and there is a parkour
stepping stone path that helps you over the wall. Or you have to fight through the front. The front will be guarded by
heavy soldiers, which wear samurai armor and are blue. They hold a large two handed katana and have heavy attacks that
do 2 hearts if they hit. When you spawn in, you spawn in via an ink swipe." — and — "making the combat system feel
more dynamic and nuanced. Right now its just spam clicks with no risk and kill everyone. I dont feel any challenge."
Also: "The bamboo forrest is too thick and clustered, it should be possible to walk within and more naturally spaced
out."

### 10.1 The critical path (world structures; terrain around it)

One deliberate route, readable from the first step; the rest of the valley stays explorable around it.

| Beat | Place | What happens |
|---|---|---|
| 0 Spawn | a clearing inside a large, open bamboo grove ('thicket': it hides you) | the player arrives in an ink swipe (`playerSpawn` 'start'; presence 0 → 1, input locked for its duration) |
| 1 Grove path | a winding footpath between the canes, ≈ 60–80 m | first squad: 3 blades patrolling the path in two groups — the thicket lets you slip past or assassinate; the path lets you fight |
| 2 Valley descent | the path leaves the grove and drops beside the river; an open stretch | 2 archers on high ground (rock shelf, watch platform) over 2 blades below: learn arrows (dodge, cut), flank up the rocks to the archers, or use the grass / rocks as cover |
| 3 Ambush | a narrow place — ruined shrine / torii / maples | a phantom with 2 blades: the portal opens behind you |
| 4 Approach | the fort on its rise, seen across open ground and water for ≥ 80 m before you reach it; the path forks at a marker | LEFT, the road: FRONT ASSAULT — the gate, 2–3 heavy samurai and 2 blades. RIGHT, the river / moat: STEALTH — stepping stones → rock ledges → a vine up the wall's blind corner → the wall-walk; 2 archers cover it and can each be reached and silenced, or timed and avoided |
| 5 Fort | courtyard | the shogun; the gate closes behind an assault, the wall-walk and beams give the ambush plunge to a stealth entry |

Length ≈ 300–400 m from spawn to the gate (40–60 s at a sprint with no enemies). Every squad on the path has a
stealth answer (cover within reach, an assassination opening) and a fight answer. The POC draws the route map from
above: beats, squads by class, cover, the two ways in.

### 10.2 The heavy samurai (`HEAVY`; `src/mechanics/heavy`)

A gate guard: slow (walks 3.2 m/s, turns 3.5 rad/s, leashed 14 m), armoured (× 0.6 damage, × 0.3 from shurikens),
poise 60 instead of flinching — a 3-hit combo (32 poise) never breaks it, a combo then a charge spin, or two spins, do;
broken = 1.6 s stagger at × 1.5 damage. Three attacks, 2 pips each: cleave ('slam', 0.8 s tell, a narrow 3.4 m line,
1.3 s recovery — sidestep and punish), sweep ('sweep', 0.7 s, 170° at waist height — roll through or jump), thrust
('thrust', 0.6 s, a 5 m lunge at a player who keeps away — sidestep). Three light hits inside 1.6 s without a poise
break draw a shove (0.33 s tell, no damage, knockback 12): mashing into its armour throws you out and into its next
attack. No blocking. Dies to an assassination or a plunge while unaware; cannot follow onto roofs.

### 10.3 Combat with risk (combat + enemies; measured with scripted bots)

Diagnosis (measured on main): a bot that clicks attack every 7 frames and never dodges clears a 4-squad in ≈ 6.5–7.3 s
for 1–2 pips — as fast as careful play. Light hits interrupt wind-ups, swipes can be dodge-cancelled at any time and a
whiff costs nothing, so there is no reason to read a telegraph.

Changes, in the order they are tried; each is kept only if the bots say so and the sword still feels fast:

1. **Committed strikes** (enemies): once a blade's wind-up passes its midpoint, light hits no longer interrupt it (they
   still damage). Mashing into a telegraphed slash trades — you get hit. Finishers, spins and ripostes still interrupt.
2. **Whiffs cost** (combat): a swipe that hits nothing has a longer recovery (+ 0.12 s) and cannot be dodge-cancelled
   for its first 0.15 s; a swipe that connects keeps today's cancels. Swinging at air next to a squad is punishable.
3. **Rhythm over mashing** (combat): the next swipe pressed inside a timing window late in the current one (≈ 0.10–0.22 s
   after its active frames) is a timed swipe — faster start-up, + 25 % damage, and only a TIMED third swipe is the heavy
   finisher that staggers. A press buffered earlier still comes out, slower and without the bonus. A glint marks the
   window.
4. **Perfect-dodge riposte** (combat): after a perfect dodge the next swipe within 0.6 s is a riposte — instant, × 2
   damage, heavy. Reading a telegraph is the fastest way to kill.
5. **Enemies punish recovery** (enemies): the token holder starts its wind-up when it sees the player in whiff or
   finisher recovery (as the pincer already does on commitment); attackers rotate faster.
6. **Ammo matters** (combat): shurikens do not interrupt committed strikes; regeneration slows in combat.

No stamina bar: rhythm gives mashing its cost without a second resource to watch. Targets (4-squad, 15 layouts, real
kit): spam bot loses ≥ 60 % of fights or ends on ≤ 1 pip; a masher who panic-rolls loses ≥ 3 pips; a skilled bot (timed
swipes, dodges on telegraphs, ripostes) wins ≥ 90 % losing ≤ 1 pip in 6–10 s; a decent bot (0.25 s reactions, 20 %
missed dodges) wins ≥ 70 % with 2–3 pips left. Before / after tables decide.

### 10.4 Wall kicks, the drop attack, close quarters

User: "we should also design close quarters areas with walls … some sort of wall jumping capability that is intuitive and
doesnt make it hard to scale veritcal walls [easy to use, but tall walls must not become trivial] … sprinting and
jumping into a wall from the side, then jumping again to gain height and come down with a drop attack. (drop attacks
in general should be a thing to encourage vertical exploration)".

**Wall kick (movement).** One forgiving rule set for every airborne wall contact that is not a head-on climb:

- Airborne contact with a wall at speed STICKS: an along-run when the approach is glancing, otherwise a short CLING
  (≈ 0.35 s, sliding slowly; anim 'wallCling'). Head-on (≤ 30°) into a climbable face still climbs; head-on into a
  plain wall while rising still runs up it.
- Space on the wall, up to 0.15 s before touching it (buffer) or 0.15 s after leaving it (wall coyote), KICKS: up and
  away at a fixed angle — no aiming; the stick only biases it along the wall. A kick into a facing wall sticks again:
  two walls 2.5–4 m apart are a zig-zag climb.
- Tall walls stay tall: the FIRST kick off a wall gains full height (≈ 1.7 m); further kicks off the SAME wall give
  no height (they only push away) until a different wall or the ground is touched; at most 4 kicks per airtime; kicks
  never restore the double jump or the air dash. Budget the motor must meet: from the ground, a single plain wall ≤ 7 m
  edge with every trick combined; an alley 2.5–4 m wide reaches roofs up to ≈ 6.5 m; nothing reaches a 9 m edge
  without a climbable face or a vine.
- The flow window keeps speed through kicks; a kick's push-off is never a speed source beyond the sprint cap + the
  existing wall-run entry.

**Drop attack (combat; `DROP`).** Attack while falling with ≥ 2.5 m of air under the feet — or within 0.45 s of a wall
kick from ≥ 1.5 m — dives: a 0.08 s hang (the tell: 'dropAttack', `dropStart` draws the landing ring), then straight
down at 26 m/s, pulled onto a hostile within 4 m of the point below. Landing: a direct hit under the blade (radius
1.3 m; 20–40 damage and 30–60 poise by height fallen, `heavy`, HitKind 'drop') and a light shockwave (radius 2.5–3.6 m,
6–12 damage, knockback). From 8 m it kills a blade and breaks a heavy samurai's poise. A dive that damages nobody
costs a 0.55 s landing with no dodge for 0.3 s; a hit lands in 0.25 s and chains into swipes. It is loud (12 m). Lower
or level contacts stay the air swipe; an UNAWARE enemy below still offers the silent plunge assassination (E / click
on the prompt) instead.

**Close quarters (world).** Walled spaces built from believable things — village alleys between houses, walled garden
courtyards, the fort's barracks yard / outer ward, a ravine with rock walls (solids) — with facing PLAIN walls 2.5–4 m
apart and 4–6.5 m tall, ledges or roofs above, and enemies placed below so the player can kick up and drop in. One on
the critical path before the fort approach (the ambush beat is an alley), one inside the fort's outer ward.

**Heavy samurai — rulings after the v1 review.** HP 180 (a mashing bot never wins; a decent bot beats one heavy ≈ 95 %,
the gate group of two heavies and two blades ≈ 60 %; more HP only slows fights). HYPER-ARMOUR: sword swipes landing
during its wind-up or strike deal damage but no poise; any single hit with poise ≥ 25 (charge spin, drop attack)
always counts. Every attack INCLUDING the shove goes through the squad's slash spacing and melee tokens (admission:
`canSlash` first, then the token). The thrust travels exactly its 5 m and is then rooted; it never leaves supported
ground. The cleave tracks at `cleaveTurnRate` 0.5 rad/s so a sidestep at run speed beats it. A visible drop attack
(`dropStart`) makes an uncommitted heavy step out of the landing ring; one committed to a strike takes the hit.

## 11. THE RUN — four bosses up the valley (supersedes §10.1's route)

User: "The game now has a goal: You defeat the following bosses in a run without dying. We record the leaderboard of
times for a run, and number of kills. … The whole experience is fighting your way up this valley to the hill top to
fight the shogun. … add an ability that you gain as you beat each mini boss … so that when you face the shogun you
are almost equals." And: "I am not tied to anything that was part of the first design of the valley … I liked the
river, a pond with an island and a large tree would be cool."

### 11.1 Run rules

- ONE life. The run starts at the ink-swipe spawn; the timer starts on the first input after it and stops when the
  Shogun dies. Death (0 HP) ends the run: a death screen ("reached boss N"), unranked, restart from the spawn with
  everything reset (abilities too). A completed run shows its time and kills on the end screen with a Share-on-X
  action (the game owns it); there is no stored ranking.
- No checkpoints in a run. Hazards (deep water, kill plane) still cost one pip and return the player to safe ground.
- The moment each of the three mini-bosses falls, the player has that boss's ability, with HP and shurikens restored to
  full. There is no bell: a power that had to be fetched afterwards could be missed, and every later fight is tuned for a
  player who has it. If he dies in the same step he keeps the ability and isn't healed. The Shogun gives nothing.
- Bosses are fought in order; each arena's torii gate seals while its boss is engaged and opens on its defeat (the
  fort-gate mechanism). The path beyond an arena is sealed until that boss is dead. Bosses reset if the player leaves
  alive (leash) — but the sealed gate makes that rare.
- PRACTICE mode (pause menu): resume shrines are checkpoints, death respawns at the last one; never ranked.
- Targets for a full run: a skilled player 9–12 min; pure travel at a sprint ≈ 1 min; no single boss over 3 min.

### 11.2 The ascent (layout; structures owns `src/world/ascent/layout.ts`, terrain builds the relief to it)

South → north, rising ≈ 70 m over ≈ 550 m. Coordinates are guidance (± 20 m), elevations ± 2 m. The river springs
below the hilltop, cascades past the ronin's shrine, fills the pond, falls to the lower valley and leaves south.

| # | Place | Centre (x, z) | Ground y | What |
|---|---|---|---|---|
| 0 | Bamboo grove — spawn | (60, −250) | 2 | ink-swipe spawn in a clearing; a winding concealed footpath |
| 1 | Sakura camp | (40, −195) | 3 | great sakura, campfire, 3–4 bandits sitting; the stealth tutorial (grass, perch, plunge) |
| A1 | THE BANDIT KING — the toll camp | (0, −140) | 6 | palisaded camp at the river bridge, 30 × 30 m: tents, crate stacks and a watch platform (drop-in perches), cook fires |
| 2 | Gate stairs + shrine alley | (−40, −95) | 6 → 18 | torii-gated stone stairs up the west bank; a 10 m shrine alley (walls 3 m apart: wall kicks); archers on terraces |
| P | Mirror pond | (−30, −40) | 20 | 60 × 44 m still water on a shelf, an island (r 9 m) with the GREAT TREE, an arched bridge and stepping stones; waterfall out to the south |
| A2 | THE DRAGON EMPRESS — the lantern court | (−20, 15) | 24 | vermilion pavilion court on the pond's north shore, 34 × 30 m: stone lanterns and pillars to kick off and drop from, a shallow reflecting channel across it (fire does not burn on water) |
| 3 | The thousand gates | (30, 70) | 24 → 40 | a torii avenue climbing through cedar and bamboo; a slot ravine (wall kicks, drop-ins); phantoms begin |
| A3 | THE HOLLOW RONIN — the sunken shrine | (60, 125) | 46 | a ruined shrine and graveyard in mist beside the cascade, 32 × 32 m: grave stones, broken walls, a collapsed hall |
| 4 | The great stair + temple gate | (30, 190) | 46 → 62 | a long lantern-lined stair to the sanmon gate held by TWO heavy samurai + archers; the stealth way: a vine up the temple cliff, covered by an archer |
| A4 | THE SHOGUN — the hilltop temple | (0, 245) | 72 | walled court 40 × 30 m and the great hall (36 × 24 m interior, pillars, braziers, roof beams), a pagoda behind |

Everything outside the paths is foliage and landform (cedar, pine, maple, bamboo, ferns; outcrops, terraces, gullies).
Close quarters, wall-kick walls, drop-in perches, vines and thickets follow the earlier rules. Path length ≈ 650 m.

### 11.3 Abilities (combat; one per mini-boss — the USER's design)

User: "bandit king -> berserk (x), you gain an ink spray effect around you that shows you are enraged, you are
invincible for 5 seconds with a 30 second cool down · Dragon empress -> fire attacks (r), you get a secondary ranged
attack that has AoE and push back. Three charges, slower refill than shuriken. · Shadow Ronin -> warp (f), you can
warp in the direction you push, you get up to 2 warps with a small cool down (10 seconds)" · then: "actually lets
call warp -> phase. pressing phase while not moving, makes you invisible and undetectable for up to 5 seconds until
you attack again. This uses your phase charge fully, while phasing in a direction to teleport only uses half a charge."
Keys: X berserk, R fire, F phase (attack is left click; sprint is Shift held; E throws). Numbers: shared `ABILITY`.

| Ability (from) | Key | What | Limits |
|---|---|---|---|
| BERSERK (Bandit King) | X | 5 s INVINCIBLE: no damage, hitstun, knockback, stagger or burn ticks — hits on him deflect; he keeps full control (attacks, dodges, parkour as normal). No damage boost. Hazards still return him to safe ground, free. | 30 s cooldown from the moment it ends |
| FIRE (Dragon Empress) | R | a fireball (projectile 'fireBolt', 24 m/s, auto-aimed and led exactly like a shuriken) that BURSTS on the first solid, body or the ground: every hostile within 3.5 m takes 18 (+ poise 25) and is pushed 10 m/s away from the burst. Never hurts the player; leaves no burning ground. | 3 charges, one back every 7 s; 0.5 s between casts |
| PHASE (Hollow Ronin) | F | ONE charge spent in halves. WITH the stick pushed: an instant 6 m ink-swipe teleport that way — over gaps, through enemy lines, from ground or air, 0.2 s of i-frames, speed kept; never through solids or closed gates, never into a body, hazard or beyond a survivable drop; costs HALF a charge. STANDING STILL: invisible and undetectable for up to 5 s — never seen, silent, untargetable, passes through bodies — until he attacks; costs the WHOLE charge (needs a full one). | the charge is full again 10 s after the last use |

PHASE, the still form — rules:
- ENDS on any attack (swipe, charge release, throw, fire, drop, sprint / slide attack, assassination), on taking
  damage (area attacks and burning ground can still hit him) and on a hazard; moving, jumping, parkour, dodging and
  Berserk do not end it. The 10 s recharge starts when it ends.
- The attack that ends it strikes "from the shadows": × 1.5 damage and it staggers light enemies.
- Enemies LOSE him: nothing perceives him; alert enemies search his last known position; strikes already committed
  still swing where he was. LIGHT enemies (blade, archer, phantom, bandit) can be assassinated from behind / above
  while he is phased, whatever their awareness; majors never.
- BOSSES are not trivialised: a phased player is LOST, not GONE — the boss stays engaged (no reset, gate shut, no
  poise / HP regen), strikes his last known position once with an area attack (King: flurry; Empress: fire ring;
  Ronin: a step-strike there; Shogun: a sweep), then holds the arena centre, turning, until he reappears. The
  Hollow Ronin's POISED evade works against the shadow strike too.

"Almost equals" with the Shogun: he rushes (the player's sprint attack and warp answer it), casts fire (the player's
fire trades with it; water and phase steps avoid it) and steps (berserk covers a mistake; phase matches his mobility).
Bosses keep their own kits (§11.4); the Hollow Ronin's POISED evade also evades a fireball's burst only if he is the
direct target, and berserk does not stop bosses attacking.

### 11.4 The bosses (each its own module; numbers go to shared tables after the first measured build)

Common rules: every strike telegraphed ≥ 0.5 s (≥ 0.35 s for follow-ups in a chain) and avoidable by the intended
answer with a ≥ 8-frame window; damage 1–2 pips; adds and boss share squad slash spacing (never two hits within
0.25 s); `telegraphCommitted` set while a light hit will not interrupt; a mashing bot must lose every boss; targets
are for the bots — a "decent" bot (0.25 s reactions, 20 % missed tells) and a "skilled" one.

1. **THE BANDIT KING** (large, radius 0.8 m, height 2.6 m; 420 HP, poise 90; damage taken × 0.5 while GUARDED —
   outside his openings — × 1.0 in his openings (recoveries, release, stagger) and × 1.5 while wall-stunned; his poise
   only drops in openings or from hits of ≥ 25 poise; the heavy stroke pierces the guard). Rash: short tells
   for his size, long reach, punishable recklessness. CHARGE — a 0.7 s snort-and-scrape tell, then a 14 m bull rush
   (2 pips); into a wall, crate stack or palisade he is STUNNED 1.6 s (the intended punish; a sidestep or roll through
   works). CLEAVER FLURRY — three swings (0.5 s tell, then 0.35 s apart, 1 pip each), ends in a 0.9 s recovery.
   LEAPING CHOP — jumps to the player's position (0.8 s, landing ring), 2 pips in 3 m. CLEAVER THROW at range (1 pip,
   cuttable; against a player perched out of reach he throws every 2.5 s and leaps onto the perch). Henchmen: 3 BANDITS
   at the start; 1 more vaults the palisade at 66 % and 2 at 33 % (never more than 4 alive; they flee when he falls). Below 33 % he enrages (tells × 0.85, charges twice in a row). Targets: skilled 60–90 s, 0–1 pip; decent wins
   ≥ 60 %.
   BANDIT (new ninja class): a cleaver brawler — 50 HP, slower and louder than a blade (walk-in, 0.55 s wide swing,
   1 pip), at most 2 wind up at once and only from ≥ 100° apart around the player; a flinch is followed by 0.9 s in
   which light hits no longer flinch, and a swing past 60 % of its tell trades; no shurikens, no ring.
2. **THE DRAGON EMPRESS** (human size; 360 HP, poise 70). Mobility and area denial. She dashes 9 m between points and
   hops onto lanterns and pillars. FIRE: she LEVITATES 2.5 m and charges 1.2 s (the tell), then casts one of — a FAN
   (five bolts in 60°), a LINE (a wall of fire across the court), a RING (closing on the player's position) — each
   leaving burning ground for 4 s (1 pip per second in it; at most 35 % of the court burning; never on water). While
   levitating she is out of sword reach: answer with shurikens (4 hits break the cast and drop her, stunned 1.5 s), a
   drop attack from a lantern or wall kick, or a Fire burst. After every cast she lands for 1.2 s. In melee: a fast
   two-cut (0.5 s tell). Two HEAVY SAMURAI guard her (the user's spec; never more) and they TAKE TURNS: at most one
   is in a wind-up or strike at a time (she holds one of the squad's two melee tokens while engaged), and neither
   starts a wind-up while her fire is airborne (from her cast's release until its last fire has landed + 0.5 s) — fire
   and steel never have to be dodged together. Targets: skilled
   80–110 s; decent wins ≥ 50 %.
3. **THE HOLLOW RONIN** (human size; 360 HP, poise 60). Hard to hit except right after a teleport. POISED (default):
   any sword hit that would land makes him teleport away untouched (a free evade, 0.3 s) — shurikens too. EXPOSED:
   for 0.9 s after any teleport of his own (attack or evade) and during his recoveries he cannot evade and takes
   × 1.25 — the view says so (`exposed`). Attacks: STEP-STRIKE — vanishes, a portal opens behind / beside the player
   (0.5 s tell), a single cut (2 pips); IAI DASH — a 0.6 s sheathed tell, then a 10 m line (2 pips); FEINT — three
   portals, one real (0.6 s). Three PHANTOMS back him; the squad's phantom lock includes him (one teleport sequence at
   a time, his own strikes have priority). He never appears in fire. Answers: dodge his strike, hit him in the 0.9 s;
   throw a shuriken to force an evade and Rush to where he reappears; burn the ground to herd him. Targets: skilled
   90–120 s; decent wins ≥ 45 %.
4. **THE SHOGUN** (redesigned: a master, not a brute — radius 0.45 m, height 2.0 m; 520 HP, poise 120, no adds). He
   has what the player has. Phase 1 (100–66 %): sword mastery — a three-cut chain with a delayed third, a counter
   (two light hits inside 0.8 s and he sidesteps and ripostes, 0.35 s tell), and RUSH (0.6 s tell, 10 m, 2 pips).
   Phase 2 (66–33 %): adds INK FIRE — a levitated cast (1.0 s) leaving fire; shurikens or a drop attack break it.
   Phase 3 (below 33 %): adds SHADOW STEP — step-strikes and a teleport out of every third combo; EXPOSED for 0.7 s
   after each step. Poise breaks stagger him 1.8 s in every phase. The hall's pillars, beams and braziers give wall
   kicks, drop attacks and fire-free footing. Targets: skilled 120–180 s losing ≤ 2 pips; decent wins 30–40 %.

### 11.5 Staffing (after the in-flight landings; load rule: one full check at a time, ≤ 2 reviews)

| Work | Owner |
|---|---|
| Abilities (Rush, Ink Fire, Shadow Step), ability state on the HUD | combat coder |
| Motor support: Shadow Step relocation, levitation while charging, rush lane — plus wall kicks (in flight) | movement coder |
| Bandit class + the Bandit King (`src/mechanics/bandit/**`) | a NEW Opus coder |
| The Dragon Empress (`src/mechanics/empress/**`) | the archer coder, after archer v1.2 |
| The Hollow Ronin (`src/mechanics/ronin/**`, reusing the phantom's appear search), then the Shogun redesign (`src/mechanics/boss/**`) | the boss coder |
| Roof pursuit, squads with bosses, boss-add coordination hooks | enemies coder |
| `buildAscent`: layout table, arenas, paths, gates, foliage, spawns, route map | world structures coder |
| The ascent's relief, river, cascade, pond and island; landforms off the paths | world terrain coder |
| Shared: boss / ability tuning tables, the fire-field registry, `AbilityId` seams, arena gating | mechanics lead |

### 11.6 Charging: a slow step while holding the pose

User: "once charged for an attack you should just step slower while holding the pose".
- From the first frame of the charge wind-up until release — at any charge level, fully charged included — the body
  moves ONLY by the stick, at `COMBAT.chargeMoveSpeed` 1.4 m/s (40 % of walk speed) in any direction, reaching and
  leaving that speed at `chargeStepAccel` (a step, not a drift). No sprint, slide, parkour or pull toward a target;
  a run or dodge carried into the charge is braked (`chargeBrake`) to the step speed within ≈ 0.15 s.
- The charge never releases by itself and never freezes the player: hold as long as you like, stepping.
- Facing follows the lock target when locked, otherwise the camera yaw (the spin is aimed where you look).
- A dodge cancels the charge (dodge-based combat). A jump does not: the charge survives a jump, as it always has.
- Renderers: `anim: 'chargeWindup'` with `charge` 0..1 (1 = held, full) and the real body velocity — the legs can
  plant each slow step. No new contract field.

### 11.7 Sprint attack and slide attack (base moves, from the start)

User: "you should be able to attack when sprinting which performs a rush attack and pushes the enemy back after the
hit - if you slide and attack, it should cut their legs and knock over light enemies for a moment and stagger larger
enemies."
- SPRINT ATTACK (`COMBAT.sprintAttack`; `canSprintAttack`): attack after ≥ 0.25 s of grounded sprint at ≥ 10 m/s → a
  lunging slash (0.1 s start-up, 0.1 s active, reach 2.6 m, 100°) that deals 12 and PUSHES the target back at 9 m/s
  along the player's heading (≈ 1.8 m on a blade; armoured bodies barely move). Committed: one front-loaded 2.8 m
  step carrying the sprint, then planted through a 0.42 s recovery (+ the whiff costs on a miss); it ends the sprint,
  never chains into the combo and is never "timed" — so it cannot be spammed (re-sprinting takes ≥ 0.25 s + the run-up).
- It is NOT the Rush ability. RUSH (V only, from the Bandit King) is the upgrade: from a standstill too, a 7 m dash
  THROUGH light enemies ending behind them, 18 damage, armour-piercing poise 30 (a heavy hit on blades), 4 s cooldown.
- SLIDE ATTACK (`COMBAT.slideAttack`; `canSlideAttack`): attack ≥ 0.1 s into a real slide (sprint entry) still moving
  ≥ 7 m/s → a low 200° cut (reach 2.4 m, only bodies standing within a step of the player's ground): 8 damage,
  poise 25. One per slide; it ends the slide: the momentum carries through the cut, then a planted 0.45 s rise.
- Reactions (`KNOCKDOWN`, HitKind 'legSweep'): LIGHT enemies (blade, archer, phantom, bandit) are knocked down 0.7 s
  and take 0.4 s to get up — they cannot act, their attacks and tokens are released, a follow-up combo fits; then
  3 s of knockdown immunity (another leg cut only flinches) and hits on a downed enemy never extend the down time.
  A HEAVY samurai not in a wind-up buckles to a knee for 0.6 s (same 3 s immunity); inside a wind-up it only takes
  the poise damage (its strikes are committed). BOSSES take the poise damage only — a stagger when poise breaks.
- Fairness gates (combat bench): a "slide-cut loop" bot and a "sprint-attack loop" bot (no dodging) must not beat a
  4-squad safely — each loses ≥ 3 pips or wins < 60 %; the skilled bot may use both as openers.

### 11.8 Footwork: fewer, decisive steps

User: "the leg movement when charged is a bit too fast … The extra steps during combat are also a bit too much. It
feels like the player is crabwalking."
- Charge step 1.0 m/s (`COMBAT.chargeMoveSpeed`).
- One displacement per attack: a swipe already in reach of its target (within `stepSkipGap` of strike distance) does
  not step at all; otherwise one lunge of at most `swipeLungeMax[i]`; `swipeStepFree[i]` with no target. Nothing pulls
  the body toward a target outside that step.
- Lock-on no longer strafes: `faceYaw` only during an attack / charge / throw action and `lockFaceHold` after it;
  otherwise the body faces where it moves. The camera frames the target; each attack snaps to it on frame one.
- A live lock owns swipe yaw (a nearer soft target never pulls a swipe off it). An UNSEEN lock target (`presence`
  < 0.5: a phantom mid-teleport, the Ronin's feint) is aimed at where it was last seen — yaw, lunge, throw and the HUD
  lock point freeze there, the lock and its timers are kept, and everything snaps back when it reappears.

### 11.9 Throws and assassinations (controls)

User: "Maybe e is shuriken, and assassinate is just attack when in the conditions for an assassination" · "shurikens
should auto lock on the nearest eligible enemy when within range" · "assassination should not work on major enemies".
- E throws (gamepad: its throw button). Assassinate = attack (left click) while the prompt shows; nothing needs a
  keyboard `interact`. Right click / RB is the heavy stroke (§11.10); R and F are abilities; dodge is Shift / B.
- AUTO-TARGET (`pickThrowTarget`, `throwAim`): lock-on target first; else the best eligible hostile — alive, visible
  from the chest, within 20 m and within 65° of the camera heading; nearest wins, with enemies near the screen centre
  counted as closer; the pick is sticky. An enemy that has not noticed the player is eligible only within
  `throwAutoUnawareDeg` (8°) of the crosshair, so a distraction throw flies where it is aimed. The throw leads a
  moving target (≤ 9 m/s of its speed). Nobody eligible →
  straight along the aim. `CombatHud.throwTarget` / `HudView.throwTarget` mark who would be hit. Stealth rules
  unchanged (× 2 on an unaware target; a throw reveals you in a thicket). Ammo, regen and cooldown are unchanged, so
  a throw-only bot still cannot clear a squad.
- MAJOR enemies — every boss and the heavy samurai — are never assassinated (`isMajorEnemy`): no prompt, no
  behind-kill, no plunge. An unaware major takes an AMBUSH instead (`AMBUSH`): the first hit from behind or above
  deals × 2; a heavy is poise-broken by it, a boss takes × 2 poise damage. Light enemies (blade, archer, phantom,
  bandit) are assassinated as before.

### 11.10 A second verb, directional attacks, the dodge-counter (main's mouse-camera combat)

User: "keep investing in the current combat direction on main" (the alternative — a chase camera with the mouse free
for flicks or right-hand buttons — is explored on the standalone branch `rn/steer`, never merged without the user's
say). Numbers: `STROKES`, `LAUNCH` (shared tuning); `MechanicsHitInfo.pierce` / `.launch`, `armourMul`, `launchOf`.

- **HEAVY — right click** (action `heavy`). One committed brush stroke: 0.28 s start-up (a dodge cancels only its
  first 0.12 s; any hit on the player interrupts it), planted through 0.42 s of recovery, 22 damage, 40 poise. It
  PIERCES armour and guard (the heavy samurai's × 0.6, the Bandit King's guard), staggers light enemies and interrupts
  a COMMITTED wind-up. Never chains into itself; a whiff pays the usual costs. Hold does nothing (the charged verb is
  the spin on left click).
- **Mixes.** L → H: the heavy comes out faster (0.2 s). **L, L, H = LAUNCHER**: a rising cut that throws light
  enemies into the air (`LAUNCH`: ≈ 0.6 s; up to 3 air hits juggle; they land into a get-up; launch and knockdown
  share one immunity clock); a heavy samurai and bosses take its 45 poise instead (L, L, H breaks a fresh heavy
  samurai). **H → L**: only when the heavy HIT, a light press links into light step 2. A true feint (cancelling the
  heavy's wind-up into a light) waits until an enemy reacts to wind-ups.
- **Directional lights** — the stick at the press, against the attack bearing (lock → soft target → camera), no new
  keys; neutral = the plain combo. FORWARD (as step 1, target out of plain reach): THRUST, a 3.2 m line stab that
  lunges 2.4 m and hits everything on the line — the gap closer. BACK: RETREATING SLASH, a wide cut and a 2.2 m hop
  back (no i-frames, no chain, 1.5 s cooldown, validated footing). SIDEWAYS: WIDE ARC, 220° with a short sidestep —
  for a ring of enemies, weaker on one.
- **Dodge-counter.** The perfect-dodge riposte (§10.3) stays on left click; right click inside the same window is a
  heavy with 0.08 s start-up.
- **Who needs what.** Blade: timed lights; its committed strike is beaten by a dodge or a heavy. Heavy samurai:
  heavies / L, L, H (armour and poise), never light mashing. Bandits: wide arc and spin for the swarm; a heavy cuts
  through their flinch immunity. Archer: thrust and sprint attack to close; lights cut arrows. Phantom: the
  after-teleport window; thrust reaches it. Bandit King: heavies pierce his guard, the wall stun is still the big
  opening. Ronin: unchanged — only his exposed window counts. Empress: break the cast, punish the landing.
- **Fairness gates** (bots, real kit): a heavy-mash bot and a back-slash kiter lose like light mash does (4-squad:
  ≤ 40 % wins or ≥ 4 pips lost); skilled play with the new verbs clears a 4-squad no slower than today and beats two
  heavy samurai faster than light-only play; every boss bench is re-run with a heavy-mash cohort.
- **Order.** Combat: V1 = heavy + pierce + L / H mixes + launcher + counter-heavy; V2 = directional lights; then the
  abilities (§11.3). Receivers (blade, archer, bandit, phantom: launched; heavy samurai, King: pierce) follow V1 as
  small commits per module.

### 11.2a Arena boundaries: a hard line and a soft line

A review walked over every 8 m arena wall by relaying deck → kick-pair top → cap, so the rule is restated.
- **Hard line = the way on:** the terrain step with its stair cut and the `Fort.seal` doors. While the seal is closed
  no route of the real motor reaches the next stretch from ANY standable surface on the lower side, relays included.
  The validator proves it with a reach closure (a surface is reachable from a stood one if it is ≤ 7.5 m higher and
  ≤ 18 m away; every reached top relays); the level-health test proves it with the real player started from every
  deck and wall top.
- **Soft line = the rest of an arena's perimeter.** Leaving over it is allowed: the player is back on the shelf he
  came from, the boss's leash makes him disengage and reset, the gate reopens. So perimeters are believable and low
  (3–4 m palisades and court walls, a river bank, banks and rock), not 8 m boxes.
- **Perches inside an arena:** every reachable surface is cover (≤ 0.6 m), a boss-usable deck (≤ 4.5 m, ≥ 2 × 2 m,
  3 m headroom) or a perimeter wall top. A kick pair is the gap between two deck blocks (faces ≥ 1.2 m wide,
  2.5–4 m apart, 4–4.5 m tall): the ladder ends on the deck. Anything taller is out of reach of the tallest deck.
- Decks keep 18 m from the hard line unless the cut's rim stands ≥ 8 m above them.

### 11.10a Attack where you look

User: "You should attack in the direction you are looking/clicking" (with the steering movement — W runs the way the
body faces, A / D steer, S pivots — the body's facing no longer follows the camera).
- With no lock held, a sword attack (light, heavy, launcher, dodge counter, sprint attack) goes at the CLOSEST enemy the
  blow and its step can reach, all round him. Two about equally close: the stick decides, else the look. A running combo
  stays on its target. Never an enemy with a wall or a shut gate in the line between them, and never a hidden white ninja
  he has not found yet (within 2 m he counts as found).
- Nobody in reach: the attack goes where the camera looks at the press. The slide cut follows the slide, and the charge
  spin and the drop attack keep the camera's aim. A live lock always wins.
- Directional lights (§11.10) read the STICK in the camera's frame at the press: W = forward = thrust, S = back =
  retreating slash, A / D = sideways = wide arc; no stick = the plain combo. With a lock, in the lock's frame.
- Throws are unchanged (lock → auto-target around the camera heading → along the aim).

### 11.11 Platforming challenges in the ascent (world + terrain; movement supplies the numbers)

User: "We should add some platforming challenges to the game to get into certain boss areas or get advantageous
postions. I find the wall running and jumping to be very nice, I want to feel inclined to try it".

- **Lines.** A LINE is a designed chain of 2–6 parkour moves (wall run, wall kick, ledge grab / shimmy, mantle, gap
  jump, vine) with a start, an end and a payoff. Every line is level data (`Level.routes`: id, kind, start, end, the
  move list with its surfaces, par time) so the validator, the map and the tests read the same thing.
- **Kinds and payoffs** — the payoff is always real and visible from the main path:
  ENTRY (the way into an arena) · OPENER (a perch above a squad: drop attack or plunge on an unaware guard) · FLANK
  (comes out behind or above an archer post) · SHORTCUT (skips a fight or a long stair: run time is the score) · CACHE
  (ends at an ink cache: restores ONE pip, never above the maximum — `PlayerActor.heal(1)`; at full HP the cache stays
  and nothing is emitted; one per stretch between arenas, four in the run).
- **Where.** A lesson line before the first squad (one wall run over a shallow stream by the spawn grove: failing is
  wet feet). Every squad on the path has at least one OPENER or FLANK line; every stretch has one SHORTCUT and one
  CACHE. Arenas: the Bandit King and the Empress keep their walk-in gates and each gets an optional high ENTRY that
  drops in from above (a free opening hit: the ambush); the Hollow Ronin's sunken shrine is ENTERED by a line — a
  short, easy one (three moves) that everyone can do, and a longer, faster one beside the waterfall; the temple gate
  keeps the earlier choice: fight the two heavies at the front, or take the roof-and-eave line over them.
- **One-way.** A high entry ends in a drop of ≥ 8 m (or onto the arena's central platform): no line can be climbed
  back out of a sealed arena, and none crosses a closed seal.
- **Forgiving.** No kill volume or deep-water hazard under or within 3 m of any line; a fall lands on walkable ground
  or shallow water, at most 15 s of walking from the line's start. Mandatory lines use every move at ≤ 65 % of the
  motor's measured limit, optional ones at ≤ 85 %.
- **Readable.** Each move names the surface it uses (`ParkourStep.solidId` / `zoneId`); wall and ledge roles are
  DERIVED from those ids — authors never overwrite `Solid.tag` (a roof's tag feeds the roof graph). A move's `at` is its
  feet endpoint (it starts at the previous `at`, or `route.start`; the last equals `route.end`); a `gap` says which reach
  it needs (`mode: 'jump' | 'doubleJump' | 'airDash'`). The renderer marks lines with decor kind `routeMarker` (ink-stroke
  banners on walls, prayer-flag lines over gaps — which may hang in the air — worn chalk on ledges).
  The start of every line is visible from the path, and its end from its start.
- **Numbers.** `MOTOR_REACH` (shared; measured by the movement suite on the budgeted motor, with a test that fails if
  the motor drifts): wall-run length and height change at run and sprint speed, gap widths for jump / double jump /
  dash at 0, ± 1 and ± 2 m of height, kick-ladder rise per pair of walls 2.5–4 m apart, ledge-grab reach, eave
  reach, vine climb speed. Lines are built from it, never from guesses.
- **Proof.** Per line: a reach-model check in `validateLevel`, and the real player driven by the route bot with
  input jitter (mandatory lines 5 of 5 at ± 3 ticks; optional 4 of 5 at ± 2 ticks), plus the fall test (drop out at
  each move: lands safe, walks back). Par times are measured, and each SHORTCUT must beat the path it skips.

### 11.12 The ascent, second pass (the user's directions after playing the first cuts)

These REPLACE the parts of §11.2 and §11.11 they contradict (forest per stretch, cliff-walled valley, climbable trees).

- **The opening.** User: "No path through the bamboo … The forrest is not nearly large enough … It should fill the
  valley, which is tight … You start on the path/road with a closed gate behind you … The clearing is the only clearing
  in the bamboo along the path which has a large sakura tree with an enemy camp by the fire … The road continues on from
  there before opening to a river and clearing that shows the first fort … You can get ambushed on the road from enemies
  hiding in the bamboo … Houses/walls should only exist if they are complete." and "it should feel long through the
  bamboo for a bit … The river runs along side and occasionally crosses to the other side of the valley path."
  So: spawn ON the road in front of a complete closed gatehouse spanning the valley's throat; ≈ 185 m of road through
  bamboo that fills the floor wall to wall; ONE glade (great sakura, campfire ON THE GROUND, bandits seated round it);
  ≈ 95 m more to the reveal of the river and the Bandit King's camp. The river runs inside the valley and the road
  crosses it three times (bridge, stepping stones, ford). Encounter order: a scout on the road → the bridge → an ambush
  → a patrol pair → the stones → the glade → an ambush at the ford → the reveal. At the fort: fight through the front
  (two heavy samurai) or take the stepping-stone line over the palisade.
- **The spawn frame** (an acceptance test). User: "a clear and established path in front of you lined with rocks … a
  different color ground to show its well worn. You should be able to see an enemy ahead as well as the big clearing
  with the sakura tree in the distance with the fire". From the default camera at spawn: road with edge stones from the
  feet, the scout 20–30 m ahead, the sakura crown and the smoke column down the corridor — tested by sight lines.
- **A carved valley, not a walled corridor.** User: "make these cliffs more natural, carve the path out of the valley, a
  valley doesnt have these sheer cliffs with sharp edges" and "I want to see the valley walls as I look up in this
  area". Each side has THREE BANDS: a walkable talus toe (30–45°, 3–4 m of rise) starting 10–20 m from the road's edge;
  a STEEP HILLSIDE of 55–65° (above the motor's 50° walk limit: the player slides back) tall enough that no jump, double
  jump, dash, kick or run-up tops it — this is the containment, proved by the reach flood and a real-motor search; a
  rounded crest out of reach. Sides stand ≥ 30 m above the road within ≈ 40 m of it; floor bamboo is 8–12 m, and bamboo
  (decor only on the steep band — no trunk colliders there) climbs the hillsides in thinning layers. No knife ridges.
  Vertical rock only as DECLARED features (the falls, the slot ravine, the temple rock). Where the road runs on a slope
  it is a cut-and-fill bench. Parkour faces are rock bands set into a hillside (≥ 50 % buried), never free-standing.
- **Paths.** User: "the paths need a bit of rounding" then "the path bends too perfectly now, I want it to meander a
  bit". One centreline per path: a spline through the layout's control points (minimum turn radius 8 m on roads, 5 m on
  narrow paths) plus a seeded lateral wander (0.5–1.5 m, wavelength 8–25 m) that fades out before bridges, gates and
  stairs; points every ≤ 2 m on curves. `Level.paths`, the route driver, patrols, edge stones, the road bench and the
  validators all read that one line.
- **Seasons by leg.** User: "in the first level, sakuras should be all we see … a sakura forest giving way to a summer
  forrest. Then, on the 3rd leg, maple with orange and red … finally just bamboo and snow when approaching the shogun."
  Leg 1 (→ Bandit King): the bamboo road, every other tree sakura. Leg 2 (→ Dragon Empress, the pond): sakura giving
  way to summer green and cedar. Leg 3 (→ Hollow Ronin; the lantern-lined torii avenue, the ravine bridge): maple in
  red and orange. Leg 4 (the great stair, the temple): bamboo only, in snow (`Backdrop.snow`: starts at the end of leg
  3, full before the temple forecourt; visual only). A species allow-list per leg is a validator rule.
- **Trees are scenery.** User: "they should have more foliage and thicker canopys, climbing them is not important".
  Tree colliders are plain trunk cylinders, never climbable, never perches. Routes use walls, rock bands and roofs.
- **Dense by default.** User: "dense with foliage outside of forts and the occasional clearings/camps and river
  banks". Openness is declared (forts, the glade, banks, courts, the path); everything else is foliage.
- **Water.** User: "make sure the river isnt folding like this". A river is REACHES of ≤ 10° that never rise
  downstream; every height step is a `Fall` (`Level.falls`) with a pool below; no water surface on a fall's face.
  Physics and the renderer read the same records. A FALL IS A WALL: hazard zones at each lip and pool.
- **Rock.** Natural rock is terrain relief, or clusters of 2–4 overlapping ROUND solids seated into a slope; no lone
  drum taller than 1.2 m, no box rock larger than 0.5 m. Boxes are for man-made, complete things.
- **Structures.** Every wall, house, roof, fence, deck or gate solid belongs to a declared site; a house has a roof
  and four walls; a wall run ends against something. Resting decor (fires, lanterns, tents, sitters) stands on terrain
  or a declared floor.
- **The temple** (the user's reference: a two-storey vermilion gate hall above a grand stair; and a golden pavilion in
  snow). Forecourt 44 × 26 m → a triple stone stair with komainu and lanterns → the vermilion gate hall (the arena's
  gate) → the Shogun's court 44 × 40 m in front of a black-and-gold hall 30 × 14 m. The gate hall's roof line is an
  optional one-way drop into the court.

### 11.13 Rulings from the review rounds (mechanics)

- **No enemy is teleported to "safe footing".** A launched or pushed enemy's own motion never ENTERS a hazard (the
  sideways part is undone, the vertical kept; fall columns use the full footprint). If its landing spot is lost under
  it, it falls where physics takes it. A flying boss may GLIDE (swept, at dash speed) to a free landing; never a snap.
- **Encounter resets walk.** On a reset, guards and henchmen heal at once and walk home; they are not placed.
- **An unanswerable player gets no free damage.** Every boss: from the second hit it cannot answer (unseen or
  unreachable thrower) projectiles are cut; after 20 s the encounter resets and LATCHES — the same player cannot
  re-engage it from the same place by sight or by throwing; reachable ground, the leash or a blade ends the latch.
- **Ambushes** trigger by position (stealth and Phase do not prevent the spring; they keep the player unknown after
  it). One class per ambush group. One 0.6 s tell per group; no strike before 0.8 s after it. A found lurker stays
  passive and assassinable.
- **Attacks read the click.** Direction comes from the raw stick and the camera bearing at the press, snapshotted per
  buffered press. A slide attack strikes along the slide; its wedge may turn ≤ 25° in total; the motor holds the
  heading through the active frames.
- **Standing** (what refreshes the double jump, the dash and the wall budget) is the UNION of supported area under the
  footprint (≥ 15 %, no part narrower than 0.12 m), on slopes ≤ 50°. Nothing ≥ 7.5 m is topped without a vine or a
  climbable face, with or without a Phase step. Heightfield cells in levels are ≥ 0.5 m.
- **Hazard returns** put the player back on the bank he came from: never more than a step up, never onto a body, never
  above the move's start; with nowhere valid, a mantle rollback is an ordinary fall.
- **Abilities** keep the user's numbers (Berserk 5 s / 30 s from the press; Fire 3 charges, 18 damage; Phase in halves)
  and are judged on a three-fight GAUNTLET with health and cooldowns carried over: mashing with all three clears ≤ 4 of
  15, decent ≥ 10, skilled ≥ 14. The motor resolves dodge evasion and the perfect dodge BEFORE Berserk's refusal.
- **Dragon Empress, view states.** `levitate` is controlled flight (rise, hold, normal descent, glide); `cast` the
  release; `recover` the landing; `fall` then `stagger` only for a broken cast (the stun counts from the landing). A
  break that resolves on the release's own step cancels that release. Fire never passes a solid present at ignition.
  Two full guards (the user's spec) that take turns; her health is the balance lever.
- **Bandit King, contact.** Hits match the body: flurry reach 1.9 m with a planted step-in (≤ 1.2 m per swing, never
  into a living body); the charge sweeps his body, not a lane ahead of it. Openings — wall stun and the teeter at a
  bank's lip (× 1.5), the over-run recovery (× 1.0) — pay for it, not shorter tells.

### 11.14 Rulings from the second review night (mechanics)

These supersede §11.13 where they differ.

- **Nothing an ability grants is published before the motor has answered.** Combat sends `phaseStep`; the Player calls
  `afterMotor` in the same step, right after the motor's step; combat commits the half charge, the 12 protected ticks,
  the blink and the events there, only on `'applied'` with real displacement. A blocked step changes nothing — there is
  nothing to refund. The motor sweeps the step continuously, steps up only what walking could, never grants height and
  ends 0.1 m short of a body.
- **Ability clocks run in sim time.** `tickClocks` is called on every step combat does not update (hurt, knocked down,
  the dead beat, the spawn-in). A still Phase refills 10 s after the PRESS, like Berserk's cooldown.
- **Fire** is a thrown hit: direct and splash both 18 damage / 25 poise (measured on 45 carry-over gauntlets: a weaker
  splash HELPED a masher — 21 clears against 15). It never takes the sword's downed bonus; a body the bolt passed is
  not in its splash; a cut bolt gives one deflect and no burst; it re-leads at release only at a target still visible.
- **Abilities, the fairness gate:** mashing with all three clears at most ONE THIRD of 45 carry-over gauntlets (15 of
  45 measured). Single-fight loops with a fresh Berserk each fight are not evidence (the same loop clears 6 of 45).
- **Openers.** A sprint slash or slide cut that hits a BODY opens a timed link into light two; an early press forfeits
  it and clicks inside the forfeited window are consumed; late clicks after a whiff buffer as for any attack. No cue or
  prompt is shown for a link that cannot happen. The sprint push is 4.5 m/s (≈ 0.8 m).
- **Hazard returns have no fallback.** The motor searches once (authored anchors and rings round the last safe
  ground; a living body never invalidates an authored anchor). With no valid pose the return is LETHAL — one damage
  event, one death — and no hazard is ever suppressed. `RETURN_POSE` (shared) is the motor's definition of a valid
  pose and the level validator's rule for every spawn, checkpoint, section start and shrine.
- **Bodies that move themselves check what they will stand on.** Bandit King: support under the whole footprint as
  physics does; body room at his real 2.6 m at the grounded height (a kerb under a beam is a wall). The contact effect
  is at the contact.
- **Heavy guards of a boss.** A hit filter the boss installs; a walk home that routes round fire inside the court;
  pushes that would put a guard in fire or outside the court are rejected. A lane is blocked only by an ACTUAL stall;
  with both sides stalled the guard waits and retries every 3 s or when a blocker moves or the fire changes — no
  prediction from who stands where. Fire on its post: it steps out and returns when the patch is gone.
- **Dragon Empress.** A staged release whose break cutoff is a sim tick; every reset (leash, death, unreachable, with
  reachability refreshed) is resolved before a release is published; the player's death silences her and ends every
  delivery loop at once. Every touchdown is validated on its own step. Not down 4 s after a descent began → she casts
  from the air over a safe column, aiming from the decision step (a ring on a player within 3 m under her). A broken
  cast drifts ≤ 3.0 m to the nearest safe column not under a body; a failed touchdown uses the normal recovery and the
  stun starts at that landing. `groundTell.reach` tells VFX where a ring actually reaches; lanes are clipped at walls.
- **Shogun master's latch** ends on reachability only after 0.5 s grounded on reachable ground, re-checked fresh.
- **Archer lookouts.** Group membership is fixed per dwell; the clamp interval is recomputed every frame from live
  bearings (a point within 0.15 m keeps its last valid bearing); an empty interval regroups at once; a return home
  invalidates the groups. Invariant: every covered point with a valid bearing is within 40° of the requested heading.
- **Landing practice.** One pick per landing where possible (a squash onto main's files). A head that is strictly
  better than main lands with a narrow, harmless finding listed; a regression against main never does. Fix passes do
  not add behaviour beyond the finding.

### 11.15 The motor's real reach and the hard-line rule (measured; replaces every "within 18 m" in §11.2a / §11.11)

**What was measured** (movement, with the real `Player`; shared `MOTOR_REACH.air` / `MOTOR_REACH.lip`,
`airReach()`, `lipReach()`, `AIR_REACH_MAX`, `LINE_TOP_MARGIN`):
- **Air reach.** The best technique is a jump inside coyote time just past an edge, the double jump about 0.6 s and the
  dash about 1.2 s after take-off. It buys airtime, not height. Level gap: 24.4 m onto a deck from any run-up of 2 m or
  more (15.6 m standing), 23.0 m onto bare terrain. Dropping 4 m: 27.8 m. Onto a solid edge 4 m up: 19.8 m (ledge
  grab). Onto terrain: 20.2 m at +2 m, 16.6 m at +3.5 m, never at +4 m. The older `jump.gap` values (18 m level) timed
  both at the apex and are not a containment bound.
- **Lip reach.** The highest solid top landed on, above the LAUNCH surface, by distance to the face: 6.7 m within 5 m,
  5.9 m at 10 m, 5.8 m at 15 m, 3.9 m at 20 m, below the launch at 25 m, not reached beyond about 30 m.
- **Vertical budget.** Re-searched with coyote take-offs and deck-edge launches: nothing at or above 7.5 m is topped
  without a vine or climbable face (19 fixtures).

**The hard-line rule.**
- A solid top T on a hard line (seal door, lintel, cut wall, gatehouse, the opening gate and its wings) must satisfy
  `T.y > S.y + lipReach(distance) + LINE_TOP_MARGIN` for every standable surface S on its low side, terrain and
  deck / wall / platform tops alike, unless T is roofed and so not a landing.
- Bare terrain beyond a line is never grabbed: it must be more than 4 m above S, or at least 2 m beyond
  `airReach(runUp, rise, 'terrain', 'max')` × 1.05.
- The reach closure uses `airReach(…, 'max')` × 1.05 with the run-up actually available behind the launch point;
  terrain is landed on up to +3.5 m only; an arc over water or a kill volume is no shorter than one over ground.
- Parkour lines use `airReach(…, 'comfort')` and the §11.11 line rule.

**Proof standard.** A random-input real-motor search is not proof of containment. A crossing the closure reports is
driven with the movement module's `jumpkit` (`longJump`, `highJump`) for 30 jittered attempts; one success is a real
crossing. Every confirmed crossing is fixed in geometry and pinned as an always-on real-motor regression using the
exact tries that succeeded.

**Found this way.** Arena 3's seal top could be grabbed from the kick pair's top (4.2 m over the floor, about 18 m
away, 4.7 m lower than the seal top): 4 landings in 1,080 jittered long jumps. The gate is raised.

### 11.16 Rulings since §11.14

- **Bandit grunt's swing.** The hit wedge's radius is the drawn blade (1.6 m; the target's radius adds to it). The
  wind-up still starts at 2.0 m. A perfect dodge needs steel that actually reaches; the careful bench bot rolls late
  and through. The vertical band stays at −0.2…+1.7 m: any band at or below 1.4 m lets "hold jump on the tell" beat
  five grunts almost unhurt (0.10 pips against 1.95), with no cooldown. Honest vertical steel would need a grunt answer
  to an airborne target; not built.
- **Heavy guards' walk home: closed.** A lane counts as blocked only after an actual stall; both lanes' blocker records
  survive timed retries. Accepted gap: pacing when a squad-mate steps aside and back every few seconds.
- **Archer lookouts: closed at close lane 6.** Lane coverage times survive regrouping; a point gains its place in the
  scan when it gains a bearing. Accepted gap: a scripted shove timed against the turn can keep one lane unwatched. No
  turn-direction latch (it made the lookout spin).
- **Hazard return: closed.** A push that would put the player into a hazard is undone; while that body still overlaps
  him he may leave the overlap but not deepen it, clipped against all such bodies together; only bodies that pushed
  toward the hazard are exempt. Accepted gap: a wall beside him can cancel one component and let him pass a boss.
- **Escort crowding: no change.** A guard without the token inside 4.5 m is in its own recovery or walking back out.
- **Dragon Empress.** A stun owed for 5 s is served in the air; a ring's damage is capped by the reach it published.

### 11.17 The bench standard, and rulings since §11.16

**The bench standard (every boss and squad bench).** Two earlier versions were dishonest: bots that punished on the
first frame of an opening flattered "decent" (the Shogun's median win 86 s, really much longer), and bots that put
every opening through a reaction timer understated it (a decent bot dealt 265 damage in the Bandit King's recoveries
against the skilled bot's 2,450). A person reacts to a tell and anticipates what follows an attack he has recognised.
1. **A tell** (the start of an attack, or any cue the player could not predict): the bot's reaction time and miss
   chance, one roll per occurrence from the cue's first visible frame. Decent: 0.25 ± 0.04 s plus a seeded 0–3 frames,
   20 % missed. Skilled: 0–3 frames, none missed.
2. **What follows a recognised attack** (the end of its active frames, its recovery, a stun or stagger the player
   caused, a landing after a leap he saw): anticipated. The bot may act at the predictable moment with a timing error:
   decent a seeded ± 0.08 s, skilled 0–3 frames late. Only if the bot did not miss that attack's tell.
   An anticipated punish never enters a hit area that is still telegraphed (a landing ring, a ground tell, a fire
   lane): the bot waits outside its edge and enters when the hit has resolved, its error applied only as lateness.
3. **Reach.** It commits to a punish only if its timing, the time to close at sprint and one swipe's start-up fit the
   window with 0.1 s to spare, decided once per opening.
4. Nothing fires on a first frame; a cue is cleared when it ends, also while a higher-priority action runs; no bot reads
   hidden state; the seed must vary the runs; rows that gate a decision use 40 seeds.
Rows without the abilities a real run has at that fight are diagnostics and gate nothing.

**Abilities, as landed.** Berserk's 30 s cooldown starts when the effect ends (a 35 s cycle); from the press, a masher's
second Berserk fell inside a 33 s gauntlet. Cooldowns run while hurt or dead. A Phase step commits only after the motor
answers and never ends on ground burning for the other side, with 0.3 m of clearance; a resolved step is never rewound.
Fire and the shuriken never spend themselves on a target with no body while another target is valid. The real Player
must implement what the game calls (`grantAbility`, `clearAbilities`, `restore`): optional `x?.()` calls fail silently.

**One cast-break rule for casting bosses.** `breakShurikens` thrown hits (4 for the Empress and the Shogun master); a
shuriken counts 1, a direct Fire `ABILITY.fire.castBreakWeight` (2), splash and burn ticks 0; a drop attack breaks at
once. The master's break stun is 1.0 s.

**Level order.** The validator floods the whole map from the spawn and from past each seal with every seal closed and
must not reach past the next seal; run-up is direction-independent (the motor keeps sprint speed through a turn). The
temple is not a hard line: the Shogun is the last boss, so its approach is an open stair and its court is soft-bounded.

### 11.18 The user's rulings of the playtest day, and what they became

**The game is the ascent.** User: "lets make sure we land ascent and remove the river valley concept". The game loads
only the ascent. Tests that stood on the valley move to FROZEN fixtures (`shared/testing/frozenLevel.ts`: `cropLevel`
keeps the source's terrain grid, so physics inside the box is bit-identical; `freezeLevel` / `thawLevel` store it
exactly; fixtures under ≈ 100 KB) or, where their subject is "in the game's level", to the ascent with properties and
no pinned numbers. A fingerprint is never pinned on the live level. The legacy Shogun goes with the valley.

**Water never hurts; water is smooth to run on.** Shallow water is waded, deep water is swum, and a `deepWater` zone is
BOUNDARY water: the current returns the player with no pip lost. Kill volumes are unchanged. No return zone sits on
playable water; a boundary zone reaches from the bed to ≥ 0.5 m over the surface, bank to bank. A water run follows a
join of up to `0.15 m` (one budget per run: a chain of reaches cannot be climbed), carries over a small fall, and
starts from a steep bank. A sprint that meets water too deep to sprint in becomes a run, whatever the bank's shape
(open: five of ten crossings below arena 2's falls wade on seeds 2, 3, 7 and 42).

**Death resumes; it does not end the run.** The player resumes at the last RESUME SHRINE with deaths counted. A shrine
heals him to full the first time he reaches it in a run, once per shrine, and that is kept through death and reload. It is
still not a checkpoint: no `checkpoint` event, never a return anchor. Shrines are sparse: one at the start of the run, one
before each boss, and one where a major section begins without a boss before it. `respawn(pos, ctx)` and
`resetHazardReturnAnchors()` move every hazard-return anchor to the resume pose (called once, after placement, alive).
On a resume every unbeaten boss's whole group is re-spawned: the shell calls `retire(ctx)` on each member, removes
them and adds fresh actors with the same spawn ids. Kills are credited once per spawn id.
 - *Lifecycle rules every class follows.* A removed or retired actor leaves no handler, wrapper, claim or projectile.
   One idempotent admission at the start of every entry point (update, hit, notice, spring). An id's owner is the
   first eligible actor in the CURRENT `ctx.actors` (never a kept array: the shell replaces it); a death frees the id;
   a rejected duplicate stays rejected and is in no roster. A late `retire` on a replaced instance emits nothing. A
   dead player's projectile deals its damage and alerts or springs nothing. A re-armed ambush needs the player to have
   been OUTSIDE its trigger once.
 - *Shrines.* Exactly one on each named approach (Sakura, A1, A2, A4; A3 pending leg 3), ≥ 3 m from every zone and
   from water, each in its own clearing, no plain checkpoint within 8 m.

**Arena gates swing.** The controller waits until the player is ≥ 2.5 m past the leaves and the camera line is clear
(or 3 s), swings for `Fort.gateCloseTime` (0.9 s) without collision, then goes solid when the doorway is empty. Leaves
are level data (`Fort.gateLeaves`), hinged on the arena-side face, opening into the arena. No courtyard is inset: a
strip between shut doors and the court would leash and reset the boss.

**Targeting.** User: "auto lock on the enemy in your line of sight with some margin of error, if no good candidate is
found … the nearest valid enemy instead". One shared picker: the enemy nearest the aim ray inside a cone, angle first;
else the nearest valid enemy the camera frames. Valid = alive, bodied, within 24 m, in sight, on screen by the real
projection, and reachable (no other enemy's body in the line). Three rules on top: (1) a body in the way becomes the
target only if the picker itself could have chosen it; (2) each weapon resolves its own target with its own radius,
drop and timing — `throwTarget` for the shuriken, `fireTarget` for Fire when it differs; (3) at release the shot is
re-swept from fresh state and never retargets. A target that changes course in the wind-up can still be missed: that
is counted, not hidden. Explicit lock-on overrides everything.

**Abilities, second version.** Phase: the directional step is FREE with a 0.5 s lockout, at most two per airborne
period, refilled where the air dash is; the still Phase is the only charge — invisible and undetectable for up to 15 s,
ended by any attack or by damage. A step adds distance, never height (35.0 m level long jump against 24.4 m; lips still
launch + 6.7 m, holding farther out: `MOTOR_REACH.airPhase` / `lipPhase`), is REFUSED while the player is attached to
or lifted by geometry (mantle, ledge, climb, wall run, cling, vault — an interrupted mantle crossed an 8.2 m gate in
review), never changes which jumps he has, and never ends in boundary water or over fire. Phase exists only on leg 4
(the Ronin's fall): only leg 4's containment uses the Phase tables. Fire: a tap is one bolt; holding 1 s charges up to
three levels for a larger burst. Berserk: 5 s invincible, attack rate doubled (throws and Fire's charge included).

**Kills pay; waiting does not.** User: "partial pips sound confusing … make this healing more worth the risk" · "I
really like the kill streak idea" · "healing over time should be very slow, as to encourage killing stealthily for
health". Whole pips only.
 - *Finisher.* The attack button on a FINISHABLE enemy (fodder while staggered, knocked down or launched; a heavy after
   a guard break at or below half health; never a boss) kills outright and heals 1 pip, 2 from a streak of 6.
   Receivers decide: a 'finisher' hit is lethal only from the living player on a target finishable ON THAT TICK (or
   with `finisherTier3` on a wounded one) and then returns `executed: true`; anything else lands as an ordinary
   non-heavy swipe with its stated damage. Combat grants the execution, its protection and the heal on `executed`,
   never on `killed`.
 - *Stealth.* An assassination that kills an UNAWARE enemy heals 1 pip, 2 from a streak of 3. An aware victim (out of
   the invisibility) heals the finisher's row. Once per spawn id; bosses and heavies immune.
 - *Streak.* Consecutive kills without taking damage, tiers at 3 / 6 / 10; it ends only when he is hit; it scales
   score (1.5 / 2 / 3 ×), ink spill and finisher heals.
 - *Ink spill.* Each kill refills abilities (Fire and Phase 2 s, Berserk 1.5 s up to 12 s per cooldown; an ordinary
   kill speeds Berserk only from streak tier 2).
 - *Bleeding boss.* A boss holds one ink bead below 2/3 and one below 1/3 of his health; a sword hit inside a break
   the player caused takes one (`takeInkBead(): boolean`) for 1 pip.
 - *Regeneration: OFF* (`REWARD.regenByWaiting` false; the user, 2026-12-22: "No, only shrines, stealth kills,
   finishers and finds heal"). Hearts never come back by waiting, in a fight or out of one, boss fights included.
   Behind the switch the old rule is kept for measurement: one pip per 60 s after 15 s both unhurt and unengaged, and
   during boss fights. "Engaged" keeps its meaning for the rules that still read it: a boss
   whose own fight is active (`bossInfo().engaged`; bosses report 'alert' while merely waiting at their post), or any
   other hostile within 60 m that reports an awareness other than 'unaware'. Plain checkpoints never heal. Full
   restores: a shrine the first time he reaches it in a run, the moment a mini-boss falls, and a resume.

**Enemies sleep only invisibly.** Core stops updating a distant actor whose `canSleep(ctx)` is true. A class may sleep
only when (1) it is itself at rest — unaware, motionless at its post, nothing in flight, no timer whose expiry acts on
the world (`atRest()`); (2) every living member of its group is at rest (`memberAtRest`, class-agnostic: unaware AND
motionless); (3) no other living body is within 2.5 m (`bodyNearby`: separation would move it). Patrols and lookouts
never sleep; a corpse ticks until it expires; the group read uses the step's context, never a kept array. Proof: a
player who waits out of range and then approaches meets the full-rate world, tick for tick.

**The Shogun's size (open).** User: "larger so hes more intimidating, and much more agile and fluid". 1.25× (2.50 m).
Two invariances were built and measured and BOTH break the fight on the same bench (skilled 19 → 1 and 0 of 20): the
blade's far edge held where it lands on main, and every blade distance held relative to his body surface. Scripted
dodges are identical to main in both; the cause is his body or something that reads it, and is being bisected. No
tuning until it is found. His footwork (a drifting stalk, an edge-of-reach sidestep with a 0.35 s opening, a
telegraphed dash-in, a reposition hop) publishes `footwork` / `footworkT` and its resolved velocity, and waits on it.

**The journey.** User: "the journey up the mountain is too short. I was expecting longer stretches of forrest and
small villages between the boss battles. Theres also no region where I am able to naturally use the wall run." Leg 2
is the pilot: ≈ 400 m of road from the pond clearing through forest and a ford, an abandoned enemy-held hamlet on
paddy terraces (standing rice is a stealth zone), a washed-out cliff road crossed by a required 12 m wall run, and a
spur up to the Empress's court. Runnable faces are straight, vertical box solids (terrain is never runnable); a wall
run adds no height but bridges up to 30.5 m with the double jump and dash after it. The pond's waterfall stays and
must dominate the first sight of the pond.

**Process, learned the hard way.** A hypothesis of mine is measured before it is built (three about the Shogun were
wrong). A review loop that only trades corners the game cannot reach ends: the last pass lands on the coder's own
confirmation. A gate goes stale when main moves or a pick is re-made. One 60 s fight is not bit-identical between
macOS arm64 and Linux x64: a pinned fingerprint is evidence about a test, not about the game.
