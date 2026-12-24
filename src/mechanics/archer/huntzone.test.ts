// A HUNT's GROUND IS A NO-DRAW ZONE (the lead, for the hunters' forest): a non-hunt archer never draws at a target whose
// XZ centre is inside any `Level.hunts[].bounds` (a closed polygon; edges and vertices inside). No archer is a hunt member,
// so it applies to every archer, fort posts included. A draw under way when he steps in is called off exactly as the shrine
// and ambush-ground zones do it (abortShot('zone'): the draw is dropped, its view telegraph withdrawn, never loosed late;
// an arrow already in flight flies); the answer-when-damaged rule applies as in every zone.
import { describe, expect, it } from 'vitest';
import type { Hunt, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { huntGround, inHuntGround } from './archer';
import { arena, archerSpawn, at, flatLevel } from './testkit';

// the tower: a 6 m box the archer stands on, beside the hunt's ground
const TOWER = box3(-2, 0, -2, 2, 6, 2);
// an irregular forest outline (a concave notch on its south side), 8–28 m north of the tower
const BOUNDS = [
  { x: -12, z: 10 },
  { x: -2, z: 10 },
  { x: 0, z: 14 }, // the notch
  { x: 2, z: 10 },
  { x: 12, z: 10 },
  { x: 14, z: 22 },
  { x: 0, z: 28 },
  { x: -14, z: 22 },
];
function forest(): Level {
  const L = flatLevel([{ id: 1, box: TOWER, material: 'wood' } as never]);
  L.hunts = [{ id: 1, bounds: BOUNDS.map((p) => ({ ...p })), trails: [] } as Hunt];
  return L;
}
type A = { shot: string; aborts: Record<string, number>; zoneStats: { refused: number }; pressureFacts(): { eligibleSince: number; eligibleAt: number } };
function setup(playerAt: { x: number; y: number; z: number }, o: { real?: boolean } = {}) {
  const w = arena([archerSpawn(10, at(0, 6, 0), 0)], playerAt, { level: forest(), player: o.real ? 'real' : 'stub' });
  const a = w.archers[0] as unknown as A;
  w.run(0.05);
  w.alertAll();
  return { w, a };
}
const draws = (w: ReturnType<typeof arena>) => w.events('enemyTelegraph', (p) => p.enemyId === 10 && p.kind === 'shoot').length;
const H = huntGround({ bounds: BOUNDS });

describe("A HUNT's GROUND: the polygon test (edges and vertices inside)", () => {
  it('hand-computed points: inside, on an edge, on a vertex, in the notch (outside), 0.5 m outside each side', () => {
    const pts: [number, number, boolean][] = [
      [0, 20, true], // the middle
      [-7, 10, true], // on the south edge
      [12, 10, true], // a vertex
      [0, 14, true], // the notch's vertex
      [0, 12, false], // inside the notch: outside the forest
      [0, 28.5, false], // 0.5 m north of the north vertex
      [-7, 9.5, false], // 0.5 m south of the south edge
      [14.5, 22, false], // 0.5 m east of the east vertex
      [13, 16, true], // inside, near the east edge
    ];
    for (const [x, z, want] of pts) expect(inHuntGround(H, x, z), `(${x}, ${z})`).toBe(want);
  });
});

describe("A HUNT's GROUND: no archer draws at a target inside it — stand, walk, sprint, jump — and does 0.5 m outside", () => {
  it('standing inside, on its edge, on a vertex: 0 draws in 6 s; 0.5 m outside the south edge: draws', () => {
    for (const p of [at(0, 0, 20), at(-7, 0, 10), at(12, 0, 10)]) {
      const s = setup(p);
      s.w.run(6);
      expect(draws(s.w), `stand at (${p.x}, ${p.z})`).toBe(0);
      expect(s.a.zoneStats.refused, 'refused by the zone').toBeGreaterThan(0);
    }
    const out = setup(at(-7, 0, 9.5));
    out.w.run(6);
    expect(draws(out.w), '0.5 m outside').toBeGreaterThan(0);
  });
  for (const mode of ['walk', 'sprint', 'jump'] as const)
    it(`the real player ${mode}ing inside the forest, 8 s: 0 draws`, { timeout: 120_000 }, () => {
      const s = setup(at(-5, 0, 18), { real: true });
      let left = false;
      let n = 0;
      s.w.run(8, () => {
        n++;
        // north and back along x = −5 (inside the forest: z 10 … 25.9 there), turning at z 16 and 19 (a jump carries on) (camera yaw 0)
        const p = s.w.player.pos;
        if (p.z > 19) left = true;
        if (p.z < 16) left = false;
        if (!inHuntGround(H, p.x, p.z)) throw new Error(`he left the forest at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        const dir = left ? ('back' as const) : ('forward' as const);
        const down = mode === 'walk' ? [dir] : mode === 'sprint' ? [dir, 'sprint' as const] : [dir, 'sprint' as const, 'jump' as const];
        return scriptedInput(down, mode === 'jump' && n % 40 === 1 ? ['jump'] : [], [], 0);
      });
      const p = s.w.player.pos;
      expect(inHuntGround(H, p.x, p.z), 'he stayed inside').toBe(true);
      expect(draws(s.w), `${mode}: draws at him inside the forest`).toBe(0);
    });
  it('a target who crosses the edge mid-draw: the draw is called off (abort "zone"), nothing is loosed', () => {
    const s = setup(at(-7, 0, 8));
    let started = false;
    for (let i = 0; i < 6 * 60 && !started; i++) {
      s.w.step();
      started = s.a.shot === 'draw';
    }
    expect(started, 'a draw at him outside').toBe(true);
    const rel0 = s.w.releases(10).length;
    Object.assign(s.w.player.pos, { x: -7, y: 0, z: 11 }); // 1 m inside the south edge
    s.w.run(ARCHER.drawTelegraph + 0.5);
    expect(s.a.aborts.zone ?? 0, 'called off for the zone').toBeGreaterThan(0);
    expect(s.w.releases(10).length, 'nothing loosed after he stepped in').toBe(rel0);
  });
  it('the budget: an archer refused by the hunt holds no place — it is not eligible while he is inside, and its age starts fresh when he steps out', () => {
    const s = setup(at(0, 0, 20));
    s.w.run(3);
    const f = s.a.pressureFacts();
    expect(s.w.sim.time - f.eligibleAt, 'not eligible while he is inside').toBeGreaterThan(1);
    Object.assign(s.w.player.pos, { x: -7, y: 0, z: 8 });
    const out = s.w.sim.time;
    for (let i = 0; i < 3 * 60 && s.w.sim.time - s.a.pressureFacts().eligibleAt > 2 / 60; i++) s.w.step();
    const g = s.a.pressureFacts();
    expect(s.w.sim.time - g.eligibleAt, 'eligible again once he is out').toBeLessThanOrEqual(2 / 60);
    expect(g.eligibleSince, 'its age starts at the step-out, not before').toBeGreaterThanOrEqual(out - 1e-9);
  });
  it("a HUNTER's post adds no ambush zone (only its hunt's controller springs it; its ground is the hunt's bounds): 5 m outside the forest beside a hunter's post he is in no zone. It is that group's ground all the same, as round any post: no draw until he hits her", () => {
    const L = forest();
    // a hunter of hunt 1 posted on the forest's south edge (its `ambush.at` is no trigger in a valid hunt)
    L.spawns.enemies = [{ id: 60, kind: 'ninja', pos: { x: -7, y: 0, z: 11 }, yaw: 0, groupId: 9, ambush: { at: { x: -7, y: 0, z: 11 }, radius: 4, hunt: 1 } } as never];
    const w = arena([archerSpawn(10, at(0, 6, 0), 0)], at(-7, 0, 5), { level: L, player: 'stub' });
    w.run(0.05);
    w.alertAll();
    w.run(6);
    expect((w.archers[0] as unknown as { inNoDrawZone(c: unknown, p: { x: number; y: number; z: number }): boolean }).inNoDrawZone(w.ctx(), at(-7, 0, 5)), 'no zone').toBe(false);
    expect(draws(w), "6 m from a hunter: on his group's ground").toBe(0);
    deliverHit(w.ctx(), w.archers[0], makeHit(w.player, w.archers[0], { kind: 'swipe', damage: 1, knockback: 0, lift: 0 }));
    w.run(8, undefined, () => w.alertAll());
    expect(draws(w), 'he has hit her: she draws').toBeGreaterThan(0);
    // the same spawn WITHOUT the hunt marker is an ordinary ambush: its ground (radius 4 + 13 m) is a no-draw zone there
    const L2 = forest();
    L2.spawns.enemies = [{ id: 60, kind: 'ninja', pos: { x: -7, y: 0, z: 11 }, yaw: 0, groupId: 9, ambush: { at: { x: -7, y: 0, z: 11 }, radius: 4 } } as never];
    const w2 = arena([archerSpawn(10, at(0, 6, 0), 0)], at(-7, 0, 5), { level: L2, player: 'stub' });
    w2.run(0.05);
    w2.alertAll();
    w2.run(6);
    expect(draws(w2), 'an ordinary ambush there: refused').toBe(0);
  });
  it('no hunts on the level: nothing changes (the same fixture without `hunts`: it draws at the middle of the forest)', () => {
    const L = forest();
    delete L.hunts;
    const w = arena([archerSpawn(10, at(0, 6, 0), 0)], at(0, 0, 20), { level: L, player: 'stub' });
    w.run(0.05);
    w.alertAll();
    w.run(6);
    expect(draws(w)).toBeGreaterThan(0);
  });
});
