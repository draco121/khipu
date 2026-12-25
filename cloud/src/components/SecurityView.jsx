import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input } from './ui/Input.jsx';

const BUILTIN_DETECTORS = [
  { id: 'openai', label: 'OpenAI & Anthropic API keys', example: 'sk-..., sk-ant-...' },
  { id: 'aws', label: 'AWS access & secret keys', example: 'AKIA..., aws_secret_access_key' },
  { id: 'github', label: 'GitHub personal & fine-grained tokens', example: 'ghp_..., github_pat_...' },
  { id: 'stripe', label: 'Stripe live & restricted keys', example: 'sk_live_..., rk_live_...' },
  { id: 'jwt', label: 'Signed JWT bearer tokens', example: 'eyJ... . eyJ... . ...' },
  { id: 'pem', label: 'PEM private keys & certificates', example: '-----BEGIN PRIVATE KEY-----' },
];

const BUILTIN_REGEXES = [
  /sk-ant-api[a-zA-Z0-9_-]{12,}/g,
  /sk-(?:proj-)?[a-zA-Z0-9_-]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /(?:sk|rk)_live_[A-Za-z0-9]{16,}/g,
  /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

const SAMPLE_SECRET_TEXT =
  'Deploy using sk-proj-94abCDE1234567890xyzABC and internal token acme_0123456789abcdef0123456789abcdef for ACME_INTERNAL.';

const FEDERATION_TEMPLATE = `{
  "servers": [
    {
      "name": "company-docs",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/docs"],
      "enabled": true
    }
  ]
}`;

export default function SecurityView({ copiedId, onCopy }) {
  const [rules, setRules] = useState([
    { name: 'internal_api_key', regex: 'acme_[a-zA-Z0-9]{32}' },
  ]);
  const [ruleName, setRuleName] = useState('');
  const [ruleRegex, setRuleRegex] = useState('');
  const [ruleError, setRuleError] = useState('');

  const [keywords, setKeywords] = useState(['ACME_INTERNAL']);
  const [keywordInput, setKeywordInput] = useState('');

  const [sampleInput, setSampleInput] = useState(SAMPLE_SECRET_TEXT);

  const dlpJson = useMemo(
    () =>
      JSON.stringify(
        {
          extra_patterns: rules,
          blocked_keywords: keywords,
        },
        null,
        2
      ),
    [rules, keywords]
  );

  const scrubResult = useMemo(() => {
    let out = sampleInput;
    let redactions = 0;

    for (const re of BUILTIN_REGEXES) {
      re.lastIndex = 0;
      out = out.replace(re, () => {
        redactions += 1;
        return '[REDACTED:SECRET]';
      });
    }

    for (const r of rules) {
      if (!r.regex) continue;
      try {
        const customRe = new RegExp(r.regex, 'g');
        out = out.replace(customRe, () => {
          redactions += 1;
          return `[REDACTED:${r.name || 'CUSTOM'}]`;
        });
      } catch {
        // Skip invalid user regex during live preview
      }
    }

    for (const kw of keywords) {
      if (!kw) continue;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const kwRe = new RegExp(escaped, 'gi');
      out = out.replace(kwRe, () => {
        redactions += 1;
        return '[REDACTED:KEYWORD]';
      });
    }

    return { sanitized: out, redactions };
  }, [sampleInput, rules, keywords]);

  function handleAddRule(e) {
    e.preventDefault();
    setRuleError('');
    const name = ruleName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const regex = ruleRegex.trim();
    if (!name || !regex) {
      setRuleError('Provide both a rule name and a regular expression.');
      return;
    }
    try {
      new RegExp(regex);
    } catch (err) {
      setRuleError(`Invalid regex: ${err.message}`);
      return;
    }
    setRules((curr) => [...curr, { name, regex }]);
    setRuleName('');
    setRuleRegex('');
  }

  function handleAddKeyword(e) {
    e.preventDefault();
    const kw = keywordInput.trim();
    if (!kw || keywords.includes(kw)) return;
    setKeywords((curr) => [...curr, kw]);
    setKeywordInput('');
  }

  function downloadDlpFile() {
    const blob = new Blob([`${dlpJson}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dlp.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">
            Security &amp; DLP
          </h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Secrets are scrubbed locally before hashing, indexing, or encrypted cloud sync.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-muted-foreground">
          <ShieldCheck size={14} className="text-primary" aria-hidden="true" />
          <span>Client-side enforcement</span>
        </span>
      </header>

      {/* Built-in detectors */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
            Built-in secret detectors
          </h2>
          <span className="text-[0.75rem] text-muted-foreground">Always enabled in Vigill CLI</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {BUILTIN_DETECTORS.map((d) => (
            <div
              key={d.id}
              className="flex flex-col justify-between gap-2.5 rounded-[16px] border border-border/70 bg-surface-low p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-[0.875rem] font-medium text-foreground leading-snug">
                  {d.label}
                </div>
                <span className="h-2 w-2 rounded-full bg-primary shrink-0 mt-1.5" aria-label="Enabled" title="Always enabled" />
              </div>
              <div className="font-mono text-[0.7188rem] text-muted-foreground truncate">
                {d.example}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Live local scrubber test bay */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
            Test secret scrubbing live
          </h2>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSampleInput(SAMPLE_SECRET_TEXT)}
          >
            Load sample text
          </Button>
        </div>

        <div className="rounded-[20px] border border-border/70 bg-surface-low p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label htmlFor="dlp-test-input" className="text-[0.75rem] font-medium text-muted-foreground block">
              Raw input (stays in your browser, never sent anywhere)
            </label>
            <textarea
              id="dlp-test-input"
              rows={4}
              value={sampleInput}
              onChange={(e) => setSampleInput(e.target.value)}
              className="w-full rounded-[12px] border border-border/70 bg-background px-3.5 py-2.5 font-mono text-[0.75rem] text-foreground leading-relaxed focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[0.75rem]">
              <span className="font-medium text-muted-foreground">Scrubbed ledger preview</span>
              <span className={`font-mono tabular-nums ${scrubResult.redactions > 0 ? 'text-primary' : 'text-muted-foreground'}`}>
                {scrubResult.redactions}{' '}
                {scrubResult.redactions === 1 ? 'span redacted' : 'spans redacted'}
              </span>
            </div>
            <div className="min-h-[104px] rounded-[12px] border border-border/70 bg-background px-3.5 py-2.5 font-mono text-[0.75rem] text-foreground whitespace-pre-wrap break-words leading-relaxed">
              {scrubResult.sanitized || 'Type sample text to preview scrubbing.'}
            </div>
          </div>
        </div>
      </section>

      {/* Custom DLP policy builder */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-6 items-start border-t border-border/60 pt-7">
        <div className="rounded-[20px] border border-border/70 bg-surface-low p-5 space-y-6">
          <div className="space-y-3">
            <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
              Custom regex rules
            </h2>
            <form onSubmit={handleAddRule} className="grid grid-cols-1 sm:grid-cols-[160px_1fr_auto] gap-2.5 items-end">
              <Field label="Rule name">
                <Input
                  type="text"
                  placeholder="internal_token"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  className="font-mono text-[0.7812rem]"
                />
              </Field>
              <Field label="Regex pattern">
                <Input
                  type="text"
                  placeholder="acme_[a-zA-Z0-9]{32}"
                  value={ruleRegex}
                  onChange={(e) => setRuleRegex(e.target.value)}
                  className="font-mono text-[0.7812rem]"
                />
              </Field>
              <Button type="submit" variant="secondary" size="md">
                <Plus size={14} aria-hidden="true" />
                <span>Add</span>
              </Button>
            </form>
            {ruleError && <p className="text-[0.75rem] text-destructive">{ruleError}</p>}

            {rules.length > 0 && (
              <ul className="divide-y divide-border/60 border-y border-border/60 text-[0.8125rem]">
                {rules.map((r, i) => (
                  <li key={`${r.name}-${i}`} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <span className="font-mono text-[0.75rem] font-medium text-foreground">{r.name}</span>
                      <span className="ml-3 font-mono text-[0.75rem] text-primary break-all">{r.regex}</span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${r.name}`}
                      onClick={() => setRules((curr) => curr.filter((_, idx) => idx !== i))}
                    >
                      <Trash2 size={14} className="text-muted-foreground hover:text-destructive" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t border-border/50">
            <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
              Blocked keywords
            </h2>
            <form onSubmit={handleAddKeyword} className="flex items-end gap-2.5 max-w-[25rem]">
              <Field label="Exact phrase or codename" className="flex-1">
                <Input
                  type="text"
                  placeholder="PROJECT_OMEGA"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  className="font-mono text-[0.7812rem]"
                />
              </Field>
              <Button type="submit" variant="secondary" size="md">
                <Plus size={14} aria-hidden="true" />
                <span>Add</span>
              </Button>
            </form>
            {keywords.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {keywords.map((kw) => (
                  <span
                    key={kw}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background px-3 py-1 font-mono text-[0.75rem] font-medium text-foreground"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      aria-label={`Remove keyword ${kw}`}
                      onClick={() => setKeywords((curr) => curr.filter((x) => x !== kw))}
                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.8125rem] font-medium text-foreground">
              Save to <code className="font-mono text-[0.75rem] text-primary">~/.vigill/dlp.json</code>
            </span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => onCopy('sec-dlp', dlpJson)}>
                {copiedId === 'sec-dlp' ? (
                  <Check size={13} className="text-ok" aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copiedId === 'sec-dlp' ? 'Copied' : 'Copy'}</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={downloadDlpFile}>
                <Download size={13} aria-hidden="true" />
                <span>Download</span>
              </Button>
            </div>
          </div>
          <pre className="rounded-[16px] border border-border/70 bg-surface-low p-4 font-mono text-[0.75rem] text-foreground overflow-x-auto leading-relaxed">
            {dlpJson}
          </pre>
        </div>
      </section>

      {/* External MCP Federation template */}
      <section className="space-y-3 border-t border-border/60 pt-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">
              Read-only MCP federation
            </h2>
            <p className="mt-1 text-[0.8125rem] text-muted-foreground max-w-[66ch]">
              Connect external stdio MCP servers in{' '}
              <code className="font-mono text-[0.75rem]">~/.vigill/federation.json</code>. Every
              returned snippet is quarantined as <code className="font-mono text-[0.75rem]">T3</code>{' '}
              untrusted data, scrubbed, and never crosses repositories.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onCopy('sec-fed', FEDERATION_TEMPLATE)}
          >
            {copiedId === 'sec-fed' ? (
              <Check size={13} className="text-ok" aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
            <span>{copiedId === 'sec-fed' ? 'Copied' : 'Copy template'}</span>
          </Button>
        </div>
        <pre className="rounded-[16px] border border-border/70 bg-surface-low p-4 font-mono text-[0.75rem] text-foreground overflow-x-auto leading-relaxed max-w-[46.25rem]">
          {FEDERATION_TEMPLATE}
        </pre>
      </section>
    </div>
  );
}
