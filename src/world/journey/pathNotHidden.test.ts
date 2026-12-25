// A PATH DRAWN CLEAR HIDES NOBODY (Captain 54532d10): on no path of the finished journey is he hidden across its full width; and what cures
// it (pathClear.ts) changes hiding ground only, where two ways ran through it: the thousand gates' first metres and the brook's bridge.
//
// "Across its full width": five bodies side by side, the outer two standing whole on the path with a shoulder at its edge, ALL hidden, by the
// game's own rule (`concealment`) and SNEAKING, so tall grass counts too. Hidden at one edge only is no fault.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, CROUCH_HEIGHT, type Level, type LevelPath, type Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { denseDepth } from '../../mechanics/shared/growth';
import { concealment } from '../../mechanics/shared/perception';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { boxOffWay, discsAlong, PATH_CLEAR, PATH_CLEAR_ON } from './pathClear';

const T = 1_800_000;
const R = BODY_SIZE.player.radius;
const STEP = 0.25;
/** m: ground this far under the path's own line is no part of the way (the gorge, between its two rims) */
const FALL = 3;
type XZ = { x: number; z: number };
interface World { level: Level; physics: PhysicsWorld }
interface Station extends XZ { /** hidden, lane by lane, his left to his right; null: no way there */ lanes: (boolean | null)[] }

const world = (level: Level): World => ({ level, physics: new PhysicsWorld(level) });
function hiddenAt({ level, physics }: World, x: number, z: number, lineY: number): boolean | null {
  const y = physics.groundHeight(x, z, lineY + 1.5).y;
  if (lineY - y > FALL) return null;
  return concealment(physics, box3(x - R, y, z - R, x + R, y + CROUCH_HEIGHT, z + R), true, denseDepth({ level, physics }, { x, y, z })) !== null;
}
function stations(w: World, p: LevelPath): Station[] {
  const out: Station[] = [];
  const side = Math.max(0, p.width / 2 - R);
  for (let i = 1; i < p.points.length; i++) {
    const a = p.points[i - 1], b = p.points[i];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-6) continue;
    const [ex, ez] = [(b.x - a.x) / L, (b.z - a.z) / L];
    const n = Math.ceil(L / STEP);
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = k / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
      out.push({ x, z, lanes: [1, 0.5, 0, -0.5, -1].map((o) => hiddenAt(w, x + ez * side * o, z - ex * side * o, y)) });
    }
  }
  return out;
}
const covered = (s: Station): boolean => s.lanes[2] === true && s.lanes.every((h) => h !== false);
/** every stretch of every path on which he is hidden from edge to edge */
function hiddenAcross(w: World): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  for (const p of w.level.paths ?? []) {
    let from: Station | null = null, last: Station | null = null;
    const end = () => {
      if (from && last) out.push({ id: p.id, text: `${p.id}: hidden across its ${p.width} m from (${from.x.toFixed(1)}, ${from.z.toFixed(1)}) to (${last.x.toFixed(1)}, ${last.z.toFixed(1)})` });
      from = last = null;
    };
    for (const s of stations(w, p)) {
      if (!covered(s)) { end(); continue; }
      from ??= s;
      last = s;
    }
    end();
  }
  return out;
}

/** a zone by all it carries but its number (a wood of more boxes moves the numbers of the zones laid after it) */
const keyOf = (z: Zone): string => JSON.stringify({ ...z, id: 0 });
function onlyIn(a: readonly Zone[], b: readonly Zone[]): Zone[] {
  const n = new Map<string, number>();
  for (const z of b) n.set(keyOf(z), (n.get(keyOf(z)) ?? 0) + 1);
  return a.filter((z) => { const k = keyOf(z), c = n.get(k) ?? 0; if (c) n.set(k, c - 1); return !c; });
}
const discsOf = (l: Level) => (l.hunts ?? []).flatMap((h) => (h.clearings ?? []).map((c) => ({ hunt: h.id, x: c.pos.x, z: c.pos.z, r: c.radius })));
const toBox = (p: XZ, b: Zone['box']) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));

describe('the tools (pathClear.ts)', () => {
  it('a box the way does not reach comes back as it is; one it crosses gives the way free and keeps the rest', () => {
    const b = { x0: 0, z0: 0, x1: 30, z1: 20 };
    expect(boxOffWay(b, [[-10, 40], [40, 40]], 3)).toEqual([b]);
    expect(boxOffWay(b, [[-10, 40], [40, 40]], 3)[0]).toBe(b);
    const line = [[10, -5], [18, 25]] as const, cut = boxOffWay(b, line, 3);
    expect(cut.length).toBeGreaterThan(1);
    expect(cut.length).toBeLessThanOrEqual(PATH_CLEAR.pieces);
    const inAny = (x: number, z: number, m = 0) => cut.some((q) => x > q.x0 - m && x < q.x1 + m && z > q.z0 - m && z < q.z1 + m);
    for (let t = 0; t <= 1; t += 0.01) for (const o of [-1.5, 0, 1.5]) expect(inAny(10 + 8 * t + o, -5 + 30 * t, R), `on the way, t ${t.toFixed(2)}, ${o}`).toBe(false);
    for (const [x, z] of [[3, 10], [27, 10], [5, 17], [25, 3]]) expect(inAny(x, z), `(${x}, ${z}), far from the way`).toBe(true);
    for (const q of cut) expect(q.x0 >= b.x0 && q.x1 <= b.x1 && q.z0 >= b.z0 && q.z1 <= b.z1).toBe(true);
  });
  it('the discs along a way cover it from edge to edge and from end to end', () => {
    const discs = discsAlong([[1, 617], [0.5, 624], [0, 631]], 3);
    for (let z = 617; z <= 631; z += 0.1) for (const o of [-1.5, 0, 1.5]) { const x = 1 - (z - 617) / 14 + o; expect(discs.some(([a, b, r]) => Math.hypot(a - x, b - z) <= r), `(${x.toFixed(2)}, ${z.toFixed(1)})`).toBe(true); }
  });
});

describe('no path hides him, seed 1', () => {
  let was: World, now: World;
  beforeAll(() => {
    PATH_CLEAR_ON.on = false;
    try { was = world(buildJourney(1)); } finally { PATH_CLEAR_ON.on = true; }
    now = world(buildJourney(1));
  }, T);

  it('on NO path of the map is he hidden across its full width; before the cure he was, on the gates and on the bridge', () => {
    const before = hiddenAcross(was), after = hiddenAcross(now);
    console.log(`PATHS THAT HIDE, before:\n  ${before.map((q) => q.text).join('\n  ') || 'none'}\nafter:\n  ${after.map((q) => q.text).join('\n  ') || 'none'}`);
    // (the check itself sees the faults it was written for)
    expect([...new Set(before.map((q) => q.id))]).toEqual(expect.arrayContaining(['thousand-gates', 'thousand-gates-paving', 'brook-bridge']));
    expect(after.map((q) => q.text)).toEqual([]);
  }, T);

  it('at the two places he is hidden in no lane at all, not at the edges either', () => {
    const bad: string[] = [];
    let seen = 0;
    for (const p of now.level.paths ?? []) {
      const [z0, z1] = /^thousand-gates/.test(p.id) ? [259, 272] : p.id === 'brook-bridge' && p.leg === 4 ? [616, 632] : [1, 0];
      if (z0 < z1) for (const s of stations(now, p)) if (s.z > z0 && s.z < z1) { seen++; if (s.lanes.includes(true)) bad.push(`${p.id} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}): ${s.lanes.map((h) => (h ? 'hidden' : 'seen')).join(' ')}`); }
    }
    expect(seen).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  }, T);

  it('only hiding ground changed: thickets of the Empress\'s wood and clearings of the forest\'s hunt; nothing deeper anywhere. THE GROUPS NEAR IT', () => {
    const gone = onlyIn(was.level.zones, now.level.zones), come = onlyIn(now.level.zones, was.level.zones);
    // every other field of the level, plants, solids, paths and enemies among them, to the last digit
    expect(inShort(levelDiff(was.level, { ...now.level, zones: was.level.zones, hunts: was.level.hunts }))).toEqual([]);
    expect(gone.length).toBeGreaterThan(0);
    expect([...gone, ...come].filter((z) => z.kind !== 'thicket' || z.dense !== true || z.tag !== 'empress woods').map((z) => `${z.kind} ${z.tag}`)).toEqual([]);
    // the hunts: the forest's has more clearings after those it had, all else is the same
    const added = discsOf(now.level).filter((d) => !discsOf(was.level).some((q) => q.hunt === d.hunt && q.x === d.x && q.z === d.z && q.r === d.r));
    expect(added.length).toBeGreaterThan(0);
    expect(now.level.hunts!.map((h, i) => ({ ...h, clearings: h.clearings?.slice(0, was.level.hunts![i].clearings?.length ?? 0) }))).toEqual(was.level.hunts);
    expect([...new Set(added.map((d) => d.hunt))]).toEqual([1]);

    // the ground that changed: metre by metre over the changed boxes and discs (a disc is felt 4 m past its rim)
    const open: XZ[] = [], shallower: XZ[] = [], deeper: string[] = [];
    const cells = new Map<string, XZ>();
    const over = (x0: number, z0: number, x1: number, z1: number) => { for (let x = Math.floor(x0); x < x1; x++) for (let z = Math.floor(z0); z < z1; z++) cells.set(`${x},${z}`, { x: x + 0.5, z: z + 0.5 }); };
    for (const { box: b } of [...gone, ...come]) over(b.min.x, b.min.z, b.max.x, b.max.z);
    for (const d of added) over(d.x - d.r - 4, d.z - d.r - 4, d.x + d.r + 4, d.z + d.r + 4);
    for (const c of cells.values()) {
      const y = now.physics.terrainHeight(c.x, c.z) + 0.02;
      const [a, b] = [denseDepth(was, { ...c, y }), denseDepth(now, { ...c, y })];
      if (b > a + 1e-6) deeper.push(`(${c.x}, ${c.z}) ${a.toFixed(2)} → ${b.toFixed(2)}`);
      else if (a > 0 && b <= 0) open.push(c);
      else if (b < a - 1e-6) shallower.push(c);
    }
    expect(deeper).toEqual([]);
    expect(open.length).toBeGreaterThan(0);

    // for the Captain and the Mechanics Lead
    const near = (p: XZ, list: readonly XZ[]) => Math.min(Infinity, ...list.map((c) => Math.hypot(c.x - p.x, c.z - p.z)));
    const groups = new Map<number, { who: string[]; edge: number; ground: number; stands: string[] }>();
    for (const e of now.level.spawns.enemies) {
      const edge = Math.min(...[...gone, ...come].map((z) => toBox(e.pos, z.box)), ...added.map((d) => Math.max(0, Math.hypot(d.x - e.pos.x, d.z - e.pos.z) - d.r)));
      if (edge > 30) continue;
      const g = groups.get(e.groupId) ?? { who: [], edge: Infinity, ground: Infinity, stands: [] };
      const [a, b] = [denseDepth(was, e.pos), denseDepth(now, e.pos)];
      g.who.push(`#${e.id} ${e.class ?? e.kind} (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)})`);
      if (Math.abs(a - b) > 1e-6) g.stands.push(`#${e.id} stood ${a.toFixed(2)} m deep, now ${b.toFixed(2)}`);
      g.edge = Math.min(g.edge, edge);
      g.ground = Math.min(g.ground, near(e.pos, open), near(e.pos, shallower));
      groups.set(e.groupId, g);
    }
    console.log(
      `HIDING GROUND CHANGED: thickets ${gone.length} → ${come.length} (leg 2 has ${now.level.zones.filter((z) => z.leg === 2).length} zones, was ${was.level.zones.filter((z) => z.leg === 2).length}); clearings +${added.length}; ` +
        `opened ${open.length} m², shallower ${shallower.length} m²\n` +
        `  zones taken: ${gone.map((z) => `x ${z.box.min.x}..${z.box.max.x} z ${z.box.min.z}..${z.box.max.z}`).join(' | ')}\n` +
        `  zones laid:  ${come.map((z) => `x ${z.box.min.x}..${z.box.max.x} z ${z.box.min.z}..${z.box.max.z}`).join(' | ')}\n` +
        `ENEMY GROUPS WITHIN 30 m of a changed zone or clearing (and m to the nearest ground that truly changed):\n` +
        ([...groups].sort((a, b) => a[0] - b[0]).map(([id, g]) => `  group ${id}: ${g.who.join(', ')}; zone ${g.edge.toFixed(1)} m, ground ${g.ground.toFixed(1)} m${g.stands.length ? `; ${g.stands.join(', ')}` : ''}`).join('\n') || '  none'),
    );
  }, T);
});
