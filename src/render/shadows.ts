// Cascaded shadow maps for the key light. Four slices of the view frustum each
// get an orthographic depth map fitted to a bounding sphere of the slice (so
// the map's scale never changes as the camera turns) and snapped to its own
// texel grid (so shadows do not shimmer as the camera moves), a grid measured
// from a point near the cascade (so they do not jump as the sun moves). The spheres are
// sized for the widest field of view the camera uses, not the one it has at
// the moment (so the scale does not change either while the view widens for a
// sprint). Far cascades are refreshed less often than near ones.

import { type GL, type Target, createTarget, createTexture } from './gl';
import { type Mat4, frustumPlanes, lookDir, mat4, multiply, ortho } from './mat4';

export const CASCADES = 4;

export interface CameraFrame {
  x: number;
  y: number;
  z: number;
  /** Unit forward, right and up vectors of the camera. */
  fx: number; fy: number; fz: number;
  rx: number; ry: number; rz: number;
  ux: number; uy: number; uz: number;
  tanHalfFovY: number;
  aspect: number;
}

export class ShadowCascades {
  readonly res: number;
  readonly texture: WebGLTexture;
  readonly targets: Target[] = [];
  /** World to clip matrix of each cascade, as last rendered. */
  readonly matrices = new Float32Array(CASCADES * 16);
  readonly planes: Float32Array[] = [];
  /** Far view distance of each cascade. */
  readonly splits = new Float32Array(CASCADES);
  readonly texel = new Float32Array(CASCADES);
  private readonly view: Mat4 = mat4();
  private readonly proj: Mat4 = mat4();
  private readonly vp: Mat4 = mat4();
  private frame = 0;
  /** Tangent of half the vertical field of view the cascades are sized for. */
  private fitTan: number;
  /** For each cascade, the world point its texel grid is measured from. Not a number until the cascade is first fitted. */
  private readonly anchors = new Float64Array(CASCADES * 3).fill(NaN);

  /** `widestFov` is the widest vertical field of view the camera is expected to use, in radians. */
  constructor(gl: GL, res: number, far: number, widestFov: number) {
    this.res = res;
    this.fitTan = Math.tan(widestFov / 2);
    this.texture = createTexture(gl, {
      target: gl.TEXTURE_2D_ARRAY, width: res, height: res, depth: CASCADES,
      internalFormat: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT,
      min: gl.LINEAR, mag: gl.LINEAR, compare: true,
    });
    for (let i = 0; i < CASCADES; i++) {
      this.targets.push(createTarget(gl, res, res, [], this.texture, i));
      this.planes.push(new Float32Array(24));
    }
    this.setFar(far);
  }

  /** Split the shadowed range: mostly logarithmic, so the near cascades stay sharp. */
  setFar(far: number): void {
    const near = 0.5;
    for (let i = 0; i < CASCADES; i++) {
      const t = (i + 1) / CASCADES;
      const log = near * Math.pow(far / near, t);
      const lin = near + (far - near) * t;
      this.splits[i] = lin * 0.18 + log * 0.82;
    }
  }

  /**
   * Refit the cascades due this frame to the camera and light. Returns a bit
   * mask of the cascades whose depth must be re-rendered.
   */
  update(cam: CameraFrame, lx: number, ly: number, lz: number, force = false): number {
    let mask = 0;
    this.frame++;
    // The slices are those of the widest view the camera uses, which contain the slices of any
    // narrower one. Fitted to the view of the moment, every radius, and with it the size of a texel,
    // would change frame by frame while the field of view eases out for a sprint and back: the maps
    // would be drawn on a new grid each time and every shadow edge would crawl. A camera wider than
    // was promised is fitted all the same, and is the widest from then on.
    if (cam.tanHalfFovY > this.fitTan) this.fitTan = cam.tanHalfFovY;
    const tanY = this.fitTan;
    const tanX = tanY * cam.aspect;
    const k = 1 + tanX * tanX + tanY * tanY;
    for (let i = 0; i < CASCADES; i++) {
      const every = i < 2 ? 1 : i === 2 ? 2 : 4;
      if (!force && this.frame % every !== (i === 3 ? 1 : 0) % every) continue;
      mask |= 1 << i;
      const n = i === 0 ? 0.05 : (this.splits[i - 1] as number) * 0.9;
      const f = this.splits[i] as number;

      // Bounding sphere of the slice: centred on the view axis.
      // Centre distance that equalises the distance to the near and far corners, clamped inside the slice.
      const cd = Math.min(f, ((n + f) * k) / 2);
      const rFar = Math.hypot(f * tanX, f * tanY, f - cd);
      const rNear = Math.hypot(n * tanX, n * tanY, cd - n);
      const radius = Math.ceil(Math.max(rFar, rNear) * 8) / 8;
      let cx = cam.x + cam.fx * cd;
      let cy = cam.y + cam.fy * cd;
      let cz = cam.z + cam.fz * cd;

      // Light basis.
      const upY = Math.abs(ly) > 0.99 ? 0 : 1;
      const upZ = Math.abs(ly) > 0.99 ? 1 : 0;
      let rx = -ly * upZ + lz * upY;   // right = (-L) x up, written out
      let ry = -lz * 0 + lx * upZ;
      let rz = -lx * upY + ly * 0;
      const rl = Math.hypot(rx, ry, rz) || 1;
      rx /= rl; ry /= rl; rz /= rl;
      // up' = right x (-L)
      const ux = ry * -lz - rz * -ly;
      const uy = rz * -lx - rx * -lz;
      const uz = rx * -ly - ry * -lx;

      // Snap the centre to the cascade's texel grid in the light's plane. The grid is measured from a
      // point near the cascade, not from the world's origin. Measured from the origin, a turn of the
      // light far too small to see swung the grid, hundreds of metres out, through a large part of a
      // texel: each time the sun moved every map was drawn on a new grid and every shadow edge jumped.
      // Measured from close by, the same turn moves the grid a few hundredths of a texel. The point is
      // kept until the cascade has moved a radius away from it, because moving it shifts the grid too.
      const texel = (radius * 2) / this.res;
      const a = i * 3;
      let ax = this.anchors[a] as number;
      let ay = this.anchors[a + 1] as number;
      let az = this.anchors[a + 2] as number;
      if (!(Math.hypot(cx - ax, cy - ay, cz - az) <= radius)) {
        ax = this.anchors[a] = cx;
        ay = this.anchors[a + 1] = cy;
        az = this.anchors[a + 2] = cz;
      }
      const sx = rx * (cx - ax) + ry * (cy - ay) + rz * (cz - az);
      const sy = ux * (cx - ax) + uy * (cy - ay) + uz * (cz - az);
      const dx = Math.round(sx / texel) * texel - sx;
      const dy = Math.round(sy / texel) * texel - sy;
      cx += rx * dx + ux * dy;
      cy += ry * dx + uy * dy;
      cz += rz * dx + uz * dy;

      // Pull the light's eye well back so tall casters outside the slice still land in the map.
      const back = 260;
      lookDir(this.view, cx + lx * back, cy + ly * back, cz + lz * back, -lx, -ly, -lz, 0, upY, upZ);
      ortho(this.proj, -radius, radius, -radius, radius, 1, back + radius + 60);
      multiply(this.vp, this.proj, this.view);
      this.matrices.set(this.vp, i * 16);
      frustumPlanes(this.vp, this.planes[i]);
      this.texel[i] = texel;
    }
    return mask;
  }
}
