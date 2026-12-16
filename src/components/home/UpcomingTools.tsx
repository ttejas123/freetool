"use client";

import { useState } from "react";
import {
  Bell,
  CheckCircle2,
  Flag,
  GraduationCap,
  Loader2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { PixelatedIcon, Reveal, SectionTitle } from "./StudioSections";

/*
 * "Coming soon." — what's being built next, as a small project timeline: stage columns
 * (Planning → Making → Testing → Ready) over one lane per tool; the tool icon rides its track towards a finish flag
 * and a "Notify me" action that opens an email field under the lane.
 * Sign-ups go to Supabase's tool_notifications table.
 */

type Upcoming = {
  id: string;
  name: string;
  description: string;
  progress: number;
  icon: LucideIcon;
};

const UPCOMING: Upcoming[] = [
  {
    id: "crypto-portfolio",
    name: "Wealth Tracker",
    description:
      "See all your money and crypto in one place. We don’t collect your data.",
    progress: 40,
    icon: Wallet,
  },
  {
    id: "student-planner",
    name: "Academic OS",
    description: "Keep your classes, notes and due dates in one place.",
    progress: 10,
    icon: GraduationCap,
  },
];

const ICON_INKS = [
  "text-ft-orange",
  "text-ft-violet",
  "text-ft-lime",
  "text-white",
];

/** Roadmap columns: each covers a third of the track; the flag at the end is launch. */
const STAGES = ["Planning", "Making", "Testing"];
const stageOf = (progress: number) =>
  STAGES[
    Math.min(Math.floor(progress / (100 / STAGES.length)), STAGES.length - 1)
  ];

const isEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const NotifyForm = ({
  toolId,
  onDone,
}: {
  toolId: string;
  onDone: () => void;
}) => {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmail(email)) {
      setError("Please enter a correct email.");
      setStatus("error");
      return;
    }
    setStatus("sending");
    try {
      const { supabase } = await import("@/lib/supabase");
      const { error: dbError } = await supabase
        .from("tool_notifications")
        .insert([{ tool_id: toolId, email: email.trim() }]);
      // 23505 = already signed up for this tool: treat as success
      if (dbError && dbError.code !== "23505") throw dbError;
      onDone();
    } catch (err) {
      console.error("Notification sign-up failed:", err);
      setError("Something went wrong. Please try again.");
      setStatus("error");
    }
  };

  return (
    <form onSubmit={submit} noValidate className="anim-fade-up">
      <div className="flex items-center gap-2 p-1 rounded-full bg-ft-mist dark:bg-white/5 max-w-md">
        <label htmlFor={`notify-${toolId}`} className="sr-only">
          Email address
        </label>
        <input
          id={`notify-${toolId}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@email.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (status === "error") setStatus("idle");
          }}
          autoFocus
          aria-invalid={status === "error"}
          aria-describedby={
            status === "error" ? `notify-error-${toolId}` : undefined
          }
          className="flex-1 min-w-0 bg-transparent px-4 text-sm text-gray-900 dark:text-white placeholder:text-ft-purple/70 outline-none"
        />
        <button
          type="submit"
          disabled={status === "sending"}
          className="shrink-0 rounded-full bg-ft-purple text-white px-5 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60"
        >
          {status === "sending" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            "Notify me"
          )}
        </button>
      </div>
      {status === "error" && (
        <p
          id={`notify-error-${toolId}`}
          className="mt-2 pl-4 text-xs text-rose-600"
        >
          {error}
        </p>
      )}
    </form>
  );
};

/** One tool's lane: who it is, how far along the track it is, and the notify action. */
const Lane = ({ tool, index }: { tool: Upcoming; index: number }) => {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);

  return (
    <div className="group border-t border-gray-200 dark:border-white/10 py-6 md:py-8">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,4fr)_minmax(0,7fr)_auto] items-center gap-5 md:gap-10">
        {/* who */}
        <div className="min-w-0">
          <h3 className="text-xl md:text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white">
            {tool.name}
          </h3>
          <p className="mt-1 text-sm leading-snug text-gray-500 dark:text-gray-400">
            {tool.description}
          </p>
        </div>

        {/* how far along: the tool's icon rides the track towards the finish flag */}
        <div
          role="img"
          aria-label={`${tool.name}: ${stageOf(tool.progress)}, ${tool.progress}% done`}
        >
          <div className="relative h-14 mr-5">
            {/* track */}
            <span className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-2 rounded-full bg-gray-100 dark:bg-white/10" />
            <span
              className="roadmap-fill absolute left-0 top-1/2 -translate-y-1/2 h-2 rounded-full bg-ft-ink dark:bg-white"
              style={{ width: `${tool.progress}%` }}
            />

            {/* stage dots: filled once passed */}
            {STAGES.map((stage, i) => {
              const at = (i / STAGES.length) * 100;
              const passed = tool.progress >= at;
              return (
                <span
                  key={stage}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 ${
                    passed
                      ? "bg-ft-ink border-ft-ink dark:bg-white dark:border-white"
                      : "bg-white border-gray-300 dark:bg-[#050505] dark:border-white/25"
                  }`}
                  style={{ left: `${Math.max(at, 0.9)}%` }}
                  aria-hidden="true"
                />
              );
            })}

            {/* finish flag */}
            <span
              className="absolute left-full top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-[10px] border-2 border-dashed border-gray-300 dark:border-white/25 bg-white dark:bg-[#050505] grid place-items-center text-gray-400 transition-colors duration-300 group-hover:border-ft-purple group-hover:text-ft-purple"
              aria-hidden="true"
            >
              <Flag className="w-4 h-4" />
            </span>

            {/* rider: the tool itself, with how far it has come */}
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center"
              style={{ left: `${Math.max(tool.progress, 3)}%` }}
              aria-hidden="true"
            >
              <span
                className={`roadmap-rider w-11 h-11 rounded-[12px] bg-[#232323] grid place-items-center ring-4 ring-white dark:ring-[#050505] ${
                  ICON_INKS[index % ICON_INKS.length]
                }`}
              >
                <PixelatedIcon icon={tool.icon} className="w-6 h-6" />
              </span>
            </span>
          </div>
        </div>

        {/* notify */}
        <div className="md:justify-self-end">
          {done ? (
            <span className="inline-flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-white anim-fade-scale">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Done!
              We&rsquo;ll email you
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-colors ${
                open
                  ? "bg-gray-100 dark:bg-white/10 text-gray-900 dark:text-white"
                  : "bg-ft-purple text-white hover:opacity-90"
              }`}
            >
              <Bell className="w-4 h-4" />
              {open ? "Cancel" : "Notify me"}
            </button>
          )}
        </div>
      </div>

      {open && !done && (
        <div className="mt-5">
          <NotifyForm
            toolId={tool.id}
            onDone={() => {
              setDone(true);
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
};

export const UpcomingTools = () => (
  <section
    id="upcoming"
    className="mx-auto max-w-[1920px] px-3 md:px-4 mb-32 scroll-mt-24"
  >
    <Reveal className="mb-10 px-1 md:px-2 flex flex-col md:flex-row md:items-end justify-between gap-4">
      <SectionTitle>
        Coming
        <br />
        soon.
      </SectionTitle>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        New tools we&rsquo;re making. We&rsquo;ll email you when they&rsquo;re
        ready.
      </p>
    </Reveal>

    <div className="px-1 md:px-2">
      <div className="border-b border-gray-200 dark:border-white/10">
        {UPCOMING.map((tool, i) => (
          <Lane key={tool.id} tool={tool} index={i} />
        ))}
      </div>
    </div>
  </section>
);
