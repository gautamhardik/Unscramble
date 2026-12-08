"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

// The 31 symbols the model can output.
const VOCAB = "23456789ABCDEFGHJKMNPQRSTUVWXYZ".split("");
// Risograph inks: cream, mustard, teal, cornflower, tomato.
const PALETTE = ["#f4eee3", "#f2b541", "#2bb39b", "#7ea2ff", "#ff5a36"];
const SIGNAL = "#ff5a36";

// ---------------------------------------------------------------------------
// Glyph textures: drawn once on a canvas, so no font files are fetched at runtime.
// ---------------------------------------------------------------------------
function makeGlyphTexture(ch: string, color: string, distorted: boolean): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, size, size);
  g.save();
  g.translate(size / 2, size / 2);
  if (distorted) {
    g.rotate((Math.random() - 0.5) * 0.7);
    g.transform(1, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, 1, 0, 0);
  }
  g.font = `700 ${distorted ? 84 : 92}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(ch, 0, 4);
  g.restore();
  if (distorted) {
    // CAPTCHA-style speckle noise
    g.fillStyle = "rgba(244,238,227,0.28)";
    for (let i = 0; i < 40; i++) g.fillRect(Math.random() * size, Math.random() * size, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type Floater = { tex: THREE.CanvasTexture; pos: THREE.Vector3; speed: number; phase: number; scale: number };

function makeFloaters(count: number): Floater[] {
  return Array.from({ length: count }, (_, i) => ({
    tex: makeGlyphTexture(VOCAB[i % VOCAB.length], PALETTE[i % PALETTE.length], true),
    pos: new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 9, -2 - Math.random() * 8),
    speed: 0.15 + Math.random() * 0.35,
    phase: Math.random() * Math.PI * 2,
    scale: 0.45 + Math.random() * 0.6,
  }));
}

function makeParticles(count: number) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    // A wide, gently curved sheet of points behind the content
    positions[i * 3] = (Math.random() - 0.5) * 26;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 14;
    positions[i * 3 + 2] = -4 - Math.random() * 10;
    col.set(PALETTE[i % PALETTE.length]);
    colors.set([col.r, col.g, col.b], i * 3);
    seeds[i] = Math.random() * Math.PI * 2;
  }
  return { positions, colors, seeds, base: positions.slice() };
}

function randomCaptcha(): string[] {
  return Array.from({ length: 6 }, () => VOCAB[Math.floor(Math.random() * VOCAB.length)]);
}

// ---------------------------------------------------------------------------
// Scene pieces
// ---------------------------------------------------------------------------
function ParticleField({ pointer }: { pointer: React.RefObject<THREE.Vector2> }) {
  const ref = useRef<THREE.Points>(null);
  const data = useMemo(() => makeParticles(1800), []);

  useFrame(({ clock }) => {
    const pts = ref.current;
    if (!pts) return;
    const t = clock.getElapsedTime();
    const pos = pts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < data.seeds.length; i++) {
      const bx = data.base[i * 3];
      const by = data.base[i * 3 + 1];
      arr[i * 3 + 1] = by + Math.sin(t * 0.6 + bx * 0.35 + data.seeds[i]) * 0.25;
      arr[i * 3 + 2] = data.base[i * 3 + 2] + Math.cos(t * 0.4 + by * 0.3) * 0.3;
    }
    pos.needsUpdate = true;
    pts.rotation.y = THREE.MathUtils.lerp(pts.rotation.y, pointer.current.x * 0.12, 0.03);
    pts.rotation.x = THREE.MathUtils.lerp(pts.rotation.x, -pointer.current.y * 0.08, 0.03);
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[data.colors, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.04} vertexColors transparent opacity={0.55} depthWrite={false} sizeAttenuation />
    </points>
  );
}

function FloatingGlyphs() {
  const floaters = useMemo(() => makeFloaters(34), []);
  const refs = useRef<(THREE.Sprite | null)[]>([]);

  useEffect(() => () => floaters.forEach(f => f.tex.dispose()), [floaters]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    floaters.forEach((f, i) => {
      const s = refs.current[i];
      if (!s) return;
      s.position.set(
        f.pos.x + Math.sin(t * f.speed + f.phase) * 0.6,
        f.pos.y + Math.cos(t * f.speed * 0.8 + f.phase) * 0.5,
        f.pos.z,
      );
      (s.material as THREE.SpriteMaterial).rotation = Math.sin(t * f.speed + f.phase) * 0.35;
    });
  });

  return (
    <>
      {floaters.map((f, i) => (
        <sprite key={i} ref={el => { refs.current[i] = el; }} scale={[f.scale, f.scale, 1]}>
          <spriteMaterial map={f.tex} transparent opacity={0.32} depthWrite={false} />
        </sprite>
      ))}
    </>
  );
}

/** Six characters that scramble, then lock in left to right: what the model does. */
function DecodeRow({ pointer }: { pointer: React.RefObject<THREE.Vector2> }) {
  const group = useRef<THREE.Group>(null);
  const sprites = useRef<(THREE.Sprite | null)[]>([]);
  const crisp = useMemo(
    () => Object.fromEntries(VOCAB.map(ch => [ch, makeGlyphTexture(ch, "#f4eee3", false)])),
    [],
  );
  const flash = useMemo(
    () => Object.fromEntries(VOCAB.map(ch => [ch, makeGlyphTexture(ch, SIGNAL, false)])),
    [],
  );
  const noisy = useMemo(
    () => Object.fromEntries(VOCAB.map((ch, i) => [ch, makeGlyphTexture(ch, PALETTE[i % PALETTE.length], true)])),
    [],
  );
  const state = useRef({ target: randomCaptcha(), start: 0, lastSwap: 0 });

  useEffect(() => () => {
    Object.values(crisp).forEach(t => t.dispose());
    Object.values(noisy).forEach(t => t.dispose());
    Object.values(flash).forEach(t => t.dispose());
  }, [crisp, noisy, flash]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const st = state.current;
    const cycle = t - st.start;
    if (cycle > 6.5) {
      st.target = randomCaptcha();
      st.start = t;
    }
    const swap = t - st.lastSwap > 0.07;
    if (swap) st.lastSwap = t;
    sprites.current.forEach((s, i) => {
      if (!s) return;
      const m = s.material as THREE.SpriteMaterial;
      const lockAt = 1.2 + i * 0.35; // lock left to right
      const locked = cycle > lockAt && cycle < 5.6;
      if (locked) {
        // Flash the accent for a moment when the character locks, then settle to ink.
        const tex = cycle - lockAt < 0.28 ? flash[st.target[i]] : crisp[st.target[i]];
        if (m.map !== tex) { m.map = tex; m.needsUpdate = true; }
        const pop = Math.max(0, 1 - (cycle - lockAt) * 4); // brief scale pop when it locks
        s.scale.setScalar(1.55 + pop * 0.45);
        m.opacity = 0.2;
      } else if (swap) {
        m.map = noisy[VOCAB[Math.floor(Math.random() * VOCAB.length)]];
        m.needsUpdate = true;
        s.scale.setScalar(1.4);
        m.opacity = cycle >= 5.6 ? Math.max(0.04, 0.16 - (cycle - 5.6) * 0.3) : 0.08;
      }
      s.position.y = Math.sin(t * 1.4 + i * 0.6) * (locked ? 0.03 : 0.12);
    });
    if (group.current) {
      group.current.rotation.y = THREE.MathUtils.lerp(group.current.rotation.y, pointer.current.x * 0.35, 0.05);
      group.current.rotation.x = THREE.MathUtils.lerp(group.current.rotation.x, -pointer.current.y * 0.2, 0.05);
    }
  });

  return (
    <group ref={group} position={[0, 0.75, -2.2]}>
      {Array.from({ length: 6 }, (_, i) => (
        <sprite key={i} ref={el => { sprites.current[i] = el; }} position={[(i - 2.5) * 1.55, 0, 0]}>
          <spriteMaterial map={noisy[VOCAB[i]]} transparent depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

function CameraRig({ pointer }: { pointer: React.RefObject<THREE.Vector2> }) {
  useFrame(({ camera }) => {
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, pointer.current.x * 0.6, 0.04);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, pointer.current.y * 0.35, 0.04);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

/** Pauses rendering when the hero is scrolled out of view or the tab is hidden. */
function VisibilityPause({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const setFrameloop = useThree(s => s.setFrameloop);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let onScreen = true;
    const apply = () => setFrameloop(onScreen && !document.hidden ? "always" : "never");
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; apply(); });
    io.observe(el);
    document.addEventListener("visibilitychange", apply);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", apply); };
  }, [setFrameloop, target]);
  return null;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export default function HeroScene({ reducedMotion }: { reducedMotion: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  // This module only loads in the browser (dynamic import with ssr: false).
  const [webgl] = useState(hasWebGL);
  const pointer = useRef(new THREE.Vector2(0, 0));

  useEffect(() => {
    // The canvas sits behind the page content, so track the pointer on the window.
    const onMove = (e: PointerEvent) => {
      pointer.current.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  if (!webgl) {
    return (
      <div aria-hidden className="absolute inset-0 paper" />
    );
  }

  return (
    <div ref={wrap} className="absolute inset-0" aria-hidden>
      <Canvas
        dpr={[1, 1.75]}
        camera={{ position: [0, 0, 6], fov: 55 }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        frameloop={reducedMotion ? "demand" : "always"}
      >
        <fog attach="fog" args={["#0f1b33", 5, 16]} />
        <ParticleField pointer={pointer} />
        <FloatingGlyphs />
        <DecodeRow pointer={pointer} />
        <CameraRig pointer={pointer} />
        {!reducedMotion && <VisibilityPause target={wrap} />}
      </Canvas>
    </div>
  );
}
