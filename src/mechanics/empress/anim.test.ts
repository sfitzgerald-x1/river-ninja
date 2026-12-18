// E6.1 — the renderer's anim state table (FINAL, forwarded to Characters by the captain), asserted frame by frame:
// 'levitate' is always CONTROLLED flight (rise, hold, the normal descent); 'fall' is only the broken cast's drop.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt } from '../../core/contract';
import { throwShuriken } from '../shared/enemy';
import { EMPRESS } from '../shared/tuning';
import { court, type Court } from './testkit';
import type { Pattern } from './empress';

interface Frame {
  f: number;
  act: string;
  anim: string;
  vy: number;
  y: number;
  charge: number;
  progress: number;
  grounded: boolean;
  lands: number;
}

function record(w: Court, frames: number, stopAfterRecover = true): Frame[] {
  const out: Frame[] = [];
  for (let i = 0; i < frames; i++) {
    w.step();
    const v = w.empress.view();
    out.push({
      f: i,
      act: w.empress.debug().act,
      anim: v.anim,
      vy: v.vel.y,
      y: v.pos.y,
      charge: v.charge,
      progress: v.animProgress,
      grounded: v.grounded,
      lands: w.events('land', (p) => p.id === w.empress.id).length,
    });
    (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
    if (stopAfterRecover && out.length > 2 && out[out.length - 2].act === 'recover' && v.anim !== 'recover') break;
  }
  return out;
}
const start = (pat: Pattern, o: { phase2?: boolean } = {}) => {
  const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: -1 } });
  w.empress.force = pat;
  w.step();
  w.engage();
  if (o.phase2) w.empress.health.damage(EMPRESS.hp / 2 + 1);
  return w;
};
const span = (fs: Frame[], act: string) => fs.filter((x) => x.act === act);

describe('E6.1: the anim state table, frame by frame', () => {
  it('a normal cast: rise / hold = levitate (vel.y > 0, then 0; charge 0 → 1 at the release) → cast (progress 0 → 1) → descent = levitate (vel.y < 0, charge 0) → recover (grounded, a land event)', () => {
    const w = start('fan');
    const fs = record(w, 600);
    const rise = span(fs, 'rise');
    const hold = span(fs, 'charge');
    const cast = span(fs, 'cast');
    const desc = span(fs, 'descend');
    const rec = span(fs, 'recover');
    expect(rise.length).toBeGreaterThan(0);
    for (const x of rise) {
      expect(x.anim).toBe('levitate');
      expect(x.vy).toBeGreaterThan(0);
      expect(x.grounded).toBe(false);
    }
    expect(rise[0].charge).toBeLessThan(0.05);
    for (const x of hold) {
      expect(x.anim).toBe('levitate');
      expect(x.vy).toBe(0);
    }
    const ch = [...rise, ...hold].map((x) => x.charge);
    for (let i = 1; i < ch.length; i++) expect(ch[i]).toBeGreaterThanOrEqual(ch[i - 1]);
    expect(hold[hold.length - 1].charge).toBe(1); // the frame before the release
    expect(Math.abs(cast.length - Math.round(0.35 / dt))).toBeLessThanOrEqual(1); // the 0.35 s release pose
    for (const x of cast) {
      expect(x.anim).toBe('cast');
      expect(x.y).toBeCloseTo(EMPRESS.levitate.height, 2); // at full height
    }
    for (let i = 1; i < cast.length; i++) expect(cast[i].progress).toBeGreaterThan(cast[i - 1].progress);
    expect(desc.length).toBeGreaterThan(0);
    for (const x of desc) {
      expect(x.anim).toBe('levitate');
      expect(x.vy).toBeLessThan(0);
      expect(x.charge).toBe(0);
    }
    expect(rec.length).toBeGreaterThan(0);
    for (const x of rec) {
      expect(x.anim).toBe('recover');
      expect(x.grounded).toBe(true);
    }
    const before = desc[desc.length - 1].lands;
    expect(rec[0].lands).toBe(before + 1); // a land event at touchdown
    expect(fs.some((x) => x.anim === 'fall')).toBe(false);
    console.log(`anim table, normal cast: rise ${rise.length} · hold ${hold.length} · cast ${cast.length} · descent ${desc.length} · recover ${rec.length} frames; charge at the release ${hold[hold.length - 1].charge}`);
  });

  it('a phase-two double cast: cast → levitate at full height, charge restarting from 0 to 1, then the second cast and the controlled descent', () => {
    const w = start('fan', { phase2: true });
    const fs = record(w, 900);
    const castIdx = fs.findIndex((x) => x.act === 'cast');
    const after = fs.slice(castIdx);
    const recharge = after.filter((x) => x.act === 'charge');
    expect(recharge.length).toBeGreaterThan(0);
    expect(recharge[0].anim).toBe('levitate');
    expect(recharge[0].charge).toBeLessThan(0.1);
    expect(recharge[recharge.length - 1].charge).toBe(1);
    for (const x of recharge) expect(x.y).toBeCloseTo(EMPRESS.levitate.height, 2);
    const casts = fs.filter((x, i) => x.act === 'cast' && (i === 0 || fs[i - 1].act !== 'cast')).length;
    expect(casts).toBe(2);
    for (const x of span(fs, 'descend')) expect(x.anim).toBe('levitate');
    expect(fs.some((x) => x.anim === 'fall')).toBe(false);
    console.log(`anim table, phase two: second charge ${recharge.length} frames, ${casts} casts in one levitation`);
  });

  it("a broken cast: 'fall' while she drops under gravity, then 'stagger' on the ground for breakStun s from the landing", () => {
    const w = start('fan');
    for (let i = 0; i < 600 && w.empress.debug().act !== 'charge'; i++) w.step();
    for (let j = 0; j < EMPRESS.levitate.breakShurikens; j++) {
      throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: 1, faction: 'player', pos: { ...w.empress.pos, y: w.empress.pos.y + 0.9, z: w.empress.pos.z - 0.65 }, vel: { x: 0, y: 0, z: 38 }, damage: 4, hitKind: 'shuriken', poiseDamage: 2 });
      w.step();
    }
    const fs = record(w, 240, false);
    const drop = fs.filter((x) => x.act === 'drop');
    const falling = drop.filter((x) => !x.grounded);
    const landed = drop.filter((x) => x.grounded);
    expect(falling.length).toBeGreaterThan(0);
    for (const x of falling) expect(x.anim).toBe('fall');
    for (let i = 1; i < falling.length; i++) expect(falling[i].vy).toBeLessThan(falling[i - 1].vy + 1e-9); // under gravity
    for (const x of landed) expect(x.anim).toBe('stagger');
    expect(Math.abs(landed.length - Math.round(EMPRESS.levitate.breakStun / dt))).toBeLessThanOrEqual(1);
    console.log(`anim table, broken cast: fall ${falling.length} frames, stagger ${landed.length} frames on the ground`);
  });
});
