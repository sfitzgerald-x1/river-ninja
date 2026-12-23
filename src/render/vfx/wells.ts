// The lights of the wells of the battles for a heart (`Battle.well`): which of them burns, since when, and with whose leaves.
//  - The game's list (`setBattles`, every frame before `update`) says how each stands. While its lid falls (`opening`) it is dark; on the first
//    frame that it is down the light comes up. One that was open already (a load, a return) burns from the first frame, without its opening;
//    one drunk from is dark; one whose battle begins anew is shut.
//  - `wellDrunk`: the light runs into him, and is gone.
import type * as T from 'three';
import type { BattleView, GameEvents, Level } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { type Fall, type PipWell, PipWellLight, SCATTER } from './pipWell';

/** Long ago: a well found open. */
const LONG = 1000;
const NEAR = 30;
/** `lid`: it has been seen falling. `burn`: from the next frame on it burns, coming up now or long since. */
interface Well { lid?: boolean; burn?: 'up' | 'long'; group: number; at: PipWell; light?: PipWellLight; fall: Fall }
/** What falls round a well: snow where it snows, else what the nearest tree that sheds has. */
export function fallAt(at: Vec3, decor: Level['decor'] | undefined, snow: number): Fall {
  if (snow > 0.3) return 'snow'; let best: Fall = 'maple', d = NEAR;
  for (const t of decor ?? []) if (t.kind === 'maple' || t.kind === 'blossom') { const q = Math.hypot(t.pos.x - at.x, t.pos.z - at.z); if (q < d) { d = q; best = t.kind === 'maple' ? 'maple' : 'petal'; } }
  return best;
}

export class WellLights {
  private wells: Well[] = []; private scene?: T.Scene; private chest: Vec3 = { x: 0, y: 0, z: 0 };
  init(scene: T.Scene) { this.scene = scene; this.build(); }
  setLevel(level: Partial<Pick<Level, 'battles' | 'decor'>>, snowAt: (y: number) => number) {
    this.dispose(); this.wells = (level.battles ?? []).flatMap(b => (b.well ? [{ group: b.groupId, at: { pos: { ...b.well } }, fall: fallAt(b.well, level.decor, snowAt(b.well.y)) }] : [])); this.build();
  }
  /** Made at once, hidden, so that nothing has to be compiled at the end of a fight. */
  private build() { if (this.scene) for (const w of this.wells) w.light ??= new PipWellLight(this.scene, w.fall); }
  attach(bus: EventBus<GameEvents>, now: () => number) {
    const of = (id: number) => this.wells.find(w => w.group === id);
    return [
      bus.on('wellDrunk', e => { const w = of(e.groupId); if (w) { w.at.litAt ??= now() - LONG; w.at.drunkAt = now(); w.lid = w.burn = undefined; } }),
      bus.on('runStart', () => this.clear()),
    ];
  }
  clear() { for (const w of this.wells) this.shut(w); }
  private shut(w: Well, lid?: boolean) { w.at.litAt = w.at.drunkAt = w.burn = undefined; w.lid = lid; }
  setBattles(list: readonly BattleView[]) {
    for (const b of list) {
      const w = this.wells.find(q => q.group === b.groupId); if (!w) continue;
      if (b.state !== 'won' || b.opening !== undefined) this.shut(w, b.state === 'won');
      else if (b.drunk) { if (w.at.drunkAt === undefined) this.shut(w); }
      else if (w.at.litAt === undefined) w.burn ??= w.lid ? 'up' : 'long';
    }
  }
  /** `chest`: where his is; the light runs to it as he drinks. `eye`: the camera. */
  update(time: number, chest?: Vec3, eye?: Vec3) {
    for (const w of this.wells) if (w.burn) { w.at.litAt = w.burn === 'up' ? time : time - LONG; w.lid = w.burn = undefined; }
    if (chest) { this.chest.x = chest.x; this.chest.y = chest.y; this.chest.z = chest.z; }
    for (const { at, light } of this.wells) light?.update(at.litAt === undefined || (at.drunkAt !== undefined && time - at.drunkAt > SCATTER) ? undefined : at, time, this.chest, eye);
  }
  dispose() { for (const w of this.wells) w.light?.dispose(); this.wells = []; }
  /** For tests: how each well stands. */
  get state() { return this.wells.map(w => ({ group: w.group, fall: w.fall, ...w.at, shown: !!w.light?.root.visible })); }
}
