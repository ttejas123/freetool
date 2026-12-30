import { ArrowUpRight } from 'lucide-react';
import type { BlogSummary } from '@/data/blogs';
import { BlogCover } from '../blog/BlogCover';
import { BlogTitle } from '../blog/BlogTitle';
import { Eyebrow, SectionHead } from './StudioSections';

/*
 * "From the blog." on the home page: the three newest posts as pastel tiles, each with its cover
 * drawing (it moves on hover) and its title. Category and reading time slide in on hover or focus. A tile opens the post; "All posts" opens /blogs.
 */
export const FromTheBlog = ({ posts }: { posts: BlogSummary[] }) => (
  <section className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36" aria-labelledby="from-the-blog">
    <SectionHead
      title={
        <span id="from-the-blog">
          From
          <br />
          the blog.
        </span>
      }
      text="Essays and guides on productivity, privacy and data."
      href="/blogs/"
      link="All posts"
    />

    <ul className="grid md:grid-cols-3 gap-3">
      {posts.map((post) => (
        <li key={post.id}>
          <a href={`/blogs/${post.id}/`} className="group block h-full">
            <BlogCover post={post} className="h-full min-h-[440px] md:min-h-[520px] text-ft-ink">
              <div className="p-5 md:p-6 flex items-end justify-between gap-6">
                <div>
                  <div className="grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-500 ease-out group-hover:grid-rows-[1fr] group-hover:opacity-100 group-focus-visible:grid-rows-[1fr] group-focus-visible:opacity-100 motion-reduce:transition-none">
                    <div className="overflow-hidden">
                      <Eyebrow className="pb-3 opacity-70">
                        {post.category} · {post.readTime}
                      </Eyebrow>
                    </div>
                  </div>
                  <h3 className="text-2xl lg:text-[32px] font-medium tracking-[-0.04em] leading-[1.05] text-balance">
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
