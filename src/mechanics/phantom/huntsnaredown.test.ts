// THE CHAIN and shelter, exact placement, and a man who is down (the reviewer's read of 3a535d80, by name; its staged cases,
// the Mechanics Lead's rulings): a real sprint through the first natural chain at x = 20; only the glade, or another hunter's
// contact step, is staged.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PHANTOM } from '../shared/tuning';
import { HUNT, HUNT_SNARE, HuntGround, segDist } from './hunt';
import { at, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 300_000;
type Mode = 'plain' | 'sheltered at the light' | 'glade between samples' | 'cut while down' | 'cut just risen' | 'cut when open';
const CUT_AT: Partial<Record<Mode, number>> = { 'cut while down': 55, 'cut just risen': 69, 'cut when open': 84 };

function stage(mode: Mode, activation: boolean, zChain = 0) {
  const f = huntField();
  if (mode === 'glade between samples') f.hunt.glades = [...(f.hunt.glades ?? []), { pos: at(20.25, 0, zChain + 0.99), radius: 1 }];
  const w = huntWorldReal(f.level, at(20, 0, -95), 0, { activation }) as B, p = w.player;
  p.health.hp = p.health.max = 50;
  const o = { chain: null as null | { a: B; b: B; owner: number; tick: number; lit: number }, hits: [] as { tick: number; by: number }[], trip: Infinity, sheltered: false, swung: false };
  let i = 0, staged = -1;
  w.sim.events.on('groundTell', (e: B) => e.kind === 'chain' && (o.chain ??= { a: e.a, b: e.b, owner: e.ownerId, tick: i, lit: i + Math.round(e.dangerStart / FIXED_DT) }));
  w.sim.events.on('hit', (e: B) => e.targetId === p.id && o.hits.push({ tick: i, by: e.attackerId }));
  w.sim.events.on('swipe', (e: B) => e.ownerId === staged && (o.swung = true));
  for (; i < 2000 && !(o.chain && i > o.chain.lit + 100); i++) {
    if (mode === 'sheltered at the light' && o.chain && i === o.chain.lit) {
      p.health.invuln = 1.5 * FIXED_DT; // (one protected step; then the same sprint is inside the disk, the chain still taut)
      f.hunt.glades = [...(f.hunt.glades ?? []), { pos: at(20, 0, o.chain.a.z + 1.1), radius: 1 }];
    }
    if (CUT_AT[mode] !== undefined && i === o.trip + CUT_AT[mode]!) {
      const h = (w.hunters as B[]).find((q) => q.id !== o.chain!.owner && !q.isDead())!;
      staged = h.id;
      const feet = at(p.pos.x, p.pos.y, p.pos.z - 1.35);
      p.health.invuln = 0;
      h.hitOnce.reset?.();
      Object.assign(h, { hRole: 'striker', aware: 'alert', pos: { ...feet }, yaw: 0, wantYaw: 0, seq: 'leap', seqT: PHANTOM.leapTime - FIXED_DT, presence: 1, leapFrom: { ...feet }, leapTo: { ...feet }, leapStopped: true, landBlocked: false, noLand: false });
    }
    w.step(scriptedInput(['forward', 'sprint']));
    if (o.trip === Infinity && w.ctl()?.stats.trips > 0) o.trip = i;
    if (o.chain && i >= o.chain.lit && i <= o.chain.lit + 15 && w.ctl()?.sheltered(p, w.sim.time)) o.sheltered = true;
  }
  return { ...o, staged, refused: { ...w.ctl()?.snareCount.refused } as Record<string, number> };
}

describe('the chain, shelter and a man who is down', () => {
  for (const activation of [false, true]) {
    it(`a SHELTERED man on a taut chain is neither hit nor tripped (activation ${activation})`, () => {
      const plain = stage('plain', activation);
      expect(plain.trip).toBeLessThan(Infinity); // (the control: the same sprint trips)
      const after = plain.hits.filter((h) => h.by !== plain.chain!.owner && h.tick > plain.trip).map((h) => h.tick - plain.trip);
      console.log(`[down plain] trip at ${plain.trip}, the hunt's own next hit at +${after.join(' +')} ticks, cuts refused ${plain.refused['a cut refused: he is down from a trip'] ?? 0}`);
      expect(after[0]).toBe(84); // (the untouched follow-up still lands, at 1.4 s: the protection never eats it)
      const o = stage('sheltered at the light', activation);
      expect(o.sheltered).toBe(true);
      expect(o.hits.filter((h) => h.by === o.chain!.owner)).toEqual([]);
      expect(o.trip).toBe(Infinity);
    }, BACKSTOP);

    it(`a chain is never strung through a glade that lies between the old 0.5 m samples (activation ${activation})`, () => {
      const base = stage('plain', activation).chain!;
      const g = { x: 20.25, z: base.a.z + 0.99 };
      expect(segDist(g.x, g.z, base.a, base.b)).toBeLessThan(1); // (the glade does cut the plain chain's line)
      const o = stage('glade between samples', activation, base.a.z);
      console.log(`[down glade] ${o.chain ? `strung ${segDist(g.x, g.z, o.chain.a, o.chain.b).toFixed(2)} m from the 1 m glade's centre at tick ${o.chain.tick} (plain ${base.tick})` : 'none strung'}`);
      if (o.chain) expect(segDist(g.x, g.z, o.chain.a, o.chain.b)).toBeGreaterThan(1 + HUNT_SNARE.depth / 2);
    }, BACKSTOP);

    it(`from the trip until 0.4 s after he is up another hunter's cut plays and does nothing; at 1.4 s it hits (activation ${activation})`, () => {
      for (const [mode, lands] of [['cut while down', false], ['cut just risen', false], ['cut when open', true]] as const) {
        const o = stage(mode, activation);
        const by = o.hits.filter((h) => h.by === o.staged).map((h) => h.tick - o.trip);
        console.log(`[down cut] ${mode}: staged at +${CUT_AT[mode]}, swung ${o.swung}, hit him at ${by.length ? `+${by.join(' +')}` : 'no tick'}`);
        expect(o.swung).toBe(true);
        expect(by.length > 0).toBe(lands);
        expect(o.hits.filter((h) => h.tick > o.trip && h.tick < o.trip + 84)).toEqual([]);
      }
    }, BACKSTOP);
  }

  it('the placement rule is exact: 4,000 random chains against a 1 cm sampling of their bands, a glade and a trail', () => {
    const f = huntField();
    f.hunt.glades = [{ pos: at(8, 0, 0), radius: 3 }];
    f.hunt.clearings = [];
    const G = new HuntGround(f.level, f.hunt), half = f.hunt.trailHalf ?? HUNT.trailHalf;
    let s = 12345, refused = 0;
    const r = (a: number, b: number) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0), a + ((b - a) * s) / 2 ** 32);
    const wrong: string[] = [];
    for (let k = 0; k < 4000; k++) {
      const x = r(-9, 16), z = r(-8, 8), th = r(0, Math.PI), L = r(4, 8);
      const a = at(x, 0, z), b = at(x + Math.sin(th) * L, 0, z + Math.cos(th) * L);
      const ux = Math.cos(th), uz = -Math.sin(th); // (he runs across it)
      const no = G.chainRefusal(a, b, 0.3, ux, uz, 30);
      let dg = Infinity, dt = Infinity; // the nearest a fine sampling of its line comes to the glade's centre and to the trail (x = 0)
      for (let t = 0; t <= 1; t += 0.01 / L) {
        const qx = a.x + (b.x - a.x) * t, qz = a.z + (b.z - a.z) * t;
        dg = Math.min(dg, Math.hypot(qx - 8, qz));
        dt = Math.min(dt, Math.abs(qx));
      }
      const along = Math.abs(uz) > Math.cos(Math.PI / 6);
      const must = dg <= 3.29 || (along && dt <= half + 0.29), mustNot = dg > 3.31 && !(along && dt <= half + 0.31);
      if (no) refused++;
      if ((must && !no) || (mustNot && no)) wrong.push(`#${k} glade ${dg.toFixed(3)} trail ${dt.toFixed(3)} along ${along}: ${no}`);
    }
    console.log(`[down exact] 4000 chains, refused ${refused}, wrong ${wrong.length} ${wrong.slice(0, 3).join(' | ')}`);
    expect(refused).toBeGreaterThan(500);
    expect(wrong).toEqual([]);
  });
});
