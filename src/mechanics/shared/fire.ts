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
   * Optional: THIS patch's WARNING, in seconds of SIM TIME from its ignition: before `grace` has passed it burns nobody,
   * whatever a body's own burn timer says (a body already burning in an older patch is not ticked by a fresh one that is
   * still warning). A body that is in it from its ignition takes its first tick AS IT LIGHTS, however short the warning;
   * a body that walks in later gets the usual FIRE.graceFirst from its entry, and never a tick before it lights. Absent:
   * the patch can burn from its first step (FIRE.graceFirst after a body enters), as before. Published on the `fireZone`
   * event and the view as `dangerStart` when set.
   */
  grace?: number;
  /**
   * Optional (default: the FIRE.height slab above the patch's centre): LOW fire, lying on the TERRAIN. The patch burns a
   * body only while its feet are within this many metres above the terrain under them, where that terrain lies within the
   * patch's usual slab (centre − FIRE.below … centre + FIRE.height). So a held jump clears it; a low rise of the ground
   * burns like the floor; a crate, deck or platform over ground fire clears it only if it raises the feet above
   * `hurtHeight` (the height is measured from the terrain, never from a box top: what is drawn on the ground is what
   * hurts). TERRAIN ONLY: fire that lies on a solid top (a meteor's burn) is its owner's own hit test, bound to that
   * top's footprint, not a `hurtHeight` patch.
   * Published on `fireZone` as `hurtHeight` when set.
   */
  hurtHeight?: number;
}

interface Patch extends FireSpec {
  /** sim time of its ignition (its `grace` warning is measured from here, not from accumulated steps) */
  born: number;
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
  /** a `hurtHeight` patch (low fire, on the terrain): the feet within hurtHeight above the TERRAIN under them (never a
   *  box top standing over the fire), that terrain inside the patch's slab */
  const lowCovers = (ctx: SimContext, p: Patch, pos: Vec3, h: number): boolean => {
    if (Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) > p.radius) return false;
    const g = ctx.physics.terrainHeight(pos.x, pos.z);
    if (g < p.pos.y - FIRE.below || g > p.pos.y + FIRE.height) return false;
    return pos.y - g <= h + 1e-6 && pos.y - g >= -FIRE.below;
  };
  /** a patch with a `grace` is a warning until that much SIM TIME has passed since its ignition; without one it is lit
   *  from its first step */
  const lit = (ctx: SimContext, p: Patch): boolean => p.grace === undefined || ctx.time - p.born + 1e-9 >= p.grace;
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
      patches.push({ ...spec, pos: { ...spec.pos }, id, age: 0, born: ctx.time });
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
        let warning: Patch | undefined;
        for (const p of patches) {
          if (p.faction === a.faction || !reaches(ctx, p, feet)) continue;
          if (lit(ctx, p)) {
            patch = p;
            break;
          }
          warning ??= p;
        }
        if ((!patch && !warning) || inWater(ctx, feet.x, feet.z)) continue;
        seen.add(a.id);
        let st = burning.get(a.id);
        if (!st) {
          // his first tick: FIRE.graceFirst after he enters fire (as before). Entering a patch that is still WARNING: in it
          // from its ignition (its first step), he is ticked as it lights; walking in later, no sooner than graceFirst
          // after his entry (and never before it lights: only a lit patch ticks)
          let next = ctx.time + FIRE.graceFirst;
          if (!patch && warning) {
            const lights = warning.born + (warning.grace as number);
            next = ctx.time - warning.born <= ctx.dt + 1e-9 ? lights : Math.max(lights, next);
          }
          burning.set(a.id, (st = { since: ctx.time, next }));
        }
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
