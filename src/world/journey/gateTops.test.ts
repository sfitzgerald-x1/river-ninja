import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { Finds, findProblems } from '../../game/finds';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { AUTUMN_PATCHES_ON } from './autumnPatches';
import { KEEPERS_GATE_ON } from './gatesForkGate';
import { GATE_TOPS, GATE_TOPS_ON, gateTopsRow } from './gateTops';
import { GATE_TOWER_ON } from './gateTower';
import { PRE_RONIN_CAMP_ON } from './preRoninCamp';

describe('the run on the gate tops', () => {
  // (without the two patches of wood, the keepers' gate, the guard tower and the camp, built after it)
  const build = (on: boolean) => { GATE_TOPS_ON.on = on; AUTUMN_PATCHES_ON.on = KEEPERS_GATE_ON.on = GATE_TOWER_ON.on = PRE_RONIN_CAMP_ON.on = false; try { return buildJourney(1); } finally { GATE_TOPS_ON.on = AUTUMN_PATCHES_ON.on = KEEPERS_GATE_ON.on = GATE_TOWER_ON.on = PRE_RONIN_CAMP_ON.on = true; } };
  const [on, off] = [build(true), build(false)];
  const row = gateTopsRow();
  const mid = (q: Level['solids'][number]) => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2];
  /** compared by all but the id: what is built after our pieces (the palace, the pond's bridge) takes the next free numbers, so the same number may be
   *  another piece in the other level (leg3Parts.only.test.ts holds every id) */
  const plain = (q: { id: number }) => JSON.stringify({ ...q, id: 0 });
  const gone = <Q extends { id: number }>(a: readonly Q[], b: readonly Q[]) => { const there = new Set(b.map(plain)); return a.filter((q) => !there.has(plain(q))); };
  const fresh = gone(on.solids, off.solids);

  it('every gate of the row stands where the beams are: the five old ones as leg 3 built them, three new ones', () => {
    const torii = on.decor.filter((d) => d.kind === 'torii' && d.tag === 'tunnel');
    for (const g of row) {
      const t = torii.filter((d) => Math.hypot(d.pos.x - g.x, d.pos.z - g.z) < 0.005 && Math.abs(d.yaw - g.yaw) < 0.002 && d.scale === 1);
      expect(t.length, `the gate at (${g.x}, ${g.z})`).toBe(1);
    }
    expect(gone(torii, off.decor).length).toBe(3);
    expect(gone(off.decor, on.decor).filter((d) => d.kind === 'torii')).toEqual([]);
  });

  it('it only adds, but for trees and plants where a gate or a crate stands; no enemy moves', () => {
    const lost = gone(off.solids, on.solids);
    console.log(`TOPS adds ${fresh.length} solids (${JSON.stringify(fresh.reduce((m, q) => ({ ...m, [q.tag!]: (m[q.tag!] ?? 0) + 1 }), {} as Record<string, number>))}), takes ${lost.length} trunks and ${gone(off.decor, on.decor).length} plants`);
    expect(lost.filter((q) => q.tag !== 'trunk')).toEqual([]);
    const now = new Map(on.solids.map((q) => [q.id, q]));
    const first = Math.min(...fresh.map((q) => q.id)); // (what is built before it keeps its number)
    for (const q of off.solids) if (q.id < first && now.has(q.id)) expect(now.get(q.id)).toEqual(q);
    expect(on.spawns.enemies).toEqual(off.spawns.enemies);
    expect(on.zones).toEqual(off.zones);
  });

  // (he plays the level as it ships)
  const L = buildJourney(1);
  const beams = row.map((g) => ({ ...g, y: L.decor.find((d) => d.kind === 'torii' && Math.hypot(d.pos.x - g.x, d.pos.z - g.z) < 0.005)!.pos.y + GATE_TOPS.beam.top }));
  const start = (x: number, y: number, z: number, yaw: number) => { const sim = new Sim(L); const p = createPlayer({ spawn: { x, y, z }, yaw, autoRespawn: false }); sim.add(p); return { sim, p }; };
  const onTop = (p: { pos: { y: number; z: number } }) => { const g = beams.reduce((b, q) => (Math.abs(q.z - p.pos.z) < Math.abs(b.z - p.pos.z) ? q : b)); return p.pos.y > g.y - 0.6; };
  /** down the row with forward held, a hand's wander; jumping at the gap, or all the way; `aims`: he sees the end, and from 7 m before it
   *  runs on and stops there instead of jumping past it */
  const along = (keys: Action[], jump: 'gap' | 'hop', aims = false, n = 60) => {
    const rng = new Rng(5);
    const last = beams.at(-1)!;
    const [f, e] = [beams[0], beams[GATE_TOPS.road.at.length - 1]];
    const yaw0 = Math.atan2(e.x - f.x, e.z - f.z);
    let done = 0; let hurt = 0; let fell = 0;
    const where: Record<string, number> = {};
    for (let k = 0; k < n; k++) {
      const { sim, p } = start(f.x + rng.range(-0.4, 0.4), f.y + 0.03, f.z + rng.range(-0.1, 0.1), yaw0);
      for (let t = 0; t < 20; t++) sim.step(inp({}), FIXED_DT);
      const hp = p.health.hp; let wait = rng.int(0, 20); let was = true; let late = rng.int(0, 5);
      for (let t = 0; t < 900; t++) {
        const g = p.motor.grounded;
        if (g && !was) wait = rng.int(1, 12);
        was = g;
        if (g && Math.hypot(last.x - p.pos.x, last.z - p.pos.z) < 1 && onTop(p)) { done++; break; }
        if (!onTop(p) && p.pos.y < beams.at(-1)!.y - 3.2) { for (let i = 0; i < 90; i++) sim.step(inp({}), FIXED_DT); fell++; if (p.health.hp < hp) hurt++; const w = p.pos.z < last.z - 0.4 ? 'past the end' : `gate ${beams.findIndex((q) => q.z < p.pos.z) + 1}`; where[w] = (where[w] ?? 0) + 1; break; }
        const ahead = beams.filter((q) => q.z < p.pos.z - 0.1);
        const aim = ahead[Math.min(2, ahead.length - 1)] ?? last;
        const gap = ahead.length ? Math.hypot(ahead[0].x - p.pos.x, ahead[0].z - p.pos.z) : 9;
        const near = Math.hypot(last.x - p.pos.x, last.z - p.pos.z);
        const press = g && (gap > 2.3 && gap < 8 ? (jump === 'hop' ? wait-- <= 0 : late-- <= 0) : jump === 'hop' && !(aims && near < 7) && wait-- <= 0);
        const go = !(aims && near < 0.6);
        sim.step(inp({ yaw: Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z) + rng.range(-0.04, 0.04), down: go ? keys : [], pressed: press ? ['jump'] : [] }), FIXED_DT);
      }
    }
    return { done: done / n, fell, hurt, where: JSON.stringify(where) };
  };

  it('THE REAL PLAYER: running it takes one jump; hopping all the way works about every other time; a miss never costs a heart', () => {
    const run = along(['forward', 'jump'], 'gap');
    const sprint = along(['forward', 'sprint', 'jump'], 'gap');
    const blind = along(['forward', 'jump'], 'hop');
    const hop = along(['forward', 'jump'], 'hop', true);
    console.log(`TOPS run ${run.done.toFixed(2)}, sprint ${sprint.done.toFixed(2)}, hopping and stopping at the end ${hop.done.toFixed(2)} ${hop.where}, hopping on past it ${blind.done.toFixed(2)} ${blind.where}; falls ${run.fell + sprint.fell + hop.fell + blind.fell}, hurt ${run.hurt + sprint.hurt + hop.hurt + blind.hurt}`);
    expect(run.done).toBeGreaterThanOrEqual(0.9);
    expect(sprint.done).toBeGreaterThanOrEqual(0.7);
    expect(hop.done).toBeGreaterThanOrEqual(0.4);
    expect(run.hurt + sprint.hurt + hop.hurt + blind.hurt).toBe(0);
  });

  it('THE HIDDEN SHURIKEN lies on the last beam: he takes it up there, and never out of the air from the road under it', () => {
    const marks = L.decor.filter((d) => d.kind === 'routeMarker' && d.tag === GATE_TOPS.find.marker);
    expect(marks.length).toBe(1);
    // (each season hides one: this is the thousand gates')
    const here = (l: typeof L) => (l.finds ?? []).filter((f) => f.id === 703);
    expect(here(L)).toEqual([{ id: 703, kind: 'shuriken', pos: marks[0].pos }]);
    expect(here(off)).toEqual([]);
    expect(findProblems(L)).toEqual([]);
    const [last, before] = [beams.at(-1)!, beams.at(-2)!];
    /** he runs from (x, z) at height `y` along `yaw` for 1.5 s: does he take it, and had he got up onto a beam or a post by then (`up`: then he has
     *  earned it, the captain), or was it in passing, his feet `below` m under it? */
    const takes = (x: number, y: number, z: number, yaw: number, press: () => boolean): { up: boolean; below: number } | null => {
      let up = false;
      const { sim, p } = start(x, y, z, yaw);
      const finds = new Finds(here(L), 3, 1);
      for (let t = 0; t < 90; t++) {
        sim.step(inp({ yaw, down: ['forward', 'jump'], pressed: press() ? ['jump'] : [] }), FIXED_DT);
        up ||= (p.motor.grounded || p.body.mode === 'ledgeHang' || p.body.mode === 'mantle') && p.pos.y > last.y - 2.5;
        if (finds.step(p, sim.physics, sim.events)) return { up, below: last.y - p.pos.y };
      }
      return null;
    };
    expect(takes(before.x, before.y + 0.03, before.z, Math.atan2(last.x - before.x, last.z - before.z), () => false)?.up, 'from the beam before it').toBe(true);
    const rng = new Rng(31);
    const under = (jumps: boolean) => Array.from({ length: 300 }, () => {
      const [yaw, back, side] = [last.yaw + rng.range(-0.15, 0.15), rng.range(2, 6), rng.range(-1.5, 1.5)];
      const [x, z] = [last.x - Math.sin(yaw) * back + Math.cos(yaw) * side, last.z - Math.cos(yaw) * back - Math.sin(yaw) * side];
      return takes(x, new Sim(L).physics.groundHeight(x, z, last.y - 3).y, z, yaw, () => jumps && rng.chance(0.1));
    }).filter((q) => q !== null);
    const [walking, jumping] = [under(false), under(true)];
    const passing = jumping.filter((q) => !q.up);
    console.log(`TOPS find from the road: running ${walking.length} of 300; jumping: got up first ${jumping.length - passing.length}, in passing ${passing.length} of 300${passing.length ? `, his feet ${passing.map((q) => q.below.toFixed(2)).join(' ')} m under it` : ''}`);
    expect([walking.length, passing.length]).toEqual([0, 0]);
  });

  it('the way up: by the crates, and hardly anywhere else', () => {
    const rng = new Rng(9);
    const crates = fresh.filter((q) => q.tag === 'crate').map((q) => ({ x: mid(q)[0], z: mid(q)[1], y: q.box.max.y })).sort((a, b) => a.y - b.y);
    const f = beams[0];
    const lip = { x: f.x + Math.cos(f.yaw) * 2.4, z: f.z - Math.sin(f.yaw) * 2.4, y: f.y };
    const plan = [crates[0], crates.at(-1)!, lip];
    let up = 0;
    for (let k = 0; k < 60; k++) {
      const [x, z] = [f.x + rng.range(-1, 1), f.z + rng.range(3, 6)];
      const { sim, p } = start(x, new Sim(L).physics.groundHeight(x, z).y, z, 0);
      let i = 0; let wait = rng.int(2, 12);
      for (let t = 0; t < 900; t++) {
        const c = plan[i]; const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
        if (p.motor.grounded && p.pos.y > c.y - 0.12 && d < 0.8) { if (++i === plan.length) { up++; break; } wait = rng.int(3, 20); continue; }
        const jump = p.motor.grounded && d < 2.4 && wait-- <= 0;
        if (jump) wait = rng.int(6, 20);
        sim.step(inp({ yaw: Math.atan2(c.x - p.pos.x, c.z - p.pos.z), down: d > 0.15 ? ['forward', 'jump'] : ['jump'], pressed: jump || (!p.motor.grounded && p.vel.y < 1 && p.pos.y < c.y - 0.6 && rng.chance(0.1)) ? ['jump'] : [] }), FIXED_DT);
      }
    }
    console.log(`TOPS up by the crates ${up} of 60`);
    expect(up).toBeGreaterThanOrEqual(33);
  });

  it('nobody stands within 16 m of the find\'s beam; the knight\'s clearing is 26 m and more from every beam', () => {
    const find = beams.at(-1)!;
    expect(Math.min(...L.spawns.enemies.map((e) => Math.hypot(e.pos.x - find.x, e.pos.z - find.z)))).toBeGreaterThan(16);
    for (const b of beams) expect(Math.hypot(Math.max(20 - b.x, 0, b.x - 34), Math.max(304 - b.z, 0, b.z - 318))).toBeGreaterThan(26);
  });
}, 600_000);
