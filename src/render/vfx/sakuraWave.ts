import type { PetalWaveView } from '../../core/contract';
import type { SakuraFrame } from './sakuraCrest';

/** Render from the actual front, never the caster (she may warp). Stop each strip where it
 * broke, including ones stopped early by walls. The harmless remains outlive the last view. */
export class WaveTrack {
  private readonly strips: { x: number; y: number; z: number; broken: number }[] = [];
  private readonly frame: SakuraFrame = { age: 0, yaw: 0, width: 0, height: 0, depth: 0, arc: { x: 0, z: 0, lead: 0 }, strips: this.strips };
  private visible = false;
  private fading = false;
  clear() { this.visible = this.fading = false; }
  sample(w: PetalWaveView | undefined, dt: number, autumn = false): SakuraFrame | null {
    const f = this.frame;
    if (!w) {
      if (!this.visible) return null;
      this.fading = true;
      f.age += dt;
      let last = Infinity;
      for (const s of this.strips) {
        s.broken = Math.max(0, s.broken) + dt;
        last = Math.min(last, s.broken);
      }
      if (last >= 1.5) this.clear();
      return this.visible ? f : null;
    }
    const reset = !this.visible || this.fading || w.t < f.age || w.strips.length !== this.strips.length;
    const elapsed = reset ? 0 : w.t - f.age;
    this.visible = true; this.fading = false;
    f.autumn = autumn; // Retain the owner's season while the broken strips settle.
    f.age = w.t; f.yaw = w.yaw; f.width = w.width; f.distance = w.dist;
    // The warning does no damage. Snap up to knee height at once, then meet the
    // real rise at .5 m. Never exaggerate the height of the rolling hit volume.
    f.height = w.phase === 'swell' ? Math.max(w.height, .5 * (1 - Math.exp(-24 * w.t))) : w.height;
    // The front starts at zero; the damaging back never travels behind the original line.
    f.depth = w.phase === 'roll' ? Math.min(w.thick, w.dist) : w.thick / 2;
    const sin = Math.sin(w.yaw), cos = Math.cos(w.yaw);
    const arc = f.arc;
    arc.x = w.from.x + sin * (w.dist - f.depth / 2);
    arc.z = w.from.z + cos * (w.dist - f.depth / 2);
    arc.lead = w.lead;
    this.strips.length = w.strips.length;
    for (let i = 0; i < this.strips.length; i++) {
      // rightFromYaw is -X at zero yaw; the petal mesh goes from -X to +X.
      const a = w.strips[this.strips.length - 1 - i];
      const s = this.strips[i] ??= { x: 0, y: 0, z: 0, broken: -1 };
      if (a.live || reset) {
        const d = w.dist + w.lead * a.u * a.u - f.depth * .5;
        s.x = w.from.x + sin * d - cos * a.at;
        s.z = w.from.z + cos * d + sin * a.at;
        s.y = a.floor;
        s.broken = a.live ? -1 : 1.5;
      } else s.broken = s.broken < 0 ? 0 : s.broken + elapsed;
    }
    return f;
  }
}
