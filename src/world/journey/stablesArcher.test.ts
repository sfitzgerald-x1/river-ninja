// THE ARCHER ON THE HAY BARN (./stables.ts) NEVER KNOWS A PLAYER IS CROSSING (the Lead's ruling, 2026-12-22: "He doesn't notice the
// player at the jump or the landing: 20 of 20 crossings, including one where the player falls and tries again"). The real archer on the
// finished level, with the rock face; the player's body is carried along each crossing (the broken bridge is not built yet: its
// halves change nothing he could see it by), from the far rim over the gorge to the landing and on along the trail to the ronin.
// Then the other way about: walking the road he watches, he is noticed — so the first rows are not passed by a sleeping archer.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { arena } from '../../mechanics/archer/testkit';
import { buildJourney } from '../ascent/journey';
import { longForm } from './mode';
import { groundAt, STABLES, STABLES_ARCHER } from './stables';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 1_800_000;
const FAR = { x: 100, z: 691 };
const LAND = { x: 57, z: 691 };
/** the trail from the landing to the ronin (the trail coder's map v9) */
const TRAIL: [number, number][] = [[57, 691], [50, 689], [44.5, 686], [40, 681], [36.5, 676.5]];

// (AT REST while the archer is out: the four gatekeepers hold the yard instead (gatekeepers.ts), the barn has moved and its roof is no
// place to stand. Back with him: STABLES_ARCHER.on)
for (const seed of SEEDS)
  describe.skipIf(!STABLES_ARCHER.on)(`the archer on the barn, seed ${seed}`, () => {
    let L: Level;
    let h: (x: number, z: number) => number;
    const shipped = STABLES_ARCHER.on;
    beforeAll(() => {
      STABLES_ARCHER.on = true;
      try {
        L = buildJourney(seed);
      } finally {
        STABLES_ARCHER.on = shipped;
      }
      h = groundAt(L);
    }, T);
    const rig = (at: Vec3) => {
      const spawn = L.spawns.enemies.find((e) => e.id === STABLES.archer)!;
      const w = arena([structuredClone(spawn)], at, { level: { ...L, spawns: { ...L.spawns, enemies: [] } }, player: 'stub' });
      const a = w.archers[0];
      let worst = 0;
      let state = '';
      /** the player's body carried along `path` at `speed`, for as long as it takes */
      const carry = (path: Vec3[], speed: number) => {
        for (let k = 1; k < path.length; k++) {
          const [p, q] = [path[k - 1], path[k]];
          const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
          const n = Math.max(1, Math.round(d / speed / FIXED_DT));
          for (let i = 1; i <= n; i++) {
            const pos = w.player.pos as Vec3;
            pos.x = p.x + ((q.x - p.x) * i) / n;
            pos.y = p.y + ((q.y - p.y) * i) / n;
            pos.z = p.z + ((q.z - p.z) * i) / n;
            Object.assign(w.player.vel, { x: ((q.x - p.x) / d) * speed || 0, y: 0, z: ((q.z - p.z) / d) * speed || 0 });
            w.step();
            const m = a.debug().meter;
            if (m > worst) worst = m;
            if (a.awareness() !== 'unaware' && !state) state = `${a.awareness()} with him at (${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`;
          }
        }
      };
      return { w, a, carry, get worst() { return worst; }, get state() { return state; } };
    };
    const arc = (from: Vec3, to: Vec3, up: number, n = 24): Vec3[] => Array.from({ length: n + 1 }, (_, k) => { const t = k / n; return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t + 4 * up * t * (1 - t), z: from.z + (to.z - from.z) * t }; });
    const on = (x: number, z: number): Vec3 => ({ x, y: h(x, z), z });

    it('20 of 20 crossings, a fall and a second try among them: he stays unaware and never draws', () => {
      const bad: string[] = [];
      let worst = 0;
      for (let k = 0; k < 20; k++) {
        const side = ((k % 5) - 2) * 0.9;
        const up = 1.5 + (k % 4) * 1.8; // (a plain jump … a double jump and both Phase steps)
        const speed = [8.5, 12.5, 16][k % 3];
        const from = on(FAR.x, FAR.z + side);
        const to = on(LAND.x, LAND.z + side);
        const r = rig(on(FAR.x + 10, FAR.z));
        r.carry([on(FAR.x + 10, FAR.z), from], speed);
        if (k % 5 === 4) {
          // he falls short, lies in the water, is set back on the far rim, and tries again
          const mid = { x: 74, y: 61, z: 691 };
          r.carry(arc(from, mid, 6), speed);
          r.carry([mid, { ...mid, x: 74.5 }], 1);
          r.carry([from, { ...from, x: from.x + 0.5 }], 1);
        }
        r.carry(arc(from, to, up), speed);
        r.carry(TRAIL.map(([x, z]) => on(x, z)), k % 2 ? 12.5 : 8.5);
        worst = Math.max(worst, r.worst);
        if (r.state || r.w.releases().length || r.worst > 0) bad.push(`crossing ${k} (up ${up}, ${speed} m/s): ${r.state || `meter ${r.worst.toFixed(2)}`}, ${r.w.releases().length} arrows`);
      }
      console.log(`STABLES ARCHER seed ${seed}: ${20 - bad.length} of 20 crossings unnoticed; his meter at most ${worst.toFixed(2)}`);
      expect(bad).toEqual([]);
    }, T);

    it('from the lookout and all along the landing side he is not noticed either', () => {
      const r = rig(on(54, 662));
      r.carry([on(54, 662), on(46, 668), on(52, 676), on(55, 685), on(52, 692), on(47, 688)], 8.5);
      expect([r.state, r.worst]).toEqual(['', 0]);
    }, T);

    it('on the road he watches, a runner is noticed: the archer is awake', () => {
      const r = rig(on(26, 742));
      r.carry([on(26, 742), on(26, 716), on(21, 705), on(26, 716), on(26, 740)], 8.5);
      expect(r.state).not.toBe('');
    }, T);
  });
