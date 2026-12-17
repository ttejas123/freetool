'use client';

import { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';

/*
 * The guide under each tool, laid out like a reading corner: the heading and tags stay put on
 * the left while the text scrolls on the right, and questions open one at a time.
 */

interface RichToolDescriptionProps {
  tool: RegistryTool;
}

export const RichToolDescription = ({ tool }: RichToolDescriptionProps) => {
  const [asyncDescription, setAsyncDescription] = useState<string | null>(null);

  useEffect(() => {
    // If not inline, fetch the longer description block on demand
    if (!tool.longDescription) {
      import('@/data/longDescriptions.json')
        .then((module) => {
          const descriptions = module.default as Record<string, string>;
          if (descriptions && descriptions[tool.id]) {
            setAsyncDescription(descriptions[tool.id]);
          }
        })
        .catch((err) => console.error('Failed to load rich description', err));
    }
  }, [tool.id, tool.longDescription]);

  // some stored guides carry literal "\\n" escapes; drop them so they don't show as text
  const displayDescription = (tool.longDescription || asyncDescription)?.replace(/\\n/g, '') ?? null;

  return (
    <section className="mt-20 md:mt-28 px-1 md:px-2 grid grid-cols-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] gap-8 lg:gap-16">
      <div className="lg:sticky lg:top-28 self-start">
        <h2 className="text-3xl md:text-4xl font-medium tracking-[-0.04em] leading-[0.95] text-gray-900 dark:text-white">
          About this
          <br />
          tool.
        </h2>
        {tool.tags.length > 0 && (
          <ul className="mt-6 flex flex-wrap gap-2" aria-label="Tags">
            {tool.tags.map((tag) => (
              <li key={tag} className="rounded-full bg-ft-mist dark:bg-white/5 px-3 py-1 text-xs text-gray-600 dark:text-gray-400">
                {tag}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="min-w-0">
        <div className="tool-description max-w-3xl">
          {displayDescription ? (
            <div dangerouslySetInnerHTML={{ __html: displayDescription }} />
          ) : (
            <div dangerouslySetInnerHTML={{ __html: `<p>${tool.description}</p>` }} />
          )}
        </div>

        {tool.faq && tool.faq.length > 0 && (
          <div className="mt-14 max-w-3xl">
            <h3 className="mb-4 text-xl md:text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white">Questions</h3>
            <div className="border-b border-gray-200 dark:border-white/10">
              {tool.faq.map((item) => (
                <details key={item.question} className="group border-t border-gray-200 dark:border-white/10">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-base md:text-lg font-medium tracking-[-0.02em] text-gray-900 dark:text-white [&::-webkit-details-marker]:hidden">
                    {item.question}
                    <span
                      className="w-8 h-8 shrink-0 rounded-full bg-ft-mist dark:bg-white/10 grid place-items-center transition-transform duration-300 group-open:rotate-45 group-open:bg-ft-ink group-open:text-white dark:group-open:bg-white dark:group-open:text-ft-ink"
                      aria-hidden="true"
                    >
                      <Plus className="w-4 h-4" />
                    </span>
                  </summary>
                  <p className="pb-6 pr-12 text-base leading-relaxed text-gray-600 dark:text-gray-400">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
