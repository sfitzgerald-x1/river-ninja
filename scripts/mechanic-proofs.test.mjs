import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { caseProblems, palaceCasePolicies, requiredWatches, worldGeometry } from './mechanic-proofs.mjs';
import { summarizeShards, writeReport } from './slow-report.mjs';
import { loadManifest, makePrPlan } from './test-suites.mjs';

const roster = loadManifest();
const tests = (plan) => plan.required.map(({ test }) => test);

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

test('the sakura maze case uses only the world sentinel by folder, save and motion remain independent', () => {
  const source = 'src/world/journey/sakuraMaze.ts';
  const plan = makePrPlan(roster, [source]);
  assert.deepEqual(plan.sentinels, ['world-geometry']);
  assert.deepEqual(plan.jobs, []);
  assert.equal(worldGeometry('src/world/journey/sakuraMaze.test.ts'), false);
  assert.equal(worldGeometry('src/world/journey/sakuraMaze.md'), false);
  for (const name of ['player', 'motor', 'jumpkit', 'kickkit', 'slidekit']) {
    assert.deepEqual(makePrPlan(roster, [`src/mechanics/player/${name}.ts`]).sentinels, ['movement']);
  }
  for (const source of ['src/core/gates.ts', 'src/core/physics.ts', 'src/mechanics/shared/kinematics.ts']) {
    assert.deepEqual(makePrPlan(roster, [source]).sentinels, ['movement']);
  }
  assert.deepEqual(makePrPlan(roster, [source, 'src/core/gates.ts']).sentinels, ['movement', 'world-geometry']);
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
  const check = workflow.match(/\n  check:\n[\s\S]+?\n        run: \|\n([\s\S]+?)\n  waiting-ready:/)?.[1];
  assert.ok(check, 'locate the actual required-check shell body');
  const dir = mkdtempSync(join(tmpdir(), 'closing-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const proof = 'src/world/journey/farBank.test.ts';
  const summary = join(dir, 'summary.md');
  const run = (extra) => spawnSync('bash', ['-e', '-c', check], { encoding: 'utf8', env: {
    ...process.env, GITHUB_STEP_SUMMARY: summary, EVENT: 'pull_request', BUILD: 'success', FAST: 'success',
    SLOW: 'skipped', SENTINEL: 'skipped', PLAN: '[]', SENTINELS: '[]', APPROVED: 'false', OPTIONAL: JSON.stringify([proof]), ...extra,
  } });
  const empty = run({});
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(readFileSync(summary, 'utf8'), /farBank\.test\.ts/);
  const required = run({ SENTINELS: '["world-geometry"]', SENTINEL: 'cancelled' });
  assert.equal(required.status, 1);
  assert.match(required.stdout, /expected success, got cancelled/);
  const slow = run({ PLAN: '[{"shard":1}]' });
  assert.equal(slow.status, 1);
  assert.match(slow.stdout, /waiting for `ready`/);
  assert.equal(run({ PLAN: '[{"shard":1}]', APPROVED: 'true', SLOW: 'cancelled' }).status, 1);
  assert.equal(run({ PLAN: '[{"shard":1}]', APPROVED: 'true', SLOW: 'success' }).status, 0);
});

test('exact case contracts reject missing, additional, duplicate and wrongly active cases', () => {
  const contract = { required: ['normal > keeper'], skipped: ['long > search'], exact: true };
  const active = { name: 'normal > keeper', state: 'passed' };
  const skipped = { name: 'long > search', state: 'skipped' };
  assert.deepEqual(caseProblems([active, skipped], contract), []);
  assert.deepEqual(caseProblems([skipped], contract), ['required case missing: normal > keeper']);
  assert.deepEqual(caseProblems([{ ...active, state: 'skipped' }, skipped], contract), ['required case skipped: normal > keeper']);
  assert.deepEqual(caseProblems([active, { ...skipped, state: 'passed' }], contract), ['long-only case must be skipped here (passed): long > search']);
  assert.deepEqual(caseProblems([active, skipped, { name: 'new todo', state: 'skipped' }], contract), ['unexpected case skipped: new todo']);
  assert.deepEqual(caseProblems([active, skipped, active], contract), ['duplicate case normal > keeper']);
});

test('Palace long mode replaces only its seven search placeholders and nightly adds the four Shogun diagnostics', () => {
  const contract = JSON.parse(readFileSync(new URL('./proof-cases.json', import.meta.url), 'utf8'));
  const walk = 'src/world/journey/palace/fullWalk.test.ts';
  const shogun = 'src/world/journey/palace/shogunFight.test.ts';
  const baseline = palaceCasePolicies(contract);
  const long = palaceCasePolicies(contract, { longSearch: true });
  const nightly = palaceCasePolicies(contract, { shogunDiagnostics: true });
  assert.equal(baseline[walk].skipped.length, 7);
  assert.equal(baseline[shogun].skipped.length, 4);
  assert.deepEqual(long[walk].required, [...baseline[walk].required, ...contract.longSearch[walk]]);
  assert.deepEqual(long[shogun], baseline[shogun]);
  assert.deepEqual(nightly[shogun].required, [...baseline[shogun].required, ...baseline[shogun].skipped]);
  assert.deepEqual(nightly[walk], baseline[walk]);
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
  const long = { ...input, jobResult: 'success', long: true, longCases: { [file]: { exact: true, required: ['gate > search'] } } };
  const writeLong = (status) => writeReport(join(dir, 'slow-shard-1', 'long.json'), { success: true, testResults: [{
    name: `/workspace/${file}`, status: 'passed', assertionResults: [{ ancestorTitles: [file, 'gate'], title: 'search', status }],
  }] });
  writeLong('passed');
  assert.deepEqual(summarizeShards(long).failures, []);
  writeLong('pending');
  assert.deepEqual(summarizeShards(long).failures[0].cases, ['required case skipped: gate > search']);
});
