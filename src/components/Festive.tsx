import { useEffect, useRef } from 'react';
import { useDevice } from '../data';
import { isXmasSeason } from '../lib/season';

/**
 * Weihnachtsmodus: fallender Schnee, Lichterkette, Mütze für das Mikrofon, Adventskranz.
 * Alles nur Deko, nichts davon blockiert Eingaben (pointer-events: none).
 */

export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, raf = 0, running = true;
    type Flake = { x: number; y: number; r: number; vy: number; phase: number; sway: number; a: number };
    let flakes: Flake[] = [];

    const make = (anyY: boolean): Flake => ({
      x: Math.random() * w,
      y: anyY ? Math.random() * h : -10,
      r: 1.2 + Math.random() * 2.8,
      vy: 0.35 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
      sway: 0.3 + Math.random() * 0.8,
      a: 0.55 + Math.random() * 0.45,
    });

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(130, Math.round((w * h) / 9000));
      flakes = Array.from({ length: reduce ? Math.round(n / 3) : n }, () => make(true));
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const shadow = getComputedStyle(document.documentElement).getPropertyValue('--snow-shadow').trim() || 'rgba(60,90,140,.35)';
      ctx.shadowColor = shadow;
      ctx.shadowBlur = 4;
      for (const f of flakes) {
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const tick = (t: number) => {
      if (!running) return;
      for (const f of flakes) {
        f.y += f.vy;
        f.x += Math.sin(t / 1400 + f.phase) * f.sway * 0.4;
        if (f.y > h + 8) Object.assign(f, make(false));
        if (f.x < -8) f.x = w + 6;
        if (f.x > w + 8) f.x = -6;
      }
      draw();
      raf = requestAnimationFrame(tick);
    };

    const onVis = () => {
      running = !document.hidden;
      cancelAnimationFrame(raf);
      if (running && !reduce) raf = requestAnimationFrame(tick);
    };

    resize();
    if (reduce) draw();
    else raf = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return <canvas ref={ref} className="snow" aria-hidden="true" />;
}

/** Lichterkette mit funkelnden Birnen. Draht als SVG (darf sich dehnen), Birnen als eigene Elemente. */
export function Lights({ count = 12 }: { count?: number }) {
  const colors = ['#E5484D', '#F5B83D', '#30A46C', '#3E7BFA', '#D6409F'];
  const seg = 100 / count;
  return (
    <div className="lights" aria-hidden="true">
      <svg viewBox="0 0 100 10" preserveAspectRatio="none">
        <path d={`M0,1 ${Array.from({ length: count }, (_, i) => `Q${(i + 0.5) * seg},9 ${(i + 1) * seg},1`).join(' ')}`} />
      </svg>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="bulb"
          style={{ left: `${(i + 0.5) * seg}%`, background: colors[i % colors.length], color: colors[i % colors.length], animationDelay: `${(i % 5) * 0.37}s` }}
        />
      ))}
    </div>
  );
}

/** Weihnachtsmütze, die schief auf dem Mikrofon-Knopf sitzt. */
export function SantaHat() {
  return (
    <svg className="santa" viewBox="0 0 40 32" aria-hidden="true">
      <path d="M4 24 C8 10 18 3 28 5 C33 6 36 12 35 18 L31 15 C29 11 25 10 22 12 C18 15 16 20 15 24 Z" fill="#D7263D" />
      <path d="M2 23 Q19 18 34 24 Q35 28 32 29 Q18 25 4 29 Q1 28 2 23 Z" fill="#FFFFFF" />
      <circle cx="35" cy="19" r="4" fill="#FFFFFF" />
    </svg>
  );
}

/** Adventskranz mit vier Kerzen, die brennenden flackern. */
export function AdventWreath({ lit }: { lit: number }) {
  return (
    <div className="wreath" aria-label={`${lit} von 4 Kerzen brennen`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`candle${i < lit ? ' on' : ''}`} style={{ animationDelay: `${i * 0.3}s` }}>
          <i className="flame" />
        </span>
      ))}
      <span className="greens" />
    </div>
  );
}

/** Ist der Weihnachtsmodus gerade an? */
export function useXmas(): boolean {
  const dev = useDevice();
  return dev.xmas === 'on' || (dev.xmas === 'auto' && isXmasSeason());
}
