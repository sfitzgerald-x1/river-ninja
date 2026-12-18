// Fort gate controller (owned by the captain). One owner for PhysicsWorld.setDynamicSolids.
// On bossEngaged the fort's `gate` box becomes a dynamic solid as soon as no actor body overlaps it
// (retried each step, so nobody is crushed); on bossDefeated / bossDisengaged it is removed.
import type { Fort, Solid } from './contract';
import { boxesOverlap } from './math';
import type { Sim } from './sim';

export class GateController {
  private closing = new Set<number>();
  private closed = new Map<number, Solid>();
  private nextSolidId = 900_000;

  constructor(private readonly sim: Sim) {
    const ev = sim.events;
    ev.on('bossEngaged', (e) => {
      const f = this.fort(e.fortId);
      if (f?.gate && !this.closed.has(f.id)) this.closing.add(f.id);
    });
    const open = (fortId: number) => {
      this.closing.delete(fortId);
      if (this.closed.delete(fortId)) {
        this.apply();
        ev.emit('gate', { fortId, closed: false });
      }
    };
    ev.on('bossDefeated', (e) => open(e.fortId));
    ev.on('bossDisengaged', (e) => open(e.fortId));
  }

  /** Call once per sim step (after Sim.step). */
  step(): void {
    if (!this.closing.size) return;
    for (const id of [...this.closing]) {
      const f = this.fort(id);
      if (!f?.gate) {
        this.closing.delete(id);
        continue;
      }
      const blocked = this.sim.actors.some((a) => a.alive() && boxesOverlap(a.bounds(), f.gate!));
      if (blocked) continue;
      this.closing.delete(id);
      this.closed.set(id, { id: this.nextSolidId++, box: f.gate, material: 'wood', tag: 'gate', group: f.id });
      this.apply();
      this.sim.events.emit('gate', { fortId: id, closed: true });
    }
  }

  isClosed(fortId: number): boolean {
    return this.closed.has(fortId);
  }

  private apply(): void {
    this.sim.physics.setDynamicSolids([...this.closed.values()]);
  }

  private fort(id: number): Fort | undefined {
    return this.sim.level.forts.find((f) => f.id === id);
  }
}
