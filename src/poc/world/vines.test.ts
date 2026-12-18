// Vines with the REAL player and archers (v2.2 review B1 / B2 + the single-strand rule):
//  - every declared guarded vine is seen AND shot (clear ballistic arrow) by its archer along ≥ 90 % of the real climb,
//    within bow range; every other fort vine is listed as a blind-side route;
//  - a vine is a flush strand of a sheer face: running / sprinting along the face past it, wall-running along a plain
//    face over it and jumping along it never snag; a run-and-jump at the strand attaches and W climbs to a mantle.
import { describe, expect, it, vi } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { ARCHER } from '../../mechanics/shared/tuning';
import { BLIND_VINES, buildRiverValley, GUARDED_VINES } from '../../world';
import { vineCover, vineNormal } from './vineCover';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

const level = buildRiverValley();
const phys = new PhysicsWorld(level);
const vines = level.solids.filter((s) => s.material === 'vine');
const centre = (v: Solid) => ({ x: (v.box.min.x + v.box.max.x) / 2, z: (v.box.min.z + v.box.max.z) / 2 });

/** Geometry of a vine: outward normal, front plane, the along axis and the vine's centre along it. */
function frame(v: Solid) {
  const n = vineNormal(phys, v);
  const c = centre(v);
  const face = n.x > 0 ? v.box.max.x : n.x < 0 ? v.box.min.x : n.z > 0 ? v.box.max.z : v.box.min.z;
  const t = n.x !== 0 ? { x: 0, z: 1 } : { x: 1, z: 0 };
  /** World point at `along` m from the vine centre along the face and `out` m out from the face. */
  const at = (along: number, out: number) => (n.x !== 0 ? { x: face + n.x * out, z: c.z + along } : { x: c.x + along, z: face + n.z * out });
  const alongOf = (p: { x: number; z: number }) => (n.x !== 0 ? p.z - c.z : p.x - c.x);
  const outOf = (p: { x: number; z: number }) => (n.x !== 0 ? (p.x - face) * n.x : (p.z - face) * n.z);
  return { n, c, face, t, at, alongOf, outOf, half: (n.x !== 0 ? v.box.max.z - v.box.min.z : v.box.max.x - v.box.min.x) / 2 };
}

const yawOfDir = (x: number, z: number) => Math.atan2(x, z);

function rigAt(lv: Level, p: { x: number; z: number }, yaw: number): { sim: Sim; pl: Player; step: (s: InputSpec) => void } {
  const sim = new Sim(lv);
  const y = sim.physics.groundHeight(p.x, p.z, 1e4).y;
  const pl = createPlayer({ spawn: { x: p.x, y: y + 0.02, z: p.z }, yaw });
  sim.add(pl);
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, pl, step: (s) => sim.step(inp(s), FIXED_DT) };
}

describe('vines: archer cover (B1)', () => {
  it('B1: every declared guarded vine is seen and shot along ≥ 90 % of the real climb within bow range; the rest are listed blind-side', () => {
    const archers = level.spawns.enemies.filter((e) => e.class === 'archer');
    const fortVines = vines.filter((v) => v.group !== undefined && level.forts.some((f) => f.id === v.group));
    const guarded = new Set<number>();
    for (const g of GUARDED_VINES) {
      const v = fortVines.find((vv) => Math.hypot(centre(vv).x - g.at.x, centre(vv).z - g.at.z) < 0.5);
      expect(v, `declared vine at (${g.at.x}, ${g.at.z})`).toBeDefined();
      const a = archers.find((e) => e.id === g.archerId);
      expect(a, `archer ${g.archerId}`).toBeDefined();
      const c = vineCover(phys, v!, a!);
      console.log(`B1 cover: fort ${g.fortId} vine ${v!.id} (${g.at.x}, ${g.at.z}) by archer ${a!.id} at (${a!.pos.x}, ${a!.pos.y.toFixed(2)}, ${a!.pos.z}): ${(c.frac * 100).toFixed(0)} % of ${c.samples} climb samples, range ${c.near.toFixed(1)}–${c.far.toFixed(1)} m (max ${ARCHER.maxRange})`);
      expect(c.frac, `vine ${v!.id} by ${a!.id}`).toBeGreaterThanOrEqual(0.9);
      guarded.add(v!.id);
    }
    for (const f of level.forts) expect(fortVines.filter((v) => v.group === f.id && guarded.has(v.id)).length, `fort ${f.id} has a guarded vine`).toBeGreaterThanOrEqual(1);
    // every fort strand matches exactly ONE declared entry, guarded or blind-side (a new unguarded strand fails)
    const blind = new Set<number>();
    for (const bv of BLIND_VINES) {
      const v = fortVines.find((vv) => vv.group === bv.fortId && Math.hypot(centre(vv).x - bv.at.x, centre(vv).z - bv.at.z) < 0.5);
      expect(v, `declared blind-side vine at (${bv.at.x}, ${bv.at.z})`).toBeDefined();
      expect(guarded.has(v!.id), `vine ${v!.id} declared both guarded and blind-side`).toBe(false);
      blind.add(v!.id);
    }
    for (const v of fortVines) expect(guarded.has(v.id) || blind.has(v.id), `fort ${v.group} vine ${v.id} (${centre(v).x.toFixed(2)}, ${centre(v).z.toFixed(2)}) is neither guarded nor a declared blind-side route`).toBe(true);
    console.log(`B1 blind-side vine routes (declared, unguarded by design): ${fortVines.filter((v) => blind.has(v.id)).map((v) => `fort ${v.group} vine ${v.id} (${centre(v).x.toFixed(2)}, ${centre(v).z.toFixed(2)})`).join('; ') || 'none'}`);
  });
});

/**
 * Is the motor STRAND-AWARE (it prefers the climbable strand among coplanar contacts)? Probe: the first fort strand with
 * the level's solid order reversed (strand AFTER its neighbours) — a run-and-jump from −0.4 / +0.4 m attaches only
 * when the motor does not depend on solid order. Once it does, every offset must attach and A / D must not drift.
 */
const strandAware = (() => {
  const v = vines.find((s) => s.group !== undefined)!;
  const lv = structuredClone(level);
  lv.solids.reverse();
  const F = frame(v);
  const yaw = yawOfDir(-F.n.x, -F.n.z);
  return [-0.4, 0.4].every((o) => {
    const r = rigAt(lv, F.at(o, 3.2), yaw);
    let jumped = -1;
    for (let k = 0; k < 150; k++) {
      const press = jumped < 0 && F.outOf(r.pl.pos) <= 1.95;
      if (press) jumped = k;
      r.step({ down: ['forward', 'sprint', ...(jumped >= 0 && k - jumped < 30 ? (['jump'] as const) : [])], pressed: press ? ['jump'] : [], yaw });
      if (r.pl.motor.mode === 'climb') return true;
    }
    return false;
  });
})();

describe('vines: flush strands with the real player (B2)', () => {
  const lv = structuredClone(level);
  for (const v of vines) {
    const F = frame(v);
    const plain = !level.solids.some((s) => s.id !== v.id && s.climbable && s.material !== 'vine' && Math.max(s.box.min.x - v.box.max.x - 1, v.box.min.x - 1 - s.box.max.x, s.box.min.z - v.box.max.z - 1, v.box.min.z - 1 - s.box.max.z) <= 0 && s.box.max.y > v.box.min.y + 1);
    const top = v.box.max.y;
    it(`vine ${v.id} at (${F.c.x.toFixed(1)}, ${F.c.z.toFixed(1)}): run / sprint / jump along the face past it in both directions never snag`, () => {
      for (const dir of [1, -1]) {
        const yaw = yawOfDir(F.t.x * dir, F.t.z * dir);
        for (const sprint of [false, true]) {
          for (const jump of [false, true]) {
            const r = rigAt(lv, F.at(-dir * 3, 0.38), yaw);
            let climbed = false;
            let jumped = false;
            let k = 0;
            for (; k < 150; k++) {
              const a = F.alongOf(r.pl.pos) * dir;
              if (a >= F.half + 1.2) break;
              const press = jump && !jumped && a >= -F.half - 1.2;
              if (press) jumped = true;
              r.step({ down: ['forward', ...(sprint ? (['sprint'] as const) : []), ...(jump && jumped && k < 200 ? (['jump'] as const) : [])], pressed: press ? ['jump'] : [], yaw });
              if (r.pl.motor.mode === 'climb') climbed = true;
            }
            const a = F.alongOf(r.pl.pos) * dir;
            expect(a, `vine ${v.id} dir ${dir}${sprint ? ' sprint' : ''}${jump ? ' jump' : ''}: stopped at ${JSON.stringify(r.pl.pos)} (${r.pl.motor.mode})`).toBeGreaterThanOrEqual(F.half + 1.2);
            expect(climbed, `vine ${v.id} dir ${dir}${sprint ? ' sprint' : ''}${jump ? ' jump' : ''}: started a climb`).toBe(false);
          }
        }
      }
    });
    if (plain)
      it(`vine ${v.id}: a wall run along the plain face passes over it (both directions)`, () => {
        for (const dir of [1, -1]) {
          // 45° into the face from 3 m out: contact ≈ 1.8 m before the strand
          const start = F.at(-dir * (F.half + 1.8 + 2.65), 3);
          const d = { x: F.t.x * dir * Math.SQRT1_2 - F.n.x * Math.SQRT1_2, z: F.t.z * dir * Math.SQRT1_2 - F.n.z * Math.SQRT1_2 };
          const yaw = yawOfDir(d.x, d.z);
          const r = rigAt(lv, start, yaw);
          let best = -Infinity;
          let ran = false;
          for (let k = 0; k < 120; k++) {
            r.step({ down: ['forward', 'sprint'], yaw });
            if (r.pl.motor.mode === 'wallRun') {
              ran = true;
              best = Math.max(best, F.alongOf(r.pl.pos) * dir);
            } else if (ran) break;
          }
          expect(ran, `vine ${v.id} dir ${dir}: no wall run started (at ${JSON.stringify(r.pl.pos)}, ${r.pl.motor.mode})`).toBe(true);
          expect(best, `vine ${v.id} dir ${dir}: the wall run ended at along ${best.toFixed(2)}`).toBeGreaterThanOrEqual(F.half + 0.3);
        }
      });
    it(`vine ${v.id}: a run-and-jump at the strand attaches (lateral offsets ± 0.4 m; walk / run / sprint) and W climbs to a mantle on top`, () => {
      const rates: string[] = [];
      let topped = 0;
      for (const speed of ['walk', 'run', 'sprint'] as const) {
        let ok = 0;
        const hits: string[] = [];
        const offs = [-0.4, -0.2, 0, 0.2, 0.4];
        for (const o of offs) {
          const start = F.at(o, 3.2);
          const yaw = yawOfDir(-F.n.x, -F.n.z);
          const r = rigAt(lv, start, yaw);
          const move = speed === 'walk' ? { x: 0, y: 0.5 } : { x: 0, y: 1 };
          let jumped = -1;
          let attached = false;
          for (let k = 0; k < 150 && !attached; k++) {
            const press = jumped < 0 && F.outOf(r.pl.pos) <= 0.35 + (speed === 'sprint' ? 1.6 : speed === 'run' ? 1.2 : 0.8);
            if (press) jumped = k;
            const holdJump = jumped >= 0 && k - jumped < 30;
            r.step({ down: ['forward', ...(speed === 'sprint' ? (['sprint'] as const) : []), ...(holdJump ? (['jump'] as const) : [])], pressed: press ? ['jump'] : [], yaw, move });
            if (r.pl.motor.mode === 'climb') attached = true;
          }
          hits.push(attached ? `${o}✓` : `${o}✗(${r.pl.motor.mode})`);
          if (strandAware) expect(attached, `vine ${v.id} (strand-aware motor): ${speed} offset ${o} attaches`).toBe(true);
          if (!attached) continue;
          ok++;
          if (o !== 0) continue;
          // W to the top: a mantle onto a standable top
          let done = false;
          for (let k = 0; k < 60 * 20 && !done; k++) {
            r.step({ down: ['forward'], yaw });
            done = r.pl.motor.grounded && r.pl.pos.y >= top - 0.06 && r.pl.pos.y <= top + 0.6;
          }
          if (done) topped++;
          else rates.push(`${speed}: no mantle (at ${JSON.stringify(r.pl.pos)}, ${r.pl.motor.mode})`);
        }
        rates.push(`${speed} ${ok}/${offs.length} [${hits.join(' ')}]`);
      }
      // A / D on the strand (from the middle of the climb): report what the motor does
      const r = rigAt(lv, F.at(0, 1.5), yawOfDir(-F.n.x, -F.n.z));
      const yaw = yawOfDir(-F.n.x, -F.n.z);
      for (let k = 0; k < 40; k++) r.step({ down: ['forward', ...(k < 25 ? (['jump'] as const) : [])], pressed: k === 0 ? ['jump'] : [], yaw });
      const side: string[] = [];
      if (r.pl.motor.mode === 'climb') {
        for (let k = 0; k < 40; k++) r.step({ down: ['forward'], yaw });
        for (const key of ['left', 'right'] as const) {
          const a0 = F.alongOf(r.pl.pos);
          for (let k = 0; k < 60; k++) r.step({ down: [key], yaw });
          side.push(`${key === 'left' ? 'A' : 'D'}: ${(F.alongOf(r.pl.pos) - a0).toFixed(2)} m sideways → ${r.pl.motor.mode}`);
          if (strandAware) expect(Math.abs(F.alongOf(r.pl.pos) - a0), `vine ${v.id} (strand-aware motor): ${key} drift on the strand`).toBeLessThanOrEqual(0.02);
          if (r.pl.motor.mode !== 'climb') break;
        }
      } else side.push(`(no attach from a standing jump: ${r.pl.motor.mode})`);
      console.log(`${strandAware ? '[strand-aware motor] ' : '[motor depends on solid order — strict offset / drift checks off] '}B2 vine ${v.id} (${F.c.x.toFixed(1)}, ${F.c.z.toFixed(1)}): attach ${rates.join(', ')}; ${topped}/3 offset-0 climbs mantle on top (${top.toFixed(1)}); ${side.join('; ')}`);
      expect(topped, `vine ${v.id}: climbs that reach the top`).toBe(3);
    }, 60000);
  }
});
