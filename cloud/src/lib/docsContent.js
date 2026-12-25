/**
 * Practical user-facing wikis for using the Vigill CLI and Vigill Cloud.
 */

export function AGENT_INSTALL_PROMPT(origin = 'https://vigill.dev') {
  const safeOrigin = String(origin || 'https://vigill.dev').replace(/\/+$/, '');
  return `Install and set up Vigill shared agent memory on this machine so every AI coding tool shares context across sessions.

1. Install the Vigill CLI:
   - macOS / Linux / WSL / Git Bash: curl -fsSL ${safeOrigin}/install.sh | sh
   - Windows PowerShell: irm ${safeOrigin}/install.ps1 | iex
2. Ask whether I want encrypted Vigill Cloud sync (browser sign-in) or local-only mode, then run the single all-in-one 3-step setup command:
   - With Vigill Cloud (recommended): vigill setup --login --server ${safeOrigin}
   - Local-only (offline): vigill setup --yes --local-only
   (This registers MCP + file-brain rules across detected tools, signs in via browser and syncs your encrypted brain automatically, and installs + starts the machine-wide background daemon.)
3. Verify everything is running:
   vigill brief && vigill daemon status
4. Summarize which AI tools were configured, daemon state, and cloud sync status (device + account, or local-only).`;
}

export const DOC_GROUPS = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    slugs: ['quickstart', 'install-by-agent', 'supported-tools'],
  },
  {
    id: 'cli-guide',
    title: 'CLI Guide',
    slugs: ['cli-reference', 'mcp-tools'],
  },
  {
    id: 'cloud-guide',
    title: 'Vigill Cloud',
    slugs: ['encrypted-sync', 'team-vaults', 'dreaming', 'security-privacy'],
  },
  {
    id: 'help',
    title: 'Help',
    slugs: ['faq'],
  },
];

export const DOC_ORDER = DOC_GROUPS.flatMap((g) => g.slugs);

export function getDocPages(origin = 'https://vigill.dev') {
  const safeOrigin = String(origin || 'https://vigill.dev').replace(/\/+$/, '');

  return {
    quickstart: {
      slug: 'quickstart',
      group: 'Getting Started',
      title: 'Quickstart',
      summary:
        'Install the Vigill CLI, connect your AI coding tools in one command, and optionally link Vigill Cloud for encrypted multi-device sync.',
      sections: [
        {
          id: 'install',
          heading: '1. Install the CLI',
          body: [
            'Vigill ships as a single binary with zero runtime dependencies. Install it once on your computer.',
          ],
          codeBlocks: [
            {
              label: 'macOS, Linux, WSL, Git Bash',
              lang: 'bash',
              code: `curl -fsSL ${safeOrigin}/install.sh | sh`,
            },
            {
              label: 'Windows PowerShell (x64 & ARM64)',
              lang: 'powershell',
              code: `irm ${safeOrigin}/install.ps1 | iex`,
            },
          ],
        },
        {
          id: 'setup',
          heading: '2. Run the all-in-one setup wizard',
          body: [
            'Run vigill setup once. The interactive wizard registers your installed AI coding tools, initializes repo AGENTS.md and Git hooks, signs in to Vigill Cloud in your browser, starts encrypted sync, and installs + starts the background watcher daemon in one flow.',
          ],
          codeBlocks: [
            {
              label: 'One-command interactive setup wizard',
              lang: 'bash',
              code: `vigill setup`,
            },
          ],
          callout: {
            tone: 'info',
            text: 'Prefer to delegate setup? Copy the handoff prompt from Install by Agent and paste it into Claude Code, Cursor, Codex, or Antigravity.',
          },
        },
        {
          id: 'optional-cloud',
          heading: '3. Local-only or headless flags',
          body: [
            'Local memory works offline forever. Pass --local-only to stay offline, or --yes / --login for scripted setups and SSH machines.',
          ],
          codeBlocks: [
            {
              label: 'Common setup flags',
              lang: 'bash',
              code: `vigill setup --local-only          # offline only\nvigill setup --login --server ${safeOrigin}\nvigill whoami`,
            },
          ],
        },
      ],
    },

    'install-by-agent': {
      slug: 'install-by-agent',
      group: 'Getting Started',
      title: 'Install by Agent',
      summary:
        'Let your coding agent install the CLI, wire up MCP configs, add Git hooks, and verify everything for you.',
      sections: [
        {
          id: 'prompt',
          heading: 'Copy this handoff prompt',
          body: [
            'Paste this prompt into Claude Code, Cursor, OpenAI Codex, Antigravity, Windsurf, or OpenCode. It runs the official installer and leaves cloud login under your control.',
          ],
          codeBlocks: [
            {
              label: 'Agent installation prompt',
              lang: 'text',
              code: AGENT_INSTALL_PROMPT(safeOrigin),
            },
          ],
        },
        {
          id: 'what-it-does',
          heading: 'What the agent modifies',
          table: {
            headers: ['Step', 'Action', 'How to undo'],
            rows: [
              ['Installer', 'Downloads checksum-verified vigill binary into ~/.local/bin (or Cargo fallback)', 'Delete binary'],
              ['vigill setup (1/3)', 'Adds vigill mcp entry and global file-brain rules to detected tool configs without overwriting existing keys', 'Remove mcpServers.vigill entry'],
              ['vigill setup (2/3)', 'Signs in via browser (--login), registers/deduplicates this machine, wraps ADK, and starts encrypted sync', 'Pass --local-only or run vigill logout'],
              ['vigill setup (3/3)', 'Installs and starts the machine-wide background daemon (systemd, launchd, or Windows startup)', 'vigill daemon uninstall (or vigill uninstall)'],
            ],
          },
          callout: {
            tone: 'ok',
            text: 'No plaintext leaves your computer during setup. Your signing and encryption keys are generated locally with 0600 permissions.',
          },
        },
      ],
    },

    'supported-tools': {
      slug: 'supported-tools',
      group: 'Getting Started',
      title: 'Supported AI Tools',
      summary:
        'How Vigill connects to each supported AI coding tool and how to switch between them mid-task.',
      sections: [
        {
          id: 'configs',
          heading: 'Auto-detected tool configs',
          table: {
            headers: ['Tool', 'Config File Updated', 'Global Rule File'],
            rows: [
              ['Claude Code', '~/.claude.json', '~/.claude/CLAUDE.md'],
              ['OpenAI Codex', '~/.codex/config.toml', '~/.codex/AGENTS.md'],
              ['Google Antigravity', '~/.gemini/antigravity/mcp_config.json', '~/.gemini/config/plugins/vigill/rules/AGENTS.md'],
              ['Cursor', '~/.cursor/mcp.json', '~/.cursor/rules/vigill.mdc'],
              ['Windsurf', 'Auto-detected via vigill setup', 'MCP instructions'],
              ['OpenCode', '~/.config/opencode/opencode.json', 'MCP instructions'],
            ],
          },
        },
        {
          id: 'switching',
          heading: 'Switching tools mid-task',
          body: [
            'When you move from one coding tool to another, your new tool pulls context automatically via MCP. You can also print a tailored handoff brief manually at any time.',
          ],
          codeBlocks: [
            {
              label: 'Manual handoff brief',
              lang: 'bash',
              code: `vigill hop --to claude\nvigill hop --to codex\nvigill hop --to gemini\nvigill hop --to plain`,
            },
          ],
        },
      ],
    },

    'cli-reference': {
      slug: 'cli-reference',
      group: 'CLI Guide',
      title: 'CLI Reference',
      summary:
        'Everyday commands for the interactive file-brain deck, setup, progressive recall, background watching, periodic dreaming, and ADK sync.',
      sections: [
        {
          id: 'semi-tui',
          heading: 'Interactive semi-TUI deck',
          body: [
            'Run vigill with no arguments in an interactive terminal (or vigill tui) to open the command deck. Type slash commands or type any question directly to search ~/.vigill/brain/.',
          ],
          codeBlocks: [
            {
              label: 'Open the deck & common slash commands',
              lang: 'bash',
              code: `vigill              # opens the interactive deck on a TTY\n\n# Inside the deck:\n/sync               # machine-wide tap, JIT maintenance & ADK cloud sync\n/map                # compact _index.yaml map & local WIP preview\n/find <query>       # hybrid FTS + label + vector search (or type <query>)\n/impact             # summary of brain notes, inbox & dead ends guarded\n/dream              # run periodic Dream consolidation now\n/status             # refresh the status card\n/quit               # exit cleanly`,
            },
          ],
        },
        {
          id: 'commands',
          heading: 'Common CLI commands',
          table: {
            headers: ['Command', 'Purpose'],
            rows: [
              ['vigill setup', '3-step wizard: AI tools, browser login + ADK cloud sync, and machine-wide daemon'],
              ['vigill init', 'Optional: add AGENTS.md pointer and Git hooks to a repo'],
              ['vigill login [--recovery-key|--reset-cloud-key]', 'Sign in and register/deduplicate this physical machine (machine_id_hash)'],
              ['vigill whoami', 'Show brain path, machine ID hash, plan quota, and Ed25519 / ML-KEM-768 fingerprints'],
              ['vigill sync', 'Run machine-wide transcript tap and passive cold maintenance'],
              ['vigill daemon install|status|uninstall', 'Manage the machine-wide OS watcher (systemd, launchd, Windows startup)'],
              ['vigill brief [--json]', 'Display Level 0 _index.yaml map and machine-local WIP preview'],
              ['vigill recall <query> [--kind] [--label] [--archive]', 'Search ~/.vigill/brain/ across active notes or archive'],
              ['vigill inspect <id> / timeline', 'Open a full .md note with 1-hop links/backlinks, or browse history'],
              ['vigill remember / dead-end / checkpoint', 'Save atomic notes, durable dead ends, or machine-local WIP'],
              ['vigill remote push|pull|sync [path]', 'Encrypt and sync brain files via Vigill Cloud or a local/Git folder'],
              ['vigill dream run|config|models|status', 'Configure schedule (daily/weekly/manual), inbox threshold, and run Dream'],
              ['vigill ui [--port 7420]', 'Start the local-only offline browser console'],
              ['vigill rebuild', 'Rebuild the disposable SQLite FTS5 + vector index and _index.yaml from .md files'],
              ['vigill uninstall [--dry-run] [--keep-data] [--yes]', 'Deregister device from cloud, stop daemon, unregister AI tools, optionally wipe data & binaries'],
            ],
          },
        },
        {
          id: 'presence',
          heading: 'Statusline & terminal monitor',
          codeBlocks: [
            {
              label: 'Terminal presence commands',
              lang: 'bash',
              code: `vigill statusline --format ansi\nvigill impact --json\nvigill top`,
            },
          ],
        },
      ],
    },

    'mcp-tools': {
      slug: 'mcp-tools',
      group: 'CLI Guide',
      title: 'MCP Tools',
      summary:
        'Tools that your AI coding assistants call automatically after vigill setup — no manual commands required during normal coding.',
      sections: [
        {
          id: 'how-agents-use-it',
          heading: 'How agents use Vigill',
          body: [
            'Once configured by vigill setup, your tools call vigill_brief at the start of a session, vigill_recall whenever older topics come up, and vigill_inspect or vigill_timeline when they need exact verbatim history.',
          ],
        },
        {
          id: 'table',
          heading: 'Available MCP tools',
          table: {
            headers: ['Tool', 'What it does'],
            rows: [
              ['vigill_brief', 'Loads the latest workstream, recent milestones, and topic overview'],
              ['vigill_recall', 'Searches memory across repos and past sessions'],
              ['vigill_inspect', 'Returns exact verbatim details and history for one memory ID'],
              ['vigill_timeline', 'Shows chronological progress across sessions and months'],
              ['vigill_remember', 'Saves a verified decision or fact after scrubbing secrets'],
              ['vigill_record_dead_end', 'Records failed approaches so agents do not repeat them'],
              ['vigill_checkpoint', 'Saves live task state and refreshes the active handoff'],
              ['vigill_sync', 'Runs sync and pushes encrypted cloud updates'],
              ['vigill_dream', 'Runs cleanup consolidation with your configured backend'],
            ],
          },
        },
      ],
    },

    'encrypted-sync': {
      slug: 'encrypted-sync',
      group: 'Vigill Cloud',
      title: 'Encrypted Brain Sync',
      summary:
        'Connect devices under one account with zero approval codes, automatic machine_id_hash deduplication, and ML-KEM-768 wrapped Account Data Key (ADK) file sync.',
      sections: [
        {
          id: 'cloud-login',
          heading: 'Sign in and connect your devices',
          body: [
            'Running vigill login opens your browser with no pairing code to copy. Your first machine generates a 256-bit Account Data Key (ADK) and prints a printable recovery key (VGL-...).',
            'All authorized devices on your account share your single encrypted personal brain (Free: 2 devices · Pro: 10 devices · Team: 50 devices). Reinstalling on the same machine reuses its device slot automatically.',
          ],
          codeBlocks: [
            {
              label: 'Cloud login & encrypted brain sync',
              lang: 'bash',
              code: `vigill setup --login --server ${safeOrigin}\nvigill login --recovery-key VGL-XXXX-...\nvigill login --switch-account\nvigill remote sync`,
            },
          ],
        },
        {
          id: 'headless',
          heading: 'Headless / SSH machines',
          body: [
            'On servers or SSH sessions without a browser, sign in directly with email and password to unwrap the Account Data Key immediately.',
          ],
          codeBlocks: [
            {
              label: 'Direct terminal login',
              lang: 'bash',
              code: `vigill login --email you@domain.com --server ${safeOrigin}`,
            },
          ],
        },
        {
          id: 'byo',
          heading: 'BYO folder, cloud drive, or Git sync',
          body: [
            'Prefer not to use Vigill Cloud? Sync encrypted ciphertext bundles directly through Syncthing, Dropbox, iCloud, or a private Git repository.',
          ],
          codeBlocks: [
            {
              label: 'Folder / Git relay',
              lang: 'bash',
              code: `vigill remote sync ~/Sync/vigill-encrypted`,
            },
          ],
        },
      ],
    },

    'team-vaults': {
      slug: 'team-vaults',
      group: 'Vigill Cloud',
      title: 'Team Vaults',
      summary:
        'Share verified project decisions across teammates while keeping personal work-in-progress drafts and dead ends private on each machine.',
      sections: [
        {
          id: 'isolation',
          heading: 'Keep drafts private',
          body: [
            'In-progress notes, uncommitted file context, and personal dead ends stay local on each developer computer. Only verified decisions promoted into a shared vault are encrypted for teammates.',
          ],
        },
        {
          id: 'managing',
          heading: 'Manage members & GitHub context',
          body: [
            'In the Vigill Cloud workspace under Teams, invite teammates, assign roles, revoke access immediately during offboarding, and connect GitHub PR and CI updates to repository vaults.',
          ],
          codeBlocks: [
            {
              label: 'CLI team vault commands',
              lang: 'bash',
              code: `vigill team identity\nvigill team list\nvigill team sync --vault org/acme/app ~/Sync/team-vault`,
            },
          ],
        },
      ],
    },

    dreaming: {
      slug: 'dreaming',
      group: 'Vigill Cloud',
      title: 'Sleep-Time Dreaming',
      summary:
        'Automatically clean up duplicate notes and sharpen stale context using local mode, a local agent (ACP), your own API key, or Managed Cloud AI.',
      sections: [
        {
          id: 'modes',
          heading: 'Choose a dreaming mode',
          table: {
            headers: ['Mode', 'Plan', 'Where it runs'],
            rows: [
              ['local', 'Free', '100% on-device deterministic cleanup'],
              ['acp', 'Free', 'Your local Agent Client Protocol CLI tool'],
              ['byok', 'Free', 'Direct from your machine to your API key (saved locally with 0600 mode)'],
              ['managed', 'Pro / Team', 'Stateless Vigill Cloud AI over secret-scrubbed summaries'],
            ],
          },
          codeBlocks: [
            {
              label: 'Configure and run dreaming',
              lang: 'bash',
              code: `vigill dream status\nvigill dream config --mode local\nvigill dream models\nvigill dream run`,
            },
          ],
        },
      ],
    },

    'security-privacy': {
      slug: 'security-privacy',
      group: 'Vigill Cloud',
      title: 'Security & Privacy',
      summary:
        'How Vigill protects your secrets, encrypts data at rest and in transit with ML-KEM-768, and lets you revoke devices anytime.',
      sections: [
        {
          id: 'keys',
          heading: 'Per-device post-quantum keys',
          body: [
            'Each device automatically generates its own NIST FIPS 203 ML-KEM-768 + X25519 keypair stored locally with 0600 permissions. Vault snapshots and cloud sync deltas are encrypted client-side before leaving your computer.',
          ],
        },
        {
          id: 'secrets',
          heading: 'Automatic secret scrubbing',
          body: [
            'API keys, access tokens, and custom DLP patterns are redacted before anything is hashed, saved locally, or synced to Vigill Cloud.',
          ],
        },
        {
          id: 'revoke',
          heading: 'Revoke a lost laptop',
          body: [
            'Open Vigill Cloud -> Devices and click Revoke (or run vigill uninstall on the machine). It immediately stops pulling encrypted updates and frees the device slot.',
          ],
        },
        {
          id: 'controls',
          heading: 'Export or delete your account',
          body: [
            'You can export your account metadata and encrypted deltas or permanently delete your account anytime from Workspace -> Settings. Local memory on your machine is unaffected.',
          ],
        },
      ],
    },

    faq: {
      slug: 'faq',
      group: 'Help',
      title: 'FAQ',
      summary:
        'Quick answers about installing the CLI, using Vigill offline, vault limits, and billing.',
      sections: [
        {
          id: 'common',
          heading: 'Common questions',
          table: {
            headers: ['Question', 'Answer'],
            rows: [
              ['Does Vigill work offline?', 'Yes. Local CLI memory works completely offline with no account or internet required. Vigill Cloud sync is optional.'],
              ['How many devices can I sync?', 'Free plans include 2 active devices and 1,000 encrypted brain files. Pro includes 10 devices (25,000 files) and Team includes 50 devices (100,000 files) plus shared team repo vaults.'],
              ['Do I still need pairing codes?', 'No. Running vigill login opens your browser, hands the session back automatically, registers your machine (deduplicated by machine_id_hash), and syncs your brain.'],
              ['Does Vigill train AI models on my code?', 'No. Cloud sync stores only client-side ciphertext. Opt-in Managed Cloud Dreaming (Pro/Team) is stateless with zero training and zero retention.'],
              ['What if I lose a laptop?', 'Open Workspace -> Devices and click Revoke. Sync stops immediately for that device.'],
              ['Can I cancel or get a refund?', 'Yes. First-time Pro and Team plans include a 14-day money-back guarantee. Cancel anytime from Workspace -> Billing.'],
            ],
          },
        },
      ],
    },
  };
}
