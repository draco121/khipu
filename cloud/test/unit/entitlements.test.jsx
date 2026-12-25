import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { getEntitlements } from '../../src/lib/entitlements.js';
import { signInWithEmailPassword } from '../../src/auth.js';
import TeamsView from '../../src/components/TeamsView.jsx';
import DreamView from '../../src/components/DreamView.jsx';
import DevicesView from '../../src/components/DevicesView.jsx';
import ConnectDeviceDrawer from '../../src/components/ConnectDeviceDrawer.jsx';

describe('Plan entitlement gating', () => {
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    window.localStorage.clear();
    const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const p = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 }));
    const jwt = `${h}.${p}.sig`;
    globalThis.fetch = vi.fn().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({ uid: 'u1', email: 'dev@acme.dev', displayName: 'Dev', idToken: jwt, refreshToken: 'rt_1' }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/orgs')) {
        return new Response(JSON.stringify({ orgs: [] }), { status: 200 });
      }
      if (s.includes('/api/v1/dream/config')) {
        return new Response(
          JSON.stringify({
            config: { enabled: true, mode: 'managed', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', acpAgent: 'agy', byokProvider: 'openai', schedule: 'daily', inboxThreshold: 12 },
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
        return new Response(
          JSON.stringify({ runs: [], monthlyRunsUsed: 0, monthlyQuota: 0 }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('getEntitlements returns accurate limits for free, pro, plus, team, and missing accounts', () => {
    const free = getEntitlements(null);
    expect(free.plan).toBe('free');
    expect(free.label).toBe('Starter');
    expect(free.maxDevices).toBe(2);
    expect(free.unlimitedDevices).toBe(false);
    expect(free.maxBundles).toBe(0);
    expect(free.unlimitedMemories).toBe(true);
    expect(free.managedDream).toBe(false);
    expect(free.frontierDream).toBe(false);
    expect(free.teams).toBe(false);
    expect(free.nextPlanLabel).toBe('Pro');

    const starterAlias = getEntitlements({ plan: 'starter' });
    expect(starterAlias.plan).toBe('free');
    expect(starterAlias.label).toBe('Starter');

    const unknown = getEntitlements({ plan: 'enterprise_invalid' });
    expect(unknown.plan).toBe('free');

    const pro = getEntitlements({ plan: 'pro' });
    expect(pro.maxDevices).toBe(25);
    expect(pro.unlimitedDevices).toBe(false);
    expect(pro.maxBundles).toBe(0);
    expect(pro.unlimitedMemories).toBe(true);
    expect(pro.managedDream).toBe(true);
    expect(pro.frontierDream).toBe(false);
    expect(pro.teams).toBe(false);
    expect(pro.nextPlanLabel).toBe('Plus');

    const plus = getEntitlements({ plan: 'plus' });
    expect(plus.label).toBe('Plus');
    expect(plus.maxDevices).toBe(0);
    expect(plus.unlimitedDevices).toBe(true);
    expect(plus.maxBundles).toBe(0);
    expect(plus.unlimitedMemories).toBe(true);
    expect(plus.managedDream).toBe(true);
    expect(plus.frontierDream).toBe(true);
    expect(plus.teams).toBe(false);
    expect(plus.nextPlanLabel).toBeNull();

    const team = getEntitlements({ plan: 'team' });
    expect(team.maxDevices).toBe(50);
    expect(team.maxBundles).toBe(0);
    expect(team.unlimitedMemories).toBe(true);
    expect(team.managedDream).toBe(true);
    expect(team.frontierDream).toBe(true);
    expect(team.teams).toBe(true);
    expect(team.nextPlanLabel).toBeNull();
  });

  it('TeamsView locks creation on free and pro, and unlocks on team', async () => {
    const onUpgrade = vi.fn();
    const user = { uid: 'u1', email: 'dev@acme.dev', getIdToken: async () => 'tok' };

    const { rerender } = render(
      <TeamsView user={user} account={{ plan: 'free' }} onUpgrade={onUpgrade} ensureSignedIn={vi.fn()} onNotice={vi.fn()} onError={vi.fn()} onCopy={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText('Teams requires the Team plan')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /create team/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /new team/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /unlock with team plan/i }));
    expect(onUpgrade).toHaveBeenCalledTimes(1);

    rerender(
      <TeamsView user={user} account={{ plan: 'pro' }} onUpgrade={onUpgrade} ensureSignedIn={vi.fn()} onNotice={vi.fn()} onError={vi.fn()} onCopy={vi.fn()} />
    );
    await waitFor(() => {
      expect(screen.getByText('Teams requires the Team plan')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: /create team/i })).toBeNull();

    rerender(
      <TeamsView user={user} account={{ plan: 'team' }} onUpgrade={onUpgrade} ensureSignedIn={vi.fn()} onNotice={vi.fn()} onError={vi.fn()} onCopy={vi.fn()} />
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create team/i })).toBeTruthy();
    });
  });

  it('DreamView hides managed model picker & sample test on free and renders locked card', async () => {
    await signInWithEmailPassword('dev@acme.dev', 'password123');
    const onUpgrade = vi.fn();
    render(<DreamView showNotice={vi.fn()} setErrorMsg={vi.fn()} onUpgrade={onUpgrade} />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /managed/i })).toBeTruthy();
    });
    const managedTab = screen.getByRole('tab', { name: /managed/i });
    fireEvent.mouseDown(managedTab);
    fireEvent.click(managedTab);

    await waitFor(() => {
      expect(screen.getByText('Managed Cloud AI requires Pro or Plus')).toBeTruthy();
    });
    expect(screen.queryByText('Llama 3.3')).toBeNull();
    expect(screen.queryByRole('button', { name: /run sample test/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /unlock with pro/i }));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });

  it('DevicesView locks device creation at free quota limits and unlocks on pro', () => {
    const onUpgrade = vi.fn();
    const devices = [
      { id: 'd1', name: 'Laptop 1', platform: 'linux-x86_64', keyFingerprint: '0123456789abcdef', status: 'active', hasPqcKey: true, adkReady: true },
      { id: 'd2', name: 'Laptop 2', platform: 'macos-aarch64', keyFingerprint: 'fedcba9876543210', status: 'active', hasPqcKey: true, adkReady: false },
    ];

    const { rerender } = render(
      <DevicesView
        devices={devices}
        account={{ plan: 'free', maxDevices: 2 }}
        isLoading={false}
        deviceLastSync={() => null}
        confirmDeleteId=""
        setConfirmDeleteId={vi.fn()}
        onConnectDevice={vi.fn()}
        onUpgrade={onUpgrade}
        onSetDeviceStatus={vi.fn()}
        onRenameDevice={vi.fn()}
        onDeleteDevice={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /^connect device$/i })).toBeNull();
    expect(screen.getByRole('button', { name: /device limit \(2\/2\)/i })).toBeTruthy();
    expect(screen.getByText('ADK ready')).toBeTruthy();
    expect(screen.getByText('Awaiting ADK sync')).toBeTruthy();

    rerender(
      <DevicesView
        devices={devices}
        account={{ plan: 'pro', maxDevices: 10 }}
        isLoading={false}
        deviceLastSync={() => null}
        confirmDeleteId=""
        setConfirmDeleteId={vi.fn()}
        onConnectDevice={vi.fn()}
        onUpgrade={onUpgrade}
        onSetDeviceStatus={vi.fn()}
        onRenameDevice={vi.fn()}
        onDeleteDevice={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /connect device/i })).toBeTruthy();
  });

  it('ConnectDeviceDrawer hides CLI/manual tabs when device quota is reached', () => {
    const onUpgrade = vi.fn();
    render(
      <ConnectDeviceDrawer
        open={true}
        onOpenChange={vi.fn()}
        origin="https://vigill.dev"
        account={{ plan: 'free', maxDevices: 2 }}
        activeDeviceCount={2}
        onUpgrade={onUpgrade}
        onCopy={vi.fn()}
      />
    );

    expect(screen.getByText(/Active device limit reached \(2 \/ 2 on Starter\)/i)).toBeTruthy();
    expect(screen.queryByRole('tab', { name: /manual key/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /seamless login/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /upgrade to pro/i }));
    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });
});
