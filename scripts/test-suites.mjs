// The fast / slow split of the test suite. scripts/slow-tests.tsv is the only slow roster; every other test file that
// vitest discovers is fast, so a new test file is fast without being listed anywhere.
//
//   node scripts/test-suites.mjs fast [--shard=N/M] [--budget] [exact test paths]
//   node scripts/test-suites.mjs slow [--shard=N/M] [exact test paths]     the whole roster, whatever changed
//   node scripts/test-suites.mjs pr   [--shard=N/M]                        the "pr" and "nightly" rows this pull request touches,
//                                                                          every "pr" one, "nightly" as far as they fit (packPr)
//   node scripts/test-suites.mjs pr-long                                   the "pr-long" row, if this pull request touches it
//   node scripts/test-suites.mjs plan-pr                                   prints the CI jobs for both as JSON (see planPr), and
//                                                                          on stderr the "nightly" rows that don't fit; fails
//                                                                          if a "pr" row doesn't
//   node scripts/test-suites.mjs guards                                    checks that the "pr" and "pr-long" rows watch what their
//                                                                          tests import (fast does it too, on its first shard)
//   all but plan-pr and guards also take --list (print the paths, run nothing) and --maxWorkers=N
//
// The pr commands need HEAD to be GitHub's merge commit of the pull request, fetched with its parents (fetch-depth: 2).
import { execFileSync } from 'node:child_process';
import { appendFileSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ROOT = resolve(import.meta.dirname, '..');
const MANIFEST = 'scripts/slow-tests.tsv';
const BUDGET_TARGET_MS = 30_000; // per fast test file, with --budget
const BUDGET_MS = 60_000; // PR hard limit; keep warning at 30 s, even on slower GitHub runners
const MAX_PR_JOBS = 3; // the slow machines of a pull request...
const MAX_CRITICAL_JOBS = 8; // ...and as many as this when its "pr" and "pr-long" tests need them
// Nine minutes of estimated wall time per regular PR shard. Files run in parallel: observed throughput is about 2.7
// roster seconds per wall-clock second. CI allows 30 minutes to accommodate slower runners and setup.
const PR_SHARD_SECONDS = 9 * 60 * 2.7;
const TIERS = ['pr', 'nightly', 'pr-long']; // all of them are slow, and run on a pull request that touches them
// Exact opt-in diagnostics only; no exemption for a critical row or for a failing diagnostic.
const MEASUREMENT_ONLY = new Map([
  ['src/mechanics/bandit/lieutenant.measure.test.ts', 'the lieutenant timing rows run only when MEASURE is set'],
]);

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0); // code units: the same order on every machine
const stat = (path) => lstatSync(resolve(ROOT, path), { throwIfNoEntry: false });
const log = (text) => console.error(`[test-suites] ${text}`); // stdout is only for --list and plan-pr
const cleanPath = (path) =>
  !/[\s\\*?]/.test(path) && path.replace(/\/$/, '').split('/').every((part) => part && part !== '.' && part !== '..');

/** The slow roster: [{ test, seconds, guards, tier }]. Any bad row fails every command, also those that wouldn't select it. */
function loadManifest() {
  const entries = [];
  const problems = [];
  const seen = new Set();
  for (const [i, line] of readFileSync(resolve(ROOT, MANIFEST), 'utf8').split(/\r?\n/).entries()) {
    if (!line || line.startsWith('#')) continue;
    const bad = (why) => problems.push(`${MANIFEST}:${i + 1}: ${why}`);
    const columns = line.split('\t');
    if (columns.length !== 4) {
      bad(`expected 4 tab-separated columns, found ${columns.length}: ${line}`);
      continue;
    }
    const [test, seconds, watched, tier] = columns;
    const guards = watched.split(' ');
    if (!/^src\/.+\.test\.ts$/.test(test) || !cleanPath(test)) bad(`not a src/….test.ts path: "${test}"`);
    else if (!stat(test)?.isFile()) bad(`no such test file: ${test}`);
    if (seen.has(test)) bad(`listed twice: ${test}`);
    seen.add(test);
    if (!/^[1-9]\d*$/.test(seconds)) bad(`${test}: seconds must be a positive integer, not "${seconds}"`);
    if (!TIERS.includes(tier)) bad(`${test}: the last column must be pr, nightly or pr-long, not "${tier}"`);
    if (tier === 'pr-long' && entries.some((entry) => entry.tier === tier)) bad(`${test}: only one row may be pr-long`);
    for (const guard of guards) {
      const found = cleanPath(guard) ? stat(guard) : undefined;
      if (!cleanPath(guard)) bad(`${test}: not a watched path: "${guard}" (one space between paths, none at the ends)`);
      else if (found && found.isDirectory() !== guard.endsWith('/')) bad(`${test}: a folder ends in "/", a file doesn't: ${guard}`);
      // not an error: a pull request may delete or rename a watched file, and that must still select the test
      else if (!found) log(`warning: ${MANIFEST}:${i + 1}: ${test} watches ${guard}, which doesn't exist`);
    }
    entries.push({ test, seconds: Number(seconds), guards, tier });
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
 * before a watched folder with a change somewhere below it. Only the nightly tests compete by it: the critical ones all run.
 */
function priorityOf({ test, guards }, changed) {
  if (changed.includes(test)) return 0;
  if (guards.some((guard) => changed.includes(guard))) return 1;
  if (guards.some((guard) => changed.some((file) => folderCovers(guard, file)))) return 2;
  return undefined;
}

/**
 * Fails when a critical test ("pr", "pr-long") imports a file below src/ that its row doesn't watch: a change to that file
 * wouldn't run the test on the pull request. Follow literal imports through test kits, fixtures and harnesses recursively,
 * but stop at production modules: their explicit ownership/assembly guards belong in the manifest.
 */
async function checkGuards(manifest) {
  const { default: ts } = await import('typescript');
  const { config, error } = ts.readConfigFile(resolve(ROOT, 'tsconfig.json'), ts.sys.readFile);
  if (error) throw new Error(`tsconfig.json: ${ts.flattenDiagnosticMessageText(error.messageText, ' ')}`);
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, ROOT);

  const importsOf = (test) => {
    const source = ts.createSourceFile(test, readFileSync(resolve(ROOT, test), 'utf8'), ts.ScriptTarget.Latest);
    const found = [];
    const visit = (node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) found.push(node.moduleSpecifier);
      else if (ts.isImportTypeNode(node)) found.push(node.argument.literal);
      else if (ts.isExternalModuleReference(node)) found.push(node.expression);
      else if (ts.isCallExpression(node)) {
        const [first] = node.arguments;
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) found.push(first);
        else if (first && node.expression.getText(source) === 'import.meta.glob') {
          found.push(...(ts.isArrayLiteralExpression(first) ? first.elements : [first]));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return new Set(found.filter((node) => node && ts.isStringLiteralLike(node)).map(({ text }) => text));
  };
  /** The repository path an import names (a folder, with its "/", for a wildcard), or undefined if it finds nothing. */
  const pathOfImport = (name, test) => {
    const local = /^\.{0,2}\//.test(name); // ./ and ../, or / for Vite's root
    const [plain] = name.split('?'); // without ?raw and the like
    const path = name.startsWith('/') ? plain.slice(1) : relative(ROOT, resolve(ROOT, dirname(test), plain));
    if (local && path.includes('*')) return path.replace(/[^/]*\*.*$/, '');
    if (local && stat(path)?.isFile()) return path; // spelled in full, such as a .json file
    const { resolvedModule } = ts.resolveModuleName(plain, resolve(ROOT, test), options, ts.sys);
    return resolvedModule && relative(ROOT, resolvedModule.resolvedFileName);
  };

  const problems = [];
  const critical = manifest.filter(({ tier }) => tier !== 'nightly');
  const fixture = /(?:^|\/)(?:[^/]*(?:testkit|fixture|harness)[^/]*|(?:fixtures?|testkits?|harness(?:es)?)\/.+)\.ts$/i;
  for (const { test, guards } of critical) {
    const seen = new Set([test]);
    const files = [test];
    for (const file of files) for (const name of importsOf(file)) {
      if (name.startsWith('!')) continue; // what a glob leaves out
      const path = pathOfImport(name, file)?.replaceAll('\\', '/');
      const from = file === test ? '' : ` via ${file}`;
      if (path === undefined && /^[./]/.test(name)) problems.push(`${test} imports ${name}${from}, which can't be found`);
      if (!path?.startsWith('src/') || seen.has(path)) continue; // a package, not game code, or already followed
      seen.add(path);
      if (!guards.some((guard) => guard === path || folderCovers(guard, path))) {
        problems.push(`${test} imports ${path}${from}, which its row in ${MANIFEST} doesn't watch`);
      }
      if (fixture.test(path)) files.push(path);
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  log(`the ${critical.length} critical slow tests watch all direct and test-helper imports in src/`);
}

/** The candidates: every entry whose own file or watched paths differ between the target branch and the pull request's merge. */
function selectForPr(entries) {
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  const parents = git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').slice(1);
  if (parents.length !== 2) {
    throw new Error(`HEAD must be the pull request's merge commit with both parents fetched; it has ${parents.length} parent(s)`);
  }
  const changed = git('diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD').split('\0').filter(Boolean);
  const selected = entries
    .map((entry) => ({ ...entry, priority: priorityOf(entry, changed) }))
    .filter(({ priority }) => priority !== undefined);
  log(`${changed.length} changed files select ${selected.length} of ${entries.length} slow test files`);
  return selected;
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

/**
 * The regular (not pr-long) candidates packed into shards: { shards: [{ seconds, tests }], deferred }. Both plan-pr and pr call
 * this, so they agree. No shard is empty.
 * The critical tests are packed first and by themselves, into as few shards as hold them all. If MAX_CRITICAL_JOBS don't, it
 * throws. The nightly ones then get the room that is left, and more shards only while the pull request, with its pr-long test,
 * stays within MAX_PR_JOBS. `deferred` holds those that fit nowhere: never a critical one.
 */
function packPr(selected) {
  const bySize = (a, b) => b.seconds - a.seconds || byName(a.test, b.test);
  const critical = selected.filter(({ tier }) => tier === 'pr').sort(bySize);
  const optional = selected.filter(({ tier }) => tier === 'nightly').sort((a, b) => a.priority - b.priority || bySize(a, b));
  // a test over the budget only fits an empty shard: seat the first such test before the others, or it could never run
  const big = optional.findIndex(({ seconds }) => seconds > PR_SHARD_SECONDS);
  if (big > 0) optional.unshift(...optional.splice(big, 1));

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

  const long = selected.some(({ tier }) => tier === 'pr-long') ? 1 : 0;
  const most = Math.max(base.length, MAX_PR_JOBS - long);
  for (let count = base.length; ; count++) {
    const shards = [...structuredClone(base), ...emptyShards(count - base.length)];
    const deferred = fillShards(shards, optional);
    if (!deferred.length || count === most) return { shards, deferred };
  }
}

/**
 * A job runs `pr --shard=<shard>/<normal>` unless normal is 0, and `pr-long` if extended. The pr-long test gets a job of
 * its own, or runs after the regular tests in shard eight if all are taken. With limited parallelism, put the extended job
 * first and queue regular jobs by descending roster seconds. The matrix order does not change any shard's number or tests.
 */
function planPr(shards, extended) {
  const normal = shards.length;
  const jobs = shards.map(({ seconds }, i) => ({ shard: i + 1, normal, extended: false, seconds }));
  if (extended) {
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

/** Names every nightly candidate that this pull request won't run: in the log, and on the run's summary page. Never on stdout. */
function reportDeferred(deferred) {
  if (!deferred.length) return;
  const title = `${deferred.length} slow test file(s) match this pull request but don't fit its machines; run them on demand`;
  log(`DEFERRED ${title}:`);
  for (const { test, seconds } of deferred) log(`DEFERRED ${test} (${seconds} s)`);
  if (process.env.GITHUB_ACTIONS === 'true') console.error(`::warning title=Slow tests deferred::${title} (listed in the log)`);
  summarize('Slow tests deferred', title, deferred.map(({ test, seconds }) => `\`${test}\` (${seconds} s)`));
}

/** Names every file that ran no test, including required slow files that will fail the run. */
function reportIdle(idle) {
  if (!idle.length) return;
  const title = `${idle.length} test file(s) ran no test, as all of theirs are skipped: they prove nothing here`;
  log(`NOTHING RAN ${title}:`);
  for (const path of idle) log(`NOTHING RAN in ${path}`);
  summarize('Test files in which nothing ran', title, idle.map((path) => `\`${path}\``));
}

/** Fast files: sorted, dealt out in turn. */
const dealShard = (tests, { index, count }) => [...tests].sort(byName).filter((_, i) => i % count === index - 1);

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
async function run(vitest, specs, { budget, slowTiers }) {
  await vitest.standalone(); // initializes the reporters
  const { unhandledErrors } = await vitest.runTestSpecifications(specs);
  const problems = [];
  const idle = [];
  const overruns = [];
  if (unhandledErrors.length) problems.push(`${unhandledErrors.length} unhandled error(s), printed above`);
  for (const spec of specs) {
    const path = pathOf(vitest, spec);
    const module = spec.testModule;
    if (!module) {
      problems.push(`${path}: no result was reported`);
      continue;
    }
    const state = module.state();
    if (!module.ok() || (state !== 'passed' && state !== 'skipped')) problems.push(`${path}: ${state}`);
    // Not `state`: a file whose tests skip themselves while running counts as passed in Vitest.
    else if (![...module.children.allTests()].some((test) => test.result().state === 'passed')) {
      idle.push(path);
      if (slowTiers) {
        const reason = slowTiers.get(path) === 'nightly' && MEASUREMENT_ONLY.get(path);
        if (reason) log(`NOTHING RAN allowed for ${path}: ${reason}`);
        else problems.push(`${path}: no test ran in a selected slow file`);
      }
    }
    // `duration` starts after the import, so the three don't overlap; collect holds the level builds done at import
    const { setupDuration, collectDuration, duration } = module.diagnostic();
    const ms = setupDuration + collectDuration + duration;
    if (budget && ms > BUDGET_TARGET_MS) {
      const result = `${path}: took ${Math.ceil(ms)} ms`;
      const mainPush = process.env.GITHUB_EVENT_NAME === 'push' && process.env.GITHUB_REF === 'refs/heads/main';
      const status = ms > BUDGET_MS
        ? `exceeded the ${BUDGET_MS} ms ${mainPush ? 'pull request hard limit (warning only on main)' : 'hard limit'}`
        : `over the ${BUDGET_TARGET_MS} ms target`;
      log(`WARNING: FAST BUDGET ${result}, ${status}`);
      overruns.push(`${result}, ${status}`);
      if (ms > BUDGET_MS && !mainPush) problems.push(`${result}, ${status}`);
    } else if (budget && ms >= 20_000) {
      log(`NEAR BUDGET ${path}: took ${Math.ceil(ms)} ms out of the ${BUDGET_TARGET_MS} ms target`);
    }
  }
  if (overruns.length) summarize('Fast files over the 30-second target', 'Shrink these files or move them into the slow roster', overruns);
  reportIdle(idle);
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
    },
  });
  const [command, ...only] = positionals;
  if (!['fast', 'slow', 'pr', 'pr-long', 'plan-pr', 'guards'].includes(command)) {
    throw new Error(`expected fast, slow, pr, pr-long, plan-pr or guards, not "${command ?? ''}"`);
  }
  if ((command === 'plan-pr' || command === 'guards') && Object.keys(values).length) throw new Error(`${command} takes no options`);
  if (command === 'pr-long' && values.shard !== undefined) throw new Error('pr-long is one test file: it takes no --shard');
  if (only.length && command !== 'fast' && command !== 'slow') throw new Error(`${command} takes no paths`);
  if (values.budget && command !== 'fast') throw new Error('--budget is only for fast');
  if (values.maxWorkers !== undefined && !/^[1-9]\d*$/.test(values.maxWorkers)) throw new Error('--maxWorkers must be a positive integer');
  const shard = parseShard(values.shard);

  process.chdir(ROOT); // vite.config.ts resolves its paths from the current folder
  const manifest = loadManifest();
  if (command === 'guards' || (command === 'fast' && (shard?.index ?? 1) === 1)) await checkGuards(manifest); // once per CI run
  if (command === 'guards') return;
  let roster = manifest;
  let planned; // the shards of pr
  if (command === 'plan-pr' || command === 'pr' || command === 'pr-long') {
    const selected = selectForPr(manifest);
    const long = selected.filter(({ tier }) => tier === 'pr-long');
    const { shards, deferred } = packPr(selected);
    if (command === 'plan-pr') {
      reportDeferred(deferred);
      console.log(JSON.stringify(planPr(shards, long.length > 0)));
      return;
    }
    if (command === 'pr') {
      if (shard && shard.count !== shards.length) {
        throw new Error(`--shard=${values.shard} doesn't match the plan of ${shards.length} shard(s)`);
      }
      planned = shards.map(({ tests }) => tests);
      roster = selected.filter(({ test }) => planned.flat().includes(test));
    } else roster = long;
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

    const slow = new Set(manifest.map(({ test }) => test));
    const fast = command === 'fast';
    let tier = fast ? [...specs.keys()].filter((test) => !slow.has(test)).map((test) => ({ test })) : roster;
    const strangers = only.filter((path) => !tier.some(({ test }) => test === path));
    if (strangers.length) throw new Error(strangers.map((path) => `not a ${command} test file: ${path}`).join('\n'));
    if (only.length) tier = tier.filter(({ test }) => only.includes(test));

    const part = shard ?? { index: 1, count: 1 };
    let tests;
    if (fast) tests = dealShard(tier.map(({ test }) => test), part);
    else if (planned) tests = shard ? planned[shard.index - 1] : planned.flat();
    else tests = balanceShard(tier, part);
    log(`${command} ${part.index}/${part.count}: ${tests.length} of ${tier.length} test files`);
    if (!tests.length) throw new Error('no test file is selected: this is not a pass');
    if (values.list) console.log(tests.sort(byName).join('\n'));
    else await run(vitest, tests.flatMap((test) => specs.get(test)), {
      budget: values.budget,
      slowTiers: fast ? undefined : new Map(tier.map(({ test, tier }) => [test, tier])),
    });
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

await main().catch(fail);
