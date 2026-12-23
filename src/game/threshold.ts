// The full heal at a barred gate's threshold (contract: BarredGate.heal, GameEvents.barredGate / gateHeal). Owned by the captain.
// User design: "before the shogun, and only the shogun, you should get a full heal". While a gate that carries a `heal` box
// is lifted (live, or restored on a resume), the Shogun behind it still lives and no boss fight is in progress, a living, grounded
// player whose feet are inside the box and whose hp is below his current max is set to that max, and `gateHeal` tells VFX and
// the HUD. At full hp nothing happens. It is not saved and not used up; it never runs during a load or a spawn-in.
// HEARTS ONLY: it heals through the player's `heal` (as the ink caches do), never `restore`, which would also refill his
// shurikens and ability charges.
import type { Actor, GameEvents, Level } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';

export interface ThresholdPlayer extends Actor {
  heal?(pips: number): number;
}
/** What the game knows of this step. */
export interface ThresholdState {
  grounded: boolean;
  /** Loading, in the ink swipe of a spawn, or in the death beat: nothing heals. */
  spawning: boolean;
  /** `BossFights.inFight`: a boss engaged anywhere, or he stands in a living boss's courtyard. */
  inFight: boolean;
  /** Forts whose boss is beaten (`BossFights.beaten`). */
  beaten: { has(fortId: number): boolean };
}
interface Bus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}
interface Ground {
  groundHeight(x: number, z: number, fromY?: number): { y: number };
}

/** Plan distance between two boxes (0 = they touch or overlap). */
const apart = (a: Box3, b: Box3): number => Math.hypot(Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0), Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0));

export class ThresholdHeal {
  private readonly gates: { id: number; box: Box3; pos: Vec3; fortId: number }[] = [];
  private readonly lifted = new Set<number>();

  /** Build it BEFORE the barred gates' controller applies a saved run: it learns of every lift from `barredGate` alone. */
  constructor(level: Pick<Level, 'barredGates' | 'forts' | 'spawns'>, private readonly bus: Bus, ground: Ground) {
    const shoguns = level.forts.filter((f) => level.spawns.enemies.some((e) => e.id === f.bossSpawnId && e.kind === 'shogun' && (e.boss ?? 'shogun') === 'shogun'));
    for (const g of level.barredGates ?? []) {
      if (!g.heal || !shoguns.length) continue;
      const box = g.heal;
      // the Shogun behind the gate: his fort is the one whose courtyard lies nearest the threshold
      const fort = shoguns.reduce((m, f) => (apart(f.courtyard, box) < apart(m.courtyard, box) ? f : m));
      const x = (box.min.x + box.max.x) / 2;
      const z = (box.min.z + box.max.z) / 2;
      this.gates.push({ id: g.id, box, pos: { x, y: ground.groundHeight(x, z, box.max.y).y, z }, fortId: fort.id });
    }
    if (!this.gates.length) return;
    bus.on('barredGate', (e) => void this.lifted.add(e.gateId));
    bus.on('worldReset', (e) => e.shut.forEach((id) => this.lifted.delete(id))); // (barred again: it heals again once it lifts)
  }

  /** Call once per fixed step, after the sim step, the pickups, the bells and the gates' lifts. Returns the whole pips
   *  healed this step (0 = nothing happened). */
  step(player: ThresholdPlayer, s: ThresholdState): number {
    if (!this.lifted.size || s.spawning || !s.grounded || s.inFight || !player.alive()) return 0;
    const p = player.pos;
    for (const g of this.gates) {
      const b = g.box;
      if (!this.lifted.has(g.id) || s.beaten.has(g.fortId)) continue;
      if (p.x < b.min.x || p.x > b.max.x || p.y < b.min.y || p.y > b.max.y || p.z < b.min.z || p.z > b.max.z) continue;
      const amount = player.heal?.(player.maxHp() - player.hp()) ?? 0;
      if (!(amount > 0)) continue; // (full)
      this.bus.emit('gateHeal', { gateId: g.id, pos: { ...g.pos }, amount });
      return amount;
    }
    return 0;
  }
}
