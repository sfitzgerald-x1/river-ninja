// What opens the shut gate before him (contract: HudView.keepers). Owned by the captain.
// The user: "There needs to be some sort of target on the keeper once you reach the gate, and some sort of indication to the
// player on the screen that the keeper must fall"; "when you come to a gate that is locked from an enemy, the game should either
// tell you that there are gatekeepers (and add targets to them) or that you must clear all enemies to open the gates". Three
// kinds: a gate with keepers, a court to clear, a mini-boss's seal. This decides WHEN the line and the marks show and whom they
// mark; the HUD and touch only draw it. It never decides when a gate lifts (src/core/barredGates.ts does). Stepped once per fixed step,
// after the gates.
import { sameCourt, type GateFacts } from '../core/barredGates';
import { BOSS_NAMES, type Actor, type CharacterView, type HudView, type Level } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';

/** m from the shut bar, with a clear line to it: he has reached the gate. Within TOUCH_M he has in any case. */
export const REACH_M = 20;
export const TOUCH_M = 0.6;
/** m from the bar within which he is in the gate's area, beside its court. */
export const AREA_M = 30;
/** m: he stands at a boss's seal (with a clear line to it, or touching it). */
export const SEAL_M = 8;
/** s of calm in a row, with the player over the court, for which its last one, still in hiding, is left alone before he is marked. */
export const HIDDEN_S = 10;
/** s for which the number is told at once, wherever he is, when one has died and only those in hiding are left. */
export const TOLD_S = 8;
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
const over = (p: Vec3, c: Box3): boolean => p.x >= c.min.x && p.x <= c.max.x && p.z >= c.min.z && p.z <= c.max.z;
/** Is he in the court of this gate, at any height? (The one place that says what a court's footprint is.) */
const inCourt = (p: Vec3, g: GateFacts): boolean => over(p, g.def.court) || !!g.def.ground?.some((b) => over(p, b));
const toBar = (p: Vec3, bar: readonly Box3[]): number => Math.min(...bar.map((b) => dist(p, near(p, b))));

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

/** Does a boss's seal say whose it is? While it bars the way and no boss is in his fight: then his bar on the screen says enough. (The
 *  game and the test of the real seals ask this one function.) */
export const sealSpeaks = (sealed: (fortId: number) => boolean, fights: { readonly engaged: { readonly size: number } }) => (fortId: number): boolean => sealed(fortId) && !fights.engaged.size;

/** A mini-boss's way onward, shut until he falls (Fort.seal). */
export interface Seal {
  fortId: number;
  boxes: readonly Box3[];
  /** As it reads after "Defeat". */
  name: string;
}
/** The seals of the level's bosses who can be beaten (a closed arena's placeholder has none). */
export const sealsOf = (level: Pick<Level, 'forts' | 'spawns'>): Seal[] =>
  level.forts.flatMap((f) => {
    const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
    return boss && f.seal?.length ? [{ fortId: f.id, boxes: f.seal, name: BOSS_NAMES[boss.boss ?? 'shogun'].replace(/^The /, 'the ') }] : [];
  });

const NOBODY: readonly Actor[] = [];
/** Has he a body to mark? (A white assassin between two places has none.) */
export const bodily = (a: Actor): boolean => a.alive() && !(a as Actor & { withdrawn?(): boolean }).withdrawn?.() && (a.view().presence ?? 1) > 0;
/** Lying in wait: a mark would give him away. */
export const hiding = (a: Actor): boolean => !!(a as Actor & { inAmbush?(): boolean }).inAmbush?.();
/** His mark: over the top of his head as he is drawn in this frame. */
export const markOver = (a: Actor, views: readonly CharacterView[]): { id: number; pos: Vec3 } => {
  const v = views.find((q) => q.id === a.id), at = v?.pos ?? a.pos;
  return { id: a.id, pos: { x: at.x, y: at.y + (v?.height ?? a.bounds().max.y - a.bounds().min.y), z: at.z } };
};

export class GateKeepers {
  private readonly reached: Set<number>;
  private shown: GateFacts | Seal | null = null;
  /** The court whose line would be due if anybody were left in it: its gate lifts in a moment, and then that is told. */
  private emptied: GateFacts | null = null;
  private opened: { gate: GateFacts; left: number } | null = null;
  /** Per court (gate id): whom it waited for at the last step. */
  private readonly held = new Map<number, readonly Actor[]>();
  /** Per court (gate id): the number is told at once, for how many seconds more, and was he outside the court when that began? */
  private readonly told = new Map<number, { left: number; out: boolean }>();
  /** The line shown is one told at once: it carries no mark. */
  private telling = false;
  /** Per court (gate id): its last one, in hiding, and his seconds of calm with the player over the court. HIDDEN_S = he is
   *  marked, and the clock stands there until he is out of hiding or holds the gate no longer. */
  private readonly alone = new Map<number, { id: number; for: number }>();
  /** Per court (gate id): those marked because they hold it from outside, and why: seen out there in plain sight, or, in hiding, by the
   *  wait for the last one. Touched only when one of them changes. */
  private readonly strays = new Map<number, Map<number, 'seen' | 'waited'>>();

  /** `reached`: the saved gate ids (RunSave.reached); ids this map has no gate for stay in the save. `seals`: with `shut`, whether
   *  one still bars the way and no boss is in his fight. */
  constructor(
    private readonly gates: readonly GateFacts[],
    private readonly actors: () => readonly Actor[],
    private readonly sight: Sight,
    reached: readonly number[] = [],
    private readonly seals: readonly Seal[] = [],
    private readonly shut: (fortId: number) => boolean = () => true,
  ) {
    this.reached = new Set(reached);
  }

  /** Has this level any gate that enemies keep shut? Without one nothing here need be asked. */
  get any(): boolean {
    return this.gates.length > 0 || this.seals.length > 0;
  }

  /** Ids of the gates he has reached, ascending (RunSave.reached). */
  reachedIds(): number[] {
    return [...this.reached].sort((a, b) => a - b);
  }

  /** The world went back to its last save point (`worldReset`): what the line knew of the enemies of before is gone, as after a
   *  load. The gates he has reached stay reached. */
  forget(): void {
    this.held.clear();
    this.told.clear();
    this.telling = false;
    this.alone.clear();
    this.strays.clear();
    this.shown = null;
    this.emptied = null;
    this.opened = null;
  }

  /** Whom the gate still waits for: every keeper with HP left; in a court exactly those the controller counted. */
  private living(g: GateFacts): Actor[] {
    if (g.open) return [];
    const held = g.def.keepers ? this.actors().filter((a) => g.ids.has(a.id) && a.hp() > 0 && !g.released.has(a.id)) : (g.holders ?? []).filter((a) => a.hp() > 0);
    return [...held].sort((a, b) => a.id - b.id);
  }

  /** A court's two clocks: the number told at once, and the wait for its last one in hiding. */
  private clocks(g: GateFacts, p: Fact, dt: number): void {
    const id = g.def.id, held = (g.shut && g.holders) || NOBODY, inside = inCourt(p.pos, g);
    const fell = !!this.held.get(id)?.some((a) => a.hp() <= 0); // (dead, not merely given up by the gate)
    this.held.set(id, held);
    const told = this.told.get(id);
    if (!p.alive || !held.length || !held.every(hiding)) this.told.delete(id);
    else if (fell) this.told.set(id, { left: TOLD_S, out: !inside });
    else if (told && ((told.left -= dt) <= 1e-6 || (told.out && inside))) this.told.delete(id);

    const was = this.alone.get(id);
    if (was && was.for >= HIDDEN_S - 1e-6) {
      if (!held.some((a) => a.id === was.id && hiding(a))) this.alone.delete(id);
      return;
    }
    const last = held.length === 1 && hiding(held[0]) ? held[0].id : null;
    if (last === null || !p.alive || !inside) this.alone.delete(id);
    else this.alone.set(id, { id: last, for: was?.id === last && !this.fighting(p.pos) ? was.for + dt : 0 });
  }

  /** Is any living enemy round here on alert, of whatever group? (By hp, not alive(): a white assassin between two places fights on.
   *  Not one far off: he may stand on alert at his post for ever.) */
  private fighting(p: Vec3): boolean {
    return this.actors().some((a) => a.faction === 'enemy' && a.hp() > 0 && a.awareness() === 'alert' && dist(a.pos, p) <= AREA_M);
  }

  /** Is he in hiding, but marked all the same: the last one, and the wait for him is over? */
  private overdue(g: GateFacts, a: Actor): boolean {
    const w = this.alone.get(g.def.id);
    return w?.id === a.id && w.for >= HIDDEN_S - 1e-6;
  }

  /** Who holds the gate from outside its court. It begins only with the player over the court, so nobody is marked because a fight
   *  spills out with him; once marked he stays so, wherever the player goes, until he is back in the court, hides or holds it no longer.
   *  Having reached any gate of the court will do: else the mark would go at a second one that he comes to from outside, looking for him.
   *  The last one, in hiding out there, is marked by the wait for him alone, no gate reached; that mark ends when he comes out of hiding,
   *  unless he is marked in plain sight from then on. */
  private watch(g: GateFacts, p: Fact): void {
    let was = this.strays.get(g.def.id);
    if (!g.shut || !g.outsiders.size) {
      if (was) this.strays.delete(g.def.id);
      return;
    }
    const inside = p.alive && inCourt(p.pos, g);
    const begins = inside && this.gates.some((q) => this.reached.has(q.def.id) && sameCourt(q.def, g.def));
    for (const a of g.holders ?? NOBODY) {
      if (!g.outsiders.has(a.id)) continue;
      const why = was?.get(a.id);
      const now = hiding(a) ? (this.overdue(g, a) && (inside || why) ? 'waited' : undefined) : begins || why === 'seen' ? 'seen' : undefined;
      if (now === why) continue;
      if (!was) this.strays.set(g.def.id, (was = new Map()));
      if (now) was.set(a.id, now);
      else was.delete(a.id);
    }
    if (was?.size) for (const id of was.keys()) if (!g.outsiders.has(id)) was.delete(id); // (he fell, came in, or was given up)
  }

  /** Is he marked as one who holds the gate from outside? */
  private astray(g: GateFacts, a: Actor): boolean {
    return !!this.strays.get(g.def.id)?.has(a.id) && bodily(a);
  }

  /** Has this court a mark to show him where he is now: one outside it, or, while he is in there, its last one whom he could not find? */
  private hasMark(g: GateFacts, p: Fact): boolean {
    const id = g.def.id;
    if (!g.shut || (!this.strays.get(id)?.size && !((this.alone.get(id)?.for ?? 0) >= HIDDEN_S - 1e-6))) return false; // (nearly always)
    const inside = inCourt(p.pos, g);
    return !!g.holders?.some((a) => this.astray(g, a) || (inside && this.overdue(g, a) && bodily(a)));
  }

  /** Every keeper who has fallen, however he died; at an open gate all of them. A save point keeps them as dead
   *  (RunSave.killed), so a death or a load after it finds the gate as it was then. (Keepers only: a court's dead are
   *  kept as any other's.) */
  fallenIds(): number[] {
    return this.gates.filter((g) => g.def.keepers).flatMap((g) => {
      const alive = new Set(this.living(g).map((a) => a.id));
      return [...g.ids].filter((id) => !alive.has(id));
    });
  }

  /** Once per fixed step, after the gates. True when he has just reached one (to be saved). */
  step(p: Fact, dt: number): boolean {
    let news = false;
    if (this.opened && (this.opened.left -= dt) <= 0) this.opened = null;
    const due = this.emptied?.open ? this.emptied : this.shown;
    if (due && 'def' in due && due.open && p.alive) this.opened = { gate: due, left: OPEN_S };
    this.shown = null;
    this.emptied = null;
    this.telling = false;
    for (const g of this.gates) if (!g.def.keepers) this.clocks(g, p, dt);
    let best = Infinity, bestEmptied = Infinity;
    for (const g of p.alive ? this.gates : []) {
      if (g.open || !g.shut) continue; // (a way in that stands open, BarredGate.shutsBehind: nothing bars his way yet)
      const d = toBar(p.pos, g.def.bar);
      if (!this.reached.has(g.def.id) && (d <= TOUCH_M || (d <= REACH_M && sees(this.sight, p.pos, g.def.bar)))) {
        this.reached.add(g.def.id);
        news = true;
      }
      // (outside a court without keepers he must see its bar, or touch it, at this moment: not through the wall beside it)
      const here = inCourt(p.pos, g) || d <= TOUCH_M || (d <= AREA_M && (!!g.def.keepers || sees(this.sight, p.pos, g.def.bar)));
      if (!this.reached.has(g.def.id) || !here || !(g.def.keepers || g.holders)) continue;
      if (!g.def.keepers && !g.holders!.length) { // (it lifts in a moment and has nothing to say until then: the next gate speaks)
        if (d < bestEmptied) [bestEmptied, this.emptied] = [d, g];
      } else if (d < best) {
        best = d;
        this.shown = g;
      }
    }
    for (const s of p.alive ? this.seals : []) {
      const d = toBar(p.pos, s.boxes);
      if (d > SEAL_M || d >= best || !this.shut(s.fortId) || !(d <= TOUCH_M || sees(this.sight, p.pos, s.boxes))) continue;
      best = d;
      this.shown = s;
    }
    if (bestEmptied >= best) this.emptied = null; // (another line was nearer all along)
    if (!p.alive) this.opened = null;
    // a gate held in view by a mark alone, reached or not: that of one outside its court, or, while he is in there, of its last one
    // whom he could not find. Only while no other line is due, that of a gate just opened included
    const free = p.alive && !this.shown && !this.opened;
    best = Infinity;
    for (const g of this.gates) {
      this.watch(g, p);
      if (!free || g.def.keepers || !this.hasMark(g, p)) continue;
      const d = toBar(p.pos, g.def.bar);
      if (d >= best) continue;
      best = d;
      this.shown = g;
    }
    // the number told at once: only while nothing else is to be said (at a gate he is at, that gate's own line says it)
    for (const g of free && !this.shown ? this.gates : []) {
      const d = toBar(p.pos, g.def.bar);
      if (!this.told.has(g.def.id) || d >= best) continue;
      best = d;
      this.shown = g;
      this.telling = true;
    }
    return news;
  }

  /** For this frame; `views` are the characters as drawn (interpolated). */
  view(views: readonly CharacterView[]): NonNullable<HudView['keepers']> | null {
    const g = this.shown ?? this.opened?.gate;
    if (!g) return null;
    if (!('def' in g)) return { gateId: -g.fortId, says: { kind: 'boss', name: g.name }, total: 1, fallen: 0, living: [], open: false };
    const held = this.living(g);
    if ((!g.def.keepers || g.def.courtName) && !g.open && !held.length) return null; // (the moment before it lifts, or before it has counted)
    // THE NUMBER IS THE GATE'S OWN, those still in hiding included ("2 left" with one in sight): the user wants to be told that all of
    // them must fall, and it says that somebody is left, not where. Only the mark gives a place away, so only the mark waits.
    const sought = (a: Actor): boolean => this.astray(g, a) || (bodily(a) && (hiding(a) ? this.overdue(g, a) : held.length === 1));
    // (its keepers down, and it is held all the same: the last of the count stays open, and the mark is over the first of those who hold it, once he is there)
    const holds = g.def.keepers && !g.open && g.held.length > 0;
    const next = holds && !held.length ? g.held.map((id) => this.actors().find((a) => a.id === id)).find((a) => a && a.hp() > 0 && bodily(a)) : undefined;
    const marked = next ? [next] : g.def.keepers ? held : this.telling ? [] : held.filter(sought);
    const living = marked.map((a) => markOver(a, views));
    const court = g.def.courtName;
    return { gateId: g.def.id, ...(g.def.keepers && !court ? {} : { says: { kind: 'all' as const, left: held.length, ...(court ? { court } : {}) } }), total: g.ids.size, fallen: holds ? Math.min(g.ids.size - held.length, g.ids.size - 1) : g.ids.size - held.length, living, open: g.open };
  }
}
