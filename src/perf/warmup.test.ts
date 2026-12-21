// CPU-only tests of the GPU warm-up's state handling (a fake renderer records what the draw saw).
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { disposeShadowWarmSets, exposeAll, exposeShadowVariants, ShadowWarmSet, warmUp, withExposure, type WarmRenderer } from './warmup';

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
    const seen: { front?: T.Material; leaf?: T.Material; own?: T.Material; nocast?: T.Material; needs: boolean }[] = [];
    const { r } = fakeRenderer(() => seen.push({ front: front.customDepthMaterial, leaf: leaf.customDepthMaterial, own: own.customDepthMaterial, nocast: nocast.customDepthMaterial, needs: shadowMap.needsUpdate }));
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
    expect(shadowMap.needsUpdate).toBe(false); // the caller's flag, as it left it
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
  /** three's program bookkeeping, as far as the warm-up touches it: a material acquires a program (use count +1) the
   *  first time it draws a caster of a given kind, and releases it (−1) when disposed (WebGLPrograms / WebGLRenderer). */
  function programModel(casters: T.Object3D[]) {
    const used = new Map<string, number>();
    const held = new Map<T.Material, Set<string>>();
    const kind = (o: T.Object3D, m: T.Material) => `${(o as T.InstancedMesh).isInstancedMesh ? 'inst' : 'mesh'}|${m.side}|${(m as T.MeshDepthMaterial).map ? 'map' : ''}`;
    return {
      used,
      draw() {
        for (const o of casters) {
          const m = o.customDepthMaterial;
          if (!m) continue;
          const k = kind(o, m);
          let h = held.get(m);
          if (!h) {
            held.set(m, (h = new Set()));
            m.addEventListener('dispose', () => {
              for (const kk of h!) used.set(kk, used.get(kk)! - 1);
              held.delete(m);
            });
          }
          if (!h.has(k)) {
            h.add(k);
            used.set(k, (used.get(k) ?? 0) + 1);
          }
        }
      },
      counts: () => [...used.values()].sort(),
    };
  }

  it('a second warm-up reuses its depth materials: program use counts do not grow (Sol, #453); disposeShadowWarmSets releases them', async () => {
    const scene = new T.Scene();
    const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    box.castShadow = true;
    const light = new T.DirectionalLight();
    light.castShadow = true;
    scene.add(box, light);
    const model = programModel([box]);
    const mats: T.Material[] = [];
    const { r } = fakeRenderer(() => {
      model.draw();
      if (box.customDepthMaterial) mats.push(box.customDepthMaterial);
    });
    (r as { shadowMap?: unknown }).shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: true };
    const cam = new T.PerspectiveCamera();
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    const first = model.counts();
    const firstMats = mats.splice(0);
    expect(firstMats.length).toBe(2); // the lit and the zero-light shadow-variant draws
    expect(new Set(firstMats).size).toBe(2);
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    expect(mats).toEqual(firstMats); // the same two materials, in the same roles
    expect(model.counts()).toEqual(first); // no use count grew
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    expect(model.counts()).toEqual(first);
    // teardown: every warm material disposed (its programs released); the next warm-up starts a new set
    let disposed = 0;
    for (const m of firstMats) m.addEventListener('dispose', () => disposed++);
    disposeShadowWarmSets(r);
    expect(disposed).toBe(2);
    expect(model.counts().every((n) => n === 0)).toBe(true);
    mats.length = 0;
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    expect(mats.some((m) => firstMats.includes(m))).toBe(false);
    expect(model.counts()).toEqual(first);
  });

  it('casters with the same depth state share one warm material; past its bound a caster is skipped, not leaked', async () => {
    const scene = new T.Scene();
    const tex = new T.Texture();
    const a = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    const b = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial()); // same depth state as a
    const c = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: T.DoubleSide }));
    for (const m of [a, b, c]) m.castShadow = true;
    scene.add(a, b, c);
    const seen: [T.Material | undefined, T.Material | undefined, T.Material | undefined][] = [];
    const { r } = fakeRenderer(() => seen.push([a.customDepthMaterial, b.customDepthMaterial, c.customDepthMaterial]));
    (r as { shadowMap?: unknown }).shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false };
    const cam = new T.PerspectiveCamera();
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    const lit = seen.find((x) => x[0])!;
    expect(lit[0]).toBe(lit[1]);
    expect(lit[2]).not.toBe(lit[0]);
    disposeShadowWarmSets(r);
    // the bound: a set of one keeps its first state, skips (counts) the second, and disposes what it made
    const set = new ShadowWarmSet(1);
    const stats = { casters: 0, skipped: 0 };
    const undo = exposeShadowVariants([scene], T.PCFShadowMap, stats, set);
    expect(stats).toEqual({ casters: 2, skipped: 1 });
    expect(a.customDepthMaterial).toBe(b.customDepthMaterial);
    expect(c.customDepthMaterial).toBeUndefined();
    const made = a.customDepthMaterial!;
    undo();
    let gone = 0;
    made.addEventListener('dispose', () => gone++);
    set.dispose();
    expect(gone).toBe(1);
    expect(set.size).toBe(0);
  });

  it('shadow update flags come back as the caller left them after a warm-up; on-demand lights are held still during it (Sol, #453)', async () => {
    const scene = new T.Scene();
    const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    box.castShadow = true;
    const sun = new T.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.needsUpdate = true; // auto-updating, and an update asked for
    const lamp = new T.SpotLight();
    lamp.castShadow = true;
    lamp.shadow.autoUpdate = false; // on demand, an update pending
    lamp.shadow.needsUpdate = true;
    const torch = new T.PointLight();
    torch.castShadow = true;
    torch.shadow.autoUpdate = false; // on demand, nothing pending (frozen)
    torch.shadow.needsUpdate = false;
    scene.add(box, sun, lamp, torch);
    const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: true, autoUpdate: true };
    const during: [boolean, boolean][] = [];
    const { r } = fakeRenderer(() => {
      if (box.customDepthMaterial) during.push([lamp.shadow.needsUpdate, torch.shadow.needsUpdate]);
    });
    (r as { shadowMap?: unknown }).shadowMap = shadowMap;
    const cam = new T.PerspectiveCamera();
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    expect(during).toEqual([[false, false], [false, false]]); // both shadow-variant draws ran with every on-demand light held
    expect(shadowMap.needsUpdate).toBe(true);
    expect(shadowMap.autoUpdate).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
    expect(lamp.shadow.needsUpdate).toBe(true); // its pending update is still pending, for the game's next frame
    expect(lamp.shadow.autoUpdate).toBe(false);
    expect(torch.shadow.needsUpdate).toBe(false);
    expect(torch.shadow.autoUpdate).toBe(false);
    disposeShadowWarmSets(r);
  });

  it('shadow update flags come back when a shadow-variant draw throws (Sol, #453)', async () => {
    const scene = new T.Scene();
    const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    box.castShadow = true;
    const sun = new T.DirectionalLight();
    sun.castShadow = true;
    const lamp = new T.SpotLight();
    lamp.castShadow = true;
    lamp.shadow.autoUpdate = false;
    lamp.shadow.needsUpdate = true; // on demand, pending
    scene.add(box, sun, lamp);
    const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: true, autoUpdate: true };
    const { r } = fakeRenderer();
    (r as { shadowMap?: unknown }).shadowMap = shadowMap;
    let n = 0;
    const draw = () => {
      if (++n === 2) throw new Error('shadow draw failed'); // the first draw is the normal one, the second the shadow variants
    };
    await expect(warmUp(r, scene, new T.PerspectiveCamera(), draw)).rejects.toThrow('shadow draw failed');
    expect(shadowMap.needsUpdate).toBe(true);
    expect(shadowMap.autoUpdate).toBe(true);
    expect(lamp.shadow.needsUpdate).toBe(true);
    expect(lamp.shadow.autoUpdate).toBe(false);
    expect(box.customDepthMaterial).toBeUndefined();
    disposeShadowWarmSets(r);
  });

  /** A fake renderer whose renders behave like three's shadow pass: it runs when the map auto-updates or one is asked
   *  for, and clears the map's flag and the flag of every light it served in the scene drawn. */
  function shadowingRenderer(shadowMap: { enabled: boolean; type: T.ShadowMapType; needsUpdate: boolean; autoUpdate: boolean }) {
    const { r } = fakeRenderer();
    (r as { shadowMap?: unknown }).shadowMap = shadowMap;
    (r as { render: unknown }).render = (sc: T.Object3D) => {
      const sm = (r as { shadowMap: typeof shadowMap }).shadowMap;
      if (!(sm.autoUpdate || sm.needsUpdate)) return;
      sm.needsUpdate = false;
      sc.traverse((o) => {
        const l = o as T.DirectionalLight;
        if (l.isLight && l.shadow && (l.shadow.autoUpdate || l.shadow.needsUpdate)) l.shadow.needsUpdate = false;
      });
    };
    return r;
  }

  it('a shadow light in an EXTRA warm scene gets its flags back, after success and after a throw (Sol, #453)', async () => {
    for (const fail of [false, true]) {
      const scene = new T.Scene();
      const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
      box.castShadow = true;
      scene.add(box);
      const mirror = new T.Scene(); // e.g. a pond's mirror scene, with its own on-demand shadow light
      const lamp = new T.SpotLight();
      lamp.castShadow = true;
      lamp.shadow.autoUpdate = false;
      lamp.shadow.needsUpdate = true; // an update its owner asked for
      mirror.add(lamp, new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial()));
      const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: true };
      const r = shadowingRenderer(shadowMap);
      const cam = new T.PerspectiveCamera();
      let n = 0;
      const draw = () => {
        if (fail && ++n === 2) throw new Error('shadow draw failed'); // after the extra scene's draw
        r.render(scene, cam);
      };
      const run = warmUp(r, scene, cam, draw, [{ scene: mirror, target: null }]);
      if (fail) await expect(run).rejects.toThrow('shadow draw failed');
      else await run;
      expect(lamp.shadow.needsUpdate).toBe(true);
      expect(lamp.shadow.autoUpdate).toBe(false);
      disposeShadowWarmSets(r);
    }
  });

  it('a context restore during compile (a NEW renderer.shadowMap) still ends with the caller flags on the live map (Sol, #453)', async () => {
    const scene = new T.Scene();
    const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    box.castShadow = true;
    scene.add(box);
    const before = { enabled: true, type: T.PCFShadowMap, needsUpdate: true, autoUpdate: false }; // on demand, an update asked for
    const r = shadowingRenderer(before);
    const compile = r.compileAsync.bind(r);
    (r as { compileAsync: unknown }).compileAsync = async (...a: Parameters<typeof r.compileAsync>) => {
      const out = compile(...a);
      // as three on webglcontextrestored: a new WebGLShadowMap (its defaults), the game's settings re-applied
      (r as { shadowMap: unknown }).shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: true };
      return out;
    };
    const cam = new T.PerspectiveCamera();
    await warmUp(r, scene, cam, () => r.render(scene, cam));
    const live = (r as { shadowMap: typeof before }).shadowMap;
    expect(live).not.toBe(before);
    expect(live.needsUpdate).toBe(true); // the requested update is still pending on the map that will draw
    expect(live.autoUpdate).toBe(false);
    expect(before.needsUpdate).toBe(true);
    disposeShadowWarmSets(r);
  });

  /** As three's shadow pass, with each light's map CONTENTS modelled: a pass runs when the renderer's map is live
   *  (autoUpdate, or an update pending), and redraws each live light's map with the casters visible at that moment. */
  function bakingRenderer(shadowMap: { enabled: boolean; type: T.ShadowMapType; needsUpdate: boolean; autoUpdate: boolean }) {
    const baked = new Map<T.Light, string[]>();
    const { r } = fakeRenderer();
    (r as { shadowMap?: unknown }).shadowMap = shadowMap;
    (r as { render: unknown }).render = (sc: T.Object3D) => {
      if (!(shadowMap.autoUpdate || shadowMap.needsUpdate)) return;
      shadowMap.needsUpdate = false;
      const lights: T.DirectionalLight[] = [];
      sc.traverse((o) => {
        if ((o as T.Light).isLight && (o as T.DirectionalLight).shadow) lights.push(o as T.DirectionalLight);
      });
      for (const l of lights) {
        if (!(l.shadow.autoUpdate || l.shadow.needsUpdate)) continue;
        const casters: string[] = [];
        sc.traverseVisible((o) => {
          if (o.castShadow && (o as T.Mesh).isMesh) casters.push(o.name);
        });
        baked.set(l, casters.sort());
        l.shadow.needsUpdate = false;
      }
    };
    return { r, baked };
  }

  it('a FROZEN shadow map keeps its contents: no hidden caster is baked into it by the warm-up (Sol, #453)', async () => {
    for (const mapFrozen of [true, false]) {
      for (const fail of [false, true]) {
        const scene = new T.Scene();
        const floor = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
        floor.name = 'floor';
        floor.castShadow = true;
        const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
        box.name = 'box';
        box.castShadow = true;
        box.visible = false; // hidden: its shadow must never show
        const sun = new T.DirectionalLight();
        sun.castShadow = true;
        scene.add(floor, box, sun);
        const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: true };
        const { r, baked } = bakingRenderer(shadowMap);
        const cam = new T.PerspectiveCamera();
        r.render(scene, cam); // the game's frame: the sun's map holds the floor only
        expect(baked.get(sun)).toEqual(['floor']);
        // then the caller freezes the sun's shadow (and, in one case, the whole map)
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = false;
        if (mapFrozen) shadowMap.autoUpdate = false;
        let n = 0;
        const draw = () => {
          if (fail && ++n === 2) throw new Error('draw failed');
          r.render(scene, cam);
        };
        await warmUp(r, scene, cam, draw).catch(() => undefined);
        r.render(scene, cam); // the next game frame
        expect(baked.get(sun)).toEqual(['floor']); // unchanged: no hidden box in the frozen map
        expect(box.visible).toBe(false);
        disposeShadowWarmSets(r);
      }
    }
  });

  it('an AUTO-UPDATING sun (as the game has) is still warmed, and the frame after redraws its map without the hidden caster', async () => {
    const scene = new T.Scene();
    const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    box.name = 'box';
    box.castShadow = true;
    box.visible = false;
    const floor = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
    floor.name = 'floor';
    floor.castShadow = true;
    const sun = new T.DirectionalLight();
    sun.castShadow = true;
    scene.add(floor, box, sun);
    const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: true };
    const { r, baked } = bakingRenderer(shadowMap);
    const cam = new T.PerspectiveCamera();
    const stats = await warmUp(r, scene, cam, () => r.render(scene, cam));
    expect(stats.shadowCasters).toBe(2); // warmed (the hidden box exposed for it)
    r.render(scene, cam);
    expect(baked.get(sun)).toEqual(['floor']); // the next frame redraws the map as the game sees it
    disposeShadowWarmSets(r);
  });

  it('an ON-DEMAND map with an update pending is never drawn into: a hidden caster cannot persist (Sol, #453 repro)', async () => {
    for (const fail of [false, true]) {
      for (const which of ['renderer', 'light'] as const) {
        const scene = new T.Scene();
        const floor = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
        floor.name = 'floor';
        floor.castShadow = true;
        const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
        box.name = 'box';
        box.castShadow = true;
        box.visible = false;
        const sun = new T.DirectionalLight();
        sun.castShadow = true;
        scene.add(floor, box, sun);
        const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: true };
        const { r, baked } = bakingRenderer(shadowMap);
        const cam = new T.PerspectiveCamera();
        r.render(scene, cam); // the game's frame: floor only
        // on demand with an update pending (the whole renderer map, or only the sun's)
        if (which === 'renderer') {
          shadowMap.autoUpdate = false;
          shadowMap.needsUpdate = true;
        }
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = true;
        let n = 0;
        await warmUp(r, scene, cam, () => {
          if (fail && ++n === 2) throw new Error('draw failed');
          r.render(scene, cam);
        }).catch(() => undefined);
        // another shadowed pass consumes the renderer's pending update first (a separate scene with its own light)…
        const other = new T.Scene();
        const lamp = new T.DirectionalLight();
        lamp.castShadow = true;
        other.add(lamp);
        r.render(other, cam);
        // …then the main scene, twice
        r.render(scene, cam);
        r.render(scene, cam);
        expect(baked.get(sun)).toEqual(['floor']);
        disposeShadowWarmSets(r);
      }
    }
  });


  it('an update the caller asks for WHILE the compile is pending is kept, on success and on rejection (Sol, #453)', async () => {
    for (const which of ['renderer', 'light'] as const) {
      for (const fail of [false, true]) {
        const scene = new T.Scene();
        const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
        box.castShadow = true;
        const sun = new T.DirectionalLight();
        sun.castShadow = true;
        scene.add(box, sun);
        const shadowMap = { enabled: true, type: T.PCFShadowMap, needsUpdate: false, autoUpdate: which === 'light' };
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = false;
        const r = shadowingRenderer(shadowMap);
        let settle!: (ok: boolean) => void;
        (r as { compileAsync: unknown }).compileAsync = () =>
          new Promise<T.Object3D>((res, rej) => {
            settle = (ok) => (ok ? res(scene) : rej(new Error('compile failed')));
          });
        const cam = new T.PerspectiveCamera();
        const run = warmUp(r, scene, cam, () => r.render(scene, cam));
        await Promise.resolve();
        // the game asks for a shadow update while the compile is in flight
        if (which === 'renderer') shadowMap.needsUpdate = true;
        sun.shadow.needsUpdate = true;
        settle(!fail);
        if (fail) await expect(run).rejects.toThrow('compile failed');
        else await run;
        if (which === 'renderer') expect(shadowMap.needsUpdate).toBe(true);
        expect(sun.shadow.needsUpdate).toBe(true);
        expect(sun.shadow.autoUpdate).toBe(false);
        expect(shadowMap.autoUpdate).toBe(which === 'light');
        disposeShadowWarmSets(r);
      }
    }
  });

  it('a replacement map own request stays its own (never copied back to the retired map); an entry request carries forward (Sol, #453)', async () => {
    for (const entryPending of [false, true]) {
      for (const fail of [false, true]) {
        const scene = new T.Scene();
        const box = new T.Mesh(new T.BoxGeometry(), new T.MeshLambertMaterial());
        box.castShadow = true;
        const sun = new T.DirectionalLight();
        sun.castShadow = true;
        scene.add(box, sun);
        const original = { enabled: true, type: T.PCFShadowMap, needsUpdate: entryPending, autoUpdate: false }; // on demand
        const r = shadowingRenderer(original);
        let settle!: (ok: boolean) => void;
        (r as { compileAsync: unknown }).compileAsync = () =>
          new Promise<T.Object3D>((res, rej) => {
            settle = (ok) => (ok ? res(scene) : rej(new Error('compile failed')));
          });
        const cam = new T.PerspectiveCamera();
        const run = warmUp(r, scene, cam, () => r.render(scene, cam));
        await Promise.resolve();
        // a context restore mid-compile: a new map (as three's, the flags carried forward from the held original)
        const replacement = { enabled: true, type: T.PCFShadowMap, needsUpdate: original.needsUpdate, autoUpdate: original.autoUpdate };
        (r as { shadowMap: unknown }).shadowMap = replacement;
        if (!entryPending) replacement.needsUpdate = true; // the game asks the NEW map only
        settle(!fail);
        if (fail) await expect(run).rejects.toThrow('compile failed');
        else await run;
        expect([original.needsUpdate, replacement.needsUpdate]).toEqual(entryPending ? [true, true] : [false, true]);
        expect(replacement.autoUpdate).toBe(false);
        disposeShadowWarmSets(r);
      }
    }
  });
});
