import { DEFAULT_MIX, save, setComfort, setMusicVolume, store, useStore } from '../state/store';
import type { MixLevels } from '../state/types';
import { Label } from './ui';
import { SoundControl } from './Controls';
import { glassBtn } from './ui';
import { WaveRange } from './WaveRange';

/** Moving any slider counts as the user gesture that may start audio. */
function setLevel(k: keyof MixLevels, v: number) {
  const s = store.get();
  const mix = { ...s.mix, [k]: v };
  save('mix', mix);
  store.set({ mix, sound: v > 0 && !s.sound.enabled ? { ...s.sound, enabled: true } : s.sound });
}

function Slider({ k, label, note }: { k: keyof MixLevels; label: string; note?: string }) {
  const v = useStore((s) => s.mix[k]);
  return (
    <div className="py-1.5">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <span className={`text-[12px] ${v > 0 ? 'text-white/85' : 'text-white/50'}`} aria-hidden>{label}</span>
        <span className="text-[10px] tabular-nums text-white/35" aria-hidden>{Math.round(v * 100)}</span>
      </div>
      <WaveRange label={label} value={v} onChange={(x) => setLevel(k, x)} />
      {note && <div className="text-[10.5px] leading-snug text-white/40 mt-1">{note}</div>}
    </div>
  );
}

/** Sound on/off, master volume and every mixer channel. Mounted once; shown or hidden. */
/** Comfort mode: one quiet switch under the sound switch. */
function ComfortToggle() {
  const comfort = useStore((s) => s.comfort);
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={comfort}
        onClick={() => setComfort(!comfort)}
        className={`shrink-0 tap rounded-btn px-4 h-12 text-[13.5px] ${comfort ? glassBtn(true) : `${glassBtn(false)} border-white/10 text-white/60 hover:text-white/90`}`}
      >
        Comfort {comfort ? 'on' : 'off'}
      </button>
      <span className="text-[10.5px] leading-snug text-white/40">Slower motion, softer glow.</span>
    </div>
  );
}

/** The Winter Globe's music level: shown only where there is music. */
function MusicSlider() {
  const show = useStore((s) => s.material === 'snow' && s.musicOn);
  const v = useStore((s) => s.musicVolume);
  if (!show) return null;
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-[10px] uppercase tracking-[0.2em] text-white/40 w-[38px]" aria-hidden>Music</span>
      <WaveRange variant="bars" label="Music volume" value={v} onChange={setMusicVolume} className="flex-1" />
    </div>
  );
}

export function SoundPanel() {
  const resetMix = () => {
    save('mix', DEFAULT_MIX);
    store.set({ mix: DEFAULT_MIX });
  };
  return (
    <div className="flex flex-col gap-4">
      <SoundControl />
      <MusicSlider />
      <ComfortToggle />
      <section>
        <Label className="mb-1">Orb</Label>
        <Slider k="orb" label="Material sound" />
        <Slider k="breath" label="Breath cues" />
      </section>
      <section>
        <Label className="mb-1">Nature</Label>
        <Slider k="rain" label="Rain" />
        <Slider k="wind" label="Wind" />
        <Slider k="waves" label="Waves" />
        <Slider k="birdsong" label="Bird chirps" />
        <Slider k="fire" label="Fire" />
      </section>
      <section>
        <Label className="mb-1">Frequencies</Label>
        <Slider k="tone40" label="Pure tone · 40 Hz" note="Very low: small speakers may not play it." />
        <Slider k="tone136" label="Pure tone · 136.1 Hz" />
        <Slider k="binaural" label="Binaural · 6 Hz difference" note="Needs headphones: each ear hears a slightly different tone." />
      </section>
      <button type="button" onClick={resetMix} className="tap w-full rounded-btn border border-white/30 bg-white/10 h-11 text-[13px] font-bold text-white">
        Reset Level
      </button>
    </div>
  );
}
