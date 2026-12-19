// THE KING'S RUINED FORT (A1, the open fort; the user: "a more fort style layout but with walls that have crumbled in
// certain regions" — "Build it as shown"): its own rules on every seed, and that each bites — a bench fixture moved, a
// way in narrowed, a post's stair broken, its vine bare.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from './build';
import { fortProblems } from './validate';

const check = (l: Level) => fortProblems(l, new PhysicsWorld(l)).join(' || ');

describe("the King's ruined fort", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: the bench fixtures, the ways in, the posts' ways up, the court's sight lines`, { timeout: 300_000 }, () => {
      expect(check(buildAscent(seed))).toBe('');
    });

  it('the rules bite: the kick block moved, the north breach narrowed, a stair step gone, the vine bare, an archer without its fortId', { timeout: 300_000 }, () => {
    const base = buildAscent(1);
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
    const fid = structuredClone(base);
    const a = fid.spawns.enemies.find((e) => e.groupId === 2)!;
    delete a.fortId;
    expect(check(fid)).toMatch(new RegExp(`archer ${a.id} inside fort 1's box: fortId unset`));
  });
});
