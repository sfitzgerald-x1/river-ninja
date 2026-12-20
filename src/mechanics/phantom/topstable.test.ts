/**
 * TOPS (the Mechanics Lead's ruling on low tops and free kills), in one file the reviewer reads as tables.
 *
 * THE TABLE: a top (1 × 1, 2 × 2, 4 × 4, or a 0.6 m-wide wall 6 m long) of height h, the player held on it — at the
 * edge nearest the group or at its centre — and a group of three phantoms 5–7 m away on the ground; he throws a shuriken
 * at the nearest member whenever he can for 60 s (unlimited health, so the cell runs its full minute). Counted: their
 * strike starts (tells), their hits on him, their phase-outs, his kills.
 *   (A) LOW TOPS ARE NOT SHELTER — where a strike can reach him (his feet within 2.0 m of its landing, with the hit's own
 *       clear line) they strike him with the full mark and tell;
 *   (B) NO FREE KILLS FROM ANY HEIGHT — where no strike of any kind exists he kills NOTHING: a member with no strike
 *       phases out instead of standing in his throw line.
 * The invariant asserted in every cell: his kills > 0 only where they also land hits on him (no cell where he kills and
 * they cannot answer). The full table runs with TOPS_TABLE=1 (long form); the default run takes the rows below.
 */
import { describe, expect, it } from 'vitest';
import { box3, type Vec3 } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { alertOn, at, flatLevel, setupReal, solid, spawn } from './testkit';
import { CHEST } from './appear';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = (globalThis as B).process?.env ?? {};

type Top = '1x1' | '2x2' | '4x4' | 'wall';
type Out = { tells: number; hits: number; phaseOuts: number; kills: number; arrivals: number; closestArrival: number; returns: number; closestReturn: number; heldAtEnd: number; fromBelow: number; flagged: number; flagMismatch: number };

function size(top: Top): { hx: number; hz: number } {
  return top === '1x1' ? { hx: 0.5, hz: 0.5 } : top === '2x2' ? { hx: 1, hz: 1 } : top === '4x4' ? { hx: 2, hz: 2 } : { hx: 3, hz: 0.3 };
}

/** One fight: a block top (or a raised DECK with open ground under it, `deck`), the player held at `spot` (or, with
 *  `hop`, alternating every 3 s between the spot and the ground 3 m south of the top), throwing or not, `seconds` long. */
function fight(o: { top: Top; h: number; back: number; seconds?: number; throwing?: boolean; deck?: boolean; hop?: boolean; stepDownAt?: number }): Out {
  const { hx, hz } = size(o.top);
  const solids = o.deck ? [solid(box3(-hx, o.h - 0.2, -hz, hx, o.h, hz), 'wood', 'deck')] : [solid(box3(-hx, 0, -hz, hx, o.h, hz), 'stone', 'rock')];
  const level = flatLevel(solids);
  // the group south (+z) of the top; under a deck, two of them stand beneath it
  const sp = o.deck
    ? [spawn(911, at(-0.6, 0, 0), Math.PI, 'phantom', { groupId: 9 }), spawn(912, at(0.6, 0, 0.3), Math.PI, 'phantom', { groupId: 9 }), spawn(913, at(0, 0, hz + 6), Math.PI, 'phantom', { groupId: 9 })]
    : [spawn(911, at(-2.5, 0, hz + 5), Math.PI, 'phantom', { groupId: 9 }), spawn(912, at(2.5, 0, hz + 5), Math.PI, 'phantom', { groupId: 9 }), spawn(913, at(0, 0, hz + 7), Math.PI, 'phantom', { groupId: 9 })];
  const onTop: Vec3 = { x: 0, y: o.h + 0.01, z: hz - 0.3 - o.back };
  const below: Vec3 = { x: 0, y: 0.01, z: hz + 3 };
  const w = setupReal(sp, onTop, level) as B;
  const p = w.player;
  p.health.max = 999;
  p.health.hp = 999;
  const ids = new Set((w.phantoms as B[]).map((q) => q.id));
  const out: Out = { tells: 0, hits: 0, phaseOuts: 0, kills: 0, arrivals: 0, closestArrival: Infinity, returns: 0, closestReturn: Infinity, heldAtEnd: 0, fromBelow: 0, flagged: 0, flagMismatch: 0 };
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (!ids.has(e.enemyId)) return;
    out.tells++;
    if (env.TOPS_DBG) { const q = (w.phantoms as B[]).find((x) => x.id === e.enemyId); console.log(`TELL t ${w.sim.time.toFixed(2)} #${e.enemyId} at (${q.pos.x.toFixed(2)}, ${q.pos.y.toFixed(2)}, ${q.pos.z.toFixed(2)}) leap → ${q.leapTo ? `(${q.leapTo.x.toFixed(2)}, ${q.leapTo.y.toFixed(2)}, ${q.leapTo.z.toFixed(2)})` : '-'} him (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})`); }
  });
  w.sim.events.on('teleport', (e: B) => {
    if (!ids.has(e.actorId) || e.phase !== 'appear') return;
    out.arrivals++;
    out.closestArrival = Math.min(out.closestArrival, Math.hypot(e.to.x - p.pos.x, e.to.z - p.pos.z));
    // (a RETURN from a phase-out: the held member's marked arrival)
    const rq = (w.phantoms as B[]).find((x) => x.id === e.actorId);
    if (rq?.perchReturn) { out.returns++; out.closestReturn = Math.min(out.closestReturn, Math.hypot(e.to.x - p.pos.x, e.to.z - p.pos.z)); }
  });
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) {
      out.hits++;
      const a = (w.phantoms as B[]).find((q) => q.id === e.attackerId);
      if (o.deck && a && a.pos.y + 1.8 < o.h - 0.2 && Math.abs(a.pos.x) < hx + 0.35 && Math.abs(a.pos.z) < hz + 0.35) out.fromBelow++;
    }
    if (e.attackerId === p.id && ids.has(e.targetId) && e.killed) out.kills++;
    if (env.TOPS_DBG && e.attackerId === p.id && ids.has(e.targetId)) { const q = (w.phantoms as B[]).find((x) => x.id === e.targetId); console.log(`PHIT t ${w.sim.time.toFixed(2)} #${e.targetId} dmg ${e.damage} killed ${e.killed ? 1 : 0} · ${q.seq}/${q.role} aware ${q.aware} perch ${q.perchWait ? 1 : 0} nst ${q.noStrikeT.toFixed(2)} at (${q.pos.x.toFixed(1)}, ${q.pos.y.toFixed(2)}, ${q.pos.z.toFixed(1)}) d ${Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z).toFixed(1)} hold ${q.pursueHold ? 1 : 0} fb ${q.fallback ? 1 : 0} returning ${q.returning ? 1 : 0}`); }
  });
  w.run(0.2);
  for (const q of w.phantoms as B[]) alertOn(w, q);
  let lastThrow = -9;
  const secs = o.seconds ?? 60;
  for (let i = 0; i < secs * 60; i++) {
    const alive = (w.phantoms as B[]).filter((q) => !q.dead);
    if (!alive.length) break;
    let foe: B = alive[0], fd = Infinity;
    for (const q of alive) { const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z); if (d < fd) { fd = d; foe = q; } }
    const pressed: B[] = [];
    if (o.throwing !== false && w.sim.time - lastThrow > 0.35) { pressed.push('throw'); lastThrow = w.sim.time; }
    w.step(scriptedInput([], pressed, [], Math.atan2(foe.pos.x - p.pos.x, foe.pos.z - p.pos.z)));
    if (env.TOPS_DBG && i % 30 === 0) { const ctx = w.ctx(); console.log(`ST t ${w.sim.time.toFixed(1)} ` + (w.phantoms as B[]).filter((q) => !q.dead).map((q) => `#${q.id} ${q.seq}/${q.role} aw ${q.aware} perch ${q.perchWait ? 1 : 0} nst ${q.noStrikeT.toFixed(2)} uv ${q.untilVanish.toFixed(1)} fb ${q.fallback ? 1 : 0} tko ${q.takeoff ? 1 : 0} gse ${q.groundStrikeExists(ctx, p.pos) ? 1 : 0} sea ${q.strikeExistsAgainst(ctx, p.pos, false) ? 1 : 0} hp ${q.health.hp} d ${Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z).toFixed(1)}`).join(' | ')); }
    const here = (o.hop && Math.floor(w.sim.time / 3) % 2 === 1) || (o.stepDownAt !== undefined && w.sim.time >= o.stepDownAt) ? below : onTop;
    Object.assign(p.pos, { ...here }); // held (a knock does not carry him off)
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    // (the contract's `untargetable`) the view's flag matches the phase-out state tick for tick, on every member
    for (const q of w.phantoms as B[]) {
      const flag = q.view().untargetable === true;
      const out_ = !q.dead && q.phaseOut && (q.seq === 'vanish' || q.seq === 'gone');
      if (flag) out.flagged++;
      if (flag !== out_) out.flagMismatch++;
    }
  }
  out.phaseOuts = (w.phantoms as B[]).reduce((n, q) => n + (q.perchOuts ?? 0), 0);
  out.heldAtEnd = (w.phantoms as B[]).filter((q) => !q.dead && q.perchWait).length;
  return out;
}

const fmt = (o: Out) => `tells ${o.tells} · hits on him ${o.hits} · phase-outs ${o.phaseOuts} · his kills ${o.kills} · arrivals ${o.arrivals}${o.arrivals ? ` (closest ${o.closestArrival.toFixed(1)} m)` : ''}`;
const HEIGHTS = [0.5, 1.0, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0, 5.5];
/** THE EXPECTED CLASS OF EVERY CELL. 'fight': they strike him (hits on him ≥ 1) — every top up to 2.0 m, from beside it,
 *  except where he stands far enough back that the edge is between his feet and any landing within the blade's reach;
 *  'stand-off': neither side hurts the other (his kills 0, their hits 0) — every top above 2.0 m, and the far-back cells
 *  (4 × 4 centre at 1.5 and 2.0 m: 2 m back, the edge between his feet and every landing within the blade's reach; the
 *  2 × 2 centre at 2.0 m is a FIGHT: a landing beside the top exists from which the cut lands). */
function expected(top: Top, h: number, spot: 'edge' | 'centre'): 'fight' | 'stand-off' {
  if (h > 2.0 + 1e-9) return 'stand-off';
  if (spot === 'centre' && top === '4x4' && h >= 1.5) return 'stand-off';
  return 'fight';
}
const TOPS: Top[] = ['1x1', '2x2', '4x4', 'wall'];

describe('tops', () => {
  it.skipIf(env.TOPS_TABLE !== '1')('THE TABLE (long form): every top × height × edge / centre — each cell its expected class, and no cell where he kills and they cannot answer', () => {
    const lines: string[] = [];
    let bad = 0;
    const only = env.TOPS_CELL ? env.TOPS_CELL.split(',') : null;
    for (const top of TOPS) for (const h of HEIGHTS) for (const spot of ['edge', 'centre'] as const) {
      if (only && (only[0] !== top || Number(only[1]) !== h || only[2] !== spot)) continue;
      const { hz } = size(top);
      const o = fight({ top, h, back: spot === 'edge' ? 0 : hz - 0.3 });
      const want = expected(top, h, spot);
      // (the oracle: a LANDED hit, or zero kills — and never a tell without a landed hit)
      // (and the contract's `untargetable` matches the phase-out state tick for tick, in every cell)
      const ok = (want === 'fight' ? o.hits > 0 : o.kills === 0 && o.hits === 0) && (o.tells === 0 || o.hits > 0) && o.flagMismatch === 0;
      if (!ok || (o.kills > 0 && o.hits === 0)) bad++;
      lines.push(`${top.padEnd(4)} h ${h.toFixed(1).padStart(3)} ${spot.padEnd(6)} · expected ${want.padEnd(9)} ${ok ? 'ok ' : 'BAD'} · ${fmt(o)} · untargetable ${o.flagged} (≠ phase-out ${o.flagMismatch})`);
    }
    console.log(`TOPS TABLE\n${lines.join('\n')}`);
    expect(bad).toBe(0);
  });

  it('(1) a clear line: 4 × 4 top at 2.0 m — at the edge he is struck; 1.5 m back (the edge between them) nothing is started and nothing lands', () => {
    const edge = fight({ top: '4x4', h: 2.0, back: 0, seconds: 20, throwing: false });
    const back = fight({ top: '4x4', h: 2.0, back: 1.5, seconds: 20, throwing: false });
    console.log(`TOPS (1) edge: ${fmt(edge)}\nTOPS (1) 1.5 m back: ${fmt(back)}`);
    expect(edge.hits).toBeGreaterThan(0);
    expect(back.hits).toBe(0);
    expect(back.tells).toBe(0);
  });

  it('(4) no strike up through a floor: a deck (underside 2.0 m: room to stand under it, top 2.2 m) with two members under it — no hit struck from beneath it', () => {
    const o = fight({ top: '4x4', h: 2.2, back: 2.0 - 0.3, seconds: 20, throwing: false, deck: true });
    console.log(`TOPS (4) deck: ${fmt(o)} · hits struck from beneath the deck ${o.fromBelow}`);
    expect(o.fromBelow).toBe(0);
  });

  it('(6) not a flicker: hopping onto and off a 2.5 m rock every 3 s for 60 s — every RETURN from a phase-out a full marked arrival ≥ 4.5 m from him', () => {
    const o = fight({ top: '2x2', h: 2.5, back: 0, seconds: 60, hop: true });
    console.log(`TOPS (6) hop on / off every 3 s: ${fmt(o)} · returns ${o.returns} (closest ${o.closestReturn.toFixed(1)} m)`);
    // (an ORDINARY attack portal is chosen ≥ appearDistMin from where he was; a player who hops toward its mark during its
    //  vanish meets it closer — his own movement, as on main: only the RETURNS are held to the rule here)
    expect(o.returns).toBeGreaterThan(0);
    expect(o.closestReturn).toBeGreaterThanOrEqual(4.5 - 1e-6);
  });

  it('(8) none lost: after a minute on a 4 m perch he steps down onto open ground (not throwing) — within 5 s no member is still held', () => {
    const o = fight({ top: '2x2', h: 4.0, back: 0, seconds: 65, throwing: false, stepDownAt: 60 });
    console.log(`TOPS (8) perch 60 s then down: ${fmt(o)} · still held at 65 s ${o.heldAtEnd}`);
    expect(o.heldAtEnd).toBe(0);
  });

  it('(7) a rest and nothing else: 2.5 / 4 / 5.5 m tops (2 × 2, wall), a thrower, 120 s — his kills 0', () => {
    const lines: string[] = [];
    for (const top of (env.TOPS_ONLY ? [env.TOPS_ONLY] : ['2x2', 'wall']) as Top[]) for (const h of (env.TOPS_H ? [Number(env.TOPS_H)] : [2.5, 4.0, 5.5])) {
      const o = fight({ top, h, back: 0, seconds: 120 });
      lines.push(`${top} h ${h}: ${fmt(o)} · untargetable member-ticks ${o.flagged}, flag ≠ phase-out ${o.flagMismatch}`);
      expect(o.kills, `${top} h ${h}`).toBe(0);
      expect(o.flagged, `${top} h ${h}`).toBeGreaterThan(0); // (they phase out — and are flagged)
      expect(o.flagMismatch, `${top} h ${h}`).toBe(0);
    }
    console.log(`TOPS (7)\n${lines.join('\n')}`);
  });

  it.skipIf(env.TOPS_TABLE !== '1')('(2) he can read and dodge it: the warned FIRST cut on a 1 × 1, a 2 × 2 and a 0.6 m wall top at 1.5 and 2.0 m, rolled 0.65 s into its tell, 20 tries each — dodged about as often as on flat ground', () => {
    const lines: string[] = [];
    const rate = (top: Top | 'flat', h: number) => {
      let dodged = 0, hit = 0, none = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const r = dodgeTry(top, h, seed);
        if (r === 'dodged') dodged++;
        else if (r === 'hit') hit++;
        else none++;
      }
      lines.push(`${String(top).padEnd(4)} h ${h.toFixed(1)}: dodged ${dodged} · hit ${hit} · no cut in 15 s ${none}`);
      return dodged + hit >= 5 ? dodged / (dodged + hit) : null; // (fewer than 5 cuts in 20 tries: nothing to compare)
    };
    const flat = rate('flat', 0);
    const rows: (number | null)[] = [];
    for (const top of ['1x1', '2x2', 'wall'] as Top[]) for (const h of [1.5, 2.0]) rows.push(rate(top, h));
    console.log(`TOPS (2) dodge the first cut\n${lines.join('\n')}`);
    expect(flat).not.toBeNull();
    for (const r of rows) if (r !== null) expect(r).toBeGreaterThanOrEqual(flat! - 0.25);
  });
});

/** Row (2)'s roll: 0.65 s into the tell — after the leap has committed its landing (the 0.5 s mark), so its 0.2 s of
 *  invulnerability covers the cut at 0.8 s and the roll carries him off the committed landing. */
const ROLL_AT = 0.65;
/** One try at row (2): a lone phantom 6 m out at a seeded bearing; he stands at the top's centre (or on flat ground) and
 *  rolls sideways (alternating by seed) ROLL_AT into its first tell; 'hit' if that cut lands, 'dodged' if not. */
function dodgeTry(top: Top | 'flat', h: number, seed: number): 'dodged' | 'hit' | 'none' {
  const solids = top === 'flat' ? [] : (() => { const { hx, hz } = size(top); return [solid(box3(-hx, 0, -hz, hx, h, hz), 'stone', 'rock')]; })();
  const a = seed * 2.399963; // (golden-angle bearings)
  const w = setupReal([spawn(921, at(Math.sin(a) * 6, 0, Math.cos(a) * 6), a + Math.PI, 'phantom', { groupId: 9 })], { x: 0, y: (top === 'flat' ? 0 : h) + 0.01, z: 0 }, flatLevel(solids)) as B;
  const p = w.player;
  p.health.max = 999;
  p.health.hp = 999;
  const q = (w.phantoms as B[])[0];
  let tellAt = -1, hitAfter = false;
  w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === q.id && tellAt < 0) tellAt = w.sim.time; });
  w.sim.events.on('hit', (e: B) => { if (e.targetId === p.id && e.attackerId === q.id && e.damage > 0 && tellAt >= 0 && w.sim.time <= tellAt + 2) hitAfter = true; });
  w.run(0.2);
  alertOn(w, q);
  for (let i = 0; i < 15 * 60; i++) {
    const t = w.sim.time;
    const yaw = Math.atan2(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
    const rollNow = tellAt >= 0 && t >= tellAt + ROLL_AT && t < tellAt + ROLL_AT + 1 / 60 + 1e-9;
    w.step(scriptedInput(rollNow ? [seed % 2 ? 'left' : 'right'] : [], rollNow ? ['dodge'] : [], [], yaw));
    if (tellAt >= 0 && t > tellAt + 2) return hitAfter ? 'hit' : 'dodged';
  }
  return 'none';
}

// THE BOSS REVIEWER's LIVE WITNESSES (its read of 1aeffd83), as regressions — real players, no position or velocity writes
describe('tops: the boss reviewer\u2019s witnesses', () => {
  const near = (w: B, p: B) => (w.phantoms as B[]).filter((q) => !q.dead).sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];

  it('(1) the 2 × 2 × 2 m CENTRE: a real thrower for 60 s kills nothing, and no tell is shown without a landed hit (one predicate: a strike that can land)', () => {
    const sp = [spawn(761, at(-2.1, 0, 6), Math.PI, 'phantom', { groupId: 9 }), spawn(762, at(2.1, 0, 6), Math.PI, 'phantom', { groupId: 9 }), spawn(763, at(0, 0, 8), Math.PI, 'phantom', { groupId: 9 })];
    const w = setupReal(sp, at(0, 2.004, 0), flatLevel([solid(box3(-1, 0, -1, 1, 2, 1))])) as B;
    const p = w.player;
    p.health.max = 200;
    p.health.hp = 200;
    const ids = new Set((w.phantoms as B[]).map((q) => q.id));
    let tells = 0, hits = 0, kills = 0, topKills = 0, topHits = 0;
    const onTop = () => p.pos.y > 1.9;
    // PER TELL: who, when, was he on the top, and how it resolved (its member's landed hit, a cancellation, or neither)
    type Tell = { id: number; k: number; top: boolean; hitK: number; cancelK: number; iframe: boolean; hurtK: number; why?: string };
    const perTell: Tell[] = [];
    let kNow = 0;
    const open = (id: number) => perTell.filter((t) => t.id === id && t.hitK < 0 && t.cancelK < 0 && kNow - t.k <= 90);
    w.sim.events.on('enemyTelegraph', (e: B) => { if (ids.has(e.enemyId)) { tells++; perTell.push({ id: e.enemyId, k: kNow, top: onTop(), hitK: -1, cancelK: -1, iframe: false, hurtK: -1 }); } });
    w.sim.events.on('teleportCancelled', (e: B) => { for (const t of open(e.actorId)) { t.cancelK = kNow; t.why = e.reason; } });
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) for (const t of open(e.attackerId)) t.hitK = kNow;
      if (e.targetId === p.id && e.damage > 0) for (const t of perTell) if (t.hitK < 0 && t.cancelK < 0 && kNow - t.k <= 90 && t.id !== e.attackerId) t.hurtK = kNow;
      if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) { hits++; if (onTop()) topHits++; }
      if (e.attackerId === p.id && ids.has(e.targetId) && e.killed) { kills++; if (onTop()) topKills++; }
    });
    w.run(0.2);
    for (const q of w.phantoms as B[]) alertOn(w, q);
    let last = -100;
    for (let k = 0; k < 60 * 60; k++) {
      kNow = k;
      const q = near(w, p);
      const pressed: B[] = q && k - last > 21 ? ['throw'] : [];
      if (pressed.length) last = k;
      w.step(scriptedInput([], pressed, [], q ? Math.atan2(q.pos.x - p.pos.x, q.pos.z - p.pos.z) : 0));
    }
    const outs = (w.phantoms as B[]).reduce((n, q) => n + (q.perchOuts ?? 0), 0);
    console.log(`TOPS witness (1) per tell: ${perTell.map((t) => `#${t.id}@${t.k}${t.top ? ' top' : ''} → ${t.hitK >= 0 ? `hit +${t.hitK - t.k}` : t.cancelK >= 0 ? `cancelled (${t.why}) +${t.cancelK - t.k}` : 'NOTHING'}`).join(' · ')}`);
    console.log(`TOPS witness (1) 2×2×2 centre, real thrower 60 s: his kills ${kills} (from the top ${topKills}) · their tells ${tells}, hits on him ${hits} (on the top ${topHits}) · phase-outs ${outs} · his feet at the end y ${p.pos.y.toFixed(3)}`);
    // the oracle: kills only where they ANSWER (a landed hit) — never a free kill from the top; never a tell without a hit
    if (topKills > 0) expect(topHits).toBeGreaterThan(0);
    if (kills > 0) expect(hits).toBeGreaterThan(0);
    if (tells > 0) expect(hits).toBeGreaterThan(0);
    // PER TELL (the reviewer's gap): every tell resolves — its OWN member's cut lands on the full 48-tick warning (±1), or
    // its warning settles as cancelled (no swing) — never a warned cut that swings at nothing; and at least one lands
    for (const t of perTell) {
      expect(t.hitK >= 0 || t.cancelK >= 0).toBe(true);
      if (t.hitK >= 0) expect(Math.abs(t.hitK - t.k - 48)).toBeLessThanOrEqual(1);
    }
    expect(perTell.filter((t) => t.hitK >= 0).length).toBeGreaterThan(0);
  });

  /** one warned cut at a real player standing at the edge of a top, who moves at the tell: every DAMAGING contact has his
   *  feet ≤ 2.0 m above the striker's and his body within the wedge's horizontal reach (main's: 2.0 m in x / z from the
   *  blade's apex to the nearest point of his box) */
  const reachRun = (half: number, h: number, mode: 'sideStep' | 'sideJump', seed: number) => {
    const a = (seed - 9.5) * 0.09;
    const pa = at(0, h + 0.004, half - 0.26);
    const w = setupReal([spawn(741, at(pa.x + Math.sin(a) * 6, 0, pa.z + Math.cos(a) * 6), a + Math.PI)], pa, flatLevel(h > 0 ? [solid(box3(-half, 0, -half, half, h, half))] : [])) as B;
    const p = w.player, q = w.phantoms[0];
    let tell = -1, worstUp = -Infinity, worstXZ = -Infinity, worst3 = -Infinity, hits = 0, k = 0;
    w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === q.id && tell < 0) tell = k; });
    w.sim.events.on('hit', (e: B) => {
      if (e.attackerId !== q.id || e.targetId !== p.id || e.damage <= 0) return;
      hits++;
      worstUp = Math.max(worstUp, p.pos.y - q.pos.y);
      const b = p.bounds(), c = { x: q.pos.x, z: q.pos.z };
      const nx = Math.min(Math.max(c.x, b.min.x), b.max.x), nz = Math.min(Math.max(c.z, b.min.z), b.max.z);
      worstXZ = Math.max(worstXZ, Math.hypot(nx - c.x, nz - c.z));
      const cy = q.pos.y + CHEST, ny = Math.min(Math.max(cy, b.min.y), b.max.y);
      worst3 = Math.max(worst3, Math.hypot(nx - c.x, ny - cy, nz - c.z));
    });
    w.run(0.2);
    alertOn(w, q);
    for (k = 0; k < 900 && (tell < 0 || k <= tell + 48); k++) {
      const phase = tell >= 0 ? k - tell : -1;
      const side: B[] = mode === 'sideStep' && phase >= 31 ? [seed % 2 ? 'left' : 'right'] : mode === 'sideJump' && phase >= 42 ? [seed % 2 ? 'left' : 'right', 'jump'] : [];
      w.step(scriptedInput(side, mode === 'sideJump' && phase === 42 ? ['jump'] : [], [], a));
    }
    return { hits, worstUp, worstXZ, worst3 };
  };
  it('(2) REACH: a sideways step after commitment on a 4 × 4 × 2 m top, and a side-jump from a 1.3 m top — no damaging contact with his feet more than 2.0 m above the striker, none beyond the wedge\u2019s reach (flat ground: the same step, main\u2019s figure)', () => {
    const rows: string[] = [];
    let up = -Infinity, xz = -Infinity, xyz = -Infinity, xzFlat = -Infinity, flatHits = 0;
    for (let seed = 0; seed < 20; seed++) {
      const st = reachRun(2, 2, 'sideStep', seed);
      const sj = reachRun(1, 1.3, 'sideJump', seed);
      const fl = reachRun(2, 0, 'sideStep', seed);
      up = Math.max(up, st.worstUp, sj.worstUp);
      xz = Math.max(xz, st.worstXZ, sj.worstXZ);
      xyz = Math.max(xyz, st.worst3, sj.worst3);
      xzFlat = Math.max(xzFlat, fl.worstXZ);
      flatHits += fl.hits;
      if (st.hits + sj.hits) rows.push(`seed ${seed}: 4×4×2 sideStep hits ${st.hits} (up ${st.worstUp.toFixed(3)}, xz ${st.worstXZ.toFixed(3)}) · 1.3 m sideJump hits ${sj.hits} (up ${sj.worstUp.toFixed(3)})`);
    }
    console.log(`TOPS witness (2) reach: worst feet-above ${up.toFixed(3)} m · worst x/z apex → his box ${xz.toFixed(3)} m (3-D, the height included: ${xyz.toFixed(3)} m) · flat ground, the same step: ${flatHits} damaging contacts${flatHits ? `, worst x/z ${xzFlat.toFixed(3)} m` : ''}\n${rows.join('\n')}`);
    expect(up).toBeLessThanOrEqual(2.0 + 1e-6);
    expect(xz).toBeLessThanOrEqual(2.0 + 1e-6);
  });

  it('(3) RULE (d) after an early throw: a held member\u2019s failed searches count — the pursuit ends at its first failed search + 600 ticks (2.6 / 4 / 5.5 m)', () => {
    const lines: string[] = [];
    for (const h of [2.6, 4, 5.5]) {
      const sp = [spawn(821, at(0, 0, 6), Math.PI, 'phantom', { groupId: 8, ambush: { at: at(0, h, 0), radius: 4, pursue: true, pursuePath: 'road' } })];
      const level = flatLevel([solid(box3(-0.5, 0, -0.5, 0.5, h, 0.5))]);
      (level as B).paths = [{ id: 'road', points: [at(0, 0, -20), at(0, h, 0), at(0, 0, 20)], width: 4, surface: 'earth', main: true }];
      (level as B).spawns.enemies = sp;
      const w = setupReal(sp, at(0, h + 0.002, 0.25), level, 0) as B;
      const q = w.phantoms[0];
      let firstFail = -1, endedAt = -1, k = 0;
      const note = q.noteSearch;
      q.noteSearch = function (...args: B[]) { if (!args[1] && firstFail < 0 && q.pursuingNow) firstFail = k; return note.apply(this, args); };
      for (k = 0; k < 60 * 16; k++) {
        w.step(scriptedInput([], k === 5 ? ['throw'] : [], [], 0));
        if (firstFail >= 0 && endedAt < 0 && !q.pursuingNow) endedAt = k;
      }
      lines.push(`h ${h}: phase-outs ${q.perchOuts} · first failed search tick ${firstFail} · pursuit ended tick ${endedAt} (expected ≤ ${firstFail + 601})`);
      expect(firstFail).toBeGreaterThanOrEqual(0);
      expect(endedAt).toBeGreaterThanOrEqual(0);
      expect(endedAt).toBeLessThanOrEqual(firstFail + 601);
    }
    console.log(`TOPS witness (3) rule (d)\n${lines.join('\n')}`);
  });
});
