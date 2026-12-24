import { useEffect, useState } from 'react';
import { MODE_PACE, christmasDays, saveBreath, store } from '../state/store';
import { MATERIAL_BY_ID } from '../data/materials';
import type { BreathPresetId } from '../time/breath';
import { MIN_LOG_SEC, SESSION_BY_ID } from '../data/sessions';
import { addEntry, completionMessage, earnsBloom, readJournal } from '../state/journal';
import type { AppMode, SessionId } from '../state/types';
import type { AudioEngine } from '../audio/AudioEngine';

/** Keeps reduced-motion, compact layout and the auto video choice in sync with the viewport. */
export function useEnvironmentSync() {
  useEffect(() => {
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const cq = window.matchMedia(store.compactQuery);
    const apply = () => {
      const isCompact = cq.matches;
      // phone video on narrow / touch viewports, desktop otherwise (fallbacks live in VideoSource)
      const activeVideo = isCompact ? 'phone' : 'desktop';
      store.set({ reducedMotion: rm.matches, isCompact, activeVideo });
    };
    apply();
    rm.addEventListener('change', apply);
    cq.addEventListener('change', apply);
    const unsub = store.subscribe(() => {
      const s = store.get();
      const want = s.isCompact ? 'phone' : 'desktop';
      if (want !== s.activeVideo) store.set({ activeVideo: want });
    });
    return () => {
      rm.removeEventListener('change', apply);
      cq.removeEventListener('change', apply);
      unsub();
    };
  }, []);
}

/**
 * Switch surface. One engine: the mode only sets the pace multiplier and, in
 * session mode, swaps out any material that is not sessionSafe.
 */
export function setMode(mode: AppMode) {
  const s = store.get();
  store.set({
    mode,
    pace: MODE_PACE[mode],
    material: mode === 'session' && !MATERIAL_BY_ID[s.material].sessionSafe ? 'default' : s.material,
  });
}

/**
 * The session in progress is also kept on this device while it runs, with a heartbeat every
 * few seconds. If the page is reloaded, the phone discards the tab, or the browser closes,
 * the time actually sat is still logged the next time the app opens (and a reload in the
 * middle simply carries on). Nothing leaves the device.
 */
const ACTIVE_KEY = 'break-ball.active-session';
const BEAT_MS = 5000;
interface ActiveSession {
  id: SessionId;
  startedAt: number;
  durationSec: number;
  lastSeen: number;
}
function saveActive(a: ActiveSession | null) {
  try {
    if (a) window.localStorage.setItem(ACTIVE_KEY, JSON.stringify(a));
    else window.localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* storage blocked: the session still runs, it just can't survive a reload */
  }
}
function readActive(): ActiveSession | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(ACTIVE_KEY) ?? 'null');
    if (v && typeof v.startedAt === 'number' && typeof v.lastSeen === 'number' && SESSION_BY_ID[v.id as SessionId]) return v;
  } catch {
    /* unreadable: ignore */
  }
  return null;
}
function beat() {
  const { session } = store.get();
  if (session.id === 'free' || session.startedAt == null) return;
  saveActive({ id: session.id, startedAt: session.startedAt, durationSec: session.durationSec, lastSeen: Date.now() });
}

/** Seconds actually sat so far in the current session (never more than its length). */
function sat(now = Date.now()): number {
  const { session } = store.get();
  if (session.startedAt == null) return 0;
  const ran = (now - session.startedAt) / 1000;
  return session.durationSec > 0 ? Math.min(ran, session.durationSec) : ran;
}

/** Start a session of the given length (or 'free' to end one). */
export function startSession(id: SessionId) {
  if (id === 'free') {
    endSession();
    return;
  }
  const info = SESSION_BY_ID[id];
  saveLen(id);
  const startedAt = Date.now();
  saveActive({ id, startedAt, durationSec: info.durationSec, lastSeen: startedAt });
  store.set({
    session: { id, startedAt, durationSec: info.durationSec },
    sessionLength: id,
    historyOpen: false,
    calendarOpen: false,
    mixerOpen: false,
  });
  setMode('session');
}

function saveLen(id: SessionId) {
  try {
    window.localStorage.setItem('break-ball.length', JSON.stringify(id));
  } catch {
    /* ignore */
  }
}

/**
 * End the current session. Everything eases out from here (scene pace, breath
 * scale, audio calm all damp back over a few seconds), nothing cuts.
 * Ending early still counts: whatever was actually sat (at least a minute) is logged,
 * when a session is stopped before its end.
 */
export function endSession() {
  const { session } = store.get();
  if (session.id !== 'free' && session.startedAt != null) {
    const ran = sat();
    if (ran >= MIN_LOG_SEC) {
      completeSession(Math.round(ran));
      return;
    }
  }
  saveActive(null);
  store.set({ session: { id: 'free', startedAt: null, durationSec: 0 } });
  setMode('play');
}

/** Log a completed session; the first of a week that continues a weekly run blooms the orb. */
function completeSession(durationSec: number, endedAt?: Date) {
  const s = store.get();
  const now = endedAt ?? new Date();
  const before = readJournal();
  const bloom = earnsBloom(before, now);
  saveActive(null);
  const after = addEntry({
    at: now.toISOString(),
    startedAt: new Date(s.session.startedAt ?? now.getTime() - durationSec * 1000).toISOString(),
    durationSec,
    breath: s.breathPreset,
    material: s.material,
    length: s.session.id,
    plannedSec: s.session.durationSec,
  });
  const msg = completionMessage(after, now);
  store.set({
    session: { id: 'free', startedAt: null, durationSec: 0 },
    notice: { ...msg, at: Date.now() },
    journalRev: s.journalRev + 1,
    bloomAt: bloom ? Date.now() : s.bloomAt,
  });
  setMode('play');
}

export function setBreathPreset(id: BreathPresetId) {
  saveBreath(id);
  store.set({ breathPreset: id });
}

/**
 * Keeps the screen awake during a session, where the browser allows it. The lock is lost
 * whenever the page is hidden (another tab, or a locked phone), so it is asked for again on
 * return. Released as soon as the session ends.
 */
export function useKeepAwake() {
  useEffect(() => {
    let lock: { release(): Promise<void>; released?: boolean } | null = null;
    let want = false;
    let asking = false;
    const api = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<NonNullable<typeof lock>> } }).wakeLock;
    const sync = async () => {
      want = store.get().session.id !== 'free';
      if (!api) return;
      if (want && document.visibilityState === 'visible' && (!lock || lock.released) && !asking) {
        asking = true;
        try {
          lock = await api.request('screen');
        } catch {
          lock = null; // refused (e.g. battery saver): the session still runs
        }
        asking = false;
        if (store.get().session.id === 'free') void sync();
      } else if (!want && lock) {
        const l = lock;
        lock = null;
        l.release().catch(() => {});
      }
    };
    let id = store.get().session.id;
    const unsub = store.subscribe(() => {
      const s = store.get();
      if (s.session.id === id) return;
      id = s.session.id;
      void sync();
      // phones show the session on the lock screen while sound plays
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata =
          id === 'free' ? null : new MediaMetadata({ title: `Break Ball · ${SESSION_BY_ID[id].label}`, artist: 'Slow Breath · Soft Focus' });
        navigator.mediaSession.playbackState = id === 'free' ? 'none' : 'playing';
      }
    });
    const vis = () => void sync();
    document.addEventListener('visibilitychange', vis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', vis);
      lock?.release().catch(() => {});
    };
  }, []);
}

/**
 * On opening: a session that was running when the page went away. If it was only a reload
 * (seen in the last minute), it carries on. Otherwise the time actually sat, up to the last
 * heartbeat, is logged, quietly, as long as it was at least a minute.
 */
function restoreSession() {
  const a = readActive();
  if (!a) return;
  const now = Date.now();
  const len = a.durationSec;
  const lastSat = (a.lastSeen + BEAT_MS - a.startedAt) / 1000;
  const fresh = now - a.lastSeen < 60_000;
  if (fresh && (len === 0 || (now - a.startedAt) / 1000 < len)) {
    store.set({ session: { id: a.id, startedAt: a.startedAt, durationSec: len }, sessionLength: a.id });
    setMode('session');
    return;
  }
  // a timed session that reached its end while away counts in full
  const done = len > 0 && (fresh || (now - a.startedAt) / 1000 >= len) && lastSat >= len - 30 ? len : Math.min(lastSat, len > 0 ? len : lastSat);
  if (done < MIN_LOG_SEC) {
    saveActive(null);
    return;
  }
  store.set({ session: { id: a.id, startedAt: a.startedAt, durationSec: len } });
  completeSession(Math.round(done), new Date(Math.min(now, a.startedAt + done * 1000)));
}

/** Ends timed sessions on completion and plays a soft chime; keeps the heartbeat going. */
export function useSessionClock(audio?: AudioEngine) {
  useEffect(() => {
    restoreSession();
    const hb = window.setInterval(beat, BEAT_MS);
    const away = () => beat();
    window.addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', away);
    const t = window.setInterval(() => {
      const { session } = store.get();
      if (session.id === 'free' || session.startedAt == null || session.durationSec <= 0) return;
      if ((Date.now() - session.startedAt) / 1000 >= session.durationSec) {
        // came back long after the end (a phone asleep): finish quietly, no late gong
        const late = (Date.now() - session.startedAt) / 1000 - session.durationSec;
        completeSession(session.durationSec);
        if (late < 30) audio?.chime();
      }
    }, 250);
    return () => {
      clearInterval(t);
      clearInterval(hb);
      window.removeEventListener('pagehide', away);
      document.removeEventListener('visibilitychange', away);
    };
  }, [audio]);
}

/** Re-render on an interval (for clocks / countdowns). */
export function useNow(ms: number, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, enabled]);
  return now;
}

/** Wires the audio engine to the store (enable/volume/material). */
export function useAudioSync(audio: AudioEngine) {
  useEffect(() => {
    let prev = store.get();
    audio.setVolume(prev.sound.volume);
    audio.setMix(prev.mix);
    audio.setMusicVolume(prev.musicVolume);
    audio.setMusicOn(prev.musicOn && prev.sound.enabled && prev.material === 'snow');
    // the song picker is gone: free the space a song chosen earlier took on this device
    try {
      indexedDB.deleteDatabase('break-ball');
    } catch {
      /* not available: nothing was stored */
    }
    // 24–26 December: the Winter Globe opens with its music on. Browsers allow sound only after a
    // tap or key, so the first one anywhere starts it, unless the music was switched off (that
    // choice is kept) or the tap itself already turned sound on or off. Listened for on window,
    // after the page's own handlers, so it never undoes the control that was tapped.
    const festive = christmasDays();
    const startMusic = (e: Event) => {
      const s = store.get();
      stopListening();
      if (s.sound.enabled || !s.musicOn || s.material !== 'snow') return;
      // a press on a control: wait for its click, which decides what it does
      if (e.type === 'pointerup' && (e.target as Element | null)?.closest?.('button, input, a')) {
        window.addEventListener('click', startMusic, { once: true });
        return;
      }
      store.set({ sound: { ...s.sound, enabled: true } });
    };
    const stopListening = () => {
      window.removeEventListener('pointerup', startMusic);
      window.removeEventListener('keydown', startMusic);
    };
    if (festive && prev.material === 'snow' && prev.musicOn) {
      window.addEventListener('pointerup', startMusic);
      window.addEventListener('keydown', startMusic);
    }
    const unsub = store.subscribe(() => {
      const s = store.get();
      if (s.sound.enabled !== prev.sound.enabled) {
        if (s.sound.enabled) audio.enable().catch(() => store.set({ sound: { ...s.sound, enabled: false } }));
        else audio.disable();
      }
      if (s.sound.volume !== prev.sound.volume) audio.setVolume(s.sound.volume);
      if (s.musicVolume !== prev.musicVolume) audio.setMusicVolume(s.musicVolume);
      if (s.material !== prev.material) audio.setMaterial(s.material);
      if (s.mix !== prev.mix) audio.setMix(s.mix);
      // the Christmas music belongs to the Winter Globe: it plays only while the globe is chosen
      if (s.musicOn !== prev.musicOn || s.sound.enabled !== prev.sound.enabled || s.material !== prev.material)
        audio.setMusicOn(s.musicOn && s.sound.enabled && s.material === 'snow');
      prev = s;
    });
    return () => {
      unsub();
      stopListening();
      window.removeEventListener('click', startMusic);
      audio.dispose();
    };
  }, [audio]);
}
