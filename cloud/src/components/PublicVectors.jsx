import React from 'react';

export function CrossToolStoryVector() {
  return (
    <figure className="story-visual">
      {/* Desktop editorial flow diagram: human, calm, zero technical jargon */}
      <svg
        viewBox="0 0 560 280"
        fill="none"
        role="img"
        aria-label="Illustration showing one shared Khipu memory thread connecting Claude, Cursor, Antigravity, and Codex so you never repeat yourself"
        className="story-svg story-svg--desktop"
      >
        <title>One shared memory across every AI coding tool</title>
        {/* Subtle horizontal timeline cord */}
        <path
          d="M52 140H508"
          stroke="var(--color-accent)"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Step 1: Morning in Claude */}
        <rect
          x="18"
          y="22"
          width="156"
          height="84"
          rx="10"
          fill="var(--color-paper-2)"
          stroke="var(--color-rule-2)"
          strokeWidth="1.25"
        />
        <text x="34" y="48" fill="var(--color-accent)" fontSize="11.5" fontWeight="500">
          9:15 AM · Claude
        </text>
        <text x="34" y="70" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Fix checkout bug
        </text>
        <text x="34" y="90" fill="var(--color-muted)" fontSize="11.5">
          Saves what worked
        </text>
        <path d="M96 106V134" stroke="var(--color-rule-2)" strokeWidth="1.4" strokeDasharray="3 3" />
        <circle cx="96" cy="140" r="6" fill="var(--color-accent)" />

        {/* Step 2: Afternoon in Cursor */}
        <rect
          x="202"
          y="174"
          width="156"
          height="84"
          rx="10"
          fill="var(--color-paper-2)"
          stroke="var(--color-cool)"
          strokeWidth="1.25"
        />
        <text x="218" y="200" fill="var(--color-cool)" fontSize="11.5" fontWeight="500">
          1:40 PM · Cursor
        </text>
        <text x="218" y="222" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Already knows why
        </text>
        <text x="218" y="242" fill="var(--color-muted)" fontSize="11.5">
          Zero re-explaining
        </text>
        <path d="M280 146V174" stroke="var(--color-cool)" strokeWidth="1.4" strokeDasharray="3 3" />
        <circle cx="280" cy="140" r="6" fill="var(--color-cool)" />

        {/* Step 3: Evening on Second Laptop */}
        <rect
          x="386"
          y="22"
          width="156"
          height="84"
          rx="10"
          fill="var(--color-paper-2)"
          stroke="var(--color-ok)"
          strokeWidth="1.25"
        />
        <text x="402" y="48" fill="var(--color-ok)" fontSize="11.5" fontWeight="500">
          6:10 PM · Antigravity
        </text>
        <text x="402" y="70" fill="var(--color-ink)" fontSize="12.5" fontWeight="500">
          Pick up mid-task
        </text>
        <text x="402" y="90" fill="var(--color-muted)" fontSize="11.5">
          Synced privately
        </text>
        <path d="M464 106V134" stroke="var(--color-ok)" strokeWidth="1.4" strokeDasharray="3 3" />
        <circle cx="464" cy="140" r="6" fill="var(--color-ok)" />
      </svg>

      {/* Mobile stacked flow visual */}
      <svg
        viewBox="0 0 328 264"
        fill="none"
        role="img"
        aria-label="Illustration of continuous memory as you switch from Claude to Cursor to Antigravity"
        className="story-svg story-svg--mobile"
      >
        <title>One shared memory across every AI coding tool</title>
        <path d="M28 42V222" stroke="var(--color-accent)" strokeWidth="2" strokeLinecap="round" />

        <circle cx="28" cy="42" r="6" fill="var(--color-accent)" />
        <rect x="48" y="12" width="268" height="62" rx="8" fill="var(--color-paper-2)" stroke="var(--color-rule-2)" strokeWidth="1.2" />
        <text x="64" y="36" fill="var(--color-accent)" fontSize="11.5" fontWeight="500">Morning · Claude</text>
        <text x="64" y="57" fill="var(--color-ink)" fontSize="12">Fixes a bug and saves what worked</text>

        <circle cx="28" cy="132" r="6" fill="var(--color-cool)" />
        <rect x="48" y="102" width="268" height="62" rx="8" fill="var(--color-paper-2)" stroke="var(--color-cool)" strokeWidth="1.2" />
        <text x="64" y="126" fill="var(--color-cool)" fontSize="11.5" fontWeight="500">Afternoon · Cursor</text>
        <text x="64" y="147" fill="var(--color-ink)" fontSize="12">Knows the full story right away</text>

        <circle cx="28" cy="222" r="6" fill="var(--color-ok)" />
        <rect x="48" y="192" width="268" height="62" rx="8" fill="var(--color-paper-2)" stroke="var(--color-ok)" strokeWidth="1.2" />
        <text x="64" y="216" fill="var(--color-ok)" fontSize="11.5" fontWeight="500">Evening · Antigravity</text>
        <text x="64" y="237" fill="var(--color-ink)" fontSize="12">Picks up smoothly on another laptop</text>
      </svg>
    </figure>
  );
}

export function PrivacyShieldVector() {
  return (
    <svg
      width="56"
      height="56"
      viewBox="0 0 56 56"
      fill="none"
      role="img"
      aria-label="Private device lock illustration"
      className="sales-vector"
    >
      <title>Private device lock</title>
      <rect
        x="4"
        y="4"
        width="48"
        height="48"
        rx="12"
        fill="var(--color-paper-3)"
        stroke="var(--color-rule-2)"
        strokeWidth="1.25"
      />
      <path
        d="M28 14L40 19V27C40 34.5 34.8 40.4 28 42.5C21.2 40.4 16 34.5 16 27V19L28 14Z"
        fill="var(--color-paper-2)"
        stroke="var(--color-accent)"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M23.5 28L26.5 31L33 24.5"
        stroke="var(--color-ok)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
