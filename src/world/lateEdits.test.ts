// THE LATE GROUND EDITS CHANGE NOTHING OUTSIDE THEIR OWN CELLS (the lead's rule, f0d2fb93: not a solid, not a decor item,
// not a zone, on any seed): every level built with every late edit off (`LATE_EDITS`) and on, on BOTH paths the journey's
// tests stand on — the finished level (`buildJourney`) and the composed legs (`composeLeg4`) — and compared: every decor
// item, solid and zone that does not stand on a cell an edit changed (a cell any of whose four vertices moved) is identical
// by count and position (decor: kind, tag, position, scale, yaw, leg; solids: id, material, tag, box; zones: all of it).
// Default: seed 1; the long form (`JOURNEY_LONG=1`): seeds 1–3.
import { afterAll, describe, expect, it } from 'vitest';
import { MAX_WALK_SLOPE_DEG, type Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { buildJourney, JOURNEY_PARTS } from './ascent/journey';
import { composeLeg4 } from './journey/compose';
import { GATE_TOPS } from './journey/gateTops';
import { longForm } from './journey/mode';
import type { LegStructures } from './journey/types';
import { RONIN_ROOF } from './ascent/roninRoof';
import { FORTRESS_GROUND_ON, fortressFootprint, LATE_EDITS } from './relief';
import { RELIEF_OF } from './ascent/build';
import { RONIN_LEDGE } from './roninLedge';
import { JOURNEY_STRETCH } from './stretch';
import { CAMPFIRE_GROUND_ON } from './campfireGround';
import { CAMPFIRE_ON } from './journey/campfire';
import { CAMP_WOODS_ON } from './journey/campWoods';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';

// (the late edits are proven in the OLD coordinates, on the unstretched build: the stretch moves each block rigidly —
// `stretch.test.ts` proves it record by record — and checks the stretched level's own far fields, sight lines and edges)
JOURNEY_STRETCH.on = false;
// (the sakura maze off, and its ground, a late edit with a switch of its own, judged without it: the maze is planted on that ground, so without the
// edits it is another wood altogether)
// (the campfire's clearing off for the same reason: its wood is planted on its ring, and in the camp woods' place)
const mazeWas = SAKURA_MAZE_ON.on, fireWas = CAMPFIRE_ON.on;
SAKURA_MAZE_ON.on = CAMPFIRE_ON.on = false;
afterAll(() => { SAKURA_MAZE_ON.on = mazeWas; CAMPFIRE_ON.on = fireWas; });

// (the forest loop's own records — its structure exists only with the loop's grading on: the journey coder's
// `forestLoop.testkit.ts`, on its loop branch; until that lands here the glob finds nothing and no record is excluded)
type LoopRecords = { decor: (d: Level['decor'][number]) => boolean; zone: (z: Level['zones'][number]) => boolean; solid: (so: Level['solids'][number]) => boolean; cleared: (x: number, z: number) => boolean };
const LOOP_KIT = Object.values(import.meta.glob('./journey/forestLoop.testkit.ts', { eager: true }))[0] as { loopRecords?: (lv: Level) => LoopRecords } | undefined;
const NO_LOOP: LoopRecords = { decor: () => false, zone: () => false, solid: () => false, cleared: () => false };
const loopRecords = (lv: Level): LoopRecords => LOOP_KIT?.loopRecords?.(lv) ?? NO_LOOP;

const SEEDS = longForm() ? [1, 2, 3] : [1];
/** the late woods, by the decor tag of their trees: their trunks' ids may shift, nothing else about them */
const LATE_WOODS: readonly string[] = ['gates-wood', 'camp-woods', 'summer summer-wood empress-woods'];
const EDITS = LATE_EDITS;
const withEdits = <T>(on: boolean, f: () => T): T => {
  const was = EDITS.map((q) => q.on);
  // (the campfire's ring only with its clearing: otherwise the camp woods, whose place that takes, would be planted on it. By itself: the last row)
  EDITS.forEach((q) => (q.on = on && (q !== CAMPFIRE_GROUND_ON || CAMPFIRE_ON.on)));
  try {
    return f();
  } finally {
    EDITS.forEach((q, i) => (q.on = was[i]));
  }
};
/** THE FORK IN THE THOUSAND GATES and the run on the gate tops (leg 3's late structures, after the far bank), by the build's own record of the ids each was
 *  given: their pieces' ids shift TOGETHER when the fortress's late block is not built. By the record, not by tag: an older gate post keeps its id */
const FORK_PARTS = [(s: LegStructures) => s.checks.stones.some((q) => q.name === "the fork's stones"), (s: LegStructures) => s.solids.some((q) => q.tag === GATE_TOPS.piece.tag)];
const forkIds = (lv: Level): (readonly [number, number])[] => {
  const late = (JOURNEY_PARTS.get(lv)?.legs ?? []).flatMap((l) => l.late ?? []).map((a) => a.structures);
  return FORK_PARTS.flatMap((is) => late.filter(is)).map((s) => s.applied!.solids);
};
const inFork = (ids: readonly (readonly [number, number])[], so: Level['solids'][number]) => ids.some(([a, b]) => so.id >= a && so.id < b);
function outsideDiff(off: Level, on: Level, removedIds: ReadonlySet<number> = new Set()): { cells: number; decor: string[]; solids: string[]; zones: string[]; grounded: string[] } {
  const t = off.terrain;
  const ch = new Uint8Array(t.heights.length);
  let cells = 0;
  for (let i = 0; i < ch.length; i++)
    if (Math.abs(t.heights[i] - on.terrain.heights[i]) > 1e-9) {
      ch[i] = 1;
      cells++;
    }
  const onCell = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / t.cellSize);
    const r = Math.floor((z - t.originZ) / t.cellSize);
    return [[0, 0], [1, 0], [0, 1], [1, 1]].some(([dc, dr]) => c + dc >= 0 && r + dr >= 0 && c + dc < t.cols && r + dr < t.rows && ch[(r + dr) * t.cols + c + dc] === 1);
  };
  const touches = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => {
    // (the last step lands on the far edge, as `clearEditedCells` does for a piece up to 1 m wide: a trunk reaching 19 cm onto an
    // edited cell is on it)
    for (let x = b.min.x; x < b.max.x + 0.25; x += 0.25) for (let z = b.min.z; z < b.max.z + 0.25; z += 0.25) if (onCell(Math.min(x, b.max.x), Math.min(z, b.max.z))) return true;
    return false;
  };
  const multiset = (xs: string[]) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return m;
  };
  const diff = (a: string[], b: string[]) => {
    const A = multiset(a);
    const B = multiset(b);
    const out: string[] = [];
    for (const [k, n] of A) for (let i = B.get(k) ?? 0; i < n; i++) out.push(`− ${k}`);
    for (const [k, n] of B) for (let i = A.get(k) ?? 0; i < n; i++) out.push(`+ ${k}`);
    return out;
  };
  // (the forest loop's own records — its structure exists only with the loop's grading on: forestLoop.testkit.ts)
  const loopOn = loopRecords(on);
  const dk = (lv: Level) => lv.decor.filter((d) => !onCell(d.pos.x, d.pos.z) && !loopOn.decor(d) && !loopOn.cleared(d.pos.x, d.pos.z)).map((d) => `${d.kind}|${d.tag ?? ''}|${d.pos.x.toFixed(3)},${d.pos.y.toFixed(3)},${d.pos.z.toFixed(3)}|${(d.scale ?? 1).toFixed(3)}|${(d.yaw ?? 0).toFixed(3)}|${d.leg ?? ''}`);
  // (a solid on an edited cell may be removed — natural pieces only; a solid off them must be identical, id and all)
  // (the fortress's openings: ONLY the solids it recorded removing from the original build are exempt — Sol's review of #426)
  // (the gates' wood — leg 3's late structure, appended LAST so no id on main moves — is identical with the edits on and off;
  // only its trunk columns' ids shift when the fortress's late block is not built: each keyed by its `gates-wood` decor partner.
  // The woods behind the bandit camp — campWoods.ts, late too — the same way: a trunk only with its `camp-woods` partner at its centre)
  const woodAt = (lv: Level) => new Set(lv.decor.filter((d) => LATE_WOODS.includes(d.tag ?? '')).map((d) => `${d.pos.x.toFixed(3)},${d.pos.z.toFixed(3)}`));
  const woodOn = woodAt(on);
  const woodOff = woodAt(off);
  // (and the stones on the ridge outside the Ronin's fort, `roninLedge.ts`: they take unused ids, and which are free depends on the edits)
  const isWood = (lv: Level, so: Level['solids'][number]) => so.tag === RONIN_LEDGE.stone.tag || so.tag === 'trunk' && (lv === on ? woodOn : woodOff).has(`${((so.box.min.x + so.box.max.x) / 2).toFixed(3)},${((so.box.min.z + so.box.max.z) / 2).toFixed(3)}`);
  // (… compared by everything BUT the id: geometry, material, tag, shape, climbability, leg and group — a wood trunk deleted, moved or
  // raised is still caught; Sol's review of #482. The fortress's recorded removals are ids of the edited build: with the edits
  // off the wood's shifted ids can coincide with them — and with the forest loop's ids — so neither exemption applies to a wood trunk)
  // (THE SAME FOR THE COPING on the Ronin's gatehouse, `ascent/roninRoof.ts`: its stones take the lowest unused ids, and which are free depends
  // on the edits. Only the id is exempt: a stone moved, resized or missing is caught, in a row below)
  // (AND THE STREAM BRIDGE's late pieces — leg 3's slices, sills and rail posts, after the wood)
  const isBridge = (so: Level['solids'][number]) => so.leg === 3 && /^bridge-(slice|sill|rail)$/.test(so.tag ?? '');
  // (AND THE FORK's and the gate tops' pieces, by the build's record: everything but the id is compared)
  const [forkOn, forkOff] = [forkIds(on), forkIds(off)];
  const isFork = (lv: Level, so: Level['solids'][number]) => inFork(lv === on ? forkOn : forkOff, so);
  const idFree = (lv: Level, so: Level['solids'][number]) => so.tag === RONIN_ROOF.tag || isBridge(so) || isFork(lv, so) || isWood(lv, so);
  const sk = (lv: Level) => lv.solids.filter((so) => !touches(so.box) && !(lv === off && removedIds.has(so.id) && !idFree(lv, so)) && !(loopOn.solid(so) && !idFree(lv, so))).map((so) => `${idFree(lv, so) ? `wood|${so.shape ?? ''}|${so.climbable ?? ''}|${so.leg ?? ''}|${so.group ?? ''}${so.slideTop ? '|slide-off' : ''}` : `#${so.id}`}|${so.material}|${so.tag ?? ''}|${[so.box.min.x, so.box.min.y, so.box.min.z, so.box.max.x, so.box.max.y, so.box.max.z].map((v) => v.toFixed(3)).join(',')}`);
  // (the camp's and the Empress's dense growth is late too: all but its ids)
  // (the far bank's slow ground — leg 3's late structure, after the gates' wood: its zones' ids shift TOGETHER when the fortress's late
  // block is not built. Each is compared by its place after the first of them, and by everything else; `farBankIdFaults` holds that the
  // ids themselves are the level's own, unique and in order — Sol's review of #513)
  const zk = (lv: Level) => lv.zones.filter((z) => !(z.kind === 'thicket' && touches(z.box)) && !loopOn.zone(z) && !loopOn.cleared((z.box.min.x + z.box.max.x) / 2, (z.box.min.z + z.box.max.z) / 2)).map((z) => JSON.stringify(z.tag === 'far-bank' ? { ...z, id: z.id - firstFarBank(lv) } : z.tag === 'camp woods' || z.tag === 'empress woods' ? { ...z, id: 0 } : z));
  // (the world coder's condition: every solid on an edited cell stays as grounded as it was — its bottom no further over the
  // lowest ground under its footprint than before the edit, and no edit raises ground further through its top; sampled every
  // 0.25 m. A lintel spanning its posts, a wall buried in the rim behind it: as they were, not worse)
  const hOn = new Heightfield(on.terrain);
  const hOff = new Heightfield(off.terrain);
  const offById = new Map(off.solids.map((q) => [q.id, q]));
  const span = (hf: Heightfield, b: Level['solids'][number]['box']) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = b.min.x; x <= b.max.x + 1e-6; x += 0.25)
      for (let z = b.min.z; z <= b.max.z + 1e-6; z += 0.25) {
        const y = hf.height(Math.min(x, b.max.x), Math.min(z, b.max.z));
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    return { lo, hi };
  };
  const grounded: string[] = [];
  // (a LINTEL spans its posts: it is grounded on them, not on the ground under its opening — skipped when TWO solids hold it:
  // each starting lower than its underside, reaching at least to it, and touching or overlapping it in plan within 5 cm — a
  // lintel resting on two post tops, or one butting two full-height posts (G0's: `gatehouseSpecs`); the posts themselves are
  // checked here)
  const onPosts = (so: Level['solids'][number]) =>
    /lintel$/.test(so.tag ?? '') &&
    on.solids.filter(
      (q) =>
        q !== so &&
        q.box.min.y < so.box.min.y - 0.05 &&
        q.box.max.y >= so.box.min.y - 0.05 &&
        q.box.max.x >= so.box.min.x - 0.05 &&
        q.box.min.x <= so.box.max.x + 0.05 &&
        q.box.max.z >= so.box.min.z - 0.05 &&
        q.box.min.z <= so.box.max.z + 0.05,
    ).length >= 2;
  for (const so of on.solids) {
    if (!touches(so.box) || onPosts(so) || so.tag === 'torii-top') continue;
    const cx = (so.box.min.x + so.box.max.x) / 2, cz = (so.box.min.z + so.box.max.z) / 2;
    const byId = offById.get(so.id);
    const samePlace = (q: Level['solids'][number]) =>
      q.tag === so.tag &&
      Math.hypot((q.box.min.x + q.box.max.x) / 2 - cx, (q.box.min.z + q.box.max.z) / 2 - cz) < 0.5 &&
      Math.abs(q.box.min.y - so.box.min.y) < 0.8;
    const was = byId && samePlace(byId) ? byId : off.solids.find(samePlace);
    const a = span(hOn, so.box);
    const b0 = was ? span(hOff, was.box) : { lo: a.lo, hi: -Infinity };
    void b0.hi;
    // (a tree trunk rooted 0.6 m below its centre on a 60-deg cut bank has its downhill rim 0.1-0.3 m above the slope; check its centre)
    const floatOn = so.tag === 'trunk' ? so.box.min.y - hOn.height(cx, cz) : so.box.min.y - a.lo;
    const floatOff = was ? (so.tag === 'trunk' ? was.box.min.y - hOff.height((was.box.min.x + was.box.max.x) / 2, (was.box.min.z + was.box.max.z) / 2) : was.box.min.y - b0.lo) : 0;
    // (through its top: only where its top stood clear of the old ground — its exposed, walkable part; where it was already
    // buried in rock, more rock over it changes nothing a player touches)
    let thruOn = -Infinity;
    const thruOff = -Infinity;
    for (let x = so.box.min.x; x <= so.box.max.x + 1e-6; x += 0.25)
      for (let z = so.box.min.z; z <= so.box.max.z + 1e-6; z += 0.25) {
        const px = Math.min(x, so.box.max.x);
        const pz = Math.min(z, so.box.max.z);
        if (was && hOff.height(px, pz) >= was.box.max.y - 0.05) continue;
        // (and only where the edited ground there could be stood on: ground through a top as a FACE — steeper than the walk
        // limit, the sheer rim behind a wall meeting it — is rock behind the structure, not a new tread over its top)
        if (hOn.slopeDeg(px, pz) > MAX_WALK_SLOPE_DEG) continue;
        thruOn = Math.max(thruOn, hOn.height(px, pz) - so.box.max.y);
      }
    if (floatOn > Math.max(0.05, floatOff + 0.05)) grounded.push(`#${so.id} ${so.material}/${so.tag ?? ''}: floats ${floatOn.toFixed(2)} m over the edited ground (was ${floatOff.toFixed(2)})`);
    if (thruOn > Math.max(0.05, thruOff + 0.05)) grounded.push(`#${so.id} ${so.material}/${so.tag ?? ''}: the edited ground ${thruOn.toFixed(2)} m through its top (was ${thruOff.toFixed(2)})`);
  }
  return { cells, decor: diff(dk(off), dk(on)), solids: diff(sk(off), sk(on)), zones: diff(zk(off), zk(on)), grounded };
}

/** THE FORTRESS GROUND's REMOVALS, from EACH PATH's OWN build record (Sol's round 2 on #426: the composed preview has its own
 *  record and its own solid ids): every solid it removed — those standing on its edited cells (`clearEditedCells`,
 *  `info.fortressGround.removed`) and those in the shell's openings (`info.fortressGround.openings`). The comparison exempts
 *  ONLY these deletions off the edited cells; any other solid missing there fails (the positive / negative test below). */
type Built = { level: Level; removed: Set<number> };
const recorded = (info: ReturnType<typeof RELIEF_OF.get> | undefined): Set<number> =>
  new Set([...(info?.fortressGround?.removed ?? []), ...(info?.fortressGround?.openings ?? [])].map((o) => o.id));
const PATHS = [
  ['buildJourney', (s: number): Built => { const level = buildJourney(s); return { level, removed: recorded(RELIEF_OF.get(level)) }; }],
  ['composeLeg4', (s: number): Built => { const c = composeLeg4(s); return { level: c.level, removed: recorded(c.preview?.info) }; }],
] as const;

describe('the fortress ground changes no vertex outside its DECLARED footprint (Sol: an overrun the derived mask cannot see)', () => {
  // (inside it, by intent: the east gate mouth's BLEND RING grades the old ground back from the flat — e.g. (44, 700) stands
  // 0.21–0.26 m under main's there; Sol's round 2 on #426 accepted it as the declared ring's grading: without the ring the
  // approach's edge was a 46–51° bank)
  for (const seed of SEEDS)
    for (const [path, build] of PATHS)
      it(`${path}, seed ${seed}`, () => {
        const on = withEdits(true, () => build(seed).level);
        // (every other late edit on, the fortress ground's alone off)
        const off = withEdits(true, () => {
          FORTRESS_GROUND_ON.on = false;
          return build(seed).level;
        });
        const t = on.terrain;
        const fp = fortressFootprint();
        const outside: string[] = [];
        let n = 0;
        for (let i = 0; i < t.heights.length; i++) {
          if (Math.abs(t.heights[i] - off.terrain.heights[i]) <= 1e-9) continue;
          n++;
          const x = t.originX + (i % t.cols) * t.cellSize;
          const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
          if (!fp.some((r) => x >= r.x0 - 1e-6 && x <= r.x1 + 1e-6 && z >= r.z0 - 1e-6 && z <= r.z1 + 1e-6)) outside.push(`(${x}, ${z}) ${off.terrain.heights[i].toFixed(3)} → ${t.heights[i].toFixed(3)}`);
        }
        console.log(`FOOTPRINT ${path} seed ${seed}: ${n} vertices changed; outside the declared footprint: ${outside.length}${outside.length ? ': ' + outside.slice(0, 8).join(' | ') : ''}`);
        expect(n, 'the fortress ground ran').toBeGreaterThan(0);
        expect(outside, 'a vertex changed outside the declared footprint').toEqual([]);
      }, 2_400_000);
});

describe("the removal exemption is exactly the recorded set: a solid deleted in G0's opening FAILS unless its id is recorded", () => {
  it('buildJourney, seed 1', () => {
    const off = withEdits(false, () => buildJourney(1));
    const on = withEdits(true, () => PATHS[0][1](1));
    // (a solid standing in G0's mouth, x 22 … 30, z 674 … 688 — off every edited cell: the ground there is main's)
    const pick = on.level.solids.find((so) => so.box.max.x >= 22 && so.box.min.x <= 30 && so.box.max.z >= 674 && so.box.min.z <= 688 && off.solids.some((q) => q.id === so.id));
    expect(pick, "a solid in G0's mouth").toBeDefined();
    const mutated = { ...on.level, solids: on.level.solids.filter((so) => so !== pick) };
    // (a copy of the level keeps the original's structure records — the late structures' own solids are theirs, not the
    // edit's: `JOURNEY_PARTS` is keyed by the level object)
    const parts = JOURNEY_PARTS.get(on.level);
    if (parts) JOURNEY_PARTS.set(mutated, parts);
    const unlisted = outsideDiff(off, mutated, on.removed);
    expect(unlisted.solids.some((l) => l.includes(`#${pick!.id}`)), `#${pick!.id} deleted, not in the record: caught`).toBe(true);
    const listed = outsideDiff(off, mutated, new Set([...on.removed, pick!.id]));
    expect(listed.solids, `#${pick!.id} deleted and recorded: exempt`).toEqual([]);
    console.log(`EXEMPTION seed 1: recorded ${on.removed.size} (${[...on.removed].map((i) => '#' + i).join(' ')}); #${pick!.id} ${pick!.tag ?? pick!.material} deleted in G0's mouth: unlisted → caught, listed → exempt`);
  }, 2_400_000);
});

describe("the late woods' trunk columns are compared by geometry, only their ids exempt (Sol's review of #482)", () => {
  it.each(LATE_WOODS)('buildJourney, seed 1, %s: a wood trunk deleted, or its top raised 4 m, is caught', (tag) => {
    const off = withEdits(false, () => buildJourney(1));
    const on = withEdits(true, () => PATHS[0][1](1));
    const woodKeys = new Set(on.level.decor.filter((d) => d.tag === tag).map((d) => `${d.pos.x.toFixed(3)},${d.pos.z.toFixed(3)}`));
    const trunk = on.level.solids.find((so) => so.tag === 'trunk' && woodKeys.has(`${((so.box.min.x + so.box.max.x) / 2).toFixed(3)},${((so.box.min.z + so.box.max.z) / 2).toFixed(3)}`));
    expect(trunk, 'a wood trunk').toBeDefined();
    const parts = JOURNEY_PARTS.get(on.level);
    const keep = (lv: Level) => (parts && JOURNEY_PARTS.set(lv, parts), lv);
    expect(outsideDiff(off, keep({ ...on.level }), on.removed).solids, 'unchanged: no difference').toEqual([]);
    const deleted = keep({ ...on.level, solids: on.level.solids.filter((so) => so !== trunk) });
    expect(outsideDiff(off, deleted, on.removed).solids.length, `wood trunk #${trunk!.id} deleted: caught`).toBeGreaterThan(0);
    for (const tag of ['bridge-slice', 'bridge-sill', 'bridge-rail']) {
      const piece = on.level.solids.find((so) => so.tag === tag && so.leg === 3)!;
      expect(piece, `a ${tag}`).toBeDefined();
      expect(outsideDiff(off, keep({ ...on.level, solids: on.level.solids.filter((so) => so !== piece) }), on.removed).solids.length, `${tag} #${piece.id} deleted: caught`).toBeGreaterThan(0);
    }
    const raised = keep({ ...on.level, solids: on.level.solids.map((so) => (so === trunk ? { ...so, box: { min: { ...so.box.min }, max: { ...so.box.max, y: so.box.max.y + 4 } } } : so)) });
    expect(outsideDiff(off, raised, on.removed).solids.length, `wood trunk #${trunk!.id} raised 4 m: caught`).toBeGreaterThan(0);
  }, 2_400_000);
});

const FAR_BANK_ZONE = (z: Level['zones'][number]) => z.tag === 'far-bank';
function firstFarBank(lv: Level): number {
  return Math.min(...lv.zones.filter(FAR_BANK_ZONE).map((z) => z.id));
}
/** what is wrong with the far bank's zone ids: one used twice in the level, or not one after the other in the order they were built */
function farBankIdFaults(lv: Level): string[] {
  const uses = new Map<number, number>();
  for (const z of lv.zones) uses.set(z.id, (uses.get(z.id) ?? 0) + 1);
  const ids = lv.zones.filter(FAR_BANK_ZONE).map((z) => z.id);
  return ids.flatMap((id, i) => [...(uses.get(id)! > 1 ? [`zone id ${id} is used ${uses.get(id)} times`] : []), ...(i && id !== ids[i - 1] + 1 ? [`zone id ${id} follows ${ids[i - 1]}`] : [])]);
}

describe("the far bank's slow-ground zones are compared by everything but where their ids start", () => {
  it('buildJourney, seed 1: a zone deleted, its top raised 4 m, no longer dense, or its id used twice, taken or out of order, is caught', () => {
    const off = withEdits(false, () => buildJourney(1));
    const on = withEdits(true, () => PATHS[0][1](1));
    // (it must touch no edited ground: the comparison leaves out thickets that do, and the rows below would then catch nothing)
    const zone = on.level.zones.find((z) => z.tag === 'far-bank' && z.box.min.z > 315 && z.box.max.z < 355);
    expect(zone, 'a far-bank zone').toBeDefined();
    const parts = JOURNEY_PARTS.get(on.level);
    const having = (zones: Level['zones']) => {
      const lv = { ...on.level, zones };
      if (parts) JOURNEY_PARTS.set(lv, parts);
      return outsideDiff(off, lv, on.removed).zones.length;
    };
    const change = (f: (z: Level['zones'][number]) => Level['zones'][number]) => having(on.level.zones.map((z) => (z === zone ? f(z) : z)));
    expect(having([...on.level.zones]), 'unchanged: no difference').toBe(0);
    expect(having(on.level.zones.filter((z) => z !== zone)), `#${zone!.id} deleted: caught`).toBeGreaterThan(0);
    expect(change((z) => ({ ...z, box: { min: { ...z.box.min }, max: { ...z.box.max, y: z.box.max.y + 4 } } })), `#${zone!.id} raised: caught`).toBeGreaterThan(0);
    expect(change((z) => ({ ...z, dense: false })), `#${zone!.id} no longer dense: caught`).toBeGreaterThan(0);
    // the ids
    expect(farBankIdFaults(off), 'without the edits').toEqual([]);
    expect(farBankIdFaults(on.level), 'with them').toEqual([]);
    const withId = (id: number) => farBankIdFaults({ ...on.level, zones: on.level.zones.map((z) => (z === zone ? { ...z, id } : z)) });
    const older = on.level.zones.find((z) => !FAR_BANK_ZONE(z))!;
    expect(withId(zone!.id + 1).join(), "its neighbour's id: caught").toContain('used 2 times');
    expect(withId(older.id).join(), "an older zone's id: caught").toContain('used 2 times');
    expect(withId(Math.max(...on.level.zones.map((z) => z.id)) + 5).length, 'out of order: caught').toBeGreaterThan(0);
  }, 600_000);
});

describe("the coping on the Ronin's gatehouse is compared by its shape, only its ids exempt", () => {
  it('buildJourney, seed 1: a stone deleted, moved 10 cm, made 10 cm lower or no longer slide-off is caught', () => {
    const off = withEdits(false, () => buildJourney(1));
    const on = withEdits(true, () => PATHS[0][1](1));
    const stones = on.level.solids.filter((so) => so.tag === RONIN_ROOF.tag);
    expect(stones.length).toBe(2);
    expect(off.solids.filter((so) => so.tag === RONIN_ROOF.tag).length).toBe(2);
    const parts = JOURNEY_PARTS.get(on.level);
    const with_ = (solids: Level['solids']) => { const lv = { ...on.level, solids }; if (parts) JOURNEY_PARTS.set(lv, parts); return outsideDiff(off, lv, on.removed).solids; };
    expect(with_(on.level.solids), 'unchanged: no difference').toEqual([]);
    for (const stone of stones) {
      const change = (f: (so: Level['solids'][number]) => void) => on.level.solids.map((so) => { if (so !== stone) return so; const c = structuredClone(so); f(c); return c; });
      expect(with_(on.level.solids.filter((so) => so !== stone)).length, `#${stone.id} deleted`).toBe(1);
      expect(with_(change((so) => { so.box.min.x += 0.1; so.box.max.x += 0.1; })).length, `#${stone.id} moved`).toBe(2);
      expect(with_(change((so) => { so.box.max.y -= 0.1; })).length, `#${stone.id} lower`).toBe(2);
      expect(with_(change((so) => { delete so.slideTop; })).length, `#${stone.id} without its flag`).toBe(2);
    }
  }, 2_400_000);
});

describe("the fork's and the gate tops' pieces are compared by everything but their ids (World Terrain, on #653)", () => {
  it('buildJourney, seed 1: a piece of each kind deleted, moved 10 cm or made 10 cm lower is caught, and an older gate post with another id', () => {
    const off = withEdits(false, () => buildJourney(1));
    const on = withEdits(true, () => PATHS[0][1](1));
    // the record is there, both parts, with the edits and without them, and holds the same pieces
    const kinds = (lv: Level) => lv.solids.filter((so) => inFork(forkIds(lv), so)).map((so) => so.tag ?? so.material);
    for (const lv of [off, on.level]) expect(forkIds(lv).length, 'both parts are in the record').toBe(FORK_PARTS.length);
    const count = (k: string) => kinds(on.level).filter((q) => q === k).length;
    // (the fork: a gate's two posts, 20 stones, the bridge and its two rails; the gate tops: three gates' six posts, 18 pieces to each of eight beams, three crates)
    expect(Object.fromEntries(['torii-post', 'stepping-stone', 'bridge', 'fork-rail', 'torii-top', 'crate'].map((k) => [k, count(k)]))).toEqual({ 'torii-post': 8, 'stepping-stone': 20, bridge: 1, 'fork-rail': 2, 'torii-top': 144, crate: 3 });
    expect(kinds(on.level)).toEqual(kinds(off));
    expect([...new Set(kinds(on.level))].sort()).toEqual(['bridge', 'crate', 'fork-rail', 'stepping-stone', 'torii-post', 'torii-top']);
    const parts = JOURNEY_PARTS.get(on.level);
    const with_ = (solids: Level['solids']) => { const lv = { ...on.level, solids }; if (parts) JOURNEY_PARTS.set(lv, parts); return outsideDiff(off, lv, on.removed).solids; };
    expect(with_(on.level.solids), 'unchanged: no difference').toEqual([]);
    for (const kind of new Set(kinds(on.level))) {
      // (the fork's single footbridge and the 3 crates stand on forkBank's edited cells, so outsideDiff skips them)
      if (kind === 'bridge' || kind === 'crate') continue;
      // (pick a piece outside forkBank's edited cells so the outside-edited-cells diff catches deleting/moving it)
      const piece = on.level.solids.find((so) => inFork(forkIds(on.level), so) && (so.tag ?? so.material) === kind && !(kind === 'torii-post' && so.box.max.z < 300))!;
      const change = (f: (so: Level['solids'][number]) => void) => on.level.solids.map((so) => { if (so !== piece) return so; const c = structuredClone(so); f(c); return c; });
      expect(with_(on.level.solids.filter((so) => so !== piece)).length, `${kind} #${piece.id} deleted`).toBe(1);
      expect(with_(change((so) => { so.box.min.x += 0.1; so.box.max.x += 0.1; })).length, `${kind} #${piece.id} moved`).toBe(2);
      expect(with_(change((so) => { so.box.max.y -= 0.1; })).length, `${kind} #${piece.id} lower`).toBe(2);
    }
    const old = on.level.solids.find((so) => so.leg === 3 && so.tag === 'torii-post' && !inFork(forkIds(on.level), so))!;
    const free = Math.max(...on.level.solids.map((so) => so.id)) + 7;
    expect(with_(on.level.solids.map((so) => (so === old ? { ...so, id: free } : so))).length, `the older gate post #${old.id} with another id`).toBe(2);
  }, 2_400_000);
});

describe('the late ground edits change nothing outside their own cells', () => {
  for (const seed of SEEDS)
    for (const [path, build] of PATHS)
      it(`${path}, seed ${seed}`, () => {
        const off = withEdits(false, () => build(seed).level);
        const onB = withEdits(true, () => build(seed));
        const on = onB.level;
        const d = outsideDiff(off, on, onB.removed);
        console.log(`LATE EDITS ${path} seed ${seed}: ${d.cells} cells edited; the fortress's recorded removals ${onB.removed.size}; outside them: decor ${d.decor.length}, solids ${d.solids.length}, zones ${d.zones.length}; solids on the edited cells not grounded: ${d.grounded.length}${[...d.decor, ...d.solids, ...d.zones, ...d.grounded].length ? '\n  ' + [...d.grounded, ...d.decor, ...d.solids, ...d.zones].slice(0, 12).join('\n  ') : ''}`);
        expect(d.cells, 'the edits ran').toBeGreaterThan(0);
        expect(d.decor, 'decor outside the edited cells').toEqual([]);
        expect(d.solids, 'solids outside the edited cells').toEqual([]);
        expect(d.zones, 'zones outside the edited cells').toEqual([]);
        expect([...farBankIdFaults(off), ...farBankIdFaults(on)], "the far bank's zone ids").toEqual([]);
        expect(d.grounded, 'a solid on the edited cells not grounded on them').toEqual([]);
      }, 2_400_000);
});

describe("the campfire's ring by itself (campfireGround.ts): no wood stands there in either build, every other switch as it is", () => {
  for (const seed of SEEDS)
    for (const [path, build] of PATHS)
      it(`${path}, seed ${seed}: nothing outside its own cells changes`, () => {
        const was = [CAMP_WOODS_ON.on, CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on];
        try {
          [CAMP_WOODS_ON.on, CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = [false, false, false];
          const off = build(seed);
          CAMPFIRE_GROUND_ON.on = true;
          const on = build(seed), d = outsideDiff(off.level, on.level);
          console.log(`CAMPFIRE RING ${path} seed ${seed}: ${d.cells} vertices | decor ${d.decor.length}, solids ${d.solids.length}, zones ${d.zones.length}, grounded ${d.grounded.length} ${[...d.decor, ...d.solids, ...d.zones, ...d.grounded].slice(0, 6).join(' ; ')}`);
          expect(d.cells, 'the ring was levelled').toBeGreaterThan(0);
          expect([d.decor, d.solids, d.zones, d.grounded]).toEqual([[], [], [], []]);
        } finally {
          [CAMP_WOODS_ON.on, CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = was;
        }
      }, 2_400_000);
});
