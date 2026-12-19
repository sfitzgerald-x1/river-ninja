// Level health of the river valley with the REAL mechanics: ninja squads, both shoguns, the player motor driving the
// declared main route, the ambush perches, and the fort gates. In-memory (no browser).
import { describe, expect, it, vi } from 'vitest';
import type { Actor, EnemySpawn, Fort, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, boxContainsXZ, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createShogun, type Shogun } from '../../mechanics/boss';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer, type Player } from '../../mechanics/player';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import * as shared from '../../mechanics/shared';
import { findAssassinationTarget } from '../../mechanics/shared/perception';
import { SHOGUN } from '../../mechanics/shared/tuning';
import { AMBUSH_PERCHES, buildRiverValley, MAIN_ROUTE, polyDist, type RoutePoint } from '../../world';
import { walksOutOfFort } from '../../world/testkit';
import { driveRoute } from './routeDriver';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

const level = buildRiverValley();

function world(opts: { enemies?: 'all' | 'shoguns' | 'none'; player?: boolean } = {}) {
  const lv = structuredClone(level);
  const sim = new Sim(lv);
  const kit = createCombatKit();
  let player: Player | null = null;
  if (opts.player) {
    player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw, combat: kit.combat });
    sim.add(player);
  }
  const mode = opts.enemies ?? 'none';
  if (mode !== 'none') spawnEnemies(lv, { ninja: mode === 'all' ? createNinja : undefined, shogun: createShogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  return { sim, player, level: lv };
}
const settle = (sim: Sim, n = 30) => {
  for (let k = 0; k < n; k++) sim.step(emptyInput(), FIXED_DT);
};
const loopOf = (s: EnemySpawn): [number, number][] => {
  const pts = (s.patrol ?? [s.pos]).map((p) => [p.x, p.z] as [number, number]);
  return pts.length > 2 ? [...pts, pts[0]] : pts.length === 1 ? [pts[0], [pts[0][0] + 0.01, pts[0][1]]] : pts;
};

/** 24 trunks spread over the valley, each standing alone on gentle ground (no other solid within 6 m). */
function sampleTrunks(sim: Sim): Solid[] {
  const phys = sim.physics;
  const ok = level.solids.filter((s) => {
    if (s.tag !== 'trunk') return false;
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    if (phys.querySolids(box3(cx - 6, -1e4, cz - 6, cx + 6, 1e4, cz + 6)).length > 1) return false;
    if (phys.waterAt(cx, cz)) return false;
    for (let a = 0; a < 8; a++) if (phys.terrain.slopeDeg(cx + Math.sin(a * 0.785) * 3.5, cz + Math.cos(a * 0.785) * 3.5) > 20) return false;
    return true;
  });
  // spread: sort into a 6 × 4 grid of x/z bins over the map and take one per bin (fill from the rest)
  const picked: Solid[] = [];
  const bins = new Map<string, Solid>();
  for (const s of ok) {
    const k = `${Math.floor(((s.box.min.x + 300) / 600) * 6)},${Math.floor(((s.box.min.z + 300) / 600) * 4)}`;
    if (!bins.has(k)) bins.set(k, s);
  }
  picked.push(...bins.values());
  for (const s of ok) if (picked.length < 24 && !picked.includes(s)) picked.push(s);
  return picked.slice(0, 24);
}

describe('level health with real actors', () => {
  /**
   * Stealth acceptance with the REAL player: one approach per squad that ends with an assassination opening on a
   * chosen guard (sneaking 'behind', or 'above' from a perch reached by jumping onto a wall / tower and climbing).
   */
  const STEALTH: { group: number; target: number; kind: 'behind' | 'above'; route: RoutePoint[]; note: string }[] = [
    { group: 1, target: 102, kind: 'behind', note: 'sneak south through the northern village grass', route: [{ x: -55, z: -172 }, { x: -55, z: -178.4 }] },
    { group: 2, target: 105, kind: 'behind', note: 'terrace guard from the west', route: [{ x: -58, z: -116 }, { x: -53.6, z: -116 }] },
    { group: 3, target: 108, kind: 'behind', note: 'from the bank grass at x 45', route: [{ x: 45, z: 10 }, { x: 41.6, z: 10 }] },
    { group: 4, target: 110, kind: 'above', note: 'jump onto the outer wall at (106, 84), climb, along the wall top', route: [{ x: 106, z: 84 }, { x: 106, z: 88.75, move: 'climb' }, { x: 117.5, z: 88.75 }, { x: 117.5, z: 88.4 }] },
    { group: 5, target: 119, kind: 'behind', note: 'behind the shrine guard from z 255', route: [{ x: -72, z: 255 }, { x: -72, z: 250.6 }] },
    { group: 6, target: 116, kind: 'behind', note: 'from the shelf-side grass', route: [{ x: -18, z: 196 }, { x: -13, z: 195.1 }] },
    { group: 7, target: 123, kind: 'above', note: 'jump onto the north-east tower\'s vine from (112, 282.5), climb, its walkway', route: [{ x: 112, z: 282.5 }, { x: 108.6, z: 282.5, move: 'climb' }, { x: 102.45, z: 280 }] },
    { group: 8, target: 126, kind: 'behind', note: 'sneak through the open keep gate from CP9', route: [{ x: 40, z: 253 }, { x: 52.4, z: 253 }] },
  ];
  for (const f of STEALTH)
    it(`stealth, squad ${f.group}: ${f.note} → an assassination opening on ${f.target} (${f.kind}), unnoticed`, () => {
      const lv = structuredClone(level);
      const sim = new Sim(lv);
      const kit = createCombatKit();
      const player = createPlayer({ spawn: lv.spawns.player, yaw: 0, combat: kit.combat });
      sim.add(player);
      const squad = lv.spawns.enemies.filter((e) => e.groupId === f.group);
      spawnEnemies({ ...lv, spawns: { ...lv.spawns, enemies: squad } }, { ninja: createNinja }, { shuriken: kit.shuriken }, (a) => sim.add(a));
      const start = f.route[0];
      player.teleport({ x: start.x, y: sim.physics.groundHeight(start.x, start.z).y + 0.02, z: start.z }, sim.context(emptyInput(), FIXED_DT));
      settle(sim, 10);
      const target = sim.actors.find((a) => a.id === f.target)!;
      const ok = () => {
        const t = findAssassinationTarget(sim.context(emptyInput(), FIXED_DT), player as Actor);
        return t && t.target.id === f.target && t.kind === f.kind;
      };
      // sneak on the walking legs (not on climbs); stop as soon as the opening appears
      const r = driveRoute(sim, player, f.route, { sneak: f.kind === 'behind' ? true : 99, arrive: 0.25, legTimeout: 20, onStep: () => (ok() ? 'OPENING' : null) });
      // a few still sneaking steps at the end (the sneak state is published at the end of a step)
      for (let k = 0; k < 20 && !ok(); k++) {
        const i = emptyInput();
        if (f.kind === 'behind') i.down.sneak = true;
        sim.step(i, FIXED_DT);
      }
      expect(r.failure === null || r.failure.endsWith('OPENING'), r.failure ?? '').toBe(true);
      expect(ok(), `opening on ${f.target}; player at (${player.motor.pos.x.toFixed(2)}, ${player.motor.pos.y.toFixed(2)}, ${player.motor.pos.z.toFixed(2)}), target at (${target.pos.x.toFixed(2)}, ${target.pos.y.toFixed(2)}, ${target.pos.z.toFixed(2)})`).toBe(true);
    }, 60000);

  /** One approach: start 3.2 m out, hold toward the trunk centre for 2.5 s (contact, then keep pushing). */
  const approach = (sim: Sim, player: ReturnType<typeof createPlayer>, t: Solid, dirDeg: number, move: number, sprint: boolean) => {
    const cx = (t.box.min.x + t.box.max.x) / 2;
    const cz = (t.box.min.z + t.box.max.z) / 2;
    const a = (dirDeg * Math.PI) / 180;
    const sx = cx + Math.sin(a) * 3.2;
    const sz = cz + Math.cos(a) * 3.2;
    const yaw = yawOf({ x: cx - sx, y: 0, z: cz - sz });
    player.teleport({ x: sx, y: sim.physics.groundHeight(sx, sz).y + 0.02, z: sz }, sim.context(emptyInput(), FIXED_DT), yaw);
    settle(sim, 5);
    let minGap = Infinity;
    let inside = false;
    let climbedFromGround = false;
    let touched = false;
    for (let k = 0; k < 150; k++) {
      const i = emptyInput();
      i.down.forward = true;
      if (sprint) {
        i.down.sprint = true;
        i.held.sprint = 1;
      }
      i.move = { x: 0, y: move };
      i.cameraYaw = yaw;
      sim.step(i, FIXED_DT);
      // no jump is ever pressed here: any climb is one started from the ground (directly or out of a wall run)
      if (player.motor.mode === 'climb') climbedFromGround = true;
      const b = player.bounds();
      // beside the stem only (a climb that tops the trunk and steps off its top is not a side contact)
      if (b.max.y <= t.box.min.y || b.min.y >= t.box.max.y - 0.1) continue;
      // RADIAL gap between the round trunk (cylinder inscribed in its box) and the body's box
      const gap = Math.hypot(Math.max(b.min.x - cx, 0, cx - b.max.x), Math.max(b.min.z - cz, 0, cz - b.max.z)) - (t.box.max.x - t.box.min.x) / 2;
      if (gap < -0.01) inside = true;
      if (gap <= 0.05) touched = true;
      minGap = Math.min(minGap, gap);
    }
    return { minGap, inside, touched, climbedFromGround };
  };

  for (const [name, move, sprint] of [
    ['walk (move 0.49)', 0.49, false],
    ['run (move 0.6)', 0.6, false],
    ['run (move 1.0)', 1, false],
    ['sprint', 1, true],
  ] as const)
    it(`tree contact, ${name}: the real player pushed into 24 round trunks from 16 directions touches the bark (radial gap ≤ 0.05 m), never inside it`, () => {
      const sim = new Sim(structuredClone(level));
      const player = createPlayer({ spawn: level.spawns.player, yaw: 0 });
      sim.add(player);
      settle(sim);
      const trunks = sampleTrunks(sim);
      expect(trunks.length).toBe(24);
      const bad: string[] = [];
      for (const t of trunks)
        for (let d = 0; d < 16; d++) {
          const r = approach(sim, player, t, d * 22.5, move, sprint);
          if (r.inside) bad.push(`trunk ${t.id} from ${d * 22.5}°: body inside the bark (min radial gap ${r.minGap.toFixed(3)} m)`);
          else if (!r.touched) bad.push(`trunk ${t.id} from ${d * 22.5}°: stopped ${r.minGap.toFixed(3)} m short of the bark`);
        }
      expect(bad).toEqual([]);
    }, 120000);

  // (the user's ruling, "trees are scenery you collide with at the base": a trunk is collision only — movement's NOTREE.
  //  These two pinned tree CLIMBING; they now pin its absence, on the same samples and the same 16 directions)
  it('round trunks: a run-and-jump onto every sample trunk from 16 directions (incl. the old corner diagonals) never attaches to a climb, a hang, a wall run or a cling, and never leaves him inside the bark', () => {
    const sim = new Sim(structuredClone(level));
    const player = createPlayer({ spawn: level.spawns.player, yaw: 0 });
    sim.add(player);
    settle(sim);
    const bad: string[] = [];
    let tries = 0;
    const ATTACHED = ['climb', 'ledgeHang', 'wallRun', 'wallSlide', 'mantle'];
    for (const t of sampleTrunks(sim)) {
      const cx = (t.box.min.x + t.box.max.x) / 2;
      const cz = (t.box.min.z + t.box.max.z) / 2;
      const r = (t.box.max.x - t.box.min.x) / 2;
      for (let d = 0; d < 16; d++) {
        tries++;
        const a = (d * 22.5 * Math.PI) / 180;
        const sx = cx + Math.sin(a) * 4;
        const sz = cz + Math.cos(a) * 4;
        const yaw = yawOf({ x: cx - sx, y: 0, z: cz - sz });
        player.teleport({ x: sx, y: sim.physics.groundHeight(sx, sz).y + 0.02, z: sz }, sim.context(emptyInput(), FIXED_DT), yaw);
        settle(sim, 5);
        let jumped = false;
        let attached: string | null = null;
        let inside = false;
        for (let k = 0; k < 90; k++) {
          const i = emptyInput();
          i.down.forward = true;
          i.move = { x: 0, y: 1 };
          i.cameraYaw = yaw;
          const p = player.motor.pos;
          if (!jumped && Math.hypot(p.x - cx, p.z - cz) - r <= 1.4) {
            i.pressed.jump = true;
            i.down.jump = true;
            jumped = true;
          }
          sim.step(i, FIXED_DT);
          if (!attached && ATTACHED.includes(player.motor.mode)) attached = player.motor.mode;
          if (!sim.physics.isFree(player.bounds())) inside = true;
        }
        const p = player.motor.pos;
        if (attached) bad.push(`trunk ${t.id} at (${cx.toFixed(2)}, ${cz.toFixed(2)}) r ${r.toFixed(2)} from ${d * 22.5}°: attached (${attached}), ended at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
        if (inside) bad.push(`trunk ${t.id} from ${d * 22.5}°: body inside the bark`);
      }
    }
    console.log(`round-trunk jump: ${tries - bad.length}/${tries} never attached, never inside`);
    expect(tries).toBe(24 * 16);
    expect(bad).toEqual([]);
  }, 120000);

  it('round trunks: no sample trunk top is a place he stands — dropped onto each top he is off within 0.5 s and never grounded on it', () => {
    const sim = new Sim(structuredClone(level));
    const player = createPlayer({ spawn: level.spawns.player, yaw: 0 });
    sim.add(player);
    settle(sim);
    const bad: string[] = [];
    for (const t of sampleTrunks(sim)) {
      const cx = (t.box.min.x + t.box.max.x) / 2;
      const cz = (t.box.min.z + t.box.max.z) / 2;
      const top = t.box.max.y;
      player.teleport({ x: cx, y: top + 0.02, z: cz }, sim.context(emptyInput(), FIXED_DT), 0);
      let grounded = 0;
      let off = -1;
      for (let k = 0; k < 60; k++) {
        sim.step(emptyInput(), FIXED_DT);
        const p = player.motor.pos;
        if (player.motor.grounded && Math.abs(p.y - top) < 0.05) grounded++;
        if (off < 0 && p.y < top - 0.3) off = k;
      }
      if (grounded) bad.push(`trunk ${t.id}: grounded on its ${top.toFixed(2)} m top for ${grounded} ticks`);
      if (off < 0 || off > 30) bad.push(`trunk ${t.id}: still on its ${top.toFixed(2)} m top after ${off < 0 ? '> 1 s' : `${(off / 60).toFixed(2)} s`}`);
    }
    expect(bad).toEqual([]);
  });

  it('air-only climbing: a grounded approach (walk, run, sprint) never starts a climb on a trunk', () => {
    const sim = new Sim(structuredClone(level));
    const player = createPlayer({ spawn: level.spawns.player, yaw: 0 });
    sim.add(player);
    settle(sim);
    const bad: string[] = [];
    for (const t of sampleTrunks(sim).filter((s) => s.climbable))
      for (const [move, sprint] of [
        [0.49, false],
        [1, false],
        [1, true],
      ] as const)
        for (let d = 0; d < 8; d += 2) if (approach(sim, player, t, d * 45, move, sprint).climbedFromGround) bad.push(`trunk ${t.id} from ${d * 45}° (move ${move}${sprint ? ', sprint' : ''})`);
    expect(bad).toEqual([]);
  }, 120000);

  it('every ninja patrols without straying > 3 m, touching hazards or solids, sharing ground with another ninja or getting stuck; every loop completes', () => {
    const { sim } = world({ enemies: 'all' });
    sim.player = null;
    const ninjas = sim.actors.filter((a) => a.kind === 'ninja');
    const spawns = new Map(level.spawns.enemies.map((s) => [s.id, s]));
    const phys = sim.physics;
    const track = new Map<number, { maxStray: number; hazard: number; inSolid: number; hist: Vec3[]; visits: number[]; lastPt: number }>();
    for (const n of ninjas) track.set(n.id, { maxStray: 0, hazard: 0, inSolid: 0, hist: [], visits: [], lastPt: -1 });
    // long enough for the longest loop (length / patrol speed + pauses), at least 20 s
    const loopTime = (s: EnemySpawn) => {
      const l = loopOf(s);
      let len = 0;
      for (let i = 0; i < l.length - 1; i++) len += Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]);
      if ((s.patrol?.length ?? 0) === 2) len *= 2;
      return len / 2.2 + (s.patrol?.length ?? 1) * 1.5 * 2 + 6;
    };
    const T = Math.min(150, Math.max(20, ...[...spawns.values()].filter((s) => s.kind === 'ninja').map(loopTime)));
    const steps = Math.round(T / FIXED_DT);
    const overlaps = new Set<string>();
    for (let k = 0; k < steps; k++) {
      sim.step(emptyInput(), FIXED_DT);
      for (const n of ninjas) {
        const s = spawns.get(n.id)!;
        const tr = track.get(n.id)!;
        tr.maxStray = Math.max(tr.maxStray, polyDist(loopOf(s), n.pos.x, n.pos.z));
        const b = n.bounds();
        if (phys.inZone(b, 'deepWater') || phys.inZone(b, 'killVolume')) tr.hazard++;
        if (phys.querySolids(box3(b.min.x + 0.05, b.min.y + 0.05, b.min.z + 0.05, b.max.x - 0.05, b.max.y - 0.05, b.max.z - 0.05)).length) tr.inSolid++;
        if (k % 30 === 0) tr.hist.push({ ...n.pos });
        // no two ninjas ever share ground (their footprints overlap)
        for (const o of ninjas)
          if (o.id > n.id) {
            const a = n.bounds();
            const c = o.bounds();
            if (a.min.x < c.max.x && c.min.x < a.max.x && a.min.z < c.max.z && c.min.z < a.max.z && a.min.y < c.max.y && c.min.y < a.max.y) overlaps.add(`${n.id}+${o.id}`);
          }
        if (s.patrol) {
          const pi = s.patrol.findIndex((p) => Math.hypot(p.x - n.pos.x, p.z - n.pos.z) < 1.2);
          if (pi >= 0 && pi !== tr.lastPt) {
            tr.visits.push(pi);
            tr.lastPt = pi;
          }
        }
      }
    }
    const problems: string[] = [];
    for (const n of ninjas) {
      const s = spawns.get(n.id)!;
      const tr = track.get(n.id)!;
      if (tr.maxStray > 3) problems.push(`ninja ${n.id}: strays ${tr.maxStray.toFixed(1)} m from its patrol`);
      if (tr.hazard) problems.push(`ninja ${n.id}: ${tr.hazard} steps in a hazard zone`);
      if (tr.inSolid) problems.push(`ninja ${n.id}: ${tr.inSolid} steps inside a solid`);
      if (s.patrol) {
        // stuck: an 8 s window (16 samples of 0.5 s) in which it walked < 0.5 m in total
        for (let i = 16; i < tr.hist.length; i++) {
          let walked = 0;
          for (let k = i - 15; k <= i; k++) walked += Math.hypot(tr.hist[k].x - tr.hist[k - 1].x, tr.hist[k].z - tr.hist[k - 1].z);
          const b = tr.hist[i];
          if (walked < 0.5) {
            problems.push(`ninja ${n.id}: stuck near (${b.x.toFixed(1)}, ${b.z.toFixed(1)}) for 8 s`);
            break;
          }
        }
        const need = s.patrol.length;
        const seen = new Set(tr.visits);
        const back = tr.visits.lastIndexOf(0) > tr.visits.findIndex((v) => v === need - 1) && tr.visits.includes(need - 1);
        if (seen.size < need || !back) problems.push(`ninja ${n.id}: patrol loop not completed in ${T.toFixed(0)} s (visits ${tr.visits.join(',')})`);
      }
    }
    for (const pair of overlaps) problems.push(`ninjas ${pair}: footprints overlap`);
    expect(problems).toEqual([]);
    expect(ninjas.length).toBeGreaterThanOrEqual(20);
  }, 120000);

  it('both shoguns: courtyard = fortInterior, flat and clear round his post; thrusts along each axis stay inside', () => {
    const { sim } = world({ enemies: 'shoguns' });
    sim.player = null;
    const shoguns = sim.actors.filter((a) => a.kind === 'shogun') as Shogun[];
    expect(shoguns.length).toBe(2);
    const reach = SHOGUN.thrust.dashSpeed * SHOGUN.thrust.dashTime + SHOGUN.thrust.reach;
    const notes: string[] = [];
    for (const sh of shoguns) {
      const f = level.forts.find((ff) => ff.bossSpawnId === sh.id)!;
      expect(sh.courtyard).toEqual(f.courtyard);
      const zone = level.zones.find((z) => z.kind === 'fortInterior' && boxContainsXZ(z.box, sh.pos.x, sh.pos.z))!;
      expect(zone.box).toEqual(f.courtyard);
      // walking area: 12 m round the post free of solids at body height, except at most two pillars
      const p = sh.pos;
      const area = box3(p.x - 12, p.y + 0.05, p.z - 12, p.x + 12, p.y + 2.9, p.z + 12);
      const inArea = sim.physics.querySolids(area);
      expect(inArea.filter((s) => s.tag !== 'pillar').map((s) => `${s.id} ${s.tag}`)).toEqual([]);
      expect(inArea.length).toBeLessThanOrEqual(2);
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const end = { x: p.x + dx * reach, z: p.z + dz * reach };
        const c = f.courtyard;
        expect(end.x - 0.85 >= c.min.x && end.x + 0.85 <= c.max.x && end.z - 0.85 >= c.min.z && end.z + 0.85 <= c.max.z, `fort ${f.id} thrust ${dx},${dz}`).toBe(true);
        const hit = sim.physics.raycast({ x: p.x, y: p.y + 1, z: p.z }, { x: end.x, y: p.y + 1, z: end.z });
        if (hit?.solid) notes.push(`fort ${f.id}: thrust ${dx},${dz} meets ${hit.solid.tag} ${hit.solid.id} after ${(hit.t * reach).toFixed(1)} m`);
      }
      const start = { ...sh.pos };
      settle(sim, 600);
      expect(Math.hypot(sh.pos.x - start.x, sh.pos.z - start.z), `shogun ${sh.id} stays at his post`).toBeLessThan(0.5);
    }
    console.log(`thrust lanes blocked by a perch pillar (a stun feature): ${notes.length ? notes.join('; ') : 'none'}`);
    expect(notes.length).toBeLessThanOrEqual(2);
  });

  for (const [row, x] of [
    ['west', -70],
    ['east', -38.5],
  ] as const)
    it(`rooftop run, ${row} row: the real player grabs an eave from the ground, leaps the roofs, grabs the storehouse from the breezeway, drops and leaps on`, () => {
      const { sim, player } = world({ player: true });
      const route: RoutePoint[] = [
        { x, z: -251 },
        { x, z: -244, move: 'jumpUp', note: 'flush gable end 3.5 m above the ground (ledge grab)' },
        { x, z: -233, move: 'gap', gap: 'run', note: 'leap to the next roof' },
        { x, z: -226, note: 'along the breezeway roof' },
        { x, z: -221, move: 'jumpUp', note: 'storehouse eave 3 m above the breezeway' },
        { x, z: -210, move: 'gap', gap: 'run', note: 'drop 3 m and leap to the next roof' },
        { x, z: -199, move: 'gap', gap: 'run', note: 'leap to the last roof' },
      ];
      player!.teleport({ x, y: sim.physics.groundHeight(x, -251).y + 0.02, z: -251 }, sim.context(emptyInput(), FIXED_DT), 0);
      settle(sim, 10);
      const tops: number[] = [];
      const r = driveRoute(sim, player!, route, { arrive: 0.8, onStep: (_s, p, leg) => void (tops[leg] = p.motor.pos.y) });
      expect(r.failure).toBeNull();
      expect(r.damage).toBe(0);
      expect(player!.motor.pos.y, 'ends on the last roof').toBeGreaterThan(4.4);
      expect(Math.max(...tops.filter(Number.isFinite))).toBeGreaterThan(7.4); // was on the storehouse roof
    }, 60000);

  it('the real player drives the whole main route (no enemies): every leg, every checkpoint, no damage', () => {
    const { sim, player } = world({ player: true });
    settle(sim);
    const r = driveRoute(sim, player!, MAIN_ROUTE);
    console.log(`main route, no enemies: ${r.legs}/${MAIN_ROUTE.length - 1} legs in ${(r.steps * FIXED_DT).toFixed(0)} s sim, checkpoints ${r.checkpoints.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.length);
    expect(r.damage).toBe(0);
  }, 60000);

  it('… and with every enemy present while the player is ghosted', () => {
    const { sim, player } = world({ player: true, enemies: 'all' });
    sim.player = null;
    settle(sim);
    const r = driveRoute(sim, player!, MAIN_ROUTE);
    console.log(`main route, enemies present (ghost): ${r.legs}/${MAIN_ROUTE.length - 1} legs, checkpoints ${r.checkpoints.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.length);
  }, 60000);

  for (const fortId of [1, 2])
    it(`ambush perch, fort ${fortId}: from outside the walls to the beam end unseen, above the shogun (ambush perch)`, () => {
      const { sim, player, level: lv } = world({ player: true, enemies: 'shoguns' });
      const f = lv.forts.find((ff) => ff.id === fortId)!;
      const sh = sim.actors.find((a) => a.id === f.bossSpawnId) as Shogun;
      const perch = AMBUSH_PERCHES[fortId];
      const route = ambushRoute(f, sh, perch);
      player!.teleport({ x: route[0].x, y: sim.physics.groundHeight(route[0].x, route[0].z).y + 0.02, z: route[0].z }, sim.context(emptyInput(), FIXED_DT));
      settle(sim, 10);
      const r = driveRoute(sim, player!, route, { sneak: 3, arrive: 0.2, onStep: () => (sh.engaged ? 'the shogun engaged' : null) });
      expect(r.failure).toBeNull();
      const p = player!.motor.pos;
      expect(Math.hypot(p.x - perch.x, p.z - perch.z)).toBeLessThan(0.3);
      const target = findAssassinationTarget(sim.context(emptyInput(), FIXED_DT), player as Actor);
      if (typeof (shared as { isMajorEnemy?: unknown }).isMajorEnemy === 'function') {
        // majors (bosses, heavies) cannot be assassinated: the perch is a drop-attack / ambush perch — a fall of ≥ 2.5 m
        // (the drop attack's threshold) onto the floor at his feet, the player's feet ≥ 2 m over his head (2.15 m: the
        // beam is at the gallery roof, 5.05 m), with a clear line down to him
        expect(target?.target.id === sh.id ? target : null).toBeNull();
        const head = sh.pos.y + BODY_SIZE.shogun.height;
        expect(p.y - sh.pos.y, 'fall onto his floor').toBeGreaterThanOrEqual(2.5);
        expect(p.y - head, 'height over the shogun').toBeGreaterThanOrEqual(2);
        expect(sim.physics.lineOfSight({ x: p.x, y: p.y + 1.2, z: p.z }, { x: sh.pos.x, y: head - 0.3, z: sh.pos.z }), 'a clear line down (chest to head)').toBe(true);
      } else {
        expect(target?.target.id).toBe(sh.id);
        expect(target?.kind).toBe('above');
      }
    }, 60000);

  it('fort gates: closed, they seal the courtyard (walls are the only way out); open, the route passes through', () => {
    for (const f of level.forts) {
      expect(f.gate, `fort ${f.id} gate`).toBeTruthy();
      const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId)!;
      expect(walksOutOfFort(level, f, boss.pos, true), `fort ${f.id} closed`).toBe(false);
      expect(walksOutOfFort(level, f, boss.pos, false), `fort ${f.id} open`).toBe(true);
      console.log(`fort ${f.id} (${f.name}) gate box: ${JSON.stringify(f.gate)}`);
    }
  });
});

/** From outside the wall behind the shogun: climb the wall, walk the beam to its end. */
function ambushRoute(f: Fort, sh: Actor, perch: Vec3): RoutePoint[] {
  const dx = perch.x - sh.pos.x;
  const dz = perch.z - sh.pos.z;
  const b = f.bounds;
  if (Math.abs(dz) > Math.abs(dx)) {
    // beam along z (behind = +z or −z)
    const out = dz > 0 ? b.max.z : b.min.z;
    const wallMid = dz > 0 ? f.courtyard.max.z + 0.75 : f.courtyard.min.z - 0.75;
    const roof = wallMid - Math.sign(dz) * 3; // down onto the gallery roof, then sneak along the beam
    return [
      { x: perch.x, z: out + 4 * Math.sign(dz) },
      { x: perch.x, z: wallMid, move: 'climb' },
      { x: perch.x, z: roof },
      { x: perch.x, z: perch.z },
    ];
  }
  const out = dx > 0 ? b.max.x : b.min.x;
  const wallMid = dx > 0 ? f.courtyard.max.x + 0.75 : f.courtyard.min.x - 0.75;
  const roof = wallMid - Math.sign(dx) * 3;
  return [
    { x: out + 4 * Math.sign(dx), z: perch.z },
    { x: wallMid, z: perch.z, move: 'climb' },
    { x: roof, z: perch.z },
    { x: perch.x, z: perch.z },
  ];
}
