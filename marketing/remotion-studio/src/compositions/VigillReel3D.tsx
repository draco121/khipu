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

/**
 * 9:16 Vertical True 3D React Three Fiber Showcase Template for Reels / Shorts / X.
 */
export const VigillReel3D: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  const camX = interpolate(frame, [0, 90, 179], [-1.05, 0.15, 0.9], {
    easing: Easing.inOut(Easing.cubic),
  });
  const camY = interpolate(frame, [0, 90, 179], [0.55, 0.1, -0.25], {
    easing: Easing.inOut(Easing.cubic),
  });
  const camZ = interpolate(frame, [0, 90, 179], [11.8, 10.6, 11.2], {
    easing: Easing.inOut(Easing.cubic),
  });

  const bobA = Math.sin((frame / 30) * 1.5) * 0.1;
  const bobB = Math.cos((frame / 30) * 1.3) * 0.1;

  return (
    <AbsoluteFill style={{ backgroundColor: '#0E1117' }}>
      <VigillShaderPlane theme={0} mode={0.4} calm={0.5} />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(10,13,20,0.28) 0%, rgba(10,13,20,0.74) 100%)',
        }}
      />

      <ThreeCanvas
        width={width}
        height={height}
        gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
        camera={{ fov: 40, near: 0.1, far: 100, position: [-1.35, 0.85, 8.8] }}
        style={{ position: 'absolute', inset: 0 }}
      >
        <CameraRig3D position={[camX, camY, camZ]} lookAt={[0, 0.1, 0]} fov={40} />
        <ambientLight intensity={0.85} />
        <directionalLight position={[5, 8, 9]} intensity={1.2} color="#FFF8F0" />
        <pointLight position={[-3, 2, 6]} intensity={2.0} distance={16} color="#4285F4" />

        <StudioDevice3D
          src="screenshots/cli-brief-recall-dark.png"
          position={[-0.15, 0.92 + bobA, 0.35]}
          rotation={[0.06, 0.22, -0.025]}
          width={3.65}
          variant="dark"
        />
        <StudioDevice3D
          src="screenshots/web-benchmarks-light.png"
          position={[0.25, -1.25 + bobB, -0.3]}
          rotation={[-0.08, -0.18, 0.02]}
          width={3.45}
          variant="light"
        />
      </ThreeCanvas>

      {/* Top safe-zone hook */}
      <div
        style={{
          position: 'absolute',
          top: 132,
          left: 64,
          right: 64,
          textAlign: 'center',
        }}
      >
        <div
          className="mono"
          style={{
            display: 'inline-block',
            fontSize: 22,
            fontWeight: 600,
            color: '#8AB4F8',
            background: 'rgba(66,133,244,0.14)',
            border: '1px solid rgba(138,180,248,0.34)',
            padding: '10px 24px',
            borderRadius: 999,
            marginBottom: 24,
          }}
        >
          31 MB RAM · 39 ms recall
        </div>
        <h1
          style={{
            fontSize: 78,
            fontWeight: 700,
            letterSpacing: '-0.04em',
            lineHeight: 1.03,
            color: '#FFFFFF',
          }}
        >
          Switch AI tools.
          <br />
          <span style={{ color: '#8AB4F8' }}>Keep every decision.</span>
        </h1>
      </div>

      {/* Bottom safe-zone CTA */}
      <div
        style={{
          position: 'absolute',
          bottom: 140,
          left: 64,
          right: 64,
          textAlign: 'center',
        }}
      >
        <div
          className="mono"
          style={{
            display: 'inline-block',
            fontSize: 26,
            color: '#FFFFFF',
            background: 'rgba(14,17,23,0.88)',
            border: '1px solid rgba(138,180,248,0.35)',
            padding: '16px 32px',
            borderRadius: 16,
          }}
        >
          vigill.dev · Starter $0 forever
        </div>
      </div>
    </AbsoluteFill>
  );
};
