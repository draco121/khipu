import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OverviewView from '../../src/components/OverviewView.jsx';
import MemoriesView from '../../src/components/MemoriesView.jsx';
import WorkstreamsView from '../../src/components/WorkstreamsView.jsx';
import DevicesView from '../../src/components/DevicesView.jsx';
import TeamsView from '../../src/components/TeamsView.jsx';
import SecurityView from '../../src/components/SecurityView.jsx';
import DreamView from '../../src/components/DreamView.jsx';
import BillingView from '../../src/components/BillingView.jsx';
import SettingsView from '../../src/components/SettingsView.jsx';
import CommandPalette from '../../src/components/CommandPalette.jsx';
import CliSetupDrawer from '../../src/components/CliSetupDrawer.jsx';
import ConnectDeviceDrawer from '../../src/components/ConnectDeviceDrawer.jsx';
import LocalBridgeDrawer from '../../src/components/LocalBridgeDrawer.jsx';
import OnboardingSlideshow from '../../src/components/OnboardingSlideshow.jsx';
import SpatialMemoryGraph from '../../src/components/SpatialMemoryGraph.jsx';
import App from '../../src/App.jsx';

const SAMPLE_ACCOUNT = {
  plan: 'pro',
  maxDevices: 10,
  maxBundles: 5000,
  maxVaults: 10,
  bundleCount: 12,
  subscriptionStatus: 'active',
};

const SAMPLE_DEVICES = [
  {
    id: 'dev_1',
    name: 'MacBook Pro',
    platform: 'macos-aarch64',
    keyFingerprint: '0123456789abcdef',
    status: 'active',
    lastSyncAt: new Date().toISOString(),
    vaultId: 'vlt_1',
    vaultName: 'Personal',
    pqcAlgorithm: 'ml-kem-768-x25519-xchacha20poly1305',
    hasPqcKey: true,
    telemetry: {
      cliVersion: '0.1.2',
      daemonRunning: true,
      harnesses: ['claude-code', 'cursor'],
      activeCapsules: 42,
      coldCapsules: 5,
      deadEndsCount: 3,
      astGreen: 20,
      astDrifted: 1,
      astOrphaned: 0,
      secretsScrubbed: 4,
      autoInvariants: 7,
      recallsTotal: 15,
      updatedAt: new Date().toISOString(),
    },
  },
];

const SAMPLE_VAULTS = [
  {
    vaultId: 'vlt_1',
    name: 'Personal',
    slug: 'personal',
    pqcAlgorithm: 'ml-kem-768-x25519-xchacha20poly1305',
    deviceCount: 1,
    devices: [],
  },
];

const SAMPLE_TELEMETRY = {
  hasTelemetry: true,
  harnesses: ['claude-code', 'cursor'],
  daemonOnlineCount: 1,
  activeCapsules: 42,
  coldCapsules: 5,
  deadEndsCount: 3,
  astGreen: 20,
  astDrifted: 1,
  astOrphaned: 0,
  secretsScrubbed: 4,
  autoInvariants: 7,
  recallsTotal: 15,
  updatedAt: new Date().toISOString(),
};

describe('Dashboard views, drawers & App shell', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/');

    globalThis.fetch = vi.fn().mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes('/api/v1/dream/config')) {
        return new Response(
          JSON.stringify({
            config: { enabled: true, mode: 'managed', model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', acpAgent: 'agy', byokProvider: 'openai', idleMinutes: 60, minHoursBetweenRuns: 12, minNewCapsules: 4 },
            availableModels: [{ id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3', description: 'Balanced', recommended: true }],
            monthlyRunsUsed: 2,
            monthlyQuota: 500,
            managedAllowed: true,
            plan: 'pro',
            aiBound: true,
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/dream/runs')) {
        return new Response(
          JSON.stringify({ runs: [], monthlyRunsUsed: 2, monthlyQuota: 500 }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/billing/status') || s.includes('/api/v1/billing/plans')) {
        return new Response(
          JSON.stringify({
            plan: 'pro',
            maxDevices: 10,
            activeDevices: 1,
            maxBundles: 5000,
            bundleCount: 12,
            subscriptionStatus: 'active',
            billingProvider: 'polar',
            billingConfigured: true,
            billingEnvironment: 'sandbox',
            plans: [],
            upgradeRequests: [],
            billingEvents: [],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/orgs')) {
        return new Response(JSON.stringify({ orgs: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 });
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('renders OverviewView, MemoriesView, WorkstreamsView, and SpatialMemoryGraph', () => {
    const noop = vi.fn();
    render(
      <div>
        <OverviewView
          account={SAMPLE_ACCOUNT}
          devices={SAMPLE_DEVICES}
          deltas={[]}
          telemetrySummary={SAMPLE_TELEMETRY}
          recentDreamRuns={[]}
          activeDeviceCount={1}
          totalEvents={10}
          fingerprintToName={{ '0123456789abcdef': 'MacBook Pro' }}
          onSwitchMode={noop}
          onNavigate={noop}
          onConnectDevice={noop}
          onOpenCliSetup={noop}
          onRefresh={noop}
          copiedId=""
          bridgeConnected={false}
          bridgeOverview={null}
          onOpenBridge={noop}
          onTriggerLocalSync={noop}
          onCopy={noop}
        />
        <MemoriesView
          bridgeConnected={false}
          onOpenBridge={noop}
          showNotice={noop}
          setErrorMsg={noop}
        />
        <WorkstreamsView
          bridgeConnected={false}
          onOpenBridge={noop}
          showNotice={noop}
          setErrorMsg={noop}
          onCopy={noop}
        />
        <SpatialMemoryGraph
          devices={SAMPLE_DEVICES}
          deltas={[]}
          localMemories={[
            { id: '1', title: 'WAL mode', kind: 'decision', trustTier: 't1', tags: ['db'] },
            { id: '2', title: 'Outbox pattern', kind: 'fact', trustTier: 't0', tags: ['db'] },
          ]}
          activeDeviceCount={1}
          totalEvents={2}
          onConnectDevice={noop}
          onOpenCliSetup={noop}
          onSwitchToOverview={noop}
          onSwitchToLog={noop}
          onRefresh={noop}
        />
      </div>
    );
    expect(screen.getAllByText(/42/).length).toBeGreaterThan(0);
    expect(screen.getByText('Recalls served')).toBeTruthy();
    expect(screen.getByText('Context freshness')).toBeTruthy();
    expect(screen.getByText('How Vigill protects your context')).toBeTruthy();
  });

  it('renders DevicesView, TeamsView, SecurityView, DreamView, BillingView, and SettingsView', async () => {
    const noop = vi.fn();
    render(
      <div>
        <DevicesView
          devices={SAMPLE_DEVICES}
          vaults={SAMPLE_VAULTS}
          account={SAMPLE_ACCOUNT}
          isLoading={false}
          deviceLastSync={(d) => d.lastSyncAt}
          confirmDeleteId=""
          setConfirmDeleteId={noop}
          onConnectDevice={noop}
          onCreateVault={noop}
          onUpgrade={noop}
          onSetDeviceStatus={noop}
          onRenameDevice={noop}
          onDeleteDevice={noop}
        />
        <TeamsView
          user={{ uid: 'u1', email: 'dev@acme.dev', getIdToken: async () => 'tok' }}
          ensureSignedIn={noop}
          onNotice={noop}
          onError={noop}
          copiedId=""
          onCopy={noop}
        />
        <SecurityView copiedId="" onCopy={noop} />
        <DreamView showNotice={noop} setErrorMsg={noop} onUpgrade={noop} />
        <BillingView
          account={SAMPLE_ACCOUNT}
          devices={SAMPLE_DEVICES}
          deltas={[]}
          showNotice={noop}
          setErrorMsg={noop}
          onRefreshWorkspace={noop}
        />
        <SettingsView
          user={{ uid: 'u1', email: 'dev@acme.dev', displayName: 'Dev' }}
          account={SAMPLE_ACCOUNT}
          devices={SAMPLE_DEVICES}
          deltas={[]}
          onProfileUpdated={noop}
          onWipeCloud={noop}
          onCompactCloud={noop}
          onSignOut={noop}
          showNotice={noop}
          setErrorMsg={noop}
          onCopy={noop}
        />
      </div>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/MacBook Pro/i).length).toBeGreaterThan(0);
    });

    const centeredContainers = document.querySelectorAll('.mx-auto.w-full.max-w-\\[85rem\\]');
    expect(centeredContainers.length).toBeGreaterThanOrEqual(6);
    expect(document.querySelectorAll('table, [role="table"]').length).toBe(0);
  });

  it('renders drawers, CommandPalette, OnboardingSlideshow, and public App shell', () => {
    const noop = vi.fn();
    render(
      <div>
        <CliSetupDrawer open={true} onOpenChange={noop} origin="https://vigill.dev" copiedId="" onCopy={noop} />
        <ConnectDeviceDrawer open={true} onOpenChange={noop} origin="https://vigill.dev" vaults={SAMPLE_VAULTS} account={SAMPLE_ACCOUNT} onCopy={noop} />
        <LocalBridgeDrawer open={true} onOpenChange={noop} bridgeConnected={false} onConnected={noop} onDisconnected={noop} showNotice={noop} />
        <CommandPalette open={true} onOpenChange={noop} onNavigate={noop} onOpenCliSetup={noop} onOpenBridge={noop} onOpenConnect={noop} onCopyInstall={noop} />
        <OnboardingSlideshow open={true} onOpenChange={noop} onComplete={noop} onOpenCliSetup={noop} onCopy={noop} />
      </div>
    );
    expect(screen.getAllByText(/Connect|Bridge|CLI/i).length).toBeGreaterThan(0);

    // Mount App at public landing route
    window.history.replaceState({}, '', '/');
    render(<App />);
    expect(screen.getAllByText(/Vigill/i).length).toBeGreaterThan(0);
  });
});
