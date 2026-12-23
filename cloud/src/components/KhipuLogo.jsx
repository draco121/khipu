import React from 'react';

export function KhipuLogo({ size = 24, className = '', decorative = true }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? 'true' : undefined}
      aria-label={decorative ? undefined : 'Khipu mark'}
      className={className}
    >
      <path d="M4 7H24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" />
      <path d="M8.5 7V21" stroke="currentColor" strokeWidth="2.1" strokeLinecap="square" />
      <path d="M14 7V23.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="square" />
      <path d="M19.5 7V19" stroke="currentColor" strokeWidth="2.1" strokeLinecap="square" />
      <circle cx="8.5" cy="13.5" r="2.7" fill="#FF5A1F" stroke="#0D0D0D" strokeWidth="1.2" />
      <circle cx="14" cy="19" r="2.7" fill="#12804A" stroke="#0D0D0D" strokeWidth="1.2" />
      <circle cx="19.5" cy="12.5" r="2.7" fill="#1D4ED8" stroke="#0D0D0D" strokeWidth="1.2" />
    </svg>
  );
}
