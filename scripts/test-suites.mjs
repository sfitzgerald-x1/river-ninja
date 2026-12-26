// The fast / slow split of the test suite. scripts/slow-tests.tsv is the only slow roster; every other test file that
// vitest discovers is fast, so a new test file is fast without being listed anywhere.
//
//   node scripts/test-suites.mjs fast [--shard=N/M] [--budget] [--affected | exact test paths]
//   node scripts/test-suites.mjs slow [--shard=N/M] [exact test paths]     the whole roster, whatever changed
//   node scripts/test-suites.mjs pr [--shard=N/M]                          exact "pr" rows touched by the pull request
//   node scripts/test-suites.mjs pr-long [--long-part=1|2]                 the "pr-long" row when touched
//   node scripts/test-suites.mjs plan-pr                                   prints the required slow job matrix as JSON
//   node scripts/test-suites.mjs plan-ci                                   prints both slow and sentinel matrices, names optional omissions
//   node scripts/test-suites.mjs sentinel movement|world-geometry          runs only the named short cases
//   node scripts/test-suites.mjs guards                                    validates critical watches (also on fast shard 1)
//   node scripts/test-suites.mjs list-case [--journey-long] <file> '<full case name>'  pins a passing guarded case
//   execution commands also take --list (no execution) and --maxWorkers=N
//
// The pr commands need HEAD to be GitHub's merge commit of the pull request, fetched with its parents (fetch-depth: 2).
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkCases, contractPath, contractRuntimeChanged, fileCasePolicies, movement, nightlyRoster, requiredWatches, seedRepeatPolicies, selectSentinels, unlistedCaseSummary, validatePlayerMovementCoverage, validateRequiredWatches } from './mechanic-proofs.mjs';
import { mechanicOf, writeReport } from './slow-report.mjs';
import { roninFirst, roninPartPolicy, roninProof } from './ronin-pr-parts.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const MANIFEST = 'scripts/slow-tests.tsv';
const PROOF_CASES = 'scripts/proof-cases.json';
const RETIRED_PROOFS = 'scripts/retired-proofs.json';
const readCases = () => JSON.parse(readFileSync(resolve(ROOT, PROOF_CASES), 'utf8'));
const readRetiredProofs = () => JSON.parse(readFileSync(resolve(ROOT, RETIRED_PROOFS), 'utf8'));
const BUDGET_TARGET_MS = 30_000; // per fast test file, with --budget
const BUDGET_MS = 60_000; // conspicuous warning, never an assertion failure
const MAX_CRITICAL_JOBS = 8; // regular slow jobs; Ronin parts and short sentinels are separate
// Nine minutes of estimated wall time per regular PR shard. Files run in parallel: observed throughput is about 2.7
// roster seconds per wall-clock second. CI allows 30 minutes to accommodate slower runners and setup.
const PR_SHARD_SECONDS = 9 * 60 * 2.7;
const TIERS = ['pr', 'nightly', 'pr-long']; // all run in integration; only pr and pr-long can be required on a PR
// Exact opt-in diagnostics only; no exemption for a critical row or for a failing diagnostic.
const MEASUREMENT_ONLY = new Map([
  ['src/mechanics/bandit/lieutenant.measure.test.ts', 'the lieutenant timing rows run only when MEASURE is set'],
]);
// The fast save files are proofs, not opt-in diagnostics. The full gate-press run must exercise all 8 gates (11 before the garden of the four seasons, 9 before the brook door was walled up),
// the count and the mutation control; the short movement form intentionally executes only named cases.
const ALWAYS_ACTIVE = new Set(['runSave', 'resume', 'shrineResume', 'mapEdition', 'mapEditionPalace'].map((name) => `src/game/${name}.test.ts`));
const GATE_PRESS = 'src/world/journey/palace/gatePress.test.ts';
// Keep the Lead's fast safety floor while the narrower, named seed-1 proof inventory is prepared.
const PR_FAST_FLOOR = new Set([...ALWAYS_ACTIVE,
  'src/mechanics/bandit/kingWade.test.ts',
  'src/mechanics/enemies/battleActs.test.ts',
  'src/mechanics/enemies/battleOutsider.test.ts',
  'src/mechanics/enemies/battleRules.test.ts',
  'src/mechanics/enemies/turn.test.ts',
  'src/mechanics/player/arrivalScan.test.ts',
  'src/mechanics/player/returnSide.test.ts',
  'src/mechanics/player/wallRunAudit.test.ts',
  'src/mechanics/shared/berserkRespect.test.ts',
  'src/mechanics/shared/kinematicsTop.test.ts',
  'src/mechanics/shared/shrineQuiet.test.ts',
  'src/mechanics/shared/turn.test.ts',
]);

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0); // code units: the same order on every machine
const stat = (path) => lstatSync(resolve(ROOT, path), { throwIfNoEntry: false });
const log = (text) => console.error(`[test-suites] ${text}`); // stdout is only for --list and plan-pr
const cleanPath = (path) =>
  !/[\s\\*?]/.test(path) && path.replace(/\/$/, '').split('/').every((part) => part && part !== '.' && part !== '..');

/** The slow roster: [{ test, seconds, guards, tier }]. Any bad row fails every command, also those that wouldn't select it. */
export function loadManifest() {
  const entries = [];
  const problems = [];
  const seen = new Set();
  for (const [i, line] of readFileSync(resolve(ROOT, MANIFEST), 'utf8').split(/\r?\n/).entries()) {
    if (!line || line.startsWith('#')) continue;
    const bad = (why) => problems.push(`${MANIFEST}:${i + 1}: ${why}`);
    const columns = line.split('\t');
    if (columns.length !== 4 && columns.length !== 5) {
      bad(`expected 4 or 5 tab-separated columns, found ${columns.length}: ${line}`);
      continue;
    }
    const [test, seconds, watched, tier, mechanic] = columns;
    const guards = watched.split(' ');
    if (!/^src\/.+\.test\.ts$/.test(test) || !cleanPath(test)) bad(`not a src/….test.ts path: "${test}"`);
    else if (!stat(test)?.isFile()) bad(`no such test file: ${test}`);
    if (seen.has(test)) bad(`listed twice: ${test}`);
    seen.add(test);
    if (!/^[1-9]\d*$/.test(seconds)) bad(`${test}: seconds must be a positive integer, not "${seconds}"`);
    if (!TIERS.includes(tier)) bad(`${test}: the fourth column must be pr, nightly or pr-long, not "${tier}"`);
    if (tier === 'pr-long' && entries.some((entry) => entry.tier === tier)) bad(`${test}: only one row may be pr-long`);
    if ((tier !== 'nightly' || mechanic !== undefined) && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(mechanic ?? '')) bad(`${test}: expected a mechanic label`);
    for (const guard of guards) {
      const found = cleanPath(guard) ? stat(guard) : undefined;
      if (tier !== 'nightly' && guard.endsWith('/')) bad(`${test}: critical watches must be exact, not ${guard}`);
      if (!cleanPath(guard)) bad(`${test}: not a watched path: "${guard}" (one space between paths, none at the ends)`);
      else if (found && found.isDirectory() !== guard.endsWith('/')) bad(`${test}: a folder ends in "/", a file doesn't: ${guard}`);
      // A rename must update the critical watch in the same PR. Renames/deletions are compared on both sides of the merge.
      else if (!found && tier !== 'nightly') bad(`${test}: critical watch ${guard} does not exist; update the watch if moving the source`);
      else if (!found) log(`warning: ${MANIFEST}:${i + 1}: ${test} watches ${guard}, which doesn't exist`);
    }
    if (tier !== 'nightly' && new Set(guards).size !== guards.length) bad(`${test}: duplicate watch`);
    entries.push({ test, seconds: Number(seconds), guards, tier, mechanic });
  }
  if (!entries.length && !problems.length) problems.push(`${MANIFEST} has no entries`);
  if (problems.length) throw new Error(problems.join('\n'));
  return entries;
}

/** Whether this watched path is a folder that covers the file. Tests and Markdown below a folder count only by their exact path. */
const folderCovers = (guard, file) =>
  guard.endsWith('/') && file.startsWith(guard) && !file.endsWith('.test.ts') && !file.endsWith('.md');

/**
 * How strongly a pull request asks for a slow test, 0 first; undefined = not at all. A watched file that changed itself counts
 * before a watched folder with a change somewhere below it. Only optional rows can match a folder.
 */
function priorityOf({ test, guards }, changed) {
  if (changed.includes(test)) return 0;
  if (guards.some((guard) => changed.includes(guard))) return 1;
  if (guards.some((guard) => changed.some((file) => folderCovers(guard, file)))) return 2;
  return undefined;
}

function validateRetiredProofs(retired) {
  const testPath = (path) => typeof path === 'string' && /^src\/.+\.test\.ts$/.test(path) && cleanPath(path);
  if (!retired || typeof retired !== 'object' || Array.isArray(retired)) {
    throw new Error(`${RETIRED_PROOFS}: expected an object keyed by retired test path`);
  }
  for (const [file, entry] of Object.entries(retired)) {
    const bad = (reason) => { throw new Error(`${RETIRED_PROOFS}: ${file}: ${reason}`); };
    if (!testPath(file)) bad('expected a src/….test.ts path');
    if (stat(file)) bad('retired test file still exists');
    if (typeof entry?.reason !== 'string' || !entry.reason.trim() || /[\r\n]/.test(entry.reason)) bad('give a one-line reason');
    const successors = entry.successors;
    if (!Array.isArray(successors) || !successors.length || new Set(successors).size !== successors.length) {
      bad('give at least one successor, with no duplicates');
    }
    for (const successor of successors) {
      if (!testPath(successor) || !stat(successor)?.isFile()) bad(`successor test does not exist: ${successor}`);
    }
  }
}

/** Mechanical invariants, not an import-closure check: importing a fixture does not make it the mechanic under test. */
function checkGuards(manifest, retired) {
  validateRetiredProofs(retired);
  validatePlayerMovementCoverage(git('ls-files', '-z', '--', 'src/mechanics/player/').split('\0'));
  for (const source of new Set([...movement, ...Object.keys(requiredWatches)])) {
    if (!stat(source)?.isFile()) throw new Error(`required proof trigger does not exist: ${source}`);
  }
  for (const path of ALWAYS_ACTIVE) {
    if (!stat(path)?.isFile() || manifest.some(({ test }) => test === path)) throw new Error(`required save proof must stay in the fast suite: ${path}`);
  }
  for (const path of PR_FAST_FLOOR) {
    if (!stat(path)?.isFile() || manifest.some(({ test }) => test === path)) throw new Error(`required PR safety proof must stay in the fast suite: ${path}`);
  }
  validateRequiredWatches(manifest, Object.keys(requiredWatches));
  const contract = readCases();
  const policies = fileCasePolicies(contract, { nightlySeedRepeats: true });
  const namedOnly = contract.prNamedCaseFiles ?? [];
  const repeats = seedRepeatPolicies(contract);
  if (!Array.isArray(namedOnly) || new Set(namedOnly).size !== namedOnly.length) throw new Error('invalid prNamedCaseFiles');
  for (const path of namedOnly) {
    if (!Object.hasOwn(contract.required, path) || Object.hasOwn(repeats, path)
      || !manifest.some(({ test, tier }) => test === path && tier === 'pr')) {
      throw new Error(`PR named-case file must be a required proof with named cases and no repeat filter: ${path}`);
    }
  }
  const caseName = (name) => typeof name === 'string' && name.trim() && !/[\r\n]/.test(name);
  for (const path of new Set([...ALWAYS_ACTIVE, ...Object.values(requiredWatches).flat(), ...Object.keys(policies)])) {
    const names = policies[path]?.required;
    if (!stat(path)?.isFile() || !Array.isArray(names) || !names.length || !names.every(caseName) || new Set(names).size !== names.length) {
      throw new Error(`required proof must have a valid named case policy: ${path}`);
    }
  }
  const long = fileCasePolicies(contract, { longSearch: true });
  for (const file of Object.keys(contract.journeyLong ?? {})) {
    const names = long[file].required;
    if (!file.startsWith('src/world/journey/') || !names.every(caseName) || new Set(names).size !== names.length
      || names.some((name) => Object.hasOwn(long[file].optional, name))) throw new Error(`invalid Journey long policy: ${file}`);
  }
  log(`${manifest.filter(({ tier }) => tier !== 'nightly').length} critical proofs have exact watches and the required save/gate floors`);
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The PR's change against its target, even when git detects a rename (both exact paths matter). */
function changedInMerge() {
  const parents = git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').slice(1);
  if (parents.length !== 2) {
    throw new Error(`HEAD must be the pull request's merge commit with both parents fetched; it has ${parents.length} parent(s)`);
  }
  return git('diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean);
}

/** Shared by the CI planner, the actual sharded worker and the historical replay. */
export function makePrPlan(entries, changed, { previous, runtimeContract = true, retired = readRetiredProofs() } = {}) {
  validateRequiredWatches(entries, changed);
  validateRetiredProofs(retired);
  const byFile = new Map(entries.map((entry) => [entry.test, entry]));
  const keep = new Map();
  const retirements = new Set(changed.filter((file) => Object.hasOwn(retired, file)));
  // Adding a required proof must run it even if the PR only moves it out of fast CI or promotes it from nightly.
  // A standalone watch query without a baseline is not a roster migration.
  if (previous) {
    const previouslyRequired = new Set(previous.filter(({ tier }) => tier !== 'nightly').map(({ test }) => test));
    for (const { test, tier } of entries) {
      if (tier !== 'nightly' && !previouslyRequired.has(test)) keep.set(test, tier);
    }
  }
  for (const old of previous ?? []) {
    if (old.tier === 'nightly') continue;
    const current = byFile.get(old.test);
    if (!current) {
      if (!Object.hasOwn(retired, old.test)) throw new Error(`required proof ${old.test} was removed; keep it in the roster so this PR can prove the change`);
      retirements.add(old.test);
      continue;
    }
    // #594 is the migration from broad legacy watches. Modern watch edits must exercise the affected proof once.
    const changedWatch = old.mechanic && (old.guards.length !== current.guards.length
      || old.guards.some((path) => !current.guards.includes(path)));
    const samePrMatch = old.mechanic && priorityOf(old, changed) !== undefined;
    if (current.tier !== old.tier || changedWatch || samePrMatch) {
      keep.set(old.test, current.tier === 'nightly' || old.tier === 'pr-long' ? old.tier : current.tier);
    }
  }
  const fastSuccessors = new Set();
  for (const file of retirements) {
    for (const successor of retired[file].successors) {
      const row = byFile.get(successor);
      // The three required fast jobs already include every discovered unrostered file; don't run it twice.
      if (!row) fastSuccessors.add(successor);
      else keep.set(successor, keep.get(successor) ?? (row.tier === 'nightly' ? 'pr' : row.tier));
    }
  }
  const touched = entries.map((entry) => keep.has(entry.test)
    ? { ...entry, tier: keep.get(entry.test), priority: 0 }
    : { ...entry, priority: priorityOf(entry, changed) }).filter(({ priority }) => priority !== undefined);
  const optional = touched.filter(({ tier }) => tier === 'nightly');
  const required = touched.filter(({ tier }) => tier !== 'nightly');
  const long = required.filter(({ tier }) => tier === 'pr-long');
  if (long.length > 1) throw new Error(`keep at most one extended proof in this PR: ${long.map(({ test }) => test).join(', ')}`);
  const shards = packPr(required);
  const cases = readCases().sentinels;
  const sentinels = selectSentinels(runtimeContract ? changed : changed.filter((path) => path !== contractPath), cases);
  const selected = new Set(required.map(({ test }) => test));
  const notSelected = entries.filter(({ test }) => !selected.has(test)).map(({ test }) => test);
  const partial = [...new Set(sentinels.flatMap((name) => Object.keys(cases[name])))];
  return { required, optional, shards, long, jobs: planPr(shards, long[0]?.test), sentinels, notSelected, partial,
    fastSuccessors: [...fastSuccessors].sort(byName) };
}

const emptyShards = (count) => Array.from({ length: count }, () => ({ seconds: 0, tests: [] }));

/** Deals the entries out, in their order, to shards of PR_SHARD_SECONDS (over that only alone). Returns those that fit nowhere. */
function fillShards(shards, entries) {
  return entries.filter((entry) => {
    const open = shards.filter(({ seconds }) => !seconds || seconds + entry.seconds <= PR_SHARD_SECONDS);
    if (open.length) addToLightest(open, entry);
    return !open.length;
  });
}

/** As few machines as fit the critical tests. Nightly entries never enter a required PR job. */
function packPr(selected) {
  const critical = selected.filter(({ tier }) => tier === 'pr')
    .sort((a, b) => b.seconds - a.seconds || byName(a.test, b.test));

  let base = [];
  for (let left = fillShards(base, critical); left.length; left = fillShards(base, critical)) {
    if (base.length === MAX_CRITICAL_JOBS) {
      throw new Error([
        `${left.length} critical slow test file(s) don't fit on ${MAX_CRITICAL_JOBS} machines of ${PR_SHARD_SECONDS} s: split the pull request, or make them faster`,
        ...left.map(({ test, seconds }) => `NOT PLANNED ${test} (${seconds} s)`),
      ].join('\n'));
    }
    base = emptyShards(base.length + 1);
  }

  return base;
}

/**
 * Regular jobs keep their shard numbers. Queue both Ronin parts ahead of the normal jobs without appending either
 * to a regular shard: a full eight-shard plan still gets both parts, under the same concurrency cap.
 */
function planPr(shards, extendedFile) {
  const normal = shards.length;
  const jobs = shards.map(({ seconds }, i) => ({ shard: i + 1, normal, extended: false, seconds }));
  if (extendedFile === roninProof) {
    for (const longPart of [1, 2]) jobs.push({ shard: normal + longPart, normal: 0, extended: true, seconds: 0, longPart });
  } else if (extendedFile) {
    if (normal < MAX_CRITICAL_JOBS) jobs.push({ shard: normal + 1, normal: 0, extended: true, seconds: 0 });
    else jobs[normal - 1].extended = true;
  }
  return jobs.sort((a, b) => Number(b.extended) - Number(a.extended) || b.seconds - a.seconds || a.shard - b.shard);
}

/** Lists test files on the run's summary page, if there is one. */
function summarize(heading, intro, items) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${heading}\n\n${intro}:\n\n${items.map((item) => `- ${item}\n`).join('')}\n`);
}

function reportOptional(entries) {
  if (!entries.length) return;
  const title = `${entries.length} matching optional slow test file(s) did not enter the required PR jobs; use Tests on demand with the exact path(s)`;
  for (const { test, seconds } of entries) log(`OPTIONAL ${test} (${seconds} s)`);
  summarize('Optional slow tests', title, entries.map(({ test, seconds }) => `\`${test}\` (${seconds} s)`));
}

/** Names every file that ran no test, including required slow files that will fail the run. */
function reportIdle(idle) {
  if (!idle.length) return;
  const title = `${idle.length} test file(s) ran no test, as all of theirs are skipped: they prove nothing here`;
  log(`NOTHING RAN ${title}:`);
  for (const path of idle) log(`NOTHING RAN in ${path}`);
  summarize('Test files in which nothing ran', title, idle.map((path) => `\`${path}\``));
}

/** Unweighted deal for the short sentinel sets and ad hoc shard counts. */
const dealShard = (tests, { index, count }) => [...tests].sort(byName).filter((_, i) => i % count === index - 1);

/** The three CI fast jobs use the same deterministic load estimate; new or untimed files still run. */
export function fastShard(tests, part, { defaultSeconds, secondsByFile }) {
  if (!Number.isFinite(defaultSeconds) || defaultSeconds <= 0 || !secondsByFile || Array.isArray(secondsByFile)
    || typeof secondsByFile !== 'object' || Object.values(secondsByFile).some((v) => !Number.isFinite(v) || v <= 0)) {
    throw new Error('invalid fast timing weights');
  }
  return balanceShard(tests.map((test) => ({ test, seconds: secondsByFile[test] ?? defaultSeconds })), part);
}

function addToLightest(shards, { test, seconds }) {
  const lightest = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
  lightest.seconds += seconds;
  lightest.tests.push(test);
}

/** Slow files: largest first, each to the shard with the least work so far. */
function balanceShard(entries, { index, count }) {
  const shards = emptyShards(count);
  for (const entry of [...entries].sort((a, b) => b.seconds - a.seconds || byName(a.test, b.test))) addToLightest(shards, entry);
  return shards[index - 1].tests;
}

function parseShard(text) {
  if (text === undefined) return undefined;
  const [, index, count] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(text) ?? []).map(Number);
  if (!index || index > count) throw new Error(`--shard must be N/M with 1 ≤ N ≤ M, not "${text}"`);
  return { index, count };
}

/** Runs exactly these specifications. Sets process.exitCode on any failure, and never back to 0. */
async function run(vitest, specs, { budget, slowTiers, casePolicy, report, part, manifest, longSearch, successors }) {
  await vitest.standalone(); // initializes the reporters
  const { unhandledErrors } = await vitest.runTestSpecifications(specs);
  const problems = [];
  const idle = [];
  const overruns = [];
  const files = [];
  const failures = [];
  const unlistedCases = Object.create(null);
  const failure = (file, reason, cases = []) => {
    problems.push(`${file}: ${reason}`);
    failures.push({ file, mechanic: mechanicOf(file, manifest), reason, cases });
  };
  if (unhandledErrors.length) {
    const reason = `${unhandledErrors.length} unhandled error(s), printed above`;
    problems.push(reason);
    failures.push({ reason });
  }
  for (const spec of specs) {
    const path = pathOf(vitest, spec);
    const module = spec.testModule;
    if (!module) {
      failure(path, 'no result was reported');
      continue;
    }
    const state = module.state();
    const cases = [...module.children.allTests()].map((test) => ({ name: test.fullName, state: test.result().state }));
    if (casePolicy?.[path]) {
      const policy = casePolicy[path];
      const { problems, unlisted } = checkCases(cases.filter(({ name }) => !policy.exclude?.(name)), policy);
      if (problems.length) failure(path, problems.join('\n'), problems);
      if (unlisted.length) (unlistedCases[path] ??= []).push(...unlisted);
    }
    if (slowTiers && path === GATE_PRESS && (cases.length < 10 || cases.some(({ state }) => state === 'skipped'))) {
      failure(path, 'the full gate proof must run all 8 gate cases, the count and the control');
    }
    if (!module.ok() || (state !== 'passed' && state !== 'skipped')) failure(path, state,
      cases.filter(({ state }) => state === 'failed').map(({ name }) => name));
    // Not `state`: a file whose tests skip themselves while running counts as passed in Vitest.
    else if (!cases.some(({ state }) => state === 'passed')) {
      idle.push(path);
      if (slowTiers) {
        const reason = slowTiers.get(path) === 'nightly' && MEASUREMENT_ONLY.get(path);
        if (reason) log(`NOTHING RAN allowed for ${path}: ${reason}`);
        else failure(path, 'no test ran in a selected slow file');
      } else if (ALWAYS_ACTIVE.has(path)) failure(path, 'no test ran in a required save proof');
      else if (successors.has(path)) failure(path, 'no test ran in a successor proof');
    }
    // `duration` starts after the import, so the three don't overlap; collect holds the level builds done at import
    const { setupDuration, collectDuration, duration } = module.diagnostic();
    const ms = setupDuration + collectDuration + duration;
    files.push({ file: path, mechanic: mechanicOf(path, manifest), state, elapsedMs: Number.isFinite(ms) ? Math.ceil(ms) : null });
    if (budget && ms > BUDGET_TARGET_MS) {
      const result = `${path}: took ${Math.ceil(ms)} ms`;
      const status = ms > BUDGET_MS
        ? `exceeded the ${BUDGET_MS} ms threshold (warning only)`
        : `over the ${BUDGET_TARGET_MS} ms target`;
      log(`WARNING: FAST BUDGET ${result}, ${status}`);
      overruns.push(`${result}, ${status}`);
    } else if (budget && ms >= 20_000) {
      log(`NEAR BUDGET ${path}: took ${Math.ceil(ms)} ms out of the ${BUDGET_TARGET_MS} ms target`);
    }
  }
  if (overruns.length) summarize('Fast files over the 30-second target', 'Shrink these files or move them into the slow roster', overruns);
  reportIdle(idle);
  const inventory = unlistedCaseSummary(unlistedCases, { long: longSearch });
  if (inventory) {
    log(inventory);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${inventory}\n`);
  }
  if (report) writeReport(report, { version: 1, sha: process.env.GITHUB_SHA || git('rev-parse', 'HEAD').trim(),
    shard: `${part.index}/${part.count}`, files, failures, unlistedCases });
  if (problems.length) throw new Error(problems.join('\n'));
}

const pathOf = (vitest, spec) => relative(vitest.config.root, spec.moduleId).replaceAll('\\', '/');

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      shard: { type: 'string' },
      maxWorkers: { type: 'string' },
      list: { type: 'boolean' },
      budget: { type: 'boolean' },
      affected: { type: 'boolean' },
      'journey-long': { type: 'boolean' },
      'long-part': { type: 'string' },
    },
  });
  const [command, ...only] = positionals;
  if (command === 'list-case') {
    const [file, name] = only;
    if (Object.keys(values).some((key) => key !== 'journey-long') || only.length !== 2 || !name.trim() || /[\r\n]/.test(name)) {
      throw new Error("expected list-case <file> '<full case name>'");
    }
    const contract = readCases();
    if (file !== roninProof && !Object.hasOwn(contract.required, file)) throw new Error(`not a guarded proof: ${file}`);
    const long = values['journey-long'];
    if (long && !file.startsWith('src/world/journey/')) throw new Error(`not a Journey long proof: ${file}`);
    if (fileCasePolicies(contract, { longSearch: long })[file]?.required.includes(name)
      || (file === roninProof && [1, 2].some((part) => roninPartPolicy(part).required.includes(name)))) return;
    if (Object.hasOwn(contract.optional?.[file] ?? {}, name)) throw new Error(`already listed as optional: ${name}`);
    const required = long ? ((contract.journeyLong ??= {})[file] ??= []) : (contract.required[file] ??= []);
    required.push(name);
    writeFileSync(resolve(ROOT, PROOF_CASES), `${JSON.stringify(contract, null, 2)}\n`);
    log(`listed as required in ${file}: ${name}`);
    return;
  }
  if (values['journey-long']) throw new Error('--journey-long is only for list-case');
  const longPart = Number(values['long-part'] ?? 0);
  if (values['long-part'] !== undefined && (command !== 'pr-long' || !/^[12]$/.test(values['long-part']))) {
    throw new Error('--long-part=1 or --long-part=2 is only for pr-long');
  }
  const planning = command === 'plan-pr' || command === 'plan-ci';
  const sentinel = command === 'sentinel';
  if (!planning && !sentinel && !['fast', 'slow', 'pr', 'pr-long', 'guards'].includes(command)) {
    throw new Error(`expected fast, slow, pr, pr-long, plan-pr, plan-ci, sentinel or guards, not "${command ?? ''}"`);
  }
  if ((planning || command === 'guards') && Object.keys(values).length) throw new Error(`${command} takes no options`);
  if ((sentinel || command === 'pr-long') && values.shard !== undefined) throw new Error(`${command} takes no --shard`);
  if (sentinel ? only.length !== 1 || !['movement', 'world-geometry'].includes(only[0]) : only.length && !['fast', 'slow'].includes(command)) {
    throw new Error(sentinel ? 'expected sentinel movement or sentinel world-geometry' : `${command} takes no paths`);
  }
  if (values.budget && command !== 'fast') throw new Error('--budget is only for fast');
  if (values.affected && (command !== 'fast' || only.length)) throw new Error('--affected is only for fast without explicit paths');
  if (values.maxWorkers !== undefined && !/^[1-9]\d*$/.test(values.maxWorkers)) throw new Error('--maxWorkers must be a positive integer');
  const shard = parseShard(values.shard);

  process.chdir(ROOT); // vite.config.ts resolves its paths from the current folder
  const manifest = loadManifest();
  const retired = readRetiredProofs();
  const fast = command === 'fast';
  if (command === 'guards' || (fast && (shard?.index ?? 1) === 1)) checkGuards(manifest, retired);
  if (command === 'guards') return;
  let roster = manifest;
  let planned; // the shards of pr
  if (planning || command === 'pr' || command === 'pr-long') {
    const changed = changedInMerge();
    const previous = git('show', `HEAD^1:${MANIFEST}`).split(/\r?\n/).filter((line) => line && !line.startsWith('#')).map((line) => {
      const [test, , watched, tier, mechanic] = line.split('\t');
      return { test, guards: watched.split(' '), tier, mechanic };
    });
    const runtimeContract = changed.includes(contractPath)
      && contractRuntimeChanged(git('show', `HEAD^1:${contractPath}`), readFileSync(contractPath, 'utf8'));
    const { required, optional, shards, long, jobs, sentinels, notSelected, partial, fastSuccessors } = makePrPlan(manifest, changed, { previous, runtimeContract, retired });
    log(`${changed.length} changed files select ${required.length} required slow files and ${sentinels.length} sentinel sets`);
    if (planning) {
      reportOptional(optional);
      if (command === 'plan-ci') summarize('Required PR proofs', 'Selected by their exact watches or a short sentinel trigger',
        [...required.map(({ test, mechanic }) => `\`${test}\` — ${mechanic ?? 'retirement successor'}`),
          ...fastSuccessors.map((test) => `\`${test}\` — retirement successor in fast CI`), ...sentinels.map((name) => `sentinel: ${name}`)]);
      console.log(JSON.stringify(command === 'plan-ci' ? { jobs, sentinels, optional: optional.map(({ test }) => test), notSelected, partial } : jobs));
      return;
    }
    if (command === 'pr') {
      if (shard && shard.count !== shards.length) {
        throw new Error(`--shard=${values.shard} doesn't match the plan of ${shards.length} shard(s)`);
      }
      planned = shards.map(({ tests }) => tests);
      roster = required.filter(({ tier }) => tier === 'pr');
    } else {
      roster = long;
      if (longPart && roster[0]?.test !== roninProof) throw new Error('a split pr-long part requires the selected Ronin proof');
    }
  }
  const shogunDiagnostics = command === 'slow' && process.env.RN_SHOGUN_DIAGNOSTICS === '1';
  if (!fast) {
    // Measurements cannot be shortened without changing the case title (e.g. CHASES or FIGHT_FROM).
    for (const key of ['CHASES', 'CHASE_FREE', 'FIGHTS', 'FIGHT_FROM']) delete process.env[key];
    if (sentinel || command === 'pr' || command === 'pr-long') delete process.env.GATE_TRIES;
    if (shogunDiagnostics) process.env.SHOGUN_ROWS = '1';
    else delete process.env.SHOGUN_ROWS;
  }
  const contract = readCases();
  const repeats = seedRepeatPolicies(contract);
  const prSeedRepeats = command === 'pr' || command === 'pr-long' || (fast && process.env.GITHUB_EVENT_NAME === 'pull_request');
  // Fast repeat files still run as fast files on every PR. Include their full forms in the existing Nightly shards.
  const nightlySeedRepeats = command === 'slow' && process.env.RN_NIGHTLY_SEED_REPEATS === '1';
  if (nightlySeedRepeats) {
    roster = nightlyRoster(roster, contract);
  }
  const sentinelCases = sentinel ? contract.sentinels[only[0]] : undefined;
  if (sentinel) {
    if (process.env.JOURNEY_LONG || process.env.PALACE_GATE_SEARCH === '1') throw new Error('sentinels require the default form');
    roster = Object.keys(sentinelCases).map((test) => ({ test }));
  }

  // what vitest's own command line sets before it creates an instance
  process.env.TEST = 'true';
  process.env.VITEST = 'true';
  process.env.NODE_ENV ??= 'test';
  const { createVitest } = await import('vitest/node');
  // Agents' worktrees share one node_modules through a symlink, so nothing may be written there: the cache goes to the
  // ignored .vite/, and the native config loader (Node 22.18+) needs no temporary file in node_modules/.vite-temp.
  const vitest = await createVitest(
    { watch: false, configLoader: 'native', ...(values.maxWorkers && { maxWorkers: Number(values.maxWorkers) }) },
    { cacheDir: resolve(ROOT, '.vite/test-suites') },
  );
  try {
    const specs = Map.groupBy(await vitest.globTestSpecifications(), (spec) => pathOf(vitest, spec));
    const lost = manifest.filter(({ test }) => !specs.has(test));
    if (lost.length) throw new Error(lost.map(({ test }) => `${MANIFEST}: vitest doesn't discover ${test}`).join('\n'));
    const successors = new Set(Object.values(retired).flatMap(({ successors }) => successors));
    const undiscovered = [...successors].filter((test) => !specs.has(test));
    if (undiscovered.length) throw new Error(`${RETIRED_PROOFS}: vitest doesn't discover ${undiscovered.join(', ')}`);

    const slow = new Set(manifest.map(({ test }) => test));
    let tier = fast ? [...specs.keys()].filter((test) => !slow.has(test)).map((test) => ({ test })) : roster;
    if (values.affected) {
      if ((shard?.index ?? 1) === 1) {
        const absent = [...PR_FAST_FLOOR].filter((test) => !specs.has(test));
        if (absent.length) throw new Error(`vitest didn't discover required fast safety proofs: ${absent.join(', ')}`);
      }
      const { selectAffectedFast } = await import('./affected-fast.mjs');
      const files = git('ls-files', '-z', '--', 'src/', 'public/').split('\0').filter(Boolean);
      const changed = changedInMerge();
      const affected = new Set(selectAffectedFast(tier.map(({ test }) => test), changed, files));
      log(`${changed.length} changed path(s) select ${affected.size} affected fast file(s), plus the protected fast floor`);
      // An explicitly retired proof can name an unrelated fast successor. Keep it on the retirement PR.
      const retirementList = resolve(ROOT, 'scripts/retired-proofs.json');
      if (existsSync(retirementList)) {
        const retired = JSON.parse(readFileSync(retirementList, 'utf8'));
        for (const path of changed) for (const successor of retired[path]?.successors ?? []) affected.add(successor);
      }
      tier = tier.filter(({ test }) => affected.has(test) || PR_FAST_FLOOR.has(test));
    }
    const paths = sentinel ? [] : only;
    const strangers = paths.filter((path) => !tier.some(({ test }) => test === path));
    if (strangers.length) throw new Error(strangers.map((path) => `not a ${command} test file: ${path}`).join('\n'));
    if (paths.length) tier = tier.filter(({ test }) => paths.includes(test));

    const part = shard ?? { index: 1, count: 1 };
    let tests;
    if (fast && part.count === 3) {
      const weights = JSON.parse(readFileSync(resolve(ROOT, 'scripts/fast-test-weights.json'), 'utf8'));
      tests = fastShard(tier.map(({ test }) => test), part, weights);
    } else if (fast || sentinel) tests = dealShard(tier.map(({ test }) => test), part);
    else if (planned) tests = shard ? planned[shard.index - 1] : planned.flat();
    else tests = balanceShard(tier, part);
    log(`${command} ${part.index}/${part.count}: ${tests.length} of ${tier.length} test files`);
    if (!tests.length) {
      if (values.affected) return; // a valid scoped inventory can be empty, including on only one of its shards
      throw new Error('no test file is selected: this is not a pass');
    }
    const absent = tests.filter((test) => !specs.has(test));
    if (absent.length) throw new Error(`vitest didn't discover selected files: ${absent.join(', ')}`);
    if (values.list) console.log(tests.sort(byName).join('\n'));
    else {
      const longSearch = !fast && process.env.PALACE_GATE_SEARCH === '1';
      const casePolicy = sentinel ? Object.fromEntries(Object.entries(sentinelCases).map(([file, policy]) => [
        file, { ...policy, filtered: true },
      ])) : fileCasePolicies(contract, { longSearch, shogunDiagnostics, prSeedRepeats, nightlySeedRepeats });
      const picked = tests.flatMap((test) => specs.get(test));
      const escape = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (longPart) casePolicy[roninProof] = roninPartPolicy(longPart, casePolicy[roninProof]);
      if (sentinel) for (const spec of picked) spec.testNames = sentinelCases[pathOf(vitest, spec)].required;
      if (prSeedRepeats) {
        const omitted = [];
        const witnesses = [];
        const namedOnly = new Set(command === 'pr' ? contract.prNamedCaseFiles : []);
        for (const spec of picked) {
          const file = pathOf(vitest, spec);
          if (namedOnly.has(file)) {
            const required = contract.required[file];
            casePolicy[file] = { required, filtered: true };
            spec.testNames = required;
            witnesses.push(...required.map((name) => `\`${file}\` — ${name}`));
            continue;
          }
          const names = repeats[file]?.defer ?? [];
          const roninPart = file === roninProof ? longPart : 0;
          if (roninPart === 1) {
            spec.testNamePattern = new RegExp(`^(?:${roninFirst.map(escape).join('|')})$`);
          } else if (names.length || roninPart === 2) {
            const excluded = roninPart === 2 ? [...names, ...roninFirst] : names;
            spec.testNamePattern = new RegExp(`^(?!(?:${excluded.map(escape).join('|')})$)`);
          }
          if (names.length && roninPart !== 1) omitted.push(`${file}: ${names.length} case(s)`);
        }
        if (omitted.length) summarize('Repeated proof cases deferred to Nightly', 'Their named witnesses and unlisted cases still run', omitted);
        if (witnesses.length) summarize('Named PR proofs', 'Only these cases run here; the full files run in Nightly', witnesses);
      }
      await run(vitest, picked, {
        budget: values.budget, casePolicy, manifest: command === 'slow' ? roster : manifest, part, longSearch, successors,
        slowTiers: fast || sentinel ? undefined : new Map(tier.map(({ test, tier }) => [test, tier])),
        report: command === 'slow' ? process.env.RN_SLOW_REPORT : undefined,
      });
    }
  } catch (error) {
    fail(error); // before closing, so that a hanging close can't hide it
  } finally {
    await vitest.exit(); // close(), and end the process if something keeps it alive, as vitest's command line does
  }
}

function fail(error) {
  process.exitCode = 1;
  for (const line of String(error?.message ?? error).split('\n')) log(`FAILED ${line}`);
}

// Node resolves symlinks in import.meta.url, but argv[1] can still name e.g. macOS's /tmp alias.
const entry = process.argv[1];
if (entry && existsSync(entry) && realpathSync(entry) === fileURLToPath(import.meta.url)) await main().catch(fail);
