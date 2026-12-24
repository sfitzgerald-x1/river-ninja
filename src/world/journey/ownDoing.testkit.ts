// WHAT A PIECE OF THE MAP DOES TO THE REACH TABLE (World Construction, before `ascent/reachTable.test.ts` may get new numbers for fort 1): every place round
// the King's fort that he reaches only without it, or only with it, is its own doing. Place by place: lost to one of its solids, its ground or a
// solid it took away; won on one of its solids, on its ground, where it took a solid away, or only over a top he slides off. Whatever fits none of these
// is `left over`, and there may be none. `woodReach.testkit.ts` does this for woods, which only add solids; these also remove some and change the ground.
// For the sakura maze (`sakuraMaze.reach.test.ts`, where it was written) and the campfire's clearing (`campfire.reach.test.ts`).
//
// REACH_LIST=<folder>: every such place, one row each, in <name>-seed<N>-<standing|crouched>.tsv. The columns: lost/new, group, x, z, y, the tag of the solid it
// stands on (`-`: the ground), the tag of its nearest own solid, the metres to its side.
import { expect } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3, boxesOverlap } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { CLOSURE_OPTS } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { reachedPins, reachFrom } from '../ascent/reachPins.testkit';
import { TRUNK_TAKES } from './woodReach.testkit';

// (no Node types in this project: the two file calls it needs)
type FS = { mkdirSync(p: string, o: { recursive: boolean }): unknown; writeFileSync(p: string, s: string): void };
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

/** two heights in one cell are one place up to this far apart (m; the search itself keeps the places of a cell 0.1 m apart) */
const SAME = 0.05 + 1e-9;
/** the ground has changed when its height differs by more than this (m) */
const GROUND = 0.01;
const LISTED = 40;

const LOST = ['blocked', 'ground', 'gone', 'left over'] as const;
const NEW = ['own', 'ground', 'freed', 'shed', 'left over'] as const;
type Group = (typeof LOST)[number] | (typeof NEW)[number];
/** x, z: the CELL's centre, wherever in the cell the search put its sample */
interface Place { cell: string; x: number; z: number; y: number; solid: Solid | null }
interface Judged extends Place { group: Group; near: { tag: string; d: number }; /** there is footing here in the other level too */ footing: boolean }
/** the heights in each cell */
type Heights = Map<string, number[]>;
interface Found { places: Place[]; reached: Heights; stands: Heights }

const name = (s: Solid | null) => (s ? s.tag ?? s.material : '-');
const tally = (names: readonly string[]) => JSON.stringify(names.reduce((m: Record<string, number>, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}));
const has = (h: Heights, p: Place) => (h.get(p.cell) ?? []).some((y) => Math.abs(y - p.y) <= SAME);
const at = (p: Place) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)}) y ${p.y.toFixed(2)}`;

/** the table's domain round a fort (`reachedPins`) */
const domain = (L: Level, fort: number) => {
  const { min, max } = L.forts.find((q) => q.id === fort)!.bounds;
  return { x0: min.x - 60, z0: min.z - 60, x1: max.x + 60, z1: max.z + 60 };
};
/** the table's search round a fort, its places by cell and height: no solid's id in them */
function search(L: Level, fort: number, slideTops: 'stand' | 'none'): Found {
  CLOSURE_OPTS.slideTops = slideTops;
  const f = L.forts.find((q) => q.id === fort)!, dom = domain(L, fort);
  const cl = reachFrom(L, dom, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
  const out: Found = { places: [], reached: new Map(), stands: new Map() };
  const put = (h: Heights, cell: string, y: number) => { const l = h.get(cell); if (l) l.push(y); else h.set(cell, [y]); };
  cl.nodes.forEach((n, i) => {
    const c = Math.floor(n.x - dom.x0), r = Math.floor(n.z - dom.z0), cell = `${c},${r}`;
    put(out.stands, cell, n.y);
    if (!cl.reached[i]) return;
    put(out.reached, cell, n.y);
    out.places.push({ cell, x: dom.x0 + c + 0.5, z: dom.z0 + r + 0.5, y: n.y, solid: n.solid });
  });
  return out;
}

/** metres in plan from a point to a solid's side (a round one's bark; under 0: inside it) */
const sideD = ({ box: { min, max }, shape }: Solid, x: number, z: number) =>
  shape === 'cylinder'
    ? Math.hypot(x - (min.x + max.x) / 2, z - (min.z + max.z) / 2) - Math.min(max.x - min.x, max.z - min.z) / 2
    : Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.z - z, 0, z - max.z));
function nearest(list: readonly Solid[], x: number, z: number): { tag: string; d: number } {
  let tag = '-', d = Infinity;
  for (const s of list) { const m = sideD(s, x, z); if (m < d) [tag, d] = [name(s), m]; }
  return { tag, d };
}

/** The valley's own solids in both levels, matched by what they are and where they stand, never by id. A solid whose plan or top has changed counts as gone
 *  and as `come` (its foot does not matter: the ground edit sets a rock deeper where it stands) */
function valley(off: Level, on: Level, own: ReadonlySet<Solid>) {
  const key = ({ tag, material, shape, box: { min, max } }: Solid) => [tag ?? '', material, shape ?? 'box', ...[min.x, min.z, max.x, max.z, max.y].map((v) => v.toFixed(3))].join('|');
  const left = new Map<string, Solid[]>();
  for (const s of on.solids) if (!own.has(s)) { const k = key(s), l = left.get(k); if (l) l.push(s); else left.set(k, [s]); }
  const gone: Solid[] = [], renumbered: Solid[] = [], reflagged: Solid[] = [];
  for (const s of off.solids) {
    const l = left.get(key(s)) ?? [];
    if (!l.length) { gone.push(s); continue; }
    const [t] = l.splice(Math.max(0, l.findIndex((q) => q.id === s.id)), 1);
    if (t.id !== s.id) renumbered.push(t);
    if (!!t.slideTop !== !!s.slideTop || !!t.climbable !== !!s.climbable) reflagged.push(t);
  }
  return { gone, renumbered, reflagged, come: [...left.values()].flat() };
}

/** the piece judged: its name in the prints, its switches, its own solids on the level with it, and how many of each there must be at least for the row to say something */
export interface Doing { /** later solids get other numbers with it: forts 2 and 3 are then judged by their places alone */ renumbers?: boolean; name: string; switches: readonly { on: boolean }[]; own: (on: Level) => Solid[]; least: { own: number; lost: number; come: number; /** on seed 1 some places are reached only over a top that sheds him */ shed: boolean } }

export async function expectOwnDoing({ name: NAME, switches: SWITCHES, own: ownOf, least, renumbers }: Doing, seed: number): Promise<void> {
  const was = { ...CLOSURE_OPTS }, on0 = SWITCHES.map((s) => s.on);
  try {
    const build = (v: boolean) => { for (const s of SWITCHES) s.on = v; return buildJourney(seed); };
    const off = build(false), on = build(true);
    expect(domain(on, 1), 'the fort has not moved: one domain, one grid of cells').toEqual(domain(off, 1));

    const own = ownOf(on), isOwn = new Set(own);
    expect(own.length).toBeGreaterThan(least.own);
    const V = valley(off, on, isOwn), isGone = new Set(V.gone);
    const inDomain = (s: Solid, fort: number) => { const d = domain(on, fort); return boxesOverlap(s.box, box3(d.x0, -1e4, d.z0, d.x1, 1e4, d.z1)); };
    console.log(`${NAME} REACH solids seed ${seed}: ${own.length} of its own; of the valley's ${V.gone.length} gone ${tally(V.gone.map(name))}, ${V.come.length} come or altered ${tally(V.come.map(name))}, ${V.reflagged.length} with other flags ${tally(V.reflagged.map(name))}`
      + ` | IDS: ${V.renumbered.length} of the valley's have another id ${tally(V.renumbered.map(name))}, in the domains of forts 1, 2, 3: ${[1, 2, 3].map((f) => V.renumbered.filter((s) => inDomain(s, f)).length).join(', ')}`);

    const hOff = new Heightfield(off.terrain), hOn = new Heightfield(on.terrain), phys = new PhysicsWorld(on);
    /** the ground within 1 m of the cell's centre is not what it was (every 0.1 m) */
    const reshaped = ({ x, z }: Place) => {
      for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++)
        if (i * i + j * j <= 100 && Math.abs(hOff.height(x + i / 10, z + j / 10) - hOn.height(x + i / 10, z + j / 10)) > GROUND) return true;
      return false;
    };
    /** reached in A, not in B: the first group that fits */
    const lostTo = (A: Found, B: Found): Judged[] => A.places.filter((p) => !has(B.reached, p)).map((p) => {
      const near = nearest(own, p.x, p.z), footing = has(B.stands, p);
      // (`gone`: only a top's footing needs a solid; a place on the ground stands on the terrain)
      const group: Group = !footing && near.d < TRUNK_TAKES ? 'blocked' : reshaped(p) ? 'ground' : p.solid && isGone.has(p.solid) ? 'gone' : 'left over';
      return { ...p, near, footing, group };
    });
    /** reached in B, not in A; `none`: B again, where no top that sheds him is a place */
    const newIn = (A: Found, B: Found, none: Found): Judged[] => B.places.filter((p) => !has(A.reached, p)).map((p) => {
      const near = nearest(own, p.x, p.z), footing = has(A.stands, p), shed = !has(none.reached, p);
      const group: Group = shed && p.solid?.slideTop ? 'shed' : p.solid && isOwn.has(p.solid) ? 'own' : reshaped(p) ? 'ground' : nearest(V.gone, p.x, p.z).d < TRUNK_TAKES ? 'freed' : shed ? 'shed' : 'left over';
      return { ...p, near, footing, group };
    });

    CLOSURE_OPTS.phase = 'never';
    const both: { body: string; lost: Judged[]; come: Judged[]; pins: Record<number, string>[]; post: string; caught: Judged[]; elsewhere: string[] }[] = [];
    for (const crouch of [false, true]) {
      CLOSURE_OPTS.crouch = crouch;
      const body = crouch ? 'crouched' : 'standing', head = `seed ${seed} ${body}`;
      const A = search(off, 1, 'stand'), B = search(on, 1, 'stand'), none = search(on, 1, 'none');
      const lost = lostTo(A, B), come = newIn(A, B, none);
      const count = (list: Judged[], groups: readonly Group[]) => groups.map((g) => `${g} ${list.filter((p) => p.group === g).length}`).join(', ');
      // (`ground` and `gone` come before "cut off" in the order, so what they hold of it is said here)
      const cut = lost.filter((p) => p.footing && p.group !== 'left over').length;
      console.log(`${NAME} REACH ${head}: places ${A.places.length} off, ${B.places.length} on, ${none.places.length} on without shedding tops | lost ${lost.length}: ${count(lost, LOST)} (in ground and gone, ${cut} still have their footing) | new ${come.length}: ${count(come, NEW)}`);

      const shed = come.filter((p) => p.group === 'shed');
      const span = (k: 'x' | 'z' | 'y') => `${k} ${Math.min(...shed.map((p) => p[k])).toFixed(1)} … ${Math.max(...shed.map((p) => p[k])).toFixed(1)}`;
      console.log(`${NAME} REACH ${head}: shed lies in ${shed.length ? `${span('x')}, ${span('z')}, ${span('y')}` : 'nothing (empty)'}`);
      const top = come.length ? come.reduce((p, q) => (q.y > p.y ? q : p)) : null;
      console.log(`${NAME} REACH ${head}: the highest new place ${top ? `${at(top)}, ${top.group}, on ${name(top.solid)}` : 'none'}`);
      const say = (kind: string, p: Judged) => `${kind} ${at(p)} on ${name(p.solid)}, ${p.footing ? 'footing in both' : 'footing in one only'}, ${p.near.tag} ${p.near.d.toFixed(2)} m`;
      const over = [...lost.filter((p) => p.group === 'left over').map((p) => say('lost', p)), ...come.filter((p) => p.group === 'left over').map((p) => say('new', p))];
      console.log(`${NAME} REACH ${head}: left over ${over.length}${over.length ? `: ${over.slice(0, LISTED).join('; ')}${over.length > LISTED ? `; … ${over.length} in all` : ''}` : ''}`);

      CLOSURE_OPTS.slideTops = 'stand';
      const pins = [reachedPins(off), reachedPins(on)];
      console.log(`${NAME} REACH pins ${head}: off ${JSON.stringify(pins[0])} | on ${JSON.stringify(pins[1])}`);
      // (a pin holds the ids of the solids stood on: where forts 2 and 3 differ, is it the places or only their numbers?)
      const elsewhere: string[] = [];
      for (const fort of [2, 3]) if (pins[0][fort] !== pins[1][fort]) {
        const a = search(off, fort, 'stand'), b = search(on, fort, 'stand');
        const [gone, won] = [a.places.filter((p) => !has(b.reached, p)), b.places.filter((p) => !has(a.reached, p))];
        elsewhere.push(...gone.map((p) => `fort ${fort}: lost ${at(p)}`), ...won.map((p) => `fort ${fort}: new ${at(p)}`));
        console.log(`${NAME} REACH pins ${head}: fort ${fort} differs; by cell and height ${gone.length} lost, ${won.length} new (none of either: only ids or sample points)`);
      }

      if (env.REACH_LIST) {
        const { mkdirSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;
        const rows = [...lost.map((p) => ({ kind: 'lost', p })), ...come.map((p) => ({ kind: 'new', p }))];
        mkdirSync(env.REACH_LIST, { recursive: true });
        writeFileSync(`${env.REACH_LIST}/${NAME.toLowerCase()}-seed${seed}-${body}.tsv`, rows.map(({ kind, p }) => `${[kind, p.group, p.x.toFixed(2), p.z.toFixed(2), p.y.toFixed(3), name(p.solid), p.near.tag, p.near.d.toFixed(2)].join('\t')}\n`).join(''));
      }

      // THE COUNTER-CHECK: a post nobody planned, on open ground of the valley that he reaches either way, 15 m or more from its solids (the nearest such
      // place), and nothing that would excuse it: no solid by it, none gone, the ground as it was. The place it stands on must come out as left over
      const starts = [...on.checkpoints.map((c) => c.pos), on.spawns.player];
      const flat = (p: Place) => { const [c, r] = p.cell.split(',').map(Number); return [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => (B.reached.get(`${c + i},${r + j}`) ?? []).some((y) => Math.abs(y - p.y) < 0.5))); };
      const spot = B.places
        .filter((p) => !p.solid && has(A.reached, p) && starts.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > 3) && flat(p))
        .map((p) => ({ p, d: nearest(own, p.x, p.z).d }))
        .filter(({ d }) => d >= 15)
        .sort((a, b) => a.d - b.d)
        .find(({ p }) => !phys.querySolids(box3(p.x - 2, p.y - 2, p.z - 2, p.x + 2, p.y + 6, p.z + 2)).length && nearest(V.gone, p.x, p.z).d > 2 && !reshaped(p));
      if (!spot) throw new Error(`${head}: no open ground 15 m from its solids to try the counter-check on`);
      // (0.4 m square on the cell's centre: the body fits neither there nor at any of the search's samples 0.35 m off it)
      const { x, y, z } = spot.p;
      const post: Solid = { id: Math.max(...on.solids.map((s) => s.id)) + 1, box: box3(x - 0.2, y - 1, z - 0.2, x + 0.2, y + 2, z + 0.2), material: 'wood', tag: 'counter-check' };
      const caught = lostTo(A, search({ ...on, solids: [...on.solids, post] }, 1, 'stand')).filter((p) => p.group === 'left over');
      console.log(`${NAME} REACH ${head}: a post at ${at(spot.p)}, ${spot.d.toFixed(1)} m from its solids, leaves ${caught.length} lost place(s) over`);
      both.push({ body, lost, come, pins, post: spot.p.cell, caught, elsewhere });
    }

    for (const { body, lost, come, pins, post, caught, elsewhere } of both) {
      const over = (list: Judged[]) => list.filter((p) => p.group === 'left over').map(at);
      expect(over(lost), `${body}: lost, and not by it`).toEqual([]);
      expect(over(come), `${body}: new, and not by it`).toEqual([]);
      // (a pin holds the numbers of the solids stood on: a piece with more or fewer of them than what stood there before gives the later ones others. The places may not change)
      expect(elsewhere, `${body}: round forts 2 and 3`).toEqual([]);
      if (!renumbers) for (const fort of [2, 3]) expect(pins[1][fort], `${body}: the pin of fort ${fort}`).toBe(pins[0][fort]);
      // (and the proof can fail: there is something to judge, and what is not its own is seen)
      expect(lost.length, `${body}: places lost`).toBeGreaterThanOrEqual(least.lost);
      expect(come.length, `${body}: places new`).toBeGreaterThanOrEqual(least.come);
      if (seed === 1 && least.shed) expect(come.filter((p) => p.group === 'shed').length, `${body}: reached only over a top that sheds him`).toBeGreaterThan(0);
      expect(caught.map((p) => p.cell), `${body}: the place under the post`).toContain(post);
    }
  } finally {
    Object.assign(CLOSURE_OPTS, was);
    SWITCHES.forEach((s, i) => (s.on = on0[i]));
  }
}
