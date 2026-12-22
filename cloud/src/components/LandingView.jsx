import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Cpu,
  FileCode2,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  ShieldCheck,
  Terminal,
  Users,
} from 'lucide-react';
import { ZeroKnowledgeSchematic } from './Vectors.jsx';

const PLANES = [
  {
    id: 'plane1',
    label: 'Plane 1: Constitution',
    limit: 'Max 32 invariants · Frozen prefix',
    summary:
      'Evidence-gated architectural rules auto-promoted only after multi-harness consensus or 3 verified confirmations. Written to a deterministic prefix so prompt caches stay hot.',
    guard: 'Auto-evicts immediately when anchored AST symbols are deleted.',
  },
  {
    id: 'plane2',
    label: 'Plane 2: Anchored Ledger',
    limit: '9 Tree-sitter languages · Hybrid RRF',
    summary:
      'Bi-temporal facts, decisions, procedures, and dead-ends anchored to whitespace-invariant AST hashes across Rust, TypeScript, TSX, Python, Go, Java, C, C++, and Ruby.',
    guard: 'Zero LLM tokens spent verifying drift. Line shifts never break anchors.',
  },
  {
    id: 'plane3',
    label: 'Plane 3: Workstream Handoff',
    limit: 'Private per branch · Auto-superseding',
    summary:
      'Live mid-task objective, plan DAG, dead-end registry, and dirty-tree diff digest projected to .khipu/active_handoff.md for instant switching between harnesses.',
    guard: 'Isolated from shared team envelopes by default so WIP never leaks.',
  },
];

const HARNESSES = [
  { name: 'Claude Code', config: '~/.claude.json', profile: 'Claude XML', tap: 'Native JSONL' },
  { name: 'Google Antigravity', config: '~/.gemini/antigravity/mcp_config.json', profile: 'Gemini Structured', tap: 'Native JSONL' },
  { name: 'OpenAI Codex', config: '~/.codex/config.toml', profile: 'Codex Compact', tap: 'Native JSONL' },
  { name: 'Cursor', config: '~/.cursor/mcp.json', profile: 'Plain Markdown', tap: 'Composer JSONL' },
  { name: 'Windsurf', config: '~/.codeium/windsurf/mcp_config.json', profile: 'Plain Markdown', tap: 'Cascade JSONL' },
  { name: 'OpenCode', config: '~/.config/opencode/opencode.json', profile: 'Plain Markdown', tap: 'MCP + Handoff' },
];

export default function LandingView({
  origin,
  user,
  onNavigate,
  ensureSignedIn,
  copiedId,
  onCopy,
}) {
  const [selectedPlane, setSelectedPlane] = useState('plane1');
  const activePlane = PLANES.find((p) => p.id === selectedPlane) || PLANES[0];

  const installCmd = 'curl -fsSL https://raw.githubusercontent.com/khipu-dev/khipu/main/install.sh | sh';
  const bootstrapCmd = `khipu setup && khipu daemon install && khipu login --server ${origin}`;

  return (
    <div className="landing-stack">
      {/* 1. Opening Thesis & Live CLI Quickstart */}
      <section className="landing-opening" aria-label="Introduction">
        <div className="landing-opening-copy">
          <h1>Carry verified coding memory across every AI harness.</h1>
          <p className="landing-lead">
            Khipu is a local-first, AST-anchored, end-to-end encrypted memory plane written in pure
            Rust. Switch mid-task between Claude Code, Antigravity, Codex, Cursor, Windsurf, and
            OpenCode without losing decisions, dead-ends, or architectural invariants.
          </p>

          <div className="row-actions">
            {user ? (
              <a
                href="/console"
                className="btn btn--primary"
                onClick={(e) => onNavigate('trail', e)}
              >
                <span>Open Sync Console</span>
                <ArrowRight size={15} strokeWidth={1.7} aria-hidden="true" />
              </a>
            ) : (
              <button
                type="button"
                className="btn btn--primary"
                onClick={async () => {
                  const u = await ensureSignedIn();
                  if (u) onNavigate('trail');
                }}
              >
                <LogIn size={15} strokeWidth={1.7} aria-hidden="true" />
                <span>Sign in with Google</span>
              </button>
            )}
            <a
              href="/daemon"
              className="btn"
              onClick={(e) => onNavigate('daemon', e)}
            >
              <Cpu size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Local Daemon</span>
            </a>
            <a
              href="/security"
              className="btn"
              onClick={(e) => onNavigate('security', e)}
            >
              <Lock size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Security</span>
            </a>
          </div>
        </div>

        <div className="surface landing-terminal">
          <div className="toolbar">
            <span className="cell-inline">
              <Terminal size={15} strokeWidth={1.7} className="amber" aria-hidden="true" />
              <strong>Quickstart in two commands</strong>
            </span>
            <span className="chip chip--ok">Local-first Rust binary</span>
          </div>
          <div className="landing-terminal-body">
            <div className="cmd-line">
              <div className="cmd-text">
                <span className="cmd-comment">Install signed binary (macOS / Linux)</span>
                <code className="cmd-code">{installCmd}</code>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onCopy('land-install', installCmd)}
              >
                {copiedId === 'land-install' ? (
                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{copiedId === 'land-install' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="cmd-line">
              <div className="cmd-text">
                <span className="cmd-comment">Register all harnesses, enable OS watcher, pair cloud sync</span>
                <code className="cmd-code">{bootstrapCmd}</code>
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onCopy('land-boot', bootstrapCmd)}
              >
                {copiedId === 'land-boot' ? (
                  <Check size={13} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
                )}
                <span>{copiedId === 'land-boot' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="landing-facts-strip">
              <span className="measured-sm">Zero unsafe Rust</span>
              <span className="measured-sm cool">XChaCha20-Poly1305</span>
              <span className="measured-sm amber">9 AST languages</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Zero-Knowledge Sync Architecture Diagram */}
      <section className="surface" aria-label="Zero-knowledge sync flow">
        <div className="toolbar">
          <span className="cell-inline">
            <ShieldCheck size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <strong>End-to-end encrypted data path</strong>
          </span>
          <span className="measured-sm muted">Plaintext source code and secrets never leave your machine</span>
        </div>
        <div className="section-pad">
          <ZeroKnowledgeSchematic />
        </div>
      </section>

      {/* 3. Interactive Tri-Plane Anti-Rot Architecture */}
      <section className="surface" aria-label="Tri-plane memory architecture">
        <div className="toolbar">
          <span className="cell-inline">
            <Layers size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Tri-Plane anti-rot memory model</strong>
          </span>
          <div className="row-actions" role="tablist" aria-label="Memory planes">
            {PLANES.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={selectedPlane === p.id}
                className={`btn btn--sm ${selectedPlane === p.id ? 'btn--primary' : ''}`}
                onClick={() => setSelectedPlane(p.id)}
              >
                {p.label.split(':')[0]}
              </button>
            ))}
          </div>
        </div>

        <div className="plane-detail">
          <div className="plane-detail-head">
            <h2>{activePlane.label}</h2>
            <span className="chip chip--cool">{activePlane.limit}</span>
          </div>
          <p>{activePlane.summary}</p>
          <div className="plane-guard">
            <ShieldCheck size={15} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <span>{activePlane.guard}</span>
          </div>
        </div>
      </section>

      {/* 4. Supported Harnesses & Native Auto-Registration */}
      <section className="surface" aria-label="Supported harnesses">
        <div className="toolbar">
          <span className="cell-inline">
            <FileCode2 size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <strong>Native harness adapters and MCP auto-setup</strong>
          </span>
          <a
            href="/daemon"
            className="btn btn--sm"
            onClick={(e) => onNavigate('daemon', e)}
          >
            <span>Configure daemon</span>
            <ArrowRight size={13} strokeWidth={1.7} aria-hidden="true" />
          </a>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Harness</th>
                <th>Native MCP config</th>
                <th>Hydration profile</th>
                <th>Transcript auto-tap</th>
              </tr>
            </thead>
            <tbody>
              {HARNESSES.map((h) => (
                <tr key={h.name}>
                  <td><strong>{h.name}</strong></td>
                  <td className="measured-sm cool">{h.config}</td>
                  <td><span className="chip">{h.profile}</span></td>
                  <td className="measured-sm muted">{h.tap}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Enterprise Cryptography, Team Vaults & CI Bot */}
      <section className="panels panels--two" aria-label="Enterprise team and security capabilities">
        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <Users size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>Shared team vaults with X25519 envelopes</h2>
          </div>
          <p className="muted">
            Share verified Plane 1 and Plane 2 repository knowledge across teammates without sharing
            private keys. Per-bundle 256-bit DEKs are wrapped per active teammate via ephemeral
            X25519 ECDH, and revoked members lose decryption and signing verification immediately.
          </p>
          <div className="row-actions">
            <a href="/teams" className="btn btn--sm" onClick={(e) => onNavigate('teams', e)}>
              <span>Explore team vaults</span>
              <ArrowRight size={13} strokeWidth={1.7} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <KeyRound size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>Enterprise DLP, audit logs, and GitHub CI bot</h2>
          </div>
          <p className="muted">
            Built-in credential scrubbers plus custom organization regex policies redact sensitive
            identifiers before hashing or storage. Append-only audit logs record every ledger event,
            and HMAC-verified GitHub webhooks ingest merged PR architecture and CI dead-ends.
          </p>
          <div className="row-actions">
            <a href="/docs" className="btn btn--sm" onClick={(e) => onNavigate('docs', e)}>
              <span>Read CLI docs</span>
              <ArrowRight size={13} strokeWidth={1.7} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* 6. Branch Isolation & Deterministic Verification Matrix */}
      <section className="surface" aria-label="Engineering guarantees">
        <div className="toolbar">
          <span className="cell-inline">
            <GitBranch size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Deterministic engineering guarantees</strong>
          </span>
          <a href="/console" className="btn btn--sm btn--primary" onClick={(e) => onNavigate('trail', e)}>
            <span>Launch console</span>
          </a>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Guarantee</th>
                <th>Enforcement</th>
                <th>Scope</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Branch-scoped overlays</strong></td>
                <td>Sibling branches stay isolated; merged branches auto-promote and deleted branches auto-archive.</td>
                <td className="measured-sm cool">Git hooks + watcher</td>
              </tr>
              <tr>
                <td><strong>Taint-lattice firewall (T0 to T3)</strong></td>
                <td>External MCP responses are scrubbed, neutralized against prompt injection, and blocked from cross-repo leakage.</td>
                <td className="measured-sm amber">Strict non-interference</td>
              </tr>
              <tr>
                <td><strong>Self-healing AST anchors</strong></td>
                <td>Tree-sitter parses 9 languages locally in milliseconds to classify anchors Green, Amber, or Red with zero LLM calls.</td>
                <td className="measured-sm">Zero context rot</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
