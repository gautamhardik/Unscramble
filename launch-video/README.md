# Launch video

The 45-second Unscramble launch video ([`assets/launch-video.mp4`](../assets/launch-video.mp4)), built as code with [Remotion](https://www.remotion.dev/) (React).

| Scene | Frames (30 fps) | Content |
|---|---|---|
| Hook | 0–120 | Scrambled letters lock into the tile wordmark |
| Problem | 120–240 | The three sample CAPTCHAs and what makes them hard |
| Landing page | 240–465 | Screen recording, clip A |
| Single decode | 465–630 | Clip B, with a zoom onto the result |
| Batch decode | 630–885 | Clip C, five images at once |
| Numbers | 885–1020 | Accuracy and latency tiles |
| How it works | 1020–1170 | Clip C, architecture section |
| Outro | 1170–1335 | Wordmark, live demo URL, GitHub |

All timings live in [`src/timeline.json`](src/timeline.json); the soundtrack script reads the same file, so cuts and sound hits stay in sync.

## Render

Needs Node 20+, ffmpeg on the PATH and Python 3.

```bash
cd launch-video
npm install
bash scripts/build-audio.sh          # synthesises public/audio/soundtrack.wav (-14 LUFS)
npx remotion studio                  # optional: preview and edit
npx remotion render Launch out/unscramble-launch.mp4
```

## Files

- `src/theme.ts`: palette, fonts and motion presets shared with the web app
- `src/components/kit.tsx`: backdrop, grain, tile wordmark, footage card, tile wipe
- `src/scenes/scenes.tsx`: the scenes
- `scripts/gen-audio.mjs`: the soundtrack, generated in code (no samples)
- `public/clip{A,B,C}.mp4`: the screen recording, cut into three clips with the file-picker sections removed

Remotion is free for individuals and teams of up to 3 people; larger companies need a [company license](https://www.remotion.dev/docs/license).
