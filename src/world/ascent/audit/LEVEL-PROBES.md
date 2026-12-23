# Reading the built level: which probe answers what

Written 23 Dec 2026 by the Arena & Validator Audit. The probes are stored as `.ts.txt` so that no test run picks them up. To use one, copy it
into a scratch tree without the `.txt`, link `node_modules`, and run it through the slots (`light`, one worker). `scripts/` holds the
evaluations; their paths point at `river-ninja-arena-audit-out/hole` and need changing for another place.

| Question | Probe | Goes to | Evaluation |
|---|---|---|---|
| Is there a gap in a wall, a door or a seal? | `holes.probe.test.ts.txt` | `src/world/ascent/audit/` | `holes.py`, `k27.sh` |
| Which walls does he nearly get over, and from where? | `walls.probe.test.ts.txt` | `src/world/ascent/audit/` | `walls2.py`, then `walls3.py`, `walls4.py`, `bounce.py` |
| How high are the wall tops in one row, what stands beside them, what is the highest footing below? | `tops.probe.test.ts.txt` | `src/world/ascent/` | `tops.py`, `tops2.py`, `k26.sh` |
| Does the jump search get past the palace's gates, state by state? | `palace.probe.test.ts.txt` | `src/world/ascent/`, with the mended search (`3cc434ac` or later) | `pal13.py`, `k25.sh` |

## The hole test
- **It counts only with its controls:** seal, door and bar taken out = open; a hole 0.8 m wide cut into each seal = found; one 0.6 m wide = found
  only by the narrower body. Without the planted holes, "closed" says nothing.
- **Two false alarms it has already given, both mended:** a body slipping 2 cm under a wall's top edge, and a window turned the wrong way at a seal
  whose box is longer along the way than across it.
- **"Open" is often by design:** the King's fort has no door, the palace's first court has side doors, the Ronin's low walls only close with his ward.
- **A corner window that moved outwards may start outside the ward.** The court's own corner is tested as well for that reason.
- **It does not see:** ways over the top, slanted gaps of 0.70 to 0.80 m.
- **Skip in the palace:** courts from z 832.6 on (`GOES`). Take that line out for the new inner sanctum.

## The wall list
- **Rows (the Lead's rule):** a plain edge under 8.2 m above a standing place, a shedding top under 9.9 m.
- **Raw, it has tens of thousands of rows.** What matters is left after three filters: forward into a court he has not earned, nothing higher
  behind the wall, and from ground he may already be on.
- **The filter for "he is there already" hides walls seen from the inside.** For a single wall use the tops probe, which has no such filter.
- **Name every row that is left, also the harmless ones.**

## The jump search
- **A way it finds is a candidate.** `3cc434ac` gives him a whole new flight after a wall run onto a shedding top; the palace probe can switch that off
  (`NOGIFT=1`) and prints where each flight really began, if it runs with the traced copy of `closure.ts`.
- **What it does not find** is only as wide as its limits: one wall per flight, not round every wall of several pieces, openings under about 1 m.
