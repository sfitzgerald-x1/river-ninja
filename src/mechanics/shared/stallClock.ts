// A LEADER WHO CANNOT ATTACK FROM WHERE HE STANDS MOVES ON (the Lead, 25 Dec).
// Summer's sorcerer stood 145 s by the river's small bridge with a cast due: "sight" for a few seconds, then one step of "line", which was not one of his
// clock's reasons and set it back to nought; and when it did fire, his search found no place in the player's picture and nothing happened. Autumn's Lady
// stood the same way for "his picture". Both are this: a clock that a change of reason sets back, and a move that may fail without anything following.
//
// THE RULE (a leader's bound: from losing the player to his next warning, 9.3 s at the most, wherever the player stands on the season's ground):
//  - the clock RUNS while an attack is due and his reason for not beginning it is one about WHERE HE STANDS (his class says which: no line, no sight, not in
//    the player's picture, under a canopy, no spell that reaches);
//  - it PAUSES, without going back, on any other reason (the shared turn is somebody else's, a pause he owes), and while no attack is due;
//  - only a WARNING HE OPENS sets it back, and with it the count of attempts;
//  - each time it fires it counts one ATTEMPT more, so the class can widen its search: 1, a place with his line inside the player's picture; from 2 on, the
//    place with his line nearest the middle of that picture, from where he begins only what shows its warning in the picture.
// It knows nothing of places, pictures or spells: no three, no physics, no class. A class that never steps it is unchanged.

export const STALL = {
  /** s standing where he cannot attack before he moves on. */
  after: 2,
  /** s from his first stalled step at which he moves on whatever the count says (the steps between two stalled ones are not counted in `after`). */
  outer: 4,
} as const;

export class StallClock {
  /** s stalled since the clock last fired or was set back */
  private stalledFor = 0;
  /** s since the first stalled step of this run, pauses included (null: not stalled since) */
  private since: number | null = null;
  private tries = 0;

  constructor(private readonly after: number = STALL.after, private readonly outer: number = STALL.outer) {}

  /** One step. `due`: an attack of his is due. `standing`: his reason for not beginning it is one about where he stands. `opened`: he opened a warning in this
   *  step. → true in the step he is to move on; `attempt` then says the how-manyeth time since his last warning. */
  step(dt: number, due: boolean, standing: boolean, opened: boolean): boolean {
    if (opened) {
      this.reset();
      return false;
    }
    if (this.since !== null) this.since += dt;
    if (!due || !standing) return false; // (paused: nothing goes back)
    if (this.since === null) this.since = dt;
    this.stalledFor += dt;
    if (this.stalledFor < this.after - 1e-9 && this.since < this.outer - 1e-9) return false;
    this.stalledFor = 0;
    this.since = null;
    this.tries++;
    return true;
  }
  /** How many times it has fired since his last warning (0: not yet). */
  get attempt(): number {
    return this.tries;
  }
  /** s stalled toward the next firing (for a class's own log). */
  get waited(): number {
    return this.stalledFor;
  }
  /** He opened a warning, fell, or left the fight: as new. */
  reset(): void {
    this.stalledFor = 0;
    this.since = null;
    this.tries = 0;
  }
}
