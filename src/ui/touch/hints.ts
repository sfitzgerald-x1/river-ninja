import type { CharacterView, HudView } from '../../core/contract';

export type TouchHud = Pick<HudView, 'prompt' | 'lockOn' | 'paused' | 'dead' | 'abilities' | 'run' |
  'shuriken' | 'boss' | 'player' | 'affordances'>;

type Contact = Pick<CharacterView, 'pos' | 'kind' | 'hp' | 'presence'>;

// Proximity is only a teaching cue. Combat decides eligibility, line of sight and aim.
export function encounter(hud: Pick<TouchHud, 'boss' | 'lockOn' | 'affordances'> & { player?: Contact }, views?: readonly Contact[]) {
  if (hud.boss || hud.lockOn || hud.affordances?.includes('throw')) return true;
  const player = hud.player;
  if (!views || !player || (player.presence ?? 1) < 0.95) return false;
  const p = player.pos;
  for (const v of views) {
    if (v.kind === 'player' || v.hp <= 0 || v.presence === 0) continue;
    const dx = v.pos.x - p.x, dy = v.pos.y - p.y, dz = v.pos.z - p.z;
    if (dx * dx + dy * dy + dz * dz <= 18 * 18) return true;
  }
  return false;
}

/** Only one cue at a time. Neither owns a touch; the strike wash is part of the look area. */
export class CombatHints {
  private readonly count = document.createElement('span');
  private readonly hint = document.createElement('span');
  private ammo = -1;
  private taught = false;
  private until = 0;
  private prompt: string | null = null;

  constructor(private button: HTMLButtonElement) {
    this.count.className = 'ammo';
    this.hint.className = 'touch-hint';
    this.hint.hidden = true;
    button.appendChild(this.count);
    button.after(this.hint);
  }

  thrown() {
    this.taught = true;
    if (this.until) this.hideThrow();
  }

  private hideThrow() {
    this.until = 0;
    this.hint.hidden = true;
  }

  update(hud: TouchHud, views?: readonly Contact[]) {
    if (this.ammo !== hud.shuriken) {
      this.ammo = hud.shuriken;
      this.count.textContent = String(this.ammo);
      this.button.setAttribute('aria-label', `Throw shuriken, ${this.ammo} remaining`);
      this.button.setAttribute('aria-disabled', String(this.ammo === 0));
    }
    if (this.prompt !== hud.prompt) {
      this.prompt = hud.prompt;
      const strike = !!this.prompt && /assassinate|plunge/i.test(this.prompt);
      this.until = 0;
      this.hint.classList.toggle('strike', strike);
      this.hint.hidden = !strike;
      if (strike) this.hint.textContent = 'Tap — Assassinate';
    }
    if (this.prompt) return;
    if (this.until && (!this.ammo || performance.now() >= this.until)) this.hideThrow();
    if (!this.taught && this.ammo > 0 && encounter(hud, views)) {
      this.taught = true;
      this.until = performance.now() + 5000;
      this.hint.textContent = 'Tap to throw (auto-aims)';
      this.hint.hidden = false;
    }
  }
}
