// THE SHOGUN'S HALL's ROOF IS NO PLACE TO STAND, and THE CLOSED POCKET's way out (`copings.ts`), with the real player. Seed 1 with a few hundred tries a
// place; JOURNEY_LONG=1: seeds 1–3, 3,000 a place. (The lead's 20,000 a place are the Movement Audit's own search on the pushed head.)
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { phaseKit } from '../../../mechanics/player/jumpkit';
import { rig } from '../../../mechanics/player/testkit';
import { courtCourses } from '../../../render/world/courtCoping';
import { buildJourney } from '../../ascent/journey';
import { capDrops, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { cornerFill, HALL_CAP, HALL_CAPS_OF, hallPosts, hallRoof, POCKET } from './copings';
import { FORECOURT, withoutSplinters } from './forecourt';
import { HALL_FIRST_ON } from './hallIsFirst';
import { asBuilt } from './lift.testkit';
import { PALACE_STAGES } from './palace';
import { courtStands } from './templeCourt';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 10_800_000;
const TRIES = longForm() ? 3000 : 300;
/** the lead's bar: his feet never higher than this from the forecourt */
const FEET = 85.6;
function built(seed: number, on: boolean): Level {
  // (gate 1's caps, the gorge's fill and the outer wall's pieces are built after the hall's pieces: left out on both sides, so only the hall differs)
  // (the hall before the lane, `moveHall`, runs after this stage and cuts, copes and raises walls of its own, so both sides of the comparison leave it out: its copings and pieces are tested in `hallFirst.test.ts`)
  const shipped = HALL_FIRST_ON.on;
  HALL_FIRST_ON.on = false;
  Object.assign(PALACE_STAGES, { hallRoof: on, gate1Tops: false, gorgeFill: false, outerWall: false, lowWall: false, barbicanWall: false });
  try { return asBuilt(() => buildJourney(seed)); } finally { HALL_FIRST_ON.on = shipped; Object.assign(PALACE_STAGES, { hallRoof: true, gate1Tops: true, gorgeFill: true, outerWall: true, lowWall: true, barbicanWall: true }); }
}
/** the level with every bar down as the slide-off solid it is, nobody in it */
const shut = (L: Level) => (l: Level): void => {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  Object.assign(l, { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } });
};
const at = (f: (l: Level) => void): Level => { const l = {} as Level; f(l); return l; };
const seeded = (n: number) => { let s = n; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff), s / 0x7fffffff); };

for (const seed of SEEDS)
  describe(`the hall's roof, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false), ph = new PhysicsWorld(L);
    const eaves = [...HALL_CAPS_OF.get(L)!].map(([e, b]) => ({ eave: L.solids.find((s) => s.id === e)!, base: L.solids.find((s) => s.id === b)! }));

    it('nothing looks different: the roof and the corner fill are flagged and otherwise untouched, each post and its cap are its old box, no id has moved, and the rules for slide-off tops hold', () => {
      const was = new Map(bare.solids.map((q) => [q.id, q]));
      for (const q of [hallRoof(L)!, cornerFill(L)!]) expect(q).toEqual({ ...was.get(q.id)!, slideTop: true });
      expect(hallPosts(bare).length).toBe(6);
      for (const old of hallPosts(bare)) {
        const base = L.solids.find((q) => q.id === old.id)!, cap = eaves.find((q) => q.base === base)!.eave;
        expect([base.tag, base.material, base.group, base.slideTop]).toEqual([old.tag, old.material, old.group, undefined]);
        expect([cap.tag, cap.material, cap.group, cap.slideTop]).toEqual([HALL_CAP.tag, old.material, old.group, true]);
        expect([base.box.min, { ...base.box.max, y: cap.box.min.y }]).toEqual([old.box.min, { ...old.box.max, y: base.box.max.y }]);
        expect([cap.box.max, { ...cap.box.min, y: old.box.min.y }]).toEqual([old.box.max, old.box.min]);
      }
      console.log(`HALL ROOF seed ${seed}: #${hallRoof(L)!.id} and #${cornerFill(L)!.id} flagged whole; ${eaves.map(({ eave: e, base }) => `#${e.id} on #${base.id} x ${e.box.min.x}…${e.box.max.x} z ${e.box.min.z}…${e.box.max.z} y ${e.box.min.y}…${e.box.max.y}`).join(' | ')}`);
      expect(eaves.length).toBe(6);
      // (and drawn as before: World Art's join gives back exactly the six old posts, caps gone)
      const drawn = courtCourses(L.solids);
      for (const old of hallPosts(bare)) expect(drawn.find((q) => q.id === old.id)).toEqual(old);
      expect(drawn.filter((q) => q.tag === HALL_CAP.tag)).toEqual([]);
      const own = new Set([hallRoof(L)!.id, cornerFill(L)!.id, ...eaves.map((q) => q.base.id)]);
      const [now, then] = [withoutSplinters(L), withoutSplinters(bare)];
      // (the caps are new, wherever they stand in the list: the Watch's and templeCourt's pieces come after them)
      const caps = new Set(eaves.map((q) => q.eave.id)), firstCap = Math.min(...caps), kept = now.filter((q) => !caps.has(q.id));
      const noId = (s: Solid) => ({ ...s, id: 0 });
      expect(kept.filter((q) => q.id < firstCap).map((q) => q.id)).toEqual(then.filter((q) => q.id < firstCap).map((q) => q.id));
      expect(kept.filter((q) => !own.has(q.id)).map(noId)).toEqual(then.filter((q) => !own.has(q.id)).map(noId));
      expect(slideTopProblems(L)).toEqual([]);
      const knownCorner = /\(court-coping\):.*at \((-9\.00, 897\.50|-8\.50, 898\.75)\)|\(court-ice\):.*at \(-28\.50, 833\.00\)/;
      expect(capExitProblems(L, ph).filter((m) => !knownCorner.test(m))).toEqual([]);
    }, T);

    it('no hold on the edge: 500 tries from a ledge 5.4 m under the roof, flagged none, unflagged many', () => {
      const world = (eaved: boolean) => (l: Level): void => {
        const S = (id: number, b: Solid['box'], extra: Partial<Solid> = {}): Solid => ({ id, box: b, material: 'roof', tag: 'test', ...extra });
        const wall = S(2, box3(-7, 0, 0, 7, 9.4, 1));
        Object.assign(l, {
          terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), rivers: [], zones: [], checkpoints: [], forts: [], decor: [], spawns: { ...l.spawns, enemies: [] },
          solids: [S(1, box3(-7, 0, -9, 7, 4.6, 0)), wall, S(3, box3(-7, 9.4, 0, 7, 10, 8), eaved ? { slideTop: true } : {})],
        });
      };
      const rnd = seeded(12345), up = { eave: 0, bare: 0, held: 0 };
      for (let n = 0; n < 500; n++) {
        const [x, z, yaw, jump, again] = [rnd() * 3 - 1.5, -1.5 - rnd() * 6, rnd() * 0.8 - 0.4, 0.2 + rnd() * 1.6, 8 + Math.floor(rnd() * 26)];
        for (const eaved of [true, false]) {
          const r = rig({ x, y: 4.6, z }, { yaw, settle: 2, level: world(eaved) });
          let t0 = -1;
          for (let t = 0; t < 240; t++) {
            if (t0 < 0 && -r.p.pos.z < jump) t0 = t;
            r.step({ yaw, down: ['forward', 'sprint', 'jump'], pressed: t0 >= 0 && (t - t0) % again === 0 ? ['jump'] : [] });
            if (eaved && r.p.motor.mode === 'ledgeHang') up.held++;
            if (r.p.pos.y > 9.95 && r.p.pos.z > 0.05) { up[eaved ? 'eave' : 'bare']++; break; }
          }
        }
      }
      console.log(`HALL ROOF seed ${seed}: up ${up.eave} of 500 with it (${up.held} ticks hanging), ${up.bare} without`);
      expect([up.eave, up.held]).toEqual([0, 0]);
      expect(up.bare).toBeGreaterThan(10);
    }, T);

    it(`from the forecourt his feet stay a metre and more under the roof, and he takes no hold on it: ${TRIES} aimed tries at each front corner and along the front, every ability, the bars down`, () => {
      const C = FORECOURT.court, level = shut(L), front = 935;
      // (the floor, and every low piece he can stand on)
      const low = L.solids.filter((s) => !s.slideTop && s.box.max.y > 78.02 && s.box.max.y <= 79.2 && s.box.min.x > C.x0 - 0.5 && s.box.max.x < C.x1 + 0.5 && s.box.min.z > C.z0 - 0.5 && s.box.max.z < 934.6);
      if (!courtStands(L)) expect(new Set(low.map((s) => s.tag)).size).toBeGreaterThanOrEqual(4);
      const ids = new Set([hallRoof(L)!.id, cornerFill(L)!.id, ...eaves.map((q) => q.eave.id)]);
      const report: string[] = [], bad: string[] = [];
      for (const [name, a, b] of [['west corner', -22, -17], ['east corner', 17, 21.3], ['front', -18, 18]] as [string, number, number][]) {
        const rnd = seeded(seed * 1000 + a);
        let best = { y: -Infinity, at: '', from: '' }, holds = 0;
        for (let n = 0; n < TRIES; n++) {
          const aim = a + rnd() * (b - a);
          const on = rnd() < 0.4 ? low[Math.floor(rnd() * low.length)] : null;
          const p0 = on ? { x: on.box.min.x + 0.2 + rnd() * Math.max(0.1, on.box.max.x - on.box.min.x - 0.4), y: on.box.max.y, z: on.box.min.z + 0.2 + rnd() * Math.max(0.1, on.box.max.z - on.box.min.z - 0.4) } : { x: Math.max(-20.8, Math.min(20.8, aim + (rnd() - 0.5) * 14)), y: 0, z: 921 + rnd() * 12.8 };
          if (!on) p0.y = ph.groundHeight(p0.x, p0.z, 78.6).y;
          if (!ph.isFree(box3(p0.x - 0.35, p0.y + 0.05, p0.z - 0.35, p0.x + 0.35, p0.y + 1.7, p0.z + 0.35))) { n--; continue; }
          const r = rig(p0, { yaw: Math.atan2(aim - p0.x, front - p0.z), settle: 2, level, combat: phaseKit() });
          const take = 0.2 + rnd() * 3, bend = (rnd() - 0.5) * 1.6, beat = 7 + Math.floor(rnd() * 26), dash = 12 + Math.floor(rnd() * 50), step = 12 + Math.floor(rnd() * 60), turn = 10 + Math.floor(rnd() * 40);
          let t0 = -1;
          for (let t = 0; t < 230; t++) {
            const d = front - r.p.pos.z;
            if (t0 < 0 && d < take) t0 = t;
            const yaw = Math.atan2(aim - r.p.pos.x, Math.max(0.3, d)) + (t0 >= 0 && t - t0 > turn ? bend : 0), k = t - t0;
            const pressed: Action[] = t0 < 0 ? [] : [...(k % beat === 0 ? (['jump'] as Action[]) : []), ...(k === dash ? (['dodge'] as Action[]) : []), ...(k === step ? (['ability3'] as Action[]) : [])];
            r.step({ yaw, down: ['forward', 'sprint', 'jump'], pressed });
            if (r.p.pos.z > front - 6 && r.p.pos.y > best.y) best = { y: r.p.pos.y, at: `(${r.p.pos.x.toFixed(1)}, ${r.p.pos.z.toFixed(1)}) ${r.p.motor.mode}`, from: on ? `#${on.id} ${on.tag}` : 'the floor' };
            if (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 > 85.5) holds++;
            if (r.p.motor.grounded && r.p.pos.y > 86) bad.push(`${name}: he stands at (${r.p.pos.x.toFixed(1)}, ${r.p.pos.y.toFixed(1)}, ${r.p.pos.z.toFixed(1)})`);
            if (t0 >= 0 && k > 30 && r.p.motor.grounded) break;
          }
        }
        report.push(`${name}: highest feet ${best.y.toFixed(2)} at ${best.at}, from ${best.from}; ${holds} ticks holding on up there`);
        if (best.y > FEET) bad.push(`${name}: his feet at ${best.y.toFixed(2)} (at most ${FEET})`);
        if (holds) bad.push(`${name}: a hold on the roof's front`);
      }
      console.log(`HALL ROOF seed ${seed}, ${TRIES} tries a place (${ids.size} pieces of the front): ${report.join(' | ')}`);
      expect([...new Set(bad)]).toEqual([]);
    }, T);

    it('let go everywhere over the roof and the fill, still and moving, with every air move he has: he rests nowhere up there, and where no way off is near the game puts him back on the forecourt, unhurt (`capDrops`)', () => {
      const sim = new Sim(at(shut(L))), C = FORECOURT.gate.court;
      const court = (q: { x: number; y: number; z: number }) => q.x > C.x0 && q.x < C.x1 && q.z > C.z0 && q.z < C.z1 && q.y > C.y0 && q.y < C.y1;
      const up = (q: { y: number }) => q.y > 82;
      const r = capDrops(sim, realPlayer(sim).p, [hallRoof(L)!.box, cornerFill(L)!.box], 13, up, { grid: longForm() ? 1 : 5, back: { from: { x: -15, y: 78, z: 924 }, ok: court, wide: 'the hall’s roof, 38 by 26 m, and the fill level with it (`SLIDE_TOP_ALLOWLIST`)' } });
      console.log(`HALL ROOF seed ${seed}: ${r.drops} drops, ${r.touched} really touch it, ${r.moves} moves after it (${r.doubles} double jumps); ${r.rescued} (${((100 * r.rescued) / r.drops).toFixed(0)} %) put back, stuck for at most ${(r.longest / 60).toFixed(1)} s, at ${[...r.backAt].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} × ${n}`).join(', ')}; the highest place he rests (${r.rest.x.toFixed(1)}, ${r.rest.y.toFixed(1)}, ${r.rest.z.toFixed(1)}); faults ${r.faults.length}: ${r.faults.slice(0, 6).join(' | ')}`);
      expect(r.faults).toEqual([]);
      // (with a jump left he may come from a ledge onto the wide roof itself, and is put back from there: never from the ledge)
      // THE POSTS' LEDGES stick out from under the roof by 6 cm: let go beside the roof, his footprint's edge on one (he stood there)
      const caps = eaves.filter((q) => q.base.tag === 'wall-post').map((q) => q.eave.box);
      const lips = caps.filter((b) => b.min.z < 940).flatMap((b) => [
        box3(b.min.x, b.min.y, b.min.z - 0.64, b.max.x, b.max.y, b.min.z + 0.005),
        ...(b.min.x < -19 ? [box3(b.min.x - 0.64, b.min.y, 935.2, b.min.x + 0.005, b.max.y, 935.9)] : b.max.x > 19 ? [box3(b.max.x - 0.005, b.min.y, 935.2, b.max.x + 0.64, b.max.y, 935.9)] : []),
      ]);
      expect(lips.length).toBe(6);
      const on = (q: { x: number; z: number }, b: Solid['box'], m: number) => q.x + m > b.min.x && q.x - m < b.max.x && q.z + m > b.min.z && q.z - m < b.max.z;
      const roofs = [hallRoof(L)!.box];
      const e = capDrops(sim, realPlayer(sim).p, lips, 5, up, { grid: 0.3, speed: 4, back: { from: { x: -15, y: 78, z: 924 }, ok: (q, stuck) => court(q) && (stuck.y > 87.1 || (Math.abs(stuck.y - 86.6) < 0.03 && stuck.x < -19) || (courtStands(L) && stuck.x < -22 && stuck.y > 80.5)), wide: 'he comes from the ledge onto the wide roof, the fill, or into the west pocket (87.2, 86.6; the ledges: 86.66)' }, skip: (q) => !caps.some((b) => on(q, b, 0.34)) || roofs.some((b) => on(q, b, 0.36)) });
      console.log(`HALL ROOF seed ${seed}, the posts' ledges: ${e.drops} drops, ${e.touched} really touch one (${e.doubles} double jumps); the highest place he rests (${e.rest.x.toFixed(1)}, ${e.rest.y.toFixed(1)}, ${e.rest.z.toFixed(1)}); faults ${e.faults.length}: ${e.faults.slice(0, 6).join(' | ')}`);
      expect(e.drops).toBeGreaterThan(300);
      expect(e.faults.filter((f) => !(courtStands(L) && /arrivals over the grid touch no stone/.test(f)))).toEqual([]);
    }, T);

    it('the closed pocket gives him back: dropped anywhere in it he is on the forecourt again, unhurt; none of its low ground lies outside the zone', () => {
      const Z = L.zones.find((z) => z.tag === POCKET.tag)!;
      expect((STRETCH_OF.get(L)!.replaced ?? []).some((r) => r.kind === 'zone' && r.id === Z.id && r.added)).toBe(true);
      const kept: string[] = [];
      let n = 0;
      for (let x = POCKET.x0; x < POCKET.x1 - 0.4; x += 1) for (let z = POCKET.z0 + 0.4; z < POCKET.z1 + 6; z += 1) {
        const g = ph.groundHeight(x, z, 200).y;
        if (g > 86) continue; // (the rim's height and over: not in it)
        const r = rig({ x: -15, y: 78, z: 924 }, { yaw: 0, settle: 30, level: shut(L) });
        const hp = r.p.hp();
        Object.assign(r.p.pos, { x, y: g + 0.6, z });
        Object.assign(r.p.vel, { x: 0, y: 0, z: 0 });
        n++;
        r.run(240);
        const p = r.p.pos;
        if (!(p.z < 934.4 && Math.abs(p.y - 78) < 1.5 && r.p.hp() === hp)) kept.push(`(${x}, ${z.toFixed(1)}, ground ${g.toFixed(1)}): at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}), ${r.p.hp()} of ${hp}`);
      }
      console.log(`HALL ROOF seed ${seed}: ${n} places in the pocket, ${kept.length} do not give him back`);
      expect(n).toBeGreaterThan(60);
      expect(kept).toEqual([]);
    }, T);
  });
