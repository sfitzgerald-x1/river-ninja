// A HUNTER HE CANNOT HIT NEVER HOLDS HIM (the Mechanics Lead's ruling on the forest live test's finding: a member turning into
// a shadow blocked him for up to 11 steps after it became untargetable). On every step, for every member with a body, a
// player standing in it is pushed exactly while its view is targetable; another enemy meets it as before.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { separationPush } from '../shared/separation';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';
import { PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const push = (w: B, self: B, other: B) => {
  const ctx = { ...w.sim.context(scriptedInput(), FIXED_DT), actors: [self, other] };
  const keep = { ...self.pos };
  Object.assign(self.pos, { x: other.pos.x + 0.2, y: other.pos.y, z: other.pos.z });
  const p = separationPush(ctx as B, self);
  Object.assign(self.pos, keep);
  return Math.hypot(p.x, p.z) > 0;
};
/** the real player circles among the hunters, sprinting and walking, for `steps` steps */
function wander(steps: number, each: (w: B, n: number) => void) {
  const w = huntWorldReal(huntField().level, at(12, 0, -70), 0, { activation: true }) as B;
  w.player.health.hp = w.player.health.max = 1e6;
  for (let n = 0; n < steps; n++) {
    w.step(scriptedInput(n % 300 < 120 ? ['forward', 'sprint'] : ['forward'], [], [], n / 70));
    each(w, n);
  }
  return w;
}

describe("a hunter he cannot hit has no body for him", () => {
  it('every step, every member with a body: it blocks him if and only if it is targetable, both ways; another enemy still meets it', () => {
    let fading = 0, solid = 0;
    const wrong: string[] = [];
    wander(3600, (w, n) => {
      for (const h of w.hunters as B[]) {
        if (!h.alive() || h.hunterOf() === null || h.huntRole() === 'asleep') continue;
        const untargetable = !!h.view().untargetable;
        const his = push(w, w.player, h), its = push(w, h, w.player);
        if (untargetable) fading++;
        else solid++;
        if (his === untargetable || its === untargetable) wrong.push(`step ${n} #${h.id} untargetable ${untargetable}: blocks him ${his}, he blocks it ${its}`);
        const mate = (w.hunters as B[]).find((q) => q !== h && q.alive() && !q.noBodyContact);
        if (mate && !push(w, mate, h)) wrong.push(`step ${n} #${h.id}: another hunter passes through it`);
      }
    });
    console.log(`[body] member-steps with a body: ${solid} targetable, ${fading} untargetable · wrong ${wrong.length} ${wrong.slice(0, 3).join(' | ')}`);
    expect(solid).toBeGreaterThan(0);
    expect(fading).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  }, 300_000);

  it('nothing else changes: a 60 s fight in which no untargetable member comes within 1 m of him is identical step for step with the rule and without', () => {
    const own = Object.getOwnPropertyDescriptor(PhantomActor.prototype, 'noPlayerContact')!;
    const run = () => {
      const frames: string[] = [];
      let touch = Infinity;
      wander(3600, (w, n) => {
        const p = w.player.pos;
        if (touch === Infinity && (w.hunters as B[]).some((h) => h.alive() && h.view().untargetable && Math.hypot(h.pos.x - p.x, h.pos.z - p.z) < 1.0)) touch = n;
        frames.push(`${p.x},${p.y},${p.z}|${traceOf(w.hunters)}`);
      });
      return { frames, touch };
    };
    const now = run();
    Object.defineProperty(PhantomActor.prototype, 'noPlayerContact', { configurable: true, get: () => false });
    let before: ReturnType<typeof run>;
    try {
      before = run();
    } finally {
      Object.defineProperty(PhantomActor.prototype, 'noPlayerContact', own);
    }
    const d = now.frames.findIndex((f, i) => f !== before.frames[i]);
    console.log(`[body] first step that differs ${d}, first step an untargetable member is within 1 m of him ${Math.min(now.touch, before.touch)}`);
    expect(now.touch).toBe(Infinity); // (the staging: he never meets one here; the row above and the forest's live test do)
    expect(d).toBe(-1);
  }, 300_000);
});
