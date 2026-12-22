// THE HOLLOW RONIN's GATEHOUSE ROOF, with the real player on the built journey. THE RULE (the lead and the captain): nobody comes to
// rest on it and nobody gets from it to the ledge outside the fort. A slide INTO HIS COURT is allowed: the door under the roof stands
// open before the fight, so the court is already the player's to walk into; what must hold is that he ends on its floor and that the
// real fight then starts and shuts him in as it does one who walked in. Seeds 1 and 100; JOURNEY_LONG=1: seeds 1, 2, 3 and 100.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { GateController } from '../../core/gates';
import { dirFromYawPitch, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { createCombatKit } from '../../mechanics/combat';
import { phaseKit } from '../../mechanics/player/jumpkit';
import { rig } from '../../mechanics/player/testkit';
import { createHollowRonin } from '../../mechanics/ronin';
import { longForm } from '../journey/mode';
import { slideTopProblems } from '../slideTop';
import { buildJourney } from './journey';
import { RONIN_ROOF, roninGatehouse } from './roninRoof';

const SEEDS = longForm() ? [1, 2, 3, 100] : [1, 100];
const T = 1_800_000;
function built(seed: number, on: boolean): Level {
  RONIN_ROOF.on = on;
  try {
    return buildJourney(seed);
  } finally {
    RONIN_ROOF.on = true;
  }
}
const fort3 = (L: Level) => L.forts.find((f) => f.id === 3)!;
const alone = (L: Level) => (l: Level) => Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });
const hits = (a: Box3, b: Box3) => a.min.x < b.max.x - 1e-6 && a.max.x > b.min.x + 1e-6 && a.min.y < b.max.y - 1e-6 && a.max.y > b.min.y + 1e-6 && a.min.z < b.max.z - 1e-6 && a.max.z > b.min.z + 1e-6;
function roofOf(L: Level) {
  const h = roninGatehouse(L).map((s) => s.box);
  return {
    top: Math.max(...h.map((b) => b.max.y)),
    x0: Math.min(...h.map((b) => b.min.x)), x1: Math.max(...h.map((b) => b.max.x)),
    z0: Math.min(...h.map((b) => b.min.z)), z1: Math.max(...h.map((b) => b.max.z)),
    seams: [...new Set(h.flatMap((b) => [b.min.x, b.max.x]))].sort((a, b) => a - b),
  };
}
/** the roof's own places: its corners, the joints over the door, and along it; each across the outer strip, its joint with the rib,
 *  both halves of the rib, and the court's very edge */
function places(L: Level): { x: number; z: number }[] {
  const R = roofOf(L);
  const xs = new Set<number>([R.x0 + 0.05, R.x1 - 0.05, ...R.seams.slice(1, -1), (R.x0 + R.x1) / 2]);
  for (let x = R.x0 + 0.6; x < R.x1; x += 1.3) xs.add(Math.round(x * 100) / 100);
  const zs = [R.z0 + 0.05, (R.z0 + R.z1 - RONIN_ROOF.ribDeep) / 2, R.z1 - RONIN_ROOF.ribDeep, R.z1 - RONIN_ROOF.ribDeep * 0.7, R.z1 - RONIN_ROOF.ribDeep * 0.3, R.z1 - 0.02];
  return [...xs].flatMap((x) => zs.map((z) => ({ x, z })));
}
const MOVES: [string, number, Action[]][] = [
  ['still', 0, []], ['crouched', 0, ['sneak']],
  ['sprint to the court', 0, ['forward', 'sprint']], ['sprint out', Math.PI, ['forward', 'sprint']], ['sprint east', Math.PI / 2, ['forward', 'sprint']], ['sprint west', -Math.PI / 2, ['forward', 'sprint']],
];
/** the stones that really stopped HIM: a `capStop` the physics reports for his own step (his own position object; every probe of the
 *  game's uses a copy), by solid id, since the last call */
function capStops(r: ReturnType<typeof rig>): () => number[] {
  const ph = r.sim.physics, real = ph.moveAndCollide.bind(ph);
  let ids: number[] = [];
  ph.moveAndCollide = (body, dt, opts) => {
    const c = real(body, dt, opts);
    if (c.capStop && body.pos === r.p.pos) ids.push(c.capStop.id);
    return c;
  };
  return () => { const out = ids; ids = []; return out; };
}
const copings = (L: Level) => new Set(L.solids.filter((q) => q.tag === RONIN_ROOF.tag).map((q) => q.id));
interface Drop { at: string; x: number; z: number; rest: boolean; foothold: string; touched: boolean; first: { x: number; y: number; z: number } | null; end: { x: number; y: number; z: number } }
/** let go over the roof with his seal shut, no idle ticks first; the keys are held until he first leaves the roof
 *  (let go 1 m over it and falling at 14 m/s, so that he comes down on the spot from the air with every move left: set down under 0.8 m the motor treats him as placed on it, sheds him and takes the double jump and the dash — the Movement Audit) */
function drops(L: Level): Drop[] {
  const R = roofOf(L);
  const out: Drop[] = [];
  for (const phase of [false, true]) for (const { x, z } of places(L)) for (const [name, yaw, down] of MOVES) {
    const r = rig({ x, y: R.top + RONIN_ROOF.coping + RONIN_ROOF.rib + 1, z }, { yaw, settle: 0, level: alone(L), ...(phase ? { combat: phaseKit() } : {}) });
    const gates = new GateController(r.sim, { swing: true });
    r.p.vel.y = -14;
    // (no key here uses an air move: both are spent beforehand, so that one given back shows)
    r.p.body.airJumpAvailable = r.p.body.airDashAvailable = false;
    let foothold = '';
    const stops = capStops(r), stone = copings(L);
    let touched = false;
    let first: Drop['first'] = null;
    let still = 0;
    let rest = false;
    let off = false;
    for (let i = 0; i < 300; i++) {
      r.step({ yaw, down: off ? [] : down });
      gates.step();
      const p = r.p.pos;
      if (p.y < R.top - 0.2) off = true;
      if (stops().some((id) => stone.has(id))) touched = true;
      // (a FOOTHOLD, the lead's rule: one tick on which the game would let him jump from up here, or gives him an air move back)
      const m = r.p.body;
      if (!off && !foothold) foothold = m.grounded ? `on his feet, tick ${i}` : m.mode === 'ledgeHang' ? `hanging, tick ${i}` : m.airJumpAvailable || m.airDashAvailable ? `an air move given back, tick ${i}` : '';
      // (at rest: a quarter of a second on the roof without moving)
      still = !off && Math.hypot(r.p.vel.x, r.p.vel.y, r.p.vel.z) < 0.05 ? still + 1 : 0;
      if (still >= 15) rest = true;
      if (!first && off && r.p.motor.grounded) first = { ...p };
    }
    out.push({ at: `(${x.toFixed(2)}, ${z.toFixed(2)}) ${name}${phase ? ' (Phase)' : ''}`, x, z, rest: rest || !off, foothold, touched, first, end: { ...r.p.pos } });
  }
  return out;
}
const say = (d: Drop) => `${d.at}: ${d.first ? `first (${d.first.x.toFixed(1)}, ${d.first.y.toFixed(1)}, ${d.first.z.toFixed(1)}), ` : ''}end (${d.end.x.toFixed(1)}, ${d.end.y.toFixed(1)}, ${d.end.z.toFixed(1)})`;

/** the real Ronin and his real door; `at`: where the player starts, `steer`: what he does */
function fight(L: Level, at: { x: number; y: number; z: number }, steer: (i: number) => Action[]) {
  const spawn = L.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
  const kit = createCombatKit();
  const r = rig(at, { yaw: 0, settle: 0, maxHp: 1000, combat: kit.combat, level: (l) => void Object.assign(l, { ...L, checkpoints: [] }) });
  r.sim.add(createHollowRonin(spawn, r.sim.level, { shuriken: kit.shuriken }));
  const gates = new GateController(r.sim, { swing: true });
  const t = { engaged: NaN, shut: NaN };
  const step = (down: Action[] = []) => {
    r.step({ yaw: 0, down });
    gates.step();
    if (Number.isNaN(t.engaged) && r.events('bossEngaged').some((e) => e.fortId === 3)) t.engaged = r.sim.time;
    if (Number.isNaN(t.shut) && r.events('gate').some((e) => e.fortId === 3 && e.closed)) t.shut = r.sim.time;
  };
  for (let i = 0; i < 60 * 15 && Number.isNaN(t.shut); i++) step(steer(i));
  return { r, t, step };
}

describe('the Hollow Ronin’s gatehouse roof is no place to stand', () => {
  for (const seed of SEEDS)
    describe(`seed ${seed}`, () => {
      const L = built(seed, true);
      const bare = built(seed, false);
      const F = fort3(L);
      const R = roofOf(L);
      const mid = (R.z0 + R.z1) / 2;
      // (his floor: the door stands on it; the courtyard's box begins under it)
      const floor = F.gate!.min.y;
      const inside = F.sealInside ?? F.courtyard;
      let D: Drop[] | null = null;
      const all = () => (D ??= drops(L));

      // (where a body first stands once it has left the roof: outside the door; on his court's own low wall, which joins the posts,
      //  3 m over the floor, climbed from either side; or in the court, on its floor or a step of it)
      const walls = L.solids.filter((q) => q.tag === 'temple-wall' && q.box.max.y > floor + 2 && q.box.max.y < floor + 3.1);
      const where = (q: { x: number; y: number; z: number }): 'outside' | 'wall' | 'court' | 'elsewhere' => {
        if (walls.some((w) => Math.abs(q.y - w.box.max.y) < 0.05 && q.x > w.box.min.x - 0.35 && q.x < w.box.max.x + 0.35 && q.z > w.box.min.z - 0.35 && q.z < w.box.max.z + 0.35)) return 'wall';
        if (q.z < F.gate!.min.z) return 'outside';
        return q.z > F.gate!.max.z && q.z < inside.max.z && q.x > inside.min.x && q.x < inside.max.x && Math.abs(q.y - floor) < 0.7 ? 'court' : 'elsewhere';
      };
      const body = (p: { x: number; y: number; z: number }): Box3 => ({ min: { x: p.x - 0.35, y: p.y + 0.02, z: p.z - 0.35 }, max: { x: p.x + 0.35, y: p.y + 1.8, z: p.z + 0.35 } });

      it('nobody rests on it, wherever he lands and whatever he holds; a slide into the court (allowed: the rule) ends on its floor or its own low wall', () => {
        const d = all();
        const old = drops(bare), was = old.filter((q) => q.rest).length;
        console.log(`RONIN ROOF seed ${seed}: footholds ${d.filter((q) => q.foothold).length}, without the coping ${old.filter((q) => q.foothold).length}`);
        const by = (k: string) => d.filter((q) => q.first && where(q.first) === k);
        console.log(`RONIN ROOF seed ${seed}: ${d.length} drops: ${d.filter((q) => q.rest).length} rest; first outside ${by('outside').length}, in the court ${by('court').length}, on its wall ${by('wall').length}, elsewhere ${by('elsewhere').length}; without the coping ${was} rest`);
        expect(d.filter((q) => q.rest).map(say)).toEqual([]);
        expect(d.filter((q) => q.foothold).map((q) => `${q.at}: ${q.foothold}`)).toEqual([]);
        expect(old.filter((q) => q.foothold).length).toBeGreaterThan(d.length / 4);
        // (and each of them really comes down on it: the physics stops him on one of the two coping stones. Any that slides past is listed
        //  here by its place and its input, never allowed as a number)
        expect(copings(L).size).toBe(2);
        const past = d.filter((q) => !q.touched).map((q) => q.at);
        console.log(`RONIN ROOF seed ${seed}: ${d.length - past.length} of ${d.length} drops are stopped by a coping stone; past it: ${past.join(' | ') || 'none'}`);
        expect(past).toEqual([]);
        expect(was).toBeGreaterThan(d.length / 4);
        expect(d.filter((q) => !q.first).map(say)).toEqual([]);
        // (the slide Sol found is real, and tested, not assumed)
        expect(by('court').length).toBeGreaterThan(0);
        expect(by('elsewhere').map(say)).toEqual([]);
        // (never past his seal, never in the doorway, and in the court never where a ward will stand)
        const shut = [...(F.seal ?? []), F.gate!];
        expect(d.filter((q) => shut.some((b) => hits(body(q.end), b))).map(say)).toEqual([]);
        expect(by('court').filter((q) => (F.wards ?? []).some((b) => hits(body(q.first!), b))).map(say)).toEqual([]);
      }, T);

      it('one who slid into the court and walks on gets the same fight as one who walked in: the Ronin engages and his door shuts behind him', () => {
        const g = F.gate!;
        const gx = (g.min.x + g.max.x) / 2;
        // (both walk north into the court; his court begins some steps inside the door, for either of them)
        const walked = fight(L, { x: gx, y: new PhysicsWorld(L).groundHeight(gx, g.min.z - 4, floor + 3).y, z: g.min.z - 4 }, (i) => (i < 240 ? ['forward'] : []));
        const from = new Map<string, Drop>();
        for (const q of all()) if (/ still$/.test(q.at) && q.first && where(q.first) !== 'outside') from.set(`${q.x}`, q);
        expect(from.size).toBeGreaterThan(3);
        const bad: string[] = [];
        const times: string[] = [];
        for (const q of from.values()) {
          const s = fight(L, { x: q.x, y: R.top + RONIN_ROOF.coping + RONIN_ROOF.rib + 1, z: q.z }, (i) => (i > 150 && i < 390 ? ['forward'] : []));
          times.push(`${s.t.engaged.toFixed(1)}/${s.t.shut.toFixed(1)}`);
          const b = s.r.p.bounds();
          if (Number.isNaN(s.t.engaged) || Number.isNaN(s.t.shut) || s.r.p.pos.z < g.max.z || [g, ...(F.wards ?? [])].some((w) => hits(b, w))) bad.push(`from (${q.x}, ${q.z.toFixed(2)}): engaged ${s.t.engaged}, shut ${s.t.shut}, at (${s.r.p.pos.x.toFixed(1)}, ${s.r.p.pos.y.toFixed(1)}, ${s.r.p.pos.z.toFixed(1)})`);
        }
        console.log(`RONIN ROOF seed ${seed}: engaged/shut, s: walked in ${walked.t.engaged.toFixed(1)}/${walked.t.shut.toFixed(1)}; slid in at ${from.size} places, walking on after 2.5 s: ${times.join(', ')}`);
        expect(walked.t.shut).toBeGreaterThan(0);
        expect(bad).toEqual([]);
      }, T);

      it('with the fight on and the door shut, a slide leaves him in the arena or outside it: never in the door’s leaves or a ward', () => {
        const g = F.gate!;
        const bad: string[] = [];
        let [n, within] = [0, 0];
        for (const x of [R.x0 + 0.05, ...R.seams.slice(1, -1), R.x0 + 2.6, (R.x0 + R.x1) / 2, R.x1 - 2.6, R.x1 - 0.05]) {
          const s = fight(L, { x: (inside.min.x + inside.max.x) / 2, y: floor + 0.05, z: g.max.z + 5 }, () => []);
          expect(s.t.shut).toBeGreaterThan(0);
          Object.assign(s.r.p.pos, { x, y: R.top + RONIN_ROOF.coping + RONIN_ROOF.rib + 0.3, z: R.z1 - RONIN_ROOF.ribDeep * 0.3 });
          Object.assign(s.r.p.vel, { x: 0, y: 0, z: 0 });
          for (let i = 0; i < 240; i++) s.step();
          n++;
          const p = s.r.p.pos;
          const b = s.r.p.bounds();
          const at = where(p);
          if (at === 'court') within++;
          const open = s.r.events('gate').filter((e) => e.fortId === 3).at(-1)!.closed !== true;
          if (open || (at !== 'court' && at !== 'outside') || [g, ...(F.wards ?? [])].some((w) => hits(b, w)))
            bad.push(`x ${x.toFixed(2)}: ${at} (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${open ? ', the door open' : ''}`);
        }
        console.log(`RONIN ROOF seed ${seed}: ${n} slides with the door shut: ${within} into the arena, ${n - within - bad.length} outside, ${bad.length} wrong`);
        expect(bad).toEqual([]);
        expect(within).toBeGreaterThan(0);
      }, T);

      it('nobody gets from it to the ledge outside the fort: no ground jump off it, and what he still has in the air does not carry him there', () => {
        // (the audit's hop: from the roof, x 37 … 45, to the ledge at (66.5, 65.5, 497.5). He comes onto the roof at a sprint, his
        //  double jump and dash UNSPENT — a slide-off top gives nothing back, but takes nothing either (the movement coder) — and
        //  presses both from the first touch, at every timing. `far`: how far east he gets while still over y 60)
        const tries = (l: Level) => {
          let [n, ground, air, far, rise, landed] = [0, 0, 0, -Infinity, -Infinity, 0];
          const cap = R.top + (l === L ? RONIN_ROOF.coping : 0);
          for (const phase of [false, true]) for (const x of [R.x0 + 0.3, (R.x0 + R.x1) / 2, R.x1 - 0.6]) for (const z of [R.z0 + 0.2, mid, R.z1 - 0.1]) for (const yaw of [1.0, 1.2, 1.4, 1.57]) for (const speed of [0, 12.5]) {
            // (`press`: ticks after the touch; null: only to find the touch)
            const go = (touch: number, press: number | null, dash: number): number => {
              // (falling at 14 m/s from as far back as he travels on the way, so that he comes down on (x, z) itself)
              const up = RONIN_ROOF.rib + 0.9, back = (speed * up) / 14;
              const r = rig({ x: x - Math.sin(yaw) * back, y: cap + up, z: z - Math.cos(yaw) * back }, { yaw, settle: 0, level: alone(l), ...(phase ? { combat: phaseKit() } : {}) });
              new GateController(r.sim, { swing: true });
              Object.assign(r.p.vel, { x: Math.sin(yaw) * speed, y: -14, z: Math.cos(yaw) * speed });
              const at = press === null ? Infinity : Math.max(0, touch + press);
              let last = r.p.pos.y;
              const stops = capStops(r), stone = copings(l);
              for (let i = 0; i < 260; i++) {
                const pressed: Action[] = [];
                if (i >= at && (i - at) % 9 === 0) pressed.push('jump');
                if (i === at + dash) pressed.push('dodge');
                if (phase && i > at && (i - at) % 25 === 0) pressed.push('ability3');
                r.step({ yaw, down: i >= at ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed });
                const y = r.p.pos.y;
                // (the touch: he is on the roof's top, or on the rib's, and has stopped falling)
                if (press === null) {
                  if (stone.size ? stops().some((id) => stone.has(id)) : i > 1 && (r.p.motor.grounded || y > last - 1e-4)) return i;
                  if (y < cap - 0.5) throw new Error(`he comes down past the roof from (${x.toFixed(1)}, ${z.toFixed(1)}), yaw ${yaw}, at ${speed} m/s`);
                  last = y;
                  continue;
                }
                if (i >= at) rise = Math.max(rise, y - cap);
                if (y > 60) far = Math.max(far, r.p.pos.x);
                if (r.p.motor.grounded && r.p.pos.x > 62 && y > 62) { landed++; break; }
                if (y < 58) break;
              }
              if (press === null) return 0;
              const kinds = r.events('jump').map((e) => e.kind);
              n++;
              if (kinds.includes('ground')) ground++;
              if (kinds.includes('double')) air++;
              return 0;
            };
            const touch = go(0, null, 0);
            for (const [press, dash] of [[-4, 20], [0, 8], [0, 20], [3, 14], [8, 24], [12, 20]]) go(touch, press, dash);
          }
          return { n, ground, air, far, rise, landed };
        };
        const [now, was] = [tries(L), tries(bare)];
        const tell = (q: typeof now) => `${q.ground} with a ground jump, ${q.air} with the double jump, highest ${q.rise.toFixed(1)} m over it, furthest east x ${q.far.toFixed(1)}, ${q.landed} on the ledge`;
        console.log(`RONIN ROOF seed ${seed}: toward the ledge, ${now.n} tries: with the coping ${tell(now)}; without it ${tell(was)}`);
        // (the row means something only if he does press and does use what he has)
        expect(now.air).toBeGreaterThan(now.n / 2);
        // (two of the six timings press before the first tick he could stand there: those spend the double jump first)
        expect(was.ground).toBeGreaterThan(was.n / 5);
        expect(now.ground).toBe(0);
        expect(now.landed).toBe(0);
      }, T);

      it('nobody’s sight meets the coping, nor the camera at its own distance; at the furthest zoom only a few steep views by the door do', () => {
        const [a, b] = [new PhysicsWorld(bare), new PhysicsWorld(L)];
        const near = L.spawns.enemies.filter((e) => Math.hypot(e.pos.x - (R.x0 + R.x1) / 2, e.pos.z - mid) < 90);
        const spots: { x: number; y: number; z: number }[] = [];
        for (let x = inside.min.x + 0.5; x < inside.max.x; x += 2) for (let z = inside.min.z + 0.5; z < inside.max.z; z += 2) spots.push({ x, y: floor, z });
        for (let x = R.x0 - 20; x <= R.x1 + 20; x += 4) for (let z = R.z0 - 40; z < R.z0; z += 4) spots.push({ x, y: a.groundHeight(x, z, R.top + 30).y, z });
        const sight: string[] = [];
        let lines = 0;
        for (const e of near) for (const s of spots) for (const up of [0.4, 1.0, 1.6]) {
          const [p, q] = [{ x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z }, { x: s.x, y: s.y + up, z: s.z }];
          lines++;
          if (a.lineOfSight(p, q) !== b.lineOfSight(p, q)) sight.push(`${e.class ?? e.boss} #${e.id} → (${s.x.toFixed(1)}, ${s.y.toFixed(1)}, ${s.z.toFixed(1)})`);
        }
        // (the camera's own ray, from over his shoulder back to its eye: at the default distance and at the furthest zoom; on the
        //  floor and up to the height of a jump)
        const cam = new ThirdPersonCamera();
        const moved: Record<string, string[]> = { [cam.distance]: [], [cam.maxDistance]: [] };
        let rays = 0;
        for (const s of spots.filter((q) => q.z > R.z1)) for (const up of [0, 1.5, 3]) for (let k = 0; k < 24; k++) for (let pitch = cam.minPitch; pitch <= cam.maxPitch; pitch += 0.15) for (const dist of [cam.distance, cam.maxDistance]) {
          const yaw = (k * Math.PI) / 12;
          const f = dirFromYawPitch(yaw, pitch);
          const from = { x: s.x - Math.cos(yaw) * 0.45, y: s.y + up + 1.5, z: s.z + Math.sin(yaw) * 0.45 };
          const to = { x: from.x - f.x * dist, y: from.y - f.y * dist, z: from.z - f.z * dist };
          rays++;
          if ((a.raycast(from, to)?.t ?? 1) !== (b.raycast(from, to)?.t ?? 1)) moved[dist].push(`+${up} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) yaw ${yaw.toFixed(2)} pitch ${pitch.toFixed(2)}`);
        }
        console.log(`RONIN ROOF seed ${seed}: ${lines} sight lines of ${near.length} enemies (${near.filter((e) => e.class === 'archer').length} archers): ${sight.length} changed${sight.length ? ' ' + sight.slice(0, 6).join(' | ') : ''}; ${rays} camera rays: ${Object.entries(moved).map(([k, v]) => `${v.length} changed at ${k} m${v.length ? ' ' + v.slice(0, 4).join(' | ') : ''}`).join('; ')}`);
        expect(lines).toBeGreaterThan(1000);
        expect(sight).toEqual([]);
        expect(moved[cam.distance]).toEqual([]);
        // (from the ground, at the furthest zoom, at most five views, each at the steepest look down the camera allows; with those from
        //  a jump under 1 view in 1000)
        console.log(`RONIN ROOF seed ${seed}: the views that change, by the feet's height: ${[0, 1.5, 3].map((u) => `+${u}: ${moved[cam.maxDistance].filter((q) => q.startsWith(`+${u} `)).length}`).join(', ')}`);
        expect(moved[cam.maxDistance].filter((q) => q.startsWith('+0 ') && !q.endsWith(`pitch ${cam.minPitch.toFixed(2)}`))).toEqual([]);
        expect(moved[cam.maxDistance].filter((q) => q.startsWith('+0 ')).length).toBeLessThanOrEqual(5);
        expect(moved[cam.maxDistance].length).toBeLessThan(rays / 2 / 1000);
      }, T);
    });

  it('two new stones and nothing else: every other record is the same, and the level’s rule for slide-off tops holds', () => {
    for (const seed of SEEDS) {
      const [a, b] = [built(seed, false), built(seed, true)];
      const added = b.solids.filter((s) => s.tag === RONIN_ROOF.tag);
      expect(added.length).toBe(2);
      // (every other solid as it was, in its place and with its id: the coping's own ids are ones nobody had)
      expect(b.solids.filter((s) => s.tag !== RONIN_ROOF.tag)).toEqual(a.solids);
      expect(b.solids.length).toBe(a.solids.length + 2);
      expect(new Set(b.solids.map((s) => s.id)).size).toBe(b.solids.length);
      for (const k of Object.keys(a) as (keyof Level)[]) if (k !== 'solids') expect(b[k], `seed ${seed}: ${String(k)}`).toEqual(a[k]);
      // (the roof is wholly covered: no strip of it is left to stand on or take hold of)
      const house = roninGatehouse(b);
      const area = (s: { box: Box3 }) => (s.box.max.x - s.box.min.x) * (s.box.max.z - s.box.min.z);
      expect(added.reduce((q, s) => q + area(s), 0)).toBeCloseTo(house.reduce((q, s) => q + area(s), 0), 6);
      const ids = added.map((s) => s.id);
      expect(slideTopProblems(b).filter((p) => ids.some((id) => p.includes(`solid ${id} `)))).toEqual([]);
    }
  }, T);
});
