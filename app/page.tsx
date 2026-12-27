import { blogPosts } from '@/data/blogs';
import { Home } from '@/views/Home';

export default function HomePage() {
  // the newest posts, without their text, so the articles aren't downloaded with the home page
  const posts = blogPosts.slice(0, 3).map(({ content: _content, ...post }) => post);
  return <Home posts={posts} />;
}
