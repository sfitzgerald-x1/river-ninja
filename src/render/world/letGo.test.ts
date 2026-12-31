import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { stubCanvas } from '../../perf/headless';
import { buildJourney } from '../../world';
import { FoliageFade } from './foliageFade';
import { GardenShake } from './gardenShake';
import { gardenWoods, type GardenStep } from './gardenWoods';

afterEach(() => vi.unstubAllGlobals());

// The garden's crowns are built one by one and then merged. Whatever lives on after the planting must not keep them.
it('lets the garden’s single crowns go once they are merged', async () => {
  stubCanvas();
  const v8 = await import('node:' + 'v8'), vm = await import('node:' + 'vm');
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc') as () => void;

  const single: WeakRef<T.BufferGeometry>[] = [], set = Map.prototype.set;
  Map.prototype.set = function (key, value) {
    if (key instanceof T.BufferGeometry) single.push(new WeakRef(key));
    return set.call(this, key, value);
  };
  const root = new T.Group(), shake = new GardenShake();
  // (in a function of its own, so that nothing of the planting stays in this one)
  const plant = () => {
    const planting = gardenWoods(buildJourney(1), new FoliageFade(), root, undefined, undefined, shake);
    for (;;) { const { done, value } = planting.next(); if (done) return value as GardenStep; }
  };
  let step: GardenStep;
  try { step = plant(); } finally { Map.prototype.set = set; }
  const drawn = new Set<unknown>();
  root.traverse((o) => { if (o instanceof T.Mesh) drawn.add(o.geometry); });
  expect(single.length).toBeGreaterThan(20);
  expect(drawn.size).toBeGreaterThan(1);

  // (what was made in this turn stays until the next one)
  await new Promise((r) => setTimeout(r, 0));
  gc();
  expect(single.filter((r) => { const g = r.deref(); return g && !drawn.has(g); }).length).toBe(0);

  // and what follows him still works: from far away only the skyline is drawn
  const seen = () => root.children.filter((o) => o.visible).map((o) => o.name === 'Garden far');
  expect(seen().includes(true)).toBe(false);
  step(new T.Vector3(1e5, 0, 1e5));
  expect(seen()).toEqual([true]);
}, 120_000);
