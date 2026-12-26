import { History, Pin, X, type LucideIcon } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';

/*
 * For returning visitors: the tools they pinned and used last, on one slim line under the hero.
 * Deliberately quiet (no cards, no colour); it scrolls sideways when it doesn't fit.
 */

const Item = ({ tool, onUnpin }: { tool: RegistryTool; onUnpin?: (id: string) => void }) => (
  <li className="group flex shrink-0 items-center">
    <a
      href={`/${tool.path}/`}
      className="flex items-center gap-2.5 py-5 text-[15px] md:text-base tracking-[-0.01em] whitespace-nowrap text-gray-900 dark:text-white transition-opacity hover:opacity-60"
    >
      <tool.icon className="w-[18px] h-[18px]" strokeWidth={1.4} aria-hidden="true" />
      {tool.name}
    </a>
    {onUnpin && (
      <button
        type="button"
        onClick={() => onUnpin(tool.id)}
        aria-label={`Unpin ${tool.name}`}
        title="Unpin"
        className="ml-1 -mr-2 grid h-7 w-7 place-items-center text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-[opacity,color] [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <X className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
      </button>
    )}
  </li>
);

const Group = ({ label, icon: Icon, tools, onUnpin }: { label: string; icon: LucideIcon; tools: RegistryTool[]; onUnpin?: (id: string) => void }) =>
  tools.length > 0 && (
    <div className="flex shrink-0 items-center gap-5 md:gap-7">
      <h2 className="flex items-center gap-2 rounded-full bg-gray-100 dark:bg-white/10 py-1.5 pl-3 pr-3.5 text-sm font-medium whitespace-nowrap text-gray-900 dark:text-white">
        <Icon className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        {label}
      </h2>
      <ul className="flex items-center gap-7 md:gap-9">
        {tools.map((tool) => (
          <Item key={tool.id} tool={tool} onUnpin={onUnpin} />
        ))}
      </ul>
    </div>
  );

export const YourTools = ({
  recent,
  pinned,
  onUnpin,
}: {
  /** Last used first. */
  recent: RegistryTool[];
  pinned: RegistryTool[];
  onUnpin: (id: string) => void;
}) => (
  <section aria-label="Your tools" className="mx-auto max-w-[1920px] md:px-6 mb-24 md:mb-32 anim-fade-up">
    <div className="flex items-center gap-10 md:gap-16 overflow-x-auto hide-scrollbar px-4 md:px-0 border-y border-gray-200 dark:border-white/10">
      <Group label="Pinned by you" icon={Pin} tools={pinned} onUnpin={onUnpin} />
      {/* a pinned tool isn't repeated here */}
      <Group label="Recently used" icon={History} tools={recent.filter((t) => !pinned.includes(t)).slice(0, 4)} />
    </div>
  </section>
);
