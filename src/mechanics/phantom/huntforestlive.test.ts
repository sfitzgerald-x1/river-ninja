// THE FOREST LIVE DRIVER: the REAL player with randomised REAL inputs on the REAL hunters' forest (`buildJourney(1)`, its 48
// authored hunters), watched every tick — huntlive.test.ts's observer (fixture fields) on the ground the user plays. The
// camera is the game's own chase camera (ThirdPersonCamera, steered and followed every step), because the hunters read it
// to choose where they appear; the player and the camera are checked to be where they should be on every tick.
// ON EVERY TICK:
//   (a) no warning (`enemyTelegraph`, or a first `strikeAim`) opens on him while the glade's truce shelters him;
//   (b) every hit he takes comes from a hunter whose warning opened ≥ 48 ticks before and whose published `strikeAim` is
//       the cut's own pose, with his body (as it stood when the hit was judged) inside its unpadded wedge; `strikeAim` is
//       published exactly while a strike is open; none while he is down from a trip or within 0.4 s of getting up. THE CHAIN's
//       hit is warned by its drawn line instead (`groundTell` 'chain'): up ≥ 48 ticks before it is taut (`groundTellLit`),
//       crossed while taut, at a sprint, on the ground, its hit its own pips; every chain closes by the contract's events;
//   (c) every 'broken' truce interval closes exactly once, 'restored' on the first clear tick — and by name when the last
//       sleepers die;
//   (d) an owed strike is never dropped while a hunter is awake to answer it;
//   (e) bamboo never stops him: no bamboo solid in the hunt's bounds, and no stall with nothing real in his way (a control
//       run into a bamboo wall proves the detector sees one). The canes themselves are only drawn: this cannot see them;
//   (f) a hunter's body that blocks or slows him is one he can hit at that moment (`untargetable` not set on its view): a
//       stalking shadow never holds him, not for one tick (two controls: a targetable hunter's block is seen, an
//       untargetable one's is a fault);
//   (g) his own hits on hunters are applied or refused as the truce says.
// PLAIN CASES, the same observer on: the lit trail to the exit; a straight sprint through the bamboo; resting in the
// glade; fighting back.
//   npx vitest run src/mechanics/phantom/huntforestlive.test.ts --maxWorkers=1
// Longer: HUNTFOREST=full (seeds 1–12 × 6,000 ticks × both activation modes); or HF_SEEDS, HF_TICKS,
// HF_ACT=on|both, HF_LANES (random sprints across), HF_WALK=1. HF_LOG=1 prints every violation.
import { afterAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, type Action, type InputState, type Level } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { scriptedInput } from '../../core/input';
import { angleDiff, box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { FOREST_DESIGN } from '../../world/journey/forestHunt.design';
import { FOREST_HUNT } from '../../world/journey/forestHunt';
import { createArcher } from '../archer';
import { boxInWedge, facingWedge } from '../shared/hitbox';
import { MOVE, PHANTOM } from '../shared/tuning';
import { HUNT_SNARE, insidePolygon } from './hunt';
import { huntWorldReal, traceOf } from './huntkit';
import { stubShuriken } from '../shared/testing/stubs';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ENV = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const FULL = ENV.HUNTFOREST === 'full';
const SEEDS = Number(ENV.HF_SEEDS ?? (FULL ? 12 : 3));
const TICKS = Number(ENV.HF_TICKS ?? (FULL ? 6000 : 3000));
/** both activation modes, traces equal: every seed in the long form, the first by default */
const ACTS = (seed: number) => (ENV.HF_ACT === 'on' || (!FULL && ENV.HF_ACT !== 'both' && seed > 1) ? [true] : [true, false]);
const LANES = Number(ENV.HF_LANES ?? (FULL ? 60 : 3));
/** what his body shows while he is only moving (or trying to) */
const FREE_ANIMS = new Set(['idle', 'walk', 'run', 'sprint', 'sneak', 'jump', 'doubleJump', 'fall', 'land', 'skid']);
// THE CHAIN ships on (the hunt code's own default may still be off)
const SNARE_ON = HUNT_SNARE.on;
HUNT_SNARE.on = true;
const CHEST = BODY_SIZE.ninja.height * 0.6;
const WARN = 48; // (ticks)
const GETUP = Math.round(0.4 / FIXED_DT);
const CAM_MAX = 9.5; // (m from his feet: the rig's 6.5 + its shoulder height + the follow's lag at a sprint)

// ============================================ THE MAP: everything this file knows of the level is in this one block =====
// A new forest changes this block and nothing below it. The rest reads only MAP (and the hunt's own bounds and glade from it).
const MAP = (() => {
  const level = buildJourney(1) as Level;
  const hunt = level.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
  const node = (id: string) => FOREST_DESIGN.nodes.find((n) => n.id === id)!;
  const hunters = level.spawns.enemies.filter((e) => (e.ambush as B)?.hunt === FOREST_HUNT.id);
  const glade = hunt.glades![0];
  // the lit trail, entry to exit, along its drawn lines
  const trail: { x: number; z: number }[] = [];
  for (let i = 0; i + 1 < FOREST_DESIGN.litWay.length; i++) {
    const a = FOREST_DESIGN.litWay[i], b = FOREST_DESIGN.litWay[i + 1];
    const t = FOREST_DESIGN.trails.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a))!;
    for (const [x, z] of t.a === a ? t.pts : [...t.pts].reverse()) if (!trail.length || Math.hypot(trail[trail.length - 1].x - x, trail[trail.length - 1].z - z) > 0.3) trail.push({ x, z });
  }
  const archer = level.spawns.enemies.find((e) => e.class === 'archer' && Math.hypot(e.pos.x - 53, e.pos.z - 697) < 2)!;
  return {
    level,
    hunt,
    hunters,
    glade,
    trail,
    /** how many hunters the design places, and the size of its one nest */
    hunterCount: 48,
    nestSize: 3,
    /** the south entry (facing +Z), and a height its ground is surely above */
    entry: node('S0') as { x: number; z: number },
    entryAbove: 60,
    /** on the trail 25 m short of the glade, facing it; and a way from there through sleepers' hearing into the glade */
    gladeApproach: { at: { x: -27, z: 619 }, yaw: -Math.PI / 2 },
    wakeWay: [{ x: -20, z: 625 }, { x: -30, z: 628 }, { x: -44, z: 621 }, { x: glade.pos.x, z: glade.pos.z }],
    /** straight sprints through the bamboo: name, from, to; `long`: the long form only */
    sprints: [
      { name: 'entry to the east exit', from: node('S0'), to: node('X2'), long: false },
      { name: 'entry to the west exit', from: node('S0'), to: node('X1'), long: false },
      { name: 'up the west side', from: node('D1'), to: node('D7'), long: true },
      { name: 'up the east side', from: node('D2'), to: node('J18'), long: true },
    ],
    /** the ends of the random sprints: standable places in the forest's south and in its north */
    south: FOREST_DESIGN.nodes.filter((n) => n.z < 600 && n.kind !== 'glade'),
    north: FOREST_DESIGN.nodes.filter((n) => n.z > 640),
    /** the archer beyond the north-east exit (outside the hunt), and the way out to him */
    archer,
    archerWay: { from: node('J18'), pts: [node('J19'), node('X2'), { x: node('X2').x + 6, z: 688 }, { x: archer.pos.x, z: archer.pos.z }] },
  };
})();
// ====================================================================================================== (the map ends) ===
const { level: L, hunt: HUNT_OF, glade: GLADE, hunters: HUNTERS, archer: ARCHER, entry: S0, trail: LIT } = MAP;
/** the forest's own roster: the same level, only the hunt's members spawned, and the exit's archer beside them (the rest of the journey is far from it) */
const FOREST: Level = { ...L, spawns: { ...L.spawns, enemies: HUNTERS } };
const GROUND = new PhysicsWorld(FOREST);
const LIT_LENGTH = LIT.slice(1).reduce((d, q, i) => d + Math.hypot(q.x - LIT[i].x, q.z - LIT[i].z), 0);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const inHunt = (q: { x: number; z: number }) => insidePolygon(HUNT_OF.bounds, q.x, q.z);

interface Steer {
  /** walk toward this (world), at this stick magnitude (< 0.5 = a walk) */
  to?: { x: number; z: number } | null;
  stick?: number;
  sprint?: boolean;
  sneak?: boolean;
  press?: Action[];
  /** look at this point (else: along the way) */
  look?: Vec3 | null;
}

/** One watched run: the world, the chase camera, the observer. `step(steer)` runs one tick and checks it. */
class Watched {
  readonly w: B;
  readonly p: B;
  readonly H: B[];
  readonly cam = new ThirdPersonCamera();
  readonly violations: string[] = [];
  readonly counts: Record<string, number> = {};
  readonly trace: string[] = [];
  readonly stalls: string[] = [];
  /** (f) each unbroken hold of him by a hunter's body: its ticks, the ticks it could not be hit, why, the speed it took */
  readonly holds: { id: number; from: number; last: number; ticks: number; immune: number; row: number; longest: number; why: Set<string>; lost: number; at: string }[] = [];
  cuts = 0;
  hits = 0;
  minLead = Infinity;
  camMax = 0;
  tick = 0;
  /** ticks spent inside the hunt / inside the glade */
  inside = 0;
  inGlade = 0;
  private open = false;
  private restoredNow = 0;
  private closedNow = false;
  private respawnNow = false;
  private snapDue = false;
  private readonly ids: Set<number>;
  private readonly tellAt = new Map<number, number>();
  private readonly aimAt = new Map<number, number>();
  private readonly pub = new Map<number, boolean>();
  private readonly cutsNow: { id: number; pos: Vec3; yaw: number }[] = [];
  private readonly hitsNow: { by: number; bounds: B; mode: string; pos: Vec3; speed: number; grounded: boolean; damage: number }[] = [];
  private damageNow = 0;
  /** each hunter's chain: strung at / taut at (ticks; −1 not yet) */
  private readonly chains = new Map<number, { tellId: number; a: Vec3; b: Vec3; half: number; high: number; at: number; lit: number; hit: boolean; endedAt: number }>();
  private lastPos: Vec3 = { x: 0, y: 0, z: 0 };
  private prevBroken = false;
  private prevOwed: B = null;
  private tripped = false;
  private upAt = -Infinity;
  private prevPressed: Action[] = [];
  private stallFrom: { x: number; z: number; tick: number; path: number; want: number; at: { x: number; z: number }; why: string | null } | null = null;
  private readonly control: boolean;

  constructor(
    readonly label: string,
    start: { x: number; z: number },
    yaw: number,
    o: { activation?: boolean; hp?: number; skip?: Set<number>; level?: Level; control?: boolean } = {},
  ) {
    this.control = !!o.control;
    this.w = huntWorldReal(o.level ?? FOREST, { x: start.x, y: GROUND.groundHeight(start.x, start.z).y + 0.02, z: start.z }, yaw, { activation: o.activation ?? true, skip: o.skip });
    this.p = this.w.player;
    if (!o.skip && !o.level) this.w.sim.add(createArcher(ARCHER, FOREST, { shuriken: stubShuriken }));
    this.p.bindEvents?.(this.w.sim.events);
    this.p.health.hp = this.p.health.max = o.hp ?? 400;
    for (const a of ['berserk', 'fire', 'phase']) this.p.combat?.grantAbility?.(a); // (the three skipped bosses' abilities, as the trial's link grants)
    this.H = this.w.hunters;
    this.ids = new Set(this.H.map((h) => h.id));
    this.cam.snap(this.p.pos, yaw);
    this.listen();
  }
  inGladeNow(): boolean {
    return dist(this.p.pos, GLADE.pos) <= GLADE.radius;
  }
  ctl(): B {
    return this.w.ctl();
  }
  v(s: string): void {
    this.violations.push(`${this.label} tick ${this.tick}: ${s} · he (${this.p.pos.x.toFixed(1)}, ${this.p.pos.z.toFixed(1)})`);
  }
  count(k: string, n = 1): void {
    this.counts[k] = (this.counts[k] ?? 0) + n;
  }
  nearest(present = false): B | undefined {
    return this.H.filter((h) => h.huntLiving() && (!present || (h.huntRole() !== 'asleep' && (h.view().presence ?? 1) >= 0.5))).sort((a, b) => dist(a.pos, this.p.pos) - dist(b.pos, this.p.pos))[0];
  }
  private listen(): void {
    const ev = this.w.sim.events;
    ev.on('huntTruce', (e: B) => {
      if (e.state === 'broken') {
        this.open = true;
        this.count('broken');
      } else {
        if (!this.open) this.v(`(c) 'restored' with no broken interval open`);
        this.open = false;
        this.restoredNow++;
        this.count('restored');
      }
    });
    ev.on('hunt', (e: B) => {
      this.count(`hunt ${e.state}`);
      if (e.state !== 'ended') return;
      if (this.open) this.count('closed by ended');
      this.open = false;
      this.closedNow = true;
    });
    ev.on('playerDied', () => {
      this.count('deaths');
      if (this.open) this.count('closed by death');
      this.open = false;
      this.closedNow = true;
    });
    ev.on('playerRespawn', () => ((this.respawnNow = true), (this.snapDue = true)));
    ev.on('playerReturned', (e: B) => (this.count(`returned (${e.reason})`), (this.snapDue = true)));
    ev.on('playerDamaged', (e: B) => (this.damageNow += e.amount));
    ev.on('enemyTelegraph', (e: B) => {
      this.tellAt.set(e.enemyId, this.tick);
      if (!this.ids.has(e.enemyId)) return void this.count('archer tells');
      this.count('tells');
      const c = this.ctl();
      if (c && this.p.alive() && c.sheltered(this.p, this.w.sim.time)) this.v(`(a) a warning opened by #${e.enemyId} while he is sheltered`);
    });
    ev.on('groundTell', (e: B) => {
      if (e.kind !== 'chain' || !this.ids.has(e.ownerId)) return;
      const c = this.chains.get(e.ownerId);
      if (c && c.endedAt < 0) this.v(`(b) #${e.ownerId} strung a chain with its last still open`);
      this.count('chains strung');
      this.chains.set(e.ownerId, { tellId: e.tellId, a: e.a, b: e.b, half: e.halfWidth, high: e.hurtHeight, at: this.tick, lit: -1, hit: false, endedAt: -1 });
    });
    const chain = (what: string, f: (c: NonNullable<ReturnType<typeof this.chains.get>>) => string | null) => (e: B) => {
      const c = this.chains.get(e.ownerId);
      if (!c || c.tellId !== e.tellId) return;
      const bad = f(c);
      if (bad) this.v(`(b) #${e.ownerId}'s chain ${what}: ${bad}`);
    };
    ev.on('groundTellLit', chain('went taut', (c) => {
      this.count('chains taut');
      const late = c.lit >= 0 || c.endedAt >= 0;
      c.lit = this.tick;
      this.minLead = Math.min(this.minLead, c.lit - c.at);
      return late ? 'twice, or after it closed' : c.lit - c.at < WARN ? `only ${c.lit - c.at} ticks after its warning` : null;
    }));
    ev.on('groundTellEnd', chain('ended', (c) => {
      const bad = c.lit < 0 || c.endedAt >= 0;
      c.endedAt = this.tick;
      return bad ? 'without going taut, or twice' : null;
    }));
    ev.on('groundTellCancel', chain('was called off', (c) => {
      this.count('chains called off');
      const bad = c.lit >= 0 || c.endedAt >= 0;
      c.endedAt = this.tick;
      return bad ? 'after going taut, or twice' : null;
    }));
    ev.on('swipe', (e: B) => {
      if (!this.ids.has(e.ownerId)) return;
      const h = this.H.find((x) => x.id === e.ownerId);
      this.cutsNow.push({ id: e.ownerId, pos: { x: e.pos.x, y: e.pos.y - CHEST, z: e.pos.z }, yaw: h.yaw });
    });
    // (g) his own hits on a hunter: applied or refused as the truce says (huntlive.test.ts's rule)
    for (const h of this.H) {
      const own = h.receiveHit.bind(h);
      h.receiveHit = (hit: B, c: B) => {
        const C = this.ctl();
        if (hit.attackerId !== this.p.id || !this.p.alive() || !C) return own(hit, c);
        const living = h.huntLiving(), untargetable = !!h.view().untargetable, stamped = C.gladeThrown(hit), bySource = C.bySource(hit), sheltered = C.sheltered(this.p, C.now());
        const r = own(hit, c), ok = !!r?.applied;
        this.count(ok ? 'his hits applied' : 'his hits refused');
        if (ok && stamped) this.v(`(g) his hit on #${h.id}, released in sanctuary, was applied`);
        if (ok && !bySource && sheltered) this.v(`(g) his blow on #${h.id} applied while the truce shelters him`);
        if (!ok && living && !untargetable && !stamped && (bySource || !sheltered)) this.v(`(g) his ${hit.kind} on targetable #${h.id} refused`);
        return r;
      };
    }
    // (f) the bodies his own move meets (player.ts `separate`, shared/separation.ts `contacts`: overlapping cylinders, the
    // vanished ignored), read in that very call — which one took his speed or pushed him, and could he hit it then?
    const separate = this.p.separate.bind(this.p);
    this.p.separate = (c: B, body: B, grounded: boolean) => {
      const v0 = { x: body.vel?.x ?? 0, z: body.vel?.z ?? 0 }, p0 = { ...body.pos };
      const met = this.p.motor.dodgeInvulnerable ? [] : this.H.filter((h) => this.meets(h));
      separate(c, body, grounded);
      if (!met.length) return;
      const lost = Math.hypot(v0.x, v0.z) - Math.hypot(body.vel?.x ?? 0, body.vel?.z ?? 0);
      if (lost < 1e-6 && dist(p0, body.pos) < 1e-6) return;
      // (ONE body took it: it is that one, whatever it says of itself. SEVERAL: those that say they have no body for him
      // — `noPlayerContact` — are not blamed for what another did)
      const blamed = met.length > 1 ? met.filter((h) => !h.noPlayerContact) : met;
      for (const h of blamed.length ? blamed : met) this.held(h, Math.max(0, lost));
    };
    // his body AS THE HIT IS JUDGED (a hit's own knock or the reveal's separation moves him inside the same step)
    const keep = this.p.receiveHit.bind(this.p);
    this.p.receiveHit = (hit: B, c: B) => {
      const bounds = structuredClone(this.p.bounds()), mode = this.p.body.mode, pos = { ...this.p.pos }, speed = Math.hypot(this.p.vel.x, this.p.vel.z), grounded = this.p.view().grounded !== false;
      const r = keep(hit, c);
      if (r?.applied && r.damage > 0) this.hitsNow.push({ by: hit.attackerId, bounds, mode, pos, speed, grounded, damage: r.damage });
      return r;
    };
  }

  /** The input the chase camera and the keys give for `s` now (the mouse turns at most 10 rad/s). */
  private input(s: Steer): InputState {
    const p = this.p, cam = this.cam;
    const way = s.to ? { x: s.to.x - p.pos.x, z: s.to.z - p.pos.z } : null;
    const wl = way ? Math.hypot(way.x, way.z) : 0;
    let yaw = cam.yaw, pitch = -0.25;
    if (s.look) {
      const d = { x: s.look.x - cam.target.x, y: s.look.y - cam.target.y, z: s.look.z - cam.target.z };
      yaw = Math.atan2(d.x, d.z);
      pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    } else if (way && wl > 0.2) yaw = Math.atan2(way.x, way.z);
    const turn = 10 * FIXED_DT;
    const clampTo = (x: number, m: number) => Math.max(-m, Math.min(m, x));
    cam.yaw += clampTo(angleDiff(cam.yaw, yaw), turn);
    cam.pitch = Math.max(cam.minPitch, Math.min(cam.maxPitch, cam.pitch + clampTo(pitch - cam.pitch, turn)));
    cam.follow(p.pos, 0, this.w.sim.physics); // (the frame's own eye for this look)
    const down: Action[] = [];
    if (s.sprint) down.push('sprint');
    if (s.sneak) down.push('sneak');
    const i = scriptedInput(down, s.press ?? [], this.prevPressed, cam.yaw);
    this.prevPressed = s.press ?? [];
    if (way && wl > 0.15) {
      const m = s.stick ?? 1, x = (way.x / wl) * m, z = (way.z / wl) * m, sn = Math.sin(cam.yaw), cs = Math.cos(cam.yaw);
      i.move = { x: -x * cs + z * sn, y: x * sn + z * cs };
      if (i.move.y > 0.38) i.down.forward = true;
      if (i.move.y < -0.38) i.down.back = true;
      if (i.move.x > 0.38) i.down.right = true;
      if (i.move.x < -0.38) i.down.left = true;
    }
    i.cameraPitch = cam.pitch;
    i.cameraPos = { ...cam.position };
    i.aimDir = cam.forward();
    return i;
  }

  private meets(h: B): boolean {
    if (!h.alive() || h.noBodyContact) return false;
    const a = this.p.bounds(), b = h.bounds();
    if (b.max.y <= a.min.y || b.min.y >= a.max.y) return false;
    return Math.hypot(this.p.pos.x - h.pos.x, this.p.pos.z - h.pos.z) < (a.max.x - a.min.x + b.max.x - b.min.x) / 2;
  }
  private held(h: B, lost: number): void {
    let q = this.holds.find((x) => x.id === h.id && this.tick - x.last <= 3);
    if (!q) this.holds.push((q = { id: h.id, from: this.tick, last: -1, ticks: 0, immune: 0, row: 0, longest: 0, why: new Set(), lost: 0, at: `(${this.p.pos.x.toFixed(1)}, ${this.p.pos.z.toFixed(1)})` }));
    if (q.last === this.tick) return; // (one count a tick)
    q.last = this.tick;
    q.ticks++;
    q.lost = Math.max(q.lost, lost);
    if (!h.view().untargetable) return void (q.row = 0);
    q.immune++;
    q.longest = Math.max(q.longest, ++q.row);
    q.why.add(`${h.huntUntouchable ? 'the truce / out of its answer range' : h.phaseOut ? 'phasing out' : 'stalking'}, ${h.huntRole()}, seq ${h.seq}, presence ${(h.presence as number).toFixed(1)}`);
  }
  /** Is a hit by hunter `id` on this step its taut chain's (it cut nothing on this step)? */
  private isChainHit(id: number): boolean {
    const c = this.chains.get(id);
    return !!c && c.lit >= 0 && (c.endedAt < 0 || c.endedAt === this.tick) && !this.cutsNow.some((q) => q.id === id);
  }
  /** The chain's own rule on a hit of it: null, or what is wrong with it. */
  private chainFault(x: { by: number; pos: Vec3; speed: number; grounded: boolean; damage: number }): string | null {
    const c = this.chains.get(x.by)!, was = c.hit;
    c.hit = true;
    if (was) return 'a second hit from one chain';
    if (x.damage !== HUNT_SNARE.damage) return `${x.damage} pips, not ${HUNT_SNARE.damage}`;
    if (x.speed <= MOVE.runSpeed) return `at ${x.speed.toFixed(1)} m/s, no sprint`;
    if (!x.grounded) return 'in the air';
    // his feet's path this step comes within the chain's half depth of its line
    let least = Infinity;
    for (let k = 0; k <= 8; k++) {
      const q = { x: this.lastPos.x + ((x.pos.x - this.lastPos.x) * k) / 8, z: this.lastPos.z + ((x.pos.z - this.lastPos.z) * k) / 8 };
      const ex = c.b.x - c.a.x, ez = c.b.z - c.a.z, t = Math.max(0, Math.min(1, ((q.x - c.a.x) * ex + (q.z - c.a.z) * ez) / (ex * ex + ez * ez || 1)));
      least = Math.min(least, Math.hypot(c.a.x + ex * t - q.x, c.a.z + ez * t - q.z));
    }
    return least > c.half + 0.05 ? `${least.toFixed(2)} m from its line` : null;
  }

  /** What stands in his way toward `to` within 1.3 m (null: nothing real). */
  private inTheWay(to: { x: number; z: number }): string | null {
    const p = this.p, ph = this.w.sim.physics;
    const l = dist(to, p.pos) || 1, ux = (to.x - p.pos.x) / l, uz = (to.z - p.pos.z) / l;
    const near: string[] = [];
    for (const s of this.w.sim.level.solids as B[]) {
      const b = s.box;
      const x = p.pos.x + ux * 0.5, z = p.pos.z + uz * 0.5;
      if (b.min.x > x + 0.6 || b.max.x < x - 0.6 || b.min.z > z + 0.6 || b.max.z < z - 0.6 || b.max.y < p.pos.y + 0.35 || b.min.y > p.pos.y + 1.8) continue;
      near.push(`solid ${s.id} ${s.material ?? s.kind}/${s.tag ?? '-'}`);
    }
    if (near.length) return near.join(', ');
    for (const d of [0.3, 0.6, 0.9, 1.2]) {
      const x = p.pos.x + ux * d, z = p.pos.z + uz * d;
      if (ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG - 2) return `terrain ${ph.terrain.slopeDeg(x, z).toFixed(0)}°`;
    }
    const n = this.w.sim.actors.find((a: B) => a !== p && a.alive() && dist(a.pos, p.pos) < 1.3);
    return n ? `body #${n.id}` : null;
  }

  step(s: Steer): void {
    const p = this.p;
    const inp = this.input(s);
    this.restoredNow = 0;
    this.closedNow = this.respawnNow = false;
    this.damageNow = 0;
    this.cutsNow.length = this.hitsNow.length = 0;
    this.lastPos = { ...p.pos };
    this.w.step(inp);
    if (this.snapDue) (this.cam.snap(p.pos, this.cam.yaw), (this.snapDue = false));
    else this.cam.follow(p.pos, FIXED_DT, this.w.sim.physics);
    const C = this.ctl();
    // ---- where he and the camera are
    const cd = Math.hypot(this.cam.position.x - p.pos.x, this.cam.position.y - p.pos.y, this.cam.position.z - p.pos.z);
    this.camMax = Math.max(this.camMax, cd);
    if (cd > CAM_MAX) this.v(`(camera) ${cd.toFixed(1)} m from him`);
    if (![p.pos.x, p.pos.y, p.pos.z].every(Number.isFinite)) this.v(`(player) a position that is no number`);
    if (inHunt(p.pos)) this.inside++;
    if (C?.inGlade(p)) this.inGlade++;
    // ---- down from a chain's trip, and getting up
    const hurt = p.body.mode === 'hurt';
    const chainHit = this.hitsNow.find((x) => this.isChainHit(x.by));
    if (chainHit) (this.tripped = true), this.count('trips');
    if (!hurt && this.tripped) (this.tripped = false), (this.upAt = this.tick);
    // ---- (b) strikeAim published exactly while a strike is open; first published when; (a) never first on a sheltered man
    for (const h of this.H) {
      // (huntlive.test.ts's rule: an executed cut keeps its pose through its step; a leap committed to no cut — `noLand` at
      // its launch, or its landing taken — is no warning. One that cut after all would fail the cut's own checks below)
      const open = this.cutsNow.some((c) => c.id === h.id) || (!h.dead && ((h.seq === 'tell' && !h.returnPlain && !h.snare) || (h.seq === 'leap' && !h.noLand && !h.landBlocked)));
      const pub = !!h.view().strikeAim, was = !!this.pub.get(h.id);
      if (pub !== open) this.v(`(b) #${h.id} strikeAim ${pub ? 'published' : 'absent'} but its strike is ${open ? 'open' : 'not open'} (seq ${h.seq})`);
      if (pub && !was) {
        this.aimAt.set(h.id, this.tick);
        if (C && p.alive() && C.sheltered(p, C.clock)) this.v(`(a) #${h.id}'s strikeAim first published while he is sheltered`);
      }
      this.pub.set(h.id, pub);
    }
    for (const cut of this.cutsNow) {
      this.cuts++;
      const h = this.H.find((x) => x.id === cut.id), sa = h.view().strikeAim, f0 = this.aimAt.get(cut.id), t0 = this.tellAt.get(cut.id);
      if (!sa) this.v(`(b) #${cut.id} cut with no strikeAim on its step (seq ${h.seq}, role ${h.huntRole()})`);
      else if (dist(sa.pos, cut.pos) > 1e-9 || Math.abs(sa.pos.y - cut.pos.y) > 1e-9 || Math.abs(sa.yaw - cut.yaw) > 1e-12) this.v(`(b) #${cut.id}'s strikeAim is ${dist(sa.pos, cut.pos).toFixed(3)} m / ${(sa.yaw - cut.yaw).toFixed(4)} rad off its cut`);
      if (f0 === undefined || t0 === undefined) this.v(`(b) #${cut.id} cut with no warning before it`);
      else {
        const lead = this.tick - Math.max(f0, t0);
        this.minLead = Math.min(this.minLead, lead);
        if (lead < WARN) this.v(`(b) #${cut.id}'s cut warned only ${lead} ticks ahead`);
      }
      if (this.tripped || this.tick - this.upAt < GETUP) this.count('cuts while down or just up (landed ones are faults)');
    }
    for (const x of this.hitsNow) {
      if (!this.ids.has(x.by)) {
        this.count(x.by === ARCHER.id ? `archer hits (he ${inHunt(p.pos) ? 'inside' : 'outside'} the hunt)` : 'hits by others');
        const t0 = this.tellAt.get(x.by);
        if (t0 === undefined || this.tick - t0 > 300) this.v(`(b) hit by #${x.by}, no hunter, with no warning in the 5 s before`);
        continue;
      }
      this.hits++;
      if (x.mode === 'hurt') this.v(`(b) hit by #${x.by} while he is down`);
      if (this.isChainHit(x.by)) {
        const bad = this.chainFault(x);
        if (bad) this.v(`(b) tripped by #${x.by}'s chain: ${bad}`);
        continue;
      }
      if (this.tick - this.upAt < GETUP) this.v(`(b) hit by #${x.by} ${this.tick - this.upAt} ticks after he got up from a trip`);
      const h = this.H.find((q) => q.id === x.by), sa = h.view().strikeAim;
      if (!this.cutsNow.some((c) => c.id === x.by)) this.v(`(b) hit by #${x.by} with no cut of its on this step`);
      if (!sa) continue; // (said above)
      const c = { x: sa.pos.x, y: sa.pos.y + CHEST, z: sa.pos.z };
      const wedge = { ...facingWedge(c, sa.yaw, PHANTOM.strikeRadius, PHANTOM.strikeArcDeg, 0), yMin: c.y - PHANTOM.strikeHalfHeight, yMax: c.y + PHANTOM.strikeHalfHeight };
      if (!boxInWedge(x.bounds, wedge)) this.v(`(b) hit by #${x.by} outside its published wedge`);
    }
    if (this.damageNow > 0 && !this.hitsNow.length) this.count('damage with no hit (hazards)', this.damageNow);
    // ---- (e) a stall: free to move (no swing, cast, roll, hitstun or climb of his own) he pushes one way for half a second
    // and covers under a quarter of the ground his pace gives (the ground COVERED: a man who turns round has not been stopped)
    const free = !!s.to && dist(s.to, p.pos) > 1 && p.alive() && !s.press?.length && FREE_ANIMS.has(p.view().anim) && (p.body.mode === 'ground' || p.body.mode === 'air');
    // (what he asks for, tick by tick: he may change from a stroll to a run inside the half second)
    const pace = s.sneak ? MOVE.sneakSpeed : (s.stick ?? 1) < 0.5 ? MOVE.walkSpeed * s.stick! : MOVE.runSpeed;
    if (this.stallFrom) (this.stallFrom.want += pace * FIXED_DT), (this.stallFrom.path += dist(this.stallFrom.at, p.pos)), (this.stallFrom.at = { x: p.pos.x, z: p.pos.z });
    if (free && this.stallFrom && !this.stallFrom.why && Math.hypot(p.vel.x, p.vel.z) < 1) this.stallFrom.why = this.inTheWay(s.to!); // (what is there while he stands still: it may leave before the half second is out)
    if (!free) this.stallFrom = null;
    else if (!this.stallFrom) this.stallFrom = { x: p.pos.x, z: p.pos.z, tick: this.tick, path: 0, want: 0, at: { x: p.pos.x, z: p.pos.z }, why: null };
    else if (this.tick - this.stallFrom.tick >= 30) {
      if (this.stallFrom.path < 0.25 * this.stallFrom.want) {
        const why = this.stallFrom.why ?? this.inTheWay(s.to!);
        this.stalls.push(`tick ${this.tick} (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}): ${why ?? 'NOTHING'}`);
        if (!why || /bamboo|cane/i.test(why)) this.v(`(e) stopped for 0.5 s by ${why ?? 'nothing the level holds'} (${p.body.mode} / ${p.view().anim})`);
      }
      this.stallFrom = null;
    }
    if (C) {
      // ---- (c) 'restored' exactly on the tick the truce is first clear again
      const broken = C.truceBroken(C.clock);
      if (this.restoredNow > 1) this.v(`(c) ${this.restoredNow} 'restored' in one tick`);
      if (this.restoredNow && !(this.prevBroken && (!broken || C.pendingBroken?.length))) this.v(`(c) 'restored' not on a broken → clear tick`);
      if (!this.restoredNow && this.prevBroken && !broken && !this.closedNow) this.v(`(c) the truce came back with no 'restored'`);
      // ---- (d) the owed strike
      const owed = C.owed, was = this.prevOwed;
      if (was && owed !== was && !this.closedNow && !this.respawnNow) {
        const by = was.by, awake = this.H.filter((h) => h.huntLiving() && h.huntRole() !== 'asleep');
        const who = `#${by.id} ${by.huntLiving() ? by.huntRole() : 'dead'}; awake ${awake.map((h) => `#${h.id}`).join(' ') || 'none'}`;
        if (owed && owed.by !== by) this.count('debts passed on');
        else if (owed) {
          // the same hunter owes again: its last one resolved and a new wake made this one, or its strike was cancelled and
          // the hand-off (the awake hunter nearest him) came back to it — still owed, not dropped
          const end = by.huntStrikeEnd?.() ?? 'unknown';
          this.count(was.told && (end === 'cut' || end === 'his') ? 'debts discharged' : 'debts kept by the same hunter');
        }
        else if (was.told) {
          const end = by.huntStrikeEnd?.() ?? 'unknown';
          if (end === 'cut' || end === 'his') this.count('debts discharged');
          else if (awake.length) this.v(`(d) an owed strike under way was dropped (ended '${end}'; ${who})`);
          else this.count('debts dropped (none awake)');
        } else if (awake.length) this.v(`(d) an owed strike not yet begun was dropped (${who})`);
        else this.count('debts dropped (none awake)');
      }
      if (owed && owed !== was) this.count('debts');
      this.prevOwed = owed;
      this.prevBroken = broken;
    }
    if (this.tick % 60 === 0) this.trace.push(`${p.pos.x},${p.pos.y},${p.pos.z}|${traceOf(this.H)}`);
    this.tick++;
  }

  /** Let the last broken interval run out (standing still); one that never closes is a violation. */
  finish(): this {
    for (let k = 0; k < Math.round(12 / FIXED_DT) && this.open && this.p.alive(); k++) this.step({});
    if (this.open && this.p.alive()) this.v(`(c) a 'broken' interval never closed`);
    for (const q of this.holds) {
      this.count('ticks held by hunters', q.ticks);
      if (!q.immune) continue;
      this.count('holds by an untargetable hunter');
      if (!this.control) longestTail = Math.max(longestTail, q.longest);
      this.violations.push(`${this.label} tick ${q.from}–${q.last}: (f) #${q.id} held him ${q.ticks} ticks, ${q.immune} of them (${q.longest} in a row) while he could not hit it (${[...q.why].slice(0, 3).join('; ')}); it took up to ${q.lost.toFixed(1)} m/s · he ${q.at}`);
    }
    if (this.control) return this; // (a control run's faults are its purpose: not counted)
    all.push(...this.violations);
    total.runs++;
    total.ticks += this.tick;
    total.cuts += this.cuts;
    total.hits += this.hits;
    total.minLead = Math.min(total.minLead, this.minLead);
    for (const [k, n] of Object.entries(this.counts)) total.counts[k] = (total.counts[k] ?? 0) + n;
    return this;
  }
  line(): string {
    const by = new Map<string, number>();
    for (const s of this.stalls) by.set(s.split(': ')[1], (by.get(s.split(': ')[1]) ?? 0) + 1);
    return `[forest] ${this.label}: ${this.tick} ticks (${this.inside} in the hunt, ${this.inGlade} in the glade), ends at (${this.p.pos.x.toFixed(1)}, ${this.p.pos.z.toFixed(1)}) · cuts ${this.cuts}, hits on him ${this.hits}, least warning ${this.minLead} ticks · hunters killed ${this.H.filter((h) => !h.huntLiving()).length}/${this.H.length} · camera ≤ ${this.camMax.toFixed(1)} m · ${JSON.stringify(this.counts)} · stalls ${JSON.stringify([...by])} · longest holds ${[...this.holds].sort((x, y) => y.ticks - x.ticks).slice(0, 4).map((q) => `#${q.id} ticks ${q.from}–${q.last} (${q.ticks}, ${q.immune} untargetable)`).join(', ') || 'none'} · VIOLATIONS ${this.violations.length}${this.violations.length ? '\n    ' + this.violations.slice(0, ENV.HF_LOG ? 1e9 : 12).join('\n    ') : ''}`;
  }
}
const all: string[] = [];
/** (f) the longest untargetable hold seen, ticks in a row */
let longestTail = 0;
const total = { runs: 0, ticks: 0, cuts: 0, hits: 0, minLead: Infinity, counts: {} as Record<string, number> };

/** Follow a polyline: the next point not yet reached. */
function follower(pts: { x: number; z: number }[], from = 0) {
  let k = from;
  return (p: Vec3, near = 1.6) => {
    while (k < pts.length && dist(pts[k], p) < near) k++;
    return k < pts.length ? pts[k] : null;
  };
}
const nearestLit = (p: { x: number; z: number }) => LIT.reduce((b, q, i) => (dist(q, p) < dist(LIT[b], p) ? i : b), 0);

/** THE FUZZ: real keys, a segment at a time. Odd seeds start at the forest's south entry, even seeds on the lit trail 25 m
 *  short of the glade (from the entry it is ≈ 180 m of trail: most of a run). */
function fuzz(seed: number, activation: boolean): Watched {
  const rng = new Rng(seed * 7919 + 29);
  const entry = seed % 2 === 1;
  const st = entry ? { x: S0.x, z: S0.z } : MAP.gladeApproach.at;
  const r = new Watched(`seed ${seed}${activation ? '' : ' (activation off)'}`, st, entry ? 0 : MAP.gladeApproach.yaw, { activation, hp: seed % 4 === 3 ? 6 : 400 });
  const p = r.p;
  let end = 0, mode = 'trail', goal: { x: number; z: number } | null = null, pace: Steer = {}, act: Action | null = null, actAt = 0;
  let lit = follower(LIT, nearestLit(st));
  const rnd = () => rng.next();
  const pick = () => {
    end = r.tick + Math.round((0.4 + rnd() * 2.2) / FIXED_DT);
    const q = rnd();
    pace = q < 0.15 ? { stick: 0.4 } : q < 0.5 ? {} : q < 0.92 ? { sprint: true } : { sneak: true };
    act = null;
    const m = rnd(), g = GLADE.pos, nearGlade = dist(p.pos, g) < 35;
    if (rnd() < 0.14) {
      // PROVOKE a sleeper from range: sneaking to within 10 m of the nearest, then throws and Ink Fire at it (each wake owes a strike)
      mode = 'provoke';
      end = r.tick + 420;
      pace = {};
    } else if (m < 0.22) ((mode = 'trail'), (lit = follower(LIT, nearestLit(p.pos))), (end += 60));
    else if (m < 0.4) {
      const a = rnd() * Math.PI * 2, d = 10 + rnd() * 25; // off the trails, through the bamboo
      mode = 'move';
      goal = { x: p.pos.x + Math.sin(a) * d, z: p.pos.z + Math.cos(a) * d };
    } else if (m < 0.52 && nearGlade) ((mode = 'move'), (goal = { x: g.x + (rnd() - 0.5) * 6, z: g.z + (rnd() - 0.5) * 6 }));
    else if (m < 0.62 && nearGlade) {
      const a = rnd() * Math.PI * 2, d = GLADE.radius + 0.5 + rnd() * 6; // out over its edge
      mode = 'move';
      goal = { x: g.x + Math.sin(a) * d, z: g.z + Math.cos(a) * d };
    } else if (m < 0.72) {
      const n = r.nearest();
      mode = 'move';
      goal = n ? { x: n.pos.x, z: n.pos.z } : { x: g.x, z: g.z };
    } else if (m < 0.94) {
      const a = rnd();
      act = a < 0.35 ? 'attack' : a < 0.55 ? 'throw' : a < 0.75 ? 'ability2' : a < 0.88 ? 'dodge' : a < 0.93 ? 'jump' : a < 0.97 ? 'ability3' : 'ability1';
      mode = 'act';
      end = r.tick + 30 + Math.floor(rnd() * 30);
      actAt = r.tick + 12;
    } else mode = 'wait';
  };
  while (r.tick < TICKS) {
    if (r.tick >= end) pick();
    // (kept in the forest: out of its bounds he comes back to the lit trail)
    if (!inHunt(p.pos) && mode !== 'back') ((mode = 'back'), (goal = LIT[nearestLit(p.pos)]), (end = r.tick + 90), (pace = {}));
    const s: Steer = { ...pace };
    if (mode === 'trail') s.to = lit(p.pos);
    else if (mode === 'move' || mode === 'back') s.to = goal;
    else if (mode === 'provoke') {
      const n = r.H.filter((h) => h.huntLiving() && h.huntRole() === 'asleep').sort((a, b) => dist(a.pos, p.pos) - dist(b.pos, p.pos))[0];
      if (!n) end = r.tick;
      else if (dist(n.pos, p.pos) > 10) (s.to = { x: n.pos.x, z: n.pos.z }), (s.sneak = dist(n.pos, p.pos) < 19); // (quietly: a run is heard at 14 m, a walk at 12)
      else {
        s.look = { x: n.pos.x, y: n.pos.y + 1, z: n.pos.z };
        if (r.tick % 45 === 20) s.press = [rnd() < 0.6 ? 'throw' : 'ability2'];
      }
    } else if (mode === 'act') {
      const n = r.nearest(true) ?? r.nearest();
      if (n) s.look = { x: n.pos.x, y: n.pos.y + (act === 'ability2' && rnd() < 0.5 ? 0.1 : 1), z: n.pos.z };
      if (r.tick === actAt) s.press = [act!];
    }
    if (s.to && !s.press) {
      const q = rnd(); // (on the move: a jump, a roll, a swing, a throw now and then)
      if (q < 0.006) s.press = ['jump'];
      else if (q < 0.012) s.press = ['dodge'];
      else if (q < 0.015) s.press = ['attack'];
      else if (q < 0.017) s.press = ['throw'];
    }
    r.step(s);
  }
  return r.finish();
}

afterAll(() => {
  HUNT_SNARE.on = SNARE_ON;
  console.log(`[forest TOTAL] ${total.runs} runs, ${total.ticks} ticks, ${total.cuts} cuts, ${total.hits} hits on him, least warning ${total.minLead} ticks · longest untargetable hold ${longestTail} ticks (0 is the rule) · ${JSON.stringify(total.counts)} · violations ${all.length} ${JSON.stringify(Object.fromEntries('abcdefg'.split('').map((k) => [k, all.filter((s) => s.includes(`(${k})`)).length])))}`);
});

describe("THE FOREST LIVE DRIVER: the real player on the real hunters' forest", () => {
  it('the ground: the south entry stands inside the hunt, every hunter is here, and nothing in its bounds is bamboo a body can touch', () => {
    const g = GROUND.groundHeight(S0.x, S0.z);
    expect(inHunt(S0)).toBe(true);
    expect(g.y).toBeGreaterThan(MAP.entryAbove);
    expect(GROUND.terrain.slopeDeg(S0.x, S0.z)).toBeLessThan(MAX_WALK_SLOPE_DEG);
    expect(HUNTERS.length).toBe(MAP.hunterCount);
    const touch = L.solids.filter((s) => inHunt({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 }) && (/bamboo|cane/i.test(`${s.tag}`) || s.material === 'bamboo'));
    expect(touch.map((s) => s.id)).toEqual([]);
  });

  it('THE CONTROL: a bamboo wall across his way IS seen by check (e)', () => {
    const y = GROUND.groundHeight(S0.x, S0.z).y;
    const wall = { id: 990_001, box: box3(S0.x - 6, y - 8, S0.z + 5, S0.x + 6, y + 1.2, S0.z + 5.6), material: 'bamboo', tag: 'bamboo-control' };
    const ceiling = { id: 990_002, box: box3(S0.x - 6, y + 1.2, S0.z + 3, S0.x + 6, y + 12, S0.z + 5.6), material: 'bamboo', tag: 'bamboo-control' };
    const r = new Watched('control', S0, 0, { level: { ...FOREST, solids: [...L.solids, wall, ceiling] as Level['solids'] }, control: true });
    while (r.tick < 240) r.step({ to: { x: S0.x, z: S0.z + 30 } });
    console.log(r.line().replace('VIOLATIONS', 'seen (as it must be)'));
    expect(r.violations.filter((q) => q.includes('(e)')).length).toBeGreaterThan(0);
  }, 120_000);

  for (const immune of [false, true])
    it(`THE CONTROL: a hunter standing in his way ${immune ? 'that he could not hit IS a fault of check (f)' : 'that he can hit blocks him, and check (f) sees it without a fault'}`, () => {
      const one = HUNTERS.find((e) => HUNTERS.every((q) => q === e || dist(q.pos, e.pos) > 8) && GROUND.terrain.slopeDeg(e.pos.x, e.pos.z) < 15 && dist(e.pos, GLADE.pos) > 20)!;
      const r = new Watched(`control, ${immune ? 'untargetable' : 'targetable'}`, { x: one.pos.x, z: one.pos.z - 1.3 }, 0, { skip: new Set(HUNTERS.filter((e) => e !== one).map((e) => e.id)), control: true });
      const h = r.H[0], view = h.view.bind(h);
      if (immune) h.view = () => ({ ...view(), untargetable: true });
      while (r.tick < 20) r.step({ to: { x: one.pos.x, z: one.pos.z + 10 } });
      r.finish();
      console.log(r.line().replace('VIOLATIONS', immune ? 'seen (as it must be)' : 'VIOLATIONS'));
      expect(r.holds.reduce((q, x) => q + x.ticks, 0)).toBeGreaterThan(0);
      expect(r.violations.filter((q) => q.includes('(f)')).length > 0).toBe(immune);
    }, 120_000);

  for (let seed = 1; seed <= SEEDS; seed++)
    it(`FUZZ seed ${seed} × ${TICKS} ticks: checks (a)–(g) on every tick`, () => {
      const rs = ACTS(seed).map((a) => fuzz(seed, a));
      for (const r of rs) console.log(r.line());
      if (rs.length > 1) expect(rs[1].trace, 'activation on and off differ').toEqual(rs[0].trace);
      for (const r of rs) expect(r.violations).toEqual([]);
    }, 1_800_000);

  // (the walk is 200 s of play: the long form, or HF_WALK=1)
  for (const [how, stick, limit] of [
    ...(FULL || ENV.HF_WALK ? ([['walks', 0.49, Math.round((LIT_LENGTH / (MOVE.walkSpeed * 0.49) / FIXED_DT) * 1.3)]] as const) : []),
    ['runs', 1, 7_200],
  ] as const)
    it(`PLAIN: he ${how} the lit trail from the entry to the exit`, () => {
      const r = new Watched(`lit trail, he ${how}`, S0, 0);
      const next = follower(LIT);
      let to: { x: number; z: number } | null = null;
      while (r.tick < limit && (to = next(r.p.pos))) r.step({ to, stick });
      r.finish();
      console.log(r.line());
      expect(to, `he never reached the exit: (${r.p.pos.x.toFixed(1)}, ${r.p.pos.z.toFixed(1)})`).toBeNull();
      expect(r.violations).toEqual([]);
    }, 600_000);

  // straight lines through the canes, trails only crossed: the sprint the chain is there to punish
  for (const { name, from, to } of MAP.sprints.filter((q) => FULL || !q.long))
    it(`PLAIN: he sprints straight through the bamboo, ${name}`, () => {
      const r = new Watched(`straight sprint, ${name}`, from, Math.atan2(to.x - from.x, to.z - from.z));
      const speeds: number[] = [];
      let there = false;
      while (r.tick < 3600 && !(there = dist(to, r.p.pos) < 2)) {
        r.step({ to: { x: to.x, z: to.z }, sprint: true });
        if (r.p.body.mode === 'ground') speeds.push(Math.hypot(r.p.vel.x, r.p.vel.z));
      }
      r.finish();
      speeds.sort((q, w) => q - w);
      console.log(r.line());
      console.log(`[forest] straight sprint, ${name}: ${(dist(from, to) / (r.tick * FIXED_DT)).toFixed(1)} m/s over all, on the ground median ${speeds[speeds.length >> 1]?.toFixed(1)}, 10th percentile ${speeds[Math.floor(speeds.length * 0.1)]?.toFixed(1)} · stops: ${r.stalls.join(' | ') || 'none'}`);
      expect(there, `he never arrived: (${r.p.pos.x.toFixed(1)}, ${r.p.pos.z.toFixed(1)}); stops ${r.stalls.join(' | ')}`).toBe(true);
      expect(r.violations).toEqual([]);
    }, 600_000);

  it(`PLAIN: ${LANES} random straight sprints from the forest's south to its north (the chain's ground): every check`, () => {
    const { south, north } = MAP;
    const rng = new Rng(4242), bad: string[] = [], sum = { arrived: 0, strung: 0, taut: 0, off: 0, trips: 0, cuts: 0, hits: 0 };
    for (let k = 0; k < LANES; k++) {
      const from = south[Math.floor(rng.next() * south.length)], to = north[Math.floor(rng.next() * north.length)];
      const r = new Watched(`lane ${k + 1} ${from.id} → ${to.id}`, from, Math.atan2(to.x - from.x, to.z - from.z));
      while (r.tick < 1200 && dist(to, r.p.pos) >= 2) r.step({ to: { x: to.x, z: to.z }, sprint: true });
      if (dist(to, r.p.pos) < 2) sum.arrived++;
      r.finish();
      sum.strung += r.counts['chains strung'] ?? 0;
      sum.taut += r.counts['chains taut'] ?? 0;
      sum.off += r.counts['chains called off'] ?? 0;
      sum.trips += r.counts.trips ?? 0;
      sum.cuts += r.cuts;
      sum.hits += r.hits;
      if (r.violations.length) (console.log(r.line()), bad.push(...r.violations));
    }
    console.log(`[forest] ${LANES} random sprints: ${JSON.stringify(sum)} · VIOLATIONS ${bad.length}`);
    expect(bad).toEqual([]);
  }, 1_800_000);

  it("PLAIN: he comes out by the north-east exit and runs up to the archer beyond it", () => {
    const r = new Watched('the exit and its archer', MAP.archerWay.from, 0);
    const way = follower(MAP.archerWay.pts);
    let to: { x: number; z: number } | null;
    while (r.tick < 1500 && (to = way(r.p.pos, 2))) r.step({ to });
    for (let k = 0; k < 300; k++) r.step({});
    r.finish();
    console.log(r.line());
    expect(r.violations).toEqual([]);
  }, 600_000);

  it('PLAIN: he runs into the glade with the hunt awake and rests there 20 s: once the truce shelters him nothing opens and nothing lands', () => {
    const r = new Watched('rest in the glade', MAP.gladeApproach.at, MAP.gladeApproach.yaw);
    // (wakes them first: a sprint through the canes beside the trail, then the glade)
    const way = follower(MAP.wakeWay);
    let to: { x: number; z: number } | null;
    while (r.tick < 1200 && (to = way(r.p.pos, 1.2))) r.step({ to, sprint: true });
    const woken = r.H.filter((h) => h.huntRole() !== 'asleep').length;
    for (let k = 0; k < 120; k++) r.step({}); // (a cut warned before he came in may still land)
    const hits = r.hits, tells = r.counts.tells ?? 0;
    for (let k = 0; k < 1200; k++) r.step({});
    r.finish();
    console.log(r.line());
    console.log(`[forest] rest in the glade: ${woken} awake as he came in; in 20 s of rest: ${(r.counts.tells ?? 0) - tells} warnings, ${r.hits - hits} hits`);
    expect(r.ctl().inGlade(r.p)).toBe(true);
    expect(woken).toBeGreaterThan(0);
    expect((r.counts.tells ?? 0) - tells).toBe(0);
    expect(r.hits - hits).toBe(0);
    expect(r.violations).toEqual([]);
  }, 600_000);

  it('PLAIN: he fights back for 40 s', () => {
    const r = new Watched('fighting back', S0, 0);
    const lit = follower(LIT);
    const rng = new Rng(77);
    let dodgeAt = -1, atk = -99, side = 1;
    r.w.sim.events.on('enemyTelegraph', (e: B) => {
      if (rng.next() < 0.8) dodgeAt = r.tick + Math.max(15, Math.round((e.duration - 0.1) / FIXED_DT));
    });
    while (r.tick < 2400) {
      const n = r.nearest(true), d = n ? dist(n.pos, r.p.pos) : Infinity;
      const s: Steer = {};
      if (n && d < 14) s.look = { x: n.pos.x, y: n.pos.y + 1, z: n.pos.z };
      if (r.tick === dodgeAt && n) {
        side = -side;
        const a = Math.atan2(n.pos.x - r.p.pos.x, n.pos.z - r.p.pos.z) + (side * Math.PI) / 2;
        s.to = { x: r.p.pos.x + Math.sin(a) * 5, z: r.p.pos.z + Math.cos(a) * 5 };
        s.press = ['dodge'];
      } else if (n && d < 2.2) {
        if (r.tick - atk > 16) ((s.press = ['attack']), (atk = r.tick));
      } else if (n && d < 14) s.to = { x: n.pos.x, z: n.pos.z };
      else s.to = lit(r.p.pos);
      r.step(s);
    }
    r.finish();
    console.log(r.line());
    expect(r.H.filter((h) => !h.huntLiving()).length).toBeGreaterThan(0);
    expect(r.violations).toEqual([]);
  }, 600_000);

  it('PLAIN: hit and run at the glade for 45 s: he wakes sleepers from range (each owes him a strike), shelters, comes out again', () => {
    const r = new Watched('hit and run', MAP.gladeApproach.at, MAP.gladeApproach.yaw);
    let state: 'out' | 'in' = 'out', since = 0, applied = 0, stops = 0;
    const skip = new Set<number>();
    while (r.tick < 2700) {
      const p = r.p.pos, n = r.H.filter((h) => h.huntLiving() && h.huntRole() === 'asleep' && !skip.has(h.id)).sort((a, b) => dist(a.pos, GLADE.pos) + dist(a.pos, p) - dist(b.pos, GLADE.pos) - dist(b.pos, p))[0];
      if (r.stalls.length > stops && n) skip.add(n.id); // (a wall between them: another)
      stops = r.stalls.length;
      const now = r.counts['his hits applied'] ?? 0;
      if (state === 'out' && (now > applied || r.tick - since > 900 || !n)) ((state = 'in'), (since = r.tick), (applied = now));
      else if (state === 'in' && r.inGladeNow() && r.tick - since > 420) ((state = 'out'), (since = r.tick), (applied = now));
      if (state === 'in') r.step({ to: GLADE.pos, sprint: true });
      else if (dist(n.pos, p) > 10 || r.inGladeNow()) r.step({ to: { x: n.pos.x, z: n.pos.z }, sneak: dist(n.pos, p) < 19 });
      else r.step({ look: { x: n.pos.x, y: n.pos.y + 1, z: n.pos.z }, press: r.tick % 40 === 20 ? [r.tick % 80 === 20 ? 'throw' : 'ability2'] : [] });
    }
    r.finish();
    console.log(r.line());
    expect(r.counts.debts ?? 0).toBeGreaterThan(0);
    expect(r.violations).toEqual([]);
  }, 600_000);

  // (c) BY NAME: the last sleepers of the whole forest die in their sleep to Ink Fire; the broken interval still closes
  const near = [...HUNTERS].sort((a, b) => dist(a.pos, GLADE.pos) - dist(b.pos, GLADE.pos));
  const nest = HUNTERS.filter((e) => HUNTERS.filter((q) => q.groupId === e.groupId).length === MAP.nestSize);
  for (const [name, last] of [
    ['the last lone sleeper by the glade', near.slice(0, 1)],
    ['the last nest of three', nest],
  ] as const)
    it(`THE LAST SLEEPERS DIE (${name}): the broken truce closes with 'restored', once, on the tick it clears`, () => {
      const c = { x: last.reduce((s, e) => s + e.pos.x, 0) / last.length, z: last.reduce((s, e) => s + e.pos.z, 0) / last.length };
      // (he stands 6 m from them on standable ground outside the glade, facing them)
      const spot = Array.from({ length: 24 }, (_, k) => ({ x: c.x + Math.sin((k * Math.PI) / 12) * 6, z: c.z + Math.cos((k * Math.PI) / 12) * 6 })).find((q) => inHunt(q) && dist(q, GLADE.pos) > GLADE.radius + 1.5)!;
      const skip = new Set(HUNTERS.filter((e) => !last.includes(e)).map((e) => e.id));
      const r = new Watched(name, spot, Math.atan2(c.x - spot.x, c.z - spot.z), { skip });
      expect(r.H.length).toBe(last.length);
      for (const h of r.H) h.health.hp = 1;
      let dead = -1;
      while (r.tick < 1500 && (dead < 0 || r.tick < dead + 420)) {
        const n = r.nearest();
        r.step(n ? { look: { x: n.pos.x, y: n.pos.y + 0.6, z: n.pos.z }, press: r.tick % 40 === 30 ? [r.tick % 80 === 30 ? 'ability2' : 'throw'] : [] } : { to: GLADE.pos });
        if (dead < 0 && r.H.every((h) => !h.huntLiving())) dead = r.tick;
      }
      r.finish();
      console.log(r.line());
      console.log(`[forest] ${name}: all dead at tick ${dead}`);
      expect(dead).toBeGreaterThan(0);
      expect(r.counts.broken ?? 0).toBeGreaterThan(0);
      expect((r.counts.restored ?? 0) + (r.counts['closed by ended'] ?? 0)).toBeGreaterThan(0);
      expect(r.violations).toEqual([]);
    }, 600_000);
});
