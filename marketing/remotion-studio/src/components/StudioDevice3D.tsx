import React, { useEffect, useState } from 'react';
import { continueRender, delayRender, staticFile } from 'remotion';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

type StudioDevice3DProps = {
  /** Path inside public/, e.g. "screenshots/web-landing-dark.png" */
  src: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  width?: number;
  aspect?: number;
  variant?: 'dark' | 'light';
  opacity?: number;
};

/**
 * True 3D metallic display slab displaying a real captured screenshot texture.
 * Decodes image explicitly, uploads texture to WebGL via gl.initTexture(), and
 * gates Remotion via delayRender/continueRender so frames never capture black planes.
 */
export const StudioDevice3D: React.FC<StudioDevice3DProps> = ({
  src,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  width = 4.2,
  aspect = 16 / 10,
  variant = 'dark',
  opacity = 1,
}) => {
  const height = width / aspect;
  const bezel = 0.085;
  const depth = 0.13;
  const { gl, invalidate } = useThree();
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const [handle] = useState(() => delayRender(`Loading 3D texture: ${src}`));

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'sync';
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => undefined);
        }
        if (!active) return;
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        // Force synchronous upload to GPU before releasing Remotion frame capture
        gl.initTexture(tex);
        setTexture(tex);
        invalidate();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (active) continueRender(handle);
          });
        });
      } catch (err) {
        console.error(`Texture decode error for ${src}`, err);
        if (active) continueRender(handle);
      }
    };
    img.onerror = (err) => {
      console.error(`Failed loading texture ${src}`, err);
      if (active) continueRender(handle);
    };
    img.src = staticFile(src);

    return () => {
      active = false;
    };
  }, [src, handle, gl, invalidate]);

  useEffect(() => {
    return () => {
      if (texture) texture.dispose();
    };
  }, [texture]);

  const chassisColor = variant === 'dark' ? '#171C28' : '#E5E9F0';
  const rimColor = variant === 'dark' ? '#4B5E80' : '#CBD5E1';

  return (
    <group position={position} rotation={rotation}>
      {/* Main metallic chassis slab */}
      <mesh position={[0, 0, -depth / 2]}>
        <boxGeometry args={[width + bezel * 2, height + bezel * 2, depth]} />
        <meshStandardMaterial
          color={chassisColor}
          metalness={variant === 'dark' ? 0.68 : 0.4}
          roughness={variant === 'dark' ? 0.28 : 0.36}
          transparent={opacity < 1}
          opacity={opacity}
        />
      </mesh>

      {/* Subtle front edge bevel highlight ring */}
      <mesh position={[0, 0, -0.008]}>
        <planeGeometry args={[width + bezel * 1.15, height + bezel * 1.15]} />
        <meshBasicMaterial color={rimColor} transparent opacity={0.34 * opacity} />
      </mesh>

      {/* Crisp real screenshot display plane */}
      <mesh position={[0, 0, 0.006]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial
          key={texture ? `tex-${src}` : 'placeholder'}
          map={texture ?? undefined}
          color={texture ? '#FFFFFF' : variant === 'dark' ? '#0D1017' : '#FFFFFF'}
          toneMapped={false}
          transparent={opacity < 1}
          opacity={opacity}
        />
      </mesh>
    </group>
  );
};
