import { describe, expect, it } from 'vitest';
import { Clock, SIM_DT } from '../sim/clock';
import type { WeatherView } from '../sim/weather';
import { Environment } from './environment';

const FAIR: WeatherView = {
  regime: 'fair', cloudCover: 0.3, precipitation: 0, snowing: false, windX: 2, windZ: 1, windSpeed: 2.2, fog: 0.03,
  temperature: 10, wetness: 0, snowCover: 0, storminess: 0, isRaining: false,
};

describe('the environment', () => {
  it('integrates the sky when the clock moves the sun and moon, not once a frame', () => {
    // Both integrals used to run on every frame: some two thousand samples and three thousand short-lived
    // tuples, although the clock, and so the sun, moves only ten times a second and not at all in a pause.
    const clock = new Clock(15);
    const env = new Environment();
    env.update(clock, FAIR, 1, 0, 1 / 60);
    expect(env.skyIntegrations).toBe(2);
    for (let frame = 0; frame < 30; frame++) env.update(clock, FAIR, 1, 0, 1 / 60);
    expect(env.skyIntegrations).toBe(2);
    // One step of the simulation: the sun and the moon have each moved, and each is done once more.
    clock.advance(SIM_DT);
    for (let frame = 0; frame < 6; frame++) env.update(clock, FAIR, 1, 0, 1 / 60);
    expect(env.skyIntegrations).toBe(4);
  });

  it('lights the scene the same whether it had to integrate or not', () => {
    const clock = new Clock(17.5);
    const fresh = new Environment();
    fresh.update(clock, FAIR, 1, 0, 0);
    const kept = new Environment();
    for (let frame = 0; frame < 4; frame++) kept.update(clock, FAIR, 1, 0, 0);
    expect(kept.keyColor).toEqual(fresh.keyColor);
    expect(kept.ambientSky).toEqual(fresh.ambientSky);
    expect(kept.ambientGround).toEqual(fresh.ambientGround);
    expect(kept.exposure).toBe(fresh.exposure);
    // And it is light: a late-afternoon sun and a sky above it.
    expect(fresh.keyColor[0]).toBeGreaterThan(1);
    expect(fresh.ambientSky[2]).toBeGreaterThan(0.1);
  });

  it('turns the key light a little every frame, between two steps of the clock, and integrates no more for it', () => {
    // The clock steps ten times a second. Lit from where the sun stood at the last step, every shadow
    // map was redrawn for a new light at each step and stood still between: shadows twitched at that rate.
    const clock = new Clock(10);
    const env = new Environment();
    env.update(clock, FAIR, 1, 0, 1 / 60, 0);
    const at = (ahead: number): [number, number, number] => {
      env.update(clock, FAIR, 1, 0, 1 / 60, ahead);
      return [env.keyDir.x, env.keyDir.y, env.keyDir.z];
    };
    const turn = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
    const start = at(0);
    const frames = [1, 2, 3, 4, 5].map((n) => at((n * SIM_DT) / 6));
    const sixth = turn(start, frames[0]!);
    expect(sixth).toBeGreaterThan(0);
    // Even turns, frame after frame, each a sixth of what one step of the clock turns it.
    for (let n = 1; n < frames.length; n++) expect(turn(frames[n - 1]!, frames[n]!) / sixth).toBeCloseTo(1, 3);
    expect(env.skyIntegrations).toBe(2);
    // The step itself, when it comes, carries straight on from where the frames had got to.
    clock.advance(SIM_DT);
    const stepped = at(0);
    expect(turn(frames[4]!, stepped) / sixth).toBeCloseTo(1, 3);
    expect(env.skyIntegrations).toBe(4);
    // The sun drawn in the sky is the same one.
    expect([env.sunDir.x, env.sunDir.y, env.sunDir.z]).toEqual(stepped);
  });

  it('follows the sun through a day without holding on to a stale sky', () => {
    const clock = new Clock(4);
    const env = new Environment();
    const blue: number[] = [];
    for (let hour = 4; hour <= 12; hour += 2) {
      clock.time = hour * 60;
      env.update(clock, FAIR, 1, 0, 0);
      blue.push(env.ambientSky[2]);
    }
    for (let i = 1; i < blue.length; i++) expect(blue[i]!, `sky at ${4 + i * 2} h`).toBeGreaterThan(blue[i - 1]!);
  });
});
