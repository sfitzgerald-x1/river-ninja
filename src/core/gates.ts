// Fort gate controller (owned by the captain). One owner for PhysicsWorld.setDynamicSolids.
// On bossEngaged the fort's `gate` box becomes a dynamic solid as soon as no actor body overlaps it
// (retried each step, so nobody is crushed); on bossDefeated / bossDisengaged it is removed.
// Run arenas: each fort's `seal` boxes are solid from construction (level load) until that fort's boss is defeated,
// then removed for good (`gate` event with seal: true).
import type { Fort, Solid } from './contract';
import { boxesOverlap } from './math';
import type { Sim } from './sim';

export class GateController {
  private closing = new Set<number>();
  private closed = new Map<number, Solid>();
  private sealed = new Map<number, Solid[]>();
  private nextSolidId = 900_000;

  constructor(private readonly sim: Sim) {
    const ev = sim.events;
    for (const f of sim.level.forts)
      if (f.seal?.length)
        this.sealed.set(f.id, f.seal.map((box) => ({ id: this.nextSolidId++, box, material: 'stone', tag: 'seal', group: f.id })));
    if (this.sealed.size) this.apply();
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
    ev.on('bossDefeated', (e) => {
      open(e.fortId);
      if (this.sealed.delete(e.fortId)) {
        this.apply();
        ev.emit('gate', { fortId: e.fortId, closed: false, seal: true });
      }
    });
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

  /** Is this run arena's way onward still sealed (its boss not yet defeated)? */
  isSealed(fortId: number): boolean {
    return this.sealed.has(fortId);
  }

  private apply(): void {
    const list: Solid[] = [];
    for (const s of this.sealed.values()) list.push(...s);
    list.push(...this.closed.values());
    this.sim.physics.setDynamicSolids(list);
  }

  private fort(id: number): Fort | undefined {
    return this.sim.level.forts.find((f) => f.id === id);
  }
}
