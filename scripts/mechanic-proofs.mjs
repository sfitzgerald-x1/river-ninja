// The only directory trigger for required PR proofs. A new geometry module can move the map without touching an existing watch.
// Everything else here is an exact file watch. Additional keeper classes must be added to the keeper rows in slow-tests.tsv
// in the same PR that gives them a gate to hold.
const movement = new Set([
  'src/core/gates.ts', 'src/core/physics.ts', 'src/mechanics/shared/kinematics.ts',
  ...['jumpkit', 'kickkit', 'motor', 'player', 'slidekit'].map((name) => `src/mechanics/player/${name}.ts`),
]);
export const worldGeometry = (path) => path.startsWith('src/world/') && path.endsWith('.ts') && !/\.(?:test|spec)\.ts$/.test(path);

export function selectSentinels(changed) {
  return [
    ...(changed.some((path) => movement.has(path)) ? ['movement'] : []),
    ...(changed.some(worldGeometry) ? ['world-geometry'] : []),
  ];
}

// Changing these mechanics must not be satisfied by a different gate's proof, a generic sentinel, or a nightly row.
// This independent floor catches a dropped row or watch before CI allocates jobs.
export const requiredWatches = {
  'src/game/main.ts': ['src/game/worldReset.test.ts'],
  'src/game/runSave.ts': ['src/game/worldReset.test.ts', 'src/game/bossCourt.test.ts'],
  'src/game/worldReset.ts': ['src/game/worldReset.test.ts', 'src/game/bossCourt.test.ts'],
  'src/game/resume.ts': ['src/game/worldReset.test.ts', 'src/game/bossCourt.test.ts'],
  'src/game/gateKeepers.ts': ['src/game/gateKeepers.test.ts', 'src/game/worldReset.test.ts'],
  'src/core/gates.ts': ['src/mechanics/player/doorline.test.ts', 'src/mechanics/player/doorline.battery.test.ts'],
  'src/core/barredGates.ts': [
    'src/core/barredGates.test.ts', 'src/world/journey/palace/fullWalk.test.ts',
    'src/world/journey/palace/gateHold.test.ts', 'src/world/journey/palace/gateProof.test.ts',
  ],
  'src/core/walkAreas.ts': ['src/world/journey/palace/gateProof.test.ts', 'src/game/gateKeepers.test.ts'],
  'src/mechanics/phantom/phantom.ts': ['src/world/journey/palace/gateHold.test.ts'],
  'src/mechanics/bandit/king.ts': ['src/mechanics/player/doorline.test.ts'],
  'src/mechanics/empress/empress.ts': ['src/world/ascent/journeyA2.test.ts'],
  'src/mechanics/ronin/ronin.ts': ['src/world/ascent/journeyA3.test.ts'],
  'src/mechanics/boss/master/master.ts': ['src/world/ascent/journeyA4.test.ts'],
  'src/world/ascent/arena1.ts': ['src/mechanics/player/doorline.test.ts'],
  'src/world/ascent/arena2.ts': ['src/mechanics/player/doorline.battery.test.ts', 'src/world/ascent/journeyA2.test.ts'],
  'src/world/ascent/arena3.ts': ['src/mechanics/player/doorline.test.ts', 'src/world/ascent/journeyA3.test.ts'],
  'src/world/ascent/arena4.ts': ['src/mechanics/player/doorline.test.ts', 'src/world/ascent/journeyA4.test.ts'],
  'src/world/journey/palace/gates.ts': [
    'src/world/journey/palace/gates.test.ts', 'src/world/journey/palace/gatePress.test.ts', 'src/world/journey/palace/gateHold.test.ts',
  ],
  'src/world/journey/palace/garrison.ts': ['src/world/journey/palace/gateHold.test.ts', 'src/world/journey/palace/gateProof.test.ts'],
  'src/world/journey/bossExits.ts': ['src/world/journey/bossExits.test.ts'],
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

// Long variants turn on named diagnostics, or replace explicitly skipped placeholder titles with the real search titles.
export function palaceCasePolicies(contract, { longSearch = false, shogunDiagnostics = false } = {}) {
  const policies = { ...contract.default };
  if (longSearch) for (const [file, searches] of Object.entries(contract.longSearch)) {
    const baseline = policies[file];
    policies[file] = { ...baseline, required: [...baseline.required, ...searches], skipped: [] };
  }
  if (shogunDiagnostics) for (const file of contract.nightlyDiagnostics) {
    const baseline = policies[file];
    policies[file] = { ...baseline, required: [...baseline.required, ...baseline.skipped], skipped: [] };
  }
  return policies;
}

// Selected = expected to execute to completion, not just collected. In exact mode, declaring a new case (even
// it.todo) also requires a decision. Compare full names, not counts or substrings, and reject duplicate names.
export function caseProblems(cases, { required, skipped = [], exact = false }) {
  const actual = new Map();
  const problems = [];
  for (const { name, state } of cases) {
    if (actual.has(name)) problems.push(`duplicate case ${name}`);
    actual.set(name, state);
  }
  for (const name of required) if (actual.get(name) !== 'passed') {
    problems.push(`required case ${actual.get(name) ?? 'missing'}: ${name}`);
  }
  for (const name of skipped) if (actual.get(name) !== 'skipped') {
    problems.push(`long-only case must be skipped here (${actual.get(name) ?? 'missing'}): ${name}`);
  }
  const expected = new Set([...required, ...skipped]);
  for (const [name, state] of actual) if (!expected.has(name) && (exact || state !== 'skipped')) {
    problems.push(`unexpected case ${state}: ${name}`);
  }
  return problems;
}
