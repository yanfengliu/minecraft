# Tidewick: voxel engine, living village, wildlife, weather and physics

Status: complete
Owner: Claude (genesis-1111 session)
Created: 2026-11-11
Updated: 2026-12-17

## Problem and outcome

The repository was empty. The owner asked for a voxel sandbox game with high visual quality (lighting, water), a simulated medieval village with an economy and daily routines, a dynamic day and night cycle and weather, a wildlife ecosystem and realistic physics, documented to the fleet's structure. The outcome is a game that runs from `npm run dev`, passes `npm run verify`, and shows each of those systems working on screen.

## Scope

Included: the engine (world storage, light, generation, meshing, WebGL2 deferred renderer), first-person player with block editing, inventory and trade, sky, weather and seasons, the village simulation, the wildlife simulation, the four physics systems, the DOM interface, gates and docs. The owner's decisions and the design are in [the spec](../../design/spec.md).

Excluded: multiplayer, save files, audio, touch controls, combat and survival stats, continuous integration (none is configured for this repository).

Ownership: the session owns the plan, the contracts (`src/core`, `src/world`, `src/sim/api.ts`, `clock.ts`, `sky.ts`, `weather.ts`), the renderer, generation, the player, the interface and integration. Three delegated workers each own one headless directory against those contracts: `src/sim/village` with `src/sim/nav`, `src/sim/eco`, and `src/physics`.

## Approach

Contracts first, then parallel work. Milestone 0 lands the toolchain, gates, block and item registries, world storage, light, walkability, the clock, sky and weather models, the simulation contracts and the spec. From that base the three headless simulations are built in isolated worktrees while the session builds what the player sees. Each simulation ships a headless soak test of its own invariants, so it can be judged by running it, not by its author's summary. Integration wires the simulations into the game, draws their creatures and bodies, and adds the interface.

Dependencies and architecture calls the owner delegated are recorded in [the spec's decisions](../../design/spec.md#10-decisions).

## Acceptance criteria

- `npm run verify` passes on the merged result: typecheck, lint, unit and soak tests, docs check, and the browser gate on the GPU.
- In the running game, looked at through the real controls: the island renders with sun shadows, baked light and ambient occlusion, a sky that runs through day, dusk, night and dawn, clouds, and reflective and refractive water; weather changes include rain, storm, fog and snow.
- Villagers visibly follow a daily routine, work their trades with visible effects on the world, and trade with the player at prices that move; the ledger shows prices, stocks and population.
- Wildlife is visible, behaves by species and time of day, and the census shows populations that persist over simulated years in the headless soak.
- Spilled water flows, pools and drains; sand and gravel fall and pile; a felled tree or undermined structure comes down as rigid bodies; dropped items can be picked up.
- The frame rate holds 60 frames per second at 1280 x 720 on the development machine, measured through the debug interface.
- Docs follow the fleet structure: AGENTS.md with the canon block, the spec, the lessons queue, and this work unit with its review rounds. (The plan first named a devlog as well; the fleet retired devlogs on 2026-11-28 and this repo's was removed on 2026-12-16, its history kept by Git.)

## Implementation steps

- [x] M0 — Toolchain, gates, registries, world storage, light, walkability, clock, sky, weather, contracts, spec. Session.
- [x] M1 — Island generation, meshing, the deferred renderer, sky, water, the player and block editing. Session.
- [x] Village simulation and pathfinding, headless with soak tests. Delegated worker, branch from M0; merged at 98f4e4c.
- [x] Wildlife simulation, headless with soak tests. Delegated worker, branch from M0; merged at 56a04f2. A follow-up on stability across seeds was assigned to the same worker.
- [x] Physics: fluid, loose blocks, structure, rigid bodies, headless with tests. Delegated worker, branch from M0; merged before 26bdbe3.
- [x] M2 — Clouds, weather effects, seasons, mist and light shafts, post-processing. Session.
- [x] M3 — Village generation, integration of the three simulations, entity and body rendering, interface. Session.
- [x] M4 — Inspection through captures, tuning, performance, independent review, fixes. Review rounds 0 to 5 in `reviews/`.

## Outcome

Complete at `9f54efb` (2026-12-17). The game runs from `npm run dev` and shows each of the systems the owner asked for on screen. Work since, on the owner's requests, is in [the wildlife unit](../1_wildlife/plan.md) and, for reported defects, in [the defect register](../../learning/defect-register.md).

By criterion:

1. `npm run verify` on `9f54efb`: typecheck, lint, 507 unit and soak tests in 69 files (one skipped by design), the docs check, and 12 browser tests on the GPU.
2. Looked at in full-resolution captures of the running game: the frames listed in round 0's verification (sunset at four times, a moonlit night, dawn mist, rain, snow, a storm, the sea, the lake and the river), and since then the sea calm, in a breeze and in a storm, shadows in the street, from the air and on the forest floor, and on 2026-12-17 fog, at half and at nearly full thickness, in the street, over the meadow, from the air and over the sea. An earlier frame labelled fog had been taken before the fog came in and showed clear air, so it is not counted. In the browser gate: `boots on the GPU and draws a lit world under a blue sky`, `night is dark and the day comes back`, `ambient occlusion leaves a flat, high-contrast wall alone`, `the picture does not twitch each time the clock moves the sun` and `the open sea is a patchwork, not one even surface`.
3. The village's soak in `src/sim/village/soak.test.ts` (residents asleep in their own beds, each trade at its workplace on every working day, lanterns lit in the evening, bread baked and eaten, coin conserved to the coin), `posts prices that rise as stock falls and fall as it piles up` in `robust.test.ts`, and `runs two days of village and wildlife together` in `src/life.test.ts`; in the browser gate `the player trades with a villager through the real controls` and `a panel opens on its key and its buttons answer the keyboard`; and, looked at in round 0, sleepers on their beds, the hunter aiming and fetching a kill, and the trade window.
4. The wildlife unit, whose island test runs the real island with its village for two years.
5. The physics tests, among them `brings a felled tree down as one body, sheds its leaves, and loses no logs` and `drops an undermined slab as chunks that break on landing, losing no blocks` in `physics.test.ts`, and the displaced-water search held to an oracle on random worlds; in the browser gate `things fall: a block, a pile of sand, and a dropped loaf the player picks up` and `creatures and loose bodies reach the screen`; and, looked at in round 0, a river step dug out and dammed in the running game.
6. `a frame fits the 60 Hz budget at 1280 x 720`: 1.20 ms a frame on `9f54efb`, against 16.7; and `the full island holds a village and still fits the frame budget`.
7. `npm run docs:check` passes. `AGENTS.md` carries the fleet block, the spec is [docs/design/spec.md](../../design/spec.md), the lessons queue [docs/learning/lessons.md](../../learning/lessons.md), and this unit has its review rounds.

Review coverage: [round 0](reviews/0_implementation.md) read the whole tree with three lanes, two of Codex and one of Claude, and returned 77 findings, all accepted. Rounds [1](reviews/1_implementation.md) to [4](reviews/4_implementation.md) each checked the previous round's repairs with one lane and found 6, 4, 4 and 4 more, all accepted and repaired, most with a test seen to fail first. [Round 5](reviews/5_implementation.md) checked the last of those repairs, the search for a place for displaced water. Both lanes of the review runner failed to start on this machine that day, Codex refused for the pinned model and the Claude CLI unable to log in, so a fresh-context subagent of this session stood in, read-only; it found the repair sound, and its one finding, a claim in the random test's header that went further than the test, is corrected (F95).

Limits: there are no save files (a non-goal). A detached piece of more than 4096 cells is still assumed to hold (F41), and a lost graphics context is reported to the player but not recovered from (F76). The fleet block in `AGENTS.md` dates from 2026-11-11 and is not refreshed, because this repository is in neither of the fleet's sync lists; a paragraph above it says that `FLEET.md` wins where they differ. No continuous integration is configured, so nothing checks a push but the gates run before it.
