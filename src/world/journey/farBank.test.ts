// THE FAR BANK (farBank.ts): it only adds; its trees leave a body room; its growth keeps off the road, the trail, the clearings and
// the shrines; and THE REAL PLAYER, sprinting, is slower by every way round than by the road (the user: "punish players from just
// crossing the river to avoid fights"). The ways are the ones measured open before it was built.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { denseDepth } from '../../mechanics/shared/growth';
import { CLOSURE_OPTS, reachClosure } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { AUTUMN_PATCHES_ON } from './autumnPatches';
import { FAR_BANK, FAR_BANK_DENSE, FAR_BANK_ON, farBankTrail } from './farBank';
import { GATES_FORK_ON } from './gatesFork';
import { AUTUMN_PATH_MAPLES_ON } from './autumnPathMaples';
import { KEEPERS_GATE_ON } from './gatesForkGate';
import { GATE_TOPS_ON } from './gateTops';
import { GATE_TOWER_ON } from './gateTower';
import { expectCaught, lateOwn, within, without, type LateOwn } from './latePieces.testkit';
import { longForm } from './mode';
import { PRE_RONIN_CAMP_ON } from './preRoninCamp';
import { quickMap, quickWay, wayText } from './quickWay.testkit';
import { WAYSTATION_VILLAGE_ON } from './waystationVillageOn';

type XZ = readonly [number, number];
const T = 1_800_000;
const ROAD: XZ[] = [[22, 286], [26, 297], [27, 304], [27, 318], [28, 328], [31, 336], [35, 344], [40, 352], [46, 364], [49, 372], [54, 382], [58, 392], [60, 400], [36, 401], [14, 402], [7, 404.5], [5, 408], [8, 411.5], [14, 413], [36, 414], [60, 415], [67, 417.5], [69, 421], [66, 424.5], [60, 426]];
/** each way round, where on the road it comes out, and that point's index in ROAD */
const WAYS: { name: string; pts: XZ[]; out: number }[] = [
  { name: 'the far bank', out: 24, pts: [[22, 286], [28, 288], [32, 290], [38, 294], [42, 294], [48, 294], [52, 294], [58, 294], [62, 294], [68, 294], [72, 298], [74, 302], [76, 308], [76, 312], [78, 318], [78, 322], [78, 328], [78, 332], [78, 338], [78, 342], [78, 348], [78, 352], [78, 358], [78, 362], [78, 368], [80, 372], [82, 378], [98, 390], [108, 398], [110, 404], [108, 412], [98, 416], [88, 418], [78, 419], [70, 421], [66, 424], [60, 426]] },
  { name: 'the river bed', out: 12, pts: [[22, 286], [28, 288], [32, 290], [38, 294], [42, 294], [48, 294], [52, 294], [58, 296], [62, 302], [64, 306], [66, 312], [66, 316], [68, 322], [68, 326], [68, 332], [68, 336], [68, 342], [68, 346], [68, 352], [68, 356], [68, 362], [68, 366], [68, 372], [72, 376], [72, 382], [74, 386], [72, 391], [66, 394], [60, 400]] },
  { name: 'the near shore', out: 12, pts: [[22, 286], [46, 294], [55, 300], [60, 312], [62, 326], [62, 340], [61, 352], [63, 364], [66, 376], [70, 388], [64, 396], [60, 400]] },
  { name: 'the hillside behind the gates', out: 14, pts: [[22, 286], [18, 292], [12, 296], [10, 302], [8, 306], [8, 312], [6, 316], [6, 322], [8, 326], [8, 332], [10, 336], [10, 342], [14, 346], [14, 352], [14, 356], [14, 362], [14, 366], [14, 372], [14, 376], [14, 382], [14, 386], [16, 392], [16, 396], [18, 402], [22, 406]] },
  { name: "the gates' own wood, river side", out: 6, pts: [[22, 286], [26, 288], [30, 290], [34, 294], [38, 298], [42, 302], [44, 306], [44, 310], [44, 314], [44, 318], [44, 322], [44, 326], [44, 330], [44, 334], [40, 338], [38, 342], [36, 346], [36, 346]] },
];
const seg = (x: number, z: number, p: readonly XZ[]) => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const ex = p[i][0] - p[i - 1][0];
    const ez = p[i][1] - p[i - 1][1];
    const t = Math.max(0, Math.min(1, ((x - p[i - 1][0]) * ex + (z - p[i - 1][1]) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(p[i - 1][0] + ex * t - x, p[i - 1][1] + ez * t - z));
  }
  return d;
};
/** the real player holds forward and sprint along `pts`, no enemies: seconds, and why he did not arrive (null: he did). He does not
 *  come back to life, and being put back (water, a hazard, unstuck) ends the run: neither may pass as a slow way round */
function sprint(L: Level, pts: readonly XZ[]): { t: number; failed: string | null } {
  const sim = new Sim(L);
  const [x, z] = pts[0];
  const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: Math.atan2(pts[1][0] - x, pts[1][1] - z), autoRespawn: false });
  sim.add(p);
  let failed: string | null = null;
  const at = () => `at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), before point ${i} of ${pts.length - 1}`;
  sim.events.on('playerDied', () => { failed ??= `died ${at()}`; });
  sim.events.on('playerReturned', (e) => { failed ??= `put back (${e.reason}) ${at()}`; });
  let i = 1;
  let leg = 0;
  let n = 0;
  for (; i < pts.length && !failed; n++) {
    if (n >= 60 * 180) { failed = `not there after 180 s ${at()}`; break; }
    const dx = pts[i][0] - p.pos.x;
    const dz = pts[i][1] - p.pos.z;
    if (Math.hypot(dx, dz) < 1.8) { i++; leg = 0; continue; }
    if (++leg > 60 * 12) { failed = `stuck 12 s ${at()}`; break; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = n * FIXED_DT;
    // (held up by a trunk or a rock: a hop, then a step to the side)
    if (leg % 90 === 60) inp.pressed.jump = inp.down.jump = true;
    if (leg % 180 > 120) inp.move = { x: leg % 360 > 180 ? 0.8 : -0.8, y: 0.6 };
    sim.step(inp, FIXED_DT);
  }
  return { t: n * FIXED_DT, failed };
}

const farBankOwn = (on: Level) => lateOwn(on, (s) => s.checks.farBank !== undefined, 'far-bank');
/** the journey without the far bank, and with it; both without the fork that is built on it (gatesFork.ts: it opens paths through this
 *  wood and takes three gates out of the tunnel; gatesFork.test.ts holds what it changes), the run on the gate tops (gateTops.test.ts),
 *  the two patches of wood, the waystation village, the keepers' gate, the guard tower and the camp before the ronin */
function both(seed: number): [Level, Level] {
  PRE_RONIN_CAMP_ON.on = GATE_TOWER_ON.on = KEEPERS_GATE_ON.on = WAYSTATION_VILLAGE_ON.on = AUTUMN_PATH_MAPLES_ON.on = AUTUMN_PATCHES_ON.on = GATE_TOPS_ON.on = GATES_FORK_ON.on = FAR_BANK_ON.on = false;
  try {
    const off = buildJourney(seed);
    FAR_BANK_ON.on = true;
    return [off, buildJourney(seed)];
  } finally {
    PRE_RONIN_CAMP_ON.on = GATE_TOWER_ON.on = KEEPERS_GATE_ON.on = WAYSTATION_VILLAGE_ON.on = AUTUMN_PATH_MAPLES_ON.on = AUTUMN_PATCHES_ON.on = GATE_TOPS_ON.on = GATES_FORK_ON.on = FAR_BANK_ON.on = true;
  }
}

for (const seed of longForm() ? [1, 2, 3] : [1])
  describe(`the far bank, seed ${seed}`, () => {
    let off: Level;
    /** the far bank alone, for the comparisons */
    let alone: Level;
    /** the level as it ships */
    let on: Level;
    let sim: Sim;
    let own: LateOwn;
    beforeAll(() => {
      [off, alone] = both(seed);
      on = buildJourney(seed);
      own = farBankOwn(alone);
      sim = new Sim(on);
    }, T);
    // (its own pieces by the ids it was given: the next wood is built after it — latePieces.testkit.ts)
    const added = <K extends 'solids' | 'zones' | 'decor'>(k: K) => (on[k] as { id: number }[]).filter((q) => within(q, own[k])) as Level[K];
    const depth = (x: number, z: number) => denseDepth(sim, { x, y: sim.physics.groundHeight(x, z).y, z });

    it('only adds: every solid, zone, decor item and enemy without it stays, in its place', () => {
      expect(without(alone.solids, own.solids)).toEqual(off.solids);
      expect(without(alone.zones, own.zones)).toEqual(off.zones);
      expect(without(alone.decor, own.decor)).toEqual(off.decor);
      const reds = new Set(own.structure.squads.flatMap((q) => q.members.map((m) => (m as { id?: number }).id)));
      expect(alone.spawns.enemies.filter((e) => !reds.has(e.id))).toEqual(off.spawns.enemies);
      expect(alone.terrain).toEqual(off.terrain);
    });

    it('stands as planted: one of its trunks deleted, moved or made lower is caught', () => expectCaught(alone, own));

    it('a body passes between any two trunks (≥ 1.6 m), and none can be climbed or stood on', () => {
      const trunks = added('solids');
      expect(trunks.length).toBeGreaterThan(300);
      const c = trunks.map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, r: (s.box.max.x - s.box.min.x) / 2 }));
      const tight = c.filter((a, i) => c.some((b, j) => j > i && Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r < 1.6));
      expect(tight).toEqual([]);
      expect(trunks.filter((s) => s.climbable !== false || s.slideTop !== true || s.tag !== 'trunk')).toEqual([]);
      const old = trunks.filter((s) => off.solids.some((o) => Math.max(o.box.min.x - s.box.max.x, s.box.min.x - o.box.max.x, o.box.min.z - s.box.max.z, s.box.min.z - o.box.max.z) < 1.6 - 1e-6));
      expect(old.map((s) => s.id), 'a trunk within 1.6 m of an older solid').toEqual([]);
    });

    it("nothing of it stands or reaches below the bank: the foot of its south cliff is the Empress's side", () => {
      expect(added('solids').filter((s) => sim.physics.terrainHeight((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) < FAR_BANK.floor).map((s) => s.id)).toEqual([]);
      expect(added('zones').filter((z) => z.box.min.y < FAR_BANK.floor).map((z) => z.id)).toEqual([]);
      // (its own growth only: at the cliff's foot stands the Empress's summer wood. A box on top of the bank may lie over the foot in plan: it
      //  must end over the head of a body standing there)
      for (let x = 60; x <= 76; x++) for (let z = 262; z <= 270; z++) if (sim.physics.terrainHeight(x, z) < 35) expect(added('zones').filter(({ box: b }) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.min.y < sim.physics.terrainHeight(x, z) + 2).map((q) => q.id), `(${x}, ${z})`).toEqual([]);
    });

    it('the growth: at most 150 boxes; none within 11 m of the gates\' road, on the trail, in the clearings or within 3 m of a shrine', () => {
      expect(FAR_BANK_DENSE.length).toBeLessThanOrEqual(150);
      expect(added('zones').every((z) => z.kind === 'thicket' && z.dense === true)).toBe(true);
      const bad: string[] = [];
      for (let i = 1; i < ROAD.length; i++)
        for (let u = 0; u < 1; u += 0.05) {
          const [x, z] = [ROAD[i - 1][0] + (ROAD[i][0] - ROAD[i - 1][0]) * u, ROAD[i - 1][1] + (ROAD[i][1] - ROAD[i - 1][1]) * u];
          if (depth(x, z) > 0) bad.push(`road (${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
      const gates = ROAD.slice(0, 8);
      for (const z of added('zones')) for (let x = z.box.min.x; x <= z.box.max.x; x++) for (let q = z.box.min.z; q <= z.box.max.z; q++) if (seg(x, q, gates) < 11) bad.push(`box ${z.id} ${seg(x, q, gates).toFixed(1)} m from the gates' road`);
      for (const line of farBankTrail()) for (const [x, z] of line) if (depth(x, z) > 0) bad.push(`trail (${x.toFixed(1)}, ${z.toFixed(1)}) ${depth(x, z).toFixed(2)}`);
      for (let x = FAR_BANK.duel.x0 + 1; x < FAR_BANK.duel.x1; x++) for (let z = FAR_BANK.duel.z0 + 1; z < FAR_BANK.duel.z1; z++) if (depth(x, z) > 0) bad.push(`duel ground (${x}, ${z})`);
      for (const c of on.checkpoints.filter((q) => q.shrine)) for (let a = 0; a < 16; a++) if (depth(c.pos.x + 3 * Math.cos((a * Math.PI) / 8), c.pos.z + 3 * Math.sin((a * Math.PI) / 8)) > 0) bad.push(`shrine ${c.name}`);
      expect([...new Set(bad)]).toEqual([]);
    });

    it('the growth (the Mechanics Lead): every top at least 8 m over the ground under it, and no seam to run along', () => {
      const low: string[] = [];
      for (const z of added('zones')) for (let x = z.box.min.x; x <= z.box.max.x; x++) for (let q = z.box.min.z; q <= z.box.max.z; q++) if (z.box.max.y - sim.physics.terrainHeight(x, q) < 8 - 0.01) low.push(`box ${z.id} at (${x}, ${q})`);
      expect(low).toEqual([]);
      // (a seam: under 2 m deep though every clear place is more than 4 m off; the limits are whole from 2.5 m)
      const at = new Map<string, number>();
      for (let x = -50; x <= 132; x++) for (let z = 255; z <= 435; z++) at.set(`${x},${z}`, depth(x + 0.5, z + 0.5));
      let slow = 0;
      let full = 0;
      const seams: string[] = [];
      for (const [k, d] of at) {
        if (d <= 0) continue;
        slow++;
        if (d >= 2.5) { full++; continue; }
        if (d >= 2) continue;
        const [x, z] = k.split(',').map(Number);
        let edge = false;
        for (let i = -4; i <= 4 && !edge; i++) for (let j = -4; j <= 4 && !edge; j++) edge = Math.hypot(i, j) <= 4 && !((at.get(`${x + i},${z + j}`) ?? 0) > 0);
        if (!edge) seams.push(`(${x}, ${z}) ${d.toFixed(2)}`);
      }
      console.log(`FAR BANK slow ground, seed ${seed}: ${slow} m2, ${((100 * full) / slow).toFixed(0)} % at full effect; seams ${seams.length}`);
      expect(seams).toEqual([]);
    }, T);

    it('no gap: the QUICKEST way round on the map, wherever it runs, is slower than the road; a slit cut through the growth is caught', () => {
      const area = { x0: -50, z0: 255, x1: 131, z1: 436 };
      const start = ROAD[0];
      /** where the ways round come back to the road, and that point's index in ROAD */
      const outs: [string, XZ, number][] = [['the bridge', [36, 346], 6], ['the crossing', [60, 400], 12], ['past the crossing', [14, 402], 14]];
      // (beside the road is the road: 12 m of it along the gates, where the slow ground starts, 4 m after the bridge; free at both ends)
      const gates = ROAD.slice(0, 8);
      // (and the waystation's yard, its guards' own ground: a way through it is a way through their fight)
      const yard = (x: number, z: number) => x > 36 && x < 62 && z > 352 && z < 398;
      const onRoad = (to: XZ) => (x: number, z: number) => (seg(x, z, gates) < 12 || seg(x, z, ROAD) < 4 || yard(x, z)) && Math.hypot(x - start[0], z - start[1]) > 13 && Math.hypot(x - to[0], z - to[1]) > 13;
      const map = quickMap(sim, area);
      const rows: string[] = [];
      const bad: string[] = [];
      const road = new Map<string, number>();
      for (const [name, to] of outs) {
        const by = quickWay(map, start, to, { blocked: (x, z) => seg(x, z, ROAD) > 4 });
        const way = quickWay(map, start, to, { blocked: onRoad(to) });
        expect(by, `the road to ${name}, on the map`).not.toBeNull();
        road.set(name, by!.secs);
        rows.push(`${name}: the road ${by!.secs.toFixed(1)} s; round it ${wayText(way)}`);
        if (way && way.secs <= by!.secs) bad.push(rows[rows.length - 1]);
      }
      // the far side of the river, its trail open: the trail, a slit, or bends cut through the growth, whichever is quickest
      const top = ROAD[WAYS[0].out];
      const nearSide = (x: number, z: number) => x < 66 && z > 298 && z < 408;
      const byRoad = quickWay(map, start, top, { blocked: (x, z) => seg(x, z, ROAD) > 4 })!;
      const far = quickWay(map, start, top, { blocked: nearSide });
      rows.push(`the far side, to the top: the road ${byRoad.secs.toFixed(1)} s; round it ${wayText(far)}`);
      if (far && far.secs <= byRoad.secs) bad.push(rows[rows.length - 1]);
      console.log(`FAR BANK quickest ways on the map, seed ${seed}:\n  ${rows.join('\n  ')}`);
      expect(bad).toEqual([]);
      // the check itself: a slit half a metre wide, up the hillside or up the far bank and across the trail, makes a quicker way
      const cut = (inSlit: (x: number, z: number) => boolean) => quickMap(sim, area, { depth: (x, z) => (inSlit(x, z) ? 0 : depth(x, z)) });
      const hill = quickWay(cut((x, z) => Math.abs(x - 6.07) < 0.25 && z > 286 && z < 400), start, [14, 402], { blocked: onRoad([14, 402]) });
      expect(hill!.secs, `a slit up the hillside: ${wayText(hill)}`).toBeLessThan(road.get('past the crossing')!);
      const whole = quickWay(map, [70, 290], [92, 418])!;
      // (east of the old rocks at x 88-92, z 392-403, which would stop it)
      const slit = quickWay(cut((x, z) => Math.abs(x - (74.07 + (z - 290) * 0.2)) < 0.25), [70, 290], [92, 418])!;
      expect(slit.secs, `a slit up the far bank: ${wayText(slit)}; without it ${wayText(whole)}`).toBeLessThan(whole.secs - 0.5);
    }, T);

    it("no slow ground on a porch or before a door at the waystation (Sol's review of #513: it reached cottage B's porch)", () => {
      const at = (b: Level['solids'][number]['box']) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
      const here = (b: Level['solids'][number]['box']) => at(b).x > 25 && at(b).x < 66 && at(b).z > 340 && at(b).z < 400;
      const houses = on.solids.filter((s) => /^(teahouse|storehouse|farm-thatch|farm-tile)$/.test(s.tag ?? '') && here(s.box));
      expect(houses.length).toBe(7);
      const bad: string[] = [];
      for (const h of houses) {
        const c = at(h.box);
        // (but the village's west shed, at (28, 384.5): it stands in the growth behind the houses, whose boxes are as they were)
        if (Math.hypot(c.x - 28, c.z - 384.5) < 0.1) continue;
        // (the door's side: the porch's, or the way the front marker of a house without one looks)
        const porch = on.solids.find((s) => s.tag === 'porch' && s.group === h.group);
        const front = on.decor.find((d) => d.tag === 'village-front' && Math.hypot(d.pos.x - c.x, d.pos.z - c.z) < 1);
        expect(porch ?? front, `${h.tag}: its door`).toBeDefined();
        const to = porch ? { x: at(porch.box).x - c.x, z: at(porch.box).z - c.z } : { x: Math.sin(front!.yaw ?? 0), z: Math.cos(front!.yaw ?? 0) };
        const alongX = Math.abs(to.x) > Math.abs(to.z);
        const sign = Math.sign(alongX ? to.x : to.z);
        const wall = alongX ? (sign > 0 ? h.box.max.x : h.box.min.x) : sign > 0 ? h.box.max.z : h.box.min.z;
        const [lo, hi] = alongX ? [h.box.min.z, h.box.max.z] : [h.box.min.x, h.box.max.x];
        // (its whole front, from the wall to 3 m before it)
        let worst = 0;
        for (let out = 0.05; out <= 3; out += 0.1) for (let q = lo; q <= hi; q += 0.1) worst = Math.max(worst, alongX ? depth(wall + sign * out, q) : depth(q, wall + sign * out));
        if (worst > 0) bad.push(`${h.tag} (${c.x.toFixed(1)}, ${c.z.toFixed(1)}): ${worst.toFixed(2)} m of growth before its door`);
      }
      expect(bad).toEqual([]);
    });

    it('nobody is held at the old rocks in the far bank (x 88-92, z 392-403): pressed into them, he can always move off', () => {
      const held: string[] = [];
      for (const side of [-1, 1])
        for (let z = 393; z <= 402; z += 1.5) {
          const rock = 91.4 - (z - 392.7) * 0.27;
          const from = { x: rock + side * 1.9, z };
          let off8 = 0;
          for (let k = 0; k < 8; k++) {
            const s8 = new Sim(on);
            const p = createPlayer({ spawn: { x: from.x, y: s8.physics.groundHeight(from.x, from.z).y, z: from.z }, yaw: (-side * Math.PI) / 2, autoRespawn: false });
            s8.add(p);
            const go = (yaw: number, n: number) => { for (let i = 0; i < n; i++) { const inp = emptyInput(); inp.cameraYaw = yaw; inp.move = { x: 0, y: 1 }; inp.down.forward = true; s8.step(inp, FIXED_DT); } };
            go((-side * Math.PI) / 2, 120);
            const at = { ...p.pos };
            go((k * Math.PI) / 4, 60);
            if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 2) off8++;
          }
          // (two at the tightest, the far side at z 402; three or more everywhere else. Two is enough: the rule is that nobody is held)
          if (off8 < 2) held.push(`${side < 0 ? 'river' : 'far'} side, z ${z}: only ${off8} of 8 directions`);
        }
      expect(held).toEqual([]);
    }, T);

    it('THE REAL PLAYER: sprinting, the growth slows every way round (≥ 2 s) and each is slower than the road to the same place; the trail is not slowed', () => {
      const rows: string[] = [];
      const bad: string[] = [];
      const failed: string[] = [];
      for (const w of WAYS) {
        const road = sprint(on, ROAD.slice(0, w.out + 1));
        const was = sprint(off, w.pts);
        const now = sprint(on, w.pts);
        rows.push(`${w.name}: ${was.t.toFixed(1)} → ${now.t.toFixed(1)} s; the road ${road.t.toFixed(1)} s`);
        // (he arrives, alive and never put back, by the road, by the way as it was and as it is: only then do the times mean anything)
        for (const [k, r] of [['the road beside it', road], ['before the growth', was], ['now', now]] as const) if (r.failed) failed.push(`${w.name}, ${k}: ${r.failed}`);
        // (slower than the road, and truly slowed: the gates' own wood was the slower way before anything was built)
        if (now.t <= road.t || now.t < was.t + 2) bad.push(w.name);
      }
      const trail = sprint(on, farBankTrail()[0].filter((_, i) => i % 3 === 0));
      rows.push(`the trail: ${trail.t.toFixed(1)} s`);
      if (trail.failed) failed.push(`the trail: ${trail.failed}`);
      console.log(`FAR BANK ways round, seed ${seed}:\n  ${rows.join('\n  ')}`);
      expect(failed, 'a run that did not arrive').toEqual([]);
      expect(bad, 'not slower than the road, or not slowed').toEqual([]);
      expect(trail.t).toBeLessThan(30);
    }, T);
  });

describe('the reach round forts 1–3 only shrinks, each lost cell at a new trunk (the reach model, Phase off)', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, () => {
      const [off, on] = both(seed);
      const cells = (L: Level, id: number) => {
        const f = L.forts.find((q) => q.id === id)!;
        const dom = { x0: f.bounds.min.x - 60, z0: f.bounds.min.z - 60, x1: f.bounds.max.x + 60, z1: f.bounds.max.z + 60 };
        const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1).map((p) => ({ x: p.x, y: p.y, z: p.z }));
        const cl = reachClosure(L, dom, starts, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
        // (what he stands on is known by its box, not by its number: whatever is built after the far bank, as the sakura maze by fort 1, gets another number with it)
        const under = (s: { box: Level['solids'][number]['box'] } | null | undefined) => (s ? [s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z].map((v) => v.toFixed(3)).join(' ') : 'ground');
        return new Set(cl.nodes.filter((_, i) => cl.reached[i]).map((n) => `${Math.floor(n.x)},${Math.floor(n.z)},${n.y.toFixed(2)},${under(n.solid)}`));
      };
      const ids = farBankOwn(on).solids;
      const trunks = on.solids.filter((q) => within(q, ids));
      const was = { ...CLOSURE_OPTS };
      CLOSURE_OPTS.phase = 'never';
      try {
        for (const crouch of [false, true])
          for (const id of [1, 2, 3]) {
            CLOSURE_OPTS.crouch = crouch;
            const a = cells(off, id);
            const b = cells(on, id);
            const lost = [...a].filter((k) => !b.has(k));
            const gained = [...b].filter((k) => !a.has(k));
            const far = lost.filter((k) => { const [x, z] = k.split(',').map((v) => Number(v) + 0.5); return !trunks.some((s) => Math.max(s.box.min.x - x, x - s.box.max.x, s.box.min.z - z, z - s.box.max.z) < 0.6); });
            console.log(`FAR BANK reach, seed ${seed}, fort ${id} ${crouch ? 'crouched' : 'standing'}: ${a.size} → ${b.size}; newly reached ${gained.length}${gained.length ? ' ' + gained.slice(0, 6).join(' ') : ''}; lost ${lost.length}, not at a trunk ${far.length}`);
            expect(gained, `fort ${id}: newly reached`).toEqual([]);
            expect(far, `fort ${id}: lost, no trunk within 0.6 m`).toEqual([]);
          }
      } finally {
        Object.assign(CLOSURE_OPTS, was);
      }
    }, T);
});
