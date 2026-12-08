import React from "react";
import { AbsoluteFill, Composition, Sequence, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { TileWipe } from "./components/kit";
import { FootageScene, Hook, Outro, Problem, Stats } from "./scenes/scenes";
import { theme } from "./theme";
import timeline from "./timeline.json";

const { colors } = theme;
const S = timeline.scenes;
const fps = timeline.fps;

// Clip timings are in composition frames at 30 fps. Clips were pre-cut from the
// recording with the file-picker stretches (and the taskbar) removed.
const Launch: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: colors.navy }}>
    <Sequence from={S.hook.from} durationInFrames={S.hook.duration} name="Hook">
      <Hook />
    </Sequence>
    <Sequence from={S.problem.from} durationInFrames={S.problem.duration} name="Problem">
      <Problem />
    </Sequence>
    <Sequence from={S.hero.from} durationInFrames={S.hero.duration} name="Landing page">
      <FootageScene
        tone="navy" chip="Live demo" chipBg={colors.sun}
        text="The real model, in your browser." accent={["browser"]} accentColor={colors.sun}
        src="clipA.mp4" trimBefore={0} playbackRate={1.12} shadow={colors.sun}
      />
    </Sequence>
    <Sequence from={S.single.from} durationInFrames={S.single.duration} name="Single decode">
      <FootageScene
        tone="cream" chip="01" chipBg={colors.teal}
        text="One image in. Six characters out." accent={["Six", "characters", "out"]} accentColor={colors.creamMuted}
        src="clipB.mp4" trimBefore={9} playbackRate={1} shadow={colors.navyInk}
        focus={{ from: 76, to: 100, scale: 1.8, x: 0.49, y: 0.47 }}
      />
    </Sequence>
    <Sequence from={S.batch.from} durationInFrames={S.batch.duration} name="Batch decode">
      <FootageScene
        tone="cream" chip="02" chipBg={colors.sun}
        text="Five at once. A confidence for every character." accent={["confidence"]} accentColor={colors.signal}
        src="clipC.mp4" trimBefore={9} playbackRate={1.1} shadow={colors.navyInk}
        focus={{ from: 120, to: 146, scale: 1.32, x: 0.49, y: 0.6 }}
      />
    </Sequence>
    <Sequence from={S.stats.from} durationInFrames={S.stats.duration} name="Numbers">
      <Stats />
    </Sequence>
    <Sequence from={S.how.from} durationInFrames={S.how.duration} name="How it works">
      <FootageScene
        tone="cream" chip="03" chipBg={colors.sky}
        text="Six characters, one forward pass." accent={["one", "forward", "pass"]} accentColor={colors.creamMuted}
        src="clipC.mp4" trimBefore={315} playbackRate={1.25} shadow={colors.navyInk}
      />
    </Sequence>
    <Sequence from={S.outro.from} durationInFrames={S.outro.duration} name="Outro">
      <Outro />
    </Sequence>
    {timeline.wipes.map(at => (
      <TileWipe key={at} at={at} />
    ))}
    <Audio src={staticFile("audio/soundtrack.wav")} />
  </AbsoluteFill>
);

export const RemotionRoot: React.FC = () => (
  <Composition
    id="Launch"
    component={Launch}
    durationInFrames={timeline.total}
    fps={fps}
    width={timeline.width}
    height={timeline.height}
  />
);
