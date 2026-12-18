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

// A creature in the water is not a shore. Foam is drawn where the bed comes up close under the surface, and
// the bed is read from the depth of whatever lies behind the water; a seal lying at the surface, its back a
// hand's breadth down, wore a white plate of foam the shape of its back.
test('a seal lying in the open sea wears no foam', async ({ page }) => {
  await boot(page);
  const seen = await page.evaluate(async () => {
    const t = window.__tidewick!;
    const g = t.game!;
    const w = g.world;
    const sea = t.block('water_source');
    const top = w.seaLevel - 1;
    // Open water off the island's east edge, deep all round, so that no bed and no surf comes near the surface.
    const deep = (x: number, z: number): boolean => {
      for (let y = top - 5; y <= top; y++) if (w.get(x, y, z) !== sea) return false;
      return true;
    };
    let sx = -1;
    const z = Math.floor(w.sz / 2);
    for (let x = w.sx - 8; x > w.sx - 60 && sx < 0; x--) {
      if (deep(x, z) && deep(x - 4, z) && deep(x + 4, z) && deep(x, z - 4) && deep(x, z + 4)) sx = x;
    }
    if (sx < 0) return null;
    const x = sx + 0.5;
    const cz = z + 0.5;
    g.lineUp.length = 0;
    g.lineUp.push({ id: 7_000_001, kind: 'seal', look: 3, role: 0, x, y: top + 0.82, z: cz, yaw: 0, anim: 'swim', animTime: 0, scale: 1, held: -1, bubble: '' });
    // Under a full overcast there is no sun on the water, so what is bright is foam or the sky in it.
    t.setWeather('overcast');
    t.setTimeScale(40);
    t.step(5);
    t.setTimeScale(1);
    t.setHour(12);
    // From four and a half metres off and two up, looking down at the seal broadside.
    const back = 4.5;
    const up = 2.2;
    t.look(x - back, top + 1 + up, cz, 90, (-Math.atan2(up, back) * 180) / Math.PI);
    // The sections around the new view are meshed by workers, whose answers arrive only between tasks.
    for (let i = 0; i < 100; i++) {
      t.step(0.05);
      await new Promise((done) => setTimeout(done, 30));
      if (i > 3 && g.pool.pending === 0) break;
    }
    t.step(1);
    g.advance(1 / 60);
    const gl = g.renderer.gl;
    const fw = gl.drawingBufferWidth;
    const fh = gl.drawingBufferHeight;
    const px = new Uint8Array(fw * fh * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, fw, fh, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // The seal fills the middle of the frame. The sea there is a strong blue and the seal a grey of about
    // the same brightness, so it is told by its colour; foam is white, far brighter than either.
    let grey = 0;
    let white = 0;
    let n = 0;
    let lightest = 0;
    for (let y = Math.floor(fh * 0.38); y < Math.floor(fh * 0.62); y++) {
      for (let xx = Math.floor(fw * 0.4); xx < Math.floor(fw * 0.6); xx++) {
        const i = 4 * (y * fw + xx);
        const r = px[i]!;
        const gr = px[i + 1]!;
        const b = px[i + 2]!;
        n++;
        if (r > 20 && b - r < 40) grey++;
        const low = Math.min(r, gr, b);
        if (low > 110) white++;
        lightest = Math.max(lightest, low);
      }
    }
    g.lineUp.length = 0;
    return { grey: grey / n, white: white / n, lightest };
  });
  expect(seen, 'open water deep enough to float a seal in').not.toBeNull();
  console.log(`a seal in the sea: ${(seen!.grey * 100).toFixed(1)}% of the middle of the frame is seal, ${(seen!.white * 100).toFixed(2)}% white (lightest channel at most ${seen!.lightest})`);
  // The seal is there to be seen.
  expect(seen!.grey).toBeGreaterThan(0.04);
  expect(seen!.white).toBeLessThan(0.005);
});
