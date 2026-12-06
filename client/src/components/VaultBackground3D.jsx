import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';

// TrustVault-tailored 3D engine: dual counter-rotating icosahedron perimeter + octahedron vault core + orbital security ring
export default function VaultBackground3D({ subtle = false }) {
  const canvasRef = useRef(null);
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;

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

    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
    const handleMove = (e) => {
      pointer.targetX = (e.clientX / Math.max(1, width) - 0.5) * 0.52;
      pointer.targetY = (e.clientY / Math.max(1, height) - 0.5) * 0.45;
    };
    window.addEventListener('mousemove', handleMove, { passive: true });

    // Outer perimeter: icosahedron (zero-trust boundary)
    const phi = (1 + Math.sqrt(5)) / 2;
    const icoVertices = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
    ].map(([x, y, z]) => {
      const len = Math.hypot(x, y, z);
      return { x: x / len, y: y / len, z: z / len };
    });

    const icoEdges = [
      [0, 11], [0, 5], [0, 1], [0, 7], [0, 10],
      [1, 5], [5, 11], [11, 10], [10, 7], [7, 1],
      [3, 9], [3, 4], [3, 2], [3, 6], [3, 8],
      [4, 9], [9, 8], [8, 6], [6, 2], [2, 4],
      [1, 9], [5, 4], [11, 2], [10, 6], [7, 8],
      [1, 8], [5, 9], [11, 4], [10, 2], [7, 6],
    ];

    // Inner encrypted core: octahedron shield diamond
    const octVertices = [
      { x: 0, y: 1, z: 0 },
      { x: 0, y: -1, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: -1, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: -1 },
    ];
    const octEdges = [
      [0, 2], [0, 3], [0, 4], [0, 5],
      [1, 2], [1, 3], [1, 4], [1, 5],
      [2, 4], [4, 3], [3, 5], [5, 2],
    ];

    // Orbital ring points tilted in 3D space
    const ringSegments = 28;
    const ringPoints = Array.from({ length: ringSegments }, (_, i) => {
      const theta = (i / ringSegments) * Math.PI * 2;
      return { x: Math.cos(theta), y: 0, z: Math.sin(theta) };
    });

    // Drifting encrypted packet cloud
    const particleCount = subtle ? 34 : 62;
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

    function project(p, cx, cy, fov = 560, dist = 500) {
      const scale = fov / Math.max(80, fov + dist + p.z);
      return {
        x: cx + p.x * scale,
        y: cy + p.y * scale,
        scale,
        z: p.z,
      };
    }

    let angleY = 0.45;
    let angleX = 0.28;
    let rafId = 0;

    function drawFrame() {
      const isDark = themeRef.current === 'dark';
      ctx.clearRect(0, 0, width, height);

      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.y += (pointer.targetY - pointer.y) * 0.06;

      if (!prefersReduced) {
        angleY += 0.0028;
        angleX += 0.0013;
      }

      const cx = width * 0.5;
      const cy = height * (subtle ? 0.5 : 0.45);
      const polyRadius = Math.min(width, height) * (subtle ? 0.27 : 0.34);

      // 1. Drifting 3D encrypted packet cloud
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
        projectedParticles.push(project(rot, cx, cy, 640, 480));
      }

      const lineBaseAlpha = subtle ? (isDark ? 0.12 : 0.08) : (isDark ? 0.2 : 0.15);
      const nodeBaseAlpha = subtle ? (isDark ? 0.3 : 0.2) : (isDark ? 0.58 : 0.45);
      const rgbLine = isDark ? '56, 189, 248' : '29, 78, 216';
      const rgbNode = isDark ? '147, 197, 253' : '2, 132, 199';

      for (let i = 0; i < projectedParticles.length; i++) {
        const a = projectedParticles[i];
        for (let j = i + 1; j < projectedParticles.length; j++) {
          const b = projectedParticles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 14500) {
            const alpha = (1 - d2 / 14500) * lineBaseAlpha;
            ctx.strokeStyle = `rgba(${rgbLine}, ${alpha})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        ctx.fillStyle = `rgba(${rgbNode}, ${nodeBaseAlpha})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, Math.max(1, particles[i].r * a.scale * 1.4), 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Orbital Trust Perimeter Ring
      const ringRadius = polyRadius * 1.24;
      const ringProj = ringPoints.map((pt) => {
        const scaled = { x: pt.x * ringRadius, y: pt.y * ringRadius, z: pt.z * ringRadius };
        const rot = rotate3D(scaled, 0.55 + pointer.y * 0.8, angleY * 0.7 + pointer.x);
        return project(rot, cx, cy, 620, 420);
      });
      ctx.strokeStyle = subtle
        ? isDark
          ? 'rgba(129, 140, 248, 0.16)'
          : 'rgba(37, 99, 235, 0.12)'
        : isDark
          ? 'rgba(129, 140, 248, 0.34)'
          : 'rgba(37, 99, 235, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ringProj.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.stroke();

      // 3. Outer rotating 3D icosahedron (perimeter cage)
      const rx = angleX + pointer.y;
      const ry = angleY + pointer.x;
      const projIco = icoVertices.map((v) => {
        const scaled = { x: v.x * polyRadius, y: v.y * polyRadius, z: v.z * polyRadius };
        return project(rotate3D(scaled, rx, ry), cx, cy, 620, 420);
      });

      ctx.strokeStyle = subtle
        ? isDark
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(29, 78, 216, 0.11)'
        : isDark
          ? 'rgba(56, 189, 248, 0.28)'
          : 'rgba(29, 78, 216, 0.22)';
      ctx.lineWidth = subtle ? 1 : 1.35;
      for (const [i, j] of icoEdges) {
        ctx.beginPath();
        ctx.moveTo(projIco[i].x, projIco[i].y);
        ctx.lineTo(projIco[j].x, projIco[j].y);
        ctx.stroke();
      }
      for (const v of projIco) {
        ctx.fillStyle = isDark
          ? `rgba(96, 165, 250, ${subtle ? 0.25 : 0.65})`
          : `rgba(29, 78, 216, ${subtle ? 0.2 : 0.48})`;
        ctx.beginPath();
        ctx.arc(v.x, v.y, subtle ? 2.1 : 3.3 * v.scale, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Inner counter-rotating 3D octahedron core (encrypted vault heart)
      const coreRadius = polyRadius * 0.48;
      const projOct = octVertices.map((v) => {
        const scaled = { x: v.x * coreRadius, y: v.y * coreRadius, z: v.z * coreRadius };
        return project(rotate3D(scaled, -rx * 1.15, -ry * 1.35), cx, cy, 620, 420);
      });
      ctx.strokeStyle = subtle
        ? isDark
          ? 'rgba(45, 212, 191, 0.18)'
          : 'rgba(2, 132, 199, 0.14)'
        : isDark
          ? 'rgba(45, 212, 191, 0.42)'
          : 'rgba(2, 132, 199, 0.34)';
      ctx.lineWidth = 1.4;
      for (const [i, j] of octEdges) {
        ctx.beginPath();
        ctx.moveTo(projOct[i].x, projOct[i].y);
        ctx.lineTo(projOct[j].x, projOct[j].y);
        ctx.stroke();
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
    <div
      className={`vault-bg-3d ${subtle ? 'vault-bg-subtle' : 'vault-bg-immersive'}`}
      aria-hidden="true"
    >
      <div className="vault-perspective-floor" />
      <canvas ref={canvasRef} className="vault-canvas-3d" />
    </div>
  );
}
