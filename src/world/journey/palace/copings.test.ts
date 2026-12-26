// THE COPINGS ON THE HIGH COURT WALLS (`copings.ts`): the walls' outline is unchanged, every rule for slide-off tops holds, and with the
// real player: nobody comes to rest on one, nobody pulls himself up onto a coped wall that he climbs without it, and its faces are still
// run along. The rows that compare with an uncoped palace leave the Garden of the Four Seasons out (it is only built on a coped one); every coping of the palace AS IT SHIPS
// is asked for and dropped on, but for the garden's own walls (`templeCourt.test.ts`). Seed 1; JOURNEY_LONG=1: seeds 1–3.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { terrainFromFn } from '../../../core/terrain';
import { rig } from '../../../mechanics/player/testkit';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { NORTH_LIFT_OF } from '../../northLift';
import { longForm } from '../mode';
import { COPING, COPINGS_OF, copable, GATE1_CAPS_OF } from './copings';
import { withoutSplinters } from './forecourt';
import { HALL_FIRST_ON } from './hallIsFirst';
import { LADDER } from './kit';
import { asBuilt } from './lift.testkit';
import { PALACE_STAGES } from './palace';
import { courtStands, TEMPLE_COURT_OF, TEMPLE_COURT_ON } from './templeCourt';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 1_800_000;
function built(seed: number, on: boolean): Level {
  const shipped = HALL_FIRST_ON.on, court = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = false; // (it needs the copings and brings the hall's move along: `palace.ts`)
  // (the hall before the lane, `moveHall`, runs after this stage and cuts, copes and raises walls of its own, so both sides of the comparison leave it out: its copings and pieces are tested in `hallFirst.test.ts`)
  HALL_FIRST_ON.on = false;
  PALACE_STAGES.copings = on;
  PALACE_STAGES.gorgeFill = false; // (built after the copings: `gorgeFill.test.ts`)
  PALACE_STAGES.hallRoof = false; // (the hall's roof changes six posts of its own: `hallRoof.test.ts`)
  PALACE_STAGES.outerWall = false; // (and the outer wall's: `fortressCap.test.ts`)
  PALACE_STAGES.gate1Tops = false; // (and gate 1's top five pieces: `gate1Top.test.ts`)
  PALACE_STAGES.lowWall = false; // (and the low yard wall's: `lowWall.test.ts`)
  PALACE_STAGES.barbicanWall = false; // (and the barbican wall's: `barbicanWall.test.ts`)
  try {
    return asBuilt(() => buildJourney(seed));
  } finally {
    HALL_FIRST_ON.on = shipped;
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = court;
    PALACE_STAGES.copings = true;
    PALACE_STAGES.hallRoof = true;
    PALACE_STAGES.gate1Tops = true;
    PALACE_STAGES.lowWall = true;
    PALACE_STAGES.barbicanWall = true;
    PALACE_STAGES.gorgeFill = true;
    PALACE_STAGES.outerWall = true;
  }
}
const pairs = (L: Level): { wall: Solid; cap: Solid }[] => {
  const by = new Map(L.solids.map((s) => [s.id, s]));
  // (gate 1's lintel and posts: gate1Top.test.ts)
  return [...COPINGS_OF.get(L)!].filter(([c]) => !GATE1_CAPS_OF.get(L)?.has(c)).map(([c, w]) => ({ cap: by.get(c)!, wall: by.get(w)! }));
};
/** the garden's own walls, z 833 to its inner wall: all that begins there but the audience hall's, in its south-west corner */
const ofGarden = ({ box: { min, max } }: Solid) => min.z >= 833 && min.z <= 897 && !(max.x <= -28 && max.z <= 853);
/** FOUR CAPS OF THE GARDEN'S OWN WITH NO CLEAR WAY OFF AT ONE CORNER, by part and place, exactly these: the three strips of the gatehouse's top where they meet the raised wall west of it, and the
 *  first piece of the hall's ice in its corner. KNOWN FAULTS of `templeCourt.ts`, not accepted ones: when they are mended there, take them out here. Any other cap still fails */
const NO_WAY_OFF = ['gatehouse (court-coping) at (-9.00, 897.50)', 'gatehouse (court-coping) at (-9.00, 897.50)', 'gatehouse (court-coping) at (-8.50, 898.75)', 'west ice (court-ice) at (-28.50, 833.00)'];
const exitsByPart = (L: Level, ph: PhysicsWorld) => capExitProblems(L, ph).map((q) => q.replace(/^solid (\d+) (\(.*?\)): .*? at (\(.*?\)) has no clear way off.*$/, (_, id, tag, at) => `${TEMPLE_COURT_OF.get(L)?.partOf.get(Number(id)) ?? `#${id}`} ${tag} at ${at}`));
const name = (q: { wall: Solid }) => `#${q.wall.id} ${q.wall.tag} x ${q.wall.box.min.x.toFixed(1)}…${q.wall.box.max.x.toFixed(1)} z ${q.wall.box.min.z.toFixed(1)}…${q.wall.box.max.z.toFixed(1)}`;

for (const seed of SEEDS)
  describe(`the copings on the high court walls, seed ${seed}`, () => {
    const L = built(seed, true);
    const bare = built(seed, false);
    const P = pairs(L);
    /** the palace as it ships, and its copings without the garden's (the low wall's and the barbican's: tests of their own) */
    const ships = asBuilt(() => buildJourney(seed));
    const Q = pairs(ships).filter(({ wall, cap }) => !ofGarden(wall) && COPING.of.has(wall.tag ?? '') && cap.box.max.y > COPING.over);
    const ph = new PhysicsWorld(ships);

    it('the walls look the same: each pair is the old wall’s own box, nothing else has moved, and the rules for slide-off tops hold', () => {
      const was = new Map(bare.solids.map((s) => [s.id, s]));
      console.log(`COPINGS seed ${seed}: ${P.length}: ${P.map((q) => `${name(q)} top ${q.cap.box.max.y}`).join(' | ')}`);
      expect(P.length).toBeGreaterThan(0);
      for (const { wall, cap } of P) {
        const old = was.get(wall.id)!;
        expect([cap.tag, cap.material, cap.slideTop, wall.slideTop]).toEqual([COPING.tag, 'stone', true, undefined]);
        expect([wall.box.min, cap.box.max]).toEqual([old.box.min, old.box.max]);
        expect([wall.box.max.x, wall.box.max.z, cap.box.min.x, cap.box.min.z]).toEqual([old.box.max.x, old.box.max.z, old.box.min.x, old.box.min.z]);
        expect(wall.box.max.y).toBe(cap.box.min.y);
        expect(cap.box.max.y - cap.box.min.y).toBeCloseTo(COPING.high, 6);
      }
      // (every other solid as it was, in its place, with its id)
      const mine = new Set(P.map((q) => q.wall.id));
      const [now, old] = [withoutSplinters(L), withoutSplinters(bare)];
      // (what is built after them, the new valley's stables, with its ids that much further on)
      const caps = new Set(P.map((q) => q.cap.id)), last = Math.max(...caps);
      const rest = now.filter((s) => !caps.has(s.id)).map((s) => (s.id > last ? { ...s, id: s.id - caps.size } : s));
      expect(rest.map((s) => s.id)).toEqual(old.map((s) => s.id));
      expect(rest.filter((s) => !mine.has(s.id))).toEqual(old.filter((s) => !mine.has(s.id)));
      expect(now.length).toBe(old.length + P.length);
      expect([slideTopProblems(L), slideTopProblems(ships)]).toEqual([[], []]);
      expect([capExitProblems(L, new PhysicsWorld(L)), exitsByPart(ships, ph)]).toEqual([[], NO_WAY_OFF]);
    }, T);

    it('nobody comes to rest on one: the real player let go along each, still and moving each way; where he comes down he can walk', () => {
      const rest: string[] = [];
      const stuck: string[] = [];
      const ground: string[] = [];
      let [n, movers, touched, crossing, across] = [0, 0, 0, 0, 0];
      const alone = (l: Level) => void Object.assign(l, { ...ships, spawns: { ...ships.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
      for (const q of Q) {
        const B = q.cap.box;
        const alongX = B.max.x - B.min.x >= B.max.z - B.min.z;
        const [a0, a1] = alongX ? [B.min.x, B.max.x] : [B.min.z, B.max.z];
        const mid = alongX ? (B.min.z + B.max.z) / 2 : (B.min.x + B.max.x) / 2;
        const k = Math.max(1, Math.ceil((a1 - a0) / 6));
        for (let i = 0; i <= k; i++) {
          const a = Math.max(a0 + 0.1, Math.min(a1 - 0.1, a0 + ((a1 - a0) * i) / k));
          for (const [yaw, speed] of [[0, 0], [0, 10], [Math.PI, 10], [Math.PI / 2, 10], [-Math.PI / 2, 10]]) {
            const p0 = alongX ? { x: a, z: mid } : { x: mid, z: a };
            if (!ph.isFree(box3(p0.x - 0.35, B.max.y + 0.1, p0.z - 0.35, p0.x + 0.35, B.max.y + 2, p0.z + 0.35))) continue; // (another piece stands over it there)
            // (where the hillside comes up to the wall's top it is the hill he stands on, not the coping: named, not counted)
            const hill = Math.max(...[-0.35, 0, 0.35].flatMap((dx) => [-0.35, 0, 0.35].map((dz) => ph.terrainHeight(p0.x + dx, p0.z + dz))));
            if (hill > B.max.y - 0.4) { if (!speed && yaw === 0) ground.push(`${name(q)}: the ground is at ${hill.toFixed(2)} at (${p0.x.toFixed(1)}, ${p0.z.toFixed(1)})`); continue; }
            const r = rig({ ...p0, y: B.max.y + (speed ? 0.1 : 0.6) }, { yaw, settle: 0, level: alone });
            Object.assign(r.p.vel, { x: Math.sin(yaw) * speed, z: Math.cos(yaw) * speed });
            const held: Action[] = speed ? ['forward', 'sprint'] : [];
            const over = !!speed && (alongX ? Math.abs(Math.cos(yaw)) > 0.5 : Math.abs(Math.sin(yaw)) > 0.5);
            n++;
            if (speed) movers++;
            if (over) crossing++;
            let side = 0;
            let still = 0;
            let on = false;
            let off = false;
            for (let t = 0; t < 420; t++) {
              r.step({ yaw, down: off ? [] : held });
              const p = r.p.pos;
              const onIt = p.x > B.min.x - 0.35 && p.x < B.max.x + 0.35 && p.z > B.min.z - 0.35 && p.z < B.max.z + 0.35;
              if (onIt && Math.abs(p.y - B.max.y) < 0.12) {
                on = true;
                still = Math.hypot(r.p.vel.x, r.p.vel.z) < 0.05 ? still + 1 : 0;
                if (still > 15 || r.p.motor.grounded) { rest.push(`${name(q)} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}), ${speed ? `moving ${yaw.toFixed(2)}` : 'still'}`); break; }
              } else if (on) off = true;
              if (off && !side && p.y < B.max.y - 0.5) side = Math.sign(alongX ? (p.z - mid) * Math.cos(yaw) : (p.x - mid) * Math.sin(yaw));
              if (off && r.p.motor.grounded) break;
            }
            const p = r.p.pos;
            if (on && speed) touched++;
            if (over && side > 0) across++;
            if (r.p.motor.grounded) {
              const from = { ...p };
              let moved = 0;
              for (const way of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { r.run(30, { yaw: way, down: ['forward'] }); moved = Math.max(moved, Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z)); }
              if (moved < 0.6) stuck.push(`${name(q)}: at (${from.x.toFixed(1)}, ${from.y.toFixed(1)}, ${from.z.toFixed(1)})`);
            }
          }
        }
      }
      console.log(`COPINGS seed ${seed}: ${n} drops, ${rest.length} rest, ${stuck.length} stuck; ${touched} of ${movers} moving ones touched a coping; of ${crossing} moving across, ${across} came down on the side they were going to (a coping stops no one whose feet come over it)${ground.length ? `; THE HILL at a wall's top: ${ground.join('; ')}` : ''}`);
      expect(touched).toBeGreaterThan(movers / 2);
      expect(n).toBeGreaterThan(Q.length * 4);
      expect(rest).toEqual([]);
      expect(stuck).toEqual([]);
    }, T);

    it('he cannot pull himself up by the wall’s edge under its coping, where without the coping he can: 500 tries on each of three walls', () => {
      // (the pair alone over a pit, a take-off ledge against its face `d` m under its top: what counts is the edge, not the court round it)
      const tall = [...new Map(P.map((q) => [q.cap.box.max.y, q])).values()].slice(0, 3);
      const pick = tall.length === 3 ? tall : [...tall, ...P.filter((q) => !tall.includes(q))].slice(0, 3);
      const world = (q: { wall: Solid; cap: Solid }, d: number, coped: boolean) => (l: Level): void => {
        const B = q.wall.box;
        const top = q.cap.box.max.y;
        const alongX = B.max.x - B.min.x >= B.max.z - B.min.z;
        // (turned so that the wall runs along x with its south face at z 0)
        const [len, deep] = alongX ? [B.max.x - B.min.x, B.max.z - B.min.z] : [B.max.z - B.min.z, B.max.x - B.min.x];
        const w = Math.max(6, Math.min(len, 14));
        const S = (id: number, box: Solid['box'], extra: Partial<Solid> = {}): Solid => ({ id, box, material: 'stone', tag: 'test', ...extra });
        Object.assign(l, {
          terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), rivers: [], zones: [], checkpoints: [], forts: [], decor: [], spawns: { ...l.spawns, enemies: [] },
          solids: [S(1, box3(-w / 2, 0, -9, w / 2, top - d, 0)), ...(coped ? [S(2, box3(-w / 2, 0, 0, w / 2, q.wall.box.max.y, deep)), S(3, box3(-w / 2, q.wall.box.max.y, 0, w / 2, top, deep), { slideTop: true })] : [S(2, box3(-w / 2, 0, 0, w / 2, top, deep))])],
        });
      };
      let s = 12345;
      const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff), s / 0x7fffffff);
      const out: string[] = [];
      [4.6, 5.1, 5.6].slice(0, pick.length).forEach((d, i) => {
        const q = pick[i];
        const top = q.cap.box.max.y;
        const up = { coped: 0, bare: 0, held: 0 };
        for (let n = 0; n < 500; n++) {
          const [x, z, yaw, jump, again, let0] = [rnd() * 3 - 1.5, -1.5 - rnd() * 6, rnd() * 0.8 - 0.4, 0.2 + rnd() * 1.6, 8 + Math.floor(rnd() * 26), rnd() < 0.3];
          for (const coped of [true, false]) {
            const r = rig({ x, y: top - d, z }, { yaw, settle: 2, level: world(q, d, coped) });
            let t0 = -1;
            for (let t = 0; t < 240; t++) {
              const near = -r.p.pos.z < jump;
              if (t0 < 0 && near) t0 = t;
              const pressed: Action[] = t0 >= 0 && (t === t0 || (t - t0) % again === 0) ? ['jump'] : [];
              r.step({ yaw, down: ['forward', ...(let0 ? [] : (['sprint'] as Action[])), 'jump'], pressed });
              if (coped && r.p.motor.mode === 'ledgeHang') up.held++;
              // (up: his feet on the wall's top, or over it and past its face)
              if (r.p.pos.y > top - 0.05 && r.p.pos.z > 0.05) { up[coped ? 'coped' : 'bare']++; break; }
            }
          }
        }
        out.push(`${name(q)}, ${d} m over the take-off: up ${up.coped} of 500 with its coping (${up.held} ticks hanging), ${up.bare} without`);
        console.log(`COPINGS seed ${seed}: ${out[i]}`);
        expect(up.coped, out[i]).toBe(0);
        // (the control: these walls are climbed when they end in an edge. Higher ones too, but rarely: 6.6 m in 5,580 tries, movement)
        expect(up.bare, out[i]).toBeGreaterThan(10);
      });
    }, T);

    it('the faces are run along as before: the same wall run, step for step, with the coping and without', () => {
      const run = (l0: Level, q: { cap: Solid }) => {
        const B = q.cap.box;
        const alongX = B.max.x - B.min.x >= B.max.z - B.min.z;
        const w = 30;
        const deep = alongX ? B.max.z - B.min.z : B.max.x - B.min.x;
        const own = l0.solids.filter((s) => s.box.max.y >= B.min.y - 0.01 && s.box.min.x >= B.min.x - 1e-6 && s.box.max.x <= B.max.x + 1e-6 && s.box.min.z >= B.min.z - 1e-6 && s.box.max.z <= B.max.z + 1e-6);
        expect(own.length).toBeGreaterThan(0);
        const r = rig({ x: 1.6, y: B.max.y - 7, z: -13 }, {
          yaw: -0.12, settle: 2,
          level: (l) => void Object.assign(l, {
            terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), rivers: [], zones: [], checkpoints: [], forts: [], decor: [], spawns: { ...l.spawns, enemies: [] },
            solids: [{ id: 1, box: box3(0, 0, -16, 6, B.max.y - 7, w), material: 'stone', tag: 'test' }, ...own.map((s, i) => ({ ...s, id: 2 + i, box: box3(-deep, s === own[0] && own.length > 1 && s.box.max.y < B.max.y ? 0 : Math.max(0, own.length > 1 ? s.box.min.y : 0), -16, 0, s.box.max.y, w) }))],
          }),
        });
        const line: string[] = [];
        let ran = 0;
        for (let t = 0; t < 200; t++) {
          const jump = r.p.pos.x < 1.1 && r.p.motor.grounded && ran === 0;
          r.step({ yaw: -0.12, down: ['forward', 'sprint', ...(t < 90 ? (['jump'] as Action[]) : [])], pressed: jump ? ['jump'] : [] });
          if (r.p.motor.mode === 'wallRun') ran++;
          line.push(`${r.p.motor.mode} ${r.p.pos.x.toFixed(3)} ${r.p.pos.y.toFixed(3)} ${r.p.pos.z.toFixed(3)}`);
        }
        return { line, ran };
      };
      for (const q of P.slice(0, 3)) {
        const [a, b] = [run(L, q), run(bare, q)];
        expect(b.ran, 'the control runs the wall').toBeGreaterThan(15);
        expect(a.line).toEqual(b.line);
      }
    }, T);

    it('every high, thin barrier of the palace has one', () => {
      const have = new Set(P.map((q) => q.wall.id));
      expect(copable(bare).filter((s) => !have.has(s.id)).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      expect(P.length).toBe(copable(bare).length);
    });

    it('and so has every one of the palace as it ships, each the wall’s own outline over the whole of its top', () => {
      expect(courtStands(ships)).toBe(true);
      const have = new Set(Q.map((q) => q.wall.id));
      // (a wall under its coping still ends over `COPING.over`: `copable` names it either way)
      const all = copable(ships).filter((s) => !ofGarden(s));
      expect(all.filter((s) => !have.has(s.id)).map((s) => `#${s.id} ${s.tag}`)).toEqual([]);
      expect(Q.length).toBe(all.length);
      expect(Q.length).toBeGreaterThan(40);
      for (const { wall, cap } of Q) {
        expect([cap.tag, cap.slideTop, wall.slideTop], `#${wall.id}`).toEqual([COPING.tag, true, undefined]);
        expect([cap.box.min.x, cap.box.max.x, cap.box.min.z, cap.box.max.z, cap.box.min.y], `#${wall.id}`).toEqual([wall.box.min.x, wall.box.max.x, wall.box.min.z, wall.box.max.z, wall.box.max.y]);
        expect(cap.box.max.y - cap.box.min.y).toBeCloseTo(COPING.high, 6);
      }
    });
  });

describe('the thick gatehouse tops', () => {
  it('five of them stand over the walls beside them (84 and 86.8); of the other high barriers only the sanmon’s lintel is as wide, and that ends in a slide-off piece (gate1Top.test.ts)', () => {
    // (#2313 on seed 1, 2.8 m deep, stays at 80: 8.5 m over the highest top he can stand on within 40 m, yard wall #2167 at 71.5; the palace
    //  owner, by the lead's 8.2 m)
    const L = asBuilt(() => buildJourney(1)), dy = NORTH_LIFT_OF.get(L)?.dy ?? 0; // (the new valley raises the whole palace)
    const at = (y: number, s: Solid) => Math.abs(s.box.max.y - y - dy) < 1e-6;
    const sanmon = (s: Solid) => s.tag === 'lintel' && s.box.min.x <= 24.98 && s.box.max.x >= 31.02 && s.box.min.z === 787.8 && s.box.max.z === 790.6 && at(79.7, s); // (24.98 … 31.02, or on over the round posts beside it to the yard wall's ends)
    const thick = L.solids.filter((s) => ['court-wall', 'yard-wall', 'gatehouse', 'lintel'].includes(s.tag ?? '') && s.box.min.z >= 780 && s.box.max.y > 79.5 + dy && !s.slideTop && Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) > 1.5 && !sanmon(s) && !ofGarden(s)); // (the closed rooms behind the garden's gates: `templeCourt.test.ts`)
    expect(L.solids.filter(sanmon).length).toBe(1);
    console.log(`COPINGS thick: ${thick.map((s) => `#${s.id} ${s.tag} x ${s.box.min.x}…${s.box.max.x} z ${s.box.min.z}…${s.box.max.z} top ${s.box.max.y}`).join(' | ')}`);
    expect(thick.filter((s) => !at(LADDER.thickGd, s) && !at(LADDER.thickG3, s)).map((s) => `#${s.id} ${s.tag} top ${s.box.max.y}`)).toEqual([]);
    expect(thick.map((s) => Math.round((s.box.max.y - dy) * 1000) / 1000).sort()).toEqual([84, 84, 86.8, 86.8, 86.8]);
    // (over the walls that touch them, their copings counted in; every one of the five has such a wall, or it has none to stand over)
    const touches = (a: Solid['box'], b: Solid['box']) => a.min.x <= b.max.x + 0.05 && b.min.x <= a.max.x + 0.05 && a.min.z <= b.max.z + 0.05 && b.min.z <= a.max.z + 0.05;
    const walls = L.solids.filter((s) => ['court-wall', 'yard-wall', COPING.tag].includes(s.tag ?? '') && s.box.max.y > 79.5 + dy && !thick.includes(s));
    const over = thick.map((s) => { const w = walls.filter((q) => touches(q.box, s.box)).map((q) => q.box.max.y); return { id: s.id, over: s.box.max.y - Math.max(...w), walls: w.length }; });
    console.log(`COPINGS thick, over the walls beside them: ${over.map((o) => `#${o.id} ${o.over.toFixed(2)} m over ${o.walls}`).join(' | ')}`);
    expect(over.filter((o) => o.walls > 0).length, 'gatehouses with a wall beside them').toBeGreaterThan(2);
    expect(over.filter((o) => o.walls > 0 && o.over < 0.5).map((o) => `#${o.id}: ${o.over.toFixed(2)} m`)).toEqual([]);
  }, T);
});
