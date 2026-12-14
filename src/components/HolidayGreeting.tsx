import { useEffect, useRef, useState } from 'react';
import { store, useStore } from '../state/store';
import type { GoldTitle } from '../scene/goldTitle';

const TEXT = 'Happy Holidays!';

/**
 * "Happy Holidays" in liquid gold, in the top bar where the time used to be.
 * The 3D lettering loads on its own (code-split, with the font parser); until it
 * is ready, or if WebGL or the font fails, the same words show in flat gold
 * EasyBond, so the space is never empty. Screen readers get the plain words.
 */
export function HolidayGreeting({ height, className = '' }: { height: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const title = useRef<GoldTitle | null>(null);
  const reducedMotion = useStore((s) => s.reducedMotion);
  // EasyBond "Happy Holidays!" is about 10.6 times as wide as it is tall (3D); corrected once parsed
  const [aspect, setAspect] = useState(10.6);
  const [state, setState] = useState<'loading' | 'ready' | 'flat'>('loading');

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let alive = true;
    import('../scene/goldTitle')
      .then(({ GoldTitle }) => {
        if (!alive) return;
        title.current = new GoldTitle(el, {
          text: TEXT,
          fontUrl: '/fonts/EasyBond-Regular.otf',
          reducedMotion: store.get().reducedMotion,
          onReady: (a) => {
            if (!alive) return;
            setAspect(a);
            setState('ready');
          },
          onError: (e) => {
            console.error(e);
            if (alive) setState('flat');
          },
        });
      })
      .catch((e) => {
        console.error(e);
        if (alive) setState('flat');
      });
    return () => {
      alive = false;
      title.current?.dispose();
      title.current = null;
    };
  }, []);

  useEffect(() => {
    title.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  return (
    <div
      role="img"
      aria-label={TEXT}
      className={`holiday-greeting pointer-events-none relative ${className || 'max-w-full'}`}
      // width from the height and the word's real proportions; on narrow screens it shrinks as a whole
      style={{ width: height * aspect, aspectRatio: `${aspect}`, height: 'auto' }}
    >
      <div ref={host} aria-hidden className={`absolute inset-0 transition-opacity duration-700 ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`} />
      {state !== 'ready' && (
        <span
          aria-hidden
          className="holiday-flat absolute inset-0 flex items-center justify-center whitespace-nowrap font-display leading-none"
          style={{ fontSize: height * 0.78 }}
        >
          {TEXT}
        </span>
      )}
    </div>
  );
}
