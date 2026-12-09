import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';

// Bespoke 3D mechanical vault lock & cryptographic cipher dial (zero generic polygon/dot mesh)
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
      pointer.targetX = (e.clientX / Math.max(1, width) - 0.5) * 0.45;
      pointer.targetY = (e.clientY / Math.max(1, height) - 0.5) * 0.38;
    };
    window.addEventListener('mousemove', handleMove, { passive: true });

    // Precompute precision 3D cylindrical vault drum ribs
    const drumRibCount = 16;
    const drumRibs = Array.from({ length: drumRibCount }, (_, i) => {
      const theta = (i / drumRibCount) * Math.PI * 2;
      return { x: Math.cos(theta), z: Math.sin(theta) };
    });

    // Precision outer dial degree ticks
    const tickCount = 36;
    const dialTicks = Array.from({ length: tickCount }, (_, i) => {
      const theta = (i / tickCount) * Math.PI * 2;
      return { cos: Math.cos(theta), sin: Math.sin(theta), major: i % 3 === 0 };
    });

    // Subtle floating hex cipher glyphs (no spiderweb dots)
    const shardTokens = ['0xA7', 'SHA', 'G1', 'G2', 'G3', 'G4', 'G5', 'KEY', 'RBAC', 'AES'];
    const shardCount = subtle ? 14 : 26;
    const shards = Array.from({ length: shardCount }, (_, i) => {
      const angle = (i / shardCount) * Math.PI * 2;
      const radius = 230 + (i % 5) * 72;
      return {
        x: Math.cos(angle * 2) * radius,
        y: ((i * 89) % 480) - 240,
        z: Math.sin(angle * 3) * radius,
        vy: ((i % 3) - 1) * 0.14 || 0.1,
        label: shardTokens[i % shardTokens.length],
        isGold: i % 3 === 0,
      };
    });

    function rotate3D(p, rx, ry, rz = 0) {
      const cosZ = Math.cos(rz);
      const sinZ = Math.sin(rz);
      const x0 = p.x * cosZ - p.y * sinZ;
      const y0 = p.x * sinZ + p.y * cosZ;

      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      const x1 = x0 * cosY - p.z * sinY;
      const z1 = x0 * sinY + p.z * cosY;

      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const y2 = y0 * cosX - z1 * sinX;
      const z2 = y0 * sinX + z1 * cosX;

      return { x: x1, y: y2, z: z2 };
    }

    function project(p, cx, cy, fov = 660, dist = 480) {
      const scale = fov / Math.max(100, fov + dist + p.z);
      return {
        x: cx + p.x * scale,
        y: cy + p.y * scale,
        scale,
        z: p.z,
      };
    }

    function drawSegmentedRing({
      cx,
      cy,
      radius,
      segments,
      arcSpan,
      tiltX,
      tiltY,
      spin,
      color,
      lineWidth,
    }) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      for (let s = 0; s < segments; s++) {
        const start = spin + (s / segments) * Math.PI * 2;
        const end = start + arcSpan;
        const steps = 12;
        ctx.beginPath();
        for (let k = 0; k <= steps; k++) {
          const theta = start + (k / steps) * (end - start);
          const pt3 = rotate3D(
            { x: Math.cos(theta) * radius, y: Math.sin(theta) * radius, z: 0 },
            tiltX,
            tiltY
          );
          const p2 = project(pt3, cx, cy);
          if (k === 0) ctx.moveTo(p2.x, p2.y);
          else ctx.lineTo(p2.x, p2.y);
        }
        ctx.stroke();
      }
    }

    let spinA = 0.25;
    let spinB = -0.6;
    let rafId = 0;

    function drawFrame() {
      const isDark = themeRef.current === 'dark';
      ctx.clearRect(0, 0, width, height);

      pointer.x += (pointer.targetX - pointer.x) * 0.06;
      pointer.y += (pointer.targetY - pointer.y) * 0.06;

      if (!prefersReduced) {
        spinA += 0.0024;
        spinB -= 0.0018;
      }

      const cx = width * (subtle ? 0.54 : 0.56);
      const cy = height * (subtle ? 0.48 : 0.44);
      const baseR = Math.min(width, height) * (subtle ? 0.28 : 0.36);

      const emeraldRgb = isDark ? '20, 184, 166' : '15, 118, 110';
      const brassRgb = isDark ? '245, 158, 11' : '180, 83, 9';
      const mutedRgb = isDark ? '148, 163, 154' : '87, 91, 86';

      const tiltX = 0.58 + pointer.y * 0.7;
      const tiltY = -0.32 + pointer.x * 0.8;

      // 1. Subtle drifting hex cipher coordinates in deep Z parallax
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      for (const s of shards) {
        if (!prefersReduced) {
          s.y += s.vy;
          if (Math.abs(s.y) > 260) s.vy *= -1;
        }
        const rot = rotate3D(s, pointer.y * 0.35, spinA * 0.35 + pointer.x * 0.35);
        const p2 = project(rot, cx, cy, 680, 520);
        const alpha = subtle
          ? isDark
            ? 0.14
            : 0.12
          : isDark
            ? 0.34 * p2.scale
            : 0.28 * p2.scale;
        ctx.fillStyle = `rgba(${s.isGold ? brassRgb : emeraldRgb}, ${Math.min(0.45, alpha)})`;
        ctx.fillRect(p2.x - 2, p2.y - 2, 4, 4);
        if (!subtle) {
          ctx.fillText(s.label, p2.x + 8, p2.y + 3);
        }
      }

      // 2. Outer calibrated bank-vault dial with 36 precision tick marks
      const dialR = baseR * 1.18;
      for (const t of dialTicks) {
        const innerLen = t.major ? dialR * 0.91 : dialR * 0.955;
        const angle = spinA * 0.45;
        const c = t.cos * Math.cos(angle) - t.sin * Math.sin(angle);
        const s = t.cos * Math.sin(angle) + t.sin * Math.cos(angle);
        const pIn = project(rotate3D({ x: c * innerLen, y: s * innerLen, z: 0 }, tiltX, tiltY), cx, cy);
        const pOut = project(rotate3D({ x: c * dialR, y: s * dialR, z: 0 }, tiltX, tiltY), cx, cy);
        ctx.strokeStyle = t.major
          ? `rgba(${brassRgb}, ${subtle ? 0.18 : isDark ? 0.45 : 0.34})`
          : `rgba(${mutedRgb}, ${subtle ? 0.1 : isDark ? 0.24 : 0.18})`;
        ctx.lineWidth = t.major ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(pIn.x, pIn.y);
        ctx.lineTo(pOut.x, pOut.y);
        ctx.stroke();
      }

      // 3. Concentric segmented mechanical vault tumblers
      drawSegmentedRing({
        cx,
        cy,
        radius: baseR * 0.96,
        segments: 6,
        arcSpan: 0.72,
        tiltX,
        tiltY,
        spin: spinA,
        color: `rgba(${emeraldRgb}, ${subtle ? 0.16 : isDark ? 0.42 : 0.3})`,
        lineWidth: subtle ? 1.5 : 2.6,
      });

      drawSegmentedRing({
        cx,
        cy,
        radius: baseR * 0.76,
        segments: 4,
        arcSpan: 1.05,
        tiltX: tiltX - 0.35,
        tiltY: tiltY + 0.42,
        spin: spinB * 1.25,
        color: `rgba(${brassRgb}, ${subtle ? 0.14 : isDark ? 0.38 : 0.28})`,
        lineWidth: subtle ? 1.3 : 2.2,
      });

      drawSegmentedRing({
        cx,
        cy,
        radius: baseR * 0.56,
        segments: 3,
        arcSpan: 1.4,
        tiltX: -tiltX * 0.7,
        tiltY: tiltY * 1.15,
        spin: spinA * 1.6,
        color: `rgba(${emeraldRgb}, ${subtle ? 0.18 : isDark ? 0.48 : 0.32})`,
        lineWidth: subtle ? 1.2 : 2,
      });

      // 4. Inner 3D Cipher Lock Cylinder (vertical struts rotating in Z-depth)
      const cylR = baseR * 0.34;
      const cylHalfH = baseR * 0.24;
      for (const rib of drumRibs) {
        const top3 = rotate3D(
          { x: rib.x * cylR, y: -cylHalfH, z: rib.z * cylR },
          tiltX * 0.65,
          spinB * 1.4 + pointer.x
        );
        const bot3 = rotate3D(
          { x: rib.x * cylR, y: cylHalfH, z: rib.z * cylR },
          tiltX * 0.65,
          spinB * 1.4 + pointer.x
        );
        const pTop = project(top3, cx, cy);
        const pBot = project(bot3, cx, cy);
        const depthAlpha = (pTop.scale - 0.5) * (subtle ? 0.25 : 0.55);
        ctx.strokeStyle = `rgba(${emeraldRgb}, ${Math.max(0.06, Math.min(0.45, depthAlpha))})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(pTop.x, pTop.y);
        ctx.lineTo(pBot.x, pBot.y);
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
