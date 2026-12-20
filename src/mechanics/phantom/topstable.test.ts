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

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = (globalThis as B).process?.env ?? {};

type Top = '1x1' | '2x2' | '4x4' | 'wall';
type Out = { tells: number; hits: number; phaseOuts: number; kills: number; arrivals: number; closestArrival: number; heldAtEnd: number; fromBelow: number };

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
  const out: Out = { tells: 0, hits: 0, phaseOuts: 0, kills: 0, arrivals: 0, closestArrival: Infinity, heldAtEnd: 0, fromBelow: 0 };
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (!ids.has(e.enemyId)) return;
    out.tells++;
    if (env.TOPS_DBG) { const q = (w.phantoms as B[]).find((x) => x.id === e.enemyId); console.log(`TELL t ${w.sim.time.toFixed(2)} #${e.enemyId} at (${q.pos.x.toFixed(2)}, ${q.pos.y.toFixed(2)}, ${q.pos.z.toFixed(2)}) leap → ${q.leapTo ? `(${q.leapTo.x.toFixed(2)}, ${q.leapTo.y.toFixed(2)}, ${q.leapTo.z.toFixed(2)})` : '-'} him (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})`); }
  });
  w.sim.events.on('teleport', (e: B) => {
    if (!ids.has(e.actorId) || e.phase !== 'appear') return;
    out.arrivals++;
    out.closestArrival = Math.min(out.closestArrival, Math.hypot(e.to.x - p.pos.x, e.to.z - p.pos.z));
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
  }
  out.phaseOuts = (w.phantoms as B[]).reduce((n, q) => n + (q.perchOuts ?? 0), 0);
  out.heldAtEnd = (w.phantoms as B[]).filter((q) => !q.dead && q.perchWait).length;
  return out;
}

const fmt = (o: Out) => `tells ${o.tells} · hits on him ${o.hits} · phase-outs ${o.phaseOuts} · his kills ${o.kills} · arrivals ${o.arrivals}${o.arrivals ? ` (closest ${o.closestArrival.toFixed(1)} m)` : ''}`;
const HEIGHTS = [0.5, 1.0, 1.2, 1.5, 2.0, 2.5, 3.0, 4.0, 5.5];
/** THE EXPECTED CLASS OF EVERY CELL. 'fight': they strike him (hits on him ≥ 1) — every top up to 2.0 m, from beside it,
 *  except where he stands far enough back that the edge is between his feet and any landing within the blade's reach;
 *  'stand-off': neither side hurts the other (his kills 0, their hits 0) — every top above 2.0 m, and those far-back cells
 *  (2 × 2 centre at 2.0 m: 1 m back; 4 × 4 centre at 1.5 and 2.0 m: 2 m back). */
function expected(top: Top, h: number, spot: 'edge' | 'centre'): 'fight' | 'stand-off' {
  if (h > 2.0 + 1e-9) return 'stand-off';
  if (spot === 'centre' && top === '4x4' && h >= 1.5) return 'stand-off';
  if (spot === 'centre' && top === '2x2' && h >= 2.0) return 'stand-off';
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
      const ok = want === 'fight' ? o.hits > 0 : o.kills === 0 && o.hits === 0;
      if (!ok || (o.kills > 0 && o.hits === 0)) bad++;
      lines.push(`${top.padEnd(4)} h ${h.toFixed(1).padStart(3)} ${spot.padEnd(6)} · expected ${want.padEnd(9)} ${ok ? 'ok ' : 'BAD'} · ${fmt(o)}`);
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

  it('(6) not a flicker: hopping onto and off a 2.5 m rock every 3 s for 60 s — every return a full marked arrival ≥ 4.5 m from him', () => {
    const o = fight({ top: '2x2', h: 2.5, back: 0, seconds: 60, hop: true });
    console.log(`TOPS (6) hop on / off every 3 s: ${fmt(o)}`);
    if (o.arrivals) expect(o.closestArrival).toBeGreaterThanOrEqual(4.5 - 1e-6);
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
      lines.push(`${top} h ${h}: ${fmt(o)}`);
      expect(o.kills, `${top} h ${h}`).toBe(0);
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

