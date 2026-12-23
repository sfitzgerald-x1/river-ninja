// For every shot that is being drawn at him there is a warning he can see (the captain, on Sol's beam at 36 m): the glint on her bow, she herself near
// by, or the mark. Over the archers of the user's own map, round each of them, with the game's own physics and chase camera.
import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, GroundSampler } from '../../core/contract';
import { cameraPasses, ThirdPersonCamera } from '../../core/camera';
import { EventBus } from '../../core/events';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { bowOf, OPEN } from '../../render/vfx/farSign';
import { InkVfx } from '../../render/vfx/index';
import { buildJourney } from '../../world/ascent/journey';

afterEach(() => vi.unstubAllGlobals());
const body = (p: Vec3) => box3(p.x - 0.3, p.y + 0.02, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3);
it('wherever an archer of the map draws at him, he sees the glint, or her, or the mark, from the first frame on', () => {
  const paper = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => paper }) });
  const level = buildJourney(1), physics = new PhysicsWorld(level), bus = new EventBus<GameEvents>(), vfx = new InkVfx(), v = new T.Vector3(), q = new T.Vector3(); let t = 1;
  const camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400); vfx.attach(bus); vfx.init(new T.Scene(), camera); vfx.setLevel(level); vfx.setPhysics(physics); vfx.setGroundSampler((() => ({ y: 0, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler);
  const signs = (vfx as unknown as { farSigns: { x: number; y: number; z: number; share: number }[] }), archers = level.spawns.enemies.filter(e => e.class === 'archer'), bad: string[] = [], n = { cases: 0, lanes: 0, inPicture: 0, glint: 0, herself: 0, over: 0, edge: 0 };
  expect(archers.length).toBeGreaterThan(8);
  for (const [w, h] of [[1280, 720], [390, 844]]) { camera.aspect = w / h; camera.updateProjectionMatrix();
    const project = (p: Vec3) => { q.set(p.x, p.y, p.z).project(camera); return { x: (q.x + 1) / 2 * w, y: (1 - q.y) / 2 * h, visible: q.z < 1, scale: 1 }; };
    for (const e of archers) for (const at of [e.pos, ...(w > h ? (e.watch ?? []).slice(0, 2) : [])] as Vec3[]) for (let d = 9; d <= 44; d += 5) for (let k = 0; k < 24; k++) {
      const a = (k + d / 7) * Math.PI / 12, x = at.x + d * Math.sin(a), z = at.z + d * Math.cos(a), feet = new Set([physics.groundHeight(x, z, at.y + 2).y, physics.terrainHeight(x, z)]);
      for (const y of feet) { const p = { x, y, z }; if (!Number.isFinite(y) || Math.hypot(d, y - at.y) > 46 || !physics.isFree(body(p))) continue;
        const flat = Math.hypot(at.x - x, at.z - z), aim = { x: (at.x - x) / flat, z: (at.z - z) / flat }, up = Math.atan2(at.y - y, flat);
        for (const turn of [0, 0.55, -0.55, Math.PI]) { const cam = new ThirdPersonCamera(); cam.snap(p, Math.atan2(aim.x, aim.z) + turn); cam.pitch = Math.min(cam.maxPitch, Math.max(-0.9, up - 0.12)); for (let i = 0; i < 3; i++) cam.follow(p, 1 / 60, physics, { passes: cameraPasses });
          camera.position.set(cam.position.x, cam.position.y, cam.position.z); camera.lookAt(cam.target.x, cam.target.y, cam.target.z); camera.updateMatrixWorld(true);
          const him = { id: 1, kind: 'player', pos: p, vel: { x: 0, y: 0, z: 0 }, yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView, her = { id: e.id, kind: 'ninja', ninjaClass: 'archer', pos: at, vel: { x: 0, y: 0, z: 0 }, yaw: Math.atan2(-aim.x, -aim.z), aim: { x: -aim.x * Math.cos(up), y: -Math.sin(up), z: -aim.z * Math.cos(up) }, anim: 'bowDraw', animProgress: 0.02, telegraph: 'shoot', height: 1.7, hp: 2, maxHp: 2, grounded: true } as unknown as CharacterView;
          vfx.offscreen.clear(); const bow = bowOf(her, { x: 0, y: 0, z: 0 }), chest = { x: at.x, y: at.y + 1.02, z: at.z }; n.cases++; if (physics.lineOfSight(bow, { x, y: y + 1.1, z })) n.lanes++;
          bus.emit('enemyTelegraph', { enemyId: e.id, pos: at, kind: 'shoot', duration: 0.9 });
          for (let i = 0; i < 2; i++) { t += 1 / 60; vfx.update(1 / 60, [him, her], t, []); vfx.drawScreen(paper as unknown as CanvasRenderingContext2D, w, h, t, project as never);
            const framed = (o: Vec3) => { v.set(o.x, o.y, o.z).project(camera); return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; }, depth = -q.set(bow.x, bow.y, bow.z).applyMatrix4(camera.matrixWorldInverse).z, marks = vfx.offscreen.marks.slice(0, vfx.offscreen.shown);
            const glint = signs.farSigns.some(s => framed(s) && s.share > 0.45 * OPEN), herself = depth <= 18 && [bow, chest].some(o => framed(o) && physics.lineOfSight(cam.position, o)), mark = marks.find(m => m.alpha > 0.1 && m.x > 0 && m.x < w && m.y > 0 && m.y < h);
            if (!glint && !herself && !mark) bad.push(`${w}x${h}, archer ${e.id} at ${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}; he at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}, ${d} m, turned ${turn}, frame ${i}${framed(chest) ? ', she is in the picture' : ''}, her bow ${depth.toFixed(2)} m off, the glint's part ${(signs.farSigns[0]?.share / OPEN || 0).toFixed(2)}`);
            if (i === 1) { if (framed(chest)) n.inPicture++; if (glint) n.glint++; else if (herself) n.herself++; else if (mark?.over) n.over++; else if (mark) n.edge++; }
          } } } } }
  console.log(`archers' lanes: ${archers.length} archers, ${n.cases} cases (${n.lanes} with her line free, ${n.inPicture} with her in the picture): the glint ${n.glint}, she herself ${n.herself}, the mark at her place ${n.over}, at the edge ${n.edge}, nothing ${bad.length}`);
  expect(n.lanes).toBeGreaterThan(1000); expect(n.over, 'the fallback is needed on this map').toBeGreaterThan(50); expect(bad.slice(0, 8), `${bad.length} frames of ${2 * n.cases}`).toEqual([]);
}, 300_000);
