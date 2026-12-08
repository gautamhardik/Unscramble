import React from "react";
import {
  AbsoluteFill,
  interpolate,
  OffthreadVideo,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { clamp, theme } from "../theme";

const { colors, fonts } = theme;

/* ---------------------------------------------------------------- layers */

/** Flat section colour + a faint drifting dot grid (the app's "paper"). No gradients. */
export const Backdrop: React.FC<{ tone: "navy" | "cream" }> = ({ tone }) => {
  const frame = useCurrentFrame();
  const dot = tone === "navy" ? "rgba(244,238,227,0.10)" : "rgba(20,33,61,0.11)";
  const drift = (frame * 0.25) % 26;
  return (
    <AbsoluteFill style={{ backgroundColor: tone === "navy" ? colors.navy : colors.cream }}>
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${dot} 1.6px, transparent 1.6px)`,
          backgroundSize: "26px 26px",
          backgroundPosition: `${drift}px ${drift}px`,
        }}
      />
    </AbsoluteFill>
  );
};

/** Procedural film grain, the print texture on top of everything. */
export const Grain: React.FC<{ tone: "navy" | "cream" }> = ({ tone }) => {
  const frame = useCurrentFrame();
  const noise = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E")`;
  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        backgroundImage: noise,
        backgroundSize: "220px",
        backgroundPosition: `${(frame * 7) % 220}px ${(frame * 13) % 220}px`,
        opacity: tone === "navy" ? 0.07 : 0.06,
        mixBlendMode: tone === "navy" ? "overlay" : "multiply",
      }}
    />
  );
};

/* ----------------------------------------------------------- motion bits */

/** Entrance: opacity + rise + scale together, on a spring. */
export const Rise: React.FC<{
  delay?: number;
  y?: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}> = ({ delay = 0, y = 40, children, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: theme.spring.smooth });
  return (
    <div
      style={{
        opacity: p,
        transform: `translateY(${interpolate(p, [0, 1], [y, 0])}px) scale(${interpolate(p, [0, 1], [0.96, 1])})`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/** Faster exit than entrance: lift and fade over the last `frames` of a scene. */
export const useExit = (duration: number, frames = 10) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [duration - frames, duration - 1], [0, 1], { ...clamp, easing: theme.ease.in });
  return { opacity: 1 - t, transform: `translateY(${-40 * t}px)` };
};

/** Word-by-word reveal; `accent` words render italic in the given colour. */
export const Words: React.FC<{
  text: string;
  delay?: number;
  per?: number;
  size: number;
  color: string;
  accent?: { words: string[]; color: string };
  gap?: number;
}> = ({ text, delay = 0, per = 3, size, color, accent, gap }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", columnGap: gap ?? Math.round(size * 0.24), justifyContent: "inherit" }}>
      {text.split(" ").map((w, i) => {
        const p = spring({ frame: frame - delay - i * per, fps, config: theme.spring.snappy });
        const isAccent = accent?.words.includes(w.replace(/[.,]/g, ""));
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              fontFamily: fonts.serif,
              fontSize: size,
              lineHeight: 1.02,
              letterSpacing: "-0.015em",
              fontStyle: isAccent ? "italic" : "normal",
              color: isAccent ? accent!.color : color,
              opacity: p,
              transform: `translateY(${interpolate(p, [0, 1], [size * 0.35, 0])}px)`,
            }}
          >
            {w}
          </span>
        );
      })}
    </div>
  );
};

/** Mono label on a flat colour tile, like the app's step tabs. */
export const Chip: React.FC<{ bg: string; children: React.ReactNode; size?: number; fg?: string }> = ({
  bg,
  children,
  size = 22,
  fg = colors.navyInk,
}) => (
  <span
    style={{
      display: "inline-block",
      background: bg,
      color: fg,
      fontFamily: fonts.mono,
      fontWeight: 500,
      fontSize: size,
      letterSpacing: "0.16em",
      textTransform: "uppercase",
      padding: `${size * 0.32}px ${size * 0.6}px`,
      borderRadius: size * 0.3,
    }}
  >
    {children}
  </span>
);

/* ---------------------------------------------------------------- brand */

/** The four-tile mark, one tile still out of place. */
export const LogoMark: React.FC<{ size: number; settle?: number }> = ({ size, settle = 0 }) => (
  <svg width={size} height={size} viewBox="0 0 32 32">
    <rect x="2" y="2" width="13" height="13" rx="3" fill={colors.sun} transform={`rotate(${-14 * (1 - settle)} 8.5 8.5)`} />
    <rect x="17" y="2" width="13" height="13" rx="3" fill={colors.teal} />
    <rect x="2" y="17" width="13" height="13" rx="3" fill={colors.sky} />
    <rect x="17" y="17" width="13" height="13" rx="3" fill={colors.signal} />
  </svg>
);

/** Deterministic pseudo-random in [0,1) per index. */
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * The "unscramble" tiles, animated: each letter starts scattered and tumbled
 * (a CAPTCHA), springs onto its tile in the row, and at `straightenAt` every
 * tile rotates to zero: the word unscrambles itself.
 */
export const TileWord: React.FC<{
  size: number;
  landAt: number;
  stagger: number;
  straightenAt: number;
  scatter?: number;
}> = ({ size, landAt, stagger, straightenAt, scatter = 1 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = "unscramble".split("");
  const w = size * 1.05;
  const h = size * 1.25;
  const gap = size * 0.09;
  const rowW = letters.length * w + (letters.length - 1) * gap;
  const straight = spring({ frame: frame - straightenAt, fps, config: theme.spring.bouncy });
  return (
    <div style={{ position: "relative", width: rowW, height: h }}>
      {letters.map((ch, i) => {
        const p = spring({ frame: frame - landAt - i * stagger, fps, config: theme.spring.snappy });
        const sx = (rand(i, 1) - 0.5) * 1500 * scatter;
        const sy = (rand(i, 2) - 0.5) * 700 * scatter;
        const sr = (rand(i, 3) - 0.5) * 120;
        const jitter = (1 - p) * Math.sin((frame + i * 7) * 0.9) * 6;
        const restTilt = theme.tilt[i] * (1 - straight);
        const x = interpolate(p, [0, 1], [sx, 0]) + jitter;
        const y = interpolate(p, [0, 1], [sy, 0]) - straight * 0 + jitter;
        const rot = interpolate(p, [0, 1], [sr, restTilt]);
        const tileScale = interpolate(p, [0, 1], [0.2, 1]);
        const glyphScale = interpolate(p, [0, 1], [1.9, 1]);
        const pop = 1 + Math.sin(Math.min(1, Math.max(0, (frame - straightenAt) / 8)) * Math.PI) * 0.06;
        const bg = theme.tiles[i % 5];
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: i * (w + gap),
              top: 0,
              width: w,
              height: h,
              transform: `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${pop})`,
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                borderRadius: size * 0.18,
                background: bg,
                boxShadow: bg === colors.ink ? `inset 0 0 0 ${Math.max(2, size * 0.03)}px ${colors.navyInk}` : undefined,
                transform: `scale(${tileScale})`,
                opacity: Math.min(1, p * 1.4),
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeItems: "center",
                fontFamily: fonts.tile,
                fontWeight: 700,
                fontSize: size,
                lineHeight: 1,
                color: p > 0.35 ? colors.navyInk : colors.ink,
                opacity: interpolate(frame, [i * 0.6, i * 0.6 + 5], [0, 1], clamp),
                transform: `scale(${glyphScale})`,
              }}
            >
              {ch}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------- footage */

/**
 * A clip of the recorded session in a print-style card: thick ink border and
 * a hard offset shadow in one of the palette inks, with a slow push-in.
 */
export const FootageCard: React.FC<{
  src: string;
  trimBefore: number;
  playbackRate: number;
  shadow: string;
  border: string;
  delay?: number;
  width?: number;
  /** Punch-in: zoom to `scale` around (x, y) in [0,1] between frames `from` and `to`. */
  focus?: { from: number; to: number; scale: number; x: number; y: number };
}> = ({ src, trimBefore, playbackRate, shadow, border, delay = 0, width = 1440, focus }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: theme.spring.smooth });
  const push = interpolate(frame, [0, durationInFrames], [1, 1.035], { ...clamp, easing: theme.ease.inOut });
  const height = Math.round((width * 9) / 16);
  const zoom = focus ? interpolate(frame, [focus.from, focus.to], [1, focus.scale], { ...clamp, easing: theme.ease.inOut }) : 1;
  const origin = focus ? `${focus.x * 100}% ${focus.y * 100}%` : "50% 50%";
  return (
    <div
      style={{
        width,
        height,
        borderRadius: 22,
        border: `4px solid ${border}`,
        boxShadow: `14px 14px 0 0 ${shadow}`,
        overflow: "hidden",
        background: colors.navy,
        opacity: p,
        transform: `translateY(${interpolate(p, [0, 1], [70, 0])}px) scale(${interpolate(p, [0, 1], [0.93, 1])})`,
      }}
    >
      <div style={{ width: "100%", height: "100%", transform: `scale(${push * zoom})`, transformOrigin: origin }}>
        <OffthreadVideo
          src={staticFile(src)}
          trimBefore={trimBefore}
          playbackRate={playbackRate}
          muted
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
    </div>
  );
};

/** Section header used above the footage: numbered chip + serif line. */
export const Header: React.FC<{
  tone: "navy" | "cream";
  chip: string;
  chipBg: string;
  text: string;
  accent: string[];
  accentColor: string;
}> = ({ tone, chip, chipBg, text, accent, accentColor }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
    <Rise delay={2} y={20}>
      <Chip bg={chipBg}>{chip}</Chip>
    </Rise>
    <Words
      text={text}
      delay={5}
      size={64}
      color={tone === "navy" ? colors.ink : colors.navyInk}
      accent={{ words: accent, color: accentColor }}
    />
  </div>
);

/* ---------------------------------------------------------- transitions */

/**
 * Brand transition: ten flat colour columns sweep up over the frame, the cut
 * happens behind them, and they continue up and off. Centered on `at`.
 */
export const TileWipe: React.FC<{ at: number }> = ({ at }) => {
  const frame = useCurrentFrame();
  const cols = 10;
  const inF = 9;
  const outF = 11;
  if (frame < at - inF - cols || frame > at + outF + cols) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {Array.from({ length: cols }).map((_, i) => {
        const s = at - inF - (cols - 1 - i) * 0.6;
        const yIn = interpolate(frame, [s, s + inF], [100, 0], { ...clamp, easing: theme.ease.out });
        const yOut = interpolate(frame, [at + i * 0.6, at + i * 0.6 + outF], [0, -100], { ...clamp, easing: theme.ease.in });
        const y = frame < at ? yIn : yOut;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: `${i * 10}%`,
              width: "10.2%",
              top: 0,
              bottom: 0,
              background: theme.tiles[i % 5],
              transform: `translateY(${y}%)`,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};
