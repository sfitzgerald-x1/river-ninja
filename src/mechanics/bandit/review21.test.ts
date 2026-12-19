// K9 — THE KING'S OPENINGS ARE HIS OWN (BANDIT_KING.henchmen.holdInOpenings, the lead's ruling after the bench-standard
// session: decent on 40 seeds 28 → 34 wins, 12 → 5 deaths; henchman pips in his openings 39 → 7): while the King is in a
// stun (a wall or a teeter), a poise break or a recovery, no henchman STARTS a wind-up; one already winding up finishes;
// they keep moving. The hold is asked LIVE of the King: it ends the tick his state leaves the opening (that same tick for
// henchmen that update after him, the next for any before him). Real player + real kit.
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { ascentCampLevel, ASCENT } from './ascent';
import { CAMP, campLevel, kingSpawn } from './arena';
import { isBandit, type BanditActor } from './bandit';
import { fight } from './bots';
import { isKing, type BanditKing, KING_TEST } from './king';
import { at, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const H = BANDIT_KING.henchmen as { holdInOpenings: boolean };
type W = ReturnType<typeof setupReal>;

const henchmen = (w: W) => w.sim.actors.filter((a) => isBandit(a) && a.alive() && a.groupId === CAMP.groupId) as BanditActor[];
const action = (b: BanditActor) => (b as unknown as { debug(): { action: string } }).debug().action;
const runUntil = (w: W, cond: () => boolean, max = 4) => {
  for (let i = 0; i < Math.round(max / DT) && !cond(); i++) w.step();
  return cond();
};
/** A henchman asked to start a swing now (the bench's debug entry runs the real startSwing). */
const tryStart = (w: W, b: BanditActor) => b.debugStartSwing(w.ctx());
/** With the key OFF, the same call starts it: the hold — not the spacing or the tokens — is what refused it. */
const onlyTheHold = (w: W, b: BanditActor) => {
  H.holdInOpenings = false;
  try {
    return tryStart(w, b);
  } finally {
    H.holdInOpenings = true;
  }
};
const poiseBreak = (w: W, k: BanditKing) => {
  for (let i = 0; i < 6 && k.currentState() !== 'stagger'; i++) deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 1, poiseDamage: 60, knockback: 0, heavy: true }));
};

describe('K9: no henchman starts a wind-up while the King is in an opening', () => {
  // the camp before the open-arena ruling (the leash and its reset): KING_TEST.legacyCamp, the bench's "old" side
  beforeEach(() => void (KING_TEST.legacyCamp = true));
  afterEach(() => void (KING_TEST.legacyCamp = false));
  it("each opening — a wall stun, a teeter, a poise break, the throw's release and the recovery of each attack (flurry, charge, chop, throw): a henchman is refused (and only by the hold); a bandit of ANOTHER group is not; the hold ends on the tick his state leaves it", () => {
    const seen: string[] = [];
    // [name, the world, how to open him, the opening it must be]
    type Case = [string, () => W, (w: W, k: BanditKing) => void, (k: BanditKing) => boolean];
    const recoverOf = (a: string) => (k: BanditKing) => k.currentState() === 'recover' && k.debugInfo().attack === a;
    const cases: Case[] = [
      ['the THROW (its release, then its recovery)', () => setupReal([kingSpawn(), ...ring(), other()], at(0, 0, -6), campLevel()), (w, k) => expect(k.debugStartAttack('throw', w.ctx())).toBe(true), (k) => (k.currentState() === 'release' || k.currentState() === 'recover') && k.debugInfo().attack === 'throw'],
      ['recovery after the FLURRY', () => setupReal([kingSpawn(), ...ring(), other()], at(4, 0, 4.2), campLevel()), (w, k) => expect(k.debugStartAttack('flurry', w.ctx())).toBe(true), recoverOf('flurry')],
      ['recovery after the CHOP', () => setupReal([kingSpawn(), ...ring(), other()], at(4, 0, -1), campLevel()), (w, k) => expect(k.debugStartAttack('chop', w.ctx())).toBe(true), recoverOf('chop')],
      ['recovery after a CHARGE on open ground (the player stepped out)', () => setupReal([{ ...kingSpawn(), pos: at(-8, 0, -12), yaw: Math.PI / 2 }, ...ring(), other()], at(4, 0, -12), campLevel()), (w, k) => { expect(k.debugStartAttack('charge', w.ctx())).toBe(true); dodgeOut(w, k, at(4, 0, -8.5)); }, recoverOf('charge')],
      ['a WALL STUN (the east palisade)', () => setupReal([{ ...kingSpawn(), pos: at(2, 0, 2), yaw: Math.PI / 2 }, ...ring(), other()], at(12, 0, 2), campLevel()), (w, k) => { expect(k.debugStartAttack('charge', w.ctx())).toBe(true); dodgeOut(w, k, at(12, 0, 6.5)); }, (k) => k.currentState() === 'stun' && k.wallStunCount > 0],
      ['a TEETER (the river bank)', () => setupReal([{ ...kingSpawn(), pos: at(2, 0, 6), yaw: Math.PI / 2 }, ...ring(), other()], at(ASCENT.bankX - 0.6, 0, 6), ascentCampLevel()), (w, k) => { expect(k.debugStartAttack('charge', w.ctx())).toBe(true); dodgeOut(w, k, at(ASCENT.bankX - 0.8, 0, 10.5)); }, (k) => k.currentState() === 'stun' && k.teeterCount > 0],
      ['a POISE BREAK', () => setupReal([kingSpawn(), ...ring(), other()], at(4, 0, 3.5), campLevel()), (w, k) => poiseBreak(w, k), (k) => k.currentState() === 'stagger'],
    ];
    for (const [name, build, open, isIt] of cases) {
      const w = build();
      w.step(); // squads form; he is forced into the attack before he picks one himself
      const k = w.king();
      open(w, k);
      for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
      expect(runUntil(w, () => k.inOpening(), 5), `${name}: he never opened (state ${k.currentState()})`).toBe(true);
      expect(isIt(k), `${name}: the opening was ${k.currentState()} / ${k.debugInfo().attack}`).toBe(true);
      const state = k.currentState();
      const hench = henchmen(w).find((b) => action(b) === 'none');
      const foreign = w.sim.actors.find((a) => isBandit(a) && a.alive() && a.groupId === 77) as BanditActor;
      expect(hench, `${name}: an idle henchman`).toBeTruthy();
      expect(tryStart(w, hench!), `${name}: a henchman started a wind-up in his ${state}`).toBe(false);
      expect(tryStart(w, foreign), `${name}: a bandit of another group was held`).toBe(true);
      // the hold ends on the tick his state leaves the opening (asked live)
      expect(runUntil(w, () => !k.inOpening(), 3), `${name}: the opening never ended`).toBe(true);
      const free = henchmen(w).find((b) => action(b) === 'none') ?? hench!;
      const startedAtEnd = tryStart(w, free);
      // (if the spacing / tokens refuse it at that instant, the hold is not why: it is free of the hold)
      if (!startedAtEnd) expect(onlyTheHold(w, free)).toBe(false);
      seen.push(`${name} (${state})`);
    }
    console.log(`[k9] refused in: ${seen.join('; ')}`);
    expect(seen.length).toBe(7);
  });

  it("the THROW: from the release's first tick to the recovery's last, no henchman starts a wind-up (a bandit of another group does) — the hold is the damage rule's openings, one predicate", () => {
    const w = setupReal([kingSpawn(), ...ring(), other()], at(0, 0, -6), campLevel());
    w.step();
    const k = w.king();
    expect(k.debugStartAttack('throw', w.ctx())).toBe(true);
    for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
    expect(runUntil(w, () => k.currentState() === 'release', 3)).toBe(true);
    const foreign = w.sim.actors.find((a) => isBandit(a) && a.alive() && a.groupId === 77) as BanditActor;
    expect(tryStart(w, foreign), 'a bandit of another group was held in his release').toBe(true);
    let ticks = 0;
    const states = new Set<string>();
    while (k.currentState() === 'release' || k.currentState() === 'recover') {
      states.add(k.currentState());
      expect(k.inOpening()).toBe(k.isOpen());
      for (const b of henchmen(w)) if (action(b) === 'none') expect(tryStart(w, b), `a henchman started in his ${k.currentState()}`).toBe(false);
      ticks++;
      w.step();
    }
    expect([...states]).toEqual(['release', 'recover']);
    expect(ticks).toBeGreaterThanOrEqual(Math.round((0.25 + 0.5) / DT) - 2);
  });

  it('the refusal is the hold alone: with the key OFF the same henchman starts its wind-up in the same opening', () => {
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    w.step();
    const k = w.king();
    for (let i = 0; i < 20; i++) w.step();
    for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
    poiseBreak(w, k);
    expect(k.inOpening()).toBe(true);
    const b = henchmen(w).find((x) => action(x) === 'none')!;
    expect(tryStart(w, b)).toBe(false);
    expect(onlyTheHold(w, b)).toBe(true);
  });

  it('a wind-up already started FINISHES through his opening and can hit; meanwhile the others keep moving and start nothing', () => {
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.4), campLevel());
    w.step();
    const k = w.king();
    for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
    const swinger = henchmen(w).sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
    Object.assign(swinger.pos, at(w.player.pos.x + 1.2, 0, w.player.pos.z));
    // its wind-up starts while he is NOT in an opening (retried while his own strike's reservations or the tokens refuse it)
    expect(runUntil(w, () => !k.inOpening() && tryStart(w, swinger), 3)).toBe(true);
    w.step();
    poiseBreak(w, k); // he opens while the wind-up runs
    expect(k.inOpening()).toBe(true);
    let hit = false;
    w.sim.events.on('hit', (e) => {
      if (e.attackerId === swinger.id && e.targetId === w.player.id) hit = true;
    });
    const others = henchmen(w).filter((b) => b !== swinger);
    const from = new Map(others.map((b) => [b.id, { ...b.pos }]));
    let reachedActive = false;
    let started = 0;
    while (k.inOpening()) {
      const before = new Map(others.map((b) => [b.id, action(b)]));
      w.step();
      if (action(swinger) === 'active') reachedActive = true;
      for (const b of others) if (before.get(b.id) !== 'windup' && action(b) === 'windup' && k.inOpening()) started++;
    }
    const moved = others.reduce((s, b) => s + distXZ(b.pos, from.get(b.id)!), 0);
    console.log(`[k9] a wind-up begun before his poise break: reached its strike ${reachedActive}, hit ${hit}; the other henchmen moved ${moved.toFixed(2)} m in the break and started ${started} wind-ups`);
    expect(reachedActive).toBe(true);
    expect(hit).toBe(true);
    expect(started).toBe(0);
    expect(moved).toBeGreaterThan(0.5);
  });

  it('after his defeat the remaining henchmen are free at once; a reset clears the hold (he is no longer in an opening)', () => {
    // defeat in an opening
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    w.step();
    const k = w.king();
    for (let i = 0; i < 20; i++) w.step();
    for (const b of w.bandits()) b.notice(w.ctx(), w.player.pos, 'group');
    poiseBreak(w, k);
    expect(k.inOpening()).toBe(true);
    for (let i = 0; i < 60 && k.alive(); i++) deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 100, poiseDamage: 0, knockback: 0 }));
    expect(k.alive()).toBe(false);
    expect(k.inOpening()).toBe(false);
    // a reset from an opening: the player leaves beyond his leash while he recovers
    const w2 = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    w2.step();
    const k2 = w2.king();
    for (let i = 0; i < 20; i++) w2.step();
    poiseBreak(w2, k2);
    expect(k2.inOpening()).toBe(true);
    Object.assign(w2.player.pos, at(0, 0, -60));
    runUntil(w2, () => !k2.inOpening(), 2);
    expect(k2.inOpening()).toBe(false);
  });

  it('ONE King per group: a second King live in the sim is a duplicate — a dev-time error naming both (inert either way; review22 has the rest)', () => {
    const w = setupReal([kingSpawn(), { ...kingSpawn(), id: 901, pos: at(-4, 0, 6) }, ...ring()], at(0, 0, -6), campLevel());
    expect(() => {
      for (let i = 0; i < 5; i++) w.step();
    }).toThrow(/second live Bandit King \(the group's King is 900\) 901 in group/);
  });

  it("with the key OFF the fight is byte-identical to main's (pinned fingerprints of three seeded fights, per platform)", () => {
    H.holdInOpenings = false;
    try {
      // Pinned on the K9.2 bench (the fingerprint runs the bench bots: a bench change re-pins it) and checked equal to the
      // same bench driving main's own game files (bandit.ts / common.ts / king.ts without the K9 pick), on main b2ae0b5c.
      // A 60 s fight is chaotic: the last bit of a float differs between platforms, so the pins are PER PLATFORM —
      // darwin-arm64 measured locally (main 0f58765, 32ca1d13 and b2ae0b5c all give the same values, with and without
      // the pick's game files); linux-x64 from CI (PR #216, run 50373050804: decent seed 2 differs, the others match).
      // Another platform checks only that the fight replays identically and logs its values.
      // A platform pin is evidence about THIS TEST, not about the game: it says the key-off path equals main's on that
      // machine. A failure prints all three computed values, so a new platform or node bump is a one-line re-pin — but
      // check first that main's own game files give the same values there (the proof used for linux-x64).
      const PINS: Record<string, readonly [string, string, string]> = {
        // K-RESUME re-pinned the spam fight: it ends on the player's death tick, where a henchman now stands down (walks
        // home) instead of closing on the body — per-tick traces identical to K9.4's through all 905 earlier ticks
        'darwin-arm64': ['245c2d04', 'c89683d4', SPAM_PIN],
        'linux-x64': ['245c2d04', '5d5bd136', SPAM_PIN],
      };
      const got = [fingerprint('decent', 1, 60), fingerprint('decent', 2, 60), fingerprint('spam', 1, 30)] as const;
      const pins = PINS[PLATFORM];
      if (pins) expect(got, `key-off fingerprints on ${PLATFORM}: [${got.map((g) => `'${g}'`).join(', ')}] (pinned [${pins.join(', ')}])`).toEqual(pins);
      else {
        console.log(`[k9] key-off fingerprints on ${PLATFORM}: ${got.join(' ')} (no pins for this platform)`);
        expect(fingerprint('decent', 2, 60)).toBe(got[1]);
      }
    } finally {
      H.holdInOpenings = true;
    }
  }, 180_000);
});

/** Three henchmen standing near the King (his group: adopted). */
function ring() {
  return [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.kingPos.x - 3 + i * 3, 0, CAMP.kingPos.z + 3), Math.PI, { groupId: CAMP.groupId }));
}
/** A bandit of another group (not his), beside the player's usual spot. */
function other() {
  return spawn(777, at(-4, 0, -4), 0, { groupId: 77 });
}
/** Once his charge is locked, the player is moved out of the lane (a sidestep). */
function dodgeOut(w: W, k: BanditKing, to: { x: number; y: number; z: number }) {
  runUntil(w, () => k.currentState() === 'charge', 2);
  Object.assign(w.player.pos, to);
}
/** A per-step hash of the King, his henchmen and the player through a seeded bench fight. */
/** The spam fight's pin (it ends on the player's death tick: K9.4 137f7348, K-RESUME 5a7659f1). */
const SPAM_PIN = '5a7659f1';
const PLATFORM = (() => {
  const pr = (globalThis as unknown as { process?: { platform?: string; arch?: string } }).process;
  return `${pr?.platform ?? '?'}-${pr?.arch ?? '?'}`;
})();
function fingerprint(kind: 'decent' | 'spam', seed: number, secs: number): string {
  let h = 2166136261 >>> 0;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  };
  fight(kind, seed, {
    camp: 'ascent',
    maxTime: secs,
    onStep: (w) => {
      for (const a of w.sim.actors) {
        if (isKing(a)) mix(`K${a.currentState()}${a.pos.x.toFixed(3)},${a.pos.z.toFixed(3)},${a.hp().toFixed(2)}`);
        else if (isBandit(a)) mix(`B${a.id}${(a as unknown as { debug(): { action: string } }).debug().action}${a.pos.x.toFixed(3)},${a.pos.z.toFixed(3)}`);
      }
      mix(`P${w.player.pos.x.toFixed(3)},${w.player.pos.z.toFixed(3)},${w.player.hp()}`);
    },
  });
  return h.toString(16);
}
