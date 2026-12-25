import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectAffectedFast as selectFromInventory } from './affected-fast.mjs';

const battleRest = 'src/mechanics/phantom/battleRest.test.ts';
const garrisonSleep = 'src/mechanics/shared/garrisonSleep.test.ts';
const sleepCases = [battleRest, garrisonSleep];
const journeyImport = 'import "../../world/ascent/journey";';
const watchMapProofs = [
  'src/mechanics/phantom/loneguard.test.ts', 'src/mechanics/sorcerer/highFloor.test.ts', 'src/mechanics/sorcerer/watchGallery.test.ts',
];
// Keep the existing selector fixtures focused, but supply the new required proofs to their synthetic inventories.
const selectAffectedFast = (tests, changed, paths, read) => selectFromInventory(
  [...tests, ...sleepCases], changed, [...paths, ...sleepCases], (path) => sleepCases.includes(path) ? journeyImport : read(path),
).filter((path) => !sleepCases.includes(path));

const modules = {
  'src/move/run.ts': '',
  'src/move/jump.test.ts': '',
  'src/boss/index.ts': 'export { start } from "../move/run.js";',
  'src/mechanics/boss/reviewer/resume3Review.test.ts': '',
  'src/mechanics/boss/reviewer/unrelated.test.ts': '',
  'src/boss/warn.test.ts': '',
  'src/fort/door.ts': 'const load = () => import("../boss");',
  'src/fort/close.test.ts': '',
  'src/boss/direct.test.ts': 'import { start } from "../move/run.js";',
  'src/boss/computed.test.ts': 'const x = import(input);',
  'src/world/ascent/journey.ts': '',
  'src/world/journey/sakuraScene.ts': '',
  'src/world/journey/sakuraScene.test.ts': '',
  'src/world/journey/summerScene.test.ts': 'import "../ascent/journey";',
  'src/world/journey/budget.measure.test.ts': '',
  'src/world/journey/checkpointRoom.test.ts': 'import "../ascent/journey";',
  'src/world/sakuraBank.ts': '',
  'src/level/types.ts': 'export type { Level } from "../world/ascent/journey";',
  'src/level/tiny.ts': 'import type { Level } from "./types"; export const tiny = {};',
  'src/level/tiny.test.ts': 'import { tiny } from "./tiny"; import { type Level } from "../world/ascent/journey"; import "../move/run";',
  'src/level/fixture.ts': 'export { buildJourney } from "../world/ascent/journey";',
  'src/level/full.test.ts': 'import "../move/run"; import "./fixture";',
  'src/outside/directWorld.test.ts': 'import "../world/journey/sakuraScene";',
  'src/game/sakuraFence.test.ts': 'import "../world/journey/sakuraScene"; import "../world/ascent/journey";',
  'src/game/unrelated.test.ts': '',
  'src/render/world.ts': 'import type { Feet } from "../move/run";',
  'src/render/directType.test.ts': 'import type { Feet } from "../move/run";',
  'src/render/paint.test.ts': '',
  'src/other/world.test.ts': '',
  'src/raw/main.test.ts': 'import.meta.glob(["../move/**/*.ts", "!../move/**/*.test.ts"], { query: "?raw" });',
  'src/files/model.test.ts': 'const path = `../../public/nature/${name}.glb`; new URL(path, import.meta.url);',
  'src/loader/html.test.ts': 'import html from "../../game.html?raw";',
  'src/loader/builtins.test.ts': 'import("node:" + "fs/promises"); import(/* @vite-ignore */ "node:fs" as string);',
  'public/nature/tree.glb': '',
};
const files = Object.keys(modules);
const tests = files.filter((file) => file.endsWith('.test.ts'));
const select = (...changed) => selectAffectedFast(tests, changed, files, (file) => modules[file]).sort();

test('a changed module runs its folder and direct test importers, not other importers’ folders', () => {
  assert.deepEqual(select('src/move/run.ts'), ['src/boss/direct.test.ts', 'src/level/tiny.test.ts', 'src/move/jump.test.ts', 'src/raw/main.test.ts', 'src/render/directType.test.ts']);
  assert.deepEqual(select('src/move/jump.test.ts'), ['src/move/jump.test.ts']);
});

test('full-world imports do not select their tests; their own changes still do', () => {
  assert.ok(!select('src/move/run.ts').includes('src/level/full.test.ts'));
  assert.ok(select('src/move/run.ts').includes('src/level/tiny.test.ts'));
  assert.deepEqual(select('src/level/fixture.ts'), ['src/level/full.test.ts', 'src/level/tiny.test.ts']);
});

test('world changes keep relevant own-folder tests, not outside imports, measurements, or known other seasons', () => {
  assert.deepEqual(select('src/world/journey/summerScene.test.ts'), ['src/world/journey/summerScene.test.ts']);
  assert.deepEqual(select('src/world/journey/sakuraScene.test.ts'), ['src/world/journey/sakuraScene.test.ts']);
});

test('a Sakura route edit selects its one named cross-folder proof, even though it builds Journey', () => {
  assert.deepEqual(select('src/world/journey/sakuraScene.ts'), [
    'src/game/sakuraFence.test.ts', 'src/world/journey/sakuraScene.test.ts',
  ]);
  assert.deepEqual(select('src/world/sakuraGround.ts'), ['src/game/sakuraFence.test.ts']);
  assert.deepEqual(select('src/world/sakuraBank.ts'), ['src/game/sakuraFence.test.ts']);
  assert.throws(() => selectAffectedFast(tests.filter((file) => file !== 'src/game/sakuraFence.test.ts'),
    ['src/world/journey/sakuraScene.ts'], files, (file) => modules[file]), /missing watched fast proof: src\/game\/sakuraFence\.test\.ts/);
});

test('exact Watch map inputs select the three real-Journey proofs and no other mechanics files', () => {
  const watchProofs = watchMapProofs;
  const fixture = { ...modules, ...Object.fromEntries(watchProofs.map((file) => [file, 'import "../../world/ascent/journey";'])) };
  const paths = Object.keys(fixture);
  const cases = paths.filter((file) => file.endsWith('.test.ts'));
  const pick = (...changed) => selectAffectedFast(cases, changed, paths, (file) => fixture[file]).sort();
  const watch = 'src/world/journey/watchV2On.ts';
  assert.deepEqual(pick(watch, 'src/world/journey/watchV2.ts', 'src/world/journey/watchV2Fight.ts', 'src/world/relief.ts')
    .filter((file) => file.startsWith('src/mechanics/')), watchProofs);
  assert.deepEqual(pick('src/world/journey/sakuraScene.ts', 'src/world/ascent/journey.ts'), [
    'src/game/sakuraFence.test.ts', ...watchProofs, 'src/world/journey/sakuraScene.test.ts',
  ]);
  for (const path of [watch, 'src/world/journey/watchV2.ts', 'src/world/journey/watchV2Fight.ts',
    'src/world/journey/watchV2Woods.ts', 'src/world/watchCrags.ts', 'src/world/relief.ts',
    'src/world/journey/leg4.ts', 'src/world/ascent/journey.ts']) {
    assert.deepEqual(pick(path).filter((file) => watchProofs.includes(file)), watchProofs, path);
  }
  assert.deepEqual(pick('src/world/journey/leg3.ts').filter((file) => watchProofs.includes(file)), [watchProofs[0]]);
  for (const path of ['src/mechanics/boss/master/master.ts', 'src/ui/hearts.ts', 'src/world/journey/watchV2.test.ts',
    'src/world/journey/sakuraScene.ts', 'src/game/mapRosters/edition11.json']) {
    assert.deepEqual(pick(path).filter((file) => watchProofs.includes(file)), [], path);
  }
  for (const proof of watchProofs) {
    assert.throws(() => selectAffectedFast(cases.filter((file) => file !== proof), [watch], paths,
      (file) => fixture[file]), { message: `missing watched fast proof: ${proof}` });
  }
});

test('the two Quick sleep proofs follow world rosters, battle rules and the relevant classes', () => {
  const fixture = {
    ...modules,
    ...Object.fromEntries(sleepCases.map((path) => [path, journeyImport])),
    ...Object.fromEntries(watchMapProofs.map((path) => [path, journeyImport])),
    'src/mechanics/phantom/pursuearea.test.ts': journeyImport,
    'src/mechanics/phantom/unrelated.test.ts': journeyImport,
  };
  const paths = Object.keys(fixture);
  const cases = paths.filter((path) => path.endsWith('.test.ts'));
  const pick = (changed, input = cases) => selectFromInventory(input, [changed], paths, (path) => fixture[path]);
  const selected = (path) => pick(path).filter((test) => sleepCases.includes(test));
  for (const path of ['src/core/sim.ts', 'src/core/physics.ts', 'src/game/battles.ts', 'src/mechanics/enemies/battle.ts',
    'src/mechanics/enemies/steer.ts', 'src/mechanics/shared/rest.ts', 'src/mechanics/phantom/huntController.ts',
    'src/mechanics/sorcerer/sorcerer.ts', 'src/mechanics/wisp/wraith.ts', 'src/world/journey/mourners.ts',
    'src/world/journey/mournersOn.ts', 'src/world/journey/postStretch.ts', 'src/world/journey/leg4.ts']) {
    assert.deepEqual(selected(path), sleepCases, path);
  }
  for (const path of ['src/world/journey/palace/garrison.ts', 'src/world/journey/watchV2Fight.ts', 'src/world/ascent/newRoster.ts',
    'src/world/journey/roster.json', 'src/mechanics/archer/index.ts', 'src/mechanics/archer/archer.ts', 'src/mechanics/bandit/bandit.ts',
    'src/mechanics/sorceress/sorceress.ts', garrisonSleep]) {
    assert.deepEqual(selected(path), [garrisonSleep], path);
  }
  assert.deepEqual(selected(battleRest), [battleRest]);
  for (const path of ['src/ui/hearts.ts', 'src/world/journey/mourners.test.ts', 'src/world/journey/forestLoop.testkit.ts',
    'src/world/bodySurvey.ts', 'src/world/journey/fixtures/sample.json', 'src/world/journey/PLAN.md']) assert.deepEqual(selected(path), [], path);
  for (const test of sleepCases) {
    assert.throws(() => pick('src/mechanics/enemies/battle.ts', cases.filter((path) => path !== test)),
      { message: `missing watched fast proof: ${test}` });
  }
});

test('the five resume rig classes select only the watched cross-folder proof', () => {
  const proof = 'src/mechanics/boss/reviewer/resume3Review.test.ts';
  // The complete first-parent path diff of #894 (fc639830c), not just the watched Phantom source.
  assert.deepEqual(select(
    'src/mechanics/phantom/leashStretch.test.ts', 'src/mechanics/phantom/notice.test.ts',
    'src/mechanics/phantom/phantom.ts', 'src/mechanics/phantom/sleep.test.ts',
    'src/mechanics/player/arrivalScan.test.ts', 'src/mechanics/shared/battle.ts',
  ), [proof]);
  for (const path of ['phantom/appear', 'heavy/heavy', 'ronin/ronin', 'boss/shogun', 'boss/master/master', 'boss/shared/liveIds',
    'shared/leashStretch', 'enemies/index', 'enemies/squad', 'wisp/index', 'wisp/wisp']) {
    assert.deepEqual(select(`src/mechanics/${path}.ts`), [proof], path);
  }
  assert.deepEqual(select('src/mechanics/phantom/testkit.ts', 'src/mechanics/phantom/sleep.test.ts', 'src/mechanics/archer/ballistics.ts'), []);
  assert.throws(() => selectAffectedFast(tests.filter((file) => file !== proof), ['src/mechanics/phantom/phantom.ts'], files,
    (file) => modules[file]), /missing watched fast proof:.*resume3Review/);
});

test('only the Archer implementation and factory barrel watch the cross-folder pursuit proof', () => {
  const proof = 'src/mechanics/phantom/pursuearea.test.ts';
  const archer = 'src/mechanics/archer/archer.ts';
  const barrel = 'src/mechanics/archer/index.ts';
  const fixture = {
    [proof]: 'import { createArcher } from "../archer"; import "./testkit";',
    [archer]: '',
    [barrel]: 'export { createArcher } from "./archer";',
    'src/mechanics/archer/ascent.test.ts': '',
    'src/mechanics/archer/ballistics.ts': '',
    'src/mechanics/phantom/unrelated.test.ts': '',
    'src/mechanics/phantom/testkit.ts': 'import "../../world/northLift";',
    'src/world/northLift.ts': 'import "./ascent/build";',
    'src/world/ascent/build.ts': '',
  };
  const paths = Object.keys(fixture);
  const localTests = paths.filter((file) => file.endsWith('.test.ts'));
  const own = 'src/mechanics/archer/ascent.test.ts';
  const pick = (file) => selectAffectedFast(localTests, [file], paths, (path) => fixture[path]).sort();
  assert.deepEqual(pick(archer), [own, proof]);
  assert.deepEqual(pick(barrel), [own, proof]);
  assert.deepEqual(pick('src/mechanics/archer/ballistics.ts'), [own]);
  assert.deepEqual(pick(own), [own]);
  assert.throws(() => selectAffectedFast(localTests.filter((file) => file !== proof), [archer], paths,
    (path) => fixture[path]), /missing watched fast proof:.*pursuearea/);
});

test('deletion, rename and public assets can still reach local importers', () => {
  assert.deepEqual(select('src/move/old.ts', 'src/other/new.ts'), [
    'src/move/jump.test.ts', 'src/other/world.test.ts', 'src/raw/main.test.ts',
  ]);
  assert.deepEqual(select('public/nature/tree.glb'), ['src/files/model.test.ts']);
  assert.deepEqual(select('game.html'), ['src/loader/html.test.ts']);
});

test('docs and CI scripts can select no Vitest tests; resolution changes keep all fast tests', () => {
  assert.deepEqual(select('src/move/README.md', 'docs/notes.md', 'scripts/test-suites.mjs'), []);
  for (const file of ['tsconfig.json', 'package-lock.json', 'vite.config.ts']) assert.deepEqual(select(file), [...tests].sort());
});
