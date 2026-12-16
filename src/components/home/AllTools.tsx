"use client";

import { useMemo } from "react";
import {
  ArrowUpRight,
  Calculator,
  Code2,
  FileText,
  Image as ImageIcon,
  Lock,
  PenLine,
  Share2,
  Shapes,
  Table,
  type LucideIcon,
} from "lucide-react";
import type { RegistryTool } from "@/tools/toolRegistry";
import { recordToolView } from "@/lib/toolStats";
import { PixelatedIcon, Reveal, SectionTitle } from "./StudioSections";

/*
 * "What do you need to do?" — the home page's way into the tools, by the job the visitor came
 * to do. Plain and scannable: every task with its tools listed underneath as
 * links, all visible at once (nothing to open, no filters to find). The full card grid lives on /tools.
 */

type Task = { id: string; label: string; icon: LucideIcon; tools: string[] };

/** Jobs people come to do, and the tools that do them (a tool can help with several). */
const TASKS: Task[] = [
  {
    id: "image",
    label: "Edit an image",
    icon: ImageIcon,
    tools: [
      "remove-background",
      "image-compressor",
      "svg-tracer",
      "image-filter",
      "image-to-gif",
      "ocr-tool",
      "color-palette",
      "pixel-art",
    ],
  },
  {
    id: "pdf",
    label: "Work with PDFs & docs",
    icon: FileText,
    tools: ["merge-pdf", "word-to-pdf", "ocr-tool", "parquet-converter"],
  },
  {
    id: "data",
    label: "Format & check data",
    icon: Table,
    tools: [
      "json-formatter",
      "diff-checker",
      "data-visualizer",
      "parquet-converter",
      "compression-tool",
      "random-data",
      "sql-playground",
    ],
  },
  {
    id: "text",
    label: "Write & fix text",
    icon: PenLine,
    tools: [
      "word-counter",
      "text-case-converter",
      "text-to-slug",
      "speech-to-text",
      "notes-app",
      "diff-checker",
    ],
  },
  {
    id: "code",
    label: "Code helpers",
    icon: Code2,
    tools: [
      "js-compiler",
      "curl-converter",
      "sql-playground",
      "base64-encoder",
      "timestamp-converter",
      "pipeline-builder",
    ],
  },
  {
    id: "secure",
    label: "Stay secure",
    icon: Lock,
    tools: ["password-generator", "hash-generator", "base64-encoder"],
  },
  {
    id: "share",
    label: "Share a link or file",
    icon: Share2,
    tools: ["qr-generator", "tinyurl-generator", "file-share", "mp4-to-hls"],
  },
  {
    id: "visuals",
    label: "Make visuals",
    icon: Shapes,
    tools: [
      "pattern-generator",
      "geo-art",
      "text-background",
      "text-particle",
      "live-particles",
      "pixel-art",
    ],
  },
  {
    id: "maths",
    label: "Quick maths",
    icon: Calculator,
    tools: ["unit-converter", "bmi-calculator", "timestamp-converter"],
  },
];

const ACCENTS = [
  "bg-ft-lavender",
  "bg-ft-lime",
  "bg-ft-pink",
  "bg-ft-sky",
  "bg-ft-yellow",
];
const ICON_INKS = [
  "text-ft-orange",
  "text-ft-violet",
  "text-white",
  "text-ft-lime",
];

/** One tool as a link: pixel icon and name; on hover it slides in behind an accent bar. */
const ToolLink = ({ tool, accent }: { tool: RegistryTool; accent: string }) => (
  <a
    href={`/${tool.path}/`}
    onClick={() => recordToolView(tool.id)}
    className="group relative flex items-center gap-3 py-2.5 border-b border-gray-100 dark:border-white/5 last:border-0 text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
  >
    {/* accent bar, grows in on hover */}
    <span
      className={`absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-full origin-center scale-y-0 transition-transform duration-300 group-hover:scale-y-100 ${accent}`}
      aria-hidden="true"
    />
    <span className="flex items-center gap-3 min-w-0 flex-1 transition-transform duration-300 group-hover:translate-x-3">
      <PixelatedIcon
        icon={tool.icon}
        className="w-5 h-5 shrink-0 text-gray-400 dark:text-gray-500 group-hover:text-gray-900 dark:group-hover:text-white transition-colors"
      />
      <span className="truncate text-[15px]">{tool.name}</span>
    </span>
    <ArrowUpRight
      className="w-4 h-4 shrink-0 text-gray-300 dark:text-gray-600 transition-all duration-300 group-hover:text-ft-purple group-hover:rotate-45"
      aria-hidden="true"
    />
  </a>
);

export const AllTools = ({
  allTools,
}: {
  /** All tools, most popular first. */ allTools: RegistryTool[];
}) => {
  const byId = useMemo(
    () => new Map(allTools.map((t) => [t.id, t])),
    [allTools],
  );
  const tasks = useMemo(
    () =>
      TASKS.map((task) => ({
        ...task,
        items: task.tools
          .map((id) => byId.get(id))
          .filter((t): t is RegistryTool => !!t),
      })).filter((task) => task.items.length > 0),
    [byId],
  );

  return (
    <section
      id="browse"
      className="mx-auto max-w-[1920px] px-3 md:px-4 mb-32 scroll-mt-24"
    >
      <Reveal className="mb-8 px-1 md:px-2 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <SectionTitle>
          What do you
          <br />
          need to do?
        </SectionTitle>
        <a
          href="/tools"
          className="group inline-flex items-center gap-2 text-xs text-gray-900 dark:text-white pb-1 border-b border-gray-900/40 dark:border-white/40 hover:border-gray-900 dark:hover:border-white transition-colors w-fit"
        >
          Browse all {allTools.length} tools{" "}
          <span className="transition-transform duration-300 group-hover:translate-x-0.5">
            →
          </span>
        </a>
      </Reveal>

      {/* Every task with its tools, all visible */}
      <div className="px-1 md:px-2">
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-12 gap-y-12">
          {tasks.map((t, i) => (
            <div key={t.id}>
              <h3 className="flex items-center gap-3 pb-3 mb-1 border-b border-gray-900 dark:border-white text-gray-900 dark:text-white">
                <span
                  className={`w-9 h-9 shrink-0 rounded-[10px] bg-[#232323] grid place-items-center ${ICON_INKS[i % ICON_INKS.length]}`}
                  aria-hidden="true"
                >
                  <PixelatedIcon icon={t.icon} className="w-5 h-5" />
                </span>
                <span className="flex-1 text-lg md:text-xl font-medium tracking-[-0.02em]">
                  {t.label}
                </span>
                <span className="text-xs tabular-nums text-gray-400">
                  {t.items.length}
                </span>
              </h3>
              {t.items.map((tool) => (
                <ToolLink
                  key={tool.id}
                  tool={tool}
                  accent={ACCENTS[i % ACCENTS.length]}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
