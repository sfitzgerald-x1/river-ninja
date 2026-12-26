// LEANING OVER HER COVER (archer.ts leanNow, leanBowAt): in a battle, at bay, an archer whose hip-high cover shelters one who hangs under it leans over it
// and shoots down from outside it, with the climber's full draw. A cover of 1.2 m still shelters him; outside a battle nothing of it runs.
// Lines start with [lean].
import { describe, expect, it } from 'vitest';
import type { AnimState, Level } from '../../core/contract';
import { box3, dist3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { GARDEN_GROUPS_ON } from '../../world/journey/palace/gardenGroups';
import { WATCH_V2 } from '../../world/journey/watchV2';
import { WATCH_V2_ON } from '../../world/journey/watchV2On';
import { battleOf, onGround } from '../shared/battle';
import { throwShuriken } from '../shared/enemy';
import { StubPlayer } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, flatLevel, solid, type Arena } from './testkit';

const T = { timeout: 240_000 };
const EPS = 1e-6;
const say = (s: string): void => console.log(`[lean] ${s}`);
const ID = 9861;
const GROUP = 711;

// ---------------------------------------------------------------- a man on a hold
interface Hold { feet: Vec3; vel: Vec3; anim: AnimState; held: boolean }
/** The player kept on a hold: where `feet` say, moving with `vel`, unhurt. `held = false`: he lets go and falls as the stub does. */
function hold(w: Arena, feet: Vec3, anim: AnimState = 'ledgeHang'): Hold {
  const p = w.player as StubPlayer;
  const h: Hold = { feet: { ...feet }, vel: at(0, 0, 0), anim, held: true };
  (p as unknown as { placed: boolean }).placed = true; // (or his first own step would set him on the ground)
  const update = p.update.bind(p), view = p.view.bind(p);
  p.update = (ctx) => {
    if (!h.held) return update(ctx);
    p.health.hp = p.health.max;
    h.feet = { x: h.feet.x + h.vel.x * ctx.dt, y: h.feet.y + h.vel.y * ctx.dt, z: h.feet.z + h.vel.z * ctx.dt };
    Object.assign(p.pos, h.feet);
    Object.assign(p.vel, h.vel);
  };
  p.view = () => (h.held ? { ...view(), anim: h.anim } : view());
  return h;
}

// ---------------------------------------------------------------- a deck with a cover at its lip
/** The deck's top, and the cover's inner and outer face. */
const FLOOR = 4, INNER = 1.7, OUTER = 2.0;
/** Hanging outside it: his feet `under` m below her floor. */
const lip = (under: number, x = 0): Vec3 => at(x, FLOOR - under, OUTER + 0.36);
function deck(high: number, o: { battle?: boolean; tag?: string } = {}): Level {
  const L = flatLevel([
    solid(box3(-3, 0, -5, 3, FLOOR, OUTER)),
    solid(box3(-3, FLOOR, INNER, 3, FLOOR + high, OUTER), 'stone', { tag: o.tag ?? 'watch-bay-cover' }),
  ]);
  return o.battle === false ? L : { ...L, battles: [{ groupId: GROUP, gap: 0.4, ground: [box3(-12, -2, -12, 12, 12, 12)] }] };
}
function fight(L: Level, feet: Vec3) {
  const sp = archerSpawn(ID, at(0, FLOOR, -0.5), 0, { groupId: GROUP, guardBox: box3(-2.8, FLOOR - 0.5, -1.5, 2.8, FLOOR + 3.5, INNER) });
  const w = arena([sp], feet, { level: L, player: 'stub' });
  const h = hold(w, feet);
  w.run(0.05);
  w.alertAll();
  return { w, h, a: w.archers[0] };
}
const drawsOf = (w: Arena, id = ID) => w.events('enemyTelegraph', (q) => q.enemyId === id && q.kind === 'shoot');
/** On to the step on which her first draw begins; its sim time (Infinity: none in `most` s). */
function toDraw(w: Arena, most = 6.5): number {
  w.run(most, undefined, () => {
    if (drawsOf(w).length) return true;
    w.alertAll();
  });
  return drawsOf(w)[0]?.time ?? Infinity;
}

describe('a hip-high cover (0.9 m) does not shelter one who hangs under it, in a battle, at bay', () => {
  for (const [name, under] of [['the cover’s top', 0.9], ['the floor’s edge', 1.8]] as const) {
    it(`hanging from ${name}: she steps up, leans over, warns him for ${ARCHER_AI.climbDraw} s and hits`, T, () => {
      const { w, a } = fight(deck(0.9), lip(under));
      expect(a.view().leanOverBow, 'upright before').toBeUndefined();
      const first = toDraw(w);
      const stood = INNER - a.pos.z;
      const lean = a.view().leanOverBow;
      let through = true;
      w.run(2, undefined, () => {
        if (w.releases(ID).length) return true;
        through &&= a.view().leanOverBow !== undefined;
      });
      const rel = w.releases(ID)[0];
      w.run(0.15);
      const hits = w.arrowHits().length;
      say(`${name}: first draw ${first.toFixed(2)} s, ${stood.toFixed(2)} m from the cover, leanOverBow ${JSON.stringify(lean)}, bow ${JSON.stringify(rel?.p.pos)}, hits ${hits}`);
      expect(first, 'not before she is at bay').toBeGreaterThanOrEqual(1.95);
      expect(first, 'within 4 s of that').toBeLessThanOrEqual(6);
      expect(stood, 'she stepped up to it').toBeLessThanOrEqual(ARCHER_AI.lean.near + EPS);
      expect(lean, 'she leans').toBeDefined();
      expect(through, 'the whole draw').toBe(true);
      expect(drawsOf(w)[0].p.duration).toBe(ARCHER_AI.climbDraw);
      expect(rel, 'she looses').toBeDefined();
      expect(rel.time - first).toBeGreaterThanOrEqual(ARCHER_AI.climbDraw - EPS);
      const from = rel.p.pos as Vec3;
      expect(from.z, 'the arrow starts outside the cover').toBeGreaterThan(OUTER);
      expect(from.y, 'and over its top').toBeGreaterThan(FLOOR + 0.9);
      expect(hits, 'and hits him').toBeGreaterThan(0);
      w.run(0.3);
      expect(a.view().leanOverBow, 'upright after').toBeUndefined();
    });

    it(`hanging from ${name}, he lets go 1.0 s into the draw: nothing within ${ARCHER_AI.holdLeaveGrace} s, and he is not hit`, T, () => {
      const { w, h, a } = fight(deck(0.9), lip(under));
      expect(toDraw(w)).toBeLessThanOrEqual(6);
      w.run(1.3, undefined, () => a.debug().shotT >= 1.0 - EPS);
      expect(a.debug().shot).toBe('draw');
      expect(w.releases(ID).length).toBe(0);
      h.held = false;
      const left = w.sim.time;
      w.run(1.5);
      const rels = w.releases(ID);
      say(`${name}, let go: loosed ${rels.length}, hits ${w.arrowHits().length}, called off ${JSON.stringify(a.aborts)}`);
      expect(w.player.pos.y, 'he fell').toBeLessThan(FLOOR - under - 1);
      for (const r of rels) expect(r.time - left).toBeGreaterThanOrEqual(ARCHER_AI.holdLeaveGrace - EPS);
      expect(w.arrowHits().length, 'not hit').toBe(0);
      expect(a.view().leanOverBow, 'and she stands up again').toBeUndefined();
    });

    it(`hanging from ${name}, he throws a star while she leans: it lands`, T, () => {
      const { w, a } = fight(deck(0.9), lip(under));
      expect(toDraw(w)).toBeLessThanOrEqual(6);
      w.run(0.3);
      expect(a.view().leanOverBow, 'she leans').toBeDefined();
      const to = a.debug().bow!;
      const box = a.bounds();
      expect(box.max.z, 'her box reaches out over the cover').toBeGreaterThan(OUTER);
      const from = at(w.player.pos.x, w.player.pos.y + 1.02, w.player.pos.z);
      const d = dist3(from, to), v = COMBAT.shurikenSpeed / d;
      const hp = a.hp();
      throwShuriken(w.ctx(), w.kit.shuriken, {
        ownerId: w.player.id, faction: 'player', hitKind: 'shuriken', damage: COMBAT.shurikenDamage, pos: from,
        vel: { x: (to.x - from.x) * v, y: (to.y - from.y) * v, z: (to.z - from.z) * v },
      });
      w.run(0.2);
      const landed = w.events('hit', (q) => q.targetId === ID && q.kind === 'shuriken').length;
      say(`${name}, a star from the lip: hits ${landed}, hp ${hp} -> ${a.hp()}`);
      expect(landed, 'it hits her').toBe(1);
      expect(a.hp(), 'and hurts her').toBeLessThan(hp);
      expect(a.view().leanOverBow, 'the draw is broken').toBeUndefined();
      expect(a.bounds().max.z, 'and her box is her own again').toBeLessThan(OUTER);
    });

    it(`a cover of 1.2 m still shelters one hanging from ${name}`, T, () => {
      const { w, a } = fight(deck(1.2), lip(under));
      let leaned = false;
      w.run(10, undefined, () => {
        w.alertAll();
        leaned ||= a.view().leanOverBow !== undefined;
      });
      say(`1.2 m, ${name}: draws ${drawsOf(w).length}`);
      expect(drawsOf(w).length).toBe(0);
      expect(leaned).toBe(false);
    });
  }

  it('he shimmies along the ledge: the aim leads him, and hits', T, () => {
    const { w, h, a } = fight(deck(0.9), lip(1.8, -0.8));
    expect(toDraw(w)).toBeLessThanOrEqual(6);
    h.anim = 'shimmy';
    h.vel = at(1.2, 0, 0);
    let ahead: number | null = null;
    w.run(1.6, undefined, () => {
      const p = a.debug().predicted;
      if (ahead === null && p) ahead = p.x - w.player.pos.x;
      return w.releases(ID).length > 0;
    });
    w.run(0.15);
    say(`shimmy at 1.2 m/s: aimed ${(ahead ?? NaN).toFixed(2)} m ahead, hits ${w.arrowHits().length}`);
    expect(w.releases(ID).length).toBe(1);
    expect(ahead, 'led').toBeGreaterThan(0.2);
    expect(w.arrowHits().length).toBeGreaterThan(0);
  });
});

describe('outside a battle nothing of it runs', () => {
  for (const tag of ['fort-parapet', 'palace-wall'])
    for (const under of [0.9, 1.8])
      it(`${tag}, hanging ${under} m under her floor: she never leans and never draws`, T, () => {
        const { w, a } = fight(deck(0.9, { battle: false, tag }), lip(under));
        let leaned = false;
        w.run(10, undefined, () => {
          w.alertAll();
          leaned ||= a.view().leanOverBow !== undefined;
        });
        say(`${tag}, ${under} m: draws ${drawsOf(w).length}`);
        expect(leaned).toBe(false);
        expect(drawsOf(w).length).toBe(0);
      });

  it('none of the non-battle journey archers is in a battle (13 without garden, 17 on bare buildJourney with garden on)', T, () => {
    const was = WATCH_V2_ON.on;
    WATCH_V2_ON.on = false;
    try {
      const L = buildJourney(1);
      const archers = L.spawns.enemies.filter((e) => e.class === 'archer');
      // With GARDEN_GROUPS_ON: 10 non-palace + 2 Arrow Walk (3012, 3013) + 5 garden posts (3085–3089, pre-placeGardenGroups) = 17.
      expect(archers.length).toBe(GARDEN_GROUPS_ON.on ? 17 : 13);
      expect(archers.filter((e) => battleOf(L, e.groupId)).map((e) => e.id)).toEqual([]);
    } finally {
      WATCH_V2_ON.on = was;
    }
  });
});

describe('the Watch, its lookouts’ front lips', () => {
  it('#2144 to #2149, hanging from the cover’s top and from the floor’s edge', T, () => {
    const was = WATCH_V2_ON.on;
    WATCH_V2_ON.on = true;
    try {
      const L = buildJourney(1);
      const missed: string[] = [];
      let asked = 0;
      for (const id of [2144, 2145, 2146, 2147, 2148, 2149]) {
        const sp = L.spawns.enemies.find((e) => e.id === id)!;
        const gb = sp.guardBox!;
        // (her post lies straight out from the tower's axis, on x or on z)
        const k = Math.abs(sp.pos.x - WATCH_V2.x) > Math.abs(sp.pos.z - WATCH_V2.z) ? 'x' : 'z';
        const s = Math.sign(sp.pos[k] - WATCH_V2[k]);
        const face = s > 0 ? gb.max[k] : gb.min[k], back = s > 0 ? gb.min[k] : gb.max[k];
        for (const under of [0.9, 1.8]) {
          const feet = { ...sp.pos, y: sp.pos.y - under };
          feet[k] = face + s * (WATCH_V2.bay.wall + 0.36);
          const w = arena([structuredClone(sp)], feet, { level: L, player: 'stub' });
          const h = hold(w, feet);
          const a = w.archers[0];
          w.run(0.05);
          let firstAt = Infinity, firstDur = 0, hitAt = Infinity, lean = 0, bowSeenSteps = 0, leanSteps = 0;
          w.run(8, undefined, () => {
            w.alertAll();
            const e = drawsOf(w, id)[0];
            if (e && firstAt === Infinity) { firstAt = e.time; firstDur = Number(e.p.duration); }
            const hh = w.arrowHits()[0];
            if (hh && hitAt === Infinity) hitAt = hh.time;
            const lb = a.view().leanOverBow;
            if (lb !== undefined) {
              lean = 1;
              leanSteps++;
              const eye = { x: h.feet.x, y: h.feet.y + 1.5, z: h.feet.z };
              if (w.sim.physics.lineOfSight(eye, lb)) bowSeenSteps++;
            }
          });
          const rels = w.releases(id).length, hits = w.arrowHits().length;
          const warnToHit = hitAt < Infinity && firstAt < Infinity ? (hitAt - firstAt).toFixed(2) : '-';
          const directPct = leanSteps ? Math.round((100 * bowSeenSteps) / leanSteps) : 0;
          // she can come up to the cover, he is on the battle's ground, and the back of her box is not past the 6 m within which she turns at bay
          const c = { ...sp.pos };
          c[k] = face;
          const reaches = w.sim.physics.querySolids(box3(c.x - 0.05, c.y + 0.1, c.z - 0.05, c.x + 0.05, c.y + 0.8, c.z + 0.05)).some((q) => q.tag === 'watch-bay-cover');
          const inside = onGround(battleOf(L, sp.groupId)!.ground!, h.feet.x, h.feet.z);
          const far = Math.hypot(Math.abs(feet[k] - back) - 0.35, under);
          const due = reaches && inside && far <= ARCHER_AI.battleSilent;
          say(`#${id}, ${under} m under: firstDrawAt=${firstAt.toFixed(2)} dur=${firstDur.toFixed(2)}s warnToHit=${warnToHit}s directBowLOS=${directPct}% rels=${rels} hits=${hits} leanOverBow=${lean.toFixed(2)} (cover reached ${reaches}, on the ground ${inside}, back of her box ${far.toFixed(2)} m off, she ends at ${a.pos.x.toFixed(2)}, ${a.pos.z.toFixed(2)}, ${a.debug().role})`);
          if (!due) continue;
          asked++;
          if (!(firstAt <= 6) || !(lean > 0) || hits === 0) missed.push(`#${id} ${under}: draw ${firstAt.toFixed(2)}, lean ${lean.toFixed(2)}, hits ${hits}`);
        }
      }
      expect(asked, 'bays that must warn and hit').toBeGreaterThan(0);
      expect(missed).toEqual([]);
    } finally {
      WATCH_V2_ON.on = was;
    }
  });
});
