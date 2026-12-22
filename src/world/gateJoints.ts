// NO WAY THROUGH A JOINT (the lead's rule, 2026-12-22): every barred gate's bar, every boss's seal and every fort's door closes its
// opening. At both sides and at the top (and at the floor where it does not rest on it) it either touches its frame FACE TO FACE over at
// least 25 cm of its depth, all along that side, or reaches at least 5 cm into it, or lies flat against the frame's face and laps it by 5 cm; and no two pieces of a shut line (doors, seals, bars, a
// fight's wards, and the walls they stand against) meet only at an edge or a corner with nothing behind the joint. Such a joint has no
// width, but a line, a Phase step or a sampled check goes through it (the palace's gate 1 corner; gate 8's bar).
import type { Level, Solid } from '../core/contract';
import type { Box3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';

//
// WHAT IT FINDS (the captain's bar, after Sol's planted leaks): every stretch of a joint of 15 cm and more that is not closed, at the sides,
// above and below, wherever it lies; and seams at an edge only, 40 cm and longer, upright or level. A body is 70 cm wide.
// ITS LIMITS, accepted: a gap or slot shorter than 15 cm along the joint (a 4 mm crack, an 8 cm slot) may pass; a hole through a wall that
// does not touch the bar is no joint and is not looked for; what the level leaves open over a fight's wards is theirs by design.
export const JOINT = { contact: 0.25, overlap: 0.05, touch: 0.01, step: 0.025, slot: 0.15, seam: 0.4 };
type Axis = 'x' | 'z';
type P3 = { x: number; y: number; z: number };
export interface Closer { name: string; box: Box3; kind: 'door' | 'seal' | 'bar' | 'ward' }

/** everything that shuts a line, with its fort's or gate's number */
export function closers(level: Level): Closer[] {
  const out: Closer[] = [];
  for (const f of level.forts) {
    if (f.gate) out.push({ name: `fort ${f.id}'s door`, box: f.gate, kind: 'door' });
    (f.seal ?? []).forEach((box, i) => out.push({ name: `fort ${f.id}'s seal${i ? ` ${i + 1}` : ''}`, box, kind: 'seal' }));
    (f.wards ?? []).forEach((box, i) => out.push({ name: `fort ${f.id}'s ward ${i}`, box, kind: 'ward' }));
  }
  for (const g of level.barredGates ?? []) g.bar.forEach((box, i) => out.push({ name: `barred gate ${g.id}'s bar${i ? ` ${i + 1}` : ''}`, box, kind: 'bar' }));
  return out;
}
const near = (a: Box3, b: Box3, m: number) => a.min.x - m < b.max.x && a.max.x + m > b.min.x && a.min.y - m < b.max.y && a.max.y + m > b.min.y && a.min.z - m < b.max.z && a.max.z + m > b.min.z;
/** a solid as it collides: a round post by its circle, not by its box */
interface Piece { box: Box3; round?: boolean }
const pieceOf = (s: Solid): Piece => ({ box: s.box, round: s.shape === 'cylinder' });
const holds = ({ box: b, round }: Piece, p: P3): boolean => {
  if (!(p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z)) return false;
  if (!round) return true;
  // (as `core/physics.ts`: the circle inscribed in its footprint, however long that is: a post resized to a block and still round is a post)
  const rad = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  return (p.x - (b.min.x + b.max.x) / 2) ** 2 + (p.z - (b.min.z + b.max.z) / 2) ** 2 < rad * rad;
};

/** `contact`, `overlap`: the least along the side; `gap`: the longest stretch of it (m) where it has neither enough contact nor enough overlap */
export interface SideFit { side: 'low' | 'high' | 'top' | 'floor'; contact: number; overlap: number; gap: number; at: P3 | null; ok: boolean }
/** how a closer whose width runs along `w` meets its frame, looked at every STEP along each side, over its whole length */
export function fitOf(box: Box3, w: Axis, solids: readonly Solid[], ground: (x: number, z: number) => number): SideFit[] {
  const t: Axis = w === 'x' ? 'z' : 'x', thick = box.max[t] - box.min[t], N = Math.max(20, Math.min(80, Math.ceil(thick / 0.02)));
  const round = solids.filter((s) => near(s.box, box, 0.3)).map(pieceOf);
  const earth = (p: P3) => ground(p.x, p.z) > p.y;
  const inside = (p: P3) => earth(p) || round.some((b) => holds(b, p));
  // (an overlap is one piece that crosses the joint: it holds the point inside the bar AND the one just outside it)
  const crosses = (a: P3, b: P3) => (earth(a) && earth(b)) || round.some((q) => holds(q, a) && holds(q, b));
  return (['low', 'high', 'top', 'floor'] as const).map((side) => {
    const upright = side === 'low' || side === 'high', length = upright ? box.max.y - box.min.y : box.max[w] - box.min[w];
    const at = (u: number, v: number, d: number): P3 => {
      const p = { x: 0, y: 0, z: 0 };
      p[t] = box.min[t] + thick * u;
      if (upright) (p.y = box.min.y + v), (p[w] = side === 'low' ? box.min[w] - d : box.max[w] + d);
      else (p[w] = box.min[w] + v), (p.y = side === 'floor' ? box.min.y - d : box.max.y + d);
      return p;
    };
    let contact = Infinity, overlap = Infinity, run = 0, gap = 0, where: P3 | null = null;
    for (let v = JOINT.step / 2; v < length; v += JOINT.step) {
      let n = 0;
      for (let k = 0; k < N; k++) if (inside(at((k + 0.5) / N, v, JOINT.touch / 2))) n++;
      const c = (n / N) * thick;
      // (THE SMALLEST overlap anywhere over the bar's thickness: a round post curves away from it (the lead, 30dad56c). To 10 cm, in 5 mm)
      let deep = 0.1;
      for (let k = 0; k <= 20 && deep > 0; k++) {
        const u = 0.001 + (0.998 * k) / 20, out = at(u, v, JOINT.touch / 2);
        let d = 0;
        while (d < deep - 1e-9 && crosses(at(u, v, -(d + 0.005) + 1e-4), out)) d += 0.005;
        deep = Math.min(deep, d);
      }
      // (LAPPED: a bar before its opening, flat against the frame's face and over the opening's edge by 5 cm and more (the palace's gate 8; the
      //  lead). The frame is a piece that goes on past the bar's own edge there: one that ends behind the bar closes nothing)
      const lapped = [-JOINT.touch / 2 / thick, 1 + JOINT.touch / 2 / thick].some((u) => [0.005, 0.02, 0.035, JOINT.overlap - 1e-3].every((d) => crosses(at(u, v, -d), at(u, v, JOINT.touch / 2))));
      contact = Math.min(contact, c);
      overlap = Math.min(overlap, deep);
      // (at the floor a bar, however thin, may simply rest on it: over all its depth)
      const shut = c >= JOINT.contact - 1e-6 || deep >= JOINT.overlap - 1e-9 || lapped || (side === 'floor' && c >= thick * 0.95);
      run = shut ? 0 : run + JOINT.step;
      if (run > gap) (gap = run), (where = at(0.5, v, 0));
    }
    return { side, contact, overlap, gap, at: where, ok: gap < JOINT.slot - JOINT.step - 1e-9 };
  });
}
/** the fit along whichever way the box closes its opening (its longer side; for one nearly square, the way that fits better) */
export function bestFit(box: Box3, solids: readonly Solid[], ground: (x: number, z: number) => number): { along: Axis; sides: SideFit[] } {
  const dx = box.max.x - box.min.x, dz = box.max.z - box.min.z, long: Axis = dx >= dz ? 'x' : 'z', a = { along: long, sides: fitOf(box, long, solids, ground) };
  if (Math.min(dx, dz) < 0.6 * Math.max(dx, dz)) return a;
  const other: Axis = long === 'x' ? 'z' : 'x', b = { along: other, sides: fitOf(box, other, solids, ground) };
  const good = (q: { sides: SideFit[] }) => q.sides.filter((s) => s.ok).length;
  const least = (q: { sides: SideFit[] }) => Math.min(...q.sides.filter((s) => s.side === 'low' || s.side === 'high').map((s) => Math.max(s.contact, s.overlap)));
  return good(b) > good(a) || (good(b) === good(a) && least(b) > least(a)) ? b : a;
}

/** m: his body's width */
const BODY_WIDE = 0.7;
/** WHAT STANDS BEHIND A ROUND POST beside a door, a seal or a bar: a post is a frame only where the wall beyond it runs into it: its end lies inside
 *  the post over at least 25 cm of the wall's thickness, the rule's first half (the lead, a235cc20). (A wall that ends at a round post's box touches it along a line: the palace's gate 1.) Told where that
 *  is missing over 15 cm of the bar's height and more. */
export function roundFrameProblems(level: Level, ground: (x: number, z: number) => number): string[] {
  const out: string[] = [];
  for (const c of closers(level)) {
    if (c.kind === 'ward') continue;
    const w = bestFit(c.box, level.solids, ground).along, t: Axis = w === 'x' ? 'z' : 'x', B = c.box;
    for (const side of ['low', 'high'] as const) {
      const edge = side === 'low' ? B.min[w] : B.max[w], sign = side === 'low' ? -1 : 1;
      const beside = level.solids.filter((s) => s.box.min.y < B.max.y - JOINT.slot && s.box.max.y > B.min.y + JOINT.slot && s.box.min[t] < B.max[t] && s.box.max[t] > B.min[t] && s.box.min[w] < edge + 0.3 && s.box.max[w] > edge - 0.3 && (side === 'low' ? s.box.min[w] < edge : s.box.max[w] > edge));
      const flat = beside.filter((s) => s.shape !== 'cylinder');
      for (const post of beside.filter((s) => s.shape === 'cylinder')) {
        const cw = (post.box.min[w] + post.box.max[w]) / 2, ct = (post.box.min[t] + post.box.max[t]) / 2, rad = Math.min(post.box.max.x - post.box.min.x, post.box.max.z - post.box.min.z) / 2;
        if ((cw - edge) * sign < 0 || Math.abs(cw - edge) > rad + 0.3) continue; // (it stands beside the bar's end)
        // DOES A FLAT PIECE GO ON BEHIND THE POST at height y: itself, or by flat pieces that meet face to face over 25 cm, to a body's width past the
        // post's far side, or into the ground there
        const far = cw + sign * (rad + BODY_WIDE), round = level.solids.filter((s) => s.shape !== 'cylinder' && near(post.box, s.box, 3));
        const goesOn = (s: Solid, y: number): boolean => {
          const line = [s], end = (q: Solid) => (sign > 0 ? q.box.max[w] : q.box.min[w]);
          for (let n = 0; n < line.length; n++) {
            const q = line[n], e = end(q);
            if ((e - far) * sign >= -1e-6 || ((e - cw) * sign > 0 && ground(w === 'x' ? e : (q.box.min.x + q.box.max.x) / 2, w === 'x' ? (q.box.min.z + q.box.max.z) / 2 : e) > y)) return true;
            for (const r of round)
              if (!line.includes(r) && r.box.min.y <= y && r.box.max.y >= y && r.box.min[w] <= q.box.max[w] + JOINT.touch && r.box.max[w] >= q.box.min[w] - JOINT.touch && Math.min(r.box.max[t], q.box.max[t]) - Math.max(r.box.min[t], q.box.min[t]) >= JOINT.contact - 1e-6) line.push(r);
          }
          return false;
        };
        let run = 0, worst = 0;
        for (let y = B.min.y + JOINT.step / 2; y < Math.min(B.max.y, post.box.max.y); y += JOINT.step) {
          // (a flat frame at the bar's own end at this height: the post is not what closes it. It must close the joint itself: touch the bar's
          //  end over 25 cm of its depth, and GO ON past the post into the wall (Sol on #527: a 4 cm sliver inside the post, then a plate that
          //  stuck out of it and ended short of the wall, 0.95 m open behind them))
          const own = flat.filter((s) => s.box.min.y <= y && s.box.max.y >= y && goesOn(s, y));
          let met = 0;
          for (let u = B.min[t] + 0.005; u < B.max[t]; u += 0.01) if (own.some((s) => u > s.box.min[t] && u < s.box.max[t] && edge + sign * JOINT.touch / 2 > s.box.min[w] && edge + sign * JOINT.touch / 2 < s.box.max[w])) met += 0.01;
          let shut = met >= JOINT.contact - 1e-6 || ground(cw + sign * rad, ct) > y;
          for (const q of shut ? [] : level.solids) {
            if (q === post || q.shape === 'cylinder' || q.box.min.y > y || q.box.max.y < y || q.box.max[t] < ct - rad || q.box.min[t] > ct + rad) continue;
            if (sign > 0 ? q.box.min[w] > cw + rad || q.box.max[w] < cw + rad : q.box.max[w] < cw - rad || q.box.min[w] > cw - rad) continue;
            if (!goesOn(q, y)) continue;
            let deep = 0;
            for (let z = Math.max(q.box.min[t], ct - rad); z <= Math.min(q.box.max[t], ct + rad) && !shut; z += 0.005) {
              const chord = Math.sqrt(Math.max(0, rad * rad - (z - ct) ** 2)), face = cw + sign * chord; // (the post's skin on the far side there)
              deep = (sign > 0 ? face - q.box.min[w] : q.box.max[w] - face) > 0 ? deep + 0.005 : 0;
              if (deep >= JOINT.contact) shut = true;
            }
            if (shut) break;
          }
          run = shut ? 0 : run + JOINT.step;
          worst = Math.max(worst, run);
        }
        if (worst >= JOINT.slot - JOINT.step - 1e-9) out.push(`${c.name}: the round post beside its ${side} side, solid ${post.id} (${post.tag ?? post.material}), has no wall running into it from behind over ${worst.toFixed(2)} m of height (its end inside the post over ≥ ${JOINT.contact} m of its thickness)`);
      }
    }
  }
  return out;
}

/** two pieces of a shut line that meet only at an edge, upright or level, with a free way past it on both sides */
export function edgeJoints(level: Level, ground: (x: number, z: number) => number): string[] {
  const shut = closers(level), out: string[] = [], e = JOINT.touch;
  type Named = Piece & { name: string; ward?: boolean };
  // (a round post has no edge to meet at; it counts for what stands behind a seam)
  const walls: Named[] = level.solids.filter((s) => s.shape !== 'cylinder' && shut.some((c) => near(c.box, s.box, e))).map((s) => ({ name: `solid ${s.id} (${s.tag ?? s.material})`, box: s.box }));
  const all: Named[] = [...shut.map((c) => ({ name: c.name, box: c.box, ward: c.kind === 'ward' })), ...walls];
  const every: Piece[] = [...shut.map((c) => ({ box: c.box })), ...level.solids.filter((s) => shut.some((c) => near(c.box, s.box, 0.5))).map(pieceOf)];
  const AX = ['x', 'y', 'z'] as const;
  for (let i = 0; i < shut.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const A = all[i].box, B = all[j].box;
      if (!near(A, B, e)) continue;
      const len = (k: 'x' | 'y' | 'z') => Math.min(A.max[k], B.max[k]) - Math.max(A.min[k], B.min[k]);
      const long = AX.filter((k) => len(k) > e);
      if (long.length !== 1 || len(long[0]) < JOINT.seam) continue; // (they share a line, not a face and not a corner point)
      const l = long[0], [a, b] = AX.filter((k) => k !== l);
      // (over a fight's ward the level is open by design: no seam at its top)
      if (l !== 'y' && all[i].ward && (A.min.y + A.max.y) / 2 < Math.max(A.min.y, B.min.y)) continue;
      const mid = (k: 'x' | 'y' | 'z') => (Math.min(A.max[k], B.max[k]) + Math.max(A.min[k], B.min[k])) / 2;
      const [l0, l1] = [Math.max(A.min[l], B.min[l]), Math.min(A.max[l], B.max[l])], sa = (A.min[a] + A.max[a]) / 2 < mid(a) ? 1 : -1, sb = (A.min[b] + A.max[b]) / 2 < mid(b) ? 1 : -1, d = 0.03;
      const others = every.filter((q) => q.box !== A && q.box !== B);
      // (the two free quarters at the seam: open on both sides over 15 cm of it is a way through)
      let run = 0;
      for (let v = l0 + JOINT.step / 2; v < l1; v += JOINT.step) {
        const free = (da: number, db: number) => { const p = { x: 0, y: 0, z: 0 }; p[l] = v; p[a] = mid(a) + da; p[b] = mid(b) + db; return ground(p.x, p.z) < p.y && !others.some((q) => holds(q, p)); };
        run = free(sa * d, -sb * d) && free(-sa * d, sb * d) ? run + JOINT.step : 0;
        if (run < JOINT.slot - JOINT.step - 1e-9) continue;
        const p = { x: mid('x'), y: mid('y'), z: mid('z') }; p[l] = v;
        out.push(`${all[i].name} and ${all[j].name} meet only at ${l === 'y' ? 'an edge' : 'a level edge'}, at (${p.x.toFixed(2)}, ${p.y.toFixed(1)}, ${p.z.toFixed(2)})`);
        break;
      }
    }
  return out;
}

/** the level row: every door, seal and bar fits its frame, and no shut line has a joint at an edge only */
export function gateJointProblems(level: Level, phys: PhysicsWorld): string[] {
  const ground = (x: number, z: number) => phys.terrainHeight(x, z), out: string[] = [];
  for (const c of closers(level)) {
    if (c.kind === 'ward') continue; // (a fight's wards stand on and beside walls by design; their joints are checked below)
    for (const s of bestFit(c.box, level.solids, ground).sides) if (!s.ok) out.push(`${c.name}: its ${s.side === 'low' || s.side === 'high' ? `${s.side} side` : s.side} is open over ${s.gap.toFixed(2)} m, at (${s.at!.x.toFixed(2)}, ${s.at!.y.toFixed(2)}, ${s.at!.z.toFixed(2)}): it touches its frame over ${s.contact.toFixed(2)} m of depth (≥ ${JOINT.contact}) and, where it reaches least, ${s.overlap.toFixed(3)} m into it (≥ ${JOINT.overlap})`);
  }
  return [...out, ...roundFrameProblems(level, ground), ...edgeJoints(level, ground)];
}

/** THE SHAPE THE PHYSICS USES IS THE BOX THE LEVEL STATES (the lead, 87f5a7c6). A round piece collides as the circle INSCRIBED in its
 *  footprint (`Solid.shape`, `core/physics.ts`), so a footprint that is not square states ground the piece does not stand on: the palace's
 *  gate 1 was four round posts resized into blocks that stayed round. `ROUND_IN_A_LONG_BOX`: the declared exceptions, by name. */
export const ROUND_IN_A_LONG_BOX: { name: string; why: string; is: (s: Solid) => boolean }[] = [
  { name: "the two wall ends' posts at the pond stair's foot, in the Bandit King's fort", why: 'cut back and made round on purpose, so that nobody lodges between it and the bank (`stairFootPostsBack`, ascent/build.ts)', is: (s) => s.tag === 'wall-post' && [-40.4, -36.6].some((x) => Math.abs(s.box.min.x - x) < 0.1) && Math.abs(s.box.min.z + 78.7) < 0.1 },
  { name: 'a loose natural stone', why: 'its outline is drawn, irregular, round its box; it frames nothing, and where one stood in a joint the joint check counts its circle', is: (s) => s.material === 'rock' && (s.tag === 'outcrop' || s.tag === 'rock') },
];
export function shapeProblems(level: Level): string[] {
  const out: string[] = [];
  for (const s of level.solids) {
    if (s.shape !== 'cylinder' || ROUND_IN_A_LONG_BOX.some((q) => q.is(s))) continue;
    const dx = s.box.max.x - s.box.min.x, dz = s.box.max.z - s.box.min.z;
    if (Math.abs(dx - dz) > 0.02) out.push(`solid ${s.id} (${s.tag ?? s.material}) at (${s.box.min.x.toFixed(1)}, ${s.box.min.z.toFixed(1)}): its box is ${dx.toFixed(2)} × ${dz.toFixed(2)} m, but it is round and collides as a post ${Math.min(dx, dz).toFixed(2)} m thick`);
  }
  return out;
}
