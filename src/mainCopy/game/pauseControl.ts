/**
 * One place decides pause for the keys (Tab / P / Esc) and the mouse lock alike (user: "the esc menu"; Sol, #418),
 * whichever event arrives first.
 * - The same lifecycle guard for both paths (`allowed`): no pause before the start, after the run, through the fall or
 *   the respawn swipe.
 * - A lock change that pauses / resumes swallows the key toggle that arrives with it (Esc's own keydown after the
 *   browser released the lock, a key repeat, a P queued for the next fixed step), so the two never undo each other.
 * - A menu opened by a key while the mouse is captured frees the mouse (so the menu's links are clickable), and that
 *   release is ours: it is not another pause. Other deliberate releases (the debug picker) mark theirs with `ownUnlock`.
 */
export interface PauseDeps {
  /** May the game pause / resume now (a run is live: not booting, ended, falling or mid respawn swipe)? */
  allowed(): boolean;
  /** Is the mouse captured right now? */
  locked(): boolean;
  /** Release the mouse (document.exitPointerLock). */
  exitLock(): void;
  /** Milliseconds, monotonic (performance.now). */
  now(): number;
}

export const LOCK_SETTLE_MS = 300;

export class PauseControl {
  paused = false;
  private unlockIsOurs = false;
  private settleUntil = -Infinity;

  constructor(private readonly deps: PauseDeps) {}

  /** The next lock release is deliberate (a menu, the debug picker): don't treat it as Esc. */
  ownUnlock(): void {
    this.unlockIsOurs = true;
  }

  /** A pause key was pressed (sampled in the fixed step). */
  key(): void {
    if (!this.deps.allowed() || this.deps.now() < this.settleUntil) return;
    this.set(!this.paused, true);
  }

  /** document 'pointerlockchange'. */
  lockChanged(): void {
    const ours = this.unlockIsOurs;
    this.unlockIsOurs = false;
    if (!this.deps.allowed()) return;
    const locked = this.deps.locked();
    if (!locked && !ours && !this.paused) this.set(true, false); // Esc released the mouse: open the menu
    else if (locked && this.paused) this.set(false, false); // clicked back into the view: resume
    else return;
    this.settleUntil = this.deps.now() + LOCK_SETTLE_MS;
  }

  private set(v: boolean, viaKey: boolean): void {
    if (this.paused === v) return;
    this.paused = v;
    if (v && viaKey && this.deps.locked()) {
      this.unlockIsOurs = true;
      this.deps.exitLock();
    }
  }
}
