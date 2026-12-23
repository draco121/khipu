import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

function makeBrutalBlock(w, h, d, fillHex, edgeHex = 0x0d0d0d) {
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshBasicMaterial({ color: fillHex });
  const mesh = new THREE.Mesh(geo, mat);
  const edgeGeo = new THREE.EdgesGeometry(geo);
  const edgeMat = new THREE.LineBasicMaterial({ color: edgeHex });
  const edges = new THREE.LineSegments(edgeGeo, edgeMat);
  edges.scale.setScalar(1.002);
  group.add(mesh);
  group.add(edges);
  // Crisp Neo-Brutalist hard offset silhouette shadow behind the block
  const shGeo = new THREE.BoxGeometry(w, h, d);
  const shMat = new THREE.MeshBasicMaterial({ color: 0x0d0d0d });
  const shMesh = new THREE.Mesh(shGeo, shMat);
  shMesh.position.set(0.14, -0.14, -0.18);
  group.add(shMesh);
  return group;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Full-viewport Neo-Brutalist axonometric 3D backdrop bleeding across the entire
 * landing page on warm drafting paper (#F4F1EA). Recreates the Claude Code ->
 * Vigill AST Relay -> Cursor demo live as the user scrolls, and morphs the
 * perimeter vault frames when toggling Personal Draft vs Verified Decision.
 */
export default function BrutalistBackdropWorld({
  scrollProgressRef,
  demoBeat = 0,
  vaultMode = 'verified',
  handoffPulse = 0,
}) {
  const containerRef = useRef(null);
  const [fallback, setFallback] = useState(false);

  const stateRef = useRef({ demoBeat, vaultMode, pulseAge: 99, lastPulse: handoffPulse });
  useEffect(() => {
    stateRef.current.demoBeat = demoBeat;
    stateRef.current.vaultMode = vaultMode;
    if (handoffPulse !== stateRef.current.lastPulse) {
      stateRef.current.lastPulse = handoffPulse;
      stateRef.current.pulseAge = 0;
    }
  }, [demoBeat, vaultMode, handoffPulse]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof window === 'undefined') return undefined;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallback(true);
      return undefined;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      40,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      80
    );
    camera.position.set(0, 0.2, 14.5);

    const world = new THREE.Group();
    scene.add(world);

    // ------------------------------------------------------------------
    // 1. Hero & Perimeter Architectural Monolith Blocks (outer edges only!)
    // ------------------------------------------------------------------
    const heroLeft = new THREE.Group();
    const hl1 = makeBrutalBlock(1.4, 2.2, 0.8, 0xff5a1f);
    hl1.position.set(-7.6, 1.8, -1.2);
    const hl2 = makeBrutalBlock(1.0, 1.0, 0.8, 0xffd600);
    hl2.position.set(-6.3, -1.6, -0.4);
    const hl3 = makeBrutalBlock(1.8, 0.8, 0.6, 0xffffff);
    hl3.position.set(-8.1, -0.3, 0.2);
    heroLeft.add(hl1, hl2, hl3);

    const heroRight = new THREE.Group();
    const hr1 = makeBrutalBlock(1.45, 2.1, 0.8, 0x1d4ed8);
    hr1.position.set(7.7, 1.5, -1.1);
    const hr2 = makeBrutalBlock(1.15, 1.15, 0.7, 0x22c55e);
    hr2.position.set(6.5, -1.9, -0.2);
    const hr3 = makeBrutalBlock(1.6, 0.75, 0.6, 0xffffff);
    hr3.position.set(8.2, -0.5, 0.4);
    heroRight.add(hr1, hr2, hr3);
    world.add(heroLeft, heroRight);

    // ------------------------------------------------------------------
    // 2. Recreated Demo Scrollytelling Relay (Claude -> Vigill -> Cursor!)
    // ------------------------------------------------------------------
    const demoGroup = new THREE.Group();

    // Sweeping horizontal relay cord track connecting left (Claude) & right (Cursor)
    const trackCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-8.4, 2.6, -2.5),
      new THREE.Vector3(-4.2, 1.8, -2.2),
      new THREE.Vector3(0.0, 0.0, -2.0),
      new THREE.Vector3(4.2, -1.8, -2.2),
      new THREE.Vector3(8.4, -2.6, -2.5),
    ]);
    const trackGeo = new THREE.TubeGeometry(trackCurve, 64, 0.08, 6, false);
    const trackMat = new THREE.MeshBasicMaterial({ color: 0x0d0d0d });
    const trackMesh = new THREE.Mesh(trackGeo, trackMat);
    demoGroup.add(trackMesh);

    // 3 static architectural AST knot markers along the cord
    const knotSpecs = [
      { t: 0.20, color: 0xff5a1f },
      { t: 0.50, color: 0xffd600 },
      { t: 0.80, color: 0x12804a },
    ];
    knotSpecs.forEach(({ t, color }) => {
      const p = trackCurve.getPointAt(t);
      const k = makeBrutalBlock(0.55, 0.55, 0.55, color);
      k.position.copy(p);
      k.rotation.set(0.4, 0.6, 0.2);
      demoGroup.add(k);
    });

    // Traveling Vigill memory packet prism (syncs order_id rule left -> right on scroll!)
    const packet = makeBrutalBlock(0.95, 0.62, 0.62, 0xffd600);
    demoGroup.add(packet);

    // Rejected dead-end crimson block (kicked off-axis away from Cursor!)
    const deadEndBlock = makeBrutalBlock(0.75, 0.75, 0.75, 0xdc2626);
    demoGroup.add(deadEndBlock);

    // Twin left/right frame markers
    const claudeNode = makeBrutalBlock(1.3, 1.3, 0.5, 0xff5a1f);
    claudeNode.position.set(-8.6, 2.7, -2.3);
    const cursorNode = makeBrutalBlock(1.3, 1.3, 0.5, 0x22c55e);
    cursorNode.position.set(8.6, -2.7, -2.3);
    demoGroup.add(claudeNode, cursorNode);
    world.add(demoGroup);

    // ------------------------------------------------------------------
    // 3. Vault Framing Brackets (outer viewport margins ONLY — never behind text!)
    //    Draft = wide yellow-tipped brackets; Verified = closer emerald-locked brackets.
    // ------------------------------------------------------------------
    const vaultGroup = new THREE.Group();
    const vaultLeft = makeBrutalBlock(1.05, 4.6, 0.65, 0x111111, 0x0d0d0d);
    const vaultRight = makeBrutalBlock(1.05, 4.6, 0.65, 0x111111, 0x0d0d0d);
    const vaultCapL = makeBrutalBlock(0.55, 0.55, 0.72, 0x12804a);
    const vaultCapR = makeBrutalBlock(0.55, 0.55, 0.72, 0x12804a);
    vaultGroup.add(vaultLeft, vaultRight, vaultCapL, vaultCapR);
    world.add(vaultGroup);

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    let smoothedScroll = scrollProgressRef?.current ?? 0;
    let sealAmt = vaultMode === 'verified' ? 1 : 0;

    function onPointerMove(e) {
      mouse.tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      mouse.ty = -((e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2);
    }

    function onResize() {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }

    let tabVisible = document.visibilityState !== 'hidden';
    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    function onVisibility() {
      tabVisible = document.visibilityState !== 'hidden';
      if (tabVisible && !rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    function renderFrame(elapsed, dt) {
      const sTarget = scrollProgressRef?.current ?? 0;
      smoothedScroll += (sTarget - smoothedScroll) * (prefersReduced ? 1 : 0.1);
      const s = smoothedScroll;

      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;
      stateRef.current.pulseAge = Math.min(99, stateRef.current.pulseAge + dt);
      const pulse = Math.max(0, 1 - stateRef.current.pulseAge * 1.4);

      const t = prefersReduced ? 0 : elapsed;
      const halfW =
        Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) *
        camera.position.z *
        camera.aspect;
      const hidePerimeters = window.innerWidth < 1100 || halfW < 7.5;
      const hideDemo = window.innerWidth < 960 || halfW < 6.5;

      // Subtle architectural parallax on outer container
      world.rotation.y = (prefersReduced ? 0 : mouse.x * 0.045);
      world.rotation.x = (prefersReduced ? 0 : -mouse.y * 0.03);

      // Act 1 Hero perimeter blocks glide outward cleanly as user scrolls into demo
      const heroOut = smoothstep(0.06, 0.24, s);
      heroLeft.visible = !hidePerimeters && heroOut < 0.98;
      heroRight.visible = !hidePerimeters && heroOut < 0.98;
      heroLeft.position.x = -heroOut * 5.2;
      heroLeft.position.y = Math.sin(t * 0.6) * 0.18 + heroOut * 2.4;
      heroRight.position.x = heroOut * 5.2;
      heroRight.position.y = Math.cos(t * 0.55) * 0.18 - heroOut * 2.4;
      hl1.rotation.z = 0.06 + Math.sin(t * 0.4) * 0.04 + pulse * 0.15;
      hr1.rotation.z = -0.05 + Math.cos(t * 0.4) * 0.04 - pulse * 0.15;
      hl2.rotation.set(0.25 + t * 0.25, 0.35 + t * 0.18, 0);
      hr2.rotation.set(0.2 - t * 0.2, -0.3 + t * 0.22, 0);

      // Act 2 Recreated Demo Scrollytelling Relay (exits cleanly BEFORE #vaults heading!)
      const demoIn = smoothstep(0.14, 0.26, s);
      const demoOut = smoothstep(0.45, 0.54, s);
      demoGroup.visible = !hideDemo && demoIn > 0.02 && demoOut < 0.98;
      if (demoGroup.visible) {
        const localProgress = Math.max(0, Math.min(1, (s - 0.16) / 0.30));
        const beatOverride = Math.min(1, Math.max(0, stateRef.current.demoBeat / 3));
        const pNorm = prefersReduced ? beatOverride : Math.max(localProgress, beatOverride * 0.28);

        // Travel memory packet smoothly from Claude (0.04) to Cursor (0.96)
        const pt = trackCurve.getPointAt(Math.max(0.04, Math.min(0.96, 0.06 + pNorm * 0.88)));
        packet.position.copy(pt);
        packet.rotation.set(0.2 + pNorm * 2.4, 0.5 + pNorm * 3.1 + pulse * 0.8, 0.1);
        packet.scale.setScalar(1 + pulse * 0.22);

        // Kick crimson DEAD END block cleanly into the left outer margin, never over central headings
        const rejectAmt = smoothstep(0.16, 0.48, pNorm);
        deadEndBlock.visible = rejectAmt < 0.92;
        deadEndBlock.position.set(
          -7.6 - rejectAmt * 2.8,
          1.4 - rejectAmt * 3.6,
          -1.6 + rejectAmt * 0.4
        );
        deadEndBlock.rotation.set(rejectAmt * 2.4, rejectAmt * 1.6, rejectAmt * 2.9);

        demoGroup.position.y = (1 - demoIn) * -3.5 + demoOut * 6.5;
        demoGroup.rotation.z = Math.sin(t * 0.25) * 0.015;
      }

      // Act 3 Zero-Knowledge Vault Brackets (strictly in outer left/right viewport margins!)
      const vaultIn = smoothstep(0.54, 0.64, s);
      const vaultOut = smoothstep(0.78, 0.86, s);
      vaultGroup.visible = !hidePerimeters && vaultIn > 0.02 && vaultOut < 0.98;
      if (vaultGroup.visible) {
        const sealTarget = stateRef.current.vaultMode === 'verified' ? 1 : 0;
        sealAmt += (sealTarget - sealAmt) * (prefersReduced ? 1 : 0.09);
        const edgeExit = vaultOut * 2.6;
        // Verified sits crisp at outer column edge (8.85); Draft flares wider outward (9.95)
        const jawX = THREE.MathUtils.lerp(9.95, 8.85, sealAmt) + edgeExit;
        vaultLeft.position.set(-jawX, (1 - vaultIn) * -2.2, -1.8);
        vaultRight.position.set(jawX, (1 - vaultIn) * 2.2, -1.8);
        vaultLeft.rotation.z = THREE.MathUtils.lerp(-0.12, 0, sealAmt);
        vaultRight.rotation.z = THREE.MathUtils.lerp(0.12, 0, sealAmt);

        const capHex = sealAmt > 0.5 ? 0x12804a : 0xffd600;
        vaultCapL.position.set(-jawX + 0.58, THREE.MathUtils.lerp(1.75, 0, sealAmt) + (1 - vaultIn) * -1.4, -1.35);
        vaultCapR.position.set(jawX - 0.58, THREE.MathUtils.lerp(-1.75, 0, sealAmt) + (1 - vaultIn) * 1.4, -1.35);
        vaultCapL.rotation.set(0.25 + t * 0.2, 0.35 + t * 0.25, 0);
        vaultCapR.rotation.set(-0.25 - t * 0.2, -0.35 - t * 0.25, 0);
        vaultCapL.children[0].material.color.setHex(capHex);
        vaultCapR.children[0].material.color.setHex(capHex);
      }

      renderer.render(scene, camera);
    }

    function tick(now) {
      if (!tabVisible) {
        rafId = 0;
        return;
      }
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;
      renderFrame((now - startTime) * 0.001, dt);
      rafId = window.requestAnimationFrame(tick);
    }

    renderFrame(0, 0.016);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      scene.traverse((obj) => {
        obj.geometry?.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose?.());
        }
      });
      renderer.dispose();
      if (canvas.parentNode === container) container.removeChild(canvas);
    };
  }, [scrollProgressRef]);

  if (fallback) {
    return (
      <div
        aria-hidden="true"
        className="brutal-paper-grid pointer-events-none fixed inset-0 z-0"
      />
    );
  }

  return (
    <div
      ref={containerRef}
      data-vigill-backdrop="brutalist"
      aria-hidden="true"
      className="brutal-paper-grid pointer-events-none fixed inset-0 z-0"
    />
  );
}
