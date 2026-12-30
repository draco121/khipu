import React, { useCallback, useRef, useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { VigillShaderCanvas } from './VigillShaderCanvas.jsx';
import { WatchpointLogo } from './WatchpointLogo.jsx';
import { Button } from './ui/Button.jsx';
import { cn } from '../lib/cn.js';

export function AuthGateModal({ onAuthenticated, message = '' }) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [focused, setFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(message);
  const inputRef = useRef(null);
  const submittingRef = useRef(false);

  const submitPin = useCallback(
    async (candidatePin) => {
      if (submittingRef.current) return;
      const clean = String(candidatePin || '').replace(/\D/g, '').slice(0, 6);
      if (clean.length !== 6) {
        setError('Enter your 6-digit numeric PIN.');
        return;
      }
      submittingRef.current = true;
      setSubmitting(true);
      setError('');
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ pin: clean }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || `Authentication rejected (${res.status})`);
          setPin('');
          window.requestAnimationFrame(() => inputRef.current?.focus());
          return;
        }
        setPin('');
        await onAuthenticated?.();
      } catch {
        setError('Unable to reach canvas server.');
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [onAuthenticated]
  );

  function handlePinChange(e) {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
    setPin(digits);
    if (error) setError('');
    if (digits.length === 6) {
      submitPin(digits);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    submitPin(pin);
  }

  const activeIdx = Math.min(pin.length, 5);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-background text-foreground overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-gate-title"
    >
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none">
        <VigillShaderCanvas shaderId="dot-matrix" calmValue={0.28} className="w-full h-full" />
        <div className="absolute inset-0 bg-gradient-to-b from-background/72 via-background/35 to-background/80" />
      </div>

      <header className="relative z-10 flex h-16 items-center justify-between px-5 sm:px-8 border-b border-border/60 bg-background/75 backdrop-blur-xl">
        <div className="inline-flex items-center gap-2.5 text-[1.125rem] font-medium text-foreground">
          <WatchpointLogo size={24} className="text-foreground" />
          <span>Vigill</span>
        </div>
        <span className="font-mono text-[0.75rem] text-muted-foreground">launch-30d</span>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-5 py-10">
        <section className="w-full max-w-[26rem] rounded-card border border-border/70 bg-surface-low/92 backdrop-blur-xl p-7 sm:p-9 space-y-5 shadow-[var(--elev-modal)]">
          <div className="space-y-1.5">
            <h1
              id="auth-gate-title"
              className="text-[1.5rem] font-medium tracking-[-0.03em] leading-tight text-foreground"
            >
              Unlock Observation Canvas
            </h1>
            <p className="text-[0.875rem] text-muted-foreground">
              Enter your 6-digit operator PIN to open live telemetry, previews, and campaign
              steering.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-control border border-destructive/25 bg-destructive-soft px-3.5 py-2.5 text-[0.8125rem] font-medium text-destructive"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <label
                  htmlFor="canvas-pin-input"
                  className="text-[0.8125rem] font-medium text-foreground"
                >
                  6-digit PIN
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowPin((v) => !v);
                    inputRef.current?.focus();
                  }}
                  aria-label={showPin ? 'Hide PIN digits' : 'Show PIN digits'}
                  className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  {showPin ? (
                    <>
                      <EyeOff size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <Eye size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Show</span>
                    </>
                  )}
                </button>
              </div>

              <div className="relative">
                <input
                  ref={inputRef}
                  id="canvas-pin-input"
                  aria-label="6-digit Canvas PIN"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  disabled={submitting}
                  value={pin}
                  onChange={handlePinChange}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  className="absolute inset-0 z-10 h-full w-full opacity-0 cursor-pointer"
                />

                <div className="grid grid-cols-6 gap-2 sm:gap-2.5" aria-hidden="true">
                  {[0, 1, 2, 3, 4, 5].map((idx) => {
                    const ch = pin[idx] || '';
                    const isActive = focused && idx === activeIdx && pin.length < 6;
                    return (
                      <div
                        key={idx}
                        className={cn(
                          'flex h-14 items-center justify-center rounded-control border bg-background font-mono text-[1.25rem] font-medium tabular-nums transition-colors duration-150 ease-m3',
                          isActive
                            ? 'border-primary ring-2 ring-ring/25'
                            : ch
                              ? 'border-primary/45 text-foreground'
                              : 'border-border text-muted-foreground'
                        )}
                      >
                        {ch ? (showPin ? ch : '•') : ''}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting || pin.length !== 6}
              className="w-full"
            >
              <Lock size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>{submitting ? 'Verifying PIN...' : 'Unlock Canvas'}</span>
            </Button>
          </form>

          <p className="pt-1 text-center text-[0.75rem] text-muted-foreground">
            Protected by rate-limited PIN auth, HttpOnly cookies, and Cloudflare Access.
          </p>
        </section>
      </main>
    </div>
  );
}
