import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  LogOut,
  Mail,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  completeWorkSsoIfPresent,
  getWorkToken,
  onWorkAuthChanged,
  signInWorkWithPassword,
  signOutWorkUser,
  startWorkSso,
} from './workAuth.js';
import { VigillLogo } from './components/VigillLogo.jsx';
import { Button } from './components/ui/Button.jsx';
import { Badge } from './components/ui/Badge.jsx';
import { Field, Input, PasswordInput } from './components/ui/Input.jsx';
import { Sheet, SheetContent } from './components/ui/Sheet.jsx';
import { ThemeToggle } from './components/gemini/ThemeToggle.jsx';

const MailboxView = lazy(() => import('./components/MailboxView.jsx'));
const AdminView = lazy(() => import('./components/AdminView.jsx'));
const AnalyticsView = lazy(() => import('./components/AnalyticsView.jsx'));

function parseWorkRoute() {
  const p = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
  if (p === '/admin' || p.startsWith('/admin/') || p === '/app/admin') return 'admin';
  if (p === '/analytics' || p.startsWith('/analytics/') || p === '/app/analytics') return 'analytics';
  return 'mail';
}

function pathForWorkRoute(route) {
  if (route === 'admin') return '/admin';
  if (route === 'analytics') return '/analytics';
  return '/mail';
}

const WORK_TITLES = {
  mail: 'Mail | Vigill Work',
  admin: 'Admin Portal | Vigill Work',
  analytics: 'UX Analytics | Vigill Work',
};

export default function WorkApp() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [ssoExchanging, setSsoExchanging] = useState(() => {
    if (typeof window === 'undefined') return false;
    const p = new URLSearchParams(window.location.search);
    return Boolean(p.get('work_code') || p.get('work_error'));
  });
  const [ssoOrigin, setSsoOrigin] = useState('https://vigill.dev');

  const [route, setRoute] = useState(() => parseWorkRoute());
  const [unreadCount, setUnreadCount] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [banner, setBanner] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const showNotice = useCallback((text, tone = 'ok') => {
    setBanner({ text, tone });
  }, []);

  useEffect(() => {
    if (!banner) return undefined;
    const t = window.setTimeout(() => setBanner(null), 4200);
    return () => window.clearTimeout(t);
  }, [banner]);

  useEffect(() => {
    document.title = WORK_TITLES[route] || 'Vigill Work';
  }, [route]);

  useEffect(() => {
    const onPop = () => setRoute(parseWorkRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    fetch('/api/v1/work/auth/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg?.ssoOrigin) setSsoOrigin(String(cfg.ssoOrigin));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    completeWorkSsoIfPresent()
      .then((ssoUser) => {
        if (active && ssoUser) setUser(ssoUser);
      })
      .catch((err) => {
        if (active) setErrorMsg(err?.message || 'Could not complete SSO sign-in.');
      })
      .finally(() => {
        if (active) setSsoExchanging(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsub = onWorkAuthChanged((u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Poll unread inbox badge lightly when signed in on non-mail routes
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    const fetchUnread = async () => {
      try {
        const token = await getWorkToken();
        const res = await fetch('/api/v1/mailbox/messages?folder=inbox&limit=1', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (!cancelled && json?.counts) {
          setUnreadCount(Number(json.counts.inboxUnread || 0));
        }
      } catch {
        // ignore background unread check
      }
    };
    fetchUnread();
    const timer = window.setInterval(fetchUnread, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user]);

  const navigate = useCallback((nextRoute, e) => {
    if (e) e.preventDefault();
    setMobileMenuOpen(false);
    setRoute(nextRoute);
    const nextPath = pathForWorkRoute(nextRoute);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  async function handlePasswordLogin(e) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await signInWorkWithPassword(email, password);
      setPassword('');
    } catch (err) {
      setErrorMsg(err?.message || 'Could not sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    await signOutWorkUser();
    setUnreadCount(0);
  }

  const navItems = useMemo(
    () => [
      { id: 'mail', label: 'Mail', icon: Mail, count: unreadCount > 0 ? unreadCount : undefined },
      { id: 'admin', label: 'Admin Portal', icon: Activity },
      { id: 'analytics', label: 'UX Analytics', icon: BarChart3 },
    ],
    [unreadCount]
  );

  if (!authReady || ssoExchanging) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground px-5">
        <div className="flex items-center gap-3 text-[0.875rem] text-muted-foreground">
          <VigillLogo size={24} className="text-foreground" />
          <span>{ssoExchanging ? 'Completing operator sign-in…' : 'Loading Vigill Work…'}</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-background text-foreground">
        <header className="mx-auto flex w-full max-w-[78rem] items-center justify-between px-5 sm:px-8 py-5">
          <div className="inline-flex items-center gap-2.5 text-[1rem] font-medium text-foreground">
            <VigillLogo size={24} className="text-foreground" />
            <span>Vigill Work</span>
            <Badge variant="default">Operator</Badge>
          </div>
          <div className="flex items-center gap-2.5">
            <a
              href={ssoOrigin}
              className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <span>vigill.dev</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
            <ThemeToggle size="sm" />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-5 py-10">
          <section className="w-full max-w-[26rem] rounded-card border border-border/70 bg-surface-low p-7 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <h1 className="text-[1.4375rem] font-medium tracking-[-0.03em] text-foreground">
                Sign in to Vigill Work
              </h1>
              <p className="text-[0.875rem] text-muted-foreground">
                Personal @vigill.dev mailbox, user administration, and first-party UX analytics.
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-control border border-destructive/25 bg-destructive-soft px-3.5 py-2.5 text-[0.8125rem] font-medium text-destructive"
              >
                {errorMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="w-full justify-center"
                onClick={() => startWorkSso('google', ssoOrigin)}
              >
                <ShieldCheck size={16} aria-hidden="true" />
                <span>Continue with Google SSO</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full justify-center"
                onClick={() => startWorkSso('github', ssoOrigin)}
              >
                <ShieldCheck size={16} aria-hidden="true" />
                <span>Continue with GitHub SSO</span>
              </Button>
            </div>

            <div className="flex items-center gap-3 text-[0.75rem] text-muted-foreground">
              <div className="h-px flex-1 bg-border/70" />
              <span>or operator password</span>
              <div className="h-px flex-1 bg-border/70" />
            </div>

            <form onSubmit={handlePasswordLogin} className="space-y-3.5">
              <Field label="Operator email">
                <Input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="hello@vigill.dev"
                />
              </Field>
              <Field label="Password">
                <PasswordInput
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                />
              </Field>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={submitting || !email.trim() || !password}
              >
                <span>{submitting ? 'Signing in…' : 'Sign in'}</span>
              </Button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  const sidebarContent = (
    <div
      className={`flex h-full flex-col justify-between ${
        sidebarCollapsed ? 'p-2.5 items-center' : 'p-3.5'
      }`}
    >
      <div className="space-y-5 w-full">
        <div
          className={`flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between px-2'
          } gap-2 pt-1`}
        >
          <a
            href="/mail"
            onClick={(e) => navigate('mail', e)}
            className="inline-flex items-center gap-2.5 text-[1rem] font-medium text-foreground"
            title="Vigill Work"
          >
            <VigillLogo size={24} className="text-foreground shrink-0" />
            {!sidebarCollapsed && <span>Vigill Work</span>}
          </a>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
            >
              <PanelLeftClose size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface text-foreground hover:bg-surface-high transition-colors cursor-pointer"
            >
              <PanelLeftOpen size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        )}

        <nav className="flex flex-col gap-1" aria-label="Work navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <a
                key={item.id}
                href={pathForWorkRoute(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.label}
                onClick={(e) => navigate(item.id, e)}
                className={`flex h-10 items-center ${
                  sidebarCollapsed ? 'w-10 mx-auto justify-center px-0' : 'justify-between px-3.5'
                } rounded-full text-[0.8438rem] font-medium transition-colors ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-muted-foreground hover:bg-surface hover:text-foreground'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon size={16} strokeWidth={active ? 2 : 1.75} aria-hidden="true" />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {!sidebarCollapsed && typeof item.count === 'number' && (
                  <span className="rounded-full bg-primary px-2 py-0.5 font-mono text-[0.6875rem] font-semibold text-primary-foreground tabular-nums">
                    {item.count}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
      </div>

      <div className="space-y-1 border-t border-border/50 pt-3 w-full">
        {!sidebarCollapsed && (
          <a
            href={ssoOrigin}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 items-center justify-between rounded-full px-3 text-[0.8125rem] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors"
          >
            <span>Open vigill.dev</span>
            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
          </a>
        )}

        <div
          className={`mt-2 pt-3 border-t border-border/50 flex items-center ${
            sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2 px-2'
          }`}
        >
          <ThemeToggle size="sm" />
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-[0.75rem] font-medium text-foreground">{user.email}</div>
            </div>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
          >
            <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-foreground">
      <aside
        className={`hidden lg:block shrink-0 bg-surface-low border-r border-border/60 sticky top-0 h-screen transition-[width] duration-[250ms] ease-m3 motion-reduce:transition-none ${
          sidebarCollapsed ? 'w-[4.25rem]' : 'w-[15.75rem]'
        }`}
      >
        {sidebarContent}
      </aside>

      <header className="flex lg:hidden h-14 items-center justify-between border-b border-border/60 px-4 bg-surface-low sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open workspace navigation"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
          </Button>
          <a
            href="/mail"
            onClick={(e) => navigate('mail', e)}
            className="inline-flex items-center gap-2 text-[0.9375rem] font-medium text-foreground"
          >
            <VigillLogo size={22} className="text-foreground" />
            <span>Vigill Work</span>
          </a>
        </div>
        <ThemeToggle size="sm" />
      </header>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" title="Work navigation" bare>
          {sidebarContent}
        </SheetContent>
      </Sheet>

      <main id="main" className="flex-1 min-w-0 flex flex-col">
        <div
          className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[min(380px,calc(100vw-40px))] flex-col gap-2"
          aria-live="polite"
        >
          {errorMsg && (
            <div
              role="alert"
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-inner border border-destructive/25 bg-destructive-soft px-4 py-3 text-[0.8125rem] font-medium text-foreground"
            >
              <span className="inline-flex items-start gap-2.5">
                <AlertTriangle
                  size={15}
                  strokeWidth={2.2}
                  className="mt-0.5 shrink-0 text-destructive"
                  aria-hidden="true"
                />
                <span>{errorMsg}</span>
              </span>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setErrorMsg(null)}
                className="shrink-0 text-foreground hover:text-destructive cursor-pointer"
              >
                <X size={14} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          )}
          {banner && (
            <div
              role="status"
              className="pointer-events-auto flex items-center justify-between gap-3 rounded-inner border border-border/60 bg-surface-low px-4 py-3 text-[0.8125rem] font-medium text-foreground"
            >
              <span className="inline-flex items-start gap-2.5">
                <CheckCircle2
                  size={15}
                  strokeWidth={2.2}
                  className={`mt-0.5 shrink-0 ${banner.tone === 'warn' ? 'text-warn' : 'text-ok'}`}
                  aria-hidden="true"
                />
                <span>{banner.text}</span>
              </span>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setBanner(null)}
                className="text-foreground hover:text-primary cursor-pointer"
              >
                <X size={14} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <Suspense
          fallback={
            <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-8 text-[0.875rem] text-muted-foreground">
              Loading view…
            </div>
          }
        >
          {route === 'mail' && (
            <MailboxView
              getToken={getWorkToken}
              showNotice={showNotice}
              setErrorMsg={setErrorMsg}
              onUnreadCountChange={setUnreadCount}
            />
          )}
          {route === 'admin' && (
            <AdminView
              getToken={getWorkToken}
              showNotice={showNotice}
              setErrorMsg={setErrorMsg}
              onOpenAnalytics={() => navigate('analytics')}
              onOpenMailbox={() => navigate('mail')}
            />
          )}
          {route === 'analytics' && (
            <AnalyticsView
              getToken={getWorkToken}
              showNotice={showNotice}
              setErrorMsg={setErrorMsg}
              onOpenAdmin={() => navigate('admin')}
            />
          )}
        </Suspense>
      </main>
    </div>
  );
}
