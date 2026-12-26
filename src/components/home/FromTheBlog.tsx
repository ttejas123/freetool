import { ArrowUpRight } from 'lucide-react';
import type { BlogSummary } from '@/data/blogs';
import { BlogCover } from '../blog/BlogCover';
import { BlogTitle } from '../blog/BlogTitle';
import { Eyebrow, Reveal, SectionTitle } from './StudioSections';

/*
 * "From the blog." on the home page: the three newest posts as pastel tiles, each with its cover
 * drawing (it moves on hover) and its title. A tile opens the post; "All posts" opens /blogs.
 */
export const FromTheBlog = ({ posts }: { posts: BlogSummary[] }) => (
  <section className="mx-auto max-w-[1920px] px-3 md:px-4 mb-28 md:mb-36" aria-labelledby="from-the-blog">
    <Reveal className="mb-8 px-1 md:px-2 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
      <SectionTitle>
        <span id="from-the-blog">
          From
          <br />
          the blog.
        </span>
      </SectionTitle>
      <div className="flex flex-col md:items-end gap-4 max-w-sm">
        <p className="text-xs text-gray-500 dark:text-gray-400 md:text-right">Essays and guides on productivity, privacy and data.</p>
        <a
          href="/blogs/"
          className="group inline-flex items-center gap-2 text-xs text-gray-900 dark:text-white pb-1 border-b border-gray-900/40 dark:border-white/40 hover:border-gray-900 dark:hover:border-white transition-colors w-fit"
        >
          All posts <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:rotate-45" aria-hidden="true" />
        </a>
      </div>
    </Reveal>

    <ul className="grid md:grid-cols-3 gap-3">
      {posts.map((post) => (
        <li key={post.id}>
          <a href={`/blogs/${post.id}/`} className="group block h-full">
            <BlogCover post={post} className="h-full min-h-[440px] md:min-h-[520px] text-ft-ink">
              <div className="p-5 md:p-6 flex items-end justify-between gap-6">
                <div>
                  <Eyebrow className="opacity-70">
                    {post.category} · {post.readTime}
                  </Eyebrow>
                  <h3 className="mt-3 text-2xl lg:text-[32px] font-medium tracking-[-0.04em] leading-[1.05] text-balance">
                    <BlogTitle>{post.title}</BlogTitle>
                  </h3>
                </div>
                <span
                  aria-hidden="true"
                  className="w-11 h-11 shrink-0 rounded-full bg-ft-ink text-white flex items-center justify-center transition-transform duration-500 group-hover:rotate-45"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </div>
            </BlogCover>
          </a>
        </li>
      ))}
    </ul>
  </section>
);
