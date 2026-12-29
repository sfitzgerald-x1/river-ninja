import type { AbilityId, GameEvents, Hud, HudView, ScreenProjector } from '../core/contract';
import type { Vec3 } from '../core/math';
import type { EventBus } from '../core/events';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { silentAt } from '../render/vfx/whiteAmbush';
import { LockMark } from './lockMark';
import { crescent, streak } from './still';
import { PortalWarnings } from '../render/vfx/portals';
import { KeeperMarks } from './keepers';
import { CueQueue } from './cues';
import { drawCues, pauseSheet } from './controls';
import { PhaseHint } from './phaseHint';
import { SorceressHint } from './sorceressHint';
import { usesTouchControls } from './touch/hints';
import { entrance } from './entrance';
import { flashDenied } from './touch';
import { Danger } from './danger';
import { ABILITY_ORDER, BOSS_ORDER } from '../core/contract';
import { readyFonts, RunInk, results } from './run';
import { victoryActions } from './victoryActions';
import { Rewards } from './rewards';
import { Hearts, pipLayout } from './hearts';
import { GateCue } from './gates';
import { dye } from './crest';
import { PowerCard } from './powercard';
import { Portrait } from './portrait';
import { gatedSearch } from '../game/debugGate';

type Ctx = CanvasRenderingContext2D;
const ratio = (a: number, b: number) => b > 0 ? clamp(a / b, 0, 1) : 0;
const bossFace = 'italic bold 25px "Kaiti SC", "Iowan Old Style", Georgia, serif';
const smallFace = 'bold 15px "Iowan Old Style", Georgia, serif';

/** Four swept ink points and an unpainted hub. Also used by the POC's dummy projectile. */
export function shuriken(c: Ctx, x: number, y: number, size: number, angle: number) {
  c.save(); c.translate(x, y); c.scale(size, size); c.rotate(angle);
  c.beginPath(); c.moveTo(1, 0);
  for (let i = 0; i < 4; i++) {
    c.quadraticCurveTo(0.23, 0.09, 0, 1);
    c.rotate(Math.PI / 2);
  }
  c.closePath(); c.moveTo(0.14, 0); c.arc(0, 0, 0.14, 0, Math.PI * 2);
  c.fill('evenodd'); c.restore();
}

// The silhouette of the emblem stays constant as charge paints around it.
function emblem(c: Ctx, charge: number) {
  c.save(); c.translate(25, 24);
  c.fillStyle = P.ink;
  c.beginPath(); c.arc(0, 0, 18, 0, Math.PI * 2); c.fill();
  crescent(c, 21, 0.79, 6.34, 5.3, P.ink, 45);
  c.fillStyle = P.paper;
  c.beginPath(); c.moveTo(-9, -6); c.quadraticCurveTo(-3, 3, 11, 0);
  c.quadraticCurveTo(0, 8, -9, -6); c.fill();
  c.translate(-22, 13); c.rotate(0.08); streak(c, 43, 5, P.scarfRed, 487);
  c.restore();
  if (charge > 0) {
    c.save(); c.translate(25, 24);
    crescent(c, 26, -Math.PI / 2, charge * Math.PI * 2, 5, charge >= 1 ? P.scarfRed : P.enemyRedDark, 8);
    c.restore();
  }
}

/** The health bar: `slots` pips (4–7, kill-earned past the first four) at pitch `w` (24 px up to five, narrower past it,
 *  so a full row stays a small bar). `hp` is the filled fraction. */
function vitality(c: Ctx, hp: number, flash: number, pair: number, slots = 5, w = 24) {
  c.save(); c.translate(53, 15); c.transform(1, -0.017, -0.31, 1, 0, 0);
  const taper = 0.45 * 4 / Math.max(4, slots - 1), row = slots * w;
  for (let i = 0; i < slots; i++) {
    c.fillStyle = P.ink; c.globalAlpha = 0.81;
    c.fillRect(i * w, -6, w - 1, 12 - taper * i);
    const remaining = clamp(hp * slots - i, 0, 1);
    if (!remaining) continue;
    c.globalAlpha = 1;
    c.fillStyle = P.scarfRed;
    c.fillRect(i * w + 1, -5, (w - 3) * remaining, 9 - taper * i);
    c.globalAlpha = 0.51; c.fillStyle = P.enemyRedDark;
    c.fillRect(i * w + 1, 1, remaining * (w - 3), 2);
  }
  // The empty sockets are visible immediately. Lift both lacquer chips in one
  // motion, then fan out beyond the bar, away from the ammunition row.
  if (pair > 0) {
    const t = 1 - pair, lift = Math.sin(Math.PI * t) * 15;
    for (let i = 0; i < 2; i++) {
      const x = (Math.round(hp * slots) + i) * w + w / 2;
      c.save(); c.translate(x, 0);
      c.globalAlpha = Math.min(1, 3 * pair);
      c.save(); c.rotate(-0.8); c.fillStyle = P.eyeWhite; c.fillRect(-8, -1, 16, 2); c.restore();
      c.translate(t * (20 + i * 31), -lift + t * t * (14 - 10 * i));
      c.rotate(t * (i ? 1.7 : -1.2));
      c.fillStyle = P.ink; c.fillRect(-11, -5, 22, 10);
      c.fillStyle = P.scarfRed; c.fillRect(-10, -4, 20, 8);
      c.fillStyle = P.eyeWhite; c.fillRect(-10, -4, 20, 1.5); c.restore();
    }
  }
  c.globalAlpha = 0.92; c.translate(-6, -5);
  streak(c, row + 27, 2.9, P.ink, 195);
  c.translate(0, 11); streak(c, row + 11, 2.45, P.ink, 211);
  c.translate(6, 0);
  if (flash > 0) {
    c.globalAlpha = flash; c.fillStyle = P.eyeWhite; c.fillRect(0, -12, row - 1, 12);
  }
  c.restore();
}

function stealth(c: Ctx) {
  c.save(); c.translate(24, 71);
  c.save(); c.translate(-42, 5); c.globalAlpha = 0.82;
  streak(c, 149, 18, P.paper, 42); c.restore();
  c.fillStyle = P.ink;
  c.beginPath(); c.moveTo(-12, -4); c.quadraticCurveTo(0, 6, 12, -4);
  c.quadraticCurveTo(0, 12, -12, -4); c.fill();
  for (let i = -1; i <= 1; i++) {
    c.beginPath(); c.moveTo(i * 7, 1); c.lineTo(i * 10, 8 - Math.abs(i) * 3); c.lineTo(i * 7 + 2, 1); c.fill();
  }
  c.font = smallFace; c.textAlign = 'left'; c.fillText('Hidden', 20, 5); c.restore();
}

function bossBar(c: Ctx, width: number, height: number, boss: NonNullable<HudView['boss']>, phase: number, remaining: number, crack: number, touch: boolean) {
  // On touch, fit both stages and their brush tails to the left of the lock/sneak cluster (touch.css).
  const vmin = Math.min(width, height);
  const right = touch && boss.stage ? width - 0.035 * vmin - 2.4 * clamp(0.135 * vmin, 48, 62) : width;
  const span = Math.min(560, width * 0.65, right / 1.3);
  const center = Math.min(width / 2, right - 0.65 * span);
  // Fight phases can advance independently. Only the bar change announces the break.
  if (boss.stage) remaining = boss.stage === 2 ? Math.max(0, 1.4 - crack) : 0;
  c.save(); c.translate(center, height - 39);
  c.textAlign = 'center'; c.font = bossFace;
  c.strokeStyle = P.paper; c.lineWidth = 4; c.lineJoin = 'round';
  const pulse = Math.min(1, remaining * 4);
  c.globalAlpha = 1 - pulse;
  c.strokeText(boss.name, 0, -20, span); c.fillStyle = P.ink; c.fillText(boss.name, 0, -20, span);
  c.globalAlpha = 1;
  c.translate(-span / 2, 0);
  const pigment = boss.id ? dye[BOSS_ORDER.indexOf(boss.id)] : P.gold;
  if (boss.stage) stagedBars(c, span, boss.stage, ratio(boss.hp, boss.maxHp), pigment, crack);
  else {
    c.fillStyle = P.ink; c.fillRect(0, -6, span, 13);
    const filled = span * ratio(boss.hp, boss.maxHp);
    c.fillStyle = P.goldDark; c.fillRect(0, -4, filled, 9);
    c.fillStyle = pigment; c.fillRect(0, -4, filled, 5);
  }
  c.save(); c.translate(-span * 0.1, -6); streak(c, span * 1.25, 3, P.ink, 75);
  c.translate(0, 14); streak(c, span * 1.23, 2.4, P.ink, 47); c.restore();
  if (remaining > 0) {
    // Flash in the name's own footprint, not over the arena or the lesson row.
    c.save(); c.globalAlpha = pulse;
    const sweep = clamp((1.4 - remaining) * 3.5, 0, 1);
    streak(c, span * sweep, 8, P.paper, 7);
    c.translate(span / 2, -25);
    const size = Math.min(1, span / 226); c.scale(size, size);
    c.save(); c.translate(-124, 1); streak(c, 235, 25, P.ink, 23); c.restore();
    c.fillStyle = pigment; c.strokeStyle = P.ink; c.lineWidth = 3;
    const label = boss.stage ? 'Armour Broken' : phase === 2 ? 'Phase II' : 'Phase III';
    c.strokeText(label, 0, 6); c.fillText(label, 0, 6); c.restore();
  }
  for (let i = 0; i <= 2; i++) {
    c.save(); c.translate(span * i / 2, 0); c.rotate(Math.PI / 4);
    c.fillStyle = P.ink; c.fillRect(-7, -7, 14, 14);
    c.fillStyle = pigment; c.fillRect(-4, -4, 8, 8); c.restore();
  }
  c.restore();
}

/** Gap between a two-stage boss's bars. */
const STAGE_GAP = 14;
/** Seconds the stage-1 bar takes to crack and the stage-2 bar to brush in, once the armour breaks. */
export const CRACK_IN = 0.6, STAGE_IN = 0.75;
/** Fixed fracture lines across the broken armour bar: [x0, y0, x1, y1] in 0..1 of its length / -1..1 of its height. */
const FRACTURE: readonly (readonly [number, number, number, number])[] = [
  [0.06, -1, 0.11, 0.2], [0.11, 0.2, 0.08, 1], [0.27, 1, 0.31, -0.3], [0.31, -0.3, 0.36, -1], [0.47, -1, 0.44, 0.4],
  [0.44, 0.4, 0.5, 1], [0.63, 1, 0.66, -0.1], [0.66, -0.1, 0.62, -1], [0.79, -1, 0.83, 0.3], [0.83, 0.3, 0.8, 1], [0.93, 1, 0.96, -1],
];
/** The Shogun's two health bars: his armour (stage 1, lacquer and gold), then his cracked stage (vermilion). The first
 *  drains; when it empties it cracks with an ink fracture and the second brushes in and takes over. */
function stagedBars(c: Ctx, span: number, stage: 1 | 2, left: number, pigment: string, crack: number) {
  const seg = (span - STAGE_GAP) / 2, x2 = seg + STAGE_GAP;
  c.fillStyle = P.ink; c.fillRect(0, -6, seg, 13); c.fillRect(x2, -6, seg, 13);
  if (stage === 1) {
    c.fillStyle = P.goldDark; c.fillRect(0, -4, seg * left, 9);
    c.fillStyle = pigment; c.fillRect(0, -4, seg * left, 5);
    // The stage to come, full but held back.
    c.save(); c.globalAlpha *= 0.32; c.fillStyle = P.enemyRedDark; c.fillRect(x2, -4, seg, 9); c.restore();
    return;
  }
  // The broken armour: an empty bar split by pale fracture lines spreading from where it gave way (its left end).
  const k = clamp(crack / CRACK_IN, 0, 1);
  c.save(); c.strokeStyle = P.paper; c.lineWidth = 1.6; c.lineCap = 'round';
  for (const [a, b, d, e] of FRACTURE) {
    if (a > k * 1.05) continue;
    c.beginPath(); c.moveTo(seg * a, b * 5.5); c.lineTo(seg * d, e * 5.5); c.stroke();
  }
  c.fillStyle = pigment; c.globalAlpha *= 0.7 * (1 - k * 0.5);
  for (const [a, b] of FRACTURE) if (a <= k) c.fillRect(seg * a - 1, b * 4 - 1, 2, 2);
  c.restore();
  // The cracked stage brushes in, then drains.
  const fill = seg * left * clamp((crack - CRACK_IN * 0.5) / STAGE_IN, 0, 1);
  c.fillStyle = P.enemyRedDark; c.fillRect(x2, -4, fill, 9);
  c.fillStyle = P.scarfRed; c.fillRect(x2, -4, fill, 5);
}

function defeated(c: Ctx, width: number, height: number, touch: boolean) {
  c.save(); c.globalAlpha = 0.85; c.fillStyle = P.paper; c.fillRect(0, 0, width, height);
  c.globalAlpha = 1; c.translate(width / 2, height / 2);
  const scale = Math.min(1, width / 440, height / 330); c.scale(scale, scale);
  c.globalAlpha = 0.16;
  crescent(c, 128, 0.8, 6.18, 30, P.enemyRed, 96);
  c.globalAlpha = 1; c.fillStyle = P.ink; c.textAlign = 'center';
  c.font = 'italic bold 82px "Iowan Old Style", Georgia, serif';
  c.fillText('Defeated', 0, 9);
  c.save(); c.translate(-172, 25); streak(c, 349, 6, P.scarfRed, 56); c.restore();
  c.font = '18px Georgia, serif';
  if (!touch) c.fillText('Press to respawn', 0, 64);
  c.restore();
}

function reviewFlag(): AbilityId | undefined {
  if (typeof location === 'undefined') return undefined;
  // A debug parameter: honoured only in the dev server and VITE_DEBUG=1 builds, never on the deployed site.
  const id = new URLSearchParams(gatedSearch()).get('powercard');
  return id === 'berserk' || id === 'fire' || id === 'phase' ? id : undefined;
}

/** Seconds a boss's disengage must hold before the HUD ends its fight (a boss flapping at a doorway re-engages first). */
export const DISENGAGE_HOLD = 1;
/** Seconds after a fight ends in which the same boss engaging again resumes it (no new card). */
export const RESUME_WINDOW = 2;

export class InkHud implements Hud {
  readonly drawsRun = true;
  private view: (HudView & { battleReturn?: { pos: Vec3 } | null }) | null = null;
  /** Seconds the end screen has been up (0 while running). */
  private ended = 0;
  private victory?: ReturnType<typeof victoryActions>;
  private flash = 0;
  private pair = 0;
  private focus = 0;
  /** The throw-target mark: when it last appeared or jumped to another foe (for its brush-in), and where it was. */
  private aimSince = -1; private aimX = 0; private aimY = 0; private aimZ = 0;
  /** The same for Fire's own mark, when its pick differs from the throw's. */
  private fireSince = -1; private fireX = 0; private fireY = 0; private fireZ = 0;
  private lockTarget: number | null = null;
  private readonly lockMark = new LockMark();
  private portals = new PortalWarnings();
  private keepers = new KeeperMarks();
  private lineAt = 0;
  private hideLine = false;
  /** In the garden the line also stays away until the next update; everywhere else it is only cleared. */
  private clearLine() { this.keepers.clear(); this.hideLine = this.keepers.garden; }
  private bossActor = -1;
  private phase = 1;
  private phaseTime = 0;
  /** An announced boss change (the Hollow Ronin's half-health beat): seconds left, and its length. */
  private beatTime = 0; private beatLen = 1;
  private beatWash?: CanvasGradient;
  private endFight(id: number) {
    this.portals.end(id);
    this.run.dismissIntro(id);
    if (id === this.bossActor) { this.bossActor = -1; this.phaseTime = 0; this.beatTime = 0; }
  }
  // A boss that flaps (engaged / disengaged every half second at a doorway) must not flicker the HUD: a disengage of
  // the current boss only ends the fight once it has HELD for DISENGAGE_HOLD s of sim time (a re-engage cancels it), and
  // the same boss engaging again within RESUME_WINDOW s of an end resumes the fight without a new intro card. The phase
  // always follows the boss's own `bossPhase` events. While a disengage is pending the bar keeps the last boss view.
  /** The game's clocks (see `attach`): the event clock stamps a disengage with its step's end; the committed sim time
   *  measures the hold at render. Without them, a clock that only runs while the game is not paused. */
  private simTime?: () => number;
  private renderTime?: () => number;
  private clock = 0;
  private now() { return this.simTime ? this.simTime() : this.clock; }
  private renderNow() { return this.renderTime ? this.renderTime() : this.now(); }
  private pendingEnd = -1; private pendingAt = 0;
  private endedId = -1; private endedAt = -Infinity;
  private lastBoss: NonNullable<HudView['boss']> = { name: '', hp: 0, maxHp: 1 }; private lastBossFor = -1;
  private holdEnd(id: number) {
    if (id !== this.bossActor) { this.endFight(id); return; }
    if (this.pendingEnd !== id) { this.pendingEnd = id; this.pendingAt = this.now(); }
  }
  /** End a held disengage whose hold has run out by `at` (an event's time, or the committed sim time at render). */
  private settleEnd(at: number) {
    if (this.pendingEnd < 0 || at - this.pendingAt < DISENGAGE_HOLD - 1e-9) return;
    const id = this.pendingEnd;
    this.pendingEnd = -1; this.endedId = id; this.endedAt = this.pendingAt + DISENGAGE_HOLD;
    this.endFight(id);
  }
  private clearFight() { this.pendingEnd = -1; this.endedId = -1; this.lastBossFor = -1; }
  /** From the player's death until the shrine resume (or a new run): no boss bar at all, even a live one. */
  private deathBeat = false;
  /** Death, the shrine resume, a run's start or end: every encounter ends at once, with no hold and no resume. */
  private endAllFights() {
    const pending = this.pendingEnd;
    this.clearFight();
    if (pending >= 0) this.endFight(pending);
    if (this.bossActor >= 0) this.endFight(this.bossActor);
    this.bossActor = -1; this.phase = 1; this.phaseTime = 0;
  }
  private conceal = 0;
  private wash?: CanvasGradient;
  private danger = new Danger();
  /** The card shown when a power is claimed (and on `?powercard=` for review). */
  readonly card = (() => {
    const card = new PowerCard();
    // The card's live portrait needs a WebGL canvas (a browser); tests and headless tools run without it.
    if (typeof document !== 'undefined' && typeof WebGLRenderingContext !== 'undefined') card.makePortrait = () => new Portrait();
    return card;
  })();
  /** `?powercard=berserk|fire|phase` on the game page: show that card at once (for review). */
  private review = reviewFlag();
  private stage: 1 | 2 | undefined;
  private crack = Infinity;
  private run = new RunInk();
  private rewards = new Rewards();
  /** Kill-earned heart pips: the new pip's bloom, its line, and the stroke toward the next. */
  /** The reminder at the collapsed bridge that he can Phase as he runs. */
  private phaseHint = new PhaseHint();
  private sorceressHint = new SorceressHint();
  readonly hearts = new Hearts();
  /** A barred gate lifted: "The way is open" (live lifts only). */
  readonly gateCue = new GateCue();
  private cues: CueQueue;
  constructor(storageKey?: string) { this.cues = new CueQueue(storageKey); readyFonts(); }
  private off: (() => void)[] = [];

  /** The HUD is going: unsubscribe and release the power card's portrait (and its WebGL context). */
  dispose() { this.detach(); this.card.dispose(); }
  /** Unsubscribe from the bus; the card keeps its portrait (and the factory that builds it). */
  private detach() {
    this.victory?.dispose(); this.victory = undefined;
    for (const unsubscribe of this.off) unsubscribe();
    this.off = [];
    this.portals.clear(); this.clearLine(); this.lockTarget = null;
  }

  /** `simTime` (optional): the game's event clock, the same function the VFX gets (`sim.time + stepDt`, the end of the
   *  step an event belongs to): a disengage is stamped with it. `renderTime` (optional): the committed sim time
   *  (`sim.time`), which the hold is measured against at render — as the VFX measures it against its update time, so
   *  the bar and the effects end on the same tick, and a pause freezes both. */
  attach(bus: EventBus<GameEvents>, simTime?: () => number, renderTime?: () => number) {
    this.simTime = simTime; this.renderTime = renderTime;
    this.detach(); this.danger.clear(); this.run.clear(); this.rewards.clear(); this.hearts.clear(); this.gateCue.clear();
    this.bossActor = -1; this.phaseTime = 0; this.beatTime = 0; this.clearFight();
    this.view = null; this.flash = this.pair = this.focus = this.conceal = 0;
    this.lineAt = performance.now(); this.deathBeat = this.hideLine = this.keepers.garden = false;
    this.off = [
      ...this.cues.attach(bus), ...this.sorceressHint.attach(bus, this.cues, () => this.view),
      ...this.card.attach(bus), ...this.phaseHint.attach(bus), bus.on('awareness', e => this.keepers.notice(e)),
      // (once in a save: the lieutenant takes no more shurikens until the sword has cut him)
      bus.on('deflect', e => { if (e.swordOnly && e.attackerId === this.view?.player?.id && !this.cues.told('swordOnly')) this.keepers.tellSword(!!this.view?.sorceresses?.some(s => s.id === e.targetId)); }),
      ...this.hearts.attach(bus),
      ...this.gateCue.attach(bus),
      bus.on('bossEngaged', e => {
        // A hold that ran out before this event (between renders) has ended first: it is not cancelled.
        this.settleEnd(this.now());
        // The same boss again while its disengage is held: the fight never ended, but the boss may have started over
        // without saying so (the Ronin resets to Phase I silently): its phase starts again from 1.
        if (this.pendingEnd === e.enemyId) { this.pendingEnd = -1; this.phase = 1; this.phaseTime = 0; return; }
        // Another boss while one's disengage is held: that fight ends now (its portals, its card).
        if (this.pendingEnd >= 0) { const old = this.pendingEnd; this.pendingEnd = -1; this.endFight(old); }
        // The same boss again soon after an end resumes the fight: only the intro card is skipped; the phase starts
        // over and follows the boss's own events (the Empress re-engages at full health and announces Phase I).
        const resume = this.endedId === e.enemyId && this.now() - this.endedAt < RESUME_WINDOW;
        this.endedId = -1;
        this.bossActor = e.enemyId; this.phase = 1; this.phaseTime = 0;
        if (e.boss && !resume) this.run.introduce(BOSS_ORDER.indexOf(e.boss), e.name, e.enemyId);
      }),
      bus.on('bossPhase', e => {
        if (this.bossActor !== e.enemyId || e.phase === this.phase) return;
        // A boss that starts over (re-engaging at full health) lowers its phase: follow it, silently.
        if (e.phase < this.phase) { this.phase = e.phase; this.phaseTime = 0; return; }
        this.run.dismissIntro(e.enemyId);
        this.phase = e.phase; this.phaseTime = 1.4;
        // The sting: an announced change washes the screen's edges in his blue-grey ink for its length.
        if (e.beat && e.beat > 0) { this.beatLen = e.beat; this.beatTime = e.beat; }
      }),
      bus.on('enemyTelegraph', e => this.run.dismissIntro(e.enemyId)),
      bus.on('teleport', e => {
        if (e.entrance === 'seatedShogun') return;
        if (this.portals.teleport(e)) this.run.dismissIntro(e.actorId);
      }),
      bus.on('teleportCancelled', e => this.portals.cancel(e)),
      bus.on('abilityUsed', e => this.run.dismissIntro(e.ownerId)),
      bus.on('bossDefeated', e => { if (this.pendingEnd === e.enemyId || e.enemyId === this.bossActor) this.clearFight(); this.endFight(e.enemyId); }),
      bus.on('bossDisengaged', e => this.holdEnd(e.enemyId)),
      bus.on('abilityUnlocked', e => this.run.unlock(ABILITY_ORDER.indexOf(e.id))),
      // A press of a power not won yet: say how to earn it, under its dial.
      bus.on('abilityLocked', e => this.run.locked(e.id)),
      bus.on('abilityDenied', e => { if (e.ability === 'fire' && e.reason === 'state') this.lockMark.denied(); this.run.denied(e.ability); flashDenied(ABILITY_ORDER.indexOf(e.ability)); }),
      bus.on('runStart', () => {
        this.victory?.dispose(); this.victory = undefined; this.ended = 0;
        this.endAllFights(); this.deathBeat = false; this.beatTime = 0; this.portals.clear(); this.clearLine(); this.lockTarget = null;
        this.run.clear(); this.rewards.clear(); this.danger.clear(); this.flash = this.pair = this.focus = this.conceal = 0;
      }),
      bus.on('runEnd', ({ result }) => {
        this.endAllFights(); this.portals.clear(); this.clearLine(); this.lockTarget = null;
        if (result?.completed && result.bosses === BOSS_ORDER.length && typeof document !== 'undefined') {
          this.victory = victoryActions();
        }
      }),
      // The garden build emits this before the first shot, including the opening without a title view. Nothing else does:
      // from here on the line follows the garden's rules (KeeperMarks.garden); without it, the HUD is as it was.
      bus.on('bossEntrance', () => { this.keepers.garden = true; this.clearLine(); }),
      bus.on('playerDied', () => { this.endAllFights(); this.deathBeat = true; if (this.keepers.garden) this.clearLine(); }),
      bus.on('playerDamaged', e => {
        this.danger.damaged();
        this.pair = e.amount === 2 && e.hp > 0 ? 1 : 0;
        this.flash = this.pair ? 0 : 1;
      }),
      bus.on('lockOn', e => { this.lockMark.reset(); this.lockTarget = e.targetId; this.focus = e.targetId === null ? 0 : 1; }),
      bus.on('streak', e => this.rewards.streak(e)),
      bus.on('streakEnd', () => this.rewards.end()),
      bus.on('playerKill', e => this.rewards.kill(e)),
      bus.on('heal', e => this.rewards.heal(e, this.view)),
      bus.on('gateHeal', e => this.rewards.gateHeal(e, this.view)),
      bus.on('inkSpill', e => this.run.spill(e)),
      bus.on('playerRespawn', () => {
        this.endAllFights(); this.deathBeat = false; this.portals.clear(); this.clearLine(); this.lockTarget = null;
        this.flash = this.pair = this.focus = this.conceal = 0;
      }),
    ];
  }

  update(dt: number, hud: HudView) {
    if (!hud.paused) this.clock += Math.max(0, dt);
    this.settleEnd(this.renderNow());
    // The bar's last view of the current boss, drawn while a disengage is held: every field written (a field the new
    // view omits, like a single-stage boss's `stage`, must not keep the last boss's), into one object, no allocation.
    const b = hud.boss;
    if (b && this.bossActor >= 0) {
      const l = this.lastBoss;
      l.name = b.name; l.hp = b.hp; l.maxHp = b.maxHp; l.id = b.id; l.stage = b.stage;
      this.lastBossFor = this.bossActor;
    }
    // The game disposes touch controls before drawing results. Keep the last live input mode there.
    if (!hud.run || hud.run.state === 'running' || !this.view) this.run.touch = usesTouchControls(hud);
    this.view = hud;
    this.ended = hud.run && hud.run.state !== 'running' ? this.ended + dt : 0;
    this.conceal += (Number(hud.hidden) - this.conceal) * (1 - Math.exp(-dt * 8));
    this.flash = Math.max(0, this.flash - dt * 4);
    this.pair = Math.max(0, this.pair - dt / 0.58);
    this.focus = Math.max(0, this.focus - dt * 4);
    if (hud.lockOn) this.lockMark.update(dt, !!hud.lockOutOfReach); else this.lockMark.reset();
    if (!hud.paused) {
      this.phaseHint.update(dt); this.run.update(dt); this.phaseTime = Math.max(0, this.phaseTime - dt); this.beatTime = Math.max(0, this.beatTime - dt);
    }
    // A two-stage boss's armour breaking: the bars crack and change over from that moment.
    const stage = hud.boss?.stage;
    if (stage === 2 && this.stage !== 2) this.crack = 0;
    else if (stage === 2) this.crack += Math.max(0, dt);
    else this.crack = Infinity;
    this.stage = stage;
    this.danger.update(dt, hud);
    if (hud.bossEntrance) this.keepers.garden = true;
    const garden = this.keepers.garden;
    // frameDt is real but capped by the loop. In the garden, don't stretch a brief caption over stalls or stopped steps.
    const now = performance.now(), lineDt = garden ? Math.max(dt, (now - this.lineAt) / 1000) : dt;
    this.lineAt = now;
    this.hideLine = garden && (this.deathBeat || hud.dead || !!hud.bossEntrance);
    if (this.hideLine) this.keepers.clear();
    else if (!hud.paused) {
      this.keepers.update(lineDt, hud.keepers, hud.battleReturn);
      if (this.keepers.swordRead) this.cues.tell('swordOnly');
    }
    this.rewards.update(dt, hud);
    this.hearts.update(dt, hud.run?.uniqueKills);
    if (hud.keepers?.open) this.gateCue.clear(); // (a gate with keepers says so itself, in their own line)
    this.gateCue.update(dt);
    this.sorceressHint.update(dt, hud, this.cues);
    this.cues.update(dt, hud, this.phaseHint.showing || this.sorceressHint.alpha > 0);
    if (this.review !== undefined) { this.card.force(this.review); this.review = undefined; }
    this.card.update(dt, hud, this.run.announcing);
  }

  /** The beat sting's strength now (0..1): swells in and draws back over the beat. */
  beatStrength() {
    if (this.beatTime <= 0) return 0;
    return Math.sin(Math.PI * (1 - this.beatTime / this.beatLen)) ** 0.7;
  }
  draw(c: Ctx, width: number, height: number, time: number, project: ScreenProjector) {
    const v = this.view;
    if (!v) return;
    if (v.run && v.run.state !== 'running') {
      const age = this.victory?.age() ?? this.ended;
      results(c, width, height, v.run, age, v.streak?.best, this.run.touch);
      this.victory?.painted(width, height, v.run, this.run.touch, age);
      return;
    }
    // In a run, death plays out in the world (the game's death beat) before runEnd; the
    // respawn sheet is only for builds without a run.
    if (v.dead && !v.run) return defeated(c, width, height, this.run.touch);
    if (v.paused) return pauseSheet(c, width, height, this.cues.resetShown, v.abilities, this.run.touch, v.secrets);
    if (v.bossEntrance) return entrance(c, width, height, v.bossEntrance, this.run.touch);
    c.save();
    this.danger.draw(c, width, height);
    if (this.conceal > 0.01) {
      // Paint under the HUD. A cool, diffuse wash rather than the red hit flash.
      c.save(); c.translate(width * 0.5, height * 0.5); c.scale(width * 0.5, height * 0.5);
      if (!this.wash) {
        this.wash = c.createRadialGradient(0, 0, 0.6, 0, 0, 1.37);
        this.wash.addColorStop(0, 'transparent');
        this.wash.addColorStop(0.54, 'rgba(24,42,52,0.43)');
        this.wash.addColorStop(1, P.ink);
      }
      c.globalAlpha = 0.4 * this.conceal; c.fillStyle = this.wash;
      c.fillRect(-1, -1, 2, 2); c.restore();
    }
    const beat = this.beatStrength();
    if (beat > 0.01) {
      // The beat: his ink closes in from the edges and draws back, the fight left clear in the middle.
      c.save(); c.translate(width * 0.5, height * 0.5); c.scale(width * 0.5, height * 0.5);
      if (!this.beatWash) {
        this.beatWash = c.createRadialGradient(0, 0, 0.45, 0, 0, 1.42);
        this.beatWash.addColorStop(0, 'transparent');
        this.beatWash.addColorStop(0.5, 'rgba(52,66,86,0.5)');
        this.beatWash.addColorStop(1, 'rgba(20,26,36,1)');
      }
      c.globalAlpha = 0.62 * beat; c.fillStyle = this.beatWash;
      c.fillRect(-1, -1, 2, 2); c.restore();
    }
    c.save(); c.translate(17, 17);
    const scale = clamp(Math.min(height / 660, width / 480), 0.78, 1.3);
    c.scale(scale, scale);
    // Reserve a pale patch on dark fort walls without boxing in the HUD.
    c.save(); c.translate(-51, 33); c.globalAlpha = 0.74;
    streak(c, 299, 54, P.paper, 64); c.restore();
    emblem(c, v.charge);
    const pips = pipLayout(v.maxHp);
    vitality(c, this.rewards.shown(ratio(v.hp, v.maxHp) * pips.slots) / pips.slots, this.flash, this.pair, pips.slots, pips.w);
    // A heal: its whole pips brushed in; a kill-earned pip's bloom; the stroke toward the next — in the bar's own transform.
    c.save(); c.translate(53, 15); c.transform(1, -0.017, -0.31, 1, 0, 0);
    this.rewards.drawHeal(c, ratio(v.hp, v.maxHp) * pips.slots, pips.w);
    this.hearts.drawBloom(c, pips.w); this.hearts.drawProgress(c, pips.slots, pips.w);
    c.restore();
    c.fillStyle = P.ink;
    const step = Math.min(21, 118 / Math.max(1, v.shurikenMax));
    for (let i = 0; i < v.shurikenMax; i++) {
      c.globalAlpha = i < v.shuriken ? 1 : 0.21;
      shuriken(c, 59 + i * step, 35, step * 0.47, 0.4);
    }
    c.globalAlpha = 1;
    if (v.hidden) stealth(c);
    // A pip earned: its line, under the power dials (and their locked cue) — never over a boss card or a fire warning.
    this.hearts.drawLine(c, 10, (v.hidden ? 121 : 83) + 78);
    // A barred gate lifted: its line in the same place, or just under a pip's line when both show.
    if (!v.battleAway && !v.battleReturn) this.gateCue.draw(c, 10, (v.hidden ? 121 : 83) + 78 + (this.hearts.lineAlpha() > 0 ? 26 : 0));
    c.restore();
    this.run.draw(c, width, height, scale, v.run?.time, v.run?.kills, v.abilities, v.hidden, v.run?.deaths, v.fireCharge);
    this.rewards.draw(c, width, Math.min(scale, (width - 34) / 362));
    this.card.draw(c, width, height);
    if (!this.hideLine) this.keepers.draw(c, width, height, time, project, v.keepers, v.player?.pos, scale, this.run.touch, this.card.standing(width, height), v.battleAway, v.battleReturn?.pos);
    if (v.lockOn && (this.lockTarget === null || !this.portals.multiple(this.lockTarget))) {
      const p = project(v.lockOn);
      if (p.visible) {
        this.lockMark.draw(c, p.x, p.y, -Math.PI * 0.25 + this.focus * 1.4, 23 + this.focus ** 2 * 16 + Math.sin(time * 4) * 0.9);
      }
    }
    // Who a shuriken (E) or Fire (R) would hit right now. A lock-on target wins the throw and keeps its own reticle.
    // (Never on a white ninja with WHITE_AMBUSH on: the throw still finds him, unmarked.)
    const aim = v.throwTarget && !silentAt(v.throwTarget) ? v.throwTarget : null;
    if (aim && !v.lockOn) {
      const moved = (aim.x - this.aimX) ** 2 + (aim.y - this.aimY) ** 2 + (aim.z - this.aimZ) ** 2;
      if (this.aimSince < 0 || moved > 1) this.aimSince = time;
      this.aimX = aim.x; this.aimY = aim.y; this.aimZ = aim.z;
      const p = project(aim);
      if (onScreen(p, width, height)) throwMark(c, p.x, p.y, clamp((time - this.aimSince) / 0.18, 0, 1), height);
    } else this.aimSince = -1;
    // Fire's own pick, only when it differs from the throw's (a fat bolt can meet another body first) and a Fire
    // charge is ready now. Projected only when it will be drawn, and only inside the actual viewport.
    const flame = v.fireTarget && !silentAt(v.fireTarget) ? v.fireTarget : null;
    if (flame && !v.lockOn && fireReady(v) && !(aim && near(flame, aim))) {
      const moved = (flame.x - this.fireX) ** 2 + (flame.y - this.fireY) ** 2 + (flame.z - this.fireZ) ** 2;
      if (this.fireSince < 0 || moved > 1) this.fireSince = time;
      this.fireX = flame.x; this.fireY = flame.y; this.fireZ = flame.z;
      const p = project(flame);
      if (onScreen(p, width, height)) {
        fireMark(c, p.x, p.y, clamp((time - this.fireSince) / 0.18, 0, 1), height);
      }
    } else this.fireSince = -1;
    // No bar through the death beat, even if the game's view still carries the boss (a lethal hit landing after the boss
    // updated in the same step).
    const boss = this.deathBeat || v.dead ? null
      : v.boss ?? (this.pendingEnd >= 0 && this.lastBossFor === this.pendingEnd ? this.lastBoss : null);
    if (boss) bossBar(c, width, height, boss, this.phase, this.phaseTime, this.crack, v.mouseLocked === undefined);
    // Touch has its own contextual prompts. Desktop lessons can still be queued (or inferred from abilities).
    // The bridge's reminder has the captions' place while it shows (no enemy is near him then).
    if (!this.run.touch && !this.phaseHint.showing && !this.sorceressHint.alpha) drawCues(c, width, height, this.cues, v);
    this.phaseHint.draw(c, width, height, this.run.touch, this.sorceressHint.alpha);
    c.restore();
  }
}

/**
 * The throw-target mark: two still brush brackets (ink with his scarf red) either side of the foe a throw would hit, with a red pip at his
 * chest, brushed in over 0.18 s when the pick changes. Still and two-sided, so it never reads as the turning
 * three-stroke lock-on reticle.
 */
function throwMark(c: Ctx, x: number, y: number, k: number, height: number) {
  const r = clamp(height / 26, 20, 34) * (1.5 - 0.5 * k);
  c.save(); c.translate(x, y); c.globalAlpha = 0.35 + 0.65 * k;
  for (let i = 0; i < 2; i++) {
    c.rotate(Math.PI);
    crescent(c, r + 1.5, -0.66, 1.32, 9, P.ink, 71 + i);
    crescent(c, r, -0.6, 1.2, 4.2, P.scarfRed, 71 + i);
  }
  c.fillStyle = P.ink; c.beginPath(); c.arc(0, 0, 6.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = P.scarfRed; c.beginPath(); c.arc(0, 0, 4.2, 0, Math.PI * 2); c.fill();
  c.restore();
}

/** The same foe: chests within 10 cm. */
const near = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 < 0.01;
/** A Fire charge ready now (a refill timer alone does not count against it while a charge remains). No ability
 *  system in the view: trust combat, which publishes `fireTarget` only when Fire is ready. */
function fireReady(v: HudView) {
  if (!v.abilities) return true;
  for (let i = 0; i < v.abilities.length; i++) {
    const fire = v.abilities[i];
    if (fire.id !== 'fire') continue;
    if (!fire.unlocked) return false;
    return fire.charges !== undefined ? fire.charges >= 1 : fire.cooldown <= 0;
  }
  return false;
}
/** Inside the real canvas, not just the projector's overscan. */
const onScreen = (p: { x: number; y: number; visible: boolean }, w: number, h: number) =>
  p.visible && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h;
/** Flame tints for Fire's own mark. */
const vermilion = '#e8481c', ember = '#ffb23d';
/**
 * Fire's own target mark, when it differs from the throw's: two still brackets above and below the foe (the throw
 * mark's are either side) in vermilion over ink, with an ember flame-tongue at his chest instead of a round pip.
 * Brushed in the same way, so the two marks read as siblings but never as one another or as the turning lock-on.
 */
function fireMark(c: Ctx, x: number, y: number, k: number, height: number) {
  const r = clamp(height / 26, 20, 34) * 1.12 * (1.5 - 0.5 * k);
  c.save(); c.translate(x, y); c.globalAlpha = 0.35 + 0.65 * k;
  c.rotate(Math.PI / 2);
  for (let i = 0; i < 2; i++) {
    c.rotate(Math.PI);
    crescent(c, r + 1.5, -0.5, 1.0, 9, P.ink, 83 + i);
    crescent(c, r, -0.45, 0.9, 4.2, vermilion, 83 + i);
  }
  c.rotate(-Math.PI / 2);
  // The flame tongue: an ink-edged teardrop pointing up, ember inside.
  tongue(c, 1.25, P.ink); tongue(c, 0.85, ember);
  c.restore();
}
function tongue(c: Ctx, s: number, color: string) {
  c.fillStyle = color; c.beginPath();
  c.moveTo(0, -9 * s); c.quadraticCurveTo(6 * s, -1 * s, 0, 5 * s); c.quadraticCurveTo(-6 * s, -1 * s, 0, -9 * s); c.fill();
}
