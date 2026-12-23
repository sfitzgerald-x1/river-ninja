// THE SUMMER STRETCH AS A COUNTED ROW (test-only, never merged): from the red gate through the summer wood to the shrine inside the village gate.
// The gate is barred until its two keepers have fallen, the lieutenant (2054) and the blue knight (2055): those two he must win, nobody else.
//   SUMMER_ORDER=A  right first: the road to the lieutenant, on to where the paths meet, over the stones to the knight, back, through the gate
//   SUMMER_ORDER=B  left first: the left path to the knight, on over the stones, back SOUTH down the road to the lieutenant, north, through the gate
// The bench (stretches.bench.test.ts) plays it as STRETCH=row; every other setting is the bench's own.
// Run: SUMMER=1 [SUMMER_ORDER=A|B] [SUMMER_CACHE=0 without the ink cache] ST_PLAYER=sdecent|sordinary ST_FROZEN=<commit> [ST_KIT=half|nothing|all] [ST_N=40]
//      [ST_FROM=1] [ST_BASE=<main>] [ST_TRACE=1] npx vitest run --maxWorkers=1 --testTimeout=0 src/mechanics/phantom/summer.bench.test.ts
import { describe, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { SUMMER_KEEPERS as K } from '../../world/journey/summerFights';
import { TOWN_ROAD, TOWN_ROAD_ID } from '../../world/journey/summerRoad';
import { SUMMER_TOWN } from '../../world/journey/summerTown';
import { LEFT_PATH, SUMMER_WOOD, summerSwitches } from '../../world/journey/summerWood';
import type { Stretch, Try } from './stretches.bench.test';

type XZ = readonly [x: number, z: number];
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const LIEUTENANT = K.lieutenant.id, KNIGHT = K.knight.id;
const KEEPERS = [LIEUTENANT, KNIGHT];
const SECTIONS: { name: string; ids: number[]; groups: string[] }[] = [
  { name: "the left path's four", ids: [2050, 2051, 2052, 2053], groups: [] },
  { name: 'camp 1', ids: [2043, 2044, 2045], groups: [] },
  { name: "the lieutenant's camp", ids: [LIEUTENANT, 2040, 2042], groups: [] },
  { name: 'the knight', ids: [KNIGHT], groups: [] },
  { name: 'the three reds before the gate', ids: [2046, 2047, 2048], groups: [] },
];
/** who stands farther than this from his road is not on the level, m */
const BESIDE = 60;
/** a keeper this near to his post is at it, m (the gate's controller: POST_M) */
const AT_POST = 5;
/** hurt, he goes this far aside for the ink cache, m: it lies 6.8 m from where the paths meet, and the road passes it out of reach */
const ASIDE = env.SUMMER_ASIDE === '0' ? 0 : 8; // (0: he stays on his road; the Lead wants to see once what the cache is worth)

const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const xz = ([x, z]: XZ) => ({ x, z });
const nearest = (line: readonly XZ[], p: XZ) => line.reduce((m, q, k) => (far(xz(q), xz(p)) < far(xz(line[m]), xz(p)) ? k : m), 0);
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };

function roadOf(order: 'A' | 'B'): { road: XZ[]; turns: { i: number; id: number }[] } {
  const meet = nearest(TOWN_ROAD, LEFT_PATH[LEFT_PATH.length - 1]), end = nearest(TOWN_ROAD, K.shrine.at);
  const post = nearest(TOWN_ROAD, K.lieutenant.at), fork = nearest(LEFT_PATH, K.find[0]);
  const toKnight: XZ[] = [K.find[0], K.find[1], K.knight.at];
  const back = toKnight.slice(0, -1).reverse(), stones = LEFT_PATH.slice(fork);
  if (order === 'A') {
    const out = [...TOWN_ROAD.slice(0, meet + 1), ...[...stones].reverse(), ...toKnight];
    return { road: [...out, ...back, ...stones, ...TOWN_ROAD.slice(meet, end + 1), K.shrine.at], turns: [{ i: out.length - 1, id: KNIGHT }] };
  }
  const split = TOWN_ROAD.findIndex(([, z]) => z >= LEFT_PATH[0][1]);
  const out = [...TOWN_ROAD.slice(0, split), ...LEFT_PATH.slice(0, fork + 1), ...toKnight];
  const south = [...out, ...back, ...stones, ...TOWN_ROAD.slice(post, meet + 1).reverse()];
  return { road: [...south, ...TOWN_ROAD.slice(post + 1, end + 1), K.shrine.at], turns: [{ i: out.length - 1, id: KNIGHT }, { i: south.length - 1, id: LIEUTENANT }] };
}

/** What became of a keeper in one attempt. `met`: how far from his post the first blow or star between them fell, m; `strayed`: his farthest from it */
interface Kept { met: number | null; metAt: number; strayed: number; toKnight: number; diedAt: number | null; home: number; homeHurt: number }

if (env.SUMMER === '1') {
  const order = env.SUMMER_ORDER ?? 'A';
  if (order !== 'A' && order !== 'B') throw new Error(`no order '${order}': SUMMER_ORDER=A|B`);
  if (env.SUMMER_CACHE === '0') (K as { cache: boolean }).cache = false;
  const { road, turns } = roadOf(order);
  const kept: Record<number, Kept>[] = [];
  let border: { post: number; gap: number } | undefined;

  const row: Stretch = {
    title: `red gate -> Village gate shrine, ${order === 'A' ? 'A: right first (the lieutenant, then the knight)' : 'B: left first (the knight, then the lieutenant)'}`,
    from: { at: [road[0][0], 0, road[0][1]], yaw: 0 }, // (its height, the groups and who is dead: `built`)
    to: K.shrine.id,
    groups: [],
    kits: { nothing: [4, 3], half: [5, 3], all: [5, 4] },
    powers: ['berserk'],
    beaten: [1],
    road: road.map(xz),
    turns,
    mustIds: KEEPERS,
    gate: { id: SUMMER_TOWN.gates.main, x: SUMMER_TOWN.main.x, z: (SUMMER_TOWN.main.z0 + SUMMER_TOWN.main.z1) / 2 },
    aside: ASIDE,
    prepare: () => {
      summerSwitches(true);
      (K as { on: boolean }).on = true;
      (SUMMER_WOOD.quiet as { on: boolean }).on = true;
    },
    built: (L) => fill(L),
    watch: ({ sim, player, all }) => {
      const mine: Record<number, Kept> = {};
      kept.push(mine);
      const each = KEEPERS.map((id) => {
        const a = all.find((q) => q.id === id);
        if (!a) throw new Error(`keeper ${id} is not there`);
        mine[id] = { met: null, metAt: 0, strayed: 0, toKnight: Infinity, diedAt: null, home: 0, homeHurt: 0 };
        return { a, post: { ...a.pos }, k: mine[id], away: 0, least: a.maxHp(), roused: false };
      });
      const blow = (e: { attackerId: number; targetId: number }) => {
        for (const { a, post, k } of each) {
          const between = (e.attackerId === a.id && e.targetId === player.id) || (e.attackerId === player.id && e.targetId === a.id);
          if (between && k.met === null) (k.met = far(a.pos, post)), (k.metAt = sim.time);
        }
      };
      sim.events.on('hit', blow);
      sim.events.on('deflect', blow);
      const dead = (a: Actor) => a.hp() <= 0;
      return () => {
        for (const q of each) {
          const { a, post, k } = q;
          if (dead(a)) { k.diedAt ??= sim.time; continue; }
          const d = far(a.pos, post);
          k.strayed = Math.max(k.strayed, d);
          k.toKnight = Math.min(k.toKnight, far(a.pos, xz(K.knight.at)));
          if (a.awareness() === 'alert') q.roused = true;
          if (!q.roused) continue;
          (q.away = Math.max(q.away, d)), (q.least = Math.min(q.least, a.hp()));
          if (a.awareness() !== 'unaware' || d > 1) continue;
          // (calm at his post again: he went home, if he had left it)
          if (q.away > AT_POST && a.hp() >= a.maxHp()) {
            k.home++;
            if (q.least < a.maxHp()) k.homeHurt++;
          }
          (q.roused = false), (q.away = 0), (q.least = a.hp());
        }
      };
    },
    report: (runs, from) => report(runs, from),
  };

  const fill = (L: Level): void => {
    const all = L.spawns.enemies;
    const of = (id: number) => {
      const e = all.find((q) => q.id === id);
      if (!e) throw new Error(`enemy ${id} is not on this level`);
      return e;
    };
    for (const s of SECTIONS) {
      const groups = [...new Set(s.ids.map((id) => of(id).groupId))];
      const other = all.find((e) => groups.includes(e.groupId) && !s.ids.includes(e.id));
      if (other) throw new Error(`${other.id} shares a group with ${s.name}: hearts are counted by group`);
      s.groups = groups.map(String);
      row.groups.push(...groups);
    }
    row.must = KEEPERS.map((id) => of(id).groupId);
    if (of(KNIGHT).class !== 'heavy' || of(LIEUTENANT).class !== 'lieutenant') throw new Error('the keepers are not of the classes this row is made for');
    border = of(LIEUTENANT).letGo;
    // whoever is before the red gate fell on the way here; whoever stands far from both paths is left out
    const there = (p: { x: number; z: number }) => p.z > road[0][1] && road.some((q) => far(xz(q), p) < BESIDE);
    const near = new Set(all.filter((e) => there(e.pos)).map((e) => e.groupId));
    row.beatenGroups = [...new Set(all.map((e) => e.groupId))].filter((g) => !near.has(g) && !row.groups.includes(g));
    const start = L.paths?.find((p) => p.id === TOWN_ROAD_ID)?.points[0];
    if (!start || far(start, xz(road[0])) > 0.1) throw new Error('the village road does not begin where this row does');
    row.from = { at: [road[0][0], start.y, road[0][1]], yaw: 0 };
    const shrine = L.checkpoints.find((c) => c.id === K.shrine.id);
    if (!shrine || far(shrine.pos, xz(K.shrine.at)) > 0.1) throw new Error('the shrine is not where the road ends');
    if ((L.pickups ?? []).some((p) => p.id === K.cacheAt.id) !== K.cache) throw new Error(`the ink cache should ${K.cache ? '' : 'not '}be there`);
  };

  const report = (runs: readonly Try[], from: number): void => {
    const n = runs.length, say = (m: string) => console.log(`[summer] ${m}`);
    const used = (r: Try) => r.spent.includes(K.cacheAt.id);
    say(`ORDER ${order}, ${order === 'A' ? 'right first: the lieutenant, then the knight' : 'left first: the knight, then the lieutenant'} | ${K.cache ? `WITH the ink cache (${ASIDE ? `hurt and unfought, he goes up to ${ASIDE} m aside for it` : 'he does NOT step aside for it'}): used in ${runs.filter(used).length} of ${n}` : 'WITHOUT the ink cache'}`);
    const lost = (r: Try, groups: string[]) => groups.reduce((a, g) => a + (r.by[g] ?? 0), 0);
    const line = (name: string, groups: string[]) => {
      const f = runs.filter((r) => groups.some((g) => r.fights[g])), l = f.map((r) => lost(r, groups)), every = runs.map((r) => lost(r, groups));
      say(`  hearts lost to ${name}: noticed him in ${f.length} of ${n}, in those median ${med(l)}, worst ${l.length ? Math.max(...l) : '-'}; over all ${n} median ${med(every)}; deaths ${runs.filter((r) => r.killer !== null && groups.includes(r.killer)).length}`);
    };
    for (const s of SECTIONS) line(s.name, s.groups);
    const mine = new Set(SECTIONS.flatMap((s) => s.groups));
    line('anybody else', [...new Set(runs.flatMap((r) => [...Object.keys(r.fights), ...Object.keys(r.by)]))].filter((g) => !mine.has(g)));
    say(`  hearts lost to no blow: median ${med(runs.map((r) => r.other))}, worst ${Math.max(...runs.map((r) => r.other))}; deaths ${runs.filter((r) => r.killer === 'the ground').length}`);
    for (const id of KEEPERS) {
      const k = kept.map((q) => q[id]), met = k.filter((q) => q.met !== null), at = met.filter((q) => q.met! <= AT_POST);
      say(`  ${id === LIEUTENANT ? 'the lieutenant' : 'the knight'} (${id}): first blow at his post (within ${AT_POST} m) in ${at.length}, elsewhere in ${met.length - at.length}, never in ${n - met.length} of ${n}; fell in ${k.filter((q) => q.diedAt !== null).length}; farthest from his post median ${med(k.map((q) => q.strayed)).toFixed(0)} m, most ${Math.max(...k.map((q) => q.strayed)).toFixed(0)} m; went home whole ${k.reduce((a, q) => a + q.home, 0)} times in ${k.filter((q) => q.home).length} attempts, ${k.reduce((a, q) => a + q.homeHurt, 0)} of them after he had been hurt`);
    }
    const came = kept.filter((q) => q[LIEUTENANT].toKnight <= 20).length;
    say(border
      ? `  NAMED: the lieutenant HAS a border on this level (letGo: more than ${border.post} m from his post and the player more than ${border.gap} m from him, he goes home); he came within 20 m of the knight's post in ${came} of ${n}`
      : `  NAMED: on this build the lieutenant has no border and may follow to the knight; he came within 20 m of the knight's post in ${came} of ${n}`);
    say('  NAMED: the three reds could be killed from inside the gate; this player does not do it, he throws only within 24 m');
    if (env.ST_PLAYER === 'sordinary') say('  HELD: he is not accepted against a heavy');
    for (const [i, r] of runs.entries()) {
      const at = (id: number) => { const k = kept[i][id]; return `${k.met === null ? 'not met' : `met ${k.met.toFixed(0)} m from his post at ${k.metAt.toFixed(0)} s`}, ${k.diedAt === null ? 'lives' : `fell at ${k.diedAt.toFixed(0)} s`}${k.home ? `, home whole ${k.home}x` : ''}`; };
      say(`  #${from + i} ${r.end}${r.end === 'gate shut' ? ` (THE GATE DID NOT LIFT, he at ${r.where})` : ''}: ${SECTIONS.map((s) => `${s.name} ${lost(r, s.groups)}`).join(', ')} | lieutenant ${at(LIEUTENANT)} | knight ${at(KNIGHT)}${used(r) ? ' | used the cache' : ''}`);
    }
  };

  (globalThis as unknown as { STRETCH_ROW: Stretch }).STRETCH_ROW = row;
  env.STRETCH = 'row';
  await import('./stretches.bench.test');
} else {
  describe('the summer stretch', () => {
    it.skip('SUMMER=1 plays it', () => {});
  });
}
