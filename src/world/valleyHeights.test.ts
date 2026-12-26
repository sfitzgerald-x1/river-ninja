// THE NEW VALLEY's THREE CRESTS OVER WHERE HE STANDS (the lead's rule, 2026-12-22): the cliff's edge, the ridge beside the climb and the
// rock face by the landing each stand 9.5 m over the highest place he can stand within 55 m (the real player's longest jump with
// Phase is 38.5 m on the level, 45 m from 12 m up; + 4.5 m), and no place he gets to is more than 12 m over one of them within 70 m.
// (THE FORTRESS HILL north of z 712, 105 m, and its pinnacle at (127, 159, 708) stand over the ridge and are not counted: a cliff of 25 m
// all round, no way up it known; named to the lead and on the movement audit's list.)
// WHERE HE CAN STAND: ground by the motor's own rule, and tops of solids that do not shed him. Counted whether or not a route to it
// is known, but for the crest's far side.
// And THE HILLSIDE east of the climb (`valleyHillside.ts`): nowhere to stand on it; the real player, dropped along it or running at it,
// comes off it on the climb's side, never over the ridge.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { longForm } from './journey/mode';
import { NORTH_LIFT } from './northLift';
import { dropsHeld } from './valleyDrops';
import { VALLEY_GORGE, inGorge } from './valleyGorge';
import { VALLEY_HILLSIDE, VALLEY_HILLSIDE_OF } from './valleyHillside';
import { rockRow } from './valleyRock';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 3];
const [OVER, NEAR, HIGH, FAR] = [9.5, 55, 12, 70];
/** the fortress hill's own ground and its pinnacle at (127, 159, 708): no way up it known (above) */
const FORTRESS_HILL = 100;
type P = { x: number; y: number; z: number; k: string };

describe('the new valley: its crests over every place he can stand', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const lv = buildJourney(seed);
      const hf = new Heightfield(lv.terrain);
      const L = NORTH_LIFT.z;
      const K = NORTH_LIFT.climb;
      const G = VALLEY_GORGE;
      const bad: string[] = [];
      const note = (s: string) => bad.length < 60 && bad.push(s);
      const p = (n: P) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.k}`;
      const S: P[] = [];
      for (let z = 590; z < 749; z += 1) for (let x = -90; x <= 136; x += 1) if (!inGorge(x, z) && realStandable(hf, x, z)) S.push({ x, y: hf.height(x, z), z, k: '' });
      for (const s of lv.solids) {
        const { min, max } = s.box;
        if (s.slideTop || s.tag === 'trunk' || max.x < -90 || min.x > 136 || max.z < 590 || min.z > 749 || max.y > 200 || Math.min(max.x - min.x, max.z - min.z) < 0.5) continue;
        for (const x of [min.x, (min.x + max.x) / 2, max.x]) for (const z of [min.z, (min.z + max.z) / 2, max.z]) S.push({ x, y: max.y, z, k: ` #${s.id} ${s.tag ?? s.material}` });
      }
      const out: string[] = [];
      const check = (name: string, crest: [number, number, number][], from: P[]) => {
        let least = Infinity;
        let at = '';
        for (const [x, y, z] of crest)
          for (const n of from) {
            const d = Math.hypot(n.x - x, n.z - z);
            if (d <= FAR && n.y > y + HIGH) note(`${name}: ${p(n)} stands ${(n.y - y).toFixed(1)} m over (${x}, ${z}), ${d.toFixed(0)} m off`);
            if (d <= NEAR && y - n.y < least) (least = y - n.y), (at = `(${x}, ${y.toFixed(1)}, ${z}) over ${p(n)}`);
          }
        out.push(`${name} ${least.toFixed(2)} m [${at}]`);
        expect(least, `${name}: ${at}`).toBeGreaterThanOrEqual(OVER);
      };
      // (the cliff, but for the climb and the river's gorge, from the maze's side)
      const edge: [number, number, number][] = [];
      // Across D5 the heightfield is the tunnel floor; the continuous solid roof carries the original crest.
      const lip = lv.solids.filter(s => s.tag?.startsWith('winter-cave-') && s.box.min.z <= L && s.box.max.z >= L);
      for (let x = -44; x <= 134; x += 2) if (!(x >= K.x0 && x <= K.x1) && !inGorge(x, L)) {
        const y = Math.max(hf.height(x, L), ...lip.filter(s => x >= s.box.min.x && x <= s.box.max.x).map(s => s.box.max.y));
        edge.push([x, y, L - 2]);
      }
      check('the cliff', edge, S.filter((n) => n.z < L - 1 && n.x > -46 && n.x < 112 && n.y < 74));
      // (the ridge, from the climb and the hillside east of it)
      const ridge: [number, number, number][] = [];
      for (let z = G.z0; z <= G.knife.z1; z += 2) ridge.push([G.knife.at[2][0], hf.height(G.knife.at[2][0], z), z]);
      check('the ridge beside the climb', ridge, S.filter((n) => n.x > 96 && n.x < 128 && n.z >= L && n.z < 711 && n.y < FORTRESS_HILL));
      // (the rock face, from the landing, the lookout and the road round its west end)
      const rock: [number, number, number][] = [];
      for (let x = 14; x <= G.west - 2; x += 2) {
        let y = -Infinity;
        let at = 0;
        for (let z = rockRow(x) - 2; z <= rockRow(x) + 10; z += 0.5) if (hf.height(x, z) > y) (y = hf.height(x, z)), (at = z);
        rock.push([x, y, at]);
      }
      const landing = S.filter((n) => n.z >= L && n.x > -30 && n.x <= G.west && n.z < (n.x > 12 ? rockRow(n.x) - 1 : 690));
      const torii = (n: P) => / torii/.test(n.k);
      // (THE WINTER SHURIKEN PERCH #-3403 winter-find-top, 29.75 m across and 6.53 m under (14, 89.3, 684): Mechanics Lead ruling on
      //  Movement Audit 5129d08fd — 0/9,000 crossed across alone (5k), standing (2k), and launched (2k); 0 enemies within 90 m; 0 cap
      //  touches within 3.6 m of #5793's 89.70 m top, feet 3.81–4.80 m under top at closest approach. Pinned below by distance & height.)
      const winterPerch = (n: P) => / winter-find-/.test(n.k);
      check('the rock face', rock, landing.filter((n) => !torii(n) && !winterPerch(n)));
      for (const n of landing.filter(winterPerch)) {
        for (const [x, y, z] of rock) {
          const d = Math.hypot(n.x - x, n.z - z);
          if (d <= NEAR) {
            expect(d, `winter-find-top distance to (${x}, ${z})`).toBeGreaterThanOrEqual(24.5);
            expect(y - n.y, `winter-find-top height under (${x}, ${y.toFixed(1)}, ${z})`).toBeGreaterThanOrEqual(6.4);
          }
        }
      }
      // (THE TORII on the road, 17 m off its open west end, is reported, not held to the rule: the journey's stables step makes its posts
      // shed him, and then no number is left here. The real player, with every ability, got onto the crest from it in none of the
      // movement audit's 42,000 tries)
      let gate = Infinity;
      let gateAt = '';
      for (const [x, y, z] of rock) for (const n of landing) if (torii(n) && Math.hypot(n.x - x, n.z - z) <= NEAR && y - n.y < gate) (gate = y - n.y), (gateAt = `(${x}, ${y.toFixed(1)}, ${z}) over ${p(n)}`);
      if (gate < Infinity) out.push(`from the torii ${gate.toFixed(2)} m [${gateAt}]`);

      // THE SHELF: level, no lip before the lookout; behind it the snow bank, to the figures, no steeper than he walks (50°;
      // from 1.25 m inside the cliff's edge and the gorge's rim: nearer, the slope is read across their faces)
      const F = NORTH_LIFT.shelf;
      const B = NORTH_LIFT.bank;
      const over = (x: number, z: number): number => B.over[(z - B.z0) / 2]?.[(x - B.x0) / 2] ?? 0;
      for (let x = B.x0 - 1; x <= F.x1 - 1.25; x += 0.25) for (let z = L + 1.25; z <= B.z0 + 8; z += 0.25) if (hf.slopeDeg(x, z) > 48) note(`the snow bank is ${hf.slopeDeg(x, z).toFixed(0)}° steep at (${x}, ${z})`);
      for (let x = F.x0; x <= F.x1; x += 2) for (let z = L; z <= F.flat; z += 2) if (Math.abs(hf.height(x, z) - F.y - over(x, z)) > 0.06) note(`the lookout's shelf stands at ${hf.height(x, z).toFixed(2)} at (${x}, ${z})`);

      // THE HILLSIDE
      const V = VALLEY_HILLSIDE;
      const rec = VALLEY_HILLSIDE_OF.get(lv)!;
      expect(rec, 'the hillside step ran').toBeTruthy();
      if (rec.standing.length) note(`on the hillside: ${rec.standing.join(', ')}`);
      let top = -Infinity;
      for (let z = V.z0; z <= V.z1 + 1; z += 0.125)
        for (let x = 113; x <= V.x1; x += 0.125) {
          const y = hf.height(x, z);
          // (from 103 up it is the old hill's own top, 24 m and more over all he gets to below it)
          if (y > 103 || !realStandable(hf, x, z)) continue;
          top = Math.max(top, y);
          if (y > 80.5) note(`he stands on the hillside at (${x}, ${y.toFixed(1)}, ${z})`);
        }
      const spots: [number, number][] = [];
      for (let z = V.z0 + 1; z <= V.z1; z += seed === 1 ? 2 : 6) for (let x = 117; x <= 129; x += 3) if (hf.height(x, z) < 110) spots.push([x, z]);
      // (the pinnacle at (127, 159, 708) stands in the slope: not from inside it, but close along its foot, where the slope meets a sheer face)
      for (let z = 703; z <= V.z1; z += 1) for (const x of [122.5, 123.2, 123.6, 123.9]) spots.push([x, z]);
      for (const h of dropsHeld(lv, spots, 112, 80.6, [105, 688])) note(h);
      // (and running or jumping off it at the ridge: he comes down on the climb's side)
      const sim = new Sim(lv);
      const body = createPlayer({ spawn: { x: 105, y: 112, z: 688 }, yaw: 0 });
      sim.add(body);
      let runs = 0;
      for (let z = V.z0 + 2; z <= G.knife.z1; z += seed === 1 ? 2 : 6)
        for (const x of [117, 121, 125])
          for (const jump of [false, true]) {
            body.respawn({ x, y: hf.height(x, z) + 0.6, z }, sim.context(emptyInput(), FIXED_DT));
            Object.assign(body.body.vel, { x: -12.5, y: 0, z: 0 });
            runs++;
            for (let t = 0; t < 240; t++) {
              const input = { ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: -Math.PI / 2 } as ReturnType<typeof emptyInput>;
              input.down = { ...input.down, forward: true, sprint: true };
              if (jump && (t === 1 || t === 30)) (input.pressed = { ...input.pressed, jump: true }), (input.down.jump = true);
              sim.step(input, FIXED_DT);
              if (body.pos.x < G.knife.at[2][0]) {
                note(`from the hillside at (${x}, ${z})${jump ? ', jumping,' : ''} he is over the ridge at (${body.pos.x.toFixed(1)}, ${body.pos.y.toFixed(1)}, ${body.pos.z.toFixed(1)})`);
                break;
              }
            }
          }
      console.log(`HEIGHTS seed ${seed}: ${out.join('; ')}; hillside: ${rec.edited.length} vertices, highest place left ${top.toFixed(1)}, ${spots.length} drops, ${runs} runs at the ridge; ${bad.length} faults`);
      expect(bad).toEqual([]);
    }, 1_200_000);
});
