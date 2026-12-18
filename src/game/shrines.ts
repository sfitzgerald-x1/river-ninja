// Shrine bells (THE RUN, plan §11; contract: Fort.shrine, GameEvents.abilityUnlocked). Owned by the captain.
// User design: "An ABILITY is gained for beating each mini-boss". When an arena's mini-boss falls, the bell at its
// Fort.shrine spot arms. A living player who touches it rings it once: the game unlocks that boss's ability
// (player.grantAbility), restores him to full HP with a refill (player.restore), and emits `abilityUnlocked`, which
// the world (the bell), VFX and HUD react to. The Shogun has no bell. A practice start (?at=…) is granted the
// abilities of the bosses it skipped, so later arenas can be tested with the full kit.
import type { AbilityId, Actor, BossId, GameEvents, Level, SimContext } from '../core/contract';
import { ABILITY_ORDER } from '../core/contract';

/** Horizontal touch radius (m) around the bell, and the vertical band around the player's feet. */
export const BELL_RADIUS = 1.6;
export const BELL_HEIGHT = 2.5;

/** The ability each mini-boss grants (user, 2026-12-18 07:47). */
export const BOSS_ABILITY: Partial<Record<BossId, AbilityId>> = {
  banditKing: 'berserk',
  dragonEmpress: 'fire',
  hollowRonin: 'phase',
};

export interface BellPlayer extends Actor {
  grantAbility?(id: AbilityId): void;
  restore?(ctx: SimContext): void;
}
interface Bus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}

interface Bell {
  fortId: number;
  pos: { x: number; y: number; z: number };
  ability: AbilityId;
  armed: boolean;
  rung: boolean;
}

export class ShrineBells {
  private readonly bells: Bell[] = [];

  constructor(level: Level, private readonly bus: Bus) {
    // forts with a shrine, in level order: the n-th grants ABILITY_ORDER[n] unless bossDefeated names the boss
    level.forts.forEach((f, i) => {
      if (f.shrine && i < ABILITY_ORDER.length) this.bells.push({ fortId: f.id, pos: { ...f.shrine }, ability: ABILITY_ORDER[i], armed: false, rung: false });
    });
    bus.on('bossDefeated', (e) => {
      const b = this.bells.find((x) => x.fortId === e.fortId);
      if (!b || b.rung) return;
      const named = e.boss ? BOSS_ABILITY[e.boss] : undefined;
      if (e.boss && !named) return; // the Shogun (or any boss without an ability) has no bell
      if (named) b.ability = named;
      b.armed = true;
    });
  }

  /** The bells' state, for tests and debugging. */
  state(): readonly Readonly<Bell>[] {
    return this.bells;
  }

  /** Fort ids whose bell has been rung (for the run save). */
  rungForts(): number[] {
    return this.bells.filter((b) => b.rung).map((b) => b.fortId);
  }

  /** Restore a saved run: every beaten fort's bell is armed (with its boss's ability), the rung ones rung. Abilities are
   *  granted by the caller from the save (a rung bell's ability was granted when it rang). */
  restore(beaten: readonly { fortId: number; boss?: BossId }[], rung: readonly number[]): void {
    const rungSet = new Set(rung);
    for (const { fortId, boss } of beaten) {
      const b = this.bells.find((x) => x.fortId === fortId);
      if (!b) continue;
      const named = boss ? BOSS_ABILITY[boss] : undefined;
      if (boss && !named) continue; // no bell for this boss (the Shogun)
      if (named) b.ability = named;
      b.rung = rungSet.has(fortId);
      b.armed = !b.rung;
    }
  }

  /** A practice start that skipped `fortsBefore` forts: their bells count as rung and their abilities are granted. */
  skip(fortsBefore: number, player: BellPlayer): void {
    for (let i = 0; i < Math.min(fortsBefore, this.bells.length); i++) {
      const b = this.bells[i];
      if (b.rung) continue;
      b.rung = true;
      b.armed = false;
      player.grantAbility?.(b.ability);
    }
  }

  /** Call once per fixed step, after the sim step. Returns the ability unlocked this step, if any. */
  step(player: BellPlayer, ctx: () => SimContext): AbilityId | null {
    if (!player.alive()) return null;
    const p = player.pos;
    for (const b of this.bells) {
      if (!b.armed || b.rung) continue;
      const dx = b.pos.x - p.x;
      const dz = b.pos.z - p.z;
      const dy = b.pos.y - p.y;
      if (dx * dx + dz * dz > BELL_RADIUS * BELL_RADIUS || dy < -BELL_HEIGHT || dy > BELL_HEIGHT) continue;
      b.rung = true;
      b.armed = false;
      player.grantAbility?.(b.ability);
      player.restore?.(ctx());
      this.bus.emit('abilityUnlocked', { id: b.ability, pos: { ...b.pos } });
      return b.ability;
    }
    return null;
  }
}

/** The world renderer's bell hook (contract WorldRenderer.restoreBell?, landing with the captain's PR): show a bell
 *  earned in a saved run as revealed (`rung` false) or already rung. */
export interface BellRestorer {
  restoreBell?(fortId: number, rung: boolean): void;
}

/** After `world.init` on a restored run: every beaten fort that has a bell (Fort.shrine, and a boss that grants an
 *  ability, so not the Shogun) is shown as earned, rung or not. No bossDefeated / abilityUnlocked is re-emitted (the HUD,
 *  VFX and run tracker must not replay them). Returns the calls made. */
export function restoreBells(
  world: BellRestorer,
  level: Pick<Level, 'forts'>,
  beaten: readonly { fortId: number; boss?: BossId }[],
  rung: readonly number[],
): { fortId: number; rung: boolean }[] {
  const rungSet = new Set(rung);
  const calls: { fortId: number; rung: boolean }[] = [];
  for (const b of beaten) {
    const f = level.forts.find((x) => x.id === b.fortId);
    if (!f?.shrine || (b.boss && !BOSS_ABILITY[b.boss])) continue;
    const c = { fortId: b.fortId, rung: rungSet.has(b.fortId) };
    world.restoreBell?.(c.fortId, c.rung);
    calls.push(c);
  }
  return calls;
}
