import { describe, expect, it } from 'vitest';
import { createFlatWorld } from '../world/world';
import type { Input } from './input';
import { Player } from './player';

/** An input with these keys held down and the mouse still. */
function holding(...codes: string[]): Input {
  const held = new Set(codes);
  return { consumeLook: () => ({ x: 0, y: 0 }), hit: () => false, down: (code: string) => held.has(code) } as unknown as Input;
}

/** Where two seconds of flight from high over a flat world take the player, looking this way with these keys held. */
function fly(yawDeg: number, pitchDeg: number, ...codes: string[]): { dx: number; dy: number; dz: number; far: number } {
  const world = createFlatWorld();
  const p = new Player(32.5, 50, 32.5);
  p.flying = true;
  p.yaw = (yawDeg * Math.PI) / 180;
  p.pitch = (pitchDeg * Math.PI) / 180;
  const input = holding(...codes);
  for (let frame = 0; frame < 120; frame++) p.update(1 / 60, input, world);
  const dx = p.x - 32.5;
  const dy = p.y - 50;
  const dz = p.z - 32.5;
  return { dx, dy, dz, far: Math.hypot(dx, dy, dz) };
}

describe('flying', () => {
  it('goes forward where the eyes point, up and down as well as along', () => {
    // Level: straight ahead, and no higher or lower.
    const level = fly(0, 0, 'KeyW');
    expect(level.dz).toBeGreaterThan(20);
    expect(Math.abs(level.dy)).toBeLessThan(1e-6);
    expect(Math.abs(level.dx)).toBeLessThan(1e-6);

    // Looking 30 degrees down: forward loses height at that slope. It used to stay level whatever the pitch.
    const down = fly(0, -30, 'KeyW');
    expect(down.dy).toBeLessThan(-8);
    expect(down.dy / down.dz).toBeCloseTo(-Math.tan(Math.PI / 6), 3);
    // And 50 degrees up, facing east: the same, the other way and on the other axis.
    const up = fly(90, 50, 'KeyW');
    expect(up.dy / up.dx).toBeCloseTo(Math.tan((50 * Math.PI) / 180), 3);
    expect(Math.abs(up.dz)).toBeLessThan(1e-6);
    // Back is the opposite of forward.
    const back = fly(0, -30, 'KeyS');
    expect(back.dy).toBeCloseTo(-down.dy, 6);
    expect(back.dz).toBeCloseTo(-down.dz, 6);
    // The same speed whichever way it points.
    expect(down.far).toBeCloseTo(level.far, 6);
    expect(up.far).toBeCloseTo(level.far, 6);
  });

  it('keeps the side keys level, and Space and C straight up and down', () => {
    const side = fly(0, -60, 'KeyD');
    expect(Math.abs(side.dy)).toBeLessThan(1e-6);
    expect(Math.abs(side.dx)).toBeGreaterThan(20);
    const rise = fly(0, -60, 'Space');
    expect(rise.dy).toBeGreaterThan(20);
    expect(Math.hypot(rise.dx, rise.dz)).toBeLessThan(1e-6);
    const sink = fly(0, 40, 'KeyC');
    expect(sink.dy).toBeLessThan(-10);
    // Rising while flying forward and down at 45 degrees cancels the fall: level flight, and no faster than any other.
    const both = fly(0, -45, 'KeyW', 'Space');
    expect(both.far).toBeLessThanOrEqual(fly(0, 0, 'KeyW').far + 1e-6);
    expect(both.dy).toBeGreaterThan(0);
  });
});
