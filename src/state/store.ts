import { useSyncExternalStore } from 'react';
import type { AppMode, AppState, MixLevels, SessionId } from './types';
import { BREATH_BY_ID, DEFAULT_BREATH, type BreathPresetId } from '../time/breath';

/**
 * Tiny external store. React reads it through useStore(); the Three.js scene
 * and the audio engine read store.get() directly every frame/tick, so UI
 * changes never force a re-render of the canvas.
 */
type Listener = () => void;

const compactQuery = '(max-width: 767px), (pointer: coarse) and (max-width: 1024px)';

const BREATH_KEY = 'break-ball.breath';
function loadBreath(): BreathPresetId {
  try {
    const v = window.localStorage.getItem(BREATH_KEY) as BreathPresetId | null;
    if (v && v in BREATH_BY_ID) return v;
  } catch {
    /* storage blocked (private mode): fall back to the default */
  }
  return DEFAULT_BREATH;
}
export function saveBreath(id: BreathPresetId) {
  try {
    window.localStorage.setItem(BREATH_KEY, id);
  } catch {
    /* ignore */
  }
}

const LEN_KEY = 'break-ball.length';
const MIX_KEY = 'break-ball.mix';
export const COMFORT_KEY = 'break-ball.comfort';
const MUSIC_KEY = 'break-ball.music-on';
const LANG_KEY = 'break-ball.lang';
const MUSIC_VOL_KEY = 'break-ball.music-volume';
export const DEFAULT_MIX: MixLevels = {
  orb: 0.8, rain: 0, wind: 0, waves: 0, birdsong: 0, fire: 0, tone40: 0, tone136: 0, binaural: 0, breath: 0.5,
};
/** saved levels for sounds that still exist; anything else is dropped */
function cleanMix(saved: Partial<MixLevels>): MixLevels {
  const m = { ...DEFAULT_MIX };
  for (const k of Object.keys(m) as (keyof MixLevels)[]) if (typeof saved[k] === 'number') m[k] = saved[k]!;
  return m;
}
function load<T>(key: string, fallback: T, ok: (v: unknown) => boolean): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw != null) {
      const v = JSON.parse(raw);
      if (ok(v)) return v as T;
    }
  } catch {
    /* blocked or corrupt: use the default */
  }
  return fallback;
}
/** the Winter Globe's music toggle, kept for next time; turning music on also turns sound on */
export function setMusicOn(v: boolean) {
  try {
    window.localStorage.setItem(MUSIC_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
  store.set((s) => ({ musicOn: v, sound: v && !s.sound.enabled ? { ...s.sound, enabled: true } : s.sound }));
}
/** the interface language, kept for next time; the page's own lang follows it */
export function setLang(v: 'en' | 'hu') {
  try {
    window.localStorage.setItem(LANG_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
  document.documentElement.lang = v;
  store.set({ lang: v });
}
/** a saved choice, else Hungarian when the browser asks for it, else English */
function initialLang(): 'en' | 'hu' {
  const saved = load<string>(LANG_KEY, '', (v) => v === 'en' || v === 'hu');
  const l = saved === 'hu' || saved === 'en' ? saved : (navigator.language || '').toLowerCase().startsWith('hu') ? 'hu' : 'en';
  document.documentElement.lang = l;
  return l;
}
/** the music's own volume (0..1), kept for next time */
export function setMusicVolume(v: number) {
  const c = Math.min(1, Math.max(0, v));
  try {
    window.localStorage.setItem(MUSIC_VOL_KEY, JSON.stringify(c));
  } catch {
    /* ignore */
  }
  store.set((s) => ({ musicVolume: c, sound: c > 0 && !s.sound.enabled ? { ...s.sound, enabled: true } : s.sound }));
}
/** comfort mode, kept for next time */
export function setComfort(v: boolean) {
  try {
    window.localStorage.setItem(COMFORT_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
  store.set({ comfort: v });
}
export function save(key: 'length' | 'mix', value: unknown) {
  try {
    window.localStorage.setItem(key === 'length' ? LEN_KEY : MIX_KEY, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/** Pace per mode. Session slows every time-based uniform; play is unclamped. */
export const MODE_PACE: Record<AppMode, number> = { session: 0.25, play: 1 };

function firstVisit(): boolean {
  try {
    if (window.localStorage.getItem('break-ball.seen')) return false;
    window.localStorage.setItem('break-ball.seen', '1');
    return true;
  } catch {
    return false;
  }
}

/** 24–26 December (the visitor's own date): the site opens on the Winter Globe, with its music */
export function christmasDays(): boolean {
  const d = new Date();
  return d.getMonth() === 11 && d.getDate() >= 24 && d.getDate() <= 26;
}

const initial: AppState = {
  material: typeof window !== 'undefined' && christmasDays() ? 'snow' : 'default',
  pattern: 'opcell',
  artist: 'default',
  // the first visit opens on the welcome text (the Default card); after that it stays out of the way
  historyOpen: typeof window !== 'undefined' && firstVisit(),
  session: { id: 'free', startedAt: null, durationSec: 0 },
  sound: { enabled: false, volume: 0.6 },
  comfort: typeof window !== 'undefined' ? load<boolean>(COMFORT_KEY, false, (v) => typeof v === 'boolean') : false,
  musicOn: typeof window !== 'undefined' ? load<boolean>(MUSIC_KEY, true, (v) => typeof v === 'boolean') : true,
  lang: typeof window !== 'undefined' ? initialLang() : 'en',
  musicVolume: typeof window !== 'undefined' ? load<number>(MUSIC_VOL_KEY, 0.7, (v) => typeof v === 'number' && v >= 0 && v <= 1) : 0.7,
  time: { live: true, scrubHour: 12 },
  activeVideo:
    typeof window !== 'undefined' && window.matchMedia(compactQuery).matches ? 'phone' : 'desktop',
  reducedMotion:
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  isCompact: typeof window !== 'undefined' && window.matchMedia(compactQuery).matches,
  uiInsetBottom: 0,
  mode: 'play',
  pace: MODE_PACE.play,
  breathPreset: typeof window !== 'undefined' ? loadBreath() : DEFAULT_BREATH,
  sessionLength:
    typeof window !== 'undefined'
      ? load<SessionId>(LEN_KEY, 'm15', (v) => ['m5', 'm15', 'm42', 'm60'].includes(v as string))
      : 'm15',
  bloomAt: null,
  notice: null,
  journalRev: 0,
  calendarOpen: false,
  mixerOpen: false,
  mix:
    typeof window !== 'undefined'
      ? cleanMix(load<Partial<MixLevels>>(MIX_KEY, {}, (v) => typeof v === 'object' && v !== null))
      : DEFAULT_MIX,
};

let state: AppState = initial;
const listeners = new Set<Listener>();

export const store = {
  get: (): AppState => state,
  set(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
    const next = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  compactQuery,
};

/** Selectors must return primitives or stable references. */
export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(state));
}
