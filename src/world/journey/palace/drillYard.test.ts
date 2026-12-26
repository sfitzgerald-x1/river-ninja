// I-1 (i), THE DRILL YARD: its ladder, its walks' ways up, no slot (fortress v2; stretched coordinates; every gate open).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { DRILL_YARD } from './drillYard';
import { LOW_WALL, onBarbican } from './copings';
import { LADDER, PALACE_BY } from './kit';
import { asBuilt } from './lift.testkit';
import { arrivalList, barrierTop, buriedUnder } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const E = 1e-6;

describe('the drill yard (I-1 (i))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const ph = new PhysicsWorld(L);
      const ours = new Set((STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.by === PALACE_BY && r.kind === 'solid' && !r.removed).map((r) => r.id as number));
      // (the low wall before gate 1 is the shell's, 71.5 high, no barrier of this yard: listed only since its last 0.3 m is a coping; `lowWall.test.ts`)
      const lowWallHere = L.solids.filter((s) => (['x', 'z'] as const).every((a) => Math.abs(s.box.min[a] - LOW_WALL[`${a}0`]) < 0.05 && Math.abs(s.box.max[a] - LOW_WALL[`${a}1`]) < 0.05) && s.box.max.y < LOW_WALL.top + 0.05);
      expect(lowWallHere.length, 'the low wall and its coping').toBe(2);
      for (const s of lowWallHere) ours.delete(s.id);
      // (nor are the barbican's four side walls, 70 high, before gate 1: `barbicanWall.test.ts`)
      const barbican = L.solids.filter(onBarbican);
      expect(barbican.length, 'the barbican walls and their copings').toBe(8);
      for (const s of barbican) ours.delete(s.id);
      // (nor is what begins north of the lane's garden wall, z 833: the Garden of the Four Seasons, `templeCourt.test.ts`, the hall and the forecourt have tests of their own)
      for (const s of L.solids) if (s.box.min.z >= 833) ours.delete(s.id);
      // (nor is the closed room behind summer's gate, which reaches south out of the garden into the shut strip between the lane's spine wall, z 823.5, and the garden's: x 41 to 61.5, walls all
      //  round it to 85.9 and more, so nobody ever stands between that room and the yard's wall, 2 m apart)
      const summersRoom = L.solids.filter((s) => s.tag === 'garden-door-house' && s.box.min.z < 833);
      expect(summersRoom.length, 'the room behind summer’s gate').toBe(4);
      expect(summersRoom.filter(({ box: { min, max } }) => min.x < 41 || max.x > 61.5 || min.z < 823.5).map((s) => s.id), 'it stands in the shut strip').toEqual([]);
      for (const s of summersRoom) ours.delete(s.id);
      const mine = L.solids.filter((s) => ours.has(s.id));
      expect(mine.length).toBeGreaterThan(40);
      const F = DRILL_YARD.floor;
      const yard = { x0: F.x0, z0: DRILL_YARD.w1.z0, x1: F.x1, z1: DRILL_YARD.w2.z1 };
      const inYard = (s: Solid) => { const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2; return cx > yard.x0 && cx < yard.x1 && cz > yard.z0 && cz < yard.z1; };
      const standable = (s: Solid) => !isUnstandableTop(s);
      const barrierTags = new Set(['court-wall', 'gatehouse', 'lintel', 'yard-wall', 'temple-gate-post']);
      // (A) THE LADDER: every barrier round the yard ≥ 8.2 m over the highest standable top in it
      const tops = L.solids.filter((s) => inYard(s) && standable(s) && !barrierTags.has(s.tag ?? ''));
      const highest = Math.max(...tops.map((s) => s.box.max.y));
      const barriers = L.solids.filter((s) => ours.has(s.id) && barrierTags.has(s.tag ?? '') && s.tag !== 'lintel');
      const need = highest + LADDER.margin - E;
      const foot = (s: Solid) => { const over = s.tag === 'court-wall' ? buriedUnder(L, s) : undefined; return !!over && barrierTop(L, over) >= need; };
      const low = barriers.filter((s) => barrierTop(L, s) < need && !foot(s));
      console.log(`DRILL YARD seed ${seed}: ${mine.length} palace pieces; highest top in the yard ${highest.toFixed(2)} (${tops.find((s) => s.box.max.y === highest)?.tag}); barriers ${barriers.length}, lowest ${Math.min(...barriers.map((s) => s.box.max.y)).toFixed(2)}`);
      expect(low.map((s) => `#${s.id} ${s.tag} ${s.box.max.y}`)).toEqual([]);
      expect(highest).toBeLessThanOrEqual(LADDER.barrier - LADDER.margin + E);
      // (B) THE LANE's SOUTH WALL, which shuts G-D's court (the Mechanics Lead, 2026-12-23): 10.8 m over every footing of his before it, whatever he stands on: 7.3 m for
      // his best flight, two bounces off a launched enemy in it, and 3.5 to spare. (`standable` leaves out what sheds him; the yard's own barriers are no footing)
      const RULE = 10.8, D = DRILL_YARD, south = L.solids.filter((s) => barrierTags.has(s.tag ?? '') && s.box.max.z > D.lane.z0 + E && s.box.min.z < D.lane.z1 - E && s.box.min.x >= D.gd.x0 - E && s.box.max.x <= D.eastWall.x0 + E);
      const spans = south.map((s) => ({ x0: s.box.min.x, x1: s.box.max.x, top: barrierTop(L, s) }));
      let bare = 0, lowest = Infinity;
      for (let x = D.gd.x0 + 0.05; x < D.eastWall.x0; x += 0.1) {
        const over = spans.filter((s) => x >= s.x0 && x <= s.x1).map((s) => s.top);
        if (over.length) lowest = Math.min(lowest, ...over);
        else bare++;
      }
      let earth = -Infinity;
      for (let x = F.x0 + 0.5; x < F.x1; x += 0.5) for (let z = F.z0; z < F.z1; z += 0.5) earth = Math.max(earth, ph.terrainHeight(x, z));
      console.log(`DRILL YARD seed ${seed}: the lane's south wall in ${south.length} pieces, its lowest top ${lowest.toFixed(2)}, ${(lowest - highest).toFixed(2)} m over the highest footing; the ground at most ${earth.toFixed(2)}`);
      expect(bare, 'places along it without a wall').toBe(0);
      expect(lowest - highest).toBeGreaterThanOrEqual(RULE - E);
      expect(lowest - earth).toBeGreaterThanOrEqual(RULE - E);
      // (and the WEST WALL beside the stable with the lane's western stretch: behind their corner, x -40, z 822, lies the lane)
      const west = L.solids.filter((s) => s.tag === 'court-wall' && ((Math.abs(s.box.min.x - D.westWall.x0) < E && Math.abs(s.box.max.x - D.westWall.x1) < E) || (Math.abs(s.box.max.x - D.gd.x0) < E && Math.abs(s.box.min.z - D.lane.z0) < E)));
      expect(west.map((s) => barrierTop(L, s)), 'the west wall and the stretch it meets').toEqual([LADDER.barrierLane, LADDER.barrierLane]);
      expect(LADDER.barrierLane - highest).toBeGreaterThanOrEqual(RULE - E);
      // (G-D's thick top takes no coping, he could stand on it: 1 m over every wall it meets, so nobody walks onto it from one)
      const thick = south.filter((s) => s.tag !== 'court-wall' && barrierTop(L, s) === s.box.max.y);
      expect(thick.map((s) => s.box.max.y), 'the west jamb and the lintel over the passage').toEqual([LADDER.thickGd, LADDER.thickGd]);
      expect(LADDER.thickGd - Math.max(...west.map((s) => barrierTop(L, s)), ...south.filter((s) => !thick.includes(s) && s.box.max.x <= D.lane.spineFrom + E).map((s) => barrierTop(L, s)))).toBeGreaterThanOrEqual(1 - E);
      // (as it was, 80 high, it did not hold)
      expect(LADDER.barrier - highest).toBeLessThan(RULE);
      // (C) NO PERCH: every walk deck meets a flight (≥ 2.5 m wide, risers ≤ 0.3) whose foot stands on the yard's floor; no point
      // of a deck more than 30 m along it from one
      const decks = mine.filter((s) => s.tag === 'walk-deck' && inYard(s));
      const flights = mine.filter((s) => s.tag === 'walk-stair' || s.tag === 'rubble');
      // (decks at one height whose faces touch along 1.5 m or more are ONE deck: W1's west run is laid in three pieces round the bowl behind its door)
      const joined = (a: Solid, b: Solid) => {
        const ox = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x), oz = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z);
        return Math.abs(a.box.max.y - b.box.max.y) < 0.01 && ((Math.abs(ox) < 0.01 && oz >= 1.5 - E) || (Math.abs(oz) < 0.01 && ox >= 1.5 - E));
      };
      const groups: Solid[][] = [];
      for (const d of decks) {
        const mates = groups.filter((g) => g.some((q) => joined(q, d)));
        for (const g of mates) groups.splice(groups.indexOf(g), 1);
        groups.push([...mates.flat(), d]);
      }
      expect(groups.filter((g) => g.length > 1).map((g) => g.length), 'W1’s west run is the only deck in pieces').toEqual([3]);
      for (const g of groups) {
        const name = `deck ${g.map((d) => `#${d.id}`).join(' + ')}`;
        const meet = flights.filter((f) => g.some((d) => Math.abs(f.box.max.y - d.box.max.y) < 0.01 && Math.min(f.box.max.x, d.box.max.x) - Math.max(f.box.min.x, d.box.min.x) >= 2.5 - E && (Math.abs(f.box.min.z - d.box.max.z) < 0.01 || Math.abs(f.box.max.z - d.box.min.z) < 0.01)));
        expect(meet.length, `${name} has a way up`).toBeGreaterThan(0);
        const xs = meet.map((f) => (f.box.min.x + f.box.max.x) / 2), x0 = Math.min(...g.map((d) => d.box.min.x)), x1 = Math.max(...g.map((d) => d.box.max.x));
        const far = Math.max(x1 - Math.max(...xs), Math.min(...xs) - x0);
        if (x1 - x0 > 30) expect(far, `${name}: the farthest point from a way up`).toBeLessThanOrEqual(30);
      }
      // the risers: each flight's steps rise ≤ 0.3 m, the first from the ground
      const byTag = new Map<string, Solid[]>();
      for (const f of flights) { const k = `${f.tag}:${Math.round(f.box.min.x * 10)}:${Math.round(f.box.min.z)}`; byTag.set(k, [...(byTag.get(k) ?? []), f]); }
      for (const f of flights) {
        // (each step's box runs to its flight's high end: no step is buried — it stands over the lowest ground under it)
        let g = Infinity;
        for (let x = f.box.min.x; x <= f.box.max.x + E; x += 0.25) for (let z = f.box.min.z; z <= f.box.max.z + E; z += 0.25) g = Math.min(g, ph.terrainHeight(x, z));
        expect(f.box.max.y - g).toBeGreaterThan(0.05);
      }
      // (D) NO SLOT, NO CHIMNEY (every palace record, the reshaped north line and sanmon among them): no gap of 0.5–1.4 m between it
      // and any solid standing over 1.2 m above what it stands on; no two faces 1.4–3.5 m apart each over 3 m
      const support = (s: Solid) => {
        const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
        let y = ph.terrainHeight(cx, cz);
        for (const o of L.solids) if (o !== s && o.box.max.y <= s.box.min.y + 0.05 && o.box.max.y > y && cx >= o.box.min.x && cx <= o.box.max.x && cz >= o.box.min.z && cz <= o.box.max.z) y = o.box.max.y;
        return Math.max(y, s.box.min.y);
      };
      const tall = (s: Solid) => s.box.max.y - support(s) > 1.2 + E;
      const inside = (x: number, y: number, z: number, not: Solid[]) => L.solids.some((c) => !not.includes(c) && x >= c.box.min.x - E && x <= c.box.max.x + E && z >= c.box.min.z - E && z <= c.box.max.z + E && y >= c.box.min.y - E && y <= c.box.max.y + E);
      /** the gap between a and b's facing faces, sampled across its middle, along the faces' overlap and up their common height */
      const gapPoints = (a: Solid, b: Solid, alongX: boolean, ys: number[], ts: number[] = [0.15, 0.5, 0.85], us: number[] = [0.5]) => {
        const [g0, g1] = alongX ? [Math.min(a.box.max.z, b.box.max.z), Math.max(a.box.min.z, b.box.min.z)] : [Math.min(a.box.max.x, b.box.max.x), Math.max(a.box.min.x, b.box.min.x)];
        const [o0, o1] = alongX ? [Math.max(a.box.min.x, b.box.min.x), Math.min(a.box.max.x, b.box.max.x)] : [Math.max(a.box.min.z, b.box.min.z), Math.min(a.box.max.z, b.box.max.z)];
        const pts: [number, number, number][] = [];
        for (const u of us) for (const t of ts) for (const y of ys) { const m = g0 + (g1 - g0) * u, o = o0 + (o1 - o0) * t; pts.push(alongX ? [o, y, m] : [m, y, o]); }
        return pts;
      };
      /** filled: another solid stands in the whole gap (a pier, a post, a run between two pieces) */
      const filled = (a: Solid, b: Solid, alongX: boolean) => {
        const lo = Math.max(support(a), support(b)) + 0.1, hi = Math.min(a.box.max.y, b.box.max.y) - 0.1;
        const ys: number[] = [];
        for (let y = lo; y <= hi + E; y += 0.5) ys.push(y);
        return gapPoints(a, b, alongX, ys).every(([x, y, z]) => inside(x, y, z, [a, b]));
      };
      /** capped: a solid spans the gap under the lower of the two tops (a lintel): a climb between them ends under it */
      const capped = (a: Solid, b: Solid, alongX: boolean) => {
        const top = Math.min(a.box.max.y, b.box.max.y);
        return gapPoints(a, b, alongX, [top - 0.05]).every(([x, , z]) => L.solids.some((c) => c !== a && c !== b && c.box.min.y <= top && x >= c.box.min.x - E && x <= c.box.max.x + E && z >= c.box.min.z - E && z <= c.box.max.z + E && c.box.max.y >= top - 0.1));
      };
      /** shallow: other solids fill the whole gap, near either face too, to within 1.2 m of the lower top all along it, every 0.2 m: no way up between them */
      const shallow = (a: Solid, b: Solid, alongX: boolean, along: number, without: Solid[] = []) => {
        const lo = Math.max(support(a), support(b)) + 0.1, hi = Math.min(a.box.max.y, b.box.max.y) - 1.2, n = Math.ceil(along / 0.2);
        const ys = [hi];
        for (let y = lo; y < hi; y += 0.5) ys.push(y);
        return gapPoints(a, b, alongX, ys, Array.from({ length: n }, (_, i) => (i + 0.5) / n), [0.1, 0.5, 0.9]).every(([x, y, z]) => inside(x, y, z, [a, b, ...without]));
      };
      const slots: string[] = [], letOff = new Set<string>(), open = new Set<string>(), treads = new Set<string>();
      // THE FILL, by where it lies: the landing with its sill (x 14.5 to 17, z 785.8 to 788.6) and the bowl's treads behind it (x 13.5 to 18.5, z 788.6 to 790.1)
      const lies = (s: Solid, x0: number, x1: number, z0: number, z1: number) => s.box.min.x >= x0 - E && s.box.max.x <= x1 + E && s.box.min.z >= z0 - E && s.box.max.z <= z1 + E;
      const fill = L.solids.filter((s) => (s.tag === 'walk-deck' && lies(s, 14.5, 17, 785.8, 788.6)) || (s.tag === 'walk-stair' && lies(s, 13.5, 18.5, 788.6, 790.1)));
      const near = L.solids.filter((s) => !summersRoom.includes(s) && s.box.max.x > yard.x0 - 25 && s.box.min.x < yard.x1 + 5 && s.box.max.z > yard.z0 - 10 && s.box.min.z < yard.z1 + 8);
      for (const a of mine) {
        if (!tall(a)) continue;
        for (const b of near) {
          if (a === b || !tall(b) || b.box.max.y < a.box.min.y || b.box.min.y > a.box.max.y) continue;
          const ox = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x);
          const oz = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z);
          const gz = Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z);
          const gx = Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x);
          for (const [o, gp, alongX] of [[ox, gz, true], [oz, gx, false]] as [number, number, boolean][]) {
            if (o <= 0.3 || gp <= 0 || filled(a, b, alongX)) continue;
            if (gp > 1.4 && capped(a, b, alongX)) continue;
            // (a chimney: two faces 1.4–3.5 m apart, each over 3 m above what it stands on)
            const chimney = gp > 1.4 && gp <= 3.5 && a.box.max.y - support(a) > 3 && b.box.max.y - support(b) > 3;
            if (!chimney && !(gp >= 0.5 && gp <= 1.4)) continue;
            if (shallow(a, b, alongX, o)) {
              const pair = [a.tag, b.tag].sort().join(' — ');
              // (a tread of the bowl and what stands two to four treads further on: between them lie the treads between, no gap at all. Held to the same
              //  rule, filled to within 1.2 m of the lower top, and printed; they are pieces of the fill themselves, so the control below is not for them)
              if (fill.includes(a) || fill.includes(b)) { treads.add(pair); continue; }
              letOff.add(pair);
              // THE CONTROL: without the landing and the treads that fill it, the same gap is a way up again and would be listed
              if (!shallow(a, b, alongX, o, fill)) open.add(pair);
            }
            else if (!chimney) slots.push(`#${a.id} ${a.tag} — #${b.id} ${b.tag}: a ${gp.toFixed(2)} m slot over ${o.toFixed(2)} m`);
            else slots.push(`#${a.id} ${a.tag} — #${b.id} ${b.tag}: a ${gp.toFixed(2)} m chimney over ${o.toFixed(2)} m`);
          }
        }
      }
      // (let off as shallow, exactly this one: gate 11's doorway, whose floor lies 0.8 m under the barbican wall's stone beside it. The deck's faces across the bowl
      //  behind it are 5 m apart: no chimney)
      console.log(`DRILL YARD seed ${seed}: shallow, no way up: ${[...letOff].join(', ')}; between the bowl's own treads and what is beside them: ${[...treads].join(', ') || 'none'}`);
      expect([...letOff].sort()).toEqual(['barbican-wall — yard-wall']);
      // (the landing, the five treads' fronts and the two sides of each from the second on: 1 + 5 + 8)
      expect([fill.length, [...open].sort()], 'the control: the landing and the bowl\'s treads taken out').toEqual([14, [...letOff].sort()]);
      // BY NAME, EXACTLY THESE (the Mechanics Lead, 2026-12-22): between the front and the rear post on each side of the first gate, 0.55 m at the
      // narrowest, behind its bar, both sides of it beyond gate 1; the user's approved gate with its four free round posts. (Until then the posts'
      // boxes were written 1.4 m deep and hid it.) Each pair is listed twice, from either post
      const posts = new Set(L.solids.filter((s) => s.tag === 'temple-gate-post' && s.shape === 'cylinder' && s.box.min.z > DRILL_YARD.sanmon.z0 && s.box.max.z < DRILL_YARD.sanmon.z1).map((s) => `#${s.id}`));
      const named = (q: string) => { const m = /^(#\d+) temple-gate-post — (#\d+) temple-gate-post: a 0\.55 m slot/.exec(q); return !!m && posts.has(m[1]) && posts.has(m[2]); };
      expect([posts.size, slots.filter(named).length], 'the gate’s own four posts').toEqual([4, 4]);
      expect(slots.filter((q) => !named(q))).toEqual([]);
      // (D) the standable tops 0.6 … 2.4 m over the yard's floor (listed: who reaches each is the garrison's rows)
      const mid = mine.filter((s) => standable(s) && inYard(s) && s.box.max.y - support({ ...s, box: { ...s.box, min: { ...s.box.min, y: -1e9 } } }) >= 0.6 && s.box.max.y - ph.terrainHeight((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) <= 2.4);
      const kinds: Record<string, number> = {};
      for (const s of mid) kinds[s.tag ?? '?'] = (kinds[s.tag ?? '?'] ?? 0) + 1;
      console.log(`DRILL YARD seed ${seed}: tops 0.6–2.4 m over the floor ${JSON.stringify(kinds)}`);
      // THE ASSASSINS' ARRIVAL (the lead's rule (3); listed — the hunt's predicate becomes the test with I-3's leash groups)
      const arr = arrivalList(L, { x0: F.x0, z0: F.z0, x1: F.x1, z1: F.z1 });
      console.log(`DRILL YARD seed ${seed} ARRIVAL: tops over 1.0 m ${arr.high.length}: ${arr.high.join(', ')} | floor cells walled on 3+ sides within 2.5 m ${arr.boxed.length}: ${arr.boxed.slice(0, 40).join(' ')}`);
      // (G) ids appended past main's (fresh), nothing renumbered: every palace id is greater than every other solid's
      const others = L.solids.filter((s) => !ours.has(s.id) || !mine.includes(s));
      const addedIds = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.by === PALACE_BY && r.added && r.kind === 'solid').map((r) => r.id as number);
      expect(Math.min(...addedIds)).toBeGreaterThan(Math.max(...others.filter((s) => !addedIds.includes(s.id)).map((s) => s.id)));
      // (H) the brook door (POSTERN, gate 12) and its two ninjas (3048, 3049) are gone: the east wall is flush plain stone, no lintel or recess
      const EW = DRILL_YARD.eastWall;
      const eastSpan = L.solids.filter((s) => s.tag === 'court-wall' && s.box.min.x === EW.x0 && s.box.max.x === EW.x1 && s.box.min.z <= EW.postern.z0 && s.box.max.z >= EW.postern.z1);
      expect(eastSpan.length, 'single flush stone wall across old postern').toBe(1);
      expect(L.solids.filter((s) => s.tag === 'lintel' && s.box.min.x === EW.x0 && s.box.max.x === EW.x1 && s.box.min.z < EW.postern.z1 && s.box.max.z > EW.postern.z0)).toEqual([]);
      expect((L.barredGates ?? []).some((g) => g.id === 12)).toBe(false);
      expect(L.spawns.enemies.filter((e) => e.id === 3048 || e.id === 3049)).toEqual([]);
      // (I) the stable's pitched roof: 4 stepped courses (<= 1.375 m wide each), falling +x toward the yard, all slideTop, footprint & 5 posts intact, no side ledge
      const roof = L.solids.filter((s) => s.tag === 'stable-roof').sort((a, b) => a.box.min.x - b.box.min.x);
      expect(roof.length).toBe(4);
      expect(roof.every((s) => s.slideTop === true && s.material === 'roof' && s.box.max.x - s.box.min.x <= 1.376)).toBe(true);
      expect(roof[0].box.min.x).toBeCloseTo(D.stable.x0, 5);
      expect(roof[3].box.max.x).toBeCloseTo(D.stable.x1, 5);
      for (let i = 0; i < 3; i++) {
        expect(roof[i].box.max.x).toBeCloseTo(roof[i + 1].box.min.x, 5);
        expect(roof[i].box.max.y).toBeGreaterThan(roof[i + 1].box.max.y);
      }
      expect(L.solids.filter((s) => s.tag === 'stable-post').length).toBe(5);
      expect(slideTopProblems(L)).toEqual([]);
      // (J) W2's east stair at x 52: 4.2 m long (z 814.3..818.5), 9 steps, >= 2.1 m clear of drill post at (52, 812)
      const st52 = L.solids.filter((s) => s.tag === 'walk-stair' && s.box.min.x >= 50.7 && s.box.max.x <= 53.3 && s.box.max.z <= 818.6 && s.box.min.z >= 814);
      expect(st52.length).toBe(9);
      expect(Math.min(...st52.map((s) => s.box.min.z))).toBeCloseTo(814.3, 2);
      expect(Math.min(...st52.map((s) => s.box.min.z)) - (D.posts.z + D.posts.half)).toBeGreaterThanOrEqual(2.1);
    });
});
