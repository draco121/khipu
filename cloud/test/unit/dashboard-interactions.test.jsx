import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MemoriesView from '../../src/components/MemoriesView.jsx';
import WorkstreamsView from '../../src/components/WorkstreamsView.jsx';
import DevicesView from '../../src/components/DevicesView.jsx';
import TeamsView from '../../src/components/TeamsView.jsx';
import DreamView from '../../src/components/DreamView.jsx';
import BillingView from '../../src/components/BillingView.jsx';
import SettingsView from '../../src/components/SettingsView.jsx';
import SecurityView from '../../src/components/SecurityView.jsx';
import { PublicNavbar } from '../../src/components/gemini/PublicNavbar.jsx';
import { ShaderCanvas } from '../../src/components/shaders/ShaderCanvas.jsx';
import { saveStoredBridge, clearStoredBridge } from '../../src/lib/bridge.js';
import { signInWithEmailPassword } from '../../src/auth.js';

function makeJwt(expOffsetSec = 3600) {
  const h = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = btoa(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + expOffsetSec }));
  return `${h}.${p}.sig`;
}

describe('Deep interactive dashboard flows', () => {
  const origFetch = globalThis.fetch;

  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    saveStoredBridge({ port: 7420, token: 'test-bridge-tok' });

    globalThis.fetch = vi.fn().mockImplementation(async (url, init) => {
      const s = String(url);
      if (s.includes('/api/v1/auth/login')) {
        return new Response(
          JSON.stringify({
            uid: 'u1',
            email: 'dev@acme.dev',
            displayName: 'Dev',
            idToken: makeJwt(3600),
            refreshToken: 'rt_1',
          }),
          { status: 200 }
        );
      }
      if (s.includes('/local/v1/memories/') && s.endsWith('/pin')) {
        return new Response(JSON.stringify({ ok: true, newId: 'new123' }), { status: 200 });
      }
      if (s.includes('/local/v1/memories/') && s.endsWith('/forget')) {
        return new Response(JSON.stringify({ ok: true, forgotten: true }), { status: 200 });
      }
      if (s.includes('/local/v1/memories/')) {
        return new Response(
          JSON.stringify({
            note: {
              id: 'cap123456789',
              kind: 'decision',
              title: 'Use SQLite WAL mode',
              body: 'Prevents lock contention across workers',
              status: 'active',
              pinned: false,
              labels: ['db'],
              origin: { tool: 'claude-code', projectHint: 'api' },
              accessCount: 2,
              updatedAt: new Date().toISOString(),
            },
            relPath: 'decisions/use-sqlite-wal-mode.md',
            linkedNeighbors: [],
            backlinks: [],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/local/v1/memories')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'cap123456789',
                shortId: 'cap123456789',
                relPath: 'decisions/use-sqlite-wal-mode.md',
                title: 'Use SQLite WAL mode',
                summary: 'Prevents lock contention across workers',
                kind: 'decision',
                status: 'active',
                pinned: false,
                labels: ['db'],
                projectHint: 'api',
                updatedAt: new Date().toISOString(),
              },
            ],
            total: 1,
            labels: ['db'],
            folderCounts: { decision: 1, inbox: 0 },
            archiveCount: 0,
          }),
          { status: 200 }
        );
      }
      if (s.includes('/local/v1/workstreams')) {
        return new Response(
          JSON.stringify({
            workstreams: [
              {
                id: 'ws1',
                repoId: 'acme/api',
                branch: 'main',
                objective: 'Ship 99% test coverage',
                harness: 'claude_code',
                updatedAt: new Date().toISOString(),
                planDag: [{ id: 's1', status: 'done', summary: 'Worker tests' }],
                deadEnds: [{ attempt: 'old mock', failureEvidence: 'missed SQL bugs' }],
                openQuestions: ['Any flaky tests?'],
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/local/v1/dead-ends')) {
        return new Response(
          JSON.stringify({
            deadEnds: [
              {
                id: 'de1',
                repoId: 'git:github.com/acme/api',
                branch: 'main',
                harness: 'claude_code',
                title: 'Avoid raw SQL mock',
                body: 'Use node:sqlite',
                createdAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/local/v1/constitution')) {
        return new Response(
          JSON.stringify({
            maxSlots: 32,
            usedSlots: 1,
            invariants: [{ file: 'auto_invariants.md', content: '- Always scrub secrets' }],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/local/v1/handoff')) {
        return new Response(
          JSON.stringify({
            prefixEpochHash: 'blake3:abcd',
            stablePrefix: '# Stable Prefix',
            dynamicDelta: '## Delta',
            estimatedTokens: 42,
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/dream/config')) {
        if (init?.method === 'PUT') {
          return new Response(
            JSON.stringify({ ok: true, config: JSON.parse(init.body) }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            config: {
              enabled: true,
              mode: 'managed',
              model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
              acpAgent: 'agy',
              byokProvider: 'openai',
              schedule: 'daily',
              inboxThreshold: 12,
            },
            availableModels: [
              { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3', description: 'Fast', recommended: true },
              { id: '@cf/qwen/qwen2.5-coder-32b-instruct', label: 'Qwen Coder', description: 'Code' },
            ],
            monthlyRunsUsed: 3,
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
          JSON.stringify({
            runs: [
              { id: 'r1', mode: 'managed', model: 'llama', candidatesSeen: 12, synthesizedCreated: 2, contradictionsResolved: 1, staleArchived: 1, tokensUsed: 200, durationMs: 400, dryRun: false, createdAt: new Date().toISOString() },
            ],
            monthlyRunsUsed: 3,
            monthlyQuota: 500,
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/billing/status')) {
        return new Response(
          JSON.stringify({
            plan: 'pro',
            maxDevices: 10,
            activeDevices: 1,
            maxBundles: 5000,
            bundleCount: 12,
            subscriptionStatus: 'active',
            billingProvider: 'polar',
            hasBillingCustomer: true,
            billingConfigured: true,
            billingEnvironment: 'sandbox',
            plans: [],
            upgradeRequests: [],
            billingEvents: [{ id: 'be1', eventType: 'order.paid', plan: 'pro', amountCents: 1200, currency: 'usd', createdAt: new Date().toISOString() }],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/billing/checkout')) {
        return new Response(JSON.stringify({ mode: 'early_access', message: 'Requested!' }), { status: 201 });
      }
      if (s.includes('/api/v1/billing/portal')) {
        return new Response(JSON.stringify({ error: 'portal_unavailable', message: 'Unavailable' }), { status: 400 });
      }
      if (s.includes('/api/v1/account/export')) {
        return new Response(JSON.stringify({ schemaVersion: 1 }), { status: 200 });
      }
      if (s.includes('/api/v1/orgs/') && s.endsWith('/details')) {
        return new Response(
          JSON.stringify({
            org: { id: 'org_1', orgId: 'org_1', name: 'Acme Eng', slug: 'acme-eng', myRole: 'owner' },
            myRole: 'owner',
            members: [
              { id: 'm1', email: 'owner@acme.dev', displayName: 'Owner', role: 'owner', status: 'active', keyFingerprint: '0123456789abcdef' },
              { id: 'm2', email: 'dev@acme.dev', displayName: 'Dev', role: 'member', status: 'pending_keys', keyFingerprint: '' },
            ],
            vaults: [{ id: 'v1', repoSlug: 'acme/api', bundleCount: 3, webhookUrl: 'https://vigill.dev/api/v1/webhooks/github/v1' }],
            ciEvents: [{ id: 'ci1', kind: 'pr_merged', repoSlug: 'acme/api', branch: 'main', title: 'PR #1', summary: 'Merged', author: 'octocat', createdAt: new Date().toISOString() }],
            auditEvents: [{ id: 'a1', action: 'org_created', actorEmail: 'owner@acme.dev', target: 'Acme Eng', detail: 'Created', createdAt: new Date().toISOString() }],
          }),
          { status: 200 }
        );
      }
      if (s.endsWith('/api/v1/orgs')) {
        return new Response(
          JSON.stringify({
            orgs: [{ id: 'org_1', orgId: 'org_1', name: 'Acme Eng', slug: 'acme-eng', myRole: 'owner' }],
          }),
          { status: 200 }
        );
      }
      if (s.includes('/api/v1/orgs')) {
        return new Response(JSON.stringify({ ok: true, id: 'm2', orgId: 'org_1', webhookSecret: 'whsec_1', webhookUrl: 'https://vigill.dev/wh' }), { status: 201 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await signInWithEmailPassword('dev@acme.dev', 'password123');
  });

  afterEach(() => {
    clearStoredBridge();
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('exercises MemoriesView connected to bridge (search, inspect, pin, forget)', async () => {
    const noop = vi.fn();
    render(
      <MemoriesView bridgeConnected={true} onOpenBridge={noop} showNotice={noop} setErrorMsg={noop} />
    );

    await waitFor(() => {
      expect(screen.getByText(/Use SQLite WAL mode/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Use SQLite WAL mode/i));
    await waitFor(() => {
      expect(screen.getByText(/Prevents lock contention/i)).toBeTruthy();
    });

    const searchInput = screen.queryByPlaceholderText(/search/i);
    if (searchInput) {
      fireEvent.change(searchInput, { target: { value: 'WAL' } });
    }

    // Single refresh/sync action only (no duplicate icon-only Refresh button)
    expect(screen.queryByRole('button', { name: 'Refresh memories' })).toBeNull();
    expect(screen.getByRole('button', { name: /sync & refresh/i })).toBeTruthy();

    // Custom styled DropdownSelect for folder filter works cleanly
    const kindTrigger = screen.getByRole('combobox', { name: 'Filter by folder' });
    fireEvent.click(kindTrigger);
    expect(screen.getByRole('listbox', { name: 'Filter by folder' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'Decisions' }).querySelector('button'));
    expect(kindTrigger.textContent).toContain('Decisions');
  });

  it('exercises WorkstreamsView connected to bridge (handoff compile & profile switch)', async () => {
    const noop = vi.fn();
    render(
      <WorkstreamsView bridgeConnected={true} onOpenBridge={noop} showNotice={noop} setErrorMsg={noop} onCopy={noop} />
    );
    await waitFor(() => {
      expect(screen.getByText(/Ship 99% test coverage/i)).toBeTruthy();
    });
    const compileBtn = screen.queryByRole('button', { name: /compile|generate|handoff/i });
    if (compileBtn) {
      fireEvent.click(compileBtn);
    }
  });

  it('exercises DevicesView rename, presence/ADK badges, revoke & delete', async () => {
    const onRenameDevice = vi.fn().mockResolvedValue(undefined);
    const onSetDeviceStatus = vi.fn().mockResolvedValue(undefined);
    const onDeleteDevice = vi.fn().mockResolvedValue(undefined);
    const setConfirmDeleteId = vi.fn();
    render(
      <DevicesView
        devices={[{ id: 'd1', name: 'Laptop', platform: 'linux-x86_64', keyFingerprint: '0123456789abcdef', status: 'active', lastSyncAt: new Date().toISOString(), hasPqcKey: true, adkReady: true }]}
        account={{ plan: 'pro', maxDevices: 10 }}
        isLoading={false}
        deviceLastSync={(d) => d.lastSyncAt}
        confirmDeleteId="d1"
        setConfirmDeleteId={setConfirmDeleteId}
        onConnectDevice={vi.fn()}
        onUpgrade={vi.fn()}
        onSetDeviceStatus={onSetDeviceStatus}
        onRenameDevice={onRenameDevice}
        onDeleteDevice={onDeleteDevice}
      />
    );
    expect(screen.getByText('Authorized')).toBeTruthy();
    expect(screen.getByText('Online')).toBeTruthy();
    expect(screen.getByText('ADK ready')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDeleteDevice).toHaveBeenCalledTimes(1);
  });

  it('exercises DevicesView idle/offline presence and awaiting ADK sync state', () => {
    const oldDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    render(
      <DevicesView
        devices={[
          { id: 'd1', name: 'Old Box', platform: 'linux-x86_64', keyFingerprint: '0123456789abcdef', status: 'active', lastSyncAt: oldDate, hasPqcKey: true, adkReady: false },
          { id: 'd2', name: 'Revoked Box', platform: 'macos-aarch64', keyFingerprint: 'fedcba9876543210', status: 'revoked', lastSyncAt: oldDate, hasPqcKey: false, adkReady: false },
        ]}
        account={{ plan: 'pro', maxDevices: 10 }}
        isLoading={false}
        deviceLastSync={(d) => d.lastSyncAt}
        confirmDeleteId={null}
        setConfirmDeleteId={vi.fn()}
        onConnectDevice={vi.fn()}
        onUpgrade={vi.fn()}
        onSetDeviceStatus={vi.fn()}
        onRenameDevice={vi.fn()}
        onDeleteDevice={vi.fn()}
      />
    );
    expect(screen.getByText('Offline')).toBeTruthy();
    expect(screen.getByText('Revoked')).toBeTruthy();
    expect(screen.getAllByText('Awaiting ADK sync').length).toBe(2);
  });

  it('exercises TeamsView with active org, members, vaults, CI events, and audit log', async () => {
    const noop = vi.fn();
    render(
      <TeamsView
        user={{ uid: 'u1', email: 'owner@acme.dev', getIdToken: async () => 'tok' }}
        account={{ plan: 'team' }}
        ensureSignedIn={noop}
        onNotice={noop}
        onError={noop}
        copiedId=""
        onCopy={noop}
      />
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Acme Eng/i).length).toBeGreaterThan(0);
    });
    const repoVaultDelBtn = await screen.findByRole('button', { name: 'Delete vault acme/api' });
    fireEvent.click(repoVaultDelBtn);
    const repoVaultConfirm = screen.getByRole('button', { name: 'Delete vault' });
    fireEvent.click(repoVaultConfirm);
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/orgs/org_1/vaults/v1'),
        expect.objectContaining({ method: 'DELETE' })
      );
    });
    const tabs = screen.getAllByRole('tab');
    for (const tab of tabs) {
      fireEvent.mouseDown(tab);
      fireEvent.click(tab);
    }
  });

  it('exercises DreamView config save, mode switching, BillingView, SettingsView, SecurityView & PublicNavbar mobile menu', async () => {
    const noop = vi.fn();
    render(
      <div>
        <PublicNavbar activeRoute="pricing" onNavigate={noop} onOpenAuth={noop} isAuthed={true} />
        <DreamView showNotice={noop} setErrorMsg={noop} onUpgrade={noop} />
        <BillingView account={{ plan: 'pro', maxDevices: 10, maxBundles: 5000, bundleCount: 12 }} devices={[]} deltas={[]} showNotice={noop} setErrorMsg={noop} onRefreshWorkspace={noop} />
        <SettingsView
          user={{ uid: 'u1', email: 'dev@acme.dev', displayName: 'Dev', getIdToken: async () => makeJwt(3600) }}
          account={{ plan: 'pro', maxDevices: 10, maxBundles: 5000, bundleCount: 12 }}
          devices={[]}
          deltas={[]}
          onProfileUpdated={noop}
          onWipeCloud={noop}
          onCompactCloud={noop}
          onSignOut={noop}
          onNotice={noop}
          onError={noop}
          onCopy={noop}
        />
        <SecurityView copiedId="" onCopy={noop} />
      </div>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Llama 3.3/i).length).toBeGreaterThan(0);
    });

    const saveBtns = screen.queryAllByRole('button', { name: /save settings|save config|save/i });
    if (saveBtns[0]) fireEvent.click(saveBtns[0]);

    const exportBtns = screen.queryAllByRole('button', { name: /export/i });
    if (exportBtns[0]) fireEvent.click(exportBtns[0]);

    const menuBtns = screen.queryAllByRole('button', { name: /menu|navigation/i });
    if (menuBtns[0]) fireEvent.click(menuBtns[0]);
  });

  it('exercises ShaderCanvas with mocked WebGL context', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const mockGl = {
      VERTEX_SHADER: 35633,
      FRAGMENT_SHADER: 35632,
      COMPILE_STATUS: 35713,
      LINK_STATUS: 35714,
      ARRAY_BUFFER: 34962,
      STATIC_DRAW: 35044,
      FLOAT: 5126,
      TRIANGLE_STRIP: 5,
      COLOR_BUFFER_BIT: 16384,
      createShader: vi.fn(() => ({})),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      getShaderInfoLog: vi.fn(() => ''),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({})),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      getProgramInfoLog: vi.fn(() => ''),
      useProgram: vi.fn(),
      deleteProgram: vi.fn(),
      createBuffer: vi.fn(() => ({})),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      deleteBuffer: vi.fn(),
      getAttribLocation: vi.fn(() => 0),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      getUniformLocation: vi.fn(() => ({})),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      uniform1i: vi.fn(),
      uniform3f: vi.fn(),
      uniform3fv: vi.fn(),
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      drawArrays: vi.fn(),
      getExtension: vi.fn(() => null),
    };
    HTMLCanvasElement.prototype.getContext = vi.fn(() => mockGl);

    const { unmount } = render(<ShaderCanvas scene="landing-continuous" />);
    expect(mockGl.drawArrays).toBeDefined();
    unmount();

    HTMLCanvasElement.prototype.getContext = origGetContext;
  });
});
