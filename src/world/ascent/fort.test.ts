// THE KING'S RUINED FORT (A1, the open fort; the user: "a more fort style layout but with walls that have crumbled in
// certain regions" — "Build it as shown"): its own rules on every seed, and that each bites — a bench fixture moved, a
// way in narrowed, a post's stair broken, its vine bare.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from './build';
import { fortProblems } from './validate';
import { chainOf, shrineProblems } from '../shrines';
import { pathChain } from './closure';
import { ascentShrineApproaches } from './build';
import { SHRINE_PENDING_FORTS } from './validate';
import { OPEN_FORTS, FORT_POST_ARCHERS } from './arenas';

const check = (l: Level) => fortProblems(l, new PhysicsWorld(l)).join(' || ');

const BENCHED_HALL = [["hall-wall",-9.3,-142.4,-6.5,-140,11.5],["hall-wall",-6.5,-142.4,-4,-140,10.5],["hall-sill",-4,-142.2,0,-140.2,6.25],["hall-wall",0,-142.4,2.4,-140,9.5],["hall-pier",5.4,-142.4,6.6,-140,9.5],["hall-foundation",-9.3,-149,-8.7,-142.4,6.25],["hall-foundation",-8.7,-149,-2.5,-148.4,6.25],["rubble",-4.5,-149.9,-3.3,-149,6.2],["rubble",-3.3,-149.7,-2.3,-149,6.15],["well",0.4,-145.2,2,-144.95,6.25],["well",0.4,-143.55,2,-143.3,6.25],["well",0.4,-144.95,0.65,-143.55,6.25],["well",1.75,-144.95,2,-143.55,6.25]];

describe("the King's ruined fort", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: the bench fixtures, the ways in, the posts' ways up, the court's sight lines`, { timeout: 300_000 }, () => {
      expect(check(buildAscent(seed))).toBe('');
    });

  it('THE HALL AS BENCHED (fda76519: the bandit coder\'s 76 of 120): its north face standing, its west wall and south run at their foundation course, the well a kerb — every box exactly', { timeout: 300_000 }, () => {
    const l = buildAscent(1);
    const hall = l.solids.filter((s) => ['hall-wall', 'hall-foundation', 'hall-sill', 'hall-pier', 'well'].includes(s.tag ?? '') || (s.tag === 'rubble' && s.box.max.x < 0 && s.box.min.z < -148));
    expect(hall.map((s) => [s.tag, +s.box.min.x.toFixed(3), +s.box.min.z.toFixed(3), +s.box.max.x.toFixed(3), +s.box.max.z.toFixed(3), +s.box.max.y.toFixed(3)])).toEqual(BENCHED_HALL);
  });
  it('with the post archers ON (FORT_POST_ARCHERS off for now): three archers, one on each post, each with the fort\'s id, and the sight rules as built', { timeout: 300_000 }, () => {
    const on = buildAscent(1, { postArchers: true });
    // (the court's sight limits apply while the archers spawn; with his floor cleared to the bench court's fixtures — the
    // hall's walls fallen to their foundations — they wait on the lead's ruling for the archers' return: logged here)
    expect(check(on)).toBe('');
    const ar = on.spawns.enemies.filter((e) => e.groupId === 2);
    expect(ar).toHaveLength(3);
    expect(ar.every((e) => e.fortId === 1)).toBe(true);
    expect(buildAscent(1).spawns.enemies.filter((e) => e.groupId === 2)).toHaveLength(FORT_POST_ARCHERS ? 3 : 0);
  });
  it('the rules bite: the kick block moved, the north breach narrowed, a stair step gone, the vine bare, an archer without its fortId, the court short of the stockade, a fourth henchman', { timeout: 300_000 }, () => {
    const base = buildAscent(1, { postArchers: true });
    const kick = structuredClone(base);
    const k = kick.solids.find((s) => s.tag === 'hall-pier')!;
    k.box.min.x += 0.5;
    k.box.max.x += 0.5;
    expect(check(kick)).toMatch(/the bench's the kick block .* is not where his fight was tuned/);
    const nb = structuredClone(base);
    nb.solids.push({ id: 99951, box: box3(-6, 5.4, -120, -1, 9, -118), material: 'stone', tag: 'rubble', group: 101 });
    expect(check(nb)).toMatch(/the north breach is 3\.00 m wide/);
    const st = structuredClone(base);
    const mid = st.solids.findIndex((s) => s.tag === 'stair' && Math.abs(s.box.min.z + 125.6) < 1e-6 && Math.abs(s.box.max.y - 9) < 1e-6);
    expect(mid).toBeGreaterThanOrEqual(0);
    st.solids.splice(mid, 1);
    expect(check(st)).toMatch(/the NE tower's broken stair, leg \d rises [34]\.\d+ m in one jump/);
    const vine = structuredClone(base);
    for (const s of vine.solids) if (s.tag === 'vine' && s.group === 101) s.climbable = false;
    expect(check(vine)).toMatch(/the vine on the gatehouse's south stub, leg 2 climbs with no climbable face/);
    // a 2 × 2 m crate 2.6 m tall beside the west walk's landing: floor → crate → the archer's landing within his leap
    const kr = structuredClone(base);
    kr.solids.push({ id: 99961, box: box3(-19.5, 5.4, -135, -17.5, 8.6, -133), material: 'wood', tag: 'barricade', group: 101 });
    expect(check(kr)).toMatch(/the King reaches an archer post .* by leaps of ≤ 3\.5 m/);
    // the hall's walls knocked down: the court's open half loses its cover (the hide rule)
    const h = structuredClone(base);
    h.solids = h.solids.filter((s) => s.tag !== 'hall-wall');
    expect(check(h)).toMatch(/of the court has no spot within 6 m hidden from two posts/);
    const fid = structuredClone(base);
    const a = fid.spawns.enemies.find((e) => e.groupId === 2)!;
    delete a.fortId;
    expect(check(fid)).toMatch(new RegExp(`archer ${a.id} inside fort 1's box: fortId unset`));
    // the courtyard 0.4 m short of the stockade (9dbd90d's ±14): his charge stops short of the wall
    const short = structuredClone(base);
    const fc = short.forts.find((f) => f.id === 1)!.courtyard;
    fc.min.x += 0.4;
    fc.max.x -= 0.4;
    fc.min.z += 0.4;
    fc.max.z -= 0.4;
    expect(check(short)).toMatch(/the courtyard's west edge stops 0\.40 m short of stockade \d+'s face/);
    // a fourth henchman (9dbd90d's standing one at (12, −131))
    const four = structuredClone(base);
    const hm = four.spawns.enemies.find((e) => e.groupId === 91 && !e.boss)!;
    four.spawns.enemies.push({ ...hm, id: 99971, pos: { x: 12, y: hm.pos.y, z: -131 } });
    expect(check(four)).toMatch(/4 starting henchmen \(his fight is tuned on 3\)/);
    // a 1 m block at the court's centre: not a bench fixture nor a perimeter piece
    const blk = structuredClone(base);
    blk.solids.push({ id: 99981, box: box3(-0.5, 6.02, -140.5, 0.5, 7.02, -139.5), material: 'stone', tag: 'rubble', group: 101 });
    expect(check(blk)).toMatch(/solid 99981 \(rubble, .*\) stands on his floor/);
  });

  it("the Fort shrine is armed by walking in: its activation zones on the road, outside the court, no spawn in them — and the rule bites", { timeout: 300_000 }, () => {
    const base = buildAscent(1);
    const shr = (l: Level) => shrineProblems(l, new PhysicsWorld(l), chainOf(pathChain()), ascentShrineApproaches(l), SHRINE_PENDING_FORTS, OPEN_FORTS).join(' || ');
    const fort = base.checkpoints.find((c) => c.name === 'Fort shrine')!;
    expect(fort.activateZones).toHaveLength(2);
    expect(shr(base)).toBe('');
    const inCourt = structuredClone(base);
    const z0 = inCourt.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones![0];
    z0.min.x -= 3;
    expect(shr(inCourt)).toMatch(/activation zone 0 is -?\d+\.\d m outside fort 1's courtyard/);
    const sp = structuredClone(base);
    const z1 = sp.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones![1];
    sp.spawns.enemies[0].pos = { x: (z1.min.x + z1.max.x) / 2, y: z1.min.y + 1, z: (z1.min.z + z1.max.z) / 2 };
    expect(shr(sp)).toMatch(/activation zone 1 holds enemy \d+'s spawn/);
    const off = structuredClone(base);
    // (every zone off the road: at least one must hold the main line)
    for (const z2 of off.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones!) for (const v of [z2.min, z2.max]) v.x -= 200;
    expect(shr(off)).toMatch(/activation zone 0, 1 holds no point of the main line \(at least one must\)/);
    // 9dbd90d's breach zone (its mouth only, x −6 … 2, z −123.2 … −114.8): the King sees a walker before he reaches it
    const old = structuredClone(base);
    const z3 = old.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones![1];
    Object.assign(z3.min, { x: -6, z: -123.2 });
    Object.assign(z3.max, { x: 2, z: -114.8 });
    expect(shr(old)).toMatch(/activation zone 1: \d+ walkable cells within 4 m of the ground the dormant boss sees lie outside it/);
  });
});
