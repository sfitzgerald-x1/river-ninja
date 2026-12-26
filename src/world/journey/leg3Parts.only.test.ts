// EACH NEW PART OF LEG 3 CHANGES ONLY WHAT IT SHOULD: the fork (gatesFork.ts), the run on the gate tops (gateTops.ts) and the posts near the
// knight (leg3.ts), each switched on alone over what it is built on: every field of the level, no rounding,
// seeds 1-3. The far bank's own proof is farBank.only.test.ts.
//
// WHAT A PART MAY DO: add its own pieces (the ids its late structure was given) and its own paths (by name), and take away the trees,
// undergrowth and gates that lie in its own `clear` boxes. ALL that lies in them must be gone: what is left of the level without the part,
// once that is taken out, must be the level with it. Ids: what was built before the part keeps its id; what is built after it is compared
// by all but the id, in order (`renumbered`).
import { afterAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { findProblems } from '../../game/finds';
import { buildJourney } from '../ascent/journey';
import { TORII } from '../ascent/kit';
import { inShort, levelDiff, same } from '../featureOnly.testkit';
import { AUTUMN_PATCHES_ON } from './autumnPatches';
import { FAR_BANK_ON } from './farBank';
import { AUTUMN_PATH_MAPLES_ON } from './autumnPathMaples';
import { RONIN_WAY_WOODS_ON } from './roninWayWoods';
import { GATE_TOPS, GATE_TOPS_ON } from './gateTops';
import { GATES_FORK, GATES_FORK_ON } from './gatesFork';
import { lateFaults, lateOwn, within, type LateOwn } from './latePieces.testkit';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { KNIGHT_POSTS_ON, LEG3 } from './leg3';
import type { LegStructures } from './types';

const T = { timeout: 1_800_000 };
type Solid = Level['solids'][number];
type Decor = Level['decor'][number];
type Clear = LegStructures['clear'][number];
type Lists = { solids: readonly Solid[]; decor: readonly Decor[] };

// ------------------------------------------------------------------------------------------------ the builds
// (the two patches of wood are off in every build here: they keep clear of the other parts, so they differ with them; autumnPatches.test.ts)
// (and the lanterns' bodies: they take their lanterns' numbers, which differ with the parts; lanternBodies.test.ts)
const SWITCHES = { bank: FAR_BANK_ON, fork: GATES_FORK_ON, tops: GATE_TOPS_ON, posts: KNIGHT_POSTS_ON, patches: AUTUMN_PATCHES_ON, maples: AUTUMN_PATH_MAPLES_ON, roninWay: RONIN_WAY_WOODS_ON, lanterns: LANTERN_BODIES_ON };
type Name = keyof typeof SWITCHES;
const NAMES = Object.keys(SWITCHES) as Name[];
/** what is ON in each build; every switch not named is off. (The posts are on, as shipped, wherever they are not the question) */
const STATES = {
  bank: ['bank', 'posts'],
  fork: ['bank', 'fork', 'posts'],
  noPosts: ['bank', 'fork', 'tops'],
  tops: ['bank', 'fork', 'tops', 'posts'],
} as const satisfies Record<string, readonly Name[]>;
type State = keyof typeof STATES;

function make(seed: number, state: State): Level {
  const was = NAMES.map((k) => SWITCHES[k].on);
  const on: readonly Name[] = STATES[state];
  try {
    for (const k of NAMES) SWITCHES[k].on = on.includes(k);
    return buildJourney(seed);
  } finally {
    NAMES.forEach((k, i) => { SWITCHES[k].on = was[i]; });
  }
}

// ------------------------------------------------------------------------------------------------ whose is what
const OWN = {
  fork: (l: Level) => lateOwn(l, (s) => s.checks.stones.some((q) => q.name === "the fork's stones")),
  tops: (l: Level) => lateOwn(l, (s) => s.solids.some((q) => q.tag === GATE_TOPS.piece.tag)),
  bank: (l: Level) => lateOwn(l, (s) => s.zones.some((q) => q.tag === 'far-bank')),
};
const FORK_PATHS = ['fork-footbridge', 'gates-fork-left', 'gates-fork-link', 'gates-fork-paving', 'gates-fork-top'];
const pathIds = (l: Level, mine: (id: string) => boolean) => (l.paths ?? []).map((p) => p.id).filter(mine).sort();

const solidName = (q: Solid) => q.tag ?? q.material;
const decorName = (d: Decor) => (d.tag ? `${d.kind}/${d.tag}` : d.kind);
const names = (l: Lists) => [...l.solids.map(solidName), ...l.decor.map(decorName)];
const tally = (list: readonly string[]) => {
  const n = new Map<string, number>();
  for (const q of list) n.set(q, (n.get(q) ?? 0) + 1);
  return [...n].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';
};
const pieces = (l: Lists, own: LateOwn) => ({ solids: l.solids.filter((q) => within(q, own.solids)), decor: l.decor.filter((q) => within(q, own.decor)) });
/** the pieces of a part that are not of leg 3, or neither of these tags nor of these kinds */
const strangers = (l: Lists, own: LateOwn, allowed: readonly string[]) => {
  const p = pieces(l, own);
  return [...p.solids.filter((q) => q.leg !== 3 || !allowed.includes(solidName(q))).map((q) => `solid ${q.id} ${solidName(q)}`), ...p.decor.filter((d) => d.leg !== 3 || !allowed.includes(decorName(d))).map((d) => `decor ${d.id} ${decorName(d)}`)];
};

/** THE FORK's STONES, by the row they were built for (from the build's own record: a key does not reach the level). The link's row counts
 *  on the terrain's old stones too, which are not the fork's: only those with a key were built by it */
const forkStones = (own: LateOwn) => {
  const { solids, checks } = own.structure;
  const built = (key: string) => solids.filter((q) => q.tag === 'stepping-stone' && q.key?.startsWith(key)).map((q) => q.box);
  const row = (name: string) => checks.stones.find((q) => q.name === name)!.boxes;
  return {
    rows: checks.stones.map((q) => q.name),
    left: { built: built('fork-stone-'), row: row("the fork's stones") },
    link: { built: built('link-stone-'), row: row("the link's stones") },
  };
};

// ------------------------------------------------------------------------------------------------ what a clear takes
// (written out here, not asked of apply.ts: a clear that began to take something else must be seen)
const TREES = new Set<string>(['pine', 'maple', 'blossom', 'bamboo']);
const UNDERGROWTH = new Set<string>(['grass', 'reeds', 'rock']);
const mid = (q: Solid) => ({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 });

/** what of these lists lies in one of the boxes that takes its kind: `trees` the trunks and drawn trees (maple shrubs too), `undergrowth`
 *  grass, reeds and small drawn stones (never the paddies'), `gates` the tunnel's gates, each with its two posts, `rocks` the loose boulders */
function takes(clears: readonly Clear[], l: Lists): { solids: Solid[]; decor: Decor[] } {
  const hit = (what: 'trees' | 'undergrowth' | 'gates' | 'rocks', { x, z }: { x: number; z: number }) =>
    clears.some((c) => c[what] === true && x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z);
  const gates = l.decor.filter((d) => d.kind === 'torii' && d.tag === 'tunnel' && hit('gates', d.pos));
  const post = (q: Solid) => {
    const p = mid(q);
    return gates.some((d) => [-1, 1].some((k) => Math.hypot(p.x - d.pos.x - Math.cos(d.yaw) * k * TORII.postX * d.scale, p.z - d.pos.z + Math.sin(d.yaw) * k * TORII.postX * d.scale) < 0.05));
  };
  return {
    solids: l.solids.filter((q) => (q.tag === 'trunk' && hit('trees', mid(q))) || (q.tag === 'rock' && q.shape === 'cylinder' && hit('rocks', mid(q))) || (q.tag === 'torii-post' && post(q))),
    decor: l.decor.filter((d) => gates.includes(d) || (d.tag !== 'paddy' && ((TREES.has(d.kind) && hit('trees', d.pos)) || (UNDERGROWTH.has(d.kind) && hit('undergrowth', d.pos))))),
  };
}

// ------------------------------------------------------------------------------------------------ the comparison
/** what is taken out of one of the two levels before they are compared: whole parts, their paths, and what lies in these clears */
interface Out { parts: readonly LateOwn[]; paths: (id: string) => boolean; clears: readonly Clear[] }
/** the first id of each list that may move: all before it were built before the part */
interface From { solids: number; decor: number; zones: number }

const others = (l: Level, parts: readonly LateOwn[]): Lists => ({
  solids: l.solids.filter((q) => !parts.some((o) => within(q, o.solids))),
  decor: l.decor.filter((q) => !parts.some((o) => within(q, o.decor))),
});
function bare(l: Level, out: Out): Level {
  const rest = others(l, out.parts);
  const gone = takes(out.clears, rest);
  const [solids, decor] = [new Set(gone.solids), new Set(gone.decor)];
  return {
    ...l,
    solids: rest.solids.filter((q) => !solids.has(q)),
    decor: rest.decor.filter((q) => !decor.has(q)),
    zones: l.zones.filter((q) => !out.parts.some((o) => within(q, o.zones))),
    paths: l.paths?.filter((p) => !out.paths(p.id)),
  };
}

/** `on` with `off`'s ids on the records from id `from` on: both lists are read in order, and a record equal in all but the id gets the id
 *  of its equal. So a moved id alone is no difference; a record that is missing, there twice, altered or out of its order still is one */
function renumbered<Q extends { id: number }>(off: readonly Q[], on: readonly Q[], from: number): Q[] {
  const was = off.filter((q) => q.id >= from);
  const late = on.filter((q) => q.id >= from);
  const [a, b] = [was, late].map((l) => l.map((q) => ({ ...q, id: 0 })));
  // (one without an equal: an id nobody has)
  const ids = late.map((_, j) => -1 - j);
  const FAR = 300;
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    if (same(a[i], b[j])) { ids[j++] = was[i++].id; continue; }
    // the nearest place where the two go on alike (none near: all that is left is taken in pairs)
    let [di, dj] = [a.length - i, b.length - j];
    search: for (let s = 1; s <= FAR; s++)
      for (let u = 0; u <= s; u++)
        if (i + u < a.length && j + s - u < b.length && same(a[i + u], b[j + s - u])) { [di, dj] = [u, s - u]; break search; }
    // (between here and there, one for one: altered records, so their changed fields are named)
    for (let k = 0; k < Math.min(di, dj); k++) ids[j + k] = was[i + k].id;
    i += di;
    j += dj;
  }
  const id = new Map(late.map((q, k) => [q, ids[k]]));
  return on.map((q) => (id.has(q) ? { ...q, id: id.get(q)! } : q));
}

const twice = (l: Level) => (['solids', 'decor', 'zones'] as const).filter((k) => new Set(l[k].map((q) => q.id)).size !== l[k].length).map((k) => `${k}: an id stands twice`);
const differs = (off: Level, on: Level, from: From): string[] =>
  inShort(levelDiff(off, { ...on, solids: renumbered(off.solids, on.solids, from.solids), decor: renumbered(off.decor, on.decor, from.decor), zones: renumbered(off.zones, on.zones, from.zones) }));

/** THE COMPARISON SEES one thing of the old level moved, gone or changed, and a field nobody knows; an untouched copy passes.
 *  `kept`: the level with the part as it is compared, to pick the old things from */
function controls(on: Level, kept: Level, from: From, left: (l: Level) => string[]): void {
  const spoil = (f: (l: Level) => void) => {
    const l = structuredClone(on);
    f(l);
    return left(l).join(' | ');
  };
  const plant = kept.decor.find((d) => d.id < from.decor && (TREES.has(d.kind) || UNDERGROWTH.has(d.kind)))!.id;
  const solid = kept.solids.find((q) => q.id < from.solids)!.id;
  expect(spoil(() => {}), 'an untouched copy').toBe('');
  expect(spoil((l) => void (l.decor.find((d) => d.id === plant)!.pos.x += 1e-9)), 'an old plant moved').toBe(`decor +0 -0 ~1 #${plant}: pos`);
  expect(spoil((l) => void (l.solids = l.solids.filter((q) => q.id !== solid))), 'an old solid deleted').toBe('solids +0 -1 ~0');
  expect(spoil((l) => void (l.spawns.enemies[0].yaw = 9)), "an old enemy's yaw").toBe(`spawns.enemies +0 -0 ~1 #${on.spawns.enemies[0].id}: yaw`);
  expect(spoil((l) => void (l.terrain.heights[1234] += 1e-3)), 'a terrain height').toBe('terrain.heights +0 -0 ~0 (the value)');
  expect(spoil((l) => void ((l as unknown as Record<string, unknown>).new = 1)), 'a field nobody knows').toBe('new +0 -0 ~0 (the value)');
}

/** A PART THAT IS BUILT LAST OF ALL, over the same level: `off` less what its clears take is `on` less its own */
function onlyAdds(on: Level, off: Level, own: LateOwn, paths: readonly string[], find?: number, sooner?: Partial<From>) {
  const mine = (id: string) => paths.includes(id);
  // (it has no zones of its own: every zone keeps its id, unless something before it changes too: `sooner`)
  const from: From = { solids: own.solids[0], decor: own.decor[0], zones: Infinity, ...sooner };
  const taken = takes(own.structure.clear, off);
  const was = bare(off, { parts: [], paths: () => false, clears: own.structure.clear });
  // (its own hidden find goes too; a level without any has no such list)
  const kept = (l: Level) => {
    const { finds, ...rest } = bare(l, { parts: [own], paths: mine, clears: [] });
    const theirs = finds?.filter((f) => f.id !== find);
    return theirs?.length ? { ...rest, finds: theirs } : rest;
  };
  const left = (l: Level) => [...twice(l), ...differs(was, kept(l), from)];
  return { from, taken, kept, left, paths: pathIds(on, mine) };
}
const FORK_KINDS = ['torii-post', 'stepping-stone', 'bridge', 'fork-rail', 'torii/tunnel', 'stoneLantern', 'maple/shrub'];
const TOPS_KINDS = ['torii-post', GATE_TOPS.piece.tag, 'crate', 'torii/tunnel', `routeMarker/${GATE_TOPS.find.marker}`];
const count = (l: Lists, own: LateOwn, name: string) => names(pieces(l, own)).filter((q) => q === name).length;

it('ids: a moved id alone is no difference; a later record missing, there twice, moved, altered or out of order is', () => {
  const row = (ids: number[], xs: number[]) => ids.map((id, i) => ({ id, pos: { x: xs[i] }, tag: 'a' }));
  const off = row([1, 2, 10, 11, 12, 13], [0, 1, 2, 3, 4, 5]);
  const diff = (on: typeof off) => inShort(levelDiff({ decor: off } as unknown as Level, { decor: renumbered(off, on, 10) } as unknown as Level)).join(' | ');
  expect(diff(row([1, 2, 20, 21, 25, 26], [0, 1, 2, 3, 4, 5]))).toBe('');
  expect(diff(row([1, 3, 20, 21, 22, 23], [0, 1, 2, 3, 4, 5])), 'an old id').toMatch(/^decor \+1 -1 ~0/);
  expect(diff(row([1, 2, 20, 21, 22], [0, 1, 2, 4, 5])), 'missing').toBe('decor +0 -1 ~0');
  expect(diff(row([1, 2, 20, 21, 22, 23, 24], [0, 1, 2, 3, 3, 4, 5])), 'there twice').toBe('decor +1 -0 ~0');
  expect(diff(row([1, 2, 20, 21, 22, 23], [0, 1, 2, 3 + 1e-9, 4, 5])), 'moved').toBe('decor +0 -0 ~1 #11: pos');
  expect(diff(row([1, 2, 20, 21, 22, 23], [0, 1, 2, 3, 4, 5]).map((q) => (q.id === 23 ? { ...q, tag: 'b' } : q))), 'altered, the last').toBe('decor +0 -0 ~1 #13: tag');
  expect(diff(row([1, 2, 20, 21, 22, 23], [0, 1, 3, 2, 4, 5])), 'out of order').not.toBe('');
  expect(diff(row([20, 1, 2, 21, 22, 23], [2, 0, 1, 3, 4, 5])), 'before the old ones').toBe('decor +0 -0 ~0 (the order)');
});

for (const seed of [1, 2, 3])
  describe(`each new part of leg 3, seed ${seed}`, () => {
    // (each state is built once, when first asked for)
    const built = new Map<State, Level>();
    const level = (s: State): Level => {
      if (!built.has(s)) built.set(s, make(seed, s));
      return built.get(s)!;
    };
    afterAll(() => built.clear());

    // -------------------------------------------------------------------------------------------- 1
    // (it changes nothing in others' pieces: gatesFork.ts only takes away what its clears take, the three gates across the left path included)
    it('THE FORK: its own pieces and five paths; it takes what its clears take, and nothing else differs', T, () => {
      const [off, on] = [level('bank'), level('fork')];
      const own = OWN.fork(on);
      // (the far bank asks the fork's switch how to lay its reeds and its thick growth, farBank.ts: these two, by name, go out of both levels. With the
      // fork off they are main's: palaceOff.test.ts)
      const bank = { off: OWN.bank(off), on: OWN.bank(on) };
      const laid = (l: Level, b: LateOwn): Level => ({ ...l, zones: l.zones.filter((q) => !within(q, b.zones)), decor: l.decor.filter((d) => !(d.kind === 'reeds' && within(d, b.decor))) });
      const reeds = (l: Level, b: LateOwn) => l.decor.filter((d) => d.kind === 'reeds' && within(d, b.decor)).map((d) => d.id);
      const plain = onlyAdds(laid(on, bank.on), laid(off, bank.off), own, FORK_PATHS, undefined, { decor: Math.min(...reeds(off, bank.off), ...reeds(on, bank.on)), zones: bank.off.zones[0] });
      const c = { ...plain, left: (l: Level) => [...twice(l), ...plain.left(laid(l, bank.on))], kept: (l: Level) => plain.kept(laid(l, bank.on)) };
      expect(same(bank.off.structure.zones, bank.on.structure.zones), 'the bank is laid out in two ways').toBe(false);
      const stones = forkStones(own);
      console.log(`ONLY fork seed ${seed}: added ${tally(names(pieces(on, own)))} (stones: ${stones.left.built.length} on the left path, ${stones.link.built.length} on the link), paths ${c.paths.join(' ')}; taken away ${tally(names(c.taken))}; else ${c.left(on).join(' | ') || 'no difference'}`);
      expect(c.left(on)).toEqual([]);
      expect(lateFaults(on, own), 'its own pieces stand as built').toEqual([]);
      expect(strangers(on, own, FORK_KINDS)).toEqual([]);
      expect(['torii/tunnel', 'torii-post', 'bridge', 'fork-rail', 'maple/shrub'].map((k) => count(on, own, k))).toEqual([1, 2, 1, 2, GATES_FORK.glow.length]);
      // (its stones: the left path's whole row, and of the link's row those it built itself; no other)
      expect(stones.rows).toEqual(["the fork's stones", "the link's stones"]);
      expect(stones.left.built.length).toBeGreaterThan(0);
      expect(stones.left.built).toEqual(stones.left.row);
      expect(stones.link.built.length).toBeGreaterThan(0);
      expect(stones.link.built.filter((b) => !stones.link.row.some((q) => same(q, b))), "a link stone that is not in the link's row").toEqual([]);
      expect(count(on, own, 'stepping-stone')).toBe(stones.left.built.length + stones.link.built.length);
      expect(own.structure.zones).toEqual([]);
      expect(c.paths).toEqual(FORK_PATHS);
      // (a gate goes with both its posts)
      const gates = c.taken.decor.filter((d) => d.kind === 'torii').length;
      expect(gates).toBeGreaterThan(0);
      expect(c.taken.solids.filter((q) => q.tag === 'torii-post').length).toBe(2 * gates);
      if (seed === 1) controls(on, c.kept(on), c.from, c.left);
    });

    // -------------------------------------------------------------------------------------------- 2
    it('THE RUN ON THE GATE TOPS: its own pieces, no path; it takes what its clears take, and nothing else differs', T, () => {
      const [off, on] = [level('fork'), level('tops')];
      const own = OWN.tops(on);
      const c = onlyAdds(on, off, own, [], GATE_TOPS.find.id);
      console.log(`ONLY tops seed ${seed}: added ${tally(names(pieces(on, own)))}, no paths; taken away ${tally(names(c.taken))}; else ${c.left(on).join(' | ') || 'no difference'}`);
      expect(c.left(on)).toEqual([]);
      expect(lateFaults(on, own), 'its own pieces stand as built').toEqual([]);
      expect(strangers(on, own, TOPS_KINDS)).toEqual([]);
      const fresh = GATE_TOPS.road.at.length;
      expect(['torii/tunnel', 'torii-post', 'crate'].map((k) => count(on, own, k))).toEqual([fresh, 2 * fresh, GATE_TOPS.crates.length]);
      // (one hidden find, exactly where its marker stands, on the beam)
      const marks = pieces(on, own).decor.filter((d) => d.tag === GATE_TOPS.find.marker);
      expect(marks.length).toBe(1);
      expect(on.finds?.filter((f) => !off.finds?.some((q) => q.id === f.id))).toEqual([{ id: GATE_TOPS.find.id, kind: 'shuriken', pos: marks[0].pos }]);
      expect(findProblems(on)).toEqual([]);
      expect(own.structure.zones).toEqual([]);
      // (it takes no gate)
      expect(c.taken.decor.filter((d) => d.kind === 'torii')).toEqual([]);
      if (seed === 1) controls(on, c.kept(on), c.from, c.left);
    });

    // -------------------------------------------------------------------------------------------- 3
    it('THE POSTS NEAR THE KNIGHT: two fields of exactly the gate posts within his distance, no id, nothing else', T, () => {
      const [off, on] = [level('noPosts'), level('tops')];
      const K = LEG3.knight;
      const far = (q: Solid) => { const { x, z } = mid(q); return Math.hypot(Math.max(K.x0 - x, 0, x - K.x1), Math.max(K.z0 - z, 0, z - K.z1)); };
      // (the fork's own two posts shed him with the switch or without it)
      const fork = OWN.fork(on);
      const posts = off.solids.filter((q) => q.tag === 'torii-post' && !within(q, fork.solids));
      // (leg3.ts measures from the post's exact middle, the level holds its box to the millimetre: within 1 mm of the limit either is right)
      const MM = 1e-3;
      const must = posts.filter((q) => far(q) <= K.sheds - MM).map((q) => q.id);
      const may = new Set(posts.filter((q) => far(q) <= K.sheds + MM).map((q) => q.id));

      const all = levelDiff(off, on);
      const changed = all.solids?.changed ?? [];
      const ids = new Set(changed.map(([id]) => id as number));
      /** the level with the two fields taken off the posts that may have them */
      const kept = (l: Level): Level => ({ ...l, solids: l.solids.map((q) => { if (!may.has(q.id) || !ids.has(q.id)) return q; const { climbable: _c, slideTop: _s, ...rest } = q; return rest; }) });
      const left = (l: Level) => [...twice(l), ...inShort(levelDiff(off, kept(l)))];
      console.log(`ONLY posts seed ${seed}: added ${all.solids?.added.length ?? 0}; taken away ${all.solids?.removed.length ?? 0}; ${changed.length} solids changed (${[...new Set(changed.flatMap(([, n]) => n))].sort().join(' ')}); of ${posts.length} posts ${must.length} lie within ${K.sheds} m, ${may.size - must.length} within 1 mm of the limit; else ${left(on).join(' | ') || 'no difference'}`);
      expect(left(on)).toEqual([]);
      expect(Object.keys(all)).toEqual(['solids']);
      expect([all.solids.added, all.solids.removed, all.solids.other]).toEqual([[], [], undefined]);
      expect(must.length).toBeGreaterThan(0);
      expect(must.filter((id) => !ids.has(id)), 'a post within the distance that is as it was').toEqual([]);
      expect([...ids].filter((id) => !may.has(id)), 'something else that changed').toEqual([]);
      expect(changed.filter(([, n]) => [...n].sort().join(' ') !== 'climbable slideTop')).toEqual([]);
      expect(on.solids.filter((q) => ids.has(q.id) && !(q.climbable === false && q.slideTop === true)).map((q) => q.id)).toEqual([]);
      expect(off.solids.filter((q) => ids.has(q.id) && ('climbable' in q || 'slideTop' in q)).map((q) => q.id)).toEqual([]);
      if (seed === 1) controls(on, { ...on, solids: on.solids.filter((q) => q.tag !== 'torii-post') }, { solids: Infinity, decor: Infinity, zones: Infinity }, left);
    });
  });
