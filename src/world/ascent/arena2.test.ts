// ARENA 2 — the Dragon Empress's lantern court (the combat coder, on loan for the journey). THE PIN: her fight geometry
// — the walls and their entrance gap, the pavilion, the plinth decks, the dais over the channel, the lanterns and
// banners, her spawn, the gate (and its leaves), the north opening, the court and fort boxes, the bell, and the
// validator's arena data (kick lanes, entry / exit, perimeter, decks) — is IDENTICAL RELATIVE TO HER PAD on today's
// layout and on the journey layout (relief.draft `ascentJourneyDraft`), so her fight's rows stand wherever the court is.
// Each is built alone on flat ground at its floor (the terrain's own shape is the relief's, not the arena's).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { inp } from '../../mechanics/player/testkit';
import { LevelBuilder } from '../builder';
import { buildAscentPreview } from '../relief';
import { buildAscent } from './build';
import { buildJourney, PALACE_CROWNS } from './journey';
import { buildArenas } from './arenas';
import { ascentJourneyDraft } from '../relief.draft';
import { TerrainComposer } from '../terrain';
import { A2, buildArena2 } from './arena2';
import { arenaFrames } from './arenas';
import { ARENAS, flushLate, LATE_SOLIDS, type ArenaInfo } from './arenaKit';
import { ASCENT, type AscentLayout } from './layout';
import { channelOf } from './relief';

function buildOn(layout: AscentLayout) {
  const frame = arenaFrames(layout).find((f) => f.stop.id === 'A2')!;
  const P = frame.stop.pad!;
  const tc = new TerrainComposer(P.x0 - 30, P.z0 - 30, 1, 101, 101);
  tc.fill(() => frame.stop.y);
  const b = new LevelBuilder('A2 pin', tc.toData());
  ARENAS.length = 0;
  LATE_SOLIDS.length = 0;
  const fort = buildArena2(b, frame);
  flushLate(b);
  const info = ARENAS[0] as ArenaInfo;
  return { b, fort, info, frame, o: { x: P.x0, y: frame.stop.y, z: P.z0 } };
}
/** Every x / y / z (and x0 / z0 / x1 / z1) made relative to the pad's corner at the floor; ids dropped; 1 µm. */
function rel(v: unknown, o: Vec3, key = ''): unknown {
  if (typeof v === 'number') {
    const k = key.replace(/[01]$/, '');
    const d = k === 'x' ? o.x : k === 'z' ? o.z : k === 'y' || k === 'floorY' ? o.y : 0;
    return Math.round((v - d) * 1e6) / 1e6 + 0;
  }
  if (Array.isArray(v)) return v.map((x) => rel(x, o, key));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) if (k !== 'id' && k !== 'seed' && k !== 'bossSpawnId' && k !== 'decks') out[k] = rel((v as Record<string, unknown>)[k], o, k);
    return out;
  }
  return v;
}
const pair = (p: [number, number] | null, o: Vec3) => (p ? [Math.round((p[0] - o.x) * 1e6) / 1e6 + 0, Math.round((p[1] - o.z) * 1e6) / 1e6 + 0] : null);
/** Her SOUTH WALL LINE (the south walls, their end posts, the gatehouse's posts and lintel: everything standing within her
 *  south wall's band): on the journey it is CENTRED on her façade (the user; the gate pad u 15 … 19, today's 5 … 9), so it is
 *  pinned by its own check below and left out of the pin. */
const southLine = (s: { box: { min: Vec3; max: Vec3 } }, o: Vec3) => s.box.min.z >= o.z - 0.5 && s.box.max.z <= o.z + 0.6;
function fight(layout: AscentLayout) {
  const { b, fort, info, o } = buildOn(layout);
  return {
    // (her palace's exterior pieces — tag palace-* — stand on the journey only; the fight is everything else)
    solids: b.solids.filter((s) => !(s.tag ?? '').startsWith('palace-') && !southLine(s, o)).map((s) => rel(s, o)),
    decor: b.decor.map((d) => rel(d, o)),
    spawns: b.enemies.map((e) => rel({ ...e, groupId: e.groupId }, o)),
    fort: rel({ ...fort, wards: undefined, gate: undefined, entrances: undefined, leaves: undefined, gateLeaves: undefined }, o), // (her wards: proven on each layout below — they split round the journey's strip wall; her gate, its leaves and entrances: the south line's check)
    zones: b.zones.map((z) => rel(z, o)),
    info: rel({ ...info, seal: null, entry: null, exit: null, perimeter: info.perimeter.filter((r) => !(r.z0 >= o.z - 0.5 && r.z1 <= o.z + 0.6)) }, o), // (the south wall's runs: the south line's check)
    deckTops: info.decks.map((id) => rel(b.solids.find((x) => x.id === id)!.box, o)),
    entry: null,
    exit: pair(info.exit, o),
  };
}

describe("ARENA 2 — the Empress's court, relative to her pad", () => {
  it('today: every point of her court sits where A2 (pad-relative) says, on today’s pad (x −37 … −3, z 0 … 30, y 24)', () => {
    const { b, fort, info } = buildOn(ASCENT);
    expect(fort.gate!.min.x).toBe(-32);
    expect(fort.gate!.max.x).toBe(-28);
    expect(info.entry).toEqual([-30, 0]);
    expect(info.exit).toEqual([-11, 30.3]);
    expect(fort.shrine).toMatchObject({ x: -11.5, z: 26.6 });
    const boss = b.enemies.find((e) => e.boss === 'dragonEmpress')!;
    expect([boss.pos.x, boss.pos.z]).toEqual([-20, 22]);
    const pav = b.solids.find((s) => s.tag === 'crimson-pavilion')!;
    expect([pav.box.min.x, pav.box.min.z, pav.box.max.x, pav.box.max.z]).toEqual([-37, 30, -15, 41.5]);
    expect(A2.pavilion.h).toBe(15.1);
  });
  it('THE PIN: today and the journey layout give the same fight relative to her pad (walls, pavilion, decks, dais, decor, her spawn, gate + leaves, openings, court, bell, arena data)', () => {
    const J = ascentJourneyDraft();
    const today = fight(ASCENT);
    const journey = fight(J);
    const jf = arenaFrames(J).find((f) => f.stop.id === 'A2')!;
    console.log(`[A2 pin] journey frame (dx ${jf.dx}, dy ${jf.dy}, dz ${jf.dz}); ${today.solids.length} solids, ${today.decor.length} decor, ${today.spawns.length} spawns`);
    expect(jf.dz).not.toBe(0); // (the journey really moves her court)
    for (const k of Object.keys(today) as (keyof typeof today)[]) expect(journey[k], k).toEqual(today[k]);
  });
  it("HER SOUTH WALL LINE: today's gate at pad u 5 … 9; the journey's CENTRED at u 15 … 19 (x −22 … −18, the façade's centre) — the walls stop at the gatehouse posts' outer faces, the old opening is wall, her entry on the gate's axis", () => {
    for (const [L, gu] of [[ASCENT, A2.gate], [ascentJourneyDraft(), A2.gateJourney]] as const) {
      const { b, fort, info, o } = buildOn(L);
      const g = fort.gate!;
      expect([g.min.x - o.x, g.max.x - o.x]).toEqual([gu.u0, gu.u1]);
      expect(info.entry).toEqual([o.x + (gu.u0 + gu.u1) / 2, o.z]);
      const walls = b.solids.filter((s) => s.tag === 'temple-wall' && southLine(s, o)).map((s) => [s.box.min.x - o.x, s.box.max.x - o.x]).sort((p, q) => p[0] - q[0]);
      expect(walls).toEqual([[0, gu.u0 - 2], [gu.u1 + 2, 34]]);
      const posts = b.solids.filter((s) => s.tag === 'gatehouse' && southLine(s, o)).map((s) => [s.box.min.x - o.x, s.box.max.x - o.x]).sort((p, q) => p[0] - q[0]);
      expect(posts).toEqual([[gu.u0 - 2, gu.u0], [gu.u1, gu.u1 + 2]]);
      expect(((fort as { gateLeaves?: { hinge: Vec3 }[] }).gateLeaves ?? []).map((l) => l.hinge.x - o.x)).toEqual([gu.u0, gu.u1]); // (the door's two leaves hinge on its posts)
    }
  });
  it('the central lantern dais is GONE on both layouts (the user\'s instruction): no solid over the old channel\'s middle, none of her decks there', () => {
    for (const L of [ASCENT, ascentJourneyDraft()]) {
      const { b, frame } = buildOn(L);
      const ch = channelOf(frame.stop);
      const dais = b.solids.filter((s) => s.box.min.x <= (ch.x0 + ch.x1) / 2 && s.box.max.x >= (ch.x0 + ch.x1) / 2 && s.box.min.z <= ch.z && s.box.max.z >= ch.z - 1.5 && (s.tag === 'platform' || s.tag === 'pillar'));
      expect(dais).toEqual([]);
    }
  });
});

// HER GUARDS' POSTS (the world coder's POSTS[11], offset by her frame in build.ts): identical relative to her pad on the
// assembled level of both layouts: today's (`buildAscent`) and the journey's (`buildJourney(seed, { arenas: ['A2'] })`,
// the world coder's entry point) — two heavies at pad-relative (13, 25.5) and (21, 25.5).
const guardsOn = (layout: AscentLayout, journey = false) => {
  const lv = journey ? buildJourney(1, { arenas: ['A2'] }) : buildAscent(1, { layout, arenas: ['A2'] });
  const st = layout.stops.find((q) => q.id === 'A2')!;
  const o = { x: st.pad!.x0, y: st.y, z: st.pad!.z0 };
  return lv.spawns.enemies.filter((e) => e.groupId === 92 && !e.boss).map((e) => [e.class, Math.round((e.pos.x - o.x) * 1e3) / 1e3, Math.round((e.pos.z - o.z) * 1e3) / 1e3, Math.round(e.yaw * 1e3) / 1e3].join(' ')).sort();
};
describe("ARENA 2 — her guards' posts in the pin (the assembled level)", () => {
  const T = { timeout: 600_000 };
  it('today: her two guards (group 92) stand at pad-relative (13, 25.5) and (21, 25.5)', T, () => {
    const today = guardsOn(ASCENT);
    console.log(`[A2 guards] today ${today.join(' | ')}`);
    expect(today.map((g) => g.split(' ').slice(1, 3).join(','))).toEqual(['13,25.5', '21,25.5']);
  });
  it('the journey (buildJourney with A2): her guards stand at the same points relative to her pad as today', T, () => {
    const journey = guardsOn(ascentJourneyDraft(), true);
    console.log(`[A2 guards] journey ${journey.join(' | ')}`);
    expect(journey).toEqual(guardsOn(ASCENT));
  });
});

// HER WARD AND GATEHOUSE (the user: you cannot leave a boss fight; fire for the Empress): on today's layout and the
// journey's — the ring closed (ward, gatehouse or the pavilion at every point round the bounds), nothing of the arena
// inside a slab, the slabs under the lowest ground and the channel's bed, and the real motor — gate and ward solid —
// ends every try to leave INSIDE: 30 long jumps at each side, off the decks, and 30 swims / water runs from the channel
// at its outflow (the open east side, z 18 … 30, where it runs out of her court).
describe('ARENA 2 — the ward and the gatehouse', () => {
  const T = { timeout: 900_000 };
  const built = (layout: AscentLayout, seed = 1) => {
    const pv = buildAscentPreview(layout, seed, { trees: false });
    const b = new LevelBuilder('a2', pv.level.terrain);
    LATE_SOLIDS.length = 0;
    const [fort] = buildArenas(b, {}, layout, ['A2']);
    flushLate(b); // (her gatehouse is a LATE solid in the full build)
    return { pv, b, fort, stop: layout.stops.find((q) => q.id === 'A2')! };
  };
  const strictly = (a: Box3, c: Box3) => a.min.x < c.max.x - 1e-3 && c.min.x < a.max.x - 1e-3 && a.min.y < c.max.y - 1e-3 && c.min.y < a.max.y - 1e-3 && a.min.z < c.max.z - 1e-3 && c.min.z < a.max.z - 1e-3;

  for (const [name, layout] of [['today', ASCENT], ['the journey', ascentJourneyDraft()]] as [string, AscentLayout][])
    it(`${name}: the ring is closed, nothing of the arena stands in a slab, every slab under the ground and the channel's bed`, T, () => {
      const { b, fort, stop } = built(layout);
      const W = fort.wards ?? [];
      expect(W.length).toBeGreaterThanOrEqual(4);
      const house = b.solids.filter((q) => q.tag === 'gatehouse' || q.tag === 'gatehouse-lintel');
      expect(house).toHaveLength(3);
      const pav = b.solids.find((q) => q.tag === 'crimson-pavilion')!;
      const walls = b.solids.filter((q) => q.tag === 'palace-wall'); // (the strip wall beside the pavilion closes its span)
      const B = fort.bounds;
      const y = fort.courtyard.min.y + 0.5;
      const open: string[] = [];
      for (const h of [1, 3.5, 6, 9, 11.5, 13])
        for (const [x, z] of [
          ...Array.from({ length: 140 }, (_, i) => [B.min.x - 0.2 + ((B.max.x - B.min.x + 0.4) * i) / 139, B.min.z - 0.2]),
          ...Array.from({ length: 140 }, (_, i) => [B.min.x - 0.2 + ((B.max.x - B.min.x + 0.4) * i) / 139, B.max.z + 0.2]),
          ...Array.from({ length: 140 }, (_, i) => [B.min.x - 0.2, B.min.z - 0.2 + ((B.max.z - B.min.z + 0.4) * i) / 139]),
          ...Array.from({ length: 140 }, (_, i) => [B.max.x + 0.2, B.min.z - 0.2 + ((B.max.z - B.min.z + 0.4) * i) / 139]),
        ] as [number, number][]) {
          const at = (q: Box3) => x >= q.min.x - 1e-6 && x <= q.max.x + 1e-6 && y + h >= q.min.y && y + h <= q.max.y && z >= q.min.z - 1e-6 && z <= q.max.z + 1e-6;
          // (the door itself is the gate: shut while the ward stands; the pavilion's body closes the north-west)
          if (!W.some(at) && !house.some((q) => at(q.box)) && !at(pav.box) && !walls.some((q) => at(q.box)) && !(fort.gate && at({ min: { ...fort.gate.min, z: fort.gate.min.z - 0.5 }, max: { ...fort.gate.max, z: fort.gate.max.z } }))) open.push(`(${x.toFixed(1)}, +${h}, ${z.toFixed(1)})`);
        }
      expect(open.slice(0, 8), `${open.length} open points`).toEqual([]);
      for (const s of W) {
        expect(b.solids.filter((q) => q.tag !== 'gatehouse' && q.tag !== 'gatehouse-lintel' && strictly(q.box, s)).map((q) => `${q.tag} ${q.id}`)).toEqual([]);
        const inS = (p: { x: number; y: number; z: number }) => p.x > s.min.x && p.x < s.max.x && p.z > s.min.z && p.z < s.max.z;
        expect(b.enemies.filter((e) => inS(e.pos))).toEqual([]);
        expect(fort.shrine && inS(fort.shrine)).toBeFalsy();
        expect(b.decor.filter((d) => inS(d.pos)).map((d) => d.kind)).toEqual([]);
        // the cap over the gatehouse (its lintel's top to the ward's) rests on the lintel; every other slab stands
        // under the lowest ground along it (0.5 m) and never above the floor − 3
        // (and the cap over the strip wall beside the pavilion rests on its top)
        const lintel = house.find((q) => q.tag === 'gatehouse-lintel')!;
        if (s.min.y >= lintel.box.max.y - 1e-6) {
          expect(s.min.y).toBeCloseTo(lintel.box.max.y, 6);
          const on = [lintel, ...walls].find((q) => s.min.x >= q.box.min.x - 1e-6 && s.max.x <= q.box.max.x + 1e-6) ?? lintel;
          if (on === lintel) {
            expect(s.min.x).toBeLessThanOrEqual(lintel.box.min.x + 1e-6);
            expect(s.max.x).toBeGreaterThanOrEqual(lintel.box.max.x - 1e-6);
          } else expect(on.box.max.y).toBeCloseTo(s.min.y, 6);
          continue;
        }
        let low = Infinity;
        const along = s.max.x - s.min.x > s.max.z - s.min.z;
        for (let t = along ? s.min.x : s.min.z; t <= (along ? s.max.x : s.max.z) + 1e-6; t += 0.5) low = Math.min(low, along ? b.th(t, (s.min.z + s.max.z) / 2) : b.th((s.min.x + s.max.x) / 2, t));
        expect(s.min.y).toBeLessThanOrEqual(Math.min(low - 0.5, fort.courtyard.min.y + 0.5 - 3) + 1e-6);
      }
      // THE EAST SLAB: its bottom stays under where the channel's bed was − 0.5 (unchanged by its removal: floor − 3 is lower)
      const ch = channelOf(stop);
      const bed = stop.y - 0.05 - ch.depth;
      const east = W.filter((s) => s.min.x >= B.max.x - 1e-6);
      expect(east.length).toBeGreaterThan(0);
      for (const s of east) expect(s.min.y).toBeLessThanOrEqual(bed - 0.5);
      // the guards' posts and every standing spot of hers: none in a slab (the decks' tops, her spawn — above)
      console.log(`ARENA2 ward (${name}): ${W.length} slabs ${W.map((s) => `[${s.min.x.toFixed(1)}…${s.max.x.toFixed(1)} × ${s.min.z.toFixed(1)}…${s.max.z.toFixed(1)}, ${s.min.y.toFixed(1)}…${s.max.y.toFixed(1)}]`).join(' ')}; gatehouse top ${house[0].box.max.y.toFixed(1)}; channel bed ${bed.toFixed(2)}, east slab bottom ${Math.max(...east.map((s) => s.min.y)).toFixed(2)}`);
    });

  // THE REAL MOTOR, gate and ward solid, on the journey's layout (seeds 1–3)
  const solidLevel = (pv: ReturnType<typeof built>['pv'], b: LevelBuilder, fort: ReturnType<typeof built>['fort'], warded: boolean) => {
    const level = structuredClone(pv.level);
    let id = level.solids.reduce((m, q) => Math.max(m, q.id), 0) + 1;
    for (const q of b.solids) level.solids.push({ ...q, id: id++ });
    for (const w of [...(warded ? fort.wards ?? [] : []), fort.gate!]) level.solids.push({ id: id++, box: w, material: 'stone', tag: 'ward' });
    return level;
  };
  for (const [seed, warded] of [[1, true], [2, true], [3, true], [1, false]] as [number, boolean][])
    it(warded ? `the journey seed ${seed}: 30 tries at each side, off the decks, and 30 from the old channel's line — all end inside` : 'the rule bites: the same tries with NO ward get out', T, () => {
      const { pv, b, fort, stop } = built(ascentJourneyDraft(), seed);
      const level = solidLevel(pv, b, fort, warded);
      const B = fort.bounds;
      const inside = (p: { x: number; z: number }) => p.x > B.min.x && p.x < B.max.x && p.z > B.min.z && p.z < B.max.z;
      const floor = fort.courtyard.min.y + 0.5;
      const sides: { name: string; at: (t: number) => { x: number; z: number }; out: { x: number; z: number } }[] = [
        { name: 'south', at: (t) => ({ x: B.min.x + 3 + t * (B.max.x - B.min.x - 6), z: B.min.z + 3 }), out: { x: 0, z: -1 } },
        { name: 'north', at: (t) => ({ x: B.min.x + 3 + t * (B.max.x - B.min.x - 6), z: B.max.z - 3 }), out: { x: 0, z: 1 } },
        { name: 'west', at: (t) => ({ x: B.min.x + 3, z: B.min.z + 3 + t * (B.max.z - B.min.z - 6) }), out: { x: -1, z: 0 } },
        { name: 'east', at: (t) => ({ x: B.max.x - 3, z: B.min.z + 3 + t * (B.max.z - B.min.z - 6) }), out: { x: 1, z: 0 } },
      ];
      const fresh = (from: { x: number; z: number }, yaw: number) => {
        const sim = new Sim(structuredClone(level));
        const g = sim.physics.groundHeight(from.x, from.z).y;
        const p = createPlayer({ spawn: { x: from.x, y: g, z: from.z }, yaw });
        sim.add(p);
        for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
        return { sim, p };
      };
      const tryJump = (from: { x: number; z: number }, dir: { x: number; z: number }, standing: boolean, s: number) => {
        const { sim, p } = fresh(from, Math.atan2(dir.x, dir.z));
        longJump(sim, p, { target: { x: from.x + dir.x * 16, z: from.z + dir.z * 16 }, standing, jitter: { ticks: 3, yaw: 0.1, seed: s } });
        for (let k = 0; k < 90; k++) sim.step(emptyInput(), FIXED_DT);
        return p.pos;
      };
      const out: string[] = [];
      let n = 0;
      for (const sd of sides)
        for (let i = 0; i < 30; i++) {
          const t = (i % 10) / 9;
          const slant = [-0.5, 0, 0.5][Math.floor(i / 10)];
          const dir = { x: sd.out.x + (sd.out.z !== 0 ? slant : 0), z: sd.out.z + (sd.out.x !== 0 ? slant : 0) };
          const L = Math.hypot(dir.x, dir.z);
          const standing = i % 2 === 0;
          const a = sd.at(t);
          const from = standing ? a : { x: a.x - sd.out.x * 6, z: a.z - sd.out.z * 6 };
          const q = tryJump(from, { x: dir.x / L, z: dir.z / L }, standing, seed * 1000 + n);
          n++;
          if (!inside(q)) out.push(`${sd.name} #${i} → (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
      // off the decks (the 4.2 m plinths), every way
      const decks = b.solids.filter((q) => q.box.max.y - floor > 2.5 && q.box.max.y - floor < 4.6 && inside({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 }));
      for (const d of decks)
        for (let i = 0; i < 6; i++) {
          const c = { x: (d.box.min.x + d.box.max.x) / 2, z: (d.box.min.z + d.box.max.z) / 2 };
          const dir = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }, { x: 0.7, z: 0.7 }, { x: -0.7, z: 0.7 }][i];
          const q = tryJump(c, dir, true, seed * 1000 + n++);
          if (!inside(q)) out.push(`deck ${d.id} #${i} → (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
      // FROM THE OLD CHANNEL's LINE (her channel is gone — the user's instruction; her floor is dry and flush there): toward
      // the open east side (z 18 … 30) — even tries sprint and jump every 0.4 s for 6 s; odd tries long-jump at the ward
      const ch = channelOf(stop);
      let swims = 0;
      for (let i = 0; i < 30; i++) {
        const from = { x: ch.x0 + 4 + ((i % 10) / 9) * (ch.x1 - ch.x0 - 6), z: ch.z + ((i % 3) - 1) * 0.8 };
        const aim = { x: B.max.x + 8, z: B.min.z + 18 + (Math.floor(i / 10) * 12) / 2 };
        const yaw = Math.atan2(aim.x - from.x, aim.z - from.z);
        let q: Vec3;
        if (i % 2 === 0) {
          const { sim, p } = fresh(from, yaw);
          for (let k = 0; k < Math.round(6 / FIXED_DT); k++) {
            const jump = k % 24 === 0;
            sim.step(inp({ yaw, down: ['forward', 'sprint', ...(jump ? (['jump'] as Action[]) : [])], pressed: jump ? ['jump'] : [] }), FIXED_DT);
          }
          for (let k = 0; k < 90; k++) sim.step(emptyInput(), FIXED_DT);
          q = p.pos;
          swims++;
        } else {
          const d = { x: Math.sin(yaw), z: Math.cos(yaw) };
          q = tryJump(from, d, false, seed * 1000 + n);
        }
        n++;
        if (!inside(q)) out.push(`floor line #${i} → (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
      }
      console.log(`ARENA2 ward proof (journey seed ${seed}${warded ? '' : ', NO WARD'}): ${n} tries (${sides.length} sides × 30 + ${decks.length} decks × 6 + 30 from the old channel's line, ${swims} sprints), ${out.length} left the bounds${out.length ? ': ' + out.slice(0, 6).join('; ') : ''}`);
      if (warded) expect(out).toEqual([]);
      else expect(out.length).toBeGreaterThan(0);
    });
});

// HER BACK GATE (the user: "a back gate that continues the journey, right now I can just run around it"): seal 2 is the
// back gate in her north wall line — pavilion, the rear west wing, the seal's gatehouse, the rim. Real motor, the whole
// journey level (buildJourney with A2), seeds 1–3, the seal shut and open: from behind the pavilion (the way round her
// west wall) nobody walks or jumps into the passage to the seal; through her court's north opening the open seal leads on
// (and the shut one does not). (With the full court the walk round is already stopped by the rim's neck at z ≈ 256.4
// behind the pavilion; the wing closes the pocket between the pavilion and the seal's west post as the north wall.)
describe('ARENA 2 — the back gate is the only way on', () => {
  const T2 = { timeout: 600_000 };
  const walk = (level: ReturnType<typeof buildJourney>, from: { x: number; z: number }, yaw: number, sec: number, jump = false) => {
    const sim = new Sim(structuredClone(level));
    const g = sim.physics.groundHeight(from.x, from.z, 80).y;
    const p = createPlayer({ spawn: { x: from.x, y: g, z: from.z }, yaw });
    sim.add(p);
    const n = Math.round(sec / FIXED_DT);
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let k = 0; k < n; k++) {
      const pressed: Action[] = jump && k % 24 === 0 ? ['jump'] : [];
      sim.step(inp({ down: ['forward', 'sprint', ...pressed], pressed, yaw }), FIXED_DT);
      minZ = Math.min(minZ, p.pos.z);
      maxZ = Math.max(maxZ, p.pos.z);
    }
    return { pos: { ...p.pos }, minZ, maxZ };
  };
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: from behind the pavilion nobody walks or jumps into the passage to the seal; through her north opening, the OPEN seal leads onto leg 3's road`, T2, () => {
      const level = buildJourney(seed, { arenas: ['A2'] });
      const fort = level.forts.find((f) => f.id === 2)!;
      const seal = fort.seal![0];
      const walls = level.solids.filter((s) => s.tag === 'palace-wall');
      const stripW = walls.find((s) => s.box.max.z - s.box.min.z > 5)!;
      const wing = walls.find((s) => s !== stripW)!;
      expect(wing, 'the rear west wing').toBeTruthy();
      const pav = level.solids.find((s) => s.tag === 'crimson-pavilion')!;
      expect(stripW.box.min.x).toBeCloseTo(pav.box.max.x, 6); // the strip wall butts the pavilion's east face
      expect(stripW.box.min.z).toBeLessThanOrEqual(fort.courtyard.max.z + 1e-6); // from her pad's north edge
      expect(stripW.box.max.z).toBeGreaterThan(pav.box.max.z); // to beyond the pavilion's north face
      expect(stripW.box.max.y).toBeGreaterThanOrEqual(seal.max.y);
      expect(wing.box.min.x).toBeCloseTo(stripW.box.max.x, 6); // the wing runs on from it
      expect(wing.box.max.x).toBeCloseTo(seal.min.x - 1, 3); // and the seal's west post
      expect(wing.box.max.y).toBeGreaterThanOrEqual(seal.max.y);
      const shut = structuredClone(level);
      let id = shut.solids.reduce((m, q) => Math.max(m, q.id), 0) + 1;
      shut.solids.push({ id: id++, box: seal, material: 'wood', tag: 'seal' });
      const behind = { x: pav.box.max.x + 0.65, z: pav.box.max.z + 2.1 }; // (the movement coder's walk: (−14.35, 259.6))
      const res: string[] = [];
      // With the terrain coder's west rims (rock over the ground behind the pavilion and the strip's north end) there is no
      // standable floor-level ground there at all: the way round is closed before the strip wall — say so. Without them
      // (this branch's relief), the walk and the jumps from the movement coder's start stop at the strip wall's north end.
      const flat = (p: { x: number; z: number }) => new Sim(structuredClone(level)).physics.groundHeight(p.x, p.z, 80).y - (fort.courtyard.min.y + 0.5);
      const rimmed = [0, 0.3, 0.8].every((dx) => flat({ x: behind.x + dx, z: behind.z }) > 3);
      if (rimmed) res.push(`behind the pavilion: rock (${flat(behind).toFixed(1)} m over her floor) — no way round to walk`);
      else
        for (const [name, lv] of [['seal shut', shut], ['seal open', level]] as const)
          for (const [dx, jump] of [[0, false], [0.3, true], [0.8, true]] as const) {
            const r = walk(lv, { x: behind.x + dx, z: behind.z }, Math.PI, 5, jump);
            res.push(`${name} dx ${dx}${jump ? ' jumping' : ''}: min z ${r.minZ.toFixed(1)}`);
            expect(r.minZ, `${name}: from behind the pavilion, dx ${dx}`).toBeGreaterThan(wing.box.max.z - 0.01);
          }
      // the way on: from her court's north opening, north through the OPEN seal onto the road beyond it
      const opening = { x: seal.min.x + 1, z: fort.courtyard.max.z - 2 }; // (the passage's floor runs along the seal's west half)
      // (the road: through the seal and up the thousand gates' hillside toward (−2, 261) — the walker hops the shelf step)
      const toRoad = Math.atan2(-2 - opening.x, 261 - opening.z);
      const on = walk(level, opening, toRoad, 5, true);
      res.push(`through the open seal: max z ${on.maxZ.toFixed(1)} (seal z ${seal.min.z.toFixed(1)}…${seal.max.z.toFixed(1)})`);
      expect(on.maxZ).toBeGreaterThan(seal.max.z + 1);
      const blocked = walk(shut, opening, toRoad, 5, true);
      expect(blocked.maxZ).toBeLessThan(seal.min.z + 0.01);
      console.log(`ARENA2 back gate seed ${seed}: wing x ${wing.box.min.x.toFixed(2)}…${wing.box.max.x.toFixed(2)} z ${wing.box.min.z.toFixed(2)}…${wing.box.max.z.toFixed(2)} top ${wing.box.max.y.toFixed(1)}; ${res.join('; ')}`);
    });
});

// A PALACE, NOT A FORT (the user: "make it more of a palace like fort, since she is an empress"): World Art's agreed box
// list — crowns on both gates, two corner towers outside the south corners, a two-course forecourt before the front gate
// (World Art's façade's rear towers are held: the lead's ruling).
// Every top out of reach, nothing on her fight floor or in a ward, the road arriving at the floor's level.
describe('ARENA 2 — the palace', () => {
  const T3 = { timeout: 600_000 };
  it('the journey: the palace solids (6, + 2 crowns when they return), every top out of reach, none on her fight floor; the forecourt walks up to the floor at her gate', T3, () => {
    const level = buildJourney(1, { arenas: ['A2'] });
    const fort = level.forts.find((f) => f.id === 2)!;
    const y = fort.courtyard.min.y + 0.5;
    const crowns = level.solids.filter((s) => s.tag === 'palace-crown');
    const towers = level.solids.filter((s) => s.tag === 'palace-tower');
    const terrace = level.solids.filter((s) => s.tag === 'palace-terrace');
    // (the crowns: none while the launch filter is on — `PALACE_CROWNS` — two once they return)
    expect([crowns.length, towers.length, terrace.length]).toEqual([PALACE_CROWNS ? 2 : 0, 2, 4]); // (towers: the two front; the façade's rear towers are held — the lead's ruling)
    const C = fort.courtyard;
    const onFloor = (b: Box3) => b.min.x < C.max.x && b.max.x > C.min.x && b.min.z < C.max.z && b.max.z > C.min.z && b.min.y < y + 8;
    for (const s of [...crowns, ...towers, ...terrace]) expect(onFloor(s.box), `${s.tag} ${s.id} on her fight floor`).toBe(false);
    // the TALL galleries (World Art's façade, the captain's ruling): four, their tops at floor + 15 or more — above the
    // reach from her approach's highest ground (the yard's 37.2 m), so nobody stands on them; none on her fight floor
    const galleries = level.solids.filter((s) => s.tag === 'palace-gallery');
    expect(galleries.length).toBe(4);
    for (const s of galleries) {
      expect(s.box.max.y).toBeGreaterThanOrEqual(y + 15 - 1e-6);
      expect(onFloor(s.box), `gallery ${s.id} on her fight floor`).toBe(false);
    }
    for (const s of crowns) expect(s.box.min.y).toBeGreaterThanOrEqual(y + 12 - 1e-6);
    for (const s of towers) {
      expect(s.box.max.y).toBeGreaterThanOrEqual(y + 14 - 1e-6);
      expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThan(3.73); // (no wall run)
      expect(Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThan(3.73);
    }
    const top = Math.max(...terrace.map((s) => s.box.max.y));
    expect(top).toBeCloseTo(y, 6);
    // the road: from the spur bridge's end up the forecourt to her gate (shut-free: the gate opens until she engages)
    const sim = new Sim(structuredClone(level));
    const from = { x: -21, z: 209.5 };
    const p = createPlayer({ spawn: { x: from.x, y: sim.physics.groundHeight(from.x, from.z, 60).y, z: from.z }, yaw: 0 });
    sim.add(p);
    const yaw = Math.atan2(-20 - from.x, 215.2 - from.z); // (her CENTRED gate: x −20 on the journey)
    let maxZ = -Infinity;
    for (let k = 0; k < 240 && p.pos.z < 215; k++) {
      sim.step(inp({ down: ['forward'], yaw }), FIXED_DT);
      maxZ = Math.max(maxZ, p.pos.z);
    }
    console.log(`ARENA2 palace: crowns ${crowns.map((s) => `[${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} × ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)}, ${s.box.min.y.toFixed(1)}…${s.box.max.y.toFixed(1)}]`).join(' ')}; towers ${towers.map((s) => `[${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} × ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)}, top ${s.box.max.y.toFixed(1)}]`).join(' ')}; terrace ${terrace.map((s) => `[${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} × ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)}, top ${s.box.max.y.toFixed(2)}]`).join(' ')}; the walk up the forecourt: (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
    expect(maxZ).toBeGreaterThanOrEqual(215);
    expect(Math.abs(p.pos.y - y)).toBeLessThan(0.15); // (at her gate, at the floor's level)
  });
});
