// Burning ground (plan §11): ONE registry per Sim, shared by the player's Ink Fire and the bosses' fire casts.
// Owned by the mechanics lead. A patch is a flat disc that burns hostile bodies standing in it, lives for an exact
// duration, never exists on water and never burns a body standing in water.
//
//   const fire = fireField(ctx.physics);          // same instance for every caller of this Sim
//   fire.ignite(ctx, { ownerId, faction, pos, radius, duration, hitKind: 'fire' | 'enemyFire' });
//   fire.update(ctx);                             // every fire user calls it each step; the first call per step works
//   fire.views()                                  // → FireZoneView[] for VfxSystem.update (the game passes them on)
//
// Events: `fireZone` when a patch is lit, `fireZoneEnd` when it is removed (expiry, quench, clear).
import type { Actor, Faction, FireZoneView, HitKind, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { deliverHit, makeHit } from './damage';
import { isBossActor } from './enemy';
import { FIRE } from './tuning';

export interface FireSpec {
  ownerId: number;
  /** Whose fire it is: it burns bodies of the OTHER faction only. */
  faction: Faction;
  /** Centre on the ground (feet height of a body standing there). */
  pos: Vec3;
  radius: number;
  /** Seconds it burns. */
  duration: number;
  /** 'fire' (the player's) or 'enemyFire' (a boss's). */
  hitKind: HitKind;
  /** Override the per-faction tick (FIRE.playerTick / FIRE.enemyTick). */
  tick?: { damage: number; interval: number };
  /**
   * Optional admission gate, asked just before a tick is DELIVERED to `victim` (after grace and interval): return
   * false to hold this tick back — it is retried on the following steps, not skipped for a whole interval. A boss
   * uses it to keep its one "no two hits on the player within 0.25 s" rule across sword, bolt and burn; when a tick
   * is delivered the owner hears it through the normal hit path.
   */
  admit?: (ctx: SimContext, victim: Actor) => boolean;
  /**
   * Optional (default off): the patch never burns THROUGH A WALL — it reaches a body only with a clear line of sight
   * from its centre (floor + 0.5 m) to the body's feet + 0.5 m; `burns()` answers the same. A boss whose fire must not
   * hurt beyond the wall that clips its tell sets it.
   */
  wallBlocks?: boolean;
  /**
   * Optional: THIS patch's WARNING, in seconds from its ignition: before its age reaches `grace` it burns nobody, whatever
   * a body's own burn timer says (a body already burning in an older patch is not ticked by a fresh one that is still
   * warning). A body standing where it appears takes its first tick as it lights; a body that walks into it later gets
   * the usual FIRE.graceFirst. Absent: the patch can burn from its first step (FIRE.graceFirst after a body enters), as
   * before. Published on the `fireZone` event and the view as `dangerStart` when set.
   */
  grace?: number;
  /**
   * Optional (default: the FIRE.height slab above the patch's centre): LOW fire. The patch burns a body only while its feet
   * are within this many metres above THE SURFACE THE FIRE LIES ON: the TERRAIN under the feet for a patch on the ground
   * (where that terrain lies within the patch's usual slab, centre − FIRE.below … centre + FIRE.height), or, for a patch
   * ignited on a solid top (its centre more than LOW_FIRE_ON_TOP above the terrain there: a meteor's burn), that top's own
   * plane (`pos.y`). So a held jump clears it; a low rise of the ground burns like the floor; a body standing on a crate or
   * platform over ground fire does not burn (what is drawn on the ground is what hurts), nor does a body on the ground
   * under a burning top. Published on `fireZone` as `hurtHeight` when set.
   */
  hurtHeight?: number;
}

/** A low-fire patch whose centre stands more than this above the terrain lies on a solid top: its surface is `pos.y`. */
export const LOW_FIRE_ON_TOP = 0.3;

interface Patch extends FireSpec {
  /** low fire only: true when the patch lies on a solid top (see `hurtHeight`), false on the terrain */
  onTop?: boolean;
  id: number;
  age: number;
}

export interface FireField {
  /** Light a patch. Returns its id, or null when the centre is on water (nothing is lit, no event). */
  ignite(ctx: SimContext, spec: FireSpec): number | null;
  /** Age patches, burn bodies, expire. Idempotent per step (keyed on ctx.time): every fire user may call it. */
  update(ctx: SimContext): void;
  /** Live patches for the renderer, oldest first. */
  views(): FireZoneView[];
  /** Is this point inside a patch that burns `faction` (i.e. lit by the other side)? Bodies in water are never burning. */
  burns(ctx: SimContext, pos: Vec3, faction: Faction): boolean;
  /** Fraction (0..1) of the rectangle's floor covered by patches of `faction`'s fire, sampled on a 1 m grid. */
  coverage(rect: { x0: number; z0: number; x1: number; z1: number }, faction: Faction): number;
  /** Put one patch out now (`fireZoneEnd`). */
  quench(ctx: SimContext, id: number): void;
  /** Put everything out (arena reset, a new run). */
  clear(ctx: SimContext): void;
}

const registry = new WeakMap<PhysicsWorld, FireField>();

/** The Sim's fire registry (one per PhysicsWorld). */
export function fireField(physics: PhysicsWorld): FireField {
  let f = registry.get(physics);
  if (!f) registry.set(physics, (f = createFireField()));
  return f;
}

/** The contract's optional zone fields (FireZoneView.dangerStart / hurtHeight), present only when the caller set them. */
const optional = (s: FireSpec): { dangerStart?: number; hurtHeight?: number } => ({
  ...(s.grace !== undefined ? { dangerStart: s.grace } : {}),
  ...(s.hurtHeight !== undefined ? { hurtHeight: s.hurtHeight } : {}),
});

const inWater = (ctx: SimContext, x: number, z: number): boolean => {
  const w = ctx.physics.waterAt(x, z);
  return !!w && w.depth > FIRE.waterDepth;
};

function createFireField(): FireField {
  const patches: Patch[] = [];
  /** Per body: when it entered fire (continuously) and when it may next be burned. */
  const burning = new Map<number, { since: number; next: number }>();
  let lastTime = -Infinity;

  const covers = (p: Patch, pos: Vec3): boolean =>
    pos.y >= p.pos.y - FIRE.below && pos.y <= p.pos.y + FIRE.height && Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) <= p.radius;
  /** a `hurtHeight` patch (low fire): the feet within hurtHeight above the surface the fire lies on (never a box top
   *  that merely stands over ground fire): the terrain under the feet, inside the slab; or the patch's own top's plane */
  const lowCovers = (ctx: SimContext, p: Patch, pos: Vec3, h: number): boolean => {
    if (Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) > p.radius) return false;
    const g = p.onTop ? p.pos.y : ctx.physics.terrainHeight(pos.x, pos.z);
    if (!p.onTop && (g < p.pos.y - FIRE.below || g > p.pos.y + FIRE.height)) return false;
    return pos.y - g <= h + 1e-6 && pos.y - g >= -FIRE.below;
  };
  /** a patch with a `grace` is a warning until its own age reaches it; without one it is lit from its first step */
  const lit = (p: Patch): boolean => p.grace === undefined || p.age + 1e-9 >= p.grace;
  /** `covers` (or `lowCovers`), and for a `wallBlocks` patch a clear line from its centre to the point (both + 0.5 m) */
  const reaches = (ctx: SimContext, p: Patch, pos: Vec3): boolean =>
    (p.hurtHeight === undefined ? covers(p, pos) : lowCovers(ctx, p, pos, p.hurtHeight)) &&
    (!p.wallBlocks || ctx.physics.lineOfSight({ x: p.pos.x, y: p.pos.y + 0.5, z: p.pos.z }, { x: pos.x, y: pos.y + 0.5, z: pos.z }));
  const feetOf = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 });
  const end = (ctx: SimContext, i: number): void => {
    const [p] = patches.splice(i, 1);
    ctx.events.emit('fireZoneEnd', { id: p.id });
  };

  const field: FireField = {
    ignite(ctx, spec) {
      if (spec.radius <= 0 || spec.duration <= 0 || inWater(ctx, spec.pos.x, spec.pos.z)) return null;
      const id = ctx.nextId();
      const onTop = spec.hurtHeight !== undefined && spec.pos.y - ctx.physics.terrainHeight(spec.pos.x, spec.pos.z) > LOW_FIRE_ON_TOP;
      patches.push({ ...spec, pos: { ...spec.pos }, id, age: 0, ...(spec.hurtHeight !== undefined ? { onTop } : {}) });
      // (the optional low-fire / grace fields only when the caller set them: every other caller's event is unchanged)
      ctx.events.emit('fireZone', { id, ownerId: spec.ownerId, faction: spec.faction, pos: { ...spec.pos }, radius: spec.radius, duration: spec.duration, ...optional(spec) });
      return id;
    },
    update(ctx) {
      if (ctx.time === lastTime) return;
      lastTime = ctx.time;
      for (let i = patches.length - 1; i >= 0; i--) {
        patches[i].age += ctx.dt;
        if (patches[i].age >= patches[i].duration - 1e-9) end(ctx, i);
      }
      const seen = new Set<number>();
      for (const a of ctx.actors) {
        if (!a.alive()) continue;
        const feet = feetOf(a.bounds());
        // the first patch that covers him and is LIT decides the tick; a patch still in its own warning (`grace`) keeps his
        // burn timer alive but can never tick him (with no `grace` anywhere this is the first covering patch, as before)
        let patch: Patch | undefined;
        let covered = false;
        for (const p of patches) {
          if (p.faction === a.faction || !reaches(ctx, p, feet)) continue;
          covered = true;
          if (lit(p)) {
            patch = p;
            break;
          }
        }
        if (!covered || inWater(ctx, feet.x, feet.z)) continue;
        seen.add(a.id);
        let st = burning.get(a.id);
        if (!st) burning.set(a.id, (st = { since: ctx.time, next: ctx.time + FIRE.graceFirst }));
        if (!patch) continue; // only warnings cover him
        const tick = patch.tick ?? (patch.faction === 'player' ? FIRE.playerTick : FIRE.enemyTick);
        if (ctx.time + 1e-9 < st.next) continue;
        if (patch.admit && !patch.admit(ctx, a)) continue; // held back: retried next step
        st.next = ctx.time + tick.interval;
        burn(ctx, a, patch, tick.damage);
      }
      for (const id of [...burning.keys()]) if (!seen.has(id)) burning.delete(id);
    },
    views: () => patches.map((p) => ({ id: p.id, pos: p.pos, radius: p.radius, age: p.age, duration: p.duration, faction: p.faction, ...optional(p) })),
    burns: (ctx, pos, faction) => !inWater(ctx, pos.x, pos.z) && patches.some((p) => p.faction !== faction && reaches(ctx, p, pos)),
    coverage(rect, faction) {
      let n = 0;
      let hit = 0;
      for (let x = rect.x0 + 0.5; x < rect.x1; x += 1)
        for (let z = rect.z0 + 0.5; z < rect.z1; z += 1) {
          n++;
          if (patches.some((p) => p.faction === faction && Math.hypot(x - p.pos.x, z - p.pos.z) <= p.radius)) hit++;
        }
      return n ? hit / n : 0;
    },
    quench(ctx, id) {
      const i = patches.findIndex((p) => p.id === id);
      if (i >= 0) end(ctx, i);
    },
    clear(ctx) {
      for (let i = patches.length - 1; i >= 0; i--) end(ctx, i);
      burning.clear();
    },
  };
  return field;
}

function burn(ctx: SimContext, target: Actor, patch: Patch, damage: number): void {
  // Bosses and heavies shrug off half of a burn tick (they are meant to be herded by fire, not killed by it).
  const tough = patch.faction === 'player' && (isBossActor(target) || (target as { bodyWeight?: number }).bodyWeight !== undefined);
  const dealt = tough ? damage * FIRE.bossTakenMul : damage;
  deliverHit(ctx, target, makeHit({ id: patch.ownerId, pos: patch.pos }, target, { kind: patch.hitKind, damage: dealt, knockback: 0, poiseDamage: 0 }));
}
