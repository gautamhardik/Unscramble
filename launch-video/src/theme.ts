import { Easing } from "remotion";
import { loadFont as loadSerif } from "@remotion/google-fonts/InstrumentSerif";
import { loadFont as loadSans } from "@remotion/google-fonts/Geist";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";
import { loadFont as loadTile } from "@remotion/google-fonts/SpaceMono";

// Same fonts as the web app: Instrument Serif headlines, Geist body,
// Geist Mono labels, Space Mono Bold only for the brand's letter tiles.
const serif = loadSerif("normal", { weights: ["400"], subsets: ["latin"] });
loadSerif("italic", { weights: ["400"], subsets: ["latin"] });
const sans = loadSans("normal", { weights: ["400", "500", "600"], subsets: ["latin"] });
const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] });
const tile = loadTile("normal", { weights: ["700"], subsets: ["latin"] });

export const theme = {
  // The app's riso palette: flat inks, no glows.
  colors: {
    navy: "#0f1b33",
    navyInk: "#14213d",
    cream: "#f3ede2",
    paper: "#fffdf8",
    ink: "#f4eee3",
    inkMuted: "#bcc3d3",
    inkDim: "#7f8aa3",
    creamMuted: "#4a5470",
    sun: "#f2b541",
    teal: "#2bb39b",
    sky: "#7ea2ff",
    signal: "#ff5a36",
  },
  tiles: ["#f2b541", "#2bb39b", "#7ea2ff", "#ff5a36", "#f4eee3"],
  tilt: [-12, 8, -6, 4, -2, 0, 0, 0, 0, 0],
  fonts: {
    serif: serif.fontFamily,
    sans: sans.fontFamily,
    mono: mono.fontFamily,
    tile: tile.fontFamily,
  },
  ease: {
    out: Easing.bezier(0.16, 1, 0.3, 1),
    inOut: Easing.bezier(0.65, 0, 0.35, 1),
    in: Easing.bezier(0.7, 0, 0.84, 0),
  },
  spring: {
    smooth: { damping: 200, stiffness: 120, mass: 1 },
    snappy: { damping: 18, stiffness: 180, mass: 0.7 },
    bouncy: { damping: 11, stiffness: 160, mass: 0.8 },
  },
} as const;

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
