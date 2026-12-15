# Lanes, leases and worktrees

Trellis borrows several ideas from the **lane** model used by `vela-engine`
(a local rendering-engine project; its `scripts/lane.sh` and `docs/lanes/` are
not part of this repository). This page records what was
adopted, what was deliberately not, and how to get the rest with plain git.

## The lane model in one paragraph

A lane is a unit of parallel work with **physical** isolation: its own git
worktree, its own build directory, and its own append-only record file. Landing
is a chain: run the lane's tests, fast-forward merge, run the main tree's tests,
roll back if the main tree goes red. A stale lane's lock must be recoverable,
and the lane record is the evidence of what was measured.

## What Trellis adopted

| Lane idea | Trellis mechanism |
|---|---|
| A record knows which tree produced it | `evidence` stores `commit`, `dirty`, `worktree`; `verify` warns `EVIDENCE_TREE_DRIFT` when HEAD moved |
| See who holds the work and for how long | `lease status` prints the actor, agent and age; `lease heartbeat` proves a live holder |
| Run the check before claiming done | `task finish --run "<command>"`: log, evidence, `done` only on exit 0 |
| A dead holder must not block forever | `lease reap --older-than <hours> --by human:<name>` (measure from the heartbeat; `--observe` first) |
| Work on one file without owning the directory | `task claim --paths <a,b>` leases only the named subset |

## What Trellis deliberately does not do

- **Worktree per task.** Trellis isolates by *lease*, not by directory. Running
  each task in its own worktree is a git recipe, not a protocol rule; see below.
- **A land command.** Trellis has no merge step. `task finish` proves the work;
  merging is the project's CI/reviewer's job. A rollback chain would duplicate
  git and CI. `integration open` only records who is landing on which target so
  two agents do not land at once; closing the intent records `merged` or
  `abandoned`.
- **Process sweeping.** Trellis never kills processes. An orphaned agent is a
  lease problem (`lease reap`), not a process problem.
- **Global numbering across boards.** vela lanes avoid numbering collisions by assigning
  numbers only at fold-in. Trellis assigns `T-NNN` from the canonical board, so
  worktrees must not own a second board; a copy would allocate the same ids
  (`BOARD_NOT_CANONICAL`).

## Getting worktree isolation without a command

```bash
MAIN=$PWD
git worktree add .trellis/worktrees/T-144 -b lane/T-144
cd .trellis/worktrees/T-144
# If the repo tracks .trellis the worktree has a copy; do not mutate it.
# Either point every command at the main board:
trellis task claim T-144 --by executor:json-infinity --dir "$MAIN" --paths bench/results/frame_gate.py
# or, when .trellis is untracked, link it:
# ln -s "$MAIN/.trellis" .trellis
# ... work, run tests, record evidence ...
cd "$MAIN"
trellis task finish T-144 --run "npm test" --dir "$MAIN"
```

If `.trellis/` is untracked a fresh worktree does **not** contain the board:
link it or pass `--dir "$MAIN"` to every command. If the repo tracks `.trellis/`
the worktree has a copy; mutations there are refused with `BOARD_NOT_CANONICAL`.
Never run `trellis init` inside a worktree — that would create a second board.

Add `.trellis/worktrees/` to `.gitignore`. The lease is still the source of
truth: a worktree does not by itself grant write permission.

### Cleanup is part of the recipe

A worktree is a full checkout; leaving one per finished task grows the disk
without bound. Remove it after the work has landed:

```bash
cd "$MAIN"
git worktree remove .trellis/worktrees/T-144   # refuses if the tree is dirty
git worktree prune                              # drop stale metadata
git branch -d lane/T-144                        # only after the branch is merged
```

If `git worktree remove` refuses, the tree has uncommitted work: commit it,
land it, or make the discard an explicit human decision (`--force`). Do not put
`git worktree remove --force` in a trap; it can destroy work that was never
recorded.

`trellis task report done` / `task finish` emits `WORKTREE_REMAINS` when the
conventional path `.trellis/worktrees/<task>` still exists. Custom worktree
paths are not detected; list them with `git worktree list` and check disk usage
with `du -sh .trellis/worktrees/*`.

## Failure modes this model keeps

- A lease held by a lane that died: recover with `lease reap` (audited, human
  only). There is no automatic TTL, because silently stealing a live lease is
  worse than making a human decide.
- Two tasks in one scope: the overlap is a warning at plan time; the runtime
  lease (`LEASE_CONFLICT`) and `--paths` are what keep two writers apart.
- A glob in a scope: rejected at claim time. A lane that needs a wildcard should
  list the files or own the directory.
