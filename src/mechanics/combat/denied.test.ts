// DENIED PRESSES (GameEvents.abilityDenied, the captain's contract #322): an UNLOCKED power's press that is refused emits
// exactly one `abilityDenied { ability, reason }` — nothing is spent and nothing else changes; a press that acts emits
// nothing; a LOCKED power's press emits abilityLocked only. Real player and kit, presses through scriptedInput only.
import { describe, expect, it } from 'vitest';
import type { AbilityId, Action, GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { AT, makeArena, stepAt, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const KEY: Record<AbilityId, Action> = { berserk: 'ability1' as Action, fire: 'ability2' as Action, phase: 'ability3' as Action };
const IDS: AbilityId[] = ['berserk', 'fire', 'phase'];
const FWD = 'forward' as Action;
const arena = (grant: AbilityId[] = IDS, level?: Parameters<typeof makeArena>[4]) => {
  const w = makeArena(real, AT(-20, 0), 0, [], level);
  w.settle();
  for (const id of grant) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
const DENIED = 'abilityDenied' satisfies keyof GameEvents;
const denied = (w: Arena) => w.events(DENIED).map((e) => `${(e as { ability: string }).ability}:${(e as { reason: string }).reason}`);
const used = (w: Arena, id: AbilityId) => w.events('abilityUsed').filter((e) => (e as { id: string }).id === id).length;
const press = (w: Arena, id: AbilityId, down: Action[] = [], after = 20) => {
  w.step(w.input(down, [KEY[id]]));
  w.step(w.input(down), after);
};
const hurt = (w: Arena, damage: number) =>
  deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'swipe', damage, knockback: 4, heavy: true, poiseDamage: 50 }));

describe('abilityDenied: one event per refused press, with its reason', () => {
  it('a press that acts emits nothing (X, R, F step, F vanish)', () => {
    const w = arena();
    press(w, 'berserk');
    press(w, 'fire', [], 40);
    press(w, 'phase', [FWD], 40);
    w.step(emptyInput(), 40);
    press(w, 'phase', [], 10);
    expect(used(w, 'berserk') + used(w, 'fire') + used(w, 'phase')).toBe(4);
    expect(denied(w)).toEqual([]);
  });
  it("BERSERK: running already → 'state'; on its cooldown → 'cooldown'; hurt → 'state'", () => {
    const w = arena();
    press(w, 'berserk', [], 5);
    press(w, 'berserk', [], 5);
    expect(denied(w)).toEqual(['berserk:state']);
    w.step(emptyInput(), stepAt(ABILITY.berserk.duration));
    w.clear();
    press(w, 'berserk', [], 5);
    expect(denied(w)).toEqual(['berserk:cooldown']);
    const h = arena();
    hurt(h, 1);
    h.step();
    expect(h.m.mode).toBe('hurt');
    press(h, 'berserk', [], 3);
    expect(denied(h)).toEqual(['berserk:state']);
    expect(used(h, 'berserk')).toBe(0);
  });
  it("FIRE: no charge left → 'cooldown' (once for a 2 s hold); inside the gap between casts → 'cooldown'; a cast under way → 'state'; busy past its buffer → 'state'; hurt → 'state'", () => {
    const w = arena();
    for (let k = 0; k < ABILITY.fire.charges; k++) press(w, 'fire', [], 40);
    expect(used(w, 'fire')).toBe(ABILITY.fire.charges);
    w.clear();
    w.step(w.input([KEY.fire], [KEY.fire]));
    w.step(w.input([KEY.fire]), stepAt(2));
    w.step(w.input([], [], [KEY.fire]));
    w.step(emptyInput(), 3);
    expect(denied(w)).toEqual(['fire:cooldown']);
    // the gap between casts: a fresh arena, two taps 0.2 s apart
    const g = arena();
    press(g, 'fire', [], stepAt(0.2));
    g.clear();
    press(g, 'fire', [], 20);
    expect(denied(g)).toEqual(['fire:cooldown']);
    // a cast under way (the press tick after a held press)
    const c = arena();
    c.step(c.input([KEY.fire], [KEY.fire]));
    c.step(c.input([KEY.fire]));
    c.step(c.input([KEY.fire], [KEY.fire]));
    c.step(c.input([], [], [KEY.fire]), 30);
    expect(denied(c)).toEqual(['fire:state']);
    // busy: a swing's first tick, longer than the 0.15 s buffer
    const s = arena();
    s.step(s.input([], ['attack' as Action]));
    s.step(emptyInput());
    press(s, 'fire', [], 40);
    expect(denied(s).length + used(s, 'fire')).toBe(1);
    const h = arena();
    hurt(h, 1);
    h.step();
    press(h, 'fire', [], 3);
    expect(denied(h)).toEqual(['fire:state']);
  });
  it('FIRE pressed at every tick of a swing: each press ends in exactly one outcome (cast or denied), never both or none', () => {
    let buffered = 0;
    for (let at = 1; at <= 40; at++) {
      const w = arena();
      w.step(w.input([], ['attack' as Action]));
      w.step(emptyInput(), at);
      w.clear();
      press(w, 'fire', [], 60);
      const n = denied(w).length + used(w, 'fire');
      expect(n, `pressed ${at} ticks into the swing`).toBe(1);
      if (used(w, 'fire') === 1) buffered++;
    }
    expect(buffered).toBeGreaterThan(0);
  });
  it("PHASE: a wall 1 m ahead → 'geometry' (the motor's reason); the step's lockout → 'cooldown'; the still form running → 'state'; its charge spent → 'cooldown'; hurt / dead → 'state'", () => {
    const g = arena(IDS, (l) => l.solids.push(wall(9997, -23, 0, 1.0, -17, 4, 1.4) as never));
    press(g, 'phase', [FWD], 5);
    expect(denied(g)).toEqual(['phase:geometry']);
    expect(used(g, 'phase')).toBe(0);
    const w = arena();
    w.step(w.input([FWD], [KEY.phase]));
    w.step(w.input([FWD]), 5);
    w.step(w.input([FWD], [KEY.phase]));
    w.step(w.input([FWD]), 5);
    expect(used(w, 'phase')).toBe(1);
    expect(denied(w)).toEqual(['phase:cooldown']);
    const v = arena();
    press(v, 'phase', [], 10);
    press(v, 'phase', [], 10);
    expect(denied(v)).toEqual(['phase:state']);
    v.tap('attack' as Action);
    v.step(emptyInput(), 30);
    v.clear();
    press(v, 'phase', [], 10);
    expect(denied(v)).toEqual(['phase:cooldown']);
    const h = arena();
    hurt(h, 1);
    h.step();
    press(h, 'phase', [FWD], 3);
    expect(denied(h)).toEqual(['phase:state']);
    const d = arena();
    hurt(d, 999);
    d.step(emptyInput(), 3);
    expect(d.m.mode).toBe('dead');
    press(d, 'phase', [], 3);
    press(d, 'fire', [], 3);
    press(d, 'berserk', [], 3);
    expect(denied(d)).toEqual(['phase:state', 'fire:state', 'berserk:state']);
  });
  // THE RULE (the movement reviewer's R23, ruled by the lead): every press is answered — by its own outcome, or by a newer
  // press's cast. A press waiting in the buffer and a NEWER press on the very tick the power becomes available give ONE
  // cast and NO denied event (a "denied" flick on the tick of a successful cast would tell the player the wrong thing).
  it.each([
    ['fire', 'ability2', false, 22, 4],
    ['phase', 'ability3', true, 26, 4],
    ['phase', 'ability3', false, 22, 4],
  ] as const)('%s (stick %s): pressed mid-swing at tick %i and again %i ticks later, on the tick it becomes available → one cast, no denied', (id, key, stick, k, j) => {
    const w = arena();
    const down = stick ? [FWD] : [];
    for (let t = 0; t < 120; t++) {
      const pr: Action[] = t === 0 ? ['attack' as Action] : t === k || t === k + j ? [key as Action] : [];
      w.step(w.input([...down, ...pr], pr));
    }
    w.step(emptyInput(), 30);
    expect(used(w, id)).toBe(1);
    expect(denied(w).filter((d) => d.startsWith(`${id}:`))).toEqual([]);
  });
  it('a LOCKED power emits abilityLocked only, never abilityDenied', () => {
    const w = arena([]);
    for (const id of IDS) press(w, id, [], 10);
    press(w, 'phase', [FWD], 10);
    expect(denied(w)).toEqual([]);
    expect(w.events('abilityLocked')).toHaveLength(4);
  });
});

// A refused press changes nothing: the same script on main and here gives the same per-tick trace once abilityDenied is
// stripped (pinned against main 6c41414: MAIN_TRACE).
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
// RE-PINNED for ABILITY.phase.invisible 10 s (the user's 17:08 ruling; was 9591087b at 15 s): proven the way the pin was
// made — on main 0308a33c with invisible = 10 and abilityDenied stripped (playerCombat.ts as before the denied pick,
// 737bca9d), the same script's trace is f49286ea with 0 events, equal to what this test computes with the event emitted.
const MAIN_TRACE = ENV.DENIED_MAIN_TRACE ?? 'f49286ea';
it('a refused press changes no meter and no state (trace identical to main with abilityDenied stripped)', () => {
  const w = arena(IDS, (l) => l.solids.push(wall(9997, -23, 0, 1.0, -17, 4, 1.4) as never));
  const script: [Action[], Action[]][] = [];
  const keys: Action[] = [KEY.berserk, KEY.fire, KEY.phase];
  for (let k = 0; k < 240; k++) {
    const pressed = k % 7 === 0 ? [keys[(k / 7) % 3]] : k % 23 === 0 ? ['attack' as Action] : [];
    script.push([k % 37 < 4 ? [FWD] : [], pressed]);
  }
  let h = 0x811c9dc5;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  };
  for (const [down, pressed] of script) {
    w.step(w.input(down, pressed));
    const v = w.p.view();
    const hud = w.kit.combat.hud() as unknown;
    mix(JSON.stringify([v.pos, v.anim, (v as { phased?: boolean }).phased, (v as { berserk?: boolean }).berserk, (hud as { abilities?: unknown })?.abilities ?? null]));
  }
  mix(JSON.stringify(w.events('abilityUsed')));
  const trace = h.toString(16);
  console.log(`DENIED_TRACE ${trace} denied ${w.events(DENIED).length}`);
  expect(trace).toBe(MAIN_TRACE);
  expect(w.events(DENIED).length).toBeGreaterThan(0);
});
