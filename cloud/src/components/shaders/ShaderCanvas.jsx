import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn.js';
import { ASCII_GLYPHS, ASCII_GLYPH_COUNT, SHADER_SCENES, VERTEX_SHADER } from './vigillShaders.js';

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    console.error('[ShaderCanvas] Shader compile failed:', info);
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
    console.error('[ShaderCanvas] Program link failed:', info);
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function renderGlyphStripToCanvas() {
  const tile = 64;
  const canvas = document.createElement('canvas');
  canvas.width = tile * ASCII_GLYPH_COUNT;
  canvas.height = tile;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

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
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, renderGlyphStripToCanvas());
  return tex;
}

function isLightThemeActive() {
  if (typeof document === 'undefined') return false;
  return !document.documentElement.classList.contains('dark');
}

export function ShaderCanvas({
  shaderId = 'dot-matrix',
  progressRef,
  modeValue = 0,
  calmValue = 0,
  className,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const modeTargetRef = useRef(modeValue);
  const calmTargetRef = useRef(calmValue);
  const [fallbackActive, setFallbackActive] = useState(false);

  useEffect(() => {
    modeTargetRef.current = modeValue;
  }, [modeValue]);

  useEffect(() => {
    calmTargetRef.current = calmValue;
  }, [calmValue]);

  useEffect(() => {
    const scene = SHADER_SCENES[shaderId];
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!scene || !container || !canvas || typeof window === 'undefined') {
      setFallbackActive(true);
      return undefined;
    }

    const isCompactMobile =
      (window.innerWidth || 1024) < 768 ||
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    const maxDpr = isCompactMobile ? 1.0 : 1.75;

    let gl = null;
    try {
      gl =
        canvas.getContext('webgl2', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: isCompactMobile ? 'default' : 'high-performance',
        }) ||
        canvas.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          powerPreference: isCompactMobile ? 'default' : 'high-performance',
        });
    } catch {
      gl = null;
    }

    if (!gl) {
      setFallbackActive(true);
      return undefined;
    }

    const program = createProgram(gl, VERTEX_SHADER, scene.fragment);
    if (!program) {
      setFallbackActive(true);
      return undefined;
    }

    setFallbackActive(false);

    // Oversized single fullscreen triangle (zero diagonal seam)
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );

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
      if (atlasTex && uniforms.atlas) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.uniform1i(uniforms.atlas, 0);
      }
    }

    let disposed = false;
    let dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    let width = 1;
    let height = 1;

    const resize = () => {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      width = Math.max(1, Math.round(rect.width * dpr));
      height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
    };
    resize();

    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    // Smooth animation state
    let themeTarget = isLightThemeActive() ? 1.0 : 0.0;
    let themeCurrent = themeTarget;
    let mouseTargetX = 0.72;
    let mouseTargetY = 0.52;
    let mouseX = mouseTargetX;
    let mouseY = mouseTargetY;
    let mouseActiveTarget = 0.0;
    let mouseActiveCurrent = 0.0;
    let modeCurrent = modeTargetRef.current;
    let calmCurrent = calmTargetRef.current;

    let rafId = 0;
    let lastFrameMs = 0;
    let isVisible = true;
    const startTime = performance.now();

    const drawFrame = (nowMs) => {
      if (disposed) return;
      const elapsed = prefersReduced ? 6.4 : (nowMs - startTime) * 0.001;
      const scrollVal = Math.max(0, Math.min(1, progressRef?.current ?? 0));

      themeCurrent += (themeTarget - themeCurrent) * (prefersReduced ? 1.0 : 0.14);
      mouseX += (mouseTargetX - mouseX) * 0.08;
      mouseY += (mouseTargetY - mouseY) * 0.08;
      mouseActiveCurrent += (mouseActiveTarget - mouseActiveCurrent) * 0.06;
      modeCurrent += (modeTargetRef.current - modeCurrent) * (prefersReduced ? 1.0 : 0.065);
      calmCurrent += (calmTargetRef.current - calmCurrent) * (prefersReduced ? 1.0 : 0.065);

      gl.useProgram(program);
      if (uniforms.resolution) gl.uniform2f(uniforms.resolution, width, height);
      if (uniforms.dpr) gl.uniform1f(uniforms.dpr, dpr);
      if (uniforms.time) gl.uniform1f(uniforms.time, elapsed);
      if (uniforms.scroll) gl.uniform1f(uniforms.scroll, scrollVal);
      if (uniforms.mouse) gl.uniform2f(uniforms.mouse, mouseX, mouseY);
      if (uniforms.mouseActive) gl.uniform1f(uniforms.mouseActive, mouseActiveCurrent);
      if (uniforms.theme) gl.uniform1f(uniforms.theme, themeCurrent);
      if (uniforms.mode) gl.uniform1f(uniforms.mode, modeCurrent);
      if (uniforms.calm) gl.uniform1f(uniforms.calm, calmCurrent);

      if (atlasTex && uniforms.atlas) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      }

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const startLoop = () => {
      if (disposed || prefersReduced || rafId) return;
      const tick = (now) => {
        if (disposed || !isVisible) {
          rafId = 0;
          return;
        }
        if (isCompactMobile && now - lastFrameMs < 32) {
          rafId = window.requestAnimationFrame(tick);
          return;
        }
        lastFrameMs = now;
        drawFrame(now);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    // Refresh ASCII atlas once JetBrains Mono is ready so glyphs are razor sharp
    if (scene.needsAtlas && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (disposed || !atlasTex) return;
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          renderGlyphStripToCanvas()
        );
        if (prefersReduced) drawFrame(performance.now());
      });
    }

    // Observe theme class changes on <html>
    const mo = new MutationObserver(() => {
      themeTarget = isLightThemeActive() ? 1.0 : 0.0;
      if (prefersReduced) {
        themeCurrent = themeTarget;
        drawFrame(performance.now());
      }
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    // Resize observer
    const ro = 'ResizeObserver' in window
      ? new ResizeObserver(() => {
          resize();
          if (prefersReduced || !rafId) drawFrame(performance.now());
        })
      : null;
    ro?.observe(container);

    // Pause RAF when off-screen (0% idle GPU usage)
    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries) => {
            isVisible = entries.some((e) => e.isIntersecting);
            if (isVisible) {
              drawFrame(performance.now());
              startLoop();
            } else {
              stopLoop();
            }
          },
          { rootMargin: '250px 0px' }
        )
      : null;
    io?.observe(container);

    // Pointer tracking
    const onPointerMove = (e) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = 1.0 - (e.clientY - rect.top) / rect.height;
      if (nx >= -0.1 && nx <= 1.1 && ny >= -0.1 && ny <= 1.1) {
        mouseTargetX = Math.max(0, Math.min(1, nx));
        mouseTargetY = Math.max(0, Math.min(1, ny));
        mouseActiveTarget = 1.0;
      } else {
        mouseActiveTarget = 0.0;
      }
    };
    const onPointerLeave = () => {
      mouseActiveTarget = 0.0;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });

    const onContextLost = (e) => {
      e.preventDefault();
      stopLoop();
      setFallbackActive(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);

    // Initial paint + loop start
    drawFrame(performance.now());
    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      mo.disconnect();
      ro?.disconnect();
      io?.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (atlasTex) gl.deleteTexture(atlasTex);
      if (buffer) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [shaderId, progressRef]);

  const label = SHADER_SCENES[shaderId]?.label || 'Vigill shader canvas';

  return (
    <div
      ref={containerRef}
      aria-label={label}
      className={cn(
        'relative w-full h-full overflow-hidden bg-background',
        className
      )}
    >
      {/* Pure CSS Gemini gradient + dot-matrix fallback if WebGL is unavailable */}
      <div
        aria-hidden="true"
        className={cn(
          'shader-fallback-bg absolute inset-0 pointer-events-none transition-opacity duration-500',
          fallbackActive ? 'opacity-100' : 'opacity-0'
        )}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={cn(
          'absolute inset-0 w-full h-full block pointer-events-none transition-opacity duration-500',
          fallbackActive ? 'opacity-0' : 'opacity-100'
        )}
      />
    </div>
  );
}
