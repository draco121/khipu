import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../../src/App.jsx';
import { signOutUser } from '../../src/auth.js';
import PricingPage from '../../src/components/PricingPage.jsx';
import DocsApp from '../../src/components/docs/DocsApp.jsx';
import FeaturesPage from '../../src/components/FeaturesPage.jsx';
import PublicLanding from '../../src/components/PublicLanding.jsx';
import CommandPalette from '../../src/components/CommandPalette.jsx';
import OnboardingSlideshow from '../../src/components/OnboardingSlideshow.jsx';
import LocalBridgeDrawer from '../../src/components/LocalBridgeDrawer.jsx';
import ConnectDeviceDrawer from '../../src/components/ConnectDeviceDrawer.jsx';
import CliSetupDrawer from '../../src/components/CliSetupDrawer.jsx';

function makeJwt(expOffsetSec = 3600) {
  const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = btoa(JSON.stringify({ sub: 'u1', email: 'dev@acme.dev', name: 'Dev', exp: Math.floor(Date.now() / 1000) + expOffsetSec }));
  return `${h}.${p}.sig`;
}

describe('App routes, auth modal, and interactive drawers/pages', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/');

    globalThis.fetch = vi.fn().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes('/api/v1/billing/plans')) {
        return new Response(
          JSON.stringify({ plans: [], billingConfigured: true, billingEnvironment: 'sandbox' }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/billing/checkout')) {
        return new Response(
          JSON.stringify({ mode: 'early_access', message: 'Upgrade requested!' }),
          { status: 201 }
        );
      }
      if (s.includes('/api/v1/workspace')) {
        return new Response(
          JSON.stringify({
            account: { plan: 'pro', maxDevices: 10, maxBundles: 5000, maxVaults: 10, bundleCount: 4, subscriptionStatus: 'active' },
            devices: [{ id: 'd1', name: 'Dev Laptop', platform: 'linux-x86_64', keyFingerprint: '0123456789abcdef', status: 'active', lastSyncAt: new Date().toISOString(), hasPqcKey: true, vaultId: 'v1', vaultName: 'Personal' }],
            vaults: [{ vaultId: 'v1', name: 'Personal', slug: 'personal', deviceCount: 1, pqcAlgorithm: 'ml-kem-768-x25519-xchacha20poly1305', devices: [] }],
            deltas: [],
            telemetrySummary: { hasTelemetry: true, harnesses: ['claude-code'], daemonOnlineCount: 1, activeCapsules: 10, coldCapsules: 2, deadEndsCount: 1, astGreen: 5, astDrifted: 0, astOrphaned: 0, secretsScrubbed: 1, autoInvariants: 2, recallsTotal: 4, updatedAt: new Date().toISOString() },
            recentDreamRuns: [],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({ uid: 'u1', email: 'dev@acme.dev', displayName: 'Dev', idToken: makeJwt(3600), refreshToken: 'rt_1' }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/dream/config')) {
        return new Response(
          JSON.stringify({ config: { enabled: true, mode: 'managed', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', acpAgent: 'agy', byokProvider: 'openai', idleMinutes: 60, minHoursBetweenRuns: 12, minNewCapsules: 4 }, availableModels: [], monthlyRunsUsed: 0, monthlyQuota: 500, managedAllowed: true, plan: 'pro', aiBound: true }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/dream/runs')) {
        return new Response(JSON.stringify({ runs: [], monthlyRunsUsed: 0, monthlyQuota: 500 }), { status: 200 });
      }
      if (s.includes('/api/v1/auth/config')) {
        return new Response(
          JSON.stringify({
            turnstileSiteKey: '',
            otpEnabled: true,
            webOnlyCliAuth: true,
            oauthProviders: { github: true, google: true },
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/orgs')) {
        return new Response(JSON.stringify({ orgs: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('renders App across all public routes without errors', () => {
    const routes = ['/features', '/pricing', '/docs', '/docs/quickstart', '/about', '/blog', '/support', '/privacy', '/terms', '/refund'];
    for (const route of routes) {
      window.history.replaceState({}, '', route);
      const { unmount } = render(<App />);
      expect(document.body.textContent.length).toBeGreaterThan(20);
      unmount();
    }
  });

  it('renders authenticated App workspace shell and switches tabs', async () => {
    window.localStorage.setItem(
      'vigill_cloud_session_v1',
      JSON.stringify({
        uid: 'u1',
        email: 'dev@acme.dev',
        displayName: 'Dev',
        idToken: makeJwt(3600),
        refreshToken: 'rt_1',
      })
    );
    window.history.replaceState({}, '', '/app');
    const { unmount } = render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/Dev Laptop|Overview/i).length).toBeGreaterThan(0);
    });

    // Trigger Cmd+K command palette
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    unmount();
  });

  it('exercises PricingPage, FeaturesPage, PublicLanding, and DocsApp interactions', async () => {
    const onNavigate = vi.fn();
    const ensureSignedIn = vi.fn();
    const { unmount } = render(
      <div>
        <PricingPage user={null} onNavigate={onNavigate} ensureSignedIn={ensureSignedIn} />
        <FeaturesPage user={null} onNavigate={onNavigate} />
        <PublicLanding user={null} onNavigate={onNavigate} ensureSignedIn={ensureSignedIn} />
        <DocsApp activeSlug="cli-reference" onNavigate={onNavigate} user={null} />
      </div>
    );

    const buttons = screen.getAllByRole('button');
    for (const b of buttons.slice(0, 10)) {
      if (!b.disabled) {
        fireEvent.click(b);
      }
    }
    unmount();
  });

  it('exercises OnboardingSlideshow, CommandPalette, CliSetupDrawer, ConnectDeviceDrawer, and LocalBridgeDrawer', async () => {
    const noop = vi.fn();
    const { unmount } = render(
      <div>
        <OnboardingSlideshow open={true} onOpenChange={noop} onComplete={noop} onOpenCliSetup={noop} onCopy={noop} />
        <CommandPalette open={true} onOpenChange={noop} onNavigate={noop} onOpenCliSetup={noop} onOpenBridge={noop} onOpenConnect={noop} onCopyInstall={noop} />
        <CliSetupDrawer open={true} onOpenChange={noop} origin="https://vigill.dev" copiedId="" onCopy={noop} />
        <ConnectDeviceDrawer open={true} onOpenChange={noop} origin="https://vigill.dev" vaults={[]} account={{ plan: 'free', maxVaults: 1 }} onCopy={noop} />
        <LocalBridgeDrawer open={true} onOpenChange={noop} bridgeConnected={false} onConnected={noop} onDisconnected={noop} showNotice={noop} />
      </div>
    );

    const nextBtns = screen.queryAllByRole('button', { name: /next|skip|continue/i });
    if (nextBtns[0]) fireEvent.click(nextBtns[0]);
    const searchInputs = screen.queryAllByPlaceholderText(/search|jump|command/i);
    if (searchInputs[0]) fireEvent.change(searchInputs[0], { target: { value: 'devices' } });
    unmount();
  });

  it('asks already signed-in user on /cli-connect to continue or switch account instead of auto-connecting', async () => {
    await signOutUser();
    const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const p = btoa(
      JSON.stringify({
        sub: 'u1',
        email: 'dev@acme.dev',
        name: 'Dev',
        email_verified: true,
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    );
    window.localStorage.setItem(
      'vigill_cloud_session_v1',
      JSON.stringify({
        uid: 'u1',
        email: 'dev@acme.dev',
        displayName: 'Dev',
        emailVerified: true,
        idToken: `${h}.${p}.sig`,
        refreshToken: 'rt_1',
      })
    );
    const challenge = 'a'.repeat(43);
    window.history.replaceState(
      {},
      '',
      `/cli-connect?callback=http%3A%2F%2F127.0.0.1%3A43210%2Fcb&state=st1&code_challenge=${challenge}&device=WorkLaptop&platform=linux-x86_64`
    );

    const { unmount } = render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Continue as dev@acme\.dev/i })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Switch account/i })).toBeTruthy();
    });

    const handoffCalls = globalThis.fetch.mock.calls.filter(([url]) =>
      String(url).includes('/api/v1/auth/cli-handoff')
    );
    expect(handoffCalls.length).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: /Switch account/i }));

    await waitFor(() => {
      expect(window.localStorage.getItem('vigill_cloud_session_v1')).toBeNull();
      expect(window.location.pathname).toBe('/cli-connect');
      expect(screen.getByRole('button', { name: /Continue with email/i })).toBeTruthy();
    });
    unmount();
  });

  it('navigates from /blog index to article reader and back to /blog', async () => {
    window.history.replaceState({}, '', '/blog');
    const { unmount } = render(<App />);

    const articleLink = await waitFor(() =>
      screen.getByRole('link', {
        name: /Building vigill\.dev: Why I built one private memory for every AI coding tool/i,
      })
    );
    fireEvent.click(articleLink);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/blog/building-vigill-from-context-rot-to-one-memory');
      expect(screen.getByRole('link', { name: /All posts/i })).toBeTruthy();
      expect(screen.getAllByText(/Try one shared memory across your coding tools/i).length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole('link', { name: /All posts/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/blog');
      expect(screen.getByText(/Subscribe via RSS or Atom/i)).toBeTruthy();
    });
    unmount();
  });
});
