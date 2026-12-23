// THE WAY HOME of a red who has lost the player (the Lead, 26e4bf82). He walks straight at his post; whoever is stuck on that way comes
// here: he asks for the way ON FOOT and walks it point by point; without one he goes back the way he came; that failing too he stands
// where he is, and tries again after WAY.waits. His post stays his post. This file decides WHERE he goes; ninja.ts moves him.
// Nothing in here runs, and but for the trail's one buffer nothing is allocated, for a red who was never stuck.
import type { Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { BODY_SIZE } from '../../core/contract';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { MOVE } from '../shared/tuning';
import { newWayAsker, wayOnFoot, type WayAsker, type WayPlanner } from '../shared/wayOnFoot';
import { hazardAt } from './steer';

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export const WAY = {
  waits: [20, 40, 60] as readonly number[], // s he stands before each new try; the last one again and again
  asks: 2, // times he asks once more from a point he could not get on from
  askMax: 10, // s one question may stay open before it counts as 'unproven'
  arrive: 0.35, // m: a point on the way is reached (his post by its own, narrower, measure)
  wade: 0.9, // m of water on the way at most (battle.ts calls deeper water deep)
  crumbs: 24, // points of his path kept at most
  crumbEvery: 2, // m between them
  next: 3, // m: a point of his path this near, on his own level, is only gone to if he sees the way to it is clear
  leave: 2, // m from his post: from here on he is away from it
  loop: 0.6, // m: back at a point of his path (nearer than the thinnest wall lets two bodies stand on either side of it)
  probe: 0.3, // m between the places looked at along a route
} as const;

/** The ground planner in the words of the question; one for each red, since two askers would drop each other's searches. */
export const footPlanner = (phys: PhysicsWorld): WayPlanner => {
  const g = new GroundPlanner(phys, R, H, GRID.maxRise, WAY.wade);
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
export function mayWalk(phys: PhysicsWorld, from: Vec3, route: readonly Vec3[], lim: Limits): boolean {
  let a = from;
  let was = from;
  for (let k = 0; k < route.length; k++) {
    const b = route[k];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / WAY.probe));
    const ends = k === 0 || k === route.length - 1;
    for (let i = 1; i <= n; i++) {
      const q = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
      if (lim.closed?.(was, q.x, q.z)) return false;
      if (lim.inBox && !lim.inBox(q.x, q.z)) return false;
      if (hazardAt(phys, q)) return false;
      const w = phys.waterAt(q.x, q.z);
      if (w && w.surfaceY - q.y > WAY.wade) return false;
      // (the planner's own thin probe: half his radius, from a step above the higher end)
      if (ends && i < n) {
        const y = Math.max(a.y, b.y, phys.terrainHeight(q.x, q.z)) + MOVE.stepHeight + 0.001;
        if (!phys.isFree(bodyBox({ pos: { x: q.x, y, z: q.z }, radius: R * 0.5, height: H - MOVE.stepHeight - 0.03 }))) return false;
      }
      was = q;
    }
    a = b;
  }
  return true;
}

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
  /** The trail's length when he last looked whether its last point can be reached. */
  private looked = -1;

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
    this.held = null;
  }

  /** Where he walks on this step; null: he stands. `may`: mayWalk; `sees`: a bounded look, is it a plain walk from here to there? */
  step(now: number, pos: Vec3, to: Vec3, may: (from: Vec3, route: readonly Vec3[]) => boolean, sees: (p: Vec3) => boolean): Vec3 | null {
    if (this.phase === 'wait') {
      if (now < this.nextAt) return null;
      this.phase = 'ask';
      this.asks = 0;
    }
    if (this.phase === 'ask') this.ask(now, pos, to, may, sees);
    if (this.phase === 'back' && !this.open(pos, sees)) this.wait(now);
    return this.goal();
  }
  /** Is the way to the next point of his path still open? Looked at once for each. A gate that has closed, or a wall that was not there, else has him run round
   *  it. Only on his first try, and only to a point farther off or on another level (he may have climbed or jumped there), does he go without having seen it. */
  private open(pos: Vec3, sees: (p: Vec3) => boolean): boolean {
    const p = this.trail!.last();
    if (!p) return false;
    if (this.looked === this.trail!.n) return true;
    this.looked = this.trail!.n;
    const near = Math.hypot(p.x - pos.x, p.z - pos.z) <= WAY.next && Math.abs(p.y - pos.y) <= MOVE.stepHeight + 0.05;
    return (this.tries === 0 && !near) || sees(p);
  }
  private goal(): Vec3 | null {
    return this.phase === 'walk' ? this.route[this.i] : this.phase === 'back' ? this.trail!.last() : null;
  }
  /** Is the point he walks to now the end of the way? */
  atLast(): boolean {
    return this.phase === 'walk' ? this.i === this.route.length - 1 : this.phase === 'back' && this.trail!.n === 1;
  }

  private ask(now: number, pos: Vec3, to: Vec3, may: (from: Vec3, route: readonly Vec3[]) => boolean, sees: (p: Vec3) => boolean): void {
    const h = (this.held ??= { from: { ...pos }, to: { ...to }, since: now, turned: false, asker: newWayAsker() });
    let r = wayOnFoot(h.asker, this.planner, h.turned ? h.to : h.from, h.turned ? h.from : h.to, now, GRID.maxRise + 0.1);
    if (r === 'unknown') {
      if (now - h.since < WAY.askMax) return; // (he stands, and asks the same again on the next step)
      r = 'unproven';
    }
    if (typeof r !== 'string') {
      // FROM HIM TO THE POST: its points are then in his order, and the planner looks at the walls between its start and its first cell
      // but not between its last cell and its goal, and he is the one who stands against a wall. If the post does so too, that last
      // leg may lead through it: then once the other way round, from the post to him.
      const route = h.turned ? [...r.slice(0, -1).reverse(), { ...h.to }] : r;
      if (route.length && may(h.from, route)) {
        this.held = null;
        this.set(route);
        return;
      }
      if (!h.turned) {
        h.turned = true;
        h.since = now;
        return;
      }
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
    this.held = null;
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
