// Input helpers for the scripted bots (test-only): camera-relative input with the camera fields the real kit reads.
import { BODY_SIZE, type Action, type Actor, type InputState } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { norm3, sub3 } from '../../core/math';
import { chestOf, yawToward } from '../shared/targeting';
import { BANDIT } from '../shared/tuning';
import { BANDIT_AI } from './bandit';

/** Where a grunt's swing can reach the player, centre to centre: the blade + the player's body (B-REACH). */
export const gruntContactReach = (): number => BANDIT.swing.bladeReach + BODY_SIZE.player.radius;
/** A bot ROLLS from a grunt whose tell ends within this (m, centre to centre): its contact reach + the shuffle it still
 *  makes in the wind-up (windupShuffle × the tell, ≈ 0.88 m) + a 0.1 m margin — derived, so it follows the tuning. */
export const gruntRollReach = (): number => gruntContactReach() + BANDIT_AI.windupShuffle * BANDIT.swing.telegraph + 0.1;
/** A bot BACKS OFF from a committed grunt within this (m): its contact reach + 0.15 m. */
export const gruntBackOffReach = (): number => gruntContactReach() + 0.15;

/** Input aimed at `target` (camera behind `from`, looking at it), with `down` held and `pressed` this step. */
export function aimedAt(from: Actor, target: { pos: { x: number; y: number; z: number } } & Partial<Actor>, down: Action[] = [], pressed: Action[] = [], yawOffset = 0): InputState {
  const yaw = yawToward(from.pos, target.pos) + yawOffset;
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  const tc = target.bounds ? chestOf(target as Actor) : { x: target.pos.x, y: target.pos.y + 1, z: target.pos.z };
  i.aimDir = norm3(sub3(tc, i.cameraPos));
  return i;
}

/** Input along world yaw `yaw` (camera there), aiming at `look` when given. */
export function alongYaw(from: Actor, yaw: number, look: Actor | null, down: Action[] = ['forward'], pressed: Action[] = []): InputState {
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  i.cameraPos = { x: c.x - Math.sin(yaw) * 3, y: c.y + 1, z: c.z - Math.cos(yaw) * 3 };
  i.aimDir = look ? norm3(sub3(chestOf(look), i.cameraPos)) : { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}

/**
 * BENCH HONESTY (the audit after the Shogun's): ONE rule for every cue a bot answers that is not an enemyTelegraph /
 * dropStart event (an opening seen in a view — a wall stun, a teeter, a recovery —, a perfect dodge's riposte, a grunt
 * left open). Call `update(key, visible, now)` EVERY frame for every cue, before any branch can return (so a cue is
 * seen on its first visible frame even while a higher-priority action runs, and is cleared the frame it ends); then
 * `ready(key, now)` says whether the bot may answer it. Each OCCURRENCE (visible → invisible) gets ONE roll — its
 * reaction delay and whether it is missed — drawn on its first frame; a second occurrence after a gap starts a new wait.
 */
export interface CueRecord {
  key: string;
  start: number;
  react: number;
  miss: boolean;
  /** First frame the bot answered it (null: never). */
  answeredAt: number | null;
}
export class Cues {
  private live = new Map<string, CueRecord>();
  readonly log: CueRecord[] = [];
  constructor(
    private readonly roll: () => { react: number; miss: boolean },
    private readonly keepLog = false,
  ) {}
  update(key: string, visible: boolean, now: number): void {
    const c = this.live.get(key);
    if (!visible) {
      if (c) this.live.delete(key);
      return;
    }
    if (c) return;
    const r = this.roll();
    const rec: CueRecord = { key, start: now, react: r.react, miss: r.miss, answeredAt: null };
    this.live.set(key, rec);
    if (this.keepLog) this.log.push(rec);
  }
  /** Answerable: not missed, its reaction elapsed — and never on the frame it was first seen (at least one observed tick). */
  ready(key: string, now: number, dt = 1 / 60): boolean {
    const c = this.live.get(key);
    return !!c && !c.miss && now - c.start >= Math.max(c.react, dt) - 1e-9;
  }
  /** The live occurrence of `key` (its first frame, roll), or null. */
  current(key: string): Readonly<CueRecord> | null {
    return this.live.get(key) ?? null;
  }
  /** The bot acts on `key` this frame (records the first answer). */
  answer(key: string, now: number): void {
    const c = this.live.get(key);
    if (c && c.answeredAt === null) c.answeredAt = now;
  }
}
