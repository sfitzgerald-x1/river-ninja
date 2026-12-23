// Boss powers (contract: GameEvents.abilityUnlocked). Owned by the captain.
// User design: "An ABILITY is gained for beating each mini-boss"; when: "Yes, the moment the boss falls", "and remove the
// bell". When a mini-boss falls, by the end of that same step the player has his ability (grantAbility) and, if he is
// alive, full hearts with a refill (restore), and `abilityUnlocked` is emitted once with the place where the boss fell, for
// VFX and the HUD. The Shogun gives nothing. Each ability comes once a run, however often a fall is reported.
//   - A player who dies in the same step still has it: it is granted, not healed, and is his when he comes back.
//   - A practice start (?at=…) is granted the abilities of the bosses it skipped; a saved run has those of every boss it has
//     beaten, also one from before this rule whose bell was never rung. Both quietly: no event, no heal.
import type { AbilityId, Actor, BossId, GameEvents, Level, SimContext } from '../core/contract';
import { ABILITY_ORDER } from '../core/contract';
import type { Vec3 } from '../core/math';

/** The ability each mini-boss grants (user, 2026-12-18 07:47). */
export const BOSS_ABILITY: Partial<Record<BossId, AbilityId>> = {
  banditKing: 'berserk',
  dragonEmpress: 'fire',
  hollowRonin: 'phase',
};

export interface PowerPlayer extends Actor {
  grantAbility?(id: AbilityId): void;
  restore?(ctx: SimContext): void;
}
interface Bus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}

export class BossPowers {
  /** The abilities won so far this run. */
  private readonly won = new Set<AbilityId>();
  /** Falls reported this step, paid out by `step`. */
  private readonly due: { id: AbilityId; pos: Vec3 | null }[] = [];

  constructor(private readonly bus: Bus, actors: () => readonly Actor[]) {
    // (only noted here: the report comes from inside the killing blow, in the middle of the player's own update)
    bus.on('bossDefeated', (e) => {
      const id = e.boss && BOSS_ABILITY[e.boss];
      if (!id || this.won.has(id)) return;
      this.won.add(id);
      const boss = actors().find((a) => a.id === e.enemyId);
      this.due.push({ id, pos: boss ? { ...boss.pos } : null });
    });
  }

  /** The abilities won, for the run save. */
  abilities(): AbilityId[] {
    return [...this.won];
  }

  /** How many mini-bosses that makes, those before a practice start or in a saved run included (hearts.ts). */
  get count(): number {
    return this.won.size;
  }

  /** A practice start that skipped the first `fortsBefore` forts (a closed fort, bossSpawnId −1, has no boss to skip). */
  skip(level: Pick<Level, 'forts'>, fortsBefore: number, player: PowerPlayer): void {
    level.forts.slice(0, Math.min(fortsBefore, ABILITY_ORDER.length)).forEach((f, i) => {
      if (f.bossSpawnId !== -1) this.quietly(ABILITY_ORDER[i], player);
    });
  }

  /** A saved run: the abilities of the bosses it has beaten, and nothing else (`beaten` as `provenWins` left it, runSave.ts). */
  resume(saved: { beaten: readonly { boss?: BossId }[] }, player: PowerPlayer): void {
    for (const { boss } of saved.beaten) {
      const id = boss && BOSS_ABILITY[boss];
      if (id) this.quietly(id, player);
    }
  }

  private quietly(id: AbilityId, player: PowerPlayer): void {
    if (this.won.has(id)) return;
    this.won.add(id);
    player.grantAbility?.(id);
  }

  /** Call once per fixed step, after the sim step (so after the kill's own hit has raised his heart maximum). */
  step(player: PowerPlayer, ctx: () => SimContext): void {
    for (let d = this.due.shift(); d; d = this.due.shift()) {
      player.grantAbility?.(d.id);
      if (player.alive()) player.restore?.(ctx());
      this.bus.emit('abilityUnlocked', { id: d.id, pos: d.pos ?? { ...player.pos } });
    }
  }
}
