// EACH NEW PART OF LEG 3 CHANGES ONLY WHAT IT SHOULD: the fork (gatesFork.ts), the run on the gate tops (gateTops.ts), the posts near the
// knight (leg3.ts) and the Watch (watchTower.ts), each switched on alone over what it is built on: every field of the level, no rounding,
// seeds 1-3. The far bank's own proof is farBank.only.test.ts.
//
// WHAT A PART MAY DO: add its own pieces (the ids its late structure was given) and its own paths (by name), and take away the trees,
// undergrowth and gates that lie in its own `clear` boxes. ALL that lies in them must be gone: what is left of the level without the part,
// once that is taken out, must be the level with it. Ids: what was built before the part keeps its id; what is built after it is compared
// by all but the id, in order (`renumbered`).
import { afterAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { TORII } from '../ascent/kit';
import { inShort, levelDiff, same } from '../featureOnly.testkit';
import { GATE_TOPS, GATE_TOPS_ON } from './gateTops';
import { GATES_FORK } from './gatesFork';
import { lateFaults, lateOwn, within, type LateOwn } from './latePieces.testkit';
import { KNIGHT_POSTS_ON, LEG3 } from './leg3';
import type { LegStructures } from './types';
import { FAR_BANK_ON, GATES_FORK_ON, WATCH_ON } from './watchOn';

const T = { timeout: 1_800_000 };
type Solid = Level['solids'][number];
type Decor = Level['decor'][number];
type Clear = LegStructures['clear'][number];
type Lists = { solids: readonly Solid[]; decor: readonly Decor[] };

// ------------------------------------------------------------------------------------------------ the builds
const SWITCHES = { bank: FAR_BANK_ON, fork: GATES_FORK_ON, tops: GATE_TOPS_ON, posts: KNIGHT_POSTS_ON, watch: WATCH_ON };
type Name = keyof typeof SWITCHES;
const NAMES = Object.keys(SWITCHES) as Name[];
/** what is ON in each build; every switch not named is off. (The posts are on, as shipped, wherever they are not the question) */
const STATES = {
  bank: ['bank', 'posts'],
  fork: ['bank', 'fork', 'posts'],
  noPosts: ['bank', 'fork', 'tops'],
  tops: ['bank', 'fork', 'tops', 'posts'],
  all: ['bank', 'fork', 'tops', 'posts', 'watch'],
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
  bank: (l: Level) => lateOwn(l, (s) => s.checks.farBank !== undefined, 'far-bank'),
  fork: (l: Level) => lateOwn(l, (s) => s.checks.stones.some((q) => q.name === "the fork's stones")),
  tops: (l: Level) => lateOwn(l, (s) => s.solids.some((q) => q.tag === GATE_TOPS.piece.tag)),
  watch: (l: Level) => lateOwn(l, (s) => s.solids.some((q) => q.tag === 'watch-body')),
};
const BANK_PATHS = /^far-bank-(trail|end-\d+)$/;
const FORK_PATHS = ['fork-footbridge', 'gates-fork-left', 'gates-fork-link', 'gates-fork-paving', 'gates-fork-top'];
const WATCH_PATHS = ['watch-side-path', 'watch-stair-path'];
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

// ------------------------------------------------------------------------------------------------ what a clear takes
// (written out here, not asked of apply.ts: a clear that began to take something else must be seen)
const TREES = new Set<string>(['pine', 'maple', 'blossom', 'bamboo']);
const UNDERGROWTH = new Set<string>(['grass', 'reeds', 'rock']);
const mid = (q: Solid) => ({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 });

/** what of these lists lies in one of the boxes that takes its kind: `trees` the trunks and drawn trees (maple shrubs too), `undergrowth`
 *  grass, reeds and small drawn stones (never the paddies'), `gates` the tunnel's gates, each with its two posts */
function takes(clears: readonly Clear[], l: Lists): { solids: Solid[]; decor: Decor[] } {
  const hit = (what: 'trees' | 'undergrowth' | 'gates', { x, z }: { x: number; z: number }) =>
    clears.some((c) => c[what] === true && x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z);
  const gates = l.decor.filter((d) => d.kind === 'torii' && d.tag === 'tunnel' && hit('gates', d.pos));
  const post = (q: Solid) => {
    const p = mid(q);
    return gates.some((d) => [-1, 1].some((k) => Math.hypot(p.x - d.pos.x - Math.cos(d.yaw) * k * TORII.postX * d.scale, p.z - d.pos.z + Math.sin(d.yaw) * k * TORII.postX * d.scale) < 0.05));
  };
  return {
    solids: l.solids.filter((q) => (q.tag === 'trunk' && hit('trees', mid(q))) || (q.tag === 'torii-post' && post(q))),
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
function onlyAdds(on: Level, off: Level, own: LateOwn, paths: readonly string[]) {
  const mine = (id: string) => paths.includes(id);
  // (it has no zones of its own: every zone keeps its id)
  const from: From = { solids: own.solids[0], decor: own.decor[0], zones: Infinity };
  const taken = takes(own.structure.clear, off);
  const was = bare(off, { parts: [], paths: () => false, clears: own.structure.clear });
  const kept = (l: Level) => bare(l, { parts: [own], paths: mine, clears: [] });
  const left = (l: Level) => [...twice(l), ...differs(was, kept(l), from)];
  return { from, taken, kept, left, paths: pathIds(on, mine) };
}
const FORK_KINDS = ['torii-post', 'stepping-stone', 'bridge', 'fork-rail', 'torii/tunnel', 'stoneLantern', 'maple/shrub'];
const TOPS_KINDS = ['torii-post', GATE_TOPS.piece.tag, 'crate', 'torii/tunnel'];
const WATCH_KINDS = [...['body', 'floor', 'wall', 'stump', 'parapet', 'pillar', 'walk', 'step', 'rail', 'pier', 'landing-wall', 'fence'].map((t) => `watch-${t}`), 'lantern/village-lamp', 'stoneLantern'];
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
      const c = onlyAdds(on, off, own, FORK_PATHS);
      console.log(`ONLY fork seed ${seed}: added ${tally(names(pieces(on, own)))}, paths ${c.paths.join(' ')}; taken away ${tally(names(c.taken))}; else ${c.left(on).join(' | ') || 'no difference'}`);
      expect(c.left(on)).toEqual([]);
      expect(lateFaults(on, own), 'its own pieces stand as built').toEqual([]);
      expect(strangers(on, own, FORK_KINDS)).toEqual([]);
      expect(['torii/tunnel', 'torii-post', 'bridge', 'fork-rail', 'maple/shrub'].map((k) => count(on, own, k))).toEqual([1, 2, 1, 2, GATES_FORK.glow.length]);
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
      const c = onlyAdds(on, off, own, []);
      console.log(`ONLY tops seed ${seed}: added ${tally(names(pieces(on, own)))}, no paths; taken away ${tally(names(c.taken))}; else ${c.left(on).join(' | ') || 'no difference'}`);
      expect(c.left(on)).toEqual([]);
      expect(lateFaults(on, own), 'its own pieces stand as built').toEqual([]);
      expect(strangers(on, own, TOPS_KINDS)).toEqual([]);
      const fresh = GATE_TOPS.road.at.length;
      expect(['torii/tunnel', 'torii-post', 'crate'].map((k) => count(on, own, k))).toEqual([fresh, 2 * fresh, GATE_TOPS.crates.length]);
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

    // -------------------------------------------------------------------------------------------- 4
    // With it the far bank and the fork's left path are built anew. So the far bank, the fork and the Watch are taken out of both levels.
    // THE LEFT PATH's CLEARS MOVE WITH IT: along its old line stand others' trees again, along its new one they are gone. Both are allowed
    // only inside the fork's clears that one of the levels has and the other has not, and are counted apart from the Watch's own.
    it('THE WATCH: its own pieces and two paths, the far bank and the left path anew; it takes what its clears take, and nothing else differs', T, () => {
      const [off, on] = [level('tops'), level('all')];
      const own = OWN.watch(on);
      const bank = [OWN.bank(off), OWN.bank(on)];
      const fork = [OWN.fork(off), OWN.fork(on)];
      const from: From = { solids: bank[0].solids[0], decor: bank[0].decor[0], zones: bank[0].zones[0] };
      expect([bank[1].solids[0], bank[1].decor[0], bank[1].zones[0]], 'the far bank begins at the same ids').toEqual([from.solids, from.decor, from.zones]);

      const mine = (id: string) => BANK_PATHS.test(id) || FORK_PATHS.includes(id) || WATCH_PATHS.includes(id);
      const lacks = (a: LateOwn, b: LateOwn) => a.structure.clear.filter((c) => !b.structure.clear.some((d) => same(c, d)));
      const [oldLine, newLine] = [lacks(fork[0], fork[1]), lacks(fork[1], fork[0])];
      const clears = own.structure.clear;
      const was = bare(off, { parts: [bank[0], fork[0]], paths: mine, clears: [...clears, ...newLine] });
      const kept = (l: Level) => bare(l, { parts: [bank[1], fork[1], own], paths: mine, clears: oldLine });
      const left = (l: Level) => [...twice(l), ...differs(was, kept(l), from)];

      // others' pieces: what the Watch's clears take, what only the left path's new clears take, what stands again along its old line
      const theirs = others(off, [bank[0], fork[0]]);
      const taken = takes(clears, theirs);
      const both = new Set<Solid | Decor>([...taken.solids, ...taken.decor]);
      const moved = takes(newLine, theirs);
      const again = takes(oldLine, others(on, [bank[1], fork[1], own]));
      const byPath = { solids: moved.solids.filter((q) => !both.has(q)), decor: moved.decor.filter((q) => !both.has(q)) };

      // WHAT OF THE FORK IS THE SAME: the link, the footbridge with its rails, the paving, the top, the red gate, every lantern but the
      // left path's last pair (it stands past `mouth`), and the red shrubs but for those the Watch's clears take
      const F = GATES_FORK;
      const point = (l: Level): { x: number; z: number }[] => {
        const p = l.paths!.find((q) => q.id === 'gates-fork-left')!.points;
        return F.lanterns.left.filter((m) => m > F.mouth).flatMap((m) => {
          let i = 1;
          let s = m;
          const long = (k: number) => Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
          while (i < p.length - 1 && s > long(i)) s -= long(i++);
          const [ex, ez] = [(p[i].x - p[i - 1].x) / long(i), (p[i].z - p[i - 1].z) / long(i)];
          return [-1, 1].map((k) => ({ x: p[i - 1].x + ex * s + ez * k * F.lanterns.off, z: p[i - 1].z + ez * s - ex * k * F.lanterns.off }));
        });
      };
      const lastPair = (l: Level, d: Decor) => d.kind === 'stoneLantern' && point(l).some((q) => Math.hypot(d.pos.x - q.x, d.pos.z - q.z) < 0.02);
      const forkOff = pieces(off, fork[0]);
      const forkTaken = takes(clears, forkOff);
      const bareId = <Q extends { id: number }>(list: readonly Q[]) => list.map((q) => ({ ...q, id: 0 }));
      const rest = (l: Level, f: LateOwn) => {
        const p = pieces(l, f);
        return {
          solids: bareId(p.solids.filter((q) => q.tag !== 'stepping-stone')),
          decor: bareId(p.decor.filter((d) => !lastPair(l, d) && !forkTaken.decor.includes(d))),
          paths: l.paths!.filter((q) => FORK_PATHS.includes(q.id) && q.id !== 'gates-fork-left'),
        };
      };
      const [forkWas, forkIs] = [rest(off, fork[0]), rest(on, fork[1])];

      console.log(`ONLY watch seed ${seed}: added ${tally(names(pieces(on, own)))}, paths ${pathIds(on, (id) => WATCH_PATHS.includes(id)).join(' ')}; taken away ${tally(names(taken))}, of the fork's ${tally(names(forkTaken))}; by the left path's move taken ${tally(names(byPath))}, standing again ${tally(names(again))}; of the fork the same ${forkIs.solids.length} solids, ${forkIs.decor.length} decor, ${forkIs.paths.length} paths: ${same(forkWas, forkIs)}; else ${left(on).join(' | ') || 'no difference'}`);
      expect(left(on)).toEqual([]);
      expect(lateFaults(on, own), 'its own pieces stand as built').toEqual([]);
      expect(strangers(on, own, WATCH_KINDS)).toEqual([]);
      expect(own.structure.zones).toEqual([]);
      expect(pathIds(on, (id) => WATCH_PATHS.includes(id))).toEqual(WATCH_PATHS);
      expect(pathIds(off, (id) => WATCH_PATHS.includes(id))).toEqual([]);
      // (it takes no gate, and the left path's move neither)
      expect([...taken.decor, ...byPath.decor, ...again.decor].filter((d) => d.kind === 'torii')).toEqual([]);

      // what is built anew is still only what those parts are made of
      const ALL_BANK = ['trunk', 'maple/gates-wood', 'pine/gates-wood', 'maple/shrub', 'grass/bush', 'grass/fern', 'reeds'];
      [off, on].forEach((l, i) => {
        expect(strangers(l, bank[i], ALL_BANK)).toEqual([]);
        expect(l.zones.filter((q) => within(q, bank[i].zones) && !(q.kind === 'thicket' && q.tag === 'far-bank' && q.leg === 3))).toEqual([]);
        expect(strangers(l, fork[i], FORK_KINDS)).toEqual([]);
        expect(pathIds(l, (id) => FORK_PATHS.includes(id))).toEqual(FORK_PATHS);
        expect(pieces(l, fork[i]).decor.filter((d) => lastPair(l, d)).length).toBeLessThanOrEqual(2);
      });
      expect(pathIds(off, (id) => BANK_PATHS.test(id))).toEqual(['far-bank-end-1', 'far-bank-end-2', 'far-bank-end-3', 'far-bank-trail']);
      expect(pathIds(on, (id) => BANK_PATHS.test(id))).toEqual(['far-bank-end-2', 'far-bank-end-3', 'far-bank-trail']);

      expect(forkIs.solids.map(solidName).sort()).toEqual(['bridge', 'fork-rail', 'fork-rail', 'torii-post', 'torii-post']);
      expect(forkIs.paths.map((p) => p.id).sort()).toEqual(FORK_PATHS.filter((id) => id !== 'gates-fork-left'));
      expect(forkIs).toStrictEqual(forkWas);
      expect(same(forkWas, forkIs)).toBe(true);
      if (seed === 1) controls(on, kept(on), from, left);
    });
  });
