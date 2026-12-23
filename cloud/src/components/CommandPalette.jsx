import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Copy,
  CreditCard,
  GitBranch,
  Laptop,
  LayoutGrid,
  List,
  Lock,
  Moon,
  Network,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  Users,
} from 'lucide-react';

export default function CommandPalette({
  open,
  onOpenChange,
  origin,
  devices,
  onNavigate,
  onSwitchOverviewMode,
  onConnectDevice,
  onOpenCliSetup,
  onOpenBridge,
  onRefresh,
  onCopy,
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const items = useMemo(() => {
    const base = [
      { id: 'nav-overview', group: 'Navigate', label: 'Overview', icon: LayoutGrid, run: () => { onNavigate('app-home'); onSwitchOverviewMode('command'); } },
      { id: 'nav-memories', group: 'Navigate', label: 'Local Memories', icon: Search, run: () => onNavigate('app-memories') },
      { id: 'nav-workstreams', group: 'Navigate', label: 'Workstreams & Dead Ends', icon: GitBranch, run: () => onNavigate('app-workstreams') },
      { id: 'nav-map', group: 'Navigate', label: '3D Memory Map', icon: Network, run: () => { onNavigate('app-home'); onSwitchOverviewMode('graph'); } },
      { id: 'nav-log', group: 'Navigate', label: 'Sync Activity Log', icon: List, run: () => { onNavigate('app-home'); onSwitchOverviewMode('log'); } },
      { id: 'nav-dream', group: 'Navigate', label: 'Dream Consolidation', icon: Moon, run: () => onNavigate('app-dream') },
      { id: 'nav-devices', group: 'Navigate', label: 'Devices & Key Sync', icon: Laptop, run: () => onNavigate('app-devices') },
      { id: 'nav-teams', group: 'Navigate', label: 'Team Vaults', icon: Users, run: () => onNavigate('app-teams') },
      { id: 'nav-security', group: 'Navigate', label: 'Security & DLP Rules', icon: ShieldCheck, run: () => onNavigate('app-security') },
      { id: 'nav-billing', group: 'Navigate', label: 'Billing & Usage', icon: CreditCard, run: () => onNavigate('app-billing') },
      { id: 'nav-settings', group: 'Navigate', label: 'Account Settings', icon: Settings, run: () => onNavigate('app-settings') },
      { id: 'act-bridge', group: 'Actions', label: 'Unlock / Manage Local Bridge', icon: Lock, run: onOpenBridge },
      { id: 'act-connect', group: 'Actions', label: 'Connect a new device', icon: Plus, run: onConnectDevice },
      { id: 'act-cli', group: 'Actions', label: 'Open CLI Setup Guide', icon: Terminal, run: onOpenCliSetup },
      { id: 'act-refresh', group: 'Actions', label: 'Refresh workspace data', icon: RefreshCw, run: onRefresh },
      {
        id: 'act-copy-install',
        group: 'Actions',
        label: 'Copy CLI install command (macOS / Linux)',
        icon: Copy,
        run: () => onCopy('cmd-install', `curl -fsSL ${origin}/install.sh | sh`),
      },
      {
        id: 'act-copy-install-win',
        group: 'Actions',
        label: 'Copy CLI install command (Windows PowerShell)',
        icon: Copy,
        run: () => onCopy('cmd-install-win', `irm ${origin}/install.ps1 | iex`),
      },
      {
        id: 'act-copy-setup',
        group: 'Actions',
        label: 'Copy vigill setup command',
        icon: Copy,
        run: () => onCopy('cmd-setup', 'vigill setup'),
      },
    ];

    for (const d of devices || []) {
      base.push({
        id: `dev-${d.id}`,
        group: 'Devices',
        label: d.name,
        meta: d.keyFingerprint,
        icon: Laptop,
        run: () => onNavigate('app-devices'),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q) ||
        String(it.meta || '').toLowerCase().includes(q)
    );
  }, [
    query,
    devices,
    origin,
    onNavigate,
    onSwitchOverviewMode,
    onConnectDevice,
    onOpenCliSetup,
    onOpenBridge,
    onRefresh,
    onCopy,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function runItem(item) {
    if (!item) return;
    onOpenChange(false);
    item.run();
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (items.length === 0 ? 0 : (idx + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) => (items.length === 0 ? 0 : (idx - 1 + items.length) % items.length));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      runItem(items[activeIndex]);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onKeyDown={handleKeyDown}
          className="fixed left-1/2 top-[14vh] z-50 w-[min(540px,calc(100vw-32px))] -translate-x-1/2 rounded-[2px] border-2 border-[#0d0d0d] bg-white shadow-[8px_8px_0_#0d0d0d] overflow-hidden animate-swap-in motion-reduce:animate-none focus-visible:outline-3 focus-visible:outline-accent focus-visible:outline-offset-2"
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <div className="flex items-center gap-3 border-b-2 border-[#0d0d0d] px-4 h-12 bg-white focus-within:bg-[#fff9db] focus-within:shadow-[inset_0_-3px_0_#ff5a1f]">
            <Search size={15} className="text-muted shrink-0" aria-hidden="true" />
            <input
              type="text"
              autoFocus
              aria-label="Search views, devices, or actions"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Jump to a view, device, or action..."
              className="flex-1 bg-transparent text-[14px] text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            />
            <kbd className="rounded-[2px] border border-[#0d0d0d] bg-[#e8e3d8] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0d0d0d]">
              ESC
            </kbd>
          </div>

          <ul className="max-h-[340px] overflow-y-auto py-2" role="listbox" aria-label="Commands">
            {items.length === 0 ? (
              <li className="px-4 py-8 text-center text-[13px] text-muted">
                No matching views or commands.
              </li>
            ) : (
              items.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === activeIndex;
                return (
                  <li key={item.id} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => runItem(item)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[13.5px] transition-colors cursor-pointer ${
                        active ? 'bg-paper-3 text-ink' : 'text-ink-2 hover:bg-paper-3/60'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Icon
                          size={14}
                          strokeWidth={1.75}
                          className={active ? 'text-[#b83708] shrink-0' : 'text-[#4f4c45] shrink-0'}
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium">{item.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {item.meta && (
                          <span className="font-mono text-[11px] text-cool">{item.meta}</span>
                        )}
                        <span className="text-[11px] text-muted">{item.group}</span>
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
