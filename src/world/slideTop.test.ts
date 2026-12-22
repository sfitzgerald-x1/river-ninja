// THE SLIDE-OFF FLAG's LEVEL RULES (`Solid.slideTop`, #470; the captain's reviewer via the lead): no authored anchor on a flagged
// cap, by the footprint's geometry; the fence (≤ 1.5 m across, or an allowlisted roof / dome piece); wired into validateLevel.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, EnemySpawn, Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { buildAscent } from './ascent/build';
import { HEART_WELL, heartWellPieces } from './journey/heartWell';
import { capUnder, SLIDE_TOP_ALLOWLIST, slideTopProblems } from './slideTop';
import { validateLevel } from './validate';

/** a 1.4 m square cap, 3 m tall, at (0, 0) */
const cap = (flag: boolean, id = 900): Solid => ({ id, box: box3(-0.7, 0, -0.7, 0.7, 3, 0.7), material: 'stone', tag: 'pier', ...(flag ? { slideTop: true } : {}) });
const at = (x: number, y: number, z: number) => ({ x, y, z });
function level(solids: Solid[], anchors: { player?: ReturnType<typeof at>; cp?: ReturnType<typeof at>; enemy?: ReturnType<typeof at> }): Level {
  const checkpoints: Checkpoint[] = anchors.cp ? [{ id: 7, pos: anchors.cp } as Checkpoint] : [];
  const enemies: EnemySpawn[] = anchors.enemy ? [{ id: 2001, kind: 'ninja', pos: anchors.enemy, yaw: 0 } as EnemySpawn] : [];
  return { solids, spawns: { player: anchors.player ?? at(10, 0, 10), enemies }, checkpoints, sections: [], forts: [] } as unknown as Level;
}

describe('slide-off caps: no authored anchor on one; the fence', () => {
  it('a player start, a checkpoint and an enemy post on a 1.4 m FLAGGED cap are each rejected, naming the anchor and the solid', () => {
    const top = at(0, 3, 0);
    for (const [key, what] of [['player', 'player start'], ['cp', 'checkpoint 7'], ['enemy', 'ninja 2001']] as const) {
      const p = slideTopProblems(level([cap(true)], { [key]: top }));
      expect(p).toHaveLength(1);
      expect(p[0]).toContain(what);
      expect(p[0]).toContain('solid 900');
    }
    // also when the feet are up to 5 cm over the top, and when only a corner of the footprint is over it
    expect(slideTopProblems(level([cap(true)], { player: at(0, 3.05, 0) }))).toHaveLength(1);
    expect(slideTopProblems(level([cap(true)], { player: at(1.04, 3, 1.04) }))).toHaveLength(1);
  });
  it('the same anchors on the same cap UNFLAGGED pass', () => {
    const top = at(0, 3, 0);
    expect(slideTopProblems(level([cap(false)], { player: top, cp: top, enemy: top }))).toEqual([]);
  });
  it('an anchor on the floor beside a flagged cap, its footprint 1 cm clear of it, passes; 1 cm over its edge does not', () => {
    // the footprint's near edge at x 0.71 (the cap's face at 0.7): centre 0.71 + 0.35
    expect(slideTopProblems(level([cap(true)], { player: at(1.06, 3, 0) }))).toEqual([]);
    expect(slideTopProblems(level([cap(true)], { player: at(1.04, 3, 0) }))).toHaveLength(1);
    // on the floor (feet at 0) right beside it
    expect(slideTopProblems(level([cap(true)], { player: at(1.06, 0, 0), cp: at(-1.06, 0, 0), enemy: at(0, 0, 1.06) }))).toEqual([]);
  });
  it('a geometric decision, not samples: a narrow flagged cap passing between the footprint\'s centre and corners is still found', () => {
    // a 0.2 m strip under the footprint between its centre and its edge
    const strip: Solid = { id: 901, box: box3(0.12, 0, -2, 0.32, 3, 2), material: 'stone', tag: 'beam', slideTop: true };
    expect(capUnder(level([strip], {}), at(0, 3, 0), 0.35)?.id).toBe(901);
  });
  it('an anchor UNDER a flagged eave passes (the pagoda\'s ring under its second roof)', () => {
    const ring: Solid = { id: 1885, box: box3(-6, 68, -6, 6, 72.77, 6), material: 'wood', tag: 'pagoda' };
    const eave: Solid = { id: 1887, box: box3(-7, 77.4, -7, 7, 77.89, 7), material: 'roof', tag: 'pagoda', slideTop: true };
    expect(slideTopProblems(level([ring, eave], { player: at(0, 72.77, 0), cp: at(2, 72.77, 2), enemy: at(-2, 72.77, -2) })).filter((q) => !q.includes('across'))).toEqual([]);
  });
  it('the fence: a flagged cap wider than 1.5 m is reported unless an allowlist entry names that exact piece; 1.5 m passes', () => {
    const wide: Solid = { id: 902, box: box3(0, 0, 0, 1.6, 1, 4), material: 'stone', tag: 'pagoda', slideTop: true };
    const ok: Solid = { id: 903, box: box3(10, 0, 0, 11.5, 1, 4), material: 'stone', tag: 'pier', slideTop: true };
    expect(slideTopProblems(level([wide, ok], {}))).toEqual([expect.stringContaining('solid 902')]);
    const names = ["a heart's well: its body", "a heart's well: its roof"];
    expect(SLIDE_TOP_ALLOWLIST.map((a) => a.name)).toEqual(names);
    SLIDE_TOP_ALLOWLIST.push({ name: 'test roof', why: 'a pitched roof detail', is: (s) => s.id === 902 });
    try { expect(slideTopProblems(level([wide, ok], {}))).toEqual([]); } finally { SLIDE_TOP_ALLOWLIST.pop(); }
    expect(SLIDE_TOP_ALLOWLIST.map((a) => a.name)).toEqual(names);
  });
  it('a heart\'s well: its body and its roof pass wherever it stands; the same piece wider, taller, square, or under another tag is reported', () => {
    for (const [k, [x, z, y]] of [[66.5, 248, 29.9], [-49.4, -135.6, 6]].entries())
      for (const piece of heartWellPieces([x, z], 0.4, y).solids) {
        const good: Solid = { ...piece, id: 904 + k };
        const all = level([good], {});
        expect(slideTopProblems(all)).toEqual([]);
        expect(SLIDE_TOP_ALLOWLIST.filter((a) => a.is(good, all)), `one entry for ${good.tag}`).toHaveLength(1);
        const { min, max } = good.box;
        const wider = box3(min.x - 0.05, min.y, min.z - 0.05, max.x + 0.05, max.y, max.z + 0.05), taller = box3(min.x, min.y, min.z, max.x, max.y + 0.05, max.z);
        for (const bad of [{ ...good, box: wider }, { ...good, box: taller }, { ...good, shape: undefined }, { ...good, tag: 'well' }, { ...good, tag: good.tag === HEART_WELL.tag ? HEART_WELL.roofTag : HEART_WELL.tag }])
          expect(slideTopProblems(level([{ ...bad, id: 905 }], {}))).toEqual([expect.stringContaining('solid 905')]);
      }
  });
  it('validateLevel reports it: today\'s level unchanged has none; a checkpoint moved onto a flagged pier is rejected', { timeout: 600_000 }, () => {
    const L = buildAscent(1);
    expect(validateLevel(L).filter((q) => q.includes('slide-off'))).toEqual([]);
    const c = L.checkpoints[0];
    L.solids.push({ id: 99999, box: box3(c.pos.x - 0.7, c.pos.y - 3, c.pos.z - 0.7, c.pos.x + 0.7, c.pos.y, c.pos.z + 0.7), material: 'stone', tag: 'pier', slideTop: true });
    expect(validateLevel(L).filter((q) => q.includes('slide-off'))).toEqual([expect.stringContaining(`checkpoint ${c.id}`)]);
  });
});
