// THE BLUE KNIGHT's BAY, row 4: FROM ABOVE. Over the hump before the gap, and down from the rim where the real player can get up there on foot, against
// a player who runs in by the gap. The ways are found first with the real player alone, always from ground outside the bay; then run with the knight
// asleep at his post. The player strikes as soon as he can and answers nothing.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { distXZ, Rng } from '../../core/math';
import { realStandable } from '../../world/forestGround';
import { bay, begin, type Bench, D5, GAP, inBay, med, MIDDLE, ON, press, say, show, spurTops, striker, T, wayAt, type XZ } from './dugoutbay.testkit';

const TRIES = 10;
const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const dirTo = (b: Bench, q: XZ): XZ => ({ x: q.x - b.p.pos.x, z: q.z - b.p.pos.z });

/** a way in from above: its start, on real ground outside, and how he goes; null: the way is behind him */
interface Way { name: string; from: XZ; drive(b: Bench): () => InputState | null }

/** m he has not come farther in 0.4 s: he jumps */
function hops(b: Bench): () => boolean {
  let at: XZ = { ...b.p.pos }, n = 0;
  return () => {
    if (apart(at, b.p.pos) > 0.15) (at = { x: b.p.pos.x, z: b.p.pos.z }), (n = 0);
    return ++n % 24 === 0;
  };
}

/** up the hump to one of its tops, then straight at the gap, at a run or with a jump and a double jump */
function overHump(top: XZ, from: XZ, jump: boolean): Way {
  return {
    name: `over the hump at ${show(top)}${jump ? ', jumping' : ''}`,
    from,
    drive: (b) => {
      const g = b.ground!, field = g.field(top, null), hop = hops(b);
      let up = false, k = 0;
      return () => {
        if (!up && b.p.body.grounded && apart(b.p.pos, top) < 0.8) up = true;
        if (!up) return press(b, g.way(b.p.pos, top, field, null).dir, hop() ? ['jump'] : []);
        if (b.p.pos.x < GAP.x1 - 1) return null;
        const press1 = jump && (k === 0 || k === 18);
        k++;
        return press(b, dirTo(b, { x: -50, z: 648 }), press1 || (!jump && hop()) ? ['jump'] : [], jump ? ['jump'] : []);
      };
    },
  };
}

/** THE RIM, on foot: ground joined, by steps a body walks, to the level's own paths or to the maze's dead end. For each of 48 directions the first
 *  such place within 16 m of the bay's middle and more than 8 m over the floor, and the last 15 m of the way there */
function rims(): Way[] {
  const { level, floor, ground } = bay();
  const hf = ground.ph.terrain;
  const x0 = Math.max(-130, hf.data.originX + 1), z0 = Math.max(590, hf.data.originZ + 1);
  const nx = Math.floor((Math.min(20, hf.maxX - 1) - x0) * 2), nz = Math.floor((Math.min(740, hf.maxZ - 1) - z0) * 2);
  const at = (c: number): XZ => ({ x: x0 + (c % nx) / 2, z: z0 + Math.floor(c / nx) / 2 });
  const cell = (q: XZ): number => {
    const i = Math.round((q.x - x0) * 2), j = Math.round((q.z - z0) * 2);
    return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i;
  };
  const before = new Int32Array(nx * nz).fill(-1); // (itself: a beginning)
  const whose = new Map<number, string>(), queue: number[] = [];
  const begins = (q: XZ, name: string) => {
    const c = cell(q);
    if (c < 0 || before[c] >= 0 || !realStandable(hf, at(c).x, at(c).z)) return;
    before[c] = c;
    whose.set(c, name);
    queue.push(c);
  };
  begins(D5, 'D5');
  for (const p of level.paths ?? []) for (const q of p.points) if (Math.abs(q.y - hf.height(q.x, q.z)) < 1) begins(q, p.id);
  for (let k = 0; k < queue.length; k++) {
    const c = queue[k], i = c % nx, j = Math.floor(c / nx), y = hf.height(at(c).x, at(c).z);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (i + a < 0 || i + a >= nx || j + b < 0 || j + b >= nz) continue;
      const q = (j + b) * nx + i + a, w = at(q);
      if (before[q] >= 0 || Math.abs(hf.height(w.x, w.z) - y) > 0.7 || !realStandable(hf, w.x, w.z)) continue;
      before[q] = c;
      queue.push(q);
    }
  }
  const out: Way[] = [], edges: XZ[] = [];
  let standing = 0;
  for (let k = 0; k < 48; k++) {
    const a = (2 * Math.PI * k) / 48;
    let any = false;
    for (let d = 4; d <= 16; d += 0.25) {
      const q = { x: MIDDLE.x + Math.sin(a) * d, z: MIDDLE.z + Math.cos(a) * d };
      if (hf.height(q.x, q.z) < floor + 8 || !realStandable(hf, q.x, q.z)) continue;
      if (!any) (any = true), standing++;
      const c = cell(q);
      if (c < 0 || before[c] < 0) continue; // (a farther one may be joined)
      if (edges.some((e) => apart(e, q) < 1.5)) break;
      edges.push(q);
      const cells: XZ[] = [];
      let e = c;
      while (cells.length < 30 && before[e] !== e) cells.push(at(e)), (e = before[e]);
      cells.push(at(e));
      let root = e;
      while (before[root] !== root) root = before[root];
      cells.reverse();
      out.push({ name: `down from the rim at ${show(q)} (on foot from "${whose.get(root)}")`, from: cells[0], drive: (b) => downRim(b, cells) });
      break;
    }
  }
  say('r4', `the rim: ground to stand on in ${standing} of 48 directions, ${out.length} places of it joined on foot to a path of the level or to D5`);
  return out;
}
function downRim(b: Bench, cells: readonly XZ[]): () => InputState | null {
  const hop = hops(b), edge = cells[cells.length - 1];
  const high = b.ground!.ph.terrainHeight(edge.x, edge.z);
  let i = 0;
  return () => {
    while (i < cells.length && apart(b.p.pos, cells[i]) < 0.7) i++;
    // (over the edge: from there on he falls, and is after the knight)
    if (i >= cells.length && b.p.pos.y < high - 1.5) return null;
    return press(b, dirTo(b, i < cells.length ? cells[i] : MIDDLE), hop() ? ['jump'] : []);
  };
}

/** THE REAL PLAYER ALONE on this way: does he end on his feet in the bay, unhurt, not put back by the game? */
function comes(w: Way): string {
  const { level, knight, ground, floor } = bay();
  const b = begin({ level, knight, ground, at: w.from, empty: true });
  const go = w.drive(b);
  let behind = false;
  while (b.t() < 20 && b.p.alive()) {
    if (!behind) {
      const i = go();
      if (i) b.step(i);
      else behind = true;
      continue;
    }
    if (b.p.body.grounded && b.p.pos.y < floor + 1 && b.p.pos.x < GAP.x1) return b.s.returned.length || b.s.hearts ? 'hurt or put back' : '';
    b.step(press(b, dirTo(b, MIDDLE)));
  }
  return `he is at ${show(b.p.pos)}, y ${b.p.pos.y.toFixed(1)}, after 20 s`;
}

interface Try { came: boolean; name: string; woke: { far: number; plan: number; up: number; why: string } | null; behind: number; struck: number; lost: number; hearts: number; text: string }
/** one try with the knight asleep at his post, until 1 s after he has turned to him */
function run(w: Way, seed: number): Try {
  const { level, knight, ground, floor } = bay();
  const b = begin({ level, knight, ground, at: ground.near(w.from, new Rng(0x04ab + seed * 7919), 0.2) });
  const go = w.drive(b), strike = striker(b);
  let over = false, came = false, behind = 0, struck = 0, turned = -1;
  b.sim.events.on('hit', (e) => {
    if (e.targetId !== b.h.id || e.attackerId !== b.p.id) return;
    struck++;
    if (turned < 0 && !b.h.inFront(b.p.pos)) behind++;
  });
  while (b.t() < 30 && b.p.alive() && b.h.alive() && (turned < 0 || b.t() < turned + 1)) {
    const i = over ? null : go();
    if (!i) over = true;
    b.step(i ?? strike());
    if ((inBay(b.p.pos) || (b.p.pos.x < GAP.x1 && distXZ(b.p.pos, b.h.pos) < 4)) && b.p.pos.y < floor + 4) came = true; // (on the hump he has not come in)
    // TURNED TO HIM: awake, free to turn, and the player before his front
    if (turned < 0 && b.s.woke && b.h.debug().action !== 'stagger' && b.h.inFront(b.p.pos)) turned = b.t();
  }
  const k = b.s.woke;
  const text = `seed ${seed}, ${w.name}: ${!came ? `he does NOT come in, he is at ${show(b.p.pos)}` : k ? `he wakes at ${k.t.toFixed(1)} s (${k.why}), the player ${k.far.toFixed(2)} m away (${k.plan.toFixed(2)} in plan, ${k.up.toFixed(1)} m over him)` : 'HE NEVER WAKES'}; struck ${struck} times, ${behind} from behind before he turned${turned < 0 ? ' (he never did)' : ` (at ${turned.toFixed(1)} s)`}; he lost ${b.s.lost.toFixed(0)}, the player ${b.s.hearts} hearts`;
  return { came, name: w.name, woke: k, behind, struck, lost: b.s.lost, hearts: b.s.hearts, text };
}

describe.runIf(ON)('the blue knight’s bay, row 4: from above', () => {
  it('he notices one from above no later than one who walks in, and is struck from behind at most once', () => {
    const { ground } = bay();
    // THE WAYS, tried by the real player alone
    const starts = [D5, { x: -38, z: 648 }, { x: -38, z: 645 }].filter((q) => ground.free(q.x, q.z));
    const humps: Way[] = [];
    let tried = 0;
    for (const top of spurTops().slice(0, 8))
      for (const jump of [true, false]) {
        const w = starts.map((from) => overHump(top, from, jump)).find((q) => (tried++, comes(q) === ''));
        if (w) humps.push(w);
      }
    say('r4', `over the hump: ${tried} tried, ${humps.length} ways in: ${humps.map((w) => w.name).join(' | ') || 'none'}`);
    const down: Way[] = [];
    for (const w of rims()) {
      const why = comes(w);
      if (!why) down.push(w);
      else say('r4', `${w.name}: ${why}`);
    }
    say('r4', `down from the rim: ${down.length} ways in: ${down.map((w) => w.name).join(' | ') || 'none, so all tries go over the hump'}`);
    // half of the tries each, where there are both
    const ways = Array.from({ length: TRIES }, (_, i): Way | undefined => {
      const list = down.length && (i % 2 || !humps.length) ? down : humps;
      return list[(down.length && humps.length ? i >> 1 : i) % Math.max(1, list.length)];
    }).filter((w): w is Way => !!w);
    const above = ways.map((w, i) => run(w, i + 1));
    // ON FOOT: from before the gap, the way round the hump already behind him
    const foot: Way = { name: 'on foot by the gap', from: wayAt(-45), drive: () => () => null };
    const walked = Array.from({ length: TRIES }, (_, i) => run(foot, i + 1));
    for (const r of [...above, ...walked]) say('r4', r.text);
    const sum = (name: string, rs: readonly Try[]) => {
      const woke = rs.flatMap((r) => (r.came && r.woke ? [r.woke] : []));
      const [far, plan] = [med(woke.map((k) => k.far)), med(woke.map((k) => k.plan))];
      const most = Math.max(0, ...rs.filter((r) => r.came).map((r) => r.behind));
      say('r4', `${name}: came in ${rs.filter((r) => r.came).length} of ${rs.length}, he woke ${woke.length} times, the player ${far.toFixed(2)} m away at the median (${plan.toFixed(2)} in plan; least ${Math.min(...woke.map((k) => k.far)).toFixed(2)}), struck from behind at most ${most} times, ${rs.filter((r) => r.behind > 1).length} tries with more than one`);
      return { came: rs.filter((r) => r.came).length, woke: woke.length, far, most };
    };
    const [a, f] = [sum('from above', above), sum('on foot', walked)];
    expect(a.came, 'tries that came in from above').toBeGreaterThanOrEqual(8);
    expect(f.came, 'tries that came in on foot').toBe(TRIES);
    expect(a.woke, 'he wakes every time').toBe(a.came);
    expect(a.far, 'the player’s distance when he wakes, from above').toBeGreaterThanOrEqual(f.far);
    expect(a.most, 'blows from behind before he has turned').toBeLessThanOrEqual(1);
  }, T);
});
