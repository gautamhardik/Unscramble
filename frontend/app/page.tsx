"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence, useReducedMotion, useScroll, useSpring } from "framer-motion";
import { ArrowRight, ArrowUpRight, Check, Copy, RotateCcw, Upload, X } from "lucide-react";
import { CountUp, Magnetic, ScrambleText, TiltCard, celebrate } from "./components/motion";

// WebGL scene is client-only and loaded after the page is interactive.
const HeroScene = dynamic(() => import("./components/HeroScene"), { ssr: false, loading: () => null });

const MAX_FILES = 5;
const SAMPLES = ["/samples/sample-1.png", "/samples/sample-2.png", "/samples/sample-3.png"];
const EASE = [0.16, 1, 0.3, 1] as const;

interface PredictionResult {
  request_id: string;
  prediction: string;
  confidence: number;
  char_confs: number[];
  processing_ms: number;
  low_confidence: boolean;
  warnings: string[];
}

interface BatchItemResult {
  filename: string | null;
  result: PredictionResult | null;
  error: string | null;
}

interface BatchPredictionResult {
  request_id: string;
  items: BatchItemResult[];
  total_processing_ms: number;
}

interface Health {
  device: string;
  model_version: string;
}

// One card per uploaded file, so results never depend on the editable file list.
interface ResultCard {
  id: string;
  file: File;
  result: PredictionResult | null;
  error: string | null;
}

type ApiHealth = { state: "checking" } | { state: "down" } | ({ state: "up" } & Health);

async function readError(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const body = JSON.parse(text);
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail) && body.detail[0]?.msg) return body.detail[0].msg;
  } catch {
    // not JSON
  }
  return text || `Request failed (HTTP ${res.status})`;
}

export default function Home() {
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState<"idle" | "running" | "success" | "error">("idle");
  const [cards, setCards] = useState<ResultCard[]>([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [notice, setNotice] = useState("");
  const [health, setHealth] = useState<ApiHealth>({ state: "checking" });
  const [recentLatencies, setRecentLatencies] = useState<number[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<File[]>([]);
  const reduceMotion = useReducedMotion() ?? false;

  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 25 });

  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
  const DOCS_URL = API_URL.replace(/\/api\/v1\/?$/, "") + "/docs";

  useEffect(() => { filesRef.current = files; }, [files]);

  // Live API status from /health.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch(`${API_URL}/health`);
        const body = res.ok ? ((await res.json()) as Health) : null;
        if (!cancelled) setHealth(body ? { state: "up", ...body } : { state: "down" });
      } catch {
        if (!cancelled) setHealth({ state: "down" });
      }
    };
    check();
    const id = setInterval(check, 30000);
    return () => { cancelled = true; clearInterval(id); };
  }, [API_URL]);

  const handleFiles = useCallback((newFiles: File[]) => {
    const images = newFiles.filter(f => f.type.startsWith("image/"));
    const skippedType = newFiles.length - images.length;
    const merged = [...filesRef.current, ...images];
    const kept = merged.slice(0, MAX_FILES);
    const skippedCount = merged.length - kept.length;
    const msgs: string[] = [];
    if (skippedType) msgs.push(`${skippedType} non-image file(s) ignored`);
    if (skippedCount) msgs.push(`only ${MAX_FILES} images per run; ${skippedCount} not added`);
    setNotice(msgs.join("; "));
    setFiles(kept);
    setStatus("idle");
    setErrorMsg("");
  }, []);

  // Paste images straight from the clipboard (Ctrl/Cmd+V anywhere on the page).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith("image/"));
      if (pasted.length) {
        e.preventDefault();
        handleFiles(pasted.map((f, i) => new File([f], f.name && f.name !== "image.png" ? f.name : `pasted-${Date.now()}-${i}.png`, { type: f.type })));
        document.getElementById("demo")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFiles]);

  const fetchSample = async (url: string) => {
    const blob = await (await fetch(url)).blob();
    return new File([blob], url.split("/").pop() ?? "sample.png", { type: blob.type || "image/png" });
  };
  const loadSamples = async (urls: string[]) => {
    try {
      handleFiles(await Promise.all(urls.map(fetchSample)));
    } catch {
      setNotice("Could not load the sample images.");
    }
  };

  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setIsDragging(true); };
  const onDragLeave = (e: React.DragEvent) => { e.preventDefault(); setIsDragging(false); };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) handleFiles(Array.from(e.dataTransfer.files));
  };

  // An empty input starts a new session, so the previous run's results go with it.
  const clearAll = () => { setFiles([]); setCards([]); setNotice(""); setStatus("idle"); setErrorMsg(""); };
  const removeFile = (idx: number) => {
    const rest = files.filter((_, i) => i !== idx);
    if (rest.length === 0) return clearAll();
    setFiles(rest);
    setNotice("");
  };

  const handlePredict = async () => {
    if (files.length === 0) return;
    const batch = [...files];
    setStatus("running");
    setErrorMsg("");
    setCards([]); // never show the previous run's results next to this run's outcome

    const formData = new FormData();
    const single = batch.length === 1;
    if (single) formData.append("file", batch[0]);
    else batch.forEach(f => formData.append("files", f));

    try {
      const res = await fetch(single ? `${API_URL}/predict` : `${API_URL}/predict/batch`, { method: "POST", body: formData });
      if (!res.ok) throw new Error(await readError(res));
      const data = await res.json();

      const outcomes: { result: PredictionResult | null; error: string | null }[] = single
        ? [{ result: data as PredictionResult, error: null }]
        : (data as BatchPredictionResult).items.map(i => ({ result: i.result, error: i.error }));

      const runId = Date.now();
      setCards(batch.map((file, i) => ({
        id: `${runId}-${i}`,
        file,
        result: outcomes[i]?.result ?? null,
        error: outcomes[i]?.error ?? "No result returned",
      })));
      const ok = outcomes.flatMap(o => (o.result ? [o.result] : []));
      setRecentLatencies(prev => [...ok.map(r => r.processing_ms), ...prev].slice(0, 20));
      setStatus("success");
      // Celebrate only when every image came back and every read is confident.
      if (ok.length === outcomes.length && ok.every(r => !r.low_confidence)) setTimeout(() => celebrate(), 700);
      setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    } catch (err: unknown) {
      console.error(err);
      const msg = err instanceof Error ? err.message : "Failed to process images.";
      setErrorMsg(msg === "Failed to fetch" ? "Could not reach the API. Is the backend running?" : msg);
      setStatus("error");
    }
  };

  const avgLatency = recentLatencies.length ? recentLatencies.reduce((a, b) => a + b, 0) / recentLatencies.length : null;

  return (
    <div className="theme-dark grain min-h-screen font-sans overflow-x-hidden">
      <motion.div className="fixed top-0 inset-x-0 h-px z-[60] origin-left bg-signal" style={{ scaleX: progress }} />

      {/* ------------------------------------------------------------- NAV */}
      <nav className="theme-dark fixed top-0 inset-x-0 z-50 border-b border-line !bg-[#0f1b33]">
        <div className="max-w-6xl mx-auto h-14 px-6 flex items-center justify-between">
          <a href="#top" className="group flex items-center gap-2.5" aria-label="Unscramble, back to top">
            <LogoMark className="w-7 h-7" />
            <Wordmark className="text-[16px]" />
          </a>
          <div className="flex items-center gap-1 text-[13px] text-ink-2">
            <a href="#demo" className="px-3 py-1.5 rounded-md hover:text-ink hover:bg-white/[0.04] transition-colors">Demo</a>
            <a href="#how" className="hidden sm:block px-3 py-1.5 rounded-md hover:text-ink hover:bg-white/[0.04] transition-colors">How it works</a>
            <a href={DOCS_URL} target="_blank" rel="noreferrer" className="hidden md:block px-3 py-1.5 rounded-md hover:text-ink hover:bg-white/[0.04] transition-colors">API</a>
            <a href="https://github.com/gautamhardik/Unscramble" target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-md hover:text-ink hover:bg-white/[0.04] transition-colors flex items-center gap-1">
              GitHub <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
            <StatusChip health={health} avgLatency={avgLatency} />
          </div>
        </div>
      </nav>

      {/* ------------------------------------------------------------ HERO */}
      <header id="top" className="relative min-h-[100svh] flex flex-col justify-center overflow-hidden pt-24 pb-14">
        <div aria-hidden className="absolute inset-0 paper" />
        <HeroScene reducedMotion={reduceMotion} />

        <div className="relative z-10 max-w-6xl w-full mx-auto px-6 text-center">
          <motion.div
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE }}
            className="group mb-8 inline-block cursor-default"
          >
            <span className="sr-only">Unscramble</span>
            <Wordmark className="text-[30px] md:text-[40px]" />
          </motion.div>
          <motion.p
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}
            className="font-mono text-[11px] uppercase tracking-[0.22em] text-ink-3"
          >
            <span className="text-signal">[</span> ResNet-18 <span className="mx-2 text-ink-3/60">/</span> six position heads <span className="mx-2 text-ink-3/60">/</span> ~22 ms on CPU <span className="text-signal">]</span>
          </motion.p>

          <h1 className="mt-7 font-serif font-normal text-[3.4rem] leading-[0.95] md:text-[6.5rem] tracking-[-0.02em] text-ink">
            <motion.span className="block" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.05 }}>
              Reads the CAPTCHAs
            </motion.span>
            <motion.span className="block italic text-sun" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.15 }}>
              built to defeat OCR<span className="not-italic text-signal">.</span>
            </motion.span>
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.3 }}
            className="mt-7 text-[17px] leading-relaxed text-ink-2 max-w-[34rem] mx-auto"
          >
            Overlapping glyphs, speckle noise and ink blobs. Unscramble decodes all six characters in one forward pass, with a confidence score for every one.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.42 }}
            className="mt-9 flex flex-wrap items-center justify-center gap-3"
          >
            <Magnetic strength={0.15}>
              <a href="#demo" className="group inline-flex items-center gap-2 rounded-lg bg-signal px-5 py-2.5 text-[14px] font-medium text-white hover:brightness-110 transition">
                Try the live demo <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </a>
            </Magnetic>
            <a href="#how" className="inline-flex items-center gap-2 rounded-lg border border-line-2 px-5 py-2.5 text-[14px] font-medium text-ink hover:bg-white/[0.04] transition-colors">
              How it works
            </a>
          </motion.div>

          {/* Spec row */}
          <motion.dl
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 0.6 }}
            className="mt-16 mx-auto max-w-4xl grid grid-cols-2 md:grid-cols-4 gap-3"
          >
            {[
              { label: "Character accuracy", to: 99.94, d: 2, s: "%", c: "bg-sun" },
              { label: "Exact-match accuracy", to: 99.7, d: 2, s: "%", c: "bg-[#2bb39b]" },
              { label: "Character error rate", to: 0.06, d: 2, s: "%", c: "bg-signal" },
              { label: "Labelled images", to: 20000, d: 0, s: "", c: "bg-sky" },
            ].map(k => (
              <div key={k.label} className={`rounded-xl px-5 py-5 text-left text-[#14213d] ${k.c}`}>
                <dt className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#14213d]/70">{k.label}</dt>
                <dd className="mt-3 font-serif text-[2.4rem] leading-none tabular-nums">
                  <CountUp to={k.to} decimals={k.d} suffix={k.s} />
                </dd>
              </div>
            ))}
          </motion.dl>
          <p className="mt-3 text-[12px] text-ink-3 max-w-xl mx-auto">
            Measured on the 2,000-image validation split, which also chose the checkpoint, so these are optimistic estimates.
          </p>
        </div>
      </header>

      <main className="relative">
        {/* Demo and results sit on a cream paper band to break up the dark page */}
        <div className="theme-paper relative py-24 border-y border-[#14213d]/10">
          <div aria-hidden className="absolute inset-0 paper opacity-60" />
          <div className="relative max-w-6xl w-full mx-auto px-6 flex flex-col gap-14">
        {/* ------------------------------------------------------------ DEMO */}
        <section id="demo" className="scroll-mt-24">
          <SectionHead index="01" label="Live demo" title={<>Drop a CAPTCHA. <em className="text-ink-2">Watch it decode.</em></>}
            aside="Runs on the real model behind this page. Up to five images per run." />

          <div className="max-w-2xl mx-auto rounded-xl border border-line bg-panel shadow-[5px_5px_0_0_#14213d] border-[#14213d]/80">
            <input type="file" ref={fileInputRef} className="hidden" accept="image/*" multiple onChange={e => { if (e.target.files) handleFiles(Array.from(e.target.files)); e.target.value = ""; }} />

            <div className="flex items-center justify-between px-5 h-11 rounded-t-xl bg-[#14213d] text-[#f4eee3]">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f4eee3]/70 flex items-center gap-2">
                <span className="flex gap-1" aria-hidden><i className="w-2 h-2 rounded-full bg-signal" /><i className="w-2 h-2 rounded-full bg-sun" /><i className="w-2 h-2 rounded-full bg-[#2bb39b]" /></span>
                Input <span className="text-[#f4eee3] tabular-nums">{files.length}/{MAX_FILES}</span>
              </span>
              {files.length > 0 && (
                <div className="flex items-center gap-1 text-[12px]">
                  {files.length < MAX_FILES && status !== "running" && (
                    <button onClick={() => fileInputRef.current?.click()} className="px-2 py-1 rounded text-[#f4eee3]/70 hover:text-[#f4eee3] hover:bg-white/[0.08] transition-colors">Add</button>
                  )}
                  <button onClick={clearAll} disabled={status === "running"} className="px-2 py-1 rounded text-[#f4eee3]/70 hover:text-[#f4eee3] hover:bg-white/[0.08] transition-colors disabled:opacity-40">Clear</button>
                </div>
              )}
            </div>

            <div className="p-5">
              <AnimatePresence mode="popLayout" initial={false}>
                {files.length === 0 ? (
                  <motion.div key="drop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <div
                      role="button" tabIndex={0}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click(); }}
                      onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop} onClick={() => fileInputRef.current?.click()}
                      className={`crop rounded-lg border border-dashed px-6 py-12 text-center cursor-pointer transition-colors duration-200 ${isDragging ? "border-signal bg-signal/[0.06]" : "border-line-2 hover:border-signal/50 hover:bg-signal/[0.03]"}`}
                    >
                      <motion.div animate={isDragging ? { y: -4 } : { y: 0 }} className="mx-auto grid place-items-center w-11 h-11 rounded-lg bg-signal/10 text-signal">
                        <Upload className="w-[18px] h-[18px]" />
                      </motion.div>
                      <p className="mt-4 text-[15px] font-medium">{isDragging ? "Release to add" : "Drop CAPTCHA images here"}</p>
                      <p className="mt-1 text-[13px] text-ink-3">
                        or click to browse · paste with <Kbd>Ctrl</Kbd> <Kbd>V</Kbd>
                      </p>
                    </div>

                    <div className="mt-6 flex items-center justify-between">
                      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-3">Or try a sample</span>
                      <button onClick={() => loadSamples(SAMPLES)} className="text-[12px] text-ink-2 hover:text-ink transition-colors">Load all three →</button>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-3">
                      {SAMPLES.map((src, i) => (
                        <motion.button
                          key={src} onClick={() => loadSamples([src])}
                          whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }}
                          className="group text-left rounded-lg border border-line bg-panel-2 p-2 hover:border-signal/40 hover:shadow-[3px_3px_0_0_#14213d] transition"
                          aria-label={`Load sample CAPTCHA ${i + 1}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- static export, no image optimizer */}
                          <img src={src} alt="" className="w-full h-12 object-cover rounded" />
                          <span className="mt-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-ink-3 group-hover:text-ink-2">
                            Sample 0{i + 1} <ArrowRight className="w-3 h-3 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
                          </span>
                        </motion.button>
                      ))}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.ul layout className="divide-y divide-line rounded-lg border border-line">
                      <AnimatePresence initial={false}>
                        {files.map((file, idx) => (
                          <motion.li
                            layout key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
                            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.25, ease: EASE }}
                            className="group flex items-center gap-4 px-3 py-2.5"
                          >
                            <span className="font-mono text-[10px] text-ink-3 tabular-nums w-4">0{idx + 1}</span>
                            <div className="relative w-24 h-12 shrink-0 overflow-hidden rounded bg-white">
                              <BlobImage file={file} className="w-full h-full object-cover" />
                              {status === "running" && <div className="scan-line" style={{ animationDelay: `${idx * 0.12}s` }} />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[14px]">{file.name}</p>
                              <p className="font-mono text-[11px] text-ink-3">{(file.size / 1024).toFixed(1)} KB</p>
                            </div>
                            <button
                              onClick={e => { e.stopPropagation(); removeFile(idx); }} disabled={status === "running"} aria-label={`Remove ${file.name}`}
                              className="p-1.5 rounded text-ink-3 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-ink hover:bg-white/[0.06] transition-all"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </motion.li>
                        ))}
                      </AnimatePresence>
                    </motion.ul>

                    {notice && <p className="mt-3 text-[12px] text-caution">{notice}</p>}

                    {status === "error" ? (
                      <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0, x: [0, -4, 4, -2, 0] }} transition={{ x: { duration: 0.35 } }}
                        className="mt-4 flex items-start gap-3 rounded-lg border border-signal/30 bg-signal/[0.07] px-3.5 py-3 text-[13px] text-[#b7381c]"
                      >
                        <p className="flex-1 break-words">{errorMsg}</p>
                        <button onClick={handlePredict} className="shrink-0 flex items-center gap-1 text-[12px] font-medium hover:underline">
                          <RotateCcw className="w-3 h-3" /> Retry
                        </button>
                      </motion.div>
                    ) : (
                      <motion.button
                        onClick={handlePredict} disabled={status === "running"} whileTap={{ scale: 0.99 }}
                        className="relative mt-4 w-full overflow-hidden rounded-lg bg-signal py-3 text-[14px] font-medium text-white hover:brightness-110 transition disabled:cursor-wait"
                      >
                        {status === "running" && <span aria-hidden className="absolute inset-0 sweep" />}
                        <span className="relative flex items-center justify-center gap-2">
                          {status === "running" ? (
                            <>
                              <motion.span animate={{ rotate: 360 }} transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }} className="inline-block w-3.5 h-3.5 rounded-full border-2 border-white/30 border-t-white" />
                              Decoding {files.length > 1 ? `${files.length} images` : "image"}
                            </>
                          ) : (
                            <>{status === "success" ? "Decode again" : "Decode"} <ArrowRight className="w-4 h-4" /></>
                          )}
                        </span>
                      </motion.button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------- RESULTS */}
        <AnimatePresence>
          {cards.length > 0 && status !== "running" && (
            <motion.section id="results" className="scroll-mt-24" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <div className={`grid gap-5 ${cards.length === 1 ? "max-w-md mx-auto" : cards.length % 3 === 0 || cards.length === 5 ? "md:grid-cols-2 lg:grid-cols-3" : "md:grid-cols-2 max-w-4xl mx-auto"}`}>
                {cards.map((card, idx) => (
                  <motion.div
                    key={card.id}
                    initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.1, duration: 0.7, ease: EASE }}
                  >
                    <TiltCard className="rounded-xl">
                      <article className="overflow-hidden rounded-xl border border-[#14213d]/80 bg-panel shadow-[5px_5px_0_0_#14213d]">
                        <div className={`flex items-center justify-between px-4 h-10 text-[#14213d] ${["bg-sun", "bg-[#2bb39b]", "bg-sky", "bg-signal", "bg-sun"][idx % 5]}`}>
                          <span className="font-mono text-[10px] uppercase tracking-[0.18em] font-medium">Result 0{idx + 1}</span>
                          <span className="font-mono text-[11px] truncate max-w-[60%] opacity-75">{card.file.name}</span>
                        </div>
                        <div className="bg-panel-2 px-4 py-6 flex justify-center border-b border-line">
                          <div className="crop rounded bg-white p-1">
                            <BlobImage file={card.file} className="h-16 object-contain rounded-sm" />
                          </div>
                        </div>
                        {card.result ? (
                          <ResultBody res={card.result} delay={idx * 0.1} />
                        ) : (
                          <p className="px-4 py-5 text-[13px] text-[#b7381c]">{card.error}</p>
                        )}
                      </article>
                    </TiltCard>
                  </motion.div>
                ))}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
          </div>
        </div>

        <div className="relative py-24 max-w-6xl w-full mx-auto px-6">
        {/* ---------------------------------------------------- HOW IT WORKS */}
        <section id="how" className="scroll-mt-24">
          <SectionHead index="02" label="How it works" title={<>Six characters, <em className="text-ink-2">one forward pass.</em></>}
            aside="A ResNet-18 backbone (ImageNet-initialised, fine-tuned on 18K CAPTCHAs) pools its features into six columns, and one shared classifier reads each column." />

          <div className="theme-paper grid md:grid-cols-3 rounded-xl overflow-hidden">
            {[
              { n: "01", title: "See", text: "The image is converted to grayscale, resized to 200×100 and passed through a ResNet-18 whose first layer takes one channel.", visual: <SeeVisual /> },
              { n: "02", title: "Split", text: "Adaptive pooling collapses the feature map into six 512-dimensional vectors, one per character position, left to right.", visual: <SplitVisual /> },
              { n: "03", title: "Read", text: "One shared Linear(512→31) layer labels each position, and its softmax gives a confidence for every character.", visual: <ReadVisual /> },
            ].map((s, i) => (
              <motion.div
                key={s.n}
                initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }}
                transition={{ delay: i * 0.1, duration: 0.7, ease: EASE }}
                className={`p-6 ${i > 0 ? "border-t md:border-t-0 md:border-l border-line" : ""}`}
              >
                <div className={`h-24 rounded-lg border border-line grid place-items-center ${"bg-[#14213d]"}`}>{s.visual}</div>
                <p className={`mt-5 inline-block rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.18em] text-[#14213d] ${["bg-sun", "bg-[#2bb39b]", "bg-sky"][i]}`}>Step {s.n}</p>
                <h3 className="mt-1.5 text-[17px] font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{s.text}</p>
              </motion.div>
            ))}
          </div>

          {/* Request pipeline */}
          <div className="mt-10 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2">
            {["Upload", "Web app", "FastAPI", "Preprocess", "ResNet-18", "Decoder", "JSON"].map((label, i, arr) => (
              <React.Fragment key={label}>
                <motion.div
                  initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }}
                  className="rounded-md bg-[#f3ede2] px-3 py-2 text-center"
                >
                  <span className="font-mono text-[10px] text-[#7a8197] mr-1.5">{String(i + 1).padStart(2, "0")}</span>
                  <span className="text-[13px] text-[#14213d]">{label}</span>
                </motion.div>
                {i < arr.length - 1 && (
                  <div aria-hidden className="relative hidden lg:block flex-1 h-px bg-line-2 overflow-hidden min-w-4">
                    <span className="tick-flow" style={{ animationDelay: `${i * 0.3}s` }} />
                  </div>
                )}
              </React.Fragment>
            ))}
          </div>
          <p className="mt-4 text-center font-mono text-[11px] text-ink-3">
            {avgLatency === null ? "Server-side latency is shown with each result" : `Average server-side latency of your recent requests: ${avgLatency.toFixed(0)} ms per image`}
          </p>

          {/* Stack */}
          <dl className="mt-16 grid sm:grid-cols-2 lg:grid-cols-3 border-t border-line">
            {[
              ["Model", "PyTorch · torchvision ResNet-18"],
              ["Serving", "FastAPI · Uvicorn · OpenCV · Pillow"],
              ["Web", "Next.js · TypeScript · three.js · Framer Motion"],
              ["Safeguards", "Rate limits · body and pixel caps"],
              ["Deploy", "Docker · Hugging Face Spaces"],
              ["Interface", "REST + Swagger UI"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line py-3.5 sm:pr-6">
                <dt className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-3">{k}</dt>
                <dd className="text-[13px] text-ink-2 text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        </div>
      </main>

      <footer className="bg-sun text-[#14213d]">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col md:flex-row items-center justify-between gap-4 text-[12px] text-[#14213d]/80">
          <div className="flex items-center gap-2.5">
            <LogoMark className="w-5 h-5" />
            <span>Unscramble · {new Date().getFullYear()}</span>
          </div>
          <p>For CAPTCHAs you own or are authorised to test.</p>
        </div>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ parts */

/** The mark: four colour tiles, one still out of place. */
function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect x="2" y="2" width="13" height="13" rx="3" fill="#f2b541" transform="rotate(-14 8.5 8.5)" />
      <rect x="17" y="2" width="13" height="13" rx="3" fill="#2bb39b" />
      <rect x="2" y="17" width="13" height="13" rx="3" fill="#7ea2ff" />
      <rect x="17" y="17" width="13" height="13" rx="3" fill="#ff5a36" />
    </svg>
  );
}

const TILE_COLOURS = ["bg-sun", "bg-[#2bb39b]", "bg-sky", "bg-signal", "bg-[#f4eee3]"];
const TILE_TILT = [-12, 8, -6, 4, -2, 0, 0, 0, 0, 0];

/** The wordmark: one tile per letter, tumbled on the left and lined up on the
 *  right. Inside a `group` link the tiles straighten on hover, so the name
 *  unscrambles itself. */
function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden className={`inline-flex gap-[0.08em] font-tile font-bold leading-none ${className}`}>
      {"unscramble".split("").map((ch, i) => (
        <span
          key={i}
          style={{ ["--tilt" as string]: `${TILE_TILT[i]}deg` }}
          className={`inline-grid place-items-center w-[1.05em] h-[1.25em] rounded-[0.18em] text-[#14213d] rotate-(--tilt) transition-transform duration-300 group-hover:rotate-0 ${TILE_COLOURS[i % 5]}`}
        >
          {ch}
        </span>
      ))}
    </span>
  );
}

function StatusChip({ health, avgLatency }: { health: ApiHealth; avgLatency: number | null }) {
  const up = health.state === "up";
  const title = up
    ? `Model v${health.model_version} on ${health.device.toUpperCase()}${avgLatency === null ? "" : ` · avg ${avgLatency.toFixed(0)} ms`}`
    : health.state === "down" ? "The API is not reachable" : "Checking the API";
  return (
    <span title={title} className="ml-2 hidden sm:inline-flex items-center gap-2 rounded-full border border-line px-2.5 py-1 font-mono text-[11px] text-ink-2">
      <span className="relative flex w-1.5 h-1.5">
        {up && <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />}
        <span className={`relative inline-flex w-1.5 h-1.5 rounded-full ${up ? "bg-emerald-400" : health.state === "down" ? "bg-red-400" : "bg-ink-3"}`} />
      </span>
      {up ? `API · ${health.device.toUpperCase()}` : health.state === "down" ? "API offline" : "API"}
    </span>
  );
}

function SectionHead({ index, label, title, aside }: { index: string; label: string; title: React.ReactNode; aside: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.7, ease: EASE }}
      className="mb-10 grid md:grid-cols-[1fr_auto] items-end gap-4 border-b border-line pb-6"
    >
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-3"><span className="text-signal">{index}</span> — {label}</p>
        <h2 className="mt-3 font-serif text-[2.6rem] md:text-[3.4rem] leading-[1] tracking-[-0.01em]">{title}</h2>
      </div>
      <p className="max-w-sm text-[14px] leading-relaxed text-ink-2 md:text-right">{aside}</p>
    </motion.div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-block min-w-5 rounded border border-line-2 bg-panel-2 px-1 py-px font-mono text-[10px] text-ink-2 align-[1px]">{children}</kbd>;
}

// Shows a local File. The object URL is created and revoked with the element, so
// nothing leaks and React Strict Mode's double effects stay safe.
function BlobImage({ file, className }: { file: File; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element -- blob: preview; static export has no image optimizer
  return <img ref={ref} alt={file.name} className={className} />;
}

function ResultBody({ res, delay }: { res: PredictionResult; delay: number }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(res.prediction);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // clipboard unavailable (e.g. insecure context); ignore
    }
  };

  return (
    <div>
      <div className="px-4 pt-5 pb-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-3">Prediction</p>
          <ScrambleText text={res.prediction} className="block mt-1.5 font-mono text-[2rem] leading-none font-medium tracking-[0.14em]" />
        </div>
        <div className="text-right shrink-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-3">Confidence</p>
          <p className={`mt-1 font-serif text-[1.9rem] leading-none tabular-nums ${res.low_confidence ? "text-caution" : "text-ink"}`}>
            {res.confidence.toFixed(1)}<span className="text-[1.1rem] text-ink-3">%</span>
          </p>
        </div>
      </div>

      <div className="mx-4 h-1 rounded-full bg-line overflow-hidden">
        <motion.div
          className={`h-full ${res.low_confidence ? "bg-caution" : "bg-teal"}`}
          initial={{ width: 0 }} animate={{ width: `${res.confidence}%` }} transition={{ delay: delay + 0.3, duration: 1, ease: EASE }}
        />
      </div>

      {(res.low_confidence || res.warnings.length > 0) && (
        <div className="mx-4 mt-4 border-l-2 border-caution pl-3 text-[12px] leading-relaxed text-caution/90 space-y-1">
          {res.low_confidence && <p>Low confidence: this may not be a supported CAPTCHA, so treat the prediction as unreliable.</p>}
          {res.warnings.map((w, i) => <p key={i}>{w}</p>)}
        </div>
      )}

      {/* Per-character table */}
      <div className="mt-4 grid grid-cols-6 border-y border-line">
        {res.prediction.split("").map((char, i) => {
          const conf = res.char_confs[i];
          // Label smoothing (0.1) trains toward ~90% per character, so ~90% is a confident read.
          const weak = conf <= 80;
          return (
            <div key={i} className={`flex flex-col items-center gap-2 py-3 ${i > 0 ? "border-l border-line" : ""}`}>
              <span className="font-mono text-[15px]">{char}</span>
              <div className="relative h-10 w-1 rounded-full bg-line overflow-hidden">
                <motion.div
                  initial={{ height: 0 }} animate={{ height: `${conf}%` }}
                  transition={{ delay: delay + 0.45 + i * 0.06, duration: 0.7, ease: EASE }}
                  className={`absolute bottom-0 w-full rounded-full ${weak ? "bg-caution" : "bg-teal"}`}
                />
              </div>
              <span className={`font-mono text-[10px] tabular-nums ${weak ? "text-caution" : "text-ink-3"}`}>{Math.round(conf)}</span>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between px-4 h-11 text-[12px]">
        <span className="font-mono text-ink-3 tabular-nums">{res.processing_ms.toFixed(1)} ms</span>
        <motion.button whileTap={{ scale: 0.95 }} onClick={copy} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-ink-2 hover:text-ink hover:bg-line transition-colors">
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span key="ok" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className="inline-flex items-center gap-1.5 text-teal"><Check className="w-3.5 h-3.5" /> Copied</motion.span>
            ) : (
              <motion.span key="copy" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className="inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" /> Copy</motion.span>
            )}
          </AnimatePresence>
        </motion.button>
      </div>
    </div>
  );
}

/* Small diagrams for the three steps */

function SeeVisual() {
  return (
    <svg viewBox="0 0 160 64" className="w-40 h-16" aria-hidden>
      <rect x="10" y="10" width="62" height="44" rx="3" fill="none" stroke="rgba(244,238,227,0.28)" />
      <text x="41" y="37" textAnchor="middle" fontFamily="var(--font-geist-mono)" fontSize="13" fill="#f2b541" transform="rotate(-6 41 37)">7DUP98</text>
      <path d="M80 32h18" stroke="#7f8aa3" strokeDasharray="2 3" />
      {[0, 1, 2].map(i => <rect key={i} x={104 + i * 7} y={14 + i * 4} width="36" height={36 - i * 8} rx="2" fill="#192a4c" stroke="rgba(244,238,227,0.28)" />)}
    </svg>
  );
}

function SplitVisual() {
  return (
    <svg viewBox="0 0 160 64" className="w-40 h-16" aria-hidden>
      <rect x="14" y="12" width="132" height="40" rx="3" fill="none" stroke="rgba(244,238,227,0.28)" />
      {Array.from({ length: 6 }, (_, i) => (
        <rect key={i} x={20 + i * 21.3} y="18" width="15" height="28" rx="2" fill={["#ff5a36", "#f2b541", "#2bb39b", "#7ea2ff", "#f2b541", "#ff5a36"][i]} opacity={i === 2 ? 1 : 0.55} />
      ))}
    </svg>
  );
}

function ReadVisual() {
  const chars = "7DUP98";
  return (
    <svg viewBox="0 0 160 64" className="w-40 h-16" aria-hidden>
      {chars.split("").map((c, i) => (
        <g key={i}>
          <rect x={14 + i * 22} y="12" width="18" height="24" rx="2" fill="#192a4c" stroke="rgba(244,238,227,0.28)" />
          <text x={23 + i * 22} y="29" textAnchor="middle" fontFamily="var(--font-geist-mono)" fontSize="12" fill="#f4eee3">{c}</text>
          <rect x={14 + i * 22} y="44" width="18" height="3" rx="1.5" fill="#22355e" />
          <rect x={14 + i * 22} y="44" width={[15, 16, 13, 16, 17, 16][i]} height="3" rx="1.5" fill={i === 2 ? "#f2b541" : "#2bb39b"} />
        </g>
      ))}
    </svg>
  );
}
