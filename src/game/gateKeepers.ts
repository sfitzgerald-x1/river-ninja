// The gatekeepers of a barred gate (contract: BarredGate.keepers, HudView.keepers). Owned by the captain.
// The user: "There needs to be some sort of target on the keeper once you reach the gate, and some sort of indication to the
// player on the screen that the keeper must fall." This decides WHEN the line and the marks show and whom they mark; the HUD
// and touch only draw it. It never decides when a gate lifts (src/core/barredGates.ts does). Stepped once per fixed step,
// after the gates.
import type { KeepersGate } from '../core/barredGates';
import type { Actor, CharacterView, HudView } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';

/** m from the shut bar, with a clear line to it: he has reached the gate. Within TOUCH_M he has in any case. */
export const REACH_M = 20;
export const TOUCH_M = 0.6;
/** m from the bar within which he is in the gate's area, beside its court. */
export const AREA_M = 30;
/** s for which the line says that the gate is open. */
export const OPEN_S = 3;
/** m over the feet: the player's eyes. */
const EYE_M = 1.55;

interface Sight {
  lineOfSight(a: Vec3, b: Vec3): boolean;
}
interface Fact {
  pos: Vec3;
  alive: boolean;
}

const near = (p: Vec3, b: Box3): Vec3 => ({ x: Math.min(Math.max(p.x, b.min.x), b.max.x), y: Math.min(Math.max(p.y, b.min.y), b.max.y), z: Math.min(Math.max(p.z, b.min.z), b.max.z) });
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const toBar = (p: Vec3, g: KeepersGate): number => Math.min(...g.def.bar.map((b) => dist(p, near(p, b))));

/** Does he see any of the bar: a free line from his eyes to just before its nearest point, its middle, or near either end? */
function sees(sight: Sight, pos: Vec3, bar: readonly Box3[]): boolean {
  const eye = { x: pos.x, y: pos.y + EYE_M, z: pos.z };
  return bar.some((b) => {
    const at = (k: number): Vec3 => ({ x: b.min.x + (b.max.x - b.min.x) * k, y: (b.min.y + b.max.y) / 2, z: b.min.z + (b.max.z - b.min.z) * k });
    return [near(eye, b), at(0.5), at(0.15), at(0.85)].some((c) => {
      // the point where the line enters the bar (itself a solid), a hand's breadth before it
      let t = 0;
      for (const k of ['x', 'y', 'z'] as const) {
        const d = c[k] - eye[k];
        if (d > 1e-9) t = Math.max(t, (b.min[k] - eye[k]) / d);
        else if (d < -1e-9) t = Math.max(t, (b.max[k] - eye[k]) / d);
      }
      const len = dist(eye, c);
      const s = Math.max(0, t - (len > 1e-9 ? 0.1 / len : 0));
      return sight.lineOfSight(eye, { x: eye.x + (c.x - eye.x) * s, y: eye.y + (c.y - eye.y) * s, z: eye.z + (c.z - eye.z) * s });
    });
  });
}

export class GateKeepers {
  private readonly reached: Set<number>;
  private shown: KeepersGate | null = null;
  private opened: { gate: KeepersGate; left: number } | null = null;

  /** `reached`: the saved gate ids (RunSave.reached); ids this map has no gate for stay in the save. */
  constructor(
    private readonly gates: readonly KeepersGate[],
    private readonly actors: () => readonly Actor[],
    private readonly sight: Sight,
    reached: readonly number[] = [],
  ) {
    this.reached = new Set(reached);
  }

  /** Has this level any gate with keepers? Without one nothing here need be asked. */
  get any(): boolean {
    return this.gates.length > 0;
  }

  /** Ids of the gates he has reached, ascending (RunSave.reached). */
  reachedIds(): number[] {
    return [...this.reached].sort((a, b) => a - b);
  }

  private living(g: KeepersGate): Actor[] {
    return g.open ? [] : this.actors().filter((a) => g.ids.has(a.id) && a.hp() > 0 && !g.released.has(a.id)).sort((a, b) => a.id - b.id);
  }

  /** Every keeper who has fallen, however he died; at an open gate all of them. A save point keeps them as dead
   *  (RunSave.killed), so a death or a load after it finds the gate as it was then. */
  fallenIds(): number[] {
    return this.gates.flatMap((g) => {
      const alive = new Set(this.living(g).map((a) => a.id));
      return [...g.ids].filter((id) => !alive.has(id));
    });
  }

  /** Once per fixed step, after the gates. True when he has just reached one (to be saved). */
  step(p: Fact, dt: number): boolean {
    let news = false;
    if (this.opened && (this.opened.left -= dt) <= 0) this.opened = null;
    if (this.shown?.open && p.alive) this.opened = { gate: this.shown, left: OPEN_S };
    this.shown = null;
    let best = Infinity;
    for (const g of p.alive ? this.gates : []) {
      if (g.open) continue;
      const d = toBar(p.pos, g);
      if (!this.reached.has(g.def.id) && (d <= TOUCH_M || (d <= REACH_M && sees(this.sight, p.pos, g.def.bar)))) {
        this.reached.add(g.def.id);
        news = true;
      }
      const c = g.def.court;
      const over = p.pos.x >= c.min.x && p.pos.x <= c.max.x && p.pos.z >= c.min.z && p.pos.z <= c.max.z;
      if (this.reached.has(g.def.id) && (over || d <= AREA_M) && d < best) {
        best = d;
        this.shown = g;
      }
    }
    if (!p.alive) this.opened = null;
    return news;
  }

  /** For this frame; `views` are the characters as drawn (interpolated). */
  view(views: readonly CharacterView[]): NonNullable<HudView['keepers']> | null {
    const g = this.shown ?? this.opened?.gate;
    if (!g) return null;
    const living = this.living(g).map((a) => {
      const v = views.find((q) => q.id === a.id);
      const at = v?.pos ?? a.pos;
      return { id: a.id, pos: { x: at.x, y: at.y + (v?.height ?? a.bounds().max.y - a.bounds().min.y), z: at.z } };
    });
    return { gateId: g.def.id, total: g.ids.size, fallen: g.ids.size - living.length, living, open: g.open };
  }
}
