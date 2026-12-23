// THE KING'S RUINED FORT (A1, the open fort; the user: "a more fort style layout but with walls that have crumbled in
// certain regions" — "Build it as shown"): its own rules on every seed, and that each bites — a bench fixture moved, a
// way in narrowed, a post's stair broken, its vine bare.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { fortProblems } from './validate';
import { chainOf, shrineProblems } from '../shrines';
import { pathChain } from './closure';
import { ascentShrineApproaches } from './build';
import { SHRINE_PENDING_FORTS } from './validate';
import { OPEN_FORTS, FORT_POST_ARCHERS } from './arenas';

const check = (l: Level) => fortProblems(l, new PhysicsWorld(l)).join(' || ');

describe("the King's ruined fort", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: the bench fixtures, the ways in, the posts' ways up, the court's sight lines`, { timeout: 300_000 }, () => {
      expect(check(buildAscent(seed))).toBe('');
    });

  it('the post archers ON (the default since #316): three archers, one on each post, each with the fort\'s id, and the sight rules as built; OFF builds none', { timeout: 300_000 }, () => {
    const on = buildAscent(1);
    expect(check(on)).toBe('');
    const ar = on.spawns.enemies.filter((e) => e.groupId === 2);
    expect(ar).toHaveLength(3);
    expect(ar.every((e) => e.fortId === 1)).toBe(true);
    expect(FORT_POST_ARCHERS).toBe(true);
    expect(buildAscent(1, { postArchers: false }).spawns.enemies.filter((e) => e.groupId === 2)).toHaveLength(0);
  });
  it('the stair-foot watch is the fort\'s: both bandits carry its id, on their old posts, with the archers on or off, on the journey too', { timeout: 300_000 }, () => {
    for (const l of [buildAscent(1), buildAscent(1, { postArchers: false }), buildJourney(1)]) {
      const watch = l.spawns.enemies.filter((e) => e.groupId === 13);
      expect(watch.map((e) => [e.class, e.fortId, e.pos.x, e.pos.z])).toEqual([['bandit', 1, -22, -110.3], ['bandit', 1, -28, -110]]);
      expect(watch[1].patrol!.map((q) => [q.x, q.z])).toEqual([[-28, -110], [-12, -110]]);
      // (whoever falls with the King, and nobody else)
      expect([...new Set(l.spawns.enemies.filter((e) => e.fortId === 1).map((e) => e.groupId))].sort((a, b) => a - b)).toEqual(l.spawns.enemies.some((e) => e.groupId === 2) ? [2, 13, 91] : [13, 91]);
    }
    // (their ids do not hang on the archers' switch being there: on, they are 119 and 120)
    expect(buildAscent(1).spawns.enemies.filter((e) => e.groupId === 13).map((e) => e.id)).toEqual([119, 120]);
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
  });

  it("the Fort shrine is armed by walking in: its activation zones on the road, outside the court, no spawn in them — and the rule bites", { timeout: 300_000 }, () => {
    const base = buildAscent(1);
    const shr = (l: Level) => shrineProblems(l, new PhysicsWorld(l), chainOf(pathChain()), ascentShrineApproaches(l), SHRINE_PENDING_FORTS, OPEN_FORTS).join(' || ');
    const fort = base.checkpoints.find((c) => c.name === 'Fort shrine')!;
    expect(fort.activateZones).toHaveLength(1); // (the bridge deck: the north breach's zone is gone — the lead's ruling on the user's resume bug)
    expect(shr(base)).toBe('');
    const inCourt = structuredClone(base);
    const z0 = inCourt.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones![0];
    z0.min.x -= 3;
    expect(shr(inCourt)).toMatch(/activation zone 0 is -?\d+\.\d m outside fort 1's courtyard/);
    const sp = structuredClone(base);
    const z1 = sp.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones![0];
    sp.spawns.enemies[0].pos = { x: (z1.min.x + z1.max.x) / 2, y: z1.min.y + 1, z: (z1.min.z + z1.max.z) / 2 };
    expect(shr(sp)).toMatch(/activation zone 0 holds enemy \d+'s spawn/);
    const off = structuredClone(base);
    // (every zone off the road: at least one must hold the main line)
    for (const z2 of off.checkpoints.find((c) => c.name === 'Fort shrine')!.activateZones!) for (const v of [z2.min, z2.max]) v.x -= 200;
    expect(shr(off)).toMatch(/activation zone 0 holds no point of the main line \(at least one must\)/);
    // (9dbd90d's breach-zone mutation is gone with the breach zone itself: the Fort shrine is no longer armed from the
    // fort's side of the river — the lead's ruling on the user's resume bug)
  });
});
