import React from 'react';

export function VigillLogo({ size = 24, className = '', decorative = true }) {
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
        d="M4.5 11.4C8.2 7.2 19.8 7.2 23.5 11.4"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
      />
      <path
        d="M4.5 16.4L14 23.2L23.5 16.4"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="14" r="3.1" fill="var(--primary, #2563eb)" />
    </svg>
  );
}
