// The shelf field: how deep the sea is at each place, smoothed over the stepped bed. The bed of a
// block world goes down in one-metre treads, and anything that follows the true depth (a line of surf,
// most of all) steps with it. This pass averages the bed over a few metres each way, so the water
// shader can read a depth that shelves evenly from the beach out to deep water.

/** Depth in metres at which the shelf field stops counting: the sea reads as this deep and no deeper. */
export const SHELF_DEPTH = 8;

/** Blocks of world per texel of the shelf field, each way. */
export const SHELF_CELL = 2;

export const SHELF_FS = /* glsl */ `
uniform sampler2D uHeightTex;   // per column, the top of the highest block that is not water (0..255)
uniform vec2 uSize;             // the world in blocks along x and z
uniform float uSea;             // height of the sea's surface
in vec2 vUV;
out vec4 oColor;

void main() {
  // The centre of a texel lies on a corner between four columns: the eight columns each way from it
  // are weighted by a tent, which leaves no edge in the result for the eye to find.
  vec2 corner = floor(vUV * uSize + 0.5);
  float sum = 0.0;
  for (int j = -4; j < 4; j++) {
    for (int i = -4; i < 4; i++) {
      vec2 o = vec2(float(i), float(j)) + 0.5;
      float bed = texture(uHeightTex, (corner + o) / uSize).r * 255.0;
      sum += (4.0 - abs(o.x)) * (4.0 - abs(o.y)) * clamp(uSea - bed, 0.0, float(SHELF_DEPTH));
    }
  }
  oColor = vec4(sum / (256.0 * float(SHELF_DEPTH)));
}
`;
