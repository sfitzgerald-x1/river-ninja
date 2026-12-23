# River Ninja 川忍

![The ink ninja crouched by a rock on the bamboo road, watching the bandit camp under the great sakura](docs/readme/hero.jpg)

A third-person 3D ink-wash parkour ninja game for the browser (Three.js). Play as a black ink ninja with a flowing red
scarf, racing through a misty 3D river valley: run, jump, wall-run and climb; fight squads of red ninjas with a
shadow-swipe sword, a circular charge spin and shurikens; dodge (no blocking); sneak up for assassinations; scale forts
to face slow, armoured, hard-hitting shogun bosses. (The first 2D prototype is kept at git tag `prototype-2d`.)

## Run it

```
npm install
npm run dev          # http://127.0.0.1:5173/
```

- `http://127.0.0.1:5173/` — gallery of every test build
- `http://127.0.0.1:5173/game.html` — the integrated game
- `http://127.0.0.1:5173/pages/<component>.html` — one proof of concept per component:
  `movement`, `combat`, `enemies`, `boss`, `world`, `world-art`, `characters`, `vfx`

Static build: `npm run build && npm run preview` → `http://127.0.0.1:4173/`.

## Development

See [AGENTS.md](AGENTS.md) for architecture, the interface contract, file ownership and validation.

### Tests

| Command | Runs |
|---|---|
| `npm run check` | typecheck, the fast tests, build |
| `npm run test:fast` | every test file that isn't in `scripts/slow-tests.tsv` |
| `npm run test:slow` | every test file in `scripts/slow-tests.tsv` (`JOURNEY_LONG=1` for the long form) |
| `npm test` | all of them |

The split deletes and skips nothing: each test file is in exactly one of the two tiers. To run a few files of one tier, add
their exact paths: `npm run test:fast -- src/core/loop.test.ts --maxWorkers=1`. `--list` prints the paths without running
them. Both commands need Node 22.18 or newer.

**Fast groups.** Three-way fast runs assign the largest measured file first to the group with the least estimated work, using the median GitHub file times in `scripts/fast-test-weights.json`. Fast files without a weight use the small-file default; every discovered fast file still runs exactly once. When the mix changes substantially, refresh weights from full runs, not single-shard or filtered runs.

- **Every PR ready for review**: typecheck, build and fast tests on each push, plus any short movement or world-geometry proofs. If the critical slow plan is nonempty, the required
  check stays red: `slow tests not run yet: waiting for ready`. A successful **Slow tests waiting for ready** job means
  fast checks and selected short proofs passed and only the label is missing. Add the `ready` label to rerun CI with the selected critical slow tests
  on that version. Adding the label is a one-time action, not a standing approval: after a push, remove it and add it
  again once review is complete. No label is needed if nothing slow is selected. Other labels do not run jobs or cancel
  CI. Draft PRs skip CI, and converting a PR back to draft cancels its in-flight run. We only target `main`; retargeting
  or advancing `main` does not rerun a PR's CI, and Nightly checks the integrated `main`.
- **Every `main` commit**: typecheck, build and the fast tests.
- **Integration (`Nightly`)**: the whole slow roster every three hours when `main` differs from the last green run. The nightly and manual runs also run `src/world/journey` with `JOURNEY_LONG=1` and the full Palace searches. Extra diagnostic modes outside that directory remain on demand. The *Slow proof report* job publishes `slow-verdict.json`; a failure names each test, its mechanic and matching changes since the last verified green. The watcher can read `sha`, `outcome`, `fullLong`, `lastLong`, `blockedMechanics`, and `unattributedFailure` directly. Hold related merges until the failed proof runs green again; a run with `fullLong: false` does not clear a failure in a long-only case, and missing results are not a green run.
- **Any pushed commit, by hand**: the *Tests on demand* workflow. Name the test files you need, slow ones included:
  `gh workflow run on-demand.yml --ref main -f sha=<full SHA> -f tag=<name> -f paths="src/world/roninLedge.test.ts"`.
  Part of a path works too. Without `paths` it runs the whole suite (add `-f shards=8`), which is rarely needed.

A new test file is fast unless a reviewed row in `scripts/slow-tests.tsv` says otherwise. A fast file over **30 s**
(import, setup, tests and hooks) is named in the GitHub log and job summary, with an explicit warning over **60 s**.
Timing warnings never fail CI; test failures still do. The *Slow proof report* ranks the 30 slowest files in the
nightly default roster by measured time. Follow up on files over the target: make them faster or add a slow-roster row.
The default per-test timeout is **120 s** on GitHub Actions
and **30 s** locally; explicit test timeouts still apply. The roster has four tab-separated columns plus an optional mechanic label (required for critical rows):

```
src/world/example.test.ts<TAB>42<TAB>src/world/example.ts src/core/terrain.ts<TAB>nightly
```

1. The test's path.
2. Its observed seconds on GitHub, used to balance the machines.
3. The exact paths the mechanic depends on, separated by single spaces. The test always watches itself. Critical rows cannot watch folders; optional rows may still use directory watches. Shared fixtures and incidental imports are not a reason to watch a file. Name the code or test helper that can change what the proof measures.
4. The tier: `nightly` is optional on PRs; `pr` requires the proof when watched code changes; `pr-long` does the same in an extended step (one row at most). All three tiers run in `test:slow` and integration CI.
5. The mechanic, a lowercase hyphenated ID. Use the same ID for proofs of the same mechanic.

`node scripts/test-suites.mjs guards` checks exact critical watches and independently requires the named save and gate proofs; fast shard 1 also runs it. A PR that adds or promotes a critical row, changes its watches, or demotes it must run the proof once; use an optional row rather than deleting the proof from the roster. CI names omitted files in the final summary and distinguishes short-case runs from full-file runs. When an enemy class starts holding a gate, add its implementation to the affected keeper rows in the same PR. The save wiring in `src/game/main.ts` keeps the targeted `worldReset` proof; that proof exercises the save functions and order, not the browser's startup wiring.

**Which commit CI tests.** At the start of a PR run, CI fetches `main` and pins it with the event's PR head. Every build and test job verifies the same local merge commit, with `main` as its first parent for proof selection. None uses GitHub's cached PR merge tree. The closing check publishes `PR_CI_INPUTS head=<sha> main=<sha>` in its log and summary. For merge readiness, read only the closing job and require a successful check whose reported head matches the live PR head and whose pinned `main` is at least as recent as the last merge in the same rule area. Main pushes and manual workflows keep their normal checkout.

**Repeated seeds.** `nightlySeedRepeats` in `scripts/proof-cases.json` lists exact seed-1 cases and the alternate seeds that only repeat them. PRs run seed 1 and every unlisted case; the same Nightly shards require the entire listed inventory, including repeats from otherwise fast files. Full manual runs are unchanged. Don't list seed-specific controls or save, boss-gate, stuck/recovery, or hit-warning checks.

**Which slow tests a PR runs.** A PR that changes a slow test or one of its watched paths makes that test a *candidate*,
whatever its tier. The planner targets **9 minutes** per regular shard (1,458 s of roster weights at observed parallel
throughput); a file above that is planned alone if selected. The regular slow test step and job both allow **30 minutes**;
a job with the separate `pr-long` step allows **65 minutes**. Fast jobs allow **20 minutes**. Nightly retains both the full
slow roster and the long form on four shards, with **270 minutes** per combined job.

- **Critical candidates (`pr`, `pr-long`) all run.** They are placed first, normally in at most three jobs, and in up to
  eight when they need them. At most five slow jobs run at once. The job with `pr-long` queues first, then the regular jobs
  from heaviest to lightest by roster seconds. The `pr-long` test gets its own job unless all eight are taken, in which case
  it runs after the regular tests in shard eight. If the `pr` ones don't fit on eight, the plan step fails, names each test
  left over with its seconds (`NOT PLANNED`), and the PR's check is red.
- **`nightly` candidates never enter the required PR jobs.** The closing check lists each matching optional test by name as not run. Use *Tests on demand* to run any of them before merging.
- **Two short sentinel sets run on the PR without waiting for `ready`.** Exact movement and collision files trigger seed-one live containment and reach checks. Any non-test TypeScript file under `src/world/` triggers just the seed-one assembled all-seals and boss-exit cases by directory. A newly added geometry file is covered without a roster edit. Neither short set replaces the full proof when its own mechanic changes. A new non-test TypeScript file under `src/mechanics/player/`, including `fixtures/`, must be named in the movement set or explicitly classified as a model/test helper in `scripts/mechanic-proofs.mjs`.

`scripts/proof-cases.json` names the deciding cases of the required save, boss door, and gate proofs. In these full-file
runs, a missing listed case or any skip fails the check unless the skip is explicitly optional with a reason in the same
file's `optional` map. A new passing case is green; the job summary shows it by file as **not on the list yet**, with a
copyable `node scripts/test-suites.mjs list-case <file> '<full case name>'` command to pin it as required. Short sentinels
still run only their selected cases.

If all tests in a file are skipped, the log (`NOTHING RAN`) and the run's summary page name it. This fails selected slow
files on PRs (including `pr-long`), in Nightly's slow roster, and in required fast proofs. Other fast files still warn. The only opt-in exemption is
`src/mechanics/bandit/lieutenant.measure.test.ts` if listed as `nightly`: its timing rows only run when `MEASURE` is set.
The exemption never hides assertion failures.


Character animation: Quaternius Universal Animation Library 1+2 (CC0) — see `public/models/LICENSE-UAL.txt`.
