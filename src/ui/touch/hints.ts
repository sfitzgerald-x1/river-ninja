import type { CharacterView, HudView } from '../../core/contract';

export type TouchHud = Pick<HudView, 'prompt' | 'lockOn' | 'paused' | 'dead' | 'abilities' | 'run' |
  'shuriken' | 'boss' | 'bossEntrance' | 'player' | 'affordances' | 'throwTarget' | 'fireTarget' | 'keepers'> & { touchControls?: boolean };

/** The touch layer updates the same view before InkHud. Neither viewport size nor pointer lock
 *  identifies a touchscreen on a hybrid device; test the actual controls active this frame. */
export function usesTouchControls(hud: TouchHud) { return hud.touchControls === true; }

const plunge = /plunge/i, assassinate = /assassinate/i;

/** Translate the opportunity, never an embedded desktop binding. Finish needs combat's live cue. */
export function tapPrompt({ prompt, affordances }: Pick<TouchHud, 'prompt' | 'affordances'>): string | null {
  if (affordances?.includes('plunge') || (prompt && plunge.test(prompt))) return 'Tap — Plunge';
  if (affordances?.includes('assassinate') || (prompt && assassinate.test(prompt))) return 'Tap — Assassinate';
  if (affordances?.includes('finish')) return 'Tap — Finish';
  return null;
}

type Contact = Pick<CharacterView, 'pos' | 'kind' | 'hp' | 'presence' | 'ninjaClass'>;
type Lesson = 'heavy' | 'throw';
export const swordHint = 'Tap: quick, hold: heavy';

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

/** Only one cue at a time. Neither owns a touch; the strike wash is part of the look area. */
export class CombatHints {
  private readonly count = document.createElement('span');
  private readonly hint = document.createElement('span');
  private ammo = -1;
  private taught = { heavy: false, throw: false };
  private lesson: Lesson | null = null;
  private until = 0;
  private prompt: string | null = null;

  constructor(private button: HTMLButtonElement) {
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
    const prompt = tapPrompt(hud);
    if (this.prompt !== prompt) {
      this.prompt = prompt;
      this.hideLesson();
      this.hint.classList.toggle('strike', !!prompt);
      if (prompt) { this.hint.textContent = prompt; this.hint.hidden = false; }
    }
    if (this.prompt) return;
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
    this.hint.textContent = next === 'heavy' ? swordHint : 'Tap to throw (auto\u2011aims)';
    this.hint.hidden = false;
  }
}
