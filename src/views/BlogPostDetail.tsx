'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Link2 } from 'lucide-react';
import { blogPosts, type BlogPost } from '@/data/blogs';
import { BlogCover } from '@/components/blog/BlogCover';
import { BlogTitle } from '@/components/blog/BlogTitle';
import { toast } from '@/store/toastStore';

/*
 * /blogs/[id]: a large title over a wide cover, then the text in one calm column with its contents
 * beside it (sticky, the current section in ink), and the next post at the end.
 * The text's own styles are .blog-content in index.css.
 */

const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const hairline = 'border-gray-200 dark:border-white/10';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Post HTML with its <h3> sections as linkable <h2>s, and the list of them. */
const withSections = (html: string) => {
  const sections: { id: string; title: string }[] = [];
  const content = html.replace(/<h3>([\s\S]*?)<\/h3>/g, (_, inner: string) => {
    const title = inner.replace(/<[^>]*>/g, '').trim();
    const id = slug(title);
    sections.push({ id, title });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  return { content, sections };
};

export const BlogPostDetail = ({ post }: { post: BlogPost }) => {
  const { content, sections } = useMemo(() => withSections(post.content), [post.content]);
  const next = blogPosts[(blogPosts.findIndex((p) => p.id === post.id) + 1) % blogPosts.length];
  const article = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState('');

  // reading progress (written straight to the bar) and the section being read
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = article.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const read = (window.innerHeight * 0.6 - r.top) / r.height;
      if (bar.current) {
        bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, read))})`;
        bar.current.style.opacity = read > 1 ? '0' : '1'; // finished
      }
      let id = '';
      for (const h of el.querySelectorAll('h2[id]')) if (h.getBoundingClientRect().top < window.innerHeight * 0.35) id = h.id;
      setCurrent(id);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href.split('#')[0]);
      toast.success('Link copied');
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  return (
    <div className="pt-10 pb-24 md:pb-32">
      <div
        ref={bar}
        aria-hidden="true"
        style={{ transform: 'scaleX(0)' }}
        className="fixed inset-x-0 top-[var(--header-offset,64px)] z-30 h-[2px] origin-left bg-ft-purple transition-[top,opacity] duration-300"
      />
      <div className="mx-auto max-w-[1920px] px-3 md:px-4">
        <header>
          <a href="/blogs/" className={`group inline-flex items-center gap-2 text-sm ${muted} hover:text-gray-900 dark:hover:text-white transition-colors`}>
            <ArrowLeft className="w-4 h-4 transition-transform duration-500 group-hover:-translate-x-1" aria-hidden="true" />
            All posts
          </a>
          <h1 className={`mt-8 md:mt-10 text-[clamp(2.75rem,7vw,7.5rem)] font-light tracking-[-0.055em] leading-[0.96] text-balance ${ink}`}><BlogTitle>{post.title}</BlogTitle></h1>
          <p className={`mt-8 max-w-2xl text-xl md:text-2xl font-light leading-[1.45] tracking-[-0.015em] ${muted}`}>{post.excerpt}</p>
          <dl className={`mt-10 md:mt-12 py-5 border-t ${hairline} grid grid-cols-2 md:grid-cols-4 gap-y-5 gap-x-6 text-[15px]`}>
            {[
              ['Written by', post.author],
              ['Published', post.date],
              ['Topic', post.category],
              ['Length', post.readTime],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className={`text-sm ${muted}`}>{k}</dt>
                <dd className={`mt-0.5 ${ink}`}>{v}</dd>
              </div>
            ))}
          </dl>
        </header>

        <BlogCover post={post} className="mt-4 aspect-[4/3] md:aspect-[21/9]" />

        <div className="mt-14 md:mt-20 grid lg:grid-cols-[minmax(0,3fr)_minmax(0,9fr)] gap-12 lg:gap-16">
          <aside>
            <div className="lg:sticky lg:top-[calc(var(--header-offset,64px)+40px)]">
              <nav aria-label="In this post">
                <p className={`text-sm ${muted}`}>In this post</p>
                <ol className="mt-4">
                  {sections.map((s) => (
                    <li key={s.id} className={`border-t ${hairline}`}>
                      <a
                        href={`#${s.id}`}
                        aria-current={current === s.id ? 'location' : undefined}
                        className={`block py-3 text-[15px] leading-snug transition-colors duration-300 hover:text-gray-900 dark:hover:text-white ${current === s.id ? ink : muted}`}
                      >
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
              <button type="button" onClick={copyLink} className={`w-full flex items-center justify-between py-4 border-y ${hairline} text-[15px] ${ink}`}>
                Copy link
                <Link2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </aside>
          <article ref={article} className="blog-content max-w-[62rem]" dangerouslySetInnerHTML={{ __html: content }} />
        </div>

        <section aria-label="Next post" className={`mt-24 md:mt-32 pt-6 border-t ${hairline}`}>
          <a href={`/blogs/${next.id}/`} className="group grid md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-10 md:gap-4 items-end">
            <span className="flex flex-col justify-between h-full gap-10">
              <span className={`text-sm ${muted}`}>Read next</span>
              <span>
                <span className={`block text-[clamp(2.25rem,5vw,4.75rem)] font-light tracking-[-0.045em] leading-[1] text-balance ${ink}`}><BlogTitle>{next.title}</BlogTitle></span>
                <span className={`mt-8 flex items-center gap-4 text-[15px] ${muted}`}>
                  <span
                    aria-hidden="true"
                    className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink flex items-center justify-center transition-transform duration-500 group-hover:rotate-45"
                  >
                    <ArrowUpRight className="w-5 h-5" />
                  </span>
                  {next.readTime}
                </span>
              </span>
            </span>
            <BlogCover post={next} className="aspect-[4/3]" />
          </a>
        </section>
      </div>
    </div>
  );
};
