import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Menu,
  Search,
  X,
} from 'lucide-react';
import { VigillLogo } from '../VigillLogo.jsx';
import { PUBLIC_NAV_ITEMS } from '../gemini/PublicNavbar.jsx';
import { ThemeToggle } from '../gemini/ThemeToggle.jsx';
import { Badge } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';
import { Input } from '../ui/Input.jsx';
import { Sheet, SheetContent } from '../ui/Sheet.jsx';
import { ShaderBanner } from '../shaders/ShaderBanner.jsx';
import { DOC_GROUPS, DOC_ORDER, getDocPages } from '../../lib/docsContent.js';

function CodeBlock({ block, blockId, copiedId, onCopy }) {
  const isCopied = copiedId === blockId;
  return (
    <div className="rounded-inner border border-border bg-surface-low overflow-hidden my-4">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-border/70 bg-surface/60">
        <span className="font-mono text-[0.7188rem] font-medium text-muted-foreground">
          {block.label}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onCopy(blockId, block.code)}
          className="h-7 px-2.5 text-[0.7188rem]"
        >
          {isCopied ? (
            <>
              <Check size={12} strokeWidth={2.2} className="text-ok" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </Button>
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 text-[0.8125rem] font-mono leading-[1.6] text-foreground whitespace-pre-wrap break-words">
        <code>{block.code}</code>
      </pre>
    </div>
  );
}

export default function DocsApp({
  slug = 'quickstart',
  origin = 'https://vigill.dev',
  user,
  onNavigate,
  copiedId,
  onCopy,
}) {
  const [query, setQuery] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [localCopied, setLocalCopied] = useState(null);
  const searchRef = useRef(null);

  const pages = useMemo(() => getDocPages(origin), [origin]);
  const activeSlug = pages[slug] ? slug : 'quickstart';
  const doc = pages[activeSlug];

  const handleCopy = (id, text) => {
    if (onCopy) {
      onCopy(id, text);
      return;
    }
    navigator.clipboard?.writeText(text).catch(() => {});
    setLocalCopied(id);
    window.setTimeout(() => setLocalCopied(null), 1800);
  };
  const effectiveCopied = copiedId ?? localCopied;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeSlug]);

  useEffect(() => {
    const onKey = (e) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return DOC_GROUPS;
    return DOC_GROUPS.map((group) => ({
      ...group,
      slugs: group.slugs.filter((s) => {
        const p = pages[s];
        if (!p) return false;
        const hay = [
          p.title,
          p.summary,
          p.group,
          ...p.sections.flatMap((sec) => [
            sec.heading,
            ...(sec.body || []),
            ...(sec.table?.rows.flat() || []),
          ]),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(normalizedQuery);
      }),
    })).filter((g) => g.slugs.length > 0);
  }, [normalizedQuery, pages]);

  const idx = DOC_ORDER.indexOf(activeSlug);
  const prevDoc = idx > 0 ? pages[DOC_ORDER[idx - 1]] : null;
  const nextDoc = idx >= 0 && idx < DOC_ORDER.length - 1 ? pages[DOC_ORDER[idx + 1]] : null;

  const sidebarNav = (
    <div className="space-y-6">
      <div className="relative">
        <Search
          size={14}
          strokeWidth={1.9}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
          aria-hidden="true"
        />
        <Input
          ref={searchRef}
          type="search"
          aria-label="Search documentation"
          placeholder="Search docs... (/)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-10 rounded-full pl-9 pr-9 text-[0.8125rem]"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-surface transition-colors ease-m3 motion-reduce:transition-none cursor-pointer"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>

      <nav aria-label="Documentation" className="space-y-5">
        {filteredGroups.length === 0 ? (
          <p className="text-[0.8125rem] text-muted-foreground px-3">
            No pages match &ldquo;{query}&rdquo;.
          </p>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              <div className="px-3 pb-1 text-[0.75rem] font-medium text-foreground">
                {group.title}
              </div>
              <ul className="space-y-0.5">
                {group.slugs.map((s) => {
                  const p = pages[s];
                  const active = s === activeSlug;
                  return (
                    <li key={s}>
                      <a
                        href={`/docs/${s}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={(e) => {
                          setMobileNavOpen(false);
                          onNavigate?.('docs', e, s);
                        }}
                        className={`flex items-center gap-2.5 rounded-full px-3.5 py-1.5 text-[0.8438rem] transition-colors ease-m3 motion-reduce:transition-none ${
                          active
                            ? 'bg-primary-container text-on-primary-container font-medium'
                            : 'text-muted-foreground hover:text-foreground hover:bg-surface'
                        }`}
                      >
                        <span>{p.title}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <a className="skip-link" href="#docs-content">
        Skip to documentation
      </a>

      {/* Aligned Translucent Pill Header (matches PublicNavbar 65px height, radii, and tokens) */}
      <header className="fixed top-0 inset-x-0 z-40 border-b border-border/70 bg-background/88 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Open documentation menu"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
            </Button>
            <a
              href="/docs"
              onClick={(e) => onNavigate?.('docs', e, 'quickstart')}
              className="group inline-flex items-center gap-2.5 text-[1.125rem] font-medium tracking-[-0.02em] text-foreground shrink-0"
            >
              <VigillLogo
                size={26}
                className="transition-transform duration-200 ease-m3 motion-reduce:transition-none motion-reduce:transform-none group-hover:scale-105"
              />
              <span>Vigill</span>
              <Badge variant="accent">Docs</Badge>
            </a>
          </div>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-1 rounded-full bg-surface-low/80 backdrop-blur-md border border-border/60 p-1"
          >
            {PUBLIC_NAV_ITEMS.map((item) => (
              <a
                key={item.id}
                href={item.href}
                onClick={(e) => onNavigate?.(item.route, e)}
                className="relative rounded-full px-3 lg:px-4 py-1.5 text-[0.8438rem] font-medium text-muted-foreground hover:text-foreground transition-colors duration-200 ease-m3 motion-reduce:transition-none"
              >
                <span className="relative z-10">{item.label}</span>
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
            <a
              href="/"
              onClick={(e) => onNavigate?.('landing', e)}
              title="Back to Vigill main site"
              className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-surface-low/80 px-3 lg:px-3.5 py-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground hover:border-border transition-colors ease-m3 motion-reduce:transition-none"
            >
              <span>Home</span>
              <ExternalLink size={13} strokeWidth={1.8} aria-hidden="true" />
            </a>
            <ThemeToggle size="sm" />
            {!user && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onNavigate?.('app-home')}
                className="hidden sm:inline-flex"
              >
                Sign in
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => onNavigate?.('app-home')}
              className="hidden sm:inline-flex"
            >
              <span>{user ? 'Open app' : 'Start free'}</span>
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" title="Vigill Docs" className="max-w-[18.75rem]">
          <div className="space-y-6">
            {sidebarNav}
            <div className="border-t border-border/60 pt-4 flex flex-col gap-1">
              {PUBLIC_NAV_ITEMS.map((item) => (
                <a
                  key={item.id}
                  href={item.href}
                  onClick={(e) => {
                    setMobileNavOpen(false);
                    onNavigate?.(item.route, e);
                  }}
                  className="rounded-full px-4 py-2.5 text-[0.9375rem] font-medium text-muted-foreground hover:text-foreground hover:bg-surface transition-colors ease-m3 motion-reduce:transition-none"
                >
                  {item.label}
                </a>
              ))}
              <a
                href="/blog"
                onClick={(e) => {
                  setMobileNavOpen(false);
                  onNavigate?.('blog', e);
                }}
                className="rounded-full px-4 py-2.5 text-[0.9375rem] font-medium text-muted-foreground hover:text-foreground hover:bg-surface transition-colors ease-m3 motion-reduce:transition-none"
              >
                Blog
              </a>
              <div className="mt-3 pt-3 border-t border-border/60">
                <a
                  href="/"
                  onClick={(e) => {
                    setMobileNavOpen(false);
                    onNavigate?.('landing', e);
                  }}
                  title="Back to Vigill main site"
                  className="flex items-center justify-between rounded-full px-4 py-2.5 text-[0.9375rem] font-medium text-muted-foreground hover:bg-surface hover:text-foreground transition-colors ease-m3 motion-reduce:transition-none"
                >
                  <span>Home</span>
                  <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
                </a>
              </div>
              <div className="mt-4 pt-4 border-t border-border/60 flex flex-col gap-2">
                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onNavigate?.('app-home');
                  }}
                >
                  {user ? 'Open dashboard' : 'Start free'}
                </Button>
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Aligned ASCII Shader Banner (same shader language as Features, Blog & Support) */}
      <ShaderBanner
        shaderId="ascii"
        calmValue={0.36}
        className="pt-24 pb-10 sm:pt-28 sm:pb-12 border-b border-border/60"
        innerClassName="max-w-[90rem] px-5 sm:px-8"
      >
        <div className="max-w-[46.25rem] lg:ml-[17.5rem] xl:ml-[18.5rem] space-y-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[0.8125rem] text-foreground/75">
            <a
              href="/docs"
              onClick={(e) => onNavigate?.('docs', e, 'quickstart')}
              className="hover:text-foreground transition-colors ease-m3 motion-reduce:transition-none"
            >
              Docs
            </a>
            <span aria-hidden="true">/</span>
            <span className="text-foreground">{doc.group}</span>
          </nav>
          <h1 className="text-[clamp(2rem,3.6vw,2.8rem)] font-medium leading-[1.08] tracking-[-0.03em] text-foreground">
            {doc.title}
          </h1>
          <p className="text-[1.0312rem] leading-[1.6] text-foreground/85 max-w-[60ch]">
            {doc.summary}
          </p>
        </div>
      </ShaderBanner>

      {/* 3-Column Documentation Layout */}
      <div className="mx-auto w-full max-w-[90rem] flex-1 grid grid-cols-1 lg:grid-cols-[15.5rem_minmax(0,1fr)] xl:grid-cols-[15.5rem_minmax(0,1fr)_13.75rem] gap-8 lg:gap-12 px-5 sm:px-8 py-10 sm:py-12">
        {/* Left Navigation Sidebar */}
        <aside className="hidden lg:block sticky top-24 self-start max-h-[calc(100vh-7.5rem)] overflow-y-auto pr-2">
          {sidebarNav}
        </aside>

        {/* Main Reading Column */}
        <main id="docs-content" className="min-w-0 max-w-[46.25rem]">
          <div key={activeSlug} className="space-y-12 animate-route-in motion-reduce:animate-none">
          {doc.sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-24 space-y-3.5">
              <h2 className="text-[1.3125rem] font-medium tracking-[-0.02em] text-foreground">
                {section.heading}
              </h2>
              {section.body?.map((p) => (
                <p key={p} className="text-[0.9688rem] leading-[1.68] text-muted-foreground max-w-[68ch]">
                  {p}
                </p>
              ))}
              {section.codeBlocks?.map((block, bIdx) => (
                <CodeBlock
                  key={`${section.id}-${bIdx}`}
                  block={block}
                  blockId={`doc-${activeSlug}-${section.id}-${bIdx}`}
                  copiedId={effectiveCopied}
                  onCopy={handleCopy}
                />
              ))}
              {section.table && (
                <div className="overflow-x-auto rounded-inner border border-border bg-surface-low my-4">
                  <table className="w-full min-w-[32.5rem] text-left border-collapse text-[0.8438rem]">
                    <thead>
                      <tr className="border-b border-border bg-surface/60">
                        {section.table.headers.map((h) => (
                          <th
                            key={h}
                            className="py-3 px-4 text-[0.75rem] font-medium text-muted-foreground"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {section.table.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`py-3 px-4 align-top leading-relaxed ${
                                cIdx === 0
                                  ? 'font-mono text-[0.7812rem] text-foreground whitespace-nowrap'
                                  : 'text-muted-foreground'
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {section.callout && (
                <div
                  className={`rounded-control border px-4 py-3.5 text-[0.875rem] leading-relaxed ${
                    section.callout.tone === 'ok'
                      ? 'border-ok/30 bg-ok-soft text-foreground'
                      : 'border-primary/30 bg-primary-container/40 text-foreground'
                  }`}
                >
                  {section.callout.text}
                </div>
              )}
            </section>
          ))}

          {/* Prev / Next Navigation */}
          <nav
            aria-label="Pagination"
            className="mt-14 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-border pt-8"
          >
            {prevDoc ? (
              <a
                href={`/docs/${prevDoc.slug}`}
                onClick={(e) => onNavigate?.('docs', e, prevDoc.slug)}
                className="flex flex-col gap-1 rounded-card border border-border bg-surface-low p-5 hover:border-primary/50 hover:bg-surface transition-colors ease-m3 motion-reduce:transition-none"
              >
                <span className="inline-flex items-center gap-1 font-mono text-[0.6875rem] uppercase text-muted-foreground">
                  <ArrowLeft size={12} aria-hidden="true" />
                  <span>Previous</span>
                </span>
                <span className="text-[0.9375rem] font-medium text-foreground">{prevDoc.title}</span>
              </a>
            ) : (
              <div />
            )}
            {nextDoc && (
              <a
                href={`/docs/${nextDoc.slug}`}
                onClick={(e) => onNavigate?.('docs', e, nextDoc.slug)}
                className="flex flex-col items-end gap-1 rounded-card border border-border bg-surface-low p-5 hover:border-primary/50 hover:bg-surface transition-colors ease-m3 motion-reduce:transition-none text-right"
              >
                <span className="inline-flex items-center gap-1 font-mono text-[0.6875rem] uppercase text-muted-foreground">
                  <span>Next</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </span>
                <span className="text-[0.9375rem] font-medium text-foreground">{nextDoc.title}</span>
              </a>
            )}
          </nav>
          </div>
        </main>

        {/* Right "On this page" TOC using Vigill's knotted-cord rail */}
        <aside className="hidden xl:block sticky top-24 self-start">
          <div className="font-mono text-[0.7188rem] font-medium uppercase tracking-[0.06em] text-muted-foreground mb-3 pl-2">
            On this page
          </div>
          <ul className="cord-line space-y-2.5 text-[0.8125rem]">
            {doc.sections.map((section) => (
              <li key={section.id} className="relative flex items-start gap-2.5 pl-1.5">
                <span
                  aria-hidden="true"
                  className="relative z-10 mt-1.5 h-3 w-3 shrink-0 rounded-full border border-border bg-background inline-flex items-center justify-center"
                >
                  <span className="h-1 w-1 rounded-full bg-primary" />
                </span>
                <a
                  href={`#${section.id}`}
                  className="text-muted-foreground hover:text-foreground transition-colors ease-m3 motion-reduce:transition-none leading-snug"
                >
                  {section.heading}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
