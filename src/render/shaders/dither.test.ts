import { describe, expect, it } from 'vitest';
import { CHUNK_GBUFFER_FS, CHUNK_SHADOW_FS, CHUNK_VS } from './chunk';
import { CLOUDS_FS } from './clouds';
import { ENTITY_FS, ENTITY_SHADOW_FS, ENTITY_VS } from './entity';
import { LIGHTING_FS, SHADOWS } from './lighting';
import { COMPOSITE_FS, FXAA_FS, SSAO_BLUR_FS, SSAO_FS } from './post';
import { PRECIP_FS } from './precip';
import { VOLUME_ADD_FS, VOLUME_FS } from './volumetric';
import { WATER_FS } from './water';

// `uMisc.y` is the frame counter. A dither pattern that moves with it is only
// invisible if something averages the frames together; drawn straight to the
// screen it is noise that changes sixty times a second, and the owner saw it as
// flickering light. Only the clouds keep a history to average over, and the
// last dither of the finished picture is half a level of an eight-bit channel.
describe('dither', () => {
  const moves = (source: string): boolean => /uMisc\.y/.test(source);

  it('stands still from frame to frame in every pass that has no history to average it', () => {
    const still: Record<string, string> = {
      SHADOWS, LIGHTING_FS, VOLUME_FS, VOLUME_ADD_FS, WATER_FS, SSAO_FS, SSAO_BLUR_FS, FXAA_FS, PRECIP_FS,
      CHUNK_VS, CHUNK_SHADOW_FS, CHUNK_GBUFFER_FS, ENTITY_VS, ENTITY_SHADOW_FS, ENTITY_FS,
    };
    for (const [name, source] of Object.entries(still)) expect(moves(source), `${name} changes with the frame counter`).toBe(false);
  });

  it('moves only where the frames are averaged, or where it is too small to see', () => {
    // The clouds march with a start that moves each frame and blend the result into their history.
    expect(moves(CLOUDS_FS)).toBe(true);
    expect(CLOUDS_FS).toContain('uHistory');
    // The finished picture is dithered by half a level before it is cut to eight bits.
    expect(moves(COMPOSITE_FS)).toBe(true);
    expect(COMPOSITE_FS).toMatch(/uMisc\.y\) - 0\.5\) \/ 255\.0/);
  });
});
