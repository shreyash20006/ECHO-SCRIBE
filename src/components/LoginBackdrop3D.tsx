import { useEffect, useRef } from 'react';

type Vec3 = [number, number, number];

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  lime: boolean;
}

const CUBE_VERTS: Vec3[] = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
];
const CUBE_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const OCTA_VERTS: Vec3[] = [
  [0, 1.35, 0], [0, -1.35, 0],
  [1, 0, 0], [-1, 0, 0],
  [0, 0, 1], [0, 0, -1],
];
const OCTA_EDGES: Array<[number, number]> = [
  [0, 2], [0, 3], [0, 4], [0, 5],
  [1, 2], [1, 3], [1, 4], [1, 5],
  [2, 4], [4, 3], [3, 5], [5, 2],
];

const SHEET_VERTS: Vec3[] = [
  [-0.95, -1.25, 0], [0.95, -1.25, 0], [0.95, 1.25, 0], [-0.95, 1.25, 0],
  [-0.62, -0.75, 0], [0.62, -0.75, 0],
  [-0.62, -0.35, 0], [0.45, -0.35, 0],
  [-0.62, 0.05, 0], [0.58, 0.05, 0],
  [-0.62, 0.45, 0], [0.25, 0.45, 0],
];
const SHEET_EDGES: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [6, 7], [8, 9], [10, 11],
];

function rotatePoint(p: Vec3, ax: number, ay: number, az: number): Vec3 {
  let [x, y, z] = p;
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const y1 = y * cx - z * sx;
  const z1 = y * sx + z * cx;
  y = y1;
  z = z1;

  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const x2 = x * cy + z * sy;
  const z2 = -x * sy + z * cy;
  x = x2;
  z = z2;

  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const x3 = x * cz - y * sz;
  const y3 = x * sz + y * cz;
  return [x3, y3, z];
}

export function LoginBackdrop3D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    let targetMx = 0;
    let targetMy = 0;
    let mx = 0;
    let my = 0;

    const particles: Particle[] = Array.from({ length: 54 }, (_, i) => ({
      x: Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * 1600 - 800,
      y: Math.abs((Math.sin(i * 78.233) * 19283.4123) % 1) * 1000 - 500,
      z: ((i / 54) * 900) - 450,
      vx: ((i % 7) - 3) * 0.08,
      vy: ((i % 5) - 2) * 0.07,
      vz: 0.12 + (i % 4) * 0.06,
      r: i % 5 === 0 ? 2.8 : 1.7,
      lime: i % 3 === 0,
    }));

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const project = (x: number, y: number, z: number, cx: number, cy: number) => {
      const fov = 720;
      const depth = z + 820;
      if (depth <= 20) return null;
      const scale = fov / depth;
      return {
        x: cx + x * scale,
        y: cy + y * scale,
        scale,
      };
    };

    const drawWireframe = (
      verts: Vec3[],
      edges: Array<[number, number]>,
      origin: Vec3,
      rot: Vec3,
      size: number,
      stroke: string,
      vertexColor: string,
      lineWidth: number,
      cx: number,
      cy: number,
    ) => {
      const projected = verts.map(v => {
        const r = rotatePoint([v[0] * size, v[1] * size, v[2] * size], rot[0], rot[1], rot[2]);
        return project(r[0] + origin[0], r[1] + origin[1], r[2] + origin[2], cx, cy);
      });

      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (const [a, b] of edges) {
        const pa = projected[a];
        const pb = projected[b];
        if (!pa || !pb) continue;
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();

      ctx.fillStyle = vertexColor;
      for (let i = 0; i < Math.min(8, projected.length); i++) {
        const p = projected[i];
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.4, 2.4 * p.scale), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawRing = (
      radius: number,
      origin: Vec3,
      rot: Vec3,
      stroke: string,
      cx: number,
      cy: number,
    ) => {
      const segs = 64;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= segs; i++) {
        const theta = (i / segs) * Math.PI * 2;
        const r = rotatePoint([Math.cos(theta) * radius, 0, Math.sin(theta) * radius], rot[0], rot[1], rot[2]);
        const p = project(r[0] + origin[0], r[1] + origin[1], r[2] + origin[2], cx, cy);
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.stroke();
    };

    const drawFrame = (ms: number) => {
      const t = ms * 0.001;
      mx += (targetMx - mx) * 0.05;
      my += (targetMy - my) * 0.05;

      // Deep studio background + volumetric lime aura
      ctx.fillStyle = '#090a09';
      ctx.fillRect(0, 0, width, height);

      const g1x = width * (0.36 + mx * 0.05) + Math.sin(t * 0.35) * 40;
      const g1y = height * (0.48 + my * 0.05) + Math.cos(t * 0.28) * 32;
      const g1 = ctx.createRadialGradient(g1x, g1y, 20, g1x, g1y, Math.max(width, height) * 0.56);
      g1.addColorStop(0, 'rgba(182, 242, 13, 0.16)');
      g1.addColorStop(0.38, 'rgba(116, 160, 12, 0.06)');
      g1.addColorStop(1, 'rgba(9, 10, 9, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const g2x = width * (0.78 - mx * 0.03);
      const g2y = height * (0.24 - my * 0.04);
      const g2 = ctx.createRadialGradient(g2x, g2y, 10, g2x, g2y, Math.max(width, height) * 0.42);
      g2.addColorStop(0, 'rgba(182, 242, 13, 0.09)');
      g2.addColorStop(1, 'rgba(9, 10, 9, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);

      // Center focal point biased toward open left/center desktop area
      const cx = width > 980 ? width * 0.44 + mx * 28 : width * 0.5;
      const cy = height * 0.5 + my * 18;

      // Subtle perspective horizon grid
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.lineWidth = 1;
      const gridY = height * 0.82;
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 28, gridY - 90);
        ctx.lineTo(cx + i * 165, height + 40);
        ctx.stroke();
      }
      for (let r = 0; r < 5; r++) {
        const y = gridY - 70 + r * 38;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Drifting 3D constellation particles & links
      const projParticles: Array<{ x: number; y: number; scale: number; lime: boolean; r: number }> = [];
      for (const p of particles) {
        if (!reduceMotion) {
          p.x += p.vx;
          p.y += p.vy;
          p.z += p.vz;
          if (p.z > 450) p.z = -450;
          if (p.x > 820) p.x = -820;
          if (p.x < -820) p.x = 820;
          if (p.y > 520) p.y = -520;
          if (p.y < -520) p.y = 520;
        }
        const pr = project(p.x - mx * 45, p.y - my * 30, p.z, cx, cy);
        if (pr) projParticles.push({ ...pr, lime: p.lime, r: p.r });
      }

      for (let i = 0; i < projParticles.length; i++) {
        const a = projParticles[i];
        for (let j = i + 1; j < projParticles.length; j++) {
          const b = projParticles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 130) {
            const alpha = (1 - dist / 130) * 0.16;
            ctx.strokeStyle = (a.lime || b.lime)
              ? `rgba(182, 242, 13, ${alpha.toFixed(3)})`
              : `rgba(245, 245, 240, ${(alpha * 0.6).toFixed(3)})`;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      for (const p of projParticles) {
        ctx.fillStyle = p.lime ? 'rgba(182, 242, 13, 0.72)' : 'rgba(245, 245, 240, 0.42)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, p.r * p.scale), 0, Math.PI * 2);
        ctx.fill();
      }

      // Hero 3D orbital rings
      const orbScale = Math.min(width, height) * 0.36;
      drawRing(orbScale * 0.95, [0, -10, 40], [0.42 + my * 0.12, t * 0.12, 0.2], 'rgba(182, 242, 13, 0.24)', cx, cy);
      drawRing(orbScale * 0.68, [0, -10, 40], [1.18 + my * 0.1, -t * 0.18, -0.35], 'rgba(245, 245, 240, 0.12)', cx, cy);

      // Sculpture 1: Main rotating octahedron crystal (center-left depth)
      const s1 = Math.min(130, Math.max(76, width * 0.088));
      drawWireframe(
        OCTA_VERTS,
        OCTA_EDGES,
        [-40 + Math.sin(t * 0.6) * 14, -22 + Math.cos(t * 0.5) * 16, 0],
        [0.35 + t * 0.26 + my * 0.4, t * 0.38 + mx * 0.5, t * 0.12],
        s1,
        'rgba(182, 242, 13, 0.48)',
        'rgba(245, 245, 240, 0.78)',
        1.4,
        cx,
        cy,
      );

      // Sculpture 2: Floating wireframe cube node (upper center)
      drawWireframe(
        CUBE_VERTS,
        CUBE_EDGES,
        [210 + Math.cos(t * 0.5) * 18, -155 + Math.sin(t * 0.45) * 14, -90],
        [-t * 0.22 + my * 0.3, t * 0.3 + mx * 0.35, 0.4],
        Math.min(64, Math.max(42, width * 0.045)),
        'rgba(245, 245, 240, 0.24)',
        'rgba(182, 242, 13, 0.7)',
        1.1,
        cx,
        cy,
      );

      // Sculpture 3: Floating 3D notebook/manual wireframe slab (lower center)
      drawWireframe(
        SHEET_VERTS,
        SHEET_EDGES,
        [150 + Math.sin(t * 0.42) * 16, 150 + Math.cos(t * 0.38) * 12, -30],
        [0.28 + Math.sin(t * 0.3) * 0.14 + my * 0.2, -0.42 + t * 0.24 + mx * 0.3, -0.18],
        Math.min(72, Math.max(48, width * 0.052)),
        'rgba(182, 242, 13, 0.34)',
        'rgba(182, 242, 13, 0.6)',
        1.2,
        cx,
        cy,
      );

      if (!reduceMotion) {
        raf = window.requestAnimationFrame(drawFrame);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      targetMx = (e.clientX / Math.max(1, width) - 0.5) * 2;
      targetMy = (e.clientY / Math.max(1, height) - 0.5) * 2;
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    raf = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="echo-login-3d-canvas"
      aria-hidden="true"
    />
  );
}
