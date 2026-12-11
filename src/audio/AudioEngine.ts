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
  orb: 1, rain: 0.5, wind: 0.45, waves: 0.55, birdsong: 0.6, fire: 0.6, stream: 0.55, crickets: 0.4, tone40: 0.22, tone136: 0.07, binaural: 0.06, breath: 1.4,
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

  // ---- the music toggle: soft Christmas music ----
  // "Jingle Bells" (James Lord Pierpont, 1857: public domain), arranged here for synthesised
  // instruments: a celesta with the tune (a music box on every other pass), a soft chord pad,
  // a warm bass and sleigh bells shaken gently on the off-beats. Calm tempo, fades in and out.
  private musicWanted = false;
  private musicBus: GainNode | null = null;
  private musicBeat = 0; // which beat of the arrangement is scheduled next
  private musicAt = 0; // when that beat starts (context time)
  private musicPass = 0;
  setMusicOn(on: boolean) {
    this.musicWanted = on;
    if (!this.ctx) return;
    if (on && !this.musicBus) {
      this.musicBus = this.gain(0);
      this.musicBus.connect(this.bus);
    }
    if (!this.musicBus) return;
    const t = this.ctx.currentTime;
    if (on && this.musicBus.gain.value < 0.01) {
      // start from the top of the song, a moment from now
      this.musicBeat = 0;
      this.musicPass = 0;
      this.musicAt = t + 0.4;
    }
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(on ? 2.2 : 0, t, on ? 1.2 : 0.9);
  }
  private static readonly SPB = 60 / 80; // seconds per beat: a calm 80 bpm
  // the chorus: [midi note, length in beats]
  private static readonly TUNE: [number, number][] = (() => {
    const E = 76, G = 79, C = 72, D = 74, F = 77;
    const a: [number, number][] = [[E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4]];
    return [
      ...a,
      [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2],
      ...a,
      [F, 1], [F, 1], [F, 1], [F, 1], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [G, 1], [G, 1], [F, 1], [D, 1], [C, 4],
    ];
  })();
  // one chord per bar: [pad notes], bass root
  private static readonly CHORDS: [number[], number][] = (() => {
    const Cc: [number[], number] = [[60, 64, 67], 48], Ff: [number[], number] = [[60, 65, 69], 41];
    const D7: [number[], number] = [[62, 66, 72], 50], G7: [number[], number] = [[59, 65, 67], 43];
    return [Cc, Cc, Cc, Cc, Ff, Cc, D7, G7, Cc, Cc, Cc, Cc, Ff, Cc, G7, Cc];
  })();
  /** schedule what falls in the next little while (called from tick) */
  private musicSchedule(now: number) {
    if (!this.musicBus || !this.musicWanted) return;
    if (this.musicAt < now - 1) this.musicAt = now + 0.1; // after a long stall, just pick up again
    const SPB = AudioEngine.SPB;
    const total = 64 + 4; // the chorus, then a bar of rest
    while (this.musicAt < now + 0.8) {
      const b = this.musicBeat, t = this.musicAt;
      if (b < 64) {
        const bar = Math.floor(b / 4), beatInBar = b % 4;
        const [pad, root] = AudioEngine.CHORDS[bar];
        if (beatInBar === 0) {
          pad.forEach((m, i) => this.musicPad(t, m, 4 * SPB, i));
          this.musicBass(t, root);
        }
        if (beatInBar === 2) this.musicBass(t, root + 7);
        if (beatInBar % 2 === 1) this.musicSleigh(t);
        // the tune's notes that start within this beat
        let pos = 0;
        for (const [m, len] of AudioEngine.TUNE) {
          if (pos >= b && pos < b + 1) this.musicNote(t + (pos - b) * SPB, m, len * SPB);
          pos += len;
        }
      }
      this.musicBeat = (b + 1) % total;
      if (this.musicBeat === 0) this.musicPass++;
      this.musicAt += SPB;
    }
  }
  private hz(m: number) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }
  /** celesta (or, on every other pass, a music box an octave up): bright struck partials */
  private musicNote(t: number, m: number, len: number) {
    const box = this.musicPass % 2 === 1;
    const f = this.hz(m + (box ? 12 : 0));
    const out = this.oneShot(0, this.musicBus!, 4);
    const dec = Math.max(0.9, Math.min(2.4, len * 1.6));
    const partials: [number, number, number][] = box ? [[1, 1, 1], [3.0, 0.18, 0.35], [5.4, 0.05, 0.2]] : [[1, 1, 1], [2.0, 0.22, 0.6], [4.02, 0.1, 0.3], [6.1, 0.03, 0.15]];
    for (const [r, a, d] of partials) {
      const o = this.ctx!.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * r * (1 + (Math.random() - 0.5) * 0.0015);
      o.connect(this.env(t, 0.004, dec * d, (box ? 0.035 : 0.05) * a, out));
      o.start(t);
      o.stop(t + dec * d + 0.3);
    }
  }
  private musicPad(t: number, m: number, len: number, i: number) {
    const out = this.oneShot((i - 1) * 0.4, this.musicBus!, len + 3);
    const o = this.ctx!.createOscillator();
    o.type = 'triangle';
    o.frequency.value = this.hz(m) * (1 + (i - 1) * 0.0012);
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.011, t + Math.min(1.2, len * 0.4));
    g.gain.setTargetAtTime(0.0001, t + len - 0.3, 0.5);
    o.connect(this.filter('lowpass', 900, 0.5)).connect(g).connect(out);
    o.start(t);
    o.stop(t + len + 2.5);
  }
  private musicBass(t: number, m: number) {
    const out = this.oneShot(0, this.musicBus!, 3);
    const o = this.ctx!.createOscillator();
    o.type = 'sine';
    o.frequency.value = this.hz(m);
    o.connect(this.filter('lowpass', 400)).connect(this.env(t, 0.02, 1.3, 0.05, out));
    o.start(t);
    o.stop(t + 1.6);
  }
  /** a gentle shake of sleigh bells: a few tiny bright jingles, rolled off at the very top */
  private musicSleigh(t: number) {
    const out = this.oneShot((Math.random() - 0.5) * 0.6, this.musicBus!, 1.2);
    const lp = this.filter('lowpass', 7500);
    lp.connect(out);
    const n = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const ti = t + i * rnd(0.012, 0.03);
      const d = rnd(0.05, 0.12);
      this.burst(this.nb.white, ti, d)
        .connect(this.filter('bandpass', rnd(5200, 8200), 6))
        .connect(this.env(ti, 0.002, d, rnd(0.008, 0.016), lp));
    }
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
      this.beds.set(id, this.collecting(() => this.buildBed(id, g)));
    }
    const t = this.ctx.currentTime;
    this.layers.forEach((g, k) => g.gain.setTargetAtTime(k === id ? 1 : 0, t, 0.7));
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
    (['rain', 'wind', 'waves', 'birdsong', 'fire', 'stream', 'crickets', 'tone40', 'tone136', 'binaural'] as const).forEach(mixCh);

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
      case 'rain': this.buildRain(out); break;
      case 'wind': this.buildWind(out); break;
      case 'waves': this.buildWaves(out); break;
      case 'fire': this.buildFire(out); break;
      case 'stream': this.buildStream(out); break;
      case 'crickets': this.buildCrickets(out); break;
      case 'birdsong': this.built.delete(k); this.ensureRecording('birdsong'); break;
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
   * Fails quietly (e.g. offline before the file was cached): the channel stays silent.
   */
  private async ensureRecording(k: 'birdsong') {
    if (this.recordings.has(k) || !this.ctx) return;
    this.recordings.add(k);
    const ctx = this.ctx;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}audio/${k}.m4a`);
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
      const lambda = MATERIAL_BY_ID[id].sound.rate * rateK * dt;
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
    this.musicSchedule(now);
    if (s.mix.fire > 0.01 && this.built.has('fire')) this.fireEvents(now, dt);
    if (s.mix.stream > 0.01 && this.built.has('stream')) this.streamEvents(now, dt);
    if (s.mix.crickets > 0.01 && this.built.has('crickets')) this.cricketEvents(now, dt);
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

  // ---- fireplace ----
  // A real fire is a warm, low roar with a breath to it, a soft hiss from the burning wood,
  // and crackles: mostly tiny and quick, now and then a bigger pop with a few sparks after,
  // and rarely a hiss of sap. Kept warm (no harsh top end) so it can run for an hour.
  private fireHeat = 0.5;
  private buildFire(out: GainNode) {
    const warm = this.filter('lowpass', 900, 0.4);
    warm.connect(out);
    this.fireOut = warm;
    const roar = this.loop(this.nb.brown);
    const rg = this.gain(0.55);
    this.lfo(rg.gain, 0.13, 0.12);
    this.lfo(rg.gain, 0.031, 0.1);
    roar.connect(this.filter('lowpass', 260, 0.5)).connect(rg).connect(out);
    const hiss = this.loop(this.nb.pink);
    const hf = this.filter('bandpass', 1100, 0.6);
    this.lfo(hf.frequency, 0.07, 300);
    const hg = this.gain(0.035);
    this.lfo(hg.gain, 0.11, 0.015);
    hiss.connect(hf).connect(this.filter('lowpass', 4200)).connect(hg).connect(out);
  }
  private fireOut: AudioNode | null = null;
  private fireEvents(now: number, dt: number) {
    const out = this.fireOut!;
    // how lively the fire is wanders slowly, so the crackling comes in gentle waves
    this.fireHeat = Math.min(1, Math.max(0.15, this.fireHeat + (Math.random() - 0.5) * dt * 0.25));
    const rate = (2 + 6 * this.fireHeat) * dt;
    let p = Math.random();
    while (p < rate) {
      const t = now + Math.random() * dt;
      const big = Math.random() < 0.05;
      const n = big ? 3 + Math.floor(Math.random() * 5) : 1;
      const pan = rnd(-0.5, 0.5);
      const o = this.oneShot(pan, out, 1);
      for (let i = 0; i < n; i++) {
        const ti = t + (i ? i * rnd(0.01, 0.06) : 0);
        const dur = big && i === 0 ? rnd(0.006, 0.012) : rnd(0.0015, 0.004);
        // most crackles are faint; loudness spread like a real fire's (many small, few big)
        const a = (big && i === 0 ? rnd(0.18, 0.3) : 0.12 * Math.pow(Math.random(), 2.2) + 0.01) * (0.6 + 0.4 * this.fireHeat);
        this.burst(this.nb.white, ti, dur)
          .connect(this.filter('bandpass', big && i === 0 ? rnd(700, 1400) : rnd(1500, 3800), 1.1))
          .connect(this.env(ti, 0.0008, dur * 2.5, a, o));
      }
      if (big) {
        // the pop's body: a short, low thump of the wood shifting
        this.burst(this.nb.brown, t, 0.06).connect(this.filter('lowpass', 220)).connect(this.env(t, 0.004, 0.08, 0.08, o));
      }
      p += Math.random();
    }
    // now and then a soft hiss of sap
    if (Math.random() < 0.02 * dt) {
      const t = now + Math.random() * dt;
      const d = rnd(0.6, 1.4);
      this.burst(this.nb.white, t, d).connect(this.filter('bandpass', rnd(2500, 3500), 3)).connect(this.env(t, d * 0.4, d * 0.6, 0.02, this.oneShot(rnd(-0.4, 0.4), out, d + 0.5)));
    }
  }

  // ---- a small stream over stones ----
  private buildStream(out: GainNode) {
    this.streamOut = out;
    const s = this.loop(this.nb.pink);
    const f = this.filter('bandpass', 1300, 0.5);
    this.lfo(f.frequency, 0.21, 380);
    this.lfo(f.frequency, 0.53, 160);
    const g = this.gain(0.4);
    this.lfo(g.gain, 0.17, 0.12);
    s.connect(f).connect(this.filter('lowpass', 5000)).connect(g).connect(out);
    const lo = this.loop(this.nb.brown);
    lo.connect(this.filter('lowpass', 300)).connect(this.gain(0.25)).connect(out);
  }
  private streamOut: AudioNode | null = null;
  private streamEvents(now: number, dt: number) {
    // the babble: little bubbling chirps where water tumbles over stones
    let p = Math.random();
    const rate = 7 * dt;
    while (p < rate) {
      const t = now + Math.random() * dt;
      const f0 = rnd(380, 1100);
      const d = rnd(0.03, 0.07);
      const o = this.ctx!.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * rnd(1.3, 1.8), t + d);
      o.connect(this.env(t, 0.004, d, rnd(0.015, 0.05), this.oneShot(rnd(-0.6, 0.6), this.streamOut!, 0.5)));
      o.start(t);
      o.stop(t + d + 0.05);
      p += Math.random();
    }
  }

  // ---- a summer night, far off: three crickets, each with its own pitch and pace ----
  private crickets = [0, 1, 2].map((i) => ({ f: 4100 + i * 420, pan: -0.6 + i * 0.6, period: 0.9 + i * 0.27, next: i * 0.31 }));
  private buildCrickets(out: GainNode) {
    this.cricketOut = this.filter('lowpass', 5600, 0.5);
    this.cricketOut.connect(out);
    // the night air under them
    const air = this.loop(this.nb.pink);
    air.connect(this.filter('lowpass', 900)).connect(this.gain(0.06)).connect(out);
  }
  private cricketOut: BiquadFilterNode | null = null;
  private cricketEvents(now: number, dt: number) {
    for (const c of this.crickets) {
      c.next -= dt;
      if (c.next > 0) continue;
      c.next = c.period * rnd(0.9, 1.15) + (Math.random() < 0.08 ? rnd(1, 4) : 0); // now and then a pause
      const t = now + 0.02;
      const o = this.oneShot(c.pan, this.cricketOut!, 0.5);
      // one chirp: a few quick pulses of a pure high tone
      const pulses = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < pulses; i++) {
        const ti = t + i * 0.034;
        const osc = this.ctx!.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = c.f * rnd(0.995, 1.005);
        osc.connect(this.env(ti, 0.004, 0.018, 0.12, o));
        osc.start(ti);
        osc.stop(ti + 0.04);
      }
    }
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
