// Integration test for the slow runner's exit status, not Vitest's own green summary.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { roninFirst, roninProof, roninRest } from './ronin-pr-parts.mjs';

const runtimeSkip = 'src/runtime-skip.test.ts';
const declaredSkip = 'src/declared-skip.test.ts';
const partial = 'src/partial.test.ts';
const measurement = 'src/mechanics/bandit/lieutenant.measure.test.ts';
const gatePress = 'src/world/journey/palace/gatePress.test.ts';
const runSave = 'src/game/runSave.test.ts';
const fastSibling = 'src/a.test.ts';
const worldReset = 'src/game/worldReset.test.ts';
const rewindSuite = 'a death takes the world back to the last save point, exactly as a reload does';
const decidingCase = 'a boss falls in the very step in which he comes back, and a gate’s lift is due in it: it lifts first, as for a reload (Sol)';
const decidingName = `${rewindSuite} > ${decidingCase}`;
const newGate = "a keeper's new gate case";
const newGateName = `${rewindSuite} > ${newGate}`;

const trialName = 'the full quiet rest';
const repeatTrialName = `${trialName} (other facings)`;

function fixture(t, { rewind, extraGate, optional = {}, repeat, trial, slowFast, ronin = false, retirement, affected, namedOnly = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'slow-test-activity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, contents, options) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents, options);
  };
  const row = (path, tier) => `${path}\t1\t${path}\t${tier}\tfixture\n`;
  const retiredTest = 'src/old.test.ts';
  const roster = retirement ? row(partial, 'nightly') : ronin ? row(roninProof, 'pr-long') : repeat || trial ? row(partial, 'pr') : rewind ? row(worldReset, 'pr') : row(runtimeSkip, 'pr') + row(declaredSkip, 'pr-long')
    + row(partial, 'pr') + row(measurement, 'nightly') + row(gatePress, 'nightly');
  const previous = retirement ? roster + row(retiredTest, 'pr') : roster;
  const changed = affected ?? (retirement ? [retiredTest] : ronin ? [roninProof] : repeat || trial ? [partial] : rewind ? [worldReset] : [runtimeSkip, declaredSkip, partial]);
  if (ronin) {
    const namedCase = (name, marker, fail = false) => {
      const [suite, title] = name.split(' > ');
      return `describe(${JSON.stringify(suite)}, () => it(${JSON.stringify(title)}, () => {
        console.log(${JSON.stringify(marker)});
        ${fail ? 'throw Error("Nightly repeat remains red");' : ''}
      }));`;
    };
    const fight = roninFirst.at(-1);
    put(roninProof, `import { describe, it } from 'vitest';
      ${roninFirst.filter((_, i) => ronin !== 'missing-first' || i !== 0).map((name) => namedCase(name, 'FIRST CASE')).join('\n')}
      ${roninRest.map((name) => namedCase(name, 'REST CASE')).join('\n')}
      ${namedCase(fight.replace(/1$/, '2'), 'NIGHT CASE', true)}
      it${ronin === 'skipped-new' ? '.skip' : ''}('new gate control', () => console.log('NEW CASE'));`);
  }
  put('scripts/slow-tests.tsv', roster);
  put('scripts/retired-proofs.json', JSON.stringify(retirement ? {
    [retiredTest]: { reason: 'Replaced by the new mechanic.', successors: [partial, fastSibling] },
  } : {}));
  // Inject a measured duration via Vitest's reporter hook; exercise the real runner without spending a minute.
  put('vite.config.mjs', `export default { test: { include: ["src/**/*.test.ts"]${slowFast ? `,
    reporters: [{ onTestModuleEnd(module) {
      const original = module.diagnostic.bind(module);
      module.diagnostic = () => ({ ...original(), collectDuration: 65_000 });
    } }]` : ''} } };\n`);
  put(runtimeSkip, 'import { it } from "vitest"; it("skips during execution", (ctx) => ctx.skip());\n');
  put(declaredSkip, 'import { it } from "vitest"; it.skip("skipped at declaration", () => {});\n');
  put(partial, 'import { it, expect } from "vitest"; it.skip("optional", () => {}); it("passes", () => expect(true).toBe(true));\n');
  put(measurement, 'import { it } from "vitest"; it.runIf(process.env.MEASURE === "1")("rows", () => { throw Error("measurement failed"); });\n');
  put(gatePress, 'import { it } from "vitest"; it("has 12 gates", () => {}); for (let i = 0; i < 13; i++) it.skip(`gate ${i}`, () => {});');
  put(runSave, 'import { it } from "vitest"; it.skip("saves", () => {});');
  put(fastSibling, `import { it } from "vitest"; it${retirement === 'skip' ? '.skip' : ''}("checks gameplay", () => { ${slowFast === 'fail' ? 'throw Error("gameplay failed");' : ''} });`);
  if (slowFast || retirement) put('src/0.test.ts', 'import { it } from "vitest"; it("runs in the other shard", () => {});');
  if (repeat) {
    const repeated = `import { describe, it } from 'vitest';
      describe('inventories (trim only named cases)', () => {
        it${repeat === 'skip-primary' ? '.skip' : ''}('seed 1: geometry', () => {});
        ${repeat === 'missing-repeat' ? '' : `it('seed 2: geometry', () => { throw Error('Nightly sees the bad second seed'); });`}
        it('seed 2: a different geometry check', () => console.log('kept unique alternate seed'));
        it${repeat === 'skip-new' ? '.skip' : ''}('new safety case', () => {});
      });`;
    put(partial, repeated);
    put(runSave, 'import { it } from "vitest"; it("saves", () => {});');
    put('src/b-repeat.test.ts', repeated);
  }
  if (trial) put(partial, `import { it } from 'vitest';
    it${trial === 'skip-primary' ? '.skip' : ''}(${JSON.stringify(trialName)}, () => console.log('PRIMARY REST'));
    it(${JSON.stringify(repeatTrialName)}, () => { throw Error('bad facing in Nightly'); });
  `);
  if (rewind) put(worldReset, `import { describe, it } from 'vitest';
    describe(${JSON.stringify(rewindSuite)}, () => {
      it('ordinary respawn', () => {});
      ${extraGate ? `it${extraGate === 'skipped' ? '.skip' : ''}(${JSON.stringify(newGate)}, () => { ${extraGate === 'red' ? 'throw Error("only Nightly sees this battle regression");' : ''} });` : ''}
      ${rewind === 'missing' ? '' : `it${rewind === 'skipped' ? '.skip' : ''}(${JSON.stringify(decidingCase)}, () => {});`}
    });
  `);
  // Supply only the merge-parent and changed-path facts used by the planner. Tests execute in real Vitest.
  put('bin/git', `#!${process.execPath}\nconst args = process.argv.slice(2).join(' ');
if (args === 'rev-list --parents -n 1 HEAD') console.log('merge base head');
else if (args === 'diff --name-only --no-renames -z HEAD^1 HEAD') process.stdout.write(${JSON.stringify(changed.join('\0') + '\0')});
else if (args === 'show HEAD^1:scripts/slow-tests.tsv') process.stdout.write(${JSON.stringify(previous)});
else if (args === 'ls-files -z -- src/ public/') process.stdout.write(${JSON.stringify(`${fastSibling}\0${runSave}\0`)});
else process.exit(2);
`, { mode: 0o755 });
  symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), join(root, 'node_modules'), 'dir');
  for (const file of ['test-suites.mjs', 'mechanic-proofs.mjs', 'slow-report.mjs', 'ronin-pr-parts.mjs', 'affected-fast.mjs']) {
    copyFileSync(new URL(`./${file}`, import.meta.url), join(root, 'scripts', file));
  }
  const sentinel = 'src/short-proof.test.ts';
  put(sentinel, 'import { describe, it } from "vitest"; describe("fort", () => { it("holds", () => {}); it("unselected", () => { throw Error("this must not run"); }); });');
  put('scripts/proof-cases.json', JSON.stringify({ longSearch: {}, nightlyDiagnostics: [],
    required: rewind ? { [worldReset]: namedOnly ? [decidingName] : [`${rewindSuite} > ordinary respawn`, decidingName] }
      : trial ? { [partial]: [trialName, repeatTrialName] } : {}, optional,
    prNamedCaseFiles: namedOnly ? [worldReset] : [],
    nightlyTrialRepeats: trial ? { [partial]: { [trialName]: repeatTrialName } } : {},
    nightlySeedRepeats: repeat ? Object.fromEntries([partial, 'src/b-repeat.test.ts'].map((file) => [file, {
      'inventories (trim only named cases) > seed 1: geometry': [2],
    }])) : ronin ? { [roninProof]: { [roninFirst.at(-1)]: [2] } } : {}, sentinels: {
    movement: { [sentinel]: { required: ['fort > holds'] } },
    'world-geometry': { [sentinel]: { required: ['fort > wrong gate'] } },
  } }));
  // Exercise an aliased script path on every platform (e.g. macOS's /tmp versus /private/tmp).
  const viaAlias = join(root, 'script-alias');
  symlinkSync(join(root, 'scripts'), viaAlias, 'dir');
  const summaryPath = join(root, 'summary.md');
  const run = (args, measure = '', env = {}) => {
    rmSync(summaryPath, { force: true });
    const { status, stdout, stderr, error } = spawnSync(process.execPath,
      [join(viaAlias, 'test-suites.mjs'), ...args, '--maxWorkers=1'], {
        cwd: root, encoding: 'utf8', timeout: 30_000,
        env: { ...process.env, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`, MEASURE: measure,
          ...(slowFast && { GITHUB_EVENT_NAME: 'pull_request' }), GITHUB_STEP_SUMMARY: summaryPath, FORCE_COLOR: '0', ...env },
      });
    assert.ifError(error);
    return { status, log: stdout + stderr, summary: existsSync(summaryPath) ? readFileSync(summaryPath, 'utf8') : '' };
  };
  run.pin = (command) => spawnSync('bash', ['-c', command], { cwd: root, encoding: 'utf8' });
  return run;
}

test('both Ronin parts run disjoint safety cases; only Nightly runs the named repeat', (t) => {
  const run = fixture(t, { ronin: true });
  const first = run(['pr-long', '--long-part=1']);
  const second = run(['pr-long', '--long-part=2']);
  for (const result of [first, second]) assert.equal(result.status, 0, result.log);
  assert.match(first.log, /FIRST CASE/);
  assert.doesNotMatch(first.log, /REST CASE|NEW CASE|NIGHT CASE/);
  assert.match(second.log, /REST CASE/);
  assert.match(second.log, /NEW CASE/);
  assert.doesNotMatch(second.log, /FIRST CASE|NIGHT CASE/);
  assert.match(second.summary, /not on the list yet/);
  const pin = second.summary.split('\n').find((line) => line.includes('list-case') && line.includes('new gate control'));
  assert.equal(run.pin(pin.trim()).status, 0);
  const night = run(['slow'], '', { RN_NIGHTLY_SEED_REPEATS: '1' });
  assert.equal(night.status, 1, night.log);
  assert.match(night.log, /Nightly repeat remains red/);
  const missing = fixture(t, { ronin: 'missing-first' })(['pr-long', '--long-part=1']);
  assert.equal(missing.status, 1, missing.log);
  assert.match(missing.log, /required case missing.*seed 1/);
  const skipped = fixture(t, { ronin: 'skipped-new' })(['pr-long', '--long-part=2']);
  assert.equal(skipped.status, 1, skipped.log);
  assert.match(skipped.log, /unexpected case skipped: new gate control/);
});

test('every selected slow file must run a test, not just every shard', (t) => {
  const run = fixture(t);
  const regular = run(['pr', '--shard=1/1']);
  assert.equal(regular.status, 1, regular.log);
  assert.ok(regular.log.includes(`FAILED ${runtimeSkip}: no test ran in a selected slow file`), regular.log);
  assert.ok(!regular.log.includes(`FAILED ${partial}`), regular.log);
  const extended = run(['pr-long']);
  assert.equal(extended.status, 1, extended.log);
  assert.ok(extended.log.includes(`FAILED ${declaredSkip}: no test ran in a selected slow file`), extended.log);
  const nightly = run(['slow', '--shard=1/1']);
  assert.equal(nightly.status, 1, nightly.log);
  for (const path of [runtimeSkip, declaredSkip]) {
    assert.ok(nightly.log.includes(`FAILED ${path}: no test ran in a selected slow file`), nightly.log);
  }
  const allowed = run(['slow', partial, measurement]);
  assert.equal(allowed.status, 0, allowed.log);
  assert.ok(allowed.log.includes(`NOTHING RAN allowed for ${measurement}:`), allowed.log);
  const failing = run(['slow', measurement], '1');
  assert.equal(failing.status, 1, failing.log);
  assert.ok(failing.log.includes('measurement failed'), failing.log);
  const gate = run(['slow', gatePress]);
  assert.equal(gate.status, 1, gate.log);
  assert.match(gate.log, /full gate proof must run all 11 gate cases/);
  const save = run(['fast', '--shard=2/2', fastSibling, runSave]);
  assert.equal(save.status, 1, save.log);
  assert.match(save.log, /no test ran in a required save proof/);
});

test('retirement runs the promoted Nightly successor and cannot silently skip the fast successor', (t) => {
  const run = fixture(t, { retirement: 'active' });
  const slow = run(['pr', '--shard=1/1']);
  assert.equal(slow.status, 0, slow.log);
  assert.ok(slow.log.includes(partial), slow.log);
  const fastArgs = ['fast', '--shard=2/2', 'src/0.test.ts', fastSibling];
  const fast = run(fastArgs);
  assert.equal(fast.status, 0, fast.log);
  assert.ok(fast.log.includes(fastSibling), fast.log);
  const skipped = fixture(t, { retirement: 'skip' })(fastArgs);
  assert.equal(skipped.status, 1, skipped.log);
  assert.ok(skipped.log.includes(`FAILED ${fastSibling}: no test ran in a successor proof`), skipped.log);
});

test('an affected-empty PR shard is green but the full fast lane sees the unrelated failure', (t) => {
  const run = fixture(t, { slowFast: 'fail', affected: ['docs/guide.md'] });
  const scoped = run(['fast', '--shard=2/2', '--affected']);
  assert.equal(scoped.status, 0, scoped.log);
  assert.match(scoped.log, /select 0 affected fast file/);
  const full = run(['fast', '--shard=2/2', 'src/0.test.ts', fastSibling]);
  assert.equal(full.status, 1, full.log);
  assert.ok(full.log.includes(`FAILED ${fastSibling}: failed`), full.log);
});

test('a fast file over 60 seconds warns without passing a real test failure', (t) => {
  for (const slowFast of ['pass', 'fail']) {
    const result = fixture(t, { slowFast })(['fast', '--shard=2/2', '--budget', 'src/0.test.ts', fastSibling]);
    assert.match(result.log, /WARNING: FAST BUDGET src\/a\.test\.ts: took \d+ ms, exceeded the 60000 ms/);
    assert.match(result.summary, /src\/a\.test\.ts: took \d+ ms/);
    assert.equal(result.status, slowFast === 'pass' ? 0 : 1, result.log);
    if (slowFast === 'fail') assert.match(result.log, /FAILED src\/a\.test\.ts: failed/);
  }
});

test('a passing respawn cannot hide a missing or skipped same-tick save and gate-lift case', (t) => {
  for (const rewind of ['active', 'skipped', 'missing']) {
    const result = fixture(t, { rewind })(['pr', '--shard=1/1']);
    assert.equal(result.status, rewind === 'active' ? 0 : 1, result.log);
    if (rewind !== 'active') assert.ok(result.log.includes(`required case ${rewind}: ${decidingName}`), result.log);
  }
});

test('a named PR slice runs only its required witness, but Nightly keeps the whole file', (t) => {
  const run = fixture(t, { rewind: 'active', namedOnly: true, extraGate: 'red' });
  const pr = run(['pr']);
  assert.equal(pr.status, 0, pr.log);
  assert.match(pr.summary, /Named PR proofs/);
  assert.ok(pr.summary.includes(decidingName));
  const night = run(['slow']);
  assert.equal(night.status, 1, night.log);
  assert.match(night.log, /only Nightly sees this battle regression/);
  for (const rewind of ['skipped', 'missing']) {
    const bad = fixture(t, { rewind, namedOnly: true })(['pr']);
    assert.equal(bad.status, 1, bad.log);
    assert.ok(bad.log.includes(`required case ${rewind}: ${decidingName}`), bad.log);
  }
});

test('a new unlisted skipped gate case fails even when all listed cases pass', (t) => {
  const result = fixture(t, { rewind: 'active', extraGate: 'skipped' })(['pr']);
  assert.equal(result.status, 1, result.log);
  assert.ok(result.log.includes(`unexpected case skipped: ${newGateName}`), result.log);
  const allowed = fixture(t, { rewind: 'active', extraGate: 'skipped', optional: { [worldReset]: {
    [newGateName]: 'Runs only in the long simulation.',
  } } })(['pr']);
  assert.equal(allowed.status, 0, allowed.log);
  assert.ok(!allowed.summary.includes(newGate));
});

test('a new passing gate case is named in the summary and its command pins it', (t) => {
  const run = fixture(t, { rewind: 'active', extraGate: 'passing' });
  const result = run(['pr']);
  assert.equal(result.status, 0, result.log);
  assert.ok(result.summary.includes(`${worldReset}** — not on the list yet:`), result.summary);
  const command = result.summary.split('\n').find((line) => line.trimStart().startsWith('node scripts/test-suites.mjs list-case'));
  assert.ok(command?.includes('new gate case'), result.summary);
  const pin = run.pin(command.trim());
  assert.ifError(pin.error);
  assert.equal(pin.status, 0, pin.stderr);
  assert.ok(pin.stderr.includes(newGateName), pin.stderr);
  const pinned = run(['pr']);
  assert.equal(pinned.status, 0, pinned.log);
  assert.ok(!pinned.summary.includes('not on the list yet'), pinned.summary);
});

test('PRs defer only named seed repeats; Nightly runs them even for normally fast files', (t) => {
  const run = fixture(t, { repeat: 'active' });
  for (const [args, env] of [
    [['pr'], {}],
    [['fast', '--shard=2/2', fastSibling, 'src/b-repeat.test.ts'], { GITHUB_EVENT_NAME: 'pull_request' }],
  ]) {
    const pr = run(args, '', env);
    assert.equal(pr.status, 0, pr.log);
    assert.match(pr.log, /kept unique alternate seed/);
    assert.match(pr.summary, /Repeated proof cases deferred to Nightly/);
  }
  for (const path of [partial, 'src/b-repeat.test.ts']) {
    const night = run(['slow', path], '', { RN_NIGHTLY_SEED_REPEATS: '1' });
    assert.equal(night.status, 1, night.log);
    assert.match(night.log, /Nightly sees the bad second seed/);
  }
  const manual = fixture(t, { repeat: 'missing-repeat' })(['slow', partial], '', { RN_NIGHTLY_SEED_REPEATS: '0' });
  assert.equal(manual.status, 0, manual.log);
  for (const [repeat, problem] of [
    ['skip-primary', 'required case skipped: inventories'],
    ['missing-repeat', 'optional case missing: inventories'],
    ['skip-new', 'unexpected case skipped: inventories'],
  ]) {
    const result = fixture(t, { repeat })(['pr']);
    assert.equal(result.status, 1, result.log);
    assert.ok(result.log.includes(problem), result.log);
  }
});

test('an exact repeated trial only defers to Nightly while its primary is mandatory on PRs', (t) => {
  const run = fixture(t, { trial: 'active' });
  const pr = run(['pr']);
  assert.equal(pr.status, 0, pr.log);
  assert.match(pr.log, /PRIMARY REST/);
  assert.doesNotMatch(pr.log, /bad facing in Nightly/);
  const night = run(['slow', partial], '', { RN_NIGHTLY_SEED_REPEATS: '1' });
  assert.equal(night.status, 1, night.log);
  assert.match(night.log, /bad facing in Nightly/);
  const skipped = fixture(t, { trial: 'skip-primary' })(['pr']);
  assert.equal(skipped.status, 1, skipped.log);
  assert.ok(skipped.log.includes(`required case skipped: ${trialName}`), skipped.log);
});

test('sentinel executes only the exact named case and fails for a different gate case', (t) => {
  const run = fixture(t);
  const pass = run(['sentinel', 'movement']);
  assert.equal(pass.status, 0, pass.log);
  const fail = run(['sentinel', 'world-geometry']);
  assert.equal(fail.status, 1, fail.log);
  assert.match(fail.log, /required case missing: fort > wrong gate/);
});
