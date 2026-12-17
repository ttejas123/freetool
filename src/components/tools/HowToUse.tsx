"use client";

import React from "react";
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  Link2,
  MousePointer2,
  Upload,
} from "lucide-react";
import type { HowToStep, StepScene } from "@/data/howToUse";

/*
 * "How to use." on every tool page: three steps, each with a small mock-UI scene drawn
 * in the same style as the Services illustrations (white card on a pastel panel, slight
 * tilt that straightens on hover, small "working" animation on hover). Scenes are
 * complete at rest, so they read fine on touch screens too.
 */

const PANELS = ["bg-ft-lavender", "bg-ft-lime", "bg-ft-sky"];
const TILTS = ["-rotate-2", "rotate-2", "-rotate-1"];
const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;

const Dots = () => (
  <span className="flex gap-1" aria-hidden="true">
    <span className="w-1.5 h-1.5 rounded-full bg-gray-200" />
    <span className="w-1.5 h-1.5 rounded-full bg-gray-200" />
    <span className="w-1.5 h-1.5 rounded-full bg-gray-200" />
  </span>
);

/** The little white window every scene sits in. */
const Window = ({
  tilt,
  children,
}: {
  tilt: string;
  children: React.ReactNode;
}) => (
  <div
    className={`w-[78%] max-w-[240px] bg-white rounded-xl shadow-[0_18px_40px_-14px_rgba(20,20,20,0.35)] overflow-hidden transition-transform duration-500 ease-out group-hover:rotate-0 ${tilt}`}
  >
    <div className="px-3 py-2 border-b border-gray-100">
      <Dots />
    </div>
    <div className="p-3.5 text-ft-ink">{children}</div>
  </div>
);

const Mono = ({ children }: { children: React.ReactNode }) => (
  <span className="font-mono text-[11px] truncate">{children}</span>
);

const FileChip = ({
  name,
  className = "",
  style,
}: {
  name: string;
  className?: string;
  style?: React.CSSProperties;
}) => (
  <span
    className={`inline-flex max-w-full items-center gap-1.5 rounded-lg bg-white ring-1 ring-gray-200 px-2 py-1.5 text-[11px] font-medium ${className}`}
    style={style}
  >
    <FileText className="w-3.5 h-3.5 shrink-0 text-ft-purple" />
    <span className="truncate">{name}</span>
  </span>
);

const Scene = ({ step, tilt }: { step: HowToStep; tilt: string }) => {
  const label = step.label ?? "";
  const scenes: Record<StepScene, React.ReactNode> = {
    type: (
      <Window tilt={tilt}>
        <div className="space-y-1.5" aria-hidden="true">
          <span className="block h-1.5 w-1/3 rounded-full bg-gray-200" />
        </div>
        <div className="mt-2.5 flex items-center rounded-lg ring-1 ring-ft-purple/40 bg-white px-2.5 py-2 text-[12px] font-medium">
          <span className="svc-type truncate" style={d(150)}>
            {label}
          </span>
          <span
            className="svc-caret ml-0.5 h-3.5 w-px bg-ft-purple"
            style={d(700)}
          />
        </div>
      </Window>
    ),
    paste: (
      <Window tilt={tilt}>
        <div className="flex items-center gap-2 rounded-lg bg-gray-50 ring-1 ring-gray-200 px-2.5 py-2 min-w-0">
          <span className="svc-pop min-w-0 flex-1 truncate" style={d(300)}>
            <Mono>{label}</Mono>
          </span>
        </div>
        <span
          className="svc-pop mt-2.5 inline-flex items-center gap-1 rounded-full bg-ft-ink text-white px-2.5 py-1 text-[10px] font-medium"
          style={d(100)}
        >
          <ClipboardPaste className="w-3 h-3" /> Paste
        </span>
      </Window>
    ),
    upload: (
      <Window tilt={tilt}>
        <div className="rounded-lg border border-dashed border-gray-300 px-3 py-4 flex flex-col items-center gap-2">
          <span className="w-8 h-8 rounded-full bg-ft-mist grid place-items-center">
            <Upload className="w-4 h-4 text-ft-purple" />
          </span>
          <FileChip name={label} className="svc-pop" style={d(250)} />
        </div>
      </Window>
    ),
    pick: (
      <Window tilt={tilt}>
        <div className="grid grid-cols-2 gap-1.5">
          {(step.options ?? []).slice(0, 4).map((o, i) => (
            <span
              key={o}
              className={`svc-pop truncate rounded-lg px-2 py-1.5 text-center text-[11px] font-medium ${
                i === 0
                  ? "bg-ft-purple text-white"
                  : "bg-gray-100 text-gray-600"
              }`}
              style={d(100 + i * 90)}
            >
              {o}
            </span>
          ))}
        </div>
      </Window>
    ),
    run: (
      <Window tilt={tilt}>
        <span
          className="block h-7 rounded-lg bg-gray-50 ring-1 ring-gray-200"
          aria-hidden="true"
        />
        <div className="relative mt-2.5">
          <span
            className="svc-bump block rounded-lg bg-ft-purple text-white text-center text-[12px] font-medium py-2"
            style={d(350)}
          >
            {label || "Go"}
          </span>
          <MousePointer2
            className="absolute -bottom-3 right-5 w-5 h-5 fill-ft-ink text-white transition-transform duration-500 group-hover:-translate-y-1.5 group-hover:-translate-x-2"
            aria-hidden="true"
          />
        </div>
      </Window>
    ),
    result: (
      <Window tilt={tilt}>
        <div className="flex flex-col items-center gap-2 py-1.5">
          <span
            className="svc-pop w-9 h-9 rounded-full bg-ft-ink text-white grid place-items-center"
            style={d(100)}
          >
            <Check className="w-4 h-4" strokeWidth={3} />
          </span>
          <span
            className="svc-pop max-w-full truncate text-[13px] font-semibold tracking-[-0.01em]"
            style={d(250)}
          >
            {label}
          </span>
        </div>
      </Window>
    ),
    copy: (
      <Window tilt={tilt}>
        <div className="flex items-center gap-2 rounded-lg bg-gray-50 ring-1 ring-gray-200 px-2.5 py-2 min-w-0">
          <span className="min-w-0 flex-1 truncate">
            <Mono>{label}</Mono>
          </span>
          <Copy
            className="w-3.5 h-3.5 shrink-0 text-gray-400"
            aria-hidden="true"
          />
        </div>
        <span
          className="svc-pop mt-2.5 inline-flex items-center gap-1 rounded-full bg-ft-purple text-white px-2.5 py-1 text-[10px] font-medium"
          style={d(300)}
        >
          <Check className="w-3 h-3" strokeWidth={3} /> Copied
        </span>
      </Window>
    ),
    download: (
      <Window tilt={tilt}>
        <FileChip name={label} className="w-full" />
        <span
          className="svc-bump mt-2.5 flex items-center justify-center gap-1.5 rounded-lg bg-ft-ink text-white py-2 text-[11px] font-medium"
          style={d(250)}
        >
          <Download className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-y-0.5" />{" "}
          Download
        </span>
      </Window>
    ),
    share: (
      <Window tilt={tilt}>
        <div className="flex items-center gap-2 rounded-lg bg-gray-50 ring-1 ring-gray-200 px-2.5 py-2 min-w-0">
          <Link2
            className="w-3.5 h-3.5 shrink-0 text-ft-purple"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate">
            <Mono>{label}</Mono>
          </span>
        </div>
        <span
          className="svc-pop mt-2.5 inline-flex items-center gap-1 rounded-full bg-ft-purple text-white px-2.5 py-1 text-[10px] font-medium"
          style={d(300)}
        >
          <Copy className="w-3 h-3" /> Copy link
        </span>
      </Window>
    ),
  };
  return <>{scenes[step.scene]}</>;
};

export const HowToUse = ({ steps }: { steps: HowToStep[] }) => (
  <section className="mt-20 md:mt-28 px-1 md:px-2">
    <h2 className="mb-6 text-3xl md:text-4xl font-medium tracking-[-0.04em] leading-[0.95] text-gray-900 dark:text-white">
      How to use.
    </h2>
    <ol className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {steps.map((step, i) => (
        <li key={step.title}>
          {/* like the steps on good QR sites: each card takes you back up to the tool */}
          <a
            href="#tool"
            className="group block h-full rounded-[18px] border border-gray-200 dark:border-white/10 p-2.5 md:p-3 transition-colors hover:border-gray-900 dark:hover:border-white"
          >
            <div
              className={`aspect-[4/3] rounded-[12px] ${PANELS[i % PANELS.length]} grid place-items-center overflow-hidden`}
              aria-hidden="true"
            >
              <Scene step={step} tilt={TILTS[i % TILTS.length]} />
            </div>
            <div className="px-2 pt-4 pb-2">
              <p className="text-xs font-medium text-gray-400">Step {i + 1}</p>
              <h3 className="mt-1 text-lg md:text-xl font-medium tracking-[-0.02em] text-gray-900 dark:text-white">
                {step.title}
              </h3>
            </div>
          </a>
        </li>
      ))}
    </ol>
  </section>
);
