import { expect, test } from '@playwright/test';
import { FULL, boot, endCleanly } from './harness';

// The picture holds steady. With the camera still, what changes from one frame
// to the next should be what is moving: grass in the wind, smoke, people. It
// should not be the light.

endCleanly();

test('the picture does not twitch each time the clock moves the sun', async ({ page }) => {
  await boot(page, FULL);
  await page.waitForFunction(() => window.__tidewick!.game!.pool.pending === 0, undefined, { timeout: 120_000 });
  // The village from the air on a clear mid-morning: stepped roofs and furrowed fields, far enough off
  // to lie in the coarse shadow cascades, where a shadow edge is a texel or two wide.
  await page.evaluate(() => {
    const t = window.__tidewick!;
    const p = t.game!.plan!.center;
    t.setWeather('clear');
    t.setTimeScale(1);
    t.setHour(10);
    t.look(p.x - 60, p.y + 45, p.z - 60, 45, -28);
    t.step(1.5);
  });
  await page.waitForFunction(() => window.__tidewick!.game!.pool.pending === 0, undefined, { timeout: 60_000 });
  const seen = await page.evaluate(() => {
    const g = window.__tidewick!.game!;
    const gl = g.renderer.gl;
    g.advance(0.5);
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const n = w * h;
    const px = new Uint8Array(n * 4);
    let last: Float32Array | null = null;
    const change: number[] = [];
    const sun: number[] = [];
    for (let frame = 0; frame < 44; frame++) {
      g.advance(1 / 60);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const lum = new Float32Array(n);
      for (let j = 0; j < n; j++) lum[j] = 0.2126 * px[4 * j]! + 0.7152 * px[4 * j + 1]! + 0.0722 * px[4 * j + 2]!;
      if (last) {
        let sum = 0;
        for (let j = 0; j < n; j++) sum += Math.abs(lum[j]! - last[j]!);
        change.push(sum / n);
      }
      last = lum;
      sun.push(g.env.keyDir.x);
    }
    return { change, sun };
  });

  // The clock steps every sixth frame. The shadows used to be redrawn for a new light at each step, on
  // a grid that had jumped, and the far ones again a frame or two later: those frames changed by 30%
  // more than the frames between. The first few frames are left out; the view has only just been set.
  const settled = seen.change.slice(4);
  const sorted = [...settled].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1]!;
  const worst = sorted[sorted.length - 1]!;
  console.log(`frame-to-frame change with the sun moving: median ${median.toFixed(3)}, worst ${worst.toFixed(3)} of 255`);
  expect(median).toBeGreaterThan(0);
  expect(worst / median).toBeLessThan(1.18);

  // And the sun did move, on every frame: a frozen sun would pass the check above and show nothing.
  for (let i = 1; i < seen.sun.length; i++) expect(seen.sun[i], `the sun at frame ${i}`).not.toBe(seen.sun[i - 1]);
});
