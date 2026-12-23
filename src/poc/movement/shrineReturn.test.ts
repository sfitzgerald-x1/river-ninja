// AFTER A RESUME, WHERE DOES WATER PUT HIM BACK? (the Mechanics Lead, 2026-12-22: a test of mine that set him down in mid-air beside a
// wall may have had him "returned" behind it.) For EVERY shrine of the level, by the game's own resume code: is his resume spot the
// shrine's own, and are his last shore, last safe ground and respawn point that very spot — or one found up to 3 m away, and if so is a
// solid between? Then real play from it: sprints in every direction with jumps, into whatever water is there: every return must be
// within 3 m of ground he has stood on in this life, with no solid in between.   FS   HEADINGS
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { previousShrinePos, resolveResumePose, resumePlayer, resumePoint, shrinesOf } from '../../game/resume';
import { inp } from '../../mechanics/player/testkit';
import { at, env, rig, SEEDS, stands, valley } from '../../mechanics/player/valleyKit';

const HEAD = Number(env.HEADINGS ?? 48);
describe('a resume at a shrine, then water', () => {
  for (const seed of SEEDS) it(`seed ${seed}: the return is never behind a wall`, () => {
    const L = valley(seed), { sim, p } = rig(L, true), ph = sim.physics, shrines = shrinesOf(L), bad: string[] = [], rows: string[] = []; expect(shrines.length, 'shrines').toBeGreaterThan(3); let back: { pos: Vec3; reason: string }[] = []; sim.events.on('playerReturned', (e) => back.push({ pos: { ...e.pos }, reason: e.reason })); let returns = 0; const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
    const between = (a: Vec3, b: Vec3): boolean => { const y = Math.max(a.y, b.y) + 0.9, n = Math.max(1, Math.ceil(flat(a, b) / 0.05)); for (let i = 0; i <= n; i++) { const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n; if (L.solids.some((s) => s.box.max.y > y + 0.6 && s.box.min.y < y && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z)) return true; } return false; };
    for (const c of shrines) { const point = resumePoint(L, c.id, { pos: L.spawns.player, yaw: L.spawns.playerYaw }), res = resolveResumePose(ph, point, null, L.spawns.player, previousShrinePos(L, c.id)); resumePlayer(p, res.pos, sim.context(emptyInput(), FIXED_DT)); const M = p.motor as unknown as { shore: Vec3; lastSafe: Vec3 }, R0 = (p as unknown as { respawnPoint: Vec3 }).respawnPoint, off = Math.max(flat(M.shore, res.pos), flat(M.lastSafe, res.pos), flat(R0, res.pos)), moved = flat(res.pos, c.pos);
      if (res.source !== 'point') bad.push(`${c.name}: resumes at the ${res.source}`); if (off > 0.05) bad.push(`${c.name}: anchors ${off.toFixed(2)} m from where he stands`); if (moved > 0.05) bad.push(`${c.name}: ITS OWN SPOT FAILS, he resumes ${moved.toFixed(2)} m away at ${at(res.pos)}${between(c.pos, res.pos) ? ', A SOLID BETWEEN' : ', nothing between'}`);
      let mine = 0, far = 0; for (let h = 0; h < HEAD; h++) { resumePlayer(p, res.pos, sim.context(emptyInput(), FIXED_DT)); back = []; const yaw = (h / HEAD) * Math.PI * 2, trail: Vec3[] = [{ ...p.pos }]; for (let k = 0; k < 480; k++) { const pr: Action[] = k % (31 + (h % 5) * 11) === 12 ? ['jump'] : []; sim.step(inp({ yaw, down: ['forward', 'sprint', ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: pr }), FIXED_DT); for (const b of back.splice(0)) { mine++; returns++; const n = trail.reduce((m, q) => (flat(q, b.pos) < flat(m, b.pos) ? q : m)), d = flat(n, b.pos); far = Math.max(far, d); if (d > 3.05 || between(n, b.pos)) bad.push(`${c.name}, heading ${yaw.toFixed(2)}: returned (${b.reason}) to ${at(b.pos)}, ${d.toFixed(2)} m from ground he stood on${between(n, b.pos) ? ', A SOLID BETWEEN' : ''}`); } if (stands(p)) trail.push({ ...p.pos }); } }
      rows.push(`${c.name ?? c.id} ${at(c.pos)}: resumes ${moved.toFixed(2)} m from it (${res.source}), anchors ${off.toFixed(2)} m off; ${HEAD} sprints, returned by water or hazard ${mine}${mine ? `, at most ${far.toFixed(2)} m from ground he stood on` : ''}`); }
    console.log(`SHRINES seed ${seed}: ${shrines.length}; returns in all ${returns}\n  ${rows.join('\n  ')}\nSHRINES ANSWER: ${bad.length ? bad.slice(0, 20).join('\n  ') : 'every anchor is the resume spot itself; no return behind a solid'}`); expect(returns, 'CONTROL: some sprints do end in boundary water').toBeGreaterThan(0); expect(bad).toEqual([]);
  }, 1_800_000);
});
