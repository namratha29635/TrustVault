import { useEffect, useRef } from 'react';

// True 3D wireframe polyhedron + depth-projected security nodes rendered smoothly on HTML5 Canvas
export default function VaultBackground3D({ subtle = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    // Track pointer tilt for subtle 3D parallax
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
    const handleMove = (e) => {
      pointer.targetX = (e.clientX / Math.max(1, width) - 0.5) * 0.45;
      pointer.targetY = (e.clientY / Math.max(1, height) - 0.5) * 0.45;
    };
    window.addEventListener('mousemove', handleMove, { passive: true });

    // Golden ratio icosahedron vertices (central 3D vault lattice)
    const phi = (1 + Math.sqrt(5)) / 2;
    const rawVertices = [
      [-1, phi, 0],
      [1, phi, 0],
      [-1, -phi, 0],
      [1, -phi, 0],
      [0, -1, phi],
      [0, 1, phi],
      [0, -1, -phi],
      [0, 1, -phi],
      [phi, 0, -1],
      [phi, 0, 1],
      [-phi, 0, -1],
      [-phi, 0, 1],
    ].map(([x, y, z]) => {
      const len = Math.hypot(x, y, z);
      return { x: x / len, y: y / len, z: z / len };
    });

    const edges = [
      [0, 11], [0, 5], [0, 1], [0, 7], [0, 10],
      [1, 5], [5, 11], [11, 10], [10, 7], [7, 1],
      [3, 9], [3, 4], [3, 2], [3, 6], [3, 8],
      [4, 9], [9, 8], [8, 6], [6, 2], [2, 4],
      [1, 9], [5, 4], [11, 2], [10, 6], [7, 8],
      [1, 8], [5, 9], [11, 4], [10, 2], [7, 6],
    ];

    // 3D drifting node cloud
    const particleCount = subtle ? 36 : 64;
    const particles = Array.from({ length: particleCount }, (_, i) => {
      const angle = (i / particleCount) * Math.PI * 2;
      const spread = 240 + (i % 7) * 58;
      return {
        x: Math.cos(angle * 3) * spread,
        y: ((i * 73) % 520) - 260,
        z: Math.sin(angle * 2) * spread,
        vx: ((i % 5) - 2) * 0.14,
        vy: (((i + 2) % 5) - 2) * 0.11,
        vz: (((i + 3) % 5) - 2) * 0.12,
        r: 1.5 + (i % 3) * 0.8,
      };
    });

    function rotate3D(p, rx, ry) {
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;

      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const y2 = p.y * cosX - z1 * sinX;
      const z2 = p.y * sinX + z1 * cosX;

      return { x: x1, y: y2, z: z2 };
    }

    function project(p, cx, cy, fov = 560, dist = 520) {
      const scale = fov / Math.max(80, fov + dist + p.z);
      return {
        x: cx + p.x * scale,
        y: cy + p.y * scale,
        scale,
        z: p.z,
      };
    }

    let angleY = 0.4;
    let angleX = 0.25;
    let rafId = 0;

    function drawFrame() {
      ctx.clearRect(0, 0, width, height);

      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.y += (pointer.targetY - pointer.y) * 0.06;

      if (!prefersReduced) {
        angleY += 0.0028;
        angleX += 0.0014;
      }

      const cx = width * 0.5;
      const cy = height * (subtle ? 0.5 : 0.44);
      const polyRadius = Math.min(width, height) * (subtle ? 0.28 : 0.32);

      // Draw drifting 3D node mesh
      const projectedParticles = [];
      for (const p of particles) {
        if (!prefersReduced) {
          p.x += p.vx;
          p.y += p.vy;
          p.z += p.vz;
          if (Math.abs(p.x) > 540) p.vx *= -1;
          if (Math.abs(p.y) > 340) p.vy *= -1;
          if (Math.abs(p.z) > 540) p.vz *= -1;
        }
        const rot = rotate3D(p, pointer.y * 0.6, angleY * 0.45 + pointer.x * 0.6);
        const proj = project(rot, cx, cy, 640, 480);
        projectedParticles.push(proj);
      }

      const lineBaseAlpha = subtle ? 0.07 : 0.16;
      for (let i = 0; i < projectedParticles.length; i++) {
        const a = projectedParticles[i];
        for (let j = i + 1; j < projectedParticles.length; j++) {
          const b = projectedParticles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 14500) {
            const alpha = (1 - d2 / 14500) * lineBaseAlpha;
            ctx.strokeStyle = subtle
              ? `rgba(37, 99, 235, ${alpha})`
              : `rgba(56, 189, 248, ${alpha})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        const nodeAlpha = subtle ? 0.18 : 0.48;
        ctx.fillStyle = subtle
          ? `rgba(37, 99, 235, ${nodeAlpha})`
          : `rgba(147, 197, 253, ${nodeAlpha})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, Math.max(1, particles[i].r * a.scale * 1.4), 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw 3D central rotating icosahedron lattice
      const rx = angleX + pointer.y;
      const ry = angleY + pointer.x;
      const projVerts = rawVertices.map((v) => {
        const scaled = { x: v.x * polyRadius, y: v.y * polyRadius, z: v.z * polyRadius };
        const rot = rotate3D(scaled, rx, ry);
        return project(rot, cx, cy, 620, 420);
      });

      ctx.strokeStyle = subtle ? 'rgba(29, 78, 216, 0.09)' : 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = subtle ? 1 : 1.3;
      for (const [i, j] of edges) {
        const a = projVerts[i];
        const b = projVerts[j];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      for (const v of projVerts) {
        ctx.fillStyle = subtle ? 'rgba(29, 78, 216, 0.16)' : 'rgba(96, 165, 250, 0.55)';
        ctx.beginPath();
        ctx.arc(v.x, v.y, subtle ? 2.2 : 3.4 * v.scale, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    drawFrame();

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [subtle]);

  return (
    <div className={`vault-bg-3d ${subtle ? 'vault-bg-subtle' : 'vault-bg-immersive'}`} aria-hidden="true">
      <div className="vault-perspective-floor" />
      <canvas ref={canvasRef} className="vault-canvas-3d" />
    </div>
  );
}
