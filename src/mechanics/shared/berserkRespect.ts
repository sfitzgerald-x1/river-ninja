// BERSERK AND THE STRONG SINGLE ENEMIES. The user, 2026-12-23: "when you use berserk on a mini boss enemy, it should try to avoid you
// some - you should be able to get some hits off, but if you land more than half its health, the enemy should flee until berserk is
// done. Its really easy to solo a berserker with one berserk charge, this trivializes them after the 1st boss fight." And: "standard
// enemies dont avoid you as much, but things like ronins, berserkers, sorceror/ess, blue knights (any I might have missed) should have
// the flee mechanic". The four bosses are not meant, nor are Fire and Phase.
//
// ONE RULE, kept here; each class follows it in its own way (docs/mechanics/berserk-respect.md says how each gives ground and breaks
// away, and where to). This file only answers WHAT HE IS DOING ABOUT THE PLAYER'S BERSERK right now:
//   'none'  the rule does not apply: his class is not on the list, the player is not in Berserk, or he does not know of him;
//   'wary'  Berserk runs: he gives ground and begins no attack of his own, but he is slower than the player, so blows land;
//   'away'  this Berserk has cost him more than half of his FULL health: he breaks away and keeps his distance until it ends.
// When Berserk ends he is 'none' again and fights on with the health he has left. Nothing here heals him.
import type { Actor } from '../../core/contract';

export const BERSERK_RESPECT = {
  /** The classes that follow the rule. A class adds its word in the LAST commit of its own change, after its count (as with a battle's
   *  ready list): without its word a class is 'none' always, and its fights are step for step what they were. */
  classes: new Set<string>(['berserker', 'wanderer', 'heavy', 'lieutenant', 'sorceress', 'sorcerer']) as ReadonlySet<string>,
  /** Of his full health: more than this lost to ONE Berserk and he breaks away. The user's number. */
  share: 0.5,
  /** WARY. He backs away from the player no faster than this (m/s; the player runs 8.5), and never begins an attack. * */
  giveGround: 5,
  /** AWAY. The distance he keeps from the player (m) *, and the longest he may be out of the player's picture (s). */
  keep: 9,
  unseen: 1,
} as const;

export type Respect = 'none' | 'wary' | 'away';

/** Is `a` in Berserk right now (its published view state)? */
export const inBerserk = (a: Actor | null | undefined): boolean => !!a && !!(a.view() as { berserk?: boolean }).berserk;

/** One enemy's answer to the player's Berserk. `step` once every update before he decides anything; `took` for every hit that costs
 *  him health. `follows` is for tests: by default it is his class's word on the list. */
export class BerserkRespect {
  private lost = 0;
  private running = false;
  private now: Respect = 'none';

  constructor(
    private readonly full: number,
    cls: string,
    private readonly follows: boolean = BERSERK_RESPECT.classes.has(cls),
  ) {}

  /** `berserk`: is the player he fights in Berserk this step (`inBerserk`). `aware`: does he know of him (an unaware one is 'none':
   *  a blow from hiding is the player's to keep). */
  step(berserk: boolean, aware: boolean): Respect {
    if (berserk && !this.running) this.lost = 0; // a new Berserk: its own count
    this.running = berserk;
    if (!this.follows || !berserk || !aware) return (this.now = 'none');
    // (once away he stays away until this Berserk ends, whatever comes after)
    return (this.now = this.now === 'away' || this.lost > this.full * BERSERK_RESPECT.share ? 'away' : 'wary');
  }

  /** Health a hit took from him, after his own reductions. Counts only while Berserk runs. */
  took(amount: number): void {
    if (this.running && amount > 0) this.lost += amount;
  }

  state(): Respect {
    return this.now;
  }

  /** What this Berserk has cost him so far (for tests and the count). */
  cost(): number {
    return this.lost;
  }
}
