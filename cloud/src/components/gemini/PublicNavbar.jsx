import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ExternalLink, Menu } from 'lucide-react';
import { Button } from '../ui/Button.jsx';
import { Sheet, SheetContent } from '../ui/Sheet.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';
import { VigillLogo } from '../VigillLogo.jsx';
import { trackEvent } from '../../lib/analytics.js';
import { EXPRESSIVE_SPRING, prefersReducedMotion } from '../../lib/motion.js';
import { prefetchPublicRoute } from '../../lib/routePrefetch.js';

export const PUBLIC_NAV_ITEMS = [
  { id: 'features', label: 'Features', href: '/features', route: 'features' },
  { id: 'benchmarks', label: 'Benchmarks', href: '/benchmarks', route: 'benchmarks' },
  { id: 'pricing', label: 'Pricing', href: '/pricing', route: 'pricing' },
  { id: 'support', label: 'Support', href: '/support', route: 'support' },
  { id: 'about', label: 'About', href: '/about', route: 'about' },
];

export function PublicNavbar({
  route = 'landing',
  user,
  onNavigate,
  onOpenConsole,
}) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  function handleNavClick(item, e) {
    setMobileOpen(false);
    if (item.route) {
      onNavigate?.(item.route, e);
      return;
    }
    if (item.section) {
      e.preventDefault();
      if (route === 'landing') {
        const target = document.getElementById(item.section);
        target?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      } else {
        onNavigate?.('landing');
        window.setTimeout(() => {
          document.getElementById(item.section)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        }, 120);
      }
    }
  }

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-40 transition-[background-color,border-color,backdrop-filter] duration-300 ease-m3 motion-reduce:transition-none ${
          scrolled
            ? 'bg-background/88 backdrop-blur-xl border-b border-border/70'
            : 'bg-gradient-to-b from-background/72 to-transparent border-b border-transparent'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-[80rem] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
            </Button>
            <a
              href="/"
              onClick={(e) => onNavigate?.('landing', e)}
              className="group inline-flex items-center gap-2.5 text-[1.125rem] font-medium tracking-[-0.02em] text-foreground shrink-0"
            >
              <VigillLogo
                size={26}
                className="transition-transform duration-200 ease-m3 motion-reduce:transition-none motion-reduce:transform-none group-hover:scale-105"
              />
              <span>Vigill</span>
            </a>
          </div>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-1 rounded-full bg-surface-low/80 backdrop-blur-md border border-border/60 p-1"
          >
            {PUBLIC_NAV_ITEMS.map((item) => {
              const active = Boolean(item.route && route === item.route);
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => handleNavClick(item, e)}
                  onPointerEnter={() => prefetchPublicRoute(item.route)}
                  onFocus={() => prefetchPublicRoute(item.route)}
                  className={`relative rounded-full px-3 lg:px-4 py-1.5 text-[0.8438rem] font-medium transition-colors duration-200 ease-m3 motion-reduce:transition-none ${
                    active
                      ? 'text-on-primary-container'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="public-nav-pill"
                      transition={EXPRESSIVE_SPRING}
                      className="absolute inset-0 -z-10 rounded-full bg-primary-container"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
            <a
              href="/docs"
              onClick={(e) => onNavigate?.('docs', e, 'quickstart')}
              onPointerEnter={() => prefetchPublicRoute('docs')}
              onFocus={() => prefetchPublicRoute('docs')}
              title="Open Vigill Docs app"
              className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-surface-low/80 px-3 lg:px-3.5 py-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground hover:border-border transition-colors duration-200 ease-m3 motion-reduce:transition-none"
            >
              <span>Docs</span>
              <ExternalLink size={13} strokeWidth={1.8} aria-hidden="true" />
            </a>
            <ThemeToggle size="sm" />
            {!user && (
              <Button
                variant={scrolled ? 'ghost' : 'tonal'}
                size="sm"
                onClick={() => onOpenConsole?.()}
                className="hidden sm:inline-flex"
              >
                Sign in
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                trackEvent('cta_clicked', { location: 'navbar' });
                onOpenConsole?.();
              }}
              className="hidden sm:inline-flex"
            >
              <span>{user ? 'Open app' : 'Start free'}</span>
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent title="Vigill" side="left" className="max-w-[18.75rem]">
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            <a
              href="/"
              aria-current={route === 'landing' ? 'page' : undefined}
              onClick={(e) => {
                setMobileOpen(false);
                onNavigate?.('landing', e);
              }}
              className={`rounded-full px-4 py-2.5 text-[0.9375rem] font-medium transition-colors ${
                route === 'landing'
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-foreground hover:bg-surface'
              }`}
            >
              Home
            </a>
            {PUBLIC_NAV_ITEMS.map((item) => {
              const active = Boolean(item.route && route === item.route);
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => handleNavClick(item, e)}
                  onPointerEnter={() => prefetchPublicRoute(item.route)}
                  onFocus={() => prefetchPublicRoute(item.route)}
                  className={`rounded-full px-4 py-2.5 text-[0.9375rem] font-medium transition-colors ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
            <a
              href="/blog"
              aria-current={route === 'blog' ? 'page' : undefined}
              onClick={(e) => {
                setMobileOpen(false);
                onNavigate?.('blog', e);
              }}
              className={`rounded-full px-4 py-2.5 text-[0.9375rem] font-medium transition-colors ${
                route === 'blog'
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-muted-foreground hover:bg-surface hover:text-foreground'
              }`}
            >
              Blog
            </a>
            <div className="mt-3 pt-3 border-t border-border/60">
              <a
                href="/docs"
                onClick={(e) => {
                  setMobileOpen(false);
                  onNavigate?.('docs', e, 'quickstart');
                }}
                title="Open Vigill Docs app"
                className="flex items-center justify-between rounded-full px-4 py-2.5 text-[0.9375rem] font-medium text-muted-foreground hover:bg-surface hover:text-foreground transition-colors"
              >
                <span>Docs</span>
                <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
              </a>
            </div>
            <div className="mt-4 pt-4 border-t border-border/60 flex flex-col gap-2">
              <Button
                variant="primary"
                size="md"
                className="w-full"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenConsole?.();
                }}
              >
                {user ? 'Open dashboard' : 'Start free'}
              </Button>
            </div>
          </nav>
        </SheetContent>
      </Sheet>
    </>
  );
}
