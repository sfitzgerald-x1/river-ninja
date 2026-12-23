// WHAT THE HUD PAINTS, not what the mechanics assume (the lead, 2026-12-22): on every step on which the ronin counts a warning as carried
// by the arrow at the edge of the screen (`carried`), and from the moment he is out of the picture to the end of his lunge, that arrow is
// really painted. Here, because only a POC page may know both sides.
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff } from '../../core/math';
import { arena } from '../../mechanics/archer/testkit';
import { GameEye } from '../../mechanics/combat/fighter';
import { yawToward } from '../../mechanics/shared/targeting';
import type { WandererActor } from '../../mechanics/wanderer';
import { MERGE_ANGLE, OffscreenTells } from '../../render/vfx/offscreen';

/** Others who warn at the same time. His own limit is 3 (`markSure`); EDGE_OTHERS=5 for a HUD that never drops one. */
const CROWD = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.EDGE_OTHERS ?? 3);

describe('the arrow that carries a warning the player looks away from', () => {
  for (const [name, W, H] of [['a 16:9 screen', 1280, 720], ['a phone held upright', 390, 844]] as const) for (const others of [0, CROWD])
    it(`is painted on every step from there to the hit, for the draw and for the cut, ${others} other warnings up at once (${name})`, () => {
      const steps = { drawTell: 0, cutTell: 0, lunge: 0 };
      let carried = 0;
      const begun = { drawTell: 0, cutTell: 0 };
      let cuts = 0;
      const missing: string[] = [];
      for (let n = 0; n < 6; n++) {
        const gap = n % 2 ? 6 : 7;
        const w = arena([{ id: 50 + n * 7, kind: 'ninja', class: 'wanderer', pos: { x: 0, y: 0, z: gap }, yaw: Math.PI, groupId: 9 } as EnemySpawn], { x: 0, y: 0.01, z: 0 });
        const r = w.enemies[0] as WandererActor;
        const hud = new OffscreenTells();
        hud.attach(w.sim.events as never);
        const eye = new GameEye(w.sim.physics, w.player, 0);
        if (W < H || n % 2 === 0) eye.cam.distance = eye.cam.minDistance; // (close up: only there does a man 2 m off leave the picture)
        const lens = new T.PerspectiveCamera(60, W / H, 0.1, 500);
        let counted = false;
        const his = r as unknown as { carried: (c: unknown) => boolean };
        const real = his.carried.bind(r);
        his.carried = (c) => real(c) && (counted = true);
        w.alertAll();
        let tellAt = NaN;
        let was = '';
        for (let k = 0; k < 1200; k++) {
          const p = w.player.pos;
          (w.player as unknown as { health: { hp: number } }).health.hp = 4;
          const tell = was === 'drawTell' || was === 'cutTell' || was === 'lunge';
          const away = tell && w.sim.time - tellAt >= 0.17 - 1e-9;
          // (for the close cut he walks up to him, as a player does)
          const near = n % 2 === 0 && !tell && Math.hypot(r.pos.x - p.x, r.pos.z - p.z) > 2.1;
          const i = eye.see(scriptedInput(near ? ['forward'] : [], [], [], yawToward(p, r.pos) + (away ? ((n % 2 ? (n % 4 < 2 ? 150 : -120) : n % 4 < 2 ? 95 : -95) * Math.PI) / 180 : 0)));
          i.fovY = Math.PI / 3;
          i.aspect = W / H;
          // the others, all round him, who warn without a pause (no view of theirs: the event's own time runs)
          if (k % 24 === 0) for (let o = 0; o < others; o++) w.sim.events.emit('enemyTelegraph', { enemyId: 901 + o, pos: { x: p.x + Math.sin(0.6 + (o * 6.28) / others) * 9, y: 0, z: p.z + Math.cos(0.6 + (o * 6.28) / others) * 9 }, kind: 'slash', duration: 0.45 });
          counted = false;
          const during = was;
          w.sim.step(i, FIXED_DT);
          const now = r.debug().action;
          if (now !== was && (now === 'drawTell' || now === 'cutTell')) {
            tellAt = w.sim.time;
            begun[now]++;
          }
          if (now === 'cut' && was === 'cutTell') cuts++;
          was = now;
          // the frame the player sees after this step
          hud.update(FIXED_DT, w.sim.actors.map((a) => a.view()));
          lens.position.set(i.cameraPos.x, i.cameraPos.y, i.cameraPos.z);
          lens.lookAt(i.cameraPos.x + i.aimDir.x, i.cameraPos.y + i.aimDir.y, i.cameraPos.z + i.aimDir.z);
          lens.updateMatrixWorld();
          hud.layout(W, H, lens, w.player.view());
          if (now !== during || (now !== 'drawTell' && now !== 'cutTell' && now !== 'lunge')) continue;
          const at = new T.Vector3(r.pos.x, r.pos.y + 1.2, r.pos.z);
          const ahead = at.clone().applyMatrix4(lens.matrixWorldInverse).z < 0;
          at.project(lens);
          const outside = !ahead || Math.abs(at.x) > 1.03 || Math.abs(at.y) > 1.03;
          if (counted) carried++;
          if (!counted && !(outside && w.sim.time - tellAt > 0.3)) continue;
          steps[now]++;
          // his bearing on the screen as the HUD has it: ahead is up, his right is right
          const f = Math.atan2(i.aimDir.x, i.aimDir.z);
          const to = angleDiff(f, yawToward(w.player.pos, r.pos));
          const angle = Math.atan2(-Math.cos(to), -Math.sin(to));
          const his1 = hud.marks.slice(0, hud.shown).some((m) => m.alpha > 0.5 && Math.abs(angleDiff(m.angle, angle)) <= MERGE_ANGLE + 1e-6);
          if (!his1) missing.push(`fight ${n}, ${now}, ${(w.sim.time - tellAt).toFixed(2)} s: ${hud.shown} marks at ${hud.marks.slice(0, hud.shown).map((m) => m.angle.toFixed(2)).join(' ')}, his would be at ${angle.toFixed(2)}`);
        }
      }
      console.log(`${name}, ${others} others: out of the picture for ${steps.drawTell} steps of the draw, ${steps.lunge} of its lunge and ${steps.cutTell} of the cut (${begun.drawTell} draws and ${begun.cutTell} cuts begun, ${cuts} of these struck; he counted ${carried}); ${missing.length} without his arrow`);
      if (missing.length) console.log(missing.slice(0, 8).join('\n'));
      expect(steps.drawTell).toBeGreaterThan(30);
      expect(steps.cutTell).toBeGreaterThan(30);
      expect(steps.lunge).toBeGreaterThan(0);
      // (looked at as they begin, then looked away from: he strikes, he does not take them back)
      expect(cuts).toBeGreaterThanOrEqual(begun.cutTell * 0.8);
      expect(missing).toEqual([]);
    }, 120_000);
  // THE DRAW BEGUN UNSEEN (tuning.ts, view.unseen): nothing but the arrow ever told of it
  for (const [name, W, H] of [['a 16:9 screen', 1280, 720], ['a phone held upright', 390, 844]] as const)
    it(`is painted on every step out of the picture of a draw BEGUN UNSEEN, and for 0.75 s at least before the hit, ${CROWD} other warnings up at once (${name})`, () => {
      let begun = 0;
      let away = 0;
      const told: number[] = []; // s of arrow before each hit
      const missing: string[] = [];
      for (let n = 0; n < 12; n++) {
        const w = arena([{ id: 50 + n * 7, kind: 'ninja', class: 'wanderer', pos: { x: 0, y: 0, z: 6 + (n % 3) }, yaw: Math.PI, groupId: 9 } as EnemySpawn], { x: 0, y: 0.01, z: 0 });
        const r = w.enemies[0] as WandererActor;
        const hud = new OffscreenTells();
        hud.attach(w.sim.events as never);
        const eye = new GameEye(w.sim.physics, w.player, Math.PI);
        const lens = new T.PerspectiveCamera(60, W / H, 0.1, 500);
        w.alertAll();
        let mine = false; // the draw under way began unseen
        let tellAt = NaN;
        let painted = 0;
        let log = w.log.length;
        for (let k = 0; k < 1800; k++) {
          const p = w.player.pos;
          (w.player as unknown as { health: { hp: number } }).health.hp = 4;
          // (he stands, and never once looks at him)
          const i = eye.see(scriptedInput([], [], [], yawToward(p, r.pos) + Math.PI));
          i.fovY = Math.PI / 3;
          i.aspect = W / H;
          if (k % 24 === 0) for (let o = 0; o < CROWD; o++) w.sim.events.emit('enemyTelegraph', { enemyId: 901 + o, pos: { x: p.x + Math.sin(0.6 + (o * 6.28) / CROWD) * 9, y: 0, z: p.z + Math.cos(0.6 + (o * 6.28) / CROWD) * 9 }, kind: 'slash', duration: 0.45 });
          const before = r.stats.unseenDraws;
          w.sim.step(i, FIXED_DT);
          const now = r.debug().action;
          if (r.stats.unseenDraws > before) {
            begun++;
            mine = true;
            tellAt = w.sim.time;
            painted = 0;
          }
          for (const e of w.log.slice(log)) if (mine && e.type === 'hit' && e.p.targetId === w.player.id && e.p.kind === 'enemyRush') told.push(painted);
          log = w.log.length;
          if (now !== 'drawTell' && now !== 'lunge') mine = false;
          // the frame the player sees after this step
          hud.update(FIXED_DT, w.sim.actors.map((a) => a.view()));
          lens.position.set(i.cameraPos.x, i.cameraPos.y, i.cameraPos.z);
          lens.lookAt(i.cameraPos.x + i.aimDir.x, i.cameraPos.y + i.aimDir.y, i.cameraPos.z + i.aimDir.z);
          lens.updateMatrixWorld();
          hud.layout(W, H, lens, w.player.view());
          if (!mine) continue;
          const at = new T.Vector3(r.pos.x, r.pos.y + 1.2, r.pos.z);
          const ahead = at.clone().applyMatrix4(lens.matrixWorldInverse).z < 0;
          at.project(lens);
          if (ahead && Math.abs(at.x) <= 1.03 && Math.abs(at.y) <= 1.03) continue; // (in his lunge he runs into the picture)
          away++;
          const to = angleDiff(Math.atan2(i.aimDir.x, i.aimDir.z), yawToward(w.player.pos, r.pos));
          const angle = Math.atan2(-Math.cos(to), -Math.sin(to));
          const his = hud.marks.slice(0, hud.shown).filter((m) => Math.abs(angleDiff(m.angle, angle)) <= MERGE_ANGLE + 1e-6);
          const since = w.sim.time - tellAt;
          if (his.some((m) => m.alpha > 0.5)) painted += FIXED_DT;
          // (it fades in over its first 0.08 s: there from the first step, in full strength soon after)
          if (!his.some((m) => m.alpha > (since < 0.05 ? 0 : 0.5))) missing.push(`fight ${n}, ${now}, ${since.toFixed(2)} s: ${hud.shown} marks at ${hud.marks.slice(0, hud.shown).map((m) => m.angle.toFixed(2)).join(' ')}, his would be at ${angle.toFixed(2)}`);
        }
      }
      console.log(`${name}: ${begun} draws begun unseen, ${away} steps of them out of the picture, ${missing.length} without his arrow; ${told.length} hit him, the arrow up for ${Math.min(...told, 9).toFixed(2)} s before at the least`);
      if (missing.length) console.log(missing.slice(0, 8).join('\n'));
      expect(begun).toBeGreaterThanOrEqual(20);
      expect(told.length, 'they do hit one who stands there').toBeGreaterThan(0);
      for (const t of told) expect(t).toBeGreaterThanOrEqual(0.75 - 1e-6);
      expect(missing).toEqual([]);
    }, 120_000);
});
