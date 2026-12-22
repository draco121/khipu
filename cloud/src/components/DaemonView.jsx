import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Cpu,
  FileCode2,
  FileText,
  Laptop,
  Monitor,
  ShieldCheck,
  Terminal,
  TerminalSquare,
} from 'lucide-react';

const OS_CONFIGS = {
  linux: {
    label: 'Linux (systemd --user)',
    servicePath: '~/.config/systemd/user/khipu-watch.service',
    installCmd: 'khipu setup && khipu daemon install && systemctl --user daemon-reload && systemctl --user enable --now khipu-watch.service',
    statusCmd: 'khipu daemon status && systemctl --user status khipu-watch.service',
    logsCmd: 'journalctl --user -u khipu-watch.service -f',
    uninstallCmd: 'systemctl --user disable --now khipu-watch.service && khipu daemon uninstall',
    unitPreview: `[Unit]
Description=Khipu Autonomous Cross-Harness Memory Watcher
After=default.target

[Service]
Type=simple
ExecStart="/home/dev/.local/bin/khipu" --store "/home/dev/.khipu" -w "/home/dev/repo" watch
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target`,
  },
  macos: {
    label: 'macOS (launchd)',
    servicePath: '~/Library/LaunchAgents/dev.khipu.watch.plist',
    installCmd: 'khipu setup && khipu daemon install && launchctl load -w ~/Library/LaunchAgents/dev.khipu.watch.plist',
    statusCmd: 'khipu daemon status && launchctl list | grep dev.khipu.watch',
    logsCmd: 'log stream --predicate \'process == "khipu"\' --style compact',
    uninstallCmd: 'launchctl unload ~/Library/LaunchAgents/dev.khipu.watch.plist && khipu daemon uninstall',
    unitPreview: `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.khipu.watch</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/dev/.local/bin/khipu</string>
    <string>watch</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>`,
  },
  windows: {
    label: 'Windows (Startup)',
    servicePath: '%APPDATA%\\khipu\\khipu-watch.cmd',
    installCmd: 'khipu setup && khipu daemon install',
    statusCmd: 'khipu daemon status',
    logsCmd: 'type %USERPROFILE%\\.khipu\\audit.jsonl',
    uninstallCmd: 'khipu daemon uninstall',
    unitPreview: `@echo off
start /B "" "%LOCALAPPDATA%\\khipu\\khipu.exe" --store "%USERPROFILE%\\.khipu" -w "%CD%" watch`,
  },
};

const WATCHED_HARNESSES = [
  { name: 'Claude Code', dir: '~/.claude/projects/**/*.jsonl', config: '~/.claude.json', mode: 'inotify / kqueue' },
  { name: 'Google Antigravity', dir: '~/.gemini/antigravity/**/*.jsonl', config: '~/.gemini/antigravity/mcp_config.json', mode: 'inotify / kqueue' },
  { name: 'OpenAI Codex', dir: '~/.codex/sessions/**/*.jsonl', config: '~/.codex/config.toml', mode: 'inotify / kqueue' },
  { name: 'Cursor', dir: '~/.cursor/projects/**/*.jsonl', config: '~/.cursor/mcp.json', mode: 'inotify / kqueue' },
  { name: 'Windsurf', dir: '~/.codeium/windsurf/cascade/**/*.jsonl', config: '~/.codeium/windsurf/mcp_config.json', mode: 'inotify / kqueue' },
  { name: 'OpenCode', dir: 'MCP stdio live session', config: '~/.config/opencode/opencode.json', mode: 'MCP JSON-RPC 2.0' },
];

export default function DaemonView({ copiedId, onCopy }) {
  const [osKey, setOsKey] = useState('linux');
  const [dlpName, setDlpName] = useState('internal-customer-id');
  const [dlpPattern, setDlpPattern] = useState('\\bACME-CUST-\\d{6}\\b');
  const [dlpReplacement, setDlpReplacement] = useState('[REDACTED:customer-id]');

  const osCfg = OS_CONFIGS[osKey];

  const dlpJson = useMemo(
    () =>
      JSON.stringify(
        {
          rules: [
            {
              name: dlpName.trim() || 'custom-rule',
              pattern: dlpPattern.trim() || '\\bSECRET-[0-9]+\\b',
              replacement: dlpReplacement.trim() || '[REDACTED:custom]',
            },
          ],
        },
        null,
        2
      ),
    [dlpName, dlpPattern, dlpReplacement]
  );

  return (
    <div className="landing-stack">
      <div className="page-head">
        <div>
          <h1>Local daemon and harness health</h1>
          <p>
            Configure the OS-native background watcher, inspect watched harness transcript folders,
            and generate custom enterprise DLP redaction policies for your machine.
          </p>
        </div>
      </div>

      {/* Daemon Runtime Telemetry Summary */}
      <section className="panels panels--telemetry" aria-label="Daemon capabilities">
        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">Watcher engine</span>
            <Activity size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value cool">OS-native</div>
          <div className="metric-unit">inotify / kqueue · 250ms debounce</div>
        </div>
        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">AST languages</span>
            <FileCode2 size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value">9</div>
          <div className="metric-unit">Rust, TS/TSX, Py, Go, Java, C/C++, Ruby</div>
        </div>
        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">Harness auto-taps</span>
            <Cpu size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value amber">6</div>
          <div className="metric-unit">Incremental SQLite byte cursors</div>
        </div>
        <div className="panel-cell">
          <div className="metric-head">
            <span className="metric-label">Cloud auto-sync</span>
            <ShieldCheck size={15} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <div className="metric-value">Delta</div>
          <div className="metric-unit">Graceful offline fallback</div>
        </div>
      </section>

      {/* OS Service Manager Inspector */}
      <section className="surface" aria-label="OS daemon setup">
        <div className="toolbar">
          <div className="toolbar-group">
            <Terminal size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>OS auto-start service definition</strong>
          </div>
          <div className="row-actions" role="tablist" aria-label="Operating system">
            <button
              type="button"
              role="tab"
              aria-selected={osKey === 'linux'}
              className={`btn btn--sm ${osKey === 'linux' ? 'btn--primary' : ''}`}
              onClick={() => setOsKey('linux')}
            >
              <TerminalSquare size={13} strokeWidth={1.7} aria-hidden="true" />
              <span>Linux</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={osKey === 'macos'}
              className={`btn btn--sm ${osKey === 'macos' ? 'btn--primary' : ''}`}
              onClick={() => setOsKey('macos')}
            >
              <Laptop size={13} strokeWidth={1.7} aria-hidden="true" />
              <span>macOS</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={osKey === 'windows'}
              className={`btn btn--sm ${osKey === 'windows' ? 'btn--primary' : ''}`}
              onClick={() => setOsKey('windows')}
            >
              <Monitor size={13} strokeWidth={1.7} aria-hidden="true" />
              <span>Windows</span>
            </button>
          </div>
        </div>

        <div className="section-pad daemon-grid">
          <div className="cmd-list">
            <div className="cmd-line">
              <div className="cmd-text">
                <span className="cmd-comment">Install &amp; start ({osCfg.label})</span>
                <code className="cmd-code">{osCfg.installCmd}</code>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onCopy(`d-inst-${osKey}`, osCfg.installCmd)}
              >
                {copiedId === `d-inst-${osKey}` ? (
                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{copiedId === `d-inst-${osKey}` ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="cmd-line">
              <div className="cmd-text">
                <span className="cmd-comment">Verify daemon &amp; store health</span>
                <code className="cmd-code">{osCfg.statusCmd}</code>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onCopy(`d-stat-${osKey}`, osCfg.statusCmd)}
              >
                {copiedId === `d-stat-${osKey}` ? (
                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{copiedId === `d-stat-${osKey}` ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="cmd-line">
              <div className="cmd-text">
                <span className="cmd-comment">Stream watcher logs</span>
                <code className="cmd-code">{osCfg.logsCmd}</code>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onCopy(`d-logs-${osKey}`, osCfg.logsCmd)}
              >
                {copiedId === `d-logs-${osKey}` ? (
                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{copiedId === `d-logs-${osKey}` ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="cmd-line">
              <div className="cmd-text">
                <span className="cmd-comment">Uninstall service unit</span>
                <code className="cmd-code">{osCfg.uninstallCmd}</code>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onCopy(`d-uninst-${osKey}`, osCfg.uninstallCmd)}
              >
                {copiedId === `d-uninst-${osKey}` ? (
                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{copiedId === `d-uninst-${osKey}` ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="unit-preview">
            <div className="metric-head">
              <span className="measured-sm cool">{osCfg.servicePath}</span>
              <span className="chip">Generated unit</span>
            </div>
            <pre className="cipher-box pre-block">{osCfg.unitPreview}</pre>
          </div>
        </div>
      </section>

      {/* Watched Harnesses Table */}
      <section className="surface" aria-label="Watched harness directories">
        <div className="toolbar">
          <span className="cell-inline">
            <Cpu size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <strong>Watched harness transcript adapters</strong>
          </span>
          <span className="measured-sm muted">Self-trigger filtering excludes .khipu/, target/, and node_modules/</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Harness</th>
                <th>Watched transcript path</th>
                <th>MCP config target</th>
                <th>Trigger mode</th>
              </tr>
            </thead>
            <tbody>
              {WATCHED_HARNESSES.map((h) => (
                <tr key={h.name}>
                  <td><strong>{h.name}</strong></td>
                  <td className="measured-sm">{h.dir}</td>
                  <td className="measured-sm cool">{h.config}</td>
                  <td><span className="chip chip--ok">{h.mode}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Enterprise DLP Policy Builder & Audit Log Spec */}
      <section className="surface" aria-label="Enterprise DLP policy builder">
        <div className="toolbar">
          <span className="cell-inline">
            <ShieldCheck size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Enterprise DLP policy generator (~/.khipu/dlp_policy.json)</strong>
          </span>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => onCopy('dlp-json', dlpJson)}
          >
            {copiedId === 'dlp-json' ? (
              <Check size={13} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
            )}
            <span>{copiedId === 'dlp-json' ? 'Policy copied' : 'Copy dlp_policy.json'}</span>
          </button>
        </div>
        <div className="section-pad daemon-grid">
          <div className="pair-form">
            <label className="field-label">
              <span>Rule identifier</span>
              <input
                type="text"
                value={dlpName}
                onChange={(e) => setDlpName(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Regex pattern</span>
              <input
                type="text"
                value={dlpPattern}
                onChange={(e) => setDlpPattern(e.target.value)}
              />
            </label>
            <label className="field-label">
              <span>Redaction placeholder</span>
              <input
                type="text"
                value={dlpReplacement}
                onChange={(e) => setDlpReplacement(e.target.value)}
              />
            </label>
            <p className="muted" style={{ fontSize: 'var(--text-xs)' }}>
              Every capsule append is scrubbed with built-in credential detectors plus these custom
              rules before BLAKE3 hashing, and non-secret redaction counts are logged to{' '}
              <code>~/.khipu/audit.jsonl</code>.
            </p>
          </div>
          <div className="unit-preview">
            <div className="metric-head">
              <span className="cell-inline measured-sm cool">
                <FileText size={13} strokeWidth={1.7} aria-hidden="true" />
                <span>~/.khipu/dlp_policy.json</span>
              </span>
              <span className="chip chip--amber">Pre-hash scrub</span>
            </div>
            <pre className="cipher-box pre-block">{dlpJson}</pre>
          </div>
        </div>
      </section>
    </div>
  );
}
