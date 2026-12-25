import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  Lock,
  Moon,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { getCurrentUser } from '../auth.js';
import { Button } from './ui/Button.jsx';
import { Badge } from './ui/Badge.jsx';
import { Field, Input } from './ui/Input.jsx';
import { ToolIcon } from './ToolIcons.jsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/Tabs.jsx';
import { friendlyError } from '../lib/errors.js';
import { fullTimestamp, timeAgo } from '../lib/time.js';

const BYOK_PROVIDERS = [
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4.1-mini', models: ['gpt-4.1-mini', 'gpt-4.1'] },
  { id: 'anthropic', label: 'Anthropic', defaultModel: 'claude-3-5-sonnet-latest', models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'] },
  { id: 'gemini', label: 'Gemini', defaultModel: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-pro'] },
  { id: 'openrouter', label: 'OpenRouter', defaultModel: 'anthropic/claude-3.5-sonnet', models: ['anthropic/claude-3.5-sonnet'] },
  { id: 'ollama', label: 'Ollama (local)', defaultModel: 'qwen2.5-coder:14b', models: ['qwen2.5-coder:14b'] },
  { id: 'custom', label: 'Custom endpoint', defaultModel: 'default', models: ['default'] },
];

const ACP_AGENTS = [
  { id: 'agy', label: 'Antigravity (agy)', iconTool: 'antigravity', cmd: 'agy acp --stdio', defaultModel: 'gemini-4-hydrogen-low' },
  { id: 'claude', label: 'Claude Code (claude)', iconTool: 'claude-code', cmd: 'claude acp --stdio', defaultModel: 'default' },
  { id: 'codex', label: 'Codex (codex)', iconTool: 'codex', cmd: 'codex acp --stdio', defaultModel: 'default' },
];

const SAMPLE_CANDIDATES = [
  {
    id: 'sample-a',
    kind: 'preference',
    trust: 't2',
    title: 'Do not use pnpm in monorepo',
    body: 'Old observation from initial setup.',
    createdAt: '2026-10-01T10:00:00Z',
    tags: ['tooling'],
    anchors: [],
  },
  {
    id: 'sample-b',
    kind: 'preference',
    trust: 't1',
    title: 'Use pnpm in monorepo',
    body: 'Verified with workspace lockfile and CI cache.',
    createdAt: '2026-12-10T10:00:00Z',
    tags: ['tooling'],
    anchors: [],
  },
  {
    id: 'sample-c',
    kind: 'fact',
    trust: 't1',
    title: 'API rate limit is 60 req/min',
    body: 'Configured in worker middleware for contact endpoints.',
    createdAt: '2026-12-11T12:00:00Z',
    tags: ['api'],
    anchors: ['cloud/worker/index.js'],
  },
  {
    id: 'sample-d',
    kind: 'fact',
    trust: 't1',
    title: 'Contact endpoint blocks bursts over 5 per 10 minutes',
    body: 'Per-IP window checked in D1 rate_limits table.',
    createdAt: '2026-12-12T12:00:00Z',
    tags: ['api'],
    anchors: ['cloud/worker/index.js'],
  },
];

function formatDreamMode(m) {
  switch (String(m || '').toLowerCase()) {
    case 'managed':
      return 'Managed';
    case 'acp':
      return 'ACP';
    case 'byok':
      return 'BYOK';
    default:
      return String(m || 'ACP');
  }
}

export default function DreamView({ showNotice, setErrorMsg, onUpgrade }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);

  const [plan, setPlan] = useState('free');
  const [managedAllowed, setManagedAllowed] = useState(false);
  const [frontierAllowed, setFrontierAllowed] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState('acp');
  const [model, setModel] = useState('@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  const [acpAgent, setAcpAgent] = useState('agy');
  const [byokProvider, setByokProvider] = useState('openai');
  const [byokModel, setByokModel] = useState('gpt-4.1-mini');
  const [schedule, setSchedule] = useState('daily');
  const [inboxThreshold, setInboxThreshold] = useState(12);

  const [availableModels, setAvailableModels] = useState([]);
  const [runs, setRuns] = useState([]);
  const [monthlyUsed, setMonthlyUsed] = useState(0);
  const [monthlyQuota, setMonthlyQuota] = useState(0);
  const [frontierUsed, setFrontierUsed] = useState(0);
  const [frontierQuota, setFrontierQuota] = useState(0);
  const [sampleResult, setSampleResult] = useState(null);

  const loadDream = useCallback(async () => {
    const user = getCurrentUser();
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const [cfgRes, runsRes] = await Promise.all([
        fetch('/api/v1/dream/config', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/v1/dream/runs', { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const cfgData = await cfgRes.json();
      const runsData = await runsRes.json();
      if (!cfgRes.ok) throw new Error(friendlyError(cfgData, 'Could not load Dream settings.'));
      const userPlan = cfgData.plan || 'free';
      const isManagedAllowed =
        cfgData.managedAllowed !== undefined
          ? Boolean(cfgData.managedAllowed)
          : userPlan === 'pro' || userPlan === 'plus' || userPlan === 'team';
      const isFrontierAllowed =
        cfgData.frontierAllowed !== undefined
          ? Boolean(cfgData.frontierAllowed)
          : userPlan === 'plus' || userPlan === 'team';
      setPlan(userPlan);
      setManagedAllowed(isManagedAllowed);
      setFrontierAllowed(isFrontierAllowed);
      if (cfgData.config) {
        const c = cfgData.config;
        setEnabled(Boolean(c.enabled));
        const rawMode = c.mode === 'local' ? 'acp' : c.mode;
        const nextMode = !isManagedAllowed && rawMode === 'managed' ? 'acp' : (rawMode || (isManagedAllowed ? 'managed' : 'acp'));
        setMode(nextMode);
        setModel(
          c.mode === 'managed' && c.model
            ? c.model
            : (cfgData.availableModels?.[0]?.id || '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
        );
        setAcpAgent(c.acpAgent || 'agy');
        const nextProv = c.byokProvider || 'openai';
        setByokProvider(nextProv);
        if (c.mode === 'byok' && c.model) {
          setByokModel(c.model);
        } else {
          const found = BYOK_PROVIDERS.find((p) => p.id === nextProv);
          if (found) setByokModel(found.defaultModel);
        }
        setSchedule(
          c.schedule === 'weekly' || c.schedule === 'manual' ? c.schedule : 'daily'
        );
        setInboxThreshold(Number(c.inboxThreshold || 12));
      }
      setAvailableModels(Array.isArray(cfgData.availableModels) ? cfgData.availableModels : []);
      setMonthlyUsed(Number(runsData.monthlyRunsUsed ?? cfgData.monthlyRunsUsed ?? 0));
      setMonthlyQuota(Number(runsData.monthlyQuota ?? cfgData.monthlyQuota ?? 0));
      setFrontierUsed(Number(runsData.frontierCreditsUsed ?? cfgData.frontierCreditsUsed ?? 0));
      setFrontierQuota(Number(runsData.frontierQuota ?? cfgData.frontierQuota ?? 0));
      setRuns(Array.isArray(runsData.runs) ? runsData.runs : []);
    } catch (err) {
      setErrorMsg(err.message || 'Could not load Dream settings.');
    } finally {
      setLoading(false);
    }
  }, [setErrorMsg]);

  useEffect(() => {
    loadDream();
  }, [loadDream]);

  function copyCmd(id, text) {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopiedKey(id);
        setTimeout(() => setCopiedKey((curr) => (curr === id ? null : curr)), 1800);
      },
      () => setErrorMsg('Clipboard access was blocked by the browser.')
    );
  }

  const effectiveModelForSave = useMemo(() => {
    if (mode === 'managed') {
      const valid = availableModels.some((m) => m.id === model);
      return valid ? model : (availableModels[0]?.id || '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    }
    if (mode === 'byok') return byokModel || 'gpt-4.1-mini';
    return 'default';
  }, [mode, model, byokModel, availableModels]);

  async function handleSave() {
    const user = getCurrentUser();
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/dream/config', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          enabled,
          mode,
          model: effectiveModelForSave,
          acpAgent,
          byokProvider,
          schedule,
          inboxThreshold: Number(inboxThreshold),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(friendlyError(data, 'Could not save Dream settings.'));
      showNotice('Dream settings saved. Your CLI will use them on the next run.');
    } catch (err) {
      setErrorMsg(err.message || 'Could not save Dream settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRunSampleTest() {
    const user = getCurrentUser();
    if (!user) return;
    setTesting(true);
    setSampleResult(null);
    setErrorMsg(null);
    try {
      const token = await user.getIdToken();
      const targetModel = availableModels.some((m) => m.id === model)
        ? model
        : '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
      const res = await fetch('/api/v1/dream/synthesize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: targetModel,
          candidates: SAMPLE_CANDIDATES,
          dryRun: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(friendlyError(data, 'Sample test failed.'));
      setSampleResult(data);
      setMonthlyUsed(Number(data.monthlyRunsUsed ?? monthlyUsed));
      await loadDream();
      showNotice('Sample consolidation complete.');
    } catch (err) {
      setErrorMsg(err.message || 'Sample test failed.');
    } finally {
      setTesting(false);
    }
  }

  const byokInfo = BYOK_PROVIDERS.find((p) => p.id === byokProvider) || BYOK_PROVIDERS[0];
  const acpInfo = ACP_AGENTS.find((a) => a.id === acpAgent) || ACP_AGENTS[0];
  const byokCliCmd = `vigill dream config --mode byok --provider ${byokProvider} --model ${byokModel || byokInfo.defaultModel}${byokProvider === 'ollama' ? '' : ' --api-key YOUR_KEY'}`;
  const acpListCmd = `vigill dream models --mode acp --acp-command "${acpInfo.cmd}"`;
  const acpRunCmd = `vigill dream run --mode acp --acp-command "${acpInfo.cmd}" --model ${acpInfo.defaultModel} --force`;

  const selectedModelMeta = availableModels.find((m) => m.id === model) || null;
  const selectedModelLocked =
    mode === 'managed' &&
    Boolean(selectedModelMeta?.tier === 'plus') &&
    !frontierAllowed;
  const planDisplayLabel =
    plan === 'free' || plan === 'starter'
      ? 'Starter'
      : plan === 'plus'
        ? 'Plus'
        : plan === 'pro'
          ? 'Pro'
          : plan.charAt(0).toUpperCase() + plan.slice(1);
  const usagePct = monthlyQuota > 0 ? Math.min(100, Math.round((monthlyUsed / monthlyQuota) * 100)) : 0;
  const frontierPct = frontierQuota > 0 ? Math.min(100, Math.round((frontierUsed / frontierQuota) * 100)) : 0;
  const currentModelShort = String(effectiveModelForSave || '').split('/').pop();

  return (
    <div className="mx-auto w-full max-w-[85rem] px-5 sm:px-8 py-7 space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/60 pb-5">
        <div>
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-foreground">Dream</h1>
          <p className="mt-1 text-[0.875rem] text-muted-foreground">
            Merge duplicates, distill inbox items, and resolve conflicts on a predictable schedule.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={loadDream} aria-label="Refresh Dream status">
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          {(!managedAllowed && mode === 'managed') || selectedModelLocked ? (
            <Button variant="primary" size="sm" onClick={onUpgrade}>
              <Lock size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>{selectedModelLocked ? 'Unlock with Plus' : 'Unlock with Pro'}</span>
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              onClick={handleSave}
              disabled={saving || loading}
            >
              <Save size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save settings'}</span>
            </Button>
          )}
        </div>
      </header>

      {loading ? (
        <div className="py-10 text-[0.875rem] text-muted-foreground">Loading Dream settings...</div>
      ) : (
        <>
          {/* 4-Card Tonal Readiness Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-[16px] border border-border/70 bg-surface-low p-4">
              <div className="text-[0.75rem] text-muted-foreground">Status</div>
              <div className="mt-2">
                <Badge variant={enabled ? 'ok' : 'default'}>
                  {enabled ? 'Automatic' : 'Paused'}
                </Badge>
              </div>
            </div>
            <div className="rounded-[16px] border border-border/70 bg-surface-low p-4 min-w-0">
              <div className="text-[0.75rem] text-muted-foreground">Engine</div>
              <div className="mt-1.5 text-[0.9375rem] font-medium text-foreground">
                {formatDreamMode(mode)}
              </div>
              <div className="mt-0.5 font-mono text-[0.7188rem] text-muted-foreground truncate">
                {currentModelShort}
              </div>
            </div>
            <div className="rounded-[16px] border border-border/70 bg-surface-low p-4">
              <div className="text-[0.75rem] text-muted-foreground">Schedule</div>
              <div className="mt-1.5 font-mono text-[0.9375rem] font-medium text-foreground capitalize">
                {schedule}
              </div>
              <div className="mt-0.5 text-[0.7188rem] text-muted-foreground">
                15-min cloud lease
              </div>
            </div>
            <div className="rounded-[16px] border border-border/70 bg-surface-low p-4">
              <div className="text-[0.75rem] text-muted-foreground">Inbox threshold</div>
              <div className="mt-1.5 font-mono text-[0.9375rem] font-medium text-foreground tabular-nums">
                {inboxThreshold} notes
              </div>
              <div className="mt-0.5 text-[0.7188rem] text-muted-foreground">
                Early distillation trigger
              </div>
            </div>
          </div>

          {/* Always-on Hygiene Notice */}
          <div className="rounded-[16px] border border-border/60 bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem]">
            <div className="inline-flex items-center gap-2 text-foreground">
              <ShieldCheck size={15} className="text-primary shrink-0" aria-hidden="true" />
              <span>
                <strong>JIT Hygiene &amp; Hot Hint Index are always active</strong> — secret scrubbing, deduplication, and temporal expiry run automatically on every plan.
              </span>
            </div>
            <span className="font-mono text-[0.7188rem] text-muted-foreground">Dreaming uses LLM only</span>
          </div>

          {/* Engine Configuration Card */}
          <section className="rounded-[20px] border border-border/70 bg-surface-low p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">Engine</h2>
              <span className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                {managedAllowed
                  ? frontierQuota > 0
                    ? `${monthlyUsed.toLocaleString()} / ${monthlyQuota.toLocaleString()} std · ${frontierUsed.toLocaleString()} / ${frontierQuota.toLocaleString()} frontier cr`
                    : `${monthlyUsed.toLocaleString()} / ${monthlyQuota.toLocaleString()} managed runs this month`
                  : `${planDisplayLabel} plan · ACP and BYOK included`}
              </span>
            </div>

            <Tabs value={mode} onValueChange={setMode}>
              <TabsList variant="pill" aria-label="Dream engine mode">
                <TabsTrigger variant="pill" value="acp" className="inline-flex items-center gap-1.5">
                  <Terminal size={13} strokeWidth={2} aria-hidden="true" />
                  <span>ACP</span>
                </TabsTrigger>
                <TabsTrigger variant="pill" value="byok" className="inline-flex items-center gap-1.5">
                  <KeyRound size={13} strokeWidth={2} aria-hidden="true" />
                  <span>BYOK</span>
                </TabsTrigger>
                <TabsTrigger variant="pill" value="managed" className="inline-flex items-center gap-1.5">
                  <Moon size={13} strokeWidth={2} aria-hidden="true" />
                  <span>Managed</span>
                  {!managedAllowed && (
                    <Badge variant="accent" className="ml-1 px-1.5 py-0 text-[0.625rem]">
                      <Lock size={10} strokeWidth={2.2} aria-hidden="true" />
                      <span>Pro</span>
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="managed" className="mt-5 space-y-5 border-t border-border/60 pt-5">
                {!managedAllowed ? (
                  <div className="rounded-[16px] border border-border/60 bg-background p-6 space-y-4">
                    <Badge variant="accent">
                      <Lock size={11} aria-hidden="true" />
                      <span>Locked · Pro &amp; Plus</span>
                    </Badge>
                    <div className="space-y-2">
                      <h3 className="text-[1.125rem] font-medium text-foreground">
                        Managed Cloud AI requires Pro or Plus
                      </h3>
                      <p className="text-[0.875rem] text-muted-foreground leading-relaxed max-w-[60ch]">
                        Unlock 400 managed consolidation runs/mo on Pro, or 1,000 standard runs +
                        100 Frontier credits/mo (Claude Opus 5.6, Gemini 4 Neon, GPT-6.3 Astra) on
                        Plus. ACP and BYOK remain free on your computer.
                      </p>
                    </div>
                    <Button variant="primary" size="md" onClick={onUpgrade}>
                      <Lock size={14} strokeWidth={1.9} aria-hidden="true" />
                      <span>Upgrade to Pro</span>
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1 max-w-[52ch]">
                        <div className="text-[0.875rem] font-medium text-foreground">Managed Cloud AI</div>
                        <p className="text-[0.8125rem] text-muted-foreground">
                          Secret-scrubbed candidate summaries run statelessly on Cloudflare Workers AI
                          with zero foundational-model training and zero text retention. Only run
                          counts are stored.
                        </p>
                      </div>
                      <Badge variant="default">
                        <ShieldCheck size={12} className="text-primary" aria-hidden="true" />
                        <span>Stateless</span>
                      </Badge>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[0.75rem] text-muted-foreground">
                          <span>{frontierQuota > 0 ? `Standard managed runs (${monthlyUsed.toLocaleString()} / ${monthlyQuota.toLocaleString()})` : 'Monthly managed quota'}</span>
                          <span className="font-mono tabular-nums">{usagePct}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-high">
                          <div
                            className="h-full w-full rounded-full bg-primary origin-left transition-transform duration-300"
                            style={{ transform: `scaleX(${Math.max(0.005 * (monthlyUsed > 0 ? 1 : 0), usagePct / 100)})` }}
                          />
                        </div>
                      </div>
                      {frontierQuota > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[0.75rem] text-muted-foreground">
                            <span>Frontier Dream credits ({frontierUsed.toLocaleString()} / {frontierQuota.toLocaleString()})</span>
                            <span className="font-mono tabular-nums">{frontierPct}%</span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-high">
                            <div
                              className="h-full w-full rounded-full bg-primary origin-left transition-transform duration-300"
                              style={{ transform: `scaleX(${Math.max(0.005 * (frontierUsed > 0 ? 1 : 0), frontierPct / 100)})` }}
                            />
                          </div>
                          <p className="text-[0.7188rem] text-muted-foreground">
                            Background micro-dreams automatically use fast Workers AI so they never spend Frontier credits.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="space-y-4">
                      <div className="space-y-2.5">
                        <div className="text-[0.75rem] font-medium text-muted-foreground">
                          Pro models · Cloudflare Workers AI
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {availableModels
                            .filter((m) => m.tier !== 'plus')
                            .map((m) => {
                              const active = model === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setModel(m.id)}
                                  className={`flex items-start justify-between gap-3 rounded-[14px] border px-4 py-3 text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'border-primary/40 bg-primary-container/45'
                                      : 'border-border/60 bg-background hover:bg-surface'
                                  }`}
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-[0.875rem] font-medium text-foreground">{m.label}</span>
                                      {m.recommended && <Badge variant="accent">Default</Badge>}
                                    </div>
                                    <div className="text-[0.7812rem] text-muted-foreground">{m.description}</div>
                                  </div>
                                  <span className={`mt-0.5 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground text-[0.7188rem] font-mono'}`}>
                                    {active ? <Check size={16} strokeWidth={2.2} aria-label="Selected" /> : 'Pick'}
                                  </span>
                                </button>
                              );
                            })}
                        </div>
                      </div>

                      {availableModels.some((m) => m.tier === 'plus') && (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[0.75rem] font-medium text-muted-foreground">
                              Frontier models · Cloudflare AI (Plus)
                            </span>
                            {!frontierAllowed && (
                              <Badge variant="accent">
                                <Lock size={10} strokeWidth={2.2} aria-hidden="true" />
                                <span>Plus</span>
                              </Badge>
                            )}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {availableModels
                              .filter((m) => m.tier === 'plus')
                              .map((m) => {
                                const active = model === m.id;
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setModel(m.id)}
                                    className={`flex items-start justify-between gap-3 rounded-[14px] border px-4 py-3 text-left transition-colors cursor-pointer ${
                                      active
                                        ? 'border-primary/40 bg-primary-container/45'
                                        : 'border-border/60 bg-background hover:bg-surface'
                                    }`}
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-[0.875rem] font-medium text-foreground">{m.label}</span>
                                        <Badge variant="default">Frontier</Badge>
                                        <Badge variant="accent">{m.creditWeight || 1} cr</Badge>
                                      </div>
                                      <div className="text-[0.7812rem] text-muted-foreground">{m.description}</div>
                                    </div>
                                    <span className={`mt-0.5 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground text-[0.7188rem] font-mono'}`}>
                                      {!frontierAllowed ? (
                                        <Lock size={14} strokeWidth={2} aria-label="Plus plan required" />
                                      ) : active ? (
                                        <Check size={16} strokeWidth={2.2} aria-label="Selected" />
                                      ) : (
                                        'Pick'
                                      )}
                                    </span>
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleRunSampleTest}
                        disabled={testing}
                      >
                        <Play size={13} strokeWidth={1.9} aria-hidden="true" />
                        <span>{testing ? 'Running sample...' : 'Run sample test'}</span>
                      </Button>
                      <span className="text-[0.7812rem] text-muted-foreground">
                        Uses 4 example notes and does not count against your quota.
                      </span>
                    </div>

                    {sampleResult && (
                      <div className="rounded-[14px] border border-border/70 bg-surface px-4 py-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[0.7812rem]">
                          <span className="font-medium text-foreground">Sample result ({sampleResult.model})</span>
                          <span className="font-mono text-muted-foreground tabular-nums">
                            {sampleResult.durationMs}ms · {sampleResult.tokensUsed} tokens
                          </span>
                        </div>
                        {sampleResult.plan ? (
                          <div className="space-y-1.5 text-[0.8125rem] text-foreground">
                            {sampleResult.plan.summary && <p>{sampleResult.plan.summary}</p>}
                            <div className="font-mono text-[0.75rem] text-muted-foreground tabular-nums">
                              {(sampleResult.plan.create_nodes?.length || 0) + (sampleResult.plan.syntheses?.length || 0)} created ·{' '}
                              {sampleResult.plan.evolve_nodes?.length || 0} evolved ·{' '}
                              {sampleResult.plan.typed_links?.length || 0} linked ·{' '}
                              {sampleResult.plan.contradictions?.length || 0} conflicts resolved ·{' '}
                              {sampleResult.plan.archive_stale?.length || 0} archived
                            </div>
                          </div>
                        ) : (
                          <p className="font-mono text-[0.75rem] text-muted-foreground break-words">
                            Model replied without strict JSON. Try Llama 3.3 70B Fast for best structure.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </TabsContent>

              <TabsContent value="byok" className="mt-5 space-y-5 border-t border-border/60 pt-5">
                <div className="space-y-1 max-w-[56ch]">
                  <div className="text-[0.875rem] font-medium text-foreground">Bring your own key</div>
                  <p className="text-[0.8125rem] text-muted-foreground">
                    Your API key stays strictly on your computer in local settings (0600 permissions). It is never sent to Vigill Cloud.
                  </p>
                </div>

                <div className="space-y-4">
                  <Field label="Provider">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-w-[37.5rem]" role="group" aria-label="BYOK provider">
                      {BYOK_PROVIDERS.map((p) => {
                        const active = byokProvider === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setByokProvider(p.id);
                              setByokModel(p.defaultModel);
                            }}
                            className={`flex items-center gap-2 rounded-[14px] border px-3 py-2 text-left text-[0.7812rem] font-medium transition-colors cursor-pointer ${
                              active
                                ? 'border-primary/40 bg-primary-container text-on-primary-container'
                                : 'border-border/60 bg-background text-foreground hover:bg-surface'
                            }`}
                          >
                            <ToolIcon tool={p.id} size={15} decorative />
                            <span className="truncate">{p.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </Field>

                  <Field label="Model" className="max-w-[20rem]">
                    <Input
                      value={byokModel}
                      onChange={(e) => setByokModel(e.target.value)}
                      list="byok-model-suggestions"
                      placeholder={byokInfo.defaultModel}
                      className="font-mono text-[0.8125rem]"
                    />
                    <datalist id="byok-model-suggestions">
                      {byokInfo.models.map((id) => (
                        <option key={id} value={id} />
                      ))}
                    </datalist>
                  </Field>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[0.75rem] font-medium text-muted-foreground">Run once in your terminal</div>
                  <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border/70 bg-background px-4 py-2.5">
                    <code className="font-mono text-[0.75rem] text-foreground break-all">{byokCliCmd}</code>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Copy BYOK setup command"
                      onClick={() => copyCmd('byok', byokCliCmd)}
                    >
                      {copiedKey === 'byok' ? <Check size={14} className="text-ok" /> : <Copy size={14} />}
                    </Button>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="acp" className="mt-5 space-y-5 border-t border-border/60 pt-5">
                <div className="space-y-1 max-w-[56ch]">
                  <div className="text-[0.875rem] font-medium text-foreground">Local ACP agent</div>
                  <p className="text-[0.8125rem] text-muted-foreground">
                    Reuse your signed-in coding agent over stdio with zero extra API keys. Supports any Agent Client Protocol v1 agent.
                  </p>
                </div>

                <Field label="Agent preset">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-[42.5rem]" role="group" aria-label="ACP agent preset">
                    {ACP_AGENTS.map((a) => {
                      const active = acpAgent === a.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setAcpAgent(a.id)}
                          className={`flex flex-col items-start gap-1.5 rounded-[14px] border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-primary/40 bg-primary-container text-on-primary-container'
                              : 'border-border/60 bg-background text-foreground hover:bg-surface'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 text-[0.8125rem] font-medium">
                            <ToolIcon tool={a.iconTool} size={17} decorative />
                            <span>{a.label}</span>
                          </span>
                          <code className={`font-mono text-[0.6875rem] ${active ? 'text-on-primary-container/80' : 'text-muted-foreground'}`}>
                            {a.cmd}
                          </code>
                        </button>
                      );
                    })}
                  </div>
                </Field>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="text-[0.75rem] font-medium text-muted-foreground">List live models from your agent</div>
                    <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border/70 bg-background px-4 py-2.5">
                      <code className="font-mono text-[0.75rem] text-foreground break-all">{acpListCmd}</code>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Copy ACP model list command"
                        onClick={() => copyCmd('acp-list', acpListCmd)}
                      >
                        {copiedKey === 'acp-list' ? <Check size={14} className="text-ok" /> : <Copy size={14} />}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[0.75rem] font-medium text-muted-foreground">Run a consolidation pass</div>
                    <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border/70 bg-background px-4 py-2.5">
                      <code className="font-mono text-[0.75rem] text-foreground break-all">{acpRunCmd}</code>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Copy ACP run command"
                        onClick={() => copyCmd('acp-run', acpRunCmd)}
                      >
                        {copiedKey === 'acp-run' ? <Check size={14} className="text-ok" /> : <Copy size={14} />}
                      </Button>
                    </div>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </section>

          {/* Schedule Card */}
          <section className="rounded-[20px] border border-border/70 bg-surface-low p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">Schedule</h2>
              <label className="inline-flex items-center gap-2 text-[0.8125rem] text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>Run periodic Dream automatically</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 max-w-[34rem]">
              <Field label="Cadence">
                <div className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background p-1" role="group" aria-label="Dream cadence">
                  {['daily', 'weekly', 'manual'].map((opt) => {
                    const active = schedule === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSchedule(opt)}
                        className={`rounded-full px-3.5 py-1.5 text-[0.7812rem] font-medium capitalize transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary-container text-on-primary-container'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Inbox threshold (notes)" hint="Triggers early when inbox/ reaches this count.">
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={inboxThreshold}
                  onChange={(e) => setInboxThreshold(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </Field>
            </div>
          </section>

          {/* Recent Runs (Scannable Cards) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1rem] font-medium tracking-[-0.02em] text-foreground">Recent runs</h2>
              <span className="text-[0.75rem] text-muted-foreground">
                Includes Managed Cloud and reported ACP and BYOK Dream runs.
              </span>
            </div>
            {runs.length === 0 ? (
              <div className="rounded-[16px] border border-border/70 bg-surface-low flex items-center gap-2.5 px-5 py-6 text-[0.8438rem] text-muted-foreground">
                <Moon size={15} strokeWidth={1.7} aria-hidden="true" />
                <span>No Dream runs recorded yet. Try running a sample test above or run vigill dream run locally.</span>
              </div>
            ) : (
              <ul className="space-y-2.5" aria-label="Recent Dream consolidation runs">
                {runs.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-[16px] border border-border/70 bg-surface-low px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                      <Badge variant={r.mode === 'managed' ? 'accent' : 'default'}>
                        {formatDreamMode(r.mode)}
                      </Badge>
                      {r.dryRun ? <Badge variant="highlight">Test</Badge> : null}
                      <span className="font-mono text-[0.8125rem] font-medium text-foreground truncate max-w-[18rem]">
                        {String(r.model || '').split('/').pop()}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 font-mono text-[0.75rem] text-muted-foreground whitespace-nowrap"
                        title={fullTimestamp(r.createdAt)}
                      >
                        <Clock size={12} aria-hidden="true" />
                        <span>{timeAgo(r.createdAt)}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[0.75rem] tabular-nums">
                      <span className="text-foreground">
                        {r.synthesizedCreated} merged · {r.contradictionsResolved} resolved · {r.staleArchived} archived
                      </span>
                      <span className="text-muted-foreground whitespace-nowrap">
                        {Number(r.tokensUsed || 0).toLocaleString()} tok · {r.durationMs}ms
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
