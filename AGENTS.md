# AGENTS.md — minecraft (Tidewick)

## What this is

Tidewick is an original first-person voxel sandbox that runs in the browser: a bounded island with a simulated medieval village (residents with daily routines, an economy of some twenty goods), a wildlife ecosystem, a day, moon and four-season cycle with weather, and physics (finite flowing water, loose blocks, rigid bodies, structural collapse). Stack: strict TypeScript, a custom WebGL2 deferred renderer with no scene-graph library, Vite, Vitest and Playwright; Rapier is the one runtime dependency.

The repository is named for the genre. The game is original: never add Minecraft's names, textures, characters, sounds or levels.

Non-goals: multiplayer, a modding API, touch controls, survival combat, and any promise about save files (there are none yet).

The owner asked for a clean start here (2026-11-11). This repo does not build on `../voxel` or `../civ-engine`, and where a fleet habit or sibling code holds the work back, say so, use judgement, and record the call in [the design's decisions](docs/design/spec.md#10-decisions).

Session start: read `docs/learning/lessons.md`, the decisions in [docs/design/spec.md](docs/design/spec.md#10-decisions), and recent history with `git log --first-parent`. Open work lives in `docs/work/`.

<!-- FLEET-CANON:BEGIN sha=bbfd89b7be50 generated from ../fleet/FLEET.md by `npm run sync-canon` — do not edit inside this block; this repo's own rules go in docs/policies/local-rules.md -->
## Fleet constitution

Shared rules for `github/` repos (`../fleet/FLEET.md`); repo rules live in `docs/policies/local-rules.md` and cannot weaken these limits. [R13]

- Work directly on `main` in the primary checkout (no side branches or linked worktrees); check status before editing, commit only your paths, and never revert or overwrite others' work. [R7]
- Commit and push directly to `main` in small coherent units; ask before force-pushing, rewriting history, deploying/publishing, major architecture/dependency/format/security changes, external actions, or editing fleet/local rules (propose in `../fleet/canon-candidates.md`). [R8, R14]
- Pass fast checks on intermediate commits and full gates before pushing; inspect outgoing commits first and follow CI to completion. [R14, R15]
- Batch independent reads. Script mechanical work or use lower effort. Back off after empty polls. Trim stale context at milestones, keeping evidence. [R5, R6]
- For substantial or high-risk changes, use independent review when available. Review the exact revision against the task's criteria; `../fleet/docs/skills/multi-cli-review.md` provides the review mechanics. [R10]
- Desktop-only unless specified; verify visual work headlessly at full resolution; stop after 5 failed attempts at one root cause. [R11, R16]
- Encode invariants and owner defects as tests/lints (record owner defects in `docs/learning/defect-register.md`); keep raw output ignored, no binaries >512 KiB or files >1 MiB, no `docs/devlog/`; keep multi-session plans/reviews in `docs/work/`. [R9, R17, R23, R24]
- Node 24 baseline; plain words, one line per paragraph. Reviewers never hardcode CLI versions or model IDs; use the latest flagship model at highest thinking effort with fallback per `../fleet/docs/skills/multi-cli-review.md`. [R25, R28, R29]
<!-- FLEET-CANON:END -->

## Gates

Toolchain: Node 24 (`.nvmrc`). `npm run verify` runs `typecheck`, `lint`, `test`, `docs:check`, and `test:browser` (builds and drives Chromium on GPU; fails on software GL unless `ALLOW_SOFTWARE_GL=1`).

`window.__tidewick` is the debug interface used by browser tests and `node scripts/capture.mjs <spec.json>` (writes to ignored `output/captures/`). Browser tests stepping by hand must stop the game loop first (`boot()` in the smoke spec) and wait for the mesh pool to drain after world edits before reading pixels. Judge unit-test timing budgets on the best of several runs.

## Invariants & boundaries

- Layer ordering, headless DOM isolation (`window`/`document` in `core`/`world`/`sim`/`physics`/`mesh`), and simulation determinism (no `Math.random`/`Date.now`/`performance.now` in `world`/`sim`/`physics`; use forked `Rng` and fixed `SIM_DT`) are enforced by `eslint.config.js` (`npm run lint`).
- Contracts between world, simulations and renderer live in `src/sim/api.ts`; `VillagePlan` and `validateVillagePlan` live in `src/world/plan.ts` (re-exported by `api.ts`). Coin is conserved exactly: villager transfers go through `Economy.pay`, and only `VillageSim.buy`/`sell` cross the player boundary.
- No screen-space pass reads the G-buffer normal as the surface normal (it carries painted tile relief); use `FACE_CODE` or rebuild from depth near the camera.
- Block state ids in `src/world/blocks.ts` (`B`) and tile order in `src/world/tiles.ts` are positional (GPU texture-array layer order); append rather than reorder.
- One block is one metre (SI units, gravity 9.81 m/s²). Walkability has one definition: `standHeight` in `src/world/walk.ts`.

## Conventions

- Keep files under about 500 lines; place unit/soak tests beside code as `*.test.ts` and shaders as template strings in `src/render/shaders/`.
- Keep `README.md` truthful about what is implemented and record architectural calls in [docs/design/spec.md](docs/design/spec.md#10-decisions).
