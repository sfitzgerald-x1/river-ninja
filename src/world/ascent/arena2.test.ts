// ARENA 2 — the Dragon Empress's lantern court (the combat coder, on loan for the journey). THE PIN: her fight geometry
// — the walls and their entrance gap, the pavilion, the plinth decks, the dais over the channel, the lanterns and
// banners, her spawn, the gate (and its leaves), the north opening, the court and fort boxes, the bell, and the
// validator's arena data (kick lanes, entry / exit, perimeter, decks) — is IDENTICAL RELATIVE TO HER PAD on today's
// layout and on the journey layout (relief.draft `ascentJourneyDraft`), so her fight's rows stand wherever the court is.
// Each is built alone on flat ground at its floor (the terrain's own shape is the relief's, not the arena's).
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { LevelBuilder } from '../builder';
import { ascentJourneyDraft } from '../relief.draft';
import { TerrainComposer } from '../terrain';
import { A2, buildArena2 } from './arena2';
import { arenaFrames } from './arenas';
import { ARENAS, type ArenaInfo } from './arenaKit';
import { ASCENT, type AscentLayout } from './layout';
import { channelOf } from './relief';

function buildOn(layout: AscentLayout) {
  const frame = arenaFrames(layout).find((f) => f.stop.id === 'A2')!;
  const P = frame.stop.pad!;
  const tc = new TerrainComposer(P.x0 - 30, P.z0 - 30, 1, 101, 101);
  tc.fill(() => frame.stop.y);
  const b = new LevelBuilder('A2 pin', tc.toData());
  ARENAS.length = 0;
  const fort = buildArena2(b, frame);
  const info = ARENAS[0] as ArenaInfo;
  return { b, fort, info, frame, o: { x: P.x0, y: frame.stop.y, z: P.z0 } };
}
/** Every x / y / z (and x0 / z0 / x1 / z1) made relative to the pad's corner at the floor; ids dropped; 1 µm. */
function rel(v: unknown, o: Vec3, key = ''): unknown {
  if (typeof v === 'number') {
    const k = key.replace(/[01]$/, '');
    const d = k === 'x' ? o.x : k === 'z' ? o.z : k === 'y' || k === 'floorY' ? o.y : 0;
    return Math.round((v - d) * 1e6) / 1e6 + 0;
  }
  if (Array.isArray(v)) return v.map((x) => rel(x, o, key));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) if (k !== 'id' && k !== 'seed' && k !== 'bossSpawnId' && k !== 'decks') out[k] = rel((v as Record<string, unknown>)[k], o, k);
    return out;
  }
  return v;
}
const pair = (p: [number, number] | null, o: Vec3) => (p ? [Math.round((p[0] - o.x) * 1e6) / 1e6 + 0, Math.round((p[1] - o.z) * 1e6) / 1e6 + 0] : null);
function fight(layout: AscentLayout) {
  const { b, fort, info, o } = buildOn(layout);
  return {
    solids: b.solids.map((s) => rel(s, o)),
    decor: b.decor.map((d) => rel(d, o)),
    spawns: b.enemies.map((e) => rel({ ...e, groupId: e.groupId }, o)),
    fort: rel(fort, o),
    zones: b.zones.map((z) => rel(z, o)),
    info: rel({ ...info, seal: null, entry: null, exit: null }, o),
    deckTops: info.decks.map((id) => rel(b.solids.find((x) => x.id === id)!.box, o)),
    entry: pair(info.entry, o),
    exit: pair(info.exit, o),
  };
}

describe("ARENA 2 — the Empress's court, relative to her pad", () => {
  it('today: every point of her court sits where A2 (pad-relative) says, on today’s pad (x −37 … −3, z 0 … 30, y 24)', () => {
    const { b, fort, info } = buildOn(ASCENT);
    expect(fort.gate!.min.x).toBe(-32);
    expect(fort.gate!.max.x).toBe(-28);
    expect(info.entry).toEqual([-30, 0]);
    expect(info.exit).toEqual([-11, 30.3]);
    expect(fort.shrine).toMatchObject({ x: -11.5, z: 26.6 });
    const boss = b.enemies.find((e) => e.boss === 'dragonEmpress')!;
    expect([boss.pos.x, boss.pos.z]).toEqual([-20, 22]);
    const pav = b.solids.find((s) => s.tag === 'crimson-pavilion')!;
    expect([pav.box.min.x, pav.box.min.z, pav.box.max.x, pav.box.max.z]).toEqual([-37, 30, -15, 41.5]);
    expect(A2.pavilion.h).toBe(15.1);
  });
  it('THE PIN: today and the journey layout give the same fight relative to her pad (walls, pavilion, decks, dais, decor, her spawn, gate + leaves, openings, court, bell, arena data)', () => {
    const J = ascentJourneyDraft();
    const today = fight(ASCENT);
    const journey = fight(J);
    const jf = arenaFrames(J).find((f) => f.stop.id === 'A2')!;
    console.log(`[A2 pin] journey frame (dx ${jf.dx}, dy ${jf.dy}, dz ${jf.dz}); ${today.solids.length} solids, ${today.decor.length} decor, ${today.spawns.length} spawns`);
    expect(jf.dz).not.toBe(0); // (the journey really moves her court)
    for (const k of Object.keys(today) as (keyof typeof today)[]) expect(journey[k], k).toEqual(today[k]);
  });
  it('the dais stands over the channel (relief channelOf her pad) on both layouts', () => {
    for (const L of [ASCENT, ascentJourneyDraft()]) {
      const { b, frame } = buildOn(L);
      const ch = channelOf(frame.stop);
      const dais = b.solids.filter((s) => s.box.min.x <= (ch.x0 + ch.x1) / 2 && s.box.max.x >= (ch.x0 + ch.x1) / 2 && s.box.min.z <= ch.z && s.box.max.z >= ch.z - 1.5);
      expect(dais.length).toBeGreaterThan(0);
    }
  });
});
