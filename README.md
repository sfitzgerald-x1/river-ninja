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

- **Every PR**: typecheck, build, the fast tests, and the slow tests it touches, as far as they fit (see below).
- **Every `main` commit**: typecheck, build and the fast tests.
- **Nightly**: the whole slow roster, and the journey's long form.
- **Any pushed commit, by hand**: the *Tests on demand* workflow. Name the test files you need, slow ones included:
  `gh workflow run on-demand.yml --ref main -f sha=<full SHA> -f tag=<name> -f paths="src/world/roninLedge.test.ts"`.
  Part of a path works too. Without `paths` it runs the whole suite (add `-f shards=8`), which is rarely needed.

A new test file is fast unless a reviewed row in `scripts/slow-tests.tsv` says otherwise. CI fails a fast file that takes
more than 30 s (import, setup, tests and hooks). The first roster took the files observed at 20 s or more, which leaves the
others 10 s of headroom. Make a slow file faster if you can; otherwise add a row, with tabs between the four columns:

```
src/world/example.test.ts<TAB>42<TAB>src/world/example.ts src/core/terrain.ts<TAB>nightly
```

1. The test's path.
2. Its observed seconds on GitHub, used to balance the machines.
3. The watched paths, separated by single spaces: an exact file, or a folder ending in `/` for everything below it. No
   wildcards; the test always watches itself. Directory guards skip test files and Markdown unless listed explicitly. Watch only what can break the test: a broad folder runs it on most PRs. Tests
   that build the shared level watch broad folders on purpose, until their owners can narrow them.
4. Its tier. Every row runs nightly and in `test:slow`; on a PR the tier decides which tests go first:
   - `nightly`: after the critical ones. The normal choice.
   - `pr`: first. Only for critical proofs, such as progression and saves.
   - `pr-long`: on its own, for one critical test that can't fit in a PR machine's 15 minutes. At most one row, with narrow
     watched paths.

**Which slow tests a PR runs.** A PR that changes a slow test or one of its watched paths makes that test a *candidate*,
whatever its tier. A candidate is not sure to run: the `pr` and `nightly` ones share at most three machines, each filled to
1,900 s of the second column (about 12 minutes, as a machine runs several files at once). They get their places in this order,
the longest first within each step:

1. tests that the PR itself changes
2. `pr` tests that watch a changed file by its exact path
3. `pr` tests that watch a folder with a change in it
4. `nightly` tests that watch a changed file by its exact path
5. `nightly` tests that watch a folder with a change in it

One test above 1,900 s is placed before all of these, on a machine of its own. The `pr-long` test doesn't count: it always runs
when it is a candidate, on a free machine or after the last one's share.

Candidates that don't fit are **deferred: they do not run on the PR, and its check can still be green**. The plan step of the
*typecheck + build* job logs each one as `DEFERRED <path>`, and the run's summary page lists them. Run them with *Tests on
demand* before merging; otherwise the next nightly is the first to run them. A change to a widely watched folder, such as
`src/core/`, defers even some `pr` tests.


Character animation: Quaternius Universal Animation Library 1+2 (CC0) — see `public/models/LICENSE-UAL.txt`.
