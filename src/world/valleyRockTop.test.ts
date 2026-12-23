// THE ROCK BESIDE THE STABLES' FORTRESS WALL is no step up to it (the lead, 2026-12-22): within reach of the wall nothing he can stand on or hang
// from lies less than 8.2 m under its top (92), so nothing over 83.8. On the finished level, seeds 1 to 3, over the rock face (`valleyRock.ts`) and the
// gorge's rib beside the tower (`valleyGorge.ts`), x 45 … 61, z 709 … 749:
//  - THE HEIGHTS: no ground over 83.8 the real player could stand on but under a slide-off stone; no other solid's top there;
//  - THE STONES, each hit itself (`capDrops`), and THE BARE ROCK between and beside them on a grid of its own, still, moving, and with his double jump and
//    dash after the touch: not one tick on his feet, no hang, no spent move given back;
//  - THE CONTROL: with the rib's top as plain rock the same drops see him stand on it.
// Reported, not judged here: how often a body that falls onto the rock with its moves left gets from there onto the wall's own top (the wall's cap).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Box3 } from '../core/math';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { capDrops, DROP_FROM, realPlayer } from './realTries.testkit';
import { VALLEY_GORGE } from './valleyGorge';
import { VALLEY_ROCK } from './valleyRock';

const WALL = 92;
const LIMIT = WALL - 8.2;
const AREA = { x0: 45, x1: 61, z0: 709, z1: 749 };
const R = 0.35;
const T = 3_600_000;
const OWN = (tag?: string) => tag === VALLEY_ROCK.cap.tag || tag === VALLEY_GORGE.rib.tag;
/** the wall itself, its towers and the coping on them */
const FORT = (tag?: string) => /^(curtain|fortress-coping)/.test(tag ?? '');
/** on the wall's own top or hanging from its edge (feet 1.8 m under it), or on its tower: the wall's cap is there for that, not this rock */
const ofTheWall = (L: Level, q: { x: number; y: number; z: number }) => q.y > WALL - 2.2 && L.solids.some((s) => FORT(s.tag) && s.box.max.y > WALL - 1 && q.x > s.box.min.x - 0.75 && q.x < s.box.max.x + 0.75 && q.z > s.box.min.z - 0.75 && q.z < s.box.max.z + 0.75);
const inArea = (q: { x: number; z: number }) => q.x > AREA.x0 - 1 && q.x < AREA.x1 + 1 && q.z > AREA.z0 - 1 && q.z < AREA.z1;
const stonesOf = (L: Level) => L.solids.filter((s) => OWN(s.tag) && s.box.max.x > AREA.x0 && s.box.min.x < AREA.x1 && s.box.max.z > AREA.z0 && s.box.min.z < AREA.z1);
/** the stones in the area, in slices of at most 1.5 m */
const slices = (L: Level): Box3[] =>
  stonesOf(L).flatMap(({ box: b }) => {
    const z0 = Math.max(b.min.z, AREA.z0);
    const [nx, nz] = [Math.ceil((b.max.x - b.min.x) / 1.5 - 1e-6), Math.ceil((b.max.z - z0) / 1.5 - 1e-6)];
    const [dx, dz] = [(b.max.x - b.min.x) / nx, (b.max.z - z0) / nz];
    return Array.from({ length: nx * nz }, (_, k) => {
      const [i, j] = [k % nx, Math.floor(k / nx)];
      return { min: { x: b.min.x + dx * i, y: b.min.y, z: z0 + dz * j }, max: { x: b.min.x + dx * (i + 1), y: b.max.y, z: z0 + dz * (j + 1) } };
    });
  });

/** the landing south of the rock, where he comes from */
const homeOf = (hf: Heightfield) => ({ x: VALLEY_GORGE.west - 3, y: hf.height(VALLEY_GORGE.west - 3, 690), z: 690 });
/** THE ROCK's SOUTHERN CORNER, 43 m and more from the wall (the lead's yes by name, 2026-12-22): two slide-off stones and the ground can hold a falling body
 *  between them there, not on its feet, until the game frees it within 2 s, back to the landing. No step toward the wall; named here and in `valleyRock.test.ts` */
const corner = (q: { x: number; y: number; z: number }) => q.x > 48 && q.x < 57 && q.z > 700.5 && q.z < 707 && q.y > 84 && q.y < 88;
/** the real player let fall every `step` m over everything in the area that is higher than the limit */
function grid(L: Level, step: number) {
  const hf = new Heightfield(L.terrain);
  const home = homeOf(hf);
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
  const { p } = realPlayer(sim);
  const near = L.solids.filter((s) => s.box.max.x > AREA.x0 - 3 && s.box.min.x < AREA.x1 + 3 && s.box.max.z > AREA.z0 - 3 && s.box.min.z < AREA.z1 + 3);
  const under = (x: number, z: number) => {
    let [y, fort] = [Math.max(...[-R, 0, R].flatMap((a) => [-R, 0, R].map((b) => hf.height(x + a, z + b)))), false];
    for (const { box: b, tag } of near) if (x > b.min.x - R && x < b.max.x + R && z > b.min.z - R && z < b.max.z + R) (y = Math.max(y, b.max.y)), (fort ||= FORT(tag));
    return { y, fort };
  };
  const out = { places: 0, falls: 0, unclear: 0, onWall: 0, returned: 0, stuck: new Map<string, number>(), inCorner: 0, backTo: new Map<string, number>(), highest: -Infinity, faults: [] as string[] };
  let back = false;
  sim.events.on('playerReturned', (e) => void (back = e.reason === 'unstuck'));
  for (let x = AREA.x0; x <= AREA.x1; x += step)
    for (let z = AREA.z0; z < AREA.z1; z += step) {
      const here = under(x, z);
      if (here.y <= LIMIT || here.fort) continue;
      out.places++;
      for (const how of ['still', 'moving', 'jump and dash'] as const)
        for (let d = 0; d < (how === 'still' ? 1 : 4); d++) {
          const yaw = (d * Math.PI) / 2;
          const v = how === 'moving' ? 10 : 0;
          const from = { x: x - Math.sin(yaw) * v * 0.086, y: 0, z: z - Math.cos(yaw) * v * 0.086 };
          from.y = Math.max(here.y, under(from.x, from.z).y) + DROP_FROM;
          p.respawn({ ...from }, sim.context(emptyInput(), FIXED_DT));
          if (Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z) > 0.01) { out.unclear++; continue; }
          // (he has stood on the landing: that is his last safe ground, not where the fall before this one ended)
          p.respawn({ ...home }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
          Object.assign(p.pos, from);
          (p.body as unknown as { kickBaseY: number }).kickBaseY = from.y;
          p.body.airJumpAvailable = p.body.airDashAvailable = true;
          Object.assign(p.vel, { x: Math.sin(yaw) * v, y: v ? -14 : 0, z: Math.cos(yaw) * v });
          const moves = how === 'jump and dash';
          if (!moves) p.body.airJumpAvailable = p.body.airDashAvailable = false;
          out.falls++;
          let [at, jumped, dashed, bad] = [-1, false, false, ''];
          back = false;
          for (let k = 0; k < 480 && !bad; k++) {
            const input = emptyInput();
            const a = moves && at >= 0 ? k - at : -1;
            if (a >= 0 && a < 90) {
              input.cameraYaw = yaw;
              input.move = { x: 0, y: 1 };
              input.down = { ...input.down, forward: true, sprint: true, jump: a < 40 };
              input.pressed = { ...input.pressed, jump: a === 0, dodge: a === 10 };
            }
            const was = { ...p.pos };
            sim.step(input, FIXED_DT);
            const q = p.pos;
            if (back) {
              // (stuck for 2 s, not on his feet, and put back to where he came from: no foothold; reported by its place)
              const at0 = `(${was.x.toFixed(1)}, ${was.y.toFixed(1)}, ${was.z.toFixed(1)})`;
              out.returned++;
              out.stuck.set(at0, (out.stuck.get(at0) ?? 0) + 1);
              if (corner(was)) out.inCorner++;
              const to = `(${q.x.toFixed(0)}, ${q.y.toFixed(0)}, ${q.z.toFixed(0)})`;
              out.backTo.set(to, (out.backTo.get(to) ?? 0) + 1);
              if (Math.hypot(q.x - home.x, q.z - home.z) > 3 || Math.abs(q.y - home.y) > 1.5 || !corner(was)) bad = `stuck at ${at0}, put back to (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
              break;
            }
            out.highest = Math.max(out.highest, q.y);
            const feet = p.body.grounded || p.body.mode === 'ledgeHang';
            if (feet && ofTheWall(L, q)) { out.onWall++; break; }
            if (feet && q.y > LIMIT && inArea(q)) bad = `${p.body.mode === 'ledgeHang' ? 'hangs' : 'on his feet'} at (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
            else if (q.y > LIMIT && ((!moves || jumped) && p.body.airJumpAvailable || (!moves || dashed) && p.body.airDashAvailable)) bad = 'a spent move given back';
            jumped ||= moves && at >= 0 && !p.body.airJumpAvailable;
            dashed ||= moves && at >= 0 && !p.body.airDashAvailable;
            if (at < 0 && q.y <= under(q.x, q.z).y + 0.06) at = k + 1;
            if (q.y < LIMIT - 1.5) break;
          }
          if (bad) out.faults.push(`${how}${how === 'still' ? '' : ` ${d * 90}°`} over (${x}, ${z}): ${bad}`);
        }
    }
  return out;
}

describe("the rock beside the stables' fortress wall", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: nothing to stand on or hang from within 8.2 m of the wall's top`, () => {
      const L = buildJourney(seed);
      const hf = new Heightfield(L.terrain);
      const top = Math.max(...L.solids.filter((s) => FORT(s.tag) && s.box.max.x > AREA.x0 && s.box.min.x < AREA.x1 && s.box.min.z < 753 && s.box.max.z > AREA.z1).map((s) => s.box.max.y));
      expect(top, "the wall's top").toBeCloseTo(WALL, 1);
      const sheds = L.solids.filter((s) => s.slideTop).map((s) => s.box);
      const capped = (x: number, z: number) => sheds.some((c) => x > c.min.x - R && x < c.max.x + R && z > c.min.z - R && z < c.max.z + R && c.max.y > hf.height(x, z));
      // THE HEIGHTS, 5 m of the wall's approach at a time
      const bad: string[] = [];
      for (let z0 = AREA.z0; z0 < AREA.z1; z0 += 5) {
        let [rock, stand, at] = [-Infinity, -Infinity, ''];
        for (let z = z0; z < Math.min(z0 + 5, AREA.z1); z += 0.25)
          for (let x = AREA.x0; x <= AREA.x1; x += 0.25) {
            const y = hf.height(x, z);
            rock = Math.max(rock, y);
            if (y > stand && realStandable(hf, x, z) && !capped(x, z)) (stand = y), (at = `(${x}, ${z})`);
          }
        console.log(`ROCK TOP seed ${seed}, z ${z0} … ${z0 + 5}: the bare rock up to ${rock.toFixed(1)}; the highest he could stand ${stand.toFixed(1)} at ${at}, ${(WALL - stand).toFixed(1)} m under the wall's top`);
        if (stand > LIMIT) bad.push(`he could stand at ${at}, ${stand.toFixed(1)}`);
      }
      for (const s of L.solids) if (!s.slideTop && !FORT(s.tag) && s.box.max.y > LIMIT && s.box.min.y < WALL && s.box.max.x > AREA.x0 && s.box.min.x < AREA.x1 && s.box.max.z > AREA.z0 && s.box.min.z < AREA.z1) bad.push(`${s.tag ?? s.material} #${s.id}, top ${s.box.max.y.toFixed(1)}, is not slide-off`);
      expect(bad).toEqual([]);

      // THE STONES
      const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const home = homeOf(hf);
      const caps = slices(L);
      let wallTicks = 0;
      const man = realPlayer(sim).p;
      const on = capDrops(sim, man, caps, seed === 1 ? 4 : 2, (q) => { const wall = ofTheWall(L, q); if (wall && (man.body.grounded || man.body.mode === 'ledgeHang')) wallTicks++; return q.y > LIMIT && inArea(q) && !wall; }, { grid: 0.75, back: { from: home, ok: (q) => (q.y < LIMIT && q.z < AREA.z1) || ofTheWall(L, q) } });
      const least = on.pieces.reduce((m, q) => (q.hits < m.hits ? q : m));
      console.log(`ROCK TOP STONES seed ${seed}: ${stonesOf(L).length} stones in ${caps.length} slices, the least hit ${least.hits} times; ${on.drops} drops, ${on.touched} touched, ${on.doubles} double jumps, put back ${on.rescued} times; ${on.footholds.length} footholds; highest ${on.highest.toFixed(1)}; ${on.faults.length} faults`);
      console.log(`ROCK TOP WALL seed ${seed}: after a fall onto the stones he is on the wall's own top, or hangs from its edge, for ${wallTicks} ticks in all; put back to ${[...on.backAt].map(([k, n]) => `${k} ×${n}`).join(' ')}`);
      for (const e of on.elsewhere) console.log(`ROCK TOP ELSEWHERE seed ${seed}: ${e}`);

      // THE BARE ROCK
      const g = grid(L, 0.5);
      console.log(`ROCK TOP BARE seed ${seed}: ${g.places} places every 0.5 m, ${g.falls} falls (${g.unclear} with no clear start), put back ${g.returned} times, ${g.onWall} came onto the wall's own top; highest ${g.highest.toFixed(1)}; ${g.faults.length} faults`);
      console.log(`ROCK TOP STUCK seed ${seed}: ${[...g.stuck].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, n]) => `${k} ×${n}`).join(' ')}`);
      console.log(`ROCK TOP HELD seed ${seed}: ${g.inCorner} of ${g.returned} in the named corner; put back to ${[...g.backTo].map(([q, n]) => `${q} ×${n}`).join(' ') || 'nowhere'}`);
      expect(g.falls).toBeGreaterThan(1000);
      // (one that slid all the way to the southern corner is not free again within the 7 s a drop is watched: printed, no fault)
      const late = on.faults.filter((f) => {
        const q = /still not at rest after 7 s: \(([-\d.]+), ([-\d.]+), ([-\d.]+)\), (\w+)/.exec(f);
        return !!q && (corner({ x: +q[1], y: +q[2], z: +q[3] }) || (q[4] === 'ground' && +q[2] < LIMIT));
      });
      for (const f of late) console.log(`ROCK TOP LATE seed ${seed}: ${f}`);
      expect(late.length).toBeLessThan(10);
      expect([...on.faults.filter((f) => !late.includes(f)).slice(0, 12), ...g.faults.slice(0, 12)]).toEqual([]);
    }, T);

  it("the control, seed 1: with the rib's top as plain rock he is seen standing on it", () => {
    const L = buildJourney(1);
    const plain = { ...L, solids: L.solids.map((s) => (s.tag === VALLEY_GORGE.rib.tag ? { ...s, slideTop: false } : s)) };
    const g = grid(plain, 1);
    console.log(`ROCK TOP CONTROL seed 1: ${g.faults.length} of ${g.falls} falls, the first: ${g.faults.slice(0, 3).join('; ')}`);
    expect(g.faults.some((f) => f.includes('on his feet'))).toBe(true);
  }, T);
});
