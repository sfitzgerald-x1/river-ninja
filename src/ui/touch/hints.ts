import type { CharacterView, HudView } from '../../core/contract';
import { faces, type SwordFace } from './ink';

export type TouchHud = Pick<HudView, 'prompt' | 'lockOn' | 'paused' | 'dead' | 'abilities' | 'run' |
  'shuriken' | 'charge' | 'chargeStage' | 'boss' | 'bossEntrance' | 'player' | 'affordances' | 'throwTarget' | 'fireTarget' | 'keepers'> & { touchControls?: boolean };

/** The touch layer updates the same view before InkHud. Neither viewport size nor pointer lock
 *  identifies a touchscreen on a hybrid device; test the actual controls active this frame. */
export function usesTouchControls(hud: TouchHud) { return hud.touchControls === true; }

/** A committed windup owns release. Otherwise show exactly the opportunity Combat offers. */
export function swordFace({ chargeStage, affordances, prompt }: Pick<TouchHud, 'chargeStage' | 'affordances' | 'prompt'>): SwordFace {
  if (chargeStage) return chargeStage;
  if (affordances?.includes('backstab')) return 'backstab';
  if (affordances?.includes('plunge') || affordances?.includes('dropAttack')) return 'plunge';
  if (affordances?.includes('assassinate') || prompt === 'Assassinate') return 'assassinate';
  if (affordances?.includes('finish')) return 'finish';
  return 'attack';
}

type Contact = Pick<CharacterView, 'pos' | 'kind' | 'hp' | 'presence' | 'ninjaClass'>;
type Lesson = 'heavy' | 'throw';
export const swordHint = 'Attack: tap for quick, hold for heavy. Full ring: spin.';

// Proximity is only a teaching cue. Combat decides eligibility, line of sight and aim.
export function encounter(
  hud: Pick<TouchHud, 'boss' | 'lockOn' | 'affordances'> & { player?: Contact },
  views?: readonly Contact[],
  allowHeavy = true,
): Lesson | null {
  let lesson: Lesson | null = hud.boss || hud.lockOn || hud.affordances?.includes('throw') ? 'throw' : null;
  const player = hud.player;
  if (!views || !player || (player.presence ?? 1) < 0.95) return lesson;
  const p = player.pos;
  for (const v of views) {
    if (v.kind === 'player' || v.hp <= 0 || v.presence === 0) continue;
    const dx = v.pos.x - p.x, dy = v.pos.y - p.y, dz = v.pos.z - p.z;
    if (dx * dx + dy * dy + dz * dz > 18 * 18) continue;
    // Once Heavy has been taught, the same guard can teach the general throw lesson.
    if (!allowHeavy) return 'throw';
    if (v.kind === 'ninja' && v.ninjaClass === 'heavy') return 'heavy';
    lesson = 'throw';
  }
  return lesson;
}

/** The seal, not a separate target or floating prompt, shows what the next strike does. */
export class CombatHints {
  private readonly count = document.createElement('span');
  private readonly hint = document.createElement('span');
  private ammo = -1;
  private taught = { heavy: false, throw: false };
  private lesson: Lesson | null = null;
  private until = 0;
  private face: SwordFace = 'attack';
  private fill = 0;
  private readonly mark: Element;
  private readonly word: Element;
  private readonly arc: Element;

  get contextual() {
    return this.face === 'assassinate' || this.face === 'backstab' || this.face === 'finish' || this.face === 'plunge';
  }

  constructor(private button: HTMLButtonElement, private sword: HTMLButtonElement) {
    this.mark = sword.querySelector('.mark')!;
    this.word = sword.querySelector('text')!;
    this.arc = sword.querySelector('.progress')!;
    this.count.className = 'ammo';
    this.hint.className = 'touch-hint';
    this.hint.hidden = true;
    button.appendChild(this.count);
    button.after(this.hint);
  }

  used(action: Lesson) {
    if (action === 'throw') this.taught.throw = true;
    if (this.lesson === action) this.hideLesson();
  }

  private hideLesson() {
    this.lesson = null;
    this.hint.classList.remove('heavy');
    this.hint.hidden = true;
  }

  update(hud: TouchHud, views?: readonly Contact[]) {
    if (this.ammo !== hud.shuriken) {
      this.ammo = hud.shuriken;
      this.count.textContent = String(this.ammo);
      this.button.setAttribute('aria-label', `Throw shuriken, ${this.ammo} remaining`);
      this.button.setAttribute('aria-disabled', String(this.ammo === 0));
    }
    const face = swordFace(hud);
    if (this.face !== face) {
      this.face = face;
      this.sword.dataset.face = face;
      this.mark.setAttribute('d', faces[face].path);
      this.word.textContent = faces[face].label;
      this.sword.setAttribute('aria-label', face === 'attack' ? swordHint : faces[face].label);
      this.hideLesson();
    }
    const fill = face === 'spin' ? 100 : face === 'heavy' ? Math.min(99, Math.floor(100 * hud.charge)) : 0;
    if (fill !== this.fill) {
      this.fill = fill;
      this.arc.setAttribute('stroke-dashoffset', String(100 - fill));
    }
    if (face !== 'attack') return;
    if (this.lesson && (performance.now() >= this.until || (this.lesson === 'throw' && !this.ammo))) this.hideLesson();
    if (this.lesson === 'heavy' || (this.taught.heavy && (this.taught.throw || !this.ammo))) return;
    const nearby = encounter(hud, views, !this.taught.heavy);
    if (!nearby) return;
    // Teach the sword before the star, even if the first opponent is unarmoured.
    const next = this.taught.heavy ? nearby : 'heavy';
    if (this.taught[next] || (next === 'throw' && !this.ammo)) return;
    this.taught[next] = true;
    this.lesson = next;
    this.until = performance.now() + 5000;
    this.hint.classList.toggle('heavy', next === 'heavy');
    this.hint.textContent = next === 'heavy' ? swordHint : 'Tap Star to throw';
    this.hint.hidden = false;
  }
}
