// The lights of the wells of the battles for a heart (`Battle.well`): which of them burns, since when, and with whose leaves.
//  - `wellOpened`: World Art's seal, chains and lid clear in 1.2 s; the light comes up on the uncovered water.
//  - The game's list (`setBattles`, every frame) says how each stands: one that was open already (a load, a return) burns from the first
//    frame, without its opening; one drunk from is dark; one whose battle begins anew is shut.
//  - `wellDrunk`: the light runs into him, and is gone.
import type * as T from 'three';
import type { BattleView, GameEvents, Level } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { type Fall, type PipWell, PipWellLight, SCATTER } from './pipWell';

/** s from the step the battle is won until the water is uncovered (World Art's drinkingWell.ts). */
export const UNCOVER = 1.2;
/** Long ago: a well found open. */
const LONG = 1000;
const NEAR = 30;
interface Well { group: number; at: PipWell; light?: PipWellLight; fall: Fall }
/** What falls round a well: snow where it snows, else what the nearest tree that sheds has. */
export function fallAt(at: Vec3, decor: Level['decor'] | undefined, snow: number): Fall {
  if (snow > 0.3) return 'snow'; let best: Fall = 'maple', d = NEAR;
  for (const t of decor ?? []) if (t.kind === 'maple' || t.kind === 'blossom') { const q = Math.hypot(t.pos.x - at.x, t.pos.z - at.z); if (q < d) { d = q; best = t.kind === 'maple' ? 'maple' : 'petal'; } }
  return best;
}

export class WellLights {
  private wells: Well[] = []; private scene?: T.Scene; private time = 0; private chest: Vec3 = { x: 0, y: 0, z: 0 };
  init(scene: T.Scene) { this.scene = scene; this.build(); }
  setLevel(level: Partial<Pick<Level, 'battles' | 'decor'>>, snowAt: (y: number) => number) {
    this.dispose(); this.wells = (level.battles ?? []).flatMap(b => (b.well ? [{ group: b.groupId, at: { pos: { ...b.well } }, fall: fallAt(b.well, level.decor, snowAt(b.well.y)) }] : [])); this.build();
  }
  /** Made at once, hidden, so that nothing has to be compiled at the end of a fight. */
  private build() { if (this.scene) for (const w of this.wells) w.light ??= new PipWellLight(this.scene, w.fall); }
  attach(bus: EventBus<GameEvents>, now: () => number) {
    const of = (id: number) => this.wells.find(w => w.group === id);
    return [
      bus.on('wellOpened', e => { const w = of(e.groupId); if (w) { w.at.litAt = now() + UNCOVER; w.at.drunkAt = undefined; } }),
      bus.on('wellDrunk', e => { const w = of(e.groupId); if (w) { w.at.litAt ??= now() - LONG; w.at.drunkAt = now(); } }),
      bus.on('runStart', () => this.clear()),
    ];
  }
  clear() { for (const w of this.wells) w.at.litAt = w.at.drunkAt = undefined; }
  setBattles(list: readonly BattleView[]) {
    for (const b of list) {
      const w = this.wells.find(q => q.group === b.groupId); if (!w) continue;
      if (b.state !== 'won') w.at.litAt = w.at.drunkAt = undefined;
      else if (b.drunk) { if (w.at.drunkAt === undefined) w.at.litAt = undefined; }
      else if (w.at.litAt === undefined) w.at.litAt = this.time - LONG;
    }
  }
  /** `chest`: where his is; the light runs to it as he drinks. */
  update(time: number, chest?: Vec3) {
    this.time = time; if (chest) { this.chest.x = chest.x; this.chest.y = chest.y; this.chest.z = chest.z; }
    for (const { at, light } of this.wells) light?.update(at.litAt === undefined || (at.drunkAt !== undefined && time - at.drunkAt > SCATTER) ? undefined : at, time, this.chest);
  }
  dispose() { for (const w of this.wells) w.light?.dispose(); this.wells = []; }
  /** For tests: how each well stands. */
  get state() { return this.wells.map(w => ({ group: w.group, fall: w.fall, ...w.at, shown: !!w.light?.root.visible })); }
}
