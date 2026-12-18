# River Ninja — mechanics plan

Owner: mechanics lead (Fable). Coders: five Opus threads. Review: Astra. Integration: the captain.
Numbers live in [`src/mechanics/shared/tuning.ts`](../../src/mechanics/shared/tuning.ts); this document says what they mean.
Everything here stays inside the contract (`src/core/contract.ts`): units px / seconds, +y down, `pos` = feet centre, 60 Hz fixed step.

## 0. Design pillars

1. **Flow first.** The ninja never stops unless the player stops him. Every traversal move exits into another with speed kept
   (slide → jump, wall run → wall jump, mantle → run). No fall damage, no stamina.
2. **Fast in, fast out.** The sword starts on the press (3 frames of startup). Dodge cancels swipes. No block.
3. **Fragile.** 5 HP pips. A ninja slash is 1, a shogun hit 2–3. Survival = dodge i-frames and positioning.
4. **Stealth is a shortcut, not a mode.** Unseen + behind or above = instant kill. Being seen starts a short clock (shout delay)
   before the group knows.
5. **Shoguns are walls.** Slow, half damage taken, never flinch from light hits; they are beaten by reading long telegraphs and
   punishing long recoveries.

## 1. Architecture

```
core (captain)          contract, physics, sim, input, events
mechanics/shared (lead) tuning.ts · player.ts · damage.ts · hitbox.ts · perception.ts · enemy.ts · testing/stubs.ts
mechanics/player        createPlayer(opts): PlayerActor            — motor + health + (injected) combat
mechanics/combat        createCombatKit(): { combat: PlayerCombatModule; shuriken: ShurikenFactory }
                        — swipes, charge spin, shuriken, assassination; one kit per Sim (it owns the shuriken registry)
mechanics/enemies       createNinja: EnemyFactory                  — perception, awareness FSM, squad tactics
mechanics/boss          createShogun: EnemyFactory                 — shogun FSM, phases, arena
world                   buildRiverValley(): Level, LevelBuilder, validateLevel
```

Rules: no mechanics module imports another mechanics module's folder — only `core/**` and `mechanics/shared/**`.
Cross-module needs are injected by the page/game: `createPlayer({ combat })`, `createNinja(spawn, level, { shuriken })`.
Integration convention for every body: semi-implicit Euler at `FIXED_DT` (gravity into velocity, then move) — `shared/kinematics.ts`.
`src/world/**` imports only `core/**` (it copies the `REACH` envelope numbers it needs from §7; its POC page may import mechanics).

Wiring (every POC page and the game):

```ts
const sim = new Sim(level);
const kit = createCombatKit();                       // one per Sim: player combat + the shuriken factory share a registry
const player = createPlayer({ spawn: level.spawns.player, combat: kit.combat });
sim.add(player);
spawnEnemies(level, { ninja: createNinja, shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
// per step: sim.step(input.sample(), FIXED_DT * timeScale)      per frame: buildHudView(sim.actors, sim.player, paused)
```

**Update order.** Add the player first: `Sim.step` updates actors in insertion order, so enemies see the player's state of the
current step. Actor ids: player = `PLAYER_ID` (1); enemies = their `EnemySpawn.id`; projectiles / runtime = `ctx.nextId()`.

### 1.1 The player seam (motor ↔ combat) — `shared/player.ts`

Per step, inside `PlayerActor.update(ctx)`:

1. timers (health, regen, respawn);
2. `directive = combat.update(ctx, self, motor)` — combat reads `ctx.input` and last step's `MotorView`, advances its attack
   machine, delivers hits, and returns a `MotorDirective`;
3. the motor steps with that directive (it alone writes `pos` / `vel`);
4. `view()` = motor anim, replaced by `directive.anim` when present.

`MotorDirective` is rebuilt every step (stateless), so nothing can leave the motor locked:
`moveScale` (0 = rooted), `gravityScale`, `allowJump / allowDodge / allowTurn / allowParkour`, `maxSpeed`, one-shots
`face`, `setVelX`, `setVelY`, `snapTo`, plus `invulnerable`, `noise`, `anim`. `FREE` = no constraint. `moveScale: 0` only
removes input (momentum still slides under friction); `ROOTED` also forces `setVelX: 0` and refuses jump, dodge, turning and
parkour — the assassination uses `{ ...ROOTED, invulnerable: true, anim }` on every step.

The Player calls `combat.interrupt(reason)` on `'hurt' | 'dead' | 'respawn' | 'dodge' | 'parkour'` (parkour = the motor
entered a mode where `canAttackIn(mode)` is false). `testing/stubs.ts` `StubPlayer` is the reference implementation of this
seam; `createPlayer` must pass the same seam tests in `shared.test.ts` (adapt them into `player/`).

`receiveHit` on the player, in order: dead → `NO_HIT`; dodge i-frames → emit `perfectDodge` once per dodge, return `EVADED`;
mercy invulnerability or `directive.invulnerable` → `EVADED`; else damage, knockback, `playerDamaged`, hitstun
(`PLAYER.hitstun`, or `PLAYER.hitstunHeavy` for a `heavy` hit) + mercy window (`PLAYER.hurtInvuln`),
`combat.interrupt('hurt')`; at 0 HP `playerDied`, respawn after `PLAYER.respawnDelay` at the last checkpoint.

No stale state: while the motor is `hurt` or `dead`, and right after a respawn or the start of a dodge, the directive in force
is `FREE` (no combat anim, invulnerability or noise). Death clears `hidden` and noise. Respawn resets every motor flag (i-frames,
cooldowns, crouch height, contacts).

Hazards (`deepWater`, `killPlane`) are not an instant kill: lose `PLAYER.hazardDamage` (1 pip), return to the last safe ground
with the mercy window; dead only at 0 HP.

### 1.2 Damage — `shared/damage.ts`, `shared/hitbox.ts`

- Attackers always call `deliverHit(ctx, target, makeHit(attacker, target, spec))`. It emits `hit`, or `deflect` when armour
  or invulnerability stopped it (not when a dodge evaded it), plus `timeScale` hit-stop and `shake` from `FEEL`.
- Victims emit only their own events (`playerDamaged`, `playerDied`, `perfectDodge`, `bossDefeated`).
- Shapes: `facingArc` + `targetsInArc` (sword arcs), `targetsInCircle` (spin), `frontRect` + `targetsInRect` (boss), `HitOnce`
  (one hit per target per swing). **Walls block melee:** every query requires `clearPath` from the attack origin (arc / circle
  centre, or the `origin` argument of `targetsInRect` = the attacker's torso centre) to the target's body; opt out with
  `throughWalls` / `origin: null` only for attacks meant to penetrate.
- Stagger and poise (captain decision, `contract.ts` `HitInfo.heavy`): a `heavy` hit always staggers ninjas
  (`NINJA.staggerTime`) and the player (`PLAYER.hitstunHeavy`). Shoguns ignore hit-stagger and stagger only when their poise
  pool breaks. Poise damage travels on the hit as `MechanicsHitInfo.poiseDamage` (`HitSpec.poiseDamage` → `makeHit` →
  `deliverHit` → `receiveHit`; read it with `poiseOf(hit)`). Combat sets it from `COMBAT` (swipe 8, finisher 16, air swipe 8,
  spin 30→55 by charge, shuriken 2); it is never scaled by HP resistance. Heavy player hits: finisher, spin at charge ≥ 0.5,
  assassination.
- Projectiles resolve the earliest impact along the step's segment (`segmentRectT` against bodies vs. the solid `raycast` `t`).

### 1.3 Perception and stealth — `shared/perception.ts`

- The player publishes `stealth(): { sneaking, hidden, noiseRadius }` each step. `hidden` = sneaking inside a `grass` zone and
  not attacking.
- Enemies sense only through `canSee` (cone + range + line of sight; `shadow` zones × 0.55 range; hidden → seen only within
  48 px), `detectionRate` (meter fill per second) and `canHear` (noise radius, ignores walls).
- Assassination: `assassinationOpening(attacker, target)` is the rule — `'above'` (attacker's feet 16–170 px over the target's
  head, within 44 px horizontally: a drop or a perch) needs no sneak; `'behind'` (within 60 px of the target's back, bodies
  level) requires the attacker to be **sneaking**, read from `stealth().sneaking` (motor state at the end of the previous step,
  not raw input — pressing sneak and attack together swipes). An airborne attacker is never sneaking, so only `'above'`
  applies in the air. Enemies implement `canBeAssassinatedBy` = alive ∧ awareness ∈ {unaware, suspicious} ∧
  `assassinationOpening(attacker, this)`; combat calls `findAssassinationTarget` every step (it re-checks the opening and
  line of sight).

### 1.4 Event conventions (agreed with VFX)

| Event | `pos` | Notes |
|---|---|---|
| `swipe` | arc centre (torso) | `arcStart → arcEnd` is the directed sweep in world radians (0 = +x, π/2 = down); emitted at swipe start |
| `chargeStart` / `chargeRelease` | torso centre | `chargeRelease.radius` = actual hit radius |
| `hit` / `deflect` | contact point (default: target body centre) | emitted by `deliverHit` only |
| `jump` / `land` / `dodge` / `wallContact` / `footstep` | feet | `footstep` every 0.28 s walking, 0.2 s running, 0.15 s sprinting |
| `awareness` / `enemyTelegraph` | enemy feet | every ninja slash and throw and every boss attack emits one at wind-up start; `duration` = the real (phase-scaled) time until the strike becomes active; kinds: ninja `slash` / `throw`, boss `sweep` / `slam` / `thrust`, boss up-slash → `slash` |
| `assassinate` | target body centre | emitted by player combat once per successful assassination or shogun ambush, before its `hit`; `facing` = attacker's facing toward the target |
| `throw` | spawn point | via `throwShuriken` only |
| `splash` | water surface point | size 0..1 |

## 2. Movement and parkour — `rn/movement` (highest priority: game feel)

Files: `src/mechanics/player/**` (`motor.ts`, `player.ts`, `index.ts` exporting `createPlayer`, tests), `pages/movement.html`,
`src/poc/movement/**`.

### State machine

```
ground ─jump→ air ─land→ ground            ground ─down @≥260→ slide ─jump→ air (long jump)
air ─wall + toward, falling→ wallSlide ─jump→ air (wall jump)      slide ─timeout / slow→ ground (crouch if no headroom)
air/ground ─wall @≥300 or up held→ wallRun ─0.45 s→ wallSlide      ground ─low obstacle @≥250→ mantle(vault) → ground
wallRun/wallSlide/air ─climbable face or climb zone + toward/up→ climb ─top→ mantle → ground
air/wallSlide/climb ─ledge in reach→ ledgeHang ─up/toward/jump→ mantle ; ─away+jump→ air ; ─down→ air
ground ─dodge→ dodge(roll) → ground        air ─dodge→ airDash → air
any ─hit→ hurt(0.25 s, heavy 0.4 s) → ground/air      any ─0 HP→ dead → respawn at checkpoint
any ─killPlane / deepWater→ −1 pip, back to last safe ground (dead only at 0 HP)
ground/air in 'water' ─ |vx| ≥ 430 at surface→ waterSkip (counts as ground) ; else swim
```

`AnimState` mapping: ground → idle / walk / run / sprint / skid / land / crouch / sneak; air → jump / doubleJump / fall /
wallJump; the rest one to one (`wallSlide`, `wallRun`, `climb`, `ledgeHang`, `mantle`, `vault`, `slide`, `dodge`, `airDash`,
`waterSkip`, `hurt`, `dead`).

### Tuning (`MOVE`, `PLAYER`)

| Group | Values |
|---|---|
| Ground | sneak 110, walk 150, run 360, sprint 540 px/s. Sprint is momentum: after 0.45 s of continuous running the cap ramps to 540 over 0.5 s; 0.25 s of grace keeps it through jumps, wall contact and slides. Accel 3000, decel 3600, turn 5400 px/s². |
| Jump | gravity 2300 rising, × 1.5 falling, × 0.6 at the apex while jump is held; terminal 1100. Integrated semi-implicitly at 60 Hz (velocity first, then position; `kinematics.ts`). Jump 850 px/s → 151 px apex in 0.37 s (measured at 60 Hz); release cuts vy × 0.45 (min hop ≈ 40 px). Double jump 760 px/s (+120 px), once per airtime; restored by ground, wall jump, climb, ledge. |
| Forgiveness | coyote 0.10 s, jump buffer 0.12 s, wall coyote 0.10 s, wall stick 0.15 s, ledge re-grab delay 0.2 s. |
| Walls | wall slide caps fall at 160. Wall jump (±460, −780), 0.14 s input lock toward the wall. Wall run: contact at ≥ 300 px/s or holding up → −620 px/s decaying over 0.45 s (≈ 190 px), once per wall until grounded or wall-jumped. |
| Climb | `climbable` faces and `climb` zones: up 230, down 320, sideways (zones) 180. Jump + up = climb leap (−700, re-grabs, 0.25 s cooldown). Jump away = wall jump. Reaching the top mantles automatically. |
| Ledge | grab when a non-one-way top corner is within +18 / −8 px of the body top and the space above is free. Mantle 0.18 s. Vault: grounded, ≥ 250 px/s, obstacle ≤ 64 px → 0.16 s, speed kept. |
| Slide | down at ≥ 260 px/s: speed × 1.1 (cap 640), friction 500, ≤ 0.55 s, body 30 px tall. Jump out = long jump (vx kept, −760). Under a low ceiling the slide becomes a 160 px/s crawl until there is headroom. |
| Dodge | roll 0.32 s, 640 → 380 px/s (≈ 165 px), i-frames 0.03–0.24 s, body 30 px, cooldown 0.45 s from start. Air dash 0.18 s at 760 px/s in 8 directions, gravity off, i-frames 0.02–0.16 s, one per airtime, exits at 60 % speed. |
| Water | `water`: ≥ 430 px/s at the surface runs on it for up to 1.2 s (decays 60 px/s²), else swim (speed × 0.55, gravity × 0.35, jump × 0.8). `deepWater` / `killPlane`: lose 1 pip and return to the last safe ground (dead only at 0 HP). |
| Health | 5 pips. Hitstun 0.25 s (heavy 0.4 s), mercy 0.8 s. Regen 1 pip per 4 s after 8 s without damage. Checkpoints (within 70 px) heal fully and set the respawn. |
| Stealth out | `sneak` held on the ground: 110 px/s, body 30 px, noise 0. Noise radii: walk 110, run 200, sprint 280, hard landing 240 (one step). |

Derived envelope (`REACH`, used by the world; asserted against the discrete integration in `shared.test.ts`): single jump
150 px up, double 265; flat gap 235 px running, 350 sprinting (measured: 151, 271, 252, 378).

### Acceptance

- Unit tests (scripted input on `makeTestLevel()`): jump apex 151 ± 3 px with jump held (60 Hz, semi-implicit); variable jump; coyote and buffer both work at their
  limits and fail one frame beyond; double jump once; wall jump climbs the test shaft (x 3900–4120) to the top; wall run gains
  ≥ 170 px; climb + auto-mantle tops the 520 px cliff (x 3350); ledge grab from a short jump; slide passes the 40 px tunnel
  (x 4810–5210) and cannot stand up inside it; dodge travels 150–180 px and reports i-frames only inside the window; air dash
  once per airtime; sprint reaches 540 and clears the 250 px gap (x 2200–2450) without double jump; water skip crosses the
  test gap pool; one-way drop-through with down + jump; no tunnelling at 1100 px/s; `receiveHit` flow of §1.1; the seam tests
  of `shared.test.ts` ("player seam", "rooting and stale state", hazards) re-run against `createPlayer`.
- A scripted "flow run" test traverses x 200 → 5300 of the test level with a fixed input script in under 22 s of sim time.
- Emits `jump`, `land`, `dodge`, `wallContact`, `footstep`, `splash`, `playerDamaged`, `playerDied`, `playerRespawn`,
  `checkpoint`, `perfectDodge` per §1.4.

### POC `pages/movement.html` (port 5174)

Greybox test level, camera follow, the player, three `TrainingDummy` targets that throw nothing. Debug HUD (F1): mode, speed,
sprint meter, coyote / buffer timers, i-frame flag, last events. Speed-trail ghost boxes so screenshots show motion. A course
timer between checkpoints. Keys listed with `pocOverlay`. R = respawn at start, T = cycle teleport to each feature.

Dependencies: none (uses `noCombat()`). **Deliver v1 first** (run, jump, double jump, wall slide / jump, dodge, slide, climb,
ledge) then v2 (wall run, vault, water, polish).

## 3. Combat and weapons — `rn/combat`

Files: `src/mechanics/combat/**` (`playerCombat.ts`, `shuriken.ts`, `kit.ts`, `index.ts`, tests), `pages/combat.html`,
`src/poc/combat/**`. Exports: `createCombatKit()` (the integration entry point), plus `createPlayerCombat(deps)` and
`createShuriken` (registry-less, for tests and stubs).

### State machine (inside `PlayerCombatModule`)

```
idle ─attack pressed, assassination target→ assassinate (0.40 s) → idle
idle ─attack pressed→ swipe[i] (startup → active → recovery)
swipe[i] ─press buffered ≥ 0.10 s in→ swipe[i+1]  (i = 0,1,2; after 2 the combo ends)
swipe ─attack still held 0.30 s after the press and swipe finished→ chargeWindup ─release→ chargeSpin → recover → idle
idle/any ─throw pressed, ammo > 0, canThrowIn(mode)→ throw (overlay: does not stop a run; not during swipe active frames)
any ─interrupt(hurt | dead | dodge | parkour | respawn)→ idle (charge lost)
```

### Tuning (`COMBAT`, `FEEL`)

| Move | Frames (s) | Shape | Damage | Motor directive |
|---|---|---|---|---|
| Swipe 1 / 2 | 0.05 startup, 0.07 active, 0.13 recovery | 62 px arc, −75°→60° then reversed | 10 | `moveScale` 0.6 on ground, forward step `setVelX` 180 at start, `allowTurn` false after startup, dodge always allowed |
| Swipe 3 (finisher) | 0.08 / 0.08 / 0.22 | 74 px, −110°→80° | 14, knockback 420 | step 300 |
| Air swipe | 0.04 / 0.08 / 0.14 | 64 px, −100°→100° | 10 | `gravityScale` 0.5 while active; on hit pogo `setVelY` −260; two per airtime |
| Charge spin | windup from 0.30 s held, full at 1.0 s; spin 0.22 active, 0.25 recovery (dodge / jump cancel from 0.10) | circle 96→120 px by charge | 22→40, knockback 520, heavy at charge ≥ 0.5 | windup: `moveScale` 0.45, `maxSpeed` run; spin: `setVelX` facing × 200→400, `gravityScale` 0.2 |
| Shuriken | 0.06 startup, 0.22 between throws | 1100 px/s, flat 0.25 s then gravity 300, life 1.6 s, radius 6 | 8 (× 2 on an unaware target) | none (throw while running, sliding, wall-sliding, climbing, hanging) |
| Assassination | 0.40 s | `findAssassinationTarget` | 9999, kind `assassination`, heavy | every step `{ ...ROOTED, invulnerable: true, anim }` (velocity x forced to 0; no jump, dodge, turn, parkour); first step adds `snapTo` + `face` ('behind') or `setVelY` +900 ('above', then normal gravity onto the target) |

- Combo: buffer 0.15 s; chain from 0.10 s into the swipe; index resets 0.45 s after the last swipe.
- Ammo: 5 shurikens, +1 every 2.5 s below max. Aim: `aimWorld` (mouse) → `aimDir` (stick) → 8-way `axis` → facing.
  A shuriken sticks in solids for 4 s (emits `projectileImpact`; enemies treat it as a noise of radius 220) and is swept
  (segment vs. bounds) so it cannot tunnel.
- `swipe` emits at startup with the arc of `facingArc(motor.center(), facing, …)`; `noise` 180 in the directive while active.
- Every hit sets `poiseDamage` from `COMBAT` (§1.2). The finisher, a spin at charge ≥ 0.5 and the assassination are `heavy`.
- `assassinate` is emitted once per assassination (pos = target body centre, facing toward the target), then the hit.
- HUD: `hud()` returns ammo, charge 0..1, prompt `'Assassinate'` when a target exists.
- `createShuriken: ShurikenFactory` is faction-agnostic (enemies use it with `hitKind: 'enemyShuriken'`) and resolves the
  earliest impact (`segmentRectT` vs. `raycast`).
- Shuriken cutting (v2) — access path: `createCombatKit()` owns a per-kit registry (a plain array) of the live shurikens its
  `shuriken` factory created; each registered projectile exposes a combat-internal `cut(ctx)` that kills it. During a swipe's or
  spin's active frames player combat tests every registered live, un-stuck, enemy-faction shuriken's position against the
  active shape (`rectInArc` on a 12 px box / circle distance) and calls `cut`: the shuriken dies and combat emits
  `deflect { attackerId: player id, targetId: projectile id, pos: shuriken pos }`. The registry drops dead projectiles each
  player update, so nothing leaks; two kits (two Sims) share nothing.

### Acceptance

- Unit tests with `StubPlayer` + `TrainingDummy` + `scriptedInput`: tap = one swipe, hit lands only in active frames and once
  per target; 3 presses = 3 distinct `comboIndex` and 34 applied damage on a ≥ 34 HP dummy, while a 30 HP dummy dies on the
  third hit with 30 applied (`Health` clamps overkill); 4th press starts a new combo;
  hold 1.0 s + release = spin with charge 1, 40 damage, heavy; release at 0.2 s = no spin; dodge during recovery interrupts;
  hurt clears charge; ammo decrements, regenerates on schedule, never exceeds 5; shuriken hits the first hostile, sticks in a
  wall, sneak-shot doubles, and with two bodies in line the nearer is hit; assassination kills an unaware dummy from behind
  while sneaking and from above without sneaking, is refused standing (not sneaking) behind, from the front and when alert,
  emits `assassinate`, and roots a running player on the spot; no swipe, spin or shuriken hits through a wall; `poiseDamage`
  on every hit; `deliverHit` used for every hit (events asserted); armoured dummy (× 0.5) takes half.
- Works unchanged when `StubPlayer` is replaced by `createPlayer` (after movement merges).

### POC `pages/combat.html` (port 5175)

Arena on the test level start field: respawning dummies (30 HP, one armoured 0.5× "shogun" dummy 320 HP, one unaware and
facing away for assassination, one on a platform below a ledge for the drop kill), damage numbers, hitbox debug draw (F1: arcs,
active frames, shuriken paths), HUD text for ammo / charge / combo index / prompt, event log.

Dependencies: none for v1 (`StubPlayer`). After movement is on `main`: `git merge main`, swap to `createPlayer`.

## 4. Enemy ninjas and stealth — `rn/enemies`

Files: `src/mechanics/enemies/**` (`ninja.ts`, `squad.ts`, `index.ts` exporting `createNinja: EnemyFactory`, tests),
`pages/enemies.html`, `src/poc/enemies/**`.

### Awareness FSM (per ninja; emits `awareness` on every change)

```
unaware (patrol between EnemySpawn.patrol, or guard)
  ─meter ≥ 0.35 or noise heard→ suspicious (turn, pause 0.6 s, walk to the stimulus at 150, 3 s) ─nothing→ unaware
  ─meter ≥ 1, hit, or group shout→ alert (combat)
alert ─no sight 2.5 s→ searching (go to last known position, sweep facing, 5 s) ─seen→ alert ; ─timeout→ unaware (walk back to post)
```

Detection meter: `+detectionRate(...)·dt` while `canSee`, `−0.4·dt` otherwise. Time to alert: 0.25 s at ≤ 150 px, 0.9 s at
420 px, doubled against a sneaking player. Alert vision range 620 px.
Group: 0.5 s after a ninja goes alert it shouts — every living member of its `groupId` within 700 px goes alert
(`notice(…, 'group')`). Killing it inside those 0.5 s prevents the shout. An assassination is silent.

### Combat (alert), coordinated by one `Squad` object per `groupId`

- Tokens: at most 2 melee attackers and 1 thrower act at once; others hold a flank slot (`player.x ± 140`, opposite side of the
  current attacker) or a throw slot (260–460 px with line of sight).
- Melee: close to 54 px → telegraph 0.42 s (`windup`, `enemyTelegraph` 'slash') → lunge 260 px/s for 0.12 s, arc 58 px active
  0.10 s, damage 1, knockback 320 → recover 0.5 s (the punish window) → reposition.
- Throw: telegraph 0.45 s (`enemyTelegraph` 'throw' with that duration) → shuriken 620 px/s, damage 1, aimed at the player's current centre (dodgeable); cooldown 2.2–3.4 s.
- Movement: chase 300 px/s (below the player's 360 run), accel 2200, jumps steps and gaps (760 px/s jump) when the path
  needs it, drops off ledges, never enters `deepWater`. v1 does not climb; if the player is unreachable for 2 s a ninja
  switches to throwing.
- Reactions: 30 HP. A hit → `hurt` 0.3 s with knockback (interrupts a telegraph); `heavy` → always `stagger` 0.6 s.
  `canBeAssassinatedBy` uses `assassinationOpening` (§1.3). Any hit on a
  non-alert ninja alerts it (if it survives). Death: `dead` (or `assassinated`), corpse kept 3 s.

### Acceptance

- Unit tests with `StubPlayer`: patrol stays inside its range and turns; a player in front within range fills the meter and
  alerts in the tuned time, twice as slow when sneaking; behind the ninja or behind a wall never alerts; hidden in grass passes
  at > 48 px; noise makes it suspicious and it investigates the spot; the group alerts after the shout delay and not if the
  spotter dies first; `canBeAssassinatedBy` true only unaware / suspicious with correct geometry; assassination hit kills
  silently (no group alert); melee telegraph → strike timing, damage through `deliverHit`, evaded by dodge i-frames; at most
  2 melee tokens; throw only with line of sight; hurt interrupts telegraph; alert → searching → unaware returns to post.
- All randomness through `Rng` seeded from the spawn id (deterministic tests).

### POC `pages/enemies.html` (port 5176)

Test level with its three ninja groups (ids 900–903) plus a 4-ninja squad near x 600. Player = `StubPlayer` (then
`createPlayer`) with a minimal built-in test attack if combat has not merged (J = 10-damage arc via `shared/hitbox`).
Debug draw (F1): vision cones tinted by meter, noise circle, awareness label, squad slots and tokens, last-known-position
marker. Keys: movement, sneak, attack, G = toggle "ghost" (enemies ignore the player), R = reset.

Dependencies: none for v1. Later: merge `main` for `createPlayer`, `createPlayerCombat`, `createShuriken`.

## 5. Shogun boss — `rn/boss`

Files: `src/mechanics/boss/**` (`shogun.ts`, `index.ts` exporting `createShogun: EnemyFactory`, tests), `pages/boss.html`,
`src/poc/boss/**`.

### State machine

```
dormant (stands in the arena, 'idle'; unaware) ─player inside Fort.arena and seen, or hit→ engaged (emit bossEngaged)
engaged: approach (walk 70 px/s, turning takes 0.5 s) → choose attack by range / phase → telegraph → active → recover → approach
any ─poise ≤ 0→ stagger 1.8 s (damage taken × 1.5) → approach          hp ≤ 0→ dead (emit bossDefeated)
player dead or out of the arena for 6 s → return to centre, regain poise (not HP), dormant-but-alert
```

| Attack | Use when | Telegraph | Hit | Damage | Recover | Answer |
|---|---|---|---|---|---|---|
| Sweep | player within 150 px in front | 0.70 s | low box 170 × 70 in front, 0.16 s | 2, knockback 620 | 0.9 s | jump over or roll through |
| Slam | within 120 px, or after a whiffed sweep | 0.90 s | box 130 × 200 in front, then a ground wave 28 px tall, 420 px/s for 260 px | 3 (wave 1) | 1.3 s | sidestep behind; jump the wave |
| Thrust (phase 2+) | 160–420 px away | 0.55 s | dash 520 px/s for 0.45 s, box 90 × 60 | 2, knockback 700 | 0.8 s; hitting a wall stuns him 1.2 s | dodge through, bait into a wall |
| Up-slash (phase 2+) | player above within 140 px | 0.40 s (`enemyTelegraph` kind `slash`) | arc 140 px overhead, 0.12 s | 2 | 0.7 s | air dash away |

- 320 HP; damage taken × 0.5 (shuriken × 0.25); knockback × 0.15; light hits never stagger. All attacks are `heavy`,
  kind `shogunHeavy`.
- Poise 100, reduced by `poiseOf(hit)` (swipe 8, finisher 16, spin 30–55 by charge, shuriken 2; never halved); regenerates
  12/s after 2 s without a hit. At 0: stagger 1.8 s, then poise refills. This is his ONLY stagger: `heavy` alone never
  interrupts him.
- Every attack emits `enemyTelegraph` at wind-up start with its real duration (× 0.8 in phase 3). Attack boxes use
  `targetsInRect(ctx, box, torsoCentre, …)` so they do not hit through walls.
- Phases by HP: 1 (> 60 %) sweep + slam; 2 (≤ 60 %) adds thrust, up-slash, and sweep → sweep chains; 3 (≤ 30 %) telegraphs
  × 0.8 and the slam wave travels both ways. Each phase change: 1 s roar (`stagger`-immune), `shake`.
- Ambush: an unengaged shogun reports `canBeAssassinatedBy` true per `assassinationOpening` (sneaking behind, or above); that hit deals 30 % of max HP once,
  engages him and staggers him 1 s. Afterwards he cannot be assassinated.
- `bossInfo()` feeds the HUD boss bar through `buildHudView`.

### Acceptance

- Unit tests with `StubPlayer`: dormant until the player is in the arena and seen; `bossEngaged` once; each attack's telegraph
  and active timing; sweep misses a jumping player, slam wave misses a jumping player, thrust wall-stun; damage × 0.5 and
  shuriken × 0.25 through `receiveHit`; light hits do not interrupt a telegraph; poise break staggers and multiplies damage;
  phases switch at 60 % / 30 %; ambush deals 30 % once; turning takes 0.5 s (a player behind gets a free window);
  `bossDefeated` once; a scripted "dodge through sweep" yields `perfectDodge`.
- Deterministic (`Rng` seeded by spawn id).

### POC `pages/boss.html` (port 5177)

A flat walled arena built on the test fort (x 5440–5960) widened by local data in `src/poc/boss` (a 900 px arena with a
climbable wall and a roof hatch to drop in from). Player = `StubPlayer` + a minimal test attack until combat merges. Boss HP
bar and poise bar (greybox), telegraph boxes drawn before they become active (F1), phase indicator. Keys: movement, attack,
1 / 2 / 3 = force phase, R = reset, G = ghost.

Dependencies: none for v1. Later: merge `main` for the real player and combat.

## 6. World construction — `rn/world`

Files: `src/world/**` (`builder.ts`, `riverValley.ts`, `validate.ts`, `index.ts`, tests), `pages/world.html`, `src/poc/world/**`.

`buildRiverValley(seed = 1): Level` — about 16 000 × 2 600 px, read left to right:

| # | Zone (x range, approx.) | Teaches | Contents |
|---|---|---|---|
| 1 | West meadow 0–1800 | run, jump, sprint | player spawn, checkpoint, low steps (≤ 110 px), pines, torii, tall grass |
| 2 | Pine terraces 1800–3600 | double jump, ledge grab, slide | terraces 120–220 px, one-way branches, a 36 px slide gap under a fallen trunk, ninja group 1 (3, patrol) with grass to sneak through |
| 3 | First river crossing 3600–5200 | water skip, bridge | `water` 900 px wide with stepping rocks, a wooden bridge above (`one-way`), `deepWater` in mid-channel, reeds |
| 4 | Bamboo cliffs 5200–7400 | wall jump, wall run, climb | 500–700 px climbable cliff, two wall-jump shafts (140–200 px wide), `climb` vine zones, ninja group 2 (4, incl. a perch guard to drop-assassinate) |
| 5 | Outpost fort "Heron Gate" 7400–9200 | scaling a fort, first shogun | climbable palisade 360 px, watchtower, roof hatch + window + gate entrances, interior arena ≥ 800 × 300 with `fortInterior` + `shadow`, shogun 1, ninja group 3 outside |
| 6 | Gorge and waterfall 9200–11800 | chained parkour at speed | descending gorge, long sprint gaps (≤ 300 px), `climb` zones behind the fall, `killPlane` below, checkpoint |
| 7 | Upper plateau and rope bridge 11800–13400 | open combat | ninja groups 4 and 5 (5 each, patrols crossing), grass and shadow pockets, one-way rope bridge |
| 8 | Kurokawa Keep 13400–16000 | finale | three-storey fort: outer wall 520 px climbable, inner yard, roofs (`roof`), interior arena ≥ 1000 × 340, shogun 2, guards on the walls |

Rules the data must satisfy (`validateLevel(level): string[]`, empty = valid; unit-tested):

- Traversal envelope (copy as constants): single-jump step ≤ 120 px, double ≤ 220; flat gap ≤ 200 (run), ≤ 300 (sprint),
  ≤ 480 (sprint + double jump); wall-jump shafts 100–240 px wide; slide gaps ≥ 34 px; standing headroom ≥ 50 px;
  anything higher needs a `climbable` face, a `climb` zone, or a shaft. A main path exists that needs no move beyond these;
  optional high routes may need wall runs.
- Ids unique per kind; `EnemySpawn.id` unique, 2…9999; every `Fort.bossSpawnId` names a shogun spawn with that `fortId`; every
  spawn, checkpoint and the player start rests on a solid top (± 1 px) with headroom; `arena` inside `bounds`, covered by a
  `fortInterior` zone, and contains its shogun; every `entrance` touches open space; no solid overlaps the player spawn;
  `level.bounds` contains everything; a `killPlane` spans the bottom; the level has side walls.
- Solids are axis-aligned rectangles and the motor does not auto-step, so there are no walkable slopes: build hills as
  flat terraces the player jumps or vaults (≤ 64 px risers vault at speed), and suggest the slope with an `outline` polygon.
- Decor for the art team: `pos` is the bottom-centre in real world coordinates at every depth; scale 1 heights are pine 195,
  bamboo 185, torii 137, lantern 90, house 90, pagoda 220, fort 245, rock 28, reeds 42 px. Use `tag`s: `cliff`, `fort-wall`,
  `roof`, `bridge`, `gate`, `tower`, `trunk`, `rock`, `bank`. Scatter with `Rng(seed)`; depth 0 = gameplay plane, 1–6 behind,
  −0.5 in front. Give large solids an `outline` polygon so ink shapes are organic.

### Acceptance

- `validateLevel(buildRiverValley())` returns `[]`; the same seed gives deep-equal levels; test level passes too (or the
  validator's findings on it are listed for the captain).
- A coarse reachability test: a grid flood-fill using the envelope (walk, step ≤ 120, gap ≤ 300, climb faces, shafts) reaches
  every checkpoint, both fort arenas and the level's far end from the player spawn.
- Counts: 2 forts, 2 shoguns, ≥ 5 ninja groups (≥ 18 ninjas), ≥ 6 checkpoints, ≥ 150 decor items.

### POC `pages/world.html` (port 5178)

Greybox render of the whole valley (`drawGreyboxLevel` + coloured markers for spawns, checkpoints, fort arenas, entrances, decor
anchors). Free camera (WASD / arrows pan, Q / E zoom, 1–8 jump to zone), M = overview fit, V = show validator findings. Once
movement is on `main`: Tab toggles a playable `createPlayer` in the level.

Dependencies: none for v1; movement on `main` for the playable toggle.

## 7. Sequence

| Stage | movement | combat | enemies | boss | world |
|---|---|---|---|---|---|
| v1 (first delivery) | core motor + POC | swipes, spin, shuriken, assassination on `StubPlayer` | perception, awareness, melee, groups on `StubPlayer` | dormant → 2 attacks → stagger → death on `StubPlayer` | builder, zones 1–5, validator |
| v2 | wall run, vault, water, polish from play feedback | merge `main`, real player; shuriken cutting | merge `main`; real combat; throwers, flanking | phases 2–3, thrust, up-slash, ambush | zones 6–8, reachability test, playable toggle |
| v3 | tuning from the user's play notes | tuning | climbing pursuers, body discovery | gate closes on engage, summons | set-dressing pass with the art team |

Each delivery: `npm run check`, dev server on the assigned port, `scripts/shot.mjs` screenshot viewed, commit, push own branch,
report. Then an Astra review of `git diff main...<sha>`; blocking findings fixed; the lead sends the captain `READY`.

## 8. Open questions (defaults in force)

- Double jump: yes (the brief asks for parkour chaining; it widens level design).
- Sprint: momentum-based, no button (the contract has no sprint action).
- Shogun assassination: a one-time 30 % ambush, not a kill.
- Health regeneration: slow regen out of combat plus checkpoint heal.
