import type { GameEvents, HudView } from '../core/contract';
import type { EventBus } from '../core/events';
import type { CueQueue } from './cues';

const lesson = 'sorceressJump';
const duration = 2.6;

/** A ground swing starts a candidate, not a caption. Wait through its active frames:
 * the blade may still reach her or meet a guard as he lunges. */
export class SorceressHint {
  private pending = false;
  private left = 0;
  get alpha() { return Math.min(1, this.left / 0.24, (duration - this.left) / 0.12); }

  attach(bus: EventBus<GameEvents>, cues: CueQueue, view: () => HudView | null) {
    const clear = () => { this.pending = false; this.left = 0; };
    clear();
    const touched = (e: GameEvents['hit'] | GameEvents['deflect']) => {
      const v = view();
      return e.attackerId === v?.player?.id && v.sorceresses?.some(s => s.id === e.targetId);
    };
    return [
      bus.on('swipe', e => {
        const v = view(), player = v?.player;
        if (!player || player.id !== e.ownerId || cues.told(lesson)) return;
        const p = player.pos;
        this.pending = !e.air && !!v?.sorceresses?.some(s => s.hp > 0 && s.pos.y - p.y > 1.8 &&
          Math.hypot(s.pos.x - p.x, s.pos.z - p.z) <= 4.5);
      }),
      bus.on('deflect', e => { if (this.pending && touched(e)) this.pending = false; }),
      bus.on('hit', e => { if (touched(e)) { clear(); cues.tell(lesson); } }),
      bus.on('runStart', clear), bus.on('runEnd', clear), bus.on('playerDied', clear),
    ];
  }

  update(dt: number, v: HudView, cues: CueQueue) {
    if (v.paused) return;
    if (v.dead || v.bossEntrance || !v.player) { this.pending = false; this.left = 0; return; }
    const phase = v.player.attackPhase;
    if (this.pending && phase !== 'startup' && phase !== 'active') {
      this.pending = false;
      cues.tell(lesson);
      this.left = duration;
    }
    this.left = Math.max(0, this.left - dt);
  }
}
