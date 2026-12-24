// THE FORTRESS's STABLES (./stables.ts; the user: "The village in front of the fortress should be more of a stable"), on the
// finished journey against the same build with the step off. Seeds 1-3; 1-12 in the long form.
//  - only what the step records has changed, and every removed id is left unused;
//  - three houses gone, two kept under new names, the shed on level ground; nothing stands in the rock face's strip; no gap that
//    holds a body; no roof within reach of the fortress wall's top;
//  - THE ARCHER (2209) on his board: both watch points in range and in view from anywhere on it (36 m and 50.7 m from the old
//    tower, beyond his 30 m); once the rock face stands, no line to the landing, the lookout, or the ronin's ground
//    (PENDING until then: only the rock hides them); blue 3 and camp 4 out of his range;
//  - the real player walks the road from the torii to the gate, and in and out of the paddock.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { ShrineTracker, shrinesOf } from '../../game/resume';
import { ARCHER } from '../../mechanics/shared/tuning';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { driveRoute } from '../../poc/world/routeDriver';
import { buildJourney } from '../ascent/journey';
import { KIT_PHASE } from '../relief';
import { STRETCH_OF } from '../stretch';
import { longForm } from './mode';
import { STABLES, STABLES_ARCHER, STABLES_OF, STABLES_ON, groundAt } from './stables';
import { YARD_GROVE_ON } from './yardGrove';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const SHIPPED = STABLES_ARCHER.on;
const make = (seed: number, on: boolean, archer = true, grove = true): Level => {
  const planted = YARD_GROVE_ON.on;
  STABLES_ON.on = on;
  STABLES_ARCHER.on = archer;
  YARD_GROVE_ON.on = planted && grove;
  try {
    return buildJourney(seed);
  } finally {
    STABLES_ON.on = true;
    STABLES_ARCHER.on = SHIPPED;
    YARD_GROVE_ON.on = planted;
  }
};
/** the rock face's strip, foot to foot 10 m (World Terrain's): its centre lines */
const ROCK: [number, number][][] = [[[58, 703], [12, 684]], [[53, 703], [53, 749]]];
const gapXZ = (a: Box3, b: Box3) => Math.hypot(Math.max(a.min.x - b.max.x, b.min.x - a.max.x, 0), Math.max(a.min.z - b.max.z, b.min.z - a.max.z, 0));
const toLine = (b: Box3, [[ax, az], [cx, cz]]: [number, number][]) => {
  let m = Infinity;
  for (let i = 0; i <= 400; i++) {
    const x = ax + ((cx - ax) * i) / 400;
    const z = az + ((cz - az) * i) / 400;
    m = Math.min(m, Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)));
  }
  return m;
};

for (const seed of SEEDS)
  describe(`the stables, seed ${seed}`, () => {
    let now: Level;
    /** without the stables and with them, both without the grove west of the yard: it keeps clear of the yard's buildings, so it stands
     *  elsewhere where there are none. Built up here: two levels take longer than a row's own 30 s on GitHub */
    let bare: { was: Level; now: Level };
    let R: NonNullable<ReturnType<typeof STABLES_OF.get>>;
    let mine: Solid[];
    let h: (x: number, z: number) => number;
    beforeAll(() => {
      now = make(seed, true);
      bare = { was: make(seed, false, true, false), now: make(seed, true, true, false) };
      R = STABLES_OF.get(now)!;
      const ids = new Set(R.added.map((q) => q.id));
      mine = now.solids.filter((s) => ids.has(s.id));
      h = groundAt(now);
      const spread = (x0: number, z0: number, x1: number, z1: number) => { let lo = Infinity, hi = -Infinity; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) (lo = Math.min(lo, h(x, z))), (hi = Math.max(hi, h(x, z))); return `${lo.toFixed(2)}…${hi.toFixed(2)}`; };
      console.log(`STABLES seed ${seed}: ground under the shed ${spread(39, 723, 45, 729)}, the yard ${spread(20, 700, 36, 722)}, the paddock ${spread(-12, 696, 2, 720)}, z 720…746 east of the road ${spread(29, 720, 47, 746)}; ${R.removed.length} solids gone, ${R.added.length} added; the archer at (${R.archer.x}, ${R.archer.y.toFixed(2)}, ${R.archer.z})`);
    }, T);

    it('only what the step records has changed; removed ids stay unused', () => {
      const { was, now } = bare, R = STABLES_OF.get(now)!;
      const rec = STRETCH_OF.get(now)!.replaced!.filter((q) => q.by === 'the stables');
      const named = (kind: string) => new Set(rec.filter((q) => q.kind === kind).map((q) => q.id));
      for (const [kind, key] of [['solid', 'solids'], ['decor', 'decor'], ['zone', 'zones'], ['checkpoint', 'checkpoints']] as const) {
        // (what the hunt's step adds after this one is numbered past our own additions: the same pieces, their ids moved up by as many)
        const added = rec.filter((q) => q.kind === kind && q.added).map((q) => Number(q.id));
        const first = added.length ? Math.min(...added) : Infinity;
        const touched = new Set(rec.filter((q) => q.kind === kind && !q.added).map((q) => q.id));
        const list = (l: Level) => l[key] as { id: number }[];
        const mineToo = new Set(added);
        const kept = list(now).filter((q) => !touched.has(q.id) && !mineToo.has(q.id)).map((q) => ({ ...q, id: q.id < first ? q.id : q.id - added.length }));
        expect(kept, key).toEqual(list(was).filter((q) => !touched.has(q.id)));
        expect(new Set(list(now).map((q) => q.id)).size, `${key}: every id once`).toBe(list(now).length);
      }
      const n = named('enemy');
      expect([...n]).toEqual([STABLES.archer]);
      expect(now.spawns.enemies.filter((e) => !n.has(e.id))).toEqual(was.spawns.enemies.filter((e) => !n.has(e.id)));
      const left = new Set(now.solids.map((s) => s.id));
      expect(R.removed.filter((id) => left.has(id))).toEqual([]);
      expect(new Set(now.solids.map((s) => s.id)).size).toBe(now.solids.length);
      expect(now.terrain).toEqual(was.terrain);
      expect(now.paths).toEqual(was.paths);
      const lamps = now.decor.filter((d) => d.kind === 'stoneLantern' && Math.abs(d.pos.x - 25) < 6 && Math.abs(d.pos.z - 711) < 6).map((d) => [d.pos.x, d.pos.z]);
      expect(lamps, 'the lantern off the road').toEqual([STABLES.lantern.to]);
    });

    it('the houses: three gone, two kept under new names, the shed whole and on level ground', () => {
      const tags = (t: string) => now.solids.filter((s) => s.leg === 4 && s.tag === t);
      for (const t of ['lodging', 'bell-tower', 'storehouse', 'teahouse', 'farm-thatch']) expect(tags(t).map((s) => s.id), t).toEqual([]);
      for (const t of ['stable-long', 'stable-barn', 'stable-shed', 'stable-lookout']) expect(tags(t).length, t).toBe(1);
      const shed = tags('stable-shed')[0];
      expect(now.solids.filter((s) => s.group === shed.group && s.leg === 4 && s.tag === 'village-roof').length).toBe(5);
      expect(R.shedGround.max - R.shedGround.min, "the ground's spread under the shed").toBeLessThan(0.6);
    });

    it('nothing of ours stands in the rock face\'s strip, or leaves a gap that holds a body', () => {
      const roofs = now.solids.filter((s) => s.leg === 4 && s.tag === 'village-roof' && s.box.min.z > 690 && s.box.max.z < 745);
      const strip = [...mine, ...roofs].filter((s) => ROCK.some((l) => toLine(s.box, l) < 5 + 1.4)).map((s) => `#${s.id} ${s.tag} ${Math.min(...ROCK.map((l) => toLine(s.box, l) - 5)).toFixed(2)} m from its foot`);
      expect(strip).toEqual([]);
      const slots: string[] = [];
      for (const s of mine)
        for (const o of now.solids) {
          if (o === s || (s.group !== undefined && s.group === o.group && s.leg === o.leg) || (s.tag === 'stable-fence' && o.tag === 'stable-fence') || s.tag === 'stable-lookout') continue;
          const g = gapXZ(s.box, o.box);
          // (hay pushed right up against a fence leaves no slot: touching only, not a centimetre off it)
          if (g < 1e-6 && [s.tag, o.tag].sort().join() === 'stable-fence,stable-hay') continue;
          if (g < 1.4 && Math.min(s.box.max.y, o.box.max.y) - Math.max(s.box.min.y, o.box.min.y) > 0.4) slots.push(`#${s.id} ${s.tag} ↔ #${o.id} ${o.tag ?? o.material} ${g.toFixed(2)}`);
        }
      expect(slots).toEqual([]);
    });

    it("the finished rock face keeps clear of the houses: level ground 1.4 m round each roof", () => {
      const near: string[] = [];
      let least = Infinity;
      for (const r of now.solids.filter((q) => q.leg === 4 && q.tag === 'village-roof' && q.box.min.z > 690 && q.box.max.z < 745)) {
        const base = h((r.box.min.x + r.box.max.x) / 2, (r.box.min.z + r.box.max.z) / 2);
        for (let x = r.box.min.x - 6; x <= r.box.max.x + 6; x += 0.5) for (let z = r.box.min.z - 6; z <= r.box.max.z + 6; z += 0.5) {
          if (h(x, z) < base + 1.6) continue;
          const d = Math.hypot(Math.max(r.box.min.x - x, 0, x - r.box.max.x), Math.max(r.box.min.z - z, 0, z - r.box.max.z));
          least = Math.min(least, d);
          if (d < 1.4) near.push(`#${r.id} ${d.toFixed(2)} m from ground at ${h(x, z).toFixed(1)} (${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
      }
      console.log(`STABLES seed ${seed}: the nearest rising ground to a roof is ${Number.isFinite(least) ? least.toFixed(1) : 'over 6'} m away`);
      expect(near.slice(0, 6)).toEqual([]);
    });

    it("no roof, fence or cart brings the fortress wall's top within his reach", () => {
      const wall = now.solids.filter((s) => s.tag === 'curtain' || s.tag === 'curtain-tower');
      expect(wall.length).toBeGreaterThan(0);
      const tops = now.solids.filter((s) => s.leg === 4 && s.box.min.z > 690 && s.box.max.z < 745 && s.box.min.x > -14 && s.box.max.x < 48 && (/^stable/.test(s.tag ?? '') || s.tag === 'village-roof'));
      let worst = Infinity;
      for (const s of tops) for (const w of wall) worst = Math.min(worst, w.box.max.y - s.box.max.y - Math.max(0, KIT_PHASE.lip(gapXZ(s.box, w.box))));
      console.log(`STABLES seed ${seed}: the wall's top is ${worst.toFixed(2)} m beyond his highest reach from the stables`);
      expect(worst).toBeGreaterThan(0.8);
      const meet = { x: 48, z: 743.5 };
      for (const s of tops) expect(Math.hypot(Math.max(s.box.min.x - meet.x, 0, meet.x - s.box.max.x), Math.max(s.box.min.z - meet.z, 0, meet.z - s.box.max.z)), `#${s.id} ${s.tag} from where the rock meets the wall`).toBeGreaterThan(12);
    });

    // where he can stand: his board, and every place on the roof within 2.5 m of his post
    const eyes = (ph: PhysicsWorld) => {
      const out: { x: number; y: number; z: number }[] = [];
      for (let dx = -2.5; dx <= 2.5; dx += 0.5) for (let dz = -2.5; dz <= 2.5; dz += 0.5) {
        if (Math.hypot(dx, dz) > 2.5) continue;
        const y = ph.groundHeight(R.archer.x + dx, R.archer.z + dz).y;
        if (R.archer.y - y < 1.2) out.push({ x: R.archer.x + dx, y: y + 1.6, z: R.archer.z + dz });
      }
      return out;
    };
    // (at rest with him: STABLES_ARCHER)
    it.skipIf(!SHIPPED)('the archer: on his board, both watch points in range and in view from anywhere on it; clear of the shrine', () => {
      const e = now.spawns.enemies.find((q) => q.id === STABLES.archer)!;
      const ph = new PhysicsWorld(now);
      expect(e.pos).toEqual(R.archer);
      expect(ph.groundHeight(e.pos.x, e.pos.z).solid?.tag).toBe('stable-lookout');
      expect(e.watch!.map((p) => p.z)).toEqual([719, 738]);
      const L = STABLES.lookout;
      for (const w of e.watch!) for (const dx of [-L.hx, 0, L.hx]) for (const dz of [-L.hz, 0, L.hz]) {
        const eye = { x: e.pos.x + dx, y: e.pos.y + 1.6, z: e.pos.z + dz };
        const to = { x: w.x, y: h(w.x, w.z) + 1.2, z: w.z };
        expect(Math.hypot(to.x - eye.x, to.y - eye.y, to.z - eye.z)).toBeLessThan(ARCHER.maxRange - 0.5);
        expect(ph.lineOfSight(eye, to), `the road at z ${w.z} from (${dx}, ${dz})`).toBe(true);
      }
      expect(e.pos.y - h(20.6, 716), 'his height over the ground').toBeGreaterThan(2);
      const shrine = now.checkpoints.find((c) => c.name === 'Stables shrine')!;
      expect(Math.hypot(shrine.pos.x - e.pos.x, shrine.pos.z - e.pos.z)).toBeGreaterThan(ARCHER.maxRange);
    });

    it('the archer has no line to the landing, the lookout or the ground south of the rock face (it hides them); blue 3 and camp 4 are out of range', () => {
      // (the rock is there when the ground on its line stands well over the yard)
      const rock = Math.min(...[0.2, 0.4, 0.6, 0.8].map((t) => h(58 - 46 * t, 703 - 19 * t))) > h(28, 711) + 6;
      const ph = new PhysicsWorld(now);
      const spots: [string, { x: number; z: number }[]][] = [
        ['the landing', [[60, 691], [56, 691], [52, 691], [60, 695], [60, 687], [64, 691]].map(([x, z]) => ({ x, z }))],
        ['the lookout', [44, 48, 52, 56].flatMap((x) => [660, 665, 670, 675, 680].map((z) => ({ x, z })))],
        ['south of the rock face', [-3, 0, 3].flatMap((dx) => [-3, 0, 3].map((dz) => ({ x: 34.5 + dx, z: 678 + dz })))],
      ];
      const seen: string[] = [];
      for (const eye of eyes(ph)) for (const [name, pts] of spots) for (const p of pts) for (const up of [0.3, 1.2, 1.7, 3.5]) {
        if (ph.lineOfSight(eye, { ...p, y: h(p.x, p.z) + up })) seen.push(`${name} (${p.x}, ${p.z}) + ${up}`);
      }
      const uniq = [...new Set(seen)];
      console.log(`STABLES seed ${seed}: ${rock ? 'with the rock face' : "PENDING World Terrain's rock face"}: the archer sees ${uniq.length} of those points${uniq.length ? `: ${uniq.slice(0, 6).join('; ')}` : ''}`);
      if (rock) expect(uniq).toEqual([]);
      // (blue 3 and camp 4 stand west of the rock's end, in the open: out of his range, from anywhere he can stand)
      for (const [name, x, z] of [['blue 3', 8, 669.9], ['camp 4', -35, 677]] as const) expect(Math.hypot(x - R.archer.x, z - R.archer.z) - 2.5, name).toBeGreaterThan(ARCHER.maxRange);
    });

    it('the cover beside the trail: standable within enemy reach, and a crouching player behind it is hidden from the enemy it is for', () => {
      const L = now;
      const ph = new PhysicsWorld(L);
      const g = h;
      const foes: [number, number][][] = [[[8, 669.9]]];
      expect(STABLES.cover.length).toBe(foes.length);
      STABLES.cover.forEach(([tag, x0, z0, x1, z1], i) => {
        const c = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
        const s = L.solids.find((q) => q.tag === tag && Math.abs((q.box.min.x + q.box.max.x) / 2 - c.x) < 0.01)!;
        expect(s.slideTop, `${tag} is standable (structures are fair game)`).toBeFalsy();
        expect(s.box.max.y - g(c.x, c.z), `${tag} top stays within ground enemy reach (<= 2 m)`).toBeLessThanOrEqual(2.0);
        expect(Math.min(x1 - x0, z1 - z0)).toBeLessThanOrEqual(1.5);
        const near = L.solids.filter((o) => o !== s && Math.hypot(Math.max(s.box.min.x - o.box.max.x, o.box.min.x - s.box.max.x, 0), Math.max(s.box.min.z - o.box.max.z, o.box.min.z - s.box.max.z, 0)) < 1.4);
        expect(near.map((o) => `#${o.id} ${o.tag}`), `beside ${tag} ${i}`).toEqual([]);
        for (const [fx, fz] of foes[i]) {
          const d = Math.hypot(c.x - fx, c.z - fz);
          // (0.5 m behind the piece, on the line from the enemy through its middle)
          const out = Math.min((x1 - x0) / 2 / Math.max(1e-6, Math.abs(c.x - fx) / d), (z1 - z0) / 2 / Math.max(1e-6, Math.abs(c.z - fz) / d)) + 0.5;
          const p = { x: c.x + ((c.x - fx) / d) * out, z: c.z + ((c.z - fz) / d) * out };
          const eye = { x: fx, y: g(fx, fz) + 1.6, z: fz };
          for (const up of [0.3, 0.6, 1]) expect(ph.lineOfSight(eye, { ...p, y: g(p.x, p.z) + up }), `${tag} ${i} from (${fx}, ${fz}), ${up} m up`).toBe(false);
        }
      });
    }, T);

    it('no reeds stand in the yard, and no growth hides a player where none is drawn', () => {
      const yard = (p: { x: number; z: number }) => p.x > 5 && p.x < 40 && p.z > 694 && p.z < 730;
      expect(now.decor.filter((d) => d.kind === 'reeds' && yard(d.pos)).map((d) => d.id)).toEqual([]);
      expect(now.zones.filter((z) => z.tag === 'snow-reeds').map((z) => z.id)).toEqual([]);
      expect(now.decor.filter((d) => d.kind === 'reeds' && d.tag === 'snow' && d.leg === 4).map((d) => d.id)).toEqual([]);
    });

    it.skipIf(!SHIPPED)('the archer switched off: he is gone and nothing else has changed', () => {
      const L = make(seed, true, false);
      expect(L.spawns.enemies).toEqual(now.spawns.enemies.filter((e) => e.id !== STABLES.archer));
      for (const k of Object.keys(now) as (keyof Level)[]) if (k !== 'spawns') expect(L[k], `Level.${k}`).toEqual(now[k]);
    }, T);

    it('the names the player sees', () => {
      expect(now.checkpoints.some((c) => c.name === 'Village shrine')).toBe(false);
      expect(now.checkpoints.some((c) => c.name === 'Stables shrine')).toBe(true);
      expect(now.sections?.find((q) => q.id === 'leg4-village')?.name).toBe('Leg 4: the stables');
    });

    // (the shrine stands off the road, and an activate zone over the road arms it. The game's own tracker, on the level's own road)
    it('whoever runs or sprints up the road past the Stables shrine arms it, without a step aside', () => {
      const cp = now.checkpoints.find((c) => c.name === 'Stables shrine')!;
      const road = now.paths!.find((p) => p.id === 'village-road' && p.leg === 4)!.points.filter((p) => p.z >= 676 && p.z <= 704);
      expect(road.length).toBeGreaterThan(3);
      // (his nearest point to it on that road is too far off to arm it by itself: it is the zone that counts)
      expect(Math.min(...road.map((q) => Math.hypot(q.x - cp.pos.x, q.z - cp.pos.z)))).toBeGreaterThan(4);
      for (const sprint of [false, true]) {
        const sim = new Sim({ ...now, spawns: { ...now.spawns, enemies: [] } });
        const from = { x: 0, z: 676.5 };
        const p = createPlayer({ spawn: { ...from, y: sim.physics.groundHeight(from.x, from.z).y }, yaw: 0 });
        sim.add(p);
        const tracker = new ShrineTracker(shrinesOf(now), sim.physics);
        let armed: string | null = null, at = '';
        for (const to of [{ x: 0, z: 679 }, ...road.filter((q) => q.z > 680)])
          for (let k = 0; k < 600 && Math.hypot(to.x - p.pos.x, to.z - p.pos.z) > 0.8; k++) {
            sim.step(inp({ yaw: yawOf({ x: to.x - p.pos.x, y: 0, z: to.z - p.pos.z }), down: ['forward', ...(sprint ? ['sprint' as const] : [])] }), FIXED_DT);
            const c = tracker.step({ pos: p.pos, alive: p.alive(), grounded: p.view().grounded }, false);
            if (c && armed === null) (armed = c.name ?? ''), (at = `(${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
          }
        console.log(`STABLES seed ${seed}: ${sprint ? 'sprinting' : 'running'} up the road he arms ${armed ?? 'nothing'} at ${at}; he ends at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        expect(armed, sprint ? 'sprinting' : 'running').toBe('Stables shrine');
        expect(p.pos.z, 'he gets past it').toBeGreaterThan(700);
      }
    }, T);

    it('the real player walks from the torii to the gate, round the yard, and into the paddock and out', () => {
      const walk = (route: { x: number; z: number }[]) => {
        const sim = new Sim({ ...now, spawns: { ...now.spawns, enemies: [] } });
        const p = createPlayer({ spawn: { ...route[0], y: sim.physics.groundHeight(route[0].x, route[0].z).y }, yaw: 0 });
        sim.add(p);
        for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
        return driveRoute(sim, p, route as never, { legTimeout: 15 }).failure;
      };
      expect(walk([[0, 680], [0, 686], [8, 694], [20, 704], [26, 714], [26, 740]].map(([x, z]) => ({ x, z }))), 'the road').toBeNull();
      expect(walk([[22, 706], [29, 702], [35.5, 709], [35.5, 721], [29, 721], [24, 716]].map(([x, z]) => ({ x, z }))), 'the yard').toBeNull();
      expect(walk([[8, 700], [6.5, 710], [-2, 709], [-8, 716], [-8, 700], [-2, 708], [6.5, 710]].map(([x, z]) => ({ x, z }))), 'the paddock').toBeNull();
    }, T);
  });
