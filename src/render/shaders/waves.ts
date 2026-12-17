// The shape of open water: where the wind lies on it, the slope its waves give the surface, and where
// they break. Needs FRAME_BLOCK and COMMON ahead of it.
//
// Nothing here repeats at a scale the eye can find. One wave train laid evenly over a whole sea reads
// as a tiled floor from any height, so each thing that makes a wave what it is varies from place to
// place: how hard the wind is blowing on it, which way its crest bends, how high this one stands in
// its set, whether it breaks.

export const WAVES = /* glsl */ `
// The waves keep to fixed headings: the wind sets how high they are, not which way they run. Headed by
// the wind of the moment, the whole pattern swung about the world's origin whenever the wind veered.
const vec2 WAVE_HEADING = vec2(0.8, 0.6);
// The longest of the wind's own waves, the one that breaks: its length in metres and its heading off WAVE_HEADING.
const float SEA_LENGTH = 7.3;
const float SEA_ANGLE = 0.9;

vec2 waveHeading(float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return vec2(WAVE_HEADING.x * c - WAVE_HEADING.y * s, WAVE_HEADING.x * s + WAVE_HEADING.y * c);
}

// Deep-water waves: longer ones travel faster. Slowed from the true speed, which at this size reads as hurry.
float waveSpeed(float len) {
  return sqrt(9.81 * len / TAU) * 0.55;
}

// Crests are not ruled lines. The field the waves are drawn in is pushed about by a slow noise, a few
// metres this way and that, so a crest bends, thickens and runs out as a real one does.
vec2 waveField(vec2 p) {
  return p + (vec2(valueNoise(p / 19.0 + 3.1), valueNoise(p / 19.0 + 71.7)) - 0.5) * 7.0;
}

// How ruffled the water is at p: 0 where it lies glassy, 1 where a gust is on it. The wind does not blow
// evenly. It roughens the water in patches some tens of metres across that drift along with the clouds,
// and in a light air it leaves slicks between them: long lanes of smooth water lying down the wind.
float gustAt(vec2 p) {
  vec2 c = p + uDrift.xy * 0.3;
  vec2 q = c / 47.0;
  float gust = smoothstep(0.33, 0.7, valueNoise(q) * 0.62 + valueNoise(q * 2.9 + 13.7) * 0.38);
  // A lane wanders: it is laid out in a field that is itself bent, and two sets a little askew of one
  // another cross, so no lane runs dead straight or ends square.
  vec2 b = c + (vec2(valueNoise(c / 61.0 + 9.0), valueNoise(c / 61.0 + 47.0)) - 0.5) * 44.0;
  vec2 along = waveHeading(0.16);
  vec2 askew = waveHeading(-0.31);
  float lanes = valueNoise(vec2(dot(b, along) / 120.0, dot(b, vec2(-along.y, along.x)) / 9.0) + 31.0) * 0.6
    + valueNoise(vec2(dot(b, askew) / 75.0, dot(b, vec2(-askew.y, askew.x)) / 5.0) + 3.0) * 0.4;
  // A fresh wind breaks the slicks up.
  float slick = smoothstep(0.56, 0.7, lanes) * (1.0 - saturate(uWind.z * 2.4 - 0.5));
  return gust * (1.0 - 0.92 * slick);
}

// Slope of the water surface at p. Three things are laid over one another: swell, long waves that come
// in from the open sea whatever the wind is doing here ('open' is how much of that reaches this water);
// the wind's own sea, shorter and steeper, high where a gust lies and low between; and fine ripples.
// 'footprint' is how much water one pixel covers here. A wave shorter than about two pixels cannot be
// drawn, only aliased, so each wave fades out as it shrinks toward that size and the far sea goes glassy.
vec2 waveSlope(vec2 p, float t, float chop, float distFade, float swellFade, float gust, float open, float footprint) {
  vec2 w = waveField(p);
  vec2 g = vec2(0.0);

  // Swell arrives in sets: a few high waves, then a lull. A set travels at half the speed of its waves.
  float len = 31.0;
  float ang = -0.35;
  for (int i = 0; i < 3; i++) {
    vec2 dir = waveHeading(ang);
    float k = TAU / len;
    float speed = waveSpeed(len);
    float keep = 1.0 - smoothstep(0.18 * len, 0.45 * len, footprint);
    float along = dot(dir, w) * k;
    float set = 0.55 + 0.45 * sin((along - t * speed * k * 0.5) / 6.0 + float(i) * 1.9);
    g += dir * (0.026 * keep * set) * cos(along - t * speed * k + float(i) * 2.3);
    len *= 0.62;
    ang += 0.45;
  }
  g *= open * mix(0.3, 1.0, swellFade);

  float rough = chop * (0.1 + 1.35 * gust);
  len = SEA_LENGTH;
  ang = SEA_ANGLE;
  for (int i = 0; i < 5; i++) {
    vec2 dir = waveHeading(ang);
    float k = TAU / len;
    float keep = 1.0 - smoothstep(0.18 * len, 0.45 * len, footprint);
    g += dir * (0.03 * rough * keep) * cos(dot(dir, w) * k - t * waveSpeed(len) * k + float(i) * 1.7);
    len *= 0.57;
    ang += 1.1 + float(i) * 0.7;
  }

  // Fine ripples from moving noise, faded with distance so the far sea does not shimmer. They ride
  // where the wind so far has carried them (uDrift), never the wind of the moment times the time elapsed.
  // Cat's paws: within a gust the ripples still come and go over a few metres.
  float paw = valueNoise((p + uDrift.xy * 0.3) / 5.5 + vec2(0.0, t * 0.04));
  vec2 q = p * 1.7 + uDrift.xy * 0.07 + vec2(0.31, 0.17) * t;
  float e = 0.12;
  float n0 = valueNoise(q) + 0.5 * valueNoise(q * 2.3 - t * 0.7);
  float nx = valueNoise(q + vec2(e, 0.0)) + 0.5 * valueNoise((q + vec2(e, 0.0)) * 2.3 - t * 0.7);
  float nz = valueNoise(q + vec2(0.0, e)) + 0.5 * valueNoise((q + vec2(0.0, e)) * 2.3 - t * 0.7);
  g += vec2(nx - n0, nz - n0) / e * 0.05 * (0.06 + 0.3 * chop + 1.05 * gust) * mix(0.4, 1.4, paw) * distFade;
  return g;
}

// Whitecaps at p, 0 to 1. 'blow' is how hard it is blowing here, 0 for a wind that breaks nothing.
// A whitecap is a short streak of foam along the crest of the wind's longest wave, with a thinner wash
// on the wave's back. Which stretches of which crests are breaking is a patchwork that travels with
// the waves and changes slowly, so each one runs on with its crest for a few seconds and dies. Laid on
// every crest alike, or wherever two wave trains cross, they stand in ranks like a planted field.
float whitecaps(vec2 p, float t, float blow, float footprint, float lace) {
  vec2 w = waveField(p);
  vec2 dir = waveHeading(SEA_ANGLE);
  float k = TAU / SEA_LENGTH;
  float speed = waveSpeed(SEA_LENGTH);
  // Everything about a whitecap is laid out in the frame that moves with the wave, so it keeps its shape as it goes.
  vec2 m = w - dir * (speed * t);
  // A breaking crest is ragged: its front runs a little ahead here and hangs back there.
  float phase = dot(dir, m) * k + (valueNoise(m / 1.3 + 2.0) - 0.5) * 1.5;
  float height = sin(phase);
  // The patchwork is drawn on a grid set askew to the crests: square to them, its cells show as squares.
  vec2 cell = vec2(dot(m, dir) / 9.0, dot(m, vec2(-dir.y, dir.x)) / 2.6);
  cell = vec2(cell.x * 0.83 - cell.y * 0.56, cell.x * 0.56 + cell.y * 0.83);
  float breaking = valueNoise(cell + 11.0) * 0.6 + valueNoise(vec2(cell.y, -cell.x) * 1.9 + vec2(0.0, t * 0.12) + 5.0) * 0.4;
  float bar = mix(0.9, 0.6, blow);
  // A streak is widest at its middle and runs out to a point at each end.
  float full = smoothstep(bar, bar + 0.16, breaking);
  float streak = smoothstep(0.0, 0.035, height - mix(1.0, 0.93, full)) * smoothstep(0.12, 0.42, lace);
  // The slope goes as the cosine of the phase: where that is positive the crest has already gone by.
  float back = smoothstep(0.2, 0.93, height) * step(0.0, cos(phase));
  float wash = back * back * full * smoothstep(0.42, 0.74, lace) * 0.6;
  // Too far off to be drawn one by one, they still whiten the water they lie on.
  float near = 1.0 - smoothstep(0.35, 1.1, footprint);
  return mix(0.06 * blow, max(streak, wash), near);
}
`;
