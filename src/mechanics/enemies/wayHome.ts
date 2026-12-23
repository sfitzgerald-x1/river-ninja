// THE WAY HOME of a red who has lost the player (the Lead, 26e4bf82). He walks straight at his post; whoever is stuck on that way comes
// here: he asks for the way ON FOOT and walks it point by point; without one he goes back the way he came; that failing too he stands
// where he is, and tries again after WAY.waits. His post stays his post. This file decides WHERE he goes; ninja.ts moves him.
// Nothing in here runs, and but for the trail's one buffer nothing is allocated, for a red who was never stuck.
import type { Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { BODY_SIZE, type Solid } from '../../core/contract';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { MOVE } from '../shared/tuning';
import { tooWet, WADES } from '../shared/water';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import { groundTopY, hazardAt } from './steer';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export const WAY = {
  waits: [20, 40, 60] as readonly number[], // s he stands before each new try; the last one again and again
  asks: 2, // times he asks once more from a point he could not get on from
  askMax: 40, // s one question may stay open before it counts as 'unproven' (15 new cells a step, shared by all who can wait; he stands meanwhile)
  looks: 40, // places along a finished route looked at in one step
  leg: 3, // m: the longest leg between two of the planner's cells
  lookAgain: 0.5, // s until he looks again whether the next point of his path is open
  shoved: 0.5, // m from where he asked: the answer is none for where he is now (nearer, only its first leg is looked at again)
  arrive: 0.35, // m: a point on the way is reached (his post by its own, narrower, measure)
  wade: WADES, // m of water on the way at most (shared/water.ts)
  aside: 0.1, // m off the line of his leg: the rest of it is looked at again for deep water (wetAhead)
  crumbs: 24, // points of his path kept at most
  crumbEvery: 2, // m between them
  leave: 2, // m from his post: from here on he is away from it
  loop: 0.6, // m: back at a point of his path (nearer than the thinnest wall lets two bodies stand on either side of it)
  probe: 0.3, // m between the places looked at along a route
} as const;

/** The ground planner in the words of the question; one for each red: a planner keeps GRID.openSlots searches open
 *  and has further askers wait, and with his own nobody waits for a mate's. (The cells one has opened, and each step's budget, they share all the same.) */
export const footPlanner = (phys: PhysicsWorld): WayPlanner => {
  const g = new GroundPlanner(phys, R, H, GRID.maxRise, WAY.wade);
  g.gentle = true; // (his question can wait: 15 new cells a step for all such askers together, not 100)
  return {
    path: (from, to, now) => {
      const r = g.path(from, to, 1, now);
      return r === PENDING ? 'unknown' : isPartial(r) ? 'unproven' : (r ?? 'none');
    },
  };
};

/** A few points of the path he has gone since he left his post, the first and the last always among them. One buffer, never grown. */
export class Trail {
  private readonly p = new Float64Array(WAY.crumbs * 3);
  n = 0;
  /** How many solids the level had when it began: a wall set up since then is no part of the way he came. */
  solids = 0;
  clear(): void {
    this.n = 0;
  }
  at(i: number): Vec3 {
    return { x: this.p[i * 3], y: this.p[i * 3 + 1], z: this.p[i * 3 + 2] };
  }
  last(): Vec3 | null {
    return this.n ? this.at(this.n - 1) : null;
  }
  pop(): void {
    if (this.n) this.n--;
  }
  private gap(i: number, x: number, y: number, z: number): number {
    return Math.hypot(this.p[i * 3] - x, this.p[i * 3 + 1] - y, this.p[i * 3 + 2] - z);
  }
  /** He is here now: a new point once he is WAY.crumbEvery from the last one. Back at an older point, the loop between is forgotten. */
  add(x: number, y: number, z: number): void {
    if (this.n && this.gap(this.n - 1, x, y, z) < WAY.crumbEvery) return;
    for (let i = 0; i < this.n - 1; i++)
      if (this.gap(i, x, y, z) < WAY.loop) {
        this.n = i + 1;
        return;
      }
    if (this.n === WAY.crumbs) this.thin();
    this.p[this.n * 3] = x;
    this.p[this.n * 3 + 1] = y;
    this.p[this.n * 3 + 2] = z;
    this.n++;
  }
  /** Drop the inner point his path needs least (the one nearest to lying straight between its neighbours): corners and doors stay. */
  private thin(): void {
    const p = this.p;
    let drop = 1;
    let least = Infinity;
    for (let i = 1; i < this.n - 1; i++) {
      const b = i * 3, c = (i + 1) * 3;
      const more = this.gap(i - 1, p[b], p[b + 1], p[b + 2]) + this.gap(i + 1, p[b], p[b + 1], p[b + 2]) - this.gap(i - 1, p[c], p[c + 1], p[c + 2]);
      if (more < least) {
        least = more;
        drop = i;
      }
    }
    p.copyWithin(drop * 3, (drop + 1) * 3, this.n * 3);
    this.n--;
  }
}

/** What he may not cross, besides solids. */
export interface Limits {
  /** Steering.closed: the edge of an unwon battle's ground. */
  closed?: (from: Vec3, x: number, z: number) => boolean;
  /** His own guard box: is x/z inside it? Null: he has none. */
  inBox: ((x: number, z: number) => boolean) | null;
}
/**
 * May he walk this route from `from`? Looked at every WAY.probe along every leg: battle edge, guard box, deep water and kill volumes (the
 * planner knows these two at its cells' points only, the first two not at all), river water over WAY.wade. And solids on the first and
 * the last leg: the planner ends a cell BESIDE its goal and never looks at what stands between that cell and the goal.
 */
export const mayWalk = (phys: PhysicsWorld, from: Vec3, route: readonly Vec3[], lim: Limits, solids = true): boolean => new RouteLook(phys, from, route, lim, solids).run(Infinity) === true;

/** mayWalk in slices: a long route is some hundred looks, too many for one step. */
export class RouteLook {
  private k = 0;
  private i = 0;
  private a: Vec3;
  private was: Vec3;
  constructor(
    private readonly phys: PhysicsWorld,
    from: Vec3,
    private readonly route: readonly Vec3[],
    private readonly lim: Limits,
    /** False: only what he may not cross counts, not walls and floors (a point of his own path, round a corner he has come round himself). */
    private readonly solids = true,
  ) {
    this.a = this.was = from;
  }
  /** Goes on for `looks` places. 'more': not at the end yet. */
  run(looks: number): boolean | 'more' {
    const { phys, route, lim } = this;
    for (; this.k < route.length; this.k++, this.i = 0) {
      const a = this.a, b = route[this.k], len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.ceil(len / WAY.probe));
      const ends = this.k === 0 || this.k === route.length - 1;
      while (this.i < n) {
        if (looks-- <= 0) return 'more';
        const i = ++this.i;
        const q = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
        if (lim.closed?.(this.was, q.x, q.z)) return false;
        if (lim.inBox && !lim.inBox(q.x, q.z)) return false;
        if (hazardAt(phys, q)) return false;
        const w = phys.waterAt(q.x, q.z);
        if (w && w.surfaceY - q.y > WAY.wade) return false;
        // a cut narrower than a cell: the planner knows the floor at its cells' points only (a leg longer than that says nothing about the ground between)
        if (this.solids && len <= WAY.leg && q.y - groundTopY(phys, q.x, q.z, q.y + MOVE.stepHeight + 0.05) > GRID.maxRise) return false;
        // (the planner's own thin probe: half his radius, from a step above the higher end)
        if (this.solids && ends && i < n) {
          const y = Math.max(a.y, b.y, phys.terrainHeight(q.x, q.z)) + MOVE.stepHeight + 0.001;
          if (!phys.isFree(bodyBox({ pos: { x: q.x, y, z: q.z }, radius: R * 0.5, height: H - MOVE.stepHeight - 0.03 }))) return false;
        }
        this.was = q;
      }
      this.a = b;
    }
    return true;
  }
}
const FLOOR: { y: number; solid: Solid | null } = { y: 0, solid: null };
/** Does the straight line from `from` (feet) to `to` lead him into a river deeper than he wades? Looked at every WAY.probe over the floor HE would walk on, step
 *  for step from his feet (RouteLook takes the height between the leg's two ends for the floor). Allocates nothing. */
export function wetAhead(phys: PhysicsWorld, from: Vec3, to: Vec3): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / WAY.probe));
  let y = from.y;
  for (let i = 1; i <= n; i++) {
    const x = from.x + ((to.x - from.x) * i) / n, z = from.z + ((to.z - from.z) * i) / n;
    y = phys.groundHeight(x, z, y + MOVE.stepHeight + 0.05, FLOOR).y;
    if (tooWet(phys, x, z, y + 0.05)) return true;
  }
  return false;
}
/** What WayHome needs of it. */
export type Look = Pick<RouteLook, 'run'>;

export type WayPhase = 'ask' | 'walk' | 'back' | 'wait';

/** One red's way home, from the step he was stuck to the step he is there (or is woken: then the whole of it is dropped). */
export class WayHome {
  phase: WayPhase = 'ask';
  /** The question he is waiting on. `turned`: asked from the goal to him. */
  held: { from: Vec3; to: Vec3; since: number; turned: boolean; asker: WayAsker } | null = null;
  /** Sim time of his next try, while he waits. */
  nextAt = Infinity;
  /** Tries that have ended in waiting. */
  tries = 0;
  private route: Vec3[] = [];
  private i = 0;
  private asks = 0;
  /** A route the planner gave, while it is being looked at. */
  private look: { route: Vec3[]; at: Look } | null = null;
  /** The trail's length when he last looked whether its last point can be reached, and when that was. */
  private looked = -1;
  private lookedAt = -Infinity;
  /** The line of the leg he walks: where it began, and the point it leads to (x, z). */
  private readonly leg = { x: NaN, z: NaN, toX: NaN, toZ: NaN };

  constructor(
    private readonly planner: WayPlanner,
    private readonly trail: Trail | null,
  ) {}

  /** Does he look for a way on this step (and not walk one, or wait)? */
  asking(now: number): boolean {
    return this.phase === 'ask' || (this.phase === 'wait' && now >= this.nextAt);
  }
  /** Moved by something else (a climb) meanwhile: the question is asked anew from where he is then. */
  drop(): void {
    this.held = this.look = null;
  }

  /** Where he walks on this step; null: he stands. `may`: mayWalk, in slices; `sees`: a bounded look, is it a plain walk from here to there? `open`: can the
   *  next point of his own path still be reached (nothing stands there that did not stand there then, or he sees round it)? */
  step(now: number, pos: Vec3, to: Vec3, may: (from: Vec3, route: readonly Vec3[]) => Look, sees: (p: Vec3) => boolean, open: (p: Vec3) => boolean): Vec3 | null {
    if (this.phase === 'wait') {
      if (now < this.nextAt) return null;
      this.phase = 'ask';
      this.asks = 0;
    }
    // (moved since he asked, by a shove or a mate: the question, or the look at its route, is begun anew from here)
    const f = this.held?.from;
    if (f && Math.hypot(pos.x - f.x, pos.y - f.y, pos.z - f.z) > WAY.shoved) this.drop();
    if (this.phase === 'ask') this.ask(now, pos, to, may, sees);
    if (this.phase === 'back' && !this.open(now, open)) this.wait(now);
    return this.goal();
  }
  /** Is the way to the next point of his path still open? Looked at for each, and again every WAY.lookAgain s: a gate may shut while he walks. He has walked it himself, so its corners are no question; but a gate that
   *  has closed, or a wall that was not there, would have him run round it. */
  private open(now: number, still: (p: Vec3) => boolean): boolean {
    const p = this.trail!.last();
    if (!p) return false;
    if (this.looked === this.trail!.n && now - this.lookedAt < WAY.lookAgain) return true;
    this.looked = this.trail!.n;
    this.lookedAt = now;
    return still(p);
  }
  private goal(): Vec3 | null {
    return this.phase === 'walk' ? this.route[this.i] : this.phase === 'back' ? this.trail!.last() : null;
  }
  /** Is he off the line of his leg to `goal` (step's answer): shoved, or begun beside its first point? Then the line runs from here from now on, and what
   *  lies on it has not been looked at. */
  aside(pos: Vec3, goal: Vec3): boolean {
    const l = this.leg;
    if (l.toX !== goal.x || l.toZ !== goal.z) {
      const a = this.phase === 'walk' && this.i > 0 ? this.route[this.i - 1] : pos;
      l.x = a.x;
      l.z = a.z;
      l.toX = goal.x;
      l.toZ = goal.z;
    }
    const dx = l.toX - l.x, dz = l.toZ - l.z;
    if (Math.abs((pos.x - l.x) * dz - (pos.z - l.z) * dx) <= WAY.aside * Math.hypot(dx, dz)) return false;
    l.x = pos.x;
    l.z = pos.z;
    return true;
  }
  /** Carried off his way altogether (out of a river he was pushed into): the way he was on is none from here, he asks anew. One who waits waits on. */
  anew(): void {
    this.drop();
    if (this.phase !== 'wait') this.phase = 'ask';
  }
  /** Is the point he walks to now the end of the way? */
  atLast(): boolean {
    return this.phase === 'walk' ? this.i === this.route.length - 1 : this.phase === 'back' && this.trail!.n === 1;
  }

  private ask(now: number, pos: Vec3, to: Vec3, may: (from: Vec3, route: readonly Vec3[]) => Look, sees: (p: Vec3) => boolean): void {
    const h = (this.held ??= { from: { ...pos }, to: { ...to }, since: now, turned: false, asker: newWayAsker() });
    let refused = false;
    if (!this.look) {
      // (a gentle planner takes a stair's cell of up to GRID.stairRise)
      let r = wayOnFoot(h.asker, this.planner, h.turned ? h.to : h.from, h.turned ? h.from : h.to, now, GRID.stairRise + 0.1);
      if (r === 'unknown') {
        if (now - h.since < WAY.askMax) return; // (he stands, and asks the same again on the next step)
        r = 'unproven';
      }
      if (typeof r !== 'string') {
        // FROM HIM TO THE POST: its points are then in his order, and the planner looks at the walls between its start and its first cell
        // but not between its last cell and its goal, and he is the one who stands against a wall. If the post does so too, that last
        // leg may lead through it: then once the other way round, from the post to him.
        const route = h.turned ? [...r.slice(0, -1).reverse(), { ...h.to }] : r;
        if (route.length) this.look = { route, at: may(h.from, route) };
        else refused = true;
      }
    }
    if (this.look) {
      const { route, at } = this.look, ok = at.run(WAY.looks);
      if (ok === 'more') return; // (he stands, and looks on along it on the next step)
      this.look = null;
      if (ok) {
        // (moved a little since he asked, WAY.shoved at most: the search stands, but the first leg was looked at from the old spot. Not clear from here: anew)
        const f = h.from, moved = Math.hypot(pos.x - f.x, pos.y - f.y, pos.z - f.z) > 1e-3;
        this.held = null;
        if (moved && may(pos, [route[0]]).run(Infinity) !== true) return;
        this.set(route);
        return;
      }
      refused = true;
    }
    if (refused && !h.turned) {
      h.turned = true;
      h.since = now;
      return;
    }
    this.held = null;
    this.noWay(now, to, sees);
  }
  private set(route: Vec3[]): void {
    this.phase = 'walk';
    this.route = route;
    this.i = 0;
  }
  /** No way on foot that he may take: back the way he came, as far as it is open (`open`). On a later try he takes neither that nor the
   *  straight way unless he sees it is clear, so he does not run to and fro. */
  private noWay(now: number, to: Vec3, sees: (p: Vec3) => boolean): void {
    if (this.tries > 0 && sees(to)) {
      this.asks = WAY.asks;
      this.set([{ ...to }]);
      return;
    }
    if (this.trail?.n) this.goBack();
    else this.wait(now);
  }
  private goBack(): void {
    this.phase = 'back';
    this.looked = -1;
  }
  private wait(now: number): void {
    this.phase = 'wait';
    this.held = this.look = null;
    this.route = [];
    this.nextAt = now + WAY.waits[Math.min(this.tries, WAY.waits.length - 1)];
    this.tries++;
  }

  /** He is at the point step() gave. 'home': the end of the route; 'back': where the way he came began; null: on to the next. */
  reached(now: number): 'home' | 'back' | null {
    if (this.phase === 'walk') return ++this.i >= this.route.length ? 'home' : null;
    this.trail!.pop();
    if (this.trail!.n) return null;
    this.wait(now);
    // (he stands where the way he came began, and that may be a few metres from his post, if he left it by a leap: he looks again at once. No loop: his
    // path is used up, and the next wait is the longer one)
    this.nextAt = now;
    return 'back';
  }
  /** He could not get to it in time. */
  failed(now: number): void {
    if (this.phase === 'walk' && this.asks < WAY.asks) {
      this.asks++;
      this.phase = 'ask';
    } else if (this.phase === 'walk' && this.tries === 0 && this.trail?.n) this.goBack();
    else this.wait(now);
  }
}
