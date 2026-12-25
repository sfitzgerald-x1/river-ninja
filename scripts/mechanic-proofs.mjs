import { stripTypeScriptTypes } from 'node:module';

// The only directory trigger for required PR proofs. A new geometry module can move the map without touching an existing watch.
// Everything else here is an exact file watch. Additional keeper classes must be added to the keeper rows in slow-tests.tsv
// in the same PR that gives them a gate to hold.
export const contractPath = 'src/core/contract.ts';
export const contractRuntimeChanged = (before, after) =>
  stripTypeScriptTypes(before, { mode: 'transform' }) !== stripTypeScriptTypes(after, { mode: 'transform' });

const playerDirectory = 'src/mechanics/player/';
const playerSources = (names) => names.map((name) => `${playerDirectory}${name}.ts`);

export const movement = new Set([
  // Sim advances actors and gate time; Loop picks live fixed-step cadence; EventBus delivers gate/boss state changes.
  ...['contract', 'events', 'gates', 'loop', 'math', 'physics', 'sim', 'terrain'].map((name) => `src/core/${name}.ts`),
  ...['growth', 'kinematics', 'player', 'separation', 'tuning'].map((name) => `src/mechanics/shared/${name}.ts`),
  ...['abilities', 'playerCombat'].map((name) => `src/mechanics/combat/${name}.ts`),
  // index.ts supplies the live player factory used by the game registry.
  ...playerSources(['enclosure', 'index', 'jumpkit', 'kickkit', 'motor', 'player', 'slidekit']),
  'src/poc/world/fixtures/a3SealJumps.json',
  'src/world/slideTop.ts',
]);

// Reach models have their own proofs. Only named test helpers/fixtures are exempt, not a directory.
const playerModelOrTestKit = new Set(playerSources([
  'airReach', 'airReachTable', 'ceilingReach', 'crossing', 'dir8', 'dir8b', 'flowline', 'reach', 'reachTable',
  'slotReach', 'wallReach', 'wallReachTable', 'waterRuns', 'testkit', 'stairFootFixture.data',
  'fixtures/ascentPondSeam',
  'fixtures/valleyBankEast',
  'fixtures/valleyBankFar',
  'fixtures/valleyBankNorth',
  'fixtures/valleyBankSouth',
  'fixtures/valleyBankWest',
  'fixtures/valleyCliffBand',
  'fixtures/valleyFalls',
  'fixtures/valleyHeron',
  'fixtures/valleyKeep',
  'fixtures/valleyKeepRear',
]));

export function validatePlayerMovementCoverage(paths) {
  for (const path of paths) {
    if (path.startsWith(playerDirectory) && path.endsWith('.ts') && !/\.(?:test|spec)\.ts$/.test(path)
      && !movement.has(path) && !playerModelOrTestKit.has(path)) {
      throw new Error(`${path}: In \`scripts/mechanic-proofs.mjs\`, add this file to \`movement\`, or to \`playerModelOrTestKit\` if it cannot affect live movement.`);
    }
  }
}
const sentinelInfrastructure = new Set([
  '.github/workflows/ci.yml', 'scripts/mechanic-proofs.mjs', 'scripts/test-suites.mjs', 'scripts/proof-cases.json',
]);
export const worldGeometry = (path) => path.startsWith('src/world/') && path.endsWith('.ts') && !/\.(?:test|spec)\.ts$/.test(path);

export function selectSentinels(changed, cases) {
  validatePlayerMovementCoverage(changed);
  const updatesRunner = changed.some((file) => sentinelInfrastructure.has(file));
  return [
    ...(updatesRunner || changed.some((file) => movement.has(file) || Object.hasOwn(cases.movement, file)) ? ['movement'] : []),
    ...(updatesRunner || changed.some((file) => worldGeometry(file) || Object.hasOwn(cases['world-geometry'], file)) ? ['world-geometry'] : []),
  ];
}

// Changing these mechanics must not be satisfied by a different gate's proof, a generic sentinel, or a nightly row.
// This independent floor catches a dropped row or watch before CI allocates jobs.
export const requiredWatches = {
  'src/game/main.ts': ['src/game/worldReset.test.ts'],
  'src/game/runSave.ts': ['src/game/worldReset.test.ts', 'src/game/bossCourt.test.ts', 'src/world/journey/summerKeepers.played.test.ts'],
  'src/game/worldReset.ts': ['src/game/worldReset.test.ts', 'src/game/bossCourt.test.ts'],
  'src/game/resume.ts': ['src/game/worldReset.test.ts', 'src/game/bossCourt.test.ts', 'src/world/journey/summerKeepers.played.test.ts'],
  'src/game/gateKeepers.ts': ['src/game/gateKeepers.test.ts', 'src/game/worldReset.test.ts'],
  'src/core/gates.ts': ['src/mechanics/player/doorline.test.ts', 'src/mechanics/player/doorline.battery.test.ts', 'src/mechanics/phantom/doorline.test.ts'],
  'src/core/barredGates.ts': [
    'src/core/barredGates.test.ts', 'src/world/journey/palace/fullWalk.test.ts',
    'src/world/journey/palace/gateHold.test.ts', 'src/world/journey/palace/gateProof.test.ts', 'src/world/journey/gatekeepers.test.ts',
  ],
  'src/core/walkAreas.ts': ['src/world/journey/palace/gateProof.test.ts', 'src/game/gateKeepers.test.ts'],
  'src/mechanics/phantom/phantom.ts': ['src/world/journey/palace/gateHold.test.ts', 'src/world/journey/palace/gateProof.test.ts'],
  'src/mechanics/enemies/ninja.ts': ['src/world/journey/palace/gateHold.test.ts', 'src/world/journey/palace/gateProof.test.ts'],
  ...Object.fromEntries(['nav', 'steer', 'squad', 'climb'].map((name) => [
    `src/mechanics/enemies/${name}.ts`, ['src/world/journey/palace/gateProof.test.ts'],
  ])),
  'src/mechanics/heavy/heavy.ts': ['src/world/journey/palace/gateProof.test.ts'],
  'src/mechanics/heavy/ambush.ts': ['src/world/journey/palace/forecourtHop.test.ts'],
  'src/mechanics/bandit/king.ts': ['src/mechanics/player/doorline.test.ts'],
  'src/mechanics/empress/empress.ts': ['src/world/ascent/journeyA2.test.ts'],
  'src/mechanics/ronin/ronin.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/mechanics/boss/master/master.ts': ['src/world/ascent/journeyA4.test.ts'],
  'src/world/ascent/arena1.ts': ['src/mechanics/player/doorline.test.ts', 'src/poc/world/kingSeal.movement.test.ts'],
  'src/world/ascent/arena2.ts': ['src/mechanics/player/doorline.battery.test.ts', 'src/world/ascent/arena2.test.ts', 'src/world/ascent/journeyA2.test.ts'],
  'src/world/ascent/arena3.ts': ['src/mechanics/player/doorline.test.ts', 'src/world/ascent/arena3.test.ts', 'src/world/ascent/journeyA3.test.ts'],
  'src/world/ascent/arena4.ts': ['src/mechanics/player/doorline.test.ts', 'src/world/ascent/arena4.test.ts', 'src/world/ascent/hallSealed.test.ts', 'src/world/ascent/journeyA4.test.ts'],
  'src/world/ascent/arenaKit.ts': [
    'src/world/ascent/arena2.test.ts', 'src/world/ascent/arena3.test.ts', 'src/world/ascent/arena4.test.ts',
    'src/mechanics/player/doorline.test.ts', 'src/mechanics/player/doorline.battery.test.ts',
  ],
  'src/world/palaceGround.ts': ['src/world/journey/palace/gates.test.ts'],
  'src/world/relief.ts': ['src/world/journey/palace/gates.test.ts'],
  'src/world/journey/palace/gates.ts': [
    'src/world/journey/palace/gates.test.ts', 'src/world/journey/palace/gatePress.test.ts', 'src/world/journey/palace/gateHold.test.ts',
  ],
  'src/world/journey/palace/garrison.ts': ['src/world/journey/palace/gateHold.test.ts', 'src/world/journey/palace/gateProof.test.ts'],
  'src/world/journey/bossExits.ts': ['src/world/journey/bossExits.test.ts', 'src/world/journey/summerKeepers.played.test.ts'],
  'src/world/journey/summerFights.ts': ['src/world/journey/summerKeepers.played.test.ts'],
  'src/world/journey/mausoleum.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/world/journey/cemetery.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/world/journey/cemetery.data.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/world/journey/forestHunt.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/world/journey/leg2.ts': ['src/world/journey/summerKeepers.played.test.ts'],
  'src/world/journey/leg3.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/world/journey/leg4.ts': [
    'src/world/ascent/journeyA3.test.ts', 'src/world/journey/summerKeepers.played.test.ts', 'src/world/journey/stablesWallEnds.test.ts',
  ],
  'src/world/journey/winterFind.ts': ['src/world/journey/stablesWallEnds.test.ts'],
  'src/world/journey/mourners.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/world/coveRim.ts': ['src/world/ascent/journeyA3.test.ts'],
  // the bamboo valley: the shut gate before the fortress, and the climb nobody gets past
  'src/world/journey/gatekeepers.ts': ['src/world/journey/gatekeepers.test.ts'],
  'src/world/journey/stables.ts': ['src/world/journey/stables.test.ts', 'src/world/journey/gatekeepers.test.ts'],
  'src/world/northLift.ts': ['src/world/northLift.reach.test.ts'],
  'src/world/valleyShelf.ts': ['src/world/northLift.reach.test.ts'],
};

export function validateRequiredWatches(roster, changed) {
  const byFile = new Map(roster.map((entry) => [entry.test, entry]));
  for (const source of changed) for (const proof of Object.hasOwn(requiredWatches, source) ? requiredWatches[source] : []) {
    const row = byFile.get(proof);
    if (!row || row.tier === 'nightly' || !row.guards.includes(source)) {
      throw new Error(`${source} requires its own critical proof ${proof} with an exact watch`);
    }
  }
}

// Full-file guards allow new cases to pass, but only a named optional case may be skipped.
// Long variants promote diagnostics or replace the search placeholders with the actual searches.
export function seedRepeatPolicies(contract) {
  const policies = {};
  for (const [file, groups] of Object.entries(contract.nightlySeedRepeats ?? {})) {
    if (!groups || typeof groups !== 'object' || Array.isArray(groups)) throw new Error(`invalid nightly seed repeats: ${file}`);
    const keep = [];
    const defer = [];
    for (const [name, seeds] of Object.entries(groups)) {
      if ((name.match(/\bseed 1\b/g) ?? []).length !== 1 || !Array.isArray(seeds) || !seeds.length
        || seeds.some((seed) => !Number.isSafeInteger(seed) || seed <= 1) || new Set(seeds).size !== seeds.length) {
        throw new Error(`invalid nightly seed repeat: ${file} — ${name}`);
      }
      keep.push(name);
      defer.push(...seeds.map((seed) => name.replace(/\bseed 1\b/, `seed ${seed}`)));
    }
    if (!keep.length || new Set(defer).size !== defer.length) throw new Error(`invalid nightly seed repeats: ${file}`);
    policies[file] = { keep, defer };
  }
  for (const [file, trials] of Object.entries(contract.nightlyTrialRepeats ?? {})) {
    const names = contract.required[file];
    const pairs = trials && typeof trials === 'object' && !Array.isArray(trials) ? Object.entries(trials) : [];
    if (!Array.isArray(names) || !pairs.length || pairs.some(([keep, defer]) => !names.includes(keep) || !names.includes(defer))) {
      throw new Error(`invalid nightly trial repeats: ${file}`);
    }
    const row = policies[file] ??= { keep: [], defer: [] };
    for (const [keep, defer] of pairs) { row.keep.push(keep); row.defer.push(defer); }
  }
  for (const [file, { keep, defer }] of Object.entries(policies)) {
    if (new Set(defer).size !== defer.length || keep.some((name) => defer.includes(name))) {
      throw new Error(`conflicting nightly repeats: ${file}`);
    }
    for (const set of Object.values(contract.sentinels ?? {})) {
      if (set[file]?.required.some((name) => defer.includes(name))) throw new Error(`nightly repeat overlaps a required sentinel: ${file}`);
    }
  }
  return policies;
}

export function nightlyRoster(roster, contract) {
  const alreadySlow = new Set(roster.map(({ test }) => test));
  const fromFast = Object.keys(seedRepeatPolicies(contract)).filter((file) => !alreadySlow.has(file));
  return [...roster, ...fromFast.map((test) => ({ test, seconds: 30, tier: 'nightly', mechanic: 'seed-diversity', watches: [test] }))];
}

export function fileCasePolicies(contract, { longSearch = false, shogunDiagnostics = false, prSeedRepeats = false, nightlySeedRepeats = false } = {}) {
  for (const [file, optional] of Object.entries(contract.optional ?? {})) {
    const names = contract.required[file];
    if (!Array.isArray(names) || !optional || typeof optional !== 'object' || Array.isArray(optional)
      || Object.entries(optional).some(([name, reason]) => !name.trim() || names.includes(name)
        || typeof reason !== 'string' || !reason.trim())) throw new Error(`invalid optional case policy: ${file} (each name needs a reason and cannot be required)`);
  }
  const policies = Object.fromEntries(Object.entries(contract.required).map(([file, names]) => [
    file, { required: names, optional: contract.optional?.[file] ?? {} },
  ]));
  if (longSearch) for (const [file, searches] of Object.entries(contract.longSearch)) {
    policies[file] = { required: [...policies[file].required, ...searches], optional: {} };
  }
  if (longSearch) {
    for (const [file, names] of Object.entries(contract.journeyLong ?? {})) {
      policies[file].required = [...policies[file].required, ...names];
    }
    for (const [file, optional] of Object.entries(contract.journeyLongOptional ?? {})) {
      const policy = policies[file];
      if (!file.startsWith('src/world/journey/') || !policy || !optional || typeof optional !== 'object' || Array.isArray(optional)
        || Object.entries(optional).some(([name, reason]) => !name.trim() || policy.required.includes(name)
          || Object.hasOwn(policy.optional, name) || typeof reason !== 'string' || !reason.trim())) {
        throw new Error(`invalid Journey Long optional case policy: ${file}`);
      }
      policy.optional = { ...policy.optional, ...optional };
    }
  }
  if (shogunDiagnostics) for (const file of contract.nightlyDiagnostics) {
    const baseline = policies[file];
    policies[file] = { required: [...baseline.required, ...Object.keys(baseline.optional)], optional: {} };
  }
  if (!prSeedRepeats && !nightlySeedRepeats) return policies;
  for (const [file, { keep, defer }] of Object.entries(seedRepeatPolicies(contract))) {
    const { required = [], optional = {} } = policies[file] ?? {};
    for (const name of [...keep, ...defer]) if (Object.hasOwn(optional, name)) {
      throw new Error(`nightly seed repeat conflicts with an optional case: ${file} — ${name}`);
    }
    policies[file] = {
      required: [...new Set(prSeedRepeats ? [...required.filter((name) => !defer.includes(name)), ...keep] : [...required, ...keep, ...defer])],
      optional: prSeedRepeats ? { ...optional, ...Object.fromEntries(defer.map((name) => [name, 'matching proof kept before merge; variation runs in Nightly'])) } : optional,
    };
  }
  return policies;
}

// Short sentinels intentionally filter out all other cases. Do not confuse those skips with a skip in a full file.
export function checkCases(cases, { required, optional = {}, filtered = false }) {
  const actual = new Map();
  const problems = [];
  const unlisted = [];
  for (const { name, state } of cases) {
    if (actual.has(name)) problems.push(`duplicate case ${name}`);
    actual.set(name, state);
  }
  for (const name of required) if (actual.get(name) !== 'passed') {
    problems.push(`required case ${actual.get(name) ?? 'missing'}: ${name}`);
  }
  for (const name of Object.keys(optional)) {
    const state = actual.get(name);
    if (state !== 'passed' && state !== 'skipped') problems.push(`optional case ${state ?? 'missing'}: ${name}`);
  }
  const listed = new Set([...required, ...Object.keys(optional)]);
  for (const [name, state] of actual) if (!listed.has(name)) {
    if (filtered && state === 'skipped') continue;
    if (!filtered && state === 'passed') unlisted.push(name);
    else problems.push(`unexpected case ${state}: ${name}`);
  }
  return { problems, unlisted };
}

export function unlistedCaseSummary(byFile, { long = false } = {}) {
  const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
  const commands = Object.entries(byFile).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .flatMap(([file, cases]) => [
      '', `**${file}** — not on the list yet:`, '',
      ...[...new Set(cases)].sort().map((name) =>
        `    node scripts/test-suites.mjs list-case${long ? ' --journey-long' : ''} -- ${quote(file)} ${quote(name)}`),
    ]);
  return commands.length ? [`### Passing guarded cases not on the list yet${long ? ' (Journey long)' : ''}`, '',
    'To pin a case as required, run its command:', ...commands, ''].join('\n') : '';
}
