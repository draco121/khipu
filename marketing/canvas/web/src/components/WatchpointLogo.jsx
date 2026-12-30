import React from 'react';

export function WatchpointLogo({ size = 24, className = '', decorative = true }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? 'true' : undefined}
      aria-label={decorative ? undefined : 'Vigill mark'}
      className={className}
    >
      <path
        d="M4.2 11.8A11.4 11.4 0 0 1 23.8 11.8"
        stroke="currentColor"
        strokeWidth="2.0"
        strokeLinecap="round"
      />
      <path
        d="M7.2 14.5L14 23.6L20.8 14.5"
        stroke="currentColor"
        strokeWidth="2.0"
        strokeLinecap="round"
        strokeLinejoin="miter"
        strokeMiterlimit="6"
      />
      <circle cx="14" cy="14" r="2.45" fill="var(--primary, #2563eb)" />
    </svg>
  );
}
