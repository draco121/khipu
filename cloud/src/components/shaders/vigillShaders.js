/**
 * Pure Dot-Matrix & GPU ASCII shaders for Vigill Cloud (GLSL ES 1.00).
 * Universal WebGL1/WebGL2 compatibility — zero external 3D dependencies.
 *
 * Palette: Official 4-color Gemini spark icon spectrum
 *   Blue #4285F4 -> Green #34A853 -> Yellow #FBBC04 -> Red #EA4335 -> Blue
 *
 * Uniforms:
 *   u_resolution  (vec2)      — drawing buffer size in px
 *   u_dpr         (float)     — clamped device pixel ratio
 *   u_time        (float)     — elapsed seconds
 *   u_scroll      (float)     — normalized local scroll progress [0..1]
 *   u_mouse       (vec2)      — pointer UV [0..1], origin bottom-left
 *   u_mouseActive (float)     — damped pointer engagement [0..1]
 *   u_theme       (float)     — 0.0 = Obsidian Ink dark (#090a0f), 1.0 = Mineral Paper light (#fafaf9)
 *   u_mode        (float)     — 0.0 = pure dot-matrix, 1.0 = pure GPU ASCII (landing-continuous)
 *   u_calm        (float)     — 0.0 = full vibrancy, 1.0 = quiet architectural whisper
 *   u_atlas       (sampler2D) — 16-glyph JetBrains Mono strip (ASCII scenes)
 */

export const ASCII_GLYPHS = ' ·:-~=+*#%@{}/|░';
export const ASCII_GLYPH_COUNT = 16;

export const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const GLSL_COMMON = `
precision highp float;

varying vec2 v_uv;

uniform vec2 u_resolution;
uniform float u_dpr;
uniform float u_time;
uniform float u_scroll;
uniform vec2 u_mouse;
uniform float u_mouseActive;
uniform float u_theme;
uniform float u_mode;
uniform float u_calm;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Official 4-color Gemini spark icon chromatic ramp (Blue -> Green -> Yellow -> Red -> Blue)
// Clockwise loop keeps every transition luminous with zero muddy gray zones.
vec3 geminiPalette(float t, float isLight) {
  float s = fract(t) * 4.0;

  // Dark mode: official Gemini icon hues calibrated for #090a0f Obsidian Ink
  vec3 dBlue   = vec3(0.259, 0.522, 0.957); // #4285F4
  vec3 dCyan   = vec3(0.141, 0.757, 0.780); // Blue -> Green bridge
  vec3 dGreen  = vec3(0.204, 0.659, 0.325); // #34A853
  vec3 dYellow = vec3(0.984, 0.737, 0.016); // #FBBC04
  vec3 dRed    = vec3(0.918, 0.263, 0.208); // #EA4335
  vec3 dViolet = vec3(0.569, 0.369, 0.945); // Red -> Blue bridge

  vec3 darkCol = mix(dBlue, dCyan, smoothstep(0.0, 0.52, s));
  darkCol = mix(darkCol, dGreen, smoothstep(0.52, 1.0, s));
  darkCol = mix(darkCol, dYellow, smoothstep(1.0, 2.0, s));
  darkCol = mix(darkCol, dRed, smoothstep(2.0, 3.0, s));
  darkCol = mix(darkCol, dViolet, smoothstep(3.0, 3.55, s));
  darkCol = mix(darkCol, dBlue, smoothstep(3.55, 4.0, s));

  // Light mode: crisp jewel-ink Gemini icon hues calibrated for #fafaf9 Mineral Paper
  vec3 lBlue   = vec3(0.145, 0.388, 0.922);
  vec3 lTeal   = vec3(0.051, 0.580, 0.533);
  vec3 lGreen  = vec3(0.086, 0.639, 0.290);
  vec3 lGold   = vec3(0.922, 0.620, 0.020);
  vec3 lRed    = vec3(0.863, 0.149, 0.149);
  vec3 lViolet = vec3(0.486, 0.227, 0.929);

  vec3 lightCol = mix(lBlue, lTeal, smoothstep(0.0, 0.52, s));
  lightCol = mix(lightCol, lGreen, smoothstep(0.52, 1.0, s));
  lightCol = mix(lightCol, lGold, smoothstep(1.0, 2.0, s));
  lightCol = mix(lightCol, lRed, smoothstep(2.0, 3.0, s));
  lightCol = mix(lightCol, lViolet, smoothstep(3.0, 3.55, s));
  lightCol = mix(lightCol, lBlue, smoothstep(3.55, 4.0, s));

  return mix(darkCol, lightCol, isLight);
}

vec3 baseCanvas(float isLight) {
  vec3 darkBg = vec3(0.0353, 0.0392, 0.0588);  // #090a0f Vigill Obsidian Ink
  vec3 lightBg = vec3(0.9804, 0.9804, 0.9765); // #fafaf9 Vigill Mineral Paper
  return mix(darkBg, lightBg, isLight);
}

// Pure analytically anti-aliased LED Dot-Matrix Lattice (zero fluid blobs)
vec3 evalDotMatrix(vec2 fragCoord, vec2 res, float aspect, float dpr, float t, float calm) {
  vec3 bg = baseCanvas(u_theme);

  float cellPx = 12.0 * max(dpr, 1.0);
  vec2 gridUv = fragCoord / cellPx;
  vec2 cellIdx = floor(gridUv);
  vec2 cellLocal = fract(gridUv) - 0.5;
  vec2 cellUv = ((cellIdx + 0.5) * cellPx) / res;

  // Aligned horizontal & radial wave field carrying the 4-color Gemini icon pulse
  vec2 core = vec2(0.76, 0.50);
  float distCore = length((cellUv - core) * vec2(aspect, 1.0));
  float ripple = 0.5 + 0.5 * sin(distCore * 16.0 - t * 1.45);
  float sweep = 0.5 + 0.5 * sin(cellUv.x * 7.5 - t * 0.95 + sin(cellUv.y * 5.0 + t * 0.45) * 1.4);
  float harmonic = 0.5 + 0.5 * cos(cellUv.y * 9.0 + cellUv.x * 4.5 - t * 0.72);

  // Subtle horizontal relay packets moving left -> right along aligned bands
  float rowWave = 0.5 + 0.5 * sin(cellUv.y * 18.84955 + cellUv.x * 3.0 - t * 0.55);
  float packetPos = fract(cellUv.x * 0.55 - t * 0.22 + cellIdx.y * 0.041);
  float packet = exp(-pow((packetPos - 0.5) / 0.095, 2.0)) * smoothstep(0.62, 0.98, rowWave);

  float coreGlow = exp(-distCore * 1.85) * (0.45 + 0.55 * ripple);

  // Magnetic pointer glow
  float mouseDist = length((cellUv - u_mouse) * vec2(aspect, 1.0));
  float mouseGlow = exp(-mouseDist * 4.2) * u_mouseActive;

  float energy = clamp(
    (sweep * 0.42 + harmonic * 0.22 + coreGlow * 0.72 + packet * 0.58)
      * mix(1.0, 0.36, calm)
      + mouseGlow * 0.85,
    0.0,
    1.0
  );

  // Precision dot radius with analytical ~1px anti-aliasing
  float dotRadius = mix(0.065, 0.395, pow(max(energy, 0.0001), 1.08));
  float aa = 1.35 / cellPx;
  float dotMask = 1.0 - smoothstep(dotRadius - aa, dotRadius + aa, length(cellLocal));

  // Color progression strictly from the 4-color Gemini icon palette
  float hueT = cellUv.x * 0.48 + cellUv.y * 0.22 + sweep * 0.26 - t * 0.048;
  vec3 dotCol = geminiPalette(hueT, u_theme) * mix(1.24, 1.0, u_theme);
  vec3 hotCore = mix(vec3(0.95, 0.98, 1.0), vec3(0.05, 0.14, 0.34), u_theme);
  dotCol = mix(dotCol, hotCore, pow(max(energy, 0.0001), 2.5) * mix(0.62, 0.18, u_theme));

  // Clean subtle twinkle on quiet lattice dots
  float twinkle = 0.88 + 0.12 * sin(t * 2.1 + hash21(cellIdx) * 6.2831);
  float intensity = mix(0.18, 0.98, energy) * mix(1.0, 0.45, calm);
  float alpha = dotMask * twinkle * intensity * mix(1.0, 0.84, u_theme);

  // Tiny whisper of pure dot-matrix bloom only at the hottest ripple crests
  vec3 faintGlow = geminiPalette(hueT, u_theme) * coreGlow * mix(0.09, 0.035, u_theme) * (1.0 - calm);
  vec3 col = bg + faintGlow;
  return mix(col, dotCol, clamp(alpha, 0.0, 1.0));
}
`;

const GLSL_ASCII_FN = `
uniform sampler2D u_atlas;

float sampleGlyph(float idxFloat, vec2 localUv) {
  float idx = clamp(floor(idxFloat + 0.5), 0.0, 15.0);
  vec2 tileUv = vec2((idx + clamp(localUv.x, 0.04, 0.96)) / 16.0, clamp(1.0 - localUv.y, 0.04, 0.96));
  return texture2D(u_atlas, tileUv).a;
}

// Pure Real-Time GPU Tri-Plane ASCII Shader (aligned monospace lattice)
vec3 evalAscii(vec2 fragCoord, vec2 res, float aspect, float dpr, float t, float scroll, float calm) {
  vec3 bg = baseCanvas(u_theme);

  // Perspective wave planes separate smoothly along Y with scroll progress
  float spread = mix(0.14, 0.25, smoothstep(0.05, 0.85, scroll));
  float y0 = 0.50 - spread; // Plane 2: Merkle-CRDT Ledger
  float y1 = 0.50;          // AST Matrix
  float y2 = 0.50 + spread; // Planes 1 & 3: Constitution & Workstream

  float w0 = mix(0.58, 1.0, 1.0 - smoothstep(0.28, 0.48, scroll));
  float w1 = mix(0.54, 1.0, smoothstep(0.20, 0.40, scroll) * (1.0 - smoothstep(0.62, 0.82, scroll)));
  float w2 = mix(0.50, 1.0, smoothstep(0.56, 0.78, scroll));

  vec2 cellPx = vec2(13.0, 19.0) * max(dpr, 1.0);
  vec2 grid = fragCoord / cellPx;
  vec2 cellIdx = floor(grid);
  vec2 localUv = fract(grid);
  vec2 cellUv = ((cellIdx + 0.5) * cellPx) / res;

  float wave0 = y0 + 0.058 * sin(cellUv.x * 5.2 + t * 0.82) + 0.025 * cos(cellUv.x * 11.0 - t * 0.48);
  float wave1 = y1 + 0.050 * sin(cellUv.x * 6.4 - t * 0.62 + 1.2) + 0.022 * sin(cellUv.x * 13.0 + t * 0.68);
  float wave2 = y2 + 0.055 * cos(cellUv.x * 4.8 + t * 0.70 + 2.4) + 0.025 * sin(cellUv.x * 9.5 - t * 0.42);

  float d0 = abs(cellUv.y - wave0);
  float d1 = abs(cellUv.y - wave1);
  float d2 = abs(cellUv.y - wave2);

  float p0 = 0.5 + 0.5 * sin(cellUv.x * 12.0 - t * 1.1 + cellUv.y * 5.0);
  float p2 = 0.5 + 0.5 * cos(cellUv.x * 10.0 + t * 0.9 - cellUv.y * 6.0);

  float e0 = exp(-pow(d0 / 0.115, 2.0)) * (0.48 + 0.52 * p0) * w0;

  // AST Matrix geometric lattice interference sparking { } / | syntax glyphs
  float latticeX = abs(sin(cellUv.x * 26.0 - t * 0.58));
  float latticeY = abs(sin((cellUv.y - wave1) * 30.0 + t * 0.38));
  float astSpark = smoothstep(0.58, 0.96, latticeX * latticeY);
  float e1 = exp(-pow(d1 / 0.112, 2.0)) * (0.44 + 0.56 * astSpark) * w1;

  float e2 = exp(-pow(d2 / 0.115, 2.0)) * (0.48 + 0.52 * p2) * w2;

  float lens = exp(-length((cellUv - u_mouse) * vec2(aspect, 1.0)) * 4.6) * u_mouseActive;

  float ambientSeed = hash21(cellIdx + floor(t * 1.2) * 0.01);
  float ambient = step(0.90, ambientSeed) * 0.20;

  float total = max(max(e0, e1), e2);
  float dominant = 0.0;
  if (e1 >= e0 && e1 >= e2) dominant = 1.0;
  else if (e2 >= e0 && e2 >= e1) dominant = 2.0;

  float density = clamp(total * mix(1.0, 0.42, calm) + lens * 0.58, 0.0, 1.0);
  float glyphIdx = 0.0;
  if (density > 0.06) {
    glyphIdx = mix(1.0, 10.0, pow(max(density, 0.0001), 0.95));
  } else if (ambient > 0.05) {
    glyphIdx = 1.0;
  }

  if (dominant > 0.5 && dominant < 1.5 && astSpark > 0.68 && e1 > 0.28) {
    float pick = floor(hash21(cellIdx * 1.7 + floor(t * 0.7)) * 4.0);
    glyphIdx = 11.0 + pick; // '{', '}', '/', '|'
  }
  if (lens > 0.55 && hash21(cellIdx * 3.1) > 0.62) {
    glyphIdx = 15.0; // '░'
  }

  float glyphAlpha = smoothstep(0.12, 0.72, sampleGlyph(glyphIdx, localUv));

  // Aligned 4-color Gemini icon chromatic lanes across the 3 planes
  vec3 cPlane0 = geminiPalette(0.02 + cellUv.x * 0.22 - t * 0.04, u_theme); // Blue -> Green
  vec3 cPlane1 = geminiPalette(0.28 + cellUv.x * 0.22 + t * 0.03, u_theme); // Green -> Yellow
  vec3 cPlane2 = geminiPalette(0.62 + cellUv.x * 0.24 - t * 0.035, u_theme); // Red -> Violet -> Blue

  vec3 gCol = mix(cPlane0, cPlane1, step(0.5, dominant));
  gCol = mix(gCol, cPlane2, step(1.5, dominant));
  gCol *= mix(1.26, 1.0, u_theme);

  vec3 peakTint = mix(vec3(0.95, 0.98, 1.0), vec3(0.06, 0.12, 0.26), u_theme);
  gCol = mix(gCol, peakTint, pow(max(density, 0.0001), 2.2) * mix(0.56, 0.20, u_theme));

  float alpha = glyphAlpha * max(density * 1.08, ambient) * mix(1.0, 0.90, u_theme);
  return mix(bg, gCol, clamp(alpha, 0.0, 1.0));
}
`;

const DOT_MATRIX_FRAGMENT = `
${GLSL_COMMON}

void main() {
  vec2 res = max(u_resolution, vec2(1.0));
  float aspect = res.x / res.y;
  vec3 col = evalDotMatrix(gl_FragCoord.xy, res, aspect, u_dpr, u_time, clamp(u_calm, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const ASCII_FRAGMENT = `
${GLSL_COMMON}
${GLSL_ASCII_FN}

void main() {
  vec2 res = max(u_resolution, vec2(1.0));
  float aspect = res.x / res.y;
  vec3 col = evalAscii(
    gl_FragCoord.xy,
    res,
    aspect,
    u_dpr,
    u_time,
    clamp(u_scroll, 0.0, 1.0),
    clamp(u_calm, 0.0, 1.0)
  );
  gl_FragColor = vec4(col, 1.0);
}
`;

// Single unbroken continuous canvas used on the landing page:
// smoothly crossfades between Dot-Matrix (u_mode=0) and GPU ASCII (u_mode=1)
// with zero horizontal section seams or breaks while scrolling.
const LANDING_CONTINUOUS_FRAGMENT = `
${GLSL_COMMON}
${GLSL_ASCII_FN}

void main() {
  vec2 res = max(u_resolution, vec2(1.0));
  float aspect = res.x / res.y;
  float mode = clamp(u_mode, 0.0, 1.0);
  float calm = clamp(u_calm, 0.0, 1.0);
  float scroll = clamp(u_scroll, 0.0, 1.0);

  vec3 dots = evalDotMatrix(gl_FragCoord.xy, res, aspect, u_dpr, u_time, calm);
  vec3 ascii = evalAscii(gl_FragCoord.xy, res, aspect, u_dpr, u_time, scroll, calm);

  vec3 col = mix(dots, ascii, smoothstep(0.0, 1.0, mode));
  gl_FragColor = vec4(col, 1.0);
}
`;

// Real-time animated Northern-Lights Aurora curtain shader (domain-warped fBM + vertical rays)
// fed strictly from the locked 4-color Gemini spark ramp and baseCanvas (Obsidian Ink / Mineral Paper).
// Mirrors the motion language of evalDotMatrix and evalAscii: continuous, calm, zero static blobs.
const AURORA_FRAGMENT = `
${GLSL_COMMON}

float auroraNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float auroraFbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += amp * auroraNoise(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 res = max(u_resolution, vec2(1.0));
  float aspect = res.x / res.y;
  vec2 uv = gl_FragCoord.xy / res;
  vec3 bg = baseCanvas(u_theme);
  float calm = clamp(u_calm, 0.0, 1.0);
  float t = u_time;

  // Aspect-corrected coordinates with gentle pointer deflection
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);
  vec2 m = vec2((u_mouse.x - 0.5) * aspect, u_mouse.y);
  float md = length(p - m);
  p.y += exp(-md * 2.6) * 0.06 * u_mouseActive * sin(t * 1.4 - md * 6.0);

  vec3 total = vec3(0.0);
  float totalDensity = 0.0;

  // Two overlapping flowing aurora curtains sweeping horizontally with vertical ray folds
  for (int layer = 0; layer < 2; layer++) {
    float fl = float(layer);
    float speed = mix(0.22, 0.14, fl);
    float freqX = mix(1.85, 2.45, fl);
    float phase = fl * 3.7;

    // Domain-warped curtain spine (sinuous horizontal arc across the full frame)
    float warp = auroraFbm(vec2(p.x * 0.85 + t * speed + phase, t * 0.11 + fl * 4.2));
    float spineY = mix(0.18, 0.34, fl)
      + 0.18 * sin(p.x * freqX - t * speed * 2.2 + warp * 3.0 + phase)
      + 0.07 * cos(p.x * 3.4 + t * speed * 1.5);

    // Distance above curtain base: crisp luminous lower edge fading gracefully upward
    float dy = p.y - spineY;
    float lowerEdge = smoothstep(-0.10, 0.06, dy);
    float upperFade = exp(-max(dy, 0.0) * mix(1.55, 2.15, fl));
    float verticalProfile = lowerEdge * upperFade;

    // Vertical striated ray shimmer inside the curtain
    float rayCoord = p.x * mix(7.0, 10.5, fl) + warp * 3.4 - t * (0.34 + fl * 0.14);
    float rays = auroraFbm(vec2(rayCoord, p.y * 0.65 - t * 0.16 + phase));
    float rayStreaks = smoothstep(0.20, 0.85, rays) * (0.50 + 0.50 * sin(rayCoord * 2.0));

    // Horizontal light sweep packet so ribbons visibly glide across the card
    float glide = 0.62 + 0.38 * sin(p.x * 1.5 - t * (0.55 + fl * 0.22) + phase);

    float intensity = verticalProfile * (0.52 + 0.78 * rayStreaks) * glide;

    // Chromatic ramp along curtain X + height (pure locked 4-color Gemini spark palette)
    float hueBase = mix(0.0, 0.18, fl) + uv.x * 0.42 + warp * 0.20 - t * 0.045;
    float hueTop = hueBase + clamp(dy * 0.90, 0.0, 0.58);
    vec3 col = mix(geminiPalette(hueBase, u_theme), geminiPalette(hueTop, u_theme), smoothstep(0.04, 0.46, dy));

    float weight = mix(1.0, 0.68, fl);
    total += col * intensity * weight;
    totalDensity += intensity * weight;
  }

  // Normalize color cleanly so hues stay vivid instead of washing toward white/gray
  vec3 auroraColor = total / max(totalDensity, 0.001);
  // Subtle bright crest inside the densest curtain fold
  vec3 crest = mix(vec3(0.95, 0.98, 1.0), vec3(0.08, 0.22, 0.58), u_theme);
  auroraColor = mix(auroraColor, crest, smoothstep(0.75, 1.55, totalDensity) * mix(0.32, 0.10, u_theme));

  float calmScale = mix(1.0, 0.62, calm);
  float themeAlpha = mix(0.86, 0.68, u_theme);
  float alpha = clamp(smoothstep(0.03, 0.98, totalDensity) * calmScale * themeAlpha, 0.0, mix(0.88, 0.68, u_theme));

  vec3 col = mix(bg, auroraColor, alpha);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const SHADER_SCENES = {
  'dot-matrix': {
    id: 'dot-matrix',
    label: 'Precision Dot-Matrix Shader',
    needsAtlas: false,
    fragment: DOT_MATRIX_FRAGMENT,
  },
  ascii: {
    id: 'ascii',
    label: 'Tri-Plane GPU ASCII Shader',
    needsAtlas: true,
    fragment: ASCII_FRAGMENT,
  },
  'landing-continuous': {
    id: 'landing-continuous',
    label: 'Continuous Dot-Matrix & ASCII Canvas',
    needsAtlas: true,
    fragment: LANDING_CONTINUOUS_FRAGMENT,
  },
  aurora: {
    id: 'aurora',
    label: 'Locked-Token Aurora Ribbon Shader',
    needsAtlas: false,
    fragment: AURORA_FRAGMENT,
  },
};
