import { expect, it } from 'vitest';
import type { AbilityView, CharacterView, GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { CARD_CALM, PORTRAIT_WAIT, CARD_LIFE, PowerCard, cardLines } from './powercard';

const skills = (...won: boolean[]): AbilityView[] =>
  (['berserk', 'fire', 'phase'] as const).map((id, i) => ({ id, unlocked: won[i], cooldown: 0, cooldownMax: 30, ...(id === 'fire' ? { charges: 4, chargesMax: 4 } : {}) }));
function setup(...won: boolean[]) {
  const bus = new EventBus<GameEvents>(), card = new PowerCard();
  card.attach(bus);
  const view = { player: { id: 7 } as CharacterView, hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false,
    prompt: null, paused: false, dead: false, lockOn: null, abilities: skills(...won) } as HudView;
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.05) card.update(0.05, view); };
  const swipe = (ownerId: number) => bus.emit('swipe', { ownerId, dir: v3(), pos: v3(), planeNormal: v3(), radius: 2, arc: 1, air: false, comboIndex: 0 } as never);
  return { bus, card, view, run, swipe };
}

it('shows a card for a power claimed in play, once the fight is calm, and goes after its life', () => {
  const { card, view, run } = setup(false, false, false);
  run(1);
  view.boss = { name: 'The Bandit King' } as HudView['boss'];
  view.abilities = skills(true, false, false); // claimed, but the boss bar is still up
  run(5); expect(card.index).toBe(-1);
  view.boss = null;
  run(CARD_CALM - 0.3); expect(card.index).toBe(-1);
  run(0.5); expect(card.index).toBe(0);
  run(CARD_LIFE + 0.5); expect(card.index).toBe(-1);
  run(10); expect(card.index).toBe(-1); // once
});

it('never shows for powers already won when the HUD first sees them (practice starts, resumed runs)', () => {
  const { card, view, run } = setup(true, true, false);
  run(10); expect(card.index).toBe(-1);
  view.abilities = skills(true, true, true); // ...but a power still locked then and won later in that run does
  run(CARD_CALM + 0.2); expect(card.index).toBe(2);
});

it('an enemy attack keeps it waiting; the player’s own attack, throw or power closes it (after a short grace)', () => {
  const { card, view, run, swipe, bus } = setup(false, false, false);
  run(0.2); view.abilities = skills(false, true, false);
  run(2); swipe(99); run(2); expect(card.index).toBe(-1); // the enemy swing reset the calm
  run(1.2); expect(card.index).toBe(1);
  swipe(7); run(0.05); expect(card.out).toBe(-1); // the grace: the swing already under way does not close it
  run(0.4); swipe(99); expect(card.out).toBe(-1);
  swipe(7); run(0.5); expect(card.index).toBe(-1);
  // a fresh one closes on using the power itself
  view.abilities = skills(true, true, false); run(CARD_CALM + 0.6); expect(card.index).toBe(0);
  bus.emit('abilityUsed', { ownerId: 7, id: 'berserk', pos: v3(), dir: v3() }); run(0.5); expect(card.index).toBe(-1);
});

it('the review flag shows a card at once and keeps it until the player acts', () => {
  const { card, run, swipe, bus } = setup(true, true, true);
  card.force('phase'); bus.emit('runStart', {} as never);
  run(CARD_LIFE * 2); expect(card.index).toBe(2);
  swipe(7); run(0.5); expect(card.index).toBe(-1);
});

it('reads the live numbers for its lines, and paints the name and key', () => {
  expect(cardLines('fire', skills(true, true, true)[1])[1]).toBe('4 charges, slow refill.');
  expect(cardLines('berserk', { id: 'berserk', unlocked: true, cooldown: 0, cooldownMax: 25 })[1]).toContain('25 s cooldown');
  expect(cardLines('phase')[0]).toBe('Move + F: phase jump.');
  expect(cardLines('phase', undefined, true)[1]).toBe('Stand still + tap: vanish until you strike (uses the charge).');
  const text: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => text.push(s), measureText: () => ({ width: 40 }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  const { card, run } = setup(true, true, true);
  card.force('berserk'); run(0.5); card.draw(c, 1280, 720);
  expect(text).toContain('Berserk'); expect(text).toContain('X'); expect(text).toContain('Power claimed');
  expect(text.some(s => s.includes('double speed'))).toBe(true);
});

it('switches a showing card to touch wording on the first touch, without restarting it', () => {
  const { card, view, run } = setup(true, true, true);
  card.force('phase'); run(1);
  const text: string[] = [];
  const c = new Proxy({ globalAlpha: 1, fillText: (s: string) => text.push(s), measureText: () => ({ width: 40 }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  card.draw(c, 1280, 720);
  expect(text).toContain('Move + F: phase jump.');
  const age = card.age;
  (view as HudView & { touchControls?: boolean }).touchControls = true; run(0.05);
  text.length = 0; card.draw(c, 1280, 720);
  expect(text).toContain('Move + tap: phase jump.'); expect(text).toContain('tap');
  expect(card.index).toBe(2); expect(card.age).toBeGreaterThan(age);
});

it('waits for the NEW ABILITY announcement, and steps aside when combat resumes, coming back once calm', () => {
  const { card, view, bus } = setup(false, false, false);
  const run = (seconds: number, busy = false) => { for (let t = 0; t < seconds; t += 0.05) card.update(0.05, view, busy); };
  run(0.2); view.abilities = skills(true, false, false);
  run(6, true); expect(card.index).toBe(-1); // the banner is up
  run(CARD_CALM + 0.2); expect(card.index).toBe(0);
  run(0.5);
  bus.emit('bossEngaged', { enemyId: 9, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
  run(0.5); expect(card.index).toBe(-1); // faded out
  run(CARD_CALM + 0.2); expect(card.index).toBe(0); // back, it had little time on screen
});

type Fake = { warmed: boolean; failed: boolean; steps: number; disposed: number; played: number; canvas: object;
  warmUp(): boolean; play(): void; frame(): boolean; dispose(): void };
const fake = (fails = false): Fake => ({ warmed: false, failed: false, steps: 0, disposed: 0, played: 0, canvas: {},
  warmUp() { if (fails) { this.failed = true; return false; } this.steps++; if (this.steps >= 2) this.warmed = true; return this.warmed; },
  play() { this.played++; }, frame() { return !this.failed; }, dispose() { this.disposed++; } });

it('builds one portrait for the session while idle (never in the bell frame), reuses it, and releases it only on disposal', () => {
  const { card, view, run, bus } = setup(false, false, false);
  const made: Fake[] = [], steps: (() => void)[] = [];
  card.makePortrait = () => { const p = fake(); made.push(p); return p as never; };
  card.schedule = step => { steps.push(step); };
  const idle = () => { while (steps.length) steps.shift()!(); };
  run(0.05); expect(made.length).toBe(0); // scheduled, not built inside the frame
  idle(); expect(made.length).toBe(1);
  for (let i = 0; i < 4; i++) { run(0.05); idle(); }
  expect(made[0].warmed).toBe(true);
  // The bell: the claim frame builds nothing and runs no portrait step.
  view.abilities = skills(true, false, false); run(0.05);
  expect(steps.length).toBe(0); expect(made.length).toBe(1);
  run(CARD_CALM + 0.3); expect(card.index).toBe(0); expect(made[0].played).toBe(1);
  run(CARD_LIFE + 1); expect(card.index).toBe(-1); expect(made[0].disposed).toBe(0); // kept for the next card
  view.abilities = skills(true, true, false); run(CARD_CALM + 0.3);
  expect(card.index).toBe(1); expect(made.length).toBe(1); expect(made[0].played).toBe(2); // the same portrait
  bus.emit('runEnd', {} as never); expect(made[0].disposed).toBe(0); // reset keeps it
  card.dispose(); expect(made[0].disposed).toBe(1); // the HUD going: released
});

it('shows the text-and-seal card when the portrait fails to load, or is still warming after the bounded wait', () => {
  for (const fails of [true, false]) {
    const { card, view, run } = setup(false, false, false);
    const p = fake(fails);
    if (!fails) p.warmUp = () => false; // stuck warming (its model never arrives)
    card.makePortrait = () => p as never;
    card.schedule = step => step();
    run(0.2); view.abilities = skills(true, false, false);
    run(CARD_CALM + 0.1);
    if (fails) expect(card.index).toBe(0); // failed: no wait at all
    else { expect(card.index).toBe(-1); run(PORTRAIT_WAIT); expect(card.index).toBe(0); }
    expect(p.played).toBe(0); // no demo, the seal stands in
  }
});
