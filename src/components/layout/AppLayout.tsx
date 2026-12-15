'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { toolRegistry } from '@/tools/toolRegistry';
import { ErrorBoundary } from '../ErrorBoundary';
import { useAppStore } from '../../store';
import { useToolStore } from '@/store/toolStore';
import { 
  Moon, 
  Sun, 
  Search,
  Plus,
  Github, 
  Twitter, 
  Eye, 
  Compass,
} from 'lucide-react';
import { ToastContainer } from '../ui/Toast';
import { trackPageView } from '@/lib/analytics';
import { CookieConsent } from '../ui/CookieConsent';
import { getCachedMetrics } from '@/lib/toolStats';
import { BackgroundEffects } from '../ui/BackgroundEffects';
import { CommandPalette } from '../ui/CommandPalette';
import { RichToolDescription } from '../ui/RichToolDescription';
import { HEADER_LOGO_ID, HeaderLogo, Logo } from '../ui/Logo';

const getCategoryColor = (category: string) => {
  const cat = category.toLowerCase();
  if (cat.includes('dev')) return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
  if (cat.includes('ai')) return 'bg-purple-500/10 text-purple-500 border-purple-500/20';
  if (cat.includes('media')) return 'bg-pink-500/10 text-pink-500 border-pink-500/20';
  if (cat.includes('security')) return 'bg-green-500/10 text-green-500 border-green-500/20';
  return 'bg-gray-500/10 text-gray-500 border-gray-500/20';
};

import { getSearchResults, escapeRegex } from '@/utils/search';

export const AppLayout = ({ children }: { children: React.ReactNode }) => {
  const { theme, toggleTheme } = useAppStore();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    const term = navSearch.trim();
    const url = term
      ? `/?search=${encodeURIComponent(term)}#browse`
      : `/#browse`;

    setShowSearchDropdown(false);
    setNavSearch('');
    window.location.href = url;
  };

  const searchResults = useMemo(() => {
    const term = navSearch.trim();
    const results = getSearchResults(term, toolRegistry);
    if (!term) return results.slice(0, 10);
    return results;
  }, [navSearch]);

  const highlightMatch = (text: string, term: string) => {
    if (!term) return text;
    const parts = text.split(new RegExp(`(${escapeRegex(term)})`, 'gi'));
    return (
      <span>
        {parts.map((part, i) => 
          part.toLowerCase() === term.toLowerCase() ? (
            <mark key={i} className="bg-amber-400/30 text-amber-900 dark:text-amber-200 rounded px-0.5">{part}</mark>
          ) : part
        )}
      </span>
    );
  };

  const metrics = useMemo(() => getCachedMetrics(), []);

  useEffect(() => {
    useToolStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Hide the header while scrolling down, bring it back when scrolling up.
  const [isHeaderHidden, setIsHeaderHidden] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      if (Math.abs(delta) < 6) return; // ignore tiny jitter
      // on the home page, stay put until the hero wordmark has merged into the logo
      // and a little after, so the merge animation isn't cut off by the header sliding away
      let hideAfter = 120;
      if (pathname === '/') {
        const logo = document.getElementById(HEADER_LOGO_ID);
        hideAfter = logo?.dataset.merged === '1' ? Number(logo.dataset.mergedAt ?? 0) + 160 : Infinity;
      }
      setIsHeaderHidden(delta > 0 && y > hideAfter);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [pathname]);
  const headerHidden = isHeaderHidden && !isMobileMenuOpen && !showSearchDropdown;

  // Close the + menu when clicking anywhere outside the header.
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setIsMobileMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [isMobileMenuOpen]);

  // Let sticky elements on the page (e.g. the tools bar) sit right under the header.
  useEffect(() => {
    document.documentElement.style.setProperty('--header-offset', headerHidden ? '0px' : '64px');
  }, [headerHidden]);

  useEffect(() => {
    const consent = localStorage.getItem('cookie_consent');
    if (consent === 'granted') {
      trackPageView(pathname);
    }

    const pathPart = pathname.substring(1).replace(/\/$/, '');
    const matchedToolPath = toolRegistry.find(t => t.path === pathPart);
    if (matchedToolPath) {
      try {
        const recentStr = localStorage.getItem('recentTools');
        const recent = recentStr ? JSON.parse(recentStr) : [];
        const newRecent = [matchedToolPath.id, ...recent.filter((id: string) => id !== matchedToolPath.id)].slice(0, 4);
        localStorage.setItem('recentTools', JSON.stringify(newRecent));
      } catch (e) {
        // ignore storage errors
      }
    }
  }, [pathname]);

  const currentMatchedTool = useMemo(() => {
    const pathPart = pathname.substring(1).replace(/\/$/, '');
    return toolRegistry.find(t => t.path === pathPart);
  }, [pathname]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSearchDropdown(false);
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  const isPopup = searchParams.get('popup') === 'true';

  const isFullScreen = currentMatchedTool?.fullScreen;

  if (isPopup) {
    return (
      <div className="min-h-screen bg-transparent">
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
        <ToastContainer />
      </div>
    );
  }

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-300 bg-transparent overflow-x-clip ${isFullScreen ? 'h-screen overflow-hidden' : ''}`}>
      <BackgroundEffects />
      {/* Premium Navbar */}
      {!isFullScreen && (
        <header
          ref={headerRef}
          className={`sticky top-0 z-50 w-full transition-all duration-300 ${
            isScrolled ? 'py-2.5 bg-white/85 dark:bg-[#050505]/85 backdrop-blur-xl border-b border-gray-100 dark:border-white/5' : 'py-4 bg-white dark:bg-[#050505]'
          } ${headerHidden ? '-translate-y-full' : 'translate-y-0'}`}
        >
          <div className="w-full max-w-[1920px] mx-auto px-4 md:px-6 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            {/* Left: search pill */}
            <div className="flex items-center justify-start">
              <a
                href="/#browse"
                className="md:hidden w-9 h-9 rounded-full bg-ft-purple text-white flex items-center justify-center"
                aria-label="Search tools"
              >
                <Search className="w-4 h-4" />
              </a>

              <form onSubmit={handleSearch} className="relative hidden md:block w-full max-w-[300px]">
                <input
                  type="text"
                  placeholder={`Search ${toolRegistry.length}+ tools`}
                  value={navSearch}
                  onChange={(e) => {
                    setNavSearch(e.target.value);
                    setShowSearchDropdown(true);
                  }}
                  onFocus={() => setShowSearchDropdown(true)}
                  aria-label="Search tools"
                  className="w-full pl-5 pr-12 py-2.5 bg-ft-mist dark:bg-white/5 border border-transparent dark:border-white/10 rounded-full text-sm text-gray-900 dark:text-gray-200 placeholder:text-ft-purple/80 dark:placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-ft-purple/20 transition-all duration-200"
                />
                <button
                  type="submit"
                  aria-label="Search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-ft-purple text-white flex items-center justify-center hover:opacity-90 transition-opacity"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>

                {/* Search Results Dropdown */}
                <AnimatePresence>
                  {showSearchDropdown && (
                    <>
                      <div
                        className="fixed inset-0 z-10"
                        onClick={() => setShowSearchDropdown(false)}
                      />
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        className="absolute top-full mt-3 left-0 w-[400px] bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 rounded-[20px] shadow-2xl overflow-hidden z-20"
                      >
                        <div className="p-2 max-h-[450px] overflow-y-auto custom-scrollbar">
                          {searchResults.length > 0 ? (
                            <div className="flex flex-col gap-1">
                              {searchResults.map((result) => {
                                const { tool, matchField, matchSnippet } = result;
                                const stats = metrics[tool.id] || { views: 0 };
                                const catClass = getCategoryColor(tool.category);
                                return (
                                  <button
                                    key={tool.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      window.location.href = `/${tool.path}`;
                                      setShowSearchDropdown(false);
                                    }}
                                    className="w-full flex items-center gap-4 p-3 rounded-2xl hover:bg-gray-100 dark:hover:bg-white/5 transition-all text-left group"
                                  >
                                    <div className={`w-10 h-10 flex items-center justify-center rounded-xl ${catClass.split(' ')[0]} ${catClass.split(' ')[1]} border ${catClass.split(' ')[2]}`}>
                                      <tool.icon className="w-5 h-5" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between gap-2 mb-0.5">
                                        <span className="font-semibold text-sm text-gray-900 dark:text-white truncate">
                                          {highlightMatch(tool.name, navSearch)}
                                        </span>
                                        <span className="text-[10px] font-medium uppercase tracking-wider text-gray-400">
                                          {tool.category}
                                        </span>
                                      </div>
                                      <div className="flex flex-col gap-1">
                                        {matchField && (
                                          <div className="flex items-center gap-1.5 text-[10px] text-gray-400 italic">
                                            <span className="font-bold uppercase tracking-wider bg-black/5 dark:bg-white/5 px-1 rounded">
                                              {matchField}
                                            </span>
                                            <span className="truncate">
                                              {highlightMatch(matchSnippet, navSearch)}
                                            </span>
                                          </div>
                                        )}
                                        <div className="flex items-center gap-1.5 text-[10px] text-gray-500 font-medium">
                                          <Eye className="w-3 h-3" />
                                          {stats.views.toLocaleString()} views
                                        </div>
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="py-8 px-4 text-center">
                              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-gray-100 dark:bg-white/5 mb-3 text-gray-400">
                                <Search className="w-6 h-6" />
                              </div>
                              <p className="text-sm font-semibold text-gray-900 dark:text-white">No tools found</p>
                              <p className="text-xs text-gray-500 mt-1">Try a different search term</p>
                            </div>
                          )}

                          <div className="mt-2 pt-2 border-t border-gray-100 dark:border-white/5 px-2 pb-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                handleSearch();
                              }}
                              className="w-full py-2 text-xs font-semibold text-ft-purple dark:text-white hover:bg-ft-mist dark:hover:bg-white/10 rounded-xl transition-all"
                            >
                              {navSearch.trim() ? `View all results for "${navSearch}"` : 'View all tools'}
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </form>
            </div>

            {/* Center: logo */}
            <HeaderLogo merged={pathname !== '/'} />

            {/* Right: contact, browse, menu */}
            <div className="flex items-center justify-end gap-2 sm:gap-3">
              <a
                href="/contact"
                className="hidden sm:inline-flex px-5 py-2 rounded-full border border-gray-200 dark:border-white/15 bg-white dark:bg-transparent text-gray-900 dark:text-white text-sm hover:border-gray-900 dark:hover:border-white transition-colors"
              >
                Contact
              </a>
              <a
                href="/#browse"
                className="hidden sm:inline-flex px-5 py-2 rounded-full bg-ft-purple text-white text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Browse tools
              </a>
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
                aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isMobileMenuOpen}
              >
                <Plus
                  className={`w-6 h-6 transition-transform duration-300 ${isMobileMenuOpen ? 'rotate-45' : ''}`}
                  strokeWidth={1.5}
                />
              </button>
            </div>
          </div>

          {/* Menu (opened by the + button) */}
          <AnimatePresence>
            {isMobileMenuOpen && (
              <>
                <motion.div
                  initial={{ opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.2 }}
                  className="absolute top-full right-4 sm:right-6 mt-2 w-[calc(100%-2rem)] sm:w-80 rounded-[18px] bg-white dark:bg-[#0A0A0A] border border-gray-200 dark:border-white/10 shadow-2xl p-3"
                >
                  <nav className="flex flex-col">
                    {[
                      { label: 'All tools', href: '/#browse' },
                      { label: 'Services', href: '/services' },
                      { label: 'Roadmap', href: '/#upcoming' },
                      { label: 'Blogs', href: '/blogs' },
                      { label: 'Tech news', href: '/tech-news' },
                      { label: 'About', href: '/about' },
                      { label: 'Contact', href: '/contact' },
                    ].map((item) => (
                      <a
                        key={item.href}
                        href={item.href}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="px-3 py-2.5 rounded-xl text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white hover:bg-ft-mist dark:hover:bg-white/5 transition-colors"
                      >
                        {item.label}
                      </a>
                    ))}
                  </nav>
                  <div className="mt-2 pt-3 px-3 pb-1 border-t border-gray-100 dark:border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-3 text-gray-500">
                      <a href="#" aria-label="Twitter" className="hover:text-gray-900 dark:hover:text-white"><Twitter className="w-4 h-4" /></a>
                      <a href="https://www.github.com/ttejas123" aria-label="GitHub" className="hover:text-gray-900 dark:hover:text-white"><Github className="w-4 h-4" /></a>
                    </div>
                    <button
                      onClick={toggleTheme}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-ft-mist dark:bg-white/5 text-xs text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors"
                      aria-label="Toggle theme"
                    >
                      {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                      {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                    </button>
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </header>
      )}

      {/* Main Content Area */}
      <main className={`flex-1 flex flex-col ${isFullScreen ? 'h-full' : ''}`}>
        <ErrorBoundary>
          {children}
          {currentMatchedTool && !isFullScreen && <RichToolDescription tool={currentMatchedTool} />}
        </ErrorBoundary>
      </main>

      {/* Premium Footer */}
      {!isFullScreen && (
        <footer className="bg-gray-50 dark:bg-[#0A0A0A] border-t border-gray-200 dark:border-white/5 pt-20 pb-12">
        <div className="container mx-auto px-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
            <div className="col-span-1 md:col-span-2">
              <Logo className="items-start mb-6" />
              <p className="text-gray-500 dark:text-gray-400 max-w-sm mb-8 leading-relaxed">
                The most comprehensive directory of high-performance developer tools. Built for speed, privacy, and productivity.
              </p>
              <div className="flex items-center gap-4">
                <a href="#" className="w-10 h-10 flex items-center justify-center rounded-full bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 text-gray-500 hover:text-brand-500 transition-all" aria-label="Twitter">
                  <Twitter className="w-4 h-4" />
                </a>
                <a href="https://www.github.com/ttejas123" className="w-10 h-10 flex items-center justify-center rounded-full bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 text-gray-500 hover:text-brand-500 transition-all" aria-label="GitHub">
                  <Github className="w-4 h-4" />
                </a>
              </div>
            </div>

            <div>
              <h3 className="font-bold text-gray-900 dark:text-white mb-6 uppercase text-xs tracking-widest">Platform</h3>
              <ul className="flex flex-col gap-4 text-sm text-gray-500 dark:text-gray-400">
                <li><a href="/" className="hover:text-brand-500 transition-colors">Browse Tools</a></li>
                <li><a href="/?tab=featured" className="hover:text-brand-500 transition-colors">Featured</a></li>
                <li><a href="/?tab=top" className="hover:text-brand-500 transition-colors">Trending</a></li>
                <li><a href="/services" className="hover:text-brand-500 transition-colors">Services</a></li>
                <li><a href="/about" className="hover:text-brand-500 transition-colors">About Us</a></li>
                <li><a href="/contact" className="hover:text-brand-500 transition-colors">Submit Tool</a></li>
              </ul>
            </div>

            <div>
              <h3 className="font-bold text-gray-900 dark:text-white mb-6 uppercase text-xs tracking-widest">Legal</h3>
              <ul className="flex flex-col gap-4 text-sm text-gray-500 dark:text-gray-400">
                <li><a href="/privacy-policy" className="hover:text-brand-500 transition-colors">Privacy Policy</a></li>
                <li><a href="/terms" className="hover:text-brand-500 transition-colors">Terms of Service</a></li>
                <li><a href="/privacy-policy#cookies" className="hover:text-brand-500 transition-colors">Cookie Policy</a></li>
              </ul>
            </div>
          </div>

          <div className="pt-8 border-t border-gray-200 dark:border-white/5 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="text-gray-500 dark:text-gray-400 text-sm">
              &copy; {new Date().getFullYear()} FreeTool. All rights reserved.
            </div>
            <div className="flex items-center gap-6 text-sm text-gray-500 dark:text-gray-400">
              <span className="flex items-center gap-1.5 ring-1 ring-green-500/20 bg-green-500/10 text-green-600 dark:text-green-500 px-2.5 py-1 rounded-full text-xs font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
                Systems Operational
              </span>
            </div>
          </div>
        </div>
      </footer>
      )}
      <CommandPalette />
      <ToastContainer />
      <CookieConsent />

      {/* Floating Discovery Button */}
      <AnimatePresence>
        {isScrolled && (
          <motion.button
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 20 }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => {
              if (pathname === '/') {
                document.getElementById('browse')?.scrollIntoView({ behavior: 'smooth' });
              } else {
                window.location.href = '/#browse';
              }
            }}
            className="fixed right-6 bottom-32 z-40 group flex items-center gap-3"
            aria-label="Discover Tools"
          >
            <div className="absolute right-full mr-3 py-2 px-4 rounded-xl bg-gray-900 dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-widest opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap shadow-xl">
              Quick Explore
            </div>
            <div className="w-14 h-14 rounded-2xl bg-white/80 dark:bg-black/50 backdrop-blur-xl border-2 border-brand-500/50 flex items-center justify-center text-brand-500 shadow-[0_20px_50px_rgba(59,130,246,0.25)] ring-4 ring-brand-500/10 group-hover:bg-brand-500 group-hover:text-white group-hover:border-brand-500 group-hover:shadow-brand-500/40 transition-all duration-300">
              <Compass className="w-7 h-7" />
            </div>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};
