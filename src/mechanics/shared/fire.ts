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
import { hitCrossesEdge } from './battle';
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
   * still warning). A body that is inside it WHEN IT IS LIT (checked at ignite) takes its first tick as it lights,
   * however short the warning; a body that enters later is ticked FIRE.graceFirst after its own entry and never before
   * it lights. Each patch's warning is its own (an overlapping patch with a longer one does not delay it); the cooldown
   * between ticks is shared, as before. Such a patch runs on its ignition clock throughout: its view `age`
   * (= sim time since ignition) and its expiry too. Absent: the patch behaves exactly as before (FIRE.graceFirst after
   * a body enters fire; `age` accumulated per step). Published on `fireZone` and the view as `dangerStart` when set.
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
  /** Height of the built floor the caster fights on; marks lie on floors at this height. Absent = on the ground as ever. */
  deckY?: number;
}

interface Patch extends FireSpec {
  /** sim time of its ignition. A `grace` patch runs entirely on this clock: its warning, its `age` and its expiry (a
   *  patch without one keeps the accumulated-step `age` it always had) */
  born: number;
  id: number;
  age: number;
  /** a `grace` patch only: the bodies that were inside its footprint WHEN IT WAS LIT (filled only by ignite; a body
   *  leaves the set when it leaves the patch) */
  atIgnition?: Set<number>;
  /** a `grace` patch only: the bodies that entered it later → the sim time each was first found inside */
  inside?: Map<number, number>;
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
const optional = (s: FireSpec): { dangerStart?: number; hurtHeight?: number; deckY?: number } => ({
  ...(s.grace !== undefined ? { dangerStart: s.grace } : {}),
  ...(s.hurtHeight !== undefined ? { hurtHeight: s.hurtHeight } : {}),
  ...(s.deckY !== undefined ? { deckY: s.deckY } : {}),
});

/** THE ONE LIT PREDICATE (the lead, #440 class 3): a `grace` patch is lit — it may hurt — from its ignition + `grace`, with
 *  the field's 1e-9 tolerance; a patch without one is lit from its ignition. `able()` admits damage by it and `views()`
 *  publishes it as `lit`, so what is drawn lit is exactly what can hurt. */
export function isLit(p: { born: number; grace?: number }, time: number): boolean {
  return p.grace === undefined || !(time + 1e-9 < p.born + p.grace);
}

const inWater = (ctx: SimContext, x: number, z: number): boolean => {
  const w = ctx.physics.waterAt(x, z);
  return !!w && w.depth > FIRE.waterDepth;
};

function createFireField(): FireField {
  const patches: Patch[] = [];
  /**
   * Per body, while any patch covers it: `since` it has been in fire; `plain` = since when a patch WITHOUT `grace` has
   * covered it continuously (its FIRE.graceFirst runs from there; undefined while none does); `cool` = the shared
   * cooldown between ticks (no tick before it, whichever patch burns him).
   */
  const burning = new Map<number, { since: number; plain: number | undefined; cool: number }>();
  let lastTime = -Infinity;

  const covers = (ctx: SimContext, p: Patch, pos: Vec3): boolean => {
    if (pos.y < p.pos.y - FIRE.below || pos.y > p.pos.y + FIRE.height || Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) > p.radius) return false;
    const g = ctx.physics.groundHeight(pos.x, pos.z, p.pos.y + 0.5).y;
    return g >= p.pos.y - FIRE.below && g <= p.pos.y + FIRE.height;
  };
  /** a `hurtHeight` patch (low fire, on the terrain): the feet within hurtHeight above the TERRAIN under them (never a
   *  box top standing over the fire), that terrain inside the patch's slab */
  const lowCovers = (ctx: SimContext, p: Patch, pos: Vec3, h: number): boolean => {
    if (Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) > p.radius) return false;
    const g = ctx.physics.terrainHeight(pos.x, pos.z);
    if (g < p.pos.y - FIRE.below || g > p.pos.y + FIRE.height) return false;
    return pos.y - g <= h + 1e-6 && pos.y - g >= -FIRE.below;
  };
  /**
   * May THIS `grace` patch tick THIS body now? Only once it is lit (its own warning, in sim time from its ignition), and
   * then: a body that was inside it when it was lit (`atIgnition`, an explicit set: never inferred from a timestamp), at
   * once; a body that entered later (even later in the ignition's own step), FIRE.graceFirst after its own entry.
   */
  const able = (ctx: SimContext, p: Patch, id: number): boolean => {
    if (!isLit(p, ctx.time)) return false;
    if (p.atIgnition?.has(id)) return true;
    const entered = p.inside?.get(id);
    return entered !== undefined && ctx.time + 1e-9 >= entered + FIRE.graceFirst;
  };
  /** `covers` (or `lowCovers`), and for a `wallBlocks` patch a clear line from its centre to the point (both + 0.5 m) */
  const reaches = (ctx: SimContext, p: Patch, pos: Vec3): boolean =>
    (p.hurtHeight === undefined ? covers(ctx, p, pos) : lowCovers(ctx, p, pos, p.hurtHeight)) &&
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
      const patch: Patch = { ...spec, pos: { ...spec.pos }, id, age: 0, born: ctx.time };
      if (spec.grace !== undefined) {
        // who is ACTUALLY inside it as it is lit (not inferred from step timing): they are ticked as it lights
        patch.inside = new Map();
        patch.atIgnition = new Set();
        for (const a of ctx.actors) {
          if (!a.alive() || a.faction === spec.faction) continue;
          const feet = feetOf(a.bounds());
          if (reaches(ctx, patch, feet) && !inWater(ctx, feet.x, feet.z)) patch.atIgnition.add(a.id);
        }
      }
      patches.push(patch);
      // (the optional low-fire / grace fields only when the caller set them: every other caller's event is unchanged)
      ctx.events.emit('fireZone', { id, ownerId: spec.ownerId, faction: spec.faction, pos: { ...spec.pos }, radius: spec.radius, duration: spec.duration, ...optional(spec) });
      return id;
    },
    update(ctx) {
      if (ctx.time === lastTime) return;
      lastTime = ctx.time;
      for (let i = patches.length - 1; i >= 0; i--) {
        const p = patches[i];
        if (p.grace === undefined) p.age += ctx.dt;
        else p.age = ctx.time - p.born; // a `grace` patch: one clock for the warning, the view's age and the expiry
        if (p.age >= p.duration - 1e-9) end(ctx, i);
      }
      if (!patches.length) { // (nearly every step of the game: nothing below could find anybody)
        burning.clear();
        return;
      }
      const anyGrace = patches.some((p) => p.grace !== undefined);
      const seen = new Set<number>();
      /** per `grace` patch: the bodies found inside it this step (the others are dropped from its `inside`) */
      const present = anyGrace ? new Map<Patch, Set<number>>() : null;
      for (const a of ctx.actors) {
        if (!a.alive()) continue;
        const feet = feetOf(a.bounds());
        const wet = anyGrace && inWater(ctx, feet.x, feet.z);
        // EACH PATCH's ELIGIBILITY IS ITS OWN; only the cooldown between ticks is shared. A patch without `grace` may tick him
        // FIRE.graceFirst after he entered plain fire (one continuous stay in any such patches, as before); a `grace` patch by
        // its own rule (`able`). The first eligible patch in order burns him. (With no `grace` patch anywhere this is the
        // loop it always was: the first covering patch, FIRE.graceFirst after entry, then the tick interval.)
        let first: Patch | undefined; // the first plain patch covering him
        const graced: Patch[] = [];
        for (const p of patches) {
          if (p.faction === a.faction || !reaches(ctx, p, feet)) continue;
          if (p.grace === undefined) {
            first ??= p;
            if (!anyGrace) break;
            continue;
          }
          if (wet) continue;
          graced.push(p);
          if (!p.atIgnition!.has(a.id) && !p.inside!.has(a.id)) p.inside!.set(a.id, ctx.time);
          let here = present!.get(p);
          if (!here) present!.set(p, (here = new Set()));
          here.add(a.id);
        }
        if ((!first && !graced.length) || inWater(ctx, feet.x, feet.z)) continue;
        seen.add(a.id);
        let st = burning.get(a.id);
        if (!st) burning.set(a.id, (st = { since: ctx.time, plain: undefined, cool: -Infinity }));
        if (!first) st.plain = undefined;
        else st.plain ??= ctx.time;
        const plainAble = first !== undefined && ctx.time + 1e-9 >= (st.plain as number) + FIRE.graceFirst;
        let patch: Patch | undefined;
        if (!graced.length) patch = plainAble ? first : undefined;
        else
          for (const p of patches) {
            if (p === first ? plainAble : graced.includes(p) && able(ctx, p, a.id)) {
              patch = p;
              break;
            }
          }
        if (!patch) continue; // nothing that covers him may tick him yet
        const tick = patch.tick ?? (patch.faction === 'player' ? FIRE.playerTick : FIRE.enemyTick);
        if (ctx.time + 1e-9 < st.cool) continue;
        if (patch.admit && !patch.admit(ctx, a)) continue; // held back: retried next step
        st.cool = ctx.time + tick.interval;
        burn(ctx, a, patch, tick.damage);
      }
      if (anyGrace)
        for (const p of patches) {
          if (!p.inside) continue;
          const here = present!.get(p);
          for (const id of [...p.inside.keys()]) if (!here?.has(id)) p.inside.delete(id);
          for (const id of [...p.atIgnition!]) if (!here?.has(id)) p.atIgnition!.delete(id);
        }
      for (const id of [...burning.keys()]) if (!seen.has(id)) burning.delete(id);
    },
    // `lit` (on every zone with a `dangerStart`): THE SAME predicate that admits its damage, at the field's last step — the
    // renderer draws it lit exactly when it can hurt (FireZoneView.lit)
    views: () => patches.map((p) => ({ id: p.id, pos: p.pos, radius: p.radius, age: p.age, duration: p.duration, faction: p.faction, ...optional(p), ...(p.grace !== undefined ? { lit: isLit(p, lastTime) } : {}) })),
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
  if (hitCrossesEdge(ctx, target, patch.ownerId)) return; // (across a battle's edge: nothing, and no spark on every tick)
  // Bosses and heavies shrug off half of a burn tick (they are meant to be herded by fire, not killed by it).
  const tough = patch.faction === 'player' && (isBossActor(target) || (target as { bodyWeight?: number }).bodyWeight !== undefined);
  const dealt = tough ? damage * FIRE.bossTakenMul : damage;
  deliverHit(ctx, target, makeHit({ id: patch.ownerId, pos: patch.pos }, target, { kind: patch.hitKind, damage: dealt, knockback: 0, poiseDamage: 0 }));
}
