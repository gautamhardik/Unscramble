"use client";

import { animate, motion, useInView, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import React, { useEffect, useRef, useState } from "react";

const GLYPHS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/**
 * Text that "decodes": every character cycles through random glyphs, then locks
 * in left to right. Mirrors what the model does, one position at a time.
 */
export function ScrambleText({ text, className, duration = 900 }: { text: string; className?: string; duration?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(text);
  const frame = useRef(0);

  useEffect(() => {
    if (reduce) return;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const locked = Math.floor(p * text.length);
      setShown(
        text.split("").map((ch, i) => (i < locked ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(""),
      );
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else setShown(text);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [text, duration, reduce]);

  return (
    <span className={className} aria-label={text}>
      {(reduce ? text : shown).split("").map((ch, i) => (
        <span key={i} aria-hidden className={ch === text[i] ? "text-ink" : "text-ink-3"}>{ch}</span>
      ))}
    </span>
  );
}

/** Card with a 3D tilt and a spotlight that follows the cursor. */
export function TiltCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);
  const rx = useSpring(useTransform(my, [0, 1], [4, -4]), { stiffness: 160, damping: 20 });
  const ry = useSpring(useTransform(mx, [0, 1], [-5, 5]), { stiffness: 160, damping: 20 });
  const lx = useTransform(mx, v => `${v * 100}%`);
  const ly = useTransform(my, v => `${v * 100}%`);
  const spotlight = useMotionTemplate`radial-gradient(360px circle at ${lx} ${ly}, rgba(255,255,255,0.06), transparent 65%)`;

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    mx.set((e.clientX - r.left) / r.width);
    my.set((e.clientY - r.top) / r.height);
  };
  const reset = () => { mx.set(0.5); my.set(0.5); };

  return (
    <motion.div
      ref={ref}
      onPointerMove={reduce ? undefined : onMove}
      onPointerLeave={reset}
      style={reduce ? undefined : { rotateX: rx, rotateY: ry, transformPerspective: 900 }}
      className={`relative group ${className}`}
    >
      <motion.div aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-10" style={{ background: spotlight }} />
      {children}
    </motion.div>
  );
}

/** Number that counts up the first time it scrolls into view. */
export function CountUp({ to, decimals = 0, suffix = "", className }: { to: number; decimals?: number; suffix?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduce = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix;
    if (reduce) { el.textContent = fmt(to); return; }
    const controls = animate(0, to, { duration: 1.6, ease: [0.16, 1, 0.3, 1], onUpdate: v => { el.textContent = fmt(v); } });
    return () => controls.stop();
  }, [inView, to, decimals, suffix, reduce]);

  return <span ref={ref} className={className}>{(0).toFixed(decimals)}{suffix}</span>;
}

/** Wrapper that pulls its child slightly toward the cursor. */
export function Magnetic({ children, strength = 0.25 }: { children: React.ReactNode; strength?: number }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const x = useSpring(0, { stiffness: 250, damping: 15 });
  const y = useSpring(0, { stiffness: 250, damping: 15 });
  return (
    <motion.div
      ref={ref}
      style={{ x, y }}
      onPointerMove={e => {
        if (reduce) return;
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        x.set((e.clientX - (r.left + r.width / 2)) * strength);
        y.set((e.clientY - (r.top + r.height / 2)) * strength);
      }}
      onPointerLeave={() => { x.set(0); y.set(0); }}
    >
      {children}
    </motion.div>
  );
}

/** Confetti for a confident read; skipped when the user prefers reduced motion. */
export async function celebrate(origin?: { x: number; y: number }) {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const confetti = (await import("canvas-confetti")).default;
  // Paper-chip confetti in the riso inks.
  const colors = ["#ff5a36", "#f2b541", "#2bb39b", "#7ea2ff", "#f4eee3"];
  const base = { colors, disableForReducedMotion: true, zIndex: 60, origin: origin ?? { x: 0.5, y: 0.55 }, shapes: ["square" as const] };
  confetti({ ...base, particleCount: 55, spread: 65, startVelocity: 34, scalar: 0.75, gravity: 1.1 });
  setTimeout(() => confetti({ ...base, particleCount: 30, spread: 100, startVelocity: 22, scalar: 0.6 }), 160);
}
