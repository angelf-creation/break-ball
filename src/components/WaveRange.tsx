import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../state/store';

/**
 * A range control drawn as sound: `bars` is a waveform of bars (the master and music volume),
 * `wave` a smooth wave line (each mixer channel). Both fill up to the value.
 *
 * Interaction is a real <input type="range"> laid invisibly over the drawing, so drag, click,
 * touch, arrow keys and screen readers all behave natively and smoothly; the drawing only
 * follows the value. Nothing is animated per frame: the fill is a CSS clip.
 *
 * While you drag, the thumb opens into a small glass lens that magnifies the track under it, and
 * stretches a little along a fast drag. The panel behind the sliders is frosted (solid in a
 * session), so this lens is drawn in the page, magnifying the track itself, not the scene.
 */

// one fixed waveform, shared by every bar control: a soft swell with a few transients,
// so it reads as a recording rather than a ruler
const BARS = Array.from({ length: 44 }, (_, i) => {
  const x = i / 43;
  const env = 0.45 + 0.55 * Math.sin(Math.PI * (0.15 + 0.8 * x));
  const grain = 0.38 + 0.62 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.53 + 1));
  return Math.max(0.18, Math.min(1, env * grain));
});

// the wave: two and a half periods across the track, drawn in a 100 x 16 box
const WAVE_PERIODS = 2.5;
const WAVE_D = (() => {
  let d = '';
  for (let i = 0; i <= 100; i++) d += `${i ? 'L' : 'M'}${i} ${(8 - 5 * Math.sin((i / 100) * WAVE_PERIODS * 2 * Math.PI)).toFixed(2)}`;
  return d;
})();

const Bars = memo(function Bars({ lit }: { lit?: boolean }) {
  return (
    <div className={`wave-bars ${lit ? 'wave-lit' : ''}`} aria-hidden>
      {BARS.map((h, i) => (
        <span key={i} style={{ height: `${h * 100}%` }} />
      ))}
    </div>
  );
});

const LENS_MAG = 1.7;

const Wave = memo(function Wave({ lit }: { lit?: boolean }) {
  return (
    <svg className={`wave-line ${lit ? 'wave-lit' : ''}`} viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden>
      <path d={WAVE_D} vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

interface Props {
  value: number;
  onChange: (v: number) => void;
  label: string;
  variant?: 'bars' | 'wave';
  disabled?: boolean;
  className?: string;
}

export function WaveRange({ value, onChange, label, variant = 'wave', disabled = false, className = '' }: Props) {
  const v = Math.max(0, Math.min(1, value));
  // the drag lens: the track's size while a drag lasts, and how fast the value is moving
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ w: number; h: number } | null>(null);
  const last = useRef({ v, t: 0 });
  const [stretch, setStretch] = useState(0);
  useEffect(() => {
    if (!drag) return;
    const end = () => {
      setDrag(null);
      setStretch(0);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [drag]);
  // relax the stretch once the value stops moving
  useEffect(() => {
    if (!stretch) return;
    const id = window.setTimeout(() => setStretch(0), 120);
    return () => window.clearTimeout(id);
  }, [stretch, v]);
  const still = useStore((s) => s.reducedMotion);
  const change = (next: number) => {
    if (drag && !still) {
      const now = performance.now();
      const dt = Math.max(16, now - last.current.t) / 1000;
      setStretch(Math.min(0.24, (Math.abs(next - last.current.v) / dt) * 0.09));
      last.current = { v: next, t: now };
    }
    onChange(next);
  };
  const startDrag = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r || disabled) return;
    last.current = { v, t: performance.now() };
    setDrag({ w: r.width, h: r.height });
  };
  const clip: CSSProperties = { clipPath: `inset(-4px ${(1 - v) * 100}% -4px 0)` };
  // the handle rides on the wave line (bars have no handle: the lit edge is the handle)
  const y = 50 - (5 / 16) * 100 * Math.sin(v * WAVE_PERIODS * 2 * Math.PI);
  const Draw = variant === 'bars' ? Bars : Wave;
  const lensY = variant === 'wave' ? y : 50;
  const D = variant === 'wave' ? 34 : 40; // lens diameter, px
  return (
    <div ref={box} className={`wave-range is-${variant} ${disabled ? 'is-disabled' : ''} ${drag ? 'is-dragging' : ''} ${className}`}>
      <Draw />
      <div className="wave-fill" style={clip}>
        <Draw lit />
      </div>
      {variant === 'wave' && <span className="wave-thumb" style={{ left: `${v * 100}%`, top: `${y}%` }} aria-hidden />}
      {drag && (
        <span
          className="wave-lens"
          style={{ left: `${v * 100}%`, top: `${lensY}%`, width: D, height: D, transform: `translate(-50%, -50%) scaleX(${1 + stretch}) scaleY(${1 - stretch * 0.3})` }}
          aria-hidden
        >
          <span
            className="wave-lens-in"
            style={{
              width: drag.w * LENS_MAG,
              height: drag.h * LENS_MAG,
              left: D / 2 - v * drag.w * LENS_MAG,
              top: D / 2 - (lensY / 100) * drag.h * LENS_MAG,
            }}
          >
            <Draw />
            <span className="wave-fill" style={clip}>
              <Draw lit />
            </span>
          </span>
        </span>
      )}
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={v}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={`${Math.round(v * 100)}%`}
        onPointerDown={startDrag}
        onChange={(e) => change(+e.target.value)}
      />
    </div>
  );
}
