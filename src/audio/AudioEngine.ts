import { store } from '../state/store';
import type { MaterialId } from '../state/types';
import { breathAt, sessionElapsed } from '../time/breath';
import { soundLevel } from './level';
import { makeNoiseBuffers, type NoiseBuffers } from './noise';
import { MATERIAL_BY_ID } from '../data/materials';
import type { BedLayer, CueId, DriveId, VoiceSpec } from './spec';
import type { MixLevels } from '../state/types';

/**
 * Procedural ASMR soundscape. Each material has a quiet continuous bed and a
 * stream of sparse events; layers crossfade when the material changes.
 * Nothing is created until enable() is called from a user gesture.
 *
 * The engine has NO per-material code: each material's SoundSpec (declared in
 * its preset in data/materials.ts) picks bed layers and a voice from the fixed
 * library below. A new material = a new preset row; a genuinely new kind of
 * sound = a new voice here, like a new shader generator.
 *
 * Session mode damps sound the way it damps visuals: fewer ambient events,
 * longer attacks (no sharp transients), quieter touches and a darker bus.
 */

/** loudest each mixer channel gets at slider 1 (balances very different sources) */
const CH_MAX: Record<keyof MixLevels, number> = {
  orb: 1, rain: 0.5, wind: 0.45, waves: 0.55, birdsong: 0.6, fire: 0.22, tone40: 0.22, tone136: 0.07, binaural: 0.06, breath: 1.4,
};

const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private bus!: GainNode;
  private master!: GainNode;
  private nb!: NoiseBuffers;
  private layers = new Map<MaterialId, GainNode>();
  private breathGain!: GainNode;
  private stoppers: (() => void)[] = [];
  private timer: number | null = null;
  private currentMaterial: MaterialId | null = null;
  private volume = 0.6;
  private suspendTimer: number | null = null;
  private tone!: BiquadFilterNode;
  /** mixer: the material's own sound, and each independent channel */
  private orbBus!: GainNode;
  private ch = new Map<keyof MixLevels, GainNode>();
  private mix: MixLevels | null = null;
  /** 0 = play, 1 = full session damping; eased toward the store's pace */
  private calm = 0;
  enabled = false;

  async enable() {
    if (this.suspendTimer) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (!this.ctx) this.build();
    const ctx = this.ctx!;
    if (ctx.state !== 'running') await ctx.resume();
    this.enabled = true;
    this.setMaterial(store.get().material);
    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.4);
  }

  disable() {
    this.enabled = false;
    if (!this.ctx) return;
    if (this.currentMaterial) this.syncFiles(this.currentMaterial); // recordings stop with the sound
    const ctx = this.ctx;
    this.master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    this.suspendTimer = window.setTimeout(() => {
      if (!this.enabled && ctx.state === 'running') ctx.suspend();
    }, 1500);
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v)) * 0.9;
    if (this.ctx && this.enabled) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.15);
  }

  // ---- the Winter Globe's music ----
  // "Christmas Free Music" by PulseBox (public/audio/winter-globe.m4a, credited in CREDITS.md),
  // streamed through an <audio> element into the engine, so the volume, mute and the fades all
  // apply, and nothing heavy is decoded into memory. It loops while the globe is chosen.
  private musicWanted = false;
  private musicBus: GainNode | null = null;
  private musicEl: HTMLAudioElement | null = null;
  private musicPause = 0;
  setMusicOn(on: boolean) {
    this.musicWanted = on;
    if (!this.ctx) return;
    if (on && !this.musicBus) {
      this.musicBus = this.gain(0);
      this.musicBus.connect(this.bus);
    }
    if (!this.musicBus) return;
    const t = this.ctx.currentTime;
    if (on) {
      if (!this.musicEl) {
        const el = new Audio(`${import.meta.env.BASE_URL}audio/winter-globe.m4a`);
        el.loop = true;
        el.preload = 'auto';
        this.ctx.createMediaElementSource(el).connect(this.musicBus);
        this.musicEl = el;
      }
      clearTimeout(this.musicPause);
      if (this.musicEl.paused) {
        if (this.musicBus.gain.value < 0.01) this.musicEl.currentTime = 0; // from the top after a proper stop
        void this.musicEl.play().catch(() => {
          /* not allowed yet: it starts with the next tap (revive) */
        });
      }
    } else if (this.musicEl) {
      // let it fade, then stop the stream
      clearTimeout(this.musicPause);
      this.musicPause = window.setTimeout(() => {
        if (!this.musicWanted) this.musicEl?.pause();
      }, 3500);
    }
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(on ? AudioEngine.MUSIC_LEVEL * this.musicVol : 0, t, on ? 0.8 : 0.7);
  }
  /** full scale for the music; the slider's 0.7 default gives the old fixed level (0.35) */
  private static readonly MUSIC_LEVEL = 0.5;
  private musicVol = 0.7;
  /** the music slider: a short glide (no zipper noise or clicks while dragging) */
  setMusicVolume(v: number) {
    this.musicVol = Math.min(1, Math.max(0, v));
    if (!this.ctx || !this.musicBus || !this.musicWanted) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(AudioEngine.MUSIC_LEVEL * this.musicVol, t, 0.08);
  }

  /** Mixer levels (0..1 each). */
  setMix(levels: MixLevels) {
    this.mix = levels;
    if (!this.ctx) return;
    (Object.keys(levels) as (keyof MixLevels)[]).forEach((k) => k !== 'orb' && k !== 'breath' && levels[k] > 0 && this.ensureChannel(k));
    const t = this.ctx.currentTime;
    this.ch.forEach((g, k) => g.gain.setTargetAtTime(CH_MAX[k] * levels[k], t, 0.3));
  }

  setMaterial(id: MaterialId) {
    if (!this.ctx) return;
    this.currentMaterial = id;
    this.switchedAt = this.ctx.currentTime;
    if (!this.layers.has(id)) {
      const g = this.ctx.createGain();
      g.gain.value = 0;
      g.connect(this.orbBus);
      this.layers.set(id, g);
      // a material with a recording builds its synth bed behind its own gain, so the bed can
      // step aside once the recording is actually playing (and come back if it fails)
      let bedOut = g;
      if (MATERIAL_BY_ID[id].sound.file) {
        bedOut = this.ctx.createGain();
        bedOut.connect(g);
        this.synth.set(id, bedOut);
      }
      this.beds.set(id, this.collecting(() => this.buildBed(id, bedOut)));
    }
    const t = this.ctx.currentTime;
    this.layers.forEach((g, k) => g.gain.setTargetAtTime(k === id ? 1 : 0, t, 0.7));
    this.syncFiles(id);
  }

  // ---- recordings a material can bring (sound.file, e.g. the fireplace) ----
  // Streamed through an <audio> element into that material's own layer, so it fades with the
  // material crossfade and follows the "Material sound" slider. A missing or unplayable file is
  // remembered and never retried; the synthesised bed plays on its own then.
  private files = new Map<MaterialId, HTMLAudioElement>();
  private fileMissing = new Set<string>();
  private filePause = new Map<MaterialId, number>();
  /** the synth bed of a material that has a recording, and which recordings are really playing */
  private synth = new Map<MaterialId, GainNode>();
  private fileLive = new Set<MaterialId>();
  private setFileLive(id: MaterialId, live: boolean) {
    if (live) this.fileLive.add(id);
    else this.fileLive.delete(id);
    const g = this.synth.get(id);
    if (g && this.ctx) g.gain.setTargetAtTime(live ? 0 : 1, this.ctx.currentTime, 0.6);
  }
  private syncFiles(current: MaterialId) {
    if (!this.ctx) return;
    const want = MATERIAL_BY_ID[current]?.sound.file;
    if (want && this.enabled && !this.fileMissing.has(want)) {
      let el = this.files.get(current);
      if (!el) {
        el = new Audio(`${import.meta.env.BASE_URL}${want}`);
        el.loop = true;
        el.preload = 'auto';
        el.addEventListener('error', () => {
          this.fileMissing.add(want);
          this.files.delete(current);
          this.setFileLive(current, false);
        });
        // the real recording takes over from the synthesised bed and its random crackles
        el.addEventListener('playing', () => this.setFileLive(current, true));
        try {
          const src = this.ctx.createMediaElementSource(el);
          const fileGain = this.gain(0.2); // recordings are normalised to -21 LUFS; this sits them with the other beds
          src.connect(fileGain).connect(this.layers.get(current)!);
          this.files.set(current, el);
        } catch {
          this.fileMissing.add(want);
        }
      }
      clearTimeout(this.filePause.get(current));
      if (el && el.paused) void el.play().catch(() => { /* starts on the next gesture (revive) */ });
    }
    // everything else stops once its fade-out is over
    this.files.forEach((el, id) => {
      if (id === current && this.enabled) return;
      clearTimeout(this.filePause.get(id));
      this.filePause.set(id, window.setTimeout(() => el.pause(), 3000));
    });
  }

  /** a material's running bed: what to stop, and its drive gains, so it can be taken down */
  private beds = new Map<MaterialId, { stops: (() => void)[]; drives: GainNode[] }>();
  private switchedAt = 0;
  private collect: { stops: (() => void)[]; drives: GainNode[] } | null = null;
  private collecting(f: () => void) {
    const c = { stops: [] as (() => void)[], drives: [] as GainNode[] };
    this.collect = c;
    try {
      f();
    } finally {
      this.collect = null;
    }
    return c;
  }
  /** take down beds that have faded out (a few seconds after switching away) */
  private reapBeds() {
    if (!this.ctx || this.ctx.currentTime - this.switchedAt < 4) return;
    this.layers.forEach((g, id) => {
      if (id === this.currentMaterial) return;
      const bed = this.beds.get(id);
      bed?.stops.forEach((stop) => {
        try {
          stop();
        } catch {
          /* already stopped */
        }
      });
      bed?.drives.forEach((d) => this.drives.forEach((list, k) => this.drives.set(k, list.filter((x) => x !== d))));
      g.disconnect();
      this.layers.delete(id);
      this.beds.delete(id);
    });
  }

  /** A named one-shot the scene asks for (e.g. honey: a thread letting go). Silent if the material has none. */
  cue(material: MaterialId, name: CueId, intensity: number, pan: number) {
    const v = MATERIAL_BY_ID[material].sound.cues?.[name];
    if (!this.ctx || !this.enabled || !v) return;
    const amp = (0.6 + 0.6 * intensity) * (1 - 0.4 * this.calm);
    this.voice(v, this.ctx.currentTime + 0.005, amp, pan, this.orbBus, true);
  }

  /** when each sounding bubble-wrap snap ends (to cap how many overlap) */
  private snaps: number[] = [];
  /** ice cracks still sounding (end times) and the last one's start: caps overlap so fast taps never pile up */
  private iceHits: number[] = [];
  private iceLast = 0;
  private iceSeed = 0;
  /** bed layers that follow a live value from the scene */
  private drives = new Map<DriveId, GainNode[]>();
  /** A live value from the scene (0..1), eased: bed layers marked follow ride it. */
  drive(name: DriveId, value: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of this.drives.get(name) ?? []) g.gain.setTargetAtTime(0.25 + 1.25 * value, t, 0.8);
  }

  /** Tactile feedback for click / drag on the orb. */
  touch(material: MaterialId, intensity: number, pan: number) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + 0.005;
    // session: touches are quieter and softer-edged
    const amp = (0.6 + 0.6 * intensity) * (1 - 0.4 * this.calm);
    this.event(material, t, amp, pan, this.orbBus, true);
    // Winter Globe: a tap sets off the gold glitter burst; it sounds like a little magic
    if (material === 'snow' && intensity > 0.8) this.glitter(t, amp, pan);
  }

  /**
   * Glitter: a soft cascade of tiny high chimes (a C-major pentatonic, so it always sounds sweet),
   * thinning and falling as the sparkles drift down, over a breath of airy shimmer.
   */
  private glitter(t: number, amp: number, pan: number) {
    const ctx = this.ctx!;
    const scale = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93]; // C5..A6
    const n = 16 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      const ti = t + 1.1 * k * k + Math.random() * 0.05; // quick at first, then sparser
      // starts high and drifts lower, like the glitter settling
      const idx = Math.max(0, Math.min(scale.length - 1, Math.round((1 - k) * (scale.length - 1) + (Math.random() - 0.5) * 3)));
      const f = 440 * Math.pow(2, (scale[idx] + 12 - 69) / 12);
      const out = this.oneShot(Math.max(-1, Math.min(1, pan + (Math.random() - 0.5) * 0.9)), this.orbBus, 2);
      const a0 = 0.022 * amp * (1 - 0.6 * k);
      const dec = 0.35 + 0.5 * Math.random();
      for (const [r, g, d] of [[1, 1, 1], [2.76, 0.25, 0.45], [5.4, 0.08, 0.25]] as const) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * r;
        o.connect(this.env(ti, 0.003, dec * d, a0 * g, out));
        o.start(ti);
        o.stop(ti + dec * d + 0.2);
      }
    }
    // the shimmer underneath
    const out = this.oneShot(pan, this.orbBus, 2.5);
    this.burst(this.nb.white, t, 1.6)
      .connect(this.filter('bandpass', 7000, 0.8))
      .connect(this.env(t, 0.06, 1.2, 0.009 * amp, out));
  }

  /**
   * End of session: a gong, as a release rather than an alarm. A soft mallet
   * strike, inharmonic metal partials, the gong's slow "bloom" (upper partials
   * swell a moment after the hit), and a long ring-out. Plays at the session
   * end even though the session calm is still in effect, so it is never sharp.
   */
  chime() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.08;
    const f0 = 98; // G2
    // [ratio, level, attack, decay, bloom delay]
    const partials: [number, number, number, number, number][] = [
      [1, 0.09, 0.03, 12, 0],
      [1.48, 0.05, 0.05, 9, 0.4],
      [2.0, 0.045, 0.06, 10, 0.25],
      [2.66, 0.035, 0.3, 7, 0.9],
      [3.3, 0.028, 0.5, 6, 1.3],
      [4.17, 0.02, 0.7, 5, 1.8],
      [5.43, 0.012, 0.9, 3.5, 2.2],
    ];
    const out = this.gain(1);
    out.connect(this.bus);
    window.setTimeout(() => out.disconnect(), 20000); // the gong has rung out by then
    for (const [ratio, level, attack, decay, bloom] of partials) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      // a slight beating pair per partial gives the metallic shimmer
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o.frequency.value = f0 * ratio;
      o2.frequency.value = f0 * ratio * 1.0035;
      const g = ctx.createGain();
      const ts = t + bloom;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(level * 0.35, t + 0.02);
      g.gain.linearRampToValueAtTime(level, ts + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, ts + attack + decay);
      o.connect(g);
      o2.connect(g);
      g.connect(out);
      const end = ts + attack + decay + 0.5;
      o.start(t);
      o2.start(t);
      o.stop(end);
      o2.stop(end);
    }
    // the soft mallet: a short, low, filtered thump
    this.burst(this.nb.brown, t, 0.25)
      .connect(this.filter('lowpass', 180))
      .connect(this.env(t, 0.015, 0.25, 0.12, out));
  }

  dispose() {
    this.files.forEach((el) => el.pause());
    this.files.clear();
    this.filePause.forEach((t) => clearTimeout(t));
    if (this.timer) clearInterval(this.timer);
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    this.timer = null;
    this.stoppers.forEach((s) => {
      try {
        s();
      } catch {
        /* already stopped */
      }
    });
    this.stoppers = [];
    this.layers.clear();
    this.beds.clear();
    this.unwatch?.();
    this.musicEl?.pause();
    this.musicEl = null;
    this.musicBus = null;
    this.ctx?.close();
    this.ctx = null;
    this.enabled = false;
  }

  // ---------------------------------------------------------------------------

  private build() {
    // iPhone: say this is music-like playback, so the mute switch and a dimmed screen don't stop it
    const ses = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (ses) ses.type = 'playback';
    const ctx = new AudioContext({ latencyHint: 'playback' });
    this.ctx = ctx;
    this.nb = makeNoiseBuffers(ctx);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 9000;
    this.tone = lp; // darkened in session mode
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.3;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.bus = ctx.createGain();
    this.bus.connect(lp).connect(comp).connect(this.master).connect(ctx.destination);
    // listening only: the visuals answer what is actually heard (after the volume)
    this.ear = ctx.createAnalyser();
    this.ear.fftSize = 1024;
    this.ear.smoothingTimeConstant = 0.8;
    this.master.connect(this.ear);

    // mixer channels, each with its own level
    const mixCh = (k: keyof MixLevels) => {
      const g = this.gain(0);
      g.connect(this.bus);
      this.ch.set(k, g);
      return g;
    };
    this.orbBus = mixCh('orb');
    // material beds are built when a material is chosen and taken down once faded out
    // (see setMaterial / reapBeds): only what is heard is running, so long sessions stay light

    // breath cues: a soft filtered air swell that follows the breath rhythm
    this.breathGain = ctx.createGain();
    this.breathGain.gain.value = 0;
    const bsrc = this.loop(this.nb.pink);
    const bf = ctx.createBiquadFilter();
    bf.type = 'lowpass';
    bf.frequency.value = 520;
    bsrc.connect(bf).connect(this.breathGain).connect(mixCh('breath'));

    // every other channel: built the first time its slider is turned up (ensureChannel), so
    // nothing silent is ever running
    (['rain', 'wind', 'waves', 'birdsong', 'fire', 'tone40', 'tone136', 'binaural'] as const).forEach(mixCh);

    if (this.mix) this.setMix(this.mix);

    this.lastTick = ctx.currentTime;
    this.timer = window.setInterval(() => this.tick(), 90);
    if (this.musicWanted) this.setMusicOn(true);
    this.watch(ctx);
  }

  // ---- staying alive through long sessions ----
  private unwatch: (() => void) | null = null;
  private resumeAt = 0;
  /**
   * The browser or the phone can suspend or interrupt audio (another app's sound, a call, the
   * screen dimming, the tab going to the background). Whenever we are meant to be playing and
   * the context is not running, ask for it back: right away, again when the page is visible,
   * and on the next touch or key (some browsers only allow it from a gesture).
   */
  private watch(ctx: AudioContext) {
    const back = () => this.revive();
    ctx.onstatechange = back;
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    window.addEventListener('pointerdown', back, true);
    window.addEventListener('keydown', back, true);
    this.unwatch = () => {
      ctx.onstatechange = null;
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('pointerdown', back, true);
      window.removeEventListener('keydown', back, true);
    };
  }
  private revive() {
    // the music stream can be stopped by the system too (a call, another app): pick it up again
    if (this.enabled && this.musicWanted && this.musicEl?.paused) void this.musicEl.play().catch(() => {});
    const fileEl = this.currentMaterial ? this.files.get(this.currentMaterial) : undefined;
    if (this.enabled && fileEl?.paused) void fileEl.play().catch(() => {});
    const ctx = this.ctx;
    if (!ctx || !this.enabled || ctx.state === 'running' || ctx.state === 'closed') return;
    if (performance.now() - this.resumeAt < 800) return;
    this.resumeAt = performance.now();
    ctx.resume().then(() => {
      // pick the level back up smoothly where it was meant to be
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.4);
    }).catch(() => {});
  }

  // ---- channels built on demand ----
  private built = new Set<keyof MixLevels>();
  private ensureChannel(k: keyof MixLevels) {
    if (this.built.has(k) || !this.ctx) return;
    this.built.add(k);
    const out = this.ch.get(k)!;
    switch (k) {
      // rain is a recording; the synthesised rain only plays if it can't be loaded
      case 'rain': this.built.delete(k); this.ensureRecording('rain', () => this.buildRain(out)); break;
      case 'wind': this.buildWind(out); break;
      case 'waves': this.buildWaves(out); break;
      case 'birdsong': this.built.delete(k); this.ensureRecording('birdsong'); break;
      // the same campfire recording the Campfire scene plays, as a bed of its own
      case 'fire': this.built.delete(k); this.ensureRecording('fire'); break;
      // pure tones (labelled neutrally in the UI: frequency only, no claims)
      case 'tone40': this.osc('sine', 40).connect(out); break;
      case 'tone136': this.osc('sine', 136.1).connect(out); break;
      case 'binaural': {
        // a slightly different tone in each ear (only works on headphones)
        const merge = this.ctx.createChannelMerger(2);
        this.osc('sine', 200).connect(merge, 0, 0);
        this.osc('sine', 206).connect(merge, 0, 1);
        merge.connect(out);
        break;
      }
      default: break;
    }
  }

  private loop(buf: AudioBuffer): AudioBufferSourceNode {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.loopStart = 0;
    s.loopEnd = buf.duration;
    s.start(ctx.currentTime, Math.random() * buf.duration);
    (this.collect?.stops ?? this.stoppers).push(() => s.stop());
    return s;
  }

  private osc(type: OscillatorType, f: number): OscillatorNode {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.start();
    (this.collect?.stops ?? this.stoppers).push(() => o.stop());
    return o;
  }

  private filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
    const b = this.ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  private gain(v: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    return g;
  }

  /** slow LFO into an AudioParam */
  private lfo(param: AudioParam, rate: number, depth: number) {
    const o = this.osc('sine', rate);
    const g = this.gain(depth);
    o.connect(g).connect(param);
  }

  /** Build a material's continuous bed from its spec. */
  private buildBed(id: MaterialId, out: GainNode) {
    for (const layer of MATERIAL_BY_ID[id].sound.bed) this.buildLayer(layer, out);
  }

  private buildLayer(L: BedLayer, out: GainNode) {
    const f = this.filter(L.filter.type, L.filter.freq, L.filter.q ?? 0.7);
    const g = this.gain(L.gain);
    if (L.lfo) this.lfo(L.lfo.target === 'freq' ? f.frequency : g.gain, L.lfo.rate, L.lfo.depth);
    if (L.kind === 'noise') {
      this.loop(this.nb[L.color]).connect(f);
      if (L.follow) {
        const d = this.gain(0.5);
        const list = this.drives.get(L.follow) ?? [];
        list.push(d);
        this.drives.set(L.follow, list);
        this.collect?.drives.push(d);
        f.connect(g).connect(d).connect(out);
        return;
      }
    } else {
      L.freqs.forEach((hz, i) => {
        const o = this.osc(L.wave, hz);
        if (L.drift) this.lfo(o.frequency, 0.07 + Math.random() * 0.05, L.drift);
        const og = this.gain(L.levels?.[i] ?? 1);
        if (L.swell) this.lfo(og.gain, L.swell.rate + i * 0.03, L.swell.depth);
        o.connect(og).connect(f);
      });
    }
    f.connect(g).connect(out);
  }

  // ---- recorded nature ----
  private recordings = new Set<string>();

  /**
   * Fetch, decode and loop a CC0 field recording (public/audio, credited in
   * CREDITS.md). The end is crossfaded into the start, so the loop has no seam.
   * Fails quietly (e.g. offline before the file was cached): the channel stays silent, or plays
   * its synthesised stand-in (`fallback`) if it has one.
   */
  private async ensureRecording(k: 'birdsong' | 'rain' | 'fire', fallback?: () => void) {
    if (this.recordings.has(k) || !this.ctx) return;
    this.recordings.add(k);
    const ctx = this.ctx;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}audio/${k === 'fire' ? 'fireplace' : k}.m4a`);
      if (!res.ok) throw new Error(String(res.status));
      const raw = await ctx.decodeAudioData(await res.arrayBuffer());
      const fade = Math.min(Math.floor(raw.sampleRate * 2), Math.floor(raw.length / 4));
      const len = raw.length - fade;
      const buf = ctx.createBuffer(raw.numberOfChannels, len, raw.sampleRate);
      for (let c = 0; c < raw.numberOfChannels; c++) {
        const src = raw.getChannelData(c);
        const out = buf.getChannelData(c);
        out.set(src.subarray(0, len));
        // equal-power: the last `fade` samples flow into the first ones
        for (let i = 0; i < fade; i++) {
          const x = i / fade;
          out[i] = src[i] * Math.sin((x * Math.PI) / 2) + src[len + i] * Math.cos((x * Math.PI) / 2);
        }
      }
      if (this.ctx !== ctx) return;
      this.loop(buf).connect(this.ch.get(k)!);
    } catch {
      if (fallback && this.ctx === ctx) {
        fallback();
        this.built.add(k); // the stand-in stays for this session
        return;
      }
      this.recordings.delete(k); // try again next time the slider moves
    }
  }

  // ---- nature beds ----
  private buildRain(out: GainNode) {
    // steady wash of distant rain; close drops are scheduled as grains in tick()
    const s = this.loop(this.nb.pink);
    s.connect(this.filter('highpass', 500)).connect(this.filter('lowpass', 7000)).connect(this.gain(0.5)).connect(out);
    const w = this.loop(this.nb.white);
    const g = this.gain(0.12);
    this.lfo(g.gain, 0.07, 0.04);
    w.connect(this.filter('bandpass', 4200, 0.6)).connect(g).connect(out);
    this.rainOut = out;
  }
  private rainOut: GainNode | null = null;

  private buildWind(out: GainNode) {
    const s = this.loop(this.nb.pink);
    const f = this.filter('bandpass', 480, 1.4);
    this.lfo(f.frequency, 0.045, 260); // the pitch of the wind wanders
    const g = this.gain(0.7);
    this.lfo(g.gain, 0.09, 0.35); // gusts
    s.connect(f).connect(g).connect(out);
    const b = this.loop(this.nb.brown);
    b.connect(this.filter('lowpass', 180)).connect(this.gain(0.35)).connect(out);
  }

  private buildWaves(out: GainNode) {
    // each wave: a swell that opens the filter as it rises and settles as it draws back (~9 s)
    const s = this.loop(this.nb.pink);
    const f = this.filter('lowpass', 700, 0.5);
    this.lfo(f.frequency, 0.11, 520);
    const g = this.gain(0.55);
    this.lfo(g.gain, 0.11, 0.42);
    s.connect(f).connect(g).connect(out);
    const b = this.loop(this.nb.brown);
    b.connect(this.filter('lowpass', 220)).connect(this.gain(0.4)).connect(out);
  }

  private ear!: AnalyserNode;
  private wave = new Float32Array(1024);
  private spec = new Uint8Array(512);
  private listen() {
    let energy = 0, low = 0, tone = 0;
    if (this.enabled && this.ear) {
      this.ear.getFloatTimeDomainData(this.wave);
      let sum = 0;
      for (const x of this.wave) sum += x * x;
      energy = Math.min(1, Math.sqrt(sum / this.wave.length) * 11);
      this.ear.getByteFrequencyData(this.spec);
      for (let i = 0; i < 6; i++) low += this.spec[i] / 255 / 6;
      const m = store.get().mix;
      tone = Math.min(1, (m.tone40 + m.tone136 + m.binaural) * 1.2);
    }
    // eased twice (here and in the scene): it swells, it never jumps
    soundLevel.energy += (energy - soundLevel.energy) * 0.12;
    soundLevel.low += (low - soundLevel.low) * 0.12;
    soundLevel.tone += (tone - soundLevel.tone) * 0.08;
  }

  private tick() {
    const ctx = this.ctx;
    this.listen();
    if (!ctx || !this.enabled) return;
    const s = store.get();
    if (s.material !== this.currentMaterial) this.setMaterial(s.material);
    const now = ctx.currentTime;
    // the real time since the last tick: timers slow down in a background tab, so a fixed step
    // would thin out the sound; clamped, so a long stall never fires a burst of events
    const dt = Math.min(1, Math.max(0, now - this.lastTick));
    this.lastTick = now;
    if (dt <= 0) return;
    this.reapBeds();
    // ease toward the session pace, like the visuals (pace 0.25 -> calm 1, pace 1 -> calm 0)
    const calmTarget = Math.min(1, Math.max(0, (1 - s.pace) / 0.75));
    this.calm += (calmTarget - this.calm) * (1 - Math.exp(-dt * 0.6));
    this.tone.frequency.setTargetAtTime(9000 - 5500 * this.calm, now, 0.8);
    const rateK = 1 - 0.65 * this.calm; // fewer ambient events in a session
    this.layers.forEach((g, id) => {
      const w = g.gain.value;
      if (w < 0.03 && id !== s.material) return;
      const lambda = this.fileLive.has(id) ? 0 : MATERIAL_BY_ID[id].sound.rate * rateK * dt;
      let n = 0;
      // Poisson-ish: multiple events possible for dense layers
      let p = Math.random();
      while (p < lambda && n < 4) {
        this.event(id, now + Math.random() * dt, rnd(0.4, 1), rnd(-0.7, 0.7), g, false);
        n++;
        p += Math.random();
      }
    });
    // close raindrops: tiny bright grains, density follows the rain level
    const rain = s.mix.rain;
    if (rain > 0.01 && this.rainOut) {
      const n = Math.round(30 * rain * dt * (0.6 + Math.random() * 0.8) + Math.random() * 0.5);
      for (let i = 0; i < n; i++) {
        const ti = now + Math.random() * dt;
        const dur = rnd(0.004, 0.012);
        this.burst(this.nb.white, ti, dur)
          .connect(this.filter('bandpass', rnd(2500, 7000), 2))
          .connect(this.env(ti, 0.001, dur, rnd(0.05, 0.16), this.oneShot(rnd(-0.8, 0.8), this.rainOut, 1)));
      }
    }
    const active = s.session.id !== 'free' && s.session.startedAt != null;
    const b = active ? breathAt(sessionElapsed(s.session.startedAt), s.breathPreset).value : 0;
    // eases in quickly with the breath, and fades out slowly when the session ends
    this.breathGain.gain.setTargetAtTime(active ? 0.03 + 0.09 * b : 0, now, active ? 0.25 : 1.5);
  }

  private lastTick = 0;

  /**
   * The start of a one-shot sound: a panner into dest, disconnected again once the sound is
   * surely over. Everything a one-shot creates hangs off this panner, so cutting it lets the
   * whole chain go (some browsers otherwise keep finished nodes alive, and over a 42 or 60
   * minute session that built up until the audio stuttered).
   */
  private oneShot(pan: number, dest: AudioNode, lifeSec: number): StereoPannerNode {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = pan;
    p.connect(dest);
    window.setTimeout(() => p.disconnect(), (lifeSec + 1) * 1000);
    return p;
  }

  private env(t: number, a: number, d: number, peak: number, dest: AudioNode): GainNode {
    // session: no sharp transients, every attack is stretched
    a = Math.max(a, 0.12 * this.calm);
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(dest);
    return g;
  }

  private burst(buf: AudioBuffer, t: number, dur: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    s.start(t, Math.random() * (buf.duration - dur - 0.05), dur + 0.05);
    return s;
  }

  /** One-shot sound for a material: plays the voice its preset declares. */
  private event(id: MaterialId, t: number, amp: number, pan: number, dest: AudioNode, touch: boolean) {
    this.voice(MATERIAL_BY_ID[id].sound.event, t, amp, pan, dest, touch);
  }

  /** The voice library. Each recipe is generic; materials supply the numbers. */
  private voice(v: VoiceSpec, t: number, amp: number, pan: number, dest: AudioNode, touch: boolean) {
    const ctx = this.ctx!;
    const out = this.oneShot(pan, dest, 9); // no voice lasts longer than a few seconds
    const tw = (pair: [number, number]) => (touch ? pair[0] : pair[1]);
    switch (v.voice) {
      case 'pluck': {
        const o = ctx.createOscillator();
        o.type = v.wave;
        o.frequency.value = pick(v.notes) * (touch ? 1 : v.ambientOctave);
        const d = tw(v.decay);
        o.connect(this.filter('lowpass', v.lowpass)).connect(this.env(t, 0.01, d, v.amp * amp, out));
        o.start(t);
        o.stop(t + d + 0.3);
        break;
      }
      case 'sparkle': {
        // a short run of little bells down (or up) a pentatonic scale, each a touch quieter
        const n = Math.max(3, Math.round(tw(v.count)));
        const up = Math.random() < 0.3;
        let k = up ? 0 : v.notes.length - 1;
        for (let i = 0; i < n; i++) {
          const ti = t + i * v.gap * rnd(0.75, 1.3);
          const f = v.notes[Math.max(0, Math.min(v.notes.length - 1, k))];
          k += (up ? 1 : -1) * (Math.random() < 0.75 ? 1 : 2);
          if (k < 0 || k >= v.notes.length) k = up ? 0 : v.notes.length - 1;
          const a = v.amp * amp * (1 - (0.55 * i) / n) * rnd(0.7, 1);
          for (const [ratio, lvl] of [[1, 1], [2.01, 0.18], [3.98, 0.05]] as const) {
            const o = ctx.createOscillator();
            o.type = 'sine';
            o.frequency.value = f * ratio;
            o.connect(this.env(ti, 0.002, v.decay * (ratio === 1 ? 1 : 0.5), a * lvl, out));
            o.start(ti);
            o.stop(ti + v.decay + 0.2);
          }
        }
        // glitter: a faint high shimmer under the run
        const sd = n * v.gap + 0.3;
        this.burst(this.nb.white, t, sd)
          .connect(this.filter('bandpass', 5200, 1.5))
          .connect(this.env(t, sd * 0.3, sd * 0.7, v.amp * amp * 0.12, out));
        break;
      }
      case 'bell': {
        const f0 = pick(v.notes);
        for (const [ratio, a, d] of v.partials) {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.value = f0 * ratio;
          o.connect(this.env(t, 0.003, d, v.amp * amp * a, out));
          o.start(t);
          o.stop(t + d + 0.3);
        }
        break;
      }
      case 'blob': {
        const f = pick(v.notes);
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * v.drop, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
        o.connect(this.filter('lowpass', v.lowpass)).connect(this.env(t, 0.006, v.decay, v.amp * amp, out));
        o.start(t);
        o.stop(t + v.decay + 0.3);
        if (v.thud > 0) {
          const n = this.burst(this.nb.brown, t, 0.08);
          n.connect(this.filter('lowpass', 220)).connect(this.env(t, 0.004, 0.07, v.thud * amp, out));
        }
        break;
      }
      case 'grains': {
        const count = Math.round(tw(v.count) * (1 - 0.5 * this.calm));
        for (let i = 0; i < Math.max(1, count); i++) {
          const ti = t + (touch ? Math.random() * v.spread : 0);
          const dur = rnd(v.dur[0], v.dur[1]);
          const n = this.burst(this.nb.white, ti, dur);
          n.connect(this.filter('bandpass', rnd(v.band[0], v.band[1]), v.q)).connect(this.env(ti, 0.002, dur, v.amp * amp, out));
        }
        break;
      }
      case 'swell': {
        const dur = tw(v.dur);
        const n = this.burst(this.nb[v.color], t, dur + 0.2);
        const f = this.filter('lowpass', v.sweep[0], 0.5);
        f.frequency.setValueAtTime(v.sweep[0], t);
        f.frequency.exponentialRampToValueAtTime(v.sweep[1], t + dur * 0.45);
        f.frequency.exponentialRampToValueAtTime(v.sweep[2], t + dur);
        n.connect(f).connect(this.env(t, dur * 0.4, dur * 0.6, v.amp * amp, out));
        break;
      }
      case 'drop': {
        const chirp = (at: number, f0: number, level: number) => {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(f0, at);
          o.frequency.exponentialRampToValueAtTime(f0 * v.chirp, at + 0.055);
          o.connect(this.env(at, 0.002, v.decay, level, out));
          o.start(at);
          o.stop(at + v.decay + 0.3);
        };
        const f0 = rnd(v.range[0], v.range[1]);
        chirp(t, f0, v.amp * amp);
        if (touch && v.echo > 0) chirp(t + 0.12, f0 * 0.8, v.amp * amp * v.echo);
        break;
      }
      case 'crackle': {
        // fracture: a few tiny bright clicks, then a soft low settling
        const n = Math.max(1, Math.round(tw(v.ticks) * (1 - 0.5 * this.calm)));
        for (let i = 0; i < n; i++) {
          const ti = t + (touch ? Math.random() * v.spread : 0) + i * rnd(v.gap?.[0] ?? 0.008, v.gap?.[1] ?? 0.03);
          const dur = rnd(0.002, 0.006);
          this.burst(this.nb.white, ti, dur)
            .connect(this.filter('bandpass', rnd(v.band[0], v.band[1]), v.q ?? 3))
            .connect(this.env(ti, 0.001, dur, v.amp * amp * rnd(0.5, 1), out));
        }
        if (v.settle > 0) {
          const ts = t + (touch ? v.spread : 0.05);
          this.burst(this.nb.brown, ts, 0.4)
            .connect(this.filter('lowpass', 300))
            .connect(this.env(ts, 0.06, 0.35, v.settle * amp, out));
        }
        break;
      }
      case 'icecrack': {
        // Real ice is not one click: the crack starts with a crisp snap, runs through the block as a
        // quick uneven chain of ticks (faster, then slower, like a root branching), knocks woodily where
        // it hits a flaw, and the whole body answers with a low groan. Lake ice adds a falling "pew".
        // Mostly in the 150-900 Hz body of the sound; the snap alone reaches higher, rolled off.
        const now = ctx.currentTime;
        this.iceHits = this.iceHits.filter((x) => x > now);
        if (t - this.iceLast < 0.09 || this.iceHits.length >= 3) break; // cooldown + polyphony cap
        this.iceLast = t;
        this.iceSeed = (this.iceSeed + 1 + Math.floor(Math.random() * 3)) % 7; // no two in a row alike
        const pitch = rnd(0.86, 1.14) * (1 + (this.iceSeed - 3) * 0.025);
        // repeats in a burst come out a little quieter, so a flurry of taps never builds up
        const crowd = 1 / (1 + this.iceHits.length * 0.45);
        const a = v.amp * amp * crowd * (touch ? 1 : 0.45);
        // 1. the snap
        this.burst(this.nb.white, t, 0.006)
          .connect(this.filter('bandpass', 1700 * pitch, 0.8))
          .connect(this.filter('lowpass', 3200))
          .connect(this.env(t, 0.0015, 0.03, a * 0.55, out));
        // 2. the crack running: ticks whose spacing speeds up, then slows as it dies out
        const n = touch ? Math.round(rnd(9, 16)) : Math.round(rnd(3, 6));
        let ti = t + 0.012;
        for (let i = 0; i < n; i++) {
          const x = i / Math.max(1, n - 1);
          ti += (0.006 + 0.05 * Math.pow(Math.abs(x - 0.35), 1.6)) * rnd(0.6, 1.5);
          const dur = rnd(0.003, 0.012);
          const lv = a * (1 - 0.7 * x) * rnd(0.45, 1);
          this.burst(this.nb.white, ti, dur)
            .connect(this.filter('bandpass', rnd(260, 900) * pitch, rnd(4, 9)))
            .connect(this.env(ti, 0.001, dur + 0.02, lv * 0.9, out));
          // 3. a woody knock where it meets a flaw: the "root" in the sound
          if (Math.random() < 0.28) {
            const o = ctx.createOscillator();
            o.type = 'sine';
            const f = rnd(120, 190) * pitch;
            o.frequency.setValueAtTime(f * 1.25, ti);
            o.frequency.exponentialRampToValueAtTime(f, ti + 0.03);
            o.connect(this.env(ti, 0.002, 0.07, lv * 0.7, out));
            o.start(ti);
            o.stop(ti + 0.12);
          }
        }
        // 4. the groan: the block flexing, a rough low tone gliding down, slowly wavering
        const gd = touch ? rnd(0.45, 0.8) : rnd(0.3, 0.5);
        const gt = t + 0.03;
        const g0 = rnd(150, 210) * pitch;
        const gr = ctx.createOscillator();
        gr.type = 'sawtooth';
        gr.frequency.setValueAtTime(g0, gt);
        gr.frequency.exponentialRampToValueAtTime(g0 * 0.82, gt + gd);
        const wob = ctx.createOscillator();
        const wobG = ctx.createGain();
        wob.frequency.value = rnd(9, 17); // the grain of the creak
        wobG.gain.value = g0 * 0.05;
        wob.connect(wobG).connect(gr.frequency);
        gr.connect(this.filter('bandpass', 320 * pitch, 2.5))
          .connect(this.filter('lowpass', 700))
          .connect(this.env(gt, 0.05, gd, a * 0.32, out));
        gr.start(gt);
        wob.start(gt);
        gr.stop(gt + gd + 0.1);
        wob.stop(gt + gd + 0.1);
        // 5. lake ice's "pew": sound running along the sheet, high falling to low (touch only, often)
        if (touch && Math.random() < 0.55) {
          const pt = t + rnd(0.02, 0.08);
          const pw = ctx.createOscillator();
          pw.type = 'sine';
          pw.frequency.setValueAtTime(rnd(1000, 1300) * pitch, pt);
          pw.frequency.exponentialRampToValueAtTime(rnd(280, 380) * pitch, pt + 0.22);
          pw.connect(this.env(pt, 0.004, 0.24, a * 0.16, out));
          pw.start(pt);
          pw.stop(pt + 0.35);
        }
        // 6. settling: a soft low shuffle as the pieces bed in
        const st = t + rnd(0.18, 0.3);
        this.burst(this.nb.brown, st, 0.5)
          .connect(this.filter('lowpass', 260))
          .connect(this.env(st, 0.08, 0.42, a * 0.4, out));
        this.iceHits.push(t + Math.max(gd, 0.5) + 0.1);
        break;
      }
      case 'snap': {
        // at most about 8 at once, so a fast swipe stays pleasant (they also pass the compressor)
        const now = ctx.currentTime;
        this.snaps = this.snaps.filter((x) => x > now);
        if (this.snaps.length >= 8) break;
        this.snaps.push(t + 0.12);
        const a = v.amp * amp * rnd(0.85, 1.05);
        // a soft pop: no sharp click peak, just a rounded tick (attack eased, top end rolled off)
        this.burst(this.nb.white, t, 0.004)
          .connect(this.filter('bandpass', 1400, 0.9))
          .connect(this.filter('lowpass', 2400))
          .connect(this.env(t, 0.0025, 0.014, a * 0.45, out));
        // the round "puk": a soft sine that settles a little in pitch
        const f = rnd(v.body[0], v.body[1]);
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * 1.18, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
        o.connect(this.env(t, 0.003, 0.08, a * 0.85, out));
        o.start(t);
        o.stop(t + 0.14);
        this.burst(this.nb.pink, t, 0.05)
          .connect(this.filter('bandpass', f * 1.1, 2))
          .connect(this.filter('lowpass', 1800))
          .connect(this.env(t, 0.003, 0.04, a * 0.3, out));
        // a short, soft crinkle tail
        for (let i = 0; i < 2; i++) {
          const ti = t + 0.025 + i * rnd(0.012, 0.022);
          this.burst(this.nb.white, ti, 0.004)
            .connect(this.filter('bandpass', rnd(1400, 2400), 1.5))
            .connect(this.env(ti, 0.002, 0.008, a * 0.06, out));
        }
        break;
      }
      case 'chirp': {
        // a distant bird: a short phrase of whistles, each sweeping down then up, softened by distance
        const n = Math.max(2, Math.round(tw(v.count)));
        const f0 = rnd(v.range[0], v.range[1]);
        const lp = this.filter('lowpass', 3800);
        lp.connect(out);
        for (let i = 0; i < n; i++) {
          const ti = t + i * rnd(0.09, 0.16);
          const f = f0 * rnd(0.9, 1.1) * (i % 2 ? 1.12 : 1);
          const d = rnd(0.05, 0.09);
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(f * 1.15, ti);
          o.frequency.exponentialRampToValueAtTime(f * 0.85, ti + d * 0.5);
          o.frequency.exponentialRampToValueAtTime(f * 1.05, ti + d);
          o.connect(this.env(ti, 0.008, d, v.amp * amp * rnd(0.6, 1), lp));
          o.start(ti);
          o.stop(ti + d + 0.1);
        }
        break;
      }
      case 'gloop': {
        // one or a few thick bubbles: each a low sine that swells and rises as it opens, and a
        // squelch of brown noise through a narrow band that sweeps up with it
        const n = Math.max(1, Math.round(tw(v.count)));
        let ti = t;
        for (let i = 0; i < n; i++) {
          const f0 = rnd(v.range[0], v.range[1]);
          const d = tw(v.dur) * rnd(0.8, 1.2);
          const a = v.amp * amp * rnd(0.65, 1) * (i ? 0.7 : 1);
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(f0, ti);
          o.frequency.exponentialRampToValueAtTime(f0 * v.rise, ti + d * 0.7);
          o.connect(this.filter('lowpass', 600)).connect(this.env(ti, d * 0.35, d * 0.65, a, out));
          o.start(ti);
          o.stop(ti + d + 0.3);
          if (v.squelch > 0) {
            const bf = this.filter('bandpass', f0 * 0.9, 5);
            bf.frequency.setValueAtTime(f0 * 0.9, ti);
            bf.frequency.exponentialRampToValueAtTime(Math.min(600, f0 * v.rise * 1.4), ti + d * 0.8);
            this.burst(this.nb.brown, ti, d + 0.1).connect(bf).connect(this.env(ti, d * 0.25, d * 0.75, a * v.squelch, out));
          }
          ti += rnd(0.14, 0.4);
        }
        break;
      }
      case 'hiss': {
        const dur = tw(v.dur);
        const n = this.burst(this.nb.white, t, dur);
        n.connect(this.filter('bandpass', rnd(v.band[0], v.band[1]), 0.7))
          .connect(this.filter('lowpass', 5000))
          .connect(this.env(t, dur * 0.3, dur * 0.7, v.amp * amp, out));
        break;
      }
    }
  }
}
