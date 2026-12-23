import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  KeyRound,
  Moon,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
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

export default function DreamView({ showNotice, setErrorMsg, onUpgrade }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);

  const [plan, setPlan] = useState('free');
  const [managedAllowed, setManagedAllowed] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState('acp');
  const [model, setModel] = useState('@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  const [acpAgent, setAcpAgent] = useState('agy');
  const [byokProvider, setByokProvider] = useState('openai');
  const [byokModel, setByokModel] = useState('gpt-4.1-mini');
  const [idleMinutes, setIdleMinutes] = useState(60);
  const [minHours, setMinHours] = useState(12);
  const [minNew, setMinNew] = useState(4);

  const [availableModels, setAvailableModels] = useState([]);
  const [runs, setRuns] = useState([]);
  const [monthlyUsed, setMonthlyUsed] = useState(0);
  const [monthlyQuota, setMonthlyQuota] = useState(0);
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
          : userPlan === 'pro' || userPlan === 'team';
      setPlan(userPlan);
      setManagedAllowed(isManagedAllowed);
      if (cfgData.config) {
        const c = cfgData.config;
        setEnabled(Boolean(c.enabled));
        const nextMode = !isManagedAllowed && c.mode === 'managed' ? 'acp' : (c.mode || (isManagedAllowed ? 'managed' : 'acp'));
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
        setIdleMinutes(Number(c.idleMinutes || 60));
        setMinHours(Number(c.minHoursBetweenRuns || 12));
        setMinNew(Number(c.minNewCapsules || 4));
      }
      setAvailableModels(Array.isArray(cfgData.availableModels) ? cfgData.availableModels : []);
      setMonthlyUsed(Number(runsData.monthlyRunsUsed ?? cfgData.monthlyRunsUsed ?? 0));
      setMonthlyQuota(Number(runsData.monthlyQuota ?? cfgData.monthlyQuota ?? 0));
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
    if (mode === 'acp') return 'default';
    return 'vigill-local-v1';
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
          idleMinutes: Number(idleMinutes),
          minHoursBetweenRuns: Number(minHours),
          minNewCapsules: Number(minNew),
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

  const usagePct = monthlyQuota > 0 ? Math.min(100, Math.round((monthlyUsed / monthlyQuota) * 100)) : 0;

  return (
    <div className="flex-1 flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-6 py-4 bg-paper">
        <div>
          <h1 className="font-display text-[20px] font-bold text-ink">Dream</h1>
          <p className="text-[13px] text-muted">
            Merge duplicates and resolve conflicts automatically while you are idle.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={loadDream} aria-label="Refresh Dream status">
            <RefreshCw size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={saving || loading || (!managedAllowed && mode === 'managed')}
          >
            <Save size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save settings'}</span>
          </Button>
        </div>
      </header>

      <div className="px-6 py-6 space-y-8 max-w-[920px]">
        {loading ? (
          <div className="py-10 text-[14px] text-muted">Loading Dream settings...</div>
        ) : (
          <>
            {/* Schedule readiness strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 border-y border-rule divide-y sm:divide-y-0 sm:divide-x divide-rule text-[12.5px]">
              <div className="py-3 pr-3">
                <div className="text-[11px] text-muted">Status</div>
                <div className="mt-1">
                  <Badge variant={enabled ? 'ok' : 'default'}>
                    {enabled ? 'Automatic' : 'Paused'}
                  </Badge>
                </div>
              </div>
              <div className="py-3 pl-3 sm:px-3">
                <div className="text-[11px] text-muted">Engine</div>
                <div className="mt-1 font-mono text-[13px] font-medium text-ink uppercase">
                  {mode}
                </div>
              </div>
              <div className="py-3 pr-3 sm:px-3">
                <div className="text-[11px] text-muted">Idle trigger</div>
                <div className="mt-1 font-mono text-[13px] text-ink tabular-nums">
                  {idleMinutes}m
                </div>
              </div>
              <div className="py-3 pl-3 sm:px-3">
                <div className="text-[11px] text-muted">Cooldown</div>
                <div className="mt-1 font-mono text-[13px] text-ink tabular-nums">
                  {minHours}h
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 py-3 sm:pl-3 border-t sm:border-t-0 border-rule">
                <div className="text-[11px] text-muted">Min new notes</div>
                <div className="mt-1 font-mono text-[13px] text-ink tabular-nums">
                  {minNew}
                </div>
              </div>
            </div>

            {/* Mode Switcher */}
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-[15px] font-semibold text-ink">Engine</h2>
                <span className="font-mono text-[12px] text-muted tabular-nums">
                  {managedAllowed
                    ? `${monthlyUsed} / ${monthlyQuota} managed runs this month`
                    : `${plan.charAt(0).toUpperCase() + plan.slice(1)} plan · ACP, BYOK, and Local included`}
                </span>
              </div>

              <Tabs value={mode} onValueChange={setMode}>
                <TabsList variant="pill" aria-label="Dream engine mode">
                  <TabsTrigger variant="pill" value="acp" className="inline-flex items-center gap-1.5">
                    <Terminal size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>ACP</span>
                  </TabsTrigger>
                  <TabsTrigger variant="pill" value="byok" className="inline-flex items-center gap-1.5">
                    <KeyRound size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>BYOK</span>
                  </TabsTrigger>
                  <TabsTrigger variant="pill" value="local" className="inline-flex items-center gap-1.5">
                    <Cpu size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>Local</span>
                  </TabsTrigger>
                  <TabsTrigger variant="pill" value="managed" className="inline-flex items-center gap-1.5">
                    <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>Managed</span>
                    {!managedAllowed && (
                      <Badge variant="accent" className="ml-1 px-1.5 py-0 text-[10px]">
                        Pro
                      </Badge>
                    )}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="managed" className="mt-5 space-y-5 border-t border-rule pt-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 max-w-[52ch]">
                      <div className="text-[14px] font-medium text-ink">Managed Cloud AI</div>
                      <p className="text-[13px] text-muted">
                        Secret-scrubbed candidate summaries run statelessly on Cloudflare Workers AI
                        with zero foundational-model training and zero text retention. Only run
                        counts are stored.
                      </p>
                    </div>
                    <Badge variant={managedAllowed ? 'ok' : 'accent'}>
                      <ShieldCheck size={12} aria-hidden="true" />
                      <span>{managedAllowed ? 'Stateless' : 'Pro and Team'}</span>
                    </Badge>
                  </div>

                  {!managedAllowed ? (
                    <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-accent-soft px-4 py-4 flex flex-wrap items-center justify-between gap-4">
                      <p className="text-[13px] text-ink-2 max-w-[52ch]">
                        Managed Cloud AI is a Pro and Team feature. Use ACP, BYOK, or Local for free on your computer, or upgrade for zero-setup cloud runs.
                      </p>
                      <Button variant="primary" size="sm" onClick={onUpgrade}>
                        <span>Upgrade to Pro</span>
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[12px] text-muted">
                        <span>Monthly managed quota</span>
                        <span className="font-mono tabular-nums">{usagePct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-[2px] border border-[#0d0d0d] bg-paper-3">
                        <div
                          className="h-full w-full bg-accent origin-left transition-transform duration-300"
                          style={{ transform: `scaleX(${usagePct / 100})` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className={`space-y-2 ${managedAllowed ? '' : 'opacity-60 pointer-events-none'}`}>
                    <div className="text-[12px] font-medium text-muted">
                      {managedAllowed ? 'Model' : 'Included on Pro and Team'}
                    </div>
                    <div className="divide-y divide-rule border-y border-rule">
                      {availableModels.map((m) => {
                        const active = managedAllowed && model === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            disabled={!managedAllowed}
                            onClick={() => setModel(m.id)}
                            className={`flex w-full items-center justify-between gap-4 px-3 py-3 text-left transition-colors ${
                              managedAllowed ? 'cursor-pointer' : 'cursor-not-allowed'
                            } ${active ? 'bg-paper-3' : 'hover:bg-paper-2/50'}`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[13.5px] font-medium text-ink">{m.label}</span>
                                {m.recommended && <Badge variant="accent">Default</Badge>}
                              </div>
                              <div className="mt-0.5 text-[12.5px] text-muted">{m.description}</div>
                            </div>
                            <span className="font-mono text-[11px] text-muted shrink-0">
                              {managedAllowed ? (active ? 'Selected' : 'Pick') : 'Pro'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {managedAllowed && (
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
                      <span className="text-[12.5px] text-muted">
                        Uses 4 example notes and does not count against your quota.
                      </span>
                    </div>
                  )}

                  {sampleResult && (
                    <div className="rounded-[2px] border-2 border-[#0d0d0d] bg-ok-soft px-4 py-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <span className="font-medium text-ink">Sample result ({sampleResult.model})</span>
                        <span className="font-mono text-muted tabular-nums">
                          {sampleResult.durationMs}ms · {sampleResult.tokensUsed} tokens
                        </span>
                      </div>
                      {sampleResult.plan ? (
                        <div className="space-y-1.5 text-[13px] text-ink-2">
                          {sampleResult.plan.summary && <p>{sampleResult.plan.summary}</p>}
                          <div className="font-mono text-[12px] text-muted tabular-nums">
                            {sampleResult.plan.syntheses?.length || 0} merged ·{' '}
                            {sampleResult.plan.contradictions?.length || 0} conflicts resolved ·{' '}
                            {sampleResult.plan.archive_stale?.length || 0} archived
                          </div>
                        </div>
                      ) : (
                        <p className="font-mono text-[12px] text-muted break-words">
                          Model replied without strict JSON. Try Llama 3.3 70B Fast for best structure.
                        </p>
                      )}
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="byok" className="mt-5 space-y-5 border-t border-rule pt-5">
                  <div className="space-y-1 max-w-[56ch]">
                    <div className="text-[14px] font-medium text-ink">Bring your own key</div>
                    <p className="text-[13px] text-muted">
                      Your API key stays strictly on your computer in local settings (0600 permissions). It is never sent to Vigill Cloud.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <Field label="Provider">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-w-[600px]" role="group" aria-label="BYOK provider">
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
                              className={`flex items-center gap-2 rounded-[2px] border-2 border-[#0d0d0d] px-3 py-2 text-left text-[12.5px] font-bold transition-colors cursor-pointer brutal-press ${
                                active
                                  ? 'bg-[#0d0d0d] text-[#f4f1ea] shadow-[2px_2px_0_#ff5a1f]'
                                  : 'bg-white text-[#0d0d0d] shadow-[2px_2px_0_#0d0d0d] hover:bg-[#ffd600]'
                              }`}
                            >
                              <ToolIcon tool={p.id} size={15} inverted={active} decorative />
                              <span className="truncate">{p.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </Field>

                    <Field label="Model" className="max-w-[320px]">
                      <Input
                        value={byokModel}
                        onChange={(e) => setByokModel(e.target.value)}
                        list="byok-model-suggestions"
                        placeholder={byokInfo.defaultModel}
                        className="font-mono text-[13px]"
                      />
                      <datalist id="byok-model-suggestions">
                        {byokInfo.models.map((id) => (
                          <option key={id} value={id} />
                        ))}
                      </datalist>
                    </Field>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[12px] font-medium text-muted">Run once in your terminal</div>
                    <div className="flex items-center justify-between gap-3 rounded-[2px] border-2 border-bay-rule bg-bay px-3.5 py-2.5">
                      <code className="font-mono text-[12px] text-bay-ink break-all">{byokCliCmd}</code>
                      <Button
                        variant="bay"
                        size="icon"
                        aria-label="Copy BYOK setup command"
                        onClick={() => copyCmd('byok', byokCliCmd)}
                      >
                        {copiedKey === 'byok' ? <Check size={14} className="text-ok-bay" /> : <Copy size={14} />}
                      </Button>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="acp" className="mt-5 space-y-5 border-t border-rule pt-5">
                  <div className="space-y-1 max-w-[56ch]">
                    <div className="text-[14px] font-medium text-ink">Local ACP agent</div>
                    <p className="text-[13px] text-muted">
                      Reuse your signed-in coding agent over stdio with zero extra API keys. Supports any Agent Client Protocol v1 agent.
                    </p>
                  </div>

                  <Field label="Agent preset">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-[680px]" role="group" aria-label="ACP agent preset">
                      {ACP_AGENTS.map((a) => {
                        const active = acpAgent === a.id;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setAcpAgent(a.id)}
                            className={`flex flex-col items-start gap-1.5 rounded-[2px] border-2 border-[#0d0d0d] px-3.5 py-2.5 text-left transition-colors cursor-pointer brutal-press ${
                              active
                                ? 'bg-[#0d0d0d] text-[#f4f1ea] shadow-[3px_3px_0_#ff5a1f]'
                                : 'bg-white text-[#0d0d0d] shadow-[2px_2px_0_#0d0d0d] hover:bg-[#ffd600]'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 text-[13px] font-bold">
                              <ToolIcon tool={a.iconTool} size={17} inverted={active} decorative />
                              <span>{a.label}</span>
                            </span>
                            <code className={`font-mono text-[11px] ${active ? 'text-[#d4d0c5]' : 'text-[#4f4c45]'}`}>
                              {a.cmd}
                            </code>
                          </button>
                        );
                      })}
                    </div>
                  </Field>

                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <div className="text-[12px] font-medium text-muted">List live models from your agent</div>
                      <div className="flex items-center justify-between gap-3 rounded-[2px] border-2 border-bay-rule bg-bay px-3.5 py-2.5">
                        <code className="font-mono text-[12px] text-bay-ink break-all">{acpListCmd}</code>
                        <Button
                          variant="bay"
                          size="icon"
                          aria-label="Copy ACP model list command"
                          onClick={() => copyCmd('acp-list', acpListCmd)}
                        >
                          {copiedKey === 'acp-list' ? <Check size={14} className="text-ok-bay" /> : <Copy size={14} />}
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[12px] font-medium text-muted">Run a consolidation pass</div>
                      <div className="flex items-center justify-between gap-3 rounded-[2px] border-2 border-bay-rule bg-bay px-3.5 py-2.5">
                        <code className="font-mono text-[12px] text-bay-ink break-all">{acpRunCmd}</code>
                        <Button
                          variant="bay"
                          size="icon"
                          aria-label="Copy ACP run command"
                          onClick={() => copyCmd('acp-run', acpRunCmd)}
                        >
                          {copiedKey === 'acp-run' ? <Check size={14} className="text-ok-bay" /> : <Copy size={14} />}
                        </Button>
                      </div>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="local" className="mt-5 space-y-3 border-t border-rule pt-5">
                  <div className="text-[14px] font-medium text-ink">Local deterministic engine</div>
                  <p className="text-[13px] text-muted max-w-[56ch]">
                    Runs completely offline using built-in similarity and contradiction checks. Unlimited runs, zero tokens, zero network calls.
                  </p>
                  <div className="flex items-center justify-between gap-3 rounded-[6px] border border-bay-rule bg-bay px-3.5 py-2.5 max-w-[460px]">
                    <code className="font-mono text-[12px] text-bay-ink">vigill dream run --mode local --force</code>
                    <Button
                      variant="bay"
                      size="icon"
                      aria-label="Copy local dream command"
                      onClick={() => copyCmd('local', 'vigill dream run --mode local --force')}
                    >
                      {copiedKey === 'local' ? <Check size={14} className="text-ok-bay" /> : <Copy size={14} />}
                    </Button>
                  </div>
                </TabsContent>
              </Tabs>
            </section>

            {/* Schedule */}
            <section className="space-y-4 border-t border-rule pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-[15px] font-semibold text-ink">Schedule</h2>
                <label className="inline-flex items-center gap-2 text-[13px] text-ink-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>Run automatically when idle</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 max-w-[600px]">
                <Field label="Idle wait (minutes)">
                  <Input
                    type="number"
                    min={5}
                    max={1440}
                    value={idleMinutes}
                    onChange={(e) => setIdleMinutes(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label="Cooldown (hours)">
                  <Input
                    type="number"
                    min={1}
                    max={168}
                    value={minHours}
                    onChange={(e) => setMinHours(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
                <Field label="Min new memories">
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    value={minNew}
                    onChange={(e) => setMinNew(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </Field>
              </div>
            </section>

            {/* Recent Runs */}
            <section className="space-y-4 border-t border-rule pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-[15px] font-semibold text-ink">Recent runs</h2>
                <span className="text-[12px] text-muted">
                  Includes Managed Cloud and reported local ACP, BYOK, and Local runs.
                </span>
              </div>
              {runs.length === 0 ? (
                <div className="flex items-center gap-2.5 py-6 text-[13.5px] text-muted border-t border-rule">
                  <Moon size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span>No Dream runs recorded yet. Try running a sample test above or run vigill dream run locally.</span>
                </div>
              ) : (
                <div className="overflow-x-auto border-t border-rule">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-rule text-[12px] font-medium text-muted">
                        <th className="py-2.5 pr-4">When</th>
                        <th className="py-2.5 px-3">Mode</th>
                        <th className="py-2.5 px-3">Model</th>
                        <th className="py-2.5 px-3 text-right">Merged</th>
                        <th className="py-2.5 px-3 text-right">Resolved</th>
                        <th className="py-2.5 px-3 text-right">Archived</th>
                        <th className="py-2.5 px-3 text-right">Tokens</th>
                        <th className="py-2.5 pl-3 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rule">
                      {runs.map((r) => (
                        <tr key={r.id} className="hover:bg-paper-2/40">
                          <td className="py-2.5 pr-4 font-mono text-[12px] text-muted whitespace-nowrap" title={fullTimestamp(r.createdAt)}>
                            {timeAgo(r.createdAt)}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-ink-2">
                            {r.mode}
                            {r.dryRun ? <span className="ml-1.5 text-[11px] text-muted">(test)</span> : null}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[12px] text-ink-2 max-w-[220px] truncate">
                            {r.model}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">{r.synthesizedCreated}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">{r.contradictionsResolved}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">{r.staleArchived}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-muted">{r.tokensUsed}</td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-muted">{r.durationMs}ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
