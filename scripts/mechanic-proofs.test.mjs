import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkCases, contractPath, contractRuntimeChanged, fileCasePolicies, nightlyRoster, requiredWatches, worldGeometry } from './mechanic-proofs.mjs';
import { summarizeShards, writeReport } from './slow-report.mjs';
import { fastShard, loadManifest, makePrPlan } from './test-suites.mjs';

const roster = loadManifest();
const tests = (plan) => plan.required.map(({ test }) => test);

test('three fast groups balance heavy files and keep each discovered file exactly once', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'new'];
  const weights = { defaultSeconds: 1, secondsByFile: { a: 9, d: 9, g: 9, removed: 100 } };
  const groups = (input) => [1, 2, 3].map((index) => fastShard(input, { index, count: 3 }, weights));
  const planned = groups(files);
  assert.deepEqual(groups([...files].reverse()), planned);
  assert.deepEqual(planned.flat().sort(), [...files].sort());
  assert.deepEqual(planned.map((shard) => shard.filter((name) => ['a', 'd', 'g'].includes(name))), [['a'], ['d'], ['g']]);
  const cost = (shard) => shard.reduce((seconds, test) => seconds + (weights.secondsByFile[test] ?? weights.defaultSeconds), 0);
  assert.equal(Math.max(...planned.map(cost)), 11);
  assert.throws(() => fastShard(files, { index: 1, count: 3 }, { ...weights, defaultSeconds: 0 }), /invalid fast timing weights/);
});

test('every independent save and gate requirement selects its own critical proof', () => {
  for (const [path, proofs] of Object.entries(requiredWatches)) {
    const selected = tests(makePrPlan(roster, [path]));
    for (const proof of proofs) assert.ok(selected.includes(proof), `${path}: ${proof}`);
  }
  const unrelated = makePrPlan(roster, ['src/game/menuWiring.ts']);
  assert.deepEqual(unrelated.jobs, []);
  assert.deepEqual(unrelated.sentinels, []);
});

test('a missing or wrong gate proof fails even when another gate proof and the movement sentinel run', () => {
  const trigger = 'src/core/gates.ts';
  const target = 'src/mechanics/player/doorline.battery.test.ts';
  const others = roster.filter(({ test }) => test !== target);
  for (const broken of [others, [...others, { ...roster.find(({ test }) => test === target), guards: ['src/core/barredGates.ts'] }],
    roster.map((row) => row.test === target ? { ...row, tier: 'nightly' } : row)]) {
    assert.throws(() => makePrPlan(broken, [trigger]), { message: `${trigger} requires its own critical proof ${target} with an exact watch` });
  }
});

test('a retired required proof forces both slow and fast successors without their watches changing', () => {
  const old = { test: 'src/retired-fixture.test.ts', tier: 'pr', guards: ['src/old.ts'], mechanic: 'fixture' };
  const slow = { test: 'src/mechanics/sorcerer/cage.test.ts', seconds: 1, tier: 'nightly', guards: ['src/untouched.ts'] };
  const fast = 'src/mechanics/sorcerer/warp.test.ts';
  const retired = { [old.test]: { reason: 'The old mechanic was removed.', successors: [slow.test, fast] } };
  const plan = makePrPlan([slow], ['scripts/slow-tests.tsv', old.test], { previous: [old, slow], retired });
  assert.deepEqual(tests(plan), [slow.test]);
  assert.deepEqual(plan.fastSuccessors, [fast]);
  assert.deepEqual(plan.optional, []);
  const later = makePrPlan([slow], ['src/unrelated.ts'], { previous: [slow], retired });
  assert.deepEqual(tests(later), []);
  assert.deepEqual(later.fastSuccessors, []);
});

test('an unlisted required deletion still throws the original error', () => {
  const old = { test: 'src/retired-fixture.test.ts', tier: 'pr', guards: ['src/old.ts'] };
  assert.throws(() => makePrPlan([], [old.test], { previous: [old], retired: {} }), {
    message: `required proof ${old.test} was removed; keep it in the roster so this PR can prove the change`,
  });
});

test('retirement rejects a missing successor, a surviving old file, or no successors', () => {
  const old = { test: 'src/retired-fixture.test.ts', tier: 'pr', guards: ['src/old.ts'] };
  const live = 'src/mechanics/sorcerer/warp.test.ts';
  const reason = 'The old mechanic was removed.';
  for (const [file, successors, message] of [
    [old.test, [live, 'src/missing.test.ts'], /successor test does not exist: src\/missing\.test\.ts/],
    [live, ['src/mechanics/sorcerer/bank.test.ts'], /retired test file still exists/],
    [old.test, [], /give at least one successor/],
  ]) {
    assert.throws(() => makePrPlan([], [old.test], { previous: [old], retired: { [file]: { reason, successors } } }), message);
  }
});

test('Sakura keeps its world sentinel and exact slow proofs; save and motion remain independent', () => {
  const unwatched = makePrPlan(roster, ['src/world/journey/sakuraBlendUnwatched.ts']);
  assert.deepEqual(unwatched.sentinels, ['world-geometry']);
  assert.deepEqual(unwatched.jobs, []);
  const source = 'src/world/journey/sakuraBlend.ts';
  const plan = makePrPlan(roster, [source]);
  assert.deepEqual(plan.sentinels, ['world-geometry']);
  assert.deepEqual(tests(plan).toSorted(), ['src/game/sakuraGuard.test.ts', 'src/world/journey/pathNotHidden.test.ts',
    'src/world/journey/sakuraMaze.test.ts', 'src/world/sakuraGround.test.ts']);
  assert.equal(worldGeometry('src/world/journey/sakuraMaze.test.ts'), false);
  assert.equal(worldGeometry('src/world/journey/sakuraMaze.md'), false);
  for (const name of ['player', 'motor', 'jumpkit', 'kickkit', 'slidekit']) {
    assert.deepEqual(makePrPlan(roster, [`src/mechanics/player/${name}.ts`]).sentinels, ['movement']);
  }
  for (const source of ['src/core/gates.ts', 'src/core/physics.ts', 'src/mechanics/shared/kinematics.ts']) {
    assert.deepEqual(makePrPlan(roster, [source]).sentinels, ['movement']);
  }
  assert.deepEqual(makePrPlan(roster, [source, 'src/core/gates.ts']).sentinels, ['movement', 'world-geometry']);
  const maze = makePrPlan(roster, ['src/world/journey/sakuraMaze.ts']);
  assert.deepEqual(maze.sentinels, ['world-geometry']);
  assert.deepEqual(tests(maze).toSorted(), ['src/game/sakuraGuard.test.ts', 'src/game/sakuraHiddenWall.test.ts',
    'src/game/sakuraKeepers.test.ts', 'src/game/sakuraSave.test.ts', 'src/game/sakuraShrine.test.ts', 'src/game/sakuraTower.test.ts',
    'src/game/sakuraWallTop.test.ts', 'src/mechanics/archer/lookoutSleep.test.ts', 'src/world/banditMoatWater.test.ts',
    'src/world/journey/pathNotHidden.test.ts', 'src/world/journey/sakuraMaze.built.test.ts', 'src/world/journey/sakuraMaze.test.ts',
    'src/world/journey/sakuraRules.test.ts', 'src/world/sakuraGround.test.ts']);
});

test('live slide-top changes require only the recovery sentinel cases, not the full battery', () => {
  const file = 'src/mechanics/player/slideTop.test.ts';
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.equal(roster.find((row) => row.test === file).tier, 'nightly');
  assert.equal(contract.sentinels.movement[file].required.length, 5);
  for (const source of ['src/core/physics.ts', 'src/mechanics/player/motor.ts', 'src/world/slideTop.ts']) {
    const plan = makePrPlan(roster, [source]);
    assert.ok(plan.sentinels.includes('movement'), source);
    assert.ok(plan.partial.includes(file), source);
    assert.ok(!tests(plan).includes(file), source);
  }
});

test('shared movement dependencies trigger the short set, but type-only contract changes do not', () => {
  for (const source of ['src/mechanics/shared/tuning.ts', 'src/core/terrain.ts', 'src/mechanics/player/enclosure.ts',
    'src/mechanics/combat/abilities.ts', 'src/mechanics/combat/playerCombat.ts']) {
    assert.deepEqual(makePrPlan(roster, [source]).sentinels, ['movement']);
  }
  const before = 'export interface Pose { x: number }; export const gravity: number = 32;';
  const after = 'export interface Pose { x: number; y: number }; export const gravity: 32 = 32;';
  assert.equal(contractRuntimeChanged(before, after), false);
  assert.deepEqual(makePrPlan(roster, [contractPath], { runtimeContract: false }).sentinels, []);
  assert.equal(contractRuntimeChanged(before, after.replace('32 = 32', '34 = 34')), true);
  assert.deepEqual(makePrPlan(roster, [contractPath]).sentinels, ['movement']);
});

const denWinCount = 'src/mechanics/bench/den.test.ts';

test('core ticks and events keep the movement sentinel and live proofs that use them', () => {
  const expected = {
    sim: [denWinCount, 'src/mechanics/shared/watchSleep.test.ts', 'src/mechanics/archer/lookoutSleep.test.ts',
      'src/game/gardenFootholds.test.ts',
      'src/game/gardenGatesPlayer.test.ts',
      'src/game/mapEditionGarden.test.ts',
      'src/game/sakuraGuard.test.ts',
      'src/mechanics/archer/leanCover.test.ts',
      'src/mechanics/bandit/lieutenantGarden.test.ts',
      'src/mechanics/combat/starReach.test.ts',
      'src/mechanics/enemies/tideFan.test.ts',
      'src/mechanics/heavy/mournersteps.test.ts',
      'src/mechanics/heavy/rockTable.test.ts',
      'src/mechanics/phantom/gardenRest.test.ts',
      'src/mechanics/phantom/huntrim.test.ts',
      'src/mechanics/sorcerer/warp.test.ts',
      'src/poc/vfx/arrowFlight.test.ts',
      'src/world/journey/checkpointRoom.test.ts',
      'src/world/journey/palace/courtPagoda.test.ts',
      'src/world/journey/palace/templeCourtRest.test.ts',
      'src/world/journey/pondSouth.test.ts',
      'src/world/journey/summerShrine.test.ts',
      'src/world/journey/watchV2.test.ts',
      'src/world/journey/watchV2Fight.test.ts',
      'src/world/journey/winterCave.test.ts',
    ],
    loop: [],
    events: [denWinCount, 'src/mechanics/shared/watchSleep.test.ts',
      'src/game/gardenFootholds.test.ts', 'src/game/sakuraGuard.test.ts', 'src/mechanics/combat/starReach.test.ts',
      'src/mechanics/enemies/tideFan.test.ts', 'src/mechanics/phantom/gardenRest.test.ts', 'src/mechanics/phantom/huntrim.test.ts',
      'src/mechanics/sorcerer/warp.test.ts', 'src/poc/vfx/arrowFlight.test.ts', 'src/world/journey/palace/courtPagoda.test.ts',
      'src/world/journey/palace/templeCourtRest.test.ts', 'src/world/journey/watchV2Fight.test.ts'],
  };
  for (const [name, wanted] of Object.entries(expected)) {
    const plan = makePrPlan(roster, [`src/core/${name}.ts`]);
    assert.deepEqual(plan.sentinels, ['movement'], name);
    assert.deepEqual(tests(plan).toSorted(), wanted.toSorted(), name);
  }
});

test('the unchanged full Den count is required on enrollment and on Den combat changes', () => {
  const previous = roster.filter(({ test }) => test !== denWinCount);
  const migration = makePrPlan(roster, ['scripts/slow-tests.tsv'], { previous });
  assert.ok(migration.shards.some(({ tests }) => tests.includes(denWinCount)));
  for (const source of ['src/mechanics/enemies/ninja.ts', 'src/mechanics/shared/turn.ts', 'src/mechanics/player/motor.ts',
    'src/world/journey/denFight.ts', 'src/world/journey/apply.ts', 'src/world/relief.ts']) {
    assert.ok(tests(makePrPlan(roster, [source])).includes(denWinCount), source);
  }
  assert.ok(!tests(makePrPlan(roster, ['src/render/world/gardenGrass.ts'])).includes(denWinCount));
});

test('growth-only changes run the short no-sprint proof but not the full dense-growth file', () => {
  const growth = 'src/mechanics/shared/growth.ts';
  const file = 'src/mechanics/player/denseGrowth.test.ts';
  const plan = makePrPlan(roster, [growth]);
  assert.deepEqual(plan.sentinels, ['movement']);
  assert.ok(plan.partial.includes(file));
  assert.ok(!tests(plan).includes(file));
  const { sentinels } = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.deepEqual(sentinels.movement[file]?.required, [
    'dense growth slows him > a sprint never starts in it: from a stand, the sprint keys give the run allowed at that depth, no more',
  ]);
});

test('the legacy River shrine witness is required on save and checkpoint changes', () => {
  const file = 'src/world/journey/summerKeepers.played.test.ts';
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.ok(contract.prNamedCaseFiles.includes(file));
  assert.deepEqual(contract.required[file], ["the saves > a run saved at the River shrine's old id comes back before the gate, on open ground, the gate shut"]);
  for (const source of ['src/game/resume.ts', 'src/game/runSave.ts', ...['bossExits', 'leg2', 'leg4', 'summerFights'].map((x) => `src/world/journey/${x}.ts`)]) {
    assert.ok(tests(makePrPlan(roster, [source])).includes(file), source);
    const withoutWatch = roster.map((row) => row.test === file ? { ...row, guards: row.guards.filter((path) => path !== source) } : row);
    assert.throws(() => makePrPlan(withoutWatch, [source]), /requires its own critical proof/);
  }
  assert.ok(!tests(makePrPlan(roster, ['src/world/journey/palace/gates.ts'])).includes(file));
});

test('the #860 winter rock diff requires the seed-1 Stables closure and its in-row open control', () => {
  const file = 'src/world/journey/stablesWallEnds.test.ts';
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.ok(contract.prNamedCaseFiles.includes(file));
  assert.deepEqual(contract.required[file], [
    'the fortress wall has no way round it > seed 1: gate 20 shut, nobody gets behind the wall or onto the hills beside its ends',
  ]);
  const geometry = ['src/world/journey/leg4.ts', 'src/world/journey/winterFind.ts'];
  // Complete first-parent path diff of #860 (82ad066e6).
  const diff = [...geometry, 'src/game/mapRosters/things.json', 'src/render/world/forms.ts', 'src/render/world/hiddenStar.ts',
    'src/render/world/winterSpur.test.ts', 'src/render/world/winterSpur.ts', 'src/world/journey/winterFind.test.ts', 'src/world/palaceOff.test.ts'];
  assert.ok(tests(makePrPlan(roster, diff)).includes(file));
  for (const source of geometry) {
    assert.ok(tests(makePrPlan(roster, [source])).includes(file), source);
    const withoutWatch = roster.map((row) => row.test === file ? { ...row, guards: row.guards.filter((path) => path !== source) } : row);
    assert.throws(() => makePrPlan(withoutWatch, [source]), /requires its own critical proof/);
  }
  assert.ok(!tests(makePrPlan(roster, diff.filter((path) => !geometry.includes(path)))).includes(file));
});

test('a cemetery-only change must run Ronin’s own closed-seal proof, not the Nightly reach pins', () => {
  const proof = 'src/world/ascent/journeyA3.test.ts';
  const pins = 'src/world/ascent/reachTable.test.ts';
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.ok(contract.required[proof].some((name) => name.includes("seed 1: the closure —") && name.includes("exit shut")));
  assert.equal(roster.find((row) => row.test === pins).tier, 'nightly');
  for (const source of ['src/world/coveRim.ts', ...['cemetery', 'cemetery.data', 'forestHunt', 'leg3', 'leg4', 'mausoleum', 'mourners'].map((x) => `src/world/journey/${x}.ts`)]) {
    const plan = makePrPlan(roster, [source]);
    assert.ok(tests(plan).includes(proof), source);
    assert.ok(!tests(plan).includes(pins), source);
    assert.ok(plan.sentinels.includes('world-geometry'), source);
    const withoutWatch = roster.map((row) => row.test === proof ? { ...row, guards: row.guards.filter((path) => path !== source) } : row);
    assert.throws(() => makePrPlan(withoutWatch, [source]), /requires its own critical proof/);
  }
});

test('changing the live player factory selects the movement sentinel', () => {
  assert.deepEqual(makePrPlan(roster, ['src/mechanics/player/index.ts']).sentinels, ['movement']);
});

test('new TypeScript under player fixtures still needs classification', () => {
  const path = 'src/mechanics/player/fixtures/standing.ts';
  assert.throws(() => makePrPlan(roster, [path]), {
    message: `${path}: In \`scripts/mechanic-proofs.mjs\`, add this file to \`movement\`, or to \`playerModelOrTestKit\` if it cannot affect live movement.`,
  });
});

test('an unclassified player source fails selection, but declared models, tests and fixtures do not trigger movement', () => {
  for (const path of ['src/mechanics/player/standing.ts', 'src/mechanics/player/runtime/newClock.ts']) {
    assert.throws(() => makePrPlan(roster, [path]), { message: `${path}: In \`scripts/mechanic-proofs.mjs\`, add this file to \`movement\`, or to \`playerModelOrTestKit\` if it cannot affect live movement.` });
  }
  const plan = makePrPlan(roster, ['src/mechanics/player/reach.ts', 'src/mechanics/player/testkit.ts',
    'src/mechanics/player/player.test.ts', 'src/mechanics/player/debug.spec.ts', 'src/mechanics/player/fixtures/valleyCliffBand.ts']);
  assert.deepEqual(plan.sentinels, []);
});

test('every shrine sight source independently selects the full palace shrine-rest proof', () => {
  for (const source of ['src/mechanics/archer/archer.ts', 'src/mechanics/heavy/heavy.ts', 'src/mechanics/shared/perception.ts']) {
    assert.ok(tests(makePrPlan(roster, [source])).includes('src/world/journey/palace/shrineRest.test.ts'), source);
  }
});

test('fire-wall also watches live VFX wiring, boss casts and fire tuning without selecting the courts proof', () => {
  const file = 'src/poc/vfx/fireWall.test.ts';
  const courts = roster.find(({ test }) => test === 'src/poc/vfx/courts.test.ts');
  const walls = roster.find(({ test }) => test === file);
  assert.equal(walls.tier, 'pr');
  assert.equal(walls.mechanic, 'fire-flames');
  const livePaths = ['src/render/vfx/index.ts', 'src/mechanics/empress/empress.ts', 'src/mechanics/boss/master/master.ts',
    'src/mechanics/shared/tuning.ts']; // The Empress's ring and line dimensions are shared tuning.
  assert.deepEqual(walls.guards.toSorted(), [...courts.guards, ...livePaths].toSorted());
  for (const source of livePaths) {
    const required = tests(makePrPlan(roster, [source]));
    assert.ok(required.includes(file), source);
    assert.ok(!required.includes(courts.test), source);
  }
  for (const source of [file, ...courts.guards]) {
    assert.ok(tests(makePrPlan(roster, [source])).includes(file), source);
  }
  assert.ok(makePrPlan(roster, ['src/game/menuWiring.ts']).notSelected.includes(file));
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.equal(fileCasePolicies(contract)[file].required.length, 9);
});

test('edits to the case policy and to a sentinel test force the corresponding real short proofs', () => {
  assert.deepEqual(makePrPlan(roster, ['scripts/proof-cases.json']).sentinels, ['movement', 'world-geometry']);
  const caseFile = 'src/world/ascent/reachTable.test.ts';
  const plan = makePrPlan(roster, [caseFile]);
  assert.deepEqual(plan.sentinels, ['movement']);
  assert.ok(plan.partial.includes(caseFile));
  assert.ok(plan.notSelected.includes('src/world/journey/palace/fullWalk.test.ts'));
});

test('live player movement uses the short seal proofs, not the long Ronin ridge search', () => {
  const ridge = 'src/world/roninLedge.test.ts';
  const player = 'src/mechanics/player/';
  for (const names of [
    ...['enclosure', 'index', 'jumpkit', 'kickkit', 'motor', 'player', 'slidekit'].map((name) => [`${name}.ts`]),
    ['autoRoll.test.ts', 'motor.ts', 'player.test.ts', 'v3.test.ts'], // #857 replay
  ]) {
    const paths = names.map((name) => player + name);
    const plan = makePrPlan(roster, paths);
    assert.deepEqual(plan.sentinels, ['movement'], paths.join(', '));
    assert.ok(!tests(plan).includes(ridge), paths.join(', '));
  }
  assert.ok(tests(makePrPlan(roster, ['src/world/roninLedge.ts'])).includes(ridge));
});

test('the short sets retain the four boss proofs and the palace gates', () => {
  const { sentinels } = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  for (const [file, proof] of [
    ['src/poc/world/kingSeal.movement.test.ts', /cannot cross its closed seal/],
    ['src/mechanics/player/doorline.battery.test.ts', /Empress W wall.*sealed/],
    ['src/poc/world/sealJumps.test.ts', /seed 1, spot 0 .*lands neither on the line nor beyond it$/],
    ['src/poc/world/sealJumps.test.ts', /seed 1, spot 1 .*lands neither on the line nor beyond it$/],
    ['src/world/ascent/arena4.test.ts', /shut doors.*never outside the hall/],
    ['src/world/journey/palace/gatePress.test.ts', /gate 1:.*none beyond it/],
  ]) assert.ok(sentinels.movement[file]?.required.some((name) => proof.test(name)), file);
  assert.ok(sentinels['world-geometry']['src/world/journey/palace/gates.test.ts']?.required.length >= 2);
});

test('the full Palace walk watches live progression, heal and rewind but not the search-only reach tables', () => {
  const file = 'src/world/journey/palace/fullWalk.test.ts';
  const palace = 'src/world/journey/palace/';
  for (const path of ['src/core/barredGates.ts', 'src/game/resume.ts', 'src/game/runSave.ts', 'src/game/worldReset.ts',
    'src/game/threshold.ts', 'src/mechanics/heavy/heavy.ts', 'src/world/ascent/closure.ts',
    ...['copings.ts', 'flood.testkit.ts', 'fullWalk.testkit.ts', 'garrison.ts', 'gates.ts', 'hallFirst.ts', 'hallIsFirst.ts', 'rewind.testkit.ts'].map((name) => palace + name)]) {
    assert.ok(tests(makePrPlan(roster, [path])).includes(file), path);
  }
  for (const path of ['src/world/airReach.ts', 'src/world/wallReach.ts']) {
    const plan = makePrPlan(roster, [path]);
    assert.ok(!tests(plan).includes(file), path);
    assert.ok(plan.sentinels.includes('world-geometry'), path);
    assert.ok(tests(plan).includes(palace + 'gatePress.test.ts'), path);
  }
});

test('the arena record and seal repeats keep the original live seed and every control in PRs', () => {
  const file = 'src/world/ascent/arenaRecords.test.ts';
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  const pr = fileCasePolicies(contract, { prSeedRepeats: true })[file];
  const nightly = fileCasePolicies(contract, { nightlySeedRepeats: true })[file];
  const order = contract.sentinels['world-geometry'][file].required[0];
  const record = "the arenas' records on the stretched journey (Sol on #481) > seed 1";
  const repeats = [record, order].flatMap((name) => [2, 3].map((seed) => name.replace('seed 1', `seed ${seed}`)));
  assert.deepEqual(Object.keys(pr.optional), repeats);
  assert.deepEqual(nightly.required, contract.required[file]);
  assert.deepEqual(pr.required, nightly.required.filter((name) => !repeats.includes(name)));
  assert.ok(pr.required.includes(order));
  for (const control of [/NOTHING PASSES ON EMPTY AIR/, /Phase takes him past the Ronin/, /a stage of the order that tests nothing/]) {
    assert.ok(pr.required.some((name) => control.test(name)), String(control));
  }
  assert.ok(tests(makePrPlan(roster, ['src/world/ascent/closure.ts'])).includes(file));
  assert.ok(makePrPlan(roster, ['src/world/ascent/closure.ts']).partial.includes(file));
});

test('the three fast timing outliers run on roster migration and when their mechanic changes', () => {
  const additions = {
    'src/game/mapShrines.test.ts': ['map-shrine-retirement', 2, 'src/game/mapRosters/shrines.json', 'src/game/resume.ts'],
    'src/mechanics/player/vineMap.test.ts': ['vine-climb-map', 3, 'src/mechanics/player/motor.ts', 'src/world/structures.ts'],
    'src/world/journey/palace/twoGates.test.ts': ['palace-shared-court-gates', 7, 'src/core/barredGates.ts', 'src/world/journey/palace/gates.ts'],
  };
  const files = Object.keys(additions);
  const previous = roster.filter(({ test }) => !files.includes(test));
  const migration = makePrPlan(roster, ['scripts/slow-tests.tsv'], { previous });
  assert.deepEqual(tests(migration).toSorted(), files.toSorted());
  assert.deepEqual(migration.shards.flatMap(({ tests }) => tests).toSorted(), files.toSorted());
  const policies = fileCasePolicies(JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8')));
  for (const [file, [mechanic, count, ...sources]] of Object.entries(additions)) {
    const row = roster.find(({ test }) => test === file);
    assert.deepEqual([row.tier, row.mechanic], ['pr', mechanic]);
    assert.equal(policies[file].required.length, count, file);
    for (const source of sources) assert.ok(tests(makePrPlan(roster, [source])).includes(file), `${source}: ${file}`);
    assert.ok(makePrPlan(roster, ['src/game/menuWiring.ts']).notSelected.includes(file));
  }
});

test('Watch and lookout sleep are exact required PR proofs and each runs once at night', () => {
  const watch = 'src/mechanics/shared/watchSleep.test.ts';
  const lookout = 'src/mechanics/archer/lookoutSleep.test.ts';
  const moved = [lookout, watch];
  const retained = ['src/mechanics/shared/garrisonSleep.test.ts', 'src/mechanics/phantom/battleRest.test.ts'];
  const previous = roster.filter(({ test }) => !moved.includes(test));
  const enrollment = makePrPlan(roster, ['scripts/slow-tests.tsv'], { previous });
  assert.deepEqual(tests(enrollment).toSorted(), moved);
  assert.deepEqual(enrollment.shards.flatMap(({ tests }) => tests).toSorted(), moved);
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  const night = nightlyRoster(roster, contract);
  for (const file of moved) {
    const row = roster.find(({ test }) => test === file);
    assert.equal(row.tier, 'pr');
    assert.equal(night.filter(({ test }) => test === file).length, 1);
    for (const trigger of [file, ...row.guards]) {
      const plan = makePrPlan(roster, [trigger], { previous: roster });
      assert.equal(plan.shards.flatMap(({ tests }) => tests).filter((test) => test === file).length, 1, trigger);
    }
  }
  for (const [path, expected] of [
    ['src/mechanics/archer/archer.ts', moved], ['src/mechanics/shared/rest.ts', moved], ['src/core/sim.ts', moved],
    ['src/mechanics/enemies/steer.ts', moved], ['src/mechanics/wanderer/wanderer.ts', [watch]],
    ['src/world/journey/watchV2Fight.ts', [watch]], ['src/world/journey/postStretch.ts', [watch]],
    ['src/world/journey/summerSide.ts', [lookout]], ['src/world/journey/summerWood.ts', [lookout]], ['src/world/ascent/build.ts', [lookout]],
    ['src/world/journey/mourners.ts', []], ['src/mechanics/archer/sleep.test.ts', []], ['src/ui/hearts.ts', []],
  ]) assert.deepEqual(tests(makePrPlan(roster, [path])).filter((test) => moved.includes(test)).toSorted(), expected, path);
  for (const file of retained) {
    assert.ok(readFileSync(new URL(`../${file}`, import.meta.url)).length);
    assert.ok(!night.some(({ test }) => test === file), `must stay only in Quick: ${file}`);
  }
});

test('the first-bridge rails run on roster migration and for bridge, bank, and collision changes', () => {
  const file = 'src/world/ascent/firstRails.test.ts';
  assert.equal(roster.find(({ test }) => test === file)?.mechanic, 'first-bridge-rails');
  const previous = roster.filter(({ test }) => test !== file);
  const migration = makePrPlan(roster, ['scripts/slow-tests.tsv'], { previous });
  assert.deepEqual(tests(migration), [file]);
  for (const source of ['src/world/ascent/build.ts', 'src/world/ascent/layout.ts', 'src/world/relief.ts',
    'src/core/physics.ts', 'src/mechanics/player/enclosure.ts', file]) {
    assert.ok(tests(makePrPlan(roster, [source])).includes(file), source);
  }
  assert.ok(makePrPlan(roster, ['src/game/menuWiring.ts']).notSelected.includes(file));
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  assert.equal(fileCasePolicies(contract)[file].required.length, 3);
});

test('new and promoted required rows run on the roster-only PR that makes them required', () => {
  const file = 'src/poc/vfx/fireWall.test.ts';
  const walls = roster.find(({ test }) => test === file);
  const changed = ['scripts/slow-tests.tsv'];
  for (const previous of [[], [{ ...walls, tier: 'nightly' }]]) {
    const plan = makePrPlan([walls], changed, { previous });
    assert.deepEqual(tests(plan), [file]);
    assert.deepEqual(plan.shards.flatMap(({ tests }) => tests), [file]);
    assert.ok(!plan.notSelected.includes(file));
  }
  const long = makePrPlan([{ ...walls, tier: 'pr-long' }], changed, { previous: [] });
  assert.deepEqual(long.long.map(({ test }) => test), [file]);
  assert.deepEqual(tests(makePrPlan([{ ...walls, tier: 'nightly' }], changed, { previous: [] })), []);
  assert.deepEqual(tests(makePrPlan([walls], changed, { previous: [walls] })), []);
});

test('a saturated eight-shard plan still queues both standalone Ronin parts first', () => {
  const file = 'src/world/roninLedge.test.ts';
  const watch = 'scripts/ronin-pr-parts.mjs';
  const ronin = roster.find(({ test }) => test === file);
  const regular = Array.from({ length: 8 }, (_, i) => ({
    test: `src/fixture${i}.test.ts`, seconds: 1000, guards: [watch], tier: 'pr', mechanic: 'fixture',
  }));
  const plan = makePrPlan([ronin, ...regular], [watch]);
  assert.deepEqual(plan.jobs.slice(0, 2), [1, 2].map((longPart) => ({
    shard: 8 + longPart, normal: 0, extended: true, seconds: 0, longPart,
  })));
  assert.equal(plan.jobs.length, 10);
  assert.deepEqual(plan.shards.flatMap(({ tests }) => tests), regular.map(({ test }) => test));
  assert.deepEqual(makePrPlan([ronin], ['README.md']).jobs, []);
});

test('a watch change or demotion exercises the old critical proof on this PR; deletion fails by name', () => {
  const original = roster.find(({ test }) => test === 'src/world/roninLedge.test.ts');
  const other = roster.filter(({ test }) => test !== original.test);
  const opts = { previous: roster };
  assert.throws(() => makePrPlan(other, [], opts), /required proof src\/world\/roninLedge\.test\.ts was removed/);
  for (const changed of [[], ['scripts/slow-tests.tsv'], ['src/world/journey/bossExits.ts']]) {
    const fewer = { ...original, tier: 'nightly', guards: original.guards.filter((path) => path !== 'src/world/journey/bossExits.ts') };
    assert.deepEqual(makePrPlan([...other, fewer], changed, opts).long.map(({ test }) => test), [original.test]);
    assert.deepEqual(makePrPlan([...other, { ...fewer, tier: 'pr-long' }], changed, opts).long.map(({ test }) => test), [original.test]);
  }
});

test('#513 names farBank as optional rather than assigning it to a required job', () => {
  const farBank = 'src/world/journey/farBank.test.ts';
  const plan = makePrPlan(roster, ['src/world/journey/farBank.ts', farBank]);
  assert.ok(plan.optional.some(({ test }) => test === farBank));
  assert.ok(!plan.shards.some(({ tests }) => tests.includes(farBank)));
  assert.ok(plan.sentinels.includes('world-geometry'));
});

test('the real closing shell names optional omissions but never accepts a cancelled or missing required set', (t) => {
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const check = workflow.match(/\n  check:\n[\s\S]+?\n        run: \|\n([\s\S]+?)(?=\n      -|\n  waiting-ready:)/)?.[1];
  assert.ok(check, 'locate the actual required-check shell body');
  const dir = mkdtempSync(join(tmpdir(), 'closing-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const proof = 'src/world/journey/farBank.test.ts';
  const summary = join(dir, 'summary.md');
  const head = '1'.repeat(40);
  const main = '2'.repeat(40);
  const merge = '3'.repeat(40);
  const inputs = `PR_CI_INPUTS head=${head} main=${main}`;
  const run = (extra) => spawnSync('bash', ['-e', '-c', check], { encoding: 'utf8', env: {
    ...process.env, GITHUB_STEP_SUMMARY: summary, EVENT: 'pull_request', BUILD: 'success', FAST: 'success',
    SLOW: 'skipped', SENTINEL: 'skipped', PLAN: '[]', SENTINELS: '[]', APPROVED: 'false', OPTIONAL: JSON.stringify([proof]),
    EDITION_PLAN: '[]', EDITION: 'skipped', PIN: 'success', PR_HEAD: head, PR_MAIN: main, PR_MERGE: merge, ...extra,
  } });
  const empty = run({});
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(empty.stdout.split('\n').filter((line) => line === inputs).length, 1);
  assert.equal(readFileSync(summary, 'utf8').split('\n').filter((line) => line === inputs).length, 1);
  assert.match(readFileSync(summary, 'utf8'), /farBank\.test\.ts/);
  const badPin = run({ PIN: 'failure', PR_MERGE: '' });
  assert.equal(badPin.status, 1);
  assert.ok(badPin.stdout.split('\n').includes(inputs));
  assert.match(badPin.stdout, /PR merge preparation did not pass/);
  const unknown = run({ PIN: 'failure', PR_MAIN: '', PR_MERGE: '' });
  assert.equal(unknown.status, 1);
  assert.doesNotMatch(unknown.stdout, /PR_CI_INPUTS/);
  assert.match(unknown.stdout, /ended before both the PR head and main commits were known/);
  const mainRun = { PIN: 'skipped', PR_HEAD: '', PR_MAIN: '', PR_MERGE: '' };
  assert.equal(run({ ...mainRun, EVENT: 'push', FAST: 'skipped' }).status, 0);
  assert.equal(run({ ...mainRun, EVENT: 'push', FAST: 'skipped', BUILD: 'failure' }).status, 1);
  for (const EVENT of ['schedule', 'workflow_dispatch']) {
    assert.equal(run({ ...mainRun, EVENT, GITHUB_SHA: main }).status, 0);
    assert.equal(run({ ...mainRun, EVENT, FAST: 'skipped' }).status, 1);
    assert.equal(run({ ...mainRun, EVENT, FAST: 'failure' }).status, 1);
  }
  assert.equal(run({ FAST: 'skipped' }).status, 1);
  const required = run({ SENTINELS: '["world-geometry"]', SENTINEL: 'cancelled' });
  assert.equal(required.status, 1);
  assert.match(required.stdout, /expected success, got cancelled/);
  const slow = run({ PLAN: '[{"shard":1}]' });
  assert.equal(slow.status, 1);
  assert.match(slow.stdout, /waiting for `ready`/);
  assert.equal(run({ PLAN: '[{"shard":1}]', APPROVED: 'true', SLOW: 'cancelled' }).status, 1);
  assert.equal(run({ PLAN: '[{"shard":1}]', APPROVED: 'true', SLOW: 'success' }).status, 0);
  const asPartial = run({ SENTINELS: '["movement"]', SENTINEL: 'success', PARTIAL: '["src/world/journey/palace/gatePress.test.ts"]',
    NOT_SELECTED: '["src/world/journey/palace/fullWalk.test.ts"]' });
  assert.equal(asPartial.status, 0, asPartial.stderr);
  assert.match(readFileSync(summary, 'utf8'), /selected cases only[\s\S]+gatePress\.test\.ts[\s\S]+not selected in full[\s\S]+fullWalk\.test\.ts/);
});

test('full case contracts reject missing, unapproved skips and duplicates, but name new passing cases', () => {
  const contract = { required: ['normal > keeper'], optional: { 'long > search': 'Extended search' } };
  const active = { name: 'normal > keeper', state: 'passed' };
  const skipped = { name: 'long > search', state: 'skipped' };
  const check = (...cases) => checkCases(cases, contract);
  assert.deepEqual(check(active, skipped).problems, []);
  assert.deepEqual(check(skipped).problems, ['required case missing: normal > keeper']);
  assert.deepEqual(check(active).problems, ['optional case missing: long > search']);
  assert.deepEqual(check({ ...active, state: 'skipped' }, skipped).problems, ['required case skipped: normal > keeper']);
  assert.deepEqual(check(active, { ...skipped, state: 'passed' }).problems, []);
  assert.deepEqual(check(active, skipped, { name: 'new todo', state: 'skipped' }).problems, ['unexpected case skipped: new todo']);
  assert.deepEqual(check(active, skipped, active).problems, ['duplicate case normal > keeper']);
  assert.deepEqual(check(active, skipped, { name: 'new proof', state: 'passed' }), { problems: [], unlisted: ['new proof'] });
  const file = 'src/example.test.ts';
  const invalid = (name, reason) => fileCasePolicies({ required: { [file]: contract.required }, optional: { [file]: { [name]: reason } } });
  assert.throws(() => invalid('long > search', ''), /each name needs a reason/);
  assert.throws(() => invalid(active.name, 'Not allowed in both lists'), /cannot be required/);
});

test('the policy pins the same-tick save regression and the full palace gate controls', () => {
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  const policy = fileCasePolicies(contract);
  const rewind = policy['src/game/worldReset.test.ts'].required;
  assert.ok(rewind.some((name) => name.includes('a boss falls in the very step in which he comes back, and a gate’s lift is due in it')));
  const gate = policy['src/world/journey/palace/gatePress.test.ts'].required;
  assert.equal(gate.filter((name) => /> gate \d+:/.test(name)).length, 8);
  assert.ok(gate.some((name) => name.includes('the control: a bar')));
});

test('Palace long mode replaces only its six search placeholders and nightly adds the four Shogun diagnostics', () => {
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  const walk = 'src/world/journey/palace/fullWalk.test.ts';
  const shogun = 'src/world/journey/palace/shogunFight.test.ts';
  const baseline = fileCasePolicies(contract);
  const long = fileCasePolicies(contract, { longSearch: true });
  const nightly = fileCasePolicies(contract, { shogunDiagnostics: true });
  assert.equal(Object.keys(baseline[walk].optional).length, 6);
  assert.equal(Object.keys(baseline[shogun].optional).length, 4);
  assert.deepEqual(long[walk].required, [...baseline[walk].required, ...contract.longSearch[walk]]);
  assert.deepEqual(long[shogun], baseline[shogun]);
  assert.deepEqual(nightly[shogun].required, [...baseline[shogun].required, ...Object.keys(baseline[shogun].optional)]);
  assert.deepEqual(nightly[walk], baseline[walk]);
});

test('Sakura Hidden pins Long-only inventory without expecting it in the short run', () => {
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  const file = 'src/world/journey/sakuraHidden.test.ts';
  const short = fileCasePolicies(contract, { nightlySeedRepeats: true })[file];
  const long = fileCasePolicies(contract, { longSearch: true, nightlySeedRepeats: true })[file];
  assert.equal(short.required.length, 20);
  assert.equal(Object.keys(short.optional).length, 1);
  assert.equal(long.required.length, 75);
  assert.equal(Object.keys(long.optional).length, 9);
  const missing = long.required.at(-1);
  const rows = [...long.required.filter((name) => name !== missing).map((name) => ({ name, state: 'passed' })),
    ...Object.keys(long.optional).map((name) => ({ name, state: 'skipped' }))];
  assert.deepEqual(checkCases(rows, long).problems, [`required case missing: ${missing}`]);
  const [overlap] = short.required;
  contract.journeyLongOptional[file][overlap] = 'not an allowed skip';
  assert.throws(() => fileCasePolicies(contract, { longSearch: true }), /invalid Journey Long optional case policy/);
});

test('scheduled verdict attributes failures to mechanic and refuses partial/other-SHA reports', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'slow-verdict-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = 'src/world/gate.test.ts';
  const input = { inputs: dir, shardCount: 1, long: false, sha: 'right', roster: [{ test: file, mechanic: 'gate' }], jobResult: 'failure' };
  const path = join(dir, 'slow-shard-1', 'slow.json');
  const run = { version: 1, sha: 'right', shard: '1/1', files: [{ file }], failures: [{ file, mechanic: 'gate', cases: ['gate holds'] }] };
  assert.ok(summarizeShards(input).failures.some(({ reason }) => reason.includes('missing result')));
  writeReport(path, { ...run, sha: 'wrong' });
  assert.throws(() => summarizeShards(input), /wrong or incomplete report/);
  writeReport(path, run);
  assert.deepEqual(summarizeShards(input).failures, [{ suite: 'slow-default', shard: 1, ...run.failures[0] }]);
  writeReport(path, { ...run, failures: [] });
  assert.equal(summarizeShards({ ...input, jobResult: 'success' }).failures.length, 0);
  assert.equal(summarizeShards({ ...input, jobResult: 'success', long: true }).failures[0].suite, 'journey-long');
  const long = { ...input, jobResult: 'success', long: true, longCases: { [file]: { required: ['gate > search'] } } };
  const writeLong = (status, newStatus = 'passed') => writeReport(join(dir, 'slow-shard-1', 'long.json'), { success: true, testResults: [{
    name: `/workspace/${file}`, status: 'passed', assertionResults: [
      { ancestorTitles: [file, 'gate'], title: 'search', status },
      { ancestorTitles: [file, 'gate'], title: 'new long check', status: newStatus },
    ],
  }] });
  writeLong('passed');
  const green = summarizeShards(long);
  assert.deepEqual(green.failures, []);
  assert.deepEqual(green.unlistedLongCases[file], ['gate > new long check']);
  writeLong('passed', 'pending');
  assert.deepEqual(summarizeShards(long).failures[0].cases, ['unexpected case skipped: gate > new long check']);
  writeLong('pending');
  assert.deepEqual(summarizeShards(long).failures[0].cases, ['required case skipped: gate > search']);
  writeLong('pending', 'pending');
  assert.equal(summarizeShards({ ...long, longCases: {} }).failures[0].reason, 'no test ran in a selected long file');
});

test('Nightly admission uses an earlier long green, not a more recent short green, for long attribution', (t) => {
  const workflow = readFileSync(new URL('../.github/workflows/nightly.yml', import.meta.url), 'utf8');
  const admission = workflow.match(/\n  admission:\n[\s\S]+?\n        run: \|\n([\s\S]+?)\n  tests:/)?.[1];
  assert.ok(admission);
  const dir = mkdtempSync(join(tmpdir(), 'slow-admission-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const longRed = 'a'.repeat(40), shortGreen = 'b'.repeat(40), oldLongGreen = 'c'.repeat(40);
  const run = (scope, sha) => {
    const out = join(dir, `outputs-${scope}-${sha}`);
    const summary = join(dir, `summary-${scope}-${sha}`);
    const result = spawnSync('bash', ['-c', admission], { encoding: 'utf8', env: {
      ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, LONG: String(scope), GITHUB_REPOSITORY: 'test/repo',
      GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary, GITHUB_SHA: sha,
    } });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(out, 'utf8');
  };
  const source = (scope, sha, conclusion) => ({ display_title: `slow integration ${scope} ${sha}`, head_sha: sha, conclusion });
  const list = [source('short', shortGreen, 'success'), source('long', longRed, 'failure'), source('long', oldLongGreen, 'success')];
  writeFileSync(join(dir, 'gh'), `#!/bin/sh\nprintf '%s\\n' '${JSON.stringify({ workflow_runs: list })}'\n`, { mode: 0o755 });
  const short = run(false, shortGreen);
  assert.match(short, /run=false/);
  assert.match(short, new RegExp(`last-green=${shortGreen}`));
  assert.match(short, new RegExp(`last-long=\\{"sha":"${longRed}","outcome":"failure"\\}`));
  assert.match(run(true, shortGreen), new RegExp(`last-green=${oldLongGreen}[\\s\\S]+run=true`));
});

test('the verdict CLI reports its scope: a short green cannot clear a long-only red', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'slow-verdict-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sha = 'a'.repeat(40);
  const roster = Array.from({ length: 4 }, (_, i) => `src/gate-${i + 1}.test.ts`);
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts/slow-tests.tsv'), roster.map((file) => `${file}\t1\t${file}\tpr\tgate`).join('\n'));
  writeFileSync(join(dir, 'scripts/proof-cases.json'), JSON.stringify({ longSearch: {},
    required: { 'src/game/worldReset.test.ts': ['same-tick save and gate lift'] } }));
  for (const [i, file] of roster.entries()) {
    writeReport(join(dir, `proof-artifacts/slow-shard-${i + 1}/slow.json`), {
      version: 1, sha, shard: `${i + 1}/4`, files: [{ file, elapsedMs: [2345, 65432, 12345, null][i] }], failures: [],
    });
  }
  const entry = join(dir, 'report.mjs');
  symlinkSync(fileURLToPath(new URL('./slow-report.mjs', import.meta.url)), entry);
  const run = (fullLong) => {
    const result = spawnSync(process.execPath, [entry], { cwd: dir, encoding: 'utf8', env: {
      ...process.env, SHARD_REPORTS: 'proof-artifacts', FULL_LONG: String(fullLong), GITHUB_SHA: sha,
      LAST_GREEN: '', JOB_RESULT: 'success', GITHUB_STEP_SUMMARY: '',
    } });
    assert.equal(result.status, fullLong ? 1 : 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Slowest files — default slow roster/);
    const timings = result.stdout.split('\n').filter((line) => /^- \d+\.\d+ s —/.test(line));
    assert.deepEqual(timings, ['- 65.43 s — `src/gate-2.test.ts`', '- 12.35 s — `src/gate-3.test.ts`', '- 2.35 s — `src/gate-1.test.ts`']);
    const report = JSON.parse(readFileSync(join(dir, 'slow-verdict.json'), 'utf8'));
    assert.equal(report.sha, sha);
    assert.equal(report.fullLong, fullLong);
    assert.equal(report.outcome, fullLong ? 'failure' : 'success');
    assert.equal(report.unattributedFailure, fullLong);
    assert.ok(!report.failures.some(({ file }) => file === 'src/game/worldReset.test.ts'), 'Journey long does not owe a second save run');
  };
  run(false);
  run(true);
});
