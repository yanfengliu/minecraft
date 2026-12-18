# A wider, coherent wildlife ecosystem

Status: active
Owner: Claude (main session)
Created: 2026-12-17
Updated: 2026-12-17

## Problem and outcome

The owner asked (2026-12-16) for other wild animals and an ecosystem that makes sense and convinces. Ten kinds live on the island now, and a two-year headless run of the real island shows that what is there does not hold together:

- Wolves starve with prey standing: 10 died of hunger in two years and 6 came in from beyond the map to replace them. The pack leaves its den on the mountain and scatters, because every walker steers only by what is in front of it and gives up on rough ground; one wolf eats at a kill and the rest never reach it.
- Meadow flowers fall from about 9,400 to about 450: they die back each winter, and the grass that stays has taken their places by spring.
- Boar fall from 14 to 6 and ducks from 22 to 14 without recovering; foxes drift down from 6 to 4 with 4 starved.
- Nothing lives on the mountain but the wolves' den, nothing in the woods but boar and birds, and nothing but gulls and the village's fishers takes fish.

Resumed 2026-12-17: the owner asked for M5, the stretch step first left out: geese in winter and seals on the beaches.

The outcome is an island whose animals reach what they set out for, whose numbers are held by food and by each other and not by newcomers from beyond the map, and which has more kinds in more places doing things a person can watch: a hunter in the air over the meadows, something fishing at the lake, something small in the woods, something on the crags, something that sleeps the winter through.

## Scope

Included: route finding for wild walkers; the flower cycle; whatever the re-measured census still shows wrong for boar, ducks and foxes; new species with their models, minds, stocking, inspector text and tests; the spec's wildlife section and the README; an island-level test of the whole.

New species, in the order they will land, each milestone merged and pushed before the next: squirrel, ibex and heron (they reuse the warren, herd and flock logic); hawk and owl (one new mind); bear (one new mind, sleeps through winter). Geese as winter visitors and seals on the beaches are a stretch, taken only if the earlier milestones are sound.

Excluded: animals that attack the player (combat is a non-goal), sound, insects as simulated animals, and any change to the village simulation beyond what it already reads through `WildlifeApi`.

## Approach

Walkers get routes, found in two steps. A map of the walkable surface in the large (`src/sim/nav/regions.ts`: the land in blocks of eight by eight columns, each cut into patches a walker can cross) gives the way as a string of waypoints a few blocks apart, and the village's A* searcher joins each to the next over a walk grid of the animals' own, which treats the avoided areas as walls. The first build searched cell by cell alone and was far too dear: one detour of 300 cells on foot took up to 38,000 expansions, where the two steps together take about 56 cells and 18 regions a request. A route is asked for when the straight line cannot be walked, worked off within a budget per tick, and followed cell by cell, so that crags and banks stop nobody who has a way round. Steering by sight stays for open ground, for flight and for the chase. The same map says at once whether a spot is open country or a pocket with no way out, which keeps homes and newborn animals off ledges and out of the hollows under pines.

M5. Geese are winter visitors, the songbirds' migration turned round: they come in from the north in the second half of the autumn and leave for it in the spring. They roost on the largest fresh water, sleeping on it, fly out at first light to graze the meadows, eating the tall grass that is in the world, with one or two standing with their heads up as the rest feed, and fly back at dusk; between the two they fly in a V. They breed in the north: a pair whose goose left well fed in the spring comes back in the autumn with goslings, so a hard winter on the island shows in the next autumn's young. Seals are a colony on the beach farthest from people. They lie hauled out on the sand through the middle of the day and are at sea from evening to morning, diving for fish that come off the stock of the sea they fish, which is never the water by the village's pier; they pup on the beach in the summer, go into the water all together when someone comes near, and watch from the water. Each kind has a mind of its own (`geese.ts`, `seals.ts`); a seal moves between the sea and the sand by a short straight slide, because walkers do not enter deep water.

Flowers become seasonal: grass comes into flower through spring, flowers fade through autumn and winter, so a meadow blooms every year whatever has been eaten.

New species are rows in the species table with a guild mind. Per-species numbers that were positional arrays (group size, spacing, flight height, home country) move into the table first, so that adding a row is one edit. Each new kind draws on food that exists (mast, fish stock, rabbits, berries, highland browse) and is put in the census, the chart, the inspector and the entity models. Every milestone is measured by the same two-year run of the real island before it lands.

## Acceptance criteria

- [x] Over two simulated years of the real island with the village, no species needs arrivals from beyond the map, none ends below half of its starting number, and no wolf starves while deer, boar or ibex are at half their cap or more. Checked by a headless island test.
- [x] A walker sent to a place it can reach arrives: a test puts a wall or a crag between an animal and its goal and it walks round. Wild animals still never enter the avoided areas.
- [x] Flowers at midsummer of the second year are within a third of their number at midsummer of the first. Checked by a flora test.
- [x] Each new species is present after two years, breeds, eats what the spec says it eats, and shows in the census, the inspector and the wildlife panel. Checked by soak and behaviour tests on the fixture and by the island test.
- [x] Each new species has been looked at in captures of the running game: standing, moving, and doing the thing it is known for.
- [x] `npm run verify` passes on the final tree.
- [ ] M5: geese arrive from the north in the autumn and leave in the spring, come back with young when the geese left well fed, roost on fresh water and graze tall grass in the world by day, and fly between in a V. Checked by a geese test on the fixture and the island test.
- [ ] M5: seals haul out on a beach away from people at midday, fish at sea off the stock of the water they fish, pup in summer on the beach, and go into the water when a person comes near. Checked by a seals test on the fixture and the island test.
- [ ] M5: both are in the census, the inspector and the wildlife panel, have been looked at in captures of the running game (geese grazing, on the water and flying in a V; seals hauled out, going in and out of the water, swimming, diving and with pups), and `npm run verify` passes on the final tree.

## Implementation steps

- [x] M1 Routes for walkers, wolves keep together, the flower cycle, and repairs for boar, ducks and foxes as the census shows them needed.
- [x] M2 Species table carries its own per-kind numbers; squirrel, ibex, heron.
- [x] M3 Hawk and owl.
- [x] M4 Bear.
- [ ] M5 (stretch) Geese in winter, seals on the beaches. Left out when the unit first closed, as the criteria were met without them; taken up on 2026-12-17 at the owner's request, in two steps, each merged and pushed: M5a geese, M5b seals.
- [x] Spec section 7, README, defect register and the island-level test; full gates; push.

## Measured

M1, three simulated years of the real island with the village (headless, 84 days, 2026-12-17): no arrivals from beyond the map and no wolf, fox, boar, deer or duck starved. Start, then the range over the three years: deer 25, 40 to 49; rabbit 80, 79 to 142; boar 14, 15 to 25; fox 6, 7 to 9; wolf 4, 4 to 5; songbird 48, 55 to 72 at home in summer (12 starved over three winters); crow 16, 25 to 28; gull 24, 32 to 36; duck 23, 35 to 42. Wolves took 14 deer and 8 boar, foxes 231 rabbits, the hunter 6 deer, 15 boar and 51 rabbits.

What the census showed wrong on the way, each repaired with a test seen to fail first: sounders that bore one piglet a sow and divided into boars and sows apart; a hunter who took the half-grown and counted piglets as plenty; foxes denned out of reach of any warren; ducks that starved on wide water because they paddled more than they fed; a test for water between two places that stepped over a river running aslant.

M2, two simulated years of the real island on three seeds (56 days each, 2026-12-17), start then the end of the second year: squirrel 60, 40 to 50; ibex 16, 14 to 16; heron 12, 12 on every seed. No fox or squirrel starved; foxes held at 9 of 9; one rabbit and 5 to 8 songbirds starved, as in M1. On seed 0, foxes killed 148 rabbits and 18 squirrels, wolves 11 deer and 5 boar, and the herons caught 1,356 fish while the fish held at 733 of 750. Ibex and herons sit at or near their caps, so it is the caps and not food or hunters that hold them.

What the census showed wrong on the way, each repaired with a test seen to fail first: squirrels that starved beside mast because the nearest food, a mushroom under boughs too low to stand beneath, could not be reached and was chosen again and again; foxes that ran from a villager on their way home, trotted back into them and ran again for hours without hunting; and foxes whose warrens had all died out and that would not look at the nearest left, because water lay on the straight line to them.

M3, two simulated years of the real island on three seeds (56 days each, 2026-12-17), two pairs of hawks and two of owls: both at 6 of 6 at the end of every season on every seed, breeding each spring, save one young owl hen, settled in a country of her own, that starved in the last week of the second winter on one seed. Rabbits at the end of a winter 55 to 76, where they were 93 to 103 before, and back to 98 to 116 by the start of the next; squirrels 48 to 51 at the end; foxes 7 to 9 of 9. Over the two years hawks took 26 to 66 rabbits and squirrels and owls 0 to 13, against the foxes' 156 to 163: the owls live almost wholly on voles. On the fixture, with six squirrels, squirrels end at 5 to 12 on the four seeds of the seeds test.

What the probes showed wrong on the way: hens starved on eggs nobody fed them on; owls starved on far too few voles, because a game hour is 60 s of the simulation; a cock that gave all he caught to the hen starved; an owl pair nested deep in the wood sat on boughs with no grass in sight; three pairs of each took the rabbits down to 15 by the end of a winter; and on the fixture the birds took all six squirrels. The tests of the hen fed on the nest, the vole supply and the squirrel beside a trunk each fail with that repair taken out; the cock that feeds himself first, the boughs with no grass in sight and the number of pairs are judged by the two-year island run alone. The new tests fail with each of 14 planted defects; a fifteenth, a stoop on prey standing on ground people keep, cannot happen while the prey keeps off that ground. Setting the clock also stopped moving the time an animal keeps a berth from people, now fixed and tested.

The hawk and owl were looked at in captures of the running game: a hawk perched, front and side, a hen on her nest, a hawk gliding seen from the side, below and behind, a hawk stooping seen from the side and from above, a hawk eating, an owl perched and flying by day, and an owl hunting at night from a bough and low over the trees. At night an owl with its head turned away shows only a dark head over its pale breast. `src/render/entities/models.ts` is at its size limit; the bear's model goes in a file of its own.

M4, two simulated years of the real island on two seeds (56 days each, 2026-12-17), one pair of bears: four of four at the end of the second winter on both, the she-bear having had two cubs in the first winter on each. No bear starved, no litter was lost, no den lay on people's ground, and every bear spent the whole of each winter asleep in its den. On seed 0 the bears ate grass, some mast and fish in the spring, berries and fish in the summer, and 95 meals of berries, 78 of mast and 45 of fish in the last week of the autumn, going into the winter at 0.96 fat; the she-bear, suckling yearlings, came out of the second winter at 0.10. Squirrels 39 and 46 of 60 at the end and foxes 7 to 9 of 9, as before, and 6 songbirds starved over the two years against 5 to 8 in M2. No fox starved in these runs; in an earlier run with the walker repair but before the dens on level ground, one fox starved on one of three seeds, where none had before the repair.

What the probes and captures showed wrong on the way, each repaired: bears laid on fat from grass; mast was worth too little for a bear to fatten on before the winter; on one seed a cub starved in its second autumn, stuck following its mother at the end of a spur of high ground, because a follower given its goal again at every thought never counted the legs that brought it no nearer (a test of a blind alley fails without the repair); yearlings were weaned before their second winter and wintered alone, and now winter in their mother's den (weaned at 36 days); a she-bear out of her den when her cubs were due had them in the open, and now has them only in the den and loses them a day after they were due (tested); a fox took a squirrel off the trunk of its tree (a test fails without the repair); newborn cubs lay inside their mother, and now lie against her flank and face her way (a test fails without the repair); a den dug in a notch a block deep left a sleeping bear half in the ground, and dens now need a level patch three by three (a test fails without the repair); the coat read black in the shade of a wood and is now a mid brown; and every carcass of a beast wider than a fox lay half in the ground (a test fails without the repair: a dead sheep's lowest point was 0.16 m under it, which the commit message gives as 0.11 m by mistake). The dens on level ground moved the bears, and on one seed of the test map the squirrels then died out, as on another seed before the change: a squirrel frightened far from its own tree ran to it across the open and was taken on the way. It now goes up the nearest trunk (a test fails without the repair), and over 24 seeds of the test map no squirrels die out and none fall below three. Each test said to fail without its repair was seen to, with the repair taken out. The bear commit's message counts 11 bear tests; there are 10.

The bear was looked at in captures of the running game, at full resolution: beside a villager, a boar, a deer, a wolf and a cow for size; eating, asleep, lying roused, fishing and dead; walking in the sun; a she-bear with two cubs on snowy high ground in the spring; fishing at the edge of a lake with the cubs on the bank; and asleep in her den on level forest floor, lifting her head when the camera came within 1.4 m, with the cubs, about 24 cm long, beside her.

Limits: one pair on an island this size is denser than bears live, chosen so that a player can meet one; with a cap of 4 the population is full after the first litter, so it is the cap and not food that holds them. Newborn cubs are small and hard to see among the ferns, and a den under pines in winter is dark. The walker repair changes how every walking animal gets round obstacles, and the small differences in fox, rabbit and songbird deaths from before are within what one seed differs from another.

## Outcome

First completed at `158d477` (2026-12-17) without M5, as recorded below; reopened the same day for M5, and this section will be brought up to date when it lands.

Complete at `158d477` (2026-12-17). The island has sixteen wild kinds in every country it has: as before deer, rabbits, boar, foxes, a wolf pack, songbirds, crows, gulls, ducks and fish, and now squirrels and a pair of bears in the woods, ibex on the high ground, herons at the fresh waters, and hawks by day and owls by night over the meadows. Each new kind lives on food that is simulated, and walkers find routes round crags and banks.

Checks on `158d477`: `npm run verify` (typecheck, lint, the unit and soak tests, the docs check, and the 12 browser tests on the GPU), and the island test for two years (`ECO_SOAK_YEARS=2`, 104 s). Over those two years deer went from 25 to 46, rabbits 80 to 72, boar 14 to 12, foxes 6 to 9, wolves 4 to 5, songbirds 48 to 58, crows 16 to 28, gulls 24 to 34, ducks 23 to 37, fish 750 to 735, squirrels 30 to 39, ibex 8 to 16, herons 6 to 12, hawks 4 to 5, owls 4 to 5 and bears 2 to 4. Nothing came in from beyond the map and no wolf starved. By criterion:

1. The island test, `src/life.wild.test.ts`, seen to fail with M1's defect put back ([gate proofs](../../learning/gate-proofs.md), [defect register](../../learning/defect-register.md#the-wild-life-did-not-hold-together-2026-12-16)).
2. `round a wall it cannot see past, it waits for a route and follows it through the gap` and `a route keeps off the ground wild animals avoid` in `src/sim/eco/travel.test.ts`.
3. `the meadow flowers again every year, each kind in its own drifts` in `src/sim/eco/flora.test.ts`, which holds the second midsummer to between 0.75 and 1.3 of the first.
4. The island test, in which each new kind is present after two years and has bred (squirrels 72 born, ibex 10, herons 6, hawks 4, owls 3, bears 2); each kind's own tests (`squirrels.test.ts`, `ibex.test.ts`, `herons.test.ts`, `raptors.test.ts`, `bears.test.ts`), which hold it to what the spec says it eats; and the label, inspector and panel checks in `api.test.ts`.
5. Captures of the running game: M2's kinds (squirrels on the ground, climbing and on the trunk; ibex alone and in a herd on the high ground; herons on the bank, far off and flying; and each posed in a row beside other beasts), and M3's and M4's as recorded above.
6. `npm run verify` on `158d477`.

Review coverage: none independent. On 2026-12-17 both lanes of the review runner failed to run on this machine: Codex refused the pinned model for this account, and the Claude CLI's login failed (recorded in [the water search's round 5](../0_genesis/reviews/5_implementation.md)). Nothing in this unit is in a high-risk area. Instead, each repair was held to a test seen to fail without it, and the whole to the island test.

Limits: numbers are set so that a player meets the animals, not as they would be. Two pairs each of hawks and owls and a pair of bears on a map 768 m square, sea included, is far denser than they live, and ibex, herons, hawks, owls and bears sit at or near their caps, so it is the caps and not food or hunters that hold them. Voles are a supply that is not simulated animal by animal. One wolf was born in two years, and the pack holds at five, its cap. A few songbirds starve each winter (6 in two years), and hawks and owls lose the odd bird (2 and 1). The default test run looks at a spring only; the two-year look is run by hand. M5, geese in winter and seals on the beaches, was not taken.
