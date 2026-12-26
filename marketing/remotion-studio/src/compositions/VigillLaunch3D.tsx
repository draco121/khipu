import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import { VigillShaderPlane } from '../components/VigillShaderPlane';
import { StudioDevice3D } from '../components/StudioDevice3D';
import { CameraRig3D } from '../components/CameraRig3D';

const WatchpointMark: React.FC<{ size?: number; color: string }> = ({
  size = 32,
  color,
}) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none">
    <path
      d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8"
      stroke={color}
      strokeWidth={2.0}
      strokeLinecap="round"
    />
    <path
      d="M7.2 14.5L14 23.6L20.8 14.5"
      stroke={color}
      strokeWidth={2.0}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx={14} cy={12.2} r={2.45} fill={color} />
  </svg>
);

/**
 * 16:9 True 3D React Three Fiber Starter Composition for Product Hunt & YouTube Launch Films.
 * Frames 0-119: Dark Mode orbital camera around real Dark landing + real CLI terminal slabs.
 * Frames 120-239: Smooth Dark -> Light shader sweep gliding past real Light workspace, Dream & Benchmarks slabs.
 */
export const VigillLaunch3D: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  // Smooth Dark (0) -> Light (1) transition between frames 105..142
  const theme = interpolate(frame, [105, 142], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.cubic),
  });

  // Slight ASCII shader hint during the transition peak
  const shaderMode = interpolate(frame, [85, 120, 155], [0, 0.55, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Deterministic 6-DOF Three.js camera trajectory (framed with generous typography breathing room)
  const camX = interpolate(frame, [0, 105, 145, 239], [-1.3, 0.6, 8.9, 10.2], {
    easing: Easing.inOut(Easing.cubic),
  });
  const camY = interpolate(frame, [0, 105, 145, 239], [0.95, 0.3, 0.55, 0.2], {
    easing: Easing.inOut(Easing.cubic),
  });
  const camZ = interpolate(frame, [0, 105, 145, 239], [10.4, 9.2, 10.6, 9.6], {
    easing: Easing.inOut(Easing.cubic),
  });

  const lookX = interpolate(frame, [0, 105, 145, 239], [0.1, 0.3, 9.6, 9.8], {
    easing: Easing.inOut(Easing.cubic),
  });
  const lookY = interpolate(frame, [0, 105, 145, 239], [-0.15, -0.1, 0.35, 0.25], {
    easing: Easing.inOut(Easing.cubic),
  });

  const isLight = theme > 0.5;
  const textColor = isLight ? '#111827' : '#FFFFFF';
  const subColor = isLight ? '#4B5563' : '#A8B3C5';
  const accentColor = isLight ? '#1A73E8' : '#8AB4F8';
  const darkCopyOpacity = interpolate(frame, [0, 18, 95, 118], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const lightCopyOpacity = interpolate(frame, [128, 152, 239], [0, 1, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const floatA = Math.sin((frame / 30) * 1.4) * 0.08;
  const floatB = Math.cos((frame / 30) * 1.2) * 0.09;

  return (
    <AbsoluteFill style={{ backgroundColor: isLight ? '#F7F7F8' : '#0E1117' }}>
      {/* Live Production WebGL Shader Backdrop */}
      <VigillShaderPlane theme={theme} mode={shaderMode} calm={isLight ? 0.36 : 0.46} />

      {/* Adaptive contrast scrim */}
      <AbsoluteFill
        style={{
          background: isLight
            ? 'radial-gradient(ellipse at 50% 45%, rgba(247,247,248,0.22) 0%, rgba(247,247,248,0.52) 100%)'
            : 'radial-gradient(ellipse at 50% 45%, rgba(10,13,20,0.28) 0%, rgba(10,13,20,0.68) 100%)',
        }}
      />

      {/* True 3D React Three Fiber Scene */}
      <ThreeCanvas
        width={width}
        height={height}
        gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
        camera={{ fov: 38, near: 0.1, far: 100, position: [-2.1, 1.15, 7.6] }}
        style={{ position: 'absolute', inset: 0 }}
      >
        <CameraRig3D position={[camX, camY, camZ]} lookAt={[lookX, lookY, 0]} fov={38} />
        <ambientLight intensity={isLight ? 1.15 : 0.72} />
        <directionalLight position={[6, 8, 9]} intensity={isLight ? 1.35 : 1.1} color="#FFF8F0" />
        <pointLight position={[-4, 2, 5]} intensity={1.8} distance={18} color="#4285F4" />
        <pointLight position={[10, 3, 5]} intensity={1.5} distance={18} color="#8AB4F8" />

        {/* DARK STAGE (origin x ~ 0) */}
        <StudioDevice3D
          src="screenshots/web-landing-dark.png"
          position={[-0.95, 0.55 + floatA, -0.4]}
          rotation={[0.04, 0.26, -0.015]}
          width={4.6}
          variant="dark"
        />
        <StudioDevice3D
          src="screenshots/cli-brief-recall-dark.png"
          position={[2.15, 0.0 + floatB, 1.0]}
          rotation={[-0.06, -0.24, 0.015]}
          width={3.65}
          variant="dark"
        />

        {/* LIGHT STAGE (well separated at x ~ 9.6 so zero edge peek in Dark frame) */}
        <StudioDevice3D
          src="screenshots/web-workspace-light.png"
          position={[8.0, -0.35 + floatA, -0.6]}
          rotation={[0.03, 0.22, 0]}
          width={4.0}
          variant="light"
        />
        <StudioDevice3D
          src="screenshots/web-dream-light.png"
          position={[11.2, -0.5 + floatB, 0.25]}
          rotation={[-0.04, -0.22, 0.012]}
          width={3.7}
          variant="light"
        />
        <StudioDevice3D
          src="screenshots/web-benchmarks-light.png"
          position={[9.65, -1.65 - floatA * 0.5, 1.35]}
          rotation={[-0.14, 0.03, 0]}
          width={3.2}
          variant="light"
        />
      </ThreeCanvas>

      {/* Top-left persistent brand mark */}
      <div
        style={{
          position: 'absolute',
          top: 44,
          left: 58,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <WatchpointMark size={30} color={textColor} />
        <span style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em', color: textColor }}>
          Vigill
        </span>
      </div>

      {/* Dark Stage Editorial Copy */}
      <div
        style={{
          position: 'absolute',
          left: 58,
          bottom: 72,
          maxWidth: 740,
          opacity: darkCopyOpacity,
          transform: `translateY(${interpolate(darkCopyOpacity, [0, 1], [16, 0])}px)`,
        }}
      >
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: accentColor,
            marginBottom: 10,
          }}
        >
          True 3D Studio · Real CLI &amp; Web
        </div>
        <h1
          style={{
            fontSize: 54,
            fontWeight: 600,
            letterSpacing: '-0.035em',
            lineHeight: 1.04,
            color: textColor,
          }}
        >
          One private memory for all 6 AI coding tools.
        </h1>
        <p style={{ fontSize: 21, color: subColor, marginTop: 12 }}>
          31 MB local RAM · 39 ms recall · Zero containers
        </p>
      </div>

      {/* Light Stage Editorial Copy */}
      <div
        style={{
          position: 'absolute',
          left: 58,
          top: 112,
          maxWidth: 760,
          opacity: lightCopyOpacity,
          transform: `translateY(${interpolate(lightCopyOpacity, [0, 1], [16, 0])}px)`,
        }}
      >
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: '#1A73E8',
            marginBottom: 10,
          }}
        >
          Light Mode · Plain Markdown · Automatic Dreaming
        </div>
        <h1
          style={{
            fontSize: 50,
            fontWeight: 600,
            letterSpacing: '-0.035em',
            lineHeight: 1.05,
            color: '#111827',
          }}
        >
          82.7% LongMemEval. 100% safe abstention.
        </h1>
      </div>
    </AbsoluteFill>
  );
};
