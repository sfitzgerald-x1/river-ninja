// THE THREE ROOFS BY THE SECOND GATE, the Mechanics Lead's rows for main (2026-12-22 19:21): (1) jumps and dashes ALONG a course's edge just
// after touching it, barely overhanging (World Construction: a body may be carried on along such an edge); (2) an air attack held through the
// touch and let go after it, and the lift of a hit on an enemy in the air at that moment; (3) hands: no hang anywhere up there. Read by: feet over
// a wall, or a hang on one, or feet within 1 m of a top beside it = the houses move or get lower (the captain: never the wall higher).
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { COMBAT } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { capStops, realPlayer } from '../realTries.testkit';
import { HOUSE_GROUPS, TOWN_FIGHTS } from './summerFights';
import { SUMMER_TOWN } from './summerTown';
import { summerSwitches } from './summerWood';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); SUMMER_TOWN.shut.clear(); });

const R = 0.35;
type Kind = 'jump' | 'dash' | 'jump, dash' | 'spin, jump, dash' | 'hit, jump, dash';

describe('the roofs by the second gate, rows for main', () => {
  for (const seed of [1, 8]) for (const k of [0, 1, 2]) it(`seed ${seed}: ${TOWN_FIGHTS.houses[k].name}`, () => {
    undo.push(summerSwitches(true, false));
    SUMMER_TOWN.shut.add('main').add('exit');
    const l = buildJourney(seed);
    SUMMER_TOWN.shut.clear();
    l.spawns.enemies = [];
    const sim = new Sim(l);
    const { p, airSpins } = realPlayer(sim);
    const stops = capStops(sim, p);
    const courses = l.solids.filter((s) => s.group === HOUSE_GROUPS[k] && s.tag === 'village-roof').map((s) => s.box);
    const eave = Math.min(...courses.map((c) => c.min.y));
    const walls = l.solids.filter((s) => ['town-wall', 'town-gate-head', 'town-gate-bar', 'town-tower'].includes(s.tag ?? '') && s.box.max.y > 28);
    // (the bar of the exit is no wall's top: the gate's head sits right on it; proven here, not assumed)
    const under = (b: (typeof walls)[number]) => walls.some((h) => h !== b && Math.abs(h.box.min.y - b.box.max.y) < 0.02 && h.box.min.x <= b.box.min.x && h.box.max.x >= b.box.max.x && h.box.min.z <= b.box.min.z + 0.01 && h.box.max.z >= b.box.max.z - 0.01);
    const bars = walls.filter((s) => s.tag === 'town-gate-bar');
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.filter((s) => !under(s)).map((s) => s.id), 'bars with nothing on them').toEqual([]);
    const bare = walls.filter((s) => s.slideTop !== true).map((s) => `${s.tag} ${s.id}`);
    const out: Record<string, { tries: number; touched: number; far: number; high: number; margin: number; over: number; hangs: number; at: string }> = {};
    const one = (kind: Kind, c: (typeof courses)[number], x: number, z: number, yaw: number, wait: number, v: number) => {
      const o = (out[kind] ??= { tries: 0, touched: 0, far: 0, high: 0, margin: 99, over: 0, hangs: 0, at: '' });
      p.respawn({ x, y: c.max.y + 1.25, z }, sim.context(emptyInput(), FIXED_DT));
      if (v) Object.assign(p.vel, { x: Math.sin(yaw) * v, y: -6, z: Math.cos(yaw) * v });
      o.tries++;
      stops();
      let [at, tx, tz] = [-1, 0, 0];
      for (let n = 0; n < 240; n++) {
        const a = at < 0 ? -1 : n - at - wait;
        const i = { ...emptyInput(), cameraYaw: yaw } as ReturnType<typeof emptyInput>;
        i.move = { x: 0, y: 1 };
        const spin = kind.startsWith('spin') && a < 4; // (held from the start, let go four ticks after the touch)
        i.down = { ...i.down, forward: true, sprint: true, jump: a >= 0 && a < 40, attack: spin };
        i.held = { ...i.held, attack: spin ? n * FIXED_DT : 0 };
        const jumps = kind !== 'dash';
        i.pressed = { ...i.pressed, attack: kind.startsWith('spin') && n === 0, jump: jumps && a === (kind.startsWith('spin') ? 10 : 0), dodge: kind === 'dash' ? a === 0 : kind !== 'jump' && a === (kind.startsWith('spin') ? 22 : 12) };
        i.released = { ...i.released, attack: kind.startsWith('spin') && a === 4 };
        // (a hit in the air: its whole lift, as if an enemy hung there; the most any launched body could give him)
        if (kind.startsWith('hit') && a === 0) p.vel.y = Math.max(p.vel.y, COMBAT.airSwipe.pogoVy);
        sim.step(i, FIXED_DT);
        const q = p.pos;
        if (at < 0 && stops().some((b) => courses.some((d) => Math.abs(d.max.y - b.max.y) < 0.01))) { at = n + 1; tx = q.x; tz = q.z; o.touched++; }
        if (at < 0) { if (q.y < eave - 1) break; continue; }
        if (q.y > o.high) o.high = q.y;
        if (q.y > eave - 0.4) o.far = Math.max(o.far, Math.hypot(q.x - tx, q.z - tz));
        if ((p.body.mode as string) === 'ledgeHang' && q.y > 27) { o.hangs++; o.at ||= `hangs at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`; }
        for (const w of walls) {
          if (w.tag === 'town-gate-bar') continue;
          const d = Math.hypot(Math.max(w.box.min.x - q.x, q.x - w.box.max.x, 0), Math.max(w.box.min.z - q.z, q.z - w.box.max.z, 0));
          if (d > 1) continue;
          const m = w.box.max.y - q.y;
          if (m < o.margin) { o.margin = m; if (m < 1) o.at = `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}) by ${w.tag} ${w.id}, from (${x.toFixed(2)}, ${z.toFixed(2)})`; }
          if (m < 0) o.over++;
        }
        if (q.y < eave - 3) break;
      }
    };
    const kinds: Kind[] = ['jump', 'dash', 'jump, dash', 'spin, jump, dash', 'hit, jump, dash'];
    for (const c of courses) for (const over of [0.005, 0.015, 0.025, 0.2]) for (const f of [0.1, 0.35, 0.65, 0.9]) {
      const [ex0, ex1, ez0, ez1] = [c.min.x - R + over, c.max.x + R - over, c.min.z - R + over, c.max.z + R - over];
      const [x, z] = [c.min.x + (c.max.x - c.min.x) * f, c.min.z + (c.max.z - c.min.z) * f];
      // along each of the four edges, both ways
      const starts = [[x, ez0, Math.PI / 2], [x, ez0, -Math.PI / 2], [x, ez1, Math.PI / 2], [x, ez1, -Math.PI / 2], [ex0, z, 0], [ex0, z, Math.PI], [ex1, z, 0], [ex1, z, Math.PI]] as const;
      for (const kind of kinds) for (const wait of [0, 3, 8]) for (const v of [0, 10]) for (const [sx, sz, yaw] of starts) one(kind, c, sx, sz, yaw, wait, v);
    }
    // (and straight at the nearest walls, from the ridge and the eaves)
    for (const c of courses) for (const kind of kinds) for (const wait of [0, 4, 8]) for (let a = -8; a < 8; a++) one(kind, c, (c.min.x + c.max.x) / 2 + Math.sin((a * Math.PI) / 8) * ((c.max.x - c.min.x) / 2), (c.min.z + c.max.z) / 2 + Math.cos((a * Math.PI) / 8) * ((c.max.z - c.min.z) / 2), (a * Math.PI) / 8, wait, 10);
    for (const [kind, o] of Object.entries(out)) console.log(`ROOF ROWS seed ${seed}, ${TOWN_FIGHTS.houses[k].name}, ${kind}: ${o.touched} of ${o.tries} touched; carried at most ${o.far.toFixed(1)} m; highest feet ${o.high.toFixed(2)}; nearest to a wall's top beside it ${o.margin > 90 ? 'never within 1 m of a wall' : `${o.margin.toFixed(2)} m under`}; over ${o.over}, hangs ${o.hangs} ${o.at}`);
    console.log(`ROOF ROWS seed ${seed}: air spins that fired ${airSpins()}; tops that do not shed him: ${bare.join(', ') || 'none'}`);
    for (const [kind, o] of Object.entries(out)) { expect(o.over, kind).toBe(0); expect(o.hangs, kind).toBe(0); expect(o.margin, kind).toBeGreaterThan(1); expect(o.touched, kind).toBeGreaterThan(o.tries * 0.5); }
  }, 1_800_000);
});
