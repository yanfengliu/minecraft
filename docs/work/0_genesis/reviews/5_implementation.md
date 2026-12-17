# Review 5: implementation

## Target

Repository `minecraft`: the repair made after round 4, `git diff 5e060ea 3b33a71 -- src`. That is `908837d`, which rebuilt the search for a place for displaced water so that every search ends in the call that starts it, and `3b33a71`, which added the random test against a brute-force form of the rule. Five files: `src/physics/displace.ts`, `displace.oracle.ts`, `displace.test.ts`, `displace.fuzz.test.ts` and `fluid.ts`.

The reviewer read the primary checkout, at `c00f532` when it started and at `158d477` when it ended. Neither commit touches the five files, which are as they were at `3b33a71` (`git log 3b33a71..158d477` over them is empty), so line numbers in the report are those of `3b33a71`.

## Reviewers and coverage

- The review runner, `node ../fleet/scripts/review.mjs`, was run first on 2026-12-17 with the brief described below, one lane at a time. Neither lane reviewed anything. Codex stopped at once: "The 'gpt-6.3-astra' model is not supported when using Codex with a ChatGPT account". The Claude CLI could not log in ("authentication_failed"). Their abstain records were taken out of the tree and are not kept in the repository.
- In their place, the same day: **a fresh-context subagent of this session, Claude Opus 5.5**, given the same brief and none of the session's reasoning, read-only on the repository. Its scratch copies went to the session's scratchpad. It ran for 24 minutes. It is the same model as the author of the repair, so it is less independent than either lane would have been; that is this round's main limit.
- The brief asked one question: does the repair resolve F91 to F94 without side effects or regressions, and do the tests prove it. It named seven things to check: the rule against `place` and against the oracle; knowledge carried across calls; F94; conservation; side effects in `fluid.ts`; cost and termination; and the tests, including whether the random test passes with a defect of rounds 1 to 4 put back. It named three accepted costs that were not findings. Not covered: anything outside the diff.
- The five files were unchanged afterwards. The checkout changed while the review ran, outside them: `158d477` (the island's wild life test and two learning docs) was committed, and the wildlife plan was edited. The modified plan the report mentions at its end is that edit, made by the author's session, not by another session.

## Reports

The report is the subagent's own text, copied by script from its transcript. The one change is that the absolute path of the session's scratchpad is shortened to `<scratchpad>`; the scratch copies it names were not kept.

### Claude Opus 5.5 (fresh-context subagent, read-only): the repair of round 4

**Verdict: SHIP.** I found nothing that blocks. The repair resolves F91 to F94, I found no side effect or regression in `src/physics/fluid.ts`, and the gate as a whole catches every defect class from rounds 1 to 4. The random test alone does not catch every one of them; see R5-1.

**Finding**

- **R5-1 (minor, reproduced):** `src/physics/displace.fuzz.test.ts:15-18`, together with `:46-48`.
  - **The claim:** the header says that "a limit of distance" does not count as passing. Round 4's record (`docs/work/0_genesis/reviews/4_implementation.md:53`) and the gate proof say the random test fails when a limit of distance is put back.
  - **Why it cannot hold:** the yard is 20×20×10, which is 4,000 cells. The largest body in the 12-world run was 1,676 cells. A cap above about 1,700 cells, or a distance cap above about 29 cells, can never take effect in that yard.
  - **What I ran:** a scratch copy of the search, capped at 2,500 cells and at 4,096 cells (4,096 is round 3's limit, F87). The random test passed both times.
  - **What does catch it:** with the 4,096 cap, four scenario tests in `displace.test.ts` go red: `:115`, `:143`, `:248` and `:269`. With a 6,000 cap, only the roof test at `:143` goes red.
  - **Why it does not block:** those scenario tests run in the same gate and under the same oracle. Only the wording overstates what the random test proves on its own. The gate proof's "512 cells" is accurate.

**Items 1 to 7**

1. **The rule, `place` and `ruling`: sound.**
   - I traced `displace.ts:149-240` against `displace.oracle.ts:27-90`. Both take the same fall first. Both treat the same cells as places and as body. Both never pass through the block's own cell, but always reach the cells round it.
   - Each search is exhaustive before it chooses (`:167-177`). The order (height and kind, then squared distance, then a tie key that is unique per offset) is strict and total, so discovery order cannot matter. Within one call only `put` writes, and it never creates a place. So on any world the two choose the same cells.
   - I wrote a variant random test in scratch: a yard against two faces of the world and up to its top, with sources and plants, and edits that land again on the cell of a waiting parcel. Over 100 worlds in each of three modes it made 11,389 placements with no difference from the oracle, the books balanced after every edit, and nothing was left waiting.
2. **Knowledge carried across calls: sound.** Between calls the class keeps only `waiting`, `next`, `waitingUnits`, `allowance`, `lost` and `passed`. A parcel holds its cell, units and turn, nothing more. `seen`, `body` and `places` are reset at `:159-161`; `CellSet.clear` (`cellset.ts:141-148`, outside the diff) resets them properly. `rank`, `far` and `tie` are written when a place is pushed and moved when one is removed (`:181-183`), and entries past `places.length` are never read. Copies with `seen`, `places` or `body` left uncleared, or with the order arrays not moved, were all red.
3. **F94, uphill: sound.** The minimum is taken over the whole reach after every fill (`:166-190`), and a place that fills joins the body (`:189`). Water cannot go higher while a lower place is in reach as the rule defines reach. A copy that takes the highest place first was red in 11 tests.
4. **Conservation: sound (traced, and the books are checked in both random runs).**
   - `serve` takes `p.units` out of pending (`:138`) once. `place` then either puts each unit (a source swallowing it is counted in `absorbed`, `fluid.ts:250-252`) or counts it in `lost` (`:194`). No unit is made, destroyed or counted twice.
   - Nothing can start a second search inside a placement: `put` holds `busy` (`fluid.ts:258-261`, outside the hunks), and the facade drops changes while it is set (`src/physics/index.ts:271`; the test harness does the same, `testkit.ts:18`).
   - Water is counted lost only after the body has been searched to the end and no place is left.
5. **`fluid.ts` side effects: sound.** The three `changed` calls only set `stale`, and nothing else read it. The new options fall back to the defaults when absent, and the game facade passes none (`index.ts:91-93`). `activeCount` and `busy` mean what they did before.
6. **Cost and termination: both statements hold.** `serve` starts a search only while budget remains, so the overrun is at most the last search's body. That body counts any place filled full (at most 16) and any body joined through one, which matches the oracle's count that the random test checks against. `advance` serves at least one parcel a tick (`Math.max(1, perTick)`), and each `place` ends within 16 fills. The scan of places and the clearing of `seen` grow with the body, so the measure holds up to a constant factor.
7. **The tests.**
   - **Red in the random test, each put back alone in a scratch copy:**
     - cell caps of 300, 512, 600, 1,000 and 1,500;
     - distance caps of 2, 10 and 20 cells;
     - caps of 128 and 512 more cells once a first place is found (the F88 kind);
     - a full place not passed through;
     - `seen`, `places` or `body` left uncleared, or the order arrays not moved;
     - open air taken first, distance taken before height, highest first, Manhattan distance, the turn ignored, the first place found taken, the block's own cell left out, the fall left out;
     - waiting water placed without the fall (the F92 kind; red only in the allowance-8 mode);
     - the destination worked out when the water is displaced and used when it is placed (the F91 and F93 kind).
   - **Not caught by the random test:** caps of 2,500, 4,096 and 6,000 cells (R5-1).
   - **The changed assertions:** none hides a weaker requirement. Three are weaker by design, and all three are among the brief's accepted items:
     - the work bound per tick went from 4,096 cells to 4,096 plus one body;
     - "takes the nearest room first" lost its limit of fewer than 40 cells searched;
     - water is now counted lost on the world as it stands when it is placed, not held back while the walls change.
   - The placement checks were kept or made stronger: two far corners added, and the pool checked straight after the block is set.

**How this was checked.** I ran `npx vitest run src/physics` on the checkout: 82 tests passed. The reviewed files are the same at `HEAD` and `3b33a71`. All mutants and the variant test are copies in `<scratchpad>\review-5b\repro\` (`displace.ts` with a `MUT` switch, and `variant.test.ts`), run with `MUT=<name> npx vitest run --root <repro> --config <repro>/vitest.config.mjs`.

I wrote nothing in the repository. The checkout does show `docs/work/1_wildlife/plan.md` as modified; that change is not mine, so another session is likely working in this tree.

## Findings and disposition

New findings continue the work unit's numbering.

- **F95** (R5-1, minor). Accepted. The header of `src/physics/displace.fuzz.test.ts` says a limit of distance does not count as passing, and round 4's record says the random test fails with a limit of distance put back; read together, they claim the random test alone catches any limit. It catches only a limit that takes effect in its yard of 4,000 cells, whose largest body in the gate's twelve worlds is 1,676 cells, so a limit of 2,500 or 4,096 cells searched passes it. Larger limits are caught by the scenario tests in `src/physics/displace.test.ts`, in the same gate and under the same rule: with a limit of 4,096 cells four of them fail, and with 6,000 the roof test does. Corrected in `0f52b2f`: the header now says what the random test reaches and where larger bodies are checked. Round 4's record is left as written, since the defects it lists did fail the random test; this entry is its correction.
- Items 1 to 7: found sound. Of the assertions round 4 changed with the mechanism, three are weaker by design, and all three are among the brief's accepted costs.

## Verification

- The reviewer's mutants for F95, run again by the author on 2026-12-17 from the reviewer's scratch copy: with no defect, all 18 tests of the two files pass; with a limit of 512 cells, 10 fail, the three random tests among them; with a limit of 4,096 cells the random tests pass and four scenario tests fail ("finds the one way out at the far end of a long flooded passage", "finds the one opening in the roof over a wide, deep pool", "does not lose water when the way out nearest it has been filled by other displaced water", "does not lose water that was waiting when a way out opened beside it").
- The random test on `158d477`: 343 placements over 12 worlds, the largest body 1,676 cells.
- Not run again by the author: the reviewer's other mutants and its variant of the random test.
- The correction changes a comment only. On `0f52b2f`: typecheck, lint, and the 82 physics tests.

## Round outcome

Closed. One reviewer, standing in for the runner's two lanes, found the repair sound: F91 to F94 are resolved, no regression was found in the fluid, and the gate as a whole catches every defect class of rounds 1 to 4. Its one finding, F95, minor, was a claim about the random test that went further than the test; it is corrected. This was the fifth and last repair of displaced water that the fleet's limit allows, and no round follows.
