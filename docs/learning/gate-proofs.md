# Gate proofs

A gate counts only once it has been made to fail by reintroducing the defect it guards. Each entry records the gate, the mutation, the failure it produced, and the commit before the lesson was retired, so `git show <sha>:docs/learning/lessons-evidence.md` can recover the full evidence.

## Ambient occlusion must not read the relief normals

- Lesson retired: a screen-space pass takes its surface normal from depth, never from the G-buffer normal, which carries each tile's painted relief. A tilted normal sees the flat face it sits on as an occluder, and every high-contrast texel grows a dark halo that reads as a blurred texture.
- Gate: `ambient occlusion leaves a flat, high-contrast wall alone` in `tests/browser/smoke.spec.ts`. It builds a wall of birch logs in open air, looks at its shaded face, and fails if the mean of the middle of the frame differs by 3 % or more with `settings.ssao` on and off.
- Mutation: `SSAO_FS` in `src/render/shaders/post.ts` put back to `decodeNormal(texture(uNormal, vUV).rg)`, with the normal buffer bound again in the renderer.
- Seen red: 2026-11-11, 154.1 with occlusion against 173.7 without, 11.3 % darker. With the fix restored: 174.0 against 173.9.
- A trap inside the gate: its first version passed against the mutation, because every `step` in one `page.evaluate` runs without yielding and the mesh workers' answers never arrived, so it was comparing sky with sky. The test now waits for the mesh pool between steps and fails if any probe is sky-blue. Any browser test that edits the world and then reads pixels needs the same wait.
- Commit before the lesson was retired: 26bdbe3.

## A browser test that steps the game must own its clock

- Gate: `boot()` in `tests/browser/smoke.spec.ts` waits for the game's own loop to run, then stops it, so only `step()` advances the game.
- Defect: with the loop left running, real frames slipped in between a key press and the step that followed it. How many depended on machine load.
- Seen red: 2026-11-11, with three other agents running tests on the machine, the walk test measured 7.04 m against a limit of 7 m (4.3 m/s for 1.5 s is at most 6.45 m). Not reproduced on purpose afterwards; the failure itself is the proof, and the lesson went straight to its gate without a stay in the queue.
- Commit before the gate: cafaad0.

## Simulations soaked apart must be run together on the island the game makes

- Gate: `runs two days of village and wildlife together` in `src/life.test.ts`: the village and the wildlife on the generated default island, with light repair attached as in the game. It fails if anyone is carried by the stuck-walker fallback or stands inside a block, if no tree is felled or no game brought down, if the animals the hunter took are not the number the wildlife counts as hunted, or if any one tick writes 600 blocks (a felled tree is about 170). It first held ticks to 60 ms of wall clock, which measured the machine: 13 ms alone, 94 ms beside the rest of the suite.
- Defect: each simulation had a soak of its own on a small hand-built fixture, and both passed. On the generated island the woods chosen by generation were 180 blocks from the square, past what the path search would spend, so the woodcutters and the hunter never arrived; no game ever stood on the hunting ground, and the animals ran from a person at 7 to 16 blocks when the hunt needed 3.5; and every sapling due on a day became a tree in the same tick.
- Seen red: 2026-11-11, on its first run, before any fix: 6 route failures, the hunter carried home once, nothing hunted, and a tick of 121 ms. The search allowance has its own gate, `gives a search room in proportion to the distance` in `src/sim/nav/nav.test.ts`, seen red the same day with the allowance fixed again (no route found).
- The lesson went straight to its gate without a stay in the queue.
- Commit before the gate: d7845ff.

## A search that must not lose anything ends in the call that starts it, and is held to an oracle

- Gate: `src/physics/displace.fuzz.test.ts`. It sets sixty random edits against each of twelve random yards of rubble and water, and against twelve more with a search allowance of eight cells so that water waits while other edits land, and compares every placement of displaced water, cell by cell, with `ruling` in `src/physics/displace.oracle.ts`: the rule worked out by brute force on the world as it stands at that moment. It also checks the books after every edit, the work done between ticks against the allowance and one body, and that nothing is left waiting. `src/physics/displace.test.ts` puts the same watcher over the shapes of pool each earlier version got wrong.
- Defect: water that lost its cell to a block was looked for within a limit, and past the limit it was counted as lost. Three limits were tried and a reviewer found a pool that beat each. The version with no limit carried its search across fluid ticks and acted on what it had seen some ticks before: it lost water when another block's water filled the opening it remembered, lost a waiting parcel whose way out had opened beside it, and let a pool overflow that had gained room. Every version passed every scenario written for it.
- Seen red: 2026-12-16, the gate against the search with one defect put back at a time, each failing on the first world: a limit of 512 cells; a place that fills not passed through; the water not falling first; the first place found taken instead of the best; the block's own cell left out; open air taken before water at one height; height not looked at; the scratch not cleared between searches; a waiting parcel dropped from the books. And on 2026-11-11, against the search carried across ticks (b670977), three of the reviewer's reproductions now in `displace.test.ts`: 16 units lost, 16 units lost, and one unit sent eleven cells uphill.
- Long run: `DISPLACE_FUZZ_WORLDS=300` checks 17,331 placements; none differed from the oracle.
- The lesson went straight to its gate without a stay in the queue.
- Commit before the gate: 5e060ea.

## The light turns every frame, and the shadow grid is measured from close by

- Gates: `moves its grid by a small part of a texel when the light turns a little, wherever in the world the camera stands` in `src/render/shadows.test.ts`; `turns the key light a little every frame, between two steps of the clock, and integrates no more for it` in `src/render/environment.test.ts`; `src/render/shaders/dither.test.ts`, which names every shader that may change its dither with the frame counter; and `the picture does not twitch each time the clock moves the sun` in `tests/browser/steady.spec.ts`, which reads 44 consecutive frames of the village from the air and fails if any frame changes 18% more than the median frame does.
- Defect: [lights flickered as the sun moved](defect-register.md#lights-flickered-as-the-sun-moved-2026-12-16).
- Seen red: 2026-12-16, one mutation at a time. The grid measured from the world's origin again: a point slipped 0.47 of a texel for a turn of 0.025 degrees, against a limit of 0.1. The key light taken from the stepped clock again: no turn between steps. The shadow filter and the light shafts given the frame counter again: named by the dither test. In the browser, with the whole defect back (stepped sun, grid from the origin, narrow far filter, moving dither): the worst frame changed by 0.586 against a median of 0.454, 1.29 times; with the fix, 0.505 against 0.460.
- What the browser test does not see: with the sun turning smoothly, a grid measured from the origin makes every frame change alike (a median of 0.490 against 0.460) and passes it. The unit test on the grid is the gate for that half.
- Commit before the gates: 875285e.

## Open water is a patchwork, measured square against square

- Gate: `the open sea is a patchwork, not one even surface` in `tests/browser/water.spec.ts`. From forty metres above the island's edge, looking out to sea under a full overcast, it averages the brightness of 32-pixel squares in the band between the middle of the frame and the horizon and measures how far each stands from the mean of the two beside it. Comparing neighbours takes out what changes evenly across the frame (the darkened corners, the paling toward the horizon).
- Defect: [the water surface looked uniform](defect-register.md#the-water-surface-looked-uniform-2026-12-16).
- Seen red: 2026-12-16, with `src/render/shaders/water.ts` and `src/render/renderer.ts` put back as they were before the change: a square stood 0.51% apart from its neighbours, against a limit of 1.2%; with the change, 2.11%.
- A first version of the measure was wrong twice over and is worth remembering: it took the spread of squares along a row, which the lens's darkened corners alone bring to several per cent, and it measured the lower half of the frame, where the camera looks down into deep water and sees its colour and not its surface.
- Commit before the gate: c1c9ed3.

## The island's wild life holds together for two years without help from beyond the map

- Gate: `holds together for 2 years without help from beyond the map` in `src/life.wild.test.ts`, run with `ECO_SOAK_YEARS=2`; left alone it runs a spring. The real island and its village, as `src/life.test.ts` builds them.
- Defect: [the wild life did not hold together](defect-register.md#the-wild-life-did-not-hold-together-2026-12-16).
- Seen red: 2026-12-17, with walkers that never ask for a route (`routeTo` in `src/sim/eco/travel.ts` giving up at once, M1's defect put back), in a copy of the source: nine wolves starved, the first on day 23 with deer at 40 of 50, boar at 15 of 28 and ibex at 14 of 16, and six came in from beyond the map to replace them, as M1 first found; four foxes starved as well. The spring alone passed against it: that defect takes longer than a spring to show, which is why the long run is the gate.
- With the code as it is: two years in 104 s, nothing from beyond the map, no wolf starved, and every kind at 0.86 of its start or more (boar, 12 from 14, the lowest).
- Commit before the gate: c00f532.

## A creature in the water is not a shore

- Gate: `a seal lying in the open sea wears no foam` in `tests/browser/water.spec.ts`. It floats a seal at the surface of deep open sea under a full overcast, looks down at it from 4.5 m off and 2.2 m up, and fails if more than 0.5 % of the middle of the frame is white (every channel above 110), or if less than 4 % of it is the seal's grey.
- Defect: the foam at a shore is drawn where whatever lies behind the water is within 0.32 m of the surface, and it took a seal's back for the bed, so every seal at sea wore a white plate the shape of its back. Found in the captures of the seals.
- Mutation: `bed` in `src/render/shaders/water.ts` held at 1 for creatures as well, so their boxes count as the bed again.
- Seen red: 2026-12-17, 4.41 % of the middle of the frame white, its lightest channel up to 197. With the fix: none white, the lightest channel at most 69, and the seal 12.3 % of the middle.
- Commit before the gate: 20515f0.
