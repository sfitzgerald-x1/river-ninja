// "STRUCK FROM BEYOND HIS LEASH, HE COMES" — owned by the mechanics lead. One rule for every guard with a leash (the heavies
// first; bandits, the ronin on a path, the whites, the sorcerer as they take it up). Until 2026-12-24 each class held its own
// leash and stood at its end while the player wore him down from a step beyond it: the Arena Audit found 27 such places
// round the summer heavy, up to 7.2 health in half a minute from every start (docs/mechanics/hunt-the-player.md).
//
// THE RULE (the captain, for the user's "he should keep after me"):
//   - A blow of the player's that lands while the PLAYER stands beyond the guard's leash, measured from the guard's post,
//     stretches that leash to `factor` times its length for `after` s. Every such blow begins the `after` s again.
//   - When they are over he walks home as he does today.
//   - A blow from beyond the stretched leash AND beyond his own reach from there costs him nothing: he cannot answer it,
//     so it is not taken (`outOfAnswer`). `reach` is how far his longest attack carries from where he stands: a player
//     who stands a step past the stretched leash, in front of a guard at its end, is in his reach and his blows count.
//
// WHAT THIS FILE DOES NOT DECIDE, and every class keeps as it is (the captain's three limits):
//   1. A gate, a seal or a guard box that holds him today holds him still: the class clamps to those AFTER asking here.
//   2. He does not walk into another group's fight: the class's own separation and the battles' edges come after this too.
//   3. Nothing here touches healing: on the way home he heals no faster than now.
// A guard in a battle is held by the battle's ground, not by a leash, and does not ask here.

/** First guesses, for one count per class that takes the rule up. */
export const LEASH_STRETCH = {
  /** the stretched leash, in lengths of his own */
  factor: 2,
  /** s the stretch lasts after the last blow from beyond his leash */
  after: 6,
} as const;

/** One guard's stretch. Make one per guard; `reset` it when he is put back or loaded. */
export class LeashStretch {
  private until = -Infinity;

  /**
   * A blow of the player's has landed on him. `playerFromPost`: the PLAYER's distance from the guard's post, in plan, m.
   * `base`: his leash as his class holds it today. `reach`: m his longest attack carries (0: none given). Returns whether
   * the blow counts: false if the player stands beyond the stretched leash and his reach from it, where nothing of his
   * can answer.
   */
  struck(now: number, playerFromPost: number, base: number, reach = 0): boolean {
    if (outOfAnswer(playerFromPost, base, reach)) return false;
    if (playerFromPost > base) this.until = now + LEASH_STRETCH.after;
    return true;
  }

  /** The leash in force now: his own, or the stretched one while a blow from beyond it is fresh. */
  leash(now: number, base: number): number {
    return this.stretched(now) ? base * LEASH_STRETCH.factor : base;
  }

  /** Is the stretch on? (for a class that shows or logs it) */
  stretched(now: number): boolean {
    return now < this.until;
  }

  /** He was put back, or the level was loaded: no stretch. */
  reset(): void {
    this.until = -Infinity;
  }
}

/** Does the player stand beyond even the stretched leash and the guard's `reach` from its end? A blow from there costs
 *  the guard nothing. */
export function outOfAnswer(playerFromPost: number, base: number, reach = 0): boolean {
  return playerFromPost > base * LEASH_STRETCH.factor + reach;
}
