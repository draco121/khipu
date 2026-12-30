import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { cn } from '../lib/cn.js';

export function StoryboardInspector({ itemId }) {
  const [loading, setLoading] = useState(false);
  const [storyboard, setStoryboard] = useState(null);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState('structured');

  useEffect(() => {
    if (!itemId) {
      setStoryboard(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/storyboard/${encodeURIComponent(itemId)}`, {
      credentials: 'same-origin',
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || `HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((data) => {
        if (!cancelled) setStoryboard(data.storyboard || null);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [itemId]);

  if (!itemId) return null;

  const sbJson = storyboard?.json;
  const scenes = Array.isArray(sbJson?.scenes) ? sbJson.scenes : [];

  return (
    <section aria-label="Storyboard specification" className="space-y-4 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70">
        <h3 className="pb-2.5 text-[0.9375rem] font-medium tracking-[-0.02em] text-foreground">
          Storyboard
        </h3>

        {storyboard?.exists && (
          <div className="inline-flex items-center gap-5" role="tablist" aria-label="Storyboard format">
            {[
              { id: 'structured', label: 'Spec' },
              { id: 'markdown', label: 'Markdown' },
              { id: 'json', label: 'JSON' },
            ].map((tab) => {
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(tab.id)}
                  className={cn(
                    '-mb-[1px] border-b-2 pb-2.5 text-[0.8125rem] font-medium transition-colors duration-200 ease-m3 cursor-pointer',
                    active
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {loading && (
        <div className="space-y-2 py-2" aria-busy="true" aria-label="Loading storyboard">
          <div className="h-4 w-48 rounded-xs bg-surface motion-safe:animate-pulse" />
          <div className="h-16 w-full rounded-control bg-surface/70 motion-safe:animate-pulse" />
        </div>
      )}

      {error && (
        <p className="text-[0.8125rem] font-medium text-destructive">
          Failed to load storyboard: {error}
        </p>
      )}

      {!loading && !error && !storyboard?.exists && (
        <p className="text-[0.8125rem] text-muted-foreground leading-relaxed">
          Storyboard artifact <code className="font-mono text-foreground">{itemId}.json</code> has
          not been generated yet. Voiceover synthesis and Remotion rendering begin once it passes
          validation.
        </p>
      )}

      {!loading && !error && storyboard?.exists && viewMode === 'structured' && sbJson && (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3 border-b border-border/60 pb-4">
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Format &amp; ratio</dt>
              <dd className="mt-0.5 font-mono text-[0.8125rem] font-medium text-foreground tabular-nums">
                {sbJson.formatId || '—'} · {sbJson.aspectRatio || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Shader plane</dt>
              <dd className="mt-0.5 font-mono text-[0.8125rem] font-medium text-foreground">
                {typeof sbJson.shaderPlan === 'string'
                  ? sbJson.shaderPlan
                  : sbJson.shaderPlan?.primary || 'dot-matrix'}
              </dd>
            </div>
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Motion curve</dt>
              <dd className="mt-0.5 font-mono text-[0.8125rem] font-medium text-foreground">
                {sbJson.motionSpec?.idleWobble === false ? 'Kowalski · 0 wobble' : 'Kowalski'}
              </dd>
            </div>
            <div>
              <dt className="text-[0.75rem] text-muted-foreground">Anti-slop gate</dt>
              <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[0.8125rem] font-medium text-ok">
                <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
                <span>{sbJson.antiSlopCheck?.passed === false ? 'Flagged' : 'Verified'}</span>
              </dd>
            </div>
          </dl>

          {Array.isArray(sbJson.productViews) && sbJson.productViews.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-muted-foreground">
              <span>Product views:</span>
              {sbJson.productViews.map((pv) => (
                <code
                  key={pv}
                  className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-[0.7188rem] text-foreground"
                >
                  {pv}
                </code>
              ))}
            </div>
          )}

          {scenes.length > 0 && (
            <div className="rounded-inner border border-border/70 bg-background overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-border/60 bg-surface-low/60">
                <span className="text-[0.7812rem] font-medium text-foreground">
                  Scene choreography
                </span>
                <span className="font-mono text-[0.7188rem] text-muted-foreground tabular-nums">
                  {scenes.length} {scenes.length === 1 ? 'beat' : 'beats'}
                </span>
              </div>
              <ol className="divide-y divide-border/60 max-h-64 overflow-y-auto">
                {scenes.map((scene, idx) => (
                  <li key={scene.id || idx} className="px-4 py-3 text-[0.8125rem]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-foreground">
                        {scene.label || scene.title || scene.id || `Beat ${idx + 1}`}
                      </span>
                      <span className="font-mono text-[0.7188rem] text-muted-foreground tabular-nums shrink-0">
                        {scene.durationSec ? `${scene.durationSec}s` : ''}
                        {scene.shader ? ` · ${scene.shader}` : ''}
                      </span>
                    </div>
                    {(scene.visualDirection || scene.narration || scene.onScreenText) && (
                      <p className="mt-1 text-[0.7812rem] text-muted-foreground leading-relaxed">
                        {scene.visualDirection || scene.onScreenText || scene.narration}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {!loading && !error && storyboard?.exists && viewMode === 'markdown' && (
        <pre className="max-h-72 overflow-auto rounded-control border border-border/70 bg-background p-4 text-[0.75rem] font-mono whitespace-pre-wrap text-foreground">
          {storyboard.markdown || 'No Markdown storyboard companion present.'}
        </pre>
      )}

      {!loading && !error && storyboard?.exists && viewMode === 'json' && (
        <pre className="max-h-72 overflow-auto rounded-control border border-border/70 bg-background p-4 text-[0.75rem] font-mono whitespace-pre-wrap text-foreground">
          {JSON.stringify(sbJson, null, 2)}
        </pre>
      )}
    </section>
  );
}
