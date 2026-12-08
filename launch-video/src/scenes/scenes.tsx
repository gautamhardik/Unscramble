import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Backdrop, Chip, FootageCard, Grain, Header, LogoMark, Rise, TileWord, Words, useExit } from "../components/kit";
import { clamp, theme } from "../theme";
import timeline from "../timeline.json";

const { colors, fonts } = theme;
const T = timeline.tiles;

/* 1. HOOK: a scrambled CAPTCHA locks into the wordmark, then the claim. */
export const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const breathe = Math.sin(frame / 18) * 3;
  return (
    <AbsoluteFill>
      <Backdrop tone="navy" />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 64 }}>
        <div style={{ transform: `translateY(${breathe}px)` }}>
          <TileWord size={92} landAt={T.landAt} stagger={T.stagger} straightenAt={T.straightenAt} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, justifyContent: "center" }}>
          <Words text="Reads the CAPTCHAs" delay={T.straightenAt + 4} per={3} size={92} color={colors.ink} />
          <Words
            text="built to defeat OCR."
            delay={T.straightenAt + 13}
            per={3}
            size={92}
            color={colors.sun}
            accent={{ words: ["built", "to", "defeat", "OCR"], color: colors.sun }}
          />
        </div>
      </AbsoluteFill>
      <Grain tone="navy" />
    </AbsoluteFill>
  );
};

/* 2. PROBLEM: the three real sample CAPTCHAs, each with what makes it hard. */
const SAMPLES = [
  { src: "samples/sample-1.png", label: "Overlapping glyphs", bg: colors.sun, tilt: -3 },
  { src: "samples/sample-2.png", label: "Speckle noise", bg: colors.teal, tilt: 2 },
  { src: "samples/sample-3.png", label: "Ink blobs", bg: colors.signal, tilt: -1.5 },
];

export const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const exit = useExit(durationInFrames, 10);
  return (
    <AbsoluteFill>
      <Backdrop tone="cream" />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 90, ...exit }}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <Words
            text="Six characters, drawn to break OCR."
            delay={6}
            per={3}
            size={96}
            color={colors.navyInk}
            accent={{ words: ["break", "OCR"], color: colors.signal }}
          />
        </div>
        <div style={{ display: "flex", gap: 56 }}>
          {SAMPLES.map((s, i) => {
            const d = 18 + i * 6;
            const p = spring({ frame: frame - d, fps, config: theme.spring.bouncy });
            const kb = interpolate(frame, [d, durationInFrames], [1, 1.08], { ...clamp, easing: theme.ease.inOut });
            const idle = Math.sin((frame + i * 20) / 20) * 4;
            return (
              <div
                key={s.src}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 26,
                  opacity: p,
                  transform: `translateY(${interpolate(p, [0, 1], [80, 0]) + idle}px) rotate(${interpolate(p, [0, 1], [s.tilt * 4, s.tilt])}deg) scale(${interpolate(p, [0, 1], [0.85, 1])})`,
                }}
              >
                <div
                  style={{
                    width: 470,
                    height: 235,
                    borderRadius: 18,
                    border: `4px solid ${colors.navyInk}`,
                    boxShadow: `10px 10px 0 0 ${colors.navyInk}`,
                    overflow: "hidden",
                    background: "#fff",
                  }}
                >
                  <Img src={staticFile(s.src)} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${kb})` }} />
                </div>
                <Rise delay={d + 8} y={16}>
                  <Chip bg={s.bg} size={24}>{s.label}</Chip>
                </Rise>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
      <Grain tone="cream" />
    </AbsoluteFill>
  );
};

/* 3-5, 7. FOOTAGE scenes share one layout: header line + framed clip. */
export const FootageScene: React.FC<{
  tone: "navy" | "cream";
  chip: string;
  chipBg: string;
  text: string;
  accent: string[];
  accentColor: string;
  src: string;
  trimBefore: number;
  playbackRate: number;
  shadow: string;
  exitFrames?: number;
  focus?: { from: number; to: number; scale: number; x: number; y: number };
}> = ({ tone, chip, chipBg, text, accent, accentColor, src, trimBefore, playbackRate, shadow, exitFrames = 10, focus }) => {
  const { durationInFrames } = useVideoConfig();
  const exit = useExit(durationInFrames, exitFrames);
  return (
    <AbsoluteFill>
      <Backdrop tone={tone} />
      <AbsoluteFill style={{ padding: "64px 0 0 0", alignItems: "center", flexDirection: "column", gap: 44, ...exit }}>
        <div style={{ width: 1440 }}>
          <Header tone={tone} chip={chip} chipBg={chipBg} text={text} accent={accent} accentColor={accentColor} />
        </div>
        <FootageCard
          src={src}
          trimBefore={trimBefore}
          playbackRate={playbackRate}
          shadow={shadow}
          border={tone === "navy" ? colors.ink : colors.navyInk}
          delay={3}
          width={1440}
          focus={focus}
        />
      </AbsoluteFill>
      <Grain tone={tone} />
    </AbsoluteFill>
  );
};

/* 6. NUMBERS: four flat tiles that tumble in straight and count up. */
const STATS = [
  { label: "Character accuracy", to: 99.94, decimals: 2, suffix: "%", bg: colors.sun },
  { label: "Exact-match accuracy", to: 99.7, decimals: 2, suffix: "%", bg: colors.teal },
  { label: "Per image on a CPU", to: 22, decimals: 0, suffix: " ms", prefix: "~", bg: colors.signal },
  { label: "Labelled CAPTCHAs", to: 20000, decimals: 0, suffix: "", bg: colors.sky },
];

export const Stats: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const S = timeline.stats;
  const exit = useExit(durationInFrames, 10);
  return (
    <AbsoluteFill>
      <Backdrop tone="navy" />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 70, ...exit }}>
        <Words
          text="One forward pass. These numbers."
          delay={4}
          per={3}
          size={84}
          color={colors.ink}
          accent={{ words: ["numbers"], color: colors.sun }}
        />
        <div style={{ display: "flex", gap: 28 }}>
          {STATS.map((s, i) => {
            const d = S.countFrom - 6 + i * S.stagger;
            const p = spring({ frame: frame - d, fps, config: theme.spring.bouncy });
            const tilt = theme.tilt[i] * 1.4;
            const count = interpolate(frame, [S.countFrom + i * S.stagger, S.countFrom + i * S.stagger + S.countFrames], [0, 1], {
              ...clamp,
              easing: theme.ease.out,
            });
            const value = (s.to * count).toLocaleString("en-US", { minimumFractionDigits: s.decimals, maximumFractionDigits: s.decimals });
            return (
              <div
                key={s.label}
                style={{
                  width: 360,
                  height: 250,
                  borderRadius: 24,
                  background: s.bg,
                  color: colors.navyInk,
                  padding: "30px 32px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  opacity: p,
                  transform: `translateY(${interpolate(p, [0, 1], [90, 0])}px) rotate(${interpolate(p, [0, 1], [tilt, 0])}deg) scale(${interpolate(p, [0, 1], [0.86, 1])})`,
                }}
              >
                <span style={{ fontFamily: fonts.mono, fontSize: 21, letterSpacing: "0.16em", textTransform: "uppercase", opacity: 0.75 }}>{s.label}</span>
                <span style={{ fontFamily: fonts.serif, fontSize: 104, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                  {s.prefix ?? ""}
                  {value}
                  <span style={{ fontSize: 56 }}>{s.suffix}</span>
                </span>
              </div>
            );
          })}
        </div>
        <Rise delay={S.countFrom + S.countFrames}>
          <span style={{ fontFamily: fonts.sans, fontSize: 24, color: colors.inkDim }}>
            Measured on the 2,000-image validation split, so treat them as optimistic.
          </span>
        </Rise>
      </AbsoluteFill>
      <Grain tone="navy" />
    </AbsoluteFill>
  );
};

/* 8. OUTRO: the word unscrambles once more, then where to try it. */
export const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const fadeOut = interpolate(frame, [durationInFrames - 14, durationInFrames - 1], [1, 0], { ...clamp, easing: theme.ease.in });
  const breathe = Math.sin(frame / 20) * 3;
  const settle = interpolate(frame, [70, 82], [0, 1], { ...clamp, easing: theme.ease.out });
  return (
    <AbsoluteFill>
      <Backdrop tone="navy" />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 58, opacity: fadeOut }}>
        <Rise delay={2} y={20}>
          <LogoMark size={96} settle={settle} />
        </Rise>
        <div style={{ transform: `translateY(${breathe}px)` }}>
          <TileWord size={104} landAt={8} stagger={3} straightenAt={60} scatter={0.8} />
        </div>
        <Rise delay={68}>
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <span style={{ fontFamily: fonts.serif, fontSize: 64, color: colors.ink }}>Try it live</span>
            <span
              style={{
                fontFamily: fonts.mono,
                fontSize: 34,
                color: colors.navyInk,
                background: colors.ink,
                padding: "12px 26px",
                borderRadius: 14,
                boxShadow: `8px 8px 0 0 ${colors.signal}`,
              }}
            >
              hardik-25-unscramble.hf.space
            </span>
          </div>
        </Rise>
        <Rise delay={78} y={16}>
          <span style={{ fontFamily: fonts.mono, fontSize: 26, color: colors.inkMuted, letterSpacing: "0.04em" }}>
            github.com/gautamhardik/Unscramble
          </span>
        </Rise>
      </AbsoluteFill>
      <Grain tone="navy" />
    </AbsoluteFill>
  );
};
