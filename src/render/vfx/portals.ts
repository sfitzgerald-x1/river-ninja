import type { GameEvents } from '../../core/contract';

/** Per-cast exits (Ronin slots 0/1/2). Both warning paint and lock-on must
 * resolve duplicates and out-of-order feint cancellations the same way. */
export class PortalWarnings {
  private open = new Map<number, number>();
  private cancelled = new Map<number, number>();

  teleport({ actorId, phase, portalId = 0 }: GameEvents['teleport']) {
    if (phase === 'vanish') {
      this.end(actorId);
      return true;
    }
    const bit = 1 << portalId;
    if ((this.cancelled.get(actorId) ?? 0) & bit) return false;
    this.open.set(actorId, (this.open.get(actorId) ?? 0) | bit);
    return true;
  }

  cancel({ actorId, portalId = 0, reason }: GameEvents['teleportCancelled']) {
    if (reason === 'feint') {
      this.cancelled.set(actorId, (this.cancelled.get(actorId) ?? 0) | (1 << portalId));
    }
    this.close(actorId, portalId);
  }

  close(id: number, portalId: number) {
    const exits = (this.open.get(id) ?? 0) & ~(1 << portalId);
    if (exits) this.open.set(id, exits);
    else this.open.delete(id);
  }

  multiple(id: number) {
    const exits = this.open.get(id) ?? 0;
    return (exits & (exits - 1)) !== 0;
  }

  end(id: number) { this.open.delete(id); this.cancelled.delete(id); }
  clear() { this.open.clear(); this.cancelled.clear(); }
}
