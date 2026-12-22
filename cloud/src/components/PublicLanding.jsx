import React from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { CrossToolStoryVector, PrivacyShieldVector } from './PublicVectors.jsx';
import DemoVideoPlayer from './DemoVideoPlayer.jsx';

const SUPPORTED_TOOLS = [
  'Claude Code',
  'Cursor',
  'Antigravity',
  'OpenAI Codex',
  'Windsurf',
  'OpenCode',
];

const COMPARISON_ROWS = [
  {
    without: 'You re-explain your project rules every time you switch AI tools.',
    withKhipu: 'Every AI assistant starts already knowing your project conventions and decisions.',
  },
  {
    without: 'Your AI wastes an hour retrying a broken fix you already ruled out yesterday.',
    withKhipu: 'Dead-ends are remembered automatically so no tool makes the same mistake twice.',
  },
  {
    without: 'Old notes go stale and confuse your AI after you refactor or delete files.',
    withKhipu: 'Memory updates itself whenever your code changes, keeping advice accurate.',
  },
  {
    without: 'Switching from your work laptop to a home machine means starting from scratch.',
    withKhipu: 'Private cloud sync carries your context across devices without exposing your code.',
  },
];

export default function PublicLanding({ user, onNavigate, ensureSignedIn }) {
  async function handlePrimaryCta() {
    if (user) {
      onNavigate('app-home');
      return;
    }
    const signedIn = await ensureSignedIn();
    if (signedIn) {
      onNavigate('app-home');
    }
  }

  return (
    <div className="sales-page">
      {/* 1. Clear 3-Second Hero Opening */}
      <section className="sales-hero" aria-label="Introduction">
        <div className="sales-hero-copy">
          <h1>Stop explaining your codebase twice.</h1>
          <p className="sales-lead">
            Khipu gives all of your AI coding assistants one shared, private memory. Switch freely
            between Claude, Cursor, Antigravity, Codex, and Windsurf without losing context,
            decisions, or half-finished work.
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="btn btn--primary btn--lg"
              onClick={handlePrimaryCta}
            >
              <span>{user ? 'Open your workspace' : 'Get started free'}</span>
              <ArrowRight size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <a href="#demo" className="btn btn--lg">
              <Play size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Watch 24s demo</span>
            </a>
          </div>
          <p className="sales-subnote">
            Free forever on your computer. Private multi-device sync included on the free plan.
          </p>
        </div>

        <CrossToolStoryVector />
      </section>

      {/* 2. Supported Tools Bar */}
      <section className="tools-strip" aria-label="Supported AI coding tools">
        <span className="tools-strip-label">Works automatically with</span>
        <div className="tools-strip-list">
          {SUPPORTED_TOOLS.map((tool) => (
            <span className="tool-pill" key={tool}>
              {tool}
            </span>
          ))}
        </div>
      </section>

      {/* 3. Hyperframe 24-Second Product Demo Video */}
      <DemoVideoPlayer />

      {/* 3. Relatable Problem vs Solution Comparison */}
      <section className="sales-section" aria-label="Before and after Khipu">
        <div className="sales-section-head">
          <h2>AI tools are smart. Starting over every hour is exhausting.</h2>
          <p>
            Most developers bounce between two or three AI assistants every day. Without shared
            memory, you end up acting as the human copy-paste bridge between them.
          </p>
        </div>

        <div className="surface compare-table">
          <div className="compare-head">
            <div className="compare-col-title muted">Without Khipu</div>
            <div className="compare-col-title amber">With Khipu</div>
          </div>
          {COMPARISON_ROWS.map((row) => (
            <div className="compare-row" key={row.without}>
              <div className="compare-cell muted">
                <X size={16} strokeWidth={1.8} className="compare-icon-bad" aria-hidden="true" />
                <span>{row.without}</span>
              </div>
              <div className="compare-cell">
                <Check size={16} strokeWidth={2} className="compare-icon-ok" aria-hidden="true" />
                <span>{row.withKhipu}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Three Simple Steps (No Jargon) */}
      <section className="sales-section" aria-label="How to get started">
        <div className="sales-section-head">
          <h2>Set up once. Forget it is even running.</h2>
          <p>
            No manual note-taking, no review queues, and no plugins to babysit. Khipu works quietly
            in the background while you build.
          </p>
        </div>

        <div className="panels panels--three">
          <div className="panel-cell step-box">
            <span className="step-num">1</span>
            <h3>Connect in under a minute</h3>
            <p className="muted">
              Install Khipu once and it automatically connects to every AI coding assistant on your
              machine.
            </p>
          </div>
          <div className="panel-cell step-box">
            <span className="step-num">2</span>
            <h3>Keep coding normally</h3>
            <p className="muted">
              As you solve bugs, make architecture choices, or hit dead-ends, Khipu remembers the
              lessons automatically.
            </p>
          </div>
          <div className="panel-cell step-box">
            <span className="step-num">3</span>
            <h3>Hop tools or devices freely</h3>
            <p className="muted">
              Open a different AI assistant or switch to another laptop, and your context is already
              waiting for you.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Privacy & Team Trust Section */}
      <section className="sales-section" aria-label="Privacy and teams">
        <div className="surface privacy-feature">
          <div className="privacy-feature-main">
            <PrivacyShieldVector />
            <div className="privacy-feature-copy">
              <h2>Your code is private. Even we cannot read it.</h2>
              <p className="muted">
                Every memory is locked on your own computer before anything syncs to the cloud.
                Passwords and API keys are automatically hidden before they are ever saved, and you
                can revoke a lost laptop with a single click.
              </p>
              <div className="row-actions">
                <a
                  href="/privacy"
                  className="btn btn--sm"
                  onClick={(e) => onNavigate('privacy', e)}
                >
                  <span>Read our privacy promise</span>
                </a>
                <a
                  href="/support"
                  className="btn btn--sm"
                  onClick={(e) => onNavigate('support', e)}
                >
                  <span>Common questions</span>
                </a>
              </div>
            </div>
          </div>

          <div className="privacy-pillars">
            <div className="pillar-item">
              <Lock size={17} strokeWidth={1.7} className="amber" aria-hidden="true" />
              <div>
                <strong>Locked on your laptop</strong>
                <p className="muted">Your private key never leaves your computer.</p>
              </div>
            </div>
            <div className="pillar-item">
              <RefreshCw size={17} strokeWidth={1.7} className="cool" aria-hidden="true" />
              <div>
                <strong>Self-cleaning memory</strong>
                <p className="muted">Outdated notes retire automatically as your code evolves.</p>
              </div>
            </div>
            <div className="pillar-item">
              <Users size={17} strokeWidth={1.7} className="amber" aria-hidden="true" />
              <div>
                <strong>Built for growing teams</strong>
                <p className="muted">Share verified team decisions while keeping personal drafts private.</p>
              </div>
            </div>
            <div className="pillar-item">
              <Clock size={17} strokeWidth={1.7} className="cool" aria-hidden="true" />
              <div>
                <strong>Works offline</strong>
                <p className="muted">Everything runs locally on flights or spotty Wi-Fi and syncs later.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Closing Call-to-Action */}
      <section className="surface sales-cta" aria-label="Get started">
        <div className="sales-cta-copy">
          <h2>Give every AI assistant the same sharp memory.</h2>
          <p className="muted">
            Start free in under a minute. Keep your tools, keep your privacy, and stop repeating
            yourself.
          </p>
        </div>
        <div className="row-actions">
          <button
            type="button"
            className="btn btn--primary btn--lg"
            onClick={handlePrimaryCta}
          >
            <ShieldCheck size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>{user ? 'Go to Dashboard' : 'Start free with Google'}</span>
          </button>
          <a
            href="/pricing"
            className="btn btn--lg"
            onClick={(e) => onNavigate('pricing', e)}
          >
            <span>See pricing</span>
          </a>
        </div>
      </section>
    </div>
  );
}
