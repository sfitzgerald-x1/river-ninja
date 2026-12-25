import type { Vec3 } from '../../core/math';

/**
 * WHERE THE PLAYER WAS A STEP AGO, for one who slept meanwhile. Most classes keep the place they last looked at him and take a leap of more
 * than `respawnJump` from there for a respawn: target lost. One who sleeps (Actor.canSleep) is not updated far off and does not look, so
 * that place grows old: alerted out of his sleep he took the way the player had gone meanwhile for a leap, and lost him in the same step.
 *
 * So his place is noted on every step slept through, as a look would have done, and nothing else: at his next look he judges by it, step
 * for step like one who was awake, a real respawn in the very step of the alarm included. Whoever is awake judges as ever, also after a
 * while without a look (stunned, thrown down).
 */
export class LastLook {
  private lookedAt = -Infinity;
  private restedAt = -Infinity;
  /** his place on the step last asked about, if that one sleeps, and on the last step really slept through */
  private readonly noted: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly slept: Vec3 = { x: 0, y: 0, z: 0 };
  private hasNoted = false;
  private missed = false;

  /** Once a step, from canSleep, with its answer. `at`: where the player is; null when a look would not note it (he is dead, or this one lies in wait). */
  asked(time: number, sleeps: boolean, at: Vec3 | null): void {
    this.settle(time);
    this.restedAt = sleeps ? time : -Infinity;
    if (sleeps && at) {
      copy(this.noted, at);
      this.hasNoted = true;
    }
  }
  /** He looks (or his class notes the place itself). His place by the last step slept through since the look before, or null: the class's own counts. */
  look(time: number): Vec3 | null {
    this.settle(time); // (also if nobody has asked on this step)
    const at = this.missed ? this.slept : null;
    this.missed = this.hasNoted = false;
    this.lookedAt = time;
    return at;
  }
  /** Asleep on an earlier step, and it did go by without a look? (Near him a sleeper is updated all the same.) */
  private settle(time: number): void {
    if (!this.hasNoted || this.restedAt >= time || this.lookedAt >= this.restedAt) return;
    copy(this.slept, this.noted);
    this.missed = true;
  }
}

function copy(to: Vec3, from: Vec3): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}
