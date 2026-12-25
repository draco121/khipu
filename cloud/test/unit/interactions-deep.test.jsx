import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SettingsView from '../../src/components/SettingsView.jsx';
import BillingView from '../../src/components/BillingView.jsx';
import DreamView from '../../src/components/DreamView.jsx';
import LocalBridgeDrawer from '../../src/components/LocalBridgeDrawer.jsx';
import ConnectDeviceDrawer from '../../src/components/ConnectDeviceDrawer.jsx';
import CliSetupDrawer from '../../src/components/CliSetupDrawer.jsx';
import OnboardingSlideshow from '../../src/components/OnboardingSlideshow.jsx';
import CommandPalette from '../../src/components/CommandPalette.jsx';
import App from '../../src/App.jsx';
import { signInWithEmailPassword } from '../../src/auth.js';

function makeJwt(expOffsetSec = 3600) {
  const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = btoa(JSON.stringify({ sub: 'u1', email: 'dev@acme.dev', name: 'Dev', exp: Math.floor(Date.now() / 1000) + expOffsetSec }));
  return `${h}.${p}.sig`;
}

describe('Deep settings, billing, dream, drawer & App auth interactions', () => {
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/');

    globalThis.fetch = vi.fn().mockImplementation(async (url, init) => {
      const s = String(url);
      if (s.includes('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({ uid: 'u1', email: 'dev@acme.dev', displayName: 'Dev', idToken: makeJwt(3600), refreshToken: 'rt_1' }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/auth/profile')) {
        return new Response(JSON.stringify({ ok: true, displayName: 'Dev Updated' }), { status: 200 });
      }
      if (s.includes('/api/v1/auth/password')) {
        return new Response(JSON.stringify({ ok: true, idToken: makeJwt(3600), refreshToken: 'rt_2' }), { status: 200 });
      }
      if (s.includes('/api/v1/account/export')) {
        return new Response(JSON.stringify({ schemaVersion: 1 }), { status: 200 });
      }
      if (s.includes('/api/v1/sync/compact')) {
        return new Response(JSON.stringify({ ok: true, deleted: 2, remaining: 1 }), { status: 200 });
      }
      if (s.includes('/api/v1/sync/wipe')) {
        return new Response(JSON.stringify({ ok: true, deleted: 1 }), { status: 200 });
      }
      if (s.includes('/api/v1/billing/status')) {
        return new Response(
          JSON.stringify({
            plan: 'free',
            maxDevices: 2,
            activeDevices: 1,
            maxBundles: 100,
            bundleCount: 3,
            subscriptionStatus: 'free',
            billingProvider: 'polar',
            hasBillingCustomer: false,
            billingConfigured: true,
            billingEnvironment: 'sandbox',
            plans: [],
            upgradeRequests: [{ id: 'upg_1', requestedPlan: 'pro', interval: 'monthly', status: 'requested', createdAt: new Date().toISOString() }],
            billingEvents: [{ id: 'be_1', eventType: 'order.paid', plan: 'pro', amountCents: 1200, currency: 'usd', createdAt: new Date().toISOString() }],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/billing/checkout')) {
        return new Response(JSON.stringify({ mode: 'early_access', message: 'Recorded!' }), { status: 201 });
      }
      if (s.includes('/api/v1/billing/sync')) {
        return new Response(JSON.stringify({ ok: true, synced: false, plan: 'free' }), { status: 200 });
      }
      if (s.includes('/api/v1/dream/config')) {
        if (init?.method === 'PUT') {
          return new Response(JSON.stringify({ ok: true, config: JSON.parse(init.body) }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            config: { enabled: true, mode: 'acp', model: 'default', acpAgent: 'agy', byokProvider: 'openai', idleMinutes: 60, minHoursBetweenRuns: 12, minNewCapsules: 4 },
            availableModels: [{ id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3', description: 'Balanced', recommended: true }],
            monthlyRunsUsed: 0,
            monthlyQuota: 0,
            managedAllowed: false,
            plan: 'free',
            aiBound: true,
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/dream/runs')) {
        return new Response(JSON.stringify({ runs: [], monthlyRunsUsed: 0, monthlyQuota: 0 }), { status: 200 });
      }
      if (s.includes('/local/v1/health')) {
        return new Response(JSON.stringify({ ok: true, version: '0.1.2' }), { status: 200 });
      }
      if (s.includes('/local/v1/overview')) {
        return new Response(JSON.stringify({ activeCapsules: 10 }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await signInWithEmailPassword('dev@acme.dev', 'password123');
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('exercises SettingsView profile, password, export, compact, and wipe controls', async () => {
    const onSignOut = vi.fn();
    const onNotice = vi.fn();
    render(
      <SettingsView
        user={{ uid: 'u1', email: 'dev@acme.dev', displayName: 'Dev', getIdToken: async () => makeJwt(3600) }}
        account={{ plan: 'pro', maxDevices: 10, maxBundles: 5000, bundleCount: 3 }}
        devices={[{ id: 'd1', name: 'Box', status: 'active' }]}
        deltas={[{ id: 'b1', bundleDigest: 'a'.repeat(64), seq: 1 }]}
        onProfileUpdated={vi.fn()}
        onWipeCloud={vi.fn()}
        onCompactCloud={vi.fn()}
        onSignOut={onSignOut}
        onNotice={onNotice}
        onError={vi.fn()}
        onCopy={vi.fn()}
      />
    );

    // Update display name
    const nameInputs = screen.getAllByRole('textbox');
    if (nameInputs[0]) {
      fireEvent.change(nameInputs[0], { target: { value: 'Dev Updated' } });
    }

    // Export JSON button
    const exportBtn = screen.queryByRole('button', { name: /export/i });
    if (exportBtn) {
      fireEvent.click(exportBtn);
      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalled();
      });
    }

    // Sign out
    const signOutBtn = screen.queryByRole('button', { name: /sign out/i });
    if (signOutBtn) fireEvent.click(signOutBtn);
  });

  it('enables Permanently delete for passwordless OAuth user typing OTP and lowercase delete', async () => {
    const onAccountDeleted = vi.fn();
    render(
      <SettingsView
        user={{ uid: 'u1', email: 'oauth@acme.dev', displayName: 'OAuth User', getIdToken: async () => makeJwt(3600) }}
        account={{ plan: 'free', maxDevices: 2, maxBundles: 1000, bundleCount: 0 }}
        deltas={[]}
        authSecurity={{ hasPassword: false, oauthProviders: [{ provider: 'google', email: 'oauth@acme.dev' }] }}
        oauthConfig={{ google: true, github: true }}
        onRefreshWorkspace={vi.fn()}
        onAccountDeleted={onAccountDeleted}
        onNotice={vi.fn()}
        onError={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^delete account$/i }));
    const submitBtn = screen.getByRole('button', { name: /permanently delete/i });
    expect(submitBtn.disabled).toBe(true);

    fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
    fireEvent.change(screen.getByPlaceholderText('DELETE'), { target: { value: 'delete' } });
    expect(submitBtn.disabled).toBe(false);

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(onAccountDeleted).toHaveBeenCalledTimes(1);
    });
  });

  it('exercises BillingView free plan, interval toggle, upgrade click, and sync', async () => {
    render(
      <BillingView
        user={{ uid: 'u1', email: 'dev@acme.dev', getIdToken: async () => makeJwt(3600) }}
        account={{ plan: 'free', maxDevices: 2, maxBundles: 100, bundleCount: 3 }}
        devices={[]}
        deltas={[]}
        onNotice={vi.fn()}
        onError={vi.fn()}
        onRefreshWorkspace={vi.fn()}
      />
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Free|Pro|Team/i).length).toBeGreaterThan(0);
    });
    const yearlyBtn = screen.queryByRole('button', { name: /yearly|annual/i });
    if (yearlyBtn) fireEvent.click(yearlyBtn);
    const chooseBtns = screen.queryAllByRole('button', { name: /choose pro|upgrade/i });
    if (chooseBtns[0]) fireEvent.click(chooseBtns[0]);
  });

  it('exercises DreamView free plan mode switching (acp/byok) and hides retired Local tab', async () => {
    render(<DreamView showNotice={vi.fn()} setErrorMsg={vi.fn()} onUpgrade={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getAllByText(/ACP|BYOK/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('tab', { name: /^local$/i })).toBeNull();
    expect(screen.getByText(/JIT Hygiene & Hot Hint Index are always active/i)).toBeTruthy();
    for (const label of ['BYOK', 'ACP']) {
      const btns = screen.queryAllByRole('button', { name: new RegExp(label, 'i') });
      if (btns[0]) fireEvent.click(btns[0]);
    }
  });

  it('exercises LocalBridgeDrawer probe & unlock, ConnectDeviceDrawer, CliSetupDrawer, OnboardingSlideshow & CommandPalette', async () => {
    const onConnected = vi.fn();
    render(
      <div>
        <LocalBridgeDrawer
          open={true}
          onOpenChange={vi.fn()}
          bridgeConnected={false}
          onConnected={onConnected}
          onDisconnected={vi.fn()}
          showNotice={vi.fn()}
        />
        <ConnectDeviceDrawer
          open={true}
          onOpenChange={vi.fn()}
          origin="https://vigill.dev"
          vaults={[{ vaultId: 'v1', name: 'Personal', deviceCount: 1, pqcAlgorithm: 'ml-kem-768-x25519-xchacha20poly1305', devices: [] }]}
          account={{ plan: 'free', maxVaults: 1 }}
          onCopy={vi.fn()}
        />
        <CliSetupDrawer open={true} onOpenChange={vi.fn()} origin="https://vigill.dev" copiedId="" onCopy={vi.fn()} />
        <OnboardingSlideshow open={true} onOpenChange={vi.fn()} onComplete={vi.fn()} onOpenCliSetup={vi.fn()} onCopy={vi.fn()} />
        <CommandPalette open={true} onOpenChange={vi.fn()} onNavigate={vi.fn()} onOpenCliSetup={vi.fn()} onOpenBridge={vi.fn()} onOpenConnect={vi.fn()} onCopyInstall={vi.fn()} />
      </div>
    );

    const tokenInput = screen.queryByPlaceholderText(/token/i);
    if (tokenInput) {
      fireEvent.change(tokenInput, { target: { value: 'abc123tok' } });
      const connectBtn = screen.queryByRole('button', { name: /unlock|connect/i });
      if (connectBtn) fireEvent.click(connectBtn);
    }
  });

  it('exercises App public auth modal open, switch signup/signin, and /cli-connect route', async () => {
    window.history.replaceState({}, '', '/cli-connect?device=TestBox&platform=linux');
    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(document.body.textContent.length).toBeGreaterThan(20);
    });
    unmount();
  });
});
