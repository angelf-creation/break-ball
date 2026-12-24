import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type CSSProperties } from 'react';
import { setLang, setMusicOn, store, useStore } from '../state/store';
import { useT } from '../i18n';
import { ArtistPicker, MaterialPicker, PatternPicker, SpeakerIcon } from './Controls';
import { Sessions } from './Sessions';
import { Wordmark } from './Wordmark';
import { SoundPanel } from './Mixer';
import { CalendarCard } from './Calendar';
import { HolidayGreeting } from './HolidayGreeting';
import { HistoryCard } from './HistoryCard';
import { BreathIndicator, SessionToast } from './BreathIndicator';
import { aimLens } from '../scene/lens';
import { CircleButton, IconButton, Label, Panel, glass, glassBtn } from './ui';

/**
 * True from the first time the Winter Globe is shown. The gold sign has its own WebGL context:
 * it is created once and then only hidden, since destroying and re-creating contexts on every
 * material switch can make the browser block WebGL for the page.
 */
function useGlobeSeen() {
  const globe = useStore((s) => s.material === 'snow');
  const [seen, setSeen] = useState(globe);
  useEffect(() => {
    if (globe) setSeen(true);
  }, [globe]);
  return { globe, seen };
}

/** During a session the extra HUD dims; hover/focus brings it back. */
function Dimmable({ children, className = '', level = 'strong', style, keep = false }: { children: ReactNode; className?: string; level?: 'strong' | 'soft'; style?: CSSProperties; keep?: boolean }) {
  const active = useStore((s) => s.session.id !== 'free') && !keep;
  // session surface: the orb, its breath word and the timer; everything else nearly disappears
  const dim = level === 'strong' ? 'opacity-[0.05]' : 'opacity-30';
  return (
    <div style={style} className={`transition-opacity duration-2000 ${active ? `${dim} hover:opacity-100 focus-within:opacity-100` : 'opacity-100'} ${className}`}>
      {children}
    </div>
  );
}

function HistoryButton() {
  const t = useT();
  const artist = useStore((s) => s.artist);
  const open = useStore((s) => s.historyOpen);
  return (
    <IconButton
      className="!h-[46px] max-[419px]:!w-[46px] max-[419px]:!px-0 max-[419px]:justify-center"
      aria-expanded={open}
      onClick={() => store.set((s) => ({ historyOpen: !s.historyOpen }))}
      aria-label={artist === 'default' ? t('hud.aboutDefault', 'Did you know? About the default animation') : t('hud.aboutArtist', 'Did you know? About {name}', { name: artist })}
    >
      {/* open book: same 1.6 stroke as the other HUD icons, nudged down 0.5px to sit on the text baseline */}
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: 'translateY(0.5px)' }}>
        <path d="M12 6.5C10 5 7.2 4.6 4 5v13c3.2-.4 6 0 8 1.5 2-1.5 4.8-1.9 8-1.5V5c-3.2-.4-6 0-8 1.5Z" />
        <path d="M12 6.5v13" />
      </svg>
      {/* narrow phones: the book alone (the label stays for screen readers), so the bar fits */}
      <span className="max-[419px]:sr-only">{t('hud.didYouKnow', 'Did you know?')}</span>
    </IconButton>
  );
}

function CalendarButton() {
  const t = useT();
  const open = useStore((s) => s.calendarOpen);
  return (
    <CircleButton
      size={46}
      aria-label={t('hud.calendar', 'Practice calendar')}
      aria-expanded={open}
      onClick={() => store.set((s) => ({ calendarOpen: !s.calendarOpen, mixerOpen: false }))}
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
        <rect x="4" y="5.5" width="16" height="14.5" rx="3" />
        <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
      </svg>
    </CircleButton>
  );
}

/**
 * The top-bar buttons' glass lens (scene/lens.ts): with a mouse it sits under the button you
 * hover; on touch it shows only while a finger is down. Pressing swells it. Off in a session.
 */
function useButtonLens(bar: RefObject<HTMLElement | null>) {
  const sessionActive = useStore((s) => s.session.id !== 'free');
  useEffect(() => {
    const el = bar.current;
    if (!el || sessionActive) {
      aimLens('button', null, false);
      return;
    }
    const hover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    let cur: HTMLElement | null = null;
    let pressed = false;
    const show = () => aimLens('button', cur, !!cur && (pressed || hover), { press: pressed ? 1 : 0, radius: 7 });
    const buttonOf = (e: Event) => ((e.target as Element | null)?.closest?.('button') as HTMLElement | null) ?? null;
    const over = (e: PointerEvent) => {
      const b = buttonOf(e);
      if (b === cur) return;
      cur = b;
      show();
    };
    const leave = () => {
      cur = null;
      pressed = false;
      aimLens('button', null, false);
    };
    const down = (e: PointerEvent) => {
      cur = buttonOf(e);
      pressed = true;
      show();
    };
    const up = () => {
      if (!pressed) return;
      pressed = false;
      show();
    };
    el.addEventListener('pointerover', over);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerover', over);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      aimLens('button', null, false);
    };
  }, [bar, sessionActive]);
}

/** Closes the sound panel on a tap or click anywhere outside it (and outside its button), or on Escape. */
function useDismissSound(panel: RefObject<HTMLElement | null>) {
  const open = useStore((s) => s.mixerOpen);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (panel.current?.contains(t) || t?.closest?.('[data-sound-toggle]')) return;
      store.set({ mixerOpen: false });
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && store.set({ mixerOpen: false });
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open, panel]);
}

/** English / Magyar: shows the language it switches to */
function LanguageButton() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  return (
    <CircleButton
      size={46}
      lang={lang === 'hu' ? 'en' : 'hu'}
      aria-label={t('lang.switch', 'Váltás magyarra')}
      title={t('lang.switch', 'Váltás magyarra')}
      onClick={() => setLang(lang === 'hu' ? 'en' : 'hu')}
    >
      <span className="text-[12.5px] font-bold tracking-[0.06em]">{t('lang.button', 'HU')}</span>
    </CircleButton>
  );
}

function SoundButton() {
  const t = useT();
  const open = useStore((s) => s.mixerOpen);
  const on = useStore((s) => s.sound.enabled);
  return (
    <CircleButton
      size={46}
      data-sound-toggle
      aria-label={on ? t('hud.soundOn', 'Sound on: volume and mixer') : t('hud.soundOff', 'Sound off: volume and mixer')}
      aria-expanded={open}
      onClick={() => store.set((s) => ({ mixerOpen: !s.mixerOpen, calendarOpen: false }))}
      className={on ? 'text-white/90' : ''}
    >
      <SpeakerIcon on={on} size={18} />
    </CircleButton>
  );
}

/** The Winter Globe's Christmas music on / off: one quiet note icon, shown only on the globe. */
function MusicButton() {
  const t = useT();
  const on = useStore((s) => s.musicOn && s.sound.enabled);
  const globe = useStore((s) => s.material === 'snow');
  if (!globe) return null;
  return (
    <CircleButton
      size={46}
      aria-label={on ? t('hud.musicTurnOff', 'Turn music off') : t('hud.musicTurnOn', 'Turn music on')}
      aria-pressed={on}
      title={on ? t('hud.musicOn', 'Music on') : t('hud.musicOff', 'Music off')}
      onClick={() => setMusicOn(!on)}
      className={on ? 'text-white' : 'text-white/55'}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M9 18V6l11-2v12" />
        <circle cx="6.5" cy="18" r="2.5" fill={on ? 'currentColor' : 'none'} />
        <circle cx="17.5" cy="16" r="2.5" fill={on ? 'currentColor' : 'none'} />
        {!on && <path d="M4 4l16 16" opacity="0.7" />}
      </svg>
    </CircleButton>
  );
}

function DesktopHUD() {
  const t = useT();
  const mixerOpen = useStore((s) => s.mixerOpen);
  const sessionActive = useStore((s) => s.session.id !== 'free');
  const soundRef = useRef<HTMLDivElement>(null);
  useDismissSound(soundRef);
  const barRef = useRef<HTMLDivElement>(null);
  useButtonLens(barRef);
  const calendarOpen = useStore((s) => s.calendarOpen);
  const { globe, seen } = useGlobeSeen();
  return (
    <>
      {/* on the Winter Globe, "Happy Holidays!" in liquid gold above the globe takes the title's place */}
      {seen && (
        // sits just above the globe (the scene publishes its centre and radius as --orb-y / --orb-r),
        // 36px clear of the glass, but never higher than the top bar's line
        <div
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 ${globe ? '' : 'hidden'}`}
          style={{ top: 'max(16px, calc(var(--orb-y, 400px) - var(--orb-r, 180px) - 36px - min(60px, (100vw - 440px) / var(--greet-aspect, 10.6))))' }}
        >
          <Dimmable level="soft">
            <HolidayGreeting height={60} className="max-w-[calc(100vw-440px)]" />
          </Dimmable>
        </div>
      )}
      {!globe && (
        <div className="absolute top-6 left-7 z-20 pointer-events-none">
          <Wordmark />
        </div>
      )}
      <div ref={barRef} className="lens-bar absolute top-5 right-6 z-30">
        <Dimmable level="soft" className="flex items-center gap-2">
          <LanguageButton />
          <CalendarButton />
          <MusicButton />
          <SoundButton />
          <HistoryButton />
        </Dimmable>
      </div>
      {/* sound panel: shown or hidden */}
      <div
        ref={soundRef}
        className={`${glass} ${sessionActive ? 'panel-solid' : ''} absolute top-[76px] right-[296px] z-30 w-[320px] max-h-[calc(100vh-96px)] overflow-y-auto no-scrollbar rounded-panel px-7 py-6 transition-all duration-500 ${
          mixerOpen ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
        aria-hidden={!mixerOpen}
      >
        <SoundPanel />
      </div>
      {calendarOpen && (
        <div className={`${glass} absolute top-[76px] right-[296px] z-30 w-[380px] max-h-[calc(100vh-96px)] overflow-y-auto no-scrollbar rounded-panel px-7 py-6`}>
          <CalendarCard />
        </div>
      )}

      <Dimmable className="absolute left-6 top-1/2 -translate-y-1/2 z-20 w-[244px]">
        <Panel className="px-5 py-6 flex flex-col gap-5 max-h-[calc(100vh-180px)] overflow-y-auto no-scrollbar">
          <div>
            <Label className="px-1 mb-3">{t('hud.material', 'Material')}</Label>
            <MaterialPicker />
          </div>
          <div className="h-px bg-white/10" />
          <div>
            <Label className="px-1 mb-3">{t('hud.pattern', 'Pattern')}</Label>
            <PatternPicker />
          </div>
        </Panel>
      </Dimmable>

      {/* two separate panels: artists, and sessions. Pinned between the top bar and the bottom
          edge, so on a short window it scrolls instead of being pushed out of sight; the Sound
          and Calendar panels open beside it, never over it. */}
      <Dimmable level="soft" className="absolute right-6 top-[76px] bottom-6 z-20 w-[256px] overflow-y-auto no-scrollbar !pointer-events-none">
        <div className="pointer-events-none flex min-h-full flex-col justify-center gap-3 [&>*]:pointer-events-auto">
          <Panel className="px-5 py-5 shrink-0 [@media(max-height:800px)]:!py-4">
            <section aria-labelledby="artist-heading">
              <h2 id="artist-heading" className="mb-3 px-1 font-display text-[25px] leading-none text-white">
                {t('hud.artist', 'Artist')}
              </h2>
              <ArtistPicker />
            </section>
          </Panel>
          <Panel className="px-6 py-6 shrink-0 [@media(max-height:800px)]:!py-4">
            <Sessions />
          </Panel>
        </div>
      </Dimmable>

      <div className="absolute bottom-6 left-6 z-10 flex flex-col gap-1.5">
        <Dimmable className="pointer-events-none">
          <div className="title-shadow text-[12px] text-white/60 tracking-wide">{t('hud.dragHint', 'Drag to tilt the ball · click to touch it')}</div>
        </Dimmable>
      </div>
    </>
  );
}

type Tab = 'material' | 'pattern' | 'artist' | 'session' | 'sound';
// Sound is not a text tab on phones (it clipped to "Soun"): it is the speaker icon in the header
const TABS: { id: Exclude<Tab, 'sound'>; key: string; label: string }[] = [
  { id: 'material', key: 'hud.material', label: 'Material' },
  { id: 'pattern', key: 'hud.pattern', label: 'Pattern' },
  { id: 'artist', key: 'hud.artist', label: 'Artist' },
  { id: 'session', key: 'hud.sessions', label: 'Sessions' },
];

/**
 * Phone spacing: 16px from every screen edge (plus safe areas), 12px between
 * stacked frames, 24px inside them. The bottom stack reports its height so
 * the scene centres the orb in the space left above it.
 */
function MobileHUD() {
  const tr = useT();
  const [tab, setTab] = useState<Tab | null>(null);
  const historyShown = useStore((s) => s.historyOpen && s.session.id === 'free');
  const calendarOpen = useStore((s) => s.calendarOpen);
  const { globe, seen } = useGlobeSeen();
  const mixerOpen = useStore((s) => s.mixerOpen);
  const sessionActive = useStore((s) => s.session.id !== 'free');
  const stackRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<HTMLDivElement>(null);
  useDismissSound(soundRef);
  // the glass lens under the selected tab (drawn by the scene, scene/lens.ts); none in a session
  const navRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  useButtonLens(barRef);
  const lensOn = !!tab && tab !== 'sound' && !sessionActive;
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const aim = () => {
      const sel = lensOn ? nav.querySelector(`[data-tab="${tab}"]`) : null;
      aimLens('tab', sel, lensOn);
    };
    aim();
    const ro = new ResizeObserver(aim);
    ro.observe(nav);
    window.addEventListener('resize', aim);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', aim);
    };
  }, [tab, lensOn]);
  useEffect(() => () => aimLens('tab', null, false), []);
  // one sheet at a time: opening the calendar closes whichever tab was open
  useEffect(() => {
    if (calendarOpen) setTab(null);
  }, [calendarOpen]);
  // the header's speaker icon opens the sound sheet; any other tab closes it
  useEffect(() => {
    setTab((cur) => (mixerOpen ? 'sound' : cur === 'sound' ? null : cur));
  }, [mixerOpen]);

  useEffect(() => {
    const el = stackRef.current;
    if (!el) return;
    const report = () => store.set({ uiInsetBottom: el.offsetHeight });
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <div ref={barRef} className="lens-bar absolute top-[calc(env(safe-area-inset-top)+16px)] left-0 right-0 z-30 flex items-start justify-end px-4 gap-2">
        <Dimmable level="soft" className="shrink-0 flex items-center gap-2">
          <LanguageButton />
          <MusicButton />
          <SoundButton />
          <CalendarButton />
          <HistoryButton />
        </Dimmable>
      </div>

      {/* on the Winter Globe, "Happy Holidays!" above the globe takes the title's place */}
      {seen && (
        // just above the globe, 24px clear of the glass, never up into the button row
        <Dimmable
          level="soft"
          className={`pointer-events-none absolute inset-x-0 z-20 px-5 flex justify-center ${globe ? '' : '!hidden'}`}
          style={{ top: 'max(calc(env(safe-area-inset-top) + 66px), calc(var(--orb-y, 400px) - var(--orb-r, 170px) - 24px - min(46px, (100vw - 40px) / var(--greet-aspect, 10.6))))' }}
        >
          <HolidayGreeting height={46} className="max-w-[calc(100vw-40px)]" />
        </Dimmable>
      )}
      {!globe && (
        <Dimmable level="soft" className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+74px)] z-20 px-5 flex justify-center text-center">
          <Wordmark />
        </Dimmable>
      )}

      {/* in a session the stack dims away, except while the sound sheet is open: that stays solid */}
      <Dimmable keep={tab === 'sound'} className="absolute left-0 right-0 bottom-0 z-20">
        <div
          ref={stackRef}
          className="pl-[calc(env(safe-area-inset-left)+16px)] pr-[calc(env(safe-area-inset-right)+16px)] pb-[calc(env(safe-area-inset-bottom)+16px)]"
        >
        {/* collapsed frames take no space; open ones get a 12px gap below */}
        <div className={`transition-[margin] duration-500 ${historyShown ? 'mb-3' : 'mb-0'}`}>
          <HistoryCard inline />
        </div>
        {calendarOpen && (
          <div className={`${glass} rounded-panel px-6 py-6 mb-3 max-h-[62vh] overflow-y-auto no-scrollbar`}>
            <CalendarCard />
          </div>
        )}
        {/* sound sheet: always mounted, shown when the Sound tab is open */}
        <div
          ref={soundRef}
          className={`${glass} ${sessionActive ? 'panel-solid' : ''} rounded-panel overflow-y-auto no-scrollbar transition-all duration-500 ease-out ${
            tab === 'sound' ? 'max-h-[56vh] opacity-100 px-6 py-6 mb-3' : 'max-h-0 opacity-0 p-0 mb-0 border-transparent pointer-events-none'
          }`}
          aria-hidden={tab !== 'sound'}
        >
          <SoundPanel />
        </div>
        <div
          className={`${glass} rounded-panel overflow-hidden transition-all duration-500 ease-out ${
            tab && tab !== 'sound' ? 'max-h-[420px] opacity-100 px-6 py-6 mb-3' : 'max-h-0 opacity-0 p-0 mb-0 border-transparent'
          }`}
          aria-hidden={!tab || tab === 'sound'}
        >
          {tab === 'material' && <MaterialPicker variant="chip" />}
          {tab === 'pattern' && <PatternPicker variant="chip" />}
          {tab === 'artist' && <ArtistPicker variant="chip" />}
          {tab === 'session' && <Sessions />}
        </div>
        {/* tab bar: inner padding keeps labels off the pill's curve, gaps keep tabs apart */}
        <nav ref={navRef} className={`${glass} lens-host rounded-panel flex gap-1 p-2`} aria-label={tr('hud.controls', 'Controls')}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-tab={t.id}
              aria-expanded={tab === t.id}
              onClick={() => {
                setTab((cur) => (cur === t.id ? null : t.id));
                store.set({ calendarOpen: false, mixerOpen: false });
              }}
              className={`flex-1 min-w-0 px-1 py-3 text-[12px] ${
                tab === t.id ? 'rounded-full lens-tab-on' : `rounded-btn ${glassBtn(false)} text-white/75`
              }`}
            >
              {tr(t.key, t.label)}
            </button>
          ))}
        </nav>
        </div>
      </Dimmable>
    </>
  );
}

// Overlays take clicks, except while hidden (pointer-events-none): a closed panel
// must never sit invisibly on top of the controls.
export function HUD() {
  const compact = useStore((s) => s.isCompact);
  return (
    <div className="pointer-events-none absolute inset-0 [&>*:not(.pointer-events-none)]:pointer-events-auto">
      {compact ? <MobileHUD /> : <DesktopHUD />}
      {!compact && <HistoryCard />}
      <BreathIndicator />
      <SessionToast />
    </div>
  );
}
