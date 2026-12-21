// THE HUNT's test fixture (imported by *.test.ts only): a flat field with an 18.5 m hex scatter of lone hunters, one
// nest of three and one pair, a trail with a clearing, a glade on the trail — and a PUPPET player whose pose each step
// a plan sets exactly (the clause rows), beside the real player (the bench rows).
import type { Actor, Awareness, CharacterView, EnemySpawn, HitInfo, HitResult, Hunt, InputState, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import { byClass, type ShurikenFactory } from '../shared/enemy';
import type { StealthProfile } from '../shared/perception';
import { stubShuriken } from '../shared/testing/stubs';
import { existingHuntController, isHunter } from './huntController';
import { createPhantom } from './index';
import type { PhantomActor } from './phantom';

export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const HUNT_ID = 1;
export const ENTRY = at(0, 0, -100);
export const CLEARING = { pos: at(0, 0, 0), radius: 4.5 };
export const GLADE = { pos: at(0, 0, 45), radius: 8 };
export const BOUNDS = [
  { x: -90, z: -90 },
  { x: 90, z: -90 },
  { x: 90, z: 90 },
  { x: -90, z: 90 },
];
export const NEST = [at(-30, 0, 20), at(-28, 0, 20), at(-29, 0, 21.7)];
export const PAIR = [at(30, 0, -30), at(32, 0, -30)];

export interface FieldOpts {
  /** the hex scatter's spacing (m); 0 = no scatter */
  spacing?: number;
  /** extra hunters (lone, their own groups), placed exactly */
  lone?: Vec3[];
  nest?: boolean;
  pair?: boolean;
  glade?: boolean;
  /** every hunter's post yaw (default: facing the entry) */
  yaw?: number;
  /** the ground's height (default flat 0) */
  ground?: (x: number, z: number) => number;
}

/** The field: terrain on x / z −110…110; the hunt's bounds ±90; the trail straight up x = 0 from the entry (z −100) to
 *  z 100 through the clearing (0, 0) and the glade (0, 45). */
export function huntField(o: FieldOpts = {}): { level: Level; hunt: Hunt; spawns: EnemySpawn[] } {
  const spacing = o.spacing ?? 18.5;
  const posts: { p: Vec3; g: number }[] = [];
  let gid = 400;
  if (spacing > 0) {
    const rowH = (spacing * Math.sqrt(3)) / 2;
    for (let row = 0; ; row++) {
      const z = -72 + row * rowH;
      if (z > 82) break;
      for (let x = -71 + (row % 2 ? spacing / 2 : 0); x <= 74; x += spacing) {
        if (Math.abs(x) < 6) continue; // off the trail's line (in the canes)
        if (Math.hypot(x - GLADE.pos.x, z - GLADE.pos.z) < GLADE.radius + 3) continue;
        if ([...NEST, ...PAIR].some((q) => Math.hypot(q.x - x, q.z - z) < 7)) continue;
        posts.push({ p: at(x, 0, z), g: gid++ });
      }
    }
  }
  for (const q of o.lone ?? []) posts.push({ p: q, g: gid++ });
  const faceEntry = (p: Vec3) => o.yaw ?? Math.atan2(ENTRY.x - p.x, ENTRY.z - p.z);
  let id = 2400;
  const hunter = (p: Vec3, g: number): EnemySpawn => ({ id: id++, kind: 'ninja', class: 'phantom', pos: { ...p }, yaw: faceEntry(p), groupId: g, ambush: { at: { ...p }, radius: 4, hunt: HUNT_ID } });
  const spawns = posts.map((q) => hunter(q.p, q.g));
  if (o.nest !== false) spawns.push(...NEST.map((p) => hunter(p, 900)));
  if (o.pair !== false) spawns.push(...PAIR.map((p) => hunter(p, 901)));
  const hunt: Hunt = { id: HUNT_ID, bounds: BOUNDS, trails: ['hf-trail'], trailHalf: 2.5, clearings: [CLEARING], ...(o.glade !== false ? { glades: [GLADE] } : {}) };
  const level: Level = {
    name: 'hunt field',
    bounds: box3(-110, -30, -110, 110, 60, 110),
    terrain: terrainFromFn(-110, -110, 1, 221, 221, o.ground ?? (() => 0)),
    solids: [],
    zones: [],
    rivers: [],
    decor: [],
    paths: [{ id: 'hf-trail', points: [at(0, 0, -100), at(0, 0, 100)], width: 3.5, surface: 'dirt' }],
    hunts: [hunt],
    spawns: { player: { ...ENTRY }, playerYaw: 0, enemies: spawns },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  } as unknown as Level;
  return { level, hunt, spawns };
}

/** A PUPPET player: its pose each step is set by `plan` (feet, velocity, crouch-walking); it takes hits and dies. */
export class Puppet implements Actor {
  readonly id = 1;
  readonly kind = 'player' as const;
  readonly faction = 'player' as const;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  hpNow = 6;
  sneaking = false;
  grounded = true;
  hits: { t: number; by: number; damage: number }[] = [];
  plan: ((t: number) => { pos: Vec3; vel?: Vec3; sneak?: boolean; yaw?: number }) | null = null;
  constructor(pos: Vec3) {
    this.pos = { ...pos };
  }
  update(ctx: SimContext): void {
    if (!this.alive() || !this.plan) return;
    const s = this.plan(ctx.time);
    this.pos = { ...s.pos };
    this.vel = s.vel ? { ...s.vel } : { x: 0, y: 0, z: 0 };
    this.sneaking = !!s.sneak;
    if (s.yaw !== undefined) this.yaw = s.yaw;
    else if (Math.hypot(this.vel.x, this.vel.z) > 0.1) this.yaw = Math.atan2(this.vel.x, this.vel.z);
  }
  bounds(): Box3 {
    return box3(this.pos.x - 0.4, this.pos.y, this.pos.z - 0.4, this.pos.x + 0.4, this.pos.y + 1.8, this.pos.z + 0.4);
  }
  alive(): boolean {
    return this.hpNow > 0;
  }
  hp(): number {
    return this.hpNow;
  }
  maxHp(): number {
    return 6;
  }
  awareness(): Awareness {
    return 'unaware';
  }
  stealth(): StealthProfile {
    return { sneaking: this.sneaking, hidden: false, noiseRadius: 0 };
  }
  /** (what shared code reads of a player's motor: separation's roll pass-through) */
  get motor(): { dodgeInvulnerable: boolean; grounded: boolean; sneaking: boolean; mode: string } {
    return { dodgeInvulnerable: false, grounded: this.grounded, sneaking: this.sneaking, mode: 'ground' };
  }
  receiveHit(hit: HitInfo, ctx: SimContext): HitResult {
    if (!this.alive()) return { applied: false, damage: 0, killed: false };
    this.hpNow = Math.max(0, this.hpNow - hit.damage);
    this.hits.push({ t: ctx.time, by: hit.attackerId, damage: hit.damage });
    ctx.events.emit('playerDamaged', { amount: hit.damage, hp: this.hpNow, sourceId: hit.attackerId } as never);
    if (this.hpNow === 0) ctx.events.emit('playerDied', { pos: { ...this.pos } } as never);
    return { applied: true, damage: hit.damage, killed: this.hpNow === 0 };
  }
  view(): CharacterView {
    return {
      id: this.id, kind: 'player', pos: { ...this.pos }, vel: { ...this.vel }, yaw: this.yaw, anim: this.sneaking ? 'sneak' : 'run', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0,
      grounded: this.grounded, wallNormal: null, climbDir: null, height: 1.8, hp: this.hpNow, maxHp: 6, invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
    } as CharacterView;
  }
}

export interface Logged {
  type: string;
  p: Record<string, unknown>;
  time: number;
  step: number;
}

const factory = byClass({ blade: createNinja, phantom: createPhantom });

/** A sim of the field with `player` first, then every authored hunter except `skip` (a resume's saved kills). */
export function huntWorld(level: Level, player: Actor & { update(ctx: SimContext): void }, opts: { activation?: boolean; shuriken?: ShurikenFactory; skip?: Set<number> } = {}) {
  const sim = new Sim(level, { activation: !!opts.activation });
  const log: Logged[] = [];
  let stepN = 0;
  sim.events.onAny((type, p) => log.push({ type: type as string, p: p as Record<string, unknown>, time: sim.time, step: stepN }));
  sim.add(player as never);
  const hunters = level.spawns.enemies.filter((s) => !opts.skip?.has(s.id)).map((s) => factory(s, level, { shuriken: opts.shuriken ?? stubShuriken }) as PhantomActor);
  for (const h of hunters) sim.add(h);
  const updates = new Map<number, number>();
  for (const a of [...hunters]) {
    const u = a.update.bind(a);
    a.update = (ctx: SimContext) => {
      updates.set(a.id, (updates.get(a.id) ?? 0) + 1);
      u(ctx);
    };
  }
  const step = (input: InputState = emptyInput()) => {
    sim.step(input, FIXED_DT);
    stepN++;
  };
  const run = (seconds: number, input: (t: number) => InputState | void = () => emptyInput(), each?: () => boolean | void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step(input(sim.time) || emptyInput());
      if (each?.()) return;
    }
  };
  const ctl = () => existingHuntController(sim.physics, HUNT_ID);
  const keeper = () => sim.actors.find((a) => a.id >= 10_000 && !isHunter(a)) ?? null;
  const ev = (type: string, f: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && f(e.p));
  return { sim, log, player, hunters, updates, step, run, ctl, keeper, ev, get stepN() { return stepN; } };
}

/** The real player on the field (bench rows). */
export function huntWorldReal(level: Level, pos: Vec3, yaw: number, opts: { activation?: boolean; skip?: Set<number> } = {}) {
  const kit = createCombatKit();
  const player = createPlayer({ spawn: pos, yaw, combat: kit.combat });
  return huntWorld(level, player as never, { ...opts, shuriken: kit.shuriken });
}

/** One phantom's view fields that a renderer reads, plus its awareness and hp (trace comparisons). */
export function traceOf(hs: readonly PhantomActor[]): string {
  return hs
    .map((h) => {
      const v = h.view();
      // (yaw included at FULL precision: the reviewer's reads found a DRAWN shadow's facing differing with activation —
      //  first by a turn, then by 4.4e-16 rad — so it is compared exactly)
      return `${h.id}:${v.pos.x.toFixed(4)},${v.pos.y.toFixed(4)},${v.pos.z.toFixed(4)},y${v.yaw},${v.anim},${v.awareness},${v.hp},${v.presence ?? 1},${v.shadow ? 's' : ''}${v.untargetable ? 'u' : ''}${v.telegraph ?? ''}`;
    })
    .join('|');
}
export const isHunterActor = isHunter;
