import React, { useLayoutEffect, useRef } from 'react';
import { continueRender, delayRender, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  ASCII_GLYPHS,
  ASCII_GLYPH_COUNT,
  SHADER_SCENES,
  VERTEX_SHADER,
} from '../../../../cloud/src/components/shaders/vigillShaders.js';

type VigillShaderPlaneProps = {
  /** 0 = Dark Mode, 1 = Light Mode (smoothly interpolated) */
  theme: number;
  /** 0 = 4-color LED Dot-Matrix, 1 = Tri-Plane GPU ASCII */
  mode: number;
  /** 0 = energetic, 1 = calm subdued backdrop */
  calm?: number;
  sceneId?: keyof typeof SHADER_SCENES;
};

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate WebGL shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Vigill shader compile failed: ${log}`);
  }
  return shader;
}

function buildAtlasCanvas(): HTMLCanvasElement {
  const tile = 64;
  const c = document.createElement('canvas');
  c.width = tile * ASCII_GLYPH_COUNT;
  c.height = tile;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 44px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < ASCII_GLYPH_COUNT; i++) {
      const ch = ASCII_GLYPHS[i] || ' ';
      if (ch !== ' ') ctx.fillText(ch, i * tile + tile * 0.5, tile * 0.52);
    }
  }
  return c;
}

type ShaderHandle = {
  glCanvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  atlas: WebGLTexture | null;
  u: Record<string, WebGLUniformLocation | null>;
};

/**
 * Full-bleed deterministic shader backdrop.
 *
 * Renders Vigill's production GLSL shader on a detached offscreen WebGL canvas
 * and synchronously blits each frame onto an in-DOM 2D canvas inside useLayoutEffect
 * gated by delayRender/continueRender. Keeping WebGL out of the DOM LayerTree
 * eliminates Chromium headless GPU mailbox/tile races with CSS-transformed UI elements.
 */
export const VigillShaderPlane: React.FC<VigillShaderPlaneProps> = ({
  theme,
  mode,
  calm = 0.44,
  sceneId = 'landing-continuous',
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<ShaderHandle | null>(null);

  useLayoutEffect(() => {
    const glCanvas = document.createElement('canvas');
    glCanvas.width = width;
    glCanvas.height = height;

    const gl =
      glCanvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        preserveDrawingBuffer: true,
      }) ||
      glCanvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        preserveDrawingBuffer: true,
      });
    if (!gl) return;

    const scene = SHADER_SCENES[sceneId];
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, scene.fragment);
    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader link failed: ${gl.getProgramInfoLog(program)}`);
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'a_pos');
    gl.useProgram(program);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    let atlas: WebGLTexture | null = null;
    if (scene.needsAtlas) {
      atlas = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildAtlasCanvas());
    }

    handleRef.current = {
      glCanvas,
      gl,
      program,
      atlas,
      u: {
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
      },
    };

    return () => {
      if (atlas) gl.deleteTexture(atlas);
      gl.deleteProgram(program);
      gl.deleteBuffer(buf);
      handleRef.current = null;
    };
  }, [sceneId, width, height]);

  // Synchronously render WebGL offscreen and blit to 2D canvas before Remotion captures the frame
  useLayoutEffect(() => {
    const token = delayRender('VigillShaderPlane frame draw');
    try {
      const h = handleRef.current;
      const outCanvas = displayCanvasRef.current;
      if (h && outCanvas) {
        const { glCanvas, gl, program, atlas, u } = h;
        const t = frame / fps;
        gl.viewport(0, 0, width, height);
        gl.useProgram(program);
        if (u.resolution) gl.uniform2f(u.resolution, width, height);
        if (u.dpr) gl.uniform1f(u.dpr, 1.25);
        if (u.time) gl.uniform1f(u.time, t * 0.85);
        if (u.scroll) gl.uniform1f(u.scroll, t * 0.08);
        if (u.mouse) gl.uniform2f(u.mouse, 0.5 + Math.sin(t * 0.45) * 0.16, 0.48 + Math.cos(t * 0.35) * 0.1);
        if (u.mouseActive) gl.uniform1f(u.mouseActive, 0.35);
        if (u.theme) gl.uniform1f(u.theme, theme);
        if (u.mode) gl.uniform1f(u.mode, mode);
        if (u.calm) gl.uniform1f(u.calm, calm);
        if (atlas && u.atlas) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, atlas);
          gl.uniform1i(u.atlas, 0);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.finish();

        const ctx2d = outCanvas.getContext('2d', { alpha: false });
        if (ctx2d) {
          ctx2d.drawImage(glCanvas, 0, 0, width, height);
        }
      }
    } finally {
      continueRender(token);
    }
  }, [frame, fps, width, height, theme, mode, calm]);

  return (
    <canvas
      ref={displayCanvasRef}
      width={width}
      height={height}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
      }}
    />
  );
};
