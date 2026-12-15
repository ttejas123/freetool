"use client";

import { useEffect, useState } from "react";
import { Check, Download, Gift, HardDrive, ImageIcon, Lock, UserX, Zap, type LucideIcon } from "lucide-react";
import { PixelatedIcon, Reveal, SectionTitle } from "./StudioSections";

/*
 * "Why we built FreeTool." — instead of a list of claims, a small browser window shows the
 * same job (shrinking a photo) on a typical site and on FreeTool. It flips between the two by
 * itself until the visitor picks one; with reduced motion it stays put.
 */

const POINTS: { icon: LucideIcon; text: string; ink: string }[] = [
  { icon: UserX, text: "No sign up. Just open and use.", ink: "text-ft-orange" },
  { icon: HardDrive, text: "Your files stay on your device.", ink: "text-ft-violet" },
  { icon: Gift, text: "Free, every tool, every time.", ink: "text-ft-lime" },
  { icon: Zap, text: "Works instantly in your browser.", ink: "text-white" },
];

type View = "them" | "us";

/** How long each side shows before it flips by itself. */
const FLIP_MS = 3800;

/** The typical site: a sign-up wall over a slow upload and a paywalled download. */
const TheirSite = () => (
  <div className="relative h-full p-5 md:p-6">
    {/* the page underneath */}
    <div className="space-y-3 opacity-60">
      <div className="h-3 w-40 rounded-full bg-gray-200 dark:bg-white/10" />
      <div className="rounded-xl border border-gray-200 dark:border-white/10 p-4">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-white/10 grid place-items-center text-gray-400">
            <ImageIcon className="w-4 h-4" />
          </span>
          <div className="flex-1">
            <p className="text-xs text-gray-500">Uploading photo.jpg to our server…</p>
            <div className="mt-2 h-1.5 rounded-full bg-gray-100 dark:bg-white/10 overflow-hidden">
              <div className="why-upload h-full w-1/3 rounded-full bg-gray-400" />
            </div>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between rounded-xl bg-gray-100 dark:bg-white/5 px-4 py-3">
        <span className="inline-flex items-center gap-2 text-xs text-gray-500">
          <Lock className="w-3.5 h-3.5" /> Upgrade to Pro to download
        </span>
        <span className="text-[11px] text-gray-400">2 free uses left</span>
      </div>
    </div>

    {/* the wall on top */}
    <div className="absolute inset-0 bg-white/50 dark:bg-black/40 backdrop-blur-[2px] grid place-items-center p-6">
      <div className="anim-fade-scale w-full max-w-[260px] rounded-2xl bg-white dark:bg-[#141414] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:ring-white/10 p-5">
        <p className="text-sm font-medium text-gray-900 dark:text-white">Create an account to continue</p>
        <div className="mt-3 space-y-2">
          <div className="h-8 rounded-lg bg-gray-100 dark:bg-white/10" />
          <div className="h-8 rounded-lg bg-gray-100 dark:bg-white/10" />
        </div>
        <div className="mt-3 h-8 rounded-lg bg-gray-300 dark:bg-white/20" />
      </div>
    </div>
  </div>
);

/** FreeTool: the same job, done on the spot. */
const OurSite = () => (
  <div className="h-full p-5 md:p-6 flex flex-col">
    <p className="text-sm font-medium text-gray-900 dark:text-white">Image compressor</p>
    <div className="anim-fade-up mt-4 flex-1 rounded-xl bg-ft-lime/40 dark:bg-ft-lime/10 p-5 md:p-6 flex flex-col justify-center gap-5">
      <div className="flex items-center gap-4">
        <span className="w-14 h-14 shrink-0 rounded-[14px] bg-[#232323] grid place-items-center text-ft-lime">
          <PixelatedIcon icon={ImageIcon} className="w-7 h-7" />
        </span>
        <div className="min-w-0">
          <p className="text-lg md:text-xl font-medium tracking-[-0.02em] text-gray-900 dark:text-white truncate">photo.jpg</p>
          <p className="text-sm text-gray-600 dark:text-gray-400">Done in 0.2s</p>
        </div>
      </div>

      {/* before / after size */}
      <div className="space-y-2.5 text-xs tabular-nums">
        <div className="flex items-center gap-3">
          <span className="w-12 shrink-0 text-gray-500">Before</span>
          <span className="h-2.5 flex-1 rounded-full bg-gray-900/15 dark:bg-white/15" />
          <span className="w-12 shrink-0 text-right text-gray-500">2.4 MB</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="w-12 shrink-0 font-medium text-gray-900 dark:text-white">After</span>
          <span className="flex-1">
            <span className="why-shrink block h-2.5 w-[27%] rounded-full bg-ft-ink dark:bg-white" />
          </span>
          <span className="w-12 shrink-0 text-right font-medium text-gray-900 dark:text-white">640 KB</span>
        </div>
      </div>

      <p className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
        <span className="w-5 h-5 shrink-0 rounded-full bg-ft-ink dark:bg-white text-white dark:text-ft-ink grid place-items-center">
          <Check className="w-3 h-3" strokeWidth={3} />
        </span>
        Your photo never left this device.
      </p>
    </div>
    <span className="mt-4 self-start inline-flex items-center gap-2 rounded-full bg-ft-purple text-white px-5 py-2 text-sm font-medium">
      <Download className="w-4 h-4" /> Download
    </span>
  </div>
);

export const WhyFreeTool = () => {
  const [view, setView] = useState<View>("them");
  const [picked, setPicked] = useState(false);

  // flip by itself until the visitor picks a side
  useEffect(() => {
    if (picked || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setView((v) => (v === "them" ? "us" : "them")), FLIP_MS);
    return () => window.clearInterval(t);
  }, [picked]);

  const pick = (v: View) => {
    setPicked(true);
    setView(v);
  };

  return (
    <section className="mx-auto max-w-[1920px] px-3 md:px-4 mb-32">
      <div className="px-1 md:px-2 grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-10 lg:gap-16 items-center">
        <Reveal>
          <SectionTitle className="mb-5">
            Why we built
            <br />
            FreeTool.
          </SectionTitle>
          <p className="max-w-md text-base md:text-lg leading-relaxed text-gray-600 dark:text-gray-400">
            Most tool sites make you sign up, upload your files and pay before you get anything done. We wanted tools that just work.
          </p>

          <ul className="mt-8 space-y-3">
            {POINTS.map((p) => (
              <li key={p.text} className="flex items-center gap-4 text-base md:text-lg font-medium tracking-[-0.02em] text-gray-900 dark:text-white">
                <span className={`w-10 h-10 shrink-0 rounded-[10px] bg-[#232323] grid place-items-center ${p.ink}`} aria-hidden="true">
                  <PixelatedIcon icon={p.icon} className="w-5 h-5" />
                </span>
                {p.text}
              </li>
            ))}
          </ul>
        </Reveal>

        <Reveal>
          {/* browser window, with an on/off switch in its top bar */}
          <div className="rounded-[18px] bg-ft-mist dark:bg-white/5 p-2 md:p-3">
            <div className="flex items-center gap-3 px-2 pb-2 md:pb-3">
              <span className="flex gap-1.5" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-gray-300 dark:bg-white/20" />
                <span className="w-2.5 h-2.5 rounded-full bg-gray-300 dark:bg-white/20" />
                <span className="w-2.5 h-2.5 rounded-full bg-gray-300 dark:bg-white/20" />
              </span>

              <div className="ml-auto flex items-center gap-3 text-sm font-medium">
                <button
                  type="button"
                  onClick={() => pick("them")}
                  className={`transition-colors ${view === "them" ? "text-gray-900 dark:text-white" : "text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"}`}
                >
                  Other sites
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={view === "us"}
                  aria-label="Show FreeTool"
                  onClick={() => pick(view === "us" ? "them" : "us")}
                  className={`relative w-12 h-7 shrink-0 rounded-full transition-colors duration-300 ${
                    view === "us" ? "bg-ft-purple" : "bg-ft-ink dark:bg-white/30"
                  }`}
                >
                  {/* soft pulse until the visitor taps it */}
                  {!picked && <span className="try-cta-ring absolute inset-0 rounded-full border-2 border-ft-purple" aria-hidden="true" />}
                  <span
                    className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      view === "us" ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => pick("us")}
                  className={`transition-colors ${view === "us" ? "text-ft-purple" : "text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"}`}
                >
                  FreeTool
                </button>
              </div>
            </div>
            <div aria-live="polite" className="h-[300px] md:h-[340px] rounded-[12px] bg-white dark:bg-[#0b0b0b] overflow-hidden">
              {view === "them" ? <TheirSite key="them" /> : <OurSite key="us" />}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
