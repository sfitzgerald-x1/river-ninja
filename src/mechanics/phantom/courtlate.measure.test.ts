// MEASUREMENT, no rule (COURTLATE=1 npx vitest run src/mechanics/phantom/courtlate.measure.test.ts): the garden's court of the built palace
// (group 507), the player put down at five places of it, 20 facings each, 40 s. For each place: how often the ORDINARY search (out of his
// view), the search of a BLIND strike (any place) and the search IN VIEW find a place at all; when the first strike begins; how long both
// whites are away. Once with both switches off, once on. THE QUESTION: where even a blind strike's search finds nothing, no strike out of
// his view can begin either: how many such stands are there?
import { afterEach, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { searchAppearPoint, searchInFrame, WHITE_ARRIVAL } from './appear';
import { setupReal, upOf } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
afterEach(() => void Object.assign(WHITE_ARRIVAL, { inView: false, courts: false }));

const PLACES = [[-24.75, 65.0, 838.25], [-25.25, 66.8, 865.75], [-22.91, 67.1, 858.41], [-22.75, 67.37, 842.75], [-22.91, 67.1, 867.59]] as const;
const FACINGS = 20, SECONDS = 40, LIMIT = 15;

describe('how late a court’s first strike comes (measurement)', () => {
  it.runIf(env.COURTLATE === '1')('the garden’s court, five places, 20 facings, 40 s, both switches off and on', { timeout: 7_200_000 }, () => {
    const L = buildJourney(1), UP = upOf(L), whites = L.spawns.enemies.filter((e) => e.groupId === 507);
    expect(whites.length).toBeGreaterThan(1);
    const s1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : `none in ${SECONDS}`);

    const stand = (x: number, y: number, z: number, yaw: number, on: boolean) => {
      Object.assign(WHITE_ARRIVAL, { inView: on, courts: on });
      const w = setupReal(whites, { x, y, z }, L, yaw) as B, p = w.player, W = w.phantoms as B[], cam = new ThirdPersonCamera();
      Object.assign(p.health, { max: 999, hp: 999 });
      cam.yaw = yaw;
      cam.snap(p.pos, yaw);
      let inp = scriptedInput([], [], [], yaw) as B;
      const step = () => {
        inp = scriptedInput([], [], [], yaw);
        cam.yaw = yaw;
        cam.follow(p.pos, FIXED_DT, w.sim.physics);
        Object.assign(inp, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
        w.step(inp);
        Object.assign(p.pos, { x, y, z });
        Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      };
      for (let k = 0; k < 6; k++) step();
      W[0].notice(w.sim.context(inp, FIXED_DT), { ...p.pos }, 'group');
      const t0 = w.sim.time, r = { asked: 0, ordinary: 0, any: 0, view: 0, first: Infinity, away: 0, seen: false };
      w.sim.events.on('enemyTelegraph', (e: B) => {
        if (r.first !== Infinity || !W.some((h) => h.id === e.enemyId)) return;
        r.first = w.sim.time - t0;
        r.seen = W.find((h) => h.id === e.enemyId).view().arrivesInView === true;
      });
      for (let k = 0; k < SECONDS * 60; k++) {
        step();
        p.health.hp = p.health.max;
        if (W.every((h) => h.withdrawn())) r.away += FIXED_DT;
        if (k % 60 !== 30) continue;
        // (probes: nothing of the fight changes by them. The switches are off for the ordinary one, or it would ask his picture first)
        const h = W[(k / 60) % 2 < 1 ? 0 : 1], ctx = w.sim.context(inp, FIXED_DT), him = { ...p.pos }, ok = h.appearFilter(), seed = 5_000_000 + k;
        r.asked++;
        Object.assign(WHITE_ARRIVAL, { inView: false, courts: false });
        if (searchAppearPoint(ctx, h, p, him, seed, ok).chosen) r.ordinary++;
        if (searchAppearPoint(ctx, h, p, him, seed, ok, { allowView: true }).chosen) r.any++;
        if (searchInFrame(ctx, h, p, him, ok)?.chosen) r.view++;
        Object.assign(WHITE_ARRIVAL, { inView: on, courts: on });
      }
      return r;
    };

    for (const on of [false, true]) {
      const all: { ordinary: number; any: number; view: number; first: number }[] = [];
      for (const [x, y0, z] of PLACES) {
        // (the bench's heights are the palace's own, before the lift: the ground there)
        const g = new Map<number, number>();
        const probe = setupReal([], { x, y: y0 + UP + 1, z }, L) as B, y = probe.sim.physics.groundHeight(x, z, y0 + UP + 1).y + 0.01;
        const rows: ReturnType<typeof stand>[] = [];
        for (let i = 0; i < FACINGS; i++) {
          const yaw = (i * 2 * Math.PI) / FACINGS, r = stand(x, y, z, yaw, on);
          rows.push(r);
          g.set(yaw, r.first);
        }
        all.push(...rows);
        const sum = (f: (r: B) => number) => rows.reduce((s, r) => s + f(r), 0), asked = sum((r) => r.asked), firsts = rows.map((r) => r.first).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // (Infinity: none)
        const late = [...g].filter(([, t]) => t > LIMIT).map(([a, t]) => `${a.toFixed(2)}: ${s1(t)}`);
        console.log(
          `[late] switches ${on ? 'ON' : 'off'} (${x}, ${(y - UP).toFixed(2)} for ${y0}, ${z}): a place found by the ordinary search ${sum((r) => r.ordinary)}, by a blind strike's ${sum((r) => r.any)}, in view ${sum((r) => r.view)} of ${asked}; ` +
            `facings where it is never found: ordinary ${rows.filter((r) => !r.ordinary).length}, blind ${rows.filter((r) => !r.any).length}, in view ${rows.filter((r) => !r.view).length} of ${FACINGS}; ` +
            `first strike median ${s1(firsts[FACINGS / 2])} s, last ${s1(firsts[FACINGS - 1])} s (silent ${rows.filter((r) => r.seen).length}); both away ${(sum((r) => r.away) / FACINGS).toFixed(1)} s of ${SECONDS}; ` +
            `later than ${LIMIT} s: ${late.join(', ') || 'none'}`,
        );
      }
      const nowhere = all.filter((r) => !r.any), late = all.filter((r) => r.first > LIMIT);
      console.log(
        `[late] switches ${on ? 'ON' : 'off'}, ALL ${all.length} stands: NO PLACE AT ALL, even for a blind strike, at ${nowhere.length} (first strike within ${LIMIT} s all the same at ${nowhere.filter((r) => r.first <= LIMIT).length}); ` +
          `later than ${LIMIT} s ${late.length}, of them with no place at all ${late.filter((r) => !r.any).length}, with one found sometimes ${late.filter((r) => r.any).length}`,
      );
    }
  });
});
