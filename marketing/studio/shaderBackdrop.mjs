/**
 * Vigill Studio — Production WebGL Shader Backdrop Adapter.
 *
 * Imports the exact GLSL ES 1.00 shaders from cloud/src/components/shaders/vigillShaders.js
 * (served at /shaders/ by render.mjs) so marketing videos share a single source of truth
 * with the live vigill.dev landing page.
 */
import {
  ASCII_GLYPHS,
  ASCII_GLYPH_COUNT,
  SHADER_SCENES,
  VERTEX_SHADER,
} from '/shaders/vigillShaders.js';

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${info}`);
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`Program link failed: ${info}`);
  }
  return program;
}

function renderGlyphStripToCanvas() {
  const tile = 64;
  const canvas = document.createElement('canvas');
  canvas.width = tile * ASCII_GLYPH_COUNT;
  canvas.height = tile;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.font = '500 44px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < ASCII_GLYPH_COUNT; i += 1) {
    const ch = ASCII_GLYPHS[i] || ' ';
    if (ch !== ' ') {
      ctx.fillText(ch, i * tile + tile * 0.5, tile * 0.52);
    }
  }
  return canvas;
}

function createAsciiAtlasTexture(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, renderGlyphStripToCanvas());
  return tex;
}

export async function createVigillShaderBackdrop(canvas, sceneId = 'landing-continuous') {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const scene = SHADER_SCENES[sceneId];
  if (!scene) {
    throw new Error(`Unknown shader scene: ${sceneId}`);
  }

  const glOpts = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  };
  const gl = canvas.getContext('webgl2', glOpts) || canvas.getContext('webgl', glOpts);
  if (!gl) {
    throw new Error('WebGL context unavailable in headless Chromium');
  }

  const program = createProgram(gl, VERTEX_SHADER, scene.fragment);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(program, 'a_pos');
  gl.useProgram(program);
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {
    resolution: gl.getUniformLocation(program, 'u_resolution'),
    dpr: gl.getUniformLocation(program, 'u_dpr'),
    time: gl.getUniformLocation(program, 'u_time'),
    scroll: gl.getUniformLocation(program, 'u_scroll'),
    mouse: gl.getUniformLocation(program, 'u_mouse'),
    mouseActive: gl.getUniformLocation(program, 'u_mouseActive'),
    theme: gl.getUniformLocation(program, 'u_theme'),
    mode: gl.getUniformLocation(program, 'u_mode'),
    calm: gl.getUniformLocation(program, 'u_calm'),
    atlas: scene.needsAtlas ? gl.getUniformLocation(program, 'u_atlas') : null,
  };

  let atlasTex = null;
  if (scene.needsAtlas) {
    atlasTex = createAsciiAtlasTexture(gl);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    if (uniforms.atlas) gl.uniform1i(uniforms.atlas, 0);
  }

  const width = canvas.width || 1080;
  const height = canvas.height || 1920;
  gl.viewport(0, 0, width, height);

  const status = {
    ok: true,
    webgl: true,
    sceneId,
    hasAtlas: Boolean(atlasTex),
    renderer: gl.getParameter(gl.RENDERER) || 'unknown',
  };

  function render({
    time = 0,
    mode = 0,
    calm = 0.25,
    scroll = 0,
    theme = 0,
    dpr = 1.35,
    mouseX = 0.72,
    mouseY = 0.54,
    mouseActive = 0,
  } = {}) {
    gl.useProgram(program);
    if (uniforms.resolution) gl.uniform2f(uniforms.resolution, width, height);
    if (uniforms.dpr) gl.uniform1f(uniforms.dpr, dpr);
    if (uniforms.time) gl.uniform1f(uniforms.time, time);
    if (uniforms.scroll) gl.uniform1f(uniforms.scroll, scroll);
    if (uniforms.mouse) gl.uniform2f(uniforms.mouse, mouseX, mouseY);
    if (uniforms.mouseActive) gl.uniform1f(uniforms.mouseActive, mouseActive);
    if (uniforms.theme) gl.uniform1f(uniforms.theme, theme);
    if (uniforms.mode) gl.uniform1f(uniforms.mode, mode);
    if (uniforms.calm) gl.uniform1f(uniforms.calm, calm);
    if (atlasTex && uniforms.atlas) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();
  }

  return { status, render };
}
