import React from 'react';
import { Check, Copy, Cpu, Shield, Terminal } from 'lucide-react';
import { Sheet, SheetContent } from './ui/Sheet.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { Button } from './ui/Button.jsx';
import { SUPPORTED_TOOL_IDS, ToolLogoStrip } from './ToolIcons.jsx';

function CommandRow({ id, label, cmd, copiedId, onCopy }) {
  return (
    <div className="flex flex-col gap-1.5 py-3 border-b border-rule last:border-b-0">
      <span className="text-[12px] font-medium text-ink-2">{label}</span>
      <div className="flex items-start justify-between gap-2 rounded-[2px] border-2 border-bay-rule bg-bay px-3 py-2">
        <code className="text-[12px] text-bay-ink break-all leading-relaxed">{cmd}</code>
        <Button
          variant="bay"
          size="sm"
          onClick={() => onCopy(id, cmd)}
          aria-label={`Copy ${label}`}
          className="shrink-0 h-7 px-2"
        >
          {copiedId === id ? (
            <Check size={13} strokeWidth={2} className="text-ok-bay" aria-hidden="true" />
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
            <CommandRow
              id="cli-install"
              label="1. Install binary (macOS or Linux)"
              cmd={`curl -fsSL ${origin}/install.sh | sh`}
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <CommandRow
              id="cli-login"
              label="2. Sign in and pair this computer"
              cmd={`vigill login --server ${origin}`}
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <CommandRow
              id="cli-setup"
              label="3. Register installed AI coding tools"
              cmd="vigill setup"
              copiedId={copiedId}
              onCopy={onCopy}
            />
            <div className="py-2.5 border-b border-rule">
              <ToolLogoStrip tools={SUPPORTED_TOOL_IDS} size={14} className="gap-1.5" />
            </div>
            <CommandRow
              id="cli-sync"
              label="4. Run encrypted sync"
              cmd="vigill remote sync"
              copiedId={copiedId}
              onCopy={onCopy}
            />
          </TabsContent>

          <TabsContent value="daemon" className="flex flex-col">
            <p className="text-[13px] text-ink-2 mb-3 leading-relaxed">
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
            <p className="text-[13px] text-ink-2 leading-relaxed">
              Built-in scanning hides API keys and tokens automatically. Save extra custom rules to{' '}
              <code className="text-cool text-[12px]">~/.vigill/dlp.json</code>.
            </p>
            <pre className="rounded-[2px] border-2 border-bay-rule bg-bay p-3.5 text-[12px] text-bay-ink overflow-x-auto leading-relaxed">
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
