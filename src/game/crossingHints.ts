// The hint at a crossing that needs a power (contract: Crossing, GameEvents.hint). Owned by the captain.
// The user: "we should find a way to hint at using phaze though so players dont get stuck". This decides WHEN the line and the
// ghost show and which crossings are crossed; the HUD, touch and VFX only draw what the event says. Pure state: the game
// steps it once per fixed step, after the sim step.
import type { AbilityId, Actor, Crossing, GameEvents } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { isBossActor } from '../mechanics/shared/enemy';

/** Falls since he last crossed that bring the ghost. */
export const GHOST_FALLS = 2;

/** The player at the end of a sim step. */
export interface CrossingFacts {
  pos: Vec3;
  alive: boolean;
  grounded: boolean;
  /** Is somebody after him (see `pursued`)? Asked only while he stands on a crossing's near ground. */
  pursued(): boolean;
  has(power: AbilityId): boolean;
}
interface Bus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}
interface State {
  def: Crossing;
  crossed: boolean;
  falls: number;
  /** He stands on `near`, or is in the air from there. */
  from: boolean;
  /** What the readers were last told. */
  stage: 0 | 1 | 2;
  lacks: boolean;
}

const inside = (p: Vec3, b: Box3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

/** A living boss in his fight, or any other living hostile on alert (a boss waiting at his post does not count). */
export const pursued = (actors: readonly Actor[]): boolean =>
  actors.some((a) => a.faction === 'enemy' && a.hp() > 0 && (isBossActor(a) ? a.bossInfo().engaged : a.awareness() === 'alert'));

export class CrossingHints {
  private readonly all: State[];
  private fellBefore = false;
  private readonly fell = new Set<State>();

  constructor(crossings: readonly Crossing[], private readonly bus: Bus, saved: readonly number[] = []) {
    this.all = crossings.map((def) => ({ def, crossed: saved.includes(def.id), falls: 0, from: false, stage: 0, lacks: false }));
    // (comes from inside the sim step: `from` is still that of the jump the return ends)
    bus.on('playerReturned', (e) => {
      if (e.reason === 'unstuck') return;
      for (const c of this.all) {
        if (!c.from) continue;
        c.from = false;
        c.falls++;
        this.fell.add(c);
      }
    });
  }

  /** Crossing ids he has crossed, ascending (RunSave.crossed). */
  crossedIds(): number[] {
    return this.all.filter((c) => c.crossed).map((c) => c.def.id).sort((a, b) => a - b);
  }

  /** Once per fixed step, after the sim step. True when he has just crossed one for the first time (to be saved). */
  step(p: CrossingFacts): boolean {
    let news = false;
    for (const c of this.all) {
      const near = p.alive && p.grounded && inside(p.pos, c.def.near);
      if (!p.alive) c.from = false;
      else if (p.grounded) c.from = near;
      // on the ground past it, however he got there (a step through, the rim beside the landing, a start or a resume)
      if (p.alive && p.grounded && (inside(p.pos, c.def.landing) || c.def.beyond?.some((b) => inside(p.pos, b)))) {
        news ||= !c.crossed;
        c.crossed = true;
        c.falls = 0;
      }
      const lacks = !p.has(c.def.power);
      const stage = !near || p.pursued() ? 0 : c.falls >= GHOST_FALLS && !lacks ? 2 : c.crossed ? 0 : 1;
      const firstFall = this.fell.has(c) && !this.fellBefore;
      if (firstFall) this.fellBefore = true;
      const lacksShown = stage > 0 && lacks;
      if (stage === c.stage && lacksShown === c.lacks && !firstFall) continue;
      c.stage = stage;
      c.lacks = lacksShown;
      this.bus.emit('hint', { id: c.def.id, stage, ...(lacksShown ? { lacksPower: true as const } : {}), ...(firstFall ? { firstFall: true as const } : {}) });
    }
    this.fell.clear();
    return news;
  }
}
