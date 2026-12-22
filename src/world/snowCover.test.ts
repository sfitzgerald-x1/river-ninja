// THE COVER ROCKS on the built journey: they hide what the trail coder's list says, and nobody stands on one (the real
// player, with and without Phase). Seed 1; JOURNEY_LONG=1: seeds 1–3.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { rig } from '../mechanics/player/testkit';
import { phaseKit } from '../mechanics/player/jumpkit';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { coverStrips, SNOW_COVER, SNOW_COVER_OF } from './snowCover';
import { slideTopProblems } from './slideTop';
import { STRETCH_OF } from './stretch';

const SEEDS = longForm() ? [1, 2, 3] : [1];
/** who is hidden, and from where (the trail coder's list, stretched x / z) */
const NEAR_DECK = { x0: 88, z0: 689, x1: 102, z1: 693 };
const LANDING = { x0: 58, z0: 688, x1: 62, z1: 694 };
const BLUE3 = { x: 8, z: 669.9 };
const STABLES = { x: -6, z: 688 };
const SHRINE2 = { x: -13.5, z: 640.5 };
/** the two ronins below the cliff: neither sees a player at shrine 2 from anywhere within `r` of his post */
const POSTS = [{ x: -37.8, z: 633.7, r: 6 }, { x: 0.5, z: 622, r: 6 }];

for (const seed of SEEDS)
  describe(`the cover rocks, seed ${seed}`, () => {
    const L = buildJourney(seed);
    const hf = new Heightfield(L.terrain);
    const ph = new PhysicsWorld(L);
    const ids = SNOW_COVER_OF.get(L)!;
    const of = (n: number) => ids.get(n)!.map((id) => L.solids.find((q) => q.id === id)!);
    const floor = (x: number, z: number) => ph.groundHeight(x, z, hf.height(x, z) + 3).y;

    it('are built as drawn: recorded, narrow, touching, inside their outlines, and slide-off by the level’s own rules', () => {
      const all = [...ids.values()].flat();
      const added = (STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.kind === 'solid' && q.added && q.by === SNOW_COVER.by).map((q) => q.id);
      expect([...added].sort()).toEqual([...all].sort());
      expect(ids.size).toBe(7);
      for (const r of SNOW_COVER.rocks) {
        const s = of(r.n);
        const a = (r.turn * Math.PI) / 180;
        expect(new Set(s.map((q) => q.group)).size).toBe(1);
        expect(L.solids.filter((q) => q.group === s[0].group).length).toBe(s.length);
        for (const q of s) {
          for (const x of [q.box.min.x, q.box.max.x]) for (const z of [q.box.min.z, q.box.max.z]) {
            const [dx, dz] = [x - r.x, z - r.z];
            expect(Math.abs(dx * Math.cos(a) + dz * Math.sin(a)), `rock ${r.n}`).toBeLessThanOrEqual(r.long / 2 + 0.01);
            expect(Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)), `rock ${r.n}`).toBeLessThanOrEqual(r.wide / 2 + 0.01);
          }
        }
        expect(coverStrips(r).length).toBe(s.length);
      }
      expect(slideTopProblems(L).filter((p) => all.some((id) => p.includes(`solid ${id} `) || p.includes(`#${id}`)))).toEqual([]);
      // (nothing else within a slot's width of a rock)
      const crowd: string[] = [];
      for (const id of all) {
        const b = L.solids.find((q) => q.id === id)!.box;
        for (const o of L.solids) {
          if (all.includes(o.id) || o.box.max.y < b.min.y + 1.2 || o.box.min.y > b.max.y) continue;
          const d = Math.hypot(Math.max(o.box.min.x - b.max.x, b.min.x - o.box.max.x, 0), Math.max(o.box.min.z - b.max.z, b.min.z - o.box.max.z, 0));
          if (d > 1e-6 && d < 1.4) crowd.push(`#${id} and #${o.id} ${o.tag}: ${d.toFixed(2)} m`);
        }
      }
      expect(crowd).toEqual([]);
    });

    it('hide the blue warrior from the crossing, the stables’ shrine from the blue warrior, and shrine 2 from both ronins', () => {
      const seen: string[] = [];
      const look = (name: string, from: { x0: number; z0: number; x1: number; z1: number }, to: { x: number; z: number }) => {
        let n = 0;
        let bad = 0;
        const y1 = floor(to.x, to.z);
        for (let x = from.x0; x <= from.x1 + 1e-9; x += 1) for (let z = from.z0; z <= from.z1 + 1e-9; z += 1) {
          // (on the deck or the rim: over the gorge there is no place to look from)
          const y0 = ph.groundHeight(x, z, 80).y;
          if (y0 < 70) continue;
          for (const h of [1.6, 1.2, 0.5]) for (const dx of [-0.4, 0, 0.4]) {
            n++;
            // (to the edges of his body too, either way across)
            if (ph.lineOfSight({ x, y: y0 + 1.6, z }, { x: to.x + dx, y: y1 + h, z: to.z }) || ph.lineOfSight({ x, y: y0 + 1.6, z }, { x: to.x, y: y1 + h, z: to.z + dx })) bad++;
          }
        }
        if (bad) seen.push(`${name}: ${bad} of ${n} lines clear`);
        expect(n, name).toBeGreaterThan(100);
        return n;
      };
      const n = look('blue 3 from the near deck', NEAR_DECK, BLUE3) + look('blue 3 from the landing', LANDING, BLUE3);
      const eye = { x: BLUE3.x, y: floor(BLUE3.x, BLUE3.z) + 1.6, z: BLUE3.z };
      const chest = { x: STABLES.x, y: floor(STABLES.x, STABLES.z) + 1.2, z: STABLES.z };
      if (ph.lineOfSight(eye, chest)) seen.push('the stables’ shrine from blue 3’s eyes');
      let m = 0;
      for (const q of POSTS) {
        let bad = 0;
        let own = 0;
        for (let dx = -q.r; dx <= q.r; dx += 1) for (let dz = -q.r; dz <= q.r; dz += 1) {
          if (Math.hypot(dx, dz) > q.r) continue;
          const from = { x: q.x + dx, y: floor(q.x + dx, q.z + dz) + 1.6, z: q.z + dz };
          for (const h of [1.6, 1.2, 0.5]) for (const s of [-0.35, 0, 0.35]) {
            own++;
            if (ph.lineOfSight(from, { x: SHRINE2.x + s, y: floor(SHRINE2.x, SHRINE2.z) + h, z: SHRINE2.z })) bad++;
          }
        }
        m += own;
        if (bad) seen.push(`shrine 2 from the ronin at (${q.x}, ${q.z}): ${bad} of ${own} lines clear`);
      }
      console.log(`COVER seed ${seed}: ${n + 1 + m} sight lines; ${seen.length ? seen.join('; ') : 'none clear'}`);
      expect(seen).toEqual([]);
    });

    it('nobody stands on one: run at from eight sides with every jump, he ends on the snow', () => {
      const on: string[] = [];
      const alone = (l: Level) => Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });
      for (const phase of [false, true]) for (const r of SNOW_COVER.rocks) {
        const tops = of(r.n);
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const [x, z] = [r.x + Math.sin(a) * 9, r.z + Math.cos(a) * 9];
          const g = rig({ x, y: floor(x, z), z }, { yaw: a + Math.PI, level: alone, ...(phase ? { combat: phaseKit() } : {}) });
          let stood = 0;
          for (let i = 0; i < 260; i++) {
            const d = Math.hypot(g.p.pos.x - r.x, g.p.pos.z - r.z);
            const yaw = Math.atan2(r.x - g.p.pos.x, r.z - g.p.pos.z);
            const press: Action[] = [];
            if (g.p.motor.grounded && d < 4.2) press.push('jump');
            else if (!g.p.motor.grounded && g.p.vel.y < 1 && i % 3 === 0) press.push('jump');
            if (g.p.motor.mode === 'ledgeHang') press.push('jump');
            if (phase && !g.p.motor.grounded && i % 25 === 0) press.push('ability3');
            // (let go of the stick once he is over it: does he stay?)
            g.step({ yaw, down: d < 0.6 ? [] : ['forward', 'sprint', ...(g.p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: press });
            const over = tops.some((q) => g.p.pos.x > q.box.min.x && g.p.pos.x < q.box.max.x && g.p.pos.z > q.box.min.z && g.p.pos.z < q.box.max.z && g.p.pos.y > q.box.max.y - 0.1);
            if (over && g.p.motor.grounded) stood++;
          }
          if (stood > 30) on.push(`rock ${r.n} from ${k * 45}°${phase ? ' (Phase)' : ''}: ${stood} ticks`);
        }
      }
      expect(on).toEqual([]);
    }, 600_000);
  });
