import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterView, ProjectileView } from '../../core/contract';
import { Stamp, type Batch } from './ink';
import { PeonySpells } from './peony';

function trial() {
  const fx = new PeonySpells(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  const centre = new T.Vector3(0, 1.1, -25), lights = [-1, 0, 1].map(x => new T.Vector3(x, 2, -25));
  scene.userData.sorceressWards = new Map([[1, { centre, lights, radius: 1.25, mirror: centre }]]);
  const marks: { pos: T.Vector3; tile: Stamp; width: number; color: string }[] = [];
  const batch = { add(m: T.Matrix4, color: T.Color, _a: number, tile: Stamp) {
    marks.push({ color: color.getHexString(), pos: new T.Vector3().setFromMatrixPosition(m), tile, width: new T.Vector3().setFromMatrixScale(m).x });
  } } as unknown as Batch;
  function frame(v: Partial<CharacterView> | null, time = 0, shots: ProjectileView[] = []) {
    marks.length = 0;
    fx.draw(batch, camera, scene, v ? [{ id: 1, ninjaClass: 'sorceress', pos: { x: 0, y: 0, z: -25 }, height: 2, hp: 10, ward: 'up', ...v } as CharacterView] : [], shots, time);
    return marks.slice();
  }
  return { frame, fx };
}

describe('Peony Fan', () => {
  it('keeps pink and orange lights distinct without their owners and restores the default ward', () => {
    const { frame } = trial();
    const shot = { id: 5, kind: 'light', pos: { x: 0, y: 2, z: -8 }, vel: { x: 1, y: 0, z: 0 } } as ProjectileView;
    const colors = frame(null, 2, [{ ...shot, sorceressSeason: 'autumn' }, shot]).map(m => m.color);
    expect(colors).toEqual(expect.arrayContaining(['ff8a13', '2b1815', 'fffad6', 'ff429f']));
    expect(frame({ sorceressSeason: 'autumn' }).some(m => m.color === 'f4b442')).toBe(true);
    expect(frame({}).some(m => m.color === 'e1f4ff')).toBe(true);
  });
  it('bursts at departure and gathers petals before the midpoint, even while she is invisible', () => {
    const { frame, fx } = trial();
    const warp = { actorId: 1, phase: 'vanish' as const, from: { x: -4, y: 2, z: -25 }, to: { x: 4, y: 2, z: -25 }, duration: .175 };
    fx.slip(warp, 0);
    const early = frame({ presence: 0 }, .08);
    expect(early.some(m => m.tile === Stamp.Rise && m.pos.x < -2)).toBe(true);
    expect(early.some(m => m.tile === Stamp.Star)).toBe(false);
    const edge = (marks: typeof early) => Math.max(...marks.map(m => m.pos.x));
    expect(edge(early)).toBeGreaterThan(5);
    expect(edge(frame(null, .16))).toBeLessThan(edge(early));
    expect(edge(frame(null, .29))).toBeGreaterThan(4);
    expect(frame(null, .35)).toEqual([]);
    fx.slip(warp, 1); fx.cancelSlip(1); expect(frame(null, 1.1)).toEqual([]);
    fx.slip(warp, 2); fx.clear(); expect(frame(null, 2.1)).toEqual([]);
    fx.slip({ ...warp, duration: 0 }, 3); expect(frame(null, 3)).toEqual([]);
  });
  it('counts the three sockets in launch order, with the casting hand empty after the third release', () => {
    const { frame } = trial();
    const at = (t: number, release = false) => frame({ castPattern: 'lights', castPhase: release ? 'release' : 'charge', castT: t }).filter(q => q.tile === Stamp.Star).map(q => q.pos.x);
    expect(at(0)).toEqual([-1]); expect(at(.7)).toEqual([-1, 0, 1]);
    expect(at(0, true)).toEqual([0, 1]); expect(at(.6 / 1.55, true)).toEqual([1]); expect(at(1, true)).toEqual([]);
  });
  it('opens six distinct lights around the fan and releases alternating petals in threes', () => {
    const { frame } = trial();
    const six = { castPattern: 'lights', lightCount: 6 } as const;
    const stars = (castT: number, release = false) => frame({ ...six, castPhase: release ? 'release' : 'charge', castT }).filter(q => q.tile === Stamp.Star);
    const full = stars(1); expect(full).toHaveLength(6);
    expect(full[0].pos.distanceTo(full[3].pos)).toBeGreaterThan(stars(0)[0].pos.distanceTo(stars(0)[3].pos));
    for (const a of full) for (const b of full) if (a !== b) expect(a.pos.distanceTo(b.pos)).toBeGreaterThan(.9);
    expect(stars(0, true)).toEqual(full.slice(3)); expect(stars(.6 / .95, true)).toHaveLength(0);
  });
  it('burns down in place until recall, then trails the reversed velocity; only the lead has paired sparks', () => {
    const { frame } = trial();
    const light = (nth: number, hangLeft?: number, x = 1, time = 1) => frame(null, time, [{ id: 5, kind: 'light', pos: { x: 0, y: 0, z: -25 }, vel: { x, y: 0, z: 0 }, nth, hangLeft } as ProjectileView]);
    expect(light(2).length).toBeGreaterThan(light(1).length); expect(light(1)).toEqual(light(3));
    const heart = (left: number) => light(2, left, 0).find(q => q.tile === Stamp.Star)!.width;
    expect(heart(.6)).toBeGreaterThan(heart(.3)); expect(heart(.3)).toBeGreaterThan(heart(0)); expect(heart(0)).toBeGreaterThan(0);
    const half = light(1, .3, 0);
    expect(half).not.toEqual(light(1, .3, 0, 1.1));
    expect(half.every(m => Math.abs(m.pos.x) < .5 && m.tile !== Stamp.Seal)).toBe(true);
    for (const x of [-1, 1]) expect(light(1, undefined, x).some(m => m.pos.x * x < -1)).toBe(true);
    expect(frame(null)).toEqual([]);
  });
  it('never closes the last break early or paints the ring on a slip', () => {
    const { frame } = trial();
    const broken = (wardLeft: number) => frame({ ward: 'down', wardLeft }).length;
    expect(broken(3)).toBeLessThan(broken(.01)); expect(broken(.01)).toBeLessThan(frame({}).length);
    expect(frame({ invulnerable: true })).toEqual([]); expect(frame({ hp: 0 })).toEqual([]);
  });
  it('draws in, opens to full reach on release, never on interrupt or reset', () => {
    const { frame, fx } = trial();
    const radius = (v: Partial<CharacterView>, t: number) => Math.max(...frame(v, t).map(q => Math.abs(q.pos.x)));
    const draw = { castPattern: 'burst' as const }, end = { ward: 'down' as const, wardLeft: 3, openLeft: 1.9 };
    expect(radius(draw, 0)).toBeCloseTo(4.5); expect(radius({ ...draw, castT: .95 }, .76)).toBeLessThan(1);
    frame(end, .8); expect(radius(end, .91)).toBeGreaterThan(4.4); expect(radius(end, 1.2)).toBeLessThan(1.3);
    frame(draw, 2); frame({ ward: 'down' }, 2.2); expect(radius(end, 2.3)).toBeLessThan(1.3);
    frame(draw, 3); fx.clear(); frame(end, 3.1); expect(radius(end, 3.2)).toBeLessThan(1.3);
  });
});
