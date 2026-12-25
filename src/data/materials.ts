import { MATERIAL_ORDER, type MaterialId, type SessionId } from '../state/types';
import type { SoundSpec } from '../audio/spec';

/**
 * MATERIALS ARE PRESETS, NOT SHADERS.
 *
 * The orb shader has a fixed set of generators. A material is one row in the
 * table below: how strongly it drives each generator. The scene blends these
 * numbers by the (damped) material weights and uploads the result as uniforms,
 * so the shader never branches per material and a crossfade between any two
 * materials is free.
 *
 *   1  Refraction + absorption  refract, absorb, clarity, reflect, caustic
 *   2  Structural colour        film (thin-film rim)
 *   3  Growth front          root (a branching network that creeps outward)
 *   6  (also)                 sss (pillow: plush cushion), matte
 *      Modelled scenes        petal, gill, emit, nebula, crack: real geometry or ray-cast
 *                             volumes in scene/creatures.ts that replace the skin
 *   4  (also)                 specks: bioluminescent motes that flash when disturbed
 *   4  Particulate              dust, specks, nebula
 *   6  Soft body + subsurface   soft (wrapped light, translucency) + physics.jelly
 *
 * Adding a material = add its id to MaterialId / MATERIAL_ORDER, add a row here
 * and give it a group. The row also declares its SOUND (audio/spec.ts): bed
 * layers + one-shot voice + event rate, interpreted by the audio engine. Sound
 * and look are declared together so they never drift apart. Marshmallow, for example, is
 *   gen: { ...NONE, soft: 1, absorb: 0.2, clarity: 0.1 }   (refract stays 0)
 */
export interface GeneratorMix {
  /** 0..1 how much of the animation/pattern is shown as-is on the skin */
  origin: number;
  /** 1: lens refraction strength (bends the far wall + backdrop) */
  refract: number;
  /** 1: Beer-Lambert absorption density through the body */
  absorb: number;
  /** 1: 0 = opaque skin, 1 = fully see-through */
  clarity: number;
  /** 1: moving caustic light (water) */
  caustic: number;
  /** 2: thin-film iridescent rim */
  film: number;
  /** 3: branching network growing over a luminous amber ground */
  root: number;
  /** the orchid (scene/creatures.ts) */
  petal: number;
  /** the mushroom cluster (scene/creatures.ts) */
  gill: number;
  /** 6: plush cushion: velvet, printable with any pattern or artist (pillow) */
  sss: number;
  /** a ball of deep space, ray-cast (scene/creatures.ts) */
  nebula: number;
  /** a ball of ice with thick crack planes inside; touching starts a new one (scene/creatures.ts) */
  crack: number;
  /** removes all gloss, film and mirror reflection */
  matte: number;
  /** the jellyfish (scene/creatures.ts); dims the field */
  emit: number;
  /** 4: sparse bioluminescent specks in the surrounding water */
  specks: number;
  /** 4: suspended motes */
  dust: number;
  /** 6: wrapped light / subsurface glow */
  soft: number;
  /** soap bubble: a swirling interference film over almost nothing */
  bubble: number;
  /** ferrofluid: black mirror liquid raised into spikes by a field (touch is the magnet) */
  ferro: number;
  /** frost ferns growing over a sunlit window */
  frost: number;
  /** Winter Globe: a snow globe modelled in 3D (scene/snowGlobe.ts) */
  globe: number;
  /** Starfall: a deep-blue glass sky of stars, with falling stars (night backdrop) */
  stars: number;
  /** Ink: black ink sinking and curling through clear water, on white (a simulated ink field) */
  ink: number;
  /** Bubble Wrap: the ball wrapped in bubble wrap; every bubble pops and slowly refills */
  wrap: number;
  /** Campfire: the campfire film in a glass ball (scene/fireplace.ts) */
  fire: number;
  /** Mom's Lamp: glass beads round a warm bulb, ray-traced (scene/momsLamp.ts) */
  lamp: number;
}

export const NONE: GeneratorMix = {
  origin: 0, refract: 0, absorb: 0, clarity: 0, caustic: 0,
  film: 0, root: 0, petal: 0, gill: 0, sss: 0, nebula: 0, crack: 0, matte: 0, emit: 0, specks: 0, dust: 0, soft: 0,
  bubble: 0, ferro: 0, frost: 0, globe: 0, stars: 0, ink: 0, wrap: 0, fire: 0, lamp: 0,
};
export const GEN_KEYS = Object.keys(NONE) as (keyof GeneratorMix)[];

/** Surface response to pokes, blended by material weight in the scene. */
export interface MaterialPhysics {
  rippleK: number; // spatial frequency of ripples
  rippleSpeed: number; // wavefront speed (rad / s)
  rippleDecay: number; // temporal decay
  rippleAmp: number; // height amplitude
  jelly: number; // spring wobble response
  fluid: number; // slow large-scale sloshing
  /** wobble spring stiffness (default 38): low = slow cushioned bounce, high = quick settle */
  spring?: number;
}

export type MaterialGroupId = 'light' | 'glass' | 'mineral' | 'soft' | 'organic' | 'atmosphere';

export interface MaterialPreset {
  id: MaterialId;
  label: string;
  hint: string;
  swatch: string;
  group: MaterialGroupId;
  /**
   * false = has sharp visual onsets (bright flashes, sudden bursts). Session
   * mode never offers it: a sudden event during a breath-hold is jarring.
   */
  sessionSafe: boolean;
  gen: GeneratorMix;
  physics: MaterialPhysics;
  sound: SoundSpec;
  /** session lengths this material is best for; choosing it moves a shorter length up to the first */
  pairsWith?: SessionId[];
}

export const MATERIAL_GROUPS: { id: MaterialGroupId; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'glass', label: 'Fluid' },
  { id: 'mineral', label: 'Mineral' },
  { id: 'soft', label: 'Soft' },
  { id: 'organic', label: 'Organic' },
  { id: 'atmosphere', label: 'Atmosphere' },
];

export const MATERIALS: MaterialPreset[] = [
  {
    id: 'default', label: 'Origin', hint: 'Your animation', group: 'light', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#6f8bff,#8f72ff 40%,#c86bd6 70%,#ff6e86)',
    gen: { ...NONE, origin: 1, absorb: 0.22, film: 0.55 },
    physics: { rippleK: 22, rippleSpeed: 0.55, rippleDecay: 1.6, rippleAmp: 0.018, jelly: 0.12, fluid: 0 },
    sound: {
      bed: [{ kind: 'tones', wave: 'sine', freqs: [164.81, 220, 329.63], levels: [1, 0.9, 0.3], filter: { type: 'lowpass', freq: 700 }, gain: 0.03, swell: { rate: 0.05, depth: 0.25 } }],
      event: { voice: 'pluck', wave: 'triangle', notes: [196, 261.63, 293.66, 329.63, 392], ambientOctave: 1, lowpass: 900, decay: [0.9, 1.6], amp: 0.045 },
      rate: 0.22,
    },
  },
  {
    id: 'glass', label: 'Glass', hint: 'Refraction, colour in the body', group: 'glass', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#e8f6ff,#9fc3ff)',
    gen: { ...NONE, refract: 1, absorb: 1, film: 1 },
    physics: { rippleK: 18, rippleSpeed: 0.8, rippleDecay: 3.0, rippleAmp: 0.006, jelly: 0, fluid: 0 },
    sound: {
      bed: [{ kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 480, q: 2 }, gain: 0.008 }],
      event: { voice: 'bell', notes: [329.63, 392, 440, 523.25, 587.33], partials: [[1, 1, 2.2], [2.76, 0.22, 1.1], [5.4, 0.05, 0.5]], amp: 0.03 },
      rate: 0.55,
    },
  },
  {
    id: 'water', label: 'Water', hint: 'Ripples on click / drag', group: 'glass', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#7fe3ff,#3d6dff)',
    gen: { ...NONE, refract: 0.8, absorb: 0.55, caustic: 1, film: 0.5 },
    physics: { rippleK: 30, rippleSpeed: 0.62, rippleDecay: 0.85, rippleAmp: 0.032, jelly: 0, fluid: 0.15 },
    sound: {
      bed: [{ kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 450, q: 0.8 }, gain: 0.03, lfo: { target: 'freq', rate: 0.13, depth: 120 } }],
      event: { voice: 'drop', range: [300, 560], chirp: 1.8, decay: 0.12, amp: 0.07, echo: 0.5 },
      rate: 1.2,
    },
  },
  {
    // a real soap film: almost nothing there, colour only where it reflects; bands flow, drain and thin
    id: 'bubble', label: 'Soap Bubble', hint: 'A floating soap film, colour bands flowing as it drains; touch it and it dents and wobbles', group: 'glass', sessionSafe: true,
    swatch: 'radial-gradient(circle at 40% 35%,#ffcf6a,#d43ad6 35%,#2e7bff 60%,#0a0612 85%)',
    gen: { ...NONE, bubble: 1 },
    physics: { rippleK: 10, rippleSpeed: 0.7, rippleDecay: 1.6, rippleAmp: 0.026, jelly: 0.7, fluid: 0.2, spring: 22 },
    sound: {
      // airy micro-shimmer; a touch is a soft, wet tick, never a pop
      bed: [
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 560, q: 2 }, gain: 0.005, lfo: { target: 'freq', rate: 0.09, depth: 140 } },
        { kind: 'noise', color: 'white', filter: { type: 'bandpass', freq: 3200, q: 1.2 }, gain: 0.0012, lfo: { target: 'gain', rate: 0.05, depth: 0.0008 } },
      ],
      event: { voice: 'drop', range: [420, 600], chirp: 1.3, decay: 0.03, amp: 0.022, echo: 0 },
      rate: 0.04,
    },
  },
  {
    // black ink falling through clear water: plumes rolling into vortex rings, fine tendrils, grey veils
    id: 'ink', label: 'Ink', hint: 'Black ink sinking through clear water; tap to drop more, drag to stir', group: 'glass', sessionSafe: true,
    swatch: 'radial-gradient(circle at 50% 35%,#111,#444 30%,#cfcfcf 60%,#f4f4f4)',
    gen: { ...NONE, ink: 1, matte: 1 },
    physics: { rippleK: 1, rippleSpeed: 0.1, rippleDecay: 3, rippleAmp: 0, jelly: 0, fluid: 0 },
    sound: {
      // a very quiet underwater hush; stirring is a soft, low movement of water
      bed: [
        { kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 300 }, gain: 0.02, lfo: { target: 'gain', rate: 0.03, depth: 0.006 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 260, q: 0.9 }, gain: 0.005, lfo: { target: 'freq', rate: 0.04, depth: 50 } },
      ],
      event: { voice: 'swell', color: 'brown', dur: [0.7, 1.1], sweep: [150, 380, 150], amp: 0.04 },
      rate: 0.0001,
      cues: {
        // a drop entering: a soft, muffled plip
        plip: { voice: 'gloop', range: [320, 480], rise: 1.5, dur: [0.09, 0.11], count: [1, 1], squelch: 0.2, amp: 0.035 },
      },
    },
  },
  {
    // a Rosensweig field: a hexagonal lattice of sharp black peaks; a touch is the magnet
    id: 'ferro', label: 'Ferrofluid', hint: 'Black magnetic liquid; touch and hold to draw the spikes up', group: 'glass', sessionSafe: true,
    swatch: 'radial-gradient(circle at 40% 30%,#c9c9d6,#3a3a46 30%,#08080c 65%)',
    gen: { ...NONE, ferro: 1 },
    physics: { rippleK: 14, rippleSpeed: 0.5, rippleDecay: 1.4, rippleAmp: 0.014, jelly: 0.3, fluid: 0, spring: 24 },
    sound: {
      // thick, warm and slow, like glue or lava: a low simmer, and now and then a fat bubble opening
      bed: [
        { kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 260 }, gain: 0.03, lfo: { target: 'gain', rate: 0.05, depth: 0.01 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 200, q: 1.2 }, gain: 0.01, lfo: { target: 'freq', rate: 0.04, depth: 50 } },
      ],
      event: { voice: 'gloop', range: [160, 250], rise: 1.9, dur: [0.42, 0.5], count: [2, 1], squelch: 0.7, amp: 0.07 },
      rate: 0.3,
    },
  },
  {
    id: 'powder', label: 'Space', hint: 'A galaxy of fine star dust, turning slowly', group: 'mineral', sessionSafe: true,
    swatch: 'radial-gradient(circle at 50% 110%,#5b7486,#0b0f14 55%,#000 80%)',
    gen: { ...NONE, nebula: 1 },
    physics: { rippleK: 16, rippleSpeed: 0.5, rippleDecay: 3.5, rippleAmp: 0.004, jelly: 0, fluid: 0 },
    sound: {
      // space ambience: a low drone (two tones beating slowly) and distant radio hiss
      bed: [
        { kind: 'tones', wave: 'sine', freqs: [164.81, 165.3, 220], levels: [1, 1, 0.35], filter: { type: 'lowpass', freq: 350 }, gain: 0.035, swell: { rate: 0.02, depth: 0.3 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 520, q: 3 }, gain: 0.006, lfo: { target: 'freq', rate: 0.017, depth: 200 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 300, q: 1.5 }, gain: 0.006, lfo: { target: 'gain', rate: 0.03, depth: 0.005 } },
      ],
      // no percussion: only a rare, slow wash
      event: { voice: 'swell', color: 'pink', dur: [2.2, 4], sweep: [160, 520, 150], amp: 0.03 },
      rate: 0.04,
    },
  },
  {
    // fracture ticks have sharp onsets, so not in sessions
    id: 'ice', label: 'Ice', hint: 'Blue ice, cracked and slowly melting; touch it and a new crack spreads', group: 'mineral', sessionSafe: false,
    swatch: 'linear-gradient(135deg,#ffffff,#bfe9ff,#1d4f9c)',
    gen: { ...NONE, crack: 1 },
    physics: { rippleK: 20, rippleSpeed: 0.5, rippleDecay: 3.2, rippleAmp: 0.004, jelly: 0, fluid: 0 },
    sound: {
      bed: [{ kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 550, q: 2 }, gain: 0.004, lfo: { target: 'gain', rate: 0.05, depth: 0.003 } }],
      event: { voice: 'icecrack', amp: 0.14 },
      rate: 0.12, // now and then the ice creaks on its own
    },
  },
  {
    // clear gel: the room seen through it (refraction), colour deepening where it is thick,
    // light pooling inside, a crisp wet highlight; squashes and stretches as it wobbles
    id: 'jelly', label: 'Jelly', hint: 'Clear, wobbling gel; touch or flick it and it squashes and stretches', group: 'soft', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#ff9ad5,#b48bff)',
    gen: { ...NONE, origin: 0.1, refract: 0.75, absorb: 0.85, film: 0.06, soft: 0.75 },
    physics: { rippleK: 7, rippleSpeed: 0.45, rippleDecay: 1.9, rippleAmp: 0.026, jelly: 1, fluid: 0.35, spring: 26 },
    sound: {
      bed: [{ kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 400 }, gain: 0.045 }],
      event: { voice: 'blob', notes: [164.81, 196, 220, 246.94, 293.66], drop: 1.7, lowpass: 700, decay: 0.5, amp: 0.1, thud: 0.04 },
      rate: 0.4,
    },
  },
  {
    // a light cotton cushion filled with feathers: gives at a touch, lofts back up, never a heavy sag
    id: 'pillow', label: 'Pillow', hint: 'A light cushion in soft plush bouclé; patterns and artists print onto it', group: 'soft', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#fffaf2,#efe3d2)',
    gen: { ...NONE, sss: 1, soft: 0.4, matte: 1 },
    physics: { rippleK: 4, rippleSpeed: 0.35, rippleDecay: 2.4, rippleAmp: 0.004, jelly: 0.3, fluid: 0, spring: 14 },
    sound: {
      bed: [],
      event: { voice: 'swell', color: 'brown', dur: [0.5, 0.9], sweep: [150, 360, 150], amp: 0.06 },
      rate: 0.03,
    },
  },
  {
    // the payoff of the system: soft body + structural colour + particulate, and it EMITS light.
    // Best material for a long session.
    id: 'medusa', label: 'Medusa', hint: 'Jellyfish in deep black water', group: 'organic', sessionSafe: true,
    swatch: 'radial-gradient(circle at 50% 30%,#b9772f,#7f86f0 35%,#05060f 80%)',
    gen: { ...NONE, emit: 1, specks: 0.6 },
    physics: { rippleK: 8, rippleSpeed: 0.3, rippleDecay: 1.2, rippleAmp: 0.02, jelly: 0.55, fluid: 0.1 },
    sound: {
      // almost nothing: a low murmur, and now and then a soft pulse
      bed: [{ kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 260 }, gain: 0.03, lfo: { target: 'gain', rate: 0.03, depth: 0.01 } }],
      event: { voice: 'blob', notes: [146.83, 164.81, 174.61], drop: 1.15, lowpass: 400, decay: 1.6, amp: 0.05, thud: 0 },
      rate: 0.08,
    },
    pairsWith: ['m42', 'm60'],
  },
  {
    id: 'flower', label: 'Orchid', hint: 'An orchid, breathing, with fireflies', group: 'organic', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#4a37c8,#b0186e,#d9c23a)',
    gen: { ...NONE, petal: 1 },
    physics: { rippleK: 12, rippleSpeed: 0.4, rippleDecay: 1.6, rippleAmp: 0.008, jelly: 0.1, fluid: 0 },
    sound: {
      // near-silence: a faint rustle now and then
      bed: [{ kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 450, q: 0.6 }, gain: 0.004 }],
      event: { voice: 'hiss', band: [300, 600], dur: [0.35, 0.6], amp: 0.014 },
      rate: 0.08,
    },
  },
  {
    // a 60s/70s psychedelic mushroom: liquid colour flowing over the cap, waves rippling out from its centre
    id: 'mushroom', label: 'Mushroom', hint: 'A psychedelic mushroom: liquid colour flowing slowly over cap and gills', group: 'organic', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#ff3fb4,#ff8a1e 30%,#b8f43a 55%,#8a3dff 78%,#2fe0d0)',
    gen: { ...NONE, gill: 1 },
    physics: { rippleK: 10, rippleSpeed: 0.35, rippleDecay: 1.8, rippleAmp: 0.006, jelly: 0.2, fluid: 0 },
    sound: {
      // dreamy: two tones a breath apart, beating slowly, and a faint rustle now and then
      bed: [
        { kind: 'tones', wave: 'sine', freqs: [196, 197.4, 293.66], levels: [1, 1, 0.3], filter: { type: 'lowpass', freq: 600 }, gain: 0.018, swell: { rate: 0.04, depth: 0.4 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 450, q: 0.6 }, gain: 0.004 },
      ],
      event: { voice: 'hiss', band: [300, 600], dur: [0.35, 0.6], amp: 0.014 },
      rate: 0.08,
    },
  },
  {
    id: 'root', label: 'Root', hint: 'Violet and blue roots breathing and melting, like a mushroom trip', group: 'organic', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#1430c8,#7a2ad9 50%,#f06ae6)',
    gen: { ...NONE, root: 1, matte: 0.8 },
    physics: { rippleK: 12, rippleSpeed: 0.4, rippleDecay: 2, rippleAmp: 0.005, jelly: 0, fluid: 0 },
    sound: {
      // dreamy: two tones a breath apart, slowly beating, and a soft wash now and then
      bed: [
        { kind: 'tones', wave: 'sine', freqs: [220, 221.6, 329.63], levels: [1, 1, 0.3], filter: { type: 'lowpass', freq: 600 }, gain: 0.022, swell: { rate: 0.04, depth: 0.45 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 400, q: 1.2 }, gain: 0.006, lfo: { target: 'freq', rate: 0.05, depth: 150 } },
      ],
      event: { voice: 'swell', color: 'pink', dur: [2, 3.5], sweep: [200, 600, 180], amp: 0.03 },
      rate: 0.06,
    },
  },
  {
    // frost ferns spreading over a window, morning sun glowing through
    id: 'frost', label: 'Frost', hint: 'Frost ferns on clear glass, sun behind; touch the glass and frost grows there', group: 'atmosphere', sessionSafe: true,
    swatch: 'radial-gradient(circle at 40% 45%,#fff1d6,#b9cde4 35%,#5d7894 75%)',
    gen: { ...NONE, frost: 1, matte: 0.9 }, // the frost block draws its own glass reflections
    physics: { rippleK: 16, rippleSpeed: 0.4, rippleDecay: 2.6, rippleAmp: 0.004, jelly: 0, fluid: 0 },
    sound: {
      // almost silent cold; frost forming is dry, hard cracking, never a drip
      bed: [{ kind: 'noise', color: 'white', filter: { type: 'bandpass', freq: 900, q: 0.7 }, gain: 0.0015 }],
      event: { voice: 'crackle', ticks: [9, 3], spread: 0.4, band: [700, 2600], q: 0.9, settle: 0, amp: 0.035 },
      rate: 0.2,
    },
  },
  {
    // a Christmas snow globe: glass over a tiny winter world with a lit Christmas tree; drag or tap to shake it
    id: 'snow', label: 'Winter Globe', hint: 'A Christmas snow globe; drag to turn and shake it, and watch the snow swirl and settle', group: 'atmosphere', sessionSafe: true,
    swatch: 'radial-gradient(circle at 50% 40%,#ffffff,#cfe0f5 30%,#3d6aa8 60%,#2a1a12 88%)',
    gen: { ...NONE, globe: 1 },
    physics: { rippleK: 1, rippleSpeed: 0.1, rippleDecay: 3, rippleAmp: 0, jelly: 0, fluid: 0 },
    sound: {
      // a hushed winter room; shaking it, a faint glassy tinkle of the snow inside
      bed: [
        { kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 360, q: 0.3 }, gain: 0.018, lfo: { target: 'gain', rate: 0.03, depth: 0.005 } },
        { kind: 'noise', color: 'pink', filter: { type: 'lowpass', freq: 500, q: 0.3 }, gain: 0.006 },
      ],
      event: { voice: 'sparkle', notes: [659.25, 783.99, 880, 1046.5, 1174.66, 1318.51], count: [6, 3], gap: 0.07, decay: 0.8, amp: 0.012 },
      rate: 0.03,
    },
  },
  {
    // a small wood fire in a smoky glass ball: logs, embers, calm flames, sparks; a touch stirs it
    id: 'fire', label: 'Campfire', hint: 'A campfire by a lake at dusk, held in a glass ball', group: 'atmosphere', sessionSafe: true,
    swatch: 'radial-gradient(circle at 50% 62%,#fff1c4,#ffb347 18%,#c4421a 38%,#3a1a0e 64%,#120806 88%)',
    gen: { ...NONE, fire: 1 },
    physics: { rippleK: 1, rippleSpeed: 0.1, rippleDecay: 3, rippleAmp: 0, jelly: 0, fluid: 0 },
    sound: {
      // the fire's sound is the recording (public/audio/fireplace.m4a, a 60 s seamless loop). The
      // synthesised rumble, hiss and cracks below only play if the recording can't; a touch
      // still adds a crack of wood either way.
      bed: [
        { kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 320, q: 0.4 }, gain: 0.03, lfo: { target: 'gain', rate: 0.13, depth: 0.012 } },
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 520, q: 0.7 }, gain: 0.006, lfo: { target: 'gain', rate: 0.31, depth: 0.003 } },
      ],
      event: { voice: 'crackle', ticks: [6, 3], spread: 0.3, band: [220, 600], q: 1.4, settle: 0.02, amp: 0.05, gap: [0.02, 0.09] },
      rate: 0.9,
      file: 'audio/fireplace.m4a',
    },
  },
  {
    // the owner's mother's lamp (Inspiration/IMG_8891-8898): clear glass beads on a white lace
    // frame round one warm bulb; a touch presses the beads in and they chime like glass
    id: 'lamp', label: "Mom's Lamp", hint: 'Clear glass beads round a bulb; tap to switch on its cosy light, drag across the beads and they chime', group: 'light', sessionSafe: true,
    swatch: 'radial-gradient(circle at 50% 48%,#fffaf0,#ffe9c4 16%,#d9c7a6 30%,#8a7a64 48%,#2a2118 72%,#0e0b08 92%)',
    gen: { ...NONE, lamp: 1 },
    physics: { rippleK: 1, rippleSpeed: 0.1, rippleDecay: 3, rippleAmp: 0, jelly: 0, fluid: 0 },
    sound: {
      // a quiet room, and the clink of solid glass beads (higher and shorter than the Glass ball)
      bed: [{ kind: 'noise', color: 'brown', filter: { type: 'lowpass', freq: 260, q: 0.5 }, gain: 0.012, lfo: { target: 'gain', rate: 0.05, depth: 0.004 } }],
      event: { voice: 'bell', notes: [783.99, 880, 987.77, 1174.66, 1318.51], partials: [[1, 1, 0.9], [2.76, 0.18, 0.45], [5.4, 0.05, 0.2]], amp: 0.022 },
      rate: 0.18,
    },
  },
  {
    // lying on your back on a clear night: distant, calm, now and then a falling star
    id: 'starfall', label: 'Starfall', hint: 'A clear night sky with falling stars; tap for one', group: 'atmosphere', sessionSafe: true,
    swatch: 'radial-gradient(circle at 45% 40%,#3a4a8a,#121a3a 45%,#04050c 80%)',
    gen: { ...NONE, stars: 1 },
    physics: { rippleK: 1, rippleSpeed: 0.1, rippleDecay: 3, rippleAmp: 0, jelly: 0, fluid: 0 },
    sound: {
      bed: [
        { kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 420, q: 0.6 }, gain: 0.008, lfo: { target: 'gain', rate: 0.05, depth: 0.004 } },
        { kind: 'tones', wave: 'sine', freqs: [196, 293.66], levels: [1, 0.4], filter: { type: 'lowpass', freq: 400 }, gain: 0.018, swell: { rate: 0.02, depth: 0.3 } },
      ],
      // a falling star: just a soft, airy whoosh
      event: { voice: 'swell', color: 'pink', dur: [0.9, 0.9], sweep: [380, 1500, 300], amp: 0.018 },
      // falling stars are timed by the scene, which plays this voice; no extra ambient ones
      rate: 0.0001,
    },
  },
  {
    id: 'dust', label: 'Dust', hint: 'Suspended curl-noise motes', group: 'atmosphere', sessionSafe: true,
    swatch: 'linear-gradient(135deg,#6b5a4a,#e9d7b8)',
    gen: { ...NONE, clarity: 0.88, absorb: 0.1, film: 0.35, dust: 1 },
    physics: { rippleK: 20, rippleSpeed: 0.6, rippleDecay: 2.5, rippleAmp: 0.004, jelly: 0, fluid: 0 },
    sound: {
      bed: [{ kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 520, q: 1 }, gain: 0.005 }],
      event: { voice: 'grains', count: [14, 1], spread: 0.35, band: [300, 600], q: 1.6, dur: [0.008, 0.025], amp: 0.012 },
      rate: 6,
    },
  },
  {
    // play mode only: popping is all sharp little onsets, never for a session
    id: 'wrap', label: 'Bubble Wrap', hint: 'Pop the bubbles: tap one, or run your finger across; they slowly fill again', group: 'atmosphere', sessionSafe: false,
    swatch: 'radial-gradient(circle at 35% 30%,#ffffff,#d8ecff 30%,#9cc4ec 65%,#5e86b8)',
    gen: { ...NONE, wrap: 1 },
    physics: { rippleK: 22, rippleSpeed: 0.8, rippleDecay: 2.6, rippleAmp: 0.012, jelly: 0.55, fluid: 0, spring: 20 },
    sound: {
      // the room, almost nothing: pops and refills are triggered by the scene
      bed: [{ kind: 'noise', color: 'pink', filter: { type: 'bandpass', freq: 500, q: 0.8 }, gain: 0.002 }],
      event: { voice: 'snap', body: [420, 540], amp: 0.1 },
      rate: 0.0001,
      cues: {
        pop: { voice: 'snap', body: [420, 540], amp: 0.1 },
        // a bubble filling again: an almost inaudible "fff" of air
        refill: { voice: 'swell', color: 'pink', dur: [0.7, 0.9], sweep: [1500, 3200, 1600], amp: 0.004 },
      },
    },
  },
];


export const MATERIAL_BY_ID = Object.fromEntries(MATERIALS.map((m) => [m.id, m])) as Record<MaterialId, MaterialPreset>;

// Every material id must have a preset row: a missing one would break the frame loop.
for (const id of MATERIAL_ORDER) {
  if (!MATERIAL_BY_ID[id]) throw new Error(`materials.ts: no preset row for material '${id}'`);
}

/** Groups that have at least one material (empty shelves are hidden in tier 1). */
export const groupsWithMaterials = (filter: (m: MaterialPreset) => boolean = () => true) =>
  MATERIAL_GROUPS.map((g) => ({ ...g, items: MATERIALS.filter((m) => m.group === g.id && filter(m)) })).filter(
    (g) => g.items.length > 0,
  );
