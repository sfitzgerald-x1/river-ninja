// CPU-only tests of the GPU warm-up's state handling (a fake renderer records what the draw saw).
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { exposeAll, warmUp, withExposure, type WarmRenderer } from './warmup';

function world() {
  const scene = new T.Scene();
  const geo = new T.BoxGeometry();
  const mat = new T.MeshBasicMaterial();
  const shown = new T.Mesh(geo, mat);
  const hidden = new T.Mesh(geo, mat);
  hidden.visible = false;
  const unculled = new T.Mesh(geo, mat);
  unculled.frustumCulled = false;
  const group = new T.Group();
  group.visible = false; // a hidden parent: its child must be drawn too
  const child = new T.Mesh(geo, mat);
  group.add(child);
  const empty = new T.InstancedMesh(geo, mat, 8);
  empty.count = 0; // a streamed LOD batch with nothing in view
  const full = new T.InstancedMesh(geo, mat, 8);
  full.count = 3;
  const noSlots = new T.InstancedMesh(geo, mat, 0);
  scene.add(shown, hidden, unculled, group, empty, full, noSlots);
  return { scene, shown, hidden, unculled, group, child, empty, full, noSlots };
}

type State = ReturnType<typeof snapshot>;
function snapshot(w: ReturnType<typeof world>) {
  return {
    visible: [w.shown, w.hidden, w.unculled, w.group, w.child, w.empty, w.full].map((o) => o.visible),
    culled: [w.shown, w.hidden, w.unculled, w.child, w.empty, w.full].map((o) => o.frustumCulled),
    counts: [w.empty.count, w.full.count, w.noSlots.count],
  };
}

function fakeRenderer(onRender?: () => void) {
  const target0 = { name: 'post target' } as unknown as T.WebGLRenderTarget;
  let target: T.WebGLRenderTarget | null = target0;
  let face = 2;
  let mip = 1;
  const programs: unknown[] = [];
  const r = {
    info: { programs },
    compileAsync: async () => {
      programs.push({});
      return new T.Scene();
    },
    getRenderTarget: () => target,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    setRenderTarget: (t: T.WebGLRenderTarget | null, f = 0, m = 0) => {
      target = t;
      face = f;
      mip = m;
    },
    render: () => {
      programs.push({});
      onRender?.();
    },
  };
  return { r: r as unknown as WarmRenderer, target0, state: () => ({ target, face, mip }) };
}

describe('GPU warm-up state handling', () => {
  it('exposes everything for the draw (hidden, culled, empty instance batches) and restores it exactly', async () => {
    const w = world();
    const before: State = snapshot(w);
    const { r, target0, state } = fakeRenderer();
    let during: State | null = null;
    const stats = await warmUp(r, w.scene, new T.PerspectiveCamera(), () => {
      during = snapshot(w);
      r.render(w.scene, new T.PerspectiveCamera());
    });
    expect(during!.visible.every(Boolean)).toBe(true);
    expect(during!.culled.every((c) => c === false)).toBe(true);
    expect(during!.counts).toEqual([1, 3, 0]); // the empty batch drew one instance; full untouched; no slots: none
    expect(snapshot(w)).toEqual(before);
    expect(state()).toEqual({ target: target0, face: 2, mip: 1 });
    expect(stats.batches).toBe(1);
    expect(stats.objects).toBe(7);
    expect(stats.programs).toBe(2);
    expect(stats.drawPrograms).toBe(1);
  });

  it('warms extra scenes into their own targets and restores the renderer target', async () => {
    const w = world();
    const mirror = new T.Scene();
    const reflected = new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial());
    reflected.visible = false;
    mirror.add(reflected);
    const own = { name: 'mirror target' } as unknown as T.WebGLRenderTarget;
    const seen: unknown[] = [];
    const { r, target0, state } = fakeRenderer(() => seen.push([state().target, reflected.visible]));
    const stats = await warmUp(r, w.scene, new T.PerspectiveCamera(), () => r.render(w.scene, new T.PerspectiveCamera()), [{ scene: mirror, target: own }]);
    expect(seen).toEqual([
      [target0, false],
      [own, true],
    ]);
    expect(reflected.visible).toBe(false);
    expect(state()).toEqual({ target: target0, face: 2, mip: 1 });
    expect(stats.extras).toBe(1);
  });

  it('draws once per play-only material state (e.g. the translucent Phase coats) and restores each state', async () => {
    const w = world();
    const coat = new T.ShaderMaterial();
    (w.hidden as T.Mesh).material = coat;
    const before = snapshot(w);
    const seen: boolean[] = [];
    const { r } = fakeRenderer();
    const draw = () => seen.push(coat.transparent);
    const translucent = {
      name: 'phase coats',
      apply: () => void (coat.transparent = true),
      restore: () => void (coat.transparent = false),
    };
    const stats = await warmUp(r, w.scene, new T.PerspectiveCamera(), draw, [], [translucent]);
    expect(seen).toEqual([false, true]); // the normal draw, then the variant's
    expect(coat.transparent).toBe(false);
    expect(snapshot(w)).toEqual(before);
    expect(stats.variants).toBe(1);
    // a variant whose draw throws is restored too
    await expect(
      warmUp(r, w.scene, new T.PerspectiveCamera(), () => {
        if (coat.transparent) throw new Error('lost');
      }, [], [translucent]),
    ).rejects.toThrow('lost');
    expect(coat.transparent).toBe(false);
    expect(snapshot(w)).toEqual(before);
  });

  it('a variant whose apply throws part-way is restored; variants sharing a material end in the original state', async () => {
    const w = world();
    const shared = new T.ShaderMaterial();
    const other = new T.ShaderMaterial();
    (w.hidden as T.Mesh).material = shared;
    (w.shown as T.Mesh).material = other;
    const { r } = fakeRenderer();
    // each variant captures the state BEFORE its apply and restores exactly that
    const variant = (name: string, mats: T.ShaderMaterial[], failAfter?: number) => {
      let saved: [boolean, boolean][] = [];
      return {
        name,
        apply: () => {
          saved = mats.map((m) => [m.transparent, m.depthWrite]);
          mats.forEach((m, i) => {
            if (failAfter !== undefined && i === failAfter) throw new Error(`${name} apply failed`);
            m.transparent = true;
            m.depthWrite = false;
          });
        },
        restore: () => saved.forEach(([t, d], i) => ((mats[i].transparent = t), (mats[i].depthWrite = d))),
      };
    };
    const seen: boolean[][] = [];
    const draw = () => seen.push([shared.transparent, other.transparent]);
    await expect(
      warmUp(r, w.scene, new T.PerspectiveCamera(), draw, [], [variant('first', [shared]), variant('second', [shared, other], 1)]),
    ).rejects.toThrow('second apply failed');
    expect(seen).toEqual([
      [false, false], // the normal draw
      [true, false], // the first variant's
    ]);
    // the second mutated the shared material before throwing: restored, and the first's restore left it original
    expect([shared.transparent, shared.depthWrite, other.transparent, other.depthWrite]).toEqual([false, true, false, true]);
  });

  it('restores all state when the draw throws mid-warm-up', async () => {
    const w = world();
    const before = snapshot(w);
    const { r, target0, state } = fakeRenderer();
    await expect(
      warmUp(r, w.scene, new T.PerspectiveCamera(), () => {
        r.setRenderTarget(null, 0, 0); // the draw switched targets, then failed
        throw new Error('context lost');
      }),
    ).rejects.toThrow('context lost');
    expect(snapshot(w)).toEqual(before);
    expect(state()).toEqual({ target: target0, face: 2, mip: 1 });
  });

  it('restores all state when compile throws synchronously', async () => {
    const w = world();
    const before = snapshot(w);
    const { r, target0, state } = fakeRenderer();
    (r as { compileAsync: unknown }).compileAsync = () => {
      throw new Error('bad shader');
    };
    await expect(warmUp(r, w.scene, new T.PerspectiveCamera(), () => undefined)).rejects.toThrow('bad shader');
    expect(snapshot(w)).toEqual(before);
    expect(state()).toEqual({ target: target0, face: 2, mip: 1 });
  });

  it('restores what it already changed when exposure itself throws part-way', () => {
    const w = world();
    const before = snapshot(w);
    let n = 0;
    const bomb = new T.Object3D();
    Object.defineProperty(bomb, 'visible', {
      get: () => false,
      set: () => {
        if (n++ === 0) throw new Error('setter blew up');
      },
    });
    w.scene.add(bomb); // traversed last: everything before it was already exposed
    expect(() => exposeAll([w.scene])).toThrow('setter blew up');
    expect(snapshot(w)).toEqual(before);
    const { r, target0, state } = fakeRenderer();
    expect(() => withExposure(r, [w.scene], () => 1)).not.toThrow(); // second setter call is fine
    expect(state()).toEqual({ target: target0, face: 2, mip: 1 });
  });

  it('shadow-depth variants: every caster draws once on its own depth material, set as three sets the shared one; restored after', async () => {
    const scene = new T.Scene();
    const tex = new T.Texture();
    const front = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial({ side: T.FrontSide }));
    const leaf = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial({ side: T.DoubleSide, map: tex, alphaTest: 0.4 }));
    const own = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    const ownDepth = new T.MeshDepthMaterial();
    own.customDepthMaterial = ownDepth;
    const nocast = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    for (const m of [front, leaf, own]) m.castShadow = true;
    scene.add(front, leaf, own, nocast);
    const seen: { front?: T.Material; leaf?: T.Material; own?: T.Material; nocast?: T.Material }[] = [];
    const { r } = fakeRenderer(() => seen.push({ front: front.customDepthMaterial, leaf: leaf.customDepthMaterial, own: own.customDepthMaterial, nocast: nocast.customDepthMaterial }));
    const shadowMap = { enabled: true, type: T.PCFSoftShadowMap, needsUpdate: false };
    (r as { shadowMap?: unknown }).shadowMap = shadowMap;
    const cams: T.Camera[] = [];
    const render = r.render.bind(r);
    (r as { render: unknown }).render = (sc: T.Object3D, cam: T.Camera) => {
      cams.push(cam);
      render(sc, cam);
    };
    const cam = new T.PerspectiveCamera();
    const stats = await warmUp(r, scene, cam, () => r.render(scene, cam));
    expect(stats.shadowCasters).toBe(2);
    // after the first shadow-variant draw: one render that sees no lights (a camera on an unused layer), then the
    // shadow-variant draw again (zero-light depth variants: three's shadow pass reads the previous render's lights)
    const darkAt = cams.findIndex((c) => c !== cam && c.layers.mask === (1 << 31) >>> 0);
    expect(darkAt).toBeGreaterThan(0);
    expect(cams.slice(darkAt + 1)).toEqual([cam]);
    // the two shadow-variant draws use DIFFERENT depth materials (a used one would not re-pick for the zero-light state)
    expect(seen[seen.length - 1].front).not.toBe(seen[seen.length - 3].front);
    expect(seen[seen.length - 3].front).toBeDefined();
    const last = seen[seen.length - 1];
    const f = last.front as T.MeshDepthMaterial;
    const l = last.leaf as T.MeshDepthMaterial;
    expect(f.isMeshDepthMaterial && f.depthPacking).toBe(T.BasicDepthPacking); // three's shared depth material's packing (its program key includes it)
    expect(f.side).toBe(T.BackSide); // three's shadow side for a front-sided material
    expect(l.side).toBe(T.DoubleSide);
    expect(l.map).toBe(tex);
    expect(l.alphaTest).toBe(0.4);
    expect(last.own).toBe(ownDepth); // its own depth material is left alone
    expect(last.nocast).toBeUndefined();
    expect(shadowMap.needsUpdate).toBe(true);
    // restored: no temporary depth material stays on any caster
    expect(front.customDepthMaterial).toBeUndefined();
    expect(leaf.customDepthMaterial).toBeUndefined();
    expect(own.customDepthMaterial).toBe(ownDepth);
  });

  it('shadow-depth variants are taken away when that draw throws', async () => {
    const scene = new T.Scene();
    const m = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    m.castShadow = true;
    scene.add(m);
    let n = 0;
    const { r } = fakeRenderer();
    (r as { shadowMap?: unknown }).shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false };
    const draw = () => {
      if (++n === 2) throw new Error('shadow draw failed'); // the first draw is the normal one, the second the shadow variants
    };
    await expect(warmUp(r, scene, new T.PerspectiveCamera(), draw)).rejects.toThrow('shadow draw failed');
    expect(m.customDepthMaterial).toBeUndefined();
  });
});
