import { useEffect, useRef, useState } from 'react';
import { store, useStore } from '../state/store';
import { useT } from '../i18n';
import type { GoldTitle } from '../scene/goldTitle';

/**
 * "Happy Holidays!" (or "Boldog ünnepeket!") in liquid gold above the Winter Globe, where the
 * title usually sits. The 3D lettering loads on its own (code-split, with the font parser); until
 * it is ready, or if WebGL or the font fails, the same words show in flat gold EasyBond, so the
 * space is never empty. Screen readers get the plain words.
 */
export function HolidayGreeting({ height, className = '' }: { height: number; className?: string }) {
  const t = useT();
  const text = t('holiday.greeting', 'Happy Holidays!');
  const host = useRef<HTMLDivElement>(null);
  const title = useRef<GoldTitle | null>(null);
  const reducedMotion = useStore((s) => s.reducedMotion);
  // EasyBond "Happy Holidays!" is about 10.6 times as wide as it is tall (3D); corrected once parsed
  const [aspect, setAspect] = useState(text.length * 0.71);
  const [state, setState] = useState<'loading' | 'ready' | 'flat'>('loading');

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let alive = true;
    setState('loading');
    import('../scene/goldTitle')
      .then(({ GoldTitle }) => {
        if (!alive) return;
        title.current = new GoldTitle(el, {
          text,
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
  }, [text]);

  useEffect(() => {
    title.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  // the top bar places the word just above the globe from its height, which depends on its width
  useEffect(() => {
    document.documentElement.style.setProperty('--greet-aspect', aspect.toFixed(2));
  }, [aspect]);

  return (
    <div
      role="img"
      aria-label={text}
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
          {text}
        </span>
      )}
    </div>
  );
}
