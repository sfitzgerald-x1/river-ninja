// The perf page's scripted key presses, as a small state machine over the game's keyboard events (DOM-free: the page
// passes a `send` that dispatches KeyboardEvents; tests pass a recorder).
import { codeHeldAt, keyGroups, type KeyPress } from './params';

export class KeyScript {
  private readonly groups: ReturnType<typeof keyGroups>;
  private readonly down: boolean[];
  private t0 = -1;
  private stopped = false;
  /** rising edges sent (one per merged action press) */
  presses = 0;
  constructor(
    keys: readonly KeyPress[],
    private readonly send: (type: 'keydown' | 'keyup', code: string) => void,
  ) {
    this.groups = keyGroups(keys);
    this.down = this.groups.map(() => false);
  }
  /** Sim time when the key clock started (the first step gameplay accepted input), or −1. */
  get clockStart(): number {
    return this.t0;
  }
  /** Before one fixed step that starts at SIM time `t` (sim.time: scaled by hit-stop / slow motion — the clock press
   *  times are written in); `ready` = gameplay accepts input (the player is out of the spawn-in). A no-op once stopped. */
  step(t: number, ready: boolean): void {
    if (this.stopped || !this.groups.length) return;
    if (this.t0 < 0) {
      if (!ready) return;
      this.t0 = t;
    }
    for (let i = 0; i < this.groups.length; i++) {
      const d = codeHeldAt(this.groups[i], t - this.t0);
      if (d === this.down[i]) continue;
      this.down[i] = d;
      this.send(d ? 'keydown' : 'keyup', this.groups[i].code);
      if (d) this.presses++;
    }
  }
  /** Stop for good FIRST (a later step sends nothing), then release every key still held. Idempotent. */
  stop(): void {
    this.stopped = true;
    for (let i = 0; i < this.groups.length; i++)
      if (this.down[i]) {
        this.down[i] = false;
        this.send('keyup', this.groups[i].code);
      }
  }
}
