'use client';

import { useEffect, useState, useMemo, useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { toolRegistry } from '@/tools/toolRegistry';
import { ErrorBoundary } from '../ErrorBoundary';
import { useAppStore } from '../../store';
import { useToolStore } from '@/store/toolStore';
import { 
  Moon, 
  Sun, 
  Search,
  Github, 
  Twitter, 
  Compass,
  X,
} from 'lucide-react';
import { ToastContainer } from '../ui/Toast';
import { trackPageView } from '@/lib/analytics';
import { CookieConsent } from '../ui/CookieConsent';
import { getCachedMetrics } from '@/lib/toolStats';
import { CommandPalette } from '../ui/CommandPalette';
import { HEADER_LOGO_ID, HeaderLogo } from '../ui/Logo';
import { SiteFooter } from './SiteFooter';
import { NAV_LINKS, activeNavHref } from '@/data/nav';
import { MenuIcon, type MenuIconVariant } from '../ui/MenuIcon';

import { useToolSearch } from '@/utils/searchAi';
import { SEARCH_LIST_ID, SearchPanel, searchOptionId } from './SearchPanel';

/** Shown before anything is typed when there are no recent tools or view counts yet. */
const STARTERS = ['image-compressor', 'merge-pdf', 'remove-background', 'word-to-pdf', 'qr-generator', 'ocr-tool', 'json-formatter', 'password-generator', 'diff-checker'];

/** The menu button's look: 'plus' | 'burger' | 'lines3' | 'grid' | 'dots' | 'pill' (see MenuIcon). */
const MENU_ICON: MenuIconVariant = 'burger';

const noSubscription = () => () => {};
const readPopup = () => new URLSearchParams(window.location.search).get('popup') === 'true';

/** The team's portfolios stand alone: no site header or footer. */
const PORTFOLIO_PATH = /^(\/about)?\/(tejas|khushboo|sneha)\/?$/;

export const AppLayout = ({ children }: { children: React.ReactNode }) => {
  const { theme, toggleTheme } = useAppStore();
  const pathname = usePathname();
  // not useSearchParams: here, around every page, it would leave all of them out of the published HTML
  const isPopup = useSyncExternalStore(noSubscription, readPopup, () => false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  // Phones: the header search icon opens a full-width search box in place of the header row.
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const navInputRef = useRef<HTMLInputElement>(null);

  const openMobileSearch = () => {
    // Render the box synchronously so focus() runs inside the tap and the phone keyboard opens.
    flushSync(() => {
      setMobileSearchOpen(true);
      setShowSearchDropdown(true);
      setIsMobileMenuOpen(false);
    });
    navInputRef.current?.focus();
  };

  const closeSearch = () => {
    setActiveResult(-1);
    setShowSearchDropdown(false);
    if (mobileSearchOpen) setNavSearch('');
    setMobileSearchOpen(false);
  };

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    const term = navSearch.trim();
    const url = term
      ? `/tools?search=${encodeURIComponent(term)}`
      : `/tools`;

    closeSearch();
    setNavSearch('');
    window.location.href = url;
  };

  const outcome = useToolSearch(navSearch, toolRegistry, showSearchDropdown);
  /** The tools listed in the panel: search results, or recent and popular tools before typing. */
  const panelTools = useMemo(() => {
    if (!showSearchDropdown) return [];
    if (navSearch.trim()) return outcome.results.map((r) => r.tool);
    let recent: string[] = [];
    try {
      recent = JSON.parse(localStorage.getItem('recentTools') ?? '[]');
    } catch {
      // unreadable: just show the popular ones
    }
    const metrics = getCachedMetrics();
    const popular = Object.values(metrics)
      .sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0))
      .map((m) => m.id);
    return [...new Set([...(Array.isArray(recent) ? recent.slice(0, 3) : []), ...popular, ...STARTERS])]
      .flatMap((id) => toolRegistry.find((t) => t.id === id) ?? [])
      .slice(0, 9);
  }, [showSearchDropdown, navSearch, outcome]);

  // Tool picked with the arrow keys; -1 means none, so Enter opens the full results page.
  const [activeResult, setActiveResult] = useState(-1);
  const typeSearch = (text: string) => {
    setNavSearch(text);
    setActiveResult(-1);
    setShowSearchDropdown(true);
  };
  const onSearchKey = (e: React.KeyboardEvent) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && panelTools.length) {
      e.preventDefault();
      const n = panelTools.length;
      const next = e.key === 'ArrowDown' ? (activeResult + 1) % n : (Math.max(activeResult, 0) - 1 + n) % n;
      setActiveResult(next);
      document.getElementById(searchOptionId(next))?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && panelTools[activeResult]) {
      e.preventDefault();
      window.location.href = `/${panelTools[activeResult].path}/`;
      closeSearch();
    }
  };

  useEffect(() => {
    useToolStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    // Two thresholds, not one: the header gets ~12px shorter when scrolled, which moves the
    // scroll position back; with a single threshold the header kept flipping between sizes.
    const handleScroll = () => {
      const y = window.scrollY;
      setIsScrolled((was) => (was ? y > 8 : y > 40));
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
  const headerHidden = isHeaderHidden && !isMobileMenuOpen && !showSearchDropdown && !mobileSearchOpen;

  // Close the + menu when clicking anywhere outside the header.
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!showSearchDropdown) return;
    const onAway = (e: Event) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setShowSearchDropdown(false);
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onAway);
    document.addEventListener('focusin', onAway);
    return () => {
      document.removeEventListener('mousedown', onAway);
      document.removeEventListener('focusin', onAway);
    };
  }, [showSearchDropdown]);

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
        setMobileSearchOpen(false);
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    // from the store: on the first render `theme` is still the default, not the saved one
    document.documentElement.classList.toggle('dark', useAppStore.getState().theme === 'dark');
  }, [theme]);

  const isFullScreen = currentMatchedTool?.fullScreen;
  const activeHref = activeNavHref(pathname, !!currentMatchedTool);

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

  if (PORTFOLIO_PATH.test(pathname)) {
    return (
      <main>
        <ErrorBoundary>{children}</ErrorBoundary>
        <CookieConsent />
      </main>
    );
  }

  return (
    <div className={`min-h-screen flex flex-col transition-colors duration-300 bg-transparent overflow-x-clip ${isFullScreen ? 'h-screen overflow-hidden' : ''}`}>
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
              <button
                type="button"
                onClick={openMobileSearch}
                className="md:hidden w-9 h-9 rounded-full bg-ft-purple text-white flex items-center justify-center"
                aria-label="Search tools"
                aria-expanded={mobileSearchOpen}
              >
                <Search className="w-4 h-4" />
              </button>

              <form
                onSubmit={handleSearch}
                role="search"
                className={
                  mobileSearchOpen
                    ? 'absolute inset-0 z-30 flex items-center gap-2 px-4 bg-white dark:bg-[#050505] md:relative md:inset-auto md:z-auto md:block md:px-0 md:bg-transparent md:dark:bg-transparent md:w-full md:max-w-[40vw]'
                    : `relative hidden md:block w-full transition-[max-width] duration-300 ${showSearchDropdown ? 'max-w-[40vw]' : 'max-w-[300px]'}`
                }
              >
                <div className="relative z-20 flex-1">
                <input
                  ref={navInputRef}
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  placeholder={showSearchDropdown ? 'Type a tool name, or describe what you need' : `Search ${toolRegistry.length}+ tools`}
                  value={navSearch}
                  onChange={(e) => typeSearch(e.target.value)}
                  onKeyDown={onSearchKey}
                  onFocus={() => {
                    setShowSearchDropdown(true);
                    setIsMobileMenuOpen(false);
                  }}
                  onClick={() => setShowSearchDropdown(true)}
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={showSearchDropdown}
                  aria-controls={SEARCH_LIST_ID}
                  aria-activedescendant={activeResult >= 0 ? searchOptionId(activeResult) : undefined}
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
                </div>
                {mobileSearchOpen && (
                  <button
                    type="button"
                    onClick={closeSearch}
                    className="relative z-20 md:hidden shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-white/5"
                    aria-label="Close search"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </form>
            </div>

            {/* Center: logo */}
            <HeaderLogo merged={pathname !== '/'} />

            {/* Right: services, browse, menu */}
            <div className="flex items-center justify-end gap-2 sm:gap-3">
              <a
                href="/services"
                aria-current={activeHref === '/services' ? 'page' : undefined}
                className="hidden sm:inline-flex px-5 py-2 rounded-full border border-gray-200 dark:border-white/15 aria-[current=page]:border-gray-900 dark:aria-[current=page]:border-white bg-white dark:bg-transparent text-gray-900 dark:text-white text-sm hover:border-gray-900 dark:hover:border-white transition-colors"
              >
                Services
              </a>
              <a
                href="/tools"
                className="hidden sm:inline-flex px-5 py-2 rounded-full bg-ft-purple text-white text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Browse tools
              </a>
              <button
                type="button"
                onClick={toggleTheme}
                className="w-10 h-10 rounded-full flex items-center justify-center text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
              >
                {theme === 'dark' ? <Sun className="w-5 h-5" strokeWidth={1.5} /> : <Moon className="w-5 h-5" strokeWidth={1.5} />}
              </button>
              <button
                onClick={() => {
                  closeSearch();
                  setIsMobileMenuOpen(!isMobileMenuOpen);
                }}
                className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
                aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isMobileMenuOpen}
              >
                <MenuIcon variant={MENU_ICON} open={isMobileMenuOpen} />
              </button>
            </div>
          </div>

          {showSearchDropdown && (
            <SearchPanel
              query={navSearch}
              tools={panelTools}
              outcome={outcome}
              active={activeResult}
              onActive={setActiveResult}
              onExample={(text) => {
                typeSearch(text);
                navInputRef.current?.focus();
              }}
              onClose={closeSearch}
            />
          )}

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
                    {NAV_LINKS.map((item) => (
                      <a
                        key={item.href}
                        href={item.href}
                        onClick={() => setIsMobileMenuOpen(false)}
                        aria-current={item.href === activeHref ? 'page' : undefined}
                        className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-2xl font-medium tracking-[-0.03em] text-gray-900 dark:text-white transition-colors ${
                          item.href === activeHref ? 'bg-ft-lavender dark:bg-white/10' : 'hover:bg-ft-mist dark:hover:bg-white/5'
                        }`}
                      >
                        {item.label}
                        {item.href === activeHref && <span aria-hidden="true" className="w-2.5 h-2.5 bg-ft-orange" />}
                      </a>
                    ))}
                  </nav>
                  <div className="mt-2 pt-3 px-3 pb-1 border-t border-gray-100 dark:border-white/10 flex items-center gap-3 text-gray-500">
                    <a href="#" aria-label="Twitter" className="hover:text-gray-900 dark:hover:text-white"><Twitter className="w-4 h-4" /></a>
                    <a href="https://www.github.com/ttejas123" aria-label="GitHub" className="hover:text-gray-900 dark:hover:text-white"><Github className="w-4 h-4" /></a>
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
        </ErrorBoundary>
      </main>

      {!isFullScreen && <SiteFooter activeHref={activeHref} />}
      <CommandPalette />
      <ToastContainer />
      <CookieConsent />

      {/* Floating Discovery Button */}
      {/* <AnimatePresence>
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
      </AnimatePresence> */}
    </div>
  );
};
