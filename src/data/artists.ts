import type { ArtistId } from '../state/types';

/** Sphere deformation + optical treatment the orb morphs toward. All values are interpolated. */
export interface ArtistForm {
  rings: number; // stepped latitude ridges (Cruz-Diez)
  ringFreq: number; // ridges per hemisphere
  haze: number; // mist/diffusion (Janssens)
  prism: number; // coloured light volume: gradient, projected beam, ribbed glass, dichroic streaks (Janssens)
  disc: number; // luminous sun disc (Eliasson)
  mono: number; // mono-frequency yellow (Eliasson)
  stripes: number; // induction bands (Cruz-Diez)
  resin: number; // solid cast-resin body: full absorption, polish, one suspended inclusion (Pashgian)
  retro: number; // retroreflective microsphere skin lit only where the pointer aims (Corse)
  studio: number; // soft studio backdrop with a coloured cast shadow (Pashgian product-shot lighting)
  aperFlat: number; // flat circular window cut into the front, luminous field inside (Turrell)
  soften: number; // edge dissolves into the background (Janssens)
  still: number; // 0 = normal motion, 1 = near-still; negative = livelier
  glow: number; // backdrop halo
}

export interface Artist {
  id: ArtistId;
  name: string;
  /** shorter label for compact lists */
  label: string;
  dates: string;
  palette: [string, string, string, string];
  form: ArtistForm;
  /** a few short sentences, in our own words; the artist's own words only in short quotes */
  history: string;
  /** where the history comes from: credited under the text */
  sources?: { label: string; url: string }[];
  /** What the orb does in this mode. */
  inOrb: string;
}

const base: ArtistForm = {
  rings: 0, ringFreq: 5, haze: 0, prism: 0, disc: 0, mono: 0, stripes: 0,
  resin: 0, retro: 0, studio: 0, aperFlat: 0, soften: 0, still: 0, glow: 0.12,
};

export const ARTISTS: Artist[] = [
  {
    id: 'default',
    name: 'Ang.Elf',
    label: 'Ang.Elf',
    dates: 'Default · the maker of Break Ball',
    palette: ['#6f8bff', '#8f72ff', '#c86bd6', '#ff6e86'], // calm: soft blue, lavender, orchid, rose-red
    form: base,
    history:
      'This first started as a simple animation experiment and then evolved into what you see now. The next steps continue with more real-life analog footage, photos and more. Ang.Elf works with light, photography and motion, and is still near the beginning of the road. Next comes analog film, worked by hand with glass and ink, then folded together with digital motion, the analog always leading: grain, smear and happy accident over polish. What holds it all together is calm, art you can touch that slows you down. Break Ball began as one of these studies, with one simple wish: a calming pause, free for everyone.',
    inOrb: 'A glossy sphere with your animation wrapped around it: drag to tilt it, with its far side glimpsed dimly through the skin.',
  },
  {
    id: 'turrell',
    name: 'James Turrell',
    label: 'James Turrell',
    dates: 'b. 1943',
    palette: ['#1b1f6b', '#3d5bff', '#b46bff', '#ff7ab8'],
    form: { ...base, aperFlat: 1, still: 0.93, glow: 0.24, haze: 0.08 }, // very slow: relaxing
    history:
      `Turrell studied perceptual psychology at Pomona College, alongside mathematics, geology and astronomy, and began making light projections at UC Irvine. In 1966 the FBI arrested him for helping young men avoid the Vietnam draft, and he served a short prison sentence. Thanks, FBI. In his words: “My work has no object, no image, and no focus. What you are looking at is you looking.”`,
    sources: [{ label: 'Barnebys', url: 'https://www.barnebys.co.uk/blog/james-turrell-8-facts-to-know' }],
    inOrb: 'A flat disc of sky cut into the orb with a crisp edge, ringed by ledges of hidden light that glow blue, violet and magenta and slowly change colour, after his skyspaces and Aten Reign.',
  },
  {
    id: 'janssens',
    name: 'Ann Veronica Janssens',
    label: 'A. V. Janssens',
    dates: 'b. 1956 · Brussels',
    // after her dichroic panes and projected light: cyan, yellow-green, amber, rose
    palette: ['#2fc6d6', '#c9e03a', '#f08a2a', '#e8557f'],
    form: { ...base, haze: 0.1, prism: 1, soften: 0.22, still: 0.35, glow: 0.3 },
    history:
      `Janssens fills rooms with coloured mist so dense that the walls disappear. She doesn’t try to steer how people take it: for some it is an experiment or a sculpture, some feel anxious, and she has heard from couples who married after meeting in her mist. It depends, she says, on their presence and what their brain produces in the moment.`,
    sources: [{ label: 'Studio International', url: 'https://www.studiointernational.com/ann-veronica-janssens-interview-i-try-to-make-visible-the-invisible-hot-pink-turquoise-south-london-gallery/' }],
    inOrb: 'The ball becomes cast dichroic glass, rippled like poured water, in amber, yellow-green and pale opal that slide to other colours as it turns, with a pool of cyan light and a rainbow edge drifting over it.',
  },
  {
    id: 'cruzdiez',
    name: 'Carlos Cruz-Diez',
    label: 'Carlos Cruz-Diez',
    dates: '1923-2019',
    // after his Physichromies: deep blue, orange, teal, salmon
    palette: ['#173a7a', '#e98a3c', '#57b9c4', '#d46a73'],
    form: { ...base, stripes: 1, still: 0.2, glow: 0.3 },
    history:
      `Cruz-Diez called himself an artist working with a scientist’s discipline: “In my works, nothing is left to chance.” Everything was planned and programmed; freedom and feeling came in only when he chose the colours, with one rule, to say exactly what he meant. As he put it: “I don’t get inspired: I reflect.”`,
    sources: [{ label: 'Cruz-Diez Foundation', url: 'https://cruz-diez.com/about/' }],
    inOrb: 'The ball becomes a Physichromie: fine vertical fins over blocks of blue, orange and teal, and green diamonds round the back. The colours shift as the ball turns and as you move.',
  },
  {
    id: 'eliasson',
    name: 'Olafur Eliasson',
    label: 'Olafur Eliasson',
    dates: 'b. 1967',
    // after his geodesic glass spheres: deep and bright blues, silver, a touch of gold
    palette: ['#0a1a4a', '#2456d6', '#8cc8ff', '#e2c46a'],
    form: { ...base, disc: 1, still: 0.55, glow: 0.3 },
    history:
      `Eliasson counts Bruce Nauman, James Turrell and Robert Irwin among his influences. At the 1998 Berlin Biennale he tested an idea by scattering a handful of powder into the Spree from a bridge near Museum Island. He also started Little Sun, a solar lamp launched on Kickstarter to bring light to off-grid communities in Ethiopia; it has grown into a global foundation, where each purchase is matched by a lamp sold at a locally affordable price to someone in need.`,
    sources: [{ label: 'The Arts Society', url: 'https://theartssociety.org/arts-news-features/five-fantastic-facts-about-olafur-eliasson' }, { label: 'Little Sun', url: 'https://littlesun.com/about/' }],
    inOrb: 'The ball becomes one of his geodesic spheres: steel struts and blue dichroic glass around a lamp, a smaller sphere turning inside, and its frame thrown onto the room as shards of light.',
  },
  {
    id: 'pashgian',
    name: 'Helen Pashgian',
    label: 'Helen Pashgian',
    dates: 'b. 1934',
    // colour after her green-to-red sphere, top to bottom
    palette: ['#18c35c', '#f2891e', '#d6281c', '#4b1c6e'],
    // Turrell's neighbour (both Pomona): his is a flat aperture, hers a solid luminous body
    form: { ...base, resin: 1, studio: 1, still: 0.9, glow: 0.2 },
    history:
      `Pashgian mixed pigment straight into the liquid resin before casting, so the colour sits deep inside the material instead of on its surface. Light passing through catches that suspended colour, and the sculpture seems to glow from a source somewhere within.`,
    sources: [{ label: 'Solution Base', url: 'https://solutionbase.blog/helen-pashgian-top-5-facts-light-space-artist#manipulating-light-from-within' }],
    inOrb: 'Polished resin sphere, near-still. Colour at maximum density in the centre, fading to nothing at the rim.',
  },
  {
    id: 'corse',
    name: 'Mary Corse',
    label: 'Mary Corse',
    dates: 'b. 1945',
    palette: ['#f4f6ff', '#1a1a1f', '#ff3b30', '#2f5bff'],
    form: { ...base, retro: 1, still: 0.5, glow: 0.1 },
    history:
      `“I always thought that the essence of painting is not about the paint,” Corse has said. For more than fifty years she has used painting to explore light and perception, inventing methods and materials that make light both the subject and the material of the work, so its energy reaches beyond the surface of the canvas.`,
    sources: [{ label: 'Pace Gallery', url: 'https://www.pacegallery.com/artists/mary-corse/' }],
    inOrb: 'A retroreflective skin of microspheres. The lit band follows your pointer, so moving is the only way to see the whole surface.',
  },
];

export const ARTIST_BY_ID: Record<ArtistId, Artist> = Object.fromEntries(
  ARTISTS.map((a) => [a.id, a]),
) as Record<ArtistId, Artist>;
