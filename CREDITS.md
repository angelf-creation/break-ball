# Credits

## Field recordings (Nature mixer)

These recordings are **CC0 1.0 (public domain dedication)** from Freesound. No
attribution is legally required; we credit them anyway. Stored in `public/audio/`
as AAC (`.m4a`), converted from Freesound's high-quality preview with macOS
`afconvert` (96 kbps). Looped in the app with a 2 s crossfade.

| Channel  | File                         | Source | Author | Licence |
|----------|------------------------------|--------|--------|---------|
| Bird chirps | `public/audio/birdsong.m4a`  | [sfx_amb_forest_spring_afternoon-01.wav](https://freesound.org/people/bajko/sounds/385280/) (Freesound #385280), Bratislava, Slovakia | bajko | CC0 1.0 |

| Rain | `public/audio/rain.m4a` | `rain.mp3`, supplied by the project's author | — | Supplied by the project's author. A 60 s excerpt (from 5:30), low rumble filtered out below 80 Hz, gently compressed so gusts don't jump out, normalised to -18 LUFS, AAC 96 kbps, with ffmpeg. |

Wind and waves are synthesised (filtered noise), not recordings. If the rain recording can't
load, a synthesised rain plays instead.

## Music (Winter Globe)

| Track | File | Artist | Licence |
|-------|------|--------|---------|
| Christmas Free Music | `public/audio/winter-globe.m4a` | PulseBox | Supplied by the project's author as free music; credit given to PulseBox. Converted to AAC (96 kbps) with ffmpeg. |

It plays only while the Winter Globe is chosen, and only if sound is on.

## Campfire (film and sound)

| What | File | Source | Licence |
|------|------|--------|---------|
| Campfire film | `public/video/campfire.mp4` | `camp-fire.mov`, supplied by the project's author | Supplied by the project's author. Cut to a 10 s seamless loop (1 s crossfade), 720 px square, 30 fps, H.264, no sound, with ffmpeg. |
| Campfire sound | `public/audio/fireplace.m4a` | `fireplace.mp3`, supplied by the project's author | Supplied by the project's author. A 60 s excerpt (from 15:00) looped with a 2 s crossfade, normalised to -21 LUFS, AAC 96 kbps, with ffmpeg. |

The film plays only while the Campfire is chosen; the sound only if sound is on too. The same
recording is also the **Fire** channel of the Nature mixer. The snow, mountains and falling
snow in the Campfire are painted over the film in the shader, not part of the footage.

## Fonts

EasyBond and Satoshi, self-hosted in `public/fonts/`.

## Scene pictures

`public/scenes/orchid.jpg`, `mushroom.jpg`, `medusa.jpg`, `space.jpg`: supplied by the project's author.
