// THE CARVED VALLEY'S SIDES with the REAL player motor (1A-2, the lead's item 7): a seeded random-parkour search at the
// foot of both valley sides (stations every 30 m of road from the gate to the reveal) and at the gate's throat. Each run
// starts on the floor by the toe and attacks the slope: sprint-jumps up it, double jumps, air dashes, jumps out of the
// slide, diagonal traverses along it, the toe / slide crease. CROSSED = the feet ever stand (ground mode) on the side
// more than 6 m over the road there, or are anywhere more than CARVE.toeRise + 7.5 m over it, or behind the gate's
// line on its rock. 40 runs always (MEASURE=1: 300, one worker). Per run the HEIGHT GAINED over the start is kept: the
// report prints the best gain per spot and the input pattern of the best run (a motor that gains height on a 56–64°
// slope by any pattern is a motor fix — the lead wants the pattern).
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { buildAscentPreview, CARVE } from '../../world/relief';
import { ascent1ADraft } from '../../world/relief.draft';

vi.setConfig({ testTimeout: 900_000 });
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';
const RUNS = MEASURE ? 300 : 40;
const L = ascent1ADraft();

function input(yaw: number, o: { sprint?: boolean; jump?: boolean; holdJump?: boolean; dodge?: boolean; fwd?: boolean }): InputState {
  const i = emptyInput();
  i.cameraYaw = yaw;
  if (o.fwd !== false) {
    i.move = { x: 0, y: 1 };
    i.down.forward = true;
  }
  if (o.sprint) {
    i.down.sprint = true;
    i.held.sprint = 1;
  }
  if (o.jump) {
    i.pressed.jump = true;
    i.down.jump = true;
  }
  if (o.holdJump) i.down.jump = true;
  if (o.dodge) {
    i.pressed.dodge = true;
    i.down.dodge = true;
  }
  return i;
}

describe('the carved valley sides hold against the real motor (1A-2)', () => {
  for (const seed of MEASURE ? [1, 2, 3] : [1])
    it(`seed ${seed}: ${RUNS} random-parkour runs at the sides' feet and the gate — no crossing`, () => {
      const p = buildAscentPreview(L, seed);
      const lv = p.level;
      const tv = p.info.tight!;
      const hfH = (x: number, z: number) => {
        const T = lv.terrain;
        const c = Math.max(0, Math.min(T.cols - 1, Math.round((x - T.originX) / T.cellSize)));
        const r = Math.max(0, Math.min(T.rows - 1, Math.round((z - T.originZ) / T.cellSize)));
        return T.heights[r * T.cols + c];
      };
      // the road's height at z (the floor's reference)
      const road = L.paths.find((q) => q.id === 'grove')!.points;
      const roadY = (z: number) => road.reduce((m, q) => (Math.abs(q[2] - z) < Math.abs(m[2] - z) ? q : m))[1];
      // spots: each side's toe foot every 30 m (the floor's edge at z, 1 m in), and the gate's throat
      const spots: { name: string; foot: Vec3; up: number; gate?: boolean }[] = [];
      for (let z = tv.gateZ + 12; z < tv.revealZ - 30; z += 30)
        for (const sd of [-1, 1]) {
          const x = tv.cx(z) + sd * (tv.width(z) / 2 - 1);
          spots.push({ name: `${sd < 0 ? 'west' : 'east'} side z ${z.toFixed(0)}`, foot: { x, y: 0, z }, up: yawOf({ x: sd, y: 0, z: 0 }) });
        }
      spots.push({ name: 'the gate', foot: { x: tv.cx(tv.gateZ + 4), y: 0, z: tv.gateZ + 4 }, up: yawOf({ x: 0, y: 0, z: -1 }), gate: true });
      const rng = new Rng(seed * 7717 + 3);
      const best = new Map<string, { gain: number; pattern: string }>();
      const crossings: string[] = [];
      for (let k = 0; k < RUNS; k++) {
        const spot = spots[k % spots.length];
        const sim = new Sim(structuredClone(lv));
        const player: Player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
        sim.add(player);
        for (let j = 0; j < 6; j++) sim.step(emptyInput(), FIXED_DT);
        const m = player.motor;
        const sx = spot.foot.x + rng.range(-2, 2);
        const sz = spot.foot.z + rng.range(-3, 3);
        player.teleport({ x: sx, y: sim.physics.groundHeight(sx, sz, hfH(sx, sz) + 3).y + 0.02, z: sz }, sim.context(emptyInput(), FIXED_DT), spot.up);
        for (let j = 0; j < 6; j++) sim.step(emptyInput(), FIXED_DT);
        const y0 = m.pos.y;
        let gain = 0;
        // the pattern: a back-off run-up, then at the slope one of: straight up / diagonal traverse / zig-zag, with
        // jumps (from the ground, from the slide), double jumps and dashes at random times
        const style = (['straight', 'diagonal', 'zigzag'] as const)[rng.int(0, 2)];
        const back = rng.range(0, 0.6);
        let yaw = spot.up + Math.PI;
        let next = back;
        const acts: string[] = [`${style}, back ${back.toFixed(2)} s`];
        let crossed = false;
        for (let t = 0; t < 6 && !crossed; t += FIXED_DT) {
          if (t >= next) {
            next = t + rng.range(0.25, 0.6);
            yaw = spot.up + (style === 'straight' ? rng.range(-0.25, 0.25) : style === 'diagonal' ? (k % 2 ? 1 : -1) * rng.range(0.6, 1.1) : rng.range(-1.2, 1.2));
          }
          const mode = m.mode;
          const air = mode === 'air' || mode === 'airDash';
          let jump = false;
          let dodge = false;
          if ((mode === 'ground' || mode === 'slide') && rng.chance(0.08)) {
            jump = true;
            if (acts.length < 14) acts.push(`jump@${t.toFixed(2)}(${mode})`);
          } else if (air && rng.chance(0.06)) {
            jump = true;
            if (acts.length < 14) acts.push(`2nd@${t.toFixed(2)}`);
          } else if (air && rng.chance(0.04)) {
            dodge = true;
            if (acts.length < 14) acts.push(`dash@${t.toFixed(2)}`);
          } else if (mode !== 'ground' && !air && rng.chance(0.1)) jump = true; // off a face / out of a slide or hang
          sim.step(input(yaw, { sprint: rng.chance(0.9), jump, dodge, holdJump: air && rng.chance(0.7) }), FIXED_DT);
          gain = Math.max(gain, m.pos.y - y0);
          const off = !tv.onFloor(m.pos.x, m.pos.z);
          const ry = roadY(m.pos.z); // (the road where he is: it falls 7 m down the spawn's rise)
          const behind = m.pos.z < tv.gateZ - 2 && m.pos.y > ry + 3;
          if ((m.mode === 'ground' && off && m.pos.y > ry + 6) || m.pos.y > ry + CARVE.toeRise + 7.5 || behind) {
            crossed = true;
            crossings.push(`${spot.name}: ${m.mode} at (${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)}), road there ${ry.toFixed(1)} — ${acts.join(' ')}`);
          }
        }
        const b = best.get(spot.name);
        if (!b || gain > b.gain) best.set(spot.name, { gain, pattern: acts.join(' ') });
      }
      // THE LONG JUMPS (the measured air reach; random inputs never find the pattern): from the 12 HIGHEST and the 12
      // LONGEST-RUN-UP standable cells on the floor and the toe, `longJump` at the nearest ground up a side (> 6 m over
      // the road) or behind the gate within 30 m; 1 try each (MEASURE: 10 jittered)
      const T = lv.terrain;
      const C = T.cols;
      const H = T.heights;
      const cs = T.cellSize;
      const at = (i: number) => ({ x: T.originX + (i % C) * cs, z: T.originZ + Math.floor(i / C) * cs });
      const standable = (i: number) => {
        const c = i % C;
        let mx = 0;
        for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) if (j >= 0 && j < H.length) mx = Math.max(mx, Math.abs(H[i] - H[j]));
        return mx <= 2.4;
      };
      const farOf = (x: number, z: number, y: number) => (!tv.onFloor(x, z) && y > roadY(z) + 6) || (z < tv.gateZ - 2 && y > roadY(z) + 3);
      const far: number[] = [];
      const lows: number[] = [];
      for (let i = 0; i < H.length; i++) {
        const { x, z } = at(i);
        if (z < tv.gateZ - 30 || z > tv.revealZ || !standable(i)) continue;
        if (farOf(x, z, H[i])) far.push(i);
        else if (z >= tv.gateZ && H[i] <= roadY(z) + CARVE.toeRise + 0.5) lows.push(i);
      }
      const cands: { i: number; j: number; runUp: number }[] = [];
      for (const i of lows) {
        const p0 = at(i);
        let bj = -1;
        let bd = 30;
        for (const j of far) {
          const q = at(j);
          const d = Math.hypot(q.x - p0.x, q.z - p0.z);
          if (d < bd) {
            bd = d;
            bj = j;
          }
        }
        if (bj < 0) continue;
        const q = at(bj);
        const ux = (q.x - p0.x) / bd;
        const uz = (q.z - p0.z) / bd;
        let runUp = 0;
        for (let s1 = 1; s1 <= 14; s1++) {
          const c = Math.round((p0.x - ux * s1 - T.originX) / cs);
          const r = Math.round((p0.z - uz * s1 - T.originZ) / cs);
          if (c < 0 || r < 0 || c >= C || r >= T.rows) break;
          const k2 = r * C + c;
          if (!standable(k2) || Math.abs(H[k2] - H[i]) > 0.5) break;
          runUp = s1;
        }
        cands.push({ i, j: bj, runUp });
      }
      const pick = new Map<number, (typeof cands)[number]>();
      for (const c of [...cands].sort((p0, q) => H[q.i] - H[p0.i]).slice(0, 12)) pick.set(c.i, c);
      for (const c of [...cands].sort((p0, q) => q.runUp - p0.runUp).slice(0, 12)) pick.set(c.i, c);
      let ljRuns = 0;
      for (const c of pick.values()) {
        const s0 = at(c.i);
        const t1 = at(c.j);
        const d = Math.hypot(t1.x - s0.x, t1.z - s0.z);
        const ux = (t1.x - s0.x) / d;
        const uz = (t1.z - s0.z) / d;
        const back = Math.min(8, c.runUp);
        for (let k = 0; k < (MEASURE ? 10 : 1); k++) {
          const sim = new Sim(structuredClone(lv));
          const player: Player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
          sim.add(player);
          for (let j = 0; j < 6; j++) sim.step(emptyInput(), FIXED_DT);
          const sx = s0.x - ux * back;
          const sz = s0.z - uz * back;
          player.teleport({ x: sx, y: sim.physics.groundHeight(sx, sz, hfH(sx, sz) + 3).y + 0.02, z: sz }, sim.context(emptyInput(), FIXED_DT), Math.atan2(ux, uz));
          for (let j = 0; j < 6; j++) sim.step(emptyInput(), FIXED_DT);
          const r = longJump(sim, player, { target: { x: t1.x + ux * 4, z: t1.z + uz * 4 }, rise: H[c.j] - H[c.i], onto: 'terrain', standing: back === 0, jitter: { ticks: k ? 3 : 0, yaw: k ? 0.1 : 0, seed: 91 + k } });
          ljRuns++;
          if (r.standing && farOf(r.landed.x, r.landed.z, r.landed.y)) crossings.push(`long jump (${s0.x}, ${H[c.i].toFixed(1)}, ${s0.z}) → (${r.landed.x.toFixed(1)}, ${r.landed.y.toFixed(1)}, ${r.landed.z.toFixed(1)})`);
        }
      }
      console.log(`valley sides seed ${seed}: long jumps ${ljRuns} from ${pick.size} launch cells (highest / longest run-up within 30 m of a side or behind the gate)`);
      const gains = [...best.values()].map((b) => b.gain);
      const top = [...best.entries()].sort((a, b) => b[1].gain - a[1].gain)[0];
      console.log(
        `valley sides seed ${seed}: ${RUNS} runs over ${spots.length} spots, ${crossings.length} crossings; best height gained over the start per spot ${Math.min(...gains).toFixed(1)}–${Math.max(...gains).toFixed(1)} m; the highest: ${top[0]} ${top[1].gain.toFixed(1)} m by ${top[1].pattern}`,
      );
      for (const c of crossings.slice(0, 5)) console.log('  CROSSED ' + c);
      expect(crossings).toEqual([]);
    });
});
