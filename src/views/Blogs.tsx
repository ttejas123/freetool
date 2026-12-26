'use client';

import { ArrowUpRight } from 'lucide-react';
import { blogPosts, type BlogPost } from '@/data/blogs';
import { BlogCover } from '@/components/blog/BlogCover';
import { BlogTitle } from '@/components/blog/BlogTitle';
import { useInView } from '@/hooks/useInView';

/*
 * /blogs, at the site's full width (as on Home and All tools). The first screen holds the headline and the
 * newest post, cover and text side by side, so it is clear where to begin; the other posts follow under
 * their own heading, then two closing actions. New posts need only an entry in data/blogs.ts (newest first).
 */

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';

const Meta = ({ post }: { post: BlogPost }) => (
  <p className={`flex flex-wrap items-center gap-x-3 text-sm ${muted}`}>
    <span className={ink}>{post.category}</span>
    <span aria-hidden="true">/</span>
    <span>{post.date}</span>
    <span aria-hidden="true">/</span>
    <span>{post.readTime}</span>
  </p>
);

/** The round arrow used for the site's main links; it turns when the link is hovered. */
const Arrow = ({ className = '' }: { className?: string }) => (
  <span
    aria-hidden="true"
    className={`w-12 h-12 md:w-14 md:h-14 shrink-0 rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink flex items-center justify-center transition-transform duration-500 group-hover:rotate-45 ${className}`}
  >
    <ArrowUpRight className="w-5 h-5" />
  </span>
);

/** A section's name on a hairline, with an optional note on the right. */
const SectionHead = ({ title, note }: { title: string; note?: string }) => (
  <div className={`flex items-baseline justify-between gap-6 pt-4 pb-5 border-t ${hairline} text-[15px]`}>
    <h2 className={ink}>{title}</h2>
    {note && <span className={muted}>{note}</span>}
  </div>
);

const Lead = ({ post }: { post: BlogPost }) => (
  <article>
    <a href={`/blogs/${post.id}/`} className="group grid lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] gap-3 md:gap-4">
      <BlogCover post={post} className="aspect-[4/3] md:aspect-[2/1] lg:aspect-auto lg:h-[calc(100dvh-340px)] lg:min-h-[460px] lg:max-h-[760px]" />
      <div className="flex flex-col justify-between gap-10 rounded-[18px] bg-ft-mist dark:bg-white/[0.05] p-6 md:p-8">
        <Meta post={post} />
        <div>
          <h3 className={`text-[clamp(2.25rem,3.4vw,3.75rem)] font-light tracking-[-0.045em] leading-[1.02] text-balance ${ink}`}>
            <BlogTitle>{post.title}</BlogTitle>
          </h3>
          <p className={`mt-5 text-lg leading-[1.5] ${muted}`}>{post.excerpt}</p>
          <span className={`mt-8 flex items-center justify-between gap-4 text-lg ${ink}`}>
            Start reading
            <Arrow />
          </span>
        </div>
      </div>
    </a>
  </article>
);

const Card = ({ post }: { post: BlogPost }) => {
  const ref = useInView({ threshold: 0.1 });
  return (
    <li ref={ref as React.RefObject<HTMLLIElement>} className="on-scroll">
      <article>
        <a href={`/blogs/${post.id}/`} className="group block">
          <BlogCover post={post} className="aspect-[4/3]" />
          <div className="mt-6 flex items-start justify-between gap-8">
            <div>
              <Meta post={post} />
              <h3 className={`mt-3 text-3xl md:text-[44px] font-light tracking-[-0.04em] leading-[1.05] text-balance ${ink}`}>
                <BlogTitle>{post.title}</BlogTitle>
              </h3>
              <p className={`mt-4 max-w-xl text-base md:text-lg leading-relaxed ${muted}`}>{post.excerpt}</p>
            </div>
            <Arrow />
          </div>
        </a>
      </article>
    </li>
  );
};

const Action = ({ href, title, note }: { href: string; title: string; note: string }) => (
  <a href={href} className={`group flex items-start justify-between gap-6 py-8 border-t ${hairline}`}>
    <span>
      <span className={`block text-3xl md:text-5xl font-light tracking-[-0.04em] leading-tight ${ink}`}>{title}</span>
      <span className={`block mt-2 text-[15px] md:text-base ${muted}`}>{note}</span>
    </span>
    <Arrow />
  </a>
);

export const Blogs = () => {
  const [lead, ...rest] = blogPosts;
  return (
    <div className="pt-12 pb-24 md:pb-32">
      <div className="mx-auto max-w-[1920px] px-3 md:px-4">
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-x-12 gap-y-6">
          <h1 className={`lg:whitespace-nowrap text-[clamp(3rem,5.4vw,6.5rem)] font-light tracking-[-0.055em] leading-[0.94] ${ink}`}>
            Notes on making <br className="lg:hidden" />
            better tools.
          </h1>
          <p className={`max-w-xl lg:max-w-sm lg:pb-1 text-balance text-lg md:text-xl font-light leading-[1.45] tracking-[-0.01em] ${muted}`}>
            Essays and guides from the FreeTool team on productivity, privacy and working with data.
          </p>
        </section>

        <section className="mt-10">
          <SectionHead title="Latest post" note={`${blogPosts.length} posts`} />
          <Lead post={lead} />
        </section>

        {rest.length > 0 && (
          <section className="mt-20 md:mt-28">
            <SectionHead title="More to read" />
            <ul className="grid md:grid-cols-2 gap-x-4 gap-y-16">
              {rest.map((post) => (
                <Card key={post.id} post={post} />
              ))}
            </ul>
          </section>
        )}

        <section className="mt-20 md:mt-28 grid lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-x-4 gap-y-6">
          <h2 className={`text-sm ${muted} lg:pt-10`}>Keep going</h2>
          <div>
            <Action href="/tools/" title="Try the tools" note="Free, private and ready the moment you open them." />
            <Action href="/contact/" title="Suggest a topic" note="Tell us what you would like to read next." />
            <div className={`border-t ${hairline}`} />
          </div>
        </section>
      </div>
    </div>
  );
};
