import { expect, test } from '@playwright/test';
import { boot, endCleanly } from './harness';

// Open water is not one even surface. The wind lies on it in patches, so from any height it is a
// patchwork of ruffled water and smooth, and a sea drawn as one wave pattern from shore to horizon
// reads as a tiled floor.

endCleanly();

test('the open sea is a patchwork, not one even surface', async ({ page }) => {
  await boot(page);
  const seen = await page.evaluate(() => {
    const t = window.__tidewick!;
    const g = t.game!;
    // Out over the sea from above the island's edge, under a full overcast: no sun on the water and no
    // cloud shadows, so whatever differs from place to place is the water's own doing.
    t.setWeather('overcast');
    t.setTimeScale(40);
    t.step(5);
    t.setTimeScale(1);
    t.setHour(12);
    t.look(g.world.sx - 4, g.world.seaLevel + 40, g.world.sz / 2, 90, -20);
    t.step(1);
    g.advance(1 / 60);
    const gl = g.renderer.gl;
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // Squares of the sea between the middle of the frame and the horizon, where it is seen at a low
    // angle and shows its surface more than its depths, each square far wider than a wave. A square is
    // compared with the two beside it at the same distance: the lens darkens the corners of the frame
    // and the sea pales toward the horizon, but both do so evenly, and a square that stands apart from
    // the mean of its neighbours is a difference in the water. Rows are counted from the bottom.
    const size = 32;
    const cols = Math.floor(w / size);
    const first = Math.ceil((h * 0.46) / size);
    const last = Math.floor((h * 0.7) / size);
    let apart = 0;
    let total = 0;
    let squares = 0;
    let blue = 0;
    let count = 0;
    for (let by = first; by < last; by++) {
      const means: number[] = [];
      for (let bx = 0; bx < cols; bx++) {
        let sum = 0;
        for (let y = by * size; y < (by + 1) * size; y++) {
          for (let x = bx * size; x < (bx + 1) * size; x++) {
            const i = 4 * (y * w + x);
            sum += 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
            if (px[i + 2]! > px[i]!) blue++;
            count++;
          }
        }
        means.push(sum / (size * size));
      }
      for (let bx = 1; bx + 1 < cols; bx++) {
        apart += Math.abs(means[bx]! - (means[bx - 1]! + means[bx + 1]!) / 2);
        total += means[bx]!;
        squares++;
      }
    }
    return { patchy: apart / total, squares, blue: blue / count, wind: g.weather.windSpeed };
  });
  console.log(`the sea from above: a square stands ${(seen.patchy * 100).toFixed(2)}% apart from its neighbours (${seen.squares} squares, wind ${seen.wind.toFixed(1)} m/s)`);
  // It was the sea that was measured.
  expect(seen.squares).toBeGreaterThan(100);
  expect(seen.blue).toBeGreaterThan(0.95);
  // One wave pattern laid evenly over the whole sea came to 0.51% here; with the wind lying on it in
  // patches it comes to 2.1%.
  expect(seen.patchy).toBeGreaterThan(0.012);
});
