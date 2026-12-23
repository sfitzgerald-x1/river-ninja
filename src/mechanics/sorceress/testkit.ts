// Test helpers for the Sorceress's spec: the sorcerer's arena (the real player, the real combat kit, the game's camera) with her in it, and one scripted
// player for her bench. Imported by *.test.ts only.
import type { Action, EnemySpawn, HitKind, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import type { Sim } from '../../core/sim';
import { distXZ, forwardFromYaw, rightFromYaw } from '../../core/math';
import type { BotMaker, BotSense } from '../combat/bench';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyDeps } from '../shared/enemy';
import { arena, at, flat, spawn } from '../sorcerer/testkit';
import { createSorceress } from './sorceress';
import { SORCERESS, type Light } from './spells';

export interface DuelOptions {
  level?: Level;
  /** the player's hearts (50 unless a test is about his death) */
  hearts?: number;
  id?: number;
  extra?: Partial<EnemySpawn>;
  /** she has noticed him (true unless said) */
  alert?: boolean;
  /** others in the fight, added after her */
  with?: (sim: Sim, level: Level, shuriken: EnemyDeps['shuriken']) => void;
}
/** The player at `he`, she at `her`; his camera is on her on every step. */
export function duel(he: Vec3, her: Vec3, o: DuelOptions = {}) {
  const level = o.level ?? flat();
  const w = arena([], he, { level, maxHp: o.hearts ?? 50, yaw: Math.atan2(her.x - he.x, her.z - he.z) });
  const s = spawn(o.id ?? 300, her, Math.atan2(he.x - her.x, he.z - her.z), o.extra, 'sorceress');
  level.spawns.enemies = [s];
  const she = createSorceress(s, level, { shuriken: w.kit.shuriken });
  w.sim.add(she);
  o.with?.(w.sim, level, w.kit.shuriken);
  // every light of hers, also those that are gone
  const lights: Light[] = [];
  w.sim.events.on('throw', (e) => {
    if (e.ownerId !== she.id) return;
    // (told after it is in the simulation)
    const l = w.sim.projectiles.find((p) => p.id === e.projectileId);
    if (l) lights.push(l as Light);
  });
  const look = () => Math.atan2(she.pos.x - w.player.pos.x, she.pos.z - w.player.pos.z);
  const d = {
    w,
    she,
    lights,
    look,
    /** One step: he goes along the world direction `dir` (null: stands), presses `keys` and holds `held`, his camera on her. */
    step(dir: { x: number; z: number } | null = null, keys: Action[] = [], held: Action[] = []): void {
      const cam = look();
      const i: InputState = scriptedInput(held, keys, [], cam);
      const l = dir ? Math.hypot(dir.x, dir.z) : 0;
      if (dir && l > 1e-6) {
        const f = forwardFromYaw(cam);
        const r = rightFromYaw(cam);
        i.move = { x: (dir.x * r.x + dir.z * r.z) / l, y: (dir.x * f.x + dir.z * f.z) / l };
        if (i.move.y > 0.38) i.down.forward = true;
        if (i.move.y < -0.38) i.down.back = true;
        if (i.move.x > 0.38) i.down.right = true;
        if (i.move.x < -0.38) i.down.left = true;
      }
      w.step(i);
    },
    /** Until `done`, for `secs` at most; true when done. */
    until(done: () => boolean, secs: number, dir: () => { x: number; z: number } | null = () => null): boolean {
      for (let n = Math.round(secs / FIXED_DT); n > 0; n--) {
        if (done()) return true;
        d.step(dir());
      }
      return done();
    },
    /** toward her, and to his right as he looks at her, over the ground */
    toHer: () => ({ x: she.pos.x - w.player.pos.x, z: she.pos.z - w.player.pos.z }),
    side: () => ({ x: -(she.pos.z - w.player.pos.z), z: she.pos.x - w.player.pos.x }),
    dist: () => distXZ(she.pos, w.player.pos),
    /** His blow, throw or fire lands on her now. */
    hit(kind: HitKind, damage: number, extra: { heavy?: boolean; thrown?: boolean; from?: Vec3; knockback?: number } = {}) {
      const h = makeHit(w.player, she, { kind, damage, knockback: extra.knockback ?? 3, heavy: extra.heavy ?? false, ...(extra.from ? { from: extra.from } : {}) });
      return deliverHit(w.ctx(), she, extra.thrown ? { ...h, thrown: true } : h);
    },
    /** Her warnings: when each began, and the ones taken back. */
    tells: () => w.events('enemyTelegraph', (p) => p.enemyId === she.id),
    /** Hits of hers on him: when. */
    hits: () => w.events('hit', (p) => p.attackerId === she.id && p.targetId === w.player.id),
    flying: () => w.sim.projectiles.filter((p) => p.alive() && p.view().kind === 'light').length,
  };
  d.step();
  if (o.alert !== false) she.notice(w.ctx(), { ...w.player.pos }, 'group');
  return d;
}
export type Duel = ReturnType<typeof duel>;
/** A duel in which her first spell is the wave (not after 30 s), up to the step its swelling begins; null: she did not begin it. */
export function waving(he: Vec3, her: Vec3, o: DuelOptions = {}): Duel | null {
  const W = SORCERESS.wave as { first: number };
  const had = W.first;
  W.first = 0;
  try {
    const d = duel(he, her, o);
    return d.until(() => d.she.debug().act === 'wave', 6) ? d : null;
  } finally {
    W.first = had;
  }
}
export { at, flat };

/** Every hit of hers on him had a warning of hers at least half a second before it, one that was not taken back in between. */
export function unsigned(d: Duel): number {
  return d.hits().filter((h) => {
    const before = d.tells().filter((e) => e.time <= h.time + 1e-9);
    const last = before[before.length - 1];
    return !last || (last.p.duration as number) <= 0 || h.time - last.time < 0.5 - 1e-6;
  }).length;
}

/**
 * A DECENT PLAYER for her bench: he answers a sign after a quarter of a second and misses one in five; circles while her lights are out and rolls through
 * the one about to reach him; rolls out from under the drawing-in ring; sprints sideways out of the wave's width (missed: he stands where he is). While she
 * sends nothing at him he runs in, jumps twice and strikes, which breaks her shield; seeing it broken he throws one star, or strikes again if he has none
 * left. He reads views and events only.
 */
export const playerAgainstHer = (o: { react?: number; miss?: number } = {}): BotMaker => (rng) => {
  const r0 = o.react ?? 0.25, m0 = o.miss ?? 0.2;
  const react = () => r0 + (rng.next() * 2 - 1) * 0.04;
  const lights = new Map<number, number>(); // which light → from when he answers it (∞: he missed it)
  let ring: { from: number } | null = null;
  let wave = Infinity; // from when he answers it (∞: he missed it)
  let broken = -1; // since when he sees her shield broken (−1: it is up)
  let throwAt = 0; // from when he throws at it
  let up = -1; // steps since his jump
  let way: 'left' | 'right' = 'left';
  return (s: BotSense) => {
    const her = s.enemies.find((v) => v.ninjaClass === 'sorceress');
    if (!her) return emptyInput();
    for (const e of s.events) {
      if (e.type === 'throw' && e.p.kind === 'light') lights.set(e.p.projectileId as number, rng.next() < m0 ? Infinity : e.time + react());
      if (e.type === 'enemyTelegraph') {
        if ((e.p.duration as number) <= 0) ring = null;
        else if (her.castPattern === 'burst') ring = { from: rng.next() < m0 ? Infinity : e.time + react() };
        else {
          way = rng.next() < 0.5 ? 'left' : 'right';
          if (her.castPattern === 'line') wave = rng.next() < m0 ? Infinity : e.time + react();
        }
      }
    }
    if (her.castPattern !== 'burst') ring = null;
    if (her.ward === 'up' || her.presence !== undefined) broken = -1;
    else if (broken < 0) {
      broken = s.t;
      throwAt = s.t + react();
    }
    const look = s.chest(her);
    const d = s.dist(her);
    if (up >= 0 && ++up > 25 && s.me.grounded) up = -1;
    if (ring && s.t >= ring.from && d < SORCERESS.burst.radius + 1 && s.me.grounded) {
      ring = { from: Infinity };
      return s.aim(look, ['back'], ['dodge']);
    }
    const mine = s.projectiles.filter((p) => p.kind === 'light');
    const near = mine.find((p) => s.t >= (lights.get(p.id) ?? Infinity) && Math.hypot(p.pos.x - s.me.pos.x, p.pos.y - s.me.pos.y - 1, p.pos.z - s.me.pos.z) < 0.2 * SORCERESS.lights.speed);
    if (near && s.me.grounded) {
      lights.set(near.id, Infinity);
      return s.aim(look, [way], ['dodge']);
    }
    if (her.castPattern === 'line') return s.aim(look, s.t >= wave ? [way, 'sprint'] : []);
    // her shield is broken: one star, before it is up again (pressed again only if nothing came of it)
    if (broken >= 0 && s.ammo > 0 && d < 20) {
      const now = s.t >= throwAt;
      if (now) throwAt = s.t + 0.5;
      return s.aim(look, up >= 0 ? ['jump'] : mine.length ? [way] : [], now ? ['throw'] : []);
    }
    // in, up, up again, and the sword near the top of the second jump
    const open = her.castPattern === undefined && her.presence === undefined && !mine.some((p) => p.vel.x * (s.me.pos.x - p.pos.x) + p.vel.z * (s.me.pos.z - p.pos.z) > 0);
    if (up >= 0 || (open && d < 12)) {
      if (up < 0 && s.me.grounded && d < 5) up = 0;
      return s.aim(look, up >= 0 ? ['forward', 'jump'] : ['forward', 'sprint'], up === 0 || up === 20 ? ['jump'] : up > 24 && up % 9 === 0 ? ['attack'] : []);
    }
    return s.aim(look, mine.length || her.castPattern ? [way] : d > 14 ? ['forward'] : []);
  };
};

export const decentAgainstHer: BotMaker = playerAgainstHer();
