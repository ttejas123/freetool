/** The site's main links: the header menu (AppLayout) and the footer (SiteFooter) both show this list. */
export const NAV_LINKS = [
  { label: 'Home', href: '/' },
  { label: 'All tools', href: '/tools' },
  { label: 'Services', href: '/services' },
  { label: 'Roadmap', href: '/roadmap' },
  { label: 'Blogs', href: '/blogs' },
  { label: 'Tech news', href: '/tech-news' },
  { label: 'About', href: '/about' },
  { label: 'Contact', href: '/contact' },
];

/** The small links at the very bottom of the footer. */
export const LEGAL_LINKS = [
  { label: 'Privacy', href: '/privacy-policy' },
  { label: 'Cookies', href: '/cookie-policy' },
  { label: 'Terms', href: '/terms' },
];

/** The link the visitor is on, or inside of: a blog post counts as Blogs, a tool page as All tools. */
export const activeNavHref = (pathname: string, isTool = false) => {
  if (isTool) return '/tools';
  const path = pathname.replace(/\/+$/, '') || '/';
  return [...NAV_LINKS, ...LEGAL_LINKS].find(({ href }) => path === href || (href !== '/' && path.startsWith(`${href}/`)))?.href;
};
