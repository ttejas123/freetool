"use client";

import { useState } from "react";
import { ArrowUpRight, X } from "lucide-react";
import type { RegistryTool } from "@/tools/toolRegistry";
import { recordToolView } from "@/lib/toolStats";
import { PASTELS, PixelatedIcon, Reveal, SectionTitle } from "./StudioSections";
import { QUICK_TOOLS } from "./QuickTools";
import { LiveArt } from "./LiveArt";

/*
 * "Popular Tools." as a playground in the studio style.
 * Left: the most-opened tools, each with its pixel icon on a dark tile (like the hero's icon wall).
 * Right: a big bento tile for the selected tool: its looping scene, label, title and arrow.
 * "Try it here" swaps the scene for the working mini tool, framed as a window card.
 */

/** First sentence of the tool's description, plain text, kept short. */
const pitch = (html: string) => {
  const text = html.replace(/<[^>]+>/g, "").trim();
  const first = text.split(/(?<=\.)\s/)[0] ?? text;
  return first.length > 120 ? `${first.slice(0, 117).trimEnd()}…` : first;
};

/** Same look as the header's "Browse tools" button; the pulse ring is in index.css. */
const CTA =
  "relative shrink-0 inline-flex items-center rounded-full bg-ft-purple text-white px-5 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity";

const ICON_INKS = [
  "text-ft-orange",
  "text-ft-violet",
  "text-white",
  "text-ft-lime",
];

const ToolTab = ({
  tool,
  index,
  active,
  onSelect,
}: {
  tool: RegistryTool;
  index: number;
  active: boolean;
  onSelect: () => void;
}) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    aria-controls="popular-panel"
    onClick={onSelect}
    onMouseEnter={onSelect}
    onFocus={onSelect}
    className={`group shrink-0 md:shrink w-[270px] md:w-auto text-left rounded-[18px] p-4 md:p-5 flex md:flex-1 items-center gap-4 transition-colors duration-300 ${
      active
        ? `${PASTELS[index % PASTELS.length]} text-ft-ink`
        : "bg-gray-50 dark:bg-white/[0.04] text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-white/[0.07]"
    }`}
  >
    <span
      className={`w-14 h-14 shrink-0 rounded-[12px] bg-[#232323] grid place-items-center transition-transform duration-300 ${
        active ? "-rotate-6 scale-105" : "group-hover:-rotate-3"
      } ${ICON_INKS[index % ICON_INKS.length]}`}
      aria-hidden="true"
    >
      <PixelatedIcon icon={tool.icon} className="w-8 h-8" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-lg md:text-xl font-medium tracking-[-0.03em] leading-tight truncate md:whitespace-normal">
        {tool.name}
      </span>
      {/* the pitch opens under the active tool (desktop) */}
      <span
        className={`hidden md:grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
          active ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <span className="overflow-hidden">
          <span className="pt-1.5 text-[13px] leading-snug opacity-70 line-clamp-2">
            {pitch(tool.description)}
          </span>
        </span>
      </span>
    </span>
  </button>
);

export const PopularTools = ({ tools }: { tools: RegistryTool[] }) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const active = tools.find((t) => t.id === activeId) ?? tools[0];
  if (!active) return null;
  const activeIndex = tools.indexOf(active);
  const Quick = QUICK_TOOLS[active.id];
  const href = `/${active.path}/`;
  const select = (id: string) => {
    if (id === active.id) return;
    setActiveId(id);
    setTrying(false);
  };

  return (
    // same full width as the hero collage and "Tools that live in your browser."
    <section className="mx-auto max-w-[1920px] px-3 md:px-4 mb-28 md:mb-36">
      <Reveal className="mb-8 px-1 md:px-2 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
        <SectionTitle>
          Popular
          <br />
          Tools.
        </SectionTitle>
        <div className="flex flex-col md:items-end gap-4 max-w-sm">
          <p className="text-xs text-gray-500 dark:text-gray-400 md:text-right">
            The tools people open most. Try one right here, nothing leaves your
            browser.
          </p>
          <a
            href="/tools"
            className="group inline-flex items-center gap-2 text-xs text-gray-900 dark:text-white pb-1 border-b border-gray-900/40 dark:border-white/40 hover:border-gray-900 dark:hover:border-white transition-colors w-fit"
          >
            All tools{" "}
            <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:rotate-45" />
          </a>
        </div>
      </Reveal>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-3">
        {/* tool list: a column on desktop, a swipeable row on mobile */}
        <div
          role="tablist"
          aria-label="Popular tools"
          className="flex md:flex-col gap-3 overflow-x-auto md:overflow-visible hide-scrollbar -mx-3 px-3 md:mx-0 md:px-0"
        >
          {tools.map((tool, i) => (
            <ToolTab
              key={tool.id}
              tool={tool}
              index={i}
              active={tool.id === active.id}
              onSelect={() => select(tool.id)}
            />
          ))}
        </div>

        {/* the selected tool as a big bento tile */}
        <div
          id="popular-panel"
          role="tabpanel"
          className={`group relative h-[480px] md:h-[580px] rounded-[18px] overflow-hidden p-5 md:p-7 flex flex-col text-ft-ink transition-colors duration-500 ${
            PASTELS[activeIndex % PASTELS.length]
          }`}
        >
          {/* button on the left, tool name on the right */}
          <div className="relative z-10 flex flex-row-reverse items-start justify-between gap-4">
            <h3 className="text-2xl md:text-[34px] font-medium tracking-[-0.03em] leading-[1.05] min-w-0 text-right">
              {active.name}
            </h3>
            {/* one button, one spot: "Try it live" first, then "Open full tool" */}
            {Quick && !trying && (
              <button
                type="button"
                onClick={() => setTrying(true)}
                className={CTA}
              >
                <span
                  className="try-cta-ring absolute inset-0 rounded-full border-2 border-ft-purple"
                  aria-hidden="true"
                />
                Try it live
              </button>
            )}
            {/* while trying (or with no mini version) the same spot becomes the way into the full tool */}
            {(trying || !Quick) && (
              <a
                href={href}
                onClick={() => recordToolView(active.id)}
                className={CTA}
              >
                Open full tool
              </a>
            )}
          </div>

          {/* scene, or the working tool in a window card; keyed so each switch fades in */}
          <div
            key={`${active.id}-${trying}`}
            className="relative flex-1 min-h-0 flex items-center justify-center py-4 anim-fade-up"
          >
            {trying && Quick ? (
              <div className="w-full max-w-[720px] h-full max-h-[400px] flex flex-col bg-white rounded-lg shadow-2xl overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100">
                  <span className="flex gap-1.5" aria-hidden="true">
                    <span className="w-2 h-2 rounded-full bg-ft-pink" />
                    <span className="w-2 h-2 rounded-full bg-ft-yellow" />
                    <span className="w-2 h-2 rounded-full bg-ft-lime" />
                  </span>
                  <span className="text-[9px] tracking-wider uppercase text-gray-500">
                    {active.id}.tool
                  </span>
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTrying(false)}
                      aria-label="Close preview"
                      className="w-5 h-5 grid place-items-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-ft-ink transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                </div>
                <div className="flex-1 min-h-0 overflow-auto p-3 md:p-4">
                  <Quick />
                </div>
              </div>
            ) : (
              <div className="scale-110 md:scale-[1.35] transition-transform duration-500 group-hover:scale-[1.15] md:group-hover:scale-[1.4]">
                <LiveArt tool={active} />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
