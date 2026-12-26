import React, { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

type CameraRig3DProps = {
  position: [number, number, number];
  lookAt: [number, number, number];
  fov?: number;
};

/**
 * Deterministic Three.js camera rig.
 * Always receives values computed from Remotion's useCurrentFrame() — never real-time useFrame deltas.
 */
export const CameraRig3D: React.FC<CameraRig3DProps> = ({
  position,
  lookAt,
  fov = 38,
}) => {
  const { camera } = useThree();

  useEffect(() => {
    camera.position.set(position[0], position[1], position[2]);
    camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    if ('fov' in camera && typeof (camera as { fov: number }).fov === 'number') {
      const persp = camera as { fov: number; updateProjectionMatrix: () => void };
      if (persp.fov !== fov) {
        persp.fov = fov;
        persp.updateProjectionMatrix();
      }
    }
    camera.updateMatrixWorld();
  }, [camera, position[0], position[1], position[2], lookAt[0], lookAt[1], lookAt[2], fov]);

  return null;
};
