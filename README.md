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

- **Every PR ready for review**: typecheck, build and fast tests on each push. If the slow plan is nonempty, the required
  check stays red: `slow tests not run yet: waiting for ready`. A successful **Slow tests waiting for ready** job means
  fast checks passed and only the label is missing. Add the `ready` label to run fast and selected slow tests together
  on that version. Adding the label is a one-time action, not a standing approval: after a push, remove it and add it
  again once review is complete. No label is needed if nothing slow is selected. Other labels do not run jobs or cancel
  CI. Draft PRs skip CI, and converting a PR back to draft cancels its in-flight run. We only target `main`; retargeting
  or advancing `main` does not rerun a PR's CI, and Nightly checks the integrated `main`.
- **Every `main` commit**: typecheck, build and the fast tests.
- **Nightly**: the whole slow roster, and the journey's long form. A red Nightly run must be fixed before anything else merges.
- **Any pushed commit, by hand**: the *Tests on demand* workflow. Name the test files you need, slow ones included:
  `gh workflow run on-demand.yml --ref main -f sha=<full SHA> -f tag=<name> -f paths="src/world/roninLedge.test.ts"`.
  Part of a path works too. Without `paths` it runs the whole suite (add `-f shards=8`), which is rarely needed.

A new test file is fast unless a reviewed row in `scripts/slow-tests.tsv` says otherwise. A fast file over **30 s**
(import, setup, tests and hooks) is named in the GitHub log and job summary. This fails pull request CI only over **60 s**,
allowing for runner variation. On pushes to `main`, timings only warn; test failures still fail CI. Follow up on every
file over the target: make it faster or add a slow-roster row. The default per-test timeout is **120 s** on GitHub Actions
and **30 s** locally; explicit test timeouts still apply. Use tabs between the four columns:

```
src/world/example.test.ts<TAB>42<TAB>src/world/example.ts src/core/terrain.ts<TAB>nightly
```

1. The test's path.
2. Its observed seconds on GitHub, used to balance the machines.
3. The watched paths, separated by single spaces: an exact file, or a folder ending in `/` for everything below it. No
   wildcards; the test always watches itself. Directory guards skip test files and Markdown unless listed explicitly. Watch only what can break the test: a broad folder runs it on most PRs. Tests
   that build the shared level watch broad folders on purpose, until their owners can narrow them.
4. Its tier. Every row runs nightly and in `test:slow`; on a PR that touches it, the tier decides whether it must run:
   - `nightly`: if there is room. The normal choice.
   - `pr`: always. Only for critical proofs, such as progression and saves.
   - `pr-long`: always, in a step of its own, for one unusually long critical test. At most one row, with narrow watched paths.

A `pr` or `pr-long` row must watch every file in `src/` imported by the test or by any of its test kits, fixtures or
harnesses, by its exact path or a folder above it. The check follows test helpers recursively; name broader production
paths explicitly when an assembly or other indirect dependency can break the proof.
`npm run test:fast` (so `npm run check` and CI too) fails and names what is missing; `node scripts/test-suites.mjs guards` runs
only that check.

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
- **`nightly` candidates get the room that is left**, and further machines only up to three in all, the `pr-long` one included.
  They take their places in this order, the longest first within each step (one above 1,458 s goes before all of them):
  1. tests that the PR itself changes
  2. tests that watch a changed file by its exact path
  3. tests that watch a folder with a change in it

`nightly` candidates that don't fit are **deferred: they do not run on the PR, and its check can still be green**. The plan step
of the *typecheck + build* job logs each one as `DEFERRED <path>`, and the run's summary page lists them. Run them with *Tests
on demand* before merging; otherwise the next nightly is the first to run them.

If all tests in a file are skipped, the log (`NOTHING RAN`) and the run's summary page name it. This fails selected slow
files on PRs (including `pr-long`) and in Nightly's slow roster. Fast files still warn. The only opt-in exemption is
`src/mechanics/bandit/lieutenant.measure.test.ts` if listed as `nightly`: its timing rows only run when `MEASURE` is set.
The exemption never hides assertion failures.


Character animation: Quaternius Universal Animation Library 1+2 (CC0) — see `public/models/LICENSE-UAL.txt`.
