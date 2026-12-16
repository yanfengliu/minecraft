# Review 4: implementation

## Target

Repository `minecraft`, commit `5e060ea` ("Record review round 3: four findings in round 2's repairs, all repaired"): the four repairs made after round 3, which are in `b670977`. The reviewer read a detached checkout of that commit and was pointed at `git diff ba7b938 HEAD`.

Line numbers in the report are those of `5e060ea`. Recover the reviewed text with `git show 5e060ea:<path>`; `src/physics/displace.ts` has been rewritten since.

## Reviewers and coverage

- **Codex, `gpt-6-astra` at `xhigh`, read-only sandbox, one lane**, run on 2026-11-11 by the review runbook as it stood then. Asked to check the repairs of round 3 (F87 to F90) and nothing else, and most of all the search for somewhere to put displaced water, then in its fourth version and carried across fluid ticks: conservation, the rule that a search looks again when the world changes under it, where the water is put, termination, cost, and whether the tests pin the behaviour. It ran 10 minutes. Its log was checked that day: the model and sandbox it reported were the ones asked for, 20 commands ran and none was refused. It ran a reproduction for each of its four findings and says so; it checked F90 by trace and an event harness, without running the browser test.
- One lane, as the runbook asks for a check of repairs. No Claude lane. Not covered: anything outside that diff.
- The reviewed checkout was unchanged afterwards (`git status --porcelain` empty).
- Where this text comes from: the run folder was cleared from the machine's temporary directory during a month's interruption, before this record was written. The report below was copied by script from the session's transcript, where the run folder's `codex-report.md` had been printed in full on the day of the review. The raw log is gone, so the log check above cannot be repeated.

## Reports

The report is the lane's own text, copied by script. The one change is that absolute paths into the reviewed checkout were turned into links relative to this file.

### Codex (gpt-6-astra, xhigh): the repairs of round 3

1. **Major — F87: another displacement can invalidate the remembered outlet without triggering a restart.** [displace.ts:104](../../../../src/physics/displace.ts:104) ignores writes while `placing`, although those writes can fill the outlet retained by the current search. [finish:269](../../../../src/physics/displace.ts:269) then tries that single outlet and can count the water as lost without trying another.

   **Ran reproduction:** In `createFlatWorld(128,128,31)`, fill `x,z=20..91` at `y=31` with full water and roof it with stone at `y=32`, leaving openings at `(24,32,24)` and `(89,32,89)`. Put another full water cell at `(24,33,24)`. Replace `(20,31,20)` with stone: 16 units remain pending after 4,096 expansions. Replace `(24,33,24)` with stone: its water fills the remembered opening below, without marking the search stale. After one fluid tick, **`lost=16`, `pending=0`**, while the second opening remains empty. The world has fallen from **82,960 to 82,944 units** despite available room.

2. **Major — F87: queued water is lost when a downward or sideways exit opens before its search begins.** [begin:200](../../../../src/physics/displace.ts:200) does not repeat the initial downward/sideways placement checks. [around:232](../../../../src/physics/displace.ts:232) excludes open neighbours of the origin from spill candidates, and [finish:273](../../../../src/physics/displace.ts:273) retries only the origin and the cell above.

   **Ran reproduction:** Use the same roofed tank, with only the opening at `(89,32,89)`. Add an isolated full water cell at `(100,31,100)`, capped with stone. Replace the tank’s corner and then that isolated cell with stone, queuing 32 units. Open `(101,31,100)` before ticking. One tick places the tank’s parcel correctly but **loses the isolated parcel’s 16 units**, leaving its adjacent exit empty. Replaying the sequence produced identical results. The tests do not exercise a waiting parcel whose immediate exit changes.

3. **Minor — F88: the restart limit still permits overflow after room opens behind the search.** [displace.ts:260](../../../../src/physics/displace.ts:260) stops restarting after two restarts, then uses the remembered spill location even when `stale` is true.

   **Ran reproduction:** Fill the same 72×72 pool at `y=31`, without its roof, and replace `(20,31,20)` with stone. Change the floor at `(23,30,22)` to stone and tick; change it to cobble and tick. The search now has `restarts=2`. Dig that floor cell out and tick again. Water falls into the hole, creating 16 units of capacity inside the pool, but the search places **all 16 pending units above the pool at `y=32`**. The existing reopening test exercises one restart; the repeated-change test has no spill destination, so neither catches this case.

4. **Minor — F89: a full cell immediately below the placement restores the uphill-pumping defect.** The downward preference in [displace.ts:110](../../../../src/physics/displace.ts:110) checks only that immediate cell. The subsequent [highest-first traversal:147](../../../../src/physics/displace.ts:147) can fill partial water far above before exploring the downward route.

   **Ran reproduction:** Place one unit at `(30,41,30)`, full water immediately below at `(30,40,30)`, and air beneath that. Beside the original cell, build a full column at `x=31,z=30,y=33..51`, topped by five units at `y=52`; block the original cell’s other three horizontal neighbours. Replacing the one-unit cell with stone increases the upper cell **from five to six units**, eleven metres uphill, while `(30,39,30)` remains empty. The waterfall regression test leaves the immediate cell below empty and therefore misses this variant.

| Item | Read and disposition |
|---|---|
| F87–F89 | Read all displacement code, fluid integration, facade, ledger and tests; **not sound: findings 1–4**. All 12 displacement test bodies passed in an in-memory assertion harness. |
| F90 | Read HUD, Input, Player and amended browser test; **scoped repair sound** by trace and event harness: zero rise with the repair, 0.994 m rise with propagation stopping disabled. Browser test itself was not run. |

## Findings and disposition

New findings continue the work unit's numbering: F91 to F94 are the report's items 1 to 4. "Red on `b670977`" means the named test, now in `src/physics/displace.test.ts`, was run against the reviewed search and failed.

- **F91** (item 1, major, follows F87). Accepted. A search carried across ticks remembered one opening; another block's water filled it, and the search called its own water lost without looking for another. F91, F92 and F93 have one cause: a conclusion drawn from what was true some ticks before. Repaired in `908837d` by removing what made that possible: every search now ends in the call that starts it, on the world as it stands, and keeps nothing. Test: "does not lose water when the way out nearest it has been filled by other displaced water", red on `b670977` (16 units lost).
- **F92** (item 2, major, follows F87). Accepted. Water that had waited its turn was placed by a shorter procedure than water placed at once, and never looked beside or below the block again. Repaired in `908837d`: one procedure places every parcel, whether at once or after waiting, in the world as it is by then. Test: "does not lose water that was waiting when a way out opened beside it", red on `b670977` (16 units lost).
- **F93** (item 3, minor, follows F88). Accepted. After two restarts the search settled for the overflow it remembered though the pool had gained room. Repaired with F91: nothing is remembered. Tests: "places water that has waited in the world as it is by then: in the pool, if the pool has gained room", and the random test's pass with an allowance of eight cells. The reviewer's own sequence has no red run, because what it needs, a search under way while edits land, no longer happens.
- **F94** (item 4, minor, follows F89). Accepted, and the rule restated with it. After falling if it can, the water goes to the lowest place it can reach, not to the first water with room met by climbing. Repaired in `908837d`. Test: "sends water down past a full cell that is itself falling, not up a column beside it", red on `b670977` (the cell eleven up went from 5 units to 6).
- **F90** (the keyboard repair of round 3): found sound. Nothing to do.

The class that was missed. Four versions of this search each passed every scenario written for them and then failed one nobody had written. `3b33a71` adds the deterministic test for the class: `src/physics/displace.fuzz.test.ts` sets random edits against random worlds and compares every placement of displaced water, cell by cell, with a brute-force form of the rule (`src/physics/displace.oracle.ts`). It fails with each of nine defects put back into the search one at a time, a limit of distance and a stale scratch among them; the list is in [the gate proofs](../../../learning/gate-proofs.md).

Checks that changed with the mechanism, so that a later reader does not take them for weakened tests. In `908837d` these assertions, which pinned water waiting across ticks, were replaced by the requirement they stood for:

- "finds the one way out at the far end of a long flooded passage" and "finds the one opening in the roof over a wide, deep pool" asserted 16 units `pending` after the call and at most 4,096 cells searched a tick; they now assert the water is at the opening when the call returns.
- "takes the nearest room first" asserted fewer than 40 cells searched; the search is now exhaustive by design, and the test asserts which cells got the water, the near ones and not the far.
- "looks again when a pool gets room behind the search" became "places water that has waited in the world as it is by then".
- "does not call water lost while the walls round it are being changed" became "decides what is lost on the world as it is when the water is placed, not before and not after".
- "does only so much searching between one tick and the next" became "begins only so many searches between one tick and the next": the bound on work between ticks is now 4,096 cells and one body, not 4,096 cells.

The repair count. The fleet's limit is five repairs of one root-cause defect. Displaced water has now had five in all: three for a limit of distance (the worker's, F77, F83), one that removed the limit and introduced the stale search (F87), and this one, which removes the stale search.

## Verification

- On `3b33a71`: typecheck, lint, 386 unit and soak tests in 51 files (one more skipped by design) and 10 browser tests on the GPU. The docs check on `c61d1be`.
- Red on `b670977`, run on 2026-11-11: the tests named under F91, F92 and F94.
- The random test with nine defects put back one at a time, run on 2026-12-16 on `3b33a71`: all nine failed on the first world. Its long run, 300 worlds in each mode, checked 17,331 placements with no difference from the oracle.
- Not run again: the reviewer's own reproductions as it staged them; the tests named above restage three of them.

## Round outcome

Closed: all four findings accepted and repaired in `908837d`, with the test for their class in `3b33a71`; the repair gets one bounded check by one lane as round 5, and no round after that.
