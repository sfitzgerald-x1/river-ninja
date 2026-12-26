// NO PROUD LIP: a piece whose top stands a hair (up to 5 cm) over the ground beside it is a trap for a body SET DOWN there (an
// arrival, a respawn): its feet are put on the ground, a corner of it is inside the piece, and the first tick pushes it out — half a
// metre, at the head of the moat's stairs (found by the arrival sweep of the white assassins' courts). Round every built piece of
// the palace, every 5 cm, up to a body's width outside its edge: no body set down on the ground is moved more than 5 cm in two ticks.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney } from '../../ascent/journey';
import { STRETCH_OF } from '../../stretch';
import { PALACE_BY } from './kit';
import { asBuilt } from './lift.testkit';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = { timeout: 1_800_000 };
const R = 0.35, H = 1.7, LIP = 0.05, MOVED = 0.05;

// BY NAME, THE GARDEN's FLAT PIECES: slabs, steps and bridge ends that lie up to 5 cm proud of the lawn. The real player ran over their edges in eight headings (26 Dec): never
// stopped, and his longest sideways step was the same as on plain ground 3 m beside them. Whoever is SET DOWN across one is still pushed off it, so no shrine may stand on one (asked below).
const GARDEN_FLATS = new Set(['border-bridge', 'court-stair', 'forecourt-floor', 'garden-bridge', 'garden-step-stone']);

describe('no proud lip on the palace’s pieces', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, T, () => {
      const L = asBuilt(() => buildJourney(seed)), ph = new PhysicsWorld(L);
      const mine = new Set((STRETCH_OF.get(L)!.replaced ?? []).filter((r) => r.kind === 'solid' && r.by === PALACE_BY && !r.removed).map((r) => r.id));
      const bad: string[] = [];
      let tried = 0;
      for (const s of L.solids) {
        if (!mine.has(s.id) || s.slideTop) continue;
        const b = s.box, seen = new Set<string>();
        const at = (x: number, z: number) => {
          const g = ph.groundHeight(x, z, b.max.y + 0.3).y, over = b.max.y - g;
          if (!(over > 0.001 && over <= LIP)) return;
          const key = `${x.toFixed(2)},${z.toFixed(2)}`;
          if (seen.has(key) || !ph.isFree(box3(x - R, g + LIP + 0.01, z - R, x + R, g + H, z + R))) return;
          seen.add(key);
          tried++;
          const body = { pos: { x, y: g, z }, vel: { x: 0, y: -1, z: 0 }, radius: R, height: H } as Parameters<PhysicsWorld['moveAndCollide']>[0];
          for (let i = 0; i < 2; i++) { body.vel.x = body.vel.z = 0; body.vel.y = -1; ph.moveAndCollide(body, 1 / 60); }
          const d = Math.hypot(body.pos.x - x, body.pos.z - z);
          if (d > MOVED) bad.push(`#${s.id} ${s.tag} (top ${b.max.y.toFixed(3)}, ${(over * 100).toFixed(1)} cm proud) at (${x.toFixed(2)}, ${g.toFixed(2)}, ${z.toFixed(2)}): ${(d * 100).toFixed(1)} cm`);
        };
        for (let d = 0.02; d < R; d += 0.05) {
          for (let x = b.min.x - d; x <= b.max.x + d; x += 0.05) { at(x, b.min.z - d); at(x, b.max.z + d); }
          for (let z = b.min.z - d; z <= b.max.z + d; z += 0.05) { at(b.min.x - d, z); at(b.max.x + d, z); }
        }
      }
      // BY NAME, EXACTLY THESE TEN (the lead's ruling): the hall's drawbridge deck stands 1–2 mm proud of the garden's ground at one
      // corner of its east end. Its height is the hall's own floor (the hall's fights are measured on it), and no arrival of 52,812 in
      // the garden met it. OUT when arrivals ask the physics where a body rests: from then on this count must be 0
      const known = (q: string) => /^#\d+ bridge \(top 68\.000, 0\.[12] cm proud\)/.test(q);
      // (the drawbridge went with the old garden: with the Garden of the Four Seasons built there is none, and nothing is let through)
      expect(bad.filter(known).length, 'the drawbridge’s corner').toBe(TEMPLE_COURT_ON.on ? 0 : 10);
      const all = bad.length;
      const flat = (q: string) => TEMPLE_COURT_ON.on && GARDEN_FLATS.has(q.split(' ')[1]);
      bad.splice(0, bad.length, ...bad.filter((q) => !known(q) && !flat(q)));
      const byPiece = new Map<string, number>();
      const piece = (q: string) => q.slice(0, q.indexOf(' (top'));
      for (const q of bad) byPiece.set(piece(q), (byPiece.get(piece(q)) ?? 0) + 1);
      console.log(`LIPS seed ${seed}: ${L.solids.filter((s) => mine.has(s.id) && !s.slideTop).length} pieces, ${L.solids.filter((s) => mine.has(s.id) && s.box.min.z > 833 && s.box.max.z < 897 && !s.slideTop).length} of them in the garden (of ${L.solids.filter((s) => s.box.min.z > 833 && s.box.max.z < 897 && s.box.min.x > -70 && s.box.max.x < 124 && !s.slideTop).length} there); ${tried} places beside a lip of up to ${LIP * 100} cm, ${all} pushed over ${MOVED * 100} cm, ${bad.length} of them not named: ${[...byPiece].map(([k, n]) => `${k} ×${n}`).join(' | ')}`);
      expect([...byPiece.keys()], bad.slice(0, 3).join('; ')).toEqual([]);
      const shrines = L.checkpoints.filter((c) => c.shrine && c.pos.z > 780 && c.pos.z < 962);
      expect(shrines.length, shrines.map((c) => c.name).join(', ')).toBeGreaterThanOrEqual(3); // (the sanmon's, the garden gate's and the forecourt's)
      console.log(`LIPS shrines seed ${seed}: ${shrines.map((c) => c.name).join(', ')}`);
      for (const c of shrines) {
        const y = ph.groundHeight(c.pos.x, c.pos.z, c.pos.y + 0.5).y, body = { pos: { x: c.pos.x, y, z: c.pos.z }, vel: { x: 0, y: -1, z: 0 }, radius: R, height: H } as Parameters<PhysicsWorld['moveAndCollide']>[0];
        for (let i = 0; i < 2; i++) { body.vel.x = body.vel.z = 0; body.vel.y = -1; ph.moveAndCollide(body, 1 / 60); }
        expect(Math.hypot(body.pos.x - c.pos.x, body.pos.z - c.pos.z), `set down at the ${c.name}`).toBeLessThan(MOVED);
      }
    });
});
