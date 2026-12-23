// THE GATES' WOOD (leg 3's late structure, `journeyGatesWood`): Sol's findings on #482 and the Mechanics Lead's play-side rules,
// a row each. The limits are written out here, not read from `LEG3.wood`, so the file runs on 097d81ea and fails there for the
// reason each row names. Seeds 1–3 and 7 (Sol's repros are on 1, 3 and 7); 1–12 in the long form. Each seed is built with the
// wood off and on. WHICH PIECES ARE THE WOOD is the build's own record, never worked out from the two lists being compared (Sol on
// #499): `applyLeg` keeps the id range it gave each structure's solids and decor. Other jobs (the stream bridge's deck, the
// palace, the forest) build after it: their pieces must be the same but for their ids, all moved up by exactly the wood's count.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { phaseKit } from '../../mechanics/player/jumpkit';
import { inp } from '../../mechanics/player/testkit';
import { driveRoute } from '../../poc/world/routeDriver';
import { CLOSURE_OPTS, reachClosure } from '../ascent/closure';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { reachFrom, searched } from '../ascent/reachPins.testkit';
import { lateOwn } from './latePieces.testkit';
import { GATES_WOOD_ON, LEG3_GORGE } from './leg3';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3, 7];
const T = 1_800_000;
const LINE = { trunk: 5, under: 3.4 };
const SLOPE = 35;
type P2 = { x: number; z: number };
type Solid = Level['solids'][number];
type Box = Solid['box'];
const segD = (x: number, z: number, pts: readonly P2[]) => {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
  }
  return d;
};
const gap = (a: Box, b: Box) => Math.max(a.min.x - b.max.x, b.min.x - a.max.x, a.min.z - b.max.z, b.min.z - a.max.z);
const ax = (b: Box, x: number, z: number) => Math.max(b.min.x - x, x - b.max.x, b.min.z - z, z - b.max.z);
const mid = (s: Solid): P2 => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
const at = (p: P2) => `(${p.x.toFixed(3)}, ${p.z.toFixed(3)})`;

/** the closure's reached surfaces round fort `id` (Phase off, the reach table's domain, starts and shut doors), each by its 1 m
 *  cell, its height and the solid stood on: a trunk over a cell's centre moves the closure's sample 0.35 m aside in that cell */
function reachedCells(L: Level, id: number, nameOf = (s: Solid) => `${s.id}`): Set<string> {
  const f = L.forts.find((q) => q.id === id)!;
  const dom = { x0: f.bounds.min.x - 60, z0: f.bounds.min.z - 60, x1: f.bounds.max.x + 60, z1: f.bounds.max.z + 60 };
  const cl = reachFrom(L, dom, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
  return new Set(cl.nodes.filter((_, i) => cl.reached[i]).map((n) => `${Math.floor(n.x)},${Math.floor(n.z)},${n.y.toFixed(2)},${n.solid ? nameOf(n.solid as Solid) : -1}`));
}

/** THE REAL PLAYER at a trunk: from 5 m back he sprints along `yaw` through it, jumps 2.2 m before it and spends the rest of the
 *  kit at the ticks given (after take-off). What he stood on (solids), and whether anything held him at the trunk. */
const ATTACHED = new Set(['wallRun', 'wallSlide', 'ledgeHang', 'mantle', 'climb']);
type Kit = { name: string; dj?: number; dash?: number; phase?: number[] };
const KITS: Kit[] = [{ name: 'jump' }, { name: 'double jump', dj: 14 }, { name: 'double jump + dash', dj: 24, dash: 34 }, { name: 'double jump + dash + two Phase steps', dj: 24, dash: 34, phase: [12, 44] }];
function tryTrunk(L: Level, trunk: Solid, yaw: number, kit: Kit) {
  const t = mid(trunk);
  const sim = new Sim(L);
  const from = { x: t.x - Math.sin(yaw) * 5, z: t.z - Math.cos(yaw) * 5 };
  const p = createPlayer({ spawn: { ...from, y: sim.physics.groundHeight(from.x, from.z).y }, yaw, combat: phaseKit() });
  sim.add(p);
  for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
  const stood = new Set<Solid>();
  let held = '';
  let near = Infinity;
  let jt = -1;
  for (let i = 0; i < 180; i++) {
    const d = Math.hypot(p.pos.x - t.x, p.pos.z - t.z);
    near = Math.min(near, d);
    const pressed: Action[] = [];
    if (jt < 0 && p.motor.grounded && d <= 2.2) { pressed.push('jump'); jt = i; }
    else if (jt >= 0) {
      if (i - jt === kit.dj) pressed.push('jump');
      if (i - jt === kit.dash) pressed.push('dodge');
      if (kit.phase?.includes(i - jt)) pressed.push('ability3');
    }
    const down: Action[] = ['forward', 'sprint', ...pressed.filter((a) => a !== 'ability3')];
    if (!p.motor.grounded && p.vel.y > 0 && !down.includes('jump')) down.push('jump');
    sim.step(inp({ yaw, down, pressed }), FIXED_DT);
    if (p.body.groundSolid && p.motor.grounded) stood.add(p.body.groundSolid);
    const off = Math.hypot(Math.max(trunk.box.min.x - p.pos.x, 0, p.pos.x - trunk.box.max.x), Math.max(trunk.box.min.z - p.pos.z, 0, p.pos.z - trunk.box.max.z));
    if (ATTACHED.has(p.motor.mode) && off < 0.45 && p.pos.y < trunk.box.max.y + 0.2) held = p.motor.mode;
  }
  return { stood, held, jumped: jt >= 0, near };
}

/** `on` is `off` and nothing but the items the build numbered [from, to) added: every id used once, that range full but for the
 *  `taken` a later part has cleared away, and every other item equal in every field, in its order, its id the same before the range
 *  and moved up by its length after it. Throws. */
function onlyAdds<I extends { id: number }>(what: string, off: readonly I[], on: readonly I[], [from, to]: readonly [number, number], taken = 0): void {
  for (const [name, list] of [['with', on], ['without', off]] as const) {
    const count = new Map<number, number>();
    for (const q of list) count.set(q.id, (count.get(q.id) ?? 0) + 1);
    expect([...count].filter(([, n]) => n > 1), `${what} ids used twice, ${name} the wood`).toEqual([]);
  }
  expect(on.filter((q) => q.id >= from && q.id < to).length, `${what}s numbered as the wood's`).toBe(to - from - taken);
  const kept = on.filter((q) => q.id < from || q.id >= to).map((q) => ({ ...q, id: q.id < from ? q.id : q.id - (to - from) }));
  expect(kept.length, `${what}s besides the wood's`).toBe(off.length);
  // (one by one: a list this long prints badly; `toStrictEqual` tells NaN from Infinity and a missing field from an undefined one)
  for (let k = 0; k < off.length; k++) expect(kept[k], `${what} #${off[k].id}`).toStrictEqual({ ...off[k] });
}

function build(seed: number) {
  let off: Level;
  GATES_WOOD_ON.on = false;
  try {
    off = buildJourney(seed);
  } finally {
    GATES_WOOD_ON.on = true;
  }
  const on = buildJourney(seed);
  const parts = JOURNEY_PARTS.get(on)!;
  const layout = (id: string): P2[] => (parts.ctx.layout.paths.find((p) => p.id === id)?.points ?? []).map(([x, , z]) => ({ x, z }));
  // every line the gates follow: the torii's route, on along stream-bridge, and the drawn paving
  const lines = [[...layout('thousand-gates'), ...layout('stream-bridge').slice(1)], (on.paths ?? []).find((p) => p.id === 'thousand-gates-paving')!.points];
  const wood = parts.legs.flatMap((l) => l.late ?? []).map((a) => a.structures).filter((q) => q.checks.gatesWood);
  expect(wood.length, "the build's record of the wood").toBe(1);
  const ids = wood[0].applied!;
  const within = (q: { id: number }, [from, to]: readonly [number, number]) => q.id >= from && q.id < to;
  // a solid's name in both builds: its id without the wood; a trunk of the wood's has a name nothing else can have
  const nameOf = (q: Solid) => (within(q, ids.solids) ? `wood ${q.id}` : `${q.id < ids.solids[0] ? q.id : q.id - (ids.solids[1] - ids.solids[0])}`);
  // what a later part takes out of the wood (the fork in the thousand gates cuts its paths through a corner of it): each must lie in one of the later
  // parts' own clears; one that is gone without a clear is named in `lost`
  const late = parts.legs.flatMap((l) => l.late ?? []).map((a) => a.structures);
  const clears = late.slice(late.indexOf(wood[0]) + 1).flatMap((q) => q.clear).filter((c) => c.trees || c.undergrowth);
  const planted = lateOwn(on, (q) => !!q.checks.gatesWood).planted;
  const gone = <I extends { id: number }>(all: readonly I[], now: readonly { id: number }[]) => { const there = new Set(now.map((q) => q.id)); return all.filter((q) => !there.has(q.id)); };
  {
    const parts2 = late.slice(late.indexOf(wood[0]) + 1).map((q, i) => ({ name: q.paths[0]?.id ?? q.solids[0]?.tag ?? `part ${i}`, paths: q.paths, clear: q.clear.filter((c) => c.trees || c.undergrowth) }));
    const who = ({ x, z }: P2) => parts2.filter((q) => q.clear.some(({ box: c }) => x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z)).map((q) => q.name).join('+') || 'NOBODY';
    const path = ({ x, z }: P2) => parts2.flatMap((q) => q.paths).map((p) => [Math.min(...p.points.map((k) => Math.hypot(k.x - x, k.z - z))), p.id] as const).sort((m, n) => m[0] - n[0])[0];
    const say = (what: string, p: P2) => `${what} (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) by ${who(p)}, ${path(p)?.[0].toFixed(1)} m from ${path(p)?.[1]}`;
    console.log(`WOODTAKEN seed ${seed} trunks: ${gone(planted.solids, on.solids).map((q) => say('trunk', mid(q))).join(' | ') || 'none'}`);
    console.log(`WOODTAKEN seed ${seed} plants: ${gone(planted.decor, on.decor).map((d) => say(`${d.kind}/${d.tag}`, d.pos)).join(' | ') || 'none'}`);
  }
  const cleared = ({ x, z }: P2) => clears.some(({ box: c }) => x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z);
  const taken = { solids: gone(planted.solids, on.solids), decor: gone(planted.decor, on.decor) };
  const lost = [...taken.solids.filter((q) => !cleared(mid(q))).map((q) => `solid ${q.id}`), ...taken.decor.filter((d) => !cleared(d.pos)).map((d) => `decor item ${d.id}`)];
  return { off, on, parts, lines, ids, taken, lost, nameOf, trunks: on.solids.filter((q) => within(q, ids.solids)), plants: on.decor.filter((q) => within(q, ids.decor)) };
}

describe('the comparison itself (Sol on #499): each of these passed the first version', () => {
  type I = { id: number; x: number; tag?: string };
  const it0 = (id: number, x: number, tag?: string): I => ({ id, x, ...(tag ? { tag } : {}) });
  const off = [it0(1, 10), it0(2, 20), it0(20, 30)];
  const wood = (from: number, n: number) => Array.from({ length: n }, (_, k) => it0(from + k, 1000 + k, 'wood'));
  const run = (was: I[], now: I[], r: [number, number]) => () => onlyAdds('item', was, now, r);
  it('passes what only adds: pieces after the wood moved up by its count', () => {
    expect(run(off, [it0(1, 10), it0(2, 20), ...wood(3, 5), it0(25, 30)], [3, 8])).not.toThrow();
    expect(run(off, [...off, ...wood(21, 5)], [21, 26])).not.toThrow();
  });
  it('catches a neighbour renumbered onto one of the wood’s ids, and two that share an id', () => {
    expect(run(off, [it0(1, 10), it0(2, 20), it0(121, 30), ...wood(21, 101)], [21, 122])).toThrow(/used twice/);
    expect(run(off, [it0(1, 10), it0(2, 20), it0(2, 30), ...wood(21, 5)], [21, 26])).toThrow(/used twice/);
    expect(run(off, [it0(1, 10), it0(2, 20), it0(26, 30), ...wood(21, 5)], [21, 26])).toThrow();
  });
  it('catches a changed neighbour behind a piece of the wood equal to what it was; and NaN for Infinity', () => {
    expect(run([it0(1, 10), it0(2, 20)], [it0(1, 10), it0(2, 20), it0(3, 21)], [2, 3])).toThrow(/item #2/);
    expect(run([it0(1, NaN)], [it0(1, Infinity), ...wood(2, 1)], [2, 3])).toThrow(/item #1/);
    expect(run(off, [it0(1, 10), it0(20, 30), it0(2, 20), ...wood(21, 5)], [21, 26])).toThrow();
  });
});

for (const seed of SEEDS)
  describe(`the gates' wood, seed ${seed}`, () => {
    let b: ReturnType<typeof build>;
    beforeAll(() => void (b = build(seed)), T);
    const lineD = (p: P2) => Math.min(...b.lines.map((l) => segD(p.x, p.z, l)));

    it('a trunk of the wood never passes for a solid that had its number (Sol 3 on #499)', () => {
      const names = b.on.solids.map(b.nameOf);
      expect(new Set(names).size).toBe(names.length);
      const without = new Set(b.off.solids.map((s) => `${s.id}`));
      expect(b.trunks.filter((s) => without.has(b.nameOf(s)))).toEqual([]);
      expect(b.on.solids.filter((s) => !b.trunks.includes(s)).map(b.nameOf)).toEqual(b.off.solids.map((s) => `${s.id}`));
    });

    it('only adds: every solid and decor item of the journey without it stays, in its order, and each tree has its column', () => {
      console.log(`GATES WOOD seed ${seed}: later parts took ${b.taken.solids.length} trunks and ${b.taken.decor.length} plants of ${b.ids.decor[1] - b.ids.decor[0]}`);
      expect(b.lost, 'gone, and no later part clears that place').toEqual([]);
      onlyAdds('solid', b.off.solids, b.on.solids, b.ids.solids, b.taken.solids.length);
      onlyAdds('decor item', b.off.decor, b.on.decor, b.ids.decor, b.taken.decor.length);
      const trees = b.plants.filter((d) => d.tag === 'gates-wood');
      expect(trees.length).toBeGreaterThan(100);
      expect(b.trunks.map((s) => at(mid(s)))).toEqual(trees.map((d) => at(d.pos)));
    });

    it("no trunk within 5 m, no understorey within 3.4 m, of the gates' whole line, stream-bridge included (Sol 1)", () => {
      const trunks = b.trunks.filter((s) => lineD(mid(s)) < LINE.trunk).map((s) => `#${s.id} ${at(mid(s))} ${lineD(mid(s)).toFixed(3)} m`);
      const under = b.plants.filter((d) => d.tag !== 'gates-wood' && lineD(d.pos) < LINE.under).map((d) => `${d.kind}/${d.tag} ${at(d.pos)} ${lineD(d.pos).toFixed(3)} m`);
      expect({ trunks, under }).toEqual({ trunks: [], under: [] });
    });

    it('no trunk on ground over 35°, both axes of its cell combined (Sol 2)', () => {
      const t = b.on.terrain;
      const deg = ({ x, z }: P2) => {
        const c = Math.floor((x - t.originX) / t.cellSize);
        const r = Math.floor((z - t.originZ) / t.cellSize);
        const h = (i: number, j: number) => t.heights[(r + j) * t.cols + c + i];
        const gx = Math.max(Math.abs(h(1, 0) - h(0, 0)), Math.abs(h(1, 1) - h(0, 1))) / t.cellSize;
        const gz = Math.max(Math.abs(h(0, 1) - h(0, 0)), Math.abs(h(1, 1) - h(1, 0))) / t.cellSize;
        return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
      };
      expect(b.trunks.filter((s) => deg(mid(s)) > SLOPE).map((s) => `#${s.id} ${at(mid(s))} ${deg(mid(s)).toFixed(2)}°`)).toEqual([]);
    });

    it('no climb, over 1.4 m from every tall piece (no slot), ≥ 2 m from a gate post and from a containment line (the lead 1)', () => {
      expect(b.trunks.filter((s) => s.tag !== 'trunk' || s.climbable !== false).map((s) => s.id), 'a trunk the motor may take').toEqual([]);
      const phys = new PhysicsWorld(b.on);
      const slots: string[] = [];
      const posts: string[] = [];
      for (const s of b.trunks)
        for (const o of b.on.solids) {
          if (o === s) continue;
          const g = gap(s.box, o.box);
          if (o.tag === 'torii-post' && g < 2 - 1e-6) posts.push(`#${s.id}↔#${o.id} ${g.toFixed(2)}`);
          if (g > 1.4) continue; // (nor nearer than a slot: a body passes on every side of every trunk)
          const tall = o.box.max.y - phys.terrain.height(mid(o).x, mid(o).z) > 1.2;
          if (tall && Math.min(s.box.max.y, o.box.max.y) > Math.max(s.box.min.y, o.box.min.y)) slots.push(`#${s.id}↔#${o.id} ${o.tag} ${g.toFixed(2)}`);
        }
      expect(slots, 'a trunk within 1.4 m of a piece over 1.2 m tall').toEqual([]);
      expect(posts, 'a trunk under 2 m from a gate post').toEqual([]);
      const { containD, grid: g } = b.parts.ctx.info;
      const clampI = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v)));
      const rim = ({ x, z }: P2) => containD[clampI((z - g.originZ) / g.cellSize, g.rows) * g.cols + clampI((x - g.originX) / g.cellSize, g.cols)];
      expect(b.trunks.filter((s) => rim(mid(s)) < 2 + (s.box.max.x - s.box.min.x) / 2 - 1e-6).map((s) => `#${s.id} ${at(mid(s))}`), 'a trunk at a containment line').toEqual([]);
    });

    it("off every route's wash and every fight ground's 12 × 12 m (the lead 4)", () => {
      const wash = b.trunks.filter((s) => b.parts.ctx.layout.paths.some((p) => segD(mid(s).x, mid(s).z, p.points.map(([x, , z]) => ({ x, z }))) < (p.width ?? 0) / 2 + 1.5));
      expect(wash.map((s) => `#${s.id} ${at(mid(s))}`), "a trunk on a route's wash").toEqual([]);
      const fights = b.parts.legs.flatMap((l) => l.checks.fights ?? []);
      expect(b.trunks.filter((s) => fights.some((f) => Math.abs(mid(s).x - f.x) <= 6 && Math.abs(mid(s).z - f.z) <= 6)).map((s) => s.id), 'a trunk on a fight ground').toEqual([]);
    });

    it("every enemy within 40 m sees the gates' road, and is seen from it, as without the wood (the lead 2, 3)", () => {
      const was = new PhysicsWorld(b.off);
      const now = new PhysicsWorld(b.on);
      const road = b.lines[1];
      const samples: P2[] = [];
      for (let i = 1; i < road.length; i++) {
        const p = road[i - 1];
        const q = road[i];
        const L = Math.hypot(q.x - p.x, q.z - p.z);
        for (let s = 0; s < L; s += 2) samples.push({ x: p.x + ((q.x - p.x) * s) / L, z: p.z + ((q.z - p.z) * s) / L });
      }
      const changed: string[] = [];
      let n = 0;
      for (const e of b.on.spawns.enemies.filter((q) => b.trunks.some((s) => Math.hypot(mid(s).x - q.pos.x, mid(s).z - q.pos.z) <= 40))) {
        const eye = { x: e.pos.x, y: e.pos.y + 1.6, z: e.pos.z };
        const chest = { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z };
        for (const q of samples) {
          if (Math.hypot(q.x - e.pos.x, q.z - e.pos.z) > 40) continue;
          const y = was.groundHeight(q.x, q.z).y;
          for (const h of [0.3, 1.2, 1.7]) {
            const to = { x: q.x, y: y + h, z: q.z };
            n++;
            if (was.lineOfSight(eye, to) !== now.lineOfSight(eye, to)) changed.push(`#${e.id} → ${at(q)} + ${h}`);
            if (h === 1.7 && was.lineOfSight(to, chest) !== now.lineOfSight(to, chest)) changed.push(`${at(q)} eye → #${e.id}`);
          }
        }
      }
      console.log(`GATES WOOD seed ${seed}: ${b.trunks.length} trees (${JSON.stringify(b.parts.legs.flatMap((l) => l.late ?? []).map((a) => a.structures.checks.gatesWood).find(Boolean) ?? {})}); ${n} sight samples, ${changed.length} changed`);
      expect(n).toBeGreaterThan(0);
      expect(changed).toEqual([]);
    });

    it("the real player walks the road through the wood, from the Empress's seal to the gorge's deck (the lead 4)", () => {
      const road = b.parts.legs.find((l) => l.leg === 3)!.checks.road!;
      const end = LEG3_GORGE.entryDeck.z0 + 2;
      const route = [...road.filter((q) => q.z > 258 && q.z < end).map((q) => ({ x: q.x, z: q.z })), { x: 14, z: end }];
      const sim = new Sim(structuredClone(b.on));
      const p = createPlayer({ spawn: { ...route[0], y: sim.physics.groundHeight(route[0].x, route[0].z).y }, yaw: 0.3 });
      sim.add(p);
      for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
      const r = driveRoute(sim, p, route as never, { legTimeout: 40 });
      console.log(`GATES WOOD walk seed ${seed}: ${r.legs}/${route.length - 1} legs, ${(r.steps * FIXED_DT).toFixed(0)} s, failure ${r.failure}`);
      expect(r.failure).toBeNull();
    }, T);

    if (seed > 3) return;
    it("the real player's tries at the trunks nearest a gate, the rim and her court: no trunk holds him, and he stands on no solid out of his reach without the wood (the lead 1d)", () => {
      const f = b.on.forts.find((q) => q.id === 2)!;
      const { containD, grid: g } = b.parts.ctx.info;
      const rim = (s: Solid) => containD[Math.round((mid(s).z - g.originZ) / g.cellSize) * g.cols + Math.round((mid(s).x - g.originX) / g.cellSize)];
      const posts = b.on.solids.filter((o) => o.tag === 'torii-post');
      const three = (d: (s: Solid) => number) => [...b.trunks].sort((p, q) => d(p) - d(q)).slice(0, 3);
      const picked = new Set([...three((s) => Math.min(...posts.map((o) => gap(s.box, o.box)))), ...three(rim), ...three((s) => gap(s.box, f.bounds))]);
      const bad: string[] = [];
      let tries = 0;
      let met = 0;
      // (the tops he reaches WITHOUT the wood, by the closure from the road, Phase off: a trunk may turn a jump onto an old rock or
      // a stepping stone he could always stand on; a top that is not among these would be a new place)
      const xs = [...picked].map((s) => mid(s).x);
      const zs = [...picked].map((s) => mid(s).z);
      const dom = { x0: Math.floor(Math.min(...xs)) - 30, z0: Math.floor(Math.min(...zs)) - 30, x1: Math.ceil(Math.max(...xs)) + 30, z1: Math.ceil(Math.max(...zs)) + 30 };
      const road = b.parts.legs.find((l) => l.leg === 3)!.checks.road!;
      const starts = road.filter((q) => q.z > 258 && q.x > dom.x0 && q.x < dom.x1 && q.z < dom.z1).map((q) => ({ x: q.x, y: q.y, z: q.z }));
      const phase = CLOSURE_OPTS.phase;
      CLOSURE_OPTS.phase = 'never';
      const cl = reachClosure(b.off, dom, starts, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
      CLOSURE_OPTS.phase = phase;
      searched(cl, 'from the road');
      const stand = cl.nodes.filter((_, i) => cl.reached[i]);
      // (its own reached node, or — the closure keeps one node per cell within 0.1 m of height — a reached place beside it that
      // is level with it to a step: the stepping stones, a hand over the water)
      const inReach = (o: Solid) => stand.some((n) => (n.solid && `${n.solid.id}` === b.nameOf(o)) || (Math.abs(n.y - o.box.max.y) <= 0.3 && ax(o.box, n.x, n.z) < 1));
      const stoodOn = new Set<string>();
      for (const s of picked)
        for (let k = 0; k < 8; k++)
          for (const kit of KITS) {
            const yaw = (k * Math.PI) / 4;
            const r = tryTrunk(b.on, s, yaw, kit);
            tries++;
            if (r.jumped && r.near < 1.2) met++;
            const label = `#${s.id} ${at(mid(s))} yaw ${k * 45}° ${kit.name}`;
            if (r.held) bad.push(`${label}: ${r.held} at the trunk`);
            for (const o of r.stood) {
              stoodOn.add(`#${o.id} ${o.tag}`);
              if (!inReach(o)) bad.push(`${label}: stood on #${o.id} ${o.tag}, out of reach without the wood`);
            }
          }
      console.log(`GATES WOOD tries seed ${seed}: ${picked.size} trunks, ${tries} tries, ${met} jumped and met the trunk; stood on ${[...stoodOn].join(', ') || 'no solid'}; ${bad.length} bad`);
      expect(met).toBeGreaterThan(tries / 3);
      expect(bad).toEqual([]);
    }, T);

    it('the reach round fort 2 only shrinks, each lost cell at a trunk; forts 1 and 3 as without the wood (the reach table)', () => {
      const was = { ...CLOSURE_OPTS };
      CLOSURE_OPTS.phase = 'never';
      try {
        for (const crouch of [false, true]) {
          CLOSURE_OPTS.crouch = crouch;
          for (const id of [1, 2, 3]) {
            const off = reachedCells(b.off, id);
            const on = reachedCells(b.on, id, b.nameOf);
            const what = `fort ${id}, ${crouch ? 'crouched' : 'standing'}`;
            expect([...on].filter((k) => !off.has(k)), `${what}: newly reached`).toEqual([]);
            const lost = [...off].filter((k) => !on.has(k));
            if (id !== 2) expect(lost, `${what}: lost`).toEqual([]);
            const atTrunk = (k: string) => {
              const [x, z] = k.split(',').map((v) => Number(v) + 0.5);
              return b.trunks.some((s) => ax(s.box, x, z) < 0.6);
            };
            expect(lost.filter((k) => !atTrunk(k)), `${what}: lost, no trunk within 0.6 m`).toEqual([]);
          }
        }
      } finally {
        Object.assign(CLOSURE_OPTS, was);
      }
    }, T);
  });
