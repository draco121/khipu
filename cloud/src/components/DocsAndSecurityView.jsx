import React from 'react';
import {
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Lock,
  Scale,
  ShieldCheck,
  Terminal,
  Webhook,
} from 'lucide-react';
import { ZeroKnowledgeSchematic } from './Vectors.jsx';

const CLI_REFERENCE = [
  { cmd: 'khipu setup', purpose: 'Auto-register MCP server in Claude, Antigravity, Codex, Cursor, Windsurf, OpenCode' },
  { cmd: 'khipu daemon install', purpose: 'Generate and install systemd / launchd / Windows auto-start watcher unit' },
  { cmd: 'khipu daemon status', purpose: 'Inspect daemon unit, store health, DLP rules, audit events, and cloud session' },
  { cmd: 'khipu login --server <URL>', purpose: 'Pair machine via browser sign-in and save 0600 credentials locally' },
  { cmd: 'khipu remote sync', purpose: 'Two-way incremental XChaCha20-Poly1305 CRDT sync with Khipu Cloud or Git' },
  { cmd: 'khipu team identity', purpose: 'Print local Ed25519 verifying key, X25519 public key, and key fingerprint' },
  { cmd: 'khipu team add-member ...', purpose: 'Enroll a teammate public key into ~/.khipu/team_keyring.json' },
  { cmd: 'khipu team sync --vault <ID> <DIR>', purpose: 'Push and pull multi-recipient X25519 team envelopes (excludes private WIP)' },
  { cmd: 'khipu recall "<query>"', purpose: 'Hybrid semantic + FTS5 BM25 RRF recall with live Tree-sitter AST drift check' },
];

const MCP_TOOLS = [
  { tool: 'khipu_hydrate', role: 'Compile Band A frozen prefix + Band B active workstream for session start' },
  { tool: 'khipu_recall', role: 'Query verified AST-anchored memory plus optional T3 federated MCP servers' },
  { tool: 'khipu_remember', role: 'Persist scrubbed, signed facts, decisions, or procedures with AST anchors' },
  { tool: 'khipu_record_dead_end', role: 'Log failed execution paths with concrete failure evidence to prevent loops' },
  { tool: 'khipu_checkpoint', role: 'Update Plane 3 live workstream objective, plan DAG, and dirty-tree digest' },
];

export function SecurityView() {
  return (
    <div className="landing-stack">
      <div className="page-head">
        <div>
          <h1>Security and cryptographic architecture</h1>
          <p>
            Every security guarantee in Khipu is enforced deterministically in client-side Rust code
            and server-side access controls, never by prompt instructions alone.
          </p>
        </div>
      </div>

      <section className="surface">
        <div className="toolbar">
          <span className="cell-inline">
            <Lock size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <strong>Zero-knowledge trust boundary</strong>
          </span>
          <span className="chip chip--ok">Client-side AEAD</span>
        </div>
        <div className="section-pad">
          <ZeroKnowledgeSchematic />
        </div>
      </section>

      <section className="panels panels--two" aria-label="Cryptographic primitives">
        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <KeyRound size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>Personal &amp; team key hierarchy</h2>
          </div>
          <p className="muted">
            Each workstation generates a 32-byte Ed25519 seed stored with 0600 permissions at{' '}
            <code>~/.khipu/key.ed25519</code>. Personal cloud sync derives a domain-separated
            256-bit key via <code>BLAKE3(&quot;khipu-e2ee-ledger-v1&quot;)</code> for{' '}
            <code>XChaCha20-Poly1305</code>. Team vaults derive a separate X25519 key via{' '}
            <code>BLAKE3(&quot;khipu-x25519-envelope-v1&quot;)</code> to wrap random per-bundle
            DEKs using ephemeral ECDH.
          </p>
        </div>

        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <ShieldCheck size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>Taint-lattice firewall &amp; DLP</h2>
          </div>
          <p className="muted">
            Memories carry strict trust tiers from <code>T0HumanAuthoritative</code> to{' '}
            <code>T3UntrustedExternal</code>. Only T0/T1 evidence-verified items can enter Plane 1
            Constitution; T3 external MCP inputs are scrubbed, sanitized against prompt-injection
            delimiters, and blocked from cross-repository recall. Custom regex rules in{' '}
            <code>dlp_policy.json</code> redact internal identifiers prior to hashing.
          </p>
        </div>
      </section>

      <section className="surface">
        <div className="toolbar">
          <span className="cell-inline">
            <Webhook size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Server access model &amp; webhook verification</strong>
          </span>
          <span className="chip chip--cool">Least-privilege RBAC</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Control surface</th>
                <th>Enforcement mechanism</th>
                <th>Plaintext exposure</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Personal sync deltas</strong></td>
                <td>Authenticated owner-only reads; server-only writes with device revocation &amp; quota checks</td>
                <td className="measured-sm cool">Ciphertext + 16-hex fingerprint only</td>
              </tr>
              <tr>
                <td><strong>Team vaults &amp; RBAC</strong></td>
                <td>Verified-email + UID membership check; Owner/Admin gates for invites &amp; revocations</td>
                <td className="measured-sm cool">X25519-wrapped DEKs + ciphertext only</td>
              </tr>
              <tr>
                <td><strong>GitHub CI webhooks</strong></td>
                <td>Timing-safe HMAC-SHA256 verification of <code>X-Hub-Signature-256</code> over raw payload bytes</td>
                <td className="measured-sm">PR title/branch &amp; CI failure summary</td>
              </tr>
              <tr>
                <td><strong>Local audit trail</strong></td>
                <td>Append-only <code>~/.khipu/audit.jsonl</code> recording capsule appends and redaction counts</td>
                <td className="measured-sm cool">Zero secret payloads logged</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function DocsView({ origin, copiedId, onCopy }) {
  const quickstart = `curl -fsSL https://raw.githubusercontent.com/khipu-dev/khipu/main/install.sh | sh
khipu setup && khipu daemon install
khipu login --server ${origin}
khipu remote sync`;

  return (
    <div className="landing-stack">
      <div className="page-head">
        <div>
          <h1>Documentation and CLI reference</h1>
          <p>
            Install the zero-dependency Rust binary, register MCP across every local harness, and
            sync encrypted memory ledgers across machines and teams.
          </p>
        </div>
      </div>

      <section className="surface">
        <div className="toolbar">
          <span className="cell-inline">
            <Terminal size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>End-to-end bootstrap sequence</strong>
          </span>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => onCopy('docs-boot', quickstart)}
          >
            {copiedId === 'docs-boot' ? (
              <Check size={13} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <Copy size={13} strokeWidth={1.7} aria-hidden="true" />
            )}
            <span>{copiedId === 'docs-boot' ? 'Copied' : 'Copy commands'}</span>
          </button>
        </div>
        <div className="section-pad">
          <pre className="cipher-box pre-block">{quickstart}</pre>
        </div>
      </section>

      <section className="surface">
        <div className="toolbar">
          <span className="cell-inline">
            <BookOpen size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <strong>CLI command reference</strong>
          </span>
          <span className="measured-sm muted">All commands accept --store and -w / --workspace</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Command</th>
                <th>Behavior</th>
              </tr>
            </thead>
            <tbody>
              {CLI_REFERENCE.map((row) => (
                <tr key={row.cmd}>
                  <td className="measured-sm cool">{row.cmd}</td>
                  <td>{row.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="surface">
        <div className="toolbar">
          <span className="cell-inline">
            <ShieldCheck size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <strong>Autonomous MCP tools (JSON-RPC 2.0 stdio)</strong>
          </span>
          <span className="chip">khipu mcp</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tool name</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              {MCP_TOOLS.map((row) => (
                <tr key={row.tool}>
                  <td className="measured-sm amber">{row.tool}</td>
                  <td>{row.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function LegalView() {
  return (
    <div className="landing-stack">
      <div className="page-head">
        <div>
          <h1>Privacy and service terms</h1>
          <p>
            Plain-language summary of what Khipu Cloud stores, what stays strictly on your local
            devices, and how account data can be revoked or deleted.
          </p>
        </div>
      </div>

      <section className="panels panels--two">
        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <Lock size={16} strokeWidth={1.7} className="cool" aria-hidden="true" />
            <h2>Data handling &amp; zero-knowledge scope</h2>
          </div>
          <p className="muted">
            Khipu Cloud stores your account email, linked machine metadata (name, OS platform, and
            non-secret 16-hex key fingerprint), organization membership records, and client-side
            encrypted ciphertext envelopes. Plaintext coding memories, AST source files, and local
            Ed25519 private keys are never transmitted to or readable by Khipu Cloud.
          </p>
        </div>

        <div className="panel-cell enterprise-cell">
          <div className="cell-inline">
            <Scale size={16} strokeWidth={1.7} className="amber" aria-hidden="true" />
            <h2>Acceptable use &amp; revocation</h2>
          </div>
          <p className="muted">
            You retain full ownership of your local ledger and encrypted backups. You may revoke any
            linked machine immediately from the Machines view or clear local cloud credentials at
            any time via <code>khipu logout</code> without affecting your local memory ledger.
          </p>
        </div>
      </section>
    </div>
  );
}
