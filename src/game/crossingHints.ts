// The hint at a crossing that needs a power (contract: Crossing, GameEvents.hint). Owned by the captain.
// The user: "we should find a way to hint at using phaze though so players dont get stuck". This decides WHEN the line and the
// ghost show and which crossings are crossed; the HUD, touch and VFX only draw what the event says. Pure state: the game
// steps it once per fixed step, after the sim step.
import type { AbilityId, Actor, Crossing, GameEvents } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { isBossActor } from '../mechanics/shared/enemy';
import type { MotorView } from '../mechanics/shared/player';

/** Falls since he last crossed that bring the ghost. */
export const GHOST_FALLS = 2;

/** The player at the end of a sim step. */
export interface CrossingFacts {
  pos: Vec3;
  alive: boolean;
  /** Standing on ground, and swimming (see `footing`). */
  grounded: boolean;
  swimming: boolean;
  /** Is somebody after him (see `pursued`)? Asked only while he stands on a crossing's near ground. */
  pursued(): boolean;
  has(power: AbilityId): boolean;
}
interface Bus {
  on<K extends keyof GameEvents>(type: K, fn: (e: GameEvents[K]) => void): () => void;
  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void;
}
/** One bridge in one direction: the crossings of a `chain` in travel order, or one crossing of its own. */
interface Way {
  jumps: State[];
  /** Since he last stood past the last jump. */
  falls: number;
  /** The jump he has come to on this way, from the first one's near ground, landing by landing. The pillar between two halves
   *  is near ground both ways: only the way he is on counts a fall from it. */
  at: number;
}
interface State {
  def: Crossing;
  way: Way;
  crossed: boolean;
  /** He stands on `near`; he is in a flight that began there (by a jump or a step off), which a landing, a return, a death
   *  or a swim ends. */
  from: 'no' | 'near' | 'flight';
  /** What the readers were last told. */
  stage: 0 | 1 | 2;
  lacks: boolean;
}

/** Is `p` in the box, or within `m` metres of it on the plan? */
const inside = (p: Vec3, b: Box3, m = 0): boolean => p.x >= b.min.x - m && p.x <= b.max.x + m && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z - m && p.z <= b.max.z + m;
/** Running off a sheer edge he still counts as standing with his middle past it (a body's radius and one step's travel, m).
 *  This only carries on from standing inside `near`: ground beside it is not the near side. */
const EDGE = 1;

/** What the player's motor says of his feet. A run across water is "grounded" to the motor but is no ground: whoever sprints
 *  off the edge skims the river before he sinks and is returned, and that is one flight. Boundary water returns him in the
 *  step he sinks, so a swim seen at the end of a step is ordinary water: he came down there. */
export const footing = (m: Pick<MotorView, 'grounded' | 'skimming' | 'mode'>): Pick<CrossingFacts, 'grounded' | 'swimming'> => ({
  grounded: m.grounded && !m.skimming,
  swimming: m.mode === 'swim',
});

/** A living boss in his fight, or any other living hostile on alert (a boss waiting at his post does not count). Living is
 *  `alive()` or hit points left: the Shogun's echo is alive without any while it appears, and an assassin between two places
 *  has his but is not `alive()`. */
export const pursued = (actors: readonly Actor[]): boolean =>
  actors.some((a) => a.faction === 'enemy' && (a.alive() || a.hp() > 0) && (isBossActor(a) ? a.bossInfo().engaged : a.awareness() === 'alert'));

export class CrossingHints {
  private readonly all: State[];
  /** Saved ids this map has no crossing for: they do nothing here, but stay in the save in case a later map has them again. */
  private readonly unknown: readonly number[];
  private fellBefore = false;
  private readonly fell = new Set<State>();

  constructor(crossings: readonly Crossing[], private readonly bus: Bus, saved: readonly number[] = []) {
    const chains = new Map<number, Way>();
    this.all = crossings.map((def) => {
      const way: Way = (def.chain !== undefined && chains.get(def.chain)) || { jumps: [], falls: 0, at: 0 };
      if (def.chain !== undefined) chains.set(def.chain, way);
      const c: State = { def, way, crossed: saved.includes(def.id), from: 'no', stage: 0, lacks: false };
      way.jumps.push(c);
      return c;
    });
    this.unknown = [...new Set(saved)].filter((id) => !crossings.some((c) => c.id === id));
    // (comes from inside the sim step: `from` is still that of the flight the return ends)
    bus.on('playerReturned', (e) => {
      if (e.reason === 'unstuck') return;
      for (const c of this.all) {
        const fell = c.from === 'flight';
        c.from = 'no';
        if (!fell) continue;
        c.way.falls++;
        this.fell.add(c.way.jumps[0]);
      }
    });
  }

  /** Crossing ids he has crossed, ascending, those of other maps included (RunSave.crossed). */
  crossedIds(): number[] {
    return [...this.unknown, ...this.all.filter((c) => c.crossed).map((c) => c.def.id)].sort((a, b) => a - b);
  }

  /** Once per fixed step, after the sim step. True when he has just crossed one for the first time (to be saved). */
  step(p: CrossingFacts): boolean {
    let news = false;
    for (const c of this.all) {
      const { way } = c;
      const nth = way.jumps.indexOf(c);
      const first = nth === 0;
      const last = way.jumps[way.jumps.length - 1];
      // (a landing on the pillar, his middle still past its edge or not, brings him to the next jump)
      if (p.alive && p.grounded && c.from === 'flight' && c !== last && inside(p.pos, c.def.landing, EDGE)) way.at = nth + 1;
      const near = p.alive && p.grounded && inside(p.pos, c.def.near) && (first || way.at === nth);
      if (!p.alive || (first && near)) way.at = 0;
      if (!p.alive || p.swimming) c.from = 'no';
      else if (p.grounded) c.from = near || (c.from === 'near' && inside(p.pos, c.def.near, EDGE)) ? 'near' : 'no';
      else if (c.from === 'near') c.from = 'flight'; // (a take-off and a return within one step are not seen: one fall more)
      // on the ground past it, however he got there (a step through, the rim beside the landing, a start or a resume)
      if (p.alive && p.grounded && (inside(p.pos, c.def.landing) || c.def.beyond?.some((b) => inside(p.pos, b)))) {
        news ||= !c.crossed;
        c.crossed = true;
        if (c === last) way.falls = way.at = 0;
      }
      const lacks = !p.has(c.def.power);
      const { lineAfter } = c.def;
      const stage = !first || !near || p.pursued() ? 0
        : lineAfter !== undefined ? (way.falls >= lineAfter ? 1 : 0)
        : way.falls >= GHOST_FALLS && !lacks ? 2 : last.crossed ? 0 : 1;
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
