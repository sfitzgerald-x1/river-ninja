// THE PALACE's TWO WHITE COURTS on the built level, the drill yard (502) and the forecourt (514): the garden took the place of 507 and 517, and their rows went with them (26 Dec); (seed 1, the real posts and leashes): once awake, a court's whites strike
// a player standing still ANYWHERE in their box — its four corners — with the full warning first, and never go back to hiding.
// They are woken as the barred gate's stall alert wakes them (`notice`, 'group'), so a corner outside the round trigger counts.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BarredGates, barredGateProblems, courtFloor } from '../../core/barredGates';
import type { EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { deliverHit, makeHit } from '../shared/damage';
import { clearPath } from '../shared/hitbox';
import { onCapAt } from '../shared/kinematics';
import { buildJourney } from '../../world/ascent/journey';
import { bodyFree } from './appear';
import { COURT_RETURN } from './phantom';
import { setupReal, upOf } from './testkit';

afterEach(() => void (COURT_RETURN.close = 4));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const T = { timeout: 1_800_000 };
const COURTS = [502, 514];

describe('the palace’s white courts: no safe corner', () => {
  let L: Level;
  let ph: PhysicsWorld;
  let UP = 0; // (the heights below are the palace's own; it stands this much higher behind the valley's cliff)
  beforeAll(() => {
    L = buildJourney(1);
    UP = upOf(L);
    ph = new PhysicsWorld(L);
  }, T.timeout);

  /** The standing place nearest a corner of the box, on the court's own floor (within 1.2 m of its trigger's height). */
  const cornerSpot = (whites: EnemySpawn[], cx: number, cz: number): Vec3 | null => {
    const { at, leash } = whites[0].ambush!;
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (let i = 0; i <= 24; i++)
      for (let k = 0; k <= 24; k++) {
        const x = cx + (cx === leash!.min.x ? 1 : -1) * (0.45 + i * 0.4);
        const z = cz + (cz === leash!.min.z ? 1 : -1) * (0.45 + k * 0.4);
        const d = Math.hypot(x - cx, z - cz);
        if (d >= bd || x < leash!.min.x || x > leash!.max.x || z < leash!.min.z || z > leash!.max.z) continue;
        const g = ph.groundHeight(x, z, at.y + 1.2);
        if (!Number.isFinite(g.y) || Math.abs(g.y - at.y) > 1.2 || g.solid?.slideTop) continue;
        const q = { x, y: g.y + 0.01, z };
        if (!bodyFree({ physics: ph, actors: [], level: L } as B, q, [])) continue;
        best = q;
        bd = d;
      }
    return best;
  };

  it('the gates that wait for 502 and 514 contain those groups’ leashes (so arming follows the gate); no authored fault', () => {
    const rows: string[] = [];
    for (const g of COURTS) {
      const b = L.spawns.enemies.find((e) => e.groupId === g)!.ambush!.leash!;
      const gs = (L.barredGates ?? []).filter((q) => q.groups.includes(g));
      const within = gs.filter(({ court: c }) => c.min.x <= b.min.x && c.max.x >= b.max.x && c.min.z <= b.min.z && c.max.z >= b.max.z);
      console.log(`[corners] ${g}: leash x ${b.min.x}…${b.max.x} z ${b.min.z}…${b.max.z}; gates ${gs.map((q) => `${q.id} x ${q.court.min.x}…${q.court.max.x} z ${q.court.min.z}…${q.court.max.z}`).join(' | ') || 'none'}; containing ${within.length}`);
      if (!gs.length || within.length !== gs.length) rows.push(`${g}: ${within.length} of ${gs.length} gates contain its leash`);
      // the court's floor areas: any but the one its reds stand on is floor he cannot walk to from there
      if (gs.length) {
        const c = gs[0].court;
        const floor = courtFloor(ph, c);
        const n = new Map<number, { cells: number; x: number; z: number; y: number }>();
        for (let x = c.min.x + 0.15; x < c.max.x; x += 0.6)
          for (let z = c.min.z + 0.15; z < c.max.z; z += 0.6) {
            const y = ph.groundHeight(x, z, c.max.y).y;
            if (!(y >= c.min.y && y <= c.max.y)) continue;
            for (const a of floor({ x, y, z })) n.set(a, { cells: (n.get(a)?.cells ?? 0) + 1, x, y, z });
          }
        const reds = L.spawns.enemies.filter((e) => L.spawns.enemies.find((q) => q.groupId === g)!.ambush!.armAfter!.includes(e.groupId));
        console.log(`[corners] ${g}: floor areas ${[...n].sort((a, b2) => b2[1].cells - a[1].cells).map(([a, q]) => `#${a} ${(q.cells * 0.36).toFixed(0)} m2 (…${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`).join('; ')} | its reds stand on ${reds.map((r) => [...floor(r.pos)].join('+') || 'none').join(', ')}`);
      }
    }
    expect(rows).toEqual([]);
    expect(barredGateProblems(L)).toEqual([]);
  });

  it.each(COURTS)('group %i: struck in each corner of its court, warned ≥ 0.8 s, never back to hiding', T, (g) => {
    // (502 waits unseen, 514 stands in view: as the garrison has them)
    const whites = L.spawns.enemies.filter((e) => e.groupId === g).map((e) => ({ ...e, ambush: { ...e.ambush!, ...(g === 514 ? {} : { unseen: true }) } }));
    expect(whites.length).toBeGreaterThan(1);
    const leash = whites[0].ambush!.leash!;
    const bad: string[] = [];
    for (const [nm, cx, cz] of [['SW', leash.min.x, leash.min.z], ['SE', leash.max.x, leash.min.z], ['NW', leash.min.x, leash.max.z], ['NE', leash.max.x, leash.max.z]] as const) {
      const spot = cornerSpot(whites, cx, cz);
      if (!spot) {
        bad.push(`${g} ${nm}: no standing floor within 10 m of the corner`);
        continue;
      }
      const w = setupReal(whites, spot, L);
      Object.assign((w.player as B).health, { max: 999, hp: 999 });
      const hold = () => (Object.assign((w.player as B).pos, spot), Object.assign((w.player as B).vel, { x: 0, y: 0, z: 0 }));
      w.step();
      hold();
      if (g !== 514) for (const q of w.phantoms) expect(q.awareness() !== 'unaware' || q.view().presence === 0).toBe(true);
      // (the `ambush` cue plays once as the group rises, and again before each return of a member withdrawn for want of a place)
      let rises = 0, returns = 0;
      w.sim.events.on('ambush', () => ((w.phantoms as B[]).some((q) => q.withdrawn()) ? returns++ : rises++));
      (w.phantoms[0] as B).notice(w.ctx(), { ...spot }, 'group');
      const ids = new Set(whites.map((e) => e.id));
      const cuts = () => w.events('hit', (p) => p.targetId === w.player.id && ids.has(p.attackerId as number) && (p.damage as number) > 0);
      const t0 = w.sim.time;
      let hidden = 0;
      for (let i = 0; i < 40 / FIXED_DT && cuts().length < 3; i++) {
        w.step();
        hold();
        if (i > 60 && (w.phantoms as B[]).every((q) => q.awareness() === 'unaware')) hidden++;
      }
      const c = cuts();
      const warn = c.map((h) => h.time - Math.max(-Infinity, ...w.events('enemyTelegraph', (p) => p.enemyId === h.p.attackerId).filter((t) => t.time < h.time).map((t) => t.time)));
      const line = `${g} ${nm} at (${spot.x.toFixed(1)}, ${spot.y.toFixed(1)}, ${spot.z.toFixed(1)}): first cut ${c[0] ? (c[0].time - t0).toFixed(1) : '-'} s, third ${c[2] ? (c[2].time - t0).toFixed(1) : '-'} s, shortest warning ${warn.length ? Math.min(...warn).toFixed(2) : '-'} s, steps all hidden ${hidden}, rises ${rises}, returns ${returns}`;
      console.log(`[corners] ${line}`);
      if (c.length < 3 || Math.min(...warn) < 0.8 - 1e-6 || hidden || rises !== 1) bad.push(line);
    }
    expect(bad).toEqual([]);
  });

  // THROWN AT FROM A WALL-WALK (the combat coder's stand on W1's deck): both whites arriving through their portals at him a step or two
  // away when he is there, the game's own chase camera behind him. On 3b659c1f they lost him, ran along the walk's foot and leapt at it
  // for ever, in his line only in mid-air: 136 of 584 such stands, up to 6.6 s of it. Now: cut, or nothing left to throw at.
  it('group 502 up already, he on W1’s deck at (−32.75, 70.50, 789.25): no white in his line, not striking, for over 0.5 s after the first 6.5 s; solid and hittable never while withdrawn', T, () => {
    const whites = L.spawns.enemies.filter((e) => e.groupId === 502), spot = { x: -32.75, y: 70.52 + UP, z: 789.25 };
    const froms = [[-33.25, 70.5, 790.75], [-35.75, 70.5, 792.25], [-35.75, 70.2, 792.75], [-34.75, 69.9, 793.25], [-30.25, 68, 794.25], [-29.75, 70.5, 789.25]];
    let worst = 0, wrong = 0;
    for (const [x, y, z] of froms) {
      const w = setupReal(whites, { x, y: y + UP + 0.02, z }, L, 4.4) as B, cam = new ThirdPersonCamera();
      const step = (snap = false) => {
        const i = scriptedInput([], [], [], 4.4);
        cam.yaw = 4.4;
        if (snap) cam.snap(w.player.pos, 4.4);
        cam.follow(w.player.pos, FIXED_DT, w.sim.physics);
        Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
        w.step(i);
      };
      const W = w.phantoms as B[], shown = (h: B) => h.alive() && !h.view().untargetable, rose = new Set<number>();
      Object.assign(w.player.health, { max: 999, hp: 999 });
      for (let k = 0; k < 6; k++) step(!k);
      W[0].notice(w.ctx(), { ...w.player.pos }, 'group');
      for (let k = 0; k < 900 && !(rose.size === W.length && W.some(shown)); k++) (step(), W.filter(shown).forEach((h) => rose.add(h.id)));
      expect(rose.size, 'both are up').toBe(2);
      Object.assign(w.player.pos, spot);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      step(true);
      for (const h of W.filter(shown)) h.notice(w.ctx(), { ...w.player.pos }, 'group');
      const t0 = w.sim.time, before = w.events('hit').length;
      let late = 0;
      for (let k = 0; k < 20 * 60 && w.events('hit').length === before; k++) {
        step();
        for (const h of W) if (h.withdrawn() && (h.alive() || !h.noBodyContact)) wrong++;
        if (w.sim.time - t0 <= 6.5 || W.some((h) => ['windup', 'portal', 'leapStrike'].includes(h.view().anim))) continue;
        if (W.some((h) => shown(h) && clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, h.bounds()))) late += FIXED_DT;
      }
      worst = Math.max(worst, late);
    }
    console.log(`[walks] W1's stand from ${froms.length} places: a white in his line after 6.5 s for at most ${worst.toFixed(2)} s; ${wrong} steps solid or hittable while withdrawn`);
    expect([worst <= 0.5, wrong]).toEqual([true, 0]);
  });

  // UP ALREADY, AND FAR ACROSS THE YARD (the combat coder's stand, worst of 19 such places on 4cd39068): both rise at their posts 37 to 44 m
  // off and ran at him in his line for 4 to 5 s, then withdrew, no strike begun: the time to close on foot (COURT_RETURN.close) is the
  // return's after withdrawnMax alone, and only from where its run can end in a strike within it.
  it('group 502 up already, he in the open yard at (17.25, 68, 812.25): in 20 s no white is in his line for over 2.5 s, the last 4 s before a strike of theirs apart', T, () => {
    const whites = L.spawns.enemies.filter((e) => e.groupId === 502), out: string[] = [];
    for (const [x, z, f] of [[17.25, 812.25, 3.14], [17.25, 812.25, 0], [21, 806, 3.14], [45, 800, 3.14]] as const) {
      const w = setupReal(whites, { x, y: 68.02 + UP, z: z - 4 }, L, f) as B, cam = new ThirdPersonCamera(), W = w.phantoms as B[], shown = (h: B) => h.alive() && !h.view().untargetable, rose = new Set<number>();
      const step = (snap = false) => {
        const i = scriptedInput([], [], [], f);
        cam.yaw = f;
        if (snap) cam.snap(w.player.pos, f);
        cam.follow(w.player.pos, FIXED_DT, w.sim.physics);
        Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
        w.step(i);
      };
      Object.assign(w.player.health, { max: 999, hp: 999 });
      for (let k = 0; k < 6; k++) step(!k);
      W[0].notice(w.ctx(), { ...w.player.pos }, 'group');
      for (let k = 0; k < 900 && !(rose.size === W.length && W.some(shown)); k++) (step(), W.filter(shown).forEach((h) => rose.add(h.id)));
      Object.assign(w.player.pos, { x, y: 68.02 + UP, z });
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      step(true);
      for (const h of W.filter(shown)) h.notice(w.ctx(), { ...w.player.pos }, 'group');
      const t0 = w.sim.time, line = new Map<number, number[]>(W.map((h) => [h.id, []]));
      let tell = Infinity;
      w.sim.events.on('enemyTelegraph', () => (tell = Math.min(tell, w.sim.time - t0)));
      for (let k = 0; k < 20 * 60 && tell === Infinity; k++) {
        step();
        for (const h of W) if (shown(h) && clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, h.bounds())) line.get(h.id)!.push(w.sim.time - t0);
      }
      const most = Math.max(...[...line.values()].map((l) => l.filter((t) => t < tell - 4).length / 60));
      out.push(`(${x}, ${z}) facing ${f}: first warning ${tell === Infinity ? 'none' : `${tell.toFixed(1)} s`}, idle in his line ${most.toFixed(2)} s`);
      expect(most, out[out.length - 1]).toBeLessThanOrEqual(2.5);
    }
    console.log(`[yard] ${out.join(' · ')}`);
  });

  // The garden (530) replaced the old W4 approach. Seed 54's stand at (−8.3, 909.1) is in its stair wall now.
  // Use the clear paving 10 m north. Assert actual footing: another wall must not silently skip the regression.
  const westStand = (x = -8.3, z = 919.1): Vec3 => {
    const g = ph.groundHeight(x, z, 79 + UP), spot = { x, y: g.y + 0.01, z };
    expect(g.y - UP, `floor at ${x}, ${z}`).toBeCloseTo(78, 1);
    expect(bodyFree({ physics: ph, actors: [], level: L } as B, spot, []), `stand at ${x}, ${z}`).toBe(true);
    return spot;
  };
  // The original stand denied a portal for four facings. The new floor need not, so keep all eight real searches
  // and isolate the no-portal case for the hit and its zero-close control. Post, approach and leap remain real.
  const denyPortal = (h: B) => {
    const search = h.placeSearch.bind(h);
    h.placeSearch = (...args: B[]) => ({ ...search(...args), chosen: null });
  };
  it('group 514, west of the broken torii, 150 s, eight facings: struck within 40 s, gate shut; after an unanswered hit it must have time to close', T, () => {
    const all = L.spawns.enemies.filter((e) => e.groupId === 514), gate = L.barredGates!.find((g) => g.groups.includes(514))!, spot = westStand();
    const fight = (f: number, close: number, seconds: number, struck = false) => {
      COURT_RETURN.close = close;
      const yaw = (f * Math.PI) / 4, w = setupReal([all[f % all.length]], { x: 0, y: 78.01 + UP, z: 922 }, L, yaw) as B, h = w.phantoms[0], cam = new ThirdPersonCamera(), gates = new BarredGates(w.sim, { warn: () => undefined });
      Object.assign(w.player.health, { max: 999, hp: 999 });
      const step = (snap = false) => {
        const i = scriptedInput([], [], [], yaw);
        cam.yaw = yaw;
        if (snap) cam.snap(w.player.pos, yaw);
        cam.follow(w.player.pos, FIXED_DT, w.sim.physics);
        Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
        w.step(i);
        gates.step();
      };
      step(true);
      h.notice(w.ctx(), { ...w.player.pos }, 'group');
      for (let k = 0; k < 600 && !(h.alive() && !h.view().untargetable); k++) step();
      Object.assign(w.player.pos, spot);
      if (struck) denyPortal(h);
      step(true);
      h.notice(w.ctx(), { ...w.player.pos }, 'group');
      // (`struck`: as in the bench's fight, what sends it away is a hit of his that it cannot answer, not its time in his line)
      if (struck) deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'shuriken', damage: 1, knockback: 0 }));
      const t0 = w.sim.time;
      let last = t0, longest = 0, hits = 0, returns = 0, was = false, open = false, left = Infinity;
      w.sim.events.on('hit', (e: B) => e.targetId === w.player.id && (hits++, (last = w.sim.time)));
      for (let k = 0; k < seconds * 60; k++) {
        Object.assign(w.player.pos, { x: spot.x, z: spot.z });
        step();
        if (was && !h.withdrawn()) returns++;
        was = h.withdrawn();
        if (was) left = Math.min(left, w.sim.time - t0);
        longest = Math.max(longest, w.sim.time - last);
        open ||= gates.isOpen(gate.id);
      }
      return { hits, returns, longest, open, left };
    };
    const now = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => fight(f, 4, 150)), off = fight(0, 0, 42, true), hit = [0, 1, 2].map((f) => fight(f, 4, 42, true));
    console.log(`[seed 54] sent away by a hit: ${hit.map((r) => `gone after ${r.left.toFixed(2)} s, ${r.hits} cuts, longest without one ${r.longest.toFixed(1)} s`).join(' · ')}`);
    for (const r of hit) expect([r.left < 0.9, r.hits > 0, r.longest <= 40, r.open]).toEqual([true, true, true, false]);
    console.log(`[seed 54] 4 s to close: ${now.map((r, f) => `${f * 45}° ${r.hits} cuts, ${r.returns} returns, longest without one ${r.longest.toFixed(1)} s`).join(' · ')} | 0 s, 0°: ${off.hits} cuts, ${off.returns} returns`);
    for (const r of now) expect([r.hits > 0, r.longest <= 40, r.open]).toEqual([true, true, false]);
    expect(off.returns, 'the control must actually return').toBeGreaterThan(0);
    expect(off.hits, 'the control').toBe(0);
  });

  // Seed 54 translated north with the stand (camera at 1.8966; the last
  // white in the air 3 m from him, sent away by his hit), and a few steps round it. On 4fdbe02a it came back out of his sight, left its
  // place for a strike on foot that exists from another side of him, and was sent away in mid-run, 14.5 m short of him, every 32 s for
  // ever: its clock looked for that strike only straight ahead. What lets it leave its place must also give it the time.
  it('group 514, the last white sent away by a hit near the west stand: each return on foot ends in a strike, none is sent away in mid-run', T, () => {
    const all = L.spawns.enemies.filter((e) => e.groupId === 514), rows: string[] = [];
    let short = 0, returns = 0, worst = 0;
    const spots: Vec3[] = [];
    for (const dx of [-0.6, -0.3, 0, 0.3, 0.6]) for (const dz of [-0.3, 0, 0.3, 0.6]) spots.push(westStand(-8.3025 + dx, 919.0578 + dz));
    for (const spot of spots) for (const e of all) {
      const { x, z } = spot;
      const yaw = 1.8966, w = setupReal([e], { x: 0, y: 78.01 + UP, z: 922 }, L, yaw) as B, h = w.phantoms[0], cam = new ThirdPersonCamera();
      Object.assign(w.player.health, { max: 999, hp: 999 });
      let put = false;
      const step = (snap = false) => {
        const i = scriptedInput([], [], [], yaw);
        cam.yaw = yaw;
        if (put) Object.assign(w.player.pos, spot);
        if (snap) cam.snap(w.player.pos, yaw);
        cam.follow(w.player.pos, FIXED_DT, w.sim.physics);
        Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
        w.step(i);
      };
      step(true);
      h.notice(w.ctx(), { ...w.player.pos }, 'group');
      for (let k = 0; k < 900 && !(h.alive() && h.seq === 'none' && h.awareness() === 'alert'); k++) step();
      put = true;
      denyPortal(h);
      Object.assign(h.pos, { x: x + 2.83, y: 79.134 + UP, z: z - 0.957 });
      step(true);
      deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'shuriken', damage: 1, knockback: 0 }));
      const t0 = w.sim.time;
      let tell = -1, was = false, foot = -1;
      w.sim.events.on('enemyTelegraph', () => tell < 0 && (tell = w.sim.time - t0));
      for (let k = 0; k < 42 * 60 && tell < 0; k++) {
        step();
        const away = h.withdrawn();
        if (was && !away) (returns++, (foot = w.sim.time - t0)); // (its portal opens)
        if (!was && away && foot >= 0) (short++, rows.push(`#${h.id}, he at (${x.toFixed(2)}, ${z.toFixed(2)}): gone again ${(w.sim.time - t0 - foot).toFixed(2)} s after it came back, ${Math.hypot(h.pos.x - x, h.pos.z - z).toFixed(1)} m short`), (foot = -1));
        was = away;
      }
      if (tell < 0) rows.push(`#${h.id}, he at (${x.toFixed(2)}, ${z.toFixed(2)}): no strike in 42 s`);
      else worst = Math.max(worst, tell);
    }
    console.log(`[seed 54] west stand and round it: ${returns} returns on foot, ${short} sent away in mid-run, the first strike at most ${worst.toFixed(1)} s after the hit; ${rows.length} wrong: ${rows.slice(0, 6).join(' · ')}`);
    expect(rows).toEqual([]);
    expect(returns).toBeGreaterThanOrEqual(all.length * spots.length);
  });

  it('he stands on the wall-walk W1 (the box that takes it in): every arrival, the rise included, is on a floor or a deck — never a rail, a merlon or a slide-off top — and inside the box; he is struck there', T, () => {
    const grown: Record<number, { z?: number; x?: number }> = { 502: { z: 788.6 } };
    const spots: Record<number, [number, number][]> = { 502: [[-30, 790.3], [0, 790.3], [45, 790.3]] };
    const bad: string[] = [];
    for (const g of [502]) {
      const whites = L.spawns.enemies.filter((e) => e.groupId === g).map((e) => {
        const b = e.ambush!.leash!;
        return { ...e, ambush: { ...e.ambush!, unseen: true, leash: { min: { ...b.min, x: Math.min(b.min.x, grown[g].x ?? b.min.x), z: Math.min(b.min.z, grown[g].z ?? b.min.z) }, max: b.max } } };
      });
      const b = whites[0].ambush.leash;
      for (const [x, z] of spots[g]) {
        const spot = { x, y: ph.groundHeight(x, z, 71.5 + UP).y + 0.01, z };
        const w = setupReal(whites, spot, L);
        Object.assign((w.player as B).health, { max: 999, hp: 999 });
        const hold = () => (Object.assign((w.player as B).pos, spot), Object.assign((w.player as B).vel, { x: 0, y: 0, z: 0 }));
        w.step();
        hold();
        (w.phantoms[0] as B).notice(w.ctx(), { ...spot }, 'group');
        w.run(25, undefined, hold);
        const tags = new Map<string, number>();
        for (const e of w.events('teleport', (p) => p.phase === 'appear')) {
          const q = e.p.to as Vec3;
          const s0 = ph.groundHeight(q.x, q.z, q.y + 0.2).solid;
          const tag = s0?.tag ?? 'terrain';
          tags.set(tag, (tags.get(tag) ?? 0) + 1);
          if (s0?.slideTop || onCapAt(ph, q.x, q.y, q.z, 0.35, 1.7) || /merlon|rail|parapet/.test(tag)) bad.push(`${g} from (${x}, ${z}): arrives on ${tag} at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
          if (q.x < b.min.x || q.x > b.max.x || q.z < b.min.z || q.z > b.max.z) bad.push(`${g}: outside its box at (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
        const cuts = w.events('hit', (p) => p.targetId === w.player.id && (p.damage as number) > 0).length;
        console.log(`[walks] ${g}, him at (${x}, ${spot.y.toFixed(1)}, ${z}): arrivals on ${[...tags].map(([t, n]) => `${t} ${n}`).join(', ')}; cuts ${cuts}; cues ${w.events('ambush').length}`);
        if (!cuts) bad.push(`${g}: never struck at (${x}, ${z})`);
      }
    }
    expect(bad).toEqual([]);
  });

  // ---- A PAGE RELOAD AT A SHRINE IS A REST, as a death's resume is (the walk test's find; a freeze item of the Lead's)
  const SHRINES = [['SANMON', 30, 797, 502], ['FORECOURT', 0, 913, 514]] as const;
  const at0 = (x: number, z: number, top: number): Vec3 => ({ x, y: ph.groundHeight(x, z, top + UP).y + 0.01, z });
  const reload = (spawns: EnemySpawn[], spot: Vec3) => {
    const w = setupReal(spawns, spot, L);
    Object.assign((w.player as B).health, { max: 999, hp: 999 });
    const hold = (q: Vec3) => () => (Object.assign((w.player as B).pos, q), Object.assign((w.player as B).vel, { x: 0, y: 0, z: 0 }));
    return { w, hold };
  };
  const allWhites = () => L.spawns.enemies.filter((e) => COURTS.includes(e.groupId)).map((e) => ({ ...e, ambush: { ...e.ambush!, ...(e.groupId === 514 ? {} : { unseen: true }) } }));

  it('A RELOAD at the shrine of each court, every red dead: no cue and no hit in 89 s of standing still; 4 m on, that court rises when he is in its trigger', T, () => {
    for (const [name, x, z, g] of SHRINES) {
      const spot = at0(x, z, name === 'FORECOURT' ? 79.5 : 69.5);
      const { w, hold } = reload(allWhites(), spot);
      w.run(89, undefined, hold(spot));
      console.log(`[reload] ${name} (${x}, ${spot.y.toFixed(1)}, ${z}): ${w.events('ambush').length} cues, ${w.events('hit').length} hits in 89 s`);
      expect([name, w.events('ambush').length, w.events('hit').length]).toEqual([name, 0, 0]);
      const on = g === 514 ? at0(0, 926, 79.5) : at0(x - 4.1, z, 69.5); // (the forecourt's circle is 14 m round the patio)
      hold(on)();
      w.run(0.1, undefined, hold(on));
      expect([name, w.events('ambush').map((e) => e.p.groupId)]).toEqual([name, [g]]);
    }
  });

  it('A RELOAD with the reds alive: the whites stay down as before, and after the reds fall they still wait for his 4 m', T, () => {
    for (const [name, x, z, g] of SHRINES) {
      if (g === 514) continue;
      const armers = L.spawns.enemies.find((e) => e.groupId === g)!.ambush!.armAfter!;
      const spot = at0(x, z, 69.5);
      const { w, hold } = reload([...allWhites(), ...L.spawns.enemies.filter((e) => armers.includes(e.groupId))], spot);
      w.run(5, undefined, hold(spot));
      expect([name, w.events('ambush').length]).toEqual([name, 0]);
      for (const r of w.enemies as B[]) if (armers.includes(r.groupId)) r.retire(w.ctx());
      w.run(3, undefined, hold(spot));
      expect([name, w.events('ambush').length]).toEqual([name, 0]);
      const on = at0(x - 4.1, z, 69.5);
      w.run(0.1, undefined, hold(on));
      w.run(0.1, undefined, hold(on));
      expect([name, w.events('ambush').map((e) => e.p.groupId)]).toEqual([name, [g]]);
    }
  });
});
