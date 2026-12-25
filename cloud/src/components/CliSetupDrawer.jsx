import React, { useState } from 'react';
import { Check, Copy, Cpu, Shield, Terminal } from 'lucide-react';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { Button } from './ui/Button.jsx';
import { SUPPORTED_TOOL_IDS, ToolLogoStrip } from './ToolIcons.jsx';

function CommandRow({ id, label, cmd, copiedId, onCopy }) {
  return (
    <div className="flex flex-col gap-1.5 py-3 border-b border-border/60 last:border-b-0">
      <span className="text-[0.75rem] font-medium text-muted-foreground">{label}</span>
      <div className="flex items-start justify-between gap-2 rounded-control border border-border/60 bg-surface px-3.5 py-2.5">
        <code className="text-[0.75rem] text-foreground break-all leading-relaxed">{cmd}</code>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onCopy(id, cmd)}
          aria-label={`Copy ${label}`}
          className="shrink-0 h-7 px-2"
        >
          {copiedId === id ? (
            <Check size={13} strokeWidth={2} className="text-ok" aria-hidden="true" />
          ) : (
            <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
          )}
        </Button>
      </div>
    </div>
  );
}

const DLP_SNIPPET = `{
  "extra_patterns": [
    {
      "name": "internal_api_key",
      "regex": "acme_[a-zA-Z0-9]{32}"
    }
  ],
  "blocked_keywords": ["CONFIDENTIAL_CLIENT_NAME"]
}`;

export default function CliSetupDrawer({ open, onOpenChange, origin, copiedId, onCopy }) {
  const [installOs, setInstallOs] = useState(() =>
    typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix'
  );
  const installCmd =
    installOs === 'windows'
      ? `irm ${origin}/install.ps1 | iex`
      : `curl -fsSL ${origin}/install.sh | sh`;
  const installLabel =
    installOs === 'windows'
      ? '1. Install binary (Windows PowerShell)'
      : '1. Install binary (macOS, Linux, WSL, Git Bash)';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title="CLI setup"
        description="Commands to install and automate Vigill."
      >
        <Tabs defaultValue="install" className="flex flex-col gap-5">
          <TabsList variant="underline" className="w-full">
            <TabsTrigger value="install">
              <Terminal size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Install</span>
            </TabsTrigger>
            <TabsTrigger value="daemon">
              <Cpu size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Auto sync</span>
            </TabsTrigger>
            <TabsTrigger value="rules">
              <Shield size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Secret rules</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="install" className="flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/60">
              <span className="text-[0.75rem] font-medium text-muted-foreground">Platform</span>
              <div
                role="group"
                aria-label="Choose operating system"
                className="inline-flex items-center gap-0.5 rounded-full border border-border/70 bg-surface p-1"
              >
                {[
                  { id: 'unix', label: 'macOS / Linux' },
                  { id: 'windows', label: 'Windows' },
                ].map((opt) => {
                  const active = installOs === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setInstallOs(opt.id)}
                      className={`rounded-full px-3 py-1 text-[0.7188rem] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-primary-container text-on-primary-container'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <CommandRow
              id="cli-install"
              label={installLabel}
              cmd={installCmd}
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <CommandRow
              id="cli-setup"
              label="2. Run the all-in-one setup wizard (tools, hooks, daemon, login & sync)"
              cmd="vigill setup"
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <CommandRow
              id="cli-login"
              label="Or run browser sign-in explicitly"
              cmd={`vigill login --server ${origin}`}
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <div className="py-2.5 border-b border-border/60">
              <ToolLogoStrip tools={SUPPORTED_TOOL_IDS} size={14} className="gap-1.5" />
            </div>
            <CommandRow
              id="cli-status"
              label="Optional: verify background daemon status"
              cmd="vigill daemon status"
              copiedId={copiedId}
              onCopy={onCopy}
            />
          </TabsContent>

          <TabsContent value="daemon" className="flex flex-col">
            <p className="text-[0.8125rem] text-muted-foreground mb-3 leading-relaxed">
              Install once and Vigill syncs on its own after each AI tool session.
            </p>
            <CommandRow
              id="daemon-install"
              label="Install background service"
              cmd="vigill daemon install"
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <CommandRow
              id="daemon-status"
              label="Check status"
              cmd="vigill daemon status"
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <CommandRow
              id="daemon-remove"
              label="Uninstall service"
              cmd="vigill daemon uninstall"
              copiedId={copiedId}
              onCopy={onCopy}
            />
          </TabsContent>

          <TabsContent value="rules" className="flex flex-col gap-3">
            <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
              Built-in scanning hides API keys and tokens automatically. Save extra custom rules to{' '}
              <code className="text-primary text-[0.75rem]">~/.vigill/dlp.json</code>.
            </p>
            <pre className="rounded-control border border-border/60 bg-surface p-3.5 text-[0.75rem] text-foreground overflow-x-auto leading-relaxed">
              {DLP_SNIPPET}
            </pre>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onCopy('dlp-json', DLP_SNIPPET)}
              className="self-start"
            >
              {copiedId === 'dlp-json' ? (
                <>
                  <Check size={13} strokeWidth={2} className="text-ok" aria-hidden="true" />
                  <span>Copied JSON</span>
                </>
              ) : (
                <>
                  <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Copy template</span>
                </>
              )}
            </Button>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
