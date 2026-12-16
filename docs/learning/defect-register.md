# Defect register

Defects reported by the owner, each with the symptom as they saw it, what the investigation found, and the check that covers the defect's class from now on. Unlike a lesson, an entry stays after it becomes a gate: this is the standing list of what the gates could not see, which is where the next defect comes from.

The mutation that made each gate go red is in [gate-proofs.md](gate-proofs.md).

## Lights flickered as the sun moved (2026-12-16)

**Reported symptom:** "There seems to be flickering lights. Is it related to shadow update when the sun moves?"

**Investigation and cause:** It was. Forty-eight consecutive frames were read back from a fixed camera, with the sun moving and with it stopped. With it moving, the picture changed in a burst every sixth frame, about 30% more than in the frames between, and the change sat on stepped roofs and furrowed fields. Three things added up. The clock moves ten times a second and the key light was taken from it, so the light stood still for six frames and then jumped. Each jump redrew every shadow map, and each map's texel grid was measured from the world's origin: hundreds of metres from it, a turn of a fortieth of a degree swung the grid through a random part of a texel, so every shadow edge landed somewhere new. And the far maps, whose texels are a third of a metre, were filtered over barely more than one texel, so fine detail came out differently on every grid. Separately, and with the sun stopped: the shadow filter, the light shafts and the water's reflections each changed their dither pattern every frame with nothing to average the frames, which is noise at sixty times a second.

**Correction and check:** The sky and the shadows are drawn for the moment of the frame, between two steps of the clock (`sunDirection(clock, ahead)`); each cascade's grid is measured from a point near it; the far cascades are filtered over two and a half texels; and no pass without a history changes its dither with the frame counter. Checks: `moves its grid by a small part of a texel when the light turns a little` (`src/render/shadows.test.ts`), `turns the key light a little every frame` (`src/render/environment.test.ts`), `src/render/shaders/dither.test.ts`, and in the browser on the GPU `the picture does not twitch each time the clock moves the sun` (`tests/browser/steady.spec.ts`). What no gate had seen: every test of the picture looked at one frame, and nothing compared a frame with the next.
