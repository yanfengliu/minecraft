import { describe, expect, it } from 'vitest';
import { Clock, SIM_DT } from './clock';
import { moonDirection, sunDirection } from './sky';

describe('the sky', () => {
  it('answers for a moment between two steps of the clock as it would for a clock stopped there', () => {
    for (const hour of [0.3, 6.5, 10, 12, 17.75, 23.9]) {
      const clock = new Clock(hour, 9);
      for (const ahead of [0, SIM_DT / 6, SIM_DT / 2, SIM_DT]) {
        const there = new Clock(hour, 9);
        there.advance(ahead);
        const sun = sunDirection(clock, ahead);
        const want = sunDirection(there);
        expect(Math.hypot(sun.x - want.x, sun.y - want.y, sun.z - want.z), `sun at ${hour} h, ${ahead} s on`).toBeLessThan(1e-9);
        const moon = moonDirection(clock, ahead);
        const wantMoon = moonDirection(there);
        expect(Math.hypot(moon.x - wantMoon.x, moon.y - wantMoon.y, moon.z - wantMoon.z), `moon at ${hour} h, ${ahead} s on`).toBeLessThan(1e-9);
      }
    }
  });

  it('is asked about the clock itself when nothing is said of the time since its last step', () => {
    const clock = new Clock(15.2, 3);
    expect(sunDirection(clock)).toEqual(sunDirection(clock, 0));
    expect(moonDirection(clock)).toEqual(moonDirection(clock, 0));
  });
});
